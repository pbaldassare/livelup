import { readFileSync } from 'node:fs';
import path from 'node:path';
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { readWorkbook, validateWorkbook, type ImportContext } from '@/lib/import/schedeImport';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose view of protocol_params JSON in assertions
type Params = Record<string, any>;

const TRACCIATO = path.resolve(__dirname, '../../../public/tracciato-import-schede-livelapp.xlsx');

function loadTracciato() {
  return readWorkbook(new Uint8Array(readFileSync(TRACCIATO)));
}

/** Context: every exercise of the catalog sheet exists, one known athlete. */
function contextFrom(wb: XLSX.WorkBook, extra: Partial<ImportContext> = {}): ImportContext {
  const names = XLSX.utils.sheet_to_json<{ esercizio: string }>(wb.Sheets['Catalogo esercizi']);
  return {
    exercisesByName: new Map(names.map((r, i) => [r.esercizio.toLowerCase(), { id: `ex-${i}`, name: r.esercizio }])),
    athletesByEmail: new Map([['atleta.esempio@email.it', 'athlete-1']]),
    existingTemplateTitles: new Set(),
    ...extra,
  };
}

function setCell(wb: XLSX.WorkBook, sheet: string, addr: string, v: unknown) {
  XLSX.utils.sheet_add_aoa(wb.Sheets[sheet], [[v]], { origin: addr });
}

describe('schedeImport — tracciato ufficiale', () => {
  it('accepts the example rows and builds the editor shapes', () => {
    const wb = loadTracciato();
    const { errors, plan } = validateWorkbook(wb, contextFrom(wb));
    expect(errors).toEqual([]);

    expect(plan.templates.map((t) => [t.code, t.template_role])).toEqual([
      ['RISC-1', 'warmup'], ['DEF-1', 'cooldown'], ['FB-A', 'main'], ['COND-1', 'main'],
    ]);
    const fb = plan.templates.find((t) => t.code === 'FB-A')!;
    expect(fb.warmupCode).toBe('RISC-1');
    expect(fb.items.map((i) => i.protocol_type)).toEqual(['TOP_SET_BACKOFF', 'SUPERSET', 'EMOM', 'SET']);

    const top = fb.items[0].protocol_params as Params;
    expect(top).toMatchObject({ top_sets: 1, top_reps: 5, top_rest: 180, top_kg: 10, backoff_enabled: true, backoff_percentage: 20 });
    expect(top.exercises).toHaveLength(1);
    expect(top.host_exercise_id).toBe(fb.items[0].exercise_id);

    const ss = fb.items[1].protocol_params as Params;
    expect(ss.supersets_count).toBe(4);
    expect(ss.rest_between_supersets).toBe(90);
    expect(ss.rest_between_exercises).toBe(30);
    expect(ss.set_data).toHaveLength(2);
    expect(ss.set_data[0].sets).toHaveLength(4);
    expect(ss.exercises[1]).toMatchObject({ reps: 12, notes: 'Gomiti stretti' });

    const emom = fb.items[2].protocol_params as Params;
    expect(emom).toMatchObject({ rounds: 10, round_duration: 60, blocks_count: 1 });
    expect(emom.blocks[0].exercises[0]).toMatchObject({ mode: 'seconds', duration_seconds: 20 });

    // SET with per-set overrides from the Serie sheet
    const bss = fb.items[3];
    expect(bss).toMatchObject({ sets: 3, reps_min: 12, reps_max: 12, rest_seconds: 90, tempo: '3010', protocol_params: {} });
    expect(bss.sets_data.map((s) => [s.reps, s.weight, s.rest_seconds, s.load_mode])).toEqual([
      [12, 10, 90, 'kg'], [10, 12, 90, 'kg'], [8, 14, 120, 'kg'],
    ]);

    const tabata = plan.templates.find((t) => t.code === 'COND-1')!.items[0].protocol_params as Params;
    expect(tabata).toMatchObject({ rounds: 8, exercise_duration_seconds: 20, rest_between_exercises_seconds: 10, exercises_count: 2 });

    expect(plan.programs[0]).toMatchObject({ code: 'PROG-4W', duration_weeks: 4, frequency_per_week: 2 });
    expect(plan.programs[0].schedules.map((s) => s.day_offset)).toEqual([0, 3, 7, 10]);
    expect(plan.assignments).toHaveLength(2);
    expect(plan.assignments[0]).toMatchObject({ athleteId: 'athlete-1', templateCode: 'FB-A', note: 'Prima seduta del mese' });
    expect(plan.assignments[0].date.getDate()).toBe(2);
  });

  it('reports unknown exercises, athletes and duplicated titles with sheet and row', () => {
    const wb = loadTracciato();
    const ctx = contextFrom(wb, {
      athletesByEmail: new Map(),
      existingTemplateTitles: new Set(['stretching finale']),
    });
    ctx.exercisesByName.delete('push up');
    const { errors } = validateWorkbook(wb, ctx);
    expect(errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sheet: 'Schede', row: 3, field: 'titolo' }),
        expect.objectContaining({ sheet: 'Esercizi', field: 'esercizio', message: expect.stringContaining('Push Up') }),
        expect.objectContaining({ sheet: 'Assegnazioni', row: 2, field: 'email_atleta' }),
      ]),
    );
  });

  it('enforces protocol params, numbering and program start day', () => {
    const wb = loadTracciato();
    delete wb.Sheets['Blocchi'].I8; // COND-1 Tabata: round
    setCell(wb, 'Blocchi', 'B7', 6); // FB-A block 4 → 6 (gap)
    setCell(wb, 'Assegnazioni', 'D3', new Date(2026, 11, 8)); // program starts on a Tuesday
    const { errors } = validateWorkbook(wb, contextFrom(wb));
    const fields = errors.map((e) => `${e.sheet}:${e.field}`);
    expect(fields).toContain('Blocchi:round');
    expect(fields).toContain('Blocchi:n_blocco');
    expect(fields).toContain('Assegnazioni:data');
  });

  it('rejects a file without the required sheets', () => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['x']]), 'Foglio1');
    const { errors } = validateWorkbook(wb, contextFrom(loadTracciato()));
    expect(errors[0]).toMatchObject({ sheet: 'File' });
  });
});
