import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import type { McpServer } from 'npm:@modelcontextprotocol/sdk@1.25.3/server/mcp.js'
import { z } from 'npm:zod@^4.1.13'
import {
  CATEGORIE_ESERCIZI,
  GRUPPI_MUSCOLARI,
  LIVELLI_ESERCIZIO,
  LIVELLI_SCHEDA,
  RUOLI_SCHEDA,
  PROTOCOLLI,
  programRows,
  protocolBlockRow,
  templateExerciseRow,
  type ProgrammaInput,
  type VoceScheda,
} from './catalog.ts'

// =====================================================
// Catalogo del PT via MCP: archivio esercizi, schede, programmi.
// Lettura sempre; scrittura solo se il PT l'ha attivata (pt_profiles.mcp_write_enabled)
// e sempre registrata in audit_logs. Nessun atleta viene toccato da questi strumenti
// (assegnazioni e atleti: athleteTools.ts).
// =====================================================

/** The site's data layer (src/lib/api, bundled in app.gen.js) bound to this request's client: see appEntry.ts. */
// deno-lint-ignore no-explicit-any
export type App = Record<string, any>
export type Ctx = { db: SupabaseClient; ptId: string; clientId: string | null; app: App }
type ToolResult = { content: Array<{ type: 'text'; text: string }>; isError?: boolean }
export type Run = <A>(fn: (args: A) => Promise<unknown>) => (args: A) => Promise<ToolResult>

export const READ = { readOnlyHint: true }
export const WRITE = { readOnlyHint: false, destructiveHint: false }
export const DELETE = { readOnlyHint: false, destructiveHint: true }

const WRITE_OFF =
  'Scrittura non attiva. Il PT deve attivarla in Livelapp: Impostazioni → Visibilità → "Assistenti IA: permetti modifiche".'

const uuid = z.string().uuid()
const titolo = z.string().trim().min(2).max(120)
const testoLungo = z.string().max(4000)

const esercizioScheda = z.object({
  esercizio_id: uuid,
  serie: z.number().int().min(1).max(20),
  ripetizioni: z.number().int().min(1).max(1000).optional(),
  ripetizioni_max: z.number().int().min(1).max(1000).optional().describe('Per un intervallo, es. 8-10'),
  secondi: z.number().int().min(1).max(7200).optional().describe('Esercizio a tempo, in alternativa alle ripetizioni'),
  carico_kg: z.number().min(0).max(1000).optional().describe('Assente o 0 = corpo libero'),
  recupero_secondi: z.number().int().min(0).max(3600).optional().describe('Default 60'),
  tempo: z.string().regex(/^[0-9xX]{4}$/).optional().describe('Cadenza: 4 caratteri (cifre o X), es. 3010'),
  note: z.string().max(1000).optional(),
})
const secondi = z.number().int().min(0).max(7200)
const bloccoProtocollo = z.object({
  protocollo: z.enum(PROTOCOLLI),
  nome: z.string().trim().min(1).max(80).optional().describe('Nome del blocco; default: nome del protocollo'),
  esercizi: z
    .array(
      z.object({
        esercizio_id: uuid,
        ripetizioni: z.number().int().min(1).max(1000).optional(),
        secondi: z.number().int().min(1).max(7200).optional(),
        carico_kg: z.number().min(0).max(1000).optional(),
        note: z.string().max(1000).optional(),
      }),
    )
    .min(1)
    .max(12),
  serie: z.number().int().min(1).max(20).optional().describe('Serie (SUPERSET, LADDER, TOP_SET_BACKOFF…)'),
  recupero_secondi: secondi.optional(),
  round: z.number().int().min(1).max(100).optional().describe('Giri (EMOM, TABATA, HIIT, RXT)'),
  durata_minuti: z.number().int().min(1).max(180).optional().describe('Durata totale (AMRAP, EMOM)'),
  lavoro_secondi: secondi.optional().describe('Durata di un giro EMOM o del lavoro in TABATA/HIIT'),
  pausa_esercizi_secondi: secondi.optional(),
  pausa_giri_secondi: secondi.optional(),
  scala: z.array(z.number().int().min(1).max(1000)).max(20).optional().describe('LADDER: es. [1,2,3,4]; DEAD_LADDER e RUNNING_TOTAL: un solo numero'),
  back_off: z
    .object({
      serie: z.number().int().min(1).max(20),
      ripetizioni: z.number().int().min(1).max(1000),
      percentuale: z.number().min(1).max(99),
    })
    .optional()
    .describe('Solo TOP_SET_BACKOFF'),
})
const esercizi = z
  .array(z.union([esercizioScheda, bloccoProtocollo]))
  .min(1)
  .max(60)
  .describe('Nell\'ordine di esecuzione. Ogni voce è un esercizio a serie standard oppure un blocco protocollo (ha il campo `protocollo`).')

