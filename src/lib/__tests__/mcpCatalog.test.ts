import { describe, expect, it } from 'vitest';
import { EXERCISE_ARCHIVE_CATEGORIES, EXERCISE_DIFFICULTY_LEVELS, EXERCISE_MUSCLE_GROUPS } from '@/lib/exerciseArchiveCategories';
import { jwtClientId } from '../../../supabase/functions/mcp/auth';
import {
  CATEGORIE_ESERCIZI,
  GRUPPI_MUSCOLARI,
  LIVELLI_ESERCIZIO,
  programRows,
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

  it('reads client_id from a token payload', () => {
    const token = `h.${btoa(JSON.stringify({ sub: 'u', client_id: 'abc' }))}.s`;
    expect(jwtClientId(token)).toBe('abc');
    expect(jwtClientId('not-a-jwt')).toBeNull();
  });
});
