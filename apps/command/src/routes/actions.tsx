import { useEffect } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as q from '@/data/queries';
import type { ActionRow } from '@/data/core';
import type { ActionSearch } from '@/lib/search';
import { fmtNumber, fmtRelative, fmtShortDate, todayIST } from '@/lib/format';
import { CA_PENDING, CA_STATUS, PRIORITY, meta, optionsOf } from '@/lib/status';
import { PageHeader, Tag } from '@/components/ui/primitives';
import { DataTable, FilterBar, Pagination, RowLink, type Column } from '@/components/ui/table';

function columns(today: string): Column<ActionRow>[] {
  return [
    {
      key: 'title',
      header: 'Corrective action',
      cell: (r) => (
        <RowLink to="/corrective-actions/$id" params={{ id: r.id }} sub={r.mine?.name}>
          {r.title}
        </RowLink>
      ),
    },
    { key: 'priority', header: 'Priority', hideBelow: 'sm', cell: (r) => <Tag tone={meta(PRIORITY, r.priority).tone}>{meta(PRIORITY, r.priority).label}</Tag> },
    { key: 'status', header: 'Status', cell: (r) => <Tag tone={meta(CA_STATUS, r.status).tone}>{meta(CA_STATUS, r.status).label}</Tag> },
    { key: 'assignee', header: 'Owner', hideBelow: 'md', cell: (r) => (r.assignee?.full_name ? <span>{r.assignee.full_name}</span> : <span className="text-high">Unassigned</span>) },
    {
      key: 'due',
      header: 'Due',
      hideBelow: 'sm',
      cell: (r) => {
        const overdue = !!r.due_date && r.due_date < today && CA_PENDING.includes(r.status);
        return <span className={overdue ? 'tabular font-medium text-critical' : 'tabular text-ink-2'}>{fmtShortDate(r.due_date)}{overdue ? ' · overdue' : ''}</span>;
      },
    },
    {
      key: 'finding',
      header: 'Finding',
      hideBelow: 'xl',
      cell: (r) =>
        r.observation ? (
          <Link to="/observations/$id" params={{ id: r.observation.id }} className="block max-w-[30ch] truncate text-ink-2 hover:underline">
            {r.observation.title}
          </Link>
        ) : (
          <span className="text-ink-3">—</span>
        ),
    },
    { key: 'updated', header: 'Updated', hideBelow: 'lg', cell: (r) => <span className="tabular text-ink-2">{fmtRelative(r.updated_at)}</span> },
  ];
}

export default function ActionsPage() {
  const search = useSearch({ strict: false }) as ActionSearch;
  const queryClient = useQueryClient();
  const list = useQuery(q.actions(search));
  const data = list.data;
  useEffect(() => {
    if (data && data.page < data.pageCount) void queryClient.prefetchQuery(q.actions({ ...search, page: data.page + 1 }));
  }, [data, queryClient, search]);

  return (
    <>
      <PageHeader title="Corrective actions" meta={data ? <span className="tabular">{fmtNumber(data.total)} in scope</span> : null} />
      <div className="panel overflow-hidden">
        <FilterBar
          search
          values={search}
          filters={[
            { key: 'status', label: 'Status', options: optionsOf(CA_STATUS) },
            { key: 'priority', label: 'Priority', options: optionsOf(PRIORITY) },
            {
              key: 'due',
              label: 'Due',
              options: [
                { value: 'overdue', label: 'Overdue' },
                { value: 'upcoming', label: 'Today or later' },
                { value: 'none', label: 'No due date' },
              ],
            },
          ]}
        />
        <DataTable
          caption="Corrective actions"
          columns={columns(todayIST())}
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
