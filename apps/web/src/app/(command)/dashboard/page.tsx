import { Suspense } from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import {
  Activity, CalendarClock, ChevronRight, Circle, CircleCheck, ClipboardCheck, Diamond,
  Gauge, Map as MapIcon, ShieldAlert, Triangle, Wind, Wrench,
} from 'lucide-react';
import { getCommandContext } from '@/lib/data/context';
import { getVerifiedUser } from '@/lib/auth';
import { getDashboardData, getDashboardOverview } from '@/lib/data/dashboard';
import { RISK_META } from '@/lib/status';
import type { CorrectiveActionStatus, RiskLevel } from '@coalguard/types';
import { Panel } from '@/components/ui/panel';
import { ParamSelect } from '@/components/ui/param-select';
import { EmptyState } from '@/components/ui/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import {
  CorrectiveActionStatusChart, InspectionTrendChart, ObservationStatusChart, RiskDistributionChart,
} from '@/components/charts/lazy-charts';
import { ActivityTimeline } from '@/components/command/activity-timeline';
import { AiRiskInsights } from '@/components/command/ai-risk-insights';
import { AiRiskIntelligence } from '@/components/command/ai-risk-intelligence';
import { MineRiskMap } from '@/components/command/mine-risk-map';
import { MineTwin } from '@/components/three/mine-twin';

export const metadata: Metadata = { title: 'Command Center' };
export const dynamic = 'force-dynamic';

type Can = (p: string) => boolean;

const RISK_MARK = {
  critical: { icon: Diamond, color: 'text-critical-600', badge: 'bg-critical-bg text-critical-700' },
  high: { icon: Triangle, color: 'text-high-risk-600', badge: 'bg-high-risk-bg text-high-risk-700' },
  medium: { icon: Circle, color: 'text-warning-600', badge: 'bg-warning-bg text-warning-700' },
  low: { icon: Circle, color: 'text-safe-600', badge: 'bg-safe-bg text-safe-700' },
};

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const requestedMine = typeof sp.mine === 'string' ? sp.mine : undefined;
  if (!requestedMine) {
    void getVerifiedUser().then((user) => user && getDashboardData()).catch(() => {
      // The rendered dashboard awaits the same memoized result via its boundary.
    });
  }
  const context = await getCommandContext();
  if (!context) return null;
  const perms = new Set<string>(context.user.permissions);
  const can: Can = (permission) => perms.has(permission);
  const activeMine = context.mines.find((mine) => mine.id === requestedMine);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-sans text-[clamp(2.1rem,3.3vw,3rem)] font-extrabold leading-tight tracking-[-0.045em]">Mine overview</h1>
        {context.mines.length > 1 ? (
          <ParamSelect paramKey="mine" allLabel={context.canSeeAllMines ? 'All mines' : 'All mines in scope'}
            options={context.mines.map((mine) => ({ value: mine.id, label: mine.name }))} />
        ) : null}
      </div>
      <Suspense fallback={<Skeleton className="h-24 w-full rounded-lg" />}>
        <OverviewMetrics mineId={activeMine?.id} />
      </Suspense>
      <Suspense fallback={<Skeleton className="h-[410px] w-full rounded-lg" />}>
        <OperationsOverview mineId={activeMine?.id} can={can} />
      </Suspense>
    </div>
  );
}

