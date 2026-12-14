import { keepPreviousData, queryOptions, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap, ilikeTerm } from '@/lib/supabase';
import { useMe } from '@/lib/auth';
import type { GrievanceSearch } from '@/lib/search';
import type { Tone } from '@/components/ui/primitives';
import { one } from './core';

const DAY = 86_400_000;

/* ================================================================================================
 * Contractors
 * Risk is derived from the workforce records (induction, medical validity) and contract dates,
 * exactly as legacy lib/data/contractors.ts did. No operational facts are invented.
 * ============================================================================================== */

export type ContractorRisk = 'compliant' | 'watch' | 'high' | 'critical';
export type MedicalState = 'valid' | 'expiring' | 'expired' | 'unknown';
export type ContractState = 'active' | 'expiring' | 'expired' | 'open';

export const CONTRACTOR_RISK: Record<ContractorRisk, { label: string; tone: Tone }> = {
  critical: { label: 'Critical', tone: 'critical' },
  high: { label: 'High risk', tone: 'high' },
  watch: { label: 'Watch', tone: 'medium' },
  compliant: { label: 'Compliant', tone: 'done' },
};
export const CONTRACT_STATE: Record<ContractState, { label: string; tone: Tone }> = {
  active: { label: 'Active', tone: 'done' },
  expiring: { label: 'Expiring', tone: 'high' },
  expired: { label: 'Expired', tone: 'critical' },
  open: { label: 'No end date', tone: 'neutral' },
};
export const MEDICAL_STATE: Record<MedicalState, { label: string; tone: Tone }> = {
  valid: { label: 'Valid', tone: 'done' },
  expiring: { label: 'Expiring', tone: 'high' },
  expired: { label: 'Expired', tone: 'critical' },
  unknown: { label: 'Not recorded', tone: 'neutral' },
};

export interface ContractorWorkerRow {
  id: string;
  fullName: string;
  designation: string | null;
  inductionDone: boolean;
  inductionDate: string | null;
  medicalValidUntil: string | null;
  medicalState: MedicalState;
  isActive: boolean;
}

export interface ContractorRow {
  id: string;
  name: string;
  registrationNo: string;
  mineName: string | null;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  scopeOfWork: string | null;
  isActive: boolean;
  contractStart: string | null;
  contractEnd: string | null;
  contractState: ContractState;
  workerCount: number;
  activeWorkers: number;
  inductionGaps: number;
  medicalExpired: number;
  medicalExpiring: number;
  medicalIssues: number;
  risk: ContractorRisk;
}

export interface ContractorDetail extends ContractorRow {
  workers: ContractorWorkerRow[];
}

export interface ContractorKpis {
  total: number;
  active: number;
  atRisk: number;
  totalWorkers: number;
  inductionGaps: number;
  medicalIssues: number;
}

export function medicalState(until: string | null, now = Date.now()): MedicalState {
  if (!until) return 'unknown';
  const d = new Date(until).getTime();
  if (Number.isNaN(d)) return 'unknown';
  const days = (d - now) / DAY;
  if (days < 0) return 'expired';
  if (days <= 30) return 'expiring';
  return 'valid';
}

export function contractState(start: string | null, end: string | null, now = Date.now()): ContractState {
  if (!end) return start ? 'active' : 'open';
  const days = (new Date(end).getTime() - now) / DAY;
  if (Number.isNaN(days)) return 'open';
  if (days < 0) return 'expired';
  if (days <= 30) return 'expiring';
  return 'active';
}

export function scoreContractorRisk(c: {
  isActive: boolean;
  contractState: ContractState;
  inductionGaps: number;
  medicalExpired: number;
  medicalExpiring: number;
}): ContractorRisk {
  if (!c.isActive) return 'watch';
  if (c.medicalExpired > 0 || c.inductionGaps > 0 || c.contractState === 'expired') return 'critical';
  if (c.contractState === 'expiring' || c.medicalExpiring > 0) return 'high';
  return 'compliant';
}

export function contractorKpis(rows: ContractorRow[]): ContractorKpis {
  return {
    total: rows.length,
    active: rows.filter((r) => r.isActive).length,
    atRisk: rows.filter((r) => r.risk === 'high' || r.risk === 'critical').length,
    totalWorkers: rows.reduce((s, r) => s + r.workerCount, 0),
    inductionGaps: rows.reduce((s, r) => s + r.inductionGaps, 0),
    medicalIssues: rows.reduce((s, r) => s + r.medicalIssues, 0),
  };
}

