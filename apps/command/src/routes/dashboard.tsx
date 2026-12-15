import type { ReactNode } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight } from 'lucide-react';
import * as q from '@/data/queries';
import type { DashboardSummary } from '@/data/core';
import { useCan, useMe } from '@/lib/auth';
import { fmtDate, fmtNumber, fmtRelative, fmtShortDate, titleCase } from '@/lib/format';
import { PRIORITY, RISK, meta } from '@/lib/status';
import { EmptyState, ErrorState, MetricStrip, PageHeader, Section, Tag } from '@/components/ui/primitives';
import { ProportionBar, STATUS_COLORS, TrendChart } from '@/components/ui/charts';
import {
  ActionPipeline,
  ComplianceSnapshot,
  InspectionVolume,
  PriorityFindings,
  RecentInspections,
  RiskMapPanel,
  RiskSignals,
  StatusBreakdown,
} from '@/components/dashboard/Insights';

/**
 * Overview. One RPC (dashboard_summary) returns every figure and the attention queue; activity loads
 * alongside. Every figure links to the filtered list that explains it. No decorative charts: the trend
 * answers "are we closing findings as fast as we raise them?".
 */
export default function DashboardPage() {
  const { mine } = useSearch({ strict: false }) as { mine?: string };
  const me = useMe();
  const summary = useQuery(q.dashboard(mine));
  const activity = useQuery(q.recentActivity(mine));
  const insights = useQuery(q.dashboardInsights(mine)).data;
  const mineName = mine ? me.mines.find((m) => m.id === mine)?.name : null;

  if (summary.error) return <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />;
  const d = summary.data;
  if (!d) return null; // the route loader guarantees data; pending UI is handled by the router.

  return (
    <div className="space-y-4">
      <PageHeader
        kicker={mineName ?? me.scopeLabel}
        title="Overview"
        meta={<span className="text-ink-3">Updated {fmtRelative(d.generated_at)}</span>}
      />
      <Headline d={d} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <AttentionQueue d={d} />
        <div className="space-y-4">
          <RiskComposition d={d} />
          <ClosureTrend d={d} />
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <PriorityFindings ins={insights} />
        <RiskMapPanel mine={mine} />
      </div>
      <ActionPipeline ins={insights} />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <RecentInspections ins={insights} />
        <div className="space-y-4">
          <InspectionVolume ins={insights} d={d} />
          <StatusBreakdown ins={insights} />
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <ComplianceSnapshot d={d} />
        <RiskSignals ins={insights} />
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <Section title="Recent governance activity" bodyClassName="p-0">
          {activity.data?.length ? (
            <ul className="divide-y divide-line">
              {activity.data.map((a) => (
                <li key={a.id} className="flex items-baseline gap-3 px-4 py-2 text-[13px]">
                  <span className="tabular w-16 shrink-0 text-[12px] text-ink-3">{fmtRelative(a.created_at)}</span>
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium">{a.actor?.full_name ?? 'System'}</span>{' '}
                    <span className="text-ink-2">{describeAction(a.action)}</span>
                  </span>
                  {a.entity_type === 'corrective_action' && a.entity_id && (
                    <Link to="/corrective-actions/$id" params={{ id: a.entity_id }} className="shrink-0 text-[12px] text-ink-2 hover:text-ink">
                      Open
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState title={activity.isPending ? 'Loading activity…' : 'No governance activity recorded yet.'} />
          )}
        </Section>
        <OperationsHealth d={d} />
      </div>
    </div>
  );
}

function Headline({ d }: { d: DashboardSummary }) {
  return (
    <MetricStrip
      items={[
        {
          label: 'Open findings',
          value: fmtNumber(d.findings.open),
          hint: `${fmtNumber(d.findings.raised_7d)} raised in 7 days`,
        },
        {
          label: 'Critical open',
          value: fmtNumber(d.findings.open_critical),
          tone: d.findings.open_critical > 0 ? 'critical' : undefined,
          hint: `${fmtNumber(d.findings.open_high)} high`,
        },
        {
          label: 'Actions overdue',
          value: fmtNumber(d.actions.overdue),
          tone: d.actions.overdue > 0 ? 'critical' : undefined,
          hint: `${fmtNumber(d.actions.due_7d)} due in 7 days`,
        },
        {
          label: 'Awaiting verification',
          value: fmtNumber(d.actions.awaiting_verification),
          tone: d.actions.awaiting_verification > 0 ? 'medium' : undefined,
          hint: `${fmtNumber(d.actions.unassigned)} unassigned`,
        },
        {
          label: 'Verified (30 days)',
          value: fmtNumber(d.actions.verified_30d),
          hint: `${fmtNumber(d.inspections.submitted_7d)} inspections this week`,
        },
        {
          label: 'Urgent unacknowledged',
          value: fmtNumber(d.urgent_unacknowledged),
          tone: d.urgent_unacknowledged > 0 ? 'critical' : undefined,
          hint: 'Field urgent reports',
        },
      ]}
    />
  );
}

/** What needs a decision now, ordered by consequence. */
function AttentionQueue({ d }: { d: DashboardSummary }) {
  const canActions = useCan('corrective_action:read');
  const canUrgent = useCan('corrective_action:assign');
  const { urgent, awaiting_verification, overdue, unassigned_critical } = d.attention;
  const empty = !urgent.length && !awaiting_verification.length && !overdue.length && !unassigned_critical.length;

  return (
    <Section title="Needs attention" bodyClassName="p-0">
      {empty ? (
        <EmptyState title="Nothing is waiting on a decision.">No urgent reports, overdue work or unassigned critical findings in this scope.</EmptyState>
      ) : (
        <div className="divide-y divide-line">
          {canUrgent && urgent.length > 0 && (
            <Group title="Urgent field reports" count={d.urgent_unacknowledged} to="/urgent-reports">
              {urgent.map((u) => (
                <Row key={u.id} to="/urgent-reports" title={u.title} right={<span className="text-[12px] text-ink-3">{fmtRelative(u.reported_at)}</span>} tag={<Tag tone="critical">Urgent</Tag>} />
              ))}
            </Group>
          )}
          {canActions && awaiting_verification.length > 0 && (
            <Group title="Awaiting your verification" count={d.actions.awaiting_verification} to="/corrective-actions" search={{ status: 'submitted' }}>
              {awaiting_verification.map((a) => (
                <Row
                  key={a.id}
                  to="/corrective-actions/$id"
                  params={{ id: a.id }}
                  title={a.title}
                  tag={<Tag tone={meta(PRIORITY, a.priority).tone}>{meta(PRIORITY, a.priority).label}</Tag>}
                  right={<span className="text-[12px] text-ink-3">submitted {fmtRelative(a.submitted_at)}</span>}
                />
              ))}
            </Group>
          )}
          {canActions && overdue.length > 0 && (
            <Group title="Overdue corrective actions" count={d.actions.overdue} to="/corrective-actions" search={{ due: 'overdue' }}>
              {overdue.map((a) => (
                <Row
                  key={a.id}
                  to="/corrective-actions/$id"
                  params={{ id: a.id }}
                  title={a.title}
                  tag={<Tag tone={meta(PRIORITY, a.priority).tone}>{meta(PRIORITY, a.priority).label}</Tag>}
                  right={<span className="tabular text-[12px] font-medium text-critical">due {fmtShortDate(a.due_date)}</span>}
                />
              ))}
            </Group>
          )}
          {unassigned_critical.length > 0 && (
            <Group title="Critical and high findings without an owner" count={unassigned_critical.length} to="/observations" search={{ risk: 'critical' }}>
              {unassigned_critical.map((o) => (
                <Row
                  key={o.id}
                  to="/observations/$id"
                  params={{ id: o.id }}
                  title={o.title}
                  tag={<Tag tone={meta(RISK, o.risk).tone}>{meta(RISK, o.risk).label}</Tag>}
                  right={<span className="text-[12px] text-ink-3">{fmtDate(o.created_at)}</span>}
                />
              ))}
            </Group>
          )}
        </div>
      )}
    </Section>
  );
}

function Group({ title, count, to, search, children }: { title: string; count: number; to: string; search?: Record<string, string>; children: ReactNode }) {
  return (
    <div className="py-1.5">
      <div className="flex items-center justify-between px-4 py-1.5">
        <h3 className="text-[12px] font-semibold text-ink-2">
          {title} <span className="tabular font-normal text-ink-3">· {fmtNumber(count)}</span>
        </h3>
        <Link to={to} search={search} className="inline-flex items-center gap-0.5 text-[12px] text-ink-2 hover:text-ink">
          View all <ArrowUpRight className="size-3" aria-hidden />
        </Link>
      </div>
      <ul>{children}</ul>
    </div>
  );
}

function Row({ to, params, title, tag, right }: { to: string; params?: Record<string, string>; title: string; tag?: ReactNode; right?: ReactNode }) {
  return (
    <li>
      <Link to={to} params={params} className="flex items-center gap-3 px-4 py-1.5 text-[13px] hover:bg-sunken">
        {tag}
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {right}
      </Link>
    </li>
  );
}

function RiskComposition({ d }: { d: DashboardSummary }) {
  const f = d.findings;
  return (
    <Section title="Open findings by risk" actions={<Link to="/observations" className="text-[12px] text-ink-2 hover:text-ink">All findings</Link>}>
      <ProportionBar
        label="Open findings by risk level"
        segments={[
          { key: 'critical', label: 'Critical', value: f.open_critical, color: STATUS_COLORS.critical },
          { key: 'high', label: 'High', value: f.open_high, color: STATUS_COLORS.high },
          { key: 'medium', label: 'Medium', value: f.open_medium, color: STATUS_COLORS.medium },
          { key: 'low', label: 'Low', value: f.open_low, color: STATUS_COLORS.low },
        ]}
      />
    </Section>
  );
}

function ClosureTrend({ d }: { d: DashboardSummary }) {
  const raised = d.trend.reduce((a, t) => a + t.raised, 0);
  const closed = d.trend.reduce((a, t) => a + t.closed, 0);
  return (
    <Section title="Findings raised vs actions closed, 12 weeks">
      <TrendChart
        label="Weekly findings raised and corrective actions closed over the last 12 weeks"
        points={d.trend.map((t) => ({ key: t.week, label: fmtShortDate(t.week), values: [t.raised, t.closed] }))}
        series={[
          { label: `Raised (${fmtNumber(raised)})`, color: 'var(--color-high)' },
          { label: `Closed (${fmtNumber(closed)})`, color: 'var(--color-ink)' },
        ]}
      />
    </Section>
  );
}

function OperationsHealth({ d }: { d: DashboardSummary }) {
  const canCompliance = useCan('compliance:read');
  const canEquipment = useCan('equipment:read');
  const rows = [
    canCompliance && {
      label: 'Compliance',
      value: `${fmtNumber(d.compliance.compliant)} of ${fmtNumber(d.compliance.total)} compliant`,
      flag: d.compliance.overdue > 0 ? `${d.compliance.overdue} overdue` : d.compliance.due_30d > 0 ? `${d.compliance.due_30d} due in 30 days` : null,
      tone: d.compliance.overdue > 0 ? ('critical' as const) : ('medium' as const),
      to: '/compliance',
    },
    canEquipment && {
      label: 'Equipment',
      value: `${fmtNumber(d.equipment.operational)} of ${fmtNumber(d.equipment.total)} operational`,
      flag: d.equipment.down > 0 ? `${d.equipment.down} down` : null,
      tone: 'high' as const,
      to: '/mine-operations',
    },
    canEquipment && {
      label: 'Environmental breaches',
      value: `${fmtNumber(d.env_breaches_7d)} in 7 days`,
      flag: d.env_breaches_7d > 0 ? 'Threshold exceeded' : null,
      tone: 'critical' as const,
      to: '/mine-operations',
    },
    {
      label: 'Corrective actions',
      value: Object.entries(d.actions.by_status)
        .filter(([, n]) => n > 0)
        .map(([s, n]) => `${fmtNumber(n)} ${titleCase(s).toLowerCase()}`)
        .slice(0, 3)
        .join(' · ') || 'None',
      flag: null,
      tone: 'neutral' as const,
      to: '/corrective-actions',
    },
  ].filter(Boolean) as { label: string; value: string; flag: string | null; tone: 'critical' | 'high' | 'medium' | 'neutral'; to: string }[];

  return (
    <Section title="Operations health" bodyClassName="p-0">
      <ul className="divide-y divide-line">
        {rows.map((r) => (
          <li key={r.label}>
            <Link to={r.to} className="flex items-center gap-3 px-4 py-2.5 text-[13px] hover:bg-sunken">
              <span className="w-40 shrink-0 text-ink-2">{r.label}</span>
              <span className="tabular min-w-0 flex-1 truncate">{r.value}</span>
              {r.flag && <Tag tone={r.tone}>{r.flag}</Tag>}
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}

const ACTION_LABELS: Record<string, string> = {
  'corrective_action.assigned': 'assigned a corrective action',
  'corrective_action.progress': 'updated a corrective action',
  'corrective_action.status': 'changed an action status',
  'corrective_action.note': 'added a progress note',
  'corrective_action.submitted': 'submitted work for verification',
  'corrective_action.verified': 'verified and closed an action',
  'corrective_action.rejected': 'returned an action for rework',
  'corrective_action.evidence_added': 'attached closure evidence',
  'corrective_action.proof_submitted': 'submitted work proof',
  'corrective_action.proof_reviewed': 'reviewed work proof',
};
export function describeAction(action: string): string {
  return ACTION_LABELS[action] ?? action.replace(/[._]/g, ' ');
}
