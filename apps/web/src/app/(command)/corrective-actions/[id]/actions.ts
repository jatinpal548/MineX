'use server';

import { revalidatePath } from 'next/cache';
import type { CorrectiveActionStatus, UserRole } from '@coalguard/types';
import { createClient } from '@/lib/supabase/server';
import { getSessionUser } from '@/lib/auth';
import { caCapabilities, allowedStatusTargets } from '@/lib/data/ca-permissions';

export type ActionResult = { ok: true; offeredTo?: number } | { ok: false; error: string };

interface CaRow {
  id: string;
  mine_id: string;
  status: CorrectiveActionStatus;
  assigned_to: string | null;
  assigned_by: string | null;
  due_date: string | null;
  observation_id: string | null;
  title: string;
}

type Loaded =
  | { ok: true; supabase: Awaited<ReturnType<typeof createClient>>; userId: string; roles: UserRole[]; ca: CaRow }
  | { ok: false; error: string };

async function loadCa(caId: string): Promise<Loaded> {
  if (!caId || typeof caId !== 'string') return { ok: false, error: 'invalid_request' };
  const user = await getSessionUser();
  if (!user) return { ok: false, error: 'unauthorized' };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from('corrective_actions')
    .select('id, mine_id, status, assigned_to, assigned_by, due_date, observation_id, title')
    .eq('id', caId)
    .maybeSingle();

  if (error) return { ok: false, error: 'server_error' };
  if (!data) return { ok: false, error: 'not_found' }; // RLS already enforced mine scope
  return {
    ok: true,
    supabase,
    userId: user.id,
    roles: user.roles.map((r) => r.role),
    ca: data as CaRow,
  };
}

async function writeAudit(
  supabase: Awaited<ReturnType<typeof createClient>>,
  args: { actorId: string; caId: string; mineId: string; action: string; after: Record<string, unknown> },
): Promise<void> {
  const { error } = await supabase.from('audit_logs').insert({
    actor_id: args.actorId,
    action: args.action,
    entity_type: 'corrective_action',
    entity_id: args.caId,
    mine_id: args.mineId,
    after: args.after,
  });
  if (error) console.warn('[governance] audit write failed', args.action, error.message);
}

async function notify(
  supabase: Awaited<ReturnType<typeof createClient>>,
  caId: string,
  recipient: string | null,
  kind: 'assigned' | 'submitted' | 'verified' | 'rejected',
): Promise<void> {
  if (!recipient) return;
  const { error } = await supabase.rpc('notify_governance', {
    p_ca_id: caId,
    p_recipient: recipient,
    p_kind: kind,
  });
  if (error) console.warn('[governance] notify failed', kind, error.message);
}

function revalidate(caId: string, observationId: string | null): void {
  revalidatePath(`/corrective-actions/${caId}`);
  revalidatePath('/corrective-actions');
  revalidatePath('/dashboard');
  revalidatePath('/notifications');
  if (observationId) revalidatePath(`/observations/${observationId}`);
}

const isoDate = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/* ------------------------------- assign ------------------------------ */

type Assignment = {
  caId: string;
  assigneeId: string;
  dueDate: string;
  note?: string;
};

type DispatchResponse =
  | { error: string }
  | { outcome: 'assigned' | 'offered'; count?: number; actionId: string; observationId: string | null };