interface RawContractor {
  id: string;
  name: string;
  registration_no: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  scope_of_work: string | null;
  is_active: boolean;
  contract_start: string | null;
  contract_end: string | null;
  mine: { name: string } | { name: string }[] | null;
  contractor_workers: {
    id: string;
    induction_done: boolean;
    medical_valid_until: string | null;
    is_active: boolean;
    full_name?: string;
    designation?: string | null;
    induction_date?: string | null;
  }[];
}

const CONTRACTOR_COLUMNS = `id, name, registration_no, contact_person, phone, email, scope_of_work, is_active,
  contract_start, contract_end, mine:mines!contractors_mine_id_fkey(name)`;

function summarise(r: RawContractor, now = Date.now()): ContractorRow {
  const workers = r.contractor_workers ?? [];
  const active = workers.filter((w) => w.is_active);
  const inductionGaps = active.filter((w) => !w.induction_done).length;
  const medicalExpired = active.filter((w) => medicalState(w.medical_valid_until, now) === 'expired').length;
  const medicalExpiring = active.filter((w) => medicalState(w.medical_valid_until, now) === 'expiring').length;
  const cs = contractState(r.contract_start, r.contract_end, now);
  const isActive = Boolean(r.is_active);
  return {
    id: r.id,
    name: r.name,
    registrationNo: r.registration_no,
    mineName: one(r.mine)?.name ?? null,
    contactPerson: r.contact_person ?? null,
    phone: r.phone ?? null,
    email: r.email ?? null,
    scopeOfWork: r.scope_of_work ?? null,
    isActive,
    contractStart: r.contract_start ?? null,
    contractEnd: r.contract_end ?? null,
    contractState: cs,
    workerCount: workers.length,
    activeWorkers: active.length,
    inductionGaps,
    medicalExpired,
    medicalExpiring,
    medicalIssues: medicalExpired + medicalExpiring,
    risk: scoreContractorRisk({ isActive, contractState: cs, inductionGaps, medicalExpired, medicalExpiring }),
  };
}

export const contractors = (mine?: string) =>
  queryOptions({
    queryKey: ['contractors', 'list', mine ?? 'all'],
    queryFn: async () => {
      // Nested workers carry only the four columns the risk derivation needs.
      let q = supabase
        .from('contractors')
        .select(`${CONTRACTOR_COLUMNS}, contractor_workers!contractor_workers_contractor_id_fkey(id, induction_done, medical_valid_until, is_active)`)
        .order('name', { ascending: true })
        .limit(200);
      if (mine) q = q.eq('mine_id', mine);
      const now = Date.now();
      const rows = ((unwrap(await q) ?? []) as unknown as RawContractor[]).map((r) => summarise(r, now));
      return { rows, kpis: contractorKpis(rows) };
    },
  });

export const contractor = (id: string) =>
  queryOptions({
    queryKey: ['contractors', 'detail', id],
    queryFn: async (): Promise<ContractorDetail> => {
      const data = unwrap(
        await supabase
          .from('contractors')
          .select(
            `${CONTRACTOR_COLUMNS}, contractor_workers!contractor_workers_contractor_id_fkey(id, full_name, designation, induction_done,
             induction_date, medical_valid_until, is_active)`,
          )
          .eq('id', id)
          .maybeSingle(),
      ) as unknown as RawContractor | null;
      if (!data) throw Object.assign(new Error('Contractor not found or outside your scope.'), { code: 'PGRST116' });
      const now = Date.now();
      const workers: ContractorWorkerRow[] = (data.contractor_workers ?? [])
        .map((w) => ({
          id: w.id,
          fullName: w.full_name ?? '',
          designation: w.designation ?? null,
          inductionDone: Boolean(w.induction_done),
          inductionDate: w.induction_date ?? null,
          medicalValidUntil: w.medical_valid_until ?? null,
          medicalState: medicalState(w.medical_valid_until, now),
          isActive: Boolean(w.is_active),
        }))
        .sort((a, b) => a.fullName.localeCompare(b.fullName));
      return { ...summarise(data, now), workers };
    },
  });

