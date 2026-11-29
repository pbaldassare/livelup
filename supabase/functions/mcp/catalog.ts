// Pure helpers (no Deno/npm imports) so they can be unit-tested from Vitest.
// Rows have the same shape the app saves (see src/lib/import/schedeImport.ts, src/lib/api/programs.ts).

/** Same lists as src/lib/exerciseArchiveCategories.ts — a Vitest test keeps them equal. */
export const CATEGORIE_ESERCIZI = [
  'Back lever', 'Bar muscle up', 'Core', 'Dip', 'Dragon press', 'Front lever', 'Handstand', 'Hspu',
  'Human flag', 'Iron cross', 'L-sit', 'Legs', 'Maltese', 'Oap', 'Planche', 'Pull up', 'Push Up',
  'Ring muscle up', 'Stretching', 'Ted', 'V-sit', 'Victorian assisted', 'Warm-up', 'Altro',
] as const
export const GRUPPI_MUSCOLARI = [
  'Petto', 'Schiena', 'Spalle', 'Bicipiti', 'Tricipiti', 'Quadricipiti', 'Femorali', 'Glutei',
  'Polpacci', 'Addominali', 'Core', 'Full Body', 'Avambracci', 'Trapezio',
] as const
export const LIVELLI_ESERCIZIO = ['nessuno', 'principiante', 'intermedio', 'avanzato'] as const
export const LIVELLI_SCHEDA = [...LIVELLI_ESERCIZIO, 'agonista'] as const

export const RUOLI_SCHEDA = { principale: 'main', riscaldamento: 'warmup', defaticamento: 'cooldown' } as const

export type EsercizioScheda = {
  esercizio_id: string
  serie: number
  ripetizioni?: number
  ripetizioni_max?: number
  secondi?: number
  carico_kg?: number
  recupero_secondi?: number
  tempo?: string
  note?: string
}

/** One `template_exercises` row for a standard-sets exercise (protocol SET). */
export function templateExerciseRow(e: EsercizioScheda, order_index: number) {
  const reps = e.ripetizioni ?? null
  const secs = reps === null ? e.secondi ?? null : null
  if (reps === null && secs === null) throw new Error(`Esercizio ${order_index + 1}: indica ripetizioni o secondi.`)
  if (reps !== null && e.ripetizioni_max != null && e.ripetizioni_max < reps) {
    throw new Error(`Esercizio ${order_index + 1}: ripetizioni_max è minore di ripetizioni.`)
  }
  const rest = e.recupero_secondi ?? 60
  const weight = e.carico_kg ? e.carico_kg : null
  const set = {
    mode: secs !== null ? 'seconds' : 'reps',
    reps,
    duration_seconds: secs,
    load_mode: weight ? 'kg' : 'bodyweight',
    weight,
    band_color: null,
    other_text: null,
    rest_seconds: rest,
  }
  return {
    exercise_id: e.esercizio_id,
    order_index,
    sets: e.serie,
    reps_min: reps,
    reps_max: reps !== null ? e.ripetizioni_max ?? null : null,
    rest_seconds: rest,
    prescribed_duration_seconds: secs,
    tempo: e.tempo ?? null,
    notes: e.note ?? null,
    sets_data: Array.from({ length: e.serie }, () => ({ ...set })),
    protocol_type: 'SET',
    protocol_params: {},
    protocol_name: null,
  }
}

export type ProgrammaInput = {
  nome: string
  descrizione?: string
  note?: string
  durata_settimane: number
  modalita: 'ricorrente' | 'giorno_per_giorno'
  /** 1 = lunedì … 7 = domenica. Solo per `ricorrente`. */
  giorni_attivi?: number[]
  /** `ricorrente`: ordine = rotazione. `giorno_per_giorno`: servono settimana e giorno. */
  schede: Array<{ scheda_id: string; settimana?: number; giorno?: number }>
}

