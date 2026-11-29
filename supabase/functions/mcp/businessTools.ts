import type { McpServer } from 'npm:@modelcontextprotocol/sdk@1.25.3/server/mcp.js'
import { z } from 'npm:zod@^4.1.13'
import { giorno } from './catalog.ts'
import { DELETE, READ, WRITE, defined, must, one, writeGate, type Ctx, type Run } from './catalogTools.ts'

// =====================================================
// Attività del PT via MCP: eventi e appuntamenti, coupon, pacchetti, abbonamenti degli atleti,
// lettura dei pagamenti. Nessuno strumento muove denaro o avvia un pagamento.
// Coupon, pacchetti, abbonamenti e appuntamenti nel sito sono salvati dai componenti
// (PTCouponsPage, PTPackagesManager, CreateSubscriptionDialog, NewAppointmentDialog):
// qui si scrivono le stesse righe con le stesse regole. Se cambiano lì, vanno allineate qui.
// =====================================================

const uuid = z.string().uuid()
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato data: AAAA-MM-GG')
const quando = z.iso.datetime({ offset: true }).describe('Data e ora ISO con fuso, es. 2026-12-01T18:00:00+01:00')
const titolo = z.string().trim().min(2).max(120)
const NOTIFIES = { ...WRITE, openWorldHint: true }
const DURATA_PACCHETTO = { mensile: 30, trimestrale: 90, semestrale: 180, annuale: 365 } as const

/** Best-effort row in the athlete's notification list, as the site does after these actions. */
type Notifica = { user_id: string; type: string; title: string; body: string; action_url: string; data?: unknown }