/* ================================================================================================
 * Attendance
 * Rate = (present + 0.5 × half day) / max(rows recorded, active workers), as in legacy.
 * Legacy fetched up to 2000 rows of every date with the worker embed. v2 fetches only the narrow
 * (work_date, status) columns of recent rows, keeps the latest 10 complete recorded days, and loads
 * the worker roster only for the day being viewed.
 * ============================================================================================== */

export type AttendanceStatusValue = 'present' | 'half_day' | 'leave' | 'absent';

export interface AttendanceDay {
  date: string;
  present: number;
  halfDay: number;
  leave: number;
  absent: number;
  total: number;
  /** 0..1 */
  rate: number;
}

export interface AttendanceEntry {
  id: string;
  workerName: string;
  workerCode: string | null;
  designation: string | null;
  status: AttendanceStatusValue;
  shift: string | null;
  hoursWorked: number | null;
}

export interface AttendanceData {
  /** Recorded dates, newest first (at most 10). */
  dates: string[];
  /** Per-day summaries, oldest first, for the trend. */
  trend: AttendanceDay[];
  activeWorkers: number;
  /** Roster of the most recent recorded day (the default selection). */
  latestRoster: AttendanceEntry[];
}

const TREND_DAYS = 10;
/** Upper bound on recent status rows scanned to find the latest 10 recorded days. */
const ATTENDANCE_SCAN_BOUND = 5000;

export function summariseDay(date: string, statuses: string[], activeWorkers: number): AttendanceDay {
  const present = statuses.filter((s) => s === 'present').length;
  const halfDay = statuses.filter((s) => s === 'half_day').length;
  const leave = statuses.filter((s) => s === 'leave').length;
  const absent = statuses.filter((s) => s === 'absent').length;
  const total = Math.max(statuses.length, activeWorkers);
  const effective = present + halfDay * 0.5;
  return { date, present, halfDay, leave, absent, total, rate: total > 0 ? effective / total : 0 };
}

async function fetchRoster(mine: string | undefined, date: string): Promise<AttendanceEntry[]> {
  let q = supabase
    .from('attendance')
    .select('id, status, shift, hours_worked, worker:workers!attendance_worker_id_fkey(full_name, employee_code, designation)')
    .eq('work_date', date)
    .limit(2000);
  if (mine) q = q.eq('mine_id', mine);
  const rows = (unwrap(await q) ?? []) as unknown as {
    id: string;
    status: AttendanceStatusValue;
    shift: string | null;
    hours_worked: number | string | null;
    worker: { full_name: string | null; employee_code: string | null; designation: string | null } | null;
  }[];
  return rows
    .map((r) => {
      const w = one(r.worker);
      return {
        id: r.id,
        workerName: w?.full_name ?? 'Worker',
        workerCode: w?.employee_code ?? null,
        designation: w?.designation ?? null,
        status: r.status,
        shift: r.shift ?? null,
        hoursWorked: r.hours_worked == null ? null : Number(r.hours_worked),
      };
    })
    .sort((a, b) => a.workerName.localeCompare(b.workerName));
}

export const attendance = (mine?: string) =>
  queryOptions({
    queryKey: ['attendance', 'summary', mine ?? 'all'],
    queryFn: async (): Promise<AttendanceData> => {
      let rowsQ = supabase
        .from('attendance')
        .select('work_date, status')
        .order('work_date', { ascending: false })
        .limit(ATTENDANCE_SCAN_BOUND);
      if (mine) rowsQ = rowsQ.eq('mine_id', mine);
      let countQ = supabase.from('workers').select('id', { count: 'exact', head: true }).eq('is_active', true);
      if (mine) countQ = countQ.eq('mine_id', mine);

      const [rowsRes, countRes] = await Promise.all([rowsQ, countQ]);
      const rows = (unwrap(rowsRes) ?? []) as { work_date: string; status: string }[];
      if (countRes.error) throw new Error(countRes.error.message);
      const activeWorkers = countRes.count ?? 0;

      const byDate = new Map<string, string[]>();
      for (const r of rows) {
        const list = byDate.get(r.work_date);
        if (list) list.push(r.status);
        else byDate.set(r.work_date, [r.status]);
      }
      let dates = [...byDate.keys()].sort((a, b) => b.localeCompare(a));
      // If the scan hit its bound, the oldest date may be cut off part-way: drop it rather than under-count.
      if (rows.length === ATTENDANCE_SCAN_BOUND && dates.length > 1) dates = dates.slice(0, -1);
      dates = dates.slice(0, TREND_DAYS);

      const trend = dates.map((d) => summariseDay(d, byDate.get(d) ?? [], activeWorkers)).reverse();
      const latestRoster = dates[0] ? await fetchRoster(mine, dates[0]) : [];
      return { dates, trend, activeWorkers, latestRoster };
    },
  });

