import { useState, type FormEvent } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import * as q from '@/data/queries';
import { GRIEVANCE_NEXT, useGrievanceTransition, type GrievanceDetail, type GrievanceTransition } from '@/data/people';
import { useCan } from '@/lib/auth';
import { fmtDateTime, fmtRelative } from '@/lib/format';
import { GRIEVANCE_STATUS, meta } from '@/lib/status';
import { Button, ErrorState, Field, KeyValue, PageHeader, Section, Skeleton, Tag } from '@/components/ui/primitives';
import { toast } from '@/components/ui/toast';

const STEPS = ['open', 'acknowledged', 'investigating', 'resolved', 'closed'] as const;

export default function GrievanceDetailPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const query = useQuery(q.grievance(id));
  const g = query.data;

  if (query.error && !g) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  if (!g) return <Skeleton className="h-40 w-full" />;

  const status = meta(GRIEVANCE_STATUS, g.status);
  return (
    <>
      <PageHeader
        kicker={
          <Link to="/grievances" className="hover:text-ink">
            Grievances
          </Link>
        }
        title={g.title}
        meta={
          <>
            <Tag tone={status.tone}>{status.label}</Tag>
            {g.category && <span>{g.category}</span>}
            {g.mineName && <span>{g.mineName}</span>}
            <span>Submitted {fmtRelative(g.createdAt)}</span>
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          <Section title="Description">
            {g.description ? (
              <p className="text-[13px] whitespace-pre-wrap text-ink">{g.description}</p>
            ) : (
              <p className="text-[13px] text-ink-3">No description was provided.</p>
            )}
          </Section>
          {(g.resolutionNotes || g.resolvedAt) && (
            <Section title="Resolution">
              {g.resolutionNotes && <p className="text-[13px] whitespace-pre-wrap text-ink">{g.resolutionNotes}</p>}
              {g.resolvedAt && <p className="mt-2 text-[12px] text-ink-3">Resolved {fmtDateTime(g.resolvedAt)}</p>}
            </Section>
          )}
          <Timeline g={g} />
        </div>
        <div className="space-y-4">
          <Workflow g={g} />
          <Section title="Details">
            <KeyValue
              items={[
                { label: 'Raised by', value: g.isAnonymous ? <span className="text-ink-3 italic">Anonymous</span> : g.raisedBy },
                { label: 'Responsible', value: g.assignedTo ?? <span className="text-ink-3">Unassigned</span> },
                { label: 'Category', value: g.category ?? '—' },
                { label: 'Mine', value: g.mineName ?? '—' },
                { label: 'Submitted', value: <span className="tabular">{fmtDateTime(g.createdAt)}</span> },
                { label: 'Last updated', value: <span className="tabular">{fmtDateTime(g.updatedAt)}</span> },
              ]}
            />
          </Section>
        </div>
      </div>
    </>
  );
}

