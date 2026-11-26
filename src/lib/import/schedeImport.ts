// =====================================================
// IMPORT MASSIVO SCHEDE — lettura + validazione del tracciato Excel
// Tracciato: public/tracciato-import-schede-livelapp.xlsx (generato da docs/import/genera_tracciato.py).
// Puro (nessuna chiamata a Supabase): produce un piano già nel formato salvato dall'editor schede.
// Se c'è anche un solo errore il piano non va eseguito.
// =====================================================

import * as XLSX from 'xlsx';
import { getDefaultParamsForProtocol, PROTOCOL_REGISTRY, type ProtocolType } from '@/lib/protocols/registry';
import { makeNestedExercise } from '@/lib/protocols/nestedExercises';
import { makeAmrapExercise, normalizeAmrapParams } from '@/lib/protocols/amrap';
import { makeEmomExercise, normalizeEmomParams } from '@/lib/protocols/emom';
import { makeSupersetExercise, normalizeSupersetParams, syncSetData } from '@/lib/protocols/superset';
import { makeTimedRoundsExercise, normalizeTimedRoundsParams } from '@/lib/protocols/timedRounds';
import type { LoadMode, SetData } from '@/types/database';

export const SHEETS = {
  schede: 'Schede',
  blocchi: 'Blocchi',
  esercizi: 'Esercizi',
  serie: 'Serie',
  programmi: 'Programmi',
  programmaGiorni: 'Programma_giorni',
  assegnazioni: 'Assegnazioni',
} as const;

type SheetName = (typeof SHEETS)[keyof typeof SHEETS];

export type ImportError = { sheet: SheetName | 'File'; row?: number; field?: string; message: string };

type Row = { __row: number; [key: string]: unknown };

export type ImportContext = {
  /** nome esercizio in minuscolo → esercizio accessibile al PT (pubblico o suo) */
  exercisesByName: Map<string, { id: string; name: string }>;
  /** email atleta in minuscolo → user_id (solo atleti attivi del PT) */
  athletesByEmail: Map<string, string>;
  /** titoli delle schede già esistenti del PT, in minuscolo */
  existingTemplateTitles: Set<string>;
};

export type PlannedItem = {
  exercise_id: string;
  sets: number;
  reps_min: number | null;
  reps_max: number | null;
  rest_seconds: number | null;
  prescribed_duration_seconds: number | null;
  tempo: string | null;
  notes: string | null;
  sets_data: SetData[];
  protocol_type: ProtocolType;
  protocol_params: Record<string, unknown>;
  protocol_name: string | null;
};

export type PlannedTemplate = {
  code: string;
  title: string;
  description: string | null;
  category: string | null;
  difficulty_level: string;
  estimated_duration: number | null;
  muscle_groups: string[];
  tags: string[] | null;
  template_kind: string;
  template_role: 'main' | 'warmup' | 'cooldown';
  warmupCode: string | null;
  cooldownCode: string | null;
  items: PlannedItem[];
};

export type PlannedProgram = {
  code: string;
  name: string;
  description: string | null;
  notes: string | null;
  duration_weeks: number;
  frequency_per_week: number;
  schedules: Array<{ templateCode: string; day_offset: number }>;
};

export type PlannedAssignment = {
  row: number;
  email: string;
  athleteId: string;
  templateCode: string | null;
  programCode: string | null;
  date: Date;
  dueDate: Date | null;
  note: string | null;
};

export type ImportPlan = {
  templates: PlannedTemplate[];
  programs: PlannedProgram[];
  assignments: PlannedAssignment[];
};

export type ImportResult = { errors: ImportError[]; plan: ImportPlan };

const LIVELLI = ['principiante', 'intermedio', 'avanzato', 'agonista', 'nessuno'];
const TIPI_SCHEDA = ['libera', 'propedeutica'];
const RUOLI: Record<string, PlannedTemplate['template_role']> = {
  principale: 'main',
  riscaldamento: 'warmup',
  defaticamento: 'cooldown',
};
const CARICHI: Record<string, LoadMode> = {
  kg: 'kg',
  'corpo libero': 'bodyweight',
  elastico: 'band',
  altro: 'other',
};
const PROTOCOLS = Object.keys(PROTOCOL_REGISTRY) as ProtocolType[];

