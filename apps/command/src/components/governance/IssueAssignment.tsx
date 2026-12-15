import { useMemo, useState, type DragEvent, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GripVertical } from 'lucide-react';
import { clsx } from 'clsx';
import {
  dispatchAction,
  dispatchSkills,
  findingCandidates,
  findingRoster,
  setFindingSkill,
  setWorkerQualification,
  type DispatchShift,
  type Person,
} from '@/data/governance';
import { todayIST } from '@/lib/format';
import { meta, RISK } from '@/lib/status';
import { Button, EmptyState, Field, Tag } from '@/components/ui/primitives';
import { toast } from '@/components/ui/toast';

export interface AssignableIssue {
  id: string;
  title: string;
  risk: string | null;
  requiredSkill: string | null;
  category?: string | null;
  assigneeName: string | null;
}

const DRAG_TYPE = 'application/x-minex-issue';
const DISPATCH_ERRORS: Record<string, string> = {
  no_available_workers: 'This person is busy or unavailable, and no other qualified workers are available in this mine.',
  assignee_ineligible: 'This person is no longer eligible for this mine.',
  forbidden: 'This issue can no longer be assigned.',
};

/**
 * Assign inspection issues to qualified workers. Same workflow and RPCs as legacy:
 * choose an issue → confirm its required trade → pick (click or drag) a qualified, available worker →
 * confirm with work instructions. Workers' trades are managed in the same panel.
 */
