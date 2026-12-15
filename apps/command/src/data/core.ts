import { keepPreviousData, queryOptions } from '@tanstack/react-query';
import { supabase, unwrap, ilikeTerm } from '@/lib/supabase';
import { todayIST } from '@/lib/format';
import type { ActionSearch, InspectionSearch, ObservationSearch } from '@/lib/search';

/* Shared helpers ------------------------------------------------------------------------------- */

export const PAGE_SIZE = 50;
const range = (page = 1) => [(page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1] as const;
/** PostgREST returns to-one embeds as an object, but typing is loose; normalise. */
export function one<T>(v: T | T[] | null | undefined): T | null {
  return Array.isArray(v) ? (v[0] ?? null) : (v ?? null);
}
export function countOf(v: unknown): number {
  const c = one(v as { count?: number } | { count?: number }[]);
  return c?.count ?? 0;
}
const CA_PENDING = ['open', 'assigned', 'in_progress', 'submitted', 'overdue', 'rejected'];

export interface Paged<T> {
  rows: T[];
  total: number;
  page: number;
  pageCount: number;
}

/* Identity-adjacent ---------------------------------------------------------------------------- */

export const unreadCount = (userId: string) =>
  queryOptions({
    queryKey: ['notifications', 'unread', userId],
    queryFn: async () => {
      const { count, error } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('recipient_id', userId)
        .eq('status', 'unread');
      if (error) throw error;
      return count ?? 0;
    },
    staleTime: 60_000,
  });

/* Dashboard ------------------------------------------------------------------------------------ */

export interface DashboardSummary {
  generated_at: string;
  findings: { open: number; open_critical: number; open_high: number; open_medium: number; open_low: number; raised_7d: number; total: number };
  actions: {
    pending: number;
    unassigned: number;
    in_progress: number;
    awaiting_verification: number;
    overdue: number;
    due_7d: number;
    verified_30d: number;
    by_status: Record<string, number>;
  };
  inspections: { submitted_7d: number; in_progress: number; total: number };
  urgent_unacknowledged: number;
  compliance: { total: number; compliant: number; at_risk: number; non_compliant: number; pending_review: number; due_30d: number; overdue: number };
  equipment: { total: number; operational: number; down: number };
  env_breaches_7d: number;
  trend: { week: string; raised: number; closed: number }[];
  attention: {
    awaiting_verification: { id: string; title: string; priority: string; submitted_at: string | null; due_date: string | null }[];
    overdue: { id: string; title: string; priority: string; status: string; due_date: string }[];
    unassigned_critical: { id: string; title: string; risk: string; created_at: string; action_id: string | null }[];
    urgent: { id: string; title: string; reported_at: string }[];
  };
}

export const dashboard = (mine?: string) =>
  queryOptions({
    queryKey: ['dashboard', 'summary', mine ?? 'all'],
    queryFn: async () => unwrap(await supabase.rpc('dashboard_summary', { p_mine: mine ?? null })) as DashboardSummary,
  });

export interface ActivityRow {
  id: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  created_at: string;
  actor: { full_name: string | null } | null;
}

export const recentActivity = (mine?: string) =>
  queryOptions({
    queryKey: ['timeline', 'recent', mine ?? 'all'],
    queryFn: async () => {
      let q = supabase
        .from('audit_logs')
        .select('id, action, entity_type, entity_id, created_at, actor:profiles!audit_logs_actor_id_fkey(full_name)')
        .order('created_at', { ascending: false })
        .limit(12);
      if (mine) q = q.eq('mine_id', mine);
      return unwrap(await q) as unknown as ActivityRow[];
    },
  });

/* Inspections ---------------------------------------------------------------------------------- */

export interface InspectionRow {
  id: string;
  title: string;
  status: string;
  overall_risk: string | null;
  started_at: string | null;
  submitted_at: string | null;
  created_at: string;
  mine: { name: string; code: string } | null;
  template: { name: string } | null;
  inspector: { full_name: string | null } | null;
  findings: number;
}

export const inspections = (s: InspectionSearch) =>
  queryOptions({
    queryKey: ['inspections', 'list', s],
    queryFn: async (): Promise<Paged<InspectionRow>> => {
      const [from, to] = range(s.page);
      let q = supabase
        .from('inspections')
        .select(
          `id, title, status, overall_risk, started_at, submitted_at, created_at,
           mine:mines!inspections_mine_id_fkey(name, code), template:inspection_templates(name),
           inspector:profiles!inspections_inspector_id_fkey(full_name), observations(count)`,
          { count: 'exact' },
        )
        .order('created_at', { ascending: false })
        .range(from, to);
      if (s.mine) q = q.eq('mine_id', s.mine);
      if (s.status) q = q.eq('status', s.status);
      if (s.risk) q = q.eq('overall_risk', s.risk);
      if (s.q) q = q.ilike('title', ilikeTerm(s.q));
      const { data, error, count } = await q;
      if (error) throw error;
      const rows = (data ?? []).map((r) => ({ ...(r as object), findings: countOf((r as { observations: unknown }).observations) })) as unknown as InspectionRow[];
      return { rows, total: count ?? 0, page: s.page ?? 1, pageCount: Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE)) };
    },
    placeholderData: keepPreviousData,
  });

