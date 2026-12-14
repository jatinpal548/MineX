import { queryOptions } from '@tanstack/react-query';
import { hasPermission } from '@coalguard/config';
import type { UserRole } from '@coalguard/types';
import { supabase, unwrap } from '@/lib/supabase';
import { EVIDENCE_COLUMNS, type EvidenceRow } from './core';

/* ------------------------------------------------------------------------------------------------
 * Capabilities: same rules as legacy lib/data/ca-permissions.ts. The database remains the authority
 * (RLS + guard_field_changes + guard_work_proof triggers + definer RPC checks); these decide what the
 * UI offers and pre-validate requests.
 * ---------------------------------------------------------------------------------------------- */

const OWNER_WORKABLE = ['assigned', 'in_progress', 'rejected', 'overdue'];
const ASSIGNABLE = ['open', 'assigned', 'in_progress', 'rejected', 'overdue'];

export interface CaCapabilities {
  canAssign: boolean;
  canManageStatus: boolean;
  canSubmit: boolean;
  canVerify: boolean;
  canAddEvidence: boolean;
  isAssignee: boolean;
  isTerminal: boolean;
}

export function caCapabilities(roles: UserRole[], userId: string, ca: { status: string; assigned_to: string | null }): CaCapabilities {
  const assign = hasPermission(roles, 'corrective_action:assign');
  const verify = hasPermission(roles, 'corrective_action:verify');
  const isAssignee = !!ca.assigned_to && ca.assigned_to === userId;
  const isTerminal = ca.status === 'verified' || ca.status === 'closed';
  return {
    canAssign: assign && !isTerminal && ASSIGNABLE.includes(ca.status),
    canManageStatus: (assign || isAssignee) && !isTerminal && ['assigned', 'in_progress', 'rejected'].includes(ca.status),
    canSubmit: isAssignee && OWNER_WORKABLE.includes(ca.status),
    canVerify: verify && ca.status === 'submitted',
    canAddEvidence: (isAssignee || assign || verify) && !isTerminal,
    isAssignee,
    isTerminal,
  };
}

export function allowedStatusTargets(current: string): string[] {
  switch (current) {
    case 'assigned':
      return ['in_progress'];
    case 'in_progress':
      return ['assigned'];
    case 'rejected':
    case 'overdue':
      return ['in_progress'];
    default:
      return [];
  }
}

/* ------------------------------------------------------------------------------------------------
 * Corrective action detail
 * ---------------------------------------------------------------------------------------------- */

export interface ProofAttempt {
  id: string;
  code: string;
  issued_at: string;
  submitted_at: string | null;
  reviewed_at: string | null;
  superseded_at: string | null;
  decision: 'approved' | 'new_proof' | 'rework' | null;
  results: string[] | null;
  code_visible: boolean | null;
  reason: string | null;
  photo_captured_at: string | null;
  gps_latitude: number | null;
  gps_longitude: number | null;
  location_accuracy_m: number | null;
  location_captured_at: string | null;
}

export interface ActionDetail {
  id: string;
  title: string;
  description: string | null;
  status: string;
  priority: string;
  due_date: string | null;
  created_at: string;
  updated_at: string;
  assigned_at: string | null;
  submitted_at: string | null;
  verified_at: string | null;
  closed_at: string | null;
  closure_notes: string | null;
  rejection_reason: string | null;
  work_instructions: string | null;
  proof_prompt: string | null;
  proof_checks: string[] | null;
  mine_id: string;
  observation_id: string | null;
  inspection_id: string | null;
  assigned_to: string | null;
  assigned_by: string | null;
  mine: { name: string; code: string } | null;
  observation: {
    id: string;
    title: string;
    description: string | null;
    risk: string | null;
    status: string;
    category: string | null;
    evidence: EvidenceRow[];
  } | null;
  assignee: { full_name: string | null; email: string | null } | null;
  assigner: { full_name: string | null } | null;
  verifier: { full_name: string | null } | null;
  evidence: EvidenceRow[];
  attempts: ProofAttempt[];
}

