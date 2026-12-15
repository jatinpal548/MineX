import { useRef, useState, type FormEvent } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Paperclip } from 'lucide-react';
import * as q from '@/data/queries';
import {
  addProgressNote,
  allowedStatusTargets,
  attachClosureEvidence,
  caCapabilities,
  rejectAction,
  submitAction,
  updateActionStatus,
  verifyAction,
  type ActionDetail,
} from '@/data/governance';
import { useMe } from '@/lib/auth';
import { fmtDate, fmtDateTime, fmtRelative, shortId, todayIST } from '@/lib/format';
import { CA_PENDING, CA_STATUS, PRIORITY, RISK, meta } from '@/lib/status';
import { Button, Field, KeyValue, Mono, PageHeader, Section, Tag } from '@/components/ui/primitives';
import { toast } from '@/components/ui/toast';
import { EvidenceGrid } from '@/components/evidence/EvidenceGrid';
import { AssignDialog } from '@/components/governance/AssignDialog';
import { BeforeAfter, WorkProof } from '@/components/governance/WorkProof';
import { DispatchBoard } from '@/components/governance/DispatchBoard';
import { describeAction } from './dashboard';

export default function ActionDetailPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const me = useMe();
  const { data: ca } = useQuery(q.action(id));
  const timeline = useQuery(q.actionTimeline(id));
  const [assignOpen, setAssignOpen] = useState(false);
  if (!ca) return null;

  const roles = me.activeRoles.map((r) => r.role);
  const caps = caCapabilities(roles, me.id, ca);
  const proofEnabled = !!ca.proof_prompt;
  const overdue = !!ca.due_date && ca.due_date < todayIST() && CA_PENDING.includes(ca.status);

  return (
    <div className="space-y-4">
      <PageHeader
        kicker={<Link to="/corrective-actions" className="hover:text-ink">Corrective actions</Link>}
        title={ca.title}
        meta={
          <>
            <Tag tone={meta(CA_STATUS, ca.status).tone}>{meta(CA_STATUS, ca.status).label}</Tag>
            <Tag tone={meta(PRIORITY, ca.priority).tone}>{meta(PRIORITY, ca.priority).label} priority</Tag>
            <span className={overdue ? 'font-medium text-critical' : ''}>Due {fmtDate(ca.due_date)}{overdue ? ' · overdue' : ''}</span>
            <span>{ca.assignee?.full_name ?? 'Unassigned'}</span>
            <Mono>#{shortId(ca.id)}</Mono>
          </>
        }
        actions={
          caps.canAssign ? (
            <Button variant={ca.assigned_to ? 'secondary' : 'primary'} onClick={() => setAssignOpen(true)}>
              {ca.assigned_to ? 'Reassign' : 'Assign owner'}
            </Button>
          ) : null
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)]">
        <div className="space-y-4">
          <Governance ca={ca} proofEnabled={proofEnabled} />
          <BeforeAfter ca={ca} />

          <Section title="The work">
            <div className="space-y-3 text-[13.5px] leading-6">
              <p className="max-w-prose whitespace-pre-wrap">{ca.description || 'No description.'}</p>
              {ca.work_instructions && (
                <p className="max-w-prose rounded-sm border border-line bg-sunken px-3 py-2 text-[13px]">
                  <span className="font-medium">Instructions to the owner:</span> {ca.work_instructions}
                </p>
              )}
              {ca.closure_notes && (
                <div>
                  <h3 className="label-caps mb-1">Closure notes</h3>
                  <p className="max-w-prose text-[13px] whitespace-pre-wrap">{ca.closure_notes}</p>
                </div>
              )}
              {ca.rejection_reason && ['rejected', 'in_progress', 'assigned'].includes(ca.status) && (
                <p className="max-w-prose rounded-sm border border-critical/30 bg-critical-bg px-3 py-2 text-[13px] text-critical">
                  <span className="font-medium">Returned for rework:</span> {ca.rejection_reason}
                </p>
              )}
            </div>
          </Section>

          <div className="grid gap-4 lg:grid-cols-2">
            <Section title={`Before: the finding (${ca.observation?.evidence.length ?? 0})`}>
              <EvidenceGrid items={ca.observation?.evidence ?? []} empty="No photos on the finding." />
            </Section>
            <Section title={`After: closure evidence (${ca.evidence.length})`} actions={caps.canAddEvidence ? <UploadEvidence ca={ca} /> : null}>
              <EvidenceGrid items={ca.evidence} empty="No closure evidence yet." />
            </Section>
          </div>

          <WorkProof ca={ca} canConfigure={caps.canAssign} canReview={!caps.isAssignee && me.permissions.includes('corrective_action:verify')} />
          {me.permissions.includes('corrective_action:assign') && !caps.isTerminal && <DispatchBoard actionId={ca.id} />}
        </div>

        <div className="space-y-4">
          <Section title="Details">
            <KeyValue
              items={[
                { label: 'Mine', value: ca.mine?.name ?? '—' },
                {
                  label: 'Finding',
                  value: ca.observation ? (
                    <Link to="/observations/$id" params={{ id: ca.observation.id }} className="link">
                      {ca.observation.title}
                    </Link>
                  ) : (
                    '—'
                  ),
                },
                { label: 'Finding risk', value: ca.observation?.risk ? <Tag tone={meta(RISK, ca.observation.risk).tone}>{meta(RISK, ca.observation.risk).label}</Tag> : '—' },
                { label: 'Owner', value: ca.assignee?.full_name ?? 'Unassigned' },
                { label: 'Assigned by', value: ca.assigner?.full_name ?? '—' },
                { label: 'Assigned', value: fmtDateTime(ca.assigned_at) },
                { label: 'Submitted', value: fmtDateTime(ca.submitted_at) },
                { label: 'Verified by', value: ca.verifier?.full_name ? `${ca.verifier.full_name}, ${fmtDateTime(ca.verified_at)}` : '—' },
                {
                  label: 'Inspection',
                  value: ca.inspection_id ? (
                    <Link to="/inspections/$id" params={{ id: ca.inspection_id }} className="link">
                      Open inspection
                    </Link>
                  ) : (
                    '—'
                  ),
                },
              ]}
            />
          </Section>
          <Section title="Audit trail" bodyClassName="px-4 py-3">
            <Timeline ca={ca} events={timeline.data} />
          </Section>
        </div>
      </div>

      <AssignDialog
        open={assignOpen}
        onOpenChange={setAssignOpen}
        actionId={ca.id}
        observationId={ca.observation_id}
        inspectionId={ca.inspection_id}
        currentAssignee={ca.assigned_to}
        title={ca.title}
      />
    </div>
  );
}

