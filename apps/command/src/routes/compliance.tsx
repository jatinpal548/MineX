import { useMemo } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import * as q from '@/data/queries';
import { summarizeCompliance, type ComplianceRow } from '@/data/compliance';
import type { complianceSearch } from '@/lib/search';
import { fmtDate, fmtNumber, fmtPercent } from '@/lib/format';
import { COMPLIANCE_STATUS, PRIORITY, meta, optionsOf } from '@/lib/status';
import { EmptyState, ErrorState, MetricStrip, PageHeader, Section, Tag, cx } from '@/components/ui/primitives';
import { DataTable, FilterBar, RowLink, type Column } from '@/components/ui/table';
import { Meter, ProportionBar, STATUS_COLORS } from '@/components/ui/charts';

type Search = ReturnType<typeof complianceSearch>;

export function DueCell({ row }: { row: Pick<ComplianceRow, 'dueDate' | 'overdue' | 'dueSoon' | 'daysToDue'> }) {
  if (!row.dueDate) return <span className="text-ink-3">—</span>;
  if (row.overdue)
    return (
      <span className="tabular font-medium text-critical">
        {fmtDate(row.dueDate)} · {Math.abs(row.daysToDue ?? 0)}d overdue
      </span>
    );
  if (row.dueSoon)
    return (
      <span className="tabular font-medium text-medium">
        {fmtDate(row.dueDate)} · in {row.daysToDue}d
      </span>
    );
  return <span className="tabular text-ink-2">{fmtDate(row.dueDate)}</span>;
}

const columns: Column<ComplianceRow>[] = [
  {
    key: 'title',
    header: 'Requirement',
    cell: (r) => (
      <RowLink to="/compliance/$id" params={{ id: r.id }} sub={[r.code, r.category, r.frequency].filter(Boolean).join(' · ')}>
        {r.title}
      </RowLink>
    ),
  },
  { key: 'authority', header: 'Authority', hideBelow: 'md', cell: (r) => <span className="text-ink-2">{r.authority}</span> },
  { key: 'mine', header: 'Mine', hideBelow: 'xl', cell: (r) => <span className="text-ink-2">{r.mineName ?? '—'}</span> },
  {
    key: 'priority',
    header: 'Priority',
    hideBelow: 'sm',
    cell: (r) => (r.priority ? <Tag tone={meta(PRIORITY, r.priority).tone}>{meta(PRIORITY, r.priority).label}</Tag> : <span className="text-ink-3">—</span>),
  },
  { key: 'status', header: 'Status', cell: (r) => <Tag tone={meta(COMPLIANCE_STATUS, r.status).tone}>{meta(COMPLIANCE_STATUS, r.status).label}</Tag> },
  { key: 'due', header: 'Due', className: 'whitespace-nowrap', cell: (r) => <DueCell row={r} /> },
  {
    key: 'owner',
    header: 'Responsible',
    hideBelow: 'lg',
    cell: (r) =>
      r.ownerName ? (
        <div className="min-w-0">
          <div className="truncate text-ink-2">{r.ownerName}</div>
          {r.ownerRole && <div className="truncate text-[12px] text-ink-3">{r.ownerRole}</div>}
        </div>
      ) : (
        <span className="text-ink-3">—</span>
      ),
  },
  {
    key: 'finding',
    header: 'Linked finding',
    hideBelow: 'lg',
    cell: (r) =>
      r.observationId ? (
        <Link to="/observations/$id" params={{ id: r.observationId }} className="text-ink hover:underline">
          View finding
        </Link>
      ) : (
        <span className="text-ink-3">—</span>
      ),
  },
];

const STATUS_TONE_COLOR = {
  compliant: STATUS_COLORS.done,
  at_risk: STATUS_COLORS.high,
  non_compliant: STATUS_COLORS.critical,
  pending_review: STATUS_COLORS.medium,
} as const;

