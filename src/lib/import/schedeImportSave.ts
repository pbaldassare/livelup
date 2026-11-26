// =====================================================
// IMPORT MASSIVO SCHEDE — contesto dal DB + esecuzione del piano
// Tutto gira con la sessione del PT (RLS). Se un passo fallisce si cancella
// ciò che è stato creato in questo import (best effort) e si rilancia l'errore.
// =====================================================

import { supabase } from '@/integrations/supabase/client';
import { createProgram, assignProgramToAthlete } from '@/lib/api/programs';
import { createWorkout } from '@/lib/api/workouts';
import { loadTemplateWithRoutinesForWorkoutCreate } from '@/lib/api/templateLoader';
import { syncTemplateEstimatedDuration } from '@/lib/api/sheetDuration';
import type { ImportContext, ImportPlan } from '@/lib/import/schedeImport';

const PAGE = 1000;

export async function loadImportContext(ptUserId: string): Promise<ImportContext> {
  const exercisesByName = new Map<string, { id: string; name: string }>();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('exercises')
      .select('id, name, is_public, created_by')
      .or(`is_public.eq.true,created_by.eq.${ptUserId}`)
      .order('name')
      .range(from, from + PAGE - 1);
    if (error) throw new Error('Errore lettura archivio esercizi: ' + error.message);
    for (const e of data ?? []) {
      const key = e.name.trim().toLowerCase();
      // Own private exercise wins over a public one with the same name.
      if (!exercisesByName.has(key) || e.created_by === ptUserId) exercisesByName.set(key, { id: e.id, name: e.name });
    }
    if (!data || data.length < PAGE) break;
  }

  const athletesByEmail = new Map<string, string>();
  const { data: conns, error: cErr } = await supabase
    .from('pt_atleta_connections')
    .select('atleta_user_id')
    .eq('pt_user_id', ptUserId)
    .eq('status', 'active');
  if (cErr) throw new Error('Errore lettura atleti: ' + cErr.message);
  const ids = [...new Set((conns ?? []).map((c) => c.atleta_user_id))];
  if (ids.length) {
    const { data: profiles, error: pErr } = await supabase.from('profiles').select('user_id, email').in('user_id', ids);
    if (pErr) throw new Error('Errore lettura profili atleti: ' + pErr.message);
    for (const p of profiles ?? []) if (p.email) athletesByEmail.set(p.email.trim().toLowerCase(), p.user_id);
  }
  // Athletes followed as collaborator (RPC may be missing on old schemas).
  const { data: roster } = await supabase.rpc('list_my_collaborator_roster');
  for (const r of roster ?? []) if (r.email) athletesByEmail.set(r.email.trim().toLowerCase(), r.atleta_user_id);

  const { data: tpls, error: tErr } = await supabase.from('workout_templates').select('title').eq('pt_user_id', ptUserId);
  if (tErr) throw new Error('Errore lettura schede esistenti: ' + tErr.message);
  const existingTemplateTitles = new Set((tpls ?? []).map((t) => t.title.trim().toLowerCase()));

  return { exercisesByName, athletesByEmail, existingTemplateTitles };
}

export type ImportSummary = { templates: number; programs: number; workouts: number; programAssignments: number };

/** Local date → ISO at local midnight, as AssignWorkoutDialog does. */
const isoDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString();

