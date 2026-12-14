import { queryOptions } from '@tanstack/react-query';
import { supabase, unwrap } from '@/lib/supabase';
import { todayIST } from '@/lib/format';
import { CA_PENDING, OBSERVATION_OPEN } from '@/lib/status';
import { one } from './core';
import { COMPLIANCE_OPEN, COMPLIANCE_SELECT, mapComplianceRow, sortRegister } from './compliance';

/* ------------------------------------------------------------------------------------------------
 * Management summary. Every figure is an exact count from the RLS-scoped client (legacy downloaded
 * up to 5,000 rows per table and counted them, silently truncating larger scopes).
 * ---------------------------------------------------------------------------------------------- */

export type ReportType = 'inspections' | 'observations' | 'corrective-actions' | 'compliance';

export const REPORT_TYPES: { value: ReportType; label: string }[] = [
  { value: 'inspections', label: 'Inspection summary' },
  { value: 'observations', label: 'Risk and observation summary' },
  { value: 'corrective-actions', label: 'Corrective action summary' },
  { value: 'compliance', label: 'Compliance summary' },
];

export interface ReportSummary {
  generatedAt: string;
  inspections: { total: number; submitted: number; inProgress: number; closed: number; latest: string | null };
  risk: { total: number; critical: number; high: number; medium: number; low: number; open: number };
  correctiveActions: { total: number; pending: number; verified: number; overdue: number };
  compliance: {
    total: number;
    compliant: number;
    atRisk: number;
    nonCompliant: number;
    pendingReview: number;
    dueSoon: number;
    overdue: number;
    /** Legacy headline: overdue + at risk + non-compliant. */
    overdueOrAtRisk: number;
  };
  environment: { breaches: number };
  equipment: { down: number };
}

type Table =
  | 'inspections'
  | 'observations'
  | 'corrective_actions'
  | 'compliance_records'
  | 'environmental_readings'
  | 'equipment';

/** The subset of the PostgREST filter builder that count queries use. */
interface CountQuery extends PromiseLike<{ count: number | null; error: { message: string; code?: string } | null }> {
  eq(column: string, value: unknown): CountQuery;
  in(column: string, values: readonly unknown[]): CountQuery;
  lt(column: string, value: string): CountQuery;
  gte(column: string, value: string): CountQuery;
  lte(column: string, value: string): CountQuery;
  not(column: string, operator: string, value: unknown): CountQuery;
}

/** Exact row count under RLS, optionally narrowed. Returns no rows (head request). */
async function count(table: Table, mine: string | undefined, narrow?: (q: CountQuery) => CountQuery): Promise<number> {
  let q = supabase.from(table).select('id', { count: 'exact', head: true }) as unknown as CountQuery;
  if (mine) q = q.eq('mine_id', mine);
  if (narrow) q = narrow(q);
  const { count: n, error } = await q;
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return n ?? 0;
}

