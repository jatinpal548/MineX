import { useState } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { MapPin } from 'lucide-react';
import { analyzeObservation } from '@coalguard/ai/observation';
import * as q from '@/data/queries';
import type { ObservationDetail } from '@/data/core';
import { useCan } from '@/lib/auth';
import { fmtDate, fmtDateTime, fmtShortDate, shortId, titleCase } from '@/lib/format';
import { CA_STATUS, OBSERVATION_STATUS, PRIORITY, RISK, meta } from '@/lib/status';
import { Button, EmptyState, KeyValue, Mono, PageHeader, Section, Tag, buttonClass } from '@/components/ui/primitives';
import { EvidenceGrid } from '@/components/evidence/EvidenceGrid';
import { AssignDialog } from '@/components/governance/AssignDialog';

export default function ObservationDetailPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const { data: o } = useQuery(q.observation(id));
  const canAssign = useCan('corrective_action:assign');
  const [assignOpen, setAssignOpen] = useState(false);
  if (!o) return null;

  const actions = [...o.corrective_actions].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  const latest = actions[0];
  const hasOwner = actions.some((a) => a.assignee && !['verified', 'closed'].includes(a.status));
  const canOfferAssign = canAssign && !hasOwner && (!!latest || !!o.inspection) && ['open', 'action_required', 'in_progress'].includes(o.status);

  return (
    <div className="space-y-4">
      <PageHeader
        kicker={<Link to="/observations" className="hover:text-ink">Findings</Link>}
        title={o.title}
        meta={
          <>
            {o.risk ? <Tag tone={meta(RISK, o.risk).tone}>{meta(RISK, o.risk).label} risk</Tag> : <Tag>Unrated</Tag>}
            <Tag tone={meta(OBSERVATION_STATUS, o.status).tone}>{meta(OBSERVATION_STATUS, o.status).label}</Tag>
            <span>{o.mine?.name}</span>
            <span>Raised {fmtDate(o.created_at)}</span>
            <Mono>#{shortId(o.id)}</Mono>
          </>
        }
        actions={
          canOfferAssign ? (
            <Button variant="primary" onClick={() => setAssignOpen(true)}>
              Assign owner
            </Button>
          ) : latest ? (
            <Link to="/corrective-actions/$id" params={{ id: latest.id }} className={buttonClass()}>
              Open corrective action
            </Link>
          ) : null
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(320px,1fr)]">
        <div className="space-y-4">
          <Section title="What was found">
            <p className="max-w-prose text-[13.5px] leading-6 whitespace-pre-wrap text-ink">{o.description || 'No description was recorded.'}</p>
            {o.photo_exception && (
              <p className="mt-3 max-w-prose rounded-sm border border-line bg-sunken px-3 py-2 text-[12.5px] text-ink-2">
                <span className="font-medium text-ink">No photo — reason given:</span> {o.photo_exception}
              </p>
            )}
          </Section>
          <Section title={`Evidence (${o.evidence.length})`}>
            <EvidenceGrid items={o.evidence} />
          </Section>
          <AiAnalysis o={o} />
        </div>

        <div className="space-y-4">
          <Section title="Corrective actions" bodyClassName="p-0">
            {actions.length === 0 ? (
              <EmptyState title="No corrective action yet.">{canOfferAssign ? 'Assign an owner to create one.' : null}</EmptyState>
            ) : (
              <ul className="divide-y divide-line">
                {actions.map((a) => (
                  <li key={a.id}>
                    <Link to="/corrective-actions/$id" params={{ id: a.id }} className="block px-4 py-2.5 hover:bg-sunken">
                      <div className="flex items-center gap-2">
                        <Tag tone={meta(CA_STATUS, a.status).tone}>{meta(CA_STATUS, a.status).label}</Tag>
                        <Tag tone={meta(PRIORITY, a.priority).tone}>{meta(PRIORITY, a.priority).label}</Tag>
                        <span className="ml-auto tabular text-[12px] text-ink-3">due {fmtShortDate(a.due_date)}</span>
                      </div>
                      <div className="mt-1 truncate text-[13px] font-medium">{a.title}</div>
                      <div className="text-[12px] text-ink-2">{a.assignee?.full_name ?? 'Unassigned'}</div>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Section>
          <Section title="Details">
            <KeyValue
              items={[
                { label: 'Category', value: titleCase(o.category) },
                { label: 'Raised by', value: o.raiser?.full_name ?? '—' },
                { label: 'Occurred', value: fmtDateTime(o.occurred_at ?? o.created_at) },
                {
                  label: 'Source',
                  value: o.inspection ? (
                    <Link to="/inspections/$id" params={{ id: o.inspection.id }} className="link">
                      {o.inspection.title}
                    </Link>
                  ) : (
                    'Quick report from MineX Field'
                  ),
                },
                {
                  label: 'Location',
                  value:
                    o.gps_latitude != null && o.gps_longitude != null ? (
                      <Link to="/risk-map" search={{ focus: o.id }} className="inline-flex items-center gap-1 font-mono text-[12px] link">
                        <MapPin className="size-3.5" aria-hidden />
                        {o.gps_latitude.toFixed(5)}, {o.gps_longitude.toFixed(5)}
                      </Link>
                    ) : (
                      'Not geo-tagged'
                    ),
                },
              ]}
            />
          </Section>
          <Section title="History" bodyClassName="px-4 py-3">
            <Timeline o={o} />
          </Section>
        </div>
      </div>

      <AssignDialog
        open={assignOpen}
        onOpenChange={setAssignOpen}
        actionId={latest?.id}
        inspectionId={o.inspection?.id}
        observationId={o.id}
        title={o.title}
      />
    </div>
  );
}

function AiAnalysis({ o }: { o: ObservationDetail }) {
  // Stored analysis (from MineX Field / server) first; otherwise the deterministic on-device heuristic,
  // clearly labelled as simulated (legacy behaviour).
  const stored = o.ai;
  const fallback = stored
    ? null
    : analyzeObservation({ title: o.title, description: o.description, category: o.category, mineType: o.mine?.mine_type ?? null });
  const risk = stored?.risk ?? fallback?.risk ?? null;
  const confidence = stored?.confidence ?? fallback?.confidence ?? null;
  const summary = stored?.summary ?? fallback?.rationale ?? null;
  const recs = (Array.isArray(stored?.recommendations) ? (stored!.recommendations as string[]) : fallback?.recommendations) ?? [];
  const simulated = !stored || stored.output?.simulated === true || stored.provider === 'on-device-heuristic' || stored.provider === 'coalguard-heuristic';
  const consequence = (stored?.output?.consequence as string | undefined) ?? fallback?.consequence;

  return (
    <Section
      title="Risk analysis"
      actions={simulated ? <Tag tone="medium">Simulated analysis</Tag> : <span className="text-[12px] text-ink-3">{stored?.provider} {stored?.model}</span>}
    >
      <div className="flex flex-wrap items-center gap-3 text-[13px]">
        {risk && <Tag tone={meta(RISK, risk).tone}>{meta(RISK, risk).label}</Tag>}
        {confidence != null && <span className="tabular text-ink-2">Confidence {(confidence * 100).toFixed(0)}%</span>}
      </div>
      {summary && <p className="mt-2 max-w-prose text-[13px] leading-6 text-ink">{summary}</p>}
      {consequence && (
        <p className="mt-2 max-w-prose text-[13px] leading-6 text-ink-2">
          <span className="font-medium text-ink">Likely consequence:</span> {consequence}
        </p>
      )}
      {recs.length > 0 && (
        <ol className="mt-3 list-decimal space-y-1 pl-5 text-[13px] text-ink">
          {recs.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ol>
      )}
      {simulated && <p className="mt-3 text-[12px] text-ink-3">Produced by the deterministic risk heuristic, not a live model. Use it as a prompt for judgement, not a decision.</p>}
    </Section>
  );
}

function Timeline({ o }: { o: ObservationDetail }) {
  const events: { at: string; label: string }[] = [{ at: o.created_at, label: `Finding raised by ${o.raiser?.full_name ?? 'field user'}` }];
  for (const a of o.corrective_actions) {
    events.push({ at: a.created_at, label: 'Corrective action created' });
    if (a.assigned_at) events.push({ at: a.assigned_at, label: `Assigned to ${a.assignee?.full_name ?? 'owner'}` });
    if (a.submitted_at) events.push({ at: a.submitted_at, label: 'Work submitted for verification' });
    if (a.verified_at) events.push({ at: a.verified_at, label: 'Verified and closed' });
  }
  events.sort((a, b) => a.at.localeCompare(b.at));
  return (
    <ol className="space-y-2.5">
      {events.map((e, i) => (
        <li key={i} className="grid grid-cols-[104px_1fr] gap-3 text-[12.5px]">
          <span className="tabular text-ink-3">{fmtDateTime(e.at)}</span>
          <span className="text-ink">{e.label}</span>
        </li>
      ))}
    </ol>
  );
}
