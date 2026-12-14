import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import * as q from '@/data/queries';
import { CONTRACTOR_RISK, CONTRACT_STATE, MEDICAL_STATE, type ContractorWorkerRow } from '@/data/people';
import { fmtDate, fmtNumber } from '@/lib/format';
import { EmptyState, ErrorState, KeyValue, MetricStrip, PageHeader, Section, Skeleton, Tag } from '@/components/ui/primitives';
import { DataTable, type Column } from '@/components/ui/table';

const columns: Column<ContractorWorkerRow>[] = [
  {
    key: 'name',
    header: 'Worker',
    cell: (w) => (
      <div className="min-w-0 py-1.5">
        <div className="truncate font-medium text-ink">{w.fullName || '—'}</div>
        {w.designation && <div className="mt-0.5 truncate text-[12px] text-ink-3">{w.designation}</div>}
      </div>
    ),
  },
  {
    key: 'induction',
    header: 'Induction',
    cell: (w) =>
      w.inductionDone ? (
        <span className="tabular text-ink-2">{w.inductionDate ? fmtDate(w.inductionDate) : 'Done'}</span>
      ) : (
        <Tag tone={w.isActive ? 'critical' : 'neutral'}>Not inducted</Tag>
      ),
  },
  {
    key: 'medical',
    header: 'Medical valid until',
    cell: (w) => (
      <div className="flex items-center gap-2">
        <Tag tone={MEDICAL_STATE[w.medicalState].tone}>{MEDICAL_STATE[w.medicalState].label}</Tag>
        {w.medicalValidUntil && <span className="tabular text-[12px] text-ink-3">{fmtDate(w.medicalValidUntil)}</span>}
      </div>
    ),
  },
  {
    key: 'status',
    header: 'Status',
    hideBelow: 'sm',
    cell: (w) => <span className={w.isActive ? 'text-ink' : 'text-ink-3'}>{w.isActive ? 'Active' : 'Inactive'}</span>,
  },
];

export default function ContractorDetailPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const query = useQuery(q.contractor(id));
  const c = query.data;

  if (query.error && !c) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!c) return <Skeleton className="h-40 w-full" />;

  // Workers needing action first: active and non-compliant, then the rest by name.
  const needsAction = (w: ContractorWorkerRow) => w.isActive && (!w.inductionDone || w.medicalState === 'expired' || w.medicalState === 'expiring');
  const workers = [...c.workers].sort((a, b) => Number(needsAction(b)) - Number(needsAction(a)) || a.fullName.localeCompare(b.fullName));

  return (
    <>
      <PageHeader
        kicker={
          <Link to="/contractors" className="hover:text-ink">
            Contractors
          </Link>
        }
        title={c.name}
        meta={
          <>
            <Tag tone={CONTRACTOR_RISK[c.risk].tone}>{CONTRACTOR_RISK[c.risk].label}</Tag>
            <Tag tone={CONTRACT_STATE[c.contractState].tone}>Contract: {CONTRACT_STATE[c.contractState].label}</Tag>
            {!c.isActive && <span>Inactive</span>}
            {c.mineName && <span>{c.mineName}</span>}
          </>
        }
      />
      <div className="space-y-4">
        <MetricStrip
          items={[
            { label: 'Active workers', value: fmtNumber(c.activeWorkers), hint: `${fmtNumber(c.workerCount)} on record` },
            { label: 'Induction gaps', value: fmtNumber(c.inductionGaps), tone: c.inductionGaps > 0 ? 'critical' : undefined },
            { label: 'Medical expired', value: fmtNumber(c.medicalExpired), tone: c.medicalExpired > 0 ? 'critical' : undefined },
            { label: 'Medical expiring', value: fmtNumber(c.medicalExpiring), tone: c.medicalExpiring > 0 ? 'high' : undefined, hint: 'Within 30 days' },
          ]}
        />
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
          <Section title="Workforce" bodyClassName="">
            <DataTable
              caption="Contract workforce"
              columns={columns}
              rows={workers}
              empty={<EmptyState title="No workers registered under this contractor." />}
            />
          </Section>
          <div className="space-y-4">
            <Section title="Contract">
              <KeyValue
                items={[
                  { label: 'Registration no.', value: c.registrationNo },
                  { label: 'Scope of work', value: c.scopeOfWork ?? '—' },
                  { label: 'Start', value: <span className="tabular">{fmtDate(c.contractStart)}</span> },
                  { label: 'End', value: <span className="tabular">{fmtDate(c.contractEnd)}</span> },
                  { label: 'Mine', value: c.mineName ?? '—' },
                ]}
              />
            </Section>
            <Section title="Contact">
              <KeyValue
                items={[
                  { label: 'Contact person', value: c.contactPerson ?? '—' },
                  { label: 'Phone', value: c.phone ? <a className="link tabular" href={`tel:${c.phone}`}>{c.phone}</a> : '—' },
                  { label: 'Email', value: c.email ? <a className="link" href={`mailto:${c.email}`}>{c.email}</a> : '—' },
                ]}
              />
            </Section>
          </div>
        </div>
      </div>
    </>
  );
}