const campiEsercizio = {
  categoria: z.enum(CATEGORIE_ESERCIZI),
  gruppi_muscolari: z.array(z.enum(GRUPPI_MUSCOLARI)).max(14),
  livello: z.enum(LIVELLI_ESERCIZIO),
  descrizione: testoLungo,
  istruzioni: testoLungo,
  video_url: z.string().url().startsWith('https://').max(500),
}
const campiScheda = {
  descrizione: testoLungo,
  categoria: z.string().max(60),
  livello: z.enum(LIVELLI_SCHEDA),
  gruppi_muscolari: z.array(z.enum(GRUPPI_MUSCOLARI)).max(14),
  tag: z.array(z.string().max(30)).max(10),
}

type Res<T> = { data: T; error: { message: string } | null }
export function must<T>(r: Res<T>): T {
  if (r.error) throw new Error(r.error.message)
  return r.data
}
/** For `.single()` writes: the row, never null. */
export function one<T>(r: Res<T>): NonNullable<T> {
  const row = must(r)
  if (!row) throw new Error('Operazione non riuscita: nessuna riga restituita.')
  return row
}
/** Drops undefined values, so an update touches only the fields the caller sent. */
export function defined(o: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))
}

/** Write tool: opt-in check before, audit row after. `fn` returns at least the id it touched. */
export function writeGate({ db, ptId, clientId }: Ctx, run: Run) {
  return <A,>(tool: string, resource: string, fn: (args: A) => Promise<{ id: string }>) =>
    run(async (args: A) => {
      const pt = must(await db.from('pt_profiles').select('mcp_write_enabled').eq('user_id', ptId).maybeSingle())
      if (!pt?.mcp_write_enabled) throw new Error(WRITE_OFF)
      const result = await fn(args)
      const { error } = await db.from('audit_logs').insert({
        user_id: ptId,
        action: `mcp.${tool}`,
        resource,
        resource_id: result.id,
        details: { client_id: clientId },
      })
      if (error) console.error(`audit_logs mcp.${tool}: ${error.message}`)
      return result
    })
}