/** `workout_programs` row + `program_schedules` rows (without program_id), as createProgram saves them. */
export function programRows(p: ProgrammaInput, ptUserId: string) {
  if (!p.schede.length) throw new Error('Aggiungi almeno una scheda al programma.')
  const base = {
    pt_user_id: ptUserId,
    name: p.nome.trim(),
    description: p.descrizione ?? null,
    notes: p.note ?? null,
    duration_weeks: p.durata_settimane,
  }

  if (p.modalita === 'ricorrente') {
    const days = [...new Set(p.giorni_attivi ?? [])].sort((a, b) => a - b)
    if (!days.length) throw new Error('Programma ricorrente: indica giorni_attivi (1 = lunedì … 7 = domenica).')
    return {
      program: { ...base, mode: 'recurring', active_days: days, frequency_per_week: days.length },
      schedules: p.schede.map((s, i) => ({
        template_id: s.scheda_id,
        day_of_week: 1,
        week_offset: 0,
        order_index: i,
        day_offset: null as number | null,
      })),
    }
  }

  const perWeek = new Map<number, number>()
  const slots = new Set<number>()
  const offsets = p.schede.map((s, i) => {
    if (!s.settimana || !s.giorno) throw new Error(`Scheda ${i + 1}: indica settimana e giorno.`)
    if (s.settimana > p.durata_settimane) {
      throw new Error(`Scheda ${i + 1}: settimana ${s.settimana} oltre la durata (${p.durata_settimane}).`)
    }
    const offset = (s.settimana - 1) * 7 + (s.giorno - 1)
    if (slots.has(offset)) throw new Error(`Settimana ${s.settimana}, giorno ${s.giorno}: già occupato.`)
    slots.add(offset)
    perWeek.set(s.settimana, (perWeek.get(s.settimana) ?? 0) + 1)
    return { template_id: s.scheda_id, offset }
  })
  offsets.sort((a, b) => a.offset - b.offset)
  return {
    program: { ...base, mode: 'day_by_day', active_days: [] as number[], frequency_per_week: Math.max(...perWeek.values()) },
    schedules: offsets.map((s, i) => ({
      template_id: s.template_id,
      day_of_week: null as number | null,
      week_offset: 0,
      order_index: i,
      day_offset: s.offset as number | null,
    })),
  }
}

/** "AAAA-MM-GG" → Date at local midnight (what the app's assignment code expects); rejects impossible dates. */
export function giorno(s: string): Date {
  const [y, m, d] = s.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
    throw new Error(`Data non valida: ${s}.`)
  }
  return date
}

// ----------------------------------------------------- protocolli avanzati

/** Same keys as PROTOCOL_REGISTRY in src/lib/protocols/registry.ts, minus SET (a Vitest test keeps them equal). */
export const PROTOCOLLI = [
  'TOP_SET_BACKOFF', 'RAMPING', 'EMOM', 'AMRAP', 'SUPERSET', 'LADDER', 'DEAD_LADDER', 'TABATA', 'HIIT', 'RXT', 'RUNNING_TOTAL',
] as const
export type Protocollo = (typeof PROTOCOLLI)[number]

export type BloccoProtocollo = {
  protocollo: Protocollo
  nome?: string
  esercizi: Array<{ esercizio_id: string; ripetizioni?: number; secondi?: number; carico_kg?: number; note?: string }>
  serie?: number
  recupero_secondi?: number
  round?: number
  durata_minuti?: number
  lavoro_secondi?: number
  pausa_esercizi_secondi?: number
  pausa_giri_secondi?: number
  scala?: number[]
  back_off?: { serie: number; ripetizioni: number; percentuale: number }
}
export type VoceScheda = EsercizioScheda | BloccoProtocollo

/** The site's buildProtocolParams (src/lib/import/schedeImport.ts), passed in so this file stays pure. */
type BuildParams = (type: Protocollo, settings: Record<string, unknown>, nested: Array<Record<string, unknown>>) => Record<string, unknown>