async function OverviewMetrics({ mineId }: { mineId?: string }) {
  const { kpis, escalation, cas } = await getDashboardOverview(mineId);
  const metrics = [
    { label: 'Open findings', value: kpis.openObservations, icon: ClipboardCheck, color: 'text-[#0e4f2f]' },
    { label: 'Critical risks', value: escalation.critical, icon: ShieldAlert, color: 'text-critical-600' },
    { label: 'Actions due', value: escalation.overdue + escalation.dueSoon, icon: CalendarClock, color: 'text-high-risk-600' },
    { label: 'Verified closures', value: cas.filter((action) => action.status === 'verified' || action.status === 'closed').length, icon: CircleCheck, color: 'text-[#0e4f2f]' },
  ];
  return (
    <dl className="cg-card grid grid-cols-2 gap-y-3 py-3 sm:grid-cols-4">
      {metrics.map(({ label, value, icon: Icon, color }, index) => (
        <div key={label} className={`flex items-center gap-3 px-3 sm:gap-4 sm:px-5 ${index % 2 ? 'border-l' : index === 2 ? 'sm:border-l' : ''}`}>
          <Icon aria-hidden className={`h-7 w-7 shrink-0 sm:h-9 sm:w-9 ${color}`} strokeWidth={1.8} />
          <div>
            <dt title={label === 'Actions due' ? 'Overdue or due within seven days' : undefined} className="text-sm font-semibold leading-tight">{label}</dt>
            <dd className={`mt-0.5 text-4xl font-bold leading-none tabular-nums ${color}`}>{value}</dd>
          </div>
        </div>
      ))}
    </dl>
  );
}