export function registerCatalogTools(server: McpServer, ctx: Ctx, run: Run) {
  const { db, ptId, app } = ctx
  const write = writeGate(ctx, run)

  /** Refuses a second own row with the same name (case-insensitive), pointing at the existing one. */
  async function assertNewName(table: string, column: string, owner: string, value: string, what: string) {
    const exact = value.trim().replace(/[\\%_]/g, '\\$&')
    const rows = must(await db.from(table).select('id').eq(owner, ptId).ilike(column, exact).limit(1))
    if (rows?.length) throw new Error(`Hai già ${what} con questo nome (id ${rows[0].id}). Usa quello o scegli un altro nome.`)
  }

  async function ownExercise(id: string) {
    const e = must(await db.from('exercises').select('id, name, created_by').eq('id', id).maybeSingle())
    if (!e) throw new Error('Esercizio non trovato. Usa cerca_esercizi per gli ID.')
    if (e.created_by !== ptId) throw new Error('Puoi modificare o eliminare solo gli esercizi creati da te.')
    return e
  }

  async function ownTemplates(ids: string[]) {
    const unique = [...new Set(ids)]
    const rows =
      must(await db.from('workout_templates').select('id, title, template_role').eq('pt_user_id', ptId).in('id', unique)) ?? []
    const missing = unique.filter((id) => !rows.some((r) => r.id === id))
    if (missing.length) throw new Error(`Schede non trovate tra le tue: ${missing.join(', ')}. Usa elenca_schede per gli ID.`)
    return rows
  }

  /** RLS decides which exercises the PT can see (public, own, shared catalogs). */
  async function exerciseNames(ids: string[]) {
    const unique = [...new Set(ids)]
    const rows = must(await db.from('exercises').select('id, name').in('id', unique)) ?? []
    const missing = unique.filter((id) => !rows.some((r) => r.id === id))
    if (missing.length) throw new Error(`Esercizi non trovati nell'archivio: ${missing.join(', ')}. Usa cerca_esercizi per gli ID.`)
    return new Map(rows.map((r) => [r.id as string, r.name as string]))
  }

  /** `template_exercises` rows for a sheet: standard exercises and protocol blocks, in the given order. */
  async function sheetRows(voci: VoceScheda[]) {
    const names = await exerciseNames(voci.flatMap((v) => ('protocollo' in v ? v.esercizi.map((e) => e.esercizio_id) : [v.esercizio_id])))
    return voci.map((v, i) =>
      'protocollo' in v
        ? protocolBlockRow(v, i, app.PROTOCOL_REGISTRY[v.protocollo].label, (id) => names.get(id)!, app.buildProtocolParams)
        : templateExerciseRow(v, i),
    )
  }

  async function usedIn(table: string, exerciseId: string) {
    const { count, error } = await db.from(table).select('*', { count: 'exact', head: true }).eq('exercise_id', exerciseId)
    if (error) throw new Error(error.message)
    return count ?? 0
  }

  // ------------------------------------------------------------ lettura

  server.registerTool(
    'cerca_esercizi',
    {
      title: 'Cerca esercizi',
      description:
        "Cerca nell'archivio esercizi visibile al PT (pubblici, propri, cataloghi condivisi). `mio` = creato dal PT, quindi modificabile. Usa gli ID per comporre le schede.",
      annotations: READ,
      inputSchema: {
        testo: z.string().trim().min(2).max(80).optional().describe('Parte del nome'),
        categoria: z.enum(CATEGORIE_ESERCIZI).optional(),
        solo_miei: z.boolean().default(false),
        limite: z.number().int().min(1).max(100).default(30),
      },
    },
    run(async (a: { testo?: string; categoria?: string; solo_miei: boolean; limite: number }) => {
      let q = db
        .from('exercises')
        .select('id, name, category, muscle_groups, difficulty_level, created_by')
        .order('name')
        .limit(a.limite)
      if (a.testo) q = q.ilike('name', `%${a.testo}%`)
      if (a.categoria) q = q.eq('category', a.categoria)
      if (a.solo_miei) q = q.eq('created_by', ptId)
      return (must(await q) ?? []).map(({ created_by, ...e }) => ({ ...e, mio: created_by === ptId }))
    }),
  )

  server.registerTool(
    'elenca_schede',
    {
      title: 'Elenca schede',
      description:
        'Schede (template di allenamento) del PT, dalla più recente: titolo, livello, ruolo (main, warmup, cooldown) e numero di esercizi.',
      annotations: READ,
      inputSchema: { testo: z.string().trim().min(2).max(80).optional().describe('Parte del titolo') },
    },
    run(async (a: { testo?: string }) => {
      let q = db
        .from('workout_templates')
        .select(
          'id, title, category, difficulty_level, estimated_duration, template_kind, template_role, tags, updated_at, template_exercises ( count )',
        )
        .eq('pt_user_id', ptId)
        .order('updated_at', { ascending: false })
        .limit(200)
      if (a.testo) q = q.ilike('title', `%${a.testo}%`)
      return must(await q)
    }),
  )

  server.registerTool(
    'dettaglio_scheda',
    {
      title: 'Dettaglio scheda',
      description: 'Una scheda del PT con blocchi ed esercizi prescritti (serie, ripetizioni, recuperi, protocollo).',
      annotations: READ,
      inputSchema: { scheda_id: uuid },
    },
    run(async ({ scheda_id }: { scheda_id: string }) => {
      const scheda = must(
        await db
          .from('workout_templates')
          .select(
            'id, title, description, category, difficulty_level, estimated_duration, muscle_groups, tags, template_kind, template_role, warmup_template_id, cooldown_template_id',
          )
          .eq('id', scheda_id)
          .eq('pt_user_id', ptId)
          .maybeSingle(),
      )
      if (!scheda) throw new Error('Scheda non trovata tra le tue. Usa elenca_schede per gli ID.')
      const [blocks, exercises] = await Promise.all([
        db.from('template_blocks').select('id, name, type, order_index, params, info_note').eq('template_id', scheda_id).order('order_index'),
        db
          .from('template_exercises')
          .select(
            'id, block_id, order_index, sets, reps_min, reps_max, rest_seconds, prescribed_duration_seconds, tempo, notes, sets_data, protocol_type, protocol_name, protocol_params, exercises ( id, name, category )',
          )
          .eq('template_id', scheda_id)
          .order('order_index'),
      ])
      return { scheda, blocchi: must(blocks), esercizi: must(exercises) }
    }),
  )

  server.registerTool(
    'elenca_programmi',
    {
      title: 'Elenca programmi',
      description:
        'Programmi multi-settimana del PT (non archiviati) con le schede che li compongono. `recurring`: le schede ruotano sui giorni attivi; `day_by_day`: ogni scheda ha il suo giorno (day_offset, 0 = lunedì della prima settimana).',
      annotations: READ,
      inputSchema: {},
    },
    run(async () =>
      must(
        await db
          .from('workout_programs')
          .select(
            'id, name, description, notes, duration_weeks, frequency_per_week, active_days, mode, updated_at, program_schedules ( template_id, order_index, day_offset, workout_templates ( title ) )',
          )
          .eq('pt_user_id', ptId)
          .eq('is_archived', false)
          .order('updated_at', { ascending: false })
          .limit(100),
      ),
    ),
  )

  // ------------------------------------------------------------ scrittura: esercizi

  server.registerTool(
    'crea_esercizio',
    {
      title: 'Crea esercizio',
      description:
        "Crea un esercizio privato nell'archivio del PT. Prima controlla con cerca_esercizi che non esista già. Richiede la scrittura attiva.",
      annotations: WRITE,
      inputSchema: {
        nome: titolo,
        categoria: campiEsercizio.categoria,
        gruppi_muscolari: campiEsercizio.gruppi_muscolari.default([]),
        livello: campiEsercizio.livello.default('nessuno'),
        descrizione: campiEsercizio.descrizione.optional(),
        istruzioni: campiEsercizio.istruzioni.optional(),
        video_url: campiEsercizio.video_url.optional(),
      },
    },
    write(
      'crea_esercizio',
      'exercises',
      async (a: {
        nome: string
        categoria: string
        gruppi_muscolari: string[]
        livello: string
        descrizione?: string
        istruzioni?: string
        video_url?: string
      }) => {
        await assertNewName('exercises', 'name', 'created_by', a.nome, 'un esercizio')
        return one(
          await db
            .from('exercises')
            .insert({
              name: a.nome,
              category: a.categoria,
              muscle_groups: a.gruppi_muscolari,
              difficulty_level: a.livello,
              description: a.descrizione ?? null,
              instructions: a.istruzioni ?? null,
              video_url: a.video_url ?? null,
              is_public: false,
              created_by: ptId,
            })
            .select('id, name')
            .single(),
        )
      },
    ),
  )

  server.registerTool(
    'modifica_esercizio',
    {
      title: 'Modifica esercizio',
      description: 'Modifica un esercizio creato dal PT: cambia solo i campi indicati. Richiede la scrittura attiva.',
      annotations: WRITE,
      inputSchema: {
        esercizio_id: uuid,
        nome: titolo.optional(),
        categoria: campiEsercizio.categoria.optional(),
        gruppi_muscolari: campiEsercizio.gruppi_muscolari.optional(),
        livello: campiEsercizio.livello.optional(),
        descrizione: campiEsercizio.descrizione.optional(),
        istruzioni: campiEsercizio.istruzioni.optional(),
        video_url: campiEsercizio.video_url.optional(),
      },
    },
    write(
      'modifica_esercizio',
      'exercises',
      async (a: {
        esercizio_id: string
        nome?: string
        categoria?: string
        gruppi_muscolari?: string[]
        livello?: string
        descrizione?: string
        istruzioni?: string
        video_url?: string
      }) => {
        const current = await ownExercise(a.esercizio_id)
        const patch = defined({
          name: a.nome,
          category: a.categoria,
          muscle_groups: a.gruppi_muscolari,
          difficulty_level: a.livello,
          description: a.descrizione,
          instructions: a.istruzioni,
          video_url: a.video_url,
        })
        if (!Object.keys(patch).length) throw new Error('Indica almeno un campo da modificare.')
        if (a.nome && a.nome.toLowerCase() !== current.name.trim().toLowerCase()) {
          await assertNewName('exercises', 'name', 'created_by', a.nome, 'un esercizio')
        }
        return one(await db.from('exercises').update(patch).eq('id', a.esercizio_id).select('id, name').single())
      },
    ),
  )

  server.registerTool(
    'elimina_esercizio',
    {
      title: 'Elimina esercizio',
      description:
        'Elimina definitivamente un esercizio creato dal PT. Rifiuta se è usato in una scheda, in un corso o in allenamenti assegnati. Richiede la scrittura attiva.',
      annotations: DELETE,
      inputSchema: { esercizio_id: uuid },
    },
    write('elimina_esercizio', 'exercises', async ({ esercizio_id }: { esercizio_id: string }) => {
      const e = await ownExercise(esercizio_id)
      // The DB would cascade the delete into sheets and assigned workouts: refuse instead.
      if (await usedIn('template_exercises', esercizio_id)) throw new Error('Esercizio usato in una scheda: toglilo prima dalla scheda.')
      if (await usedIn('pt_course_step_exercises', esercizio_id)) throw new Error('Esercizio usato in un corso: toglilo prima dal corso.')
      if (await usedIn('workout_exercises', esercizio_id)) throw new Error('Esercizio usato in allenamenti già assegnati: non si può eliminare.')
      must(await db.from('exercises').delete().eq('id', esercizio_id))
      return { id: e.id, name: e.name, eliminato: true }
    }),
  )

  // ------------------------------------------------------------ scrittura: schede

  server.registerTool(
    'crea_scheda',
    {
      title: 'Crea scheda',
      description:
        "Crea una scheda (template) del PT, nell'ordine dato: esercizi a serie standard e blocchi protocollo (EMOM, AMRAP, SUPERSET, TABATA, HIIT, LADDER, DEAD_LADDER, RXT, RUNNING_TOTAL, RAMPING, TOP_SET_BACKOFF). Non la assegna a nessun atleta. Richiede la scrittura attiva.",
      annotations: WRITE,
      inputSchema: {
        titolo,
        descrizione: campiScheda.descrizione.optional(),
        categoria: campiScheda.categoria.optional(),
        livello: campiScheda.livello.default('nessuno'),
        gruppi_muscolari: campiScheda.gruppi_muscolari.default([]),
        tag: campiScheda.tag.default([]),
        ruolo: z.enum(['principale', 'riscaldamento', 'defaticamento']).default('principale'),
        esercizi,
      },
    },
    write(
      'crea_scheda',
      'workout_templates',
      async (a: {
        titolo: string
        descrizione?: string
        categoria?: string
        livello: string
        gruppi_muscolari: string[]
        tag: string[]
        ruolo: keyof typeof RUOLI_SCHEDA
        esercizi: VoceScheda[]
      }) => {
        const rows = await sheetRows(a.esercizi)
        await assertNewName('workout_templates', 'title', 'pt_user_id', a.titolo, 'una scheda')
        const scheda = one(
          await db
            .from('workout_templates')
            .insert({
              pt_user_id: ptId,
              title: a.titolo,
              description: a.descrizione ?? null,
              category: a.categoria ?? null,
              difficulty_level: a.livello,
              estimated_duration: null,
              muscle_groups: a.gruppi_muscolari,
              tags: a.tag,
              template_kind: 'libera',
              template_role: RUOLI_SCHEDA[a.ruolo],
              is_public: false,
            })
            .select('id, title')
            .single(),
        )
        const { error } = await db.from('template_exercises').insert(rows.map((r) => ({ ...r, template_id: scheda.id })))
        if (error) {
          await db.from('workout_templates').delete().eq('id', scheda.id)
          throw new Error(`Esercizi della scheda: ${error.message}`)
        }
        await app.syncTemplateEstimatedDuration(scheda.id).catch(() => null)
        return { ...scheda, voci: rows.length }
      },
    ),
  )

  server.registerTool(
    'modifica_scheda',
    {
      title: 'Modifica scheda',
      description:
        "Modifica una scheda del PT: cambia solo i campi indicati. Se passi `esercizi`, sostituisce l'intero elenco (leggi prima dettaglio_scheda). Se la scheda contiene già dei protocolli serve sostituisci_protocolli: true, perché le loro impostazioni fatte dall'app vanno perse; non ammesso se usa i blocchi a circuito dell'editor. Non cambia gli allenamenti già assegnati. Richiede la scrittura attiva.",
      annotations: WRITE,
      inputSchema: {
        scheda_id: uuid,
        titolo: titolo.optional(),
        descrizione: campiScheda.descrizione.optional(),
        categoria: campiScheda.categoria.optional(),
        livello: campiScheda.livello.optional(),
        gruppi_muscolari: campiScheda.gruppi_muscolari.optional(),
        tag: campiScheda.tag.optional(),
        esercizi: esercizi.optional(),
        sostituisci_protocolli: z.boolean().default(false),
      },
    },
    write(
      'modifica_scheda',
      'workout_templates',
      async (a: {
        scheda_id: string
        titolo?: string
        descrizione?: string
        categoria?: string
        livello?: string
        gruppi_muscolari?: string[]
        tag?: string[]
        esercizi?: VoceScheda[]
        sostituisci_protocolli: boolean
      }) => {
        const [current] = await ownTemplates([a.scheda_id])
        const patch = defined({
          title: a.titolo,
          description: a.descrizione,
          category: a.categoria,
          difficulty_level: a.livello,
          muscle_groups: a.gruppi_muscolari,
          tags: a.tag,
        })
        if (!Object.keys(patch).length && !a.esercizi) throw new Error('Indica almeno un campo da modificare.')
        if (a.titolo && a.titolo.toLowerCase() !== current.title.trim().toLowerCase()) {
          await assertNewName('workout_templates', 'title', 'pt_user_id', a.titolo, 'una scheda')
        }

        let oldIds: string[] = []
        let rows: Awaited<ReturnType<typeof sheetRows>> = []
        if (a.esercizi) {
          rows = await sheetRows(a.esercizi)
          const old = must(await db.from('template_exercises').select('id, protocol_type, block_id').eq('template_id', a.scheda_id)) ?? []
          if (old.some((o) => o.block_id)) {
            throw new Error("La scheda usa i blocchi a circuito dell'editor: modifica gli esercizi dall'app.")
          }
          if (!a.sostituisci_protocolli && old.some((o) => o.protocol_type !== 'SET')) {
            throw new Error('La scheda contiene protocolli: per riscriverli passa sostituisci_protocolli: true (le impostazioni fatte dall\'app vanno perse).')
          }
          oldIds = old.map((o) => o.id)
        }

        if (Object.keys(patch).length) must(await db.from('workout_templates').update(patch).eq('id', a.scheda_id))
        if (a.esercizi) {
          // New rows first: if the insert fails the sheet keeps its old exercises.
          must(await db.from('template_exercises').insert(rows.map((r) => ({ ...r, template_id: a.scheda_id }))))
          if (oldIds.length) must(await db.from('template_exercises').delete().in('id', oldIds))
          await app.syncTemplateEstimatedDuration(a.scheda_id).catch(() => null)
        }
        return { id: a.scheda_id, title: a.titolo ?? current.title, ...(a.esercizi ? { voci: rows.length } : {}) }
      },
    ),
  )

  // ------------------------------------------------------------ scrittura: programmi

  server.registerTool(
    'crea_programma',
    {
      title: 'Crea programma',
      description:
        'Crea un programma multi-settimana con schede principali del PT. `ricorrente`: le schede ruotano, in ordine, sui giorni_attivi. `giorno_per_giorno`: ogni scheda ha settimana (da 1) e giorno (1 = lunedì … 7 = domenica). Non lo assegna a nessun atleta. Richiede la scrittura attiva.',
      annotations: WRITE,
      inputSchema: {
        nome: titolo,
        descrizione: testoLungo.optional(),
        note: testoLungo.optional(),
        durata_settimane: z.number().int().min(1).max(52),
        modalita: z.enum(['ricorrente', 'giorno_per_giorno']),
        giorni_attivi: z.array(z.number().int().min(1).max(7)).max(7).optional(),
        schede: z
          .array(
            z.object({
              scheda_id: uuid,
              settimana: z.number().int().min(1).max(52).optional(),
              giorno: z.number().int().min(1).max(7).optional(),
            }),
          )
          .min(1)
          .max(200),
      },
    },
    write('crea_programma', 'workout_programs', async (a: ProgrammaInput) => {
      const { program, schedules } = programRows(a, ptId)
      const templates = await ownTemplates(a.schede.map((s) => s.scheda_id))
      const routine = templates.find((t) => t.template_role !== 'main')
      if (routine) throw new Error(`"${routine.title}" è un riscaldamento/defaticamento: nei programmi vanno schede principali.`)
      await assertNewName('workout_programs', 'name', 'pt_user_id', a.nome, 'un programma')

      const created = one(await db.from('workout_programs').insert(program).select('id, name').single())
      const { error } = await db.from('program_schedules').insert(schedules.map((s) => ({ ...s, program_id: created.id })))
      if (error) {
        await db.from('workout_programs').delete().eq('id', created.id)
        throw new Error(`Schede del programma: ${error.message}`)
      }
      return { ...created, schede: schedules.length }
    }),
  )
}