export const reportSummary = (mine?: string) =>
  queryOptions({
    queryKey: ['reports', 'summary', mine ?? 'all'],
    queryFn: async (): Promise<ReportSummary> => {
      const today = todayIST();
      const soon = todayIST(30);
      let latestQ = supabase.from('inspections').select('created_at, submitted_at').order('created_at', { ascending: false }).limit(1);
      if (mine) latestQ = latestQ.eq('mine_id', mine);

      const [
        inspTotal,
        inspSubmitted,
        inspInProgress,
        inspClosed,
        latest,
        obsTotal,
        obsCritical,
        obsHigh,
        obsMedium,
        obsLow,
        obsOpen,
        caTotal,
        caPending,
        caVerified,
        caOverdue,
        cTotal,
        cCompliant,
        cAtRisk,
        cNonCompliant,
        cPending,
        cDueSoon,
        cOverdue,
        envBreaches,
        equipmentDown,
      ] = await Promise.all([
        count('inspections', mine),
        count('inspections', mine, (q) => q.in('status', ['submitted', 'under_review'])),
        count('inspections', mine, (q) => q.eq('status', 'in_progress')),
        count('inspections', mine, (q) => q.eq('status', 'closed')),
        latestQ,
        count('observations', mine),
        count('observations', mine, (q) => q.eq('risk', 'critical')),
        count('observations', mine, (q) => q.eq('risk', 'high')),
        count('observations', mine, (q) => q.eq('risk', 'medium')),
        count('observations', mine, (q) => q.eq('risk', 'low')),
        count('observations', mine, (q) => q.in('status', OBSERVATION_OPEN)),
        count('corrective_actions', mine),
        count('corrective_actions', mine, (q) => q.in('status', CA_PENDING)),
        count('corrective_actions', mine, (q) => q.in('status', ['verified', 'closed'])),
        count('corrective_actions', mine, (q) => q.lt('due_date', today).not('status', 'in', '(verified,closed)')),
        count('compliance_records', mine),
        count('compliance_records', mine, (q) => q.eq('status', 'compliant')),
        count('compliance_records', mine, (q) => q.eq('status', 'at_risk')),
        count('compliance_records', mine, (q) => q.eq('status', 'non_compliant')),
        count('compliance_records', mine, (q) => q.eq('status', 'pending_review')),
        count('compliance_records', mine, (q) => q.in('status', COMPLIANCE_OPEN).gte('due_date', today).lte('due_date', soon)),
        count('compliance_records', mine, (q) => q.in('status', COMPLIANCE_OPEN).lt('due_date', today)),
        count('environmental_readings', mine, (q) => q.eq('is_breach', true)),
        count('equipment', mine, (q) => q.in('status', ['maintenance', 'breakdown'])),
      ]);

      const latestRow = one((unwrap(latest) ?? []) as { created_at: string; submitted_at: string | null }[]);
      return {
        generatedAt: new Date().toISOString(),
        inspections: {
          total: inspTotal,
          submitted: inspSubmitted,
          inProgress: inspInProgress,
          closed: inspClosed,
          latest: latestRow?.submitted_at ?? latestRow?.created_at ?? null,
        },
        risk: { total: obsTotal, critical: obsCritical, high: obsHigh, medium: obsMedium, low: obsLow, open: obsOpen },
        correctiveActions: { total: caTotal, pending: caPending, verified: caVerified, overdue: caOverdue },
        compliance: {
          total: cTotal,
          compliant: cCompliant,
          atRisk: cAtRisk,
          nonCompliant: cNonCompliant,
          pendingReview: cPending,
          dueSoon: cDueSoon,
          overdue: cOverdue,
          overdueOrAtRisk: cOverdue + cAtRisk + cNonCompliant,
        },
        environment: { breaches: envBreaches },
        equipment: { down: equipmentDown },
      };
    },
  });

/* ------------------------------------------------------------------------------------------------
 * CSV export, built in the browser. Same columns and escaping as legacy buildReportCsv; rows are
 * paged in 1,000-row chunks (the PostgREST max) up to 20,000.
 * ---------------------------------------------------------------------------------------------- */

const CHUNK = 1000;
export const CSV_MAX_ROWS = 20_000;

function csvEscape(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: (string | number | null)[][]): string {
  const lines = [headers.map(csvEscape).join(',')];
  for (const r of rows) lines.push(r.map(csvEscape).join(','));
  return lines.join('\r\n');
}

async function fetchAll<T>(table: Table, select: string, mine: string | undefined, orderBy: string): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < CSV_MAX_ROWS; from += CHUNK) {
    let q = supabase.from(table).select(select).order(orderBy, { ascending: false }).order('id').range(from, from + CHUNK - 1);
    if (mine) q = q.eq('mine_id', mine);
    const page = (unwrap(await q) ?? []) as unknown as T[];
    out.push(...page);
    if (page.length < CHUNK) break;
  }
  return out;
}

const name = (v: unknown) => one(v as { name?: string } | null)?.name ?? '';
const fullName = (v: unknown) => one(v as { full_name?: string | null } | null)?.full_name ?? '';

