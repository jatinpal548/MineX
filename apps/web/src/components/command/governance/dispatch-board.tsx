'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/panel';
import { Badge } from '@/components/ui/badge';
import { TableShell, Th, Tr, Td } from '@/components/ui/data-table';
import { getRealtimeClient } from '@/lib/realtime/client';
import { dispatchStatus, type DispatchBoardRow, type DispatchDetail } from '@/lib/data/dispatch';
import { formatDateTime } from '@/lib/format';

function useDispatchUpdates(refresh: () => Promise<void>, actionId?: string) {
  useEffect(() => {
    const update = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    const timer = window.setInterval(update, 15_000);
    const client = getRealtimeClient();
    const channel = client.channel(`work-dispatch-${actionId ?? 'queue'}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'dispatch_rounds',
        ...(actionId ? { filter: `action_id=eq.${actionId}` } : {}),
      }, update)
      .subscribe();
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
      void client.removeChannel(channel);
    };
  }, [actionId, refresh]);
}

function DispatchStatus({ status }: { status: string }) {
  return (
    <Badge tone={status === 'accepted' ? 'safe' : status === 'expired' || status === 'declined' ? 'warning' : 'neutral'}>
      {dispatchStatus[status] ?? status}
    </Badge>
  );
}

export function DispatchQueue({ initial }: { initial: DispatchBoardRow[] }) {
  const [rows, setRows] = useState(initial);
  const [stale, setStale] = useState(false);
  const refresh = useCallback(async () => {
    const { data, error } = await getRealtimeClient().rpc('list_dispatch_board');
    setStale(!!error);
    if (data) setRows(data as DispatchBoardRow[]);
  }, []);
  useDispatchUpdates(refresh);

  return (
    <>
      {stale ? <p role="status" className="text-sm text-secondary">Live updates are temporarily unavailable.</p> : null}
      {rows.length ? (
        <TableShell>
          <thead><tr><Th>Corrective action</Th><Th>Mine</Th><Th>Dispatch status</Th><Th>Recipients</Th><Th>Accepted by</Th><Th>Offer expires</Th></tr></thead>
          <tbody>
          {rows.map((row) => (
            <Tr key={row.id}>
              <Td><Link href={`/corrective-actions/${row.id}#dispatch`} className="font-medium underline-offset-2 hover:underline">{row.title}</Link></Td>
              <Td>{row.mine}</Td>
              <Td><DispatchStatus status={row.status} /></Td>
              <Td>{row.recipients}</Td>
              <Td>{row.accepted_by ?? '—'}</Td>
              <Td>{formatDateTime(row.expires_at)}</Td>
            </Tr>
          ))}
          </tbody>
        </TableShell>
      ) : <p className="text-sm text-secondary">No unassigned work or recent dispatch rounds.</p>}
    </>
  );
}

const input = 'w-full rounded-md border border-border bg-surface px-3 py-2 text-sm text-primary';

function ShiftOptions() {
  return (
    <>
      <option value="any">Any shift</option>
      <option value="day">Day, 06:00–18:00 IST</option>
      <option value="night">Night, 18:00–06:00 IST</option>
    </>
  );
}