function Workflow({ g }: { g: GrievanceDetail }) {
  const canManage = useCan('grievance:manage');
  const mutation = useGrievanceTransition(g, canManage);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const next = GRIEVANCE_NEXT[g.status];
  const currentIndex = STEPS.indexOf(g.status);

  const run = (t: GrievanceTransition, success: string) => {
    mutation.mutate(
      { t, resolvedAt: new Date().toISOString() },
      {
        onSuccess: (res) => {
          // Only the step that used the note clears it; an earlier step must not wipe text typed meanwhile.
          if (t.kind === 'resolve' || t.kind === 'close') setNote('');
          toast.success(success);
          if (res.auditFailed) toast.error('Status saved, but the audit entry could not be written.');
        },
        onError: (err) => toast.error(err),
      },
    );
  };

  const resolve = (e: FormEvent) => {
    e.preventDefault();
    if (note.trim().length < 5) {
      setNoteError('Enter a resolution note of at least 5 characters.');
      return;
    }
    setNoteError(null);
    run({ kind: 'resolve', note }, 'Grievance resolved.');
  };
  const close = (e: FormEvent) => {
    e.preventDefault();
    run({ kind: 'close', note }, 'Grievance closed.');
  };

  return (
    <Section title="Workflow">
      <ol className="mb-4 space-y-1.5" aria-label="Grievance workflow">
        {STEPS.map((s, i) => {
          const done = i < currentIndex;
          const current = i === currentIndex;
          return (
            <li key={s} className="flex items-center gap-2 text-[13px]" aria-current={current ? 'step' : undefined}>
              <span
                aria-hidden
                className={
                  current ? 'size-2 rounded-[1px] bg-ink' : done ? 'size-2 rounded-[1px] bg-ink-3' : 'size-2 rounded-[1px] border border-line-strong'
                }
              />
              <span className={current ? 'font-medium text-ink' : done ? 'text-ink-2' : 'text-ink-3'}>{meta(GRIEVANCE_STATUS, s).label}</span>
            </li>
          );
        })}
      </ol>

      {!canManage ? (
        <p className="text-[12.5px] text-ink-3">Read only. Managing grievances requires the grievance management permission.</p>
      ) : next.length === 0 ? (
        <p className="text-[12.5px] text-ink-3">This grievance is closed. No further steps.</p>
      ) : (
        <div className="space-y-3 border-t border-line pt-3">
          {(next.includes('acknowledged') || next.includes('investigating')) && (
            <div className="flex flex-wrap gap-2">
              {next.includes('acknowledged') && (
                <Button variant="primary" loading={mutation.isPending} onClick={() => run({ kind: 'acknowledge' }, 'Grievance acknowledged.')}>
                  Acknowledge
                </Button>
              )}
              {next.includes('investigating') && (
                <Button loading={mutation.isPending} onClick={() => run({ kind: 'startReview' }, 'Review started.')}>
                  Start review
                </Button>
              )}
            </div>
          )}
          {next.includes('resolved') && (
            <form onSubmit={resolve} className="space-y-2" noValidate>
              <Field label="Resolution note" htmlFor="grievance-resolution" error={noteError} hint="Recorded on the grievance and in the audit log.">
                <textarea
                  id="grievance-resolution"
                  className="textarea"
                  rows={4}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  aria-invalid={noteError ? true : undefined}
                  required
                  minLength={5}
                  maxLength={4000}
                />
              </Field>
              <Button type="submit" variant="primary" loading={mutation.isPending}>
                Mark resolved
              </Button>
            </form>
          )}
          {next.includes('closed') && (
            <form onSubmit={close} className="space-y-2">
              <Field label="Closing note (optional)" htmlFor="grievance-close-note">
                <textarea
                  id="grievance-close-note"
                  className="textarea"
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={4000}
                />
              </Field>
              <Button type="submit" variant="primary" loading={mutation.isPending}>
                Close grievance
              </Button>
            </form>
          )}
        </div>
      )}
    </Section>
  );
}

function Timeline({ g }: { g: GrievanceDetail }) {
  const audit = useQuery(q.grievanceTimeline(g.id));
  const events: { key: string; label: string; at: string; by?: string | null; note?: string | null }[] = [
    { key: 'submitted', label: 'Grievance submitted', at: g.createdAt },
  ];
  for (const e of audit.data ?? []) {
    const to = e.action.startsWith('grievance.') ? e.action.slice('grievance.'.length) : e.action;
    events.push({
      key: e.id,
      label: GRIEVANCE_STATUS[to] ? `Marked ${GRIEVANCE_STATUS[to].label.toLowerCase()}` : e.action,
      at: e.created_at,
      by: e.actor?.full_name ?? null,
      note: e.after?.note ?? null,
    });
  }
  // Resolutions recorded before audit logging existed still show on the timeline.
  if (g.resolvedAt && !(audit.data ?? []).some((e) => e.action === 'grievance.resolved')) {
    events.push({ key: 'resolved', label: 'Marked resolved', at: g.resolvedAt });
  }
  events.sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  return (
    <Section title="Timeline">
      {audit.error && <p className="mb-2 text-[12px] text-critical">The audit history could not be loaded.</p>}
      <ol className="space-y-3">
        {events.map((e) => (
          <li key={e.key} className="grid grid-cols-[150px_1fr] gap-3 text-[13px]">
            <span className="tabular text-ink-3">{fmtDateTime(e.at)}</span>
            <div className="min-w-0">
              <span className="text-ink">{e.label}</span>
              {e.by && <span className="text-ink-3"> by {e.by}</span>}
              {e.note && <p className="mt-0.5 whitespace-pre-wrap text-ink-2">{e.note}</p>}
            </div>
          </li>
        ))}
        {audit.isPending && (
          <li>
            <Skeleton className="h-3.5 w-1/2" />
          </li>
        )}
      </ol>
    </Section>
  );
}