async function dispatch(input: {
  caId?: string;
  assigneeId: string;
  dueDate: string;
  note?: string;
  inspectionId?: string;
  observationId?: string;
}): Promise<ActionResult> {
  if (!input.assigneeId) return { ok: false, error: 'assignee_required' };
  if (typeof input.dueDate !== 'string' || !isoDate(input.dueDate)) {
    return { ok: false, error: 'due_date_invalid' };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc('dispatch_corrective_action', {
    p_action: input.caId ?? null,
    p_assignee: input.assigneeId,
    p_due: input.dueDate,
    p_note: input.note?.trim() || null,
    p_inspection: input.inspectionId ?? null,
    p_observation: input.observationId ?? null,
  });
  if (error || !data) {
    console.warn('[governance] dispatch failed', error?.code);
    return { ok: false, error: 'server_error' };
  }
  const result = data as DispatchResponse;
  if ('error' in result) return { ok: false, error: result.error };

  revalidate(result.actionId, result.observationId);
  if (input.inspectionId) revalidatePath(`/inspections/${input.inspectionId}`);
  return { ok: true, ...(result.outcome === 'offered' ? { offeredTo: result.count } : {}) };
}

export async function assignCorrectiveAction(input: Assignment): Promise<ActionResult> {
  return dispatch(input);
}

export async function assignInspectionIssue(input: {
  inspectionId: string;
  observationId: string;
  assigneeId: string;
  dueDate: string;
  note?: string;
}): Promise<ActionResult> {
  return dispatch(input);
}

/* --------------------------- update status -------------------------- */

export async function updateCorrectiveActionStatus(input: {
  caId: string;
  toStatus: CorrectiveActionStatus;
  note?: string;
}): Promise<ActionResult> {
  const loaded = await loadCa(input.caId);
  if (!loaded.ok) return loaded;
  const { supabase, userId, roles, ca } = loaded;

  const caps = caCapabilities(roles, userId, {
    status: ca.status,
    assignedTo: ca.assigned_to,
  });
  if (!caps.canManageStatus) return { ok: false, error: 'forbidden' };
  if (!allowedStatusTargets(ca.status).includes(input.toStatus)) {
    return { ok: false, error: 'invalid_transition' };
  }

  const update = supabase
    .from('corrective_actions')
    .update({ status: input.toStatus })
    .eq('id', ca.id)
    .eq('status', ca.status);
  const { error } = await (ca.assigned_to
    ? update.eq('assigned_to', ca.assigned_to)
    : update.is('assigned_to', null)).select('id').single();
  if (error) return { ok: false, error: 'update_failed' };

  await writeAudit(supabase, {
    actorId: userId,
    caId: ca.id,
    mineId: ca.mine_id,
    action: 'corrective_action.progress',
    after: { from: ca.status, to: input.toStatus, note: input.note?.trim() || null },
  });
  revalidate(ca.id, ca.observation_id);
  return { ok: true };
}

/* --------------------------- add progress note --------------------- */

export async function addProgressNote(input: {
  caId: string;
  note: string;
}): Promise<ActionResult> {
  const loaded = await loadCa(input.caId);
  if (!loaded.ok) return loaded;
  const { supabase, userId, roles, ca } = loaded;

  const caps = caCapabilities(roles, userId, {
    status: ca.status,
    assignedTo: ca.assigned_to,
  });
  if (!(caps.isAssignee || caps.canAssign || caps.canVerify)) return { ok: false, error: 'forbidden' };
  if (caps.isTerminal) return { ok: false, error: 'already_closed' };
  const note = input.note?.trim();
  if (!note) return { ok: false, error: 'note_required' };

  await writeAudit(supabase, {
    actorId: userId,
    caId: ca.id,
    mineId: ca.mine_id,
    action: 'corrective_action.progress',
    after: { note },
  });
  revalidate(ca.id, ca.observation_id);
  return { ok: true };
}

/* ------------------------------- submit ---------------------------- */

export async function submitCorrectiveAction(input: {
  caId: string;
  closureNotes: string;
}): Promise<ActionResult> {
  const loaded = await loadCa(input.caId);
  if (!loaded.ok) return loaded;
  const { supabase, userId, roles, ca } = loaded;

  const caps = caCapabilities(roles, userId, {
    status: ca.status,
    assignedTo: ca.assigned_to,
  });
  if (!caps.canSubmit) return { ok: false, error: 'not_assignee_or_wrong_state' };
  const notes = input.closureNotes?.trim();
  if (!notes) return { ok: false, error: 'closure_notes_required' };

  const { error } = await supabase
    .from('corrective_actions')
    .update({
      status: 'submitted',
      submitted_at: new Date().toISOString(),
      closure_notes: notes,
    })
    .eq('id', ca.id)
    .eq('assigned_to', userId)
    .eq('status', ca.status)
    .select('id')
    .single();
  if (error) return { ok: false, error: 'update_failed' };

  await writeAudit(supabase, {
    actorId: userId,
    caId: ca.id,
    mineId: ca.mine_id,
    action: 'corrective_action.submitted',
    after: { note: notes },
  });
  await notify(supabase, ca.id, ca.assigned_by, 'submitted');
  revalidate(ca.id, ca.observation_id);
  return { ok: true };
}

/* ------------------------------- verify ---------------------------- */

export async function verifyCorrectiveAction(input: {
  caId: string;
  note?: string;
}): Promise<ActionResult> {
  const loaded = await loadCa(input.caId);
  if (!loaded.ok) return loaded;
  const { supabase, userId, roles, ca } = loaded;

  const caps = caCapabilities(roles, userId, {
    status: ca.status,
    assignedTo: ca.assigned_to,
  });
  if (!caps.canVerify) return { ok: false, error: 'forbidden_or_wrong_state' };

  const now = new Date().toISOString();
  const { error } = await supabase
    .from('corrective_actions')
    .update({ status: 'verified', verified_by: userId, verified_at: now, closed_at: now })
    .eq('id', ca.id)
    .eq('status', 'submitted'); // guard against a concurrent transition
  if (error) return { ok: false, error: 'update_failed' };

  await writeAudit(supabase, {
    actorId: userId,
    caId: ca.id,
    mineId: ca.mine_id,
    action: 'corrective_action.verified',
    after: { note: input.note?.trim() || null },
  });
  await notify(supabase, ca.id, ca.assigned_to, 'verified');
  revalidate(ca.id, ca.observation_id);
  return { ok: true };
}

/* ------------------------------- reject ---------------------------- */

export async function rejectCorrectiveAction(input: {
  caId: string;
  reason: string;
}): Promise<ActionResult> {
  const loaded = await loadCa(input.caId);
  if (!loaded.ok) return loaded;
  const { supabase, userId, roles, ca } = loaded;

  const caps = caCapabilities(roles, userId, {
    status: ca.status,
    assignedTo: ca.assigned_to,
  });
  if (!caps.canVerify) return { ok: false, error: 'forbidden_or_wrong_state' };
  const reason = input.reason?.trim();
  if (!reason) return { ok: false, error: 'reason_required' };

  const { error } = await supabase
    .from('corrective_actions')
    .update({ status: 'rejected', rejection_reason: reason })
    .eq('id', ca.id)
    .eq('status', 'submitted');
  if (error) return { ok: false, error: 'update_failed' };

  await writeAudit(supabase, {
    actorId: userId,
    caId: ca.id,
    mineId: ca.mine_id,
    action: 'corrective_action.rejected',
    after: { reason },
  });
  await notify(supabase, ca.id, ca.assigned_to, 'rejected');
  revalidate(ca.id, ca.observation_id);
  return { ok: true };
}

/* ----------------------- attach closure evidence ------------------ */

export async function attachClosureEvidence(input: {
  caId: string;
  storagePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number | null;
}): Promise<ActionResult> {
  const loaded = await loadCa(input.caId);
  if (!loaded.ok) return loaded;
  const { supabase, userId, roles, ca } = loaded;

  const caps = caCapabilities(roles, userId, {
    status: ca.status,
    assignedTo: ca.assigned_to,
  });
  if (!caps.canAddEvidence) return { ok: false, error: 'forbidden' };
  if (!input.storagePath || !input.storagePath.startsWith(`${ca.mine_id}/`)) {
    return { ok: false, error: 'invalid_path' };
  }

  const isImage = (input.mimeType || '').startsWith('image/');
  const { error } = await supabase.from('evidence').insert({
    evidence_type: isImage ? 'photo' : 'document',
    storage_path: input.storagePath,
    file_name: input.fileName || null,
    mime_type: input.mimeType || null,
    file_size_bytes: input.sizeBytes,
    is_simulated: false,
    uploaded_by: userId,
    mine_id: ca.mine_id,
    corrective_action_id: ca.id,
    observation_id: ca.observation_id,
  });
  if (error) return { ok: false, error: 'evidence_insert_failed' };

  await writeAudit(supabase, {
    actorId: userId,
    caId: ca.id,
    mineId: ca.mine_id,
    action: 'corrective_action.evidence_added',
    after: { file_name: input.fileName },
  });
  revalidate(ca.id, ca.observation_id);
  return { ok: true };
}