async function buildCsv(type: ReportType, mine?: string): Promise<{ csv: string; rows: number }> {
  if (type === 'inspections') {
    const data = await fetchAll<Record<string, unknown>>(
      'inspections',
      `id, title, inspection_type, status, overall_risk, scheduled_for, submitted_at, created_at,
       mine:mines!inspections_mine_id_fkey(name), inspector:profiles!inspections_inspector_id_fkey(full_name)`,
      mine,
      'created_at',
    );
    const rows = data.map((r) => [
      r.title as string,
      r.inspection_type as string,
      r.status as string,
      (r.overall_risk as string) ?? '',
      (r.scheduled_for as string) ?? '',
      (r.submitted_at as string) ?? '',
      r.created_at as string,
      name(r.mine),
      fullName(r.inspector),
    ]);
    return {
      rows: rows.length,
      csv: toCsv(['Title', 'Type', 'Status', 'Overall risk', 'Scheduled for', 'Submitted at', 'Created at', 'Mine', 'Inspector'], rows),
    };
  }

  if (type === 'observations') {
    const data = await fetchAll<Record<string, unknown>>(
      'observations',
      `id, title, category, risk, status, occurred_at, created_at,
       mine:mines!observations_mine_id_fkey(name), raised_by_profile:profiles!observations_raised_by_fkey(full_name)`,
      mine,
      'created_at',
    );
    const rows = data.map((r) => [
      r.title as string,
      (r.category as string) ?? '',
      r.risk as string,
      r.status as string,
      (r.occurred_at as string) ?? '',
      r.created_at as string,
      name(r.mine),
      fullName(r.raised_by_profile),
    ]);
    return {
      rows: rows.length,
      csv: toCsv(['Title', 'Category', 'Risk', 'Status', 'Occurred at', 'Created at', 'Mine', 'Raised by'], rows),
    };
  }

  if (type === 'corrective-actions') {
    const data = await fetchAll<Record<string, unknown>>(
      'corrective_actions',
      `id, title, priority, status, due_date, assigned_at, submitted_at, verified_at, created_at,
       mine:mines!corrective_actions_mine_id_fkey(name),
       assignee:profiles!corrective_actions_assigned_to_fkey(full_name),
       observation:observations!corrective_actions_observation_id_fkey(title, risk)`,
      mine,
      'created_at',
    );
    const rows = data.map((r) => {
      const obs = one(r.observation as { title?: string; risk?: string } | null);
      return [
        r.title as string,
        r.priority as string,
        r.status as string,
        (r.due_date as string) ?? '',
        (r.assigned_at as string) ?? '',
        (r.submitted_at as string) ?? '',
        (r.verified_at as string) ?? '',
        r.created_at as string,
        name(r.mine),
        fullName(r.assignee),
        obs?.title ?? '',
        obs?.risk ?? '',
      ];
    });
    return {
      rows: rows.length,
      csv: toCsv(
        ['Title', 'Priority', 'Status', 'Due date', 'Assigned at', 'Submitted at', 'Verified at', 'Created at', 'Mine', 'Assignee', 'Linked observation', 'Observation risk'],
        rows,
      ),
    };
  }

  const raw = await fetchAll<Parameters<typeof mapComplianceRow>[0]>('compliance_records', COMPLIANCE_SELECT, mine, 'created_at');
  const rows = sortRegister(raw.map(mapComplianceRow)).map((r) => [
    r.code,
    r.title,
    r.authority,
    r.category ?? '',
    r.priority ?? '',
    r.status,
    r.dueDate ?? '',
    r.overdue ? 'yes' : 'no',
    r.ownerName ?? '',
    r.ownerRole ?? '',
    r.mineName ?? '',
  ]);
  return {
    rows: rows.length,
    csv: toCsv(['Code', 'Requirement', 'Authority', 'Category', 'Priority', 'Status', 'Due date', 'Overdue', 'Responsible', 'Role', 'Mine'], rows),
  };
}

/** Build the export in the browser and save it. Resolves with the number of data rows written. */
export async function downloadCsv(type: ReportType, mine?: string): Promise<{ rows: number; truncated: boolean; filename: string }> {
  const { csv, rows } = await buildCsv(type, mine);
  const filename = `minex-${type}-${todayIST()}.csv`;
  // BOM so spreadsheet apps read UTF-8 names correctly.
  const blob = new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { rows, truncated: rows >= CSV_MAX_ROWS, filename };
}