export interface EvidenceRow {
  id: string;
  evidence_type: 'photo' | 'video' | 'document' | 'voice_note';
  storage_path: string;
  file_name: string | null;
  mime_type: string | null;
  caption: string | null;
  is_simulated: boolean;
  captured_at: string | null;
  created_at: string;
  observation_id: string | null;
  corrective_action_id: string | null;
  gps_latitude: number | null;
  gps_longitude: number | null;
}
export const EVIDENCE_COLUMNS =
  'id, evidence_type, storage_path, file_name, mime_type, caption, is_simulated, captured_at, created_at, observation_id, corrective_action_id, gps_latitude, gps_longitude';

export interface InspectionDetail {
  id: string;
  title: string;
  status: string;
  inspection_type: string | null;
  overall_risk: string | null;
  summary: string | null;
  scheduled_for: string | null;
  started_at: string | null;
  submitted_at: string | null;
  closed_at: string | null;
  created_at: string;
  gps_latitude: number | null;
  gps_longitude: number | null;
  location_accuracy_m: number | null;
  mine_id: string;
  mine: { name: string; code: string; region: { name: string; subsidiary: { name: string } | null } | null } | null;
  template: { name: string } | null;
  inspector: { full_name: string | null; employee_code: string | null } | null;
  items: { id: string; section: string | null; prompt: string; response: string | null; notes: string | null; risk: string | null; sort_order: number }[];
  observations: {
    id: string;
    title: string;
    description: string | null;
    category: string | null;
    risk: string | null;
    status: string;
    photo_exception: string | null;
    inspection_item_id: string | null;
    required_skill: string | null;
    created_at: string;
    corrective_actions: {
      id: string;
      status: string;
      priority: string;
      assigned_to: string | null;
      updated_at: string;
      assignee: { full_name: string | null } | null;
    }[];
    evidence: { count: number }[];
  }[];
  evidence: EvidenceRow[];
}

