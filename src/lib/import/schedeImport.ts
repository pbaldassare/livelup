// =====================================================
// IMPORT MASSIVO SCHEDE — lettura + validazione del tracciato Excel (v2, foglio unico)
// Tracciato: public/tracciato-import-schede-livelapp.xlsx, esempio: public/esempio-import-schede-livelapp.xlsx
// (generati da docs/import/genera_tracciato.py — intestazioni allineate a quelle lette qui).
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
  dettagli: 'Dettagli schede',
  programmi: 'Programmi',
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
  /** chiave = titolo */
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

export type ImportPlan = { templates: PlannedTemplate[]; programs: PlannedProgram[]; assignments: PlannedAssignment[] };
export type ImportResult = { errors: ImportError[]; plan: ImportPlan };

const LIVELLI = ['principiante', 'intermedio', 'avanzato', 'agonista', 'nessuno'];
const TIPI_SCHEDA = ['libera', 'propedeutica'];
const RUOLI: Record<string, PlannedTemplate['template_role']> = { principale: 'main', riscaldamento: 'warmup', defaticamento: 'cooldown' };
const CARICHI: Record<string, LoadMode> = { kg: 'kg', 'corpo libero': 'bodyweight', elastico: 'band', altro: 'other' };
const GIORNI = ['lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato', 'domenica'];

const letters = (s: string) => s.toLowerCase().replace(/[^a-z]/g, '');
const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
/** "Top Set + Back Off", "TOP_SET_BACKOFF", "set standard", "Set" → ProtocolType */
const PROTOCOL_BY_KEY = new Map<string, ProtocolType>(
  (Object.keys(PROTOCOL_REGISTRY) as ProtocolType[]).flatMap((p) => [
    [letters(p), p],
    [letters(PROTOCOL_REGISTRY[p].label), p],
  ]),
);
PROTOCOL_BY_KEY.set('set', 'SET');
const PROTOCOL_LABEL: Record<ProtocolType, string> = Object.fromEntries(
  (Object.keys(PROTOCOL_REGISTRY) as ProtocolType[]).map((p) => [p, p === 'SET' ? 'Set' : PROTOCOL_REGISTRY[p].label]),
) as Record<ProtocolType, string>;

/** Normalizza un nome esercizio per il confronto: maiuscole, ·, trattini e spazi non contano. */
export function exerciseKey(name: string): string {
  return name.toLowerCase().replace(/[·•|_–—-]/g, ' ').replace(/\s+/g, ' ').trim();
}

// ----------------------------------------------------- lettura file