/** Status workflow for the current user and state. Optimistic: the page updates before the server answers. */
function Governance({ ca, proofEnabled }: { ca: ActionDetail; proofEnabled: boolean }) {
  const me = useMe();
  const queryClient = useQueryClient();
  const actor = { userId: me.id, roles: me.activeRoles.map((r) => r.role) };
  const caps = caCapabilities(actor.roles, me.id, ca);
  const key = q.action(ca.id).queryKey;
  const [mode, setMode] = useState<'none' | 'submit' | 'verify' | 'reject' | 'note'>('none');
  const [text, setText] = useState('');

  const run = useMutation({
    mutationFn: async (op: { kind: string; to?: string }) => {
      switch (op.kind) {
        case 'status':
          return updateActionStatus(actor, ca, op.to!);
        case 'note':
          return addProgressNote(actor, ca, text);
        case 'submit':
          return submitAction(actor, ca, text);
        case 'verify':
          return verifyAction(actor, ca, text);
        case 'reject':
          return rejectAction(actor, ca, text);
      }
    },
    onMutate: async (op) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData(key);
      const patch: Partial<ActionDetail> =
        op.kind === 'status' ? { status: op.to! } : op.kind === 'submit' ? { status: 'submitted', closure_notes: text.trim(), submitted_at: new Date().toISOString() } : op.kind === 'verify' ? { status: 'verified', verified_at: new Date().toISOString() } : op.kind === 'reject' ? { status: 'rejected', rejection_reason: text.trim() } : {};
      queryClient.setQueryData(key, (old) => (old ? { ...old, ...patch } : old));
      return { previous };
    },
    onError: (e, _op, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(key, ctx.previous);
      toast.error(e);
    },
    onSuccess: (_r, op) => {
      setMode('none');
      setText('');
      toast.success(
        { status: 'Status updated.', note: 'Note added to the audit trail.', submit: 'Submitted for verification.', verify: 'Verified and closed.', reject: 'Returned to the owner for rework.' }[op.kind] ?? 'Saved.',
      );
    },
    onSettled: () => {
      for (const k of [['corrective-actions'], ['timeline'], ['dashboard'], ['observations']]) void queryClient.invalidateQueries({ queryKey: k });
    },
  });

  const targets = caps.canManageStatus ? allowedStatusTargets(ca.status) : [];
  const canSubmit = caps.canSubmit && !proofEnabled;
  const canVerify = caps.canVerify && !proofEnabled;
  const noteAllowed = (caps.isAssignee || caps.canAssign || caps.canVerify) && !caps.isTerminal;
  if (!targets.length && !canSubmit && !canVerify && !noteAllowed) return null;

  const submitForm = (e: FormEvent) => {
    e.preventDefault();
    run.mutate({ kind: mode });
  };

  return (
    <Section title="Next step">
      <div className="flex flex-wrap gap-2">
        {canVerify && (
          <>
            <Button variant="primary" onClick={() => setMode('verify')}>
              Verify and close
            </Button>
            <Button variant="danger" onClick={() => setMode('reject')}>
              Return for rework
            </Button>
          </>
        )}
        {canSubmit && (
          <Button variant="primary" onClick={() => setMode('submit')}>
            Submit for verification
          </Button>
        )}
        {targets.map((t) => (
          <Button key={t} onClick={() => run.mutate({ kind: 'status', to: t })} loading={run.isPending && run.variables?.to === t}>
            Mark {meta(CA_STATUS, t).label.toLowerCase()}
          </Button>
        ))}
        {noteAllowed && (
          <Button variant="ghost" onClick={() => setMode('note')}>
            Add progress note
          </Button>
        )}
      </div>
      {proofEnabled && (caps.canSubmit || caps.canVerify) && (
        <p className="mt-2 text-[12.5px] text-ink-2">This action requires work proof: completion is submitted from MineX Field and reviewed below.</p>
      )}
      {mode !== 'none' && (
        <form onSubmit={submitForm} className="mt-3 space-y-2 border-t border-line pt-3">
          <Field
            label={{ submit: 'What was done', verify: 'Verification note (optional)', reject: 'What must be fixed', note: 'Progress note', none: '' }[mode]}
            htmlFor="gov-text"
          >
            <textarea id="gov-text" rows={3} maxLength={2000} className="textarea" autoFocus value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Button type="submit" variant={mode === 'reject' ? 'danger' : 'primary'} loading={run.isPending} disabled={mode !== 'verify' && !text.trim()}>
              {{ submit: 'Submit', verify: 'Confirm verification', reject: 'Return for rework', note: 'Add note', none: '' }[mode]}
            </Button>
            <Button onClick={() => setMode('none')}>Cancel</Button>
          </div>
        </form>
      )}
    </Section>
  );
}

