import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { configureWorkProof, reviewWorkProof, type ActionDetail, type ProofAttempt } from '@/data/governance';
import { signedUrls } from '@/data/core';
import { fmtDateTime } from '@/lib/format';
import { Button, EmptyState, Field, Section, Tag } from '@/components/ui/primitives';
import { toast } from '@/components/ui/toast';

type Result = 'pass' | 'fail' | 'unclear';
const DECISION_LABEL = { approved: 'Approved', new_proof: 'New proof requested', rework: 'Rework requested' } as const;
const RESULT_LABEL: Record<Result, string> = { pass: 'Pass', fail: 'Fail', unclear: 'Can’t verify' };

/**
 * One-time work proof (legacy WorkProofPanel). The assignee captures a photo showing a one-time code in
 * MineX Field; a reviewer who is not the assignee checks each requirement here. The database
 * (review_work_proof + guard_work_proof) enforces every rule; the UI mirrors them.
 */
export function WorkProof({ ca, canConfigure, canReview }: { ca: ActionDetail; canConfigure: boolean; canReview: boolean }) {
  const enabled = !!ca.proof_prompt;
  const attempts = ca.attempts.filter((a) => a.submitted_at);
  const active = attempts.find((a) => !a.reviewed_at);
  const shown = active ?? attempts[0];

  if (!enabled) {
    return canConfigure && ca.attempts.length === 0 ? (
      <Section title="Work proof">
        <ConfigureProof actionId={ca.id} />
      </Section>
    ) : null;
  }

  return (
    <Section title="Work proof" actions={active ? <Tag tone="medium">Awaiting review</Tag> : shown?.decision ? <Tag tone={shown.decision === 'approved' ? 'done' : 'high'}>{DECISION_LABEL[shown.decision]}</Tag> : <Tag>Waiting for worker</Tag>}>
      <p className="text-[13px]">
        <span className="font-medium">Required photo:</span> {ca.proof_prompt}
      </p>
      <ol className="mt-2 list-decimal space-y-0.5 pl-5 text-[13px] text-ink-2">
        {(ca.proof_checks ?? []).map((c, i) => (
          <li key={i}>{c}</li>
        ))}
      </ol>
      {!shown ? (
        <EmptyState title="No proof submitted yet.">The assignee captures proof in MineX Field when the work is complete.</EmptyState>
      ) : active && canReview ? (
        <Review ca={ca} attempt={active} />
      ) : (
        <AttemptView attempt={shown} checks={ca.proof_checks ?? []} />
      )}
      {attempts.length > 1 && (
        <details className="mt-4">
          <summary className="cursor-pointer text-[12.5px] text-ink-2">Earlier attempts ({attempts.length - 1})</summary>
          <ul className="mt-2 divide-y divide-line text-[12.5px]">
            {attempts.slice(active ? 0 : 1).filter((a) => a !== active).map((a) => (
              <li key={a.id} className="flex flex-wrap gap-x-3 py-1.5">
                <span className="tabular text-ink-3">{fmtDateTime(a.submitted_at)}</span>
                <span>{a.decision ? DECISION_LABEL[a.decision] : 'Not reviewed'}</span>
                {a.reason && <span className="text-ink-2">“{a.reason}”</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Section>
  );
}

function ProofPhoto({ attempt }: { attempt: ProofAttempt }) {
  const path = `${attempt.id}.jpg`;
  const url = useQuery(signedUrls('work-proof', [path]));
  const src = url.data?.[path];
  return src ? (
    <a href={src} target="_blank" rel="noreferrer noopener" className="block overflow-hidden rounded-sm border border-line">
      <img src={src} alt="Work proof photo" className="max-h-[360px] w-full bg-shell object-contain" />
    </a>
  ) : (
    <div className="flex h-48 items-center justify-center rounded-sm border border-line bg-sunken text-[12.5px] text-ink-3">{url.isPending ? 'Loading photo…' : 'Photo not available'}</div>
  );
}

function CaptureFacts({ attempt }: { attempt: ProofAttempt }) {
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-[12.5px]">
      <dt className="text-ink-3">One-time code</dt>
      <dd className="font-mono text-[13px] font-semibold tracking-[0.12em]">{attempt.code}</dd>
      <dt className="text-ink-3">Photo taken</dt>
      <dd className="tabular">{fmtDateTime(attempt.photo_captured_at)}</dd>
      <dt className="text-ink-3">Submitted</dt>
      <dd className="tabular">{fmtDateTime(attempt.submitted_at)}</dd>
      <dt className="text-ink-3">Location</dt>
      <dd className="font-mono text-[12px]">
        {attempt.gps_latitude != null && attempt.gps_longitude != null
          ? `${attempt.gps_latitude.toFixed(5)}, ${attempt.gps_longitude.toFixed(5)}${attempt.location_accuracy_m != null ? ` ±${Math.round(attempt.location_accuracy_m)} m` : ''}`
          : 'Not captured'}
      </dd>
    </dl>
  );
}

function AttemptView({ attempt, checks }: { attempt: ProofAttempt; checks: string[] }) {
  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      <ProofPhoto attempt={attempt} />
      <div className="space-y-3">
        <CaptureFacts attempt={attempt} />
        {attempt.results && (
          <ul className="space-y-1 text-[12.5px]">
            {checks.map((c, i) => (
              <li key={i} className="flex gap-2">
                <Tag tone={attempt.results?.[i] === 'pass' ? 'done' : attempt.results?.[i] === 'fail' ? 'critical' : 'medium'}>
                  {RESULT_LABEL[(attempt.results?.[i] as Result) ?? 'unclear']}
                </Tag>
                {c}
              </li>
            ))}
          </ul>
        )}
        {attempt.reason && <p className="text-[12.5px] text-ink-2">Reviewer note: {attempt.reason}</p>}
      </div>
    </div>
  );
}

function Review({ ca, attempt }: { ca: ActionDetail; attempt: ProofAttempt }) {
  const queryClient = useQueryClient();
  const checks = ca.proof_checks ?? [];
  const [results, setResults] = useState<(Result | null)[]>(checks.map(() => null));
  const [codeVisible, setCodeVisible] = useState<boolean | null>(null);
  const [reason, setReason] = useState('');
  const complete = results.every(Boolean) && codeVisible !== null;
  const canApprove = complete && codeVisible === true && results.every((r) => r === 'pass');

  const mutation = useMutation({
    mutationFn: (decision: 'approved' | 'new_proof' | 'rework') =>
      reviewWorkProof({ actionId: ca.id, attemptId: attempt.id, decision, results: results as Result[], codeVisible: !!codeVisible, reason: decision === 'approved' ? null : reason.trim() }),
    onSuccess: (_, decision) => toast.success(decision === 'approved' ? 'Proof approved. The action is verified and closed.' : 'Sent back to the worker.'),
    onError: (e) => toast.error(e),
    onSettled: () => {
      for (const k of [['corrective-actions'], ['timeline'], ['dashboard'], ['work-proof']]) void queryClient.invalidateQueries({ queryKey: k });
    },
  });

  const send = (decision: 'approved' | 'new_proof' | 'rework') => (e?: FormEvent) => {
    e?.preventDefault();
    if (decision !== 'approved' && reason.trim().length < 3) {
      toast.error('Tell the worker what is missing (at least 3 characters).');
      return;
    }
    mutation.mutate(decision);
  };

  return (
    <div className="mt-4 grid gap-4 lg:grid-cols-2">
      <div className="space-y-3">
        <ProofPhoto attempt={attempt} />
        <CaptureFacts attempt={attempt} />
      </div>
      <form className="space-y-3" onSubmit={send('approved')}>
        <fieldset>
          <legend className="mb-1.5 text-[12.5px] font-medium">Is the one-time code {attempt.code} readable in the photo?</legend>
          <Choice name="code" value={codeVisible === null ? null : codeVisible ? 'yes' : 'no'} options={[['yes', 'Yes'], ['no', 'No']]} onChange={(v) => setCodeVisible(v === 'yes')} />
        </fieldset>
        {checks.map((c, i) => (
          <fieldset key={i}>
            <legend className="mb-1.5 text-[12.5px] font-medium">{c}</legend>
            <Choice
              name={`check-${i}`}
              value={results[i] ?? null}
              options={Object.entries(RESULT_LABEL) as [Result, string][]}
              onChange={(v) => setResults((r) => r.map((x, j) => (j === i ? (v as Result) : x)))}
            />
          </fieldset>
        ))}
        <Field label="Note to the worker" htmlFor="proof-reason" hint="Required when asking for new proof or rework.">
          <textarea id="proof-reason" rows={2} maxLength={500} className="textarea" value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="primary" disabled={!canApprove} loading={mutation.isPending && mutation.variables === 'approved'}>
            Approve and close
          </Button>
          <Button onClick={() => send('new_proof')()} disabled={!complete} loading={mutation.isPending && mutation.variables === 'new_proof'}>
            Ask for new proof
          </Button>
          <Button variant="danger" onClick={() => send('rework')()} disabled={!complete} loading={mutation.isPending && mutation.variables === 'rework'}>
            Request rework
          </Button>
        </div>
        {!canApprove && complete && <p className="text-[12px] text-ink-3">Approval needs a readable code and a pass on every check.</p>}
      </form>
    </div>
  );
}

function Choice({ name, value, options, onChange }: { name: string; value: string | null; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <div className="inline-flex overflow-hidden rounded-sm border border-line-strong" role="radiogroup">
      {options.map(([v, label]) => (
        <label key={v} className={`cursor-pointer border-r border-line-strong px-3 py-1 text-[12.5px] last:border-r-0 ${value === v ? 'bg-ink text-white' : 'bg-surface hover:bg-sunken'}`}>
          <input type="radio" name={name} value={v} checked={value === v} onChange={() => onChange(v)} className="sr-only" />
          {label}
        </label>
      ))}
    </div>
  );
}

function ConfigureProof({ actionId }: { actionId: string }) {
  const queryClient = useQueryClient();
  const [prompt, setPrompt] = useState('');
  const [checks, setChecks] = useState('');
  const list = checks.split('\n').map((s) => s.trim()).filter(Boolean);
  const mutation = useMutation({
    mutationFn: () => configureWorkProof(actionId, prompt, list),
    onSuccess: () => toast.success('Work proof required. The worker will be asked for a coded photo.'),
    onError: (e) => toast.error(e),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: ['corrective-actions', 'detail', actionId] }),
  });
  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        mutation.mutate();
      }}
    >
      <p className="text-[13px] text-ink-2">Require a photo with a one-time code before this action can be closed. Cannot be changed after the first attempt.</p>
      <Field label="What the photo must show" htmlFor="proof-prompt">
        <input id="proof-prompt" className="input" minLength={3} maxLength={500} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="e.g. The repaired guard fitted on the tail pulley" />
      </Field>
      <Field label="Checks for the reviewer (one per line, up to 6)" htmlFor="proof-checks">
        <textarea id="proof-checks" rows={3} className="textarea" value={checks} onChange={(e) => setChecks(e.target.value)} />
      </Field>
      <Button type="submit" variant="primary" disabled={prompt.trim().length < 3 || list.length < 1 || list.length > 6} loading={mutation.isPending}>
        Require work proof
      </Button>
    </form>
  );
}

