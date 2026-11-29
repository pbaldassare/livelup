import { describe, expect, it } from 'vitest';
import { EXERCISE_ARCHIVE_CATEGORIES, EXERCISE_DIFFICULTY_LEVELS, EXERCISE_MUSCLE_GROUPS } from '@/lib/exerciseArchiveCategories';
import { jwtClientId } from '../../../supabase/functions/mcp/auth';
import {
  CATEGORIE_ESERCIZI,
  GRUPPI_MUSCOLARI,
  LIVELLI_ESERCIZIO,
  programRows,
  protocolBlockRow,
  templateExerciseRow,
} from '../../../supabase/functions/mcp/catalog';

describe('mcp catalog', () => {
  it('keeps the exercise lists equal to the app ones', () => {
    expect([...CATEGORIE_ESERCIZI]).toEqual([...EXERCISE_ARCHIVE_CATEGORIES]);
    expect([...GRUPPI_MUSCOLARI]).toEqual([...EXERCISE_MUSCLE_GROUPS]);
    expect([...LIVELLI_ESERCIZIO]).toEqual([...EXERCISE_DIFFICULTY_LEVELS]);
  });

  it('builds a reps row with one sets_data entry per set', () => {
    const row = templateExerciseRow({ esercizio_id: 'e1', serie: 3, ripetizioni: 8, ripetizioni_max: 10, carico_kg: 40 }, 2);
    expect(row).toMatchObject({ exercise_id: 'e1', order_index: 2, sets: 3, reps_min: 8, reps_max: 10, rest_seconds: 60, protocol_type: 'SET' });
    expect(row.sets_data).toHaveLength(3);
    expect(row.sets_data[0]).toMatchObject({ mode: 'reps', reps: 8, duration_seconds: null, load_mode: 'kg', weight: 40, rest_seconds: 60 });
  });

  it('builds a timed bodyweight row', () => {
    const row = templateExerciseRow({ esercizio_id: 'e1', serie: 2, secondi: 30, recupero_secondi: 45 }, 0);
    expect(row).toMatchObject({ reps_min: null, prescribed_duration_seconds: 30, rest_seconds: 45 });
    expect(row.sets_data[0]).toMatchObject({ mode: 'seconds', reps: null, duration_seconds: 30, load_mode: 'bodyweight', weight: null });
  });

  it('rejects an exercise without reps or seconds, and a reversed range', () => {
    expect(() => templateExerciseRow({ esercizio_id: 'e1', serie: 3 }, 0)).toThrow(/ripetizioni o secondi/);
    expect(() => templateExerciseRow({ esercizio_id: 'e1', serie: 3, ripetizioni: 10, ripetizioni_max: 8 }, 0)).toThrow(/minore/);
  });

  it('builds a recurring program: rotation order, frequency = active days', () => {
    const { program, schedules } = programRows(
      { nome: ' Forza ', durata_settimane: 4, modalita: 'ricorrente', giorni_attivi: [5, 1, 3, 1], schede: [{ scheda_id: 'a' }, { scheda_id: 'b' }] },
      'pt1',
    );
    expect(program).toMatchObject({ pt_user_id: 'pt1', name: 'Forza', mode: 'recurring', active_days: [1, 3, 5], frequency_per_week: 3 });
    expect(schedules.map((s) => [s.template_id, s.order_index, s.day_of_week, s.day_offset])).toEqual([['a', 0, 1, null], ['b', 1, 1, null]]);
  });

  it('builds a day-by-day program sorted by day offset', () => {
    const { program, schedules } = programRows(
      {
        nome: 'P', durata_settimane: 2, modalita: 'giorno_per_giorno',
        schede: [{ scheda_id: 'b', settimana: 2, giorno: 1 }, { scheda_id: 'a', settimana: 1, giorno: 3 }, { scheda_id: 'c', settimana: 1, giorno: 5 }],
      },
      'pt1',
    );
    expect(program).toMatchObject({ mode: 'day_by_day', active_days: [], frequency_per_week: 2 });
    expect(schedules.map((s) => [s.template_id, s.day_offset, s.day_of_week])).toEqual([['a', 2, null], ['c', 4, null], ['b', 7, null]]);
  });

  it('rejects invalid programs', () => {
    const base = { nome: 'P', durata_settimane: 1 };
    expect(() => programRows({ ...base, modalita: 'ricorrente', schede: [] }, 'pt')).toThrow(/almeno una scheda/);
    expect(() => programRows({ ...base, modalita: 'ricorrente', schede: [{ scheda_id: 'a' }] }, 'pt')).toThrow(/giorni_attivi/);
    expect(() => programRows({ ...base, modalita: 'giorno_per_giorno', schede: [{ scheda_id: 'a' }] }, 'pt')).toThrow(/settimana e giorno/);
    expect(() => programRows({ ...base, modalita: 'giorno_per_giorno', schede: [{ scheda_id: 'a', settimana: 2, giorno: 1 }] }, 'pt')).toThrow(/oltre la durata/);
    const twice = [{ scheda_id: 'a', settimana: 1, giorno: 1 }, { scheda_id: 'b', settimana: 1, giorno: 1 }];
    expect(() => programRows({ ...base, modalita: 'giorno_per_giorno', schede: twice }, 'pt')).toThrow(/già occupato/);
  });

  it('builds a protocol block row with the params the site code returns', () => {
    const calls: unknown[] = [];
    const build = (type: string, settings: Record<string, unknown>, nested: Array<Record<string, unknown>>) => {
      calls.push([type, settings, nested]);
      return { rounds: settings.round };
    };
    const row = protocolBlockRow(
      { protocollo: 'EMOM', round: 8, lavoro_secondi: 60, esercizi: [{ esercizio_id: 'e1', ripetizioni: 10 }, { esercizio_id: 'e2', secondi: 30, carico_kg: 20 }] },
      3,
      'EMOM',
      (id) => `nome-${id}`,
      build,
    );
    expect(row).toMatchObject({ exercise_id: 'e1', order_index: 3, sets: 1, sets_data: [], protocol_type: 'EMOM', protocol_name: 'EMOM' });
    expect(row.protocol_params).toEqual({ rounds: 8, host_exercise_id: 'e1', protocol_name: 'EMOM' });
    const [type, settings, nested] = calls[0] as [string, Record<string, unknown>, Array<Record<string, unknown>>];
    expect(type).toBe('EMOM');
    expect(settings).toMatchObject({ round: 8, lavoro: 60, reps: 10, durata: null, backoff: null });
    expect(nested[0]).toMatchObject({ exercise_id: 'e1', name: 'nome-e1', mode: 'reps', reps: 10, load_mode: 'bodyweight' });
    expect(nested[1]).toMatchObject({ exercise_id: 'e2', mode: 'seconds', duration_seconds: 30, load_mode: 'kg', weight: 20 });
  });

  it('rejects protocol blocks the Excel import would reject', () => {
    const build = () => ({});
    const block = (b: Record<string, unknown>) => () => protocolBlockRow(b as never, 0, 'X', () => 'n', build);
    const ex = { esercizio_id: 'e1', ripetizioni: 5 };
    expect(block({ protocollo: 'EMOM', esercizi: [{ esercizio_id: 'e1' }] })).toThrow(/ripetizioni o secondi/);
    expect(block({ protocollo: 'RAMPING', esercizi: [ex, ex] })).toThrow(/un solo esercizio/);
    expect(block({ protocollo: 'TOP_SET_BACKOFF', esercizi: [{ esercizio_id: 'e1' }] })).toThrow(/ripetizioni/);
    expect(block({ protocollo: 'SUPERSET', esercizi: [ex] })).toThrow(/almeno 2/);
    expect(block({ protocollo: 'AMRAP', esercizi: [ex] })).toThrow(/durata_minuti/);
    expect(block({ protocollo: 'LADDER', esercizi: [ex] })).toThrow(/scala/);
    expect(block({ protocollo: 'DEAD_LADDER', esercizi: [ex], scala: [1, 2] })).toThrow(/un solo numero/);
    expect(block({ protocollo: 'EMOM', esercizi: [ex], back_off: { serie: 1, ripetizioni: 1, percentuale: 10 } })).toThrow(/back_off/);
  });

  it('reads client_id from a token payload', () => {
    const token = `h.${btoa(JSON.stringify({ sub: 'u', client_id: 'abc' }))}.s`;
    expect(jwtClientId(token)).toBe('abc');
    expect(jwtClientId('not-a-jwt')).toBeNull();
  });
});
