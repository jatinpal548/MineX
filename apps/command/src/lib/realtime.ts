import { useEffect, useState } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from './supabase';

/**
 * One multiplexed realtime channel for the whole app.
 *
 * Legacy behaviour: any change on 7 unfiltered tables triggered `router.refresh()`, which re-ran every
 * server query of the open route (about 12 on the dashboard) for every connected user.
 *
 * v2: each table maps to the query-key roots it can affect. Only those keys are invalidated; mounted
 * queries refetch (usually one small request), unmounted ones are just marked stale.
 */
const TABLE_KEYS: Record<string, string[][]> = {
  inspections: [['inspections'], ['dashboard'], ['reports']],
  inspection_items: [['inspections']],
  observations: [['observations'], ['inspections'], ['dashboard'], ['risk-map'], ['reports']],
  corrective_actions: [['corrective-actions'], ['observations'], ['dashboard'], ['dispatch'], ['reports']],
  evidence: [['evidence']],
  grievances: [['grievances']],
  compliance_records: [['compliance'], ['dashboard']],
  audit_logs: [['timeline']],
  dispatch_rounds: [['dispatch']],
  work_proof_attempts: [['work-proof']],
  attendance: [['attendance']],
  equipment: [['operations']],
  maintenance_records: [['operations']],
  environmental_readings: [['operations'], ['dashboard']],
};

export type RealtimeState = 'connecting' | 'live' | 'offline';

let listeners = new Set<(s: RealtimeState) => void>();
let current: RealtimeState = 'connecting';
function setState(s: RealtimeState) {
  current = s;
  listeners.forEach((l) => l(s));
}

export function useRealtimeState(): RealtimeState {
  const [s, set] = useState(current);
  useEffect(() => {
    listeners.add(set);
    return () => {
      listeners.delete(set);
    };
  }, []);
  return s;
}

export function startRealtime(queryClient: QueryClient, userId: string, accessToken: string): () => void {
  const pending = new Map<string, string[]>();
  let timer: ReturnType<typeof setTimeout> | undefined;

  const flush = () => {
    timer = undefined;
    for (const key of pending.values()) {
      void queryClient.invalidateQueries({ queryKey: key, refetchType: 'active' });
    }
    pending.clear();
  };
  const schedule = (keys: string[][]) => {
    for (const k of keys) pending.set(k.join('/'), k);
    // Coalesce bursts (e.g. a mobile sync replaying 20 rows) into one refetch per key.
    timer ??= setTimeout(flush, 250);
  };

  void supabase.realtime.setAuth(accessToken);
  let channel: RealtimeChannel = supabase.channel(`command:${userId}`);
  for (const table of Object.keys(TABLE_KEYS)) {
    channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => schedule(TABLE_KEYS[table]!));
  }
  channel = channel.on(
    'postgres_changes',
    { event: '*', schema: 'public', table: 'notifications', filter: `recipient_id=eq.${userId}` },
    () => schedule([['notifications']]),
  );

  let wasLive = false;
  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      // After a reconnect, anything may have changed while we were away.
      if (wasLive) void queryClient.invalidateQueries({ refetchType: 'active' });
      wasLive = true;
      setState('live');
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      setState('offline');
    }
  });

  return () => {
    if (timer) clearTimeout(timer);
    void supabase.removeChannel(channel);
    setState('connecting');
  };
}

/** Reset module state between test runs. */
export function __resetRealtimeListeners() {
  listeners = new Set();
}