export const inspection = (id: string) =>
  queryOptions({
    queryKey: ['inspections', 'detail', id],
    queryFn: async () => {
      // One request with nested embeds (legacy: 2 sequential waves + separate evidence query).
      const data = unwrap(
        await supabase
          .from('inspections')
          .select(
            `id, title, status, inspection_type, overall_risk, summary, scheduled_for, started_at, submitted_at, closed_at, created_at,
             gps_latitude, gps_longitude, location_accuracy_m, mine_id,
             mine:mines!inspections_mine_id_fkey(name, code, region:regions(name, subsidiary:subsidiaries(name))),
             template:inspection_templates(name),
             inspector:profiles!inspections_inspector_id_fkey(full_name, employee_code),
             items:inspection_items(id, section, prompt, response, notes, risk, sort_order),
             observations(id, title, description, category, risk, status, photo_exception, inspection_item_id, required_skill, created_at,
               corrective_actions(id, status, priority, assigned_to, updated_at, assignee:profiles!corrective_actions_assigned_to_fkey(full_name)),
               evidence(count)),
             evidence(${EVIDENCE_COLUMNS})`,
          )
          .eq('id', id)
          .order('sort_order', { referencedTable: 'inspection_items' })
          .maybeSingle(),
      ) as unknown as InspectionDetail | null;
      if (!data) throw Object.assign(new Error('Inspection not found or outside your scope.'), { code: 'PGRST116' });
      return data;
    },
  });

/* Observations (findings) ---------------------------------------------------------------------- */

export interface ObservationRow {
  id: string;
  title: string;
  category: string | null;
  risk: string | null;
  status: string;
  created_at: string;
  mine: { name: string; code: string } | null;
  inspection: { id: string; title: string } | null;
  raiser: { full_name: string | null } | null;
  evidenceCount: number;
  action: { id: string; status: string } | null;
}

export const observations = (s: ObservationSearch) =>
  queryOptions({
    queryKey: ['observations', 'list', s],
    queryFn: async (): Promise<Paged<ObservationRow>> => {
      const [from, to] = range(s.page);
      let q = supabase
        .from('observations')
        .select(
          `id, title, category, risk, status, created_at,
           mine:mines!observations_mine_id_fkey(name, code), inspection:inspections(id, title),
           raiser:profiles!observations_raised_by_fkey(full_name), evidence(count),
           corrective_actions(id, status, updated_at)`,
          { count: 'exact' },
        )
        .order('created_at', { ascending: false })
        .range(from, to);
      if (s.mine) q = q.eq('mine_id', s.mine);
      if (s.status) q = q.eq('status', s.status);
      if (s.risk) q = q.eq('risk', s.risk);
      if (s.q) q = q.ilike('title', ilikeTerm(s.q));
      const { data, error, count } = await q;
      if (error) throw error;
      const rows = (data ?? []).map((r) => {
        const row = r as unknown as ObservationRow & { evidence: unknown; corrective_actions: { id: string; status: string; updated_at: string }[] };
        const latest = [...(row.corrective_actions ?? [])].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0] ?? null;
        return { ...row, evidenceCount: countOf(row.evidence), action: latest && { id: latest.id, status: latest.status } };
      });
      return { rows, total: count ?? 0, page: s.page ?? 1, pageCount: Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE)) };
    },
    placeholderData: keepPreviousData,
  });

export interface ObservationDetail {
  id: string;
  title: string;
  description: string | null;
  category: string | null;
  risk: string | null;
  status: string;
  photo_exception: string | null;
  occurred_at: string | null;
  created_at: string;
  gps_latitude: number | null;
  gps_longitude: number | null;
  mine_id: string;
  mine: { name: string; code: string; mine_type: string | null } | null;
  inspection: { id: string; title: string } | null;
  raiser: { full_name: string | null } | null;
  ai: {
    risk: string | null;
    confidence: number | null;
    summary: string | null;
    recommendations: unknown;
    provider: string | null;
    model: string | null;
    output: Record<string, unknown> | null;
    created_at: string;
  } | null;
  evidence: EvidenceRow[];
  corrective_actions: {
    id: string;
    title: string;
    status: string;
    priority: string;
    due_date: string | null;
    created_at: string;
    assigned_at: string | null;
    submitted_at: string | null;
    verified_at: string | null;
    closed_at: string | null;
    updated_at: string;
    assignee: { full_name: string | null } | null;
  }[];
}

