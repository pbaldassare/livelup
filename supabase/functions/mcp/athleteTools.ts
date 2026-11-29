import type { McpServer } from 'npm:@modelcontextprotocol/sdk@1.25.3/server/mcp.js'
import { z } from 'npm:zod@^4.1.13'
import { makeApp } from './app.gen.js'
import { giorno } from './catalog.ts'
import { DELETE, READ, WRITE, defined, must, one, writeGate, type Ctx, type Run } from './catalogTools.ts'

// =====================================================
// Strumenti MCP che toccano gli atleti: assegnazioni (schede, programmi) e gestione atleti.
// Tutti in scrittura (opt-in del PT + audit_logs) tranne elenca_categorie_atleta.
// La logica è quella del sito: `app` è src/lib/api impacchettato (app.gen.js, vedi appEntry.ts)
// e legato al client di questa richiesta, quindi valgono le stesse regole e le stesse RLS.
// =====================================================

type App = {
  loadTemplateWithRoutinesForWorkoutCreate(id: string): Promise<{ blocks: unknown[]; exercises: unknown[]; templateKind: string | null }>
  createWorkout(p: Record<string, unknown>): Promise<{ id: string }>
  unassignWorkoutAssignment(workoutId: string, ptUserId: string): Promise<void>
  updateAssignedWorkout(workoutId: string, ptUserId: string, patch: Record<string, unknown>): Promise<{ id: string }>
  assignProgramToAthlete(p: { ptUserId: string; atletaUserId: string; programId: string; startDate: Date }): Promise<{
    assignment: { id: string }
    created: number
  }>
  createAndConnectAtleta(p: Record<string, unknown>): Promise<{ id: string; email: string; emailSent?: boolean }>
  findAtletaByEmail(email: string): Promise<{ found: boolean; user_id?: string; connection_with_me?: string | null }>
  inviteExistingAtleta(ptUserId: string, atletaUserId: string, categoryId: string): Promise<void>
  setAthletePtActive(connectionId: string, active: boolean): Promise<unknown>
  listAthleteCategories(): Promise<Array<{ id: string; name: string; is_system: boolean }>>
  setAthleteCategory(p: { connectionId: string; categoryId: string }): Promise<unknown>
}

const uuid = z.string().uuid()
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato data: AAAA-MM-GG')
const nota = z.string().trim().min(1).max(2000)
/** Tools that reach a person outside the PT's own catalog (notification or email). */
const NOTIFIES = { ...WRITE, openWorldHint: true }

