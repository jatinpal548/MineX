import { useEffect } from 'react';
import { useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as q from '@/data/queries';
import type { InspectionRow } from '@/data/core';
import type { InspectionSearch } from '@/lib/search';
import { fmtDate, fmtNumber } from '@/lib/format';
import { INSPECTION_STATUS, RISK, meta, optionsOf } from '@/lib/status';
import { PageHeader, Tag } from '@/components/ui/primitives';
import { DataTable, FilterBar, Pagination, RowLink, type Column } from '@/components/ui/table';

const columns: Column<InspectionRow>[] = [
  {
    key: 'title',
    header: 'Inspection',
    cell: (r) => (
      <RowLink to="/inspections/$id" params={{ id: r.id }} sub={r.template?.name ?? r.mine?.name}>
        {r.title}
      </RowLink>
    ),
  },
  { key: 'mine', header: 'Mine', hideBelow: 'lg', cell: (r) => <span className="text-ink-2">{r.mine?.name ?? '—'}</span> },
  { key: 'inspector', header: 'Inspector', hideBelow: 'md', cell: (r) => <span className="text-ink-2">{r.inspector?.full_name ?? '—'}</span> },
  { key: 'status', header: 'Status', cell: (r) => <Tag tone={meta(INSPECTION_STATUS, r.status).tone}>{meta(INSPECTION_STATUS, r.status).label}</Tag> },
  {
    key: 'risk',
    header: 'Overall risk',
    hideBelow: 'sm',
    cell: (r) => (r.overall_risk ? <Tag tone={meta(RISK, r.overall_risk).tone}>{meta(RISK, r.overall_risk).label}</Tag> : <span className="text-ink-3">—</span>),
  },
  { key: 'findings', header: 'Findings', align: 'right', hideBelow: 'sm', cell: (r) => fmtNumber(r.findings) },
  { key: 'submitted', header: 'Submitted', hideBelow: 'md', cell: (r) => <span className="tabular text-ink-2">{fmtDate(r.submitted_at)}</span> },
];

export default function InspectionsPage() {
  const search = useSearch({ strict: false }) as InspectionSearch;
  const queryClient = useQueryClient();
  const list = useQuery(q.inspections(search));

  // Prefetch the next page so paging is instant.
  const data = list.data;
  useEffect(() => {
    if (data && data.page < data.pageCount) void queryClient.prefetchQuery(q.inspections({ ...search, page: data.page + 1 }));
  }, [data, queryClient, search]);

  return (
    <>
      <PageHeader
        title="Inspections"
        meta={data ? <span className="tabular">{fmtNumber(data.total)} in scope{search.status || search.risk || search.q ? ' matching filters' : ''}</span> : null}
      />
      <div className="panel overflow-hidden">
        <FilterBar
          search
          values={search}
          filters={[
            { key: 'status', label: 'Status', options: optionsOf(INSPECTION_STATUS) },
            { key: 'risk', label: 'Risk', options: optionsOf(RISK) },
          ]}
        />
        <DataTable
          caption="Inspections"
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
