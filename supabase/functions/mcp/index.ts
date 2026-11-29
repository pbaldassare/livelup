import 'jsr:@supabase/functions-js/edge-runtime.d.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'
import { McpServer } from 'npm:@modelcontextprotocol/sdk@1.25.3/server/mcp.js'
import { WebStandardStreamableHTTPServerTransport } from 'npm:@modelcontextprotocol/sdk@1.25.3/server/webStandardStreamableHttp.js'
import { z } from 'npm:zod@^4.1.13'
import { jwtClientId, parseBearer, protectedResourceMetadata, wwwAuthenticate } from './auth.ts'
import { makeApp } from './app.gen.js'
import { registerAthleteTools } from './athleteTools.ts'
import { registerBusinessTools } from './businessTools.ts'
import { registerContentTools } from './contentTools.ts'
import { registerMessageTools } from './messageTools.ts'
import { READ, registerCatalogTools, type Ctx } from './catalogTools.ts'

// =====================================================
// LIVELAPP MCP SERVER (Personal Trainer)
// Lettura: atleti, allenamenti, progressi, agenda, catalogo. Scrittura (opt-in del PT): catalogo in
// catalogTools.ts, assegnazioni e atleti in athleteTools.ts, messaggi in messageTools.ts, eventi coupon
// e pacchetti in businessTools.ts, nutrizione e corsi in contentTools.ts.
// URL: https://<ref>.supabase.co/functions/v1/mcp — trasporto Streamable HTTP, stateless.
// Auth: OAuth 2.1 di Supabase Auth (Authentication > OAuth Server). Ogni query gira con il
// token dell'utente, quindi valgono le stesse policy RLS dell'app. Niente service_role.
// verify_jwt = false in config.toml: il controllo del token è qui, perché il 401 deve
// contenere WWW-Authenticate e la metadata .well-known deve essere pubblica.
// =====================================================

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers':
    'authorization, content-type, accept, mcp-session-id, mcp-protocol-version, last-event-id',
  'Access-Control-Expose-Headers': 'mcp-session-id, www-authenticate',
}

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json', ...extra },
  })
}

/** Tool result: JSON text, or an MCP error the model can read. */
function ok(data: unknown) {
  return { content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] }
}
function fail(message: string) {
  return { content: [{ type: 'text' as const, text: message }], isError: true }
}

