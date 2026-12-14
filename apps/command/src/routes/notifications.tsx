import { useRouter } from '@tanstack/react-router';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as q from '@/data/queries';
import { markAllRead, markRead, notificationFeed, safeActionPath, type NotificationRow } from '@/data/inbox';
import { useMe } from '@/lib/auth';
import { fmtDateTime, fmtNumber, fmtRelative, titleCase } from '@/lib/format';
import { Button, EmptyState, ErrorState, PageHeader, Skeleton, Tag, cx, type Tone } from '@/components/ui/primitives';
import { toast } from '@/components/ui/toast';

const PRIORITY_TONE: Record<NotificationRow['priority'], Tone> = {
  info: 'info',
  warning: 'medium',
  high: 'high',
  critical: 'critical',
};

function Item({ n, onRead, onOpen, busy }: { n: NotificationRow; onRead: () => void; onOpen: (path: string) => void; busy: boolean }) {
  const unread = n.status === 'unread';
  const path = safeActionPath(n.action_url);
  return (
    <li className={cx('flex items-start gap-3 px-4 py-3', unread && 'bg-sunken')}>
      <span
        className={cx('mt-1.5 size-2 shrink-0 rounded-[1px]', unread ? 'bg-signal' : 'bg-line-strong')}
        role="img"
        aria-label={unread ? 'Unread' : 'Read'}
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className={cx('text-[13px] text-ink', unread ? 'font-semibold' : 'font-medium')}>{n.title}</p>
          {n.priority !== 'info' && <Tag tone={PRIORITY_TONE[n.priority]}>{titleCase(n.priority)}</Tag>}
        </div>
        {n.body && <p className="mt-0.5 max-w-prose text-[13px] text-ink-2">{n.body}</p>}
        <p className="mt-1 text-[12px] text-ink-3">
          {n.category ? `${titleCase(n.category)} · ` : ''}
          <time dateTime={n.created_at} title={fmtDateTime(n.created_at)}>
            {fmtRelative(n.created_at)}
          </time>
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {unread && (
          <Button size="sm" variant="ghost" onClick={onRead} disabled={busy} aria-label={`Mark "${n.title}" as read`}>
            Mark read
          </Button>
        )}
        {path && (
          <Button size="sm" onClick={() => onOpen(path)} aria-label={`Open "${n.title}"`}>
            Open
          </Button>
        )}
      </div>
    </li>
  );
}

export default function NotificationsPage() {
  const me = useMe();
  const router = useRouter();
  const queryClient = useQueryClient();
  const first = useQuery(q.notifications());
  const feed = useInfiniteQuery({
    ...notificationFeed(first.data),
    initialDataUpdatedAt: first.dataUpdatedAt,
    enabled: first.isSuccess,
  });
  const unread = useQuery(q.unreadCount(me.id));

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['notifications'] });

  const readOne = useMutation({
    mutationFn: (ids: string[]) => markRead(ids),
    onSettled: refresh,
    onError: (e) => toast.error(e),
  });
  const readAll = useMutation({
    mutationFn: () => markAllRead(me.id),
    onSuccess: (count) => toast.success(count === 1 ? '1 notification marked read.' : `${fmtNumber(count)} notifications marked read.`),
    onSettled: refresh,
    onError: (e) => toast.error(e),
  });

  const open = (n: NotificationRow, path: string) => {
    if (n.status === 'unread') readOne.mutate([n.id]);
    router.history.push(path);
  };

  const error = first.error ?? feed.error;
  const rows = feed.data?.pages.flatMap((p) => p.rows) ?? first.data?.rows;
  const unreadCount = unread.data ?? 0;

  return (
    <>
      <PageHeader
        title="Notifications"
        meta={unread.data !== undefined ? <span className="tabular">{fmtNumber(unreadCount)} unread</span> : null}
        actions={
          <Button onClick={() => readAll.mutate()} loading={readAll.isPending} disabled={unreadCount === 0}>
            Mark all read
          </Button>
        }
      />
      <div className="panel overflow-hidden">
        {error ? (
          <div className="p-4">
            <ErrorState error={error} onRetry={() => void refresh()} />
          </div>
        ) : !rows ? (
          <div className="space-y-3 p-4" aria-busy="true" aria-label="Loading notifications">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <EmptyState title="No notifications.">Assignments, verification results and dispatch offers addressed to you appear here.</EmptyState>
        ) : (
          <>
            <ul className="divide-y divide-line" aria-label="Notifications">
              {rows.map((n) => (
                <Item
                  key={n.id}
                  n={n}
                  busy={readOne.isPending && readOne.variables?.includes(n.id) === true}
                  onRead={() => readOne.mutate([n.id])}
                  onOpen={(path) => open(n, path)}
                />
              ))}
            </ul>
            {feed.hasNextPage && (
              <div className="flex justify-center border-t border-line px-4 py-2.5">
                <Button size="sm" onClick={() => void feed.fetchNextPage()} loading={feed.isFetchingNextPage}>
                  Load older
                </Button>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