async function OperationsOverview({ mineId, can }: { mineId?: string; can: Can }) {
  const [data, { cas }] = await Promise.all([getDashboardData({ mineId }), getDashboardOverview(mineId)]);
  const { riskMap } = data;
  const mineQuery = mineId ? `?mine=${encodeURIComponent(mineId)}` : '';
  const lanes: { title: string; matches: (action: Record<string, unknown>) => boolean; shade: string }[] = [
    { title: 'Unassigned', matches: (action) => action.status === 'open' && !action.assigned_to, shade: 'bg-surface-muted' },
    { title: 'In progress', matches: (action) => (['assigned', 'in_progress', 'overdue', 'rejected'] as CorrectiveActionStatus[]).includes(action.status as CorrectiveActionStatus), shade: 'bg-[#dce8d3]' },
    { title: 'Ready to verify', matches: (action) => action.status === 'submitted', shade: 'bg-[#d1e3c7]' },
  ];
  return (
    <>
      <div className="grid gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <section aria-label="Mine risk map" className="relative isolate min-w-0 overflow-hidden rounded-lg bg-[#0d3424]">
          {riskMap.center ? (
            <MineRiskMap key={mineId ?? 'all'} center={riskMap.center} points={riskMap.points} height={410} survey />
          ) : (
            <div className="grid min-h-[280px] place-items-center px-6 text-center text-sm text-white">No mapped mine or geo-tagged findings for this scope.</div>
          )}
          <div className="pointer-events-none absolute right-3 top-3 z-[500] rounded-md border border-white/40 bg-[#0a3023]/95 p-3 text-xs text-[#f8f5ec]">
            <h2 className="mb-2 font-semibold">Risk legend</h2>
            <ul className="space-y-1.5">
              {(Object.keys(RISK_MARK) as RiskLevel[]).map((risk) => {
                const Icon = RISK_MARK[risk].icon;
                const color = { critical: '#ef7968', high: '#ffb447', medium: '#e6cd76', low: '#a3d68f' }[risk];
                return <li key={risk} className="flex items-center gap-2"><Icon className="h-3.5 w-3.5" fill={color} color={color} />{RISK_META[risk].label} risk</li>;
              })}
            </ul>
          </div>
          {can('observation:read') ? <Link href={`/risk-map${mineQuery}`} className="absolute bottom-7 left-3 z-[500] rounded border border-white/40 bg-[#0a3023] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#175737]">View full map <span aria-hidden>→</span></Link> : null}
        </section>

        <section className="cg-card flex min-w-0 flex-col gap-2.5 p-3">
          <h2 className="font-sans text-2xl font-extrabold tracking-tight">Priority findings</h2>
          {data.priorityFindings.length ? data.priorityFindings.slice(0, 3).map((finding) => {
            const mark = RISK_MARK[finding.risk];
            const Icon = mark.icon;
            const details = [finding.category, finding.mineName].filter(Boolean).join(' · ');
            const content = <>
              <div className="shrink-0 border-r border-border pr-3"><Icon aria-hidden className={`h-6 w-6 ${mark.color}`} strokeWidth={2} /></div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold leading-snug">{finding.title}</p>
                {details ? <p className="mt-1 truncate text-xs text-secondary">{details}</p> : null}
              </div>
              <span className={`rounded-md px-2 py-1 text-xs font-semibold ${mark.badge}`}>{RISK_META[finding.risk].label}</span>
            </>;
            const rowClass = 'flex min-h-24 items-center gap-2 rounded-md border border-border p-3';
            return can('observation:read') ? (
              <Link key={finding.id} href={`/observations/${finding.id}`} className={`${rowClass} hover:bg-surface-muted`}>
                {content}<ChevronRight aria-hidden className="h-4 w-4 shrink-0" />
              </Link>
            ) : <div key={finding.id} className={rowClass}>{content}</div>;
          }) : <EmptyState icon={MapIcon} title="No priority findings" compact />}
        </section>
      </div>

      {can('corrective_action:read') ? (
        <section aria-labelledby="corrective-action-heading" className="cg-card space-y-3 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="corrective-action-heading" className="font-sans text-2xl font-extrabold tracking-tight">Corrective actions</h2>
            <Link href={`/corrective-actions${mineQuery}`} className="text-sm font-semibold text-accent-600 hover:underline">Manage actions <span aria-hidden>→</span></Link>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {lanes.map(({ title, matches, shade }) => {
              const actions = cas.filter(matches);
              return (
                <div key={title} className="min-w-0 overflow-hidden rounded-lg border border-border">
                  <h3 className={`px-3 py-2 font-sans text-sm font-bold ${shade}`}>{title} ({actions.length})</h3>
                  <div className="space-y-2 p-2">
                    {actions.length ? actions.slice(0, 2).map((action) => {
                      const risk = (action.priority ?? 'low') as RiskLevel;
                      const mark = RISK_MARK[risk];
                      return (
                        <Link key={action.id as string} href={`/corrective-actions/${action.id}`} className="flex min-h-14 items-center gap-2 rounded-md border border-border px-2.5 py-2 hover:bg-surface-muted">
                          <ClipboardCheck aria-hidden className="h-4 w-4 shrink-0 text-secondary" />
                          <span className="min-w-0 flex-1 text-sm font-semibold">{action.title as string}</span>
                          <span className={`shrink-0 rounded-md px-2 py-1 text-xs font-semibold ${mark.badge}`}>{RISK_META[risk].label}</span>
                        </Link>
                      );
                    }) : <p className="px-2 py-3 text-xs text-secondary">No actions</p>}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : null}

      {can('inspection:read') && data.recentInspections.length ? (
        <section className="cg-card space-y-3 p-4" aria-label="Recent inspections">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xl font-bold">Recent inspections</h2>
            <Link href={`/inspections${mineQuery}`} className="text-sm font-semibold text-accent-600 hover:underline">All inspections</Link>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {data.recentInspections.map((inspection) => (
              <Link key={inspection.id} href={`/inspections/${inspection.id}`} className="rounded-md border border-border px-3 py-2 hover:bg-surface-muted">
                <div className="flex flex-wrap justify-between gap-1.5">
                  <p className="text-sm font-semibold">{inspection.title}</p>
                  {inspection.risk ? <span className={`rounded px-2 py-0.5 text-xs ${RISK_MARK[inspection.risk].badge}`}>{RISK_META[inspection.risk].label}</span> : null}
                </div>
                <p className="text-xs text-secondary">
                  {[inspection.mineName, `${inspection.findings} findings`, `${inspection.evidence} evidence`,
                    `${inspection.actions} actions`, inspection.hasLocation ? 'Mapped' : null].filter(Boolean).join(' · ')}
                </p>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
      <Details data={data} can={can} />
    </>
  );
}

function Details({ data, can }: { data: Awaited<ReturnType<typeof getDashboardData>>; can: Can }) {
  const { aiInsights, intel, compliance, ops, riskMap } = data;
  const complianceOpen = compliance.atRisk + compliance.nonCompliant + compliance.overdue;
  const operational = ops.operational;
  return (
    <details className="cg-card">
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Analytics and field activity</summary>
      <div className="space-y-4 px-4 pb-4">
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="AI Risk Intelligence"><AiRiskIntelligence signals={intel.signals} recurring={intel.recurringCategories} /></Panel>
          <Panel title="AI Risk Insights"><AiRiskInsights insights={aiInsights} /></Panel>
        </div>
      {/* compliance snapshot + operational health */}
      <section className="grid gap-4 lg:grid-cols-5">
        <Panel
          title="Compliance Snapshot"
          description="Statutory register for this scope"
          className="lg:col-span-2"
        >
          <div className="grid grid-cols-2 gap-3">
            {[
              { l: 'Requirements', v: compliance.total, c: 'text-primary' },
              { l: 'Compliant', v: compliance.compliant, c: 'text-safe-600' },
              { l: 'Due soon', v: compliance.dueSoon, c: 'text-warning-600' },
              { l: 'Overdue / at risk', v: complianceOpen, c: 'text-critical-600' },
            ].map((x) => (
              <div key={x.l} className="rounded-md border border-border p-3">
                <p className="cg-label">{x.l}</p>
                <p className={`mt-1 text-2xl font-semibold tabular-nums ${x.c}`}>{x.v}</p>
              </div>
            ))}
          </div>
          {can('compliance:read') ? (
            <Link
              href="/compliance"
              className="mt-3 inline-flex items-center gap-1.5 text-sm text-accent-600 hover:underline"
            >
              <CalendarClock className="h-4 w-4" strokeWidth={2} />
              Open compliance register
            </Link>
          ) : null}
        </Panel>

        <Panel
          title="Operational Health"
          description="Equipment and environmental monitoring"
          className="lg:col-span-3"
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { l: 'Equipment', v: ops.equipmentTotal, c: 'text-primary', icon: Gauge },
              { l: 'Operational', v: operational, c: 'text-safe-600', icon: Activity },
              {
                l: 'Down / maint.',
                v: intel.equipmentDown,
                c: intel.equipmentDown > 0 ? 'text-warning-600' : 'text-secondary',
                icon: Wrench,
              },
              {
                l: 'Env. breaches',
                v: ops.breaches,
                c: ops.breaches > 0 ? 'text-critical-600' : 'text-safe-600',
                icon: Wind,
              },
            ].map((x) => (
              <div key={x.l} className="rounded-md border border-border p-3">
                <div className="flex items-center justify-between">
                  <p className="cg-label">{x.l}</p>
                  <x.icon className="h-3.5 w-3.5 text-secondary" strokeWidth={1.75} />
                </div>
                <p className={`mt-1 text-2xl font-semibold tabular-nums ${x.c}`}>{x.v}</p>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-4 text-xs">
            {can('equipment:read') ? (
              <Link href="/mine-operations" className="text-accent-600 hover:underline">
                Mine operations
              </Link>
            ) : null}
            {can('attendance:read') ? (
              <Link href="/attendance" className="text-accent-600 hover:underline">
                Attendance
              </Link>
            ) : null}
            {can('grievance:read') ? (
              <Link href="/grievances" className="text-accent-600 hover:underline">
                Grievances
              </Link>
            ) : null}
          </div>
        </Panel>
      </section>


        <section className="grid gap-4 lg:grid-cols-2">
          <Panel title="Inspection Trend"><InspectionTrendChart data={data.inspectionTrend} /></Panel>
          <Panel title="Risk Distribution"><RiskDistributionChart data={data.riskDistribution} /></Panel>
          <Panel title="Observation Status"><ObservationStatusChart data={data.observationStatus} /></Panel>
          <Panel title="Corrective Action Status"><CorrectiveActionStatusChart data={data.correctiveActionStatus} /></Panel>
          <Panel title="Recent Field Activity"><ActivityTimeline items={data.activity} /></Panel>
          <Panel title="Operational Digital Twin" description="Illustrative 3D pit with geo-tagged observations">
            <MineTwin height={290} pins={riskMap.points.map(({ id, risk, lat, lng }) => ({ id, risk, lat, lng }))} />
          </Panel>
        </section>
      </div>
    </details>
  );
}