/** "Carico (kg)" → carico, "Elastico / altro" → elastico_altro, "Scheda *" → scheda */
function headerKey(h: unknown): string {
  return String(h ?? '')
    .toLowerCase()
    .replace(/\*/g, '')
    .replace(/\(.*?\)/g, '')
    .trim()
    .replace(/[^a-z0-9àèéìòù]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

const isBlank = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

function readSheet(wb: XLSX.WorkBook, name: SheetName): Row[] | null {
  const ws = wb.Sheets[name];
  if (!ws) return null;
  const grid = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null, blankrows: true });
  const headers = (grid[0] ?? []).map(headerKey);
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

// ----------------------------------------------------- parsing valori

// Plain shape (no discriminated union): the app tsconfig has strictNullChecks off, so narrowing on `ok` does not work.
type Parsed<T> = { ok: boolean; value?: T; message?: string };
const ok = <T,>(value: T): Parsed<T> => ({ ok: true, value });
const bad = <T = never,>(message: string): Parsed<T> => ({ ok: false, message });

function parseNumber(v: unknown, { int = true, min = 0, max = 100000 } = {}): Parsed<number> {
  const n = typeof v === 'number' ? v : Number(String(v).trim().replace(',', '.'));
  if (!Number.isFinite(n) || (int && !Number.isInteger(n)) || n < min || n > max) {
    return bad(`"${String(v)}" non è valido: serve un numero${int ? ' intero' : ''} da ${min} a ${max}.`);
  }
  return ok(n);
}

/** 90 · 90s · 90" · 1'30 · 1'30" · 2' · 2 min · 1:30 → secondi */
export function parseSeconds(v: unknown): Parsed<number> {
  if (typeof v === 'number') return parseNumber(v, { max: 36000 });
  const s = String(v).trim().toLowerCase().replace(/\s+/g, '').replace(/’/g, "'");
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d+)(s|sec|")?$/))) return ok(Number(m[1]));
  if ((m = s.match(/^(\d+)(?:'|min|m)(\d+)?(?:"|s)?$/))) return ok(Number(m[1]) * 60 + Number(m[2] ?? 0));
  if ((m = s.match(/^(\d+):(\d{1,2})$/))) return ok(Number(m[1]) * 60 + Number(m[2]));
  return bad(`"${String(v)}" non è un tempo valido: scrivi 90, 90s, 1'30 o 2'.`);
}

type Reps = { reps: number | null; repsMax: number | null; seconds: number | null };

/** 10 · 8-10 · 30s → reps / range / secondi */
function parseReps(v: unknown): Parsed<Reps> {
  if (typeof v === 'number') {
    const n = parseNumber(v, { min: 1, max: 1000 });
    return n.ok ? ok({ reps: n.value, repsMax: null, seconds: null }) : bad(n.message);
  }
  const s = String(v).trim().toLowerCase().replace(/\s+/g, '');
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d+)$/))) return ok({ reps: Number(m[1]), repsMax: null, seconds: null });
  if ((m = s.match(/^(\d+)[-–](\d+)$/))) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    return b < a ? bad(`Range "${String(v)}": il secondo numero deve essere più grande.`) : ok({ reps: a, repsMax: b, seconds: null });
  }
  if ((m = s.match(/^(\d+)(s|sec|")$/))) return ok({ reps: null, repsMax: null, seconds: Number(m[1]) });
  return bad(`"${String(v)}" non è valido: scrivi 10, 8-10 oppure 30s.`);
}

/** "12/10/8" → ["12","10","8"]; un valore singolo → null (non è una lista) */
function splitList(v: unknown): string[] | null {
  if (typeof v !== 'string' || !v.includes('/')) return null;
  return v.split('/').map((x) => x.trim()).filter(Boolean);
}

function parseDate(v: unknown): Parsed<Date> {
  let d: Date | null = null;
  if (v instanceof Date) d = new Date(v.getFullYear(), v.getMonth(), v.getDate());
  else if (typeof v === 'number') {
    const p = XLSX.SSF.parse_date_code(v);
    if (p) d = new Date(p.y, p.m - 1, p.d);
  } else {
    const m = String(v).trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
    if (m) {
      d = new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
      if (d.getDate() !== Number(m[1]) || d.getMonth() !== Number(m[2]) - 1) d = null;
    }
  }
  return d && !Number.isNaN(d.getTime()) ? ok(d) : bad(`Data "${String(v)}" non valida: usa GG/MM/AAAA.`);
}

// ----------------------------------------------------- validazione

type ExRow = {
  row: Row;
  exerciseId: string;
  name: string;
  sets: number | null;
  reps: number | null;
  repsMax: number | null;
  seconds: number | null;
  repsList: Reps[] | null;
  weight: number | null;
  weightList: number[] | null;
  loadMode: LoadMode | null;
  loadDetail: string | null;
  rest: number | null;
  restList: number[] | null;
  tempo: string | null;
  notes: string | null;
};

type Block = {
  firstRow: Row;
  n: number;
  protocol: ProtocolType;
  name: string | null;
  rows: ExRow[];
  p: {
    round: number | null; durata: number | null; lavoro: number | null; pausaEs: number | null; pausaGiri: number | null;
    scala: number[] | null; backoff: { sets: number; reps: number; pct: number } | null;
  };
};

export function validateWorkbook(wb: XLSX.WorkBook, ctx: ImportContext): ImportResult {
  const errors: ImportError[] = [];
  const plan: ImportPlan = { templates: [], programs: [], assignments: [] };
  const err = (sheet: SheetName, row: Row | undefined, field: string | undefined, message: string) =>
    errors.push({ sheet, row: row?.__row, field, message });

  const schede = readSheet(wb, SHEETS.schede);
  if (!schede) {
    errors.push({ sheet: 'File', message: 'Manca il foglio "Schede". Usa il tracciato scaricato da Livelapp.' });
    return { errors, plan };
  }
  if (schede.length === 0) {
    err(SHEETS.schede, undefined, undefined, 'Il foglio Schede è vuoto.');
    return { errors, plan };
  }

  const text = (r: Row, f: string): string | null => {
    const v = r[f];
    if (isBlank(v)) return null;
    return (v instanceof Date ? v.toISOString().slice(0, 10) : String(v)).trim();
  };
  const field = <T,>(s: SheetName, r: Row, f: string, parse: (v: unknown) => Parsed<T>): T | null => {
    if (isBlank(r[f])) return null;
    const res = parse(r[f]);
    if (!res.ok) err(s, r, f, res.message);
    return res.ok ? res.value : null;
  };
  const num = (s: SheetName, r: Row, f: string, opts?: { int?: boolean; min?: number; max?: number }) =>
    field(s, r, f, (v) => parseNumber(v, opts));
  const oneOf = (s: SheetName, r: Row, f: string, allowed: string[]): string | null => {
    const v = text(r, f)?.toLowerCase() ?? null;
    if (v !== null && !allowed.includes(v)) err(s, r, f, `"${v}" non ammesso. Scegli tra: ${allowed.join(', ')}.`);
    return v !== null && allowed.includes(v) ? v : null;
  };
  const csv = (v: string | null) => (v ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);

  const exercises = new Map<string, { id: string; name: string }>();
  for (const e of ctx.exercisesByName.values()) {
    const k = exerciseKey(e.name);
    if (!exercises.has(k)) exercises.set(k, e);
  }
  const suggest = (name: string): string => {
    const words = exerciseKey(name).split(' ').filter((w) => w.length > 2);
    const hits = [...exercises.values()].filter((e) => words.every((w) => exerciseKey(e.name).includes(w))).slice(0, 3);
    const loose = hits.length ? hits : [...exercises.values()].filter((e) => words.some((w) => exerciseKey(e.name).includes(w))).slice(0, 3);
    return loose.length ? ` Forse intendevi: ${loose.map((e) => `"${e.name}"`).join(', ')}?` : '';
  };

  // ---------------- foglio Schede: righe → schede → blocchi
  const S = SHEETS.schede;
  type T = { title: string; firstRow: Row; blocks: Block[] };
  const templates = new Map<string, T>();
  let current: T | null = null;
  let block: Block | null = null;
  const closed = new Set<string>();

  for (const r of schede) {
    const title = text(r, 'scheda');
    if (title) {
      const key = title.toLowerCase();
      if (current && current.title.toLowerCase() !== key) closed.add(current.title.toLowerCase());
      if (closed.has(key)) err(S, r, 'scheda', `Le righe di "${title}" devono essere tutte una sotto l'altra.`);
      if (!templates.has(key)) templates.set(key, { title, firstRow: r, blocks: [] });
      if (current?.title.toLowerCase() !== key) block = null;
      current = templates.get(key)!;
    }
    if (!current) {
      err(S, r, 'scheda', 'Scrivi il titolo della scheda sulla prima riga.');
      continue;
    }

    const nRaw = num(S, r, 'blocco', { min: 1, max: 200 });
    const protoText = text(r, 'protocollo');
    const proto = protoText ? PROTOCOL_BY_KEY.get(letters(protoText)) ?? null : null;
    if (protoText && !proto) err(S, r, 'protocollo', `Protocollo "${protoText}" non riconosciuto. Scegli dall'elenco.`);

    const startsBlock = !block || (nRaw !== null && nRaw !== block.n);
    if (startsBlock) {
      const n = nRaw ?? (block ? block.n + 1 : 1);
      if (current.blocks.some((b) => b.n === n)) err(S, r, 'blocco', `Il blocco ${n} di "${current.title}" esiste già più sopra.`);
      block = {
        firstRow: r, n, protocol: proto ?? 'SET', name: text(r, 'nome_blocco'), rows: [],
        p: { round: null, durata: null, lavoro: null, pausaEs: null, pausaGiri: null, scala: null, backoff: null },
      };
      current.blocks.push(block);
    } else if (proto && proto !== block!.protocol) {
      err(S, r, 'protocollo', `Il protocollo va scritto sulla prima riga del blocco ${block!.n} (riga ${block!.firstRow.__row}).`);
    }
    const b = block!;

    // block settings: any row of the block, but only once
    const setOnce = <K extends keyof Block['p']>(k: K, f: string, value: Block['p'][K] | null) => {
      if (value === null) return;
      if (b.p[k] !== null && JSON.stringify(b.p[k]) !== JSON.stringify(value)) err(S, r, f, `Valore diverso da quello già indicato per il blocco ${b.n}: scrivilo una volta sola.`);
      b.p[k] = value;
    };
    setOnce('round', 'round', num(S, r, 'round', { min: 1, max: 500 }));
    setOnce('durata', 'durata', num(S, r, 'durata', { min: 1, max: 600 }));
    setOnce('lavoro', 'lavoro', field(S, r, 'lavoro', parseSeconds));
    setOnce('pausaEs', 'pausa_tra_esercizi', field(S, r, 'pausa_tra_esercizi', parseSeconds));
    setOnce('pausaGiri', 'pausa_tra_giri', field(S, r, 'pausa_tra_giri', parseSeconds));
    setOnce('scala', 'scala_obiettivo', field(S, r, 'scala_obiettivo', (v) => {
      const parts = String(v).split(/[,;\s/]+/).filter(Boolean).map(Number);
      return parts.length && parts.every((x) => Number.isInteger(x) && x >= 1)
        ? ok(parts) : bad(`"${String(v)}" non valido: numeri interi separati da virgola, es. 1,2,3,4.`);
    }));
    setOnce('backoff', 'back_off', field(S, r, 'back_off', (v) => {
      const m = String(v).trim().toLowerCase().match(/^(\d+)\s*[x×*]\s*(\d+)\s*(?:[-–]?\s*(\d+)\s*%?)?$/);
      if (!m) return bad(`"${String(v)}" non valido: scrivi serie x ripetizioni -percentuale, es. 3x8 -20%.`);
      const pct = Number(m[3] ?? 20);
      return pct < 1 || pct > 90 ? bad('La percentuale del back off va da 1 a 90.') : ok({ sets: Number(m[1]), reps: Number(m[2]), pct });
    }));

    // exercise
    const exName = text(r, 'esercizio');
    if (!exName) {
      err(S, r, 'esercizio', 'Manca l\'esercizio.');
      continue;
    }
    const found = exercises.get(exerciseKey(exName));
    if (!found) err(S, r, 'esercizio', `"${exName}" non è nel catalogo né nel tuo archivio.${suggest(exName)}`);

    const repsList = splitList(r.ripetizioni);
    const weightList = splitList(r.carico);
    const restList = splitList(r.recupero);
    const repsParsed: Reps[] | null = repsList?.map((x) => {
      const p = parseReps(x);
      if (!p.ok) err(S, r, 'ripetizioni', p.message);
      return p.ok ? p.value : { reps: null, repsMax: null, seconds: null };
    }) ?? null;
    const single = repsList ? null : field(S, r, 'ripetizioni', parseReps);
    const weights = weightList?.map((x) => {
      const p = parseNumber(x, { int: false, max: 1000 });
      if (!p.ok) err(S, r, 'carico', p.message);
      return p.ok ? p.value : 0;
    }) ?? null;
    const rests = restList?.map((x) => {
      const p = parseSeconds(x);
      if (!p.ok) err(S, r, 'recupero', p.message);
      return p.ok ? p.value : 0;
    }) ?? null;
    const loadRaw = oneOf(S, r, 'tipo_carico', Object.keys(CARICHI));
    const tempo = text(r, 'tempo_esecuzione');
    if (tempo && !/^[0-9xX]{4}$/.test(tempo)) err(S, r, 'tempo_esecuzione', `"${tempo}" non valido: 4 caratteri (cifre o X), es. 3010.`);
    const seconds = num(S, r, 'secondi', { min: 1, max: 36000 });

    b.rows.push({
      row: r,
      exerciseId: found?.id ?? '',
      name: found?.name ?? exName,
      sets: num(S, r, 'serie', { min: 1, max: 100 }),
      reps: single?.reps ?? null,
      repsMax: single?.repsMax ?? null,
      seconds: single?.seconds ?? seconds,
      repsList: repsParsed,
      weight: weightList ? null : num(S, r, 'carico', { int: false, max: 1000 }),
      weightList: weights,
      loadMode: loadRaw ? CARICHI[loadRaw] : null,
      loadDetail: text(r, 'elastico_altro'),
      rest: restList ? null : field(S, r, 'recupero', parseSeconds),
      restList: rests,
      tempo: tempo ? tempo.toUpperCase() : null,
      notes: text(r, 'note'),
    });
  }

  for (const t of templates.values()) {
    if (ctx.existingTemplateTitles.has(t.title.toLowerCase())) {
      err(S, t.firstRow, 'scheda', `Hai già una scheda "${t.title}". Cambia titolo o elimina quella esistente.`);
    }
  }

  // ---------------- Dettagli schede
  type D = { role: PlannedTemplate['template_role']; warmup: string | null; cooldown: string | null; row: Row; rest: Partial<PlannedTemplate> };
  const details = new Map<string, D>();
  for (const r of readSheet(wb, SHEETS.dettagli) ?? []) {
    const title = text(r, 'scheda');
    const D2 = SHEETS.dettagli;
    if (!title) {
      err(D2, r, 'scheda', 'Manca il titolo della scheda.');
      continue;
    }
    const key = title.toLowerCase();
    if (!templates.has(key)) err(D2, r, 'scheda', `"${title}" non è nel foglio Schede.`);
    if (details.has(key)) err(D2, r, 'scheda', `"${title}" compare due volte.`);
    const role = oneOf(D2, r, 'ruolo', Object.keys(RUOLI));
    const tags = csv(text(r, 'tag'));
    details.set(key, {
      row: r,
      role: role ? RUOLI[role] : 'main',
      warmup: text(r, 'riscaldamento'),
      cooldown: text(r, 'defaticamento'),
      rest: {
        description: text(r, 'descrizione'),
        category: text(r, 'categoria'),
        difficulty_level: oneOf(D2, r, 'livello', LIVELLI) ?? 'nessuno',
        estimated_duration: num(D2, r, 'durata', { min: 1, max: 600 }),
        muscle_groups: csv(text(r, 'gruppi_muscolari')),
        tags: tags.length ? tags : null,
        template_kind: oneOf(D2, r, 'tipo_scheda', TIPI_SCHEDA) ?? 'libera',
      },
    });
  }
  const roleOf = (key: string) => details.get(key)?.role ?? 'main';
  for (const d of details.values()) {
    for (const [f, linked, role, label] of [
      ['riscaldamento', d.warmup, 'warmup', 'riscaldamento'],
      ['defaticamento', d.cooldown, 'cooldown', 'defaticamento'],
    ] as const) {
      if (!linked) continue;
      if (d.role !== 'main') err(SHEETS.dettagli, d.row, f, 'Solo le schede principali possono avere riscaldamento/defaticamento collegati.');
      else if (!templates.has(linked.toLowerCase())) err(SHEETS.dettagli, d.row, f, `"${linked}" non è nel foglio Schede.`);
      else if (roleOf(linked.toLowerCase()) !== role) err(SHEETS.dettagli, d.row, f, `"${linked}" deve avere ruolo ${label} (colonna Ruolo).`);
    }
  }

  // ---------------- costruzione elementi scheda
  const loadOf = (mode: LoadMode | null, weight: number | null, detail: string | null) => {
    const m: LoadMode = mode ?? (weight ? 'kg' : 'bodyweight');
    return {
      load_mode: m,
      weight: m === 'kg' ? weight : null,
      band_color: m === 'band' ? detail : null,
      other_text: m === 'other' ? detail : null,
    };
  };
  const targetOf = (e: ExRow) =>
    e.reps === null && e.seconds !== null
      ? { mode: 'seconds' as const, reps: null, duration_seconds: e.seconds }
      : { mode: 'reps' as const, reps: e.reps, duration_seconds: null };

  for (const t of templates.values()) {
    const key = t.title.toLowerCase();
    const d = details.get(key);
    const items: PlannedItem[] = [];
    for (const b of t.blocks) {
      const where = `blocco ${b.n} di "${t.title}"`;
      const listUsed = b.rows.find((e) => e.repsList || e.weightList || e.restList);
      if (b.protocol !== 'SET' && listUsed) {
        err(S, listUsed.row, 'ripetizioni', 'Le serie diverse (12/10/8) si usano solo nei Set.');
      }
      if (b.protocol !== 'SET' && b.rows.some((e) => e.repsMax !== null)) {
        err(S, b.rows.find((e) => e.repsMax !== null)!.row, 'ripetizioni', 'I range (8-10) si usano solo nei Set: scrivi un numero.');
      }
      const needTarget = ['EMOM', 'AMRAP', 'SUPERSET', 'RXT'].includes(b.protocol);
      if (needTarget) {
        for (const e of b.rows) if (e.reps === null && e.seconds === null) err(S, e.row, 'ripetizioni', `Indica Ripetizioni o Secondi (${PROTOCOL_LABEL[b.protocol]}).`);
      }
      const single = b.protocol === 'TOP_SET_BACKOFF' || b.protocol === 'RAMPING';
      if (single && b.rows.length > 1) err(S, b.rows[1].row, 'esercizio', `${PROTOCOL_LABEL[b.protocol]} vale per un solo esercizio: apri un nuovo blocco.`);
      if (single && b.rows[0] && b.rows[0].reps === null) err(S, b.rows[0].row, 'ripetizioni', `Obbligatorio per ${PROTOCOL_LABEL[b.protocol]}.`);
      if (b.protocol === 'SUPERSET' && b.rows.length < 2) err(S, b.firstRow, 'esercizio', `Il Superset (${where}) richiede almeno 2 esercizi.`);
      if (b.protocol === 'AMRAP' && b.p.durata === null) err(S, b.firstRow, 'durata', 'Durata (min) obbligatoria per AMRAP.');
      if (b.protocol === 'LADDER' && !b.p.scala) err(S, b.firstRow, 'scala_obiettivo', 'Scala obbligatoria per la Ladder, es. 1,2,3,4.');
      if (b.protocol === 'RUNNING_TOTAL' && !b.p.scala) err(S, b.firstRow, 'scala_obiettivo', 'Indica il totale di ripetizioni da completare.');
      if ((b.protocol === 'DEAD_LADDER' || b.protocol === 'RUNNING_TOTAL') && b.p.scala && b.p.scala.length > 1) {
        err(S, b.firstRow, 'scala_obiettivo', 'Qui serve un solo numero.');
      }
      if (b.p.backoff && b.protocol !== 'TOP_SET_BACKOFF') err(S, b.firstRow, 'back_off', 'Il Back off vale solo per Top Set + Back Off.');
      if (b.rows.length === 0) continue;

      if (b.protocol === 'SET') {
        b.rows.forEach((e) => {
          const lengths = [e.repsList, e.weightList, e.restList].filter(Boolean).map((l) => l!.length);
          const n = lengths[0] ?? e.sets;
          if (lengths.some((l) => l !== lengths[0])) err(S, e.row, 'ripetizioni', 'Ripetizioni, Carico e Recupero devono avere lo stesso numero di serie.');
          else if (lengths.length && e.sets !== null && e.sets !== n) err(S, e.row, 'serie', `Serie = ${e.sets} ma hai indicato ${n} valori.`);
          if (!n) err(S, e.row, 'serie', 'Indica le serie.');
          if (!e.repsList && e.reps === null && e.seconds === null) err(S, e.row, 'ripetizioni', 'Indica Ripetizioni o Secondi.');
          const count = n ?? 0;
          const setsData: SetData[] = Array.from({ length: count }, (_, k) => {
            const rp = e.repsList?.[k];
            const reps = rp ? rp.reps : e.reps;
            const secs = rp ? rp.seconds : e.reps === null ? e.seconds : null;
            const weight = e.weightList?.[k] ?? e.weight;
            return {
              mode: reps === null && secs !== null ? 'seconds' : 'reps',
              reps,
              duration_seconds: reps === null ? secs : null,
              ...loadOf(e.loadMode, weight, e.loadDetail),
              rest_seconds: e.restList?.[k] ?? e.rest ?? 60,
            };
          });
          items.push({
            exercise_id: e.exerciseId,
            sets: count,
            reps_min: setsData[0]?.reps ?? e.reps,
            reps_max: e.repsMax,
            rest_seconds: setsData[0]?.rest_seconds ?? e.rest ?? 60,
            prescribed_duration_seconds: setsData[0]?.duration_seconds ?? null,
            tempo: e.tempo,
            notes: e.notes,
            sets_data: setsData,
            protocol_type: 'SET',
            protocol_params: {},
            protocol_name: null,
          });
        });
        continue;
      }

      const first = b.rows[0];
      const protocolName = b.name ?? PROTOCOL_LABEL[b.protocol];
      items.push({
        exercise_id: first.exerciseId,
        sets: 1,
        reps_min: null,
        reps_max: null,
        rest_seconds: 60,
        prescribed_duration_seconds: null,
        tempo: null,
        notes: null,
        sets_data: [],
        protocol_type: b.protocol,
        protocol_params: {
          ...buildProtocolParams(b.protocol as Exclude<ProtocolType, 'SET'>, {
            ...b.p,
            serie: first.sets,
            reps: first.reps,
            rest: first.rest,
            weight: first.weight,
          }, b.rows.map((e) => ({
            exercise_id: e.exerciseId,
            name: e.name,
            notes: e.notes ?? undefined,
            ...targetOf(e),
            ...loadOf(e.loadMode, e.weight, e.loadDetail),
          }))),
          host_exercise_id: first.exerciseId,
          protocol_name: protocolName,
        },
        protocol_name: protocolName,
      });
    }

    plan.templates.push({
      code: t.title,
      title: t.title,
      description: null,
      category: null,
      difficulty_level: 'nessuno',
      estimated_duration: null,
      muscle_groups: [],
      tags: null,
      template_kind: 'libera',
      ...d?.rest,
      template_role: d?.role ?? 'main',
      warmupCode: d?.warmup ?? null,
      cooldownCode: d?.cooldown ?? null,
      items,
    });
  }

  // ---------------- Programmi
  const P = SHEETS.programmi;
  type Pr = PlannedProgram & { row: Row; maxWeek: number; days: Set<string> };
  const programs = new Map<string, Pr>();
  let prog: Pr | null = null;
  for (const r of readSheet(wb, P) ?? []) {
    const name = text(r, 'programma');
    if (name) {
      const key = name.toLowerCase();
      if (!programs.has(key)) {
        programs.set(key, { row: r, code: name, name, description: null, notes: null, duration_weeks: 0, frequency_per_week: 0, schedules: [], maxWeek: 0, days: new Set() });
      }
      prog = programs.get(key)!;
    }
    if (!prog) {
      err(P, r, 'programma', 'Scrivi il nome del programma sulla prima riga.');
      continue;
    }
    const weeks = num(P, r, 'settimane', { min: 1, max: 104 });
    if (weeks !== null) {
      if (prog.duration_weeks && prog.duration_weeks !== weeks) err(P, r, 'settimane', 'Valore diverso da quello già indicato per questo programma.');
      prog.duration_weeks = weeks;
    }
    const week = num(P, r, 'settimana', { min: 1, max: 104 });
    const dayText = text(r, 'giorno')?.toLowerCase() ?? null;
    // lunedì · lunedi · lun · 1 (the 3-letter prefixes are unique)
    const day = dayText === null ? null
      : /^[1-7]$/.test(dayText) ? Number(dayText)
      : GIORNI.findIndex((g) => dayText.length >= 3 && plain(g).startsWith(plain(dayText).slice(0, 3)) && plain(g).startsWith(plain(dayText))) + 1 || null;
    if (dayText !== null && !day) err(P, r, 'giorno', `"${dayText}" non è un giorno: scrivi lunedì … domenica.`);
    const tTitle = text(r, 'scheda');
    if (week === null) err(P, r, 'settimana', 'Manca la settimana.');
    if (dayText === null) err(P, r, 'giorno', 'Manca il giorno.');
    if (!tTitle) err(P, r, 'scheda', 'Manca la scheda.');
    else if (!templates.has(tTitle.toLowerCase())) err(P, r, 'scheda', `"${tTitle}" non è nel foglio Schede.`);
    else if (roleOf(tTitle.toLowerCase()) !== 'main') err(P, r, 'scheda', 'Nei programmi vanno schede principali (non riscaldamento/defaticamento).');
    if (week === null || !day || !tTitle || !templates.has(tTitle.toLowerCase())) continue;
    const slot = `${week}#${day}`;
    if (prog.days.has(slot)) err(P, r, 'giorno', `Settimana ${week}, ${GIORNI[day - 1]} è già occupato in "${prog.name}".`);
    prog.days.add(slot);
    prog.maxWeek = Math.max(prog.maxWeek, week);
    prog.schedules.push({ templateCode: templates.get(tTitle.toLowerCase())!.title, day_offset: (week - 1) * 7 + (day - 1) });
  }
  for (const p of programs.values()) {
    if (!p.duration_weeks) p.duration_weeks = p.maxWeek || 1;
    if (p.maxWeek > p.duration_weeks) err(P, p.row, 'settimane', `"${p.name}" dura ${p.duration_weeks} settimane ma usi la settimana ${p.maxWeek}.`);
    if (!p.schedules.length) continue;
    p.schedules.sort((a, b) => a.day_offset - b.day_offset);
    const perWeek = new Map<number, number>();
    for (const s of p.schedules) perWeek.set(Math.floor(s.day_offset / 7), (perWeek.get(Math.floor(s.day_offset / 7)) ?? 0) + 1);
    p.frequency_per_week = Math.max(...perWeek.values());
    const { row: _r, maxWeek: _m, days: _d, ...clean } = p;
    plan.programs.push(clean);
  }

  // ---------------- Assegnazioni
  const A = SHEETS.assegnazioni;
  for (const r of readSheet(wb, A) ?? []) {
    const email = text(r, 'email_atleta')?.toLowerCase() ?? null;
    const athleteId = email ? ctx.athletesByEmail.get(email) : undefined;
    if (!email) err(A, r, 'email_atleta', 'Manca l\'email.');
    else if (!athleteId) err(A, r, 'email_atleta', `"${email}" non è tra i tuoi atleti attivi.`);
    const what = text(r, 'scheda_o_programma');
    const p = what ? programs.get(what.toLowerCase()) : undefined;
    const t = what ? templates.get(what.toLowerCase()) : undefined;
    if (!what) err(A, r, 'scheda_o_programma', 'Indica la scheda o il programma.');
    else if (p && t) err(A, r, 'scheda_o_programma', `"${what}" è sia una scheda sia un programma: cambia uno dei due nomi.`);
    else if (!p && !t) err(A, r, 'scheda_o_programma', `"${what}" non è nei fogli Schede o Programmi.`);
    else if (t && roleOf(what.toLowerCase()) !== 'main') err(A, r, 'scheda_o_programma', 'Si possono assegnare solo schede principali.');
    const date = isBlank(r.data) ? (err(A, r, 'data', 'Manca la data.'), null) : field(A, r, 'data', parseDate);
    if (p && date && date.getDay() !== 1) err(A, r, 'data', 'Un programma deve iniziare di lunedì.');
    const due = field(A, r, 'scadenza', parseDate);
    if (p && (due || text(r, 'nota'))) err(A, r, 'scadenza', 'Scadenza e Nota valgono solo per le schede.');
    if (due && date && due < date) err(A, r, 'scadenza', 'La scadenza è prima della data.');
    if (!email || !athleteId || !date || (!p && !t) || (p && t)) continue;
    plan.assignments.push({
      row: r.__row, email, athleteId,
      templateCode: t ? t.title : null,
      programCode: p ? p.name : null,
      date, dueDate: due, note: text(r, 'nota'),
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

export type BlockSettings = {
  serie: number | null;
  reps: number | null;
  rest: number | null;
  weight: number | null;
  round: number | null;
  durata: number | null;
  lavoro: number | null;
  pausaEs: number | null;
  pausaGiri: number | null;
  scala: number[] | null;
  backoff: { sets: number; reps: number; pct: number } | null;
};

/** Stessa forma di protocol_params salvata dall'editor (vedi seedParamsWithHostExercise + normalize*). */
export function buildProtocolParams(
  type: Exclude<ProtocolType, 'SET'>,
  p: BlockSettings,
  exs: NestedInput[],
): Record<string, unknown> {
  const base: Record<string, unknown> = { ...(getDefaultParamsForProtocol(type) as Record<string, unknown>), note: '' };
  const nested = exs.map((e) => makeNestedExercise(e));
  const drop = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== null && v !== undefined));
  const withNested = (extra: Record<string, unknown>) => ({ ...base, ...drop(extra), exercises: nested, exercises_count: nested.length });

  switch (type) {
    case 'TOP_SET_BACKOFF':
      return withNested({
        top_sets: p.serie ?? 1, top_reps: p.reps, top_rest: p.rest ?? 120, top_kg: p.weight,
        backoff_enabled: !!p.backoff,
        backoff_sets: p.backoff?.sets, backoff_reps: p.backoff?.reps, backoff_percentage: p.backoff?.pct,
      });
    case 'RAMPING':
      return withNested({ reps: p.reps, rest_seconds: p.rest ?? 120, value_type: 'kg' });
    case 'LADDER':
      return withNested({ ladder_steps: p.scala, sets: p.serie, step_rest_seconds: p.pausaEs, set_rest_seconds: p.pausaGiri });
    case 'DEAD_LADDER':
      return withNested({ start_reps: p.scala?.[0], sets: p.serie, step_rest_seconds: p.pausaEs, set_rest_seconds: p.pausaGiri });
    case 'RXT':
      return withNested({ rounds: p.round, max_rest_seconds: p.pausaGiri });
    case 'RUNNING_TOTAL':
      return withNested({ target_reps: p.scala?.[0] });
    case 'AMRAP': {
      const minutes = p.durata ?? 10;
      const raw = { ...base, duration_minutes: minutes, duration_seconds: minutes * 60, exercises: exs.map((e) => makeAmrapExercise(e)), exercises_count: exs.length };
      return { ...raw, ...normalizeAmrapParams(raw) };
    }
    case 'EMOM': {
      const roundDuration = p.lavoro ?? 60;
      const rounds = p.round ?? (p.durata ? Math.max(1, Math.floor((p.durata * 60) / roundDuration)) : 10);
      const raw = { ...base, rounds, round_duration: roundDuration, blocks_count: 1, blocks: [{ id: 'blk_import', exercises: exs.map((e) => makeEmomExercise(e)) }] };
      return { ...raw, ...normalizeEmomParams(raw) };
    }
    case 'TABATA':
    case 'HIIT': {
      const raw = {
        ...base,
        ...drop({
          rounds: p.round,
          exercise_duration_seconds: p.lavoro,
          rest_between_exercises_seconds: p.pausaEs,
          rest_between_rounds_seconds: p.pausaGiri,
        }),
        exercises: exs.map((e) => makeTimedRoundsExercise({ exercise_id: e.exercise_id, name: e.name, notes: e.notes })),
        exercises_count: exs.length,
      };
      return { ...raw, ...normalizeTimedRoundsParams(raw) };
    }
    case 'SUPERSET': {
      const supersets = p.serie ?? 3;
      const restBetween = p.pausaGiri ?? 90;
      const exercises = exs.map((e) => makeSupersetExercise({ ...e, notes: e.notes ?? '' }));
      const raw = {
        ...base,
        exercises_count: exercises.length,
        supersets_count: supersets,
        rest_between_supersets: restBetween,
        rest_between_exercises_enabled: true,
        rest_between_exercises: p.pausaEs ?? 30,
        exercises,
        set_data: syncSetData([], exercises, supersets, restBetween),
      };
      return { ...raw, ...normalizeSupersetParams(raw) };
    }
  }
}