export function registerAthleteTools(
  server: McpServer,
  ctx: Ctx,
  run: Run,
  assertMyAthlete: (ctx: Ctx, atletaId: string) => Promise<void>,
) {
  const { db, ptId } = ctx
  const write = writeGate(ctx, run)
  const app = makeApp(db) as App

  /** Connection of an athlete this PT owns (not as collaborator): only the owner changes it. */
  async function ownConnection(atletaId: string) {
    const conn = must(
      await db
        .from('pt_atleta_connections')
        .select('id')
        .eq('pt_user_id', ptId)
        .eq('atleta_user_id', atletaId)
        .eq('status', 'active')
        .maybeSingle(),
    )
    if (!conn) throw new Error('Atleta non trovato tra quelli di cui sei titolare. Usa elenca_atleti per gli ID.')
    return conn
  }

  // ------------------------------------------------------------ assegnazioni

  server.registerTool(
    'assegna_scheda',
    {
      title: 'Assegna scheda',
      description:
        "Assegna una scheda principale del PT a un atleta: crea un allenamento programmato per ogni data. L'atleta lo vede nella sua app. Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.",
      annotations: NOTIFIES,
      inputSchema: {
        atleta_id: uuid,
        scheda_id: uuid,
        date: z.array(day).min(1).max(31).describe('Giorni in cui svolgerla (AAAA-MM-GG): un allenamento per data'),
        scadenza: day.optional().describe('Entro quando completarla'),
        note: nota.optional().describe("Messaggio per l'atleta, visibile nell'allenamento"),
      },
    },
    write(
      'assegna_scheda',
      'workouts',
      async (a: { atleta_id: string; scheda_id: string; date: string[]; scadenza?: string; note?: string }) => {
        const dates = [...new Set(a.date)].sort()
        dates.forEach(giorno)
        if (a.scadenza) {
          giorno(a.scadenza)
          if (a.scadenza < dates[dates.length - 1]) throw new Error("La scadenza è prima dell'ultima data.")
        }
        await assertMyAthlete(ctx, a.atleta_id)
        const scheda = must(
          await db
            .from('workout_templates')
            .select('id, title, template_role')
            .eq('id', a.scheda_id)
            .eq('pt_user_id', ptId)
            .maybeSingle(),
        )
        if (!scheda) throw new Error('Scheda non trovata tra le tue. Usa elenca_schede per gli ID.')
        if (scheda.template_role !== 'main') throw new Error('Si assegnano le schede principali, non riscaldamento o defaticamento.')
        const loaded = await app.loadTemplateWithRoutinesForWorkoutCreate(scheda.id)
        if (!loaded.exercises.length) throw new Error('La scheda non ha esercizi: aggiungili prima di assegnarla.')

        const ids: string[] = []
        try {
          for (const d of dates) {
            const workout = await app.createWorkout({
              atletaUserId: a.atleta_id,
              ptUserId: ptId,
              title: scheda.title,
              description: a.note,
              templateId: scheda.id,
              templateKind: loaded.templateKind ?? 'libera',
              scheduledDate: d,
              dueDate: a.scadenza,
              exercises: loaded.exercises,
              blocks: loaded.blocks.length ? loaded.blocks : undefined,
            })
            ids.push(workout.id)
          }
        } catch (e) {
          for (const id of ids) await db.from('workouts').delete().eq('id', id)
          throw e
        }

        // Same row the site inserts after assigning; as there, a failure does not undo the assignment.
        const { error } = await db.from('notifications').insert({
          user_id: a.atleta_id,
          type: 'workout_assigned',
          title: ids.length === 1 ? 'Nuovo allenamento!' : `${ids.length} allenamenti assegnati`,
          body:
            ids.length === 1
              ? `Il tuo Coach ti ha assegnato: ${scheda.title}`
              : `Il tuo Coach ti ha assegnato "${scheda.title}" su ${ids.length} giorni`,
          action_url: '/app/scheda',
          data: { pt_user_id: ptId, template_id: scheda.id },
        })
        if (error) console.error(`notifications workout_assigned: ${error.message}`)
        return { id: ids[0], allenamenti: ids, scheda: scheda.title, date: dates }
      },
    ),
  )

  server.registerTool(
    'assegna_programma',
    {
      title: 'Assegna programma',
      description:
        "Assegna un programma del PT a un atleta da una data di inizio: crea gli allenamenti (per i programmi ricorrenti la prima settimana, le successive le genera l'app). Un programma giorno per giorno deve iniziare di lunedì. Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.",
      annotations: NOTIFIES,
      inputSchema: { atleta_id: uuid, programma_id: uuid, data_inizio: day },
    },
    write('assegna_programma', 'program_assignments', async (a: { atleta_id: string; programma_id: string; data_inizio: string }) => {
      const start = giorno(a.data_inizio)
      // The site's code computes days from local dates: only right here if the runtime is on UTC.
      if (start.getTimezoneOffset() !== 0) throw new Error('Assegnazione programmi non disponibile: server non in UTC.')
      await assertMyAthlete(ctx, a.atleta_id)
      const program = must(
        await db.from('workout_programs').select('id, name, mode').eq('id', a.programma_id).eq('pt_user_id', ptId).maybeSingle(),
      )
      if (!program) throw new Error('Programma non trovato tra i tuoi. Usa elenca_programmi per gli ID.')
      if (program.mode === 'day_by_day' && start.getDay() !== 1) {
        throw new Error('Un programma giorno per giorno deve iniziare di lunedì.')
      }
      const active = must(
        await db
          .from('program_assignments')
          .select('id')
          .eq('program_id', a.programma_id)
          .eq('atleta_user_id', a.atleta_id)
          .eq('pt_user_id', ptId)
          .eq('status', 'active')
          .limit(1),
      )
      if (active?.length) throw new Error(`Questo programma è già assegnato a questo atleta (assegnazione ${active[0].id}).`)

      const res = await app.assignProgramToAthlete({
        ptUserId: ptId,
        atletaUserId: a.atleta_id,
        programId: a.programma_id,
        startDate: start,
      })
      return { id: res.assignment.id, programma: program.name, allenamenti_creati: res.created }
    }),
  )

  server.registerTool(
    'modifica_allenamento_assegnato',
    {
      title: 'Modifica allenamento assegnato',
      description:
        "Cambia titolo o note di un allenamento già assegnato dal PT (ID da allenamenti_atleta). Non sposta la data: per quello annulla e riassegna. Richiede la scrittura attiva.",
      annotations: WRITE,
      inputSchema: {
        allenamento_id: uuid,
        titolo: z.string().trim().min(2).max(120).optional(),
        note: nota.optional().describe("Messaggio per l'atleta, visibile nell'allenamento"),
      },
    },
    write('modifica_allenamento_assegnato', 'workouts', async (a: { allenamento_id: string; titolo?: string; note?: string }) => {
      const patch = defined({ title: a.titolo, description: a.note })
      if (!Object.keys(patch).length) throw new Error('Indica almeno un campo da modificare.')
      const w = await app.updateAssignedWorkout(a.allenamento_id, ptId, patch)
      return { id: w.id }
    }),
  )

  server.registerTool(
    'annulla_assegnazione',
    {
      title: 'Annulla assegnazione',
      description:
        "Toglie definitivamente a un atleta un allenamento assegnato dal PT (ID da allenamenti_atleta). Rifiuta se è completato o se l'atleta ha già registrato delle serie. Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.",
      annotations: DELETE,
      inputSchema: { allenamento_id: uuid },
    },
    write('annulla_assegnazione', 'workouts', async ({ allenamento_id }: { allenamento_id: string }) => {
      const w = must(await db.from('workouts').select('id, title, pt_user_id').eq('id', allenamento_id).maybeSingle())
      if (!w || w.pt_user_id !== ptId) throw new Error('Allenamento non trovato tra quelli assegnati da te.')
      // Stricter than the site: the AI never deletes sets an athlete has logged.
      const rows = must(await db.from('workout_exercises').select('id, workout_logs ( id )').eq('workout_id', allenamento_id)) ?? []
      if (rows.some((r) => (r.workout_logs as unknown[] | null)?.length)) {
        throw new Error("L'atleta ha già registrato delle serie in questo allenamento: annullalo dall'app.")
      }
      await app.unassignWorkoutAssignment(allenamento_id, ptId)
      return { id: w.id, title: w.title, annullato: true }
    }),
  )

  // ------------------------------------------------------------ atleti

  server.registerTool(
    'elenca_categorie_atleta',
    {
      title: 'Elenca categorie atleta',
      description:
        'Categorie cliente del PT (In presenza, Online, Mix e quelle personalizzate). Servono gli ID per creare, invitare o aggiornare un atleta.',
      annotations: READ,
      inputSchema: {},
    },
    run(async () => (await app.listAthleteCategories()).map((c) => ({ id: c.id, nome: c.name, di_sistema: c.is_system }))),
  )

  server.registerTool(
    'crea_atleta',
    {
      title: 'Crea atleta',
      description:
        "Crea l'account di un nuovo atleta e lo collega al PT. L'atleta riceve un'email di benvenuto con le credenziali. Vale il limite di atleti del piano del PT. Chiedi sempre conferma al PT, rileggendogli nome ed email, prima di usarlo. Richiede la scrittura attiva.",
      annotations: NOTIFIES,
      inputSchema: {
        nome: z.string().trim().min(1).max(80),
        cognome: z.string().trim().min(1).max(80),
        email: z.string().trim().email().max(200),
        categoria_id: uuid.describe('Da elenca_categorie_atleta'),
        telefono: z.string().trim().max(30).optional(),
        livello: z.enum(['principiante', 'intermedio', 'avanzato', 'agonista']).optional(),
        obiettivi: z.array(z.string().trim().min(1).max(80)).max(10).optional(),
      },
    },
    write(
      'crea_atleta',
      'profiles',
      async (a: {
        nome: string
        cognome: string
        email: string
        categoria_id: string
        telefono?: string
        livello?: string
        obiettivi?: string[]
      }) => {
        const created = await app.createAndConnectAtleta({
          email: a.email,
          firstName: a.nome,
          lastName: a.cognome,
          phone: a.telefono,
          fitnessLevel: a.livello,
          goals: a.obiettivi,
          categoryId: a.categoria_id,
        })
        // Only these fields leave the server: never the temporary password.
        return { id: created.id, email: created.email, nome: `${a.nome} ${a.cognome}`, email_inviata: !!created.emailSent }
      },
    ),
  )

  server.registerTool(
    'invita_atleta',
    {
      title: 'Invita atleta',
      description:
        "Manda una richiesta di collegamento a un atleta già iscritto a Livelapp, cercandolo per email. L'atleta deve accettarla. Se non è iscritto usa crea_atleta. Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.",
      annotations: NOTIFIES,
      inputSchema: { email: z.string().trim().email().max(200), categoria_id: uuid.describe('Da elenca_categorie_atleta') },
    },
    write('invita_atleta', 'pt_atleta_connections', async (a: { email: string; categoria_id: string }) => {
      const found = await app.findAtletaByEmail(a.email)
      if (!found.found || !found.user_id) throw new Error('Nessun atleta iscritto con questa email: usa crea_atleta.')
      if (found.connection_with_me) throw new Error(`Hai già un collegamento con questo atleta (stato: ${found.connection_with_me}).`)
      await app.inviteExistingAtleta(ptId, found.user_id, a.categoria_id)
      return { id: found.user_id, stato: 'richiesta inviata' }
    }),
  )

  server.registerTool(
    'aggiorna_atleta',
    {
      title: 'Aggiorna atleta',
      description:
        'Cambia la categoria cliente di un atleta di cui il PT è titolare, oppure mette in pausa (attivo: false) o riattiva (attivo: true) il coaching. Richiede la scrittura attiva.',
      annotations: WRITE,
      inputSchema: {
        atleta_id: uuid,
        categoria_id: uuid.optional().describe('Da elenca_categorie_atleta'),
        attivo: z.boolean().optional(),
      },
    },
    write('aggiorna_atleta', 'pt_atleta_connections', async (a: { atleta_id: string; categoria_id?: string; attivo?: boolean }) => {
      if (!a.categoria_id && a.attivo === undefined) throw new Error('Indica almeno un campo da modificare.')
      const conn = await ownConnection(a.atleta_id)
      if (a.categoria_id) await app.setAthleteCategory({ connectionId: conn.id, categoryId: a.categoria_id })
      if (a.attivo !== undefined) await app.setAthletePtActive(conn.id, a.attivo)
      return { id: conn.id, atleta_id: a.atleta_id }
    }),
  )

  server.registerTool(
    'aggiungi_nota_atleta',
    {
      title: 'Aggiungi nota atleta',
      description:
        "Aggiunge una nota del PT su un atleta. Di base è privata; con condivisa: true la vede anche l'atleta. Richiede la scrittura attiva.",
      annotations: WRITE,
      inputSchema: {
        atleta_id: uuid,
        testo: z.string().trim().min(1).max(4000),
        titolo: z.string().trim().max(120).optional(),
        tag: z.enum(['generale', 'tecnica', 'comportamento', 'infortunio', 'obiettivo']).default('generale'),
        condivisa: z.boolean().default(false),
      },
    },
    write(
      'aggiungi_nota_atleta',
      'pt_athlete_notes',
      async (a: { atleta_id: string; testo: string; titolo?: string; tag: string; condivisa: boolean }) => {
        await assertMyAthlete(ctx, a.atleta_id)
        return one(
          await db
            .from('pt_athlete_notes')
            .insert({
              pt_user_id: ptId,
              atleta_user_id: a.atleta_id,
              title: a.titolo || null,
              body: a.testo,
              tag: a.tag,
              is_shared_with_athlete: a.condivisa,
            })
            .select('id, is_shared_with_athlete')
            .single(),
        )
      },
    ),
  )
}