export const action = (id: string) =>
  queryOptions({
    queryKey: ['corrective-actions', 'detail', id],
    queryFn: async () => {
      // Legacy: ~4 waves / ~15 requests (detail, then 8-9 parallel, then 4 signing calls).
      // v2: one request with embeds; signing and timeline load alongside.
      const data = unwrap(
        await supabase
          .from('corrective_actions')
          .select(
            `id, title, description, status, priority, due_date, created_at, updated_at, assigned_at, submitted_at, verified_at,
             closed_at, closure_notes, rejection_reason, work_instructions, proof_prompt, proof_checks,
             mine_id, observation_id, inspection_id, assigned_to, assigned_by,
             mine:mines!corrective_actions_mine_id_fkey(name, code),
             observation:observations!corrective_actions_observation_id_fkey(id, title, description, risk, status, category,
               evidence(${EVIDENCE_COLUMNS})),
             assignee:profiles!corrective_actions_assigned_to_fkey(full_name, email),
             assigner:profiles!corrective_actions_assigned_by_fkey(full_name),
             verifier:profiles!corrective_actions_verified_by_fkey(full_name),
             evidence(${EVIDENCE_COLUMNS}),
             attempts:work_proof_attempts(id, code, issued_at, submitted_at, reviewed_at, superseded_at, decision, results, code_visible,
               reason, photo_captured_at, gps_latitude, gps_longitude, location_accuracy_m, location_captured_at)`,
          )
          .eq('id', id)
          .order('issued_at', { referencedTable: 'work_proof_attempts', ascending: false })
          .maybeSingle(),
      ) as unknown as ActionDetail | null;
      if (!data) throw Object.assign(new Error('Corrective action not found or outside your scope.'), { code: 'PGRST116' });
      if (data.observation) {
        // "Before" evidence = the finding's own evidence, not closure evidence attached to this action.
        data.observation.evidence = data.observation.evidence.filter((e) => !e.corrective_action_id);
      }
      return data;
    },
  });

export interface TimelineEvent {
  id: string;
  action: string;
  created_at: string;
  after: Record<string, unknown> | null;
  actor: { full_name: string | null } | null;
}

export const actionTimeline = (id: string) =>
  queryOptions({
    queryKey: ['timeline', 'corrective_action', id],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('audit_logs')
          .select('id, action, created_at, after, actor:profiles!audit_logs_actor_id_fkey(full_name)')
          .eq('entity_type', 'corrective_action')
          .eq('entity_id', id)
          .order('created_at', { ascending: false })
          .limit(100),
      ) as unknown as TimelineEvent[],
  });

export const eligibleAssignees = (actionId: string) =>
  queryOptions({
    queryKey: ['corrective-actions', 'assignees', actionId],
    queryFn: async () =>
      (unwrap(await supabase.rpc('eligible_ca_assignees', { p_ca_id: actionId })) ?? []) as Person[],
    staleTime: 30_000,
  });

/* ------------------------------------------------------------------------------------------------
 * Dispatch
 * ---------------------------------------------------------------------------------------------- */

export type DispatchShift = 'any' | 'day' | 'night';
export interface DispatchBoardRow {
  id: string;
  title: string;
  mine: string;
  status: string;
  expires_at: string | null;
  recipients: number;
  accepted_by: string | null;
}
export interface DispatchDetail {
  canOffer: boolean;
  skill: string;
  shift: DispatchShift;
  timeoutMinutes: number;
  roster: { id: string; name: string; shift: DispatchShift; skills: string[]; available: boolean }[];
  rounds: {
    id: number;
    openedAt: string;
    expiresAt: string;
    closedAt: string | null;
    status: string;
    recipients: { id: string; name: string; status: string; respondedAt: string | null }[];
  }[];
}

export const dispatchQueue = () =>
  queryOptions({
    queryKey: ['dispatch', 'queue'],
    queryFn: async () => (unwrap(await supabase.rpc('list_dispatch_board')) ?? []) as DispatchBoardRow[],
    // Offers expire on the clock, not only on writes: refresh while the screen is open.
    refetchInterval: 60_000,
  });

export const dispatchBoard = (actionId: string) =>
  queryOptions({
    queryKey: ['dispatch', 'board', actionId],
    queryFn: async () => unwrap(await supabase.rpc('get_dispatch_board', { p_action: actionId })) as DispatchDetail | null,
    refetchInterval: 60_000,
  });

/* ------------------------------------------------------------------------------------------------
 * Inspection-issue assignment (skill-aware dispatch from an inspection)
 * ---------------------------------------------------------------------------------------------- */

export const dispatchSkills = () =>
  queryOptions({
    queryKey: ['dispatch', 'skills'],
    queryFn: async () => unwrap(await supabase.from('dispatch_skills').select('code, label').order('label')) as { code: string; label: string }[],
    staleTime: 60 * 60_000,
  });

