import { execFileSync } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';
import { giorno } from '../../../supabase/functions/mcp/catalog';

type Insert = [table: string, payload: unknown];

/** Minimal PostgREST-like client: records inserts, every query resolves to one row. */
function fakeClient(log: Insert[]) {
  return {
    from(table: string) {
      const builder: unknown = new Proxy(
        {},
        {
          get(_target, prop) {
            if (prop === 'then') {
              return (resolve: (r: unknown) => void) => resolve({ data: { id: `${table}-1` }, error: null });
            }
            return (...args: unknown[]) => {
              if (prop === 'insert') log.push([table, args[0]]);
              return builder;
            };
          },
        },
      );
      return builder;
    },
  };
}

describe('mcp app bundle (site data layer with an injected client)', () => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let makeApp: (client: unknown) => any;

  beforeAll(async () => {
    execFileSync(process.execPath, ['scripts/build-mcp-app.mjs'], { stdio: 'pipe' });
    // Generated and git-ignored: a variable path keeps tsc from resolving it on a fresh clone.
    const generated = '../../../supabase/functions/mcp/app.gen.js';
    ({ makeApp } = await import(/* @vite-ignore */ generated));
  });

  it("runs the site's createWorkout on the client it was given, and only on that one", async () => {
    const logA: Insert[] = [];
    const logB: Insert[] = [];
    const a = makeApp(fakeClient(logA));
    makeApp(fakeClient(logB));

    const workout = await a.createWorkout({
      atletaUserId: 'atleta',
      ptUserId: 'pt',
      title: 'Gambe',
      templateId: 'tpl',
      scheduledDate: '2026-12-01',
      exercises: [{ exerciseId: 'e1', orderIndex: 0, prescribedSets: 3 }],
    });

    expect(workout.id).toBe('workouts-1');
    expect(logA[0]).toMatchObject([
      'workouts',
      { atleta_user_id: 'atleta', pt_user_id: 'pt', title: 'Gambe', scheduled_date: '2026-12-01', status: 'attivo' },
    ]);
    expect(logA[1][0]).toBe('workout_exercises');
    expect(logA[1][1]).toMatchObject([{ workout_id: 'workouts-1', exercise_id: 'e1', prescribed_sets: 3 }]);
    expect(logB).toEqual([]);
  });

  it('exposes every function the tools call', () => {
    expect(Object.keys(makeApp(fakeClient([]))).sort()).toEqual([
      'assignProgramToAthlete',
      'createAndConnectAtleta',
      'createWorkout',
      'findAtletaByEmail',
      'inviteExistingAtleta',
      'listAthleteCategories',
      'loadTemplateWithRoutinesForWorkoutCreate',
      'setAthleteCategory',
      'setAthletePtActive',
      'unassignWorkoutAssignment',
      'updateAssignedWorkout',
    ]);
  });
});

describe('giorno', () => {
  it('parses a day at local midnight and rejects impossible dates', () => {
    const d = giorno('2026-12-07');
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getDay()]).toEqual([2026, 11, 7, 0, 1]);
    expect(() => giorno('2026-02-31')).toThrow(/non valida/);
  });
});