export default function CompliancePage() {
  const search = useSearch({ strict: false }) as Search;
  const register = useQuery(q.compliance(search.mine));
  const data = register.data;

  const filtered = useMemo(() => {
    if (!data) return undefined;
    const term = search.q?.toLowerCase();
    return data.rows.filter(
      (r) =>
        (!search.status || r.status === search.status) &&
        (!search.priority || r.priority === search.priority) &&
        (!search.category || r.category === search.category) &&
        (!term ||
          [r.title, r.code, r.authority, r.ownerName, r.category].some((v) => v?.toLowerCase().includes(term))),
    );
  }, [data, search.status, search.priority, search.category, search.q]);

  const filtering = Boolean(search.status || search.priority || search.category || search.q);
  const summary = useMemo(() => (filtered ? summarizeCompliance(filtered) : undefined), [filtered]);

  if (register.error) return <ErrorState error={register.error} onRetry={() => void register.refetch()} />;

  const k = summary?.kpis;
  const exposed = k ? k.overdue + k.atRisk + k.nonCompliant : 0;

  return (
    <>
      <PageHeader
        title="Compliance"
        meta={
          data && filtered ? (
            <span className="tabular">
              {filtering ? `${fmtNumber(filtered.length)} of ${fmtNumber(data.rows.length)} records match filters` : `${fmtNumber(data.rows.length)} records in scope`}
            </span>
          ) : null
        }
      />

      <div className="space-y-4">
        {k && (
          <MetricStrip
            items={[
              { label: 'Requirements', value: fmtNumber(k.total) },
              { label: 'Compliant', value: fmtNumber(k.compliant), tone: 'done', hint: k.total ? `${fmtPercent(k.compliant / k.total)} of register` : undefined },
              { label: 'Due in 30 days', value: fmtNumber(k.dueSoon), tone: k.dueSoon > 0 ? 'medium' : undefined, hint: 'Open obligations' },
              {
                label: 'Overdue / at risk',
                value: fmtNumber(exposed),
                tone: exposed > 0 ? 'critical' : undefined,
                hint: `${k.overdue} overdue · ${k.atRisk} at risk · ${k.nonCompliant} non-compliant`,
              },
            ]}
          />
        )}

        {summary && (
          <div className="grid gap-4 lg:grid-cols-3">
            <Section title="Status by domain">
              <ProportionBar
                label="Compliance records by status"
                segments={summary.statusDistribution.map((s) => ({
                  key: s.status,
                  label: meta(COMPLIANCE_STATUS, s.status).label,
                  value: s.count,
                  color: STATUS_TONE_COLOR[s.status],
                }))}
              />
              <table className="mt-4 w-full text-[13px]">
                <caption className="sr-only">Compliant share by domain</caption>
                <thead>
                  <tr className="text-left text-[11.5px] text-ink-3">
                    <th scope="col" className="pb-1.5 font-semibold">Domain</th>
                    <th scope="col" className="pb-1.5 text-right font-semibold">Open</th>
                    <th scope="col" className="w-[38%] pb-1.5 pl-3 font-semibold">Compliant</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.coverage.map((d) => (
                    <tr key={d.domain} className="border-t border-line">
                      <td className="py-2 text-ink">
                        {d.domain} <span className="tabular text-ink-3">({d.total})</span>
                      </td>
                      <td className={cx('tabular py-2 text-right', d.atRisk > 0 ? 'font-medium text-critical' : 'text-ink-3')}>{d.atRisk}</td>
                      <td className="py-2 pl-3">
                        <div className="flex items-center gap-2">
                          <Meter value={d.compliant} max={d.total || 1} tone="low" />
                          <span className="tabular w-9 shrink-0 text-right text-[12px] text-ink-2">{d.total ? fmtPercent(d.compliant / d.total) : '—'}</span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Section>

            <Section title="Upcoming deadlines" bodyClassName="p-0">
              {summary.upcoming.length === 0 ? (
                <EmptyState title="No open obligations with a due date." />
              ) : (
                <ul className="divide-y divide-line">
                  {summary.upcoming.map((r) => (
                    <li key={r.id} className="flex items-start justify-between gap-3 px-4 py-2.5">
                      <div className="min-w-0">
                        <Link to="/compliance/$id" params={{ id: r.id }} className="block truncate text-[13px] font-medium text-ink hover:underline">
                          {r.title}
                        </Link>
                        <span className="font-mono text-[11.5px] text-ink-3">{r.code}</span>
                      </div>
                      <div className="shrink-0 text-right text-[12px]">
                        <DueCell row={r} />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Section>

            <Section title="Responsible officers" bodyClassName="p-0">
              {summary.owners.length === 0 ? (
                <EmptyState title="No owners recorded on these records." />
              ) : (
                <table className="w-full text-[13px]">
                  <caption className="sr-only">Open and total records per responsible officer</caption>
                  <thead>
                    <tr className="border-b border-line bg-sunken text-left text-[11.5px] text-ink-3">
                      <th scope="col" className="h-8 px-4 font-semibold">Officer</th>
                      <th scope="col" className="h-8 px-3 text-right font-semibold">Open</th>
                      <th scope="col" className="h-8 pr-4 pl-3 text-right font-semibold">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.owners.map((o) => (
                      <tr key={o.name} className="border-b border-line last:border-0">
                        <td className="px-4 py-2">
                          <div className="truncate text-ink">{o.name}</div>
                          {o.role && <div className="truncate text-[12px] text-ink-3">{o.role}</div>}
                        </td>
                        <td className={cx('tabular px-3 py-2 text-right', o.open > 0 ? 'font-medium text-ink' : 'text-ink-3')}>{o.open}</td>
                        <td className="tabular py-2 pr-4 pl-3 text-right text-ink-2">{o.total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Section>
          </div>
        )}

        <div className="panel overflow-hidden">
          <FilterBar
            search
            placeholder="Search requirement, code, officer"
            values={search}
            filters={[
              { key: 'status', label: 'Status', options: optionsOf(COMPLIANCE_STATUS) },
              { key: 'priority', label: 'Priority', options: optionsOf(PRIORITY) },
              // Options come from the whole register, so choosing one never hides the others.
              { key: 'category', label: 'Category', options: (data?.categories ?? []).map((c) => ({ value: c, label: c })) },
            ]}
          />
          <DataTable
            caption="Compliance register"
            columns={columns}
            rows={filtered}
            loading={register.isPending}
            empty={<EmptyState title={filtering ? 'No compliance records match these filters.' : 'No compliance records in this scope.'} />}
          />
        </div>
      </div>
    </>
  );
}