/** Parametri obbligatori del foglio Blocchi per protocollo (stessa tabella di 'Valori ammessi'). */
export const REQUIRED_BLOCK_PARAMS: Partial<Record<ProtocolType, string[]>> = {
  TOP_SET_BACKOFF: ['top_serie', 'top_reps', 'top_recupero_sec'],
  RAMPING: ['reps', 'recupero_sec'],
  EMOM: ['round', 'durata_round_sec'],
  AMRAP: ['durata_min'],
  SUPERSET: ['serie', 'recupero_tra_round_sec'],
  LADDER: ['serie', 'scala_reps'],
  DEAD_LADDER: ['serie', 'reps_iniziali'],
  TABATA: ['round', 'lavoro_sec', 'recupero_tra_esercizi_sec', 'recupero_tra_round_sec'],
  HIIT: ['round', 'lavoro_sec', 'recupero_tra_esercizi_sec', 'recupero_tra_round_sec'],
  RXT: ['round'],
  RUNNING_TOTAL: ['target_reps'],
};

// ----------------------------------------------------- lettura file

function normHeader(h: unknown): string {
  return String(h ?? '').replace(/\*/g, '').trim().toLowerCase();
}

function isBlank(v: unknown): boolean {
  return v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
}

function readSheet(wb: XLSX.WorkBook, name: SheetName): Row[] | null {
  const ws = wb.Sheets[name];
  if (!ws) return null;
  const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null, blankrows: true });
  const headers = (grid[0] ?? []).map(normHeader);
  const rows: Row[] = [];
  for (let i = 1; i < grid.length; i++) {
    const cells = grid[i] ?? [];
    if (cells.every(isBlank)) continue;
    const row: Row = { __row: i + 1 };
    headers.forEach((h, c) => {
      if (h) row[h] = cells[c] ?? null;
    });
    rows.push(row);
  }
  return rows;
}

export function readWorkbook(data: ArrayBuffer | Uint8Array): XLSX.WorkBook {
  return XLSX.read(data instanceof Uint8Array ? data : new Uint8Array(data), { type: 'array', cellDates: true });
}

// ----------------------------------------------------- validazione

