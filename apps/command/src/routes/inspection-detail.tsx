import { useMemo } from 'react';
import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import * as q from '@/data/queries';
import type { InspectionDetail } from '@/data/core';
import { useCan } from '@/lib/auth';
import { fmtDateTime, fmtNumber, shortId } from '@/lib/format';
import { CA_STATUS, INSPECTION_STATUS, OBSERVATION_STATUS, RISK, meta } from '@/lib/status';
import { EmptyState, KeyValue, Mono, PageHeader, Section, Tag } from '@/components/ui/primitives';
import { EvidenceGrid } from '@/components/evidence/EvidenceGrid';
import { IssueAssignment, type AssignableIssue } from '@/components/governance/IssueAssignment';

const ASSIGNABLE = ['open', 'assigned', 'in_progress', 'rejected', 'overdue'];

export default function InspectionDetailPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const { data: i } = useQuery(q.inspection(id));
  const canAssign = useCan('corrective_action:assign');

  const issues = useMemo<AssignableIssue[]>(() => {
    if (!i) return [];
    return i.observations
      .filter((o) => {
        const latest = [...o.corrective_actions].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
        // Legacy rule: an open finding with no action, or whose latest action can still be (re)assigned and has no owner.
        return latest ? ASSIGNABLE.includes(latest.status) && !latest.assigned_to : ['open', 'action_required', 'in_progress'].includes(o.status);
      })
      .map((o) => ({ id: o.id, title: o.title, risk: o.risk, requiredSkill: o.required_skill, category: o.category, assigneeName: null }));
  }, [i]);

  if (!i) return null;

  const counts = { ok: 0, not_ok: 0, na: 0, unanswered: 0 };
  for (const it of i.items) counts[(it.response as keyof typeof counts) ?? 'unanswered'] = (counts[(it.response as keyof typeof counts) ?? 'unanswered'] ?? 0) + 1;

  return (
    <div className="space-y-4">
      <PageHeader
        kicker={<Link to="/inspections" className="hover:text-ink">Inspections</Link>}
        title={i.title}
        meta={
          <>
            <Tag tone={meta(INSPECTION_STATUS, i.status).tone}>{meta(INSPECTION_STATUS, i.status).label}</Tag>
            {i.overall_risk && <Tag tone={meta(RISK, i.overall_risk).tone}>{meta(RISK, i.overall_risk).label} overall risk</Tag>}
            <span>{i.template?.name}</span>
            <span>{i.inspector?.full_name}</span>
            <Mono>#{shortId(i.id)}</Mono>
          </>
        }
      />

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)]">
        <div className="space-y-4">
          <Section title={`Findings (${i.observations.length})`} bodyClassName="p-0">
            {i.observations.length === 0 ? (
              <EmptyState title="No findings were raised in this inspection." />
            ) : (
              <ul className="divide-y divide-line">
                {i.observations.map((o) => {
                  const ca = [...o.corrective_actions].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
                  return (
                    <li key={o.id} className="px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        {o.risk && <Tag tone={meta(RISK, o.risk).tone}>{meta(RISK, o.risk).label}</Tag>}
                        <Link to="/observations/$id" params={{ id: o.id }} className="min-w-0 flex-1 truncate text-[13px] font-medium hover:underline">
                          {o.title}
                        </Link>
                        <Tag tone={meta(OBSERVATION_STATUS, o.status).tone}>{meta(OBSERVATION_STATUS, o.status).label}</Tag>
                      </div>
                      <div className="mt-1 flex flex-wrap gap-x-4 text-[12px] text-ink-2">
                        <span>{fmtNumber(o.evidence[0]?.count ?? 0)} evidence</span>
                        {o.photo_exception && <span>No photo: {o.photo_exception}</span>}
                        {ca && (
                          <Link to="/corrective-actions/$id" params={{ id: ca.id }} className="hover:text-ink">
                            Action: {meta(CA_STATUS, ca.status).label}
                            {ca.assignee?.full_name ? ` · ${ca.assignee.full_name}` : ''}
                          </Link>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </Section>

          {canAssign && (
            <Section title="Assign inspection issues" bodyClassName="p-0">
              <IssueAssignment inspectionId={i.id} issues={issues} />
            </Section>
          )}

          <Checklist i={i} counts={counts} />
          <Section title={`Evidence (${i.evidence.length})`}>
            <EvidenceGrid items={i.evidence} />
          </Section>
        </div>

        <div className="space-y-4">
          <Section title="Details">
            <KeyValue
              items={[
                { label: 'Mine', value: [i.mine?.name, i.mine?.region?.name, i.mine?.region?.subsidiary?.name].filter(Boolean).join(' · ') },
                { label: 'Template', value: i.template?.name ?? '—' },
                { label: 'Inspector', value: [i.inspector?.full_name, i.inspector?.employee_code].filter(Boolean).join(' · ') || '—' },
                { label: 'Started', value: fmtDateTime(i.started_at) },
                { label: 'Submitted', value: fmtDateTime(i.submitted_at) },
                { label: 'Closed', value: fmtDateTime(i.closed_at) },
                {
                  label: 'Location',
                  value:
                    i.gps_latitude != null && i.gps_longitude != null ? (
                      <span className="font-mono text-[12px]">
                        {i.title.startsWith('[Simulated] ') && <span className="mr-1 font-sans text-high">Simulated</span>}
                        {i.gps_latitude.toFixed(5)}, {i.gps_longitude.toFixed(5)}
                        {i.location_accuracy_m != null ? ` ±${Math.round(i.location_accuracy_m)} m` : ''}
                      </span>
                    ) : (
                      'Not recorded'
                    ),
                },
              ]}
            />
          </Section>
          {i.summary && (
            <Section title="Inspector summary">
              <p className="text-[13px] leading-6 whitespace-pre-wrap">{i.summary}</p>
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}

function Checklist({ i, counts }: { i: InspectionDetail; counts: Record<string, number> }) {
  const sections = new Map<string, InspectionDetail['items']>();
  for (const it of i.items) {
    const key = it.section || 'General';
    sections.set(key, [...(sections.get(key) ?? []), it]);
  }
  return (
    <Section
      title={`Checklist (${i.items.length})`}
      actions={
        <span className="tabular text-[12px] text-ink-2">
          {counts.ok ?? 0} OK · <span className={counts.not_ok ? 'font-medium text-critical' : ''}>{counts.not_ok ?? 0} not OK</span> · {counts.na ?? 0} N/A
        </span>
      }
      bodyClassName="p-0"
    >
      {i.items.length === 0 ? (
        <EmptyState title="No checklist answers were synced for this inspection." />
      ) : (
        [...sections.entries()].map(([name, items]) => (
          <div key={name}>
            <div className="border-y border-line bg-sunken px-4 py-1.5 text-[11.5px] font-semibold text-ink-3 first:border-t-0">{name}</div>
            <ul className="divide-y divide-line">
              {items.map((it) => (
                <li key={it.id} className="grid grid-cols-[64px_1fr] gap-3 px-4 py-2 text-[13px]">
                  <span>
                    {it.response === 'ok' ? <Tag tone="done">OK</Tag> : it.response === 'not_ok' ? <Tag tone="critical">Not OK</Tag> : it.response === 'na' ? <Tag>N/A</Tag> : <span className="text-ink-3">—</span>}
                  </span>
                  <span>
                    {it.prompt}
                    {it.notes && <span className="mt-0.5 block text-[12px] text-ink-2">{it.notes}</span>}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
    </Section>
  );
}
