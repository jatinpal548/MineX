import { queryOptions } from '@tanstack/react-query';
import { supabase, unwrap } from '@/lib/supabase';
import { todayIST } from '@/lib/format';
import { one, countOf } from './core';

/* ------------------------------------------------------------------------------------------------
 * Compliance register. `compliance_requirements` (reference data) joined to `compliance_records`
 * (one row per requirement per mine, mine-scoped RLS). Owner, priority and the linked finding are
 * carried as a JSON sidecar in `compliance_records.notes` (legacy parseComplianceMeta, unchanged).
 * ---------------------------------------------------------------------------------------------- */

export type ComplianceStatus = 'compliant' | 'at_risk' | 'non_compliant' | 'pending_review';
export type Priority = 'low' | 'medium' | 'high' | 'critical';

export const COMPLIANCE_STATUS_ORDER: ComplianceStatus[] = ['compliant', 'at_risk', 'non_compliant', 'pending_review'];
/** Statuses that still need work. */
export const COMPLIANCE_OPEN: ComplianceStatus[] = ['at_risk', 'non_compliant', 'pending_review'];
const isOpen = (s: ComplianceStatus) => COMPLIANCE_OPEN.includes(s);
const PRIORITY_RANK: Record<Priority, number> = { low: 1, medium: 2, high: 3, critical: 4 };
const DUE_SOON_DAYS = 30;

export interface ComplianceMeta {
  note: string | null;
  ownerName: string | null;
  ownerRole: string | null;
  priority: Priority | null;
  observationId: string | null;
}

const EMPTY_META: ComplianceMeta = { note: null, ownerName: null, ownerRole: null, priority: null, observationId: null };

export function parseComplianceMeta(notes: string | null | undefined): ComplianceMeta {
  if (!notes) return EMPTY_META;
  const trimmed = notes.trim();
  if (!trimmed.startsWith('{')) return { ...EMPTY_META, note: trimmed };
  try {
    const o = JSON.parse(trimmed) as Record<string, unknown>;
    const priority = o.priority;
    return {
      note: typeof o.note === 'string' ? o.note : null,
      ownerName: typeof o.ownerName === 'string' ? o.ownerName : null,
      ownerRole: typeof o.ownerRole === 'string' ? o.ownerRole : null,
      priority: priority === 'low' || priority === 'medium' || priority === 'high' || priority === 'critical' ? priority : null,
      observationId: typeof o.observationId === 'string' ? o.observationId : null,
    };
  } catch {
    return { ...EMPTY_META, note: trimmed };
  }
}

export type ComplianceDomain = 'Safety' | 'Environment' | 'Labour' | 'Production';
export const DOMAIN_ORDER: ComplianceDomain[] = ['Safety', 'Environment', 'Labour', 'Production'];

export function domainOf(category: string | null): ComplianceDomain {
  const c = (category ?? '').toLowerCase();
  if (c.includes('environment') || c.includes('env') || c.includes('water') || c.includes('air')) return 'Environment';
  if (c.includes('labour') || c.includes('labor') || c.includes('hr') || c.includes('worker')) return 'Labour';
  if (c.includes('production') || c.includes('operations') || c.includes('dispatch')) return 'Production';
  return 'Safety';
}

export interface ComplianceRow {
  id: string;
  requirementId: string;
  mineId: string;
  code: string;
  title: string;
  description: string | null;
  authority: string;
  category: string | null;
  frequency: string | null;
  mineName: string | null;
  status: ComplianceStatus;
  dueDate: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  reviewedAt: string | null;
  ownerName: string | null;
  ownerRole: string | null;
  priority: Priority | null;
  observationId: string | null;
  note: string | null;
  /** Days until due in mine time (negative = past due); null without a due date. */
  daysToDue: number | null;
  overdue: boolean;
  dueSoon: boolean;
}

export interface ComplianceKpis {
  total: number;
  compliant: number;
  atRisk: number;
  nonCompliant: number;
  pendingReview: number;
  dueSoon: number;
  overdue: number;
}

export interface ComplianceSummary {
  kpis: ComplianceKpis;
  statusDistribution: { status: ComplianceStatus; count: number }[];
  owners: { name: string; role: string | null; total: number; open: number }[];
  upcoming: ComplianceRow[];
  coverage: { domain: ComplianceDomain; total: number; compliant: number; atRisk: number }[];
}

export interface ComplianceRegister extends ComplianceSummary {
  rows: ComplianceRow[];
  /** Distinct categories across the whole (unfiltered) register, for the filter options. */
  categories: string[];
}

