import type { McpServer } from 'npm:@modelcontextprotocol/sdk@1.25.3/server/mcp.js'
import { z } from 'npm:zod@^4.1.13'
import { giorno } from './catalog.ts'
import { READ, WRITE, must, writeGate, type Ctx, type Run } from './catalogTools.ts'

// =====================================================
// Nutrizione e corsi del PT via MCP. La logica è quella del sito (ctx.app, vedi appEntry.ts);
// la scrittura richiede l'opt-in del PT e va in audit_logs.
// =====================================================

const uuid = z.string().uuid()
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato data: AAAA-MM-GG')
const titolo = z.string().trim().min(2).max(120)
const NOTIFIES = { ...WRITE, openWorldHint: true }
const LIVELLI_CORSO = { principiante: 'beginner', intermedio: 'intermediate', avanzato: 'advanced' } as const

export function registerContentTools(
  server: McpServer,
  ctx: Ctx,
  run: Run,
  assertMyAthlete: (ctx: Ctx, atletaId: string) => Promise<void>,
) {
  const { db, ptId, app } = ctx
  const write = writeGate(ctx, run)

  async function ownCourse(id: string) {
    const c = must(await db.from('pt_courses').select('id, title, status').eq('id', id).eq('pt_user_id', ptId).maybeSingle())
    if (!c) throw new Error('Corso non trovato tra i tuoi. Usa elenca_corsi per gli ID.')
    return c
  }

  // ------------------------------------------------------------ nutrizione

  server.registerTool(
    'piani_nutrizione_atleta',
    {
      title: 'Piani nutrizionali atleta',
      description: 'Piani nutrizionali di un atleta (calorie e macro giornalieri), dal più recente; `is_active` indica quello in uso.',
      annotations: READ,
      inputSchema: { atleta_id: uuid },
    },
    run(async ({ atleta_id }: { atleta_id: string }) => {
      await assertMyAthlete(ctx, atleta_id)
      return app.listNutritionPlansForAtleta(atleta_id)
    }),
  )

  server.registerTool(
    'diario_alimentare_atleta',
    {
      title: 'Diario alimentare atleta',
      description: 'Cosa ha registrato un atleta nel diario alimentare in un giorno: pasti, grammi e macro.',
      annotations: READ,
      inputSchema: { atleta_id: uuid, giorno: day },
    },
    run(async (a: { atleta_id: string; giorno: string }) => {
      giorno(a.giorno)
      await assertMyAthlete(ctx, a.atleta_id)
      return app.listDiaryEntries(a.atleta_id, a.giorno)
    }),
  )

  server.registerTool(
    'crea_piano_nutrizione',
    {
      title: 'Crea piano nutrizionale',
      description:
        "Crea per un atleta un piano con obiettivi giornalieri di calorie e macronutrienti. Con attiva: true diventa subito il piano in uso (sostituisce quello attivo) e l'atleta lo vede. I numeri li decide il PT: non proporli tu. Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.",
      annotations: NOTIFIES,
      inputSchema: {
        atleta_id: uuid,
        titolo: titolo.optional(),
        note: z.string().trim().max(2000).optional(),
        kcal: z.number().int().min(500).max(10000),
        proteine_g: z.number().min(0).max(1000),
        carboidrati_g: z.number().min(0).max(2000),
        grassi_g: z.number().min(0).max(1000),
        attiva: z.boolean().default(false),
      },
    },
    write(
      'crea_piano_nutrizione',
      'nutrition_plans',
      async (a: {
        atleta_id: string
        titolo?: string
        note?: string
        kcal: number
        proteine_g: number
        carboidrati_g: number
        grassi_g: number
        attiva: boolean
      }) => {
        await assertMyAthlete(ctx, a.atleta_id)
        const plan = await app.createNutritionPlan({
          atletaUserId: a.atleta_id,
          ptUserId: ptId,
          title: a.titolo,
          notes: a.note ?? null,
          dailyKcal: a.kcal,
          proteinG: a.proteine_g,
          carbsG: a.carboidrati_g,
          fatG: a.grassi_g,
          activate: a.attiva,
        })
        return { id: plan.id as string, title: plan.title, is_active: plan.is_active }
      },
    ),
  )

  server.registerTool(
    'attiva_piano_nutrizione',
    {
      title: 'Attiva piano nutrizionale',
      description:
        "Rende attivo un piano nutrizionale creato dal PT (ID da piani_nutrizione_atleta): sostituisce quello in uso dell'atleta. Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.",
      annotations: NOTIFIES,
      inputSchema: { piano_id: uuid },
    },
    write('attiva_piano_nutrizione', 'nutrition_plans', async ({ piano_id }: { piano_id: string }) => {
      const plan = must(await db.from('nutrition_plans').select('id, pt_user_id').eq('id', piano_id).maybeSingle())
      if (!plan || plan.pt_user_id !== ptId) throw new Error('Piano non trovato tra quelli creati da te.')
      const active = await app.activateNutritionPlan(piano_id)
      return { id: piano_id, is_active: active?.is_active ?? true }
    }),
  )

  // ------------------------------------------------------------ corsi

  server.registerTool(
    'elenca_corsi',
    {
      title: 'Elenca corsi',
      description: 'Corsi del PT con stato (draft, published, archived), numero di step e iscritti.',
      annotations: READ,
      inputSchema: {},
    },
    run(async () => app.listPTCourses(ptId)),
  )

  server.registerTool(
    'crea_corso',
    {
      title: 'Crea corso',
      description:
        'Crea un corso del PT in bozza (non visibile agli atleti finché non lo pubblichi). Senza prezzo è gratuito. Poi aggiungi gli step con aggiungi_step_corso. Richiede la scrittura attiva.',
      annotations: WRITE,
      inputSchema: {
        titolo,
        descrizione: z.string().trim().max(4000).optional(),
        livello: z.enum(['principiante', 'intermedio', 'avanzato']).default('principiante'),
        categoria: z.string().trim().max(60).optional(),
        esercizio_obiettivo: z.string().trim().max(120).optional().describe('Es. "Muscle up"'),
        step_in_sequenza: z.boolean().default(false).describe("L'atleta deve completare gli step in ordine"),
        prezzo: z.number().min(0).max(10000).optional().describe('In euro; assente o 0 = gratuito'),
      },
    },
    write(
      'crea_corso',
      'pt_courses',
      async (a: {
        titolo: string
        descrizione?: string
        livello: keyof typeof LIVELLI_CORSO
        categoria?: string
        esercizio_obiettivo?: string
        step_in_sequenza: boolean
        prezzo?: number
      }) => {
        const course = await app.createCourse({
          ptUserId: ptId,
          title: a.titolo,
          description: a.descrizione,
          difficulty_level: LIVELLI_CORSO[a.livello],
          category: a.categoria,
          target_exercise: a.esercizio_obiettivo,
          requires_sequential_steps: a.step_in_sequenza,
          is_free: !a.prezzo,
          price: a.prezzo,
        })
        return { id: course.id as string, title: course.title, status: course.status }
      },
    ),
  )

  server.registerTool(
    'aggiungi_step_corso',
    {
      title: 'Aggiungi step a un corso',
      description:
        'Aggiunge in fondo a un corso del PT uno step: di tipo esercizi (con la lista di esercizi da svolgere) oppure video (con il link). Richiede la scrittura attiva.',
      annotations: WRITE,
      inputSchema: {
        corso_id: uuid,
        titolo,
        descrizione: z.string().trim().max(4000).optional(),
        tipo: z.enum(['esercizi', 'video']).default('esercizi'),
        video_url: z.string().url().startsWith('https://').max(500).optional().describe('Solo per tipo video'),
        durata_video_minuti: z.number().int().min(1).max(600).optional(),
        esercizi: z
          .array(
            z.object({
              esercizio_id: uuid,
              serie: z.number().int().min(1).max(20).default(3),
              ripetizioni: z.string().trim().min(1).max(20).default('8-12').describe('Testo libero, es. "10" o "8-12"'),
              recupero_secondi: z.number().int().min(0).max(3600).default(60),
              note: z.string().trim().max(1000).optional(),
            }),
          )
          .max(30)
          .default([])
          .describe('Solo per tipo esercizi'),
      },
    },
    write(
      'aggiungi_step_corso',
      'pt_course_steps',
      async (a: {
        corso_id: string
        titolo: string
        descrizione?: string
        tipo: 'esercizi' | 'video'
        video_url?: string
        durata_video_minuti?: number
        esercizi: Array<{ esercizio_id: string; serie: number; ripetizioni: string; recupero_secondi: number; note?: string }>
      }) => {
        await ownCourse(a.corso_id)
        if (a.tipo === 'video' && !a.video_url) throw new Error('Per uno step video indica video_url.')
        if (a.tipo === 'video' && a.esercizi.length) throw new Error('Uno step video non ha esercizi: usa tipo esercizi.')
        const ids = [...new Set(a.esercizi.map((e) => e.esercizio_id))]
        if (ids.length) {
          const found = must(await db.from('exercises').select('id').in('id', ids)) ?? []
          const missing = ids.filter((id) => !found.some((f) => f.id === id))
          if (missing.length) throw new Error(`Esercizi non trovati nell'archivio: ${missing.join(', ')}. Usa cerca_esercizi per gli ID.`)
        }
        const step = await app.addStep({
          courseId: a.corso_id,
          title: a.titolo,
          description: a.descrizione,
          step_type: a.tipo === 'video' ? 'video' : 'exercises',
          video_url: a.video_url,
          video_duration_minutes: a.durata_video_minuti,
        })
        for (const e of a.esercizi) {
          await app.addExerciseToStep({
            stepId: step.id,
            exerciseId: e.esercizio_id,
            sets: e.serie,
            reps: e.ripetizioni,
            rest_seconds: e.recupero_secondi,
            notes: e.note,
          })
        }
        return { id: step.id as string, title: step.title, esercizi: a.esercizi.length }
      },
    ),
  )

  server.registerTool(
    'pubblica_corso',
    {
      title: 'Pubblica corso',
      description:
        'Pubblica un corso del PT (pubblicato: true), rendendolo visibile agli atleti, oppure lo riporta in bozza (pubblicato: false). Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.',
      annotations: NOTIFIES,
      inputSchema: { corso_id: uuid, pubblicato: z.boolean() },
    },
    write('pubblica_corso', 'pt_courses', async (a: { corso_id: string; pubblicato: boolean }) => {
      const current = await ownCourse(a.corso_id)
      if (current.status === 'archived') throw new Error("Corso archiviato: ripristinalo dall'app.")
      const course = await app.publishCourse(a.corso_id, a.pubblicato)
      return { id: a.corso_id, title: current.title, status: course.status }
    }),
  )

  server.registerTool(
    'assegna_corso',
    {
      title: 'Assegna corso',
      description:
        'Iscrive a un corso del PT uno o più suoi atleti attivi; chi è già iscritto viene saltato. Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.',
      annotations: NOTIFIES,
      inputSchema: { corso_id: uuid, atleta_ids: z.array(uuid).min(1).max(20) },
    },
    write('assegna_corso', 'pt_courses', async (a: { corso_id: string; atleta_ids: string[] }) => {
      await ownCourse(a.corso_id)
      const ids = [...new Set(a.atleta_ids)]
      for (const id of ids) await assertMyAthlete(ctx, id)
      const res = await app.assignCourseToAthletes(a.corso_id, ids)
      return { id: a.corso_id, iscritti: res.assigned, gia_iscritti: res.skipped }
    }),
  )
}