export function validateWorkbook(wb: XLSX.WorkBook, ctx: ImportContext): ImportResult {
  const errors: ImportError[] = [];
  const plan: ImportPlan = { templates: [], programs: [], assignments: [] };

  const sheet = (name: SheetName, required: boolean): Row[] => {
    const rows = readSheet(wb, name);
    if (rows === null) {
      if (required) errors.push({ sheet: 'File', message: `Manca il foglio "${name}". Usa il tracciato ufficiale.` });
      return [];
    }
    return rows;
  };

  const schede = sheet(SHEETS.schede, true);
  const blocchi = sheet(SHEETS.blocchi, true);
  const esercizi = sheet(SHEETS.esercizi, true);
  const serie = sheet(SHEETS.serie, false);
  const programmi = sheet(SHEETS.programmi, false);
  const giorni = sheet(SHEETS.programmaGiorni, false);
  const assegnazioni = sheet(SHEETS.assegnazioni, false);
  if (errors.length) return { errors, plan };
  if (schede.length === 0) {
    errors.push({ sheet: SHEETS.schede, message: 'Nessuna scheda da importare.' });
    return { errors, plan };
  }

  const err = (s: SheetName, r: Row, field: string | undefined, message: string) =>
    errors.push({ sheet: s, row: r.__row, field, message });

  const text = (r: Row, f: string): string | null => {
    const v = r[f];
    if (isBlank(v)) return null;
    return (v instanceof Date ? v.toISOString().slice(0, 10) : String(v)).trim();
  };
  const reqText = (s: SheetName, r: Row, f: string): string | null => {
    const v = text(r, f);
    if (v === null) err(s, r, f, 'Campo obbligatorio mancante.');
    return v;
  };
  const num = (s: SheetName, r: Row, f: string, opts: { int?: boolean; min?: number; max?: number } = {}): number | null => {
    const v = r[f];
    if (isBlank(v)) return null;
    const n = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.'));
    const { int = true, min = 0, max = 100000 } = opts;
    if (!Number.isFinite(n) || (int && !Number.isInteger(n)) || n < min || n > max) {
      err(s, r, f, `Valore non valido "${String(v)}": serve un numero${int ? ' intero' : ''} tra ${min} e ${max}.`);
      return null;
    }
    return n;
  };
  const reqNum = (s: SheetName, r: Row, f: string, opts?: { int?: boolean; min?: number; max?: number }) => {
    if (isBlank(r[f])) {
      err(s, r, f, 'Campo obbligatorio mancante.');
      return null;
    }
    return num(s, r, f, opts);
  };
  const oneOf = (s: SheetName, r: Row, f: string, allowed: string[]): string | null => {
    const v = text(r, f)?.toLowerCase() ?? null;
    if (v !== null && !allowed.includes(v)) err(s, r, f, `Valore "${v}" non ammesso. Valori: ${allowed.join(', ')}.`);
    return v !== null && allowed.includes(v) ? v : null;
  };
  const date = (s: SheetName, r: Row, f: string): Date | null => {
    const v = r[f];
    if (isBlank(v)) return null;
    let d: Date | null = null;
    if (v instanceof Date) d = new Date(v.getFullYear(), v.getMonth(), v.getDate());
    else if (typeof v === 'number') {
      const p = XLSX.SSF.parse_date_code(v);
      if (p) d = new Date(p.y, p.m - 1, p.d);
    } else {
      const m = String(v).trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
      if (m) d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
      if (d && (d.getDate() !== Number(m![1]) || d.getMonth() !== Number(m![2]) - 1)) d = null;
    }
    if (!d || Number.isNaN(d.getTime())) err(s, r, f, `Data non valida "${String(v)}": usa GG/MM/AAAA.`);
    return d;
  };
  const list = (v: string | null) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);
  /** Verifica numerazione 1..n senza buchi né doppioni. */
  const checkSequence = (s: SheetName, rows: Row[], field: string, values: Array<number | null>, scope: string) => {
    const seen = new Map<number, Row>();
    values.forEach((n, i) => {
      if (n === null) return;
      if (seen.has(n)) err(s, rows[i], field, `${field} ${n} ripetuto in ${scope}.`);
      seen.set(n, rows[i]);
    });
    const sorted = [...seen.keys()].sort((a, b) => a - b);
    sorted.forEach((n, i) => {
      if (n !== i + 1) err(s, seen.get(n)!, field, `${field} deve essere 1, 2, 3… senza buchi in ${scope} (trovato ${n}, atteso ${i + 1}).`);
    });
  };

  // ---------------- Schede
  type T = PlannedTemplate & { row: Row };
  const templates = new Map<string, T>();
  const titles = new Set<string>();
  for (const r of schede) {
    const code = reqText(SHEETS.schede, r, 'codice_scheda');
    const title = reqText(SHEETS.schede, r, 'titolo');
    if (code && templates.has(code.toLowerCase())) err(SHEETS.schede, r, 'codice_scheda', `Codice "${code}" ripetuto.`);
    if (title) {
      const key = title.toLowerCase();
      if (ctx.existingTemplateTitles.has(key)) err(SHEETS.schede, r, 'titolo', `Hai già una scheda "${title}". Cambia titolo o elimina quella esistente.`);
      else if (titles.has(key)) err(SHEETS.schede, r, 'titolo', `Titolo "${title}" ripetuto nel file.`);
      titles.add(key);
    }
    const role = oneOf(SHEETS.schede, r, 'ruolo', Object.keys(RUOLI));
    const t: T = {
      row: r,
      code: code ?? '',
      title: title ?? '',
      description: text(r, 'descrizione'),
      category: text(r, 'categoria'),
      difficulty_level: oneOf(SHEETS.schede, r, 'livello', LIVELLI) ?? 'nessuno',
      estimated_duration: num(SHEETS.schede, r, 'durata_stimata_min', { min: 1, max: 600 }),
      muscle_groups: list(text(r, 'gruppi_muscolari')),
      tags: list(text(r, 'tag')).length ? list(text(r, 'tag')) : null,
      template_kind: oneOf(SHEETS.schede, r, 'tipo_scheda', TIPI_SCHEDA) ?? 'libera',
      template_role: role ? RUOLI[role] : 'main',
      warmupCode: text(r, 'scheda_riscaldamento'),
      cooldownCode: text(r, 'scheda_defaticamento'),
      items: [],
    };
    if (code && !templates.has(code.toLowerCase())) templates.set(code.toLowerCase(), t);
  }
  for (const t of templates.values()) {
    for (const [field, linked, role, label] of [
      ['scheda_riscaldamento', t.warmupCode, 'warmup', 'riscaldamento'],
      ['scheda_defaticamento', t.cooldownCode, 'cooldown', 'defaticamento'],
    ] as const) {
      if (!linked) continue;
      const target = templates.get(linked.toLowerCase());
      if (t.template_role !== 'main') err(SHEETS.schede, t.row, field, 'Solo le schede principali possono avere riscaldamento/defaticamento collegati.');
      else if (!target) err(SHEETS.schede, t.row, field, `La scheda "${linked}" non esiste nel foglio Schede.`);
      else if (target.template_role !== role) err(SHEETS.schede, t.row, field, `La scheda "${linked}" deve avere ruolo ${label}.`);
    }
  }
  const templateRef = (s: SheetName, r: Row, f: string): T | null => {
    const code = text(r, f);
    if (!code) return null;
    const t = templates.get(code.toLowerCase());
    if (!t) err(s, r, f, `La scheda "${code}" non esiste nel foglio Schede.`);
    return t ?? null;
  };

  // ---------------- Blocchi
  type B = { row: Row; template: T; n: number; protocol: ProtocolType | null; name: string | null; note: string | null; params: Record<string, number | number[] | null> };
  const blocks = new Map<string, B>();
  const blocksByTemplate = new Map<T, B[]>();
  const blockKey = (t: T, n: number) => `${t.code.toLowerCase()}#${n}`;
  for (const r of blocchi) {
    const t = reqText(SHEETS.blocchi, r, 'codice_scheda') ? templateRef(SHEETS.blocchi, r, 'codice_scheda') : null;
    const n = reqNum(SHEETS.blocchi, r, 'n_blocco', { min: 1, max: 200 });
    const pRaw = reqText(SHEETS.blocchi, r, 'protocollo');
    const protocol = pRaw ? (PROTOCOLS.find((p) => p === pRaw.toUpperCase()) ?? null) : null;
    if (pRaw && !protocol) err(SHEETS.blocchi, r, 'protocollo', `Protocollo "${pRaw}" non ammesso. Valori: ${PROTOCOLS.join(', ')}.`);

    const params: B['params'] = {};
    for (const f of ['serie', 'reps', 'recupero_sec', 'durata_min', 'round', 'durata_round_sec', 'lavoro_sec', 'recupero_tra_esercizi_sec',
      'recupero_tra_round_sec', 'top_serie', 'top_reps', 'top_recupero_sec', 'backoff_serie', 'backoff_reps', 'reps_iniziali',
      'recupero_scalini_sec', 'recupero_serie_sec', 'target_reps', 'pausa_max_sec']) {
      params[f] = num(SHEETS.blocchi, r, f, { min: 0, max: 36000 });
    }
    params.top_carico_kg = num(SHEETS.blocchi, r, 'top_carico_kg', { int: false, max: 1000 });
    params.backoff_perc = num(SHEETS.blocchi, r, 'backoff_perc', { min: 1, max: 90 });
    const scala = text(r, 'scala_reps');
    if (scala) {
      const steps = scala.split(/[,;\s]+/).filter(Boolean).map(Number);
      if (steps.some((x) => !Number.isInteger(x) || x < 1)) err(SHEETS.blocchi, r, 'scala_reps', `Scala "${scala}" non valida: usa numeri interi separati da virgola, es. 1,2,3,4.`);
      else params.scala_reps = steps;
    } else params.scala_reps = null;

    if (protocol) {
      for (const f of REQUIRED_BLOCK_PARAMS[protocol] ?? []) {
        if (params[f] === null || params[f] === undefined) err(SHEETS.blocchi, r, f, `Obbligatorio per il protocollo ${protocol}.`);
      }
      if (protocol === 'TOP_SET_BACKOFF' && params.backoff_serie && (!params.backoff_reps || !params.backoff_perc)) {
        err(SHEETS.blocchi, r, 'backoff_reps', 'Con backoff_serie servono anche backoff_reps e backoff_perc.');
      }
    }
    if (!t || n === null) continue;
    if (blocks.has(blockKey(t, n))) {
      err(SHEETS.blocchi, r, 'n_blocco', `Blocco ${n} ripetuto nella scheda "${t.code}".`);
      continue;
    }
    const b: B = { row: r, template: t, n, protocol, name: text(r, 'nome_blocco'), note: text(r, 'note_blocco'), params };
    blocks.set(blockKey(t, n), b);
    blocksByTemplate.set(t, [...(blocksByTemplate.get(t) ?? []), b]);
  }
  for (const t of templates.values()) {
    const list = blocksByTemplate.get(t) ?? [];
    if (list.length === 0) err(SHEETS.schede, t.row, 'codice_scheda', `La scheda "${t.code}" non ha blocchi nel foglio Blocchi.`);
    checkSequence(SHEETS.blocchi, list.map((b) => b.row), 'n_blocco', list.map((b) => b.n), `scheda "${t.code}"`);
  }

  // ---------------- Esercizi
  type E = {
    row: Row; block: B; order: number; exerciseId: string; name: string;
    sets: number | null; reps: number | null; repsMax: number | null; duration: number | null;
    weight: number | null; loadMode: LoadMode; loadDetail: string | null; rest: number | null; tempo: string | null; notes: string | null;
  };
  const exercisesByBlock = new Map<B, E[]>();
  for (const r of esercizi) {
    const t = reqText(SHEETS.esercizi, r, 'codice_scheda') ? templateRef(SHEETS.esercizi, r, 'codice_scheda') : null;
    const n = reqNum(SHEETS.esercizi, r, 'n_blocco', { min: 1, max: 200 });
    const order = reqNum(SHEETS.esercizi, r, 'ordine', { min: 1, max: 200 });
    const exName = reqText(SHEETS.esercizi, r, 'esercizio');
    const found = exName ? ctx.exercisesByName.get(exName.toLowerCase()) : undefined;
    if (exName && !found) err(SHEETS.esercizi, r, 'esercizio', `Esercizio "${exName}" non trovato nel tuo archivio né nel catalogo pubblico.`);

    const reps = num(SHEETS.esercizi, r, 'reps', { min: 1, max: 1000 });
    const repsMax = num(SHEETS.esercizi, r, 'reps_max', { min: 1, max: 1000 });
    if (reps !== null && repsMax !== null && repsMax < reps) err(SHEETS.esercizi, r, 'reps_max', 'reps_max non può essere minore di reps.');
    const weight = num(SHEETS.esercizi, r, 'carico_kg', { int: false, max: 1000 });
    const loadRaw = oneOf(SHEETS.esercizi, r, 'tipo_carico', Object.keys(CARICHI));
    const tempo = text(r, 'tempo_esecuzione');
    if (tempo && !/^[0-9xX]{4}$/.test(tempo)) err(SHEETS.esercizi, r, 'tempo_esecuzione', `Tempo "${tempo}" non valido: 4 caratteri (cifre o X), es. 3010.`);
    const e = {
      row: r, order: order ?? 0, exerciseId: found?.id ?? '', name: found?.name ?? exName ?? '',
      sets: num(SHEETS.esercizi, r, 'serie', { min: 1, max: 100 }),
      reps, repsMax,
      duration: num(SHEETS.esercizi, r, 'durata_sec', { min: 1, max: 36000 }),
      weight,
      loadMode: loadRaw ? CARICHI[loadRaw] : weight ? 'kg' : 'bodyweight',
      loadDetail: text(r, 'dettaglio_carico'),
      rest: num(SHEETS.esercizi, r, 'recupero_sec', { min: 0, max: 36000 }),
      tempo: tempo ? tempo.toUpperCase() : null,
      notes: text(r, 'note'),
    };
    if (!t || n === null) continue;
    const block = blocks.get(blockKey(t, n));
    if (!block) {
      err(SHEETS.esercizi, r, 'n_blocco', `Il blocco ${n} della scheda "${t.code}" non esiste nel foglio Blocchi.`);
      continue;
    }
    exercisesByBlock.set(block, [...(exercisesByBlock.get(block) ?? []), { ...e, block }]);
  }
  for (const b of blocks.values()) {
    const list = exercisesByBlock.get(b) ?? [];
    const scope = `blocco ${b.n} della scheda "${b.template.code}"`;
    if (list.length === 0) err(SHEETS.blocchi, b.row, 'n_blocco', `Il ${scope} non ha esercizi.`);
    if (b.protocol === 'SUPERSET' && list.length === 1) err(SHEETS.blocchi, b.row, 'protocollo', `Il Superset (${scope}) richiede almeno 2 esercizi.`);
    checkSequence(SHEETS.esercizi, list.map((e) => e.row), 'ordine', list.map((e) => e.order), scope);
    list.sort((a, b2) => a.order - b2.order);
  }

  // ---------------- Serie (solo SET)
  const setsByExercise = new Map<E, Array<{ row: Row; n: number; reps: number | null; duration: number | null; weight: number | null; rest: number | null }>>();
  for (const r of serie) {
    const t = reqText(SHEETS.serie, r, 'codice_scheda') ? templateRef(SHEETS.serie, r, 'codice_scheda') : null;
    const bn = reqNum(SHEETS.serie, r, 'n_blocco', { min: 1, max: 200 });
    const order = reqNum(SHEETS.serie, r, 'ordine', { min: 1, max: 200 });
    const n = reqNum(SHEETS.serie, r, 'n_serie', { min: 1, max: 100 });
    const s = {
      row: r, n: n ?? 0,
      reps: num(SHEETS.serie, r, 'reps', { min: 1, max: 1000 }),
      duration: num(SHEETS.serie, r, 'durata_sec', { min: 1, max: 36000 }),
      weight: num(SHEETS.serie, r, 'carico_kg', { int: false, max: 1000 }),
      rest: num(SHEETS.serie, r, 'recupero_sec', { min: 0, max: 36000 }),
    };
    if (!t || bn === null || order === null || n === null) continue;
    const block = blocks.get(blockKey(t, bn));
    const ex = block ? exercisesByBlock.get(block)?.find((e) => e.order === order) : undefined;
    if (!block || !ex) {
      err(SHEETS.serie, r, 'ordine', `Esercizio ${order} del blocco ${bn} (scheda "${t.code}") non trovato nel foglio Esercizi.`);
      continue;
    }
    if (block.protocol !== 'SET') {
      err(SHEETS.serie, r, 'n_blocco', 'Il foglio Serie vale solo per esercizi di blocchi SET.');
      continue;
    }
    setsByExercise.set(ex, [...(setsByExercise.get(ex) ?? []), s]);
  }
  for (const [ex, list] of setsByExercise) {
    checkSequence(SHEETS.serie, list.map((s) => s.row), 'n_serie', list.map((s) => s.n), `esercizio ${ex.order} del blocco ${ex.block.n} (scheda "${ex.block.template.code}")`);
    list.sort((a, b) => a.n - b.n);
  }

  // ---------------- costruzione elementi scheda
  const load = (e: { weight: number | null; loadMode: LoadMode; loadDetail: string | null }) => ({
    load_mode: e.loadMode,
    weight: e.loadMode === 'kg' ? e.weight : null,
    band_color: e.loadMode === 'band' ? e.loadDetail : null,
    other_text: e.loadMode === 'other' ? e.loadDetail : null,
  });
  const target = (e: E) => {
    const seconds = e.reps === null && e.duration !== null;
    return { mode: (seconds ? 'seconds' : 'reps') as 'seconds' | 'reps', reps: seconds ? null : e.reps, duration_seconds: seconds ? e.duration : null };
  };

  for (const t of templates.values()) {
    for (const b of (blocksByTemplate.get(t) ?? []).sort((a, c) => a.n - c.n)) {
      const exs = exercisesByBlock.get(b) ?? [];
      if (!b.protocol || exs.length === 0) continue;

      if (b.protocol === 'SET') {
        exs.forEach((e, i) => {
          const custom = setsByExercise.get(e);
          if (!custom && e.sets === null) err(SHEETS.esercizi, e.row, 'serie', 'Obbligatorio nei blocchi SET (oppure usa il foglio Serie).');
          if (!custom && e.reps === null && e.duration === null) err(SHEETS.esercizi, e.row, 'reps', 'Indica reps oppure durata_sec.');
          const rest = e.rest ?? 60;
          const setsData: SetData[] = custom
            ? custom.map((s) => {
                const reps = s.reps ?? (s.duration === null ? e.reps : null);
                const duration = s.duration ?? (reps === null ? e.duration : null);
                return {
                  mode: reps === null && duration !== null ? 'seconds' : 'reps',
                  reps, duration_seconds: duration,
                  ...load({ ...e, weight: s.weight ?? e.weight, loadMode: s.weight !== null && e.loadMode === 'bodyweight' ? 'kg' : e.loadMode }),
                  rest_seconds: s.rest ?? rest,
                };
              })
            : Array.from({ length: e.sets ?? 0 }, () => ({ ...target(e), ...load(e), rest_seconds: rest }));
          const first = setsData[0];
          t.items.push({
            exercise_id: e.exerciseId,
            sets: setsData.length,
            reps_min: first?.reps ?? e.reps,
            reps_max: e.repsMax,
            rest_seconds: rest,
            prescribed_duration_seconds: first?.duration_seconds ?? e.duration,
            tempo: e.tempo,
            notes: [i === 0 ? b.note : null, e.notes].filter(Boolean).join(' — ') || null,
            sets_data: setsData,
            protocol_type: 'SET',
            protocol_params: {},
            protocol_name: null,
          });
        });
        continue;
      }

      const protocolName = b.name ?? PROTOCOL_REGISTRY[b.protocol].label;
      t.items.push({
        exercise_id: exs[0].exerciseId,
        sets: 1,
        reps_min: null,
        reps_max: null,
        rest_seconds: 60,
        prescribed_duration_seconds: null,
        tempo: null,
        notes: b.note,
        sets_data: [],
        protocol_type: b.protocol,
        protocol_params: {
          ...buildProtocolParams(b.protocol, b.params, b.note, exs.map((e) => ({ exercise_id: e.exerciseId, name: e.name, notes: e.notes ?? undefined, ...target(e), ...load(e) }))),
          host_exercise_id: exs[0].exerciseId,
          protocol_name: protocolName,
        },
        protocol_name: protocolName,
      });
    }
  }
  plan.templates = [...templates.values()].map(({ row: _row, ...t }) => t);

  // ---------------- Programmi
  type P = PlannedProgram & { row: Row };
  const programs = new Map<string, P>();
  for (const r of programmi) {
    const code = reqText(SHEETS.programmi, r, 'codice_programma');
    const name = reqText(SHEETS.programmi, r, 'nome');
    const weeks = reqNum(SHEETS.programmi, r, 'settimane', { min: 1, max: 104 });
    if (code && programs.has(code.toLowerCase())) err(SHEETS.programmi, r, 'codice_programma', `Codice "${code}" ripetuto.`);
    if (!code || !name || weeks === null || programs.has(code.toLowerCase())) continue;
    programs.set(code.toLowerCase(), {
      row: r, code, name, description: text(r, 'descrizione'), notes: text(r, 'note'), duration_weeks: weeks,
      frequency_per_week: num(SHEETS.programmi, r, 'allenamenti_settimana', { min: 1, max: 14 }) ?? 0,
      schedules: [],
    });
  }
  const daysTaken = new Set<string>();
  for (const r of giorni) {
    const code = reqText(SHEETS.programmaGiorni, r, 'codice_programma');
    const week = reqNum(SHEETS.programmaGiorni, r, 'settimana', { min: 1, max: 104 });
    const day = reqNum(SHEETS.programmaGiorni, r, 'giorno', { min: 1, max: 7 });
    const t = reqText(SHEETS.programmaGiorni, r, 'codice_scheda') ? templateRef(SHEETS.programmaGiorni, r, 'codice_scheda') : null;
    const p = code ? programs.get(code.toLowerCase()) : undefined;
    if (code && !p) err(SHEETS.programmaGiorni, r, 'codice_programma', `Il programma "${code}" non esiste nel foglio Programmi.`);
    if (t && t.template_role !== 'main') err(SHEETS.programmaGiorni, r, 'codice_scheda', 'Nei programmi vanno schede principali (non riscaldamento/defaticamento).');
    if (!p || !t || week === null || day === null) continue;
    if (week > p.duration_weeks) err(SHEETS.programmaGiorni, r, 'settimana', `Il programma "${p.code}" dura ${p.duration_weeks} settimane.`);
    const key = `${p.code.toLowerCase()}#${week}#${day}`;
    if (daysTaken.has(key)) err(SHEETS.programmaGiorni, r, 'giorno', `Settimana ${week}, giorno ${day} già occupato nel programma "${p.code}".`);
    daysTaken.add(key);
    p.schedules.push({ templateCode: t.code, day_offset: (week - 1) * 7 + (day - 1) });
  }
  for (const p of programs.values()) {
    if (p.schedules.length === 0) {
      err(SHEETS.programmi, p.row, 'codice_programma', `Il programma "${p.code}" non ha giorni nel foglio Programma_giorni.`);
      continue;
    }
    p.schedules.sort((a, b) => a.day_offset - b.day_offset);
    if (!p.frequency_per_week) {
      const perWeek = new Map<number, number>();
      for (const s of p.schedules) perWeek.set(Math.floor(s.day_offset / 7), (perWeek.get(Math.floor(s.day_offset / 7)) ?? 0) + 1);
      p.frequency_per_week = Math.max(...perWeek.values());
    }
  }
  plan.programs = [...programs.values()].map(({ row: _row, ...p }) => p);

  // ---------------- Assegnazioni
  for (const r of assegnazioni) {
    const email = reqText(SHEETS.assegnazioni, r, 'email_atleta')?.toLowerCase() ?? null;
    const athleteId = email ? ctx.athletesByEmail.get(email) : undefined;
    if (email && !athleteId) err(SHEETS.assegnazioni, r, 'email_atleta', `"${email}" non è tra i tuoi atleti attivi.`);
    const t = templateRef(SHEETS.assegnazioni, r, 'codice_scheda');
    const pCode = text(r, 'codice_programma');
    const p = pCode ? programs.get(pCode.toLowerCase()) : undefined;
    if (pCode && !p) err(SHEETS.assegnazioni, r, 'codice_programma', `Il programma "${pCode}" non esiste nel foglio Programmi.`);
    const hasT = !isBlank(r.codice_scheda);
    if (hasT === !!pCode) err(SHEETS.assegnazioni, r, 'codice_scheda', 'Indica codice_scheda oppure codice_programma (uno solo).');
    if (t && t.template_role !== 'main') err(SHEETS.assegnazioni, r, 'codice_scheda', 'Si possono assegnare solo schede principali.');
    const d = isBlank(r.data) ? (err(SHEETS.assegnazioni, r, 'data', 'Campo obbligatorio mancante.'), null) : date(SHEETS.assegnazioni, r, 'data');
    if (p && d && d.getDay() !== 1) err(SHEETS.assegnazioni, r, 'data', 'Un programma deve iniziare di lunedì (giorno 1 del foglio Programma_giorni).');
    const due = date(SHEETS.assegnazioni, r, 'scadenza');
    if (pCode && (due || text(r, 'note_pt'))) err(SHEETS.assegnazioni, r, 'scadenza', 'scadenza e note_pt valgono solo per le schede.');
    if (due && d && due < d) err(SHEETS.assegnazioni, r, 'scadenza', 'La scadenza è prima della data.');
    if (!email || !athleteId || !d || (!t && !p)) continue;
    plan.assignments.push({
      row: r.__row, email, athleteId, templateCode: t?.code ?? null, programCode: p?.code ?? null,
      date: d, dueDate: due, note: text(r, 'note_pt'),
    });
  }

  return { errors, plan };
}