function UploadEvidence({ ca }: { ca: ActionDetail }) {
  const me = useMe();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const upload = useMutation({
    mutationFn: (file: File) => attachClosureEvidence({ userId: me.id, roles: me.activeRoles.map((r) => r.role) }, ca, file),
    onSuccess: () => toast.success('Evidence attached.'),
    onError: (e) => toast.error(e),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['corrective-actions', 'detail', ca.id] });
      void queryClient.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
  return (
    <>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,application/pdf"
        className="sr-only"
        aria-label="Choose evidence file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) upload.mutate(f);
          e.target.value = '';
        }}
      />
      <Button size="sm" icon={<Paperclip className="size-3.5" />} loading={upload.isPending} onClick={() => input.current?.click()}>
        Attach
      </Button>
    </>
  );
}

function Timeline({ ca, events }: { ca: ActionDetail; events: q.TimelineEvent[] | undefined }) {
  // Audit rows when present; the structured timestamps are always shown too (legacy dropped them once any audit row existed).
  const audited = new Set((events ?? []).map((e) => e.action));
  const items: { at: string; who?: string | null; label: string; note?: string | null }[] = [
    { at: ca.created_at, label: 'Action created' },
    ...(ca.assigned_at && !audited.has('corrective_action.assigned') ? [{ at: ca.assigned_at, who: ca.assigner?.full_name, label: `assigned it to ${ca.assignee?.full_name ?? 'an owner'}` }] : []),
    ...(ca.verified_at && !audited.has('corrective_action.verified') ? [{ at: ca.verified_at, who: ca.verifier?.full_name, label: 'verified and closed it' }] : []),
    ...(events ?? []).map((e) => ({
      at: e.created_at,
      who: e.actor?.full_name,
      label: describeAction(e.action),
      note: (e.after?.note as string | undefined) ?? (e.after?.reason as string | undefined) ?? null,
    })),
  ];
  const seen = new Set<string>();
  const unique = items
    .sort((a, b) => b.at.localeCompare(a.at))
    .filter((i) => {
      const k = `${i.at.slice(0, 16)}|${i.label}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  return (
    <ol className="space-y-3">
      {unique.map((i, idx) => (
        <li key={idx} className="text-[12.5px]">
          <div className="flex gap-2">
            <span className="tabular w-20 shrink-0 text-ink-3" title={fmtDateTime(i.at)}>
              {fmtRelative(i.at)}
            </span>
            <span>
              {i.who && <span className="font-medium">{i.who} </span>}
              <span className="text-ink-2">{i.label}</span>
              {i.note && <span className="mt-0.5 block text-ink">“{i.note}”</span>}
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}