/**
 * Before / After review: the finding's original photo next to the worker's completion photo
 * (work proof, or closure evidence), with who/when/where and the verification outcome.
 */
export function BeforeAfter({ ca }: { ca: ActionDetail }) {
  const before = ca.observation?.evidence.find((e) => e.evidence_type === 'photo') ?? null;
  const proof = ca.attempts.find((a) => a.submitted_at && !a.superseded_at) ?? null;
  const closurePhoto = ca.evidence.find((e) => e.evidence_type === 'photo') ?? null;
  const beforeUrl = useQuery({ ...signedUrls('evidence', before ? [before.storage_path] : []), enabled: !!before });
  const closureUrl = useQuery({ ...signedUrls('evidence', closurePhoto ? [closurePhoto.storage_path] : []), enabled: !proof && !!closurePhoto });
  if (!before && !proof && !closurePhoto) return null;

  const outcome =
    ca.status === 'verified' || ca.status === 'closed'
      ? { tone: 'done' as const, text: `Verified${ca.verifier?.full_name ? ` by ${ca.verifier.full_name}` : ''}${ca.verified_at ? ` · ${fmtDateTime(ca.verified_at)}` : ''}` }
      : ca.status === 'submitted'
        ? { tone: 'medium' as const, text: 'Awaiting your review' }
        : ca.status === 'rejected'
          ? { tone: 'high' as const, text: 'Returned for rework' }
          : { tone: 'neutral' as const, text: 'Work not submitted yet' };

  const where = (lat: number | null | undefined, lng: number | null | undefined) =>
    lat != null && lng != null ? `${lat.toFixed(5)}, ${lng.toFixed(5)}` : 'No location';

  return (
    <Section title="Before / After" actions={<Tag tone={outcome.tone}>{outcome.text}</Tag>} bodyClassName="p-0">
      <div className="grid divide-y divide-line md:grid-cols-2 md:divide-x md:divide-y-0">
        <figure className="p-4">
          <figcaption className="mb-2 flex items-baseline justify-between gap-2">
            <span className="label-caps">Before · finding</span>
            <span className="text-[12px] text-ink-3">{before ? fmtDateTime(before.captured_at ?? before.created_at) : ''}</span>
          </figcaption>
          {before ? (
            <Photo src={beforeUrl.data?.[before.storage_path]} pending={beforeUrl.isPending} alt={before.caption ?? 'Finding photo'} />
          ) : (
            <Blank text="No photo on the finding" />
          )}
          <p className="mt-2 text-[12.5px] text-ink-2">
            {ca.observation?.title}
            {before ? <span className="block text-ink-3">{where(before.gps_latitude, before.gps_longitude)}{before.is_simulated ? ' · demo photo' : ''}</span> : null}
          </p>
        </figure>
        <figure className="p-4">
          <figcaption className="mb-2 flex items-baseline justify-between gap-2">
            <span className="label-caps">After · completed work</span>
            <span className="text-[12px] text-ink-3">{proof?.submitted_at ? fmtDateTime(proof.submitted_at) : closurePhoto ? fmtDateTime(closurePhoto.created_at) : ''}</span>
          </figcaption>
          {proof ? (
            <ProofPhoto attempt={proof} />
          ) : closurePhoto ? (
            <Photo src={closureUrl.data?.[closurePhoto.storage_path]} pending={closureUrl.isPending} alt={closurePhoto.caption ?? 'Completion photo'} />
          ) : (
            <Blank text="Waiting for the worker's completion photo" />
          )}
          <p className="mt-2 text-[12.5px] text-ink-2">
            Submitted by {ca.assignee?.full_name ?? ca.assignee?.email ?? '—'}
            {proof ? (
              <span className="block text-ink-3">
                {where(proof.gps_latitude, proof.gps_longitude)} · code {proof.code}
                {proof.decision ? ` · ${DECISION_LABEL[proof.decision]}` : ''}
              </span>
            ) : null}
          </p>
        </figure>
      </div>
    </Section>
  );
}

function Photo({ src, pending, alt }: { src?: string; pending: boolean; alt: string }) {
  return src ? (
    <a href={src} target="_blank" rel="noreferrer noopener" className="block overflow-hidden rounded-sm border border-line">
      <img src={src} alt={alt} className="h-64 w-full bg-shell object-cover" />
    </a>
  ) : (
    <Blank text={pending ? 'Loading photo…' : 'Photo not available'} />
  );
}

function Blank({ text }: { text: string }) {
  return <div className="flex h-64 items-center justify-center rounded-sm border border-dashed border-line bg-sunken text-[12.5px] text-ink-3">{text}</div>;
}