export async function executeImportPlan(
  plan: ImportPlan,
  ptUserId: string,
  onProgress?: (message: string) => void,
): Promise<ImportSummary> {
  const created = { templates: [] as string[], programs: [] as string[], workouts: [] as string[] };
  const templateIds = new Map<string, string>();
  const programIds = new Map<string, string>();
  let programAssignments = 0;

  try {
    // Warm-up / cool-down first, so main templates can link them on insert.
    const ordered = [...plan.templates].sort((a, b) => Number(a.template_role === 'main') - Number(b.template_role === 'main'));
    for (const [i, t] of ordered.entries()) {
      onProgress?.(`Scheda ${i + 1} di ${ordered.length}: ${t.title}`);
      const warmupId = t.warmupCode ? templateIds.get(t.warmupCode.toLowerCase()) ?? null : null;
      const cooldownId = t.cooldownCode ? templateIds.get(t.cooldownCode.toLowerCase()) ?? null : null;
      const { data: tpl, error } = await supabase
        .from('workout_templates')
        .insert({
          pt_user_id: ptUserId,
          title: t.title,
          description: t.description,
          category: t.category,
          difficulty_level: t.difficulty_level as 'nessuno',
          estimated_duration: t.estimated_duration,
          muscle_groups: t.muscle_groups,
          tags: t.tags,
          template_kind: t.template_kind,
          template_role: t.template_role,
          include_warmup: !!warmupId,
          warmup_template_id: warmupId,
          include_cooldown: !!cooldownId,
          cooldown_template_id: cooldownId,
          is_public: false,
        })
        .select('id')
        .single();
      if (error || !tpl) throw new Error(`Scheda "${t.title}": ${error?.message ?? 'creazione non riuscita'}`);
      created.templates.push(tpl.id);
      templateIds.set(t.code.toLowerCase(), tpl.id);

      const { error: exErr } = await supabase.from('template_exercises').insert(
        t.items.map((item, order_index) => ({ ...item, template_id: tpl.id, order_index, sets_data: item.sets_data as never, protocol_params: item.protocol_params as never })),
      );
      if (exErr) throw new Error(`Esercizi della scheda "${t.title}": ${exErr.message}`);
      if (t.estimated_duration === null) await syncTemplateEstimatedDuration(tpl.id).catch(() => null);
    }

    for (const p of plan.programs) {
      onProgress?.(`Programma: ${p.name}`);
      const program = await createProgram({
        ptUserId,
        name: p.name,
        description: p.description ?? undefined,
        notes: p.notes ?? undefined,
        durationWeeks: p.duration_weeks,
        frequencyPerWeek: p.frequency_per_week,
        activeDays: [],
        mode: 'day_by_day',
        schedules: p.schedules.map((s) => ({ template_id: templateIds.get(s.templateCode.toLowerCase())!, day_offset: s.day_offset })),
      });
      created.programs.push(program.id);
      programIds.set(p.code.toLowerCase(), program.id);
    }

    // Single-template assignments first: they can be rolled back; program assignments last.
    const assignments = [...plan.assignments].sort((a, b) => Number(!!a.programCode) - Number(!!b.programCode));
    for (const [i, a] of assignments.entries()) {
      onProgress?.(`Assegnazione ${i + 1} di ${assignments.length}: ${a.email}`);
      if (a.programCode) {
        await assignProgramToAthlete({ ptUserId, atletaUserId: a.athleteId, programId: programIds.get(a.programCode.toLowerCase())!, startDate: a.date });
        programAssignments++;
        continue;
      }
      const t = plan.templates.find((x) => x.code === a.templateCode)!;
      const templateId = templateIds.get(t.code.toLowerCase())!;
      const loaded = await loadTemplateWithRoutinesForWorkoutCreate(templateId);
      const workout = await createWorkout({
        atletaUserId: a.athleteId,
        ptUserId,
        title: t.title,
        description: a.note ?? undefined,
        templateId,
        templateKind: t.template_kind as 'libera',
        scheduledDate: isoDay(a.date),
        dueDate: a.dueDate ? isoDay(a.dueDate) : undefined,
        exercises: loaded.exercises,
        blocks: loaded.blocks.length ? loaded.blocks : undefined,
      });
      created.workouts.push(workout.id);
      await supabase.from('notifications').insert({
        user_id: a.athleteId,
        type: 'workout_assigned',
        title: 'Nuovo allenamento!',
        body: `Il tuo Coach ti ha assegnato: ${t.title}`,
        action_url: '/app/scheda',
        data: { pt_user_id: ptUserId, template_id: templateId },
      });
    }
  } catch (e) {
    onProgress?.('Errore: annullo quanto creato…');
    // Program assignments already sent are not undone (they create their own workouts and notifications).
    for (const id of created.workouts) await supabase.from('workouts').delete().eq('id', id);
    for (const id of created.programs) await supabase.from('workout_programs').delete().eq('id', id);
    for (const id of created.templates.reverse()) await supabase.from('workout_templates').delete().eq('id', id);
    throw e instanceof Error ? e : new Error(String(e));
  }

  return { templates: created.templates.length, programs: created.programs.length, workouts: created.workouts.length, programAssignments };
}