/** Roster for a specific recorded day (used when ?date= is not the latest day). */
export const attendanceRoster = (mine: string | undefined, date: string) =>
  queryOptions({
    queryKey: ['attendance', 'roster', mine ?? 'all', date],
    queryFn: () => fetchRoster(mine, date),
  });

/* ================================================================================================
 * Grievances
 * ============================================================================================== */

export type GrievanceStatusValue = 'open' | 'acknowledged' | 'investigating' | 'resolved' | 'closed';
const GRIEVANCE_OPEN: GrievanceStatusValue[] = ['open', 'acknowledged', 'investigating'];

/** Allowed forward transitions (legacy grievances/[id]/actions.ts NEXT). */
export const GRIEVANCE_NEXT: Record<GrievanceStatusValue, GrievanceStatusValue[]> = {
  open: ['acknowledged'],
  acknowledged: ['investigating', 'resolved'],
  investigating: ['resolved'],
  resolved: ['closed'],
  closed: [],
};

export interface GrievanceRow {
  id: string;
  title: string;
  category: string | null;
  status: GrievanceStatusValue;
  isAnonymous: boolean;
  raisedBy: string;
  assignedTo: string | null;
  mineName: string | null;
  createdAt: string;
  resolvedAt: string | null;
  ageDays: number;
}

export interface GrievanceList {
  rows: GrievanceRow[];
  counts: Record<GrievanceStatusValue, number>;
  open: number;
  resolved: number;
  avgResolutionDays: number | null;
  /** True when the 300-row bound was reached. */
  truncated: boolean;
}

const GRIEVANCE_LIMIT = 300;
const RAISER_EMBEDS = `worker:workers!grievances_raised_by_worker_id_fkey(full_name),
  raiser:profiles!grievances_raised_by_profile_id_fkey(full_name),
  assignee:profiles!grievances_assigned_to_fkey(full_name)`;

type NameEmbed = { full_name: string | null } | { full_name: string | null }[] | null;
interface RawGrievance {
  id: string;
  title: string;
  category: string | null;
  status: GrievanceStatusValue;
  is_anonymous: boolean;
  created_at: string;
  resolved_at: string | null;
  mine: { name: string } | { name: string }[] | null;
  worker: NameEmbed;
  raiser: NameEmbed;
  assignee: NameEmbed;
}

/** Anonymous grievances never expose the raiser: the name is dropped before it reaches the cache. */
function raisedByLabel(r: Pick<RawGrievance, 'is_anonymous' | 'worker' | 'raiser'>): string {
  if (r.is_anonymous) return 'Anonymous';
  return one(r.worker)?.full_name ?? one(r.raiser)?.full_name ?? 'Worker';
}

