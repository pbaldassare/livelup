import { readFileSync } from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { parseSeconds, readWorkbook, validateWorkbook, type ImportContext } from '@/lib/import/schedeImport';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose view of protocol_params JSON in assertions
type Params = Record<string, any>;

const PUBLIC = path.resolve(__dirname, '../../../public');
const load = (file: string) => readWorkbook(new Uint8Array(readFileSync(path.join(PUBLIC, file))));
const example = () => load('esempio-import-schede-livelapp.xlsx');

/** Every catalog exercise exists, one known athlete. */
function contextFrom(wb: XLSX.WorkBook, extra: Partial<ImportContext> = {}): ImportContext {
  const names = XLSX.utils.sheet_to_json<{ Esercizio: string }>(wb.Sheets['Catalogo esercizi']);
  return {
    exercisesByName: new Map(names.map((r, i) => [r.Esercizio.toLowerCase(), { id: `ex-${i}`, name: r.Esercizio }])),
    athletesByEmail: new Map([['atleta.esempio@email.it', 'athlete-1']]),
    existingTemplateTitles: new Set(),
    ...extra,
  };
}

const set = (wb: XLSX.WorkBook, sheet: string, addr: string, v: unknown) =>
  XLSX.utils.sheet_add_aoa(wb.Sheets[sheet], [[v]], { origin: addr });

describe('schedeImport v2 — esempio compilato', () => {
  it('accepts the example and builds the editor shapes', () => {
    const wb = example();
    const { errors, plan } = validateWorkbook(wb, contextFrom(wb));
    expect(errors).toEqual([]);

    expect(plan.templates.map((t) => [t.title, t.template_role, t.items.length])).toEqual([
      ['Riscaldamento articolare', 'warmup', 2],
      ['Stretching finale', 'cooldown', 1],
      ['Full Body A — Forza', 'main', 5],
      ['Condizionamento Tabata', 'main', 1],
    ]);
    const warm = plan.templates[0];
    expect(warm.items[0]).toMatchObject({ sets: 2, reps_min: null, prescribed_duration_seconds: 45, rest_seconds: 15 });
    expect(warm.items[0].sets_data[0]).toMatchObject({ mode: 'seconds', duration_seconds: 45, load_mode: 'bodyweight' });

    const fb = plan.templates[2];
    expect(fb).toMatchObject({ warmupCode: 'Riscaldamento articolare', cooldownCode: 'Stretching finale', difficulty_level: 'intermedio', estimated_duration: 60 });
    expect(fb.items.map((i) => i.protocol_type)).toEqual(['TOP_SET_BACKOFF', 'SUPERSET', 'EMOM', 'SET', 'SET']);

    const top = fb.items[0].protocol_params as Params;
    expect(top).toMatchObject({ top_sets: 1, top_reps: 5, top_rest: 180, top_kg: 10, backoff_enabled: true, backoff_sets: 3, backoff_reps: 8, backoff_percentage: 20 });
    expect(fb.items[0].protocol_name).toBe('Trazioni pesanti');

    const ss = fb.items[1].protocol_params as Params;
    expect(ss).toMatchObject({ supersets_count: 4, rest_between_supersets: 90, rest_between_exercises: 30 });
    expect(ss.set_data).toHaveLength(2);
    expect(ss.exercises[1]).toMatchObject({ reps: 12, notes: 'Gomiti stretti' });

    const emom = fb.items[2].protocol_params as Params;
    expect(emom).toMatchObject({ rounds: 10, round_duration: 60 });
    expect(emom.blocks[0].exercises.map((e: Params) => [e.mode, e.reps, e.duration_seconds])).toEqual([['seconds', null, 20], ['reps', 10, null]]);

    // 12/10/8 reps, 10/12/14 kg, 90/90/120 rest
    expect(fb.items[3].sets_data.map((s) => [s.reps, s.weight, s.rest_seconds, s.load_mode])).toEqual([
      [12, 10, 90, 'kg'], [10, 12, 90, 'kg'], [8, 14, 120, 'kg'],
    ]);
    expect(fb.items[3]).toMatchObject({ tempo: '3010', notes: 'Manubri' });
    // range 6-8, rest 1'
    expect(fb.items[4]).toMatchObject({ sets: 3, reps_min: 6, reps_max: 8, rest_seconds: 60 });

    const tabata = plan.templates[3].items[0].protocol_params as Params;
    expect(tabata).toMatchObject({ rounds: 8, exercise_duration_seconds: 20, rest_between_exercises_seconds: 10, exercises_count: 2 });

    expect(plan.programs).toEqual([expect.objectContaining({ name: 'Forza 4 settimane', duration_weeks: 4, frequency_per_week: 2 })]);
    expect(plan.programs[0].schedules.map((s) => s.day_offset)).toEqual([0, 3, 7, 10]);
    expect(plan.assignments.map((a) => [a.templateCode, a.programCode])).toEqual([
      ['Full Body A — Forza', null], [null, 'Forza 4 settimane'],
    ]);
  });

  it('matches exercise names loosely and suggests close ones', () => {
    const wb = example();
    set(wb, 'Schede', 'E6', 'dip  bar dips'); // no "·", lower case, extra space
    set(wb, 'Schede', 'E7', 'Diamond Pushup');
    const { errors } = validateWorkbook(wb, contextFrom(wb));
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ sheet: 'Schede', row: 7, field: 'esercizio' });
    expect(errors[0].message).toContain('Forse intendevi');
  });

  it('reports structural mistakes with sheet, row and column', () => {
    const wb = example();
    set(wb, 'Schede', 'C9', 'Superset'); // protocol on a non-first row of the EMOM block
    set(wb, 'Schede', 'G10', '12/10'); // 2 reps for 3 loads
    set(wb, 'Schede', 'A13', 'Riscaldamento articolare'); // reopens a finished sheet
    set(wb, 'Assegnazioni', 'C3', new Date(2026, 11, 8)); // program starting on a Tuesday
    const ctx = contextFrom(wb, { existingTemplateTitles: new Set(['stretching finale']) });
    const got = validateWorkbook(wb, ctx).errors.map((e) => `${e.sheet}:${e.row}:${e.field}`);
    expect(got).toEqual(expect.arrayContaining([
      'Schede:9:protocollo', 'Schede:10:ripetizioni', 'Schede:13:scheda', 'Schede:4:scheda', 'Assegnazioni:3:data',
    ]));
  });

  it('requires protocol settings without defaults', () => {
    const wb = example();
    set(wb, 'Schede', 'C12', 'AMRAP'); // Tabata → AMRAP without duration and without reps
    const got = validateWorkbook(wb, contextFrom(wb)).errors.map((e) => `${e.row}:${e.field}`);
    expect(got).toEqual(expect.arrayContaining(['12:durata', '12:ripetizioni', '13:ripetizioni']));
  });

  it('the empty template has no data and is rejected as empty', () => {
    const wb = load('tracciato-import-schede-livelapp.xlsx');
    expect(validateWorkbook(wb, contextFrom(wb)).errors).toEqual([expect.objectContaining({ sheet: 'Schede', message: 'Il foglio Schede è vuoto.' })]);
  });

  it('parses the rest formats', () => {
    expect(["90", 90, "90s", "1'30", "1'30\"", "2'", "2 min", "1:30"].map((v) => parseSeconds(v))).toEqual(
      [90, 90, 90, 90, 90, 120, 120, 90].map((value) => ({ ok: true, value })),
    );
    expect(parseSeconds('tanto').ok).toBe(false);
  });
});
