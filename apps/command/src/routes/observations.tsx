import { useEffect } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as q from '@/data/queries';
import type { ObservationRow } from '@/data/core';
import type { ObservationSearch } from '@/lib/search';
import { fmtDate, fmtNumber, titleCase } from '@/lib/format';
import { CA_STATUS, OBSERVATION_STATUS, RISK, meta, optionsOf } from '@/lib/status';
import { PageHeader, Tag } from '@/components/ui/primitives';
import { DataTable, FilterBar, Pagination, RowLink, type Column } from '@/components/ui/table';

const columns: Column<ObservationRow>[] = [
  {
    key: 'title',
    header: 'Finding',
    cell: (r) => (
      <RowLink to="/observations/$id" params={{ id: r.id }} sub={[titleCase(r.category), r.evidenceCount ? `${r.evidenceCount} evidence` : null].filter(Boolean).join(' · ')}>
        {r.title}
      </RowLink>
    ),
  },
  { key: 'risk', header: 'Risk', cell: (r) => (r.risk ? <Tag tone={meta(RISK, r.risk).tone}>{meta(RISK, r.risk).label}</Tag> : <span className="text-ink-3">Unrated</span>) },
  { key: 'status', header: 'Status', hideBelow: 'sm', cell: (r) => <Tag tone={meta(OBSERVATION_STATUS, r.status).tone}>{meta(OBSERVATION_STATUS, r.status).label}</Tag> },
  {
    key: 'action',
    header: 'Corrective action',
    hideBelow: 'md',
    cell: (r) =>
      r.action ? (
        <Link to="/corrective-actions/$id" params={{ id: r.action.id }} className="hover:underline">
          <Tag tone={meta(CA_STATUS, r.action.status).tone}>{meta(CA_STATUS, r.action.status).label}</Tag>
        </Link>
      ) : (
        <span className="text-ink-3">None</span>
      ),
  },
  {
    key: 'inspection',
    header: 'Source',
    hideBelow: 'xl',
    cell: (r) =>
      r.inspection ? (
        <Link to="/inspections/$id" params={{ id: r.inspection.id }} className="block max-w-[28ch] truncate text-ink-2 hover:underline">
          {r.inspection.title}
        </Link>
      ) : (
        <span className="text-ink-3">Quick report</span>
      ),
  },
  { key: 'mine', header: 'Mine', hideBelow: 'lg', cell: (r) => <span className="text-ink-2">{r.mine?.name ?? '—'}</span> },
  { key: 'raised', header: 'Raised', hideBelow: 'md', cell: (r) => <span className="tabular text-ink-2">{fmtDate(r.created_at)}</span> },
];

export default function ObservationsPage() {
  const search = useSearch({ strict: false }) as ObservationSearch;
  const queryClient = useQueryClient();
  const list = useQuery(q.observations(search));
  const data = list.data;
  useEffect(() => {
    if (data && data.page < data.pageCount) void queryClient.prefetchQuery(q.observations({ ...search, page: data.page + 1 }));
  }, [data, queryClient, search]);

  return (
    <>
      <PageHeader title="Findings" meta={data ? <span className="tabular">{fmtNumber(data.total)} in scope</span> : null} />
      <div className="panel overflow-hidden">
        <FilterBar
          search
          values={search}
          filters={[
            { key: 'risk', label: 'Risk', options: optionsOf(RISK) },
            { key: 'status', label: 'Status', options: optionsOf(OBSERVATION_STATUS) },
          ]}
        />
        <DataTable
          caption="Findings"
          columns={columns}
          rows={data?.rows}
          loading={list.isPending}
          error={list.error}
          onRetry={() => void list.refetch()}
          stale={list.isPlaceholderData}
        />
        {data && data.total > 0 && <Pagination page={data.page} pageCount={data.pageCount} total={data.total} pageSize={q.PAGE_SIZE} />}
      </div>
    </>
  );
}