/**
 * One `template_exercises` row for a protocol block, as the Excel import saves it:
 * same checks, and `protocol_params` built by the site's own code.
 */
export function protocolBlockRow(
  b: BloccoProtocollo,
  order_index: number,
  label: string,
  nameOf: (exerciseId: string) => string,
  build: BuildParams,
) {
  const where = `Blocco ${order_index + 1} (${label})`
  const first = b.esercizi[0]
  const single = b.protocollo === 'TOP_SET_BACKOFF' || b.protocollo === 'RAMPING'
  if (['EMOM', 'AMRAP', 'SUPERSET', 'RXT'].includes(b.protocollo) && b.esercizi.some((e) => e.ripetizioni == null && e.secondi == null)) {
    throw new Error(`${where}: ogni esercizio deve avere ripetizioni o secondi.`)
  }
  if (single && b.esercizi.length > 1) throw new Error(`${where}: vale per un solo esercizio, apri un altro blocco.`)
  if (single && first.ripetizioni == null) throw new Error(`${where}: indica le ripetizioni.`)
  if (b.protocollo === 'SUPERSET' && b.esercizi.length < 2) throw new Error(`${where}: servono almeno 2 esercizi.`)
  if (b.protocollo === 'AMRAP' && b.durata_minuti == null) throw new Error(`${where}: indica durata_minuti.`)
  if ((b.protocollo === 'LADDER' || b.protocollo === 'RUNNING_TOTAL') && !b.scala?.length) {
    throw new Error(`${where}: indica scala${b.protocollo === 'LADDER' ? ', es. [1,2,3,4]' : ' con il totale di ripetizioni'}.`)
  }
  if ((b.protocollo === 'DEAD_LADDER' || b.protocollo === 'RUNNING_TOTAL') && (b.scala?.length ?? 0) > 1) {
    throw new Error(`${where}: in scala serve un solo numero.`)
  }
  if (b.back_off && b.protocollo !== 'TOP_SET_BACKOFF') throw new Error(`${where}: back_off vale solo per TOP_SET_BACKOFF.`)

  const params = build(
    b.protocollo,
    {
      serie: b.serie ?? null,
      reps: first.ripetizioni ?? null,
      rest: b.recupero_secondi ?? null,
      weight: first.carico_kg || null,
      round: b.round ?? null,
      durata: b.durata_minuti ?? null,
      lavoro: b.lavoro_secondi ?? null,
      pausaEs: b.pausa_esercizi_secondi ?? null,
      pausaGiri: b.pausa_giri_secondi ?? null,
      scala: b.scala ?? null,
      backoff: b.back_off ? { sets: b.back_off.serie, reps: b.back_off.ripetizioni, pct: b.back_off.percentuale } : null,
    },
    b.esercizi.map((e) => {
      const reps = e.ripetizioni ?? null
      const secs = reps === null ? e.secondi ?? null : null
      const weight = e.carico_kg ? e.carico_kg : null
      return {
        exercise_id: e.esercizio_id,
        name: nameOf(e.esercizio_id),
        notes: e.note,
        mode: secs !== null ? 'seconds' : 'reps',
        reps,
        duration_seconds: secs,
        load_mode: weight ? 'kg' : 'bodyweight',
        weight,
        band_color: null,
        other_text: null,
      }
    }),
  )
  const name = b.nome ?? label
  return {
    exercise_id: first.esercizio_id,
    order_index,
    sets: 1,
    reps_min: null,
    reps_max: null,
    rest_seconds: 60,
    prescribed_duration_seconds: null,
    tempo: null,
    notes: null,
    sets_data: [],
    protocol_type: b.protocollo as string,
    protocol_params: { ...params, host_exercise_id: first.esercizio_id, protocol_name: name },
    protocol_name: name as string | null,
  }
}