export function DispatchActionBoard({
  actionId, dueDate, canEdit, initial,
}: {
  actionId: string;
  dueDate: string | null;
  canEdit: boolean;
  initial: DispatchDetail;
}) {
  const [detail, setDetail] = useState(initial);
  const [worker, setWorker] = useState(initial.roster[0]?.id ?? '');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const [stale, setStale] = useState(false);
  const refresh = useCallback(async () => {
    const { data, error } = await getRealtimeClient().rpc('get_dispatch_board', { p_action: actionId });
    setStale(!!error);
    if (data) setDetail(data as DispatchDetail);
  }, [actionId]);
  useDispatchUpdates(refresh, actionId);

  async function submit(event: FormEvent<HTMLFormElement>, kind: 'rules' | 'roster' | 'offer') {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const client = getRealtimeClient();
    setPending(true);
    setMessage('');
    try {
      const result = kind === 'rules'
        ? await client.rpc('save_dispatch_rules', {
          p_action: actionId, p_skill: form.get('skill'), p_shift: form.get('shift'), p_timeout: Number(form.get('timeout')),
        })
        : kind === 'roster'
          ? await client.rpc('save_dispatch_roster', {
            p_action: actionId, p_worker: worker, p_skills: form.get('skills'), p_shift: form.get('shift'),
          })
          : await client.rpc('reoffer_corrective_action', { p_action: actionId, p_due: form.get('due') });
      if (result.error) {
        setMessage('Could not update dispatch. Please try again.');
      } else if (result.data === 'no_available_workers') {
        setMessage('No available workers match this mine, skill and shift.');
      } else if (result.data === 'offered') {
        setMessage('Offer sent to matching workers.');
      } else if (result.data === true) {
        setMessage(kind === 'rules' ? 'Dispatch rules saved.' : 'Worker roster updated.');
      } else {
        setMessage('This change is unavailable while the action or offer is in its current state.');
      }
      await refresh();
    } catch {
      setMessage('Could not update dispatch. Please try again.');
    } finally {
      setPending(false);
    }
  }

  const active = detail.rounds[0]?.status === 'pending';
  const rosterEntry = detail.roster.find((person) => person.id === worker);

  return (
    <div id="dispatch" className="scroll-mt-20">
      <Panel title="Work dispatch">
        <div className="space-y-5">
          {stale ? <p role="status" className="text-sm text-secondary">Live updates are temporarily unavailable.</p> : null}
          {detail.rounds.map((round) => (
            <section key={round.id} className="space-y-2 rounded-lg border border-border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-medium">Sent {formatDateTime(round.openedAt)}</p>
                <DispatchStatus status={round.status} />
              </div>
              <p className="text-xs text-secondary">
                {round.closedAt ? `Ended ${formatDateTime(round.closedAt)}` : `Expires ${formatDateTime(round.expiresAt)}`}
              </p>
              <ul className="divide-y divide-border">
                {round.recipients.map((person) => (
                  <li key={person.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <span>{person.name}{person.respondedAt ? <small className="ml-2 text-secondary">{formatDateTime(person.respondedAt)}</small> : null}</span>
                    <DispatchStatus status={person.status} />
                  </li>
                ))}
              </ul>
            </section>
          ))}
          {!detail.rounds.length ? <p className="text-sm text-secondary">No work offers have been sent.</p> : null}
          {canEdit ? (
            <details className="rounded-lg border border-border p-3">
              <summary className="cursor-pointer text-sm font-medium">Matching rules and worker roster</summary>
              <form className="mt-3 grid gap-3 sm:grid-cols-3" onSubmit={(event) => void submit(event, 'rules')}>
                <label className="space-y-1 text-sm">Required skill
                  <input name="skill" maxLength={60} placeholder="Any skill" defaultValue={detail.skill} className={input} />
                </label>
                <label className="space-y-1 text-sm">Required shift
                  <select name="shift" defaultValue={detail.shift} className={input}><ShiftOptions /></select>
                </label>
                <label className="space-y-1 text-sm">Offer timeout (minutes)
                  <input name="timeout" type="number" min={1} max={1440} required defaultValue={detail.timeoutMinutes} className={input} />
                </label>
                <div className="sm:col-span-3"><Button size="sm" disabled={pending || active}>Save rules</Button></div>
              </form>
              {rosterEntry ? (
                <form className="mt-4 grid gap-3 border-t border-border pt-4 sm:grid-cols-3" onSubmit={(event) => void submit(event, 'roster')}>
                  <label className="space-y-1 text-sm">Worker
                    <select value={worker} onChange={(event) => setWorker(event.target.value)} className={input}>
                      {detail.roster.map((person) => (
                        <option key={person.id} value={person.id}>{person.name}{person.available ? ' · available' : ''}</option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1 text-sm">Skills (comma separated)
                    <input key={worker} name="skills" maxLength={600} defaultValue={rosterEntry.skills.join(', ')} className={input} />
                  </label>
                  <label className="space-y-1 text-sm">Worker shift
                    <select key={worker} name="shift" defaultValue={rosterEntry.shift} className={input}><ShiftOptions /></select>
                  </label>
                  <div className="sm:col-span-3"><Button size="sm" variant="secondary" disabled={pending}>Save worker roster</Button></div>
                </form>
              ) : null}
            </details>
          ) : null}
          {detail.canOffer && !active ? (
            <form className="flex flex-wrap items-end gap-3" onSubmit={(event) => void submit(event, 'offer')}>
              <label className="space-y-1 text-sm">Due date
                <input type="date" className={input} name="due" required defaultValue={dueDate ?? ''} />
              </label>
              <Button disabled={pending}>{detail.rounds.length ? 'Re-offer to available workers' : 'Offer to available workers'}</Button>
            </form>
          ) : null}
          {message ? <p role="status" className="text-sm text-secondary">{message}</p> : null}
        </div>
      </Panel>
    </div>
  );
}
