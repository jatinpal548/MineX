'use client';

import { useState, useTransition, type FormEvent, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Button } from '@/components/ui/button';
import { formatCoords, formatDateTime } from '@/lib/format';
import { Panel } from '@/components/ui/panel';

export interface ProofRequirements {
  proof_prompt: string | null;
  proof_checks: string[];
}

export interface ProofAttempt {
  id: string;
  code: string;
  submitted_at: string;
  reviewed_at: string | null;
  decision: 'approved' | 'new_proof' | 'rework' | null;
  results: string[] | null;
  code_visible: boolean | null;
  reason: string | null;
  photo_captured_at: string | null;
  gps_latitude: number | null;
  gps_longitude: number | null;
  location_accuracy_m: number | null;
  location_captured_at: string | null;
}

const decisions = {
  approved: 'Approved',
  new_proof: 'New proof requested',
  rework: 'Rework requested',
};

const resultLabels: Record<string, string> = { pass: 'Pass', fail: 'Fail', unclear: 'Can’t verify' };
const field = 'w-full rounded-md border border-border bg-transparent p-2 text-sm';

export function WorkProofPanel({ actionId, requirements, attempts, canConfigure, canReview, proofUrls, beforeEvidence, simulatedDemo, canPractice }: {
  actionId: string;
  requirements: ProofRequirements;
  attempts: ProofAttempt[];
  canConfigure: boolean;
  canReview: boolean;
  proofUrls: Record<string, string>;
  beforeEvidence: ReactNode;
  simulatedDemo?: boolean;
  canPractice?: boolean;
}) {
  const router = useRouter();
  const [busy, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [practice, setPractice] = useState(false);
  const [practiceResult, setPracticeResult] = useState<string | null>(null);
  const active = attempts.find((attempt) => !attempt.reviewed_at);
  const displayed = active ?? attempts[0];
  const checks = requirements.proof_checks;
  const proofUrl = displayed ? proofUrls[`${displayed.id}.jpg`] : undefined;

  function run(operation: () => PromiseLike<{ error: { message: string } | null }>) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await operation();
        if (result.error) throw new Error(result.error.message);
        router.refresh();
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Could not save work proof.');
      }
    });
  }

  function configure(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const lines = String(form.get('checks') ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    run(() => createClient().rpc('configure_work_proof', {
      p_action: actionId, p_prompt: String(form.get('prompt') ?? ''), p_checks: lines,
    }));
  }

  function review(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!displayed || (!practice && !active)) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const decision = submitter?.getAttribute('value');
    if (decision !== 'approved' && decision !== 'new_proof' && decision !== 'rework') return;
    const form = new FormData(event.currentTarget);
    const matches = form.get('code') === 'yes';
    const results = checks.map((_, index) => form.get(`result-${index}`));
    const reason = String(form.get('reason') ?? '').trim();
    setError(null);
    if (decision === 'approved' && (!proofUrl || !matches || results.some((item) => item !== 'pass'))) {
      setError('Approval requires a matching code and a pass on every checklist item.');
      return;
    }
    if (decision !== 'approved' && reason.length < 3) {
      setError('Enter a reason so the worker knows what to provide or fix.');
      return;
    }
    if (practice) {
      setPractice(false);
      setPracticeResult(decisions[decision]);
      return;
    }
    run(() => createClient().rpc('review_work_proof', {
      p_action: actionId,
      p_attempt: displayed.id,
      p_decision: decision,
      p_results: results,
      p_code_visible: matches,
      p_reason: reason,
    }));
  }

  return (
    <Panel title="One-Time Work Proof">
      <div className="space-y-4">
        {canConfigure ? (
          <form onSubmit={configure} key={JSON.stringify(requirements)} className="space-y-3">
            <label className="block space-y-1 text-sm">
              <span>Proof challenge</span>
              <textarea name="prompt" className={field} required minLength={3} maxLength={500}
                defaultValue={requirements.proof_prompt ?? ''}
                placeholder="Capture the full walkway and include the C-12 location marker." />
            </label>
            <label className="block space-y-1 text-sm">
              <span>Acceptance checklist (1–6 items, one per line)</span>
              <textarea name="checks" rows={3} className={field} required maxLength={965}
                defaultValue={checks.join('\n')} />
            </label>
            <Button type="submit" disabled={busy}>Save proof requirements</Button>
          </form>
        ) : requirements.proof_prompt ? (
          <>
            <p className="text-sm">{requirements.proof_prompt}</p>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {checks.map((check, index) => <li key={index}>{check}</li>)}
            </ul>
          </>
        ) : null}

        {displayed ? (
          <div className="space-y-3 border-t border-border pt-4">
            {simulatedDemo ? <p className="text-xs font-semibold text-warning-700">Simulated evidence</p> : null}
            <p className="text-sm">
              Expected code <strong className="font-mono">{displayed.code}</strong>
              {' · '}Submitted {formatDateTime(displayed.submitted_at)}
              {displayed.decision ? ' · ' + decisions[displayed.decision] : null}
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              <section className="min-w-0 space-y-2 rounded-md border border-border p-3">
                <h3 className="text-sm font-semibold">Before · observation</h3>
                {beforeEvidence}
              </section>
              <section className="min-w-0 space-y-2 rounded-md border border-border p-3">
                <h3 className="text-sm font-semibold">After · submitted proof</h3>
                {displayed.photo_captured_at ? <p className="text-xs text-secondary">Photo {formatDateTime(displayed.photo_captured_at)}</p> : null}
                {displayed.gps_latitude != null && displayed.gps_longitude != null ? (
                  <p className="text-xs text-secondary">{formatCoords(displayed.gps_latitude, displayed.gps_longitude)}
                    {displayed.location_accuracy_m != null ? ' · ±' + Math.round(displayed.location_accuracy_m) + ' m' : ''}
                    {displayed.location_captured_at ? ' · ' + formatDateTime(displayed.location_captured_at) : ''}
                  </p>
                ) : null}
                {proofUrl ? (
                  <a href={proofUrl} target="_blank" rel="noreferrer" className="block">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={proofUrl} alt="Submitted work proof. Open full-size photo."
                      className="max-h-96 w-full rounded-md object-contain" />
                  </a>
                ) : <p className="text-sm text-secondary">Photo preview unavailable. Refresh to retry.</p>}
              </section>
            </div>
            {canPractice && displayed.decision && !active && !practice ? (
              <Button type="button" variant="secondary" onClick={() => { setPractice(true); setPracticeResult(null); setError(null); }}>
                Practice review again
              </Button>
            ) : null}
            {practiceResult ? <p role="status" className="text-sm">Practice result: {practiceResult}. The recorded decision is unchanged.</p> : null}
            {practice ? <p className="text-sm">Practice mode. Your selections will stay on this page.</p> : null}
            {((canReview && active) || (canPractice && practice)) ? (
              <form onSubmit={review} key={displayed.id} className="space-y-3">
                <label className="block space-y-1 text-sm">
                  <span>Does the photo show the expected code?</span>
                  <select name="code" className={field} defaultValue="" required>
                    <option value="" disabled>Select a result</option>
                    {proofUrl ? <option value="yes">Yes, it matches</option> : null}
                    <option value="no">Missing, different, or unreadable</option>
                  </select>
                </label>
                {checks.map((check, index) => (
                  <label key={index} className="block space-y-1 text-sm">
                    <span>{check}</span>
                    <select name={`result-${index}`} className={field} defaultValue="" required>
                      <option value="" disabled>Select a result</option>
                      {Object.entries(resultLabels).map(([value, label]) =>
                        <option key={value} value={value}>{label}</option>)}
                    </select>
                  </label>
                ))}
                <label className="block space-y-1 text-sm">
                  <span>Review note (required when returning work)</span>
                  <textarea name="reason" className={field} maxLength={2000} />
                </label>
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" value="approved" disabled={busy || !proofUrl}>Approve work</Button>
                  <Button type="submit" value="new_proof" variant="secondary" disabled={busy}>Request new proof</Button>
                  <Button type="submit" value="rework" variant="secondary" disabled={busy}>Request rework</Button>
                </div>
              </form>
            ) : null}
          </div>
        ) : null}

        {attempts.some((attempt) => attempt.decision) ? (
          <div className="space-y-2 border-t border-border pt-4">
            <h3 className="text-sm font-semibold">Proof history</h3>
            {attempts.map((attempt) => attempt.decision ? (
              <details key={attempt.id} className="rounded-md border border-border p-3 text-sm">
                <summary className="cursor-pointer">
                  {decisions[attempt.decision]} · {new Date(attempt.reviewed_at ?? attempt.submitted_at).toLocaleString()}
                </summary>
                <div className="mt-2 space-y-1">
                  <p>Code {attempt.code} · {attempt.code_visible ? 'Matched' : 'Could not confirm'}</p>
                  {attempt.results?.map((result, index) => <p key={index}>{checks[index]} · {resultLabels[result]}</p>)}
                  {attempt.reason ? <p>{attempt.reason}</p> : null}
                  {proofUrls[`${attempt.id}.jpg`] ? (
                    <a href={proofUrls[`${attempt.id}.jpg`]} target="_blank" rel="noreferrer" className="underline">
                      Open proof photo
                    </a>
                  ) : null}
                </div>
              </details>
            ) : null)}
          </div>
        ) : null}
        {error ? <p role="alert" className="text-sm text-critical-600">{error}</p> : null}
      </div>
    </Panel>
  );
}