/** Athletes this PT can see: own active connections + those assigned as collaborator. */
async function myAthletes({ db, ptId }: Ctx) {
  const { data: conns, error } = await db
    .from('pt_atleta_connections')
    .select('atleta_user_id, is_primary, training_modality, accepted_at')
    .eq('pt_user_id', ptId)
    .eq('status', 'active')
  if (error) throw new Error(error.message)

  const athletes = new Map<string, Record<string, unknown>>()
  for (const c of conns ?? []) {
    athletes.set(c.atleta_user_id, {
      atleta_id: c.atleta_user_id,
      relazione: 'titolare',
      pt_principale: c.is_primary,
      modalita: c.training_modality,
      collegato_dal: c.accepted_at,
    })
  }

  // Collaborator roster RPC may be missing on old schemas: ignore its error, keep owner list.
  const { data: roster } = await db.rpc('list_my_collaborator_roster')
  for (const r of (roster ?? []) as Array<Record<string, string>>) {
    if (athletes.has(r.atleta_user_id)) continue
    athletes.set(r.atleta_user_id, {
      atleta_id: r.atleta_user_id,
      relazione: 'collaboratore',
      pt_titolare: `${r.owner_first_name ?? ''} ${r.owner_last_name ?? ''}`.trim(),
      assegnato_dal: r.assigned_at,
    })
  }

  const ids = [...athletes.keys()]
  if (ids.length) {
    const { data: profiles, error: pErr } = await db
      .from('profiles')
      .select('user_id, first_name, last_name, email')
      .in('user_id', ids)
    if (pErr) throw new Error(pErr.message)
    for (const p of profiles ?? []) {
      Object.assign(athletes.get(p.user_id)!, {
        nome: `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim(),
        email: p.email,
      })
    }
  }
  return [...athletes.values()]
}

/** Explicit check on top of RLS: clearer error, and no data from ex-athletes. */
async function assertMyAthlete(ctx: Ctx, atletaId: string) {
  const list = await myAthletes(ctx)
  if (!list.some((a) => a.atleta_id === atletaId)) {
    throw new Error('Atleta non trovato tra i tuoi atleti attivi. Usa elenca_atleti per gli ID.')
  }
}

const uuid = z.string().uuid()
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato data: AAAA-MM-GG')

function buildServer(ctx: Ctx) {
  const server = new McpServer({ name: 'livelapp', version: '0.4.0' })
  const { db, ptId } = ctx

  const run =
    <A,>(fn: (args: A) => Promise<unknown>) =>
    async (args: A) => {
      try {
        return ok(await fn(args))
      } catch (e) {
        // The site's code also throws plain PostgREST error objects: read their message too.
        return fail((e as { message?: string } | null)?.message || String(e))
      }
    }

  server.registerTool(
    'elenca_atleti',
    {
      title: 'Elenca atleti',
      description:
        'Elenca gli atleti attivi del Personal Trainer (titolare o collaboratore) con ID, nome ed email. Usa gli ID negli altri strumenti.',
      annotations: READ,
      inputSchema: {},
    },
    run(async () => myAthletes(ctx)),
  )

  server.registerTool(
    'scheda_atleta',
    {
      title: 'Scheda atleta',
      description:
        "Profilo di un atleta: dati anagrafici di base, obiettivi, livello, infortuni, note di salute e le note del PT.",
      annotations: READ,
      inputSchema: { atleta_id: uuid },
    },
    run(async ({ atleta_id }: { atleta_id: string }) => {
      await assertMyAthlete(ctx, atleta_id)
      const [profile, atleta, notes] = await Promise.all([
        db
          .from('profiles')
          .select('first_name, last_name, email, birth_date, gender, city')
          .eq('user_id', atleta_id)
          .maybeSingle(),
        db
          .from('atleta_profiles')
          .select('status, goals, level, fitness_level, injuries, health_notes, height_cm, weight_kg, bio')
          .eq('user_id', atleta_id)
          .maybeSingle(),
        db
          .from('pt_athlete_notes')
          .select('title, body, tag, is_shared_with_athlete, created_at')
          .eq('pt_user_id', ptId)
          .eq('atleta_user_id', atleta_id)
          .order('created_at', { ascending: false })
          .limit(20),
      ])
      for (const r of [profile, atleta, notes]) if (r.error) throw new Error(r.error.message)
      return { profilo: profile.data, atleta: atleta.data, note_pt: notes.data }
    }),
  )

  server.registerTool(
    'allenamenti_atleta',
    {
      title: 'Allenamenti atleta',
      description:
        "Allenamenti assegnati a un atleta, dal più recente. Filtri opzionali: stato (attivo, completato, scaduto) e intervallo di data programmata.",
      annotations: READ,
      inputSchema: {
        atleta_id: uuid,
        stato: z.enum(['attivo', 'completato', 'scaduto']).optional(),
        dal: day.optional(),
        al: day.optional(),
        limite: z.number().int().min(1).max(100).default(20),
      },
    },
    run(
      async (a: { atleta_id: string; stato?: string; dal?: string; al?: string; limite: number }) => {
        await assertMyAthlete(ctx, a.atleta_id)
        let q = db
          .from('workouts')
          .select(
            'id, title, status, scheduled_date, due_date, completed_at, duration_seconds, sets_completed, reps_total, volume_kg, rating, notes_atleta, notes_pt',
          )
          .eq('atleta_user_id', a.atleta_id)
          .order('scheduled_date', { ascending: false, nullsFirst: false })
          .limit(a.limite)
        if (a.stato) q = q.eq('status', a.stato)
        if (a.dal) q = q.gte('scheduled_date', a.dal)
        if (a.al) q = q.lte('scheduled_date', a.al)
        const { data, error } = await q
        if (error) throw new Error(error.message)
        return data
      },
    ),
  )

  server.registerTool(
    'dettaglio_allenamento',
    {
      title: 'Dettaglio allenamento',
      description:
        'Struttura completa di un allenamento: blocchi, esercizi prescritti e serie registrate (ripetizioni, peso, RPE).',
      annotations: READ,
      inputSchema: { allenamento_id: uuid },
    },
    run(async ({ allenamento_id }: { allenamento_id: string }) => {
      const { data: w, error } = await db
        .from('workouts')
        .select('id, title, description, status, scheduled_date, completed_at, atleta_user_id, notes_atleta, notes_pt')
        .eq('id', allenamento_id)
        .maybeSingle()
      if (error) throw new Error(error.message)
      if (!w) throw new Error('Allenamento non trovato.')
      await assertMyAthlete(ctx, w.atleta_user_id)

      const [blocks, exercises] = await Promise.all([
        db
          .from('workout_blocks')
          .select('id, name, type, phase, order_index, params, info_note')
          .eq('workout_id', allenamento_id)
          .order('order_index'),
        db
          .from('workout_exercises')
          .select(
            'id, block_id, order_index, phase, prescribed_sets, prescribed_reps_min, prescribed_reps_max, prescribed_weight, prescribed_duration_seconds, rest_seconds, protocol_type, notes, exercises ( name, category )',
          )
          .eq('workout_id', allenamento_id)
          .order('order_index'),
      ])
      if (blocks.error) throw new Error(blocks.error.message)
      if (exercises.error) throw new Error(exercises.error.message)

      const exIds = (exercises.data ?? []).map((e) => e.id)
      const { data: logs, error: lErr } = exIds.length
        ? await db
            .from('workout_logs')
            .select('workout_exercise_id, set_number, reps_completed, weight_used, duration_seconds, rpe, is_completed, notes')
            .in('workout_exercise_id', exIds)
            .order('set_number')
        : { data: [], error: null }
      if (lErr) throw new Error(lErr.message)

      return {
        allenamento: w,
        blocchi: blocks.data,
        esercizi: (exercises.data ?? []).map((e) => ({
          ...e,
          serie_registrate: (logs ?? []).filter((l) => l.workout_exercise_id === e.id),
        })),
      }
    }),
  )

  server.registerTool(
    'progressi_atleta',
    {
      title: 'Progressi atleta',
      description:
        'Misurazioni nel tempo di un atleta (peso, % grasso, circonferenze, sonno, energia, umore, stress), dalla più recente.',
      annotations: READ,
      inputSchema: {
        atleta_id: uuid,
        dal: day.optional(),
        al: day.optional(),
        limite: z.number().int().min(1).max(200).default(30),
      },
    },
    run(async (a: { atleta_id: string; dal?: string; al?: string; limite: number }) => {
      await assertMyAthlete(ctx, a.atleta_id)
      let q = db
        .from('progress_tracking')
        .select(
          'tracked_date, weight_kg, body_fat_percentage, chest_cm, waist_cm, hips_cm, bicep_left_cm, bicep_right_cm, thigh_left_cm, thigh_right_cm, sleep_hours, sleep_quality, energy_level, mood_level, stress_level, notes',
        )
        .eq('atleta_user_id', a.atleta_id)
        .order('tracked_date', { ascending: false })
        .limit(a.limite)
      if (a.dal) q = q.gte('tracked_date', a.dal)
      if (a.al) q = q.lte('tracked_date', a.al)
      const { data, error } = await q
      if (error) throw new Error(error.message)
      return data
    }),
  )

  server.registerTool(
    'agenda',
    {
      title: 'Agenda PT',
      description:
        'Appuntamenti ed eventi del PT non annullati in un intervallo di date. Senza date: dai prossimi 14 giorni.',
      annotations: READ,
      inputSchema: { dal: day.optional(), al: day.optional() },
    },
    run(async (a: { dal?: string; al?: string }) => {
      const from = a.dal ?? new Date().toISOString().slice(0, 10)
      const to = a.al ?? new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10)
      const { data, error } = await db
        .from('calendar_events')
        .select('id, title, category, start_datetime, end_datetime, is_all_day, location, atleta_user_id, description')
        .eq('pt_user_id', ptId)
        .eq('is_cancelled', false)
        .gte('start_datetime', `${from}T00:00:00Z`)
        .lte('start_datetime', `${to}T23:59:59Z`)
        .order('start_datetime')
        .limit(200)
      if (error) throw new Error(error.message)
      return data
    }),
  )

  server.registerTool(
    'statistiche_pt',
    {
      title: 'Statistiche PT',
      description:
        'Numeri sintetici del PT: atleti attivi, allenamenti totali e completati, richieste in attesa, messaggi non letti, eventi in arrivo.',
      annotations: READ,
      inputSchema: {},
    },
    run(async () => {
      const { data, error } = await db.rpc('get_pt_stats', { _pt_user_id: ptId })
      if (error) throw new Error(error.message)
      return Array.isArray(data) ? data[0] : data
    }),
  )

  registerCatalogTools(server, ctx, run)
  registerAthleteTools(server, ctx, run, assertMyAthlete)
  registerMessageTools(server, ctx, run, assertMyAthlete)
  registerBusinessTools(server, ctx, run, assertMyAthlete)
  registerContentTools(server, ctx, run, assertMyAthlete)
  return server
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors })

  const url = new URL(req.url)
  if (url.pathname.endsWith('/.well-known/oauth-protected-resource')) {
    return json(protectedResourceMetadata(SUPABASE_URL))
  }

  const token = parseBearer(req.headers.get('Authorization'))
  if (!token) {
    return json({ error: 'Autenticazione richiesta' }, 401, {
      'WWW-Authenticate': wwwAuthenticate(SUPABASE_URL),
    })
  }

  const db = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: userData, error: userErr } = await db.auth.getUser(token)
  if (userErr || !userData.user) {
    return json({ error: 'Token non valido o scaduto' }, 401, {
      'WWW-Authenticate': wwwAuthenticate(SUPABASE_URL, 'invalid_token'),
    })
  }

  const { data: role } = await db.rpc('get_my_role')
  if (role !== 'pt') {
    return json({ error: 'Il server MCP di Livelapp è riservato ai Personal Trainer.' }, 403)
  }

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  })
  await buildServer({ db, ptId: userData.user.id, clientId: jwtClientId(token), app: makeApp(db) }).connect(transport)
  const res = await transport.handleRequest(req)
  for (const [k, v] of Object.entries(cors)) res.headers.set(k, v)
  return res
})