export function registerBusinessTools(
  server: McpServer,
  ctx: Ctx,
  run: Run,
  assertMyAthlete: (ctx: Ctx, atletaId: string) => Promise<void>,
) {
  const { db, ptId, app } = ctx
  const write = writeGate(ctx, run)

  async function notify(rows: Notifica[]) {
    if (!rows.length) return
    const { error } = await db.from('notifications').insert(rows)
    if (error) console.error(`notifications ${rows[0].type}: ${error.message}`)
  }

  async function ownPackage(id: string) {
    const p = must(
      await db
        .from('pt_packages')
        .select('id, name, package_type, price, currency, sessions_count, duration_days, is_active')
        .eq('id', id)
        .eq('pt_user_id', ptId)
        .maybeSingle(),
    )
    if (!p) throw new Error('Pacchetto non trovato tra i tuoi. Usa elenca_pacchetti per gli ID.')
    return p
  }

  // ------------------------------------------------------------ eventi e appuntamenti

  server.registerTool(
    'crea_evento',
    {
      title: 'Crea evento',
      description:
        "Crea un evento del PT (workshop, allenamento di gruppo…) a cui gli atleti possono iscriversi. Di base è pubblico, visibile a tutti in Scopri → Eventi; con solo_collegati: true lo vedono solo gli atleti del PT. Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.",
      annotations: NOTIFIES,
      inputSchema: {
        titolo,
        descrizione: z.string().trim().max(4000).optional(),
        inizio: quando,
        fine: quando,
        luogo: z.string().trim().max(200).optional(),
        solo_collegati: z.boolean().default(false),
        max_partecipanti: z.number().int().min(1).max(10000).optional().describe('Se indicato, evento a numero chiuso'),
      },
    },
    write(
      'crea_evento',
      'calendar_events',
      async (a: { titolo: string; descrizione?: string; inizio: string; fine: string; luogo?: string; solo_collegati: boolean; max_partecipanti?: number }) => {
        if (new Date(a.fine) <= new Date(a.inizio)) throw new Error("La fine deve essere dopo l'inizio.")
        const payload = app.buildPublicEventInsert({
          creatorUserId: ptId,
          creatorKind: 'pt',
          title: a.titolo,
          description: a.descrizione ?? null,
          eventTypeId: null,
          startDatetime: new Date(a.inizio).toISOString(),
          endDatetime: new Date(a.fine).toISOString(),
          location: a.luogo ?? null,
          locationLat: null,
          locationLng: null,
          visibility: a.solo_collegati ? 'connected_only' : 'public',
          isClosedNumber: a.max_partecipanti != null,
          maxParticipants: a.max_partecipanti ?? null,
          coverImageUrl: null,
        })
        return one(await db.from('calendar_events').insert(payload).select('id, title, start_datetime, visibility').single())
      },
    ),
  )

  server.registerTool(
    'crea_appuntamento',
    {
      title: 'Crea appuntamento',
      description:
        "Fissa in calendario un appuntamento del PT con un suo atleta. Rifiuta se il PT ha già un impegno in quella fascia. L'atleta lo vede nel suo programma. Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.",
      annotations: NOTIFIES,
      inputSchema: {
        atleta_id: uuid,
        inizio: quando,
        fine: quando,
        titolo: titolo.default('Sessione di allenamento'),
        note: z.string().trim().max(2000).optional(),
      },
    },
    write('crea_appuntamento', 'calendar_events', async (a: { atleta_id: string; inizio: string; fine: string; titolo: string; note?: string }) => {
      const start = new Date(a.inizio).toISOString()
      const end = new Date(a.fine).toISOString()
      if (end <= start) throw new Error("La fine deve essere dopo l'inizio.")
      await assertMyAthlete(ctx, a.atleta_id)
      const overlap = must(
        await db
          .from('calendar_events')
          .select('id')
          .eq('pt_user_id', ptId)
          .eq('is_cancelled', false)
          .lt('start_datetime', end)
          .gt('end_datetime', start)
          .limit(1),
      )
      if (overlap?.length) throw new Error('Hai già un impegno in questa fascia oraria (vedi agenda).')
      const created = one(
        await db
          .from('calendar_events')
          .insert({
            creator_user_id: ptId,
            pt_user_id: ptId,
            atleta_user_id: a.atleta_id,
            title: a.titolo,
            description: a.note ?? null,
            event_type: 'allenamento',
            category: 'appuntamento',
            start_datetime: start,
            end_datetime: end,
            is_public: false,
            visibility: 'connected_only',
          })
          .select('id, title, start_datetime, end_datetime')
          .single(),
      )
      await notify([
        {
          user_id: a.atleta_id,
          type: 'booking',
          title: 'Nuovo appuntamento',
          body: 'Il tuo PT ha fissato un appuntamento: lo trovi nel tuo programma.',
          data: { date: start },
          action_url: '/app/programma',
        },
      ])
      await app.syncAppointmentToGoogleCalendar(created.id, 'create')
      return created
    }),
  )

  server.registerTool(
    'annulla_evento',
    {
      title: 'Annulla evento o appuntamento',
      description:
        'Annulla un evento o un appuntamento creato dal PT (ID da agenda). Resta nello storico come annullato. Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.',
      annotations: { ...DELETE, openWorldHint: true },
      inputSchema: { evento_id: uuid },
    },
    write('annulla_evento', 'calendar_events', async ({ evento_id }: { evento_id: string }) => {
      const e = must(await db.from('calendar_events').select('id, title, creator_user_id, is_cancelled').eq('id', evento_id).maybeSingle())
      if (!e || e.creator_user_id !== ptId) throw new Error('Evento non trovato tra quelli creati da te. Usa agenda per gli ID.')
      if (e.is_cancelled) throw new Error('Evento già annullato.')
      must(await db.from('calendar_events').update({ is_cancelled: true, cancelled_at: new Date().toISOString() }).eq('id', evento_id))
      await app.syncAppointmentToGoogleCalendar(evento_id, 'delete')
      return { id: e.id, title: e.title, annullato: true }
    }),
  )

  // ------------------------------------------------------------ coupon

  server.registerTool(
    'elenca_coupon',
    {
      title: 'Elenca coupon',
      description:
        'Coupon creati dal PT e tipologie disponibili. Ogni tipologia dice quali tipi di sconto ammette e i massimi consentiti: serve il suo ID per crea_coupon.',
      annotations: READ,
      inputSchema: {},
    },
    run(async () => {
      const [coupon, tipologie] = await Promise.all([
        db
          .from('coupons')
          .select('id, code, description, coupon_type, discount_value, free_months, free_sessions, valid_until, max_uses, current_uses, is_active, target_athlete_ids, pt_package_id')
          .eq('pt_user_id', ptId)
          .order('created_at', { ascending: false })
          .limit(100),
        db
          .from('coupon_templates')
          .select('id, name, description, allowed_discount_types, max_discount_percentage, max_discount_amount, max_free_months, max_free_sessions, max_validity_days, one_per_athlete')
          .eq('is_active', true)
          .order('sort_order'),
      ])
      return { coupon: must(coupon), tipologie: must(tipologie) }
    }),
  )

  server.registerTool(
    'crea_coupon',
    {
      title: 'Crea coupon',
      description:
        "Crea un coupon del PT per i suoi atleti, a partire da una tipologia (ID e limiti da elenca_coupon). tipo_sconto: percentage o fixed_amount (con valore), free_months (con mesi_gratis), free_sessions (con sessioni_gratis). Lo sconto lo decide il PT: non proporlo tu. Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.",
      annotations: NOTIFIES,
      inputSchema: {
        tipologia_id: uuid,
        tipo_sconto: z.enum(['percentage', 'fixed_amount', 'free_months', 'free_sessions']),
        valore: z.number().min(0).max(100000).optional().describe('Percentuale o euro'),
        mesi_gratis: z.number().int().min(1).max(36).optional(),
        sessioni_gratis: z.number().int().min(1).max(200).optional(),
        codice: z.string().trim().regex(/^[A-Za-z0-9_-]{3,30}$/).optional().describe('Se assente viene generato'),
        descrizione: z.string().trim().max(200).optional(),
        valido_fino: day.optional(),
        max_utilizzi: z.number().int().min(1).max(100000).optional(),
        pacchetto_id: uuid.optional().describe('Limita il coupon a un pacchetto del PT'),
        atleta_ids: z.array(uuid).max(20).optional().describe('Limita il coupon a questi atleti; assente = tutti'),
      },
    },
    write(
      'crea_coupon',
      'coupons',
      async (a: {
        tipologia_id: string
        tipo_sconto: 'percentage' | 'fixed_amount' | 'free_months' | 'free_sessions'
        valore?: number
        mesi_gratis?: number
        sessioni_gratis?: number
        codice?: string
        descrizione?: string
        valido_fino?: string
        max_utilizzi?: number
        pacchetto_id?: string
        atleta_ids?: string[]
      }) => {
        const t = must(await db.from('coupon_templates').select('*').eq('id', a.tipologia_id).eq('is_active', true).maybeSingle())
        if (!t) throw new Error('Tipologia di coupon non trovata. Usa elenca_coupon per gli ID.')
        const dt = a.tipo_sconto
        if (Array.isArray(t.allowed_discount_types) && t.allowed_discount_types.length && !t.allowed_discount_types.includes(dt)) {
          throw new Error(`Questa tipologia ammette solo: ${t.allowed_discount_types.join(', ')}.`)
        }
        const val = a.valore ?? 0
        if ((dt === 'percentage' || dt === 'fixed_amount') && val <= 0) throw new Error('Indica valore.')
        if (dt === 'percentage' && val > 100) throw new Error('La percentuale non può superare 100.')
        if (dt === 'percentage' && t.max_discount_percentage != null && val > t.max_discount_percentage) {
          throw new Error(`Massimo ${t.max_discount_percentage}% per questa tipologia.`)
        }
        if (dt === 'fixed_amount' && t.max_discount_amount != null && val > t.max_discount_amount) {
          throw new Error(`Massimo €${t.max_discount_amount} per questa tipologia.`)
        }
        if (dt === 'free_months' && !a.mesi_gratis) throw new Error('Indica mesi_gratis.')
        if (dt === 'free_months' && t.max_free_months != null && a.mesi_gratis! > t.max_free_months) {
          throw new Error(`Massimo ${t.max_free_months} mesi gratis.`)
        }
        if (dt === 'free_sessions' && !a.sessioni_gratis) throw new Error('Indica sessioni_gratis.')
        if (dt === 'free_sessions' && t.max_free_sessions != null && a.sessioni_gratis! > t.max_free_sessions) {
          throw new Error(`Massimo ${t.max_free_sessions} sessioni gratis.`)
        }
        if (a.pacchetto_id) await ownPackage(a.pacchetto_id)
        const targets = [...new Set(a.atleta_ids ?? [])]
        for (const id of targets) await assertMyAthlete(ctx, id)

        if (a.valido_fino) giorno(a.valido_fino)
        let validUntil: string | null = a.valido_fino ? new Date(`${a.valido_fino}T23:59:59Z`).toISOString() : null
        if (!validUntil && t.max_validity_days) validUntil = new Date(Date.now() + t.max_validity_days * 86_400_000).toISOString()
        const code = (a.codice ?? `PT-${crypto.randomUUID().slice(0, 6)}`).toUpperCase()

        const coupon = one(
          await db
            .from('coupons')
            .insert({
              code,
              description: a.descrizione || t.name,
              coupon_type: dt === 'free_months' || dt === 'free_sessions' ? 'percentage' : dt,
              discount_value: dt === 'percentage' || dt === 'fixed_amount' ? val : 0,
              free_months: dt === 'free_months' ? a.mesi_gratis : null,
              free_sessions: dt === 'free_sessions' ? a.sessioni_gratis : null,
              valid_until: validUntil,
              max_uses: a.max_utilizzi ?? null,
              max_uses_per_user: t.one_per_athlete ? 1 : null,
              pt_user_id: ptId,
              created_by: ptId,
              template_id: t.id,
              pt_package_id: a.pacchetto_id ?? null,
              target_athlete_ids: targets.length ? targets : null,
              applicable_roles: ['atleta'],
              is_active: true,
            })
            .select('id, code, description, valid_until')
            .single(),
        )
        await notify(
          targets.map((uid) => ({
            user_id: uid,
            type: 'coupon',
            title: '🎁 Nuovo coupon disponibile',
            body: `Il tuo PT ti ha inviato un coupon: ${coupon.description || coupon.code}`,
            data: { coupon_id: coupon.id, coupon_code: coupon.code },
            action_url: '/app/coupons',
          })),
        )
        return coupon
      },
    ),
  )

  server.registerTool(
    'attiva_coupon',
    {
      title: 'Attiva o disattiva coupon',
      description: 'Disattiva (attivo: false) o riattiva (attivo: true) un coupon del PT. Richiede la scrittura attiva.',
      annotations: WRITE,
      inputSchema: { coupon_id: uuid, attivo: z.boolean() },
    },
    write('attiva_coupon', 'coupons', async (a: { coupon_id: string; attivo: boolean }) => {
      const rows = must(await db.from('coupons').update({ is_active: a.attivo }).eq('id', a.coupon_id).eq('pt_user_id', ptId).select('id, code, is_active'))
      if (!rows?.length) throw new Error('Coupon non trovato tra i tuoi. Usa elenca_coupon per gli ID.')
      return rows[0]
    }),
  )

  // ------------------------------------------------------------ pacchetti, abbonamenti, pagamenti

  server.registerTool(
    'elenca_pacchetti',
    {
      title: 'Elenca pacchetti',
      description: 'Pacchetti che il PT offre ai suoi atleti: tipo (a sessioni o a periodo), prezzo, sessioni o durata, se sono attivi.',
      annotations: READ,
      inputSchema: {},
    },
    run(async () =>
      must(
        await db
          .from('pt_packages')
          .select('id, name, description, package_type, price, currency, sessions_count, duration_days, includes_chat, includes_video_calls, max_workouts_per_week, is_active')
          .eq('pt_user_id', ptId)
          .order('sort_order'),
      ),
    ),
  )

  server.registerTool(
    'crea_pacchetto',
    {
      title: 'Crea pacchetto',
      description:
        "Crea un pacchetto che il PT offre ai suoi atleti. tipo sessioni: indica numero_sessioni. Tipi a periodo (mensile, trimestrale, semestrale, annuale): la durata è automatica. tipo custom: indica durata_giorni. Il prezzo lo decide il PT: non proporlo tu. Richiede la scrittura attiva.",
      annotations: WRITE,
      inputSchema: {
        nome: titolo,
        descrizione: z.string().trim().max(2000).optional(),
        tipo: z.enum(['sessioni', 'mensile', 'trimestrale', 'semestrale', 'annuale', 'custom']),
        prezzo: z.number().min(0).max(100000).describe('In euro'),
        numero_sessioni: z.number().int().min(1).max(1000).optional(),
        durata_giorni: z.number().int().min(1).max(3650).optional(),
        include_chat: z.boolean().default(true),
        include_videochiamate: z.boolean().default(false),
        allenamenti_a_settimana: z.number().int().min(1).max(14).optional(),
      },
    },
    write(
      'crea_pacchetto',
      'pt_packages',
      async (a: {
        nome: string
        descrizione?: string
        tipo: 'sessioni' | 'mensile' | 'trimestrale' | 'semestrale' | 'annuale' | 'custom'
        prezzo: number
        numero_sessioni?: number
        durata_giorni?: number
        include_chat: boolean
        include_videochiamate: boolean
        allenamenti_a_settimana?: number
      }) => {
        if (a.tipo === 'sessioni' && !a.numero_sessioni) throw new Error('Per un pacchetto a sessioni indica numero_sessioni.')
        if (a.tipo === 'custom' && !a.durata_giorni) throw new Error('Per un pacchetto custom indica durata_giorni.')
        const durata = a.tipo === 'sessioni' ? null : a.durata_giorni ?? DURATA_PACCHETTO[a.tipo as keyof typeof DURATA_PACCHETTO]
        return one(
          await db
            .from('pt_packages')
            .insert({
              pt_user_id: ptId,
              name: a.nome,
              description: a.descrizione ?? '',
              package_type: a.tipo,
              price: a.prezzo,
              sessions_count: a.tipo === 'sessioni' ? a.numero_sessioni : null,
              duration_days: durata,
              includes_chat: a.include_chat,
              includes_video_calls: a.include_videochiamate,
              max_workouts_per_week: a.allenamenti_a_settimana ?? null,
              is_active: true,
              is_featured: false,
            })
            .select('id, name, package_type, price')
            .single(),
        )
      },
    ),
  )

  server.registerTool(
    'abbonamenti_atleta',
    {
      title: 'Abbonamenti atleta',
      description: 'Pacchetti attivati dal PT per un atleta: stato, sessioni usate e totali, scadenza, prezzo registrato.',
      annotations: READ,
      inputSchema: { atleta_id: uuid },
    },
    run(async ({ atleta_id }: { atleta_id: string }) => {
      await assertMyAthlete(ctx, atleta_id)
      return must(
        await db
          .from('atleta_pt_subscriptions')
          .select('id, status, sessions_total, sessions_used, started_at, expires_at, price_paid, currency, notes, pt_packages ( name, package_type )')
          .eq('pt_user_id', ptId)
          .eq('atleta_user_id', atleta_id)
          .order('started_at', { ascending: false }),
      )
    }),
  )

  server.registerTool(
    'attiva_abbonamento',
    {
      title: 'Attiva abbonamento',
      description:
        "Registra che un atleta ha attivato un pacchetto del PT (ID da elenca_pacchetti): da quel momento valgono sessioni o scadenza. Registra solo l'accordo: non addebita nulla e non incassa pagamenti. Senza prezzo usa quello del pacchetto. Chiedi sempre conferma al PT prima di usarlo. Richiede la scrittura attiva.",
      annotations: NOTIFIES,
      inputSchema: {
        atleta_id: uuid,
        pacchetto_id: uuid,
        data_inizio: day.optional().describe('Default: oggi'),
        prezzo: z.number().min(0).max(100000).optional().describe('Prezzo concordato, se diverso dal pacchetto'),
        sessioni: z.number().int().min(1).max(1000).optional().describe('Solo pacchetti a sessioni, se diverse dal pacchetto'),
        scadenza: day.optional().describe('Solo pacchetti a periodo, se diversa da quella calcolata'),
        note: z.string().trim().max(2000).optional(),
      },
    },
    write(
      'attiva_abbonamento',
      'atleta_pt_subscriptions',
      async (a: { atleta_id: string; pacchetto_id: string; data_inizio?: string; prezzo?: number; sessioni?: number; scadenza?: string; note?: string }) => {
        await assertMyAthlete(ctx, a.atleta_id)
        const pkg = await ownPackage(a.pacchetto_id)
        if (!pkg.is_active) throw new Error('Pacchetto non attivo.')
        if (a.data_inizio) giorno(a.data_inizio)
        if (a.scadenza) giorno(a.scadenza)
        const start = a.data_inizio ? new Date(`${a.data_inizio}T00:00:00Z`) : new Date()
        const aSessioni = pkg.package_type === 'sessioni'
        let expires: Date | null = a.scadenza ? new Date(`${a.scadenza}T23:59:59Z`) : null
        if (!aSessioni && !expires && pkg.duration_days) expires = new Date(start.getTime() + pkg.duration_days * 86_400_000)
        if (expires && expires <= start) throw new Error("La scadenza deve essere dopo l'inizio.")
        const sub = one(
          await db
            .from('atleta_pt_subscriptions')
            .insert({
              atleta_user_id: a.atleta_id,
              pt_user_id: ptId,
              package_id: pkg.id,
              status: 'attivo',
              sessions_total: aSessioni ? a.sessioni ?? pkg.sessions_count : null,
              sessions_used: 0,
              expires_at: expires?.toISOString() ?? null,
              started_at: start.toISOString(),
              price_paid: a.prezzo ?? pkg.price,
              currency: pkg.currency,
              notes: a.note ?? null,
            })
            .select('id, status, sessions_total, expires_at, price_paid')
            .single(),
        )
        await notify([
          {
            user_id: a.atleta_id,
            type: 'subscription_created',
            title: 'Nuovo abbonamento attivato!',
            body: `Il tuo PT ha attivato il pacchetto "${pkg.name}"`,
            data: { package_id: pkg.id, coupon_code: null },
            action_url: '/app/subscription',
          },
        ])
        return { ...sub, pacchetto: pkg.name }
      },
    ),
  )

  server.registerTool(
    'aggiorna_pacchetto',
    {
      title: 'Aggiorna pacchetto',
      description: 'Cambia nome, descrizione o prezzo di un pacchetto del PT, oppure lo disattiva o riattiva. Non modifica gli abbonamenti già attivati. Richiede la scrittura attiva.',
      annotations: WRITE,
      inputSchema: {
        pacchetto_id: uuid,
        nome: titolo.optional(),
        descrizione: z.string().trim().max(2000).optional(),
        prezzo: z.number().min(0).max(100000).optional(),
        attivo: z.boolean().optional(),
      },
    },
    write('aggiorna_pacchetto', 'pt_packages', async (a: { pacchetto_id: string; nome?: string; descrizione?: string; prezzo?: number; attivo?: boolean }) => {
      const patch = defined({ name: a.nome, description: a.descrizione, price: a.prezzo, is_active: a.attivo })
      if (!Object.keys(patch).length) throw new Error('Indica almeno un campo da modificare.')
      await ownPackage(a.pacchetto_id)
      return one(await db.from('pt_packages').update(patch).eq('id', a.pacchetto_id).select('id, name, price, is_active').single())
    }),
  )

  server.registerTool(
    'pagamenti',
    {
      title: 'Pagamenti e piano',
      description:
        'Il piano Livelapp del PT (fascia di atleti, stato, prossima scadenza) e i suoi pagamenti alla piattaforma. Sola lettura: per cambiare piano o pagare si usa la pagina Pagamenti del sito.',
      annotations: READ,
      inputSchema: {},
    },
    run(async () => {
      const [piano, pagamenti] = await Promise.all([app.fetchPTBillingOverview(ptId), app.fetchOwnPayments(ptId)])
      return { piano, pagamenti }
    }),
  )
}
