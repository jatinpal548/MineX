import { lazy, Suspense } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import * as q from '@/data/queries';
import type { DashboardInsights, DashboardSummary } from '@/data/core';
import { useMe } from '@/lib/auth';
import { fmtNumber, fmtRelative, fmtShortDate, titleCase } from '@/lib/format';
import { CA_STATUS, OBSERVATION_STATUS, PRIORITY, RISK, meta } from '@/lib/status';
import { EmptyState, Section, Skeleton, Tag } from '@/components/ui/primitives';
import { ColumnChart, ProportionBar } from '@/components/ui/charts';

const RiskMap = lazy(() => import('@/components/map/RiskMap'));

const TONE_COLOR: Record<string, string> = {
  critical: 'var(--color-critical)',
  high: 'var(--color-high)',
  medium: 'var(--color-medium)',
  low: 'var(--color-low)',
  info: 'var(--color-info)',
  neutral: 'var(--color-ink-3)',
  done: 'var(--color-ink)',
};

const dueText = (due: string | null) => (due ? `due ${fmtShortDate(due)}` : 'no due date');

/* ------------------------------------------------------------------ map */

export function RiskMapPanel({ mine }: { mine?: string }) {
  const me = useMe();
  const navigate = useNavigate();
  const { data, isPending } = useQuery(q.riskMap(mine));
  const only = !mine && me.mines.length === 1 ? me.mines[0] : undefined;
  const center =
    data?.center ?? (only && only.latitude != null && only.longitude != null ? { lat: only.latitude, lng: only.longitude } : null);
  const points = data?.points ?? [];
  return (
    <Section
      title="Risk map"
      actions={
        <Link to="/risk-map" search={mine ? { mine } : {}} className="text-[12px] text-ink-2 hover:text-ink">
          Open full map
        </Link>
      }
      bodyClassName="p-0"
    >
      {center ? (
        <Suspense fallback={<Skeleton className="h-[300px] w-full" />}>
          <RiskMap points={points} center={center} height={300} onOpenObservation={(id) => void navigate({ to: '/observations/$id', params: { id } })} />
        </Suspense>
      ) : (
        <EmptyState title={isPending ? 'Loading map…' : 'Select a mine to see its map.'} />
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line px-4 py-2 text-[12px] text-ink-2">
        <span>
          <span className="tabular font-medium text-ink">{fmtNumber(points.length)}</span> geo-tagged findings
        </span>
        <span>
          <span className="tabular font-medium text-ink">{fmtNumber(data?.ungeotagged.length ?? 0)}</span> without location
        </span>
      </div>
    </Section>
  );
}

/* ------------------------------------------------------- priority findings */

export function PriorityFindings({ ins }: { ins?: DashboardInsights }) {
  return (
    <Section
      title="Priority findings"
      actions={<Link to="/observations" className="text-[12px] text-ink-2 hover:text-ink">All findings</Link>}
      bodyClassName="p-0"
    >
      {!ins ? (
        <ListSkeleton />
      ) : ins.priorityFindings.length ? (
        <ul className="divide-y divide-line">
          {ins.priorityFindings.map((f) => (
            <li key={f.id}>
              <Link to="/observations/$id" params={{ id: f.id }} className="flex items-center gap-3 px-4 py-2.5 hover:bg-neutral-bg">
                <Tag tone={meta(RISK, f.risk).tone}>{meta(RISK, f.risk).label}</Tag>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{f.title}</span>
                  <span className="block truncate text-[12px] text-ink-3">
                    {[f.category, f.mineName, meta(OBSERVATION_STATUS, f.status).label, f.hasLocation ? 'Mapped' : 'No location']
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <span className="shrink-0 text-[12px] text-ink-3">{fmtRelative(f.createdAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="No open findings.">New findings from MineX Field appear here, highest risk first.</EmptyState>
      )}
    </Section>
  );
}

/* ---------------------------------------------------------- action lanes */

export function ActionPipeline({ ins }: { ins?: DashboardInsights }) {
  const lanes = [
    { key: 'unassigned', title: 'Unassigned', rows: ins?.lanes.unassigned, count: ins?.lanes.counts.unassigned, search: { status: 'open' } },
    { key: 'inProgress', title: 'In progress', rows: ins?.lanes.inProgress, count: ins?.lanes.counts.inProgress, search: { status: 'in_progress' } },
    { key: 'ready', title: 'Ready to verify', rows: ins?.lanes.readyToVerify, count: ins?.lanes.counts.readyToVerify, search: { status: 'submitted' } },
  ] as const;
  return (
    <Section title="Corrective action pipeline" bodyClassName="p-0">
      <div className="grid divide-y divide-line md:grid-cols-3 md:divide-x md:divide-y-0">
        {lanes.map((lane) => (
          <div key={lane.key} className="min-w-0">
            <Link
              to="/corrective-actions"
              search={lane.search}
              className="flex items-baseline justify-between px-4 pt-3 pb-2 hover:text-ink"
            >
              <span className="label-caps">{lane.title}</span>
              <span className="tabular text-[20px] font-semibold">{lane.count === undefined ? '–' : fmtNumber(lane.count)}</span>
            </Link>
            <ul className="space-y-px px-2 pb-2">
              {lane.rows?.length ? (
                lane.rows.map((a) => (
                  <li key={a.id}>
                    <Link to="/corrective-actions/$id" params={{ id: a.id }} className="block rounded-xs px-2 py-1.5 hover:bg-neutral-bg">
                      <span className="flex items-center gap-2">
                        <span aria-hidden className="h-3 w-1 shrink-0 rounded-[1px]" style={{ background: TONE_COLOR[meta(PRIORITY, a.priority).tone] }} />
                        <span className="truncate text-[13px]">{a.title}</span>
                      </span>
                      <span className="block truncate pl-3 text-[12px] text-ink-3">
                        {['assignee' in a && a.assignee ? a.assignee : null, dueText(a.dueDate)].filter(Boolean).join(' · ')}
                      </span>
                    </Link>
                  </li>
                ))
              ) : (
                <li className="px-2 py-1.5 text-[12px] text-ink-3">{lane.rows ? 'Nothing here.' : 'Loading…'}</li>
              )}
            </ul>
          </div>
        ))}
      </div>
    </Section>
  );
}

/* ------------------------------------------------------ recent inspections */

export function RecentInspections({ ins }: { ins?: DashboardInsights }) {
  return (
    <Section
      title="Recent inspections"
      actions={<Link to="/inspections" className="text-[12px] text-ink-2 hover:text-ink">All inspections</Link>}
      bodyClassName="p-0"
    >
      {!ins ? (
        <ListSkeleton />
      ) : ins.recentInspections.length ? (
        <ul className="divide-y divide-line">
          {ins.recentInspections.map((i) => (
            <li key={i.id}>
              <Link to="/inspections/$id" params={{ id: i.id }} className="flex items-center gap-3 px-4 py-2.5 hover:bg-neutral-bg">
                {i.risk ? <Tag tone={meta(RISK, i.risk).tone}>{meta(RISK, i.risk).label}</Tag> : <Tag>{titleCase(i.status)}</Tag>}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium">{i.title}</span>
                  <span className="block truncate text-[12px] text-ink-3">
                    {[i.inspector, i.mineName, `${i.findings} findings`, `${i.evidence} evidence`, `${i.actions} actions`, i.mapped ? 'Mapped' : null]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <span className="shrink-0 text-[12px] text-ink-3">{fmtRelative(i.at)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="No inspections yet.">Inspections submitted from MineX Field appear here in real time.</EmptyState>
      )}
    </Section>
  );
}

/* --------------------------------------------- status breakdown + volume */

export function StatusBreakdown({ ins }: { ins?: DashboardInsights }) {
  const seg = (rec: Record<string, number> | undefined, table: Record<string, { label: string; tone: string }>) =>
    Object.keys(table).map((k) => ({ key: k, label: table[k]!.label, value: rec?.[k] ?? 0, color: TONE_COLOR[table[k]!.tone] ?? 'var(--color-ink-3)' }));
  return (
    <Section title="Status breakdown">
      <div className="space-y-4">
        <div>
          <div className="label-caps mb-2">Findings</div>
          <ProportionBar label="Findings by status" segments={seg(ins?.findingStatus, OBSERVATION_STATUS)} />
        </div>
        <div>
          <div className="label-caps mb-2">Corrective actions</div>
          <ProportionBar label="Corrective actions by status" segments={seg(ins?.actionStatus, CA_STATUS)} />
        </div>
      </div>
    </Section>
  );
}

export function InspectionVolume({ ins, d }: { ins?: DashboardInsights; d: DashboardSummary }) {
  const data = (ins?.inspectionsWeekly ?? []).map((w) => ({ key: w.week, label: fmtShortDate(w.week), value: w.count }));
  const total = data.reduce((a, w) => a + w.value, 0);
  return (
    <Section title="Inspections submitted, 12 weeks" actions={<span className="text-[12px] text-ink-3">{fmtNumber(total)} total · {fmtNumber(d.inspections.submitted_7d)} this week</span>}>
      {data.length ? <ColumnChart data={data} label="Inspections submitted per week" height={110} /> : <Skeleton className="h-[110px] w-full" />}
    </Section>
  );
}

/* ------------------------------------------------------ compliance snapshot */

export function ComplianceSnapshot({ d }: { d: DashboardSummary }) {
  const c = d.compliance;
  const cells: { label: string; value: number; tone?: string; search?: Record<string, string> }[] = [
    { label: 'Requirements tracked', value: c.total },
    { label: 'Compliant', value: c.compliant, search: { status: 'compliant' } },
    { label: 'At risk', value: c.at_risk, tone: c.at_risk ? 'text-medium' : undefined, search: { status: 'at_risk' } },
    { label: 'Non-compliant', value: c.non_compliant, tone: c.non_compliant ? 'text-critical' : undefined, search: { status: 'non_compliant' } },
    { label: 'Pending review', value: c.pending_review, search: { status: 'pending_review' } },
    { label: 'Due in 30 days', value: c.due_30d },
    { label: 'Overdue', value: c.overdue, tone: c.overdue ? 'text-critical' : undefined },
  ];
  return (
    <Section
      title="Compliance snapshot"
      actions={<Link to="/compliance" className="text-[12px] text-ink-2 hover:text-ink">Register</Link>}
      bodyClassName="p-0"
    >
      <ProportionBarRow d={d} />
      <dl className="grid grid-cols-2 divide-line sm:grid-cols-4">
        {cells.map((cell) => (
          <div key={cell.label} className="border-t border-line px-4 py-2.5">
            <dt className="label-caps truncate">{cell.label}</dt>
            <dd className={`tabular mt-0.5 text-[18px] font-semibold ${cell.tone ?? ''}`}>{fmtNumber(cell.value)}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function ProportionBarRow({ d }: { d: DashboardSummary }) {
  const c = d.compliance;
  return (
    <div className="px-4 py-3">
      <ProportionBar
        label="Compliance by status"
        total={Math.max(c.total, 1)}
        segments={[
          { key: 'compliant', label: 'Compliant', value: c.compliant, color: 'var(--color-low)' },
          { key: 'at_risk', label: 'At risk', value: c.at_risk, color: 'var(--color-medium)' },
          { key: 'non', label: 'Non-compliant', value: c.non_compliant, color: 'var(--color-critical)' },
          { key: 'pending', label: 'Pending', value: c.pending_review, color: 'var(--color-ink-3)' },
        ]}
      />
    </div>
  );
}

/* ----------------------------------------------------------- AI risk signals */

export function RiskSignals({ ins }: { ins?: DashboardInsights }) {
  return (
    <Section title="Risk signals" bodyClassName="p-0">
      <div className="px-4 pt-3 pb-1 label-caps">Recurring categories (open findings)</div>
      {ins?.recurring.length ? (
        <ul className="px-4 pb-3">
          {ins.recurring.map((r) => (
            <li key={r.category} className="flex items-center gap-2 py-1 text-[13px]">
              <span aria-hidden className="size-2 shrink-0 rounded-[1px]" style={{ background: TONE_COLOR[meta(RISK, r.highest).tone] }} />
              <span className="min-w-0 flex-1 truncate">{r.category}</span>
              <span className="tabular text-ink-2">{r.count}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 pb-3 text-[12px] text-ink-3">{ins ? 'No open findings to group.' : 'Loading…'}</p>
      )}
      <div className="border-t border-line px-4 pt-3 pb-1 label-caps">Latest AI risk assessments</div>
      {ins?.aiSignals.length ? (
        <ul className="divide-y divide-line">
          {ins.aiSignals.map((a) => {
            const body = (
              <>
                <span className="flex items-center gap-2">
                  {a.risk ? <Tag tone={meta(RISK, a.risk).tone}>{meta(RISK, a.risk).label}</Tag> : null}
                  <span className="text-[12px] text-ink-3">{a.simulated ? 'Rule-based estimate' : 'AI (Groq)'} · {fmtRelative(a.at)}</span>
                </span>
                <span className="mt-1 line-clamp-2 block text-[13px] text-ink-2">{a.summary ?? 'No summary.'}</span>
              </>
            );
            return (
              <li key={a.id}>
                {a.entityId ? (
                  <Link to="/observations/$id" params={{ id: a.entityId }} className="block px-4 py-2.5 hover:bg-neutral-bg">{body}</Link>
                ) : (
                  <div className="px-4 py-2.5">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-4 pb-3 text-[12px] text-ink-3">{ins ? 'AI assessments of new findings appear here. They are advisory; inspectors confirm severity.' : 'Loading…'}</p>
      )}
    </Section>
  );
}

function ListSkeleton() {
  return (
    <div className="space-y-2 p-4">
      <Skeleton className="h-8 w-full" />
      <Skeleton className="h-8 w-full" />
      <Skeleton className="h-8 w-3/4" />
    </div>
  );
}