export const grievances = (s: GrievanceSearch) =>
  queryOptions({
    queryKey: ['grievances', 'list', s],
    queryFn: async (): Promise<GrievanceList> => {
      let q = supabase
        .from('grievances')
        .select(
          `id, title, category, status, is_anonymous, created_at, resolved_at,
           mine:mines!grievances_mine_id_fkey(name), ${RAISER_EMBEDS}`,
        )
        .order('created_at', { ascending: false })
        .limit(GRIEVANCE_LIMIT);
      if (s.mine) q = q.eq('mine_id', s.mine);
      if (s.status) q = q.eq('status', s.status);
      if (s.q) q = q.ilike('title', ilikeTerm(s.q));
      const raw = (unwrap(await q) ?? []) as unknown as RawGrievance[];
      const now = Date.now();
      const rows: GrievanceRow[] = raw.map((r) => ({
        id: r.id,
        title: r.title,
        category: r.category ?? null,
        status: r.status,
        isAnonymous: Boolean(r.is_anonymous),
        raisedBy: raisedByLabel(r),
        assignedTo: one(r.assignee)?.full_name ?? null,
        mineName: one(r.mine)?.name ?? null,
        createdAt: r.created_at,
        resolvedAt: r.resolved_at ?? null,
        ageDays: Math.max(0, Math.round((now - new Date(r.created_at).getTime()) / DAY)),
      }));
      const counts = { open: 0, acknowledged: 0, investigating: 0, resolved: 0, closed: 0 } as Record<GrievanceStatusValue, number>;
      for (const r of rows) counts[r.status] = (counts[r.status] ?? 0) + 1;
      const resolvedRows = rows.filter((r) => r.resolvedAt);
      const avgResolutionDays =
        resolvedRows.length > 0
          ? Math.round(
              resolvedRows.reduce((sum, r) => sum + (new Date(r.resolvedAt!).getTime() - new Date(r.createdAt).getTime()) / DAY, 0) /
                resolvedRows.length,
            )
          : null;
      return {
        rows,
        counts,
        open: rows.filter((r) => GRIEVANCE_OPEN.includes(r.status)).length,
        resolved: resolvedRows.length,
        avgResolutionDays,
        truncated: raw.length === GRIEVANCE_LIMIT,
      };
    },
    placeholderData: keepPreviousData,
  });

export interface GrievanceDetail {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  status: GrievanceStatusValue;
  isAnonymous: boolean;
  raisedBy: string;
  assignedToId: string | null;
  assignedTo: string | null;
  mineId: string;
  mineName: string | null;
  createdAt: string;
  updatedAt: string | null;
  resolvedAt: string | null;
  resolutionNotes: string | null;
}

export const grievance = (id: string) =>
  queryOptions({
    queryKey: ['grievances', 'detail', id],
    queryFn: async (): Promise<GrievanceDetail> => {
      const r = unwrap(
        await supabase
          .from('grievances')
          .select(
            `id, title, description, category, status, is_anonymous, created_at, updated_at, resolved_at, resolution_notes,
             mine_id, assigned_to, mine:mines!grievances_mine_id_fkey(name), ${RAISER_EMBEDS}`,
          )
          .eq('id', id)
          .maybeSingle(),
      ) as unknown as
        | (RawGrievance & { description: string | null; updated_at: string | null; resolution_notes: string | null; mine_id: string; assigned_to: string | null })
        | null;
      if (!r) throw Object.assign(new Error('Grievance not found or outside your scope.'), { code: 'PGRST116' });
      return {
        id: r.id,
        title: r.title,
        description: r.description ?? null,
        category: r.category ?? null,
        status: r.status,
        isAnonymous: Boolean(r.is_anonymous),
        raisedBy: raisedByLabel(r),
        assignedToId: r.assigned_to ?? null,
        assignedTo: one(r.assignee)?.full_name ?? null,
        mineId: r.mine_id,
        mineName: one(r.mine)?.name ?? null,
        createdAt: r.created_at,
        updatedAt: r.updated_at ?? null,
        resolvedAt: r.resolved_at ?? null,
        resolutionNotes: r.resolution_notes ?? null,
      };
    },
  });

export interface GrievanceAuditEvent {
  id: string;
  action: string;
  created_at: string;
  after: { status?: string; note?: string } | null;
  actor: { full_name: string | null } | null;
}

export const grievanceTimeline = (id: string) =>
  queryOptions({
    queryKey: ['timeline', 'grievance', id],
    queryFn: async () =>
      (unwrap(
        await supabase
          .from('audit_logs')
          .select('id, action, created_at, after, actor:profiles!audit_logs_actor_id_fkey(full_name)')
          .eq('entity_type', 'grievance')
          .eq('entity_id', id)
          .order('created_at', { ascending: true })
          .limit(100),
      ) ?? []) as unknown as GrievanceAuditEvent[],
  });

/* Grievance workflow --------------------------------------------------------------------------- */

export type GrievanceTransition =
  | { kind: 'acknowledge' }
  | { kind: 'startReview' }
  | { kind: 'resolve'; note: string }
  | { kind: 'close'; note?: string };

const TRANSITION_TARGET: Record<GrievanceTransition['kind'], GrievanceStatusValue> = {
  acknowledge: 'acknowledged',
  startReview: 'investigating',
  resolve: 'resolved',
  close: 'closed',
};