// ----------------------------------------------------- parametri protocollo

type NestedInput = {
  exercise_id: string;
  name: string;
  notes?: string;
  mode: 'reps' | 'seconds';
  reps: number | null;
  duration_seconds: number | null;
  load_mode: LoadMode;
  weight: number | null;
  band_color: string | null;
  other_text: string | null;
};

/** Stessa forma di protocol_params salvata dall'editor (vedi seedParamsWithHostExercise + normalize*). */
export function buildProtocolParams(
  type: Exclude<ProtocolType, 'SET'>,
  p: Record<string, number | number[] | null | undefined>,
  note: string | null,
  exs: NestedInput[],
): Record<string, unknown> {
  const n = (k: string) => (typeof p[k] === 'number' ? (p[k] as number) : null);
  const base: Record<string, unknown> = { ...(getDefaultParamsForProtocol(type) as Record<string, unknown>), note: note ?? '' };
  const nested = exs.map((e) => makeNestedExercise(e));
  const withNested = (extra: Record<string, unknown>) => ({ ...base, ...extra, exercises: nested, exercises_count: nested.length });
  const drop = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));

  switch (type) {
    case 'TOP_SET_BACKOFF':
      return withNested(drop({
        top_sets: n('top_serie'), top_reps: n('top_reps'), top_rest: n('top_recupero_sec'), top_kg: n('top_carico_kg'),
        backoff_enabled: !!n('backoff_serie'),
        backoff_sets: n('backoff_serie'), backoff_reps: n('backoff_reps'), backoff_percentage: n('backoff_perc'),
      }));
    case 'RAMPING':
      return withNested(drop({ reps: n('reps'), rest_seconds: n('recupero_sec'), value_type: 'kg' }));
    case 'LADDER':
      return withNested(drop({
        ladder_steps: Array.isArray(p.scala_reps) ? p.scala_reps : null, sets: n('serie'),
        step_rest_seconds: n('recupero_scalini_sec'), set_rest_seconds: n('recupero_serie_sec'),
      }));
    case 'DEAD_LADDER':
      return withNested(drop({
        start_reps: n('reps_iniziali'), sets: n('serie'),
        step_rest_seconds: n('recupero_scalini_sec'), set_rest_seconds: n('recupero_serie_sec'),
      }));
    case 'RXT':
      return withNested({ rounds: n('round') ?? base.rounds, max_rest_seconds: n('pausa_max_sec') });
    case 'RUNNING_TOTAL':
      return withNested(drop({ target_reps: n('target_reps') }));
    case 'AMRAP': {
      const minutes = n('durata_min') ?? 10;
      const raw = { ...base, duration_minutes: minutes, duration_seconds: minutes * 60, exercises: exs.map((e) => makeAmrapExercise(e)), exercises_count: exs.length };
      return { ...raw, ...normalizeAmrapParams(raw) };
    }
    case 'EMOM': {
      const roundDuration = n('durata_round_sec') ?? 60;
      const rounds = n('round') ?? (n('durata_min') ? Math.max(1, Math.floor((n('durata_min')! * 60) / roundDuration)) : 10);
      const raw = {
        ...base, rounds, round_duration: roundDuration, blocks_count: 1,
        blocks: [{ id: 'blk_import', exercises: exs.map((e) => makeEmomExercise(e)) }],
      };
      return { ...raw, ...normalizeEmomParams(raw) };
    }
    case 'TABATA':
    case 'HIIT': {
      const raw = {
        ...base,
        rounds: n('round') ?? base.rounds,
        exercise_duration_seconds: n('lavoro_sec') ?? base.exercise_duration_seconds,
        rest_between_exercises_seconds: n('recupero_tra_esercizi_sec') ?? base.rest_between_exercises_seconds,
        rest_between_rounds_seconds: n('recupero_tra_round_sec') ?? base.rest_between_rounds_seconds,
        exercises: exs.map((e) => makeTimedRoundsExercise({ exercise_id: e.exercise_id, name: e.name, notes: e.notes })),
        exercises_count: exs.length,
      };
      return { ...raw, ...normalizeTimedRoundsParams(raw) };
    }
    case 'SUPERSET': {
      const supersets = n('serie') ?? 3;
      const restBetween = n('recupero_tra_round_sec') ?? 90;
      const exercises = exs.map((e) => makeSupersetExercise({ ...e, notes: e.notes ?? '' }));
      const restEx = n('recupero_tra_esercizi_sec');
      const raw = {
        ...base,
        exercises_count: exercises.length,
        supersets_count: supersets,
        rest_between_supersets: restBetween,
        rest_between_exercises_enabled: restEx !== null,
        rest_between_exercises: restEx,
        exercises,
        set_data: syncSetData([], exercises, supersets, restBetween),
      };
      return { ...raw, ...normalizeSupersetParams(raw) };
    }
  }
}
