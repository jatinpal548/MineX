import { useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import * as q from '@/data/queries';
import type { GrievanceRow } from '@/data/people';
import type { GrievanceSearch } from '@/lib/search';
import { fmtDate, fmtNumber } from '@/lib/format';
import { GRIEVANCE_STATUS, meta, optionsOf } from '@/lib/status';
import { MetricStrip, PageHeader, Tag } from '@/components/ui/primitives';
import { DataTable, FilterBar, RowLink, type Column } from '@/components/ui/table';

const columns: Column<GrievanceRow>[] = [
  {
    key: 'title',
    header: 'Grievance',
    cell: (r) => (
      <RowLink
        to="/grievances/$id"
        params={{ id: r.id }}
        sub={[r.mineName, `${r.ageDays} ${r.ageDays === 1 ? 'day' : 'days'} old`].filter(Boolean).join(' · ')}
      >
        {r.title}
      </RowLink>
    ),
  },
  { key: 'category', header: 'Category', hideBelow: 'md', cell: (r) => <span className="text-ink-2">{r.category ?? '—'}</span> },
  {
    key: 'raised',
    header: 'Raised by',
    hideBelow: 'sm',
    cell: (r) => <span className={r.isAnonymous ? 'text-ink-3 italic' : 'text-ink-2'}>{r.raisedBy}</span>,
  },
  {
    key: 'assignee',
    header: 'Responsible',
    hideBelow: 'lg',
    cell: (r) => (r.assignedTo ? <span className="text-ink-2">{r.assignedTo}</span> : <span className="text-ink-3">Unassigned</span>),
  },
  { key: 'submitted', header: 'Submitted', hideBelow: 'md', cell: (r) => <span className="tabular text-ink-2">{fmtDate(r.createdAt)}</span> },
  { key: 'status', header: 'Status', cell: (r) => <Tag tone={meta(GRIEVANCE_STATUS, r.status).tone}>{meta(GRIEVANCE_STATUS, r.status).label}</Tag> },
];

export default function GrievancesPage() {
  const search = useSearch({ strict: false }) as GrievanceSearch;
  const list = useQuery(q.grievances(search));
  const data = list.data;
  const filtered = Boolean(search.status || search.q);

  return (
    <>
      <PageHeader
        title="Grievances"
        meta={
          data ? (
            <span className="tabular">
              {fmtNumber(data.rows.length)}
              {data.truncated ? ' most recent' : ''} {filtered ? 'matching filters' : 'in scope'}
            </span>
          ) : null
        }
      />
      <div className="space-y-4">
        {data && (
          <MetricStrip
            items={[
              { label: 'Open', value: fmtNumber(data.open), tone: data.open > 0 ? 'high' : undefined, hint: 'Open, acknowledged or investigating' },
              { label: 'Awaiting acknowledgement', value: fmtNumber(data.counts.open), tone: data.counts.open > 0 ? 'critical' : undefined },
              { label: 'Resolved', value: fmtNumber(data.resolved) },
              {
                label: 'Average resolution',
                value: data.avgResolutionDays == null ? '—' : `${fmtNumber(data.avgResolutionDays)} d`,
                hint: 'Submitted to resolved',
              },
            ]}
          />
        )}
        <div className="panel overflow-hidden">
          <FilterBar search values={search} filters={[{ key: 'status', label: 'Status', options: optionsOf(GRIEVANCE_STATUS) }]} />
          <DataTable
            caption="Grievances"
            columns={columns}
            rows={data?.rows}
            loading={list.isPending}
            error={list.error}
            onRetry={() => void list.refetch()}
            stale={list.isPlaceholderData}
          />
        </div>
      </div>
    </>
  );
}