const GRIEVANCE_ERRORS: Record<string, string> = {
  forbidden: 'You do not have permission to manage grievances.',
  invalid_transition: 'That status change is not allowed from the current state.',
  note_required: 'Enter a resolution note of at least 5 characters.',
  stale: 'This grievance was changed by someone else. The latest state has been loaded.',
};
function grievanceError(code: string): Error {
  return Object.assign(new Error(GRIEVANCE_ERRORS[code] ?? code), { code });
}

export interface GrievanceTransitionResult {
  to: GrievanceStatusValue;
  auditFailed: boolean;
}

async function runGrievanceTransition(
  actor: { id: string; canManage: boolean },
  g: GrievanceDetail,
  t: GrievanceTransition,
  resolvedAt: string,
): Promise<GrievanceTransitionResult> {
  if (!actor.canManage) throw grievanceError('forbidden');
  const to = TRANSITION_TARGET[t.kind];
  if (!GRIEVANCE_NEXT[g.status].includes(to)) throw grievanceError('invalid_transition');

  let patch: Record<string, unknown> = { status: to };
  let note: string | null = null;
  if (t.kind === 'resolve') {
    note = t.note.trim();
    if (note.length < 5) throw grievanceError('note_required');
    patch = { ...patch, resolution_notes: note, resolved_at: resolvedAt };
  } else if (t.kind === 'close') {
    note = t.note?.trim() || null;
  }

  // Guarded write: only applies if nobody changed the status since this screen loaded.
  const { data, error } = await supabase.from('grievances').update(patch).eq('id', g.id).eq('status', g.status).select('id');
  if (error) throw error;
  // Legacy did not check affected rows; RLS denial or a concurrent change updated nothing.
  if (!data?.length) throw grievanceError('stale');

  const audit = await supabase.from('audit_logs').insert({
    actor_id: actor.id,
    action: `grievance.${to}`,
    entity_type: 'grievance',
    entity_id: g.id,
    mine_id: g.mineId,
    after: note ? { status: to, note } : { status: to },
  });

  if (g.assignedToId && g.assignedToId !== actor.id) {
    // Best effort, as in legacy: a missing notification must not undo the transition.
    await supabase.from('notifications').insert({
      recipient_id: g.assignedToId,
      title: `Grievance ${to}`,
      body: `"${g.title}" was marked ${to}.`,
      priority: to === 'resolved' || to === 'closed' ? 'info' : 'warning',
      category: 'grievance',
      resource_type: 'grievance',
      resource_id: g.id,
      action_url: `/grievances/${g.id}`,
    });
  }

  return { to, auditFailed: Boolean(audit.error) };
}

/**
 * Grievance workflow mutation with an optimistic status change. The detail cache flips immediately;
 * a failure (including "changed by someone else") restores the previous state, and every outcome
 * re-syncs the grievance lists and audit timelines.
 */
export function useGrievanceTransition(g: GrievanceDetail | undefined, canManage: boolean) {
  const me = useMe();
  const queryClient = useQueryClient();
  const detailKey = grievance(g?.id ?? '').queryKey;

  return useMutation({
    mutationFn: async (vars: { t: GrievanceTransition; resolvedAt: string }) => {
      if (!g) throw grievanceError('invalid_transition');
      return runGrievanceTransition({ id: me.id, canManage }, g, vars.t, vars.resolvedAt);
    },
    onMutate: async (vars) => {
      if (!g) return { previous: undefined };
      await queryClient.cancelQueries({ queryKey: detailKey });
      const previous = queryClient.getQueryData(detailKey);
      const to = TRANSITION_TARGET[vars.t.kind];
      if (GRIEVANCE_NEXT[g.status].includes(to)) {
        queryClient.setQueryData(detailKey, (cur) => {
          if (!cur) return cur;
          if (vars.t.kind === 'resolve') return { ...cur, status: to, resolutionNotes: vars.t.note.trim(), resolvedAt: vars.resolvedAt };
          return { ...cur, status: to };
        });
      }
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(detailKey, ctx.previous);
    },
    onSettled: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: ['grievances'] }),
        queryClient.invalidateQueries({ queryKey: ['timeline'] }),
      ]),
  });
}
