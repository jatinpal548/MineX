'use client';

import { useEffect, useMemo, useState } from 'react';
import { getRealtimeClient } from './client';

/**
 * Live connection state for the realtime layer. Rendered as a small badge in the
 * Command shell header so an operator can see at a glance whether the dashboard
 * is showing fresh data or the last snapshot fetched from the server.
 */
export type RealtimeStatus =
  | 'connecting' // websocket open requested, no first event yet
  | 'live' // connected, events flowing
  | 'offline' // websocket closed (network down / server restart / expired token)
  | 'error'; // closed with an error we did not expect

export interface RealtimeState {
  status: RealtimeStatus;
  lastEventAt: string | null;
  reconnectCount: number;
  detail: string | null;
}

const INITIAL: RealtimeState = {
  status: 'connecting',
  lastEventAt: null,
  reconnectCount: 0,
  detail: null,
};

/**
 * Subscribe to a set of Postgres change events and surface a small state object
 * to the UI. The hook does NOT re-fetch data itself — it is a signal layer. A
 * page that wants live numbers wires `state` into a `router.refresh()` call
 * (or a query-key invalidation, once client-side caching lands).
 *
 * `tables` is the union of every table whose change should be considered
 * "freshness-relevant". Database row access remains governed by Supabase RLS.
 */
export function useRealtime(opts: {
  tables: readonly string[];
  mineId?: string;
  enabled?: boolean;
}): RealtimeState {
  const { tables, mineId, enabled = true } = opts;

  const [state, setState] = useState<RealtimeState>(INITIAL);

  // Stable identity so the effect does not re-subscribe on every render.
  const channelName = useMemo(
    () =>
      `command-${mineId ?? 'all'}-${tables.slice().sort().join(',')}`,
    [mineId, tables],
  );

  useEffect(() => {
    if (!enabled) {
      setState((s) => (s.status === 'offline' ? s : { ...s, status: 'offline' }));
      return;
    }

    let cancelled = false;
    const client = getRealtimeClient();
    let channel: ReturnType<typeof client.channel> | undefined;

    const applyEvent = () => {
      if (cancelled) return;
      setState((s) => ({
        status: 'live',
        lastEventAt: new Date().toISOString(),
        reconnectCount: s.reconnectCount,
        detail: null,
      }));
    };

    const onError = (detail: string) => {
      if (cancelled) return;
      setState((s) => ({
        status: 'error',
        lastEventAt: s.lastEventAt,
        reconnectCount: s.reconnectCount + 1,
        detail,
      }));
      console.warn('[realtime] channel error', channelName, detail);
    };

    const onClosed = () => {
      if (cancelled) return;
      setState((s) => ({
        status: s.status === 'error' ? 'error' : 'offline',
        lastEventAt: s.lastEventAt,
        reconnectCount: s.reconnectCount + 1,
        detail: s.detail,
      }));
    };

    async function subscribe() {
      const { data: { session }, error } = await client.auth.getSession();
      if (cancelled) return;
      if (error || !session) {
        setState({ ...INITIAL, status: 'offline', detail: 'Sign in again to connect to Realtime.' });
        return;
      }
      await client.realtime.setAuth();
      if (cancelled) return;

      channel = client.channel(channelName, { config: { postgres_changes_options: { wait: true } } });
      for (const table of tables) {
        channel.on('postgres_changes', { event: '*', schema: 'public', table }, applyEvent);
      }
      channel.on('system', {}, (event) => {
        if (event.status === 'error') onError(event.message || 'Realtime reported a subscription error.');
      });
      channel.subscribe((status, err) => {
        if (cancelled) return;
        if (status === 'SUBSCRIBED') {
          setState((s) => ({ ...s, status: 'live', detail: null }));
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          onError(err?.message ?? (status === 'TIMED_OUT' ? 'Realtime subscription timed out.' : 'Realtime subscription failed.'));
        } else if (status === 'CLOSED') {
          onClosed();
        }
      });
    }
    void subscribe().catch((error: unknown) => {
      onError(error instanceof Error ? error.message : 'Could not connect to Realtime.');
    });

    return () => {
      cancelled = true;
      if (channel) void client.removeChannel(channel).catch(() => {});
    };
  }, [channelName, enabled, tables]);

  return state;
}

/** A tiny helper for components that only need the boolean "am I live?". */
export function useIsRealtimeLive(opts: {
  tables: readonly string[];
  mineId?: string;
  enabled?: boolean;
}): boolean {
  return useRealtime(opts).status === 'live';
}
