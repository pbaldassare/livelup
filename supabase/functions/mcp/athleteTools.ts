import type { McpServer } from 'npm:@modelcontextprotocol/sdk@1.25.3/server/mcp.js'
import { z } from 'npm:zod@^4.1.13'
import { giorno } from './catalog.ts'
import { DELETE, READ, WRITE, defined, must, one, writeGate, type Ctx, type Run } from './catalogTools.ts'

// =====================================================
// Strumenti MCP che toccano gli atleti: assegnazioni, allenamenti svolti, gestione atleti,
// rapporto PT–atleta, cessioni e collaboratori. Scrittura = opt-in del PT + audit_logs.
// La logica è quella del sito: `ctx.app` è src/lib/api impacchettato (app.gen.js, vedi appEntry.ts)
// e legato al client di questa richiesta, quindi valgono le stesse regole e le stesse RLS.
// =====================================================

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
  const { db, ptId, app } = ctx
  const write = writeGate(ctx, run)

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

  server.registerTool(
    'sposta_allenamento',
    {
      title: 'Sposta allenamento',
      description:
        "Sposta a un'altra data un allenamento assegnato dal PT e non ancora completato (ID da allenamenti_atleta); può cambiare anche la scadenza. Rifiuta se quel giorno l'allenamento ha un appuntamento in calendario. Richiede la scrittura attiva.",
      annotations: WRITE,
      inputSchema: { allenamento_id: uuid, nuova_data: day, nuova_scadenza: day.optional() },
    },
    write('sposta_allenamento', 'workouts', async (a: { allenamento_id: string; nuova_data: string; nuova_scadenza?: string }) => {
      giorno(a.nuova_data)
      if (a.nuova_scadenza) giorno(a.nuova_scadenza)
      const w = must(
        await db
          .from('workouts')
          .select('id, title, status, pt_user_id, atleta_user_id, scheduled_date, due_date')
          .eq('id', a.allenamento_id)
          .maybeSingle(),
      )
      if (!w || w.pt_user_id !== ptId) throw new Error('Allenamento non trovato tra quelli assegnati da te.')
      if (w.status === 'completato') throw new Error('Allenamento già completato: non si può spostare.')
      const due = a.nuova_scadenza ?? (w.due_date ? String(w.due_date).slice(0, 10) : null)
      if (due && due < a.nuova_data) throw new Error('La nuova data supera la scadenza: indica anche nuova_scadenza.')
      if (w.scheduled_date) {
        // Same match the site uses to find the appointment of an assigned workout.
        const old = String(w.scheduled_date).slice(0, 10)
        const events = must(
          await db
            .from('calendar_events')
            .select('id')
            .eq('pt_user_id', ptId)
            .eq('atleta_user_id', w.atleta_user_id)
            .eq('event_type', 'allenamento')
            .eq('title', w.title)
            .eq('is_cancelled', false)
            .gte('start_datetime', `${old}T00:00:00`)
            .lte('start_datetime', `${old}T23:59:59.999`)
            .limit(1),
        )
        if (events?.length) throw new Error("Questo allenamento ha un appuntamento in calendario: spostalo dall'app.")
      }
      return one(
        await db
          .from('workouts')
          .update(
            defined({
              scheduled_date: a.nuova_data,
              due_date: a.nuova_scadenza,
              status: w.status === 'scaduto' ? 'attivo' : undefined,
            }),
          )
          .eq('id', a.allenamento_id)
          .select('id, title, scheduled_date, due_date, status')
          .single(),
      )
    }),
  )

  server.registerTool(
    'registra_serie',
    {
      title: 'Registra serie',
      description:
        "Registra per conto dell'atleta una serie svolta (per esempio in una seduta in presenza). L'ID dell'esercizio è quello dentro l'allenamento, da dettaglio_allenamento. Se la serie esiste già la sovrascrive. Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.",
      annotations: WRITE,
      inputSchema: {
        esercizio_allenamento_id: uuid.describe("Campo id dell'esercizio in dettaglio_allenamento"),
        serie: z.number().int().min(1).max(50).describe('Numero della serie, da 1'),
        ripetizioni: z.number().int().min(0).max(1000).optional(),
        carico_kg: z.number().min(0).max(1000).optional(),
        secondi: z.number().int().min(1).max(7200).optional(),
        rpe: z.number().int().min(1).max(10).optional(),
      },
    },
    write(
      'registra_serie',
      'workout_logs',
      async (a: { esercizio_allenamento_id: string; serie: number; ripetizioni?: number; carico_kg?: number; secondi?: number; rpe?: number }) => {
        if (a.ripetizioni == null && a.secondi == null) throw new Error('Indica ripetizioni o secondi.')
        // The same SECURITY DEFINER RPC the site uses when the PT runs a session for the athlete.
        const id = must(
          await db.rpc('pt_save_workout_log', {
            _workout_exercise_id: a.esercizio_allenamento_id,
            _set_number: a.serie,
            _reps_completed: a.ripetizioni ?? null,
            _weight_used: a.carico_kg ?? null,
            _duration_seconds: a.secondi ?? null,
            _rpe: a.rpe ?? null,
          }),
        )
        return { id: id as string, serie: a.serie }
      },
    ),
  )

  server.registerTool(
    'completa_allenamento',
    {
      title: 'Completa allenamento',
      description:
        "Segna come completato un allenamento assegnato dal PT, per conto dell'atleta: i totali si calcolano dalle serie registrate. Scattano gli effetti del completamento (badge, sessioni del pacchetto). Non si può annullare. Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.",
      annotations: DELETE,
      inputSchema: { allenamento_id: uuid },
    },
    write('completa_allenamento', 'workouts', async ({ allenamento_id }: { allenamento_id: string }) => {
      const w = must(await db.from('workouts').select('id, title, status, pt_user_id').eq('id', allenamento_id).maybeSingle())
      if (!w || w.pt_user_id !== ptId) throw new Error('Allenamento non trovato tra quelli assegnati da te.')
      if (w.status === 'completato') throw new Error('Allenamento già completato.')
      const done = await app.completeWorkout(allenamento_id)
      return { id: w.id, title: w.title, status: done?.status ?? 'completato' }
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
    run(async () =>
      (await app.listAthleteCategories()).map((c: { id: string; name: string; is_system: boolean }) => ({
        id: c.id,
        nome: c.name,
        di_sistema: c.is_system,
      })),
    ),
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

  // ------------------------------------------------------------ rapporto, cessioni, collaboratori

  server.registerTool(
    'richieste_collegamento',
    {
      title: 'Richieste di collegamento',
      description: 'Richieste di collegamento in attesa tra il PT e gli atleti: quelle ricevute (da accettare o rifiutare) e gli inviti mandati dal PT.',
      annotations: READ,
      inputSchema: {},
    },
    run(async () => {
      const rows = must(await db.from('pt_atleta_connections').select('id, atleta_user_id, requested_by').eq('pt_user_id', ptId).eq('status', 'pending')) ?? []
      const ids = rows.map((r) => r.atleta_user_id)
      const profiles = ids.length ? must(await db.from('profiles').select('user_id, first_name, last_name, email').in('user_id', ids)) ?? [] : []
      return rows.map((r) => {
        const p = profiles.find((x) => x.user_id === r.atleta_user_id)
        return {
          richiesta_id: r.id,
          atleta_id: r.atleta_user_id,
          nome: `${p?.first_name ?? ''} ${p?.last_name ?? ''}`.trim(),
          email: p?.email ?? null,
          direzione: r.requested_by === ptId ? 'invito mandato da te' : "ricevuta dall'atleta",
        }
      })
    }),
  )

  server.registerTool(
    'rispondi_richiesta_collegamento',
    {
      title: 'Rispondi a una richiesta di collegamento',
      description:
        "Accetta o rifiuta una richiesta di collegamento ricevuta da un atleta (ID da richieste_collegamento). Accettando, l'atleta diventa un atleta attivo del PT e conta nel limite del piano. Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.",
      annotations: NOTIFIES,
      inputSchema: { richiesta_id: uuid, accetta: z.boolean() },
    },
    write('rispondi_richiesta_collegamento', 'pt_atleta_connections', async (a: { richiesta_id: string; accetta: boolean }) => {
      const r = must(
        await db.from('pt_atleta_connections').select('id, pt_user_id, requested_by, status').eq('id', a.richiesta_id).maybeSingle(),
      )
      if (!r || r.pt_user_id !== ptId || r.status !== 'pending') throw new Error('Richiesta in attesa non trovata. Usa richieste_collegamento per gli ID.')
      if (r.requested_by === ptId) throw new Error("È un invito mandato da te: deve rispondere l'atleta.")
      await (a.accetta ? app.acceptConnection(r.id) : app.rejectConnection(r.id))
      return { id: r.id, esito: a.accetta ? 'accettata' : 'rifiutata' }
    }),
  )

  server.registerTool(
    'termina_collegamento',
    {
      title: 'Termina collegamento',
      description:
        "Chiude il rapporto tra il PT e un atleta di cui è titolare: l'atleta non è più un suo atleta attivo e i suoi pacchetti con questo PT vengono chiusi. Lo storico resta consultabile. Non si annulla da qui. Chiedi sempre conferma al PT, dicendogli il nome dell'atleta, prima di usarlo. Richiede la scrittura attiva.",
      annotations: { ...DELETE, openWorldHint: true },
      inputSchema: { atleta_id: uuid },
    },
    write('termina_collegamento', 'pt_atleta_connections', async ({ atleta_id }: { atleta_id: string }) => {
      const conn = await ownConnection(atleta_id)
      await app.terminateConnection(conn.id)
      return { id: conn.id, atleta_id, terminato: true }
    }),
  )

  server.registerTool(
    'cerca_colleghi',
    {
      title: 'Cerca colleghi',
      description: 'Cerca altri Professionisti a cui cedere un atleta o da aggiungere come collaboratori. Restituisce gli ID da usare in cedi_atleta e assegna_collaboratore.',
      annotations: READ,
      inputSchema: { testo: z.string().trim().min(2).max(80).optional().describe('Nome o email') },
    },
    run(async ({ testo }: { testo?: string }) => app.searchPTsForTransfer(testo)),
  )

  server.registerTool(
    'collaborazioni',
    {
      title: 'Collaborazioni',
      description: 'Atleti che il PT ha ceduto a colleghi (con indicazione se richiamabili) e atleti ricevuti da colleghi.',
      annotations: READ,
      inputSchema: {},
    },
    run(async () => {
      const [ceduti, ricevuti] = await Promise.all([app.getCededAthletes(), app.getReceivedAthletes()])
      return { ceduti, ricevuti }
    }),
  )

  server.registerTool(
    'cedi_atleta',
    {
      title: 'Cedi atleta',
      description:
        "Cede a un collega un atleta di cui il PT è titolare (ID del collega da cerca_colleghi). Il collega lo segue al posto suo; il PT può richiamarlo con richiama_atleta. Chiedi sempre conferma al PT, dicendogli i due nomi, prima di usarlo. Richiede la scrittura attiva.",
      annotations: NOTIFIES,
      inputSchema: { atleta_id: uuid, collega_id: uuid, note: nota.optional() },
    },
    write('cedi_atleta', 'pt_atleta_connections', async (a: { atleta_id: string; collega_id: string; note?: string }) => {
      await ownConnection(a.atleta_id)
      await app.transferAthleteToPt({ atletaUserId: a.atleta_id, toPtUserId: a.collega_id, notes: a.note })
      return { id: a.atleta_id, ceduto_a: a.collega_id }
    }),
  )

  server.registerTool(
    'richiama_atleta',
    {
      title: 'Richiama atleta',
      description: 'Riprende un atleta che il PT aveva ceduto a un collega (vedi collaborazioni). Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.',
      annotations: NOTIFIES,
      inputSchema: { atleta_id: uuid, note: nota.optional() },
    },
    write('richiama_atleta', 'pt_atleta_connections', async (a: { atleta_id: string; note?: string }) => {
      await app.recallAthleteFromTransfer({ atletaUserId: a.atleta_id, notes: a.note })
      return { id: a.atleta_id, richiamato: true }
    }),
  )

  server.registerTool(
    'assegna_collaboratore',
    {
      title: 'Assegna collaboratore',
      description:
        "Aggiunge un collega come collaboratore su un atleta di cui il PT è titolare: il collega può seguirlo, il PT resta titolare (ID del collega da cerca_colleghi). Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.",
      annotations: NOTIFIES,
      inputSchema: { atleta_id: uuid, collega_id: uuid, note: nota.optional() },
    },
    write('assegna_collaboratore', 'pt_atleta_connections', async (a: { atleta_id: string; collega_id: string; note?: string }) => {
      await ownConnection(a.atleta_id)
      await app.assignAthleteToCollaborators({ atletaUserId: a.atleta_id, collaboratorPtIds: [a.collega_id], notes: a.note })
      return { id: a.atleta_id, collaboratore: a.collega_id }
    }),
  )

  server.registerTool(
    'revoca_collaboratore',
    {
      title: 'Revoca collaboratore',
      description: 'Toglie a un collega il ruolo di collaboratore su un atleta del PT. Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.',
      annotations: { ...DELETE, openWorldHint: true },
      inputSchema: { atleta_id: uuid, collega_id: uuid },
    },
    write('revoca_collaboratore', 'pt_atleta_connections', async (a: { atleta_id: string; collega_id: string }) => {
      await ownConnection(a.atleta_id)
      await app.revokeAthleteCollaborator({ atletaUserId: a.atleta_id, collaboratorPtId: a.collega_id })
      return { id: a.atleta_id, revocato: a.collega_id }
    }),
  )
}