export const observation = (id: string) =>
  queryOptions({
    queryKey: ['observations', 'detail', id],
    queryFn: async () => {
      const data = unwrap(
        await supabase
          .from('observations')
          .select(
            `id, title, description, category, risk, status, photo_exception, occurred_at, created_at, gps_latitude, gps_longitude, mine_id,
             mine:mines!observations_mine_id_fkey(name, code, mine_type), inspection:inspections(id, title),
             raiser:profiles!observations_raised_by_fkey(full_name),
             ai:ai_analyses!observations_ai_analysis_fk(risk, confidence, summary, recommendations, provider, model, output, created_at),
             evidence(${EVIDENCE_COLUMNS}),
             corrective_actions(id, title, status, priority, due_date, created_at, assigned_at, submitted_at, verified_at, closed_at, updated_at,
               assignee:profiles!corrective_actions_assigned_to_fkey(full_name))`,
          )
          .eq('id', id)
          .maybeSingle(),
      ) as unknown as ObservationDetail | null;
      if (!data) throw Object.assign(new Error('Finding not found or outside your scope.'), { code: 'PGRST116' });
      return data;
    },
  });

/* Corrective actions --------------------------------------------------------------------------- */

export interface ActionRow {
  id: string;
  title: string;
  status: string;
  priority: string;
  due_date: string | null;
  updated_at: string;
  verified_at: string | null;
  mine: { name: string; code: string } | null;
  observation: { id: string; title: string; risk: string | null } | null;
  assignee: { full_name: string | null } | null;
}

export const actions = (s: ActionSearch) =>
  queryOptions({
    queryKey: ['corrective-actions', 'list', s],
    queryFn: async (): Promise<Paged<ActionRow>> => {
      const [from, to] = range(s.page);
      let q = supabase
        .from('corrective_actions')
        .select(
          `id, title, status, priority, due_date, updated_at, verified_at,
           mine:mines!corrective_actions_mine_id_fkey(name, code),
           observation:observations!corrective_actions_observation_id_fkey(id, title, risk),
           assignee:profiles!corrective_actions_assigned_to_fkey(full_name)`,
          { count: 'exact' },
        )
        .order('updated_at', { ascending: false })
        .range(from, to);
      if (s.mine) q = q.eq('mine_id', s.mine);
      if (s.status) q = q.eq('status', s.status);
      if (s.priority) q = q.eq('priority', s.priority);
      if (s.q) q = q.ilike('title', ilikeTerm(s.q));
      const today = todayIST();
      if (s.due === 'overdue') q = q.lt('due_date', today).in('status', CA_PENDING);
      if (s.due === 'upcoming') q = q.gte('due_date', today);
      if (s.due === 'none') q = q.is('due_date', null);
      const { data, error, count } = await q;
      if (error) throw error;
      return {
        rows: (data ?? []) as unknown as ActionRow[],
        total: count ?? 0,
        page: s.page ?? 1,
        pageCount: Math.max(1, Math.ceil((count ?? 0) / PAGE_SIZE)),
      };
    },
    placeholderData: keepPreviousData,
  });

/* Global search (command palette) -------------------------------------------------------------- */

export const globalSearch = (term: string) =>
  queryOptions({
    queryKey: ['search', term],
    queryFn: async () => {
      const like = ilikeTerm(term);
      const [i, o, a] = await Promise.all([
        supabase.from('inspections').select('id, title, status').ilike('title', like).order('created_at', { ascending: false }).limit(5),
        supabase.from('observations').select('id, title, risk').ilike('title', like).order('created_at', { ascending: false }).limit(5),
        supabase.from('corrective_actions').select('id, title, status').ilike('title', like).order('updated_at', { ascending: false }).limit(5),
      ]);
      return {
        inspections: (unwrap(i) ?? []) as { id: string; title: string; status: string }[],
        observations: (unwrap(o) ?? []) as { id: string; title: string; risk: string | null }[],
        actions: (unwrap(a) ?? []) as { id: string; title: string; status: string }[],
      };
    },
    staleTime: 15_000,
  });

/* Evidence signing: one storage call per set of paths, cached for 25 of the 30 signed minutes. --- */