/** Whole days between today (IST) and a YYYY-MM-DD date. */
function dayDiff(due: string | null): number | null {
  if (!due) return null;
  const d = Date.parse(`${due.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d)) return null;
  const today = Date.parse(`${todayIST()}T00:00:00Z`);
  return Math.round((d - today) / 86_400_000);
}

const RECORD_COLUMNS = `id, requirement_id, mine_id, status, due_date, period_start, period_end, reviewed_at, notes`;
const REQUIREMENT_EMBED = `requirement:compliance_requirements!compliance_records_requirement_id_fkey(code, title, description, authority, category, frequency)`;
const MINE_EMBED = `mine:mines!compliance_records_mine_id_fkey(name)`;
export const COMPLIANCE_SELECT = `${RECORD_COLUMNS}, ${REQUIREMENT_EMBED}, ${MINE_EMBED}`;

interface RequirementShape {
  code: string | null;
  title: string | null;
  description: string | null;
  authority: string | null;
  category: string | null;
  frequency: string | null;
}

interface RawRecord {
  id: string;
  requirement_id: string;
  mine_id: string;
  status: ComplianceStatus;
  due_date: string | null;
  period_start: string | null;
  period_end: string | null;
  reviewed_at: string | null;
  notes: string | null;
  requirement: unknown;
  mine: unknown;
}

export function mapComplianceRow(r: RawRecord): ComplianceRow {
  const req = one<RequirementShape>(r.requirement as RequirementShape | null);
  const mine = one(r.mine as { name: string } | null);
  const meta = parseComplianceMeta(r.notes);
  const daysToDue = dayDiff(r.due_date);
  const open = isOpen(r.status);
  return {
    id: r.id,
    requirementId: r.requirement_id,
    mineId: r.mine_id,
    code: req?.code ?? '--',
    title: req?.title ?? 'Requirement',
    description: req?.description ?? null,
    authority: req?.authority ?? 'DGMS',
    category: req?.category ?? null,
    frequency: req?.frequency ?? null,
    mineName: mine?.name ?? null,
    status: r.status,
    dueDate: r.due_date,
    periodStart: r.period_start,
    periodEnd: r.period_end,
    reviewedAt: r.reviewed_at,
    ownerName: meta.ownerName,
    ownerRole: meta.ownerRole,
    priority: meta.priority,
    observationId: meta.observationId,
    note: meta.note,
    daysToDue,
    overdue: open && daysToDue !== null && daysToDue < 0,
    dueSoon: open && daysToDue !== null && daysToDue >= 0 && daysToDue <= DUE_SOON_DAYS,
  };
}

/** Legacy register order: priority (highest first), then nearest due date. */
export function sortRegister(rows: ComplianceRow[]): ComplianceRow[] {
  return [...rows].sort(
    (a, b) =>
      PRIORITY_RANK[b.priority ?? 'low'] - PRIORITY_RANK[a.priority ?? 'low'] || (a.daysToDue ?? 9e9) - (b.daysToDue ?? 9e9),
  );
}

/** KPIs and panels over a set of rows (legacy getComplianceRegister roll-ups, computed identically). */
export function summarizeCompliance(rows: ComplianceRow[]): ComplianceSummary {
  const kpis: ComplianceKpis = {
    total: rows.length,
    compliant: rows.filter((r) => r.status === 'compliant').length,
    atRisk: rows.filter((r) => r.status === 'at_risk').length,
    nonCompliant: rows.filter((r) => r.status === 'non_compliant').length,
    pendingReview: rows.filter((r) => r.status === 'pending_review').length,
    dueSoon: rows.filter((r) => r.dueSoon).length,
    overdue: rows.filter((r) => r.overdue).length,
  };

  const statusDistribution = COMPLIANCE_STATUS_ORDER.map((status) => ({
    status,
    count: rows.filter((r) => r.status === status).length,
  }));

  const ownerMap = new Map<string, { name: string; role: string | null; total: number; open: number }>();
  for (const r of rows) {
    if (!r.ownerName) continue;
    const cur = ownerMap.get(r.ownerName) ?? { name: r.ownerName, role: r.ownerRole, total: 0, open: 0 };
    cur.total += 1;
    if (isOpen(r.status)) cur.open += 1;
    ownerMap.set(r.ownerName, cur);
  }
  const owners = [...ownerMap.values()].sort((a, b) => b.open - a.open || b.total - a.total);

  const upcoming = rows
    .filter((r) => r.dueDate && isOpen(r.status))
    .sort((a, b) => (a.daysToDue ?? 9e9) - (b.daysToDue ?? 9e9))
    .slice(0, 6);

  const coverage = DOMAIN_ORDER.map((domain) => {
    const dr = rows.filter((r) => domainOf(r.category) === domain);
    return {
      domain,
      total: dr.length,
      compliant: dr.filter((r) => r.status === 'compliant').length,
      atRisk: dr.filter((r) => isOpen(r.status)).length,
    };
  });

  return { kpis, statusDistribution, owners, upcoming, coverage };
}

export const compliance = (mine?: string) =>
  queryOptions({
    queryKey: ['compliance', 'register', mine ?? 'all'],
    queryFn: async (): Promise<ComplianceRegister> => {
      let q = supabase.from('compliance_records').select(COMPLIANCE_SELECT).limit(500);
      if (mine) q = q.eq('mine_id', mine);
      const data = (unwrap(await q) ?? []) as unknown as RawRecord[];
      const rows = sortRegister(data.map(mapComplianceRow));
      const categories = [...new Set(rows.map((r) => r.category).filter((c): c is string => !!c))].sort((a, b) => a.localeCompare(b));
      return { rows, categories, ...summarizeCompliance(rows) };
    },
  });

/* Detail ------------------------------------------------------------------------------------------ */

export interface ComplianceDetail extends ComplianceRow {
  referenceUrl: string | null;
  linkedObservation: { id: string; title: string; risk: string | null; status: string; evidenceCount: number } | null;
}

export const complianceRecord = (id: string) =>
  queryOptions({
    queryKey: ['compliance', 'detail', id],
    queryFn: async (): Promise<ComplianceDetail> => {
      const data = unwrap(
        await supabase
          .from('compliance_records')
          .select(
            `${RECORD_COLUMNS},
             requirement:compliance_requirements!compliance_records_requirement_id_fkey(code, title, description, authority, category, frequency, reference_url),
             ${MINE_EMBED}`,
          )
          .eq('id', id)
          .maybeSingle(),
      ) as unknown as RawRecord | null;
      if (!data) throw Object.assign(new Error('Compliance record not found or outside your scope.'), { code: 'PGRST116' });
      const row = mapComplianceRow(data);
      const referenceUrl = one(data.requirement as { reference_url: string | null } | null)?.reference_url ?? null;

      // The linked finding lives in the notes sidecar, so it is fetched only when one is referenced.
      let linkedObservation: ComplianceDetail['linkedObservation'] = null;
      if (row.observationId) {
        const obs = unwrap(
          await supabase.from('observations').select('id, title, risk, status, evidence(count)').eq('id', row.observationId).maybeSingle(),
        ) as { id: string; title: string; risk: string | null; status: string; evidence: unknown } | null;
        if (obs) linkedObservation = { id: obs.id, title: obs.title, risk: obs.risk, status: obs.status, evidenceCount: countOf(obs.evidence) };
      }
      return { ...row, referenceUrl, linkedObservation };
    },
  });

/* Documents --------------------------------------------------------------------------------------- */

export interface ComplianceDocumentRow {
  id: string;
  title: string;
  mimeType: string | null;
  fileSize: number | null;
  docDate: string | null;
  createdAt: string;
  hasOcr: boolean;
  requirementCode: string | null;
  requirementTitle: string | null;
  mineName: string | null;
  uploadedBy: string | null;
}

export const documents = (mine?: string) =>
  queryOptions({
    queryKey: ['documents', 'list', mine ?? 'all'],
    queryFn: async (): Promise<ComplianceDocumentRow[]> => {
      // OCR text is large; the list carries only which rows have it, and the text loads on expand.
      let list = supabase
        .from('compliance_documents')
        .select(
          `id, title, mime_type, file_size_bytes, doc_date, created_at,
           requirement:compliance_requirements!compliance_documents_requirement_id_fkey(code, title),
           mine:mines!compliance_documents_mine_id_fkey(name),
           uploader:profiles!compliance_documents_uploaded_by_fkey(full_name)`,
        )
        .order('created_at', { ascending: false })
        .limit(200);
      let withOcr = supabase
        .from('compliance_documents')
        .select('id')
        .not('ocr_text', 'is', null)
        .neq('ocr_text', '')
        .order('created_at', { ascending: false })
        .limit(200);
      if (mine) {
        list = list.eq('mine_id', mine);
        withOcr = withOcr.eq('mine_id', mine);
      }
      const [l, o] = await Promise.all([list, withOcr]);
      const ocrIds = new Set(((unwrap(o) ?? []) as { id: string }[]).map((r) => r.id));
      const rows = (unwrap(l) ?? []) as unknown as {
        id: string;
        title: string;
        mime_type: string | null;
        file_size_bytes: number | null;
        doc_date: string | null;
        created_at: string;
        requirement: unknown;
        mine: unknown;
        uploader: unknown;
      }[];
      return rows.map((r) => {
        const req = one(r.requirement as { code: string; title: string } | null);
        return {
          id: r.id,
          title: r.title,
          mimeType: r.mime_type,
          fileSize: r.file_size_bytes,
          docDate: r.doc_date,
          createdAt: r.created_at,
          hasOcr: ocrIds.has(r.id),
          requirementCode: req?.code ?? null,
          requirementTitle: req?.title ?? null,
          mineName: one(r.mine as { name: string } | null)?.name ?? null,
          uploadedBy: one(r.uploader as { full_name: string | null } | null)?.full_name ?? null,
        };
      });
    },
  });

export const documentText = (id: string) =>
  queryOptions({
    queryKey: ['documents', 'ocr', id],
    queryFn: async (): Promise<string | null> => {
      const data = unwrap(await supabase.from('compliance_documents').select('ocr_text').eq('id', id).maybeSingle()) as {
        ocr_text: string | null;
      } | null;
      return data?.ocr_text ?? null;
    },
    staleTime: 10 * 60_000,
  });
