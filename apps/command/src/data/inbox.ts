import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { supabase, unwrap } from '@/lib/supabase';

/* ------------------------------------------------------------------------------------------------
 * Notifications addressed to the signed-in user. Every read and write filters recipient_id to the
 * auth user explicitly as well as relying on RLS (legacy had no recipient filter at all, so a
 * system admin saw everyone's notifications as their own).
 * ---------------------------------------------------------------------------------------------- */

export const NOTIFICATION_PAGE = 50;

export interface NotificationRow {
  id: string;
  title: string;
  body: string | null;
  priority: 'info' | 'warning' | 'high' | 'critical';
  status: 'unread' | 'read' | 'archived';
  category: string | null;
  action_url: string | null;
  read_at: string | null;
  created_at: string;
}

export interface NotificationCursor {
  createdAt: string;
  id: string;
}

export interface NotificationPage {
  rows: NotificationRow[];
  next: NotificationCursor | null;
}

async function currentUserId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw Object.assign(new Error('You are signed out.'), { code: 'PGRST301' });
  return id;
}

async function fetchPage(cursor: NotificationCursor | null): Promise<NotificationPage> {
  const userId = await currentUserId();
  let q = supabase
    .from('notifications')
    .select('id, title, body, priority, status, category, action_url, read_at, created_at')
    .eq('recipient_id', userId)
    .neq('status', 'archived')
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .limit(NOTIFICATION_PAGE);
  // Keyset paging: stable while new notifications arrive at the top.
  if (cursor) q = q.or(`created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`);
  const rows = (unwrap(await q) ?? []) as NotificationRow[];
  const last = rows.at(-1);
  return { rows, next: rows.length === NOTIFICATION_PAGE && last ? { createdAt: last.created_at, id: last.id } : null };
}

/** First page (used by the route loader). */
export const notifications = () =>
  queryOptions({
    queryKey: ['notifications', 'list'],
    queryFn: () => fetchPage(null),
  });

/** The full feed with "load more"; seeded from the first page so navigation stays instant. */
export const notificationFeed = (firstPage?: NotificationPage) =>
  infiniteQueryOptions({
    queryKey: ['notifications', 'feed'],
    queryFn: ({ pageParam }) => fetchPage(pageParam),
    initialPageParam: null as NotificationCursor | null,
    getNextPageParam: (last) => last.next,
    initialData: firstPage ? { pages: [firstPage], pageParams: [null] } : undefined,
  });

/** Mark specific notifications read. Only the caller's own unread rows change. */
export async function markRead(ids: string[]): Promise<number> {
  if (ids.length === 0) return 0;
  const userId = await currentUserId();
  const data = unwrap(
    await supabase
      .from('notifications')
      .update({ status: 'read', read_at: new Date().toISOString() })
      .in('id', ids)
      .eq('recipient_id', userId)
      .eq('status', 'unread')
      .select('id'),
  ) as { id: string }[] | null;
  return data?.length ?? 0;
}

/** Mark every unread notification for this user read. */
export async function markAllRead(userId: string): Promise<number> {
  const sessionUser = await currentUserId();
  if (sessionUser !== userId) throw new Error('You can only change your own notifications.');
  const data = unwrap(
    await supabase
      .from('notifications')
      .update({ status: 'read', read_at: new Date().toISOString() })
      .eq('recipient_id', userId)
      .eq('status', 'unread')
      .select('id'),
  ) as { id: string }[] | null;
  return data?.length ?? 0;
}

/**
 * An action link is followed only if it is a same-origin relative path. Anything else
 * (javascript:, data:, protocol-relative //host, absolute URLs) is dropped.
 */
export function safeActionPath(url: string | null | undefined): string | null {
  if (!url || !url.startsWith('/') || url.startsWith('//') || url.startsWith('/\\')) return null;
  try {
    const parsed = new URL(url, window.location.origin);
    if (parsed.origin !== window.location.origin) return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}
