import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import * as q from '@/data/queries';
import type { DispatchBoardRow } from '@/data/governance';
import { fmtDateTime, fmtNumber } from '@/lib/format';
import { DISPATCH_STATUS, meta } from '@/lib/status';
import { PageHeader, Tag } from '@/components/ui/primitives';
import { DataTable, type Column } from '@/components/ui/table';

const columns: Column<DispatchBoardRow>[] = [
  {
    key: 'title',
    header: 'Corrective action',
    cell: (r) => (
      <Link to="/corrective-actions/$id" params={{ id: r.id }} hash="dispatch" className="block max-w-[46ch] truncate py-1.5 font-medium hover:underline">
        {r.title}
      </Link>
    ),
  },
  { key: 'mine', header: 'Mine', hideBelow: 'md', cell: (r) => <span className="text-ink-2">{r.mine}</span> },
  { key: 'status', header: 'Dispatch', cell: (r) => <Tag tone={meta(DISPATCH_STATUS, r.status).tone}>{meta(DISPATCH_STATUS, r.status).label}</Tag> },
  { key: 'recipients', header: 'Offered to', align: 'right', hideBelow: 'sm', cell: (r) => fmtNumber(r.recipients) },
  { key: 'accepted', header: 'Accepted by', hideBelow: 'md', cell: (r) => r.accepted_by ?? <span className="text-ink-3">—</span> },
  { key: 'expires', header: 'Offer expires', hideBelow: 'lg', cell: (r) => <span className="tabular text-ink-2">{fmtDateTime(r.expires_at)}</span> },
];

export default function DispatchPage() {
  const list = useQuery(q.dispatchQueue());
  const open = list.data?.filter((r) => r.status === 'pending').length ?? 0;
  return (
    <>
      <PageHeader title="Work dispatch" meta={list.data ? <span>{fmtNumber(list.data.length)} actions · {fmtNumber(open)} offers open</span> : null} />
      <div className="panel overflow-hidden">
        <DataTable caption="Dispatch queue" columns={columns} rows={list.data} loading={list.isPending} error={list.error} onRetry={() => void list.refetch()} />
      </div>
    </>
  );
}