export const signedUrls = (bucket: 'evidence' | 'work-proof', paths: string[]) =>
  queryOptions({
    queryKey: ['evidence', 'signed', bucket, [...paths].sort()],
    queryFn: async () => {
      if (paths.length === 0) return {} as Record<string, string>;
      const { data, error } = await supabase.storage.from(bucket).createSignedUrls([...new Set(paths)], 1800);
      if (error) throw error;
      const map: Record<string, string> = {};
      for (const d of data ?? []) if (d.signedUrl && d.path) map[d.path] = d.signedUrl;
      return map;
    },
    staleTime: 25 * 60_000,
    gcTime: 25 * 60_000,
  });

/* ---- dashboard insights (legacy command-centre coverage) ---------------------------------- */

export interface DashboardInsights {
  findingStatus: Record<string, number>;
  actionStatus: Record<string, number>;
  priorityFindings: { id: string; title: string; risk: string; status: string; category: string | null; createdAt: string; mineName: string | null; hasLocation: boolean }[];
  lanes: {
    unassigned: { id: string; title: string; priority: string; dueDate: string | null }[];
    inProgress: { id: string; title: string; priority: string; dueDate: string | null; assignee: string | null }[];
    readyToVerify: { id: string; title: string; priority: string; dueDate: string | null; assignee: string | null }[];
    counts: { unassigned: number; inProgress: number; readyToVerify: number };
  };
  recentInspections: { id: string; title: string; status: string; risk: string | null; at: string; mineName: string | null; inspector: string | null; findings: number; evidence: number; actions: number; mapped: boolean }[];
  inspectionsWeekly: { week: string; count: number }[];
  recurring: { category: string; count: number; highest: string }[];
  aiSignals: { id: string; risk: string | null; summary: string | null; simulated: boolean; at: string; entityId: string | null }[];
}

const RISK_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const weekStart = (d: Date) => {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x.toISOString().slice(0, 10);
};