export interface Person {
  id: string;
  full_name: string | null;
  email: string | null;
}
export interface RosterWorker {
  id: string;
  full_name: string | null;
  skills: string[];
  shift: DispatchShift;
  valid_until: string | null;
}

export const findingRoster = (inspectionId: string) =>
  queryOptions({
    queryKey: ['dispatch', 'roster', inspectionId],
    queryFn: async () => (unwrap(await supabase.rpc('finding_dispatch_roster', { p_inspection: inspectionId })) ?? []) as RosterWorker[],
  });

export const findingCandidates = (inspectionId: string, findingId: string) =>
  queryOptions({
    queryKey: ['dispatch', 'candidates', inspectionId, findingId],
    queryFn: async () =>
      (unwrap(await supabase.rpc('finding_dispatch_candidates', { p_inspection: inspectionId, p_finding: findingId })) ?? []) as Person[],
  });

/* ------------------------------------------------------------------------------------------------
 * Mutations. Each mirrors the legacy server action; failures throw readable errors.
 * ---------------------------------------------------------------------------------------------- */

const ERRORS: Record<string, string> = {
  assignee_required: 'Choose who should do this work.',
  due_date_invalid: 'Choose a valid due date.',
  forbidden: 'Your role cannot perform this step.',
  not_found: 'This action no longer exists or is outside your scope.',
  stale: 'Someone else changed this action. The latest version is now shown.',
  note_required: 'Add a note.',
  closure_notes_required: 'Describe the work done before submitting.',
  reason_required: 'Give a reason so the assignee knows what to fix.',
  invalid_transition: 'That status change is not allowed from the current state.',
  already_closed: 'This action is already closed.',
  invalid_path: 'The file could not be attached.',
  not_assignee_or_wrong_state: 'Only the assignee can submit, and only while the work is open.',
};
export function governanceError(code: string): Error {
  return Object.assign(new Error(ERRORS[code] ?? code.replace(/_/g, ' ')), { code });
}

async function writeAudit(args: { actorId: string; caId: string; mineId: string; action: string; after: Record<string, unknown> }) {
  const { error } = await supabase.from('audit_logs').insert({
    actor_id: args.actorId,
    action: args.action,
    entity_type: 'corrective_action',
    entity_id: args.caId,
    mine_id: args.mineId,
    after: args.after,
  });
  // The governance step already happened; surface (not swallow) a missing audit row.
  if (error) throw governanceError(`Saved, but the audit entry failed: ${error.message}`);
}

