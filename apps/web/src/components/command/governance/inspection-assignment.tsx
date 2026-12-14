'use client';

import { useEffect, useRef, useState } from 'react';
import { GripVertical, UserRound } from 'lucide-react';
import { assignInspectionIssue } from '@/app/(command)/corrective-actions/[id]/actions';
import type { EligibleAssignee } from '@/lib/data/governance';
import { cn } from '@/lib/cn';
import { createClient } from '@/lib/supabase/client';

const ISSUE_TYPE = 'application/x-minex-inspection-issue';
const ERRORS: Record<string, string> = {
  no_available_workers: 'This person is busy or unavailable, and no other workers are available in this mine.',
  forbidden: 'This issue can no longer be assigned.',
  due_date_invalid: 'Choose a valid due date.',
  assignee_ineligible: 'This person is no longer eligible for this mine.',
};

export function InspectionAssignment({
  inspectionId,
  issues,
  defaultDueDate,
}: {
  inspectionId: string;
  issues: { id: string; title: string; assigneeName: string | null }[];
  defaultDueDate: string;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const [dueDate, setDueDate] = useState(defaultDueDate);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);
  const inFlight = useRef(false);
  const [choices, setChoices] = useState<{ finding: string; people: EligibleAssignee[] } | null>(null);
  const [trade, setTrade] = useState('');
  const [skills, setSkills] = useState<{ code: string; label: string }[]>([]);
  const [roster, setRoster] = useState<{ id: string; full_name: string; skills: string[]; shift: string; valid_until: string | null }[]>([]);
  const [findingTrade, setFindingTrade] = useState<{ id: string; code: string | null } | null>(null);
  const [revision, setRevision] = useState(0);
  const [confirmation, setConfirmation] = useState<{ finding: string; person: EligibleAssignee } | null>(null);
  const [note, setNote] = useState('');
  const assignees = choices?.finding === selected ? choices?.people ?? [] : [];

  useEffect(() => {
    const client = createClient();
    void client.from('dispatch_skills').select('code,label').order('label').then(({ data }) => setSkills(data ?? []));
    void client.rpc('finding_dispatch_roster', { p_inspection: inspectionId }).then(({ data }) => setRoster(data ?? []));
  }, [inspectionId, revision]);

  useEffect(() => {
    if (!selected) return;
    let active = true;
    const client = createClient();
    void client.from('observations').select('required_skill').eq('id', selected).maybeSingle().then(({ data }) => {
      if (active) setFindingTrade({ id: selected, code: data?.required_skill ?? null });
    });
    void client.rpc('finding_dispatch_candidates', { p_inspection: inspectionId, p_finding: selected })
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setFeedback({ error: true, text: 'Could not load eligible workers.' });
        setChoices({ finding: selected, people: ((data ?? []) as { id: string; full_name: string; email: string }[])
          .map((row) => ({ id: row.id, fullName: row.full_name || row.email, email: row.email })) });
      });
    return () => { active = false; };
  }, [inspectionId, revision, selected]);

  async function saveTrade() {
    if (!selected || !trade) return;
    const { error } = await createClient().rpc('set_finding_skill', { p_finding: selected, p_skill: trade });
    setFeedback(error ? { error: true, text: error.message } : { error: false, text: 'Required trade confirmed.' });
    if (!error) { setChoices(null); setRevision((value) => value + 1); }
  }

  async function assign(issueId: string, person: EligibleAssignee) {
    const issue = issues.find((item) => item.id === issueId);
    if (!issue || inFlight.current) return;
    if (!dueDate) {
      setFeedback({ error: true, text: 'Choose a due date before assigning.' });
      return;
    }
    inFlight.current = true;
    setPending(true);
    setFeedback(null);
    try {
      const result = await assignInspectionIssue({
        inspectionId,
        observationId: issueId,
        assigneeId: person.id,
        dueDate,
        note,
      });
      if (result.ok) {
        setConfirmation(null);
        setSelected(null);
        setFeedback({
          error: false,
          text: result.offeredTo
            ? `${person.fullName} is busy or unavailable. Offered to ${result.offeredTo} available ${result.offeredTo === 1 ? 'worker' : 'workers'}.`
            : `${issue.title} assigned to ${person.fullName}.`,
        });
      } else {
        setFeedback({
          error: true,
          text:
            ERRORS[result.error] ?? 'Assignment could not be saved. Check the issue and try again.',
        });
      }
    } catch {
      setFeedback({
        error: true,
        text: 'Could not confirm the assignment. Check the issue before trying again.',
      });
    } finally {
      setPending(false);
      inFlight.current = false;
    }
  }

  return (
    <div className="space-y-4" aria-busy={pending}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-secondary">
          Drag an issue onto a person, or select the issue and then the person.
        </p>
        <label className="flex items-center gap-2 text-sm font-medium text-primary">
          Due date
          <input
            type="date"
            value={dueDate}
            required
            disabled={pending}
            onChange={(event) => setDueDate(event.target.value)}
            className="rounded-md border border-border bg-surface px-2 py-1.5"
          />
        </label>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <p className="cg-label">Inspection issues</p>
          {issues.map((issue) => (
            <button
              key={issue.id}
              type="button"
              draggable={!pending}
              disabled={pending}
              aria-pressed={selected === issue.id}
              onClick={() => { setTrade(''); setConfirmation(null); setSelected(issue.id); }}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData(ISSUE_TYPE, issue.id);
                setSelected(issue.id);
              }}
              onDragEnd={() => setTarget(null)}
              className={cn(
                'flex w-full cursor-grab items-center gap-2 rounded-md border p-3 text-left text-sm active:cursor-grabbing disabled:cursor-wait',
                selected === issue.id
                  ? 'border-accent-600 bg-surface-muted'
                  : 'border-border hover:bg-surface-muted',
              )}
            >
              <GripVertical className="h-4 w-4 shrink-0 text-secondary" aria-hidden="true" />
              <span>
                {issue.title}
                <span className="mt-0.5 block text-xs text-secondary">
                  {issue.assigneeName ?? 'Unassigned'}
                </span>
              </span>
            </button>
          ))}
        </div>
        <div className="space-y-2">
          <p className="cg-label">Eligible assignees</p>
          {selected ? <div className="flex flex-wrap gap-2">
            <select aria-label="Required trade" className="rounded border bg-surface p-2" value={trade} onChange={(event) => setTrade(event.target.value)}>
              <option value="">Choose required trade</option>
              {skills.map((skill) => <option key={skill.code} value={skill.code}>{skill.label}</option>)}
            </select>
            <button type="button" disabled={!trade} className="rounded border px-2" onClick={() => void saveTrade()}>Confirm trade</button>
          </div> : <p className="text-sm text-secondary">Select a finding to see matching workers.</p>}
          {selected && findingTrade?.id === selected ? <p className="text-sm text-secondary">
            {skills.find((skill) => skill.code === findingTrade.code)?.label ?? 'Needs classification'}
            {findingTrade.code && choices?.finding === selected && !assignees.length ? ' · No available qualified workers' : ''}
          </p> : null}
          {assignees.map((person) => (
            <button
              key={person.id}
              type="button"
              disabled={pending}
              aria-label={`Assign selected issue to ${person.fullName}`}
              onClick={() => {
                if (selected) setConfirmation({ finding: selected, person });
              }}
              onDragOver={(event) => {
                if (pending || !event.dataTransfer.types.includes(ISSUE_TYPE)) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
                setTarget(person.id);
              }}
              onDragLeave={(event) => {
                if (
                  event.relatedTarget instanceof Node &&
                  event.currentTarget.contains(event.relatedTarget)
                )
                  return;
                setTarget(null);
              }}
              onDrop={(event) => {
                const issueId = event.dataTransfer.getData(ISSUE_TYPE);
                if (!issueId || issueId !== selected) return;
                event.preventDefault();
                setTarget(null);
                setConfirmation({ finding: issueId, person });
              }}
              className={cn(
                'flex w-full items-center gap-2 rounded-md border border-dashed p-3 text-left text-sm disabled:cursor-wait',
                target === person.id
                  ? 'border-accent-600 bg-surface-muted'
                  : 'border-border hover:bg-surface-muted',
              )}
            >
              <UserRound className="h-4 w-4 shrink-0 text-secondary" aria-hidden="true" />
              <span className="min-w-0 break-words">
                {person.fullName}
                {roster.find((row) => row.id === person.id) ? (
                  <span className="block text-xs text-secondary">
                    {roster.find((row) => row.id === person.id)?.skills.map((code) => skills.find((skill) => skill.code === code)?.label ?? code).join(', ')}
                    {' · '}{roster.find((row) => row.id === person.id)?.shift} shift
                  </span>
                ) : null}
                {person.email && person.email !== person.fullName ? (
                  <span className="block text-xs text-secondary">{person.email}</span>
                ) : null}
              </span>
            </button>
          ))}
        </div>
      </div>
      {confirmation ? <div className="space-y-2 rounded border p-3">
        <p className="text-sm font-medium">Assign to {confirmation.person.fullName}</p>
        <input aria-label="Work instructions" placeholder="Work instructions" value={note} onChange={(event) => setNote(event.target.value)} className="w-full rounded border bg-surface p-2" />
        <button type="button" className="rounded border p-2" disabled={pending} onClick={() => void assign(confirmation.finding, confirmation.person)}>Confirm assignment</button>
      </div> : null}
      <details className="space-y-2 rounded border p-3">
        <summary className="cursor-pointer">Worker qualifications</summary>
        {roster.map((person) => <form key={person.id} className="flex flex-wrap items-center gap-2 text-sm" onSubmit={async (event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          const expiry = String(form.get('expiry') || '');
          const { error } = await createClient().rpc('set_worker_qualification', {
            p_inspection: inspectionId, p_worker: person.id, p_skills: form.getAll('skills'),
            p_shift: form.get('shift'), p_valid_until: expiry ? new Date(expiry).toISOString() : null,
          });
          setFeedback(error ? { error: true, text: error.message } : { error: false, text: 'Worker qualifications saved.' });
          if (!error) setRevision((value) => value + 1);
        }}>
          <strong>{person.full_name}</strong>
          {skills.map((skill) => <label key={skill.code}><input name="skills" type="checkbox" value={skill.code} defaultChecked={person.skills.includes(skill.code)} /> {skill.label}</label>)}
          <select aria-label="Shift" name="shift" defaultValue={person.shift}><option value="any">Any shift</option><option value="day">Day</option><option value="night">Night</option></select>
          <input aria-label="Qualification expiry date" type="date" name="expiry" defaultValue={person.valid_until?.slice(0, 10) ?? ''} />
          <button type="submit" className="rounded border px-2">Save</button>
        </form>)}
      </details>
      {feedback ? (
        <p
          role={feedback.error ? 'alert' : 'status'}
          className={cn('text-sm', feedback.error ? 'text-critical-600' : 'text-safe-600')}
        >
          {feedback.text}
        </p>
      ) : null}
    </div>
  );
}
