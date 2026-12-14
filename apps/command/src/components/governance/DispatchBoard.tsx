import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { dispatchBoard, reofferAction, saveDispatchRoster, saveDispatchRules, type DispatchShift } from '@/data/governance';
import { fmtDateTime, todayIST } from '@/lib/format';
import { DISPATCH_STATUS, meta } from '@/lib/status';
import { Button, EmptyState, Field, Section, Tag } from '@/components/ui/primitives';
import { toast } from '@/components/ui/toast';

/** Work dispatch for one action: offer rules, roster and offer rounds (legacy DispatchActionBoard). */
export function DispatchBoard({ actionId }: { actionId: string }) {
  const queryClient = useQueryClient();
  const board = useQuery(dispatchBoard(actionId));
  const d = board.data;
  const [skill, setSkill] = useState<string | null>(null);
  const [shift, setShift] = useState<DispatchShift | null>(null);
  const [timeout, setTimeoutMin] = useState<number | null>(null);
  const [due, setDue] = useState(todayIST(7));

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: ['dispatch'] });
    void queryClient.invalidateQueries({ queryKey: ['corrective-actions', 'detail', actionId] });
  };
  const rules = useMutation({
    mutationFn: () => saveDispatchRules(actionId, skill ?? d!.skill, shift ?? d!.shift, timeout ?? d!.timeoutMinutes),
    onSuccess: () => toast.success('Offer rules saved.'),
    onError: (e) => toast.error(e),
    onSettled: invalidate,
  });
  const roster = useMutation({
    mutationFn: (r: { id: string; skills: string; shift: DispatchShift }) => saveDispatchRoster(actionId, r.id, r.skills, r.shift),
    onSuccess: () => toast.success('Roster updated.'),
    onError: (e) => toast.error(e),
    onSettled: invalidate,
  });
  const offer = useMutation({
    mutationFn: () => reofferAction(actionId, due),
    onSuccess: (r) => (r === 'no_available_workers' ? toast.error('No available workers match these rules right now.') : toast.success('Offer sent to available workers.')),
    onError: (e) => toast.error(e),
    onSettled: invalidate,
  });

  if (!d) return null; // board is only returned to people who can manage dispatch for this mine
  const pending = d.rounds.some((r) => r.status === 'pending');

  return (
    <Section id="dispatch" title="Work dispatch" actions={pending ? <Tag tone="medium">Offer open</Tag> : null}>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            rules.mutate();
          }}
        >
          <h3 className="label-caps">Offer rules</h3>
          <div className="grid grid-cols-3 gap-2">
            <Field label="Trade" htmlFor="rule-skill">
              <input id="rule-skill" className="input" maxLength={60} value={skill ?? d.skill} onChange={(e) => setSkill(e.target.value)} placeholder="Any" />
            </Field>
            <Field label="Shift" htmlFor="rule-shift">
              <select id="rule-shift" className="input" value={shift ?? d.shift} onChange={(e) => setShift(e.target.value as DispatchShift)}>
                <option value="any">Any</option>
                <option value="day">Day</option>
                <option value="night">Night</option>
              </select>
            </Field>
            <Field label="Expires after (min)" htmlFor="rule-timeout">
              <input id="rule-timeout" type="number" min={1} max={1440} className="input" value={timeout ?? d.timeoutMinutes} onChange={(e) => setTimeoutMin(Number(e.target.value))} />
            </Field>
          </div>
          <Button type="submit" loading={rules.isPending}>
            Save rules
          </Button>
          {d.canOffer && !pending && (
            <div className="flex items-end gap-2 border-t border-line pt-3">
              <Field label="Due date for the offer" htmlFor="offer-due">
                <input id="offer-due" type="date" className="input" min={todayIST()} value={due} onChange={(e) => setDue(e.target.value)} />
              </Field>
              <Button variant="primary" onClick={() => offer.mutate()} loading={offer.isPending}>
                Offer to available workers
              </Button>
            </div>
          )}
        </form>

        <div>
          <h3 className="label-caps mb-2">Roster ({d.roster.length})</h3>
          {d.roster.length === 0 ? (
            <EmptyState title="No workers are rostered at this mine." />
          ) : (
            <ul className="divide-y divide-line rounded-sm border border-line">
              {d.roster.map((w) => (
                <RosterRow key={w.id} worker={w} onSave={(skills, s) => roster.mutate({ id: w.id, skills, shift: s })} saving={roster.isPending && roster.variables?.id === w.id} />
              ))}
            </ul>
          )}
        </div>
      </div>

      {d.rounds.length > 0 && (
        <div className="mt-4">
          <h3 className="label-caps mb-2">Offer rounds</h3>
          <ul className="space-y-2">
            {d.rounds.map((r) => (
              <li key={r.id} className="rounded-sm border border-line px-3 py-2 text-[12.5px]">
                <div className="flex flex-wrap items-center gap-2">
                  <Tag tone={meta(DISPATCH_STATUS, r.status).tone}>{meta(DISPATCH_STATUS, r.status).label}</Tag>
                  <span className="tabular text-ink-2">Opened {fmtDateTime(r.openedAt)}</span>
                  <span className="tabular text-ink-3">· expires {fmtDateTime(r.expiresAt)}</span>
                </div>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-ink-2">
                  {r.recipients.map((p) => (
                    <span key={p.id}>
                      {p.name}: <span className={p.status === 'accepted' ? 'font-medium text-low' : ''}>{meta(DISPATCH_STATUS, p.status).label}</span>
                    </span>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Section>
  );
}

function RosterRow({
  worker,
  onSave,
  saving,
}: {
  worker: { id: string; name: string; skills: string[]; shift: DispatchShift; available: boolean };
  onSave: (skills: string, shift: DispatchShift) => void;
  saving: boolean;
}) {
  const [skills, setSkills] = useState(worker.skills.join(', '));
  const [shift, setShift] = useState(worker.shift);
  const dirty = skills !== worker.skills.join(', ') || shift !== worker.shift;
  return (
    <li className="flex flex-wrap items-center gap-2 px-3 py-2 text-[12.5px]">
      <span className="min-w-28 flex-1 font-medium">
        {worker.name} {worker.available ? <Tag tone="done">Available</Tag> : <Tag>Busy</Tag>}
      </span>
      <label className="sr-only" htmlFor={`sk-${worker.id}`}>
        Trades for {worker.name}
      </label>
      <input id={`sk-${worker.id}`} className="input h-7 w-40" value={skills} onChange={(e) => setSkills(e.target.value)} placeholder="Trades, comma separated" />
      <label className="sr-only" htmlFor={`sh-${worker.id}`}>
        Shift for {worker.name}
      </label>
      <select id={`sh-${worker.id}`} className="input h-7 w-24" value={shift} onChange={(e) => setShift(e.target.value as DispatchShift)}>
        <option value="any">Any</option>
        <option value="day">Day</option>
        <option value="night">Night</option>
      </select>
      <Button size="sm" disabled={!dirty} loading={saving} onClick={() => onSave(skills, shift)}>
        Save
      </Button>
    </li>
  );
}