async function notify(caId: string, recipient: string | null, kind: 'assigned' | 'submitted' | 'verified' | 'rejected') {
  if (!recipient) return;
  await supabase.rpc('notify_governance', { p_ca_id: caId, p_recipient: recipient, p_kind: kind });
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export async function dispatchAction(input: {
  actionId?: string | null;
  assigneeId: string;
  dueDate: string;
  note?: string;
  inspectionId?: string;
  observationId?: string;
}): Promise<{ outcome: 'assigned' | 'offered'; count?: number; actionId: string; observationId: string | null }> {
  if (!input.assigneeId) throw governanceError('assignee_required');
  if (!ISO_DATE.test(input.dueDate)) throw governanceError('due_date_invalid');
  const data = unwrap(
    await supabase.rpc('dispatch_corrective_action', {
      p_action: input.actionId ?? null,
      p_assignee: input.assigneeId,
      p_due: input.dueDate,
      p_note: input.note?.trim() || null,
      p_inspection: input.inspectionId ?? null,
      p_observation: input.observationId ?? null,
    }),
  ) as { error: string } | { outcome: 'assigned' | 'offered'; count?: number; actionId: string; observationId: string | null };
  if (!data) throw governanceError('server_error');
  if ('error' in data) throw governanceError(data.error);
  return data;
}

interface Actor {
  userId: string;
  roles: UserRole[];
}
type CaRef = Pick<ActionDetail, 'id' | 'status' | 'assigned_to' | 'assigned_by' | 'mine_id'>;

export async function updateActionStatus(actor: Actor, ca: CaRef, toStatus: string, note?: string) {
  const caps = caCapabilities(actor.roles, actor.userId, ca);
  if (!caps.canManageStatus) throw governanceError('forbidden');
  if (!allowedStatusTargets(ca.status).includes(toStatus)) throw governanceError('invalid_transition');
  let q = supabase.from('corrective_actions').update({ status: toStatus }).eq('id', ca.id).eq('status', ca.status);
  q = ca.assigned_to ? q.eq('assigned_to', ca.assigned_to) : q.is('assigned_to', null);
  const { data, error } = await q.select('id');
  if (error) throw error;
  if (!data?.length) throw governanceError('stale');
  await writeAudit({
    actorId: actor.userId,
    caId: ca.id,
    mineId: ca.mine_id,
    action: 'corrective_action.progress',
    after: { from: ca.status, to: toStatus, note: note?.trim() || null },
  });
}

export async function addProgressNote(actor: Actor, ca: CaRef, note: string) {
  const caps = caCapabilities(actor.roles, actor.userId, ca);
  if (!(caps.isAssignee || caps.canAssign || caps.canVerify)) throw governanceError('forbidden');
  if (caps.isTerminal) throw governanceError('already_closed');
  if (!note.trim()) throw governanceError('note_required');
  await writeAudit({ actorId: actor.userId, caId: ca.id, mineId: ca.mine_id, action: 'corrective_action.progress', after: { note: note.trim() } });
}

export async function submitAction(actor: Actor, ca: CaRef, closureNotes: string) {
  const caps = caCapabilities(actor.roles, actor.userId, ca);
  if (!caps.canSubmit) throw governanceError('not_assignee_or_wrong_state');
  const notes = closureNotes.trim();
  if (!notes) throw governanceError('closure_notes_required');
  const { data, error } = await supabase
    .from('corrective_actions')
    .update({ status: 'submitted', submitted_at: new Date().toISOString(), closure_notes: notes })
    .eq('id', ca.id)
    .eq('assigned_to', actor.userId)
    .eq('status', ca.status)
    .select('id');
  if (error) throw error;
  if (!data?.length) throw governanceError('stale');
  await writeAudit({ actorId: actor.userId, caId: ca.id, mineId: ca.mine_id, action: 'corrective_action.submitted', after: { note: notes } });
  await notify(ca.id, ca.assigned_by, 'submitted');
}

export async function verifyAction(actor: Actor, ca: CaRef, note?: string) {
  const caps = caCapabilities(actor.roles, actor.userId, ca);
  if (!caps.canVerify) throw governanceError('forbidden');
  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from('corrective_actions')
    .update({ status: 'verified', verified_by: actor.userId, verified_at: now, closed_at: now })
    .eq('id', ca.id)
    .eq('status', 'submitted')
    .select('id');
  if (error) throw error;
  // Legacy reported success even when RLS or a concurrent change updated nothing.
  if (!data?.length) throw governanceError('stale');
  await writeAudit({ actorId: actor.userId, caId: ca.id, mineId: ca.mine_id, action: 'corrective_action.verified', after: { note: note?.trim() || null } });
  await notify(ca.id, ca.assigned_to, 'verified');
}

export async function rejectAction(actor: Actor, ca: CaRef, reason: string) {
  const caps = caCapabilities(actor.roles, actor.userId, ca);
  if (!caps.canVerify) throw governanceError('forbidden');
  if (!reason.trim()) throw governanceError('reason_required');
  const { data, error } = await supabase
    .from('corrective_actions')
    .update({ status: 'rejected', rejection_reason: reason.trim() })
    .eq('id', ca.id)
    .eq('status', 'submitted')
    .select('id');
  if (error) throw error;
  if (!data?.length) throw governanceError('stale');
  await writeAudit({ actorId: actor.userId, caId: ca.id, mineId: ca.mine_id, action: 'corrective_action.rejected', after: { reason: reason.trim() } });
  await notify(ca.id, ca.assigned_to, 'rejected');
}

const MAX_EVIDENCE_BYTES = 15 * 1024 * 1024;
const EVIDENCE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'application/pdf'];

export async function attachClosureEvidence(actor: Actor, ca: CaRef & { observation_id: string | null }, file: File) {
  const caps = caCapabilities(actor.roles, actor.userId, ca);
  if (!caps.canAddEvidence) throw governanceError('forbidden');
  if (!EVIDENCE_TYPES.includes(file.type)) throw governanceError('Only JPEG, PNG, WebP, HEIC images or PDF documents can be attached.');
  if (file.size > MAX_EVIDENCE_BYTES) throw governanceError('Files must be 15 MB or smaller.');
  // Extension comes from the validated MIME type, never from the user's file name (legacy allowed "/" in it).
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'application/pdf': 'pdf' }[file.type]!;
  const path = `${ca.mine_id}/corrective-actions/${ca.id}/${crypto.randomUUID()}.${ext}`;
  const up = await supabase.storage.from('evidence').upload(path, file, { contentType: file.type, upsert: false });
  if (up.error) throw up.error;
  const { error } = await supabase.from('evidence').insert({
    evidence_type: file.type.startsWith('image/') ? 'photo' : 'document',
    storage_path: path,
    file_name: file.name.slice(0, 200),
    mime_type: file.type,
    file_size_bytes: file.size,
    is_simulated: false,
    uploaded_by: actor.userId,
    mine_id: ca.mine_id,
    corrective_action_id: ca.id,
    observation_id: ca.observation_id,
  });
  if (error) {
    await supabase.storage.from('evidence').remove([path]);
    throw error;
  }
  await writeAudit({ actorId: actor.userId, caId: ca.id, mineId: ca.mine_id, action: 'corrective_action.evidence_added', after: { file_name: file.name } });
}

