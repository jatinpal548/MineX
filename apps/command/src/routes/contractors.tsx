import { useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import * as q from '@/data/queries';
import { CONTRACTOR_RISK, CONTRACT_STATE, type ContractorRow, type ContractorRisk } from '@/data/people';
import { fmtDate, fmtNumber } from '@/lib/format';
import { EmptyState, ErrorState, MetricStrip, PageHeader, Section, Tag } from '@/components/ui/primitives';
import { DataTable, RowLink, type Column } from '@/components/ui/table';
import { ProportionBar, STATUS_COLORS } from '@/components/ui/charts';

const RISK_ORDER: ContractorRisk[] = ['critical', 'high', 'watch', 'compliant'];
const RISK_COLOR: Record<ContractorRisk, string> = {
  critical: STATUS_COLORS.critical,
  high: STATUS_COLORS.high,
  watch: STATUS_COLORS.medium,
  compliant: STATUS_COLORS.low,
};

const columns: Column<ContractorRow>[] = [
  {
    key: 'name',
    header: 'Contractor',
    cell: (r) => (
      <RowLink to="/contractors/$id" params={{ id: r.id }} sub={r.scopeOfWork ?? r.registrationNo}>
        {r.name}
      </RowLink>
    ),
  },
  { key: 'mine', header: 'Mine', hideBelow: 'lg', cell: (r) => <span className="text-ink-2">{r.mineName ?? '—'}</span> },
  {
    key: 'workforce',
    header: 'Active / total',
    align: 'right',
    hideBelow: 'sm',
    cell: (r) => `${fmtNumber(r.activeWorkers)} / ${fmtNumber(r.workerCount)}`,
  },
  {
    key: 'induction',
    header: 'Induction gaps',
    align: 'right',
    hideBelow: 'md',
    cell: (r) => <span className={r.inductionGaps > 0 ? 'font-medium text-critical' : 'text-ink-3'}>{fmtNumber(r.inductionGaps)}</span>,
  },
  {
    key: 'medical',
    header: 'Medical issues',
    align: 'right',
    hideBelow: 'md',
    cell: (r) => <span className={r.medicalIssues > 0 ? 'font-medium text-high' : 'text-ink-3'}>{fmtNumber(r.medicalIssues)}</span>,
  },
  {
    key: 'contract',
    header: 'Contract',
    hideBelow: 'sm',
    cell: (r) => (
      <div className="flex items-center gap-2">
        <Tag tone={CONTRACT_STATE[r.contractState].tone}>{CONTRACT_STATE[r.contractState].label}</Tag>
        {r.contractEnd && <span className="tabular text-[12px] text-ink-3">to {fmtDate(r.contractEnd)}</span>}
      </div>
    ),
  },
  {
    key: 'risk',
    header: 'Compliance risk',
    cell: (r) => (
      <div className="flex items-center gap-2">
        <Tag tone={CONTRACTOR_RISK[r.risk].tone}>{CONTRACTOR_RISK[r.risk].label}</Tag>
        {!r.isActive && <span className="text-[12px] text-ink-3">Inactive</span>}
      </div>
    ),
  },
];

export default function ContractorsPage() {
  const { mine } = useSearch({ strict: false }) as { mine?: string };
  const query = useQuery(q.contractors(mine));
  const data = query.data;

  // Worst first, so the register reads as a worklist.
  const rows = data?.rows
    ? [...data.rows].sort((a, b) => RISK_ORDER.indexOf(a.risk) - RISK_ORDER.indexOf(b.risk) || a.name.localeCompare(b.name))
    : undefined;

  return (
    <>
      <PageHeader title="Contractors" meta={data ? <span className="tabular">{fmtNumber(data.kpis.total)} registered</span> : null} />
      {query.error && !data ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <div className="space-y-4">
          {data && (
            <MetricStrip
              items={[
                { label: 'Contractors', value: fmtNumber(data.kpis.total), hint: `${fmtNumber(data.kpis.active)} active` },
                { label: 'Contract workforce', value: fmtNumber(data.kpis.totalWorkers) },
                { label: 'High or critical risk', value: fmtNumber(data.kpis.atRisk), tone: data.kpis.atRisk > 0 ? 'critical' : undefined },
                { label: 'Induction gaps', value: fmtNumber(data.kpis.inductionGaps), tone: data.kpis.inductionGaps > 0 ? 'critical' : undefined, hint: 'Active workers not inducted' },
                { label: 'Medical expired or expiring', value: fmtNumber(data.kpis.medicalIssues), tone: data.kpis.medicalIssues > 0 ? 'high' : undefined, hint: 'Within 30 days' },
              ]}
            />
          )}
          {data && data.rows.length > 0 && (
            <Section title="Contractors by compliance risk">
              <ProportionBar
                label="Contractors by compliance risk"
                segments={RISK_ORDER.map((r) => ({
                  key: r,
                  label: CONTRACTOR_RISK[r].label,
                  value: data.rows.filter((c) => c.risk === r).length,
                  color: RISK_COLOR[r],
                }))}
              />
            </Section>
          )}
          <Section title="Register" bodyClassName="">
            <DataTable
              caption="Contractor register"
              columns={columns}
              rows={rows}
              loading={query.isPending}
              error={query.error}
              onRetry={() => void query.refetch()}
              empty={<EmptyState title="No contractors registered in scope." />}
            />
          </Section>
          <p className="text-[12px] text-ink-3">
            Risk: inactive contractors are Watch; any expired medical, uninducted active worker or expired contract is Critical; a contract or
            medical expiring within 30 days is High.
          </p>
        </div>
      )}
    </>
  );
}