export const dashboardInsights = (mine?: string) =>
  queryOptions({
    queryKey: ['dashboard', 'insights', mine ?? 'all'],
    queryFn: async (): Promise<DashboardInsights> => {
      const scope = <T extends { eq: (c: string, v: string) => T }>(qb: T) => (mine ? qb.eq('mine_id', mine) : qb);
      const since = new Date(Date.now() - 12 * 7 * 864e5).toISOString();
      const [obs, cas, insp, weekly, ai] = await Promise.all([
        scope(supabase.from('observations').select('id, title, risk, status, category, created_at, gps_latitude, mine:mines!observations_mine_id_fkey(name)').order('created_at', { ascending: false }).limit(1000)),
        scope(supabase.from('corrective_actions').select('id, title, priority, status, assigned_to, due_date, assignee:profiles!corrective_actions_assigned_to_fkey(full_name)').order('created_at', { ascending: false }).limit(1000)),
        scope(
          supabase
            .from('inspections')
            .select('id, title, status, overall_risk, submitted_at, created_at, gps_latitude, mine:mines!inspections_mine_id_fkey(name), inspector:profiles!inspections_inspector_id_fkey(full_name), observations(count), evidence(count), corrective_actions(count)')
            .neq('status', 'planned')
            .order('created_at', { ascending: false })
            .limit(6),
        ),
        scope(supabase.from('inspections').select('submitted_at').gte('submitted_at', since).limit(5000)),
        supabase.from('ai_analyses').select('id, risk, summary, output, created_at, entity_id, entity_type').eq('status', 'completed').order('created_at', { ascending: false }).limit(4),
      ]);
      for (const r of [obs, cas, insp, weekly, ai]) if (r.error) throw r.error;
      type Named = { name?: string; full_name?: string } | null;
      const one = (v: unknown) => (Array.isArray(v) ? (v[0] as Named) : (v as Named)) ?? null;
      const cnt = (v: unknown) => (Array.isArray(v) ? Number((v[0] as { count?: number } | undefined)?.count ?? 0) : 0);

      const obsRows = obs.data ?? [];
      const findingStatus: Record<string, number> = {};
      for (const o of obsRows) findingStatus[o.status] = (findingStatus[o.status] ?? 0) + 1;
      const open = obsRows.filter((o) => !['resolved', 'verified', 'closed'].includes(o.status));

      const byCat = new Map<string, { count: number; highest: string }>();
      for (const o of open) {
        const k = o.category || 'Uncategorised';
        const cur = byCat.get(k) ?? { count: 0, highest: 'low' };
        cur.count += 1;
        if ((RISK_RANK[o.risk] ?? 9) < (RISK_RANK[cur.highest] ?? 9)) cur.highest = o.risk;
        byCat.set(k, cur);
      }

      const caRows = cas.data ?? [];
      const actionStatus: Record<string, number> = {};
      for (const a of caRows) actionStatus[a.status] = (actionStatus[a.status] ?? 0) + 1;
      const pick = (rows: typeof caRows) =>
        [...rows]
          .sort((a, b) => (RISK_RANK[a.priority] ?? 9) - (RISK_RANK[b.priority] ?? 9) || (a.due_date ?? '9').localeCompare(b.due_date ?? '9'))
          .slice(0, 3)
          .map((a) => ({ id: a.id, title: a.title, priority: a.priority, dueDate: a.due_date, assignee: one(a.assignee)?.full_name ?? null }));
      const unassigned = caRows.filter((a) => a.status === 'open' && !a.assigned_to);
      const inProgress = caRows.filter((a) => ['assigned', 'in_progress', 'overdue', 'rejected'].includes(a.status));
      const ready = caRows.filter((a) => a.status === 'submitted');

      const weeks = new Map<string, number>();
      for (let i = 11; i >= 0; i -= 1) weeks.set(weekStart(new Date(Date.now() - i * 7 * 864e5)), 0);
      for (const r of weekly.data ?? []) {
        if (!r.submitted_at) continue;
        const k = weekStart(new Date(r.submitted_at));
        if (weeks.has(k)) weeks.set(k, (weeks.get(k) ?? 0) + 1);
      }

      return {
        findingStatus,
        actionStatus,
        priorityFindings: [...open]
          .sort((a, b) => (RISK_RANK[a.risk] ?? 9) - (RISK_RANK[b.risk] ?? 9) || b.created_at.localeCompare(a.created_at))
          .slice(0, 5)
          .map((o) => ({ id: o.id, title: o.title, risk: o.risk, status: o.status, category: o.category, createdAt: o.created_at, mineName: one(o.mine)?.name ?? null, hasLocation: o.gps_latitude != null })),
        lanes: {
          unassigned: pick(unassigned),
          inProgress: pick(inProgress),
          readyToVerify: pick(ready),
          counts: { unassigned: unassigned.length, inProgress: inProgress.length, readyToVerify: ready.length },
        },
        recentInspections: (insp.data ?? []).map((i) => ({
          id: i.id,
          title: i.title,
          status: i.status,
          risk: i.overall_risk,
          at: i.submitted_at ?? i.created_at,
          mineName: one(i.mine)?.name ?? null,
          inspector: one(i.inspector)?.full_name ?? null,
          findings: cnt(i.observations),
          evidence: cnt(i.evidence),
          actions: cnt(i.corrective_actions),
          mapped: i.gps_latitude != null,
        })),
        inspectionsWeekly: [...weeks].map(([week, count]) => ({ week, count })),
        recurring: [...byCat].map(([category, v]) => ({ category, ...v })).sort((a, b) => b.count - a.count).slice(0, 5),
        aiSignals: (ai.data ?? []).map((a) => ({
          id: a.id,
          risk: a.risk,
          summary: a.summary,
          simulated: Boolean((a.output as { simulated?: boolean } | null)?.simulated),
          at: a.created_at,
          entityId: a.entity_type === 'observation' ? a.entity_id : null,
        })),
      };
    },
  });