/* Dispatch configuration (manager) */
export async function saveDispatchRules(actionId: string, skill: string, shift: DispatchShift, timeoutMinutes: number) {
  unwrap(await supabase.rpc('save_dispatch_rules', { p_action: actionId, p_skill: skill.trim().slice(0, 60), p_shift: shift, p_timeout: timeoutMinutes }));
}
export async function saveDispatchRoster(actionId: string, workerId: string, skills: string, shift: DispatchShift) {
  unwrap(await supabase.rpc('save_dispatch_roster', { p_action: actionId, p_worker: workerId, p_skills: skills, p_shift: shift }));
}
export async function reofferAction(actionId: string, dueDate: string) {
  return unwrap(await supabase.rpc('reoffer_corrective_action', { p_action: actionId, p_due: dueDate })) as string;
}

/* Work proof */
export async function configureWorkProof(actionId: string, prompt: string, checks: string[]) {
  unwrap(await supabase.rpc('configure_work_proof', { p_action: actionId, p_prompt: prompt.trim(), p_checks: checks }));
}
export async function reviewWorkProof(input: {
  actionId: string;
  attemptId: string;
  decision: 'approved' | 'new_proof' | 'rework';
  results: ('pass' | 'fail' | 'unclear')[];
  codeVisible: boolean;
  reason: string | null;
}) {
  unwrap(
    await supabase.rpc('review_work_proof', {
      p_action: input.actionId,
      p_attempt: input.attemptId,
      p_decision: input.decision,
      p_results: input.results,
      p_code_visible: input.codeVisible,
      p_reason: input.reason,
    }),
  );
}

/* Urgent reports */
export async function acknowledgeUrgent(incidentId: string) {
  unwrap(await supabase.rpc('acknowledge_urgent_report', { p_id: incidentId }));
}

/* Inspection-issue assignment helpers */
export async function setFindingSkill(findingId: string, skill: string) {
  unwrap(await supabase.rpc('set_finding_skill', { p_finding: findingId, p_skill: skill }));
}
export async function setWorkerQualification(input: {
  inspectionId: string;
  workerId: string;
  skills: string[];
  shift: DispatchShift;
  validUntil: string | null;
}) {
  unwrap(
    await supabase.rpc('set_worker_qualification', {
      p_inspection: input.inspectionId,
      p_worker: input.workerId,
      p_skills: input.skills,
      p_shift: input.shift,
      p_valid_until: input.validUntil,
    }),
  );
}

/* ------------------------------------------------------------------------------------------------
 * Urgent reports (incidents flagged urgent from MineX Field)
 * ---------------------------------------------------------------------------------------------- */

export interface UrgentReport {
  id: string;
  title: string;
  description: string | null;
  severity: string;
  status: string;
  reported_at: string;
  urgent_acknowledged_at: string | null;
  gps_latitude: number | null;
  gps_longitude: number | null;
  mine: { name: string; code: string } | null;
  reporter: { full_name: string | null } | null;
  evidence: { count: number }[];
}

export const urgentReports = () =>
  queryOptions({
    queryKey: ['urgent', 'list'],
    queryFn: async () =>
      unwrap(
        await supabase
          .from('incidents')
          .select(
            `id, title, description, severity, status, reported_at, urgent_acknowledged_at, gps_latitude, gps_longitude,
             mine:mines!incidents_mine_id_fkey(name, code), reporter:profiles!incidents_reported_by_fkey(full_name), evidence(count)`,
          )
          .eq('urgent', true)
          .order('urgent_acknowledged_at', { ascending: true, nullsFirst: true })
          .order('reported_at', { ascending: false })
          .limit(100),
      ) as unknown as UrgentReport[],
    // Incidents are not in the realtime publication: poll while the screen is open.
    refetchInterval: 30_000,
  });