export function IssueAssignment({ inspectionId, issues }: { inspectionId: string; issues: AssignableIssue[] }) {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState<string | null>(issues[0]?.id ?? null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Person | null>(null);
  const [due, setDue] = useState(todayIST(7));
  const [note, setNote] = useState('');
  const [trade, setTrade] = useState('');

  const skills = useQuery(dispatchSkills());
  const roster = useQuery(findingRoster(inspectionId));
  const candidates = useQuery({ ...findingCandidates(inspectionId, selected ?? ''), enabled: !!selected });
  const issue = issues.find((i) => i.id === selected) ?? null;
  const skillLabel = (code: string | null) => (code ? (skills.data?.find((s) => s.code === code)?.label ?? code) : null);
  const rosterById = useMemo(() => new Map(roster.data?.map((r) => [r.id, r]) ?? []), [roster.data]);

  const invalidate = () => {
    for (const key of [['inspections'], ['observations'], ['corrective-actions'], ['dispatch'], ['dashboard']]) void queryClient.invalidateQueries({ queryKey: key });
  };

  const tradeMutation = useMutation({
    mutationFn: () => setFindingSkill(selected!, trade),
    onSuccess: () => {
      toast.success('Required trade confirmed.');
      setTrade('');
      invalidate();
    },
    onError: (e) => toast.error(e),
  });

  const assignMutation = useMutation({
    mutationFn: (person: Person) =>
      dispatchAction({ assigneeId: person.id, dueDate: due, note, inspectionId, observationId: selected! }),
    onSuccess: (r, person) => {
      toast.success(
        r.outcome === 'offered'
          ? `${person.full_name ?? 'This person'} is busy or unavailable. Offered to ${r.count ?? 0} available ${r.count === 1 ? 'worker' : 'workers'}.`
          : `${issue?.title ?? 'Issue'} assigned to ${person.full_name ?? person.email}.`,
      );
      setConfirm(null);
      setNote('');
      setSelected(null);
    },
    onError: (e: Error & { code?: string }) => toast.error(DISPATCH_ERRORS[e.code ?? ''] ?? e.message),
    onSettled: invalidate,
  });

  const onDrop = (person: Person) => (e: DragEvent) => {
    const id = e.dataTransfer.getData(DRAG_TYPE);
    setDropTarget(null);
    if (!id) return;
    e.preventDefault();
    setSelected(id);
    setConfirm(person);
  };

  if (issues.length === 0) return <EmptyState title="Every finding from this inspection has an owner." />;

  return (
    <div>
      <div className="grid gap-px bg-line md:grid-cols-2">
        <div className="bg-surface p-4">
          <h3 className="label-caps mb-2">Unassigned issues</h3>
          <ul className="space-y-1" role="listbox" aria-label="Unassigned issues">
            {issues.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={selected === i.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(DRAG_TYPE, i.id);
                    e.dataTransfer.effectAllowed = 'move';
                    setSelected(i.id);
                  }}
                  onClick={() => {
                    setSelected(i.id);
                    setConfirm(null);
                  }}
                  className={clsx(
                    'flex w-full items-start gap-2 rounded-sm border px-2.5 py-2 text-left text-[13px]',
                    selected === i.id ? 'border-ink bg-sunken' : 'border-line hover:border-line-strong',
                  )}
                >
                  <GripVertical className="mt-0.5 size-3.5 shrink-0 cursor-grab text-ink-3" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{i.title}</span>
                    <span className="mt-1 flex items-center gap-2 text-[12px] text-ink-2">
                      {i.risk && <Tag tone={meta(RISK, i.risk).tone}>{meta(RISK, i.risk).label}</Tag>}
                      {i.category ? <span className="font-medium text-ink">{i.category}</span> : null}
                      <span>{skillLabel(i.requiredSkill) ?? 'Trade not set'}</span>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="bg-surface p-4">
          <h3 className="label-caps mb-2">Recommended workers · matching trade, available now</h3>
          {!issue ? (
            <p className="text-[13px] text-ink-2">Select an issue to see who can take it.</p>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap items-end gap-2">
                <Field label={`Required trade${issue.requiredSkill ? ` (now: ${skillLabel(issue.requiredSkill)})` : ''}`} htmlFor="trade">
                  <select id="trade" className="input w-56" value={trade} onChange={(e) => setTrade(e.target.value)}>
                    <option value="">Choose trade</option>
                    {skills.data?.map((s) => (
                      <option key={s.code} value={s.code}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <Button onClick={() => tradeMutation.mutate()} disabled={!trade} loading={tradeMutation.isPending}>
                  Confirm trade
                </Button>
              </div>
              {candidates.isPending ? (
                <p className="text-[13px] text-ink-3">Finding qualified workers…</p>
              ) : candidates.data?.length ? (
                <ul className="space-y-1">
                  {candidates.data.map((p) => {
                    const r = rosterById.get(p.id);
                    return (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => setConfirm(p)}
                          onDragOver={(e) => {
                            if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
                            e.preventDefault();
                            setDropTarget(p.id);
                          }}
                          onDragLeave={() => setDropTarget(null)}
                          onDrop={onDrop(p)}
                          aria-label={`Assign ${issue.title} to ${p.full_name ?? p.email}`}
                          className={clsx(
                            'w-full rounded-sm border border-dashed px-2.5 py-2 text-left text-[13px]',
                            dropTarget === p.id || confirm?.id === p.id ? 'border-ink bg-sunken' : 'border-line-strong hover:border-ink-3',
                          )}
                        >
                          <span className="block font-medium">{p.full_name || p.email}</span>
                          {r && (
                            <span className="block text-[12px] text-ink-2">
                              {r.skills.map((s) => skillLabel(s)).join(', ') || 'No trades'} · {r.shift} shift
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-[13px] text-ink-2">
                  {issue.requiredSkill ? 'No qualified worker is available right now. Assigning will offer the work when someone becomes available.' : 'Confirm the required trade to match workers.'}
                </p>
              )}
            </>
          )}
        </div>
      </div>

      {confirm && issue && (
        <form
          className="space-y-3 border-t border-line bg-sunken p-4"
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            assignMutation.mutate(confirm);
          }}
        >
          <p className="text-[13px]">
            Assign <span className="font-medium">{issue.title}</span> to <span className="font-medium">{confirm.full_name || confirm.email}</span>
          </p>
          <div className="grid gap-3 sm:grid-cols-[180px_1fr]">
            <Field label="Due date" htmlFor="issue-due">
              <input id="issue-due" type="date" className="input" min={todayIST()} value={due} onChange={(e) => setDue(e.target.value)} required />
            </Field>
            <Field label="Work instructions" htmlFor="issue-note" hint="Shown to the worker in MineX Field.">
              <textarea id="issue-note" rows={2} maxLength={1000} className="textarea" value={note} onChange={(e) => setNote(e.target.value)} />
            </Field>
          </div>
          <div className="flex gap-2">
            <Button type="submit" variant="primary" loading={assignMutation.isPending}>
              Confirm assignment
            </Button>
            <Button onClick={() => setConfirm(null)}>Cancel</Button>
          </div>
        </form>
      )}

      <Qualifications inspectionId={inspectionId} skills={skills.data ?? []} />
    </div>
  );
}

function Qualifications({ inspectionId, skills }: { inspectionId: string; skills: { code: string; label: string }[] }) {
  const queryClient = useQueryClient();
  const roster = useQuery(findingRoster(inspectionId));
  const [worker, setWorker] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [shift, setShift] = useState<DispatchShift>('any');
  const [validUntil, setValidUntil] = useState('');
  const current = roster.data?.find((r) => r.id === worker);

  const save = useMutation({
    mutationFn: () =>
      setWorkerQualification({
        inspectionId,
        workerId: worker,
        skills: picked,
        shift,
        validUntil: validUntil ? new Date(`${validUntil}T23:59:59+05:30`).toISOString() : null,
      }),
    onSuccess: () => {
      toast.success('Qualifications saved.');
      void queryClient.invalidateQueries({ queryKey: ['dispatch'] });
    },
    onError: (e) => toast.error(e),
  });

  return (
    <details className="border-t border-line">
      <summary className="cursor-pointer px-4 py-2.5 text-[13px] font-medium text-ink-2 hover:text-ink">Worker trades and shifts</summary>
      <form
        className="grid gap-3 px-4 pb-4 sm:grid-cols-2 lg:grid-cols-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        <Field label="Worker" htmlFor="q-worker">
          <select
            id="q-worker"
            className="input"
            value={worker}
            onChange={(e) => {
              setWorker(e.target.value);
              const r = roster.data?.find((x) => x.id === e.target.value);
              setPicked(r?.skills ?? []);
              setShift(r?.shift ?? 'any');
              setValidUntil(r?.valid_until ? r.valid_until.slice(0, 10) : '');
            }}
          >
            <option value="">Choose worker</option>
            {roster.data?.map((r) => (
              <option key={r.id} value={r.id}>
                {r.full_name}
              </option>
            ))}
          </select>
        </Field>
        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-[12.5px] font-medium">Trades</legend>
          {skills.map((s) => (
            <label key={s.code} className="flex items-center gap-2 text-[13px]">
              <input
                type="checkbox"
                checked={picked.includes(s.code)}
                onChange={(e) => setPicked((p) => (e.target.checked ? [...p, s.code] : p.filter((x) => x !== s.code)))}
              />
              {s.label}
            </label>
          ))}
        </fieldset>
        <Field label="Shift" htmlFor="q-shift">
          <select id="q-shift" className="input" value={shift} onChange={(e) => setShift(e.target.value as DispatchShift)}>
            <option value="any">Any</option>
            <option value="day">Day</option>
            <option value="night">Night</option>
          </select>
        </Field>
        <Field label="Qualified until" htmlFor="q-until" hint={current?.valid_until ? undefined : 'Leave empty for no expiry.'}>
          <input id="q-until" type="date" className="input" value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
        </Field>
        <div className="sm:col-span-2 lg:col-span-4">
          <Button type="submit" variant="primary" disabled={!worker} loading={save.isPending}>
            Save qualifications
          </Button>
        </div>
      </form>
    </details>
  );
}
