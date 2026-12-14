import { lazy, Suspense } from 'react';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import * as q from '@/data/queries';
import type { RiskMapPoint, RiskMapUngeotagged } from '@/data/operations';
import { useMe } from '@/lib/auth';
import { fmtDate, fmtNumber } from '@/lib/format';
import { OBSERVATION_OPEN, OBSERVATION_STATUS, RISK, RISK_ORDER, meta } from '@/lib/status';
import { Button, EmptyState, ErrorState, MetricStrip, PageHeader, Section, Skeleton, Tag, type Tone } from '@/components/ui/primitives';
import { DataTable, RowLink, type Column } from '@/components/ui/table';

const RiskMap = lazy(() => import('@/components/map/RiskMap'));

const riskTag = (risk: string) => <Tag tone={meta(RISK, risk).tone}>{meta(RISK, risk).label}</Tag>;
const statusTag = (status: string) => <Tag tone={meta(OBSERVATION_STATUS, status).tone}>{meta(OBSERVATION_STATUS, status).label}</Tag>;

export default function RiskMapPage() {
  const search = useSearch({ strict: false }) as { mine?: string; focus?: string };
  const navigate = useNavigate();
  const me = useMe();
  const query = useQuery(q.riskMap(search.mine));
  const data = query.data;

  // Single-mine users: centre on their mine even without ?mine= (legacy default).
  const onlyMine = !search.mine && me.mines.length === 1 ? me.mines[0] : undefined;
  const center =
    data?.center ?? (onlyMine && onlyMine.latitude != null && onlyMine.longitude != null ? { lat: onlyMine.latitude, lng: onlyMine.longitude } : null);
  const scopeName = data?.mineName ?? onlyMine?.name ?? null;

  const openObservation = (id: string) => void navigate({ to: '/observations/$id', params: { id } });
  const focus = (id: string) => {
    void navigate({ to: '.', search: (prev: Record<string, unknown>) => ({ ...prev, focus: id }), replace: true });
    document.getElementById('risk-map-panel')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  const geoColumns: Column<RiskMapPoint>[] = [
    {
      key: 'title',
      header: 'Finding',
      cell: (r) => (
        <RowLink to="/observations/$id" params={{ id: r.id }} sub={[r.category, r.mineName].filter(Boolean).join(' · ')}>
          {r.title}
        </RowLink>
      ),
    },
    { key: 'risk', header: 'Risk', cell: (r) => riskTag(r.risk) },
    { key: 'status', header: 'Status', hideBelow: 'sm', cell: (r) => statusTag(r.status) },
    {
      key: 'coords',
      header: 'Coordinates',
      hideBelow: 'lg',
      cell: (r) => (
        <span className="font-mono text-[12px] text-ink-2">
          {r.lat.toFixed(5)}, {r.lng.toFixed(5)}
        </span>
      ),
    },
    { key: 'raised', header: 'Raised', hideBelow: 'md', cell: (r) => <span className="tabular text-ink-2">{fmtDate(r.createdAt)}</span> },
    {
      key: 'locate',
      header: <span className="sr-only">Locate</span>,
      align: 'right',
      cell: (r) => (
        <Button size="sm" variant="ghost" onClick={() => focus(r.id)} aria-label={`Show ${r.title} on the map`} aria-pressed={search.focus === r.id}>
          Show on map
        </Button>
      ),
    },
  ];

  if (query.error && !data) {
    return (
      <>
        <PageHeader title="Risk map" />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </>
    );
  }

  const all: RiskMapUngeotagged[] = data ? [...data.points, ...data.ungeotagged] : [];
  const band = (risk: string) => all.filter((f) => f.risk === risk);
  const openIn = (list: RiskMapUngeotagged[]) => list.filter((f) => OBSERVATION_OPEN.includes(f.status)).length;
  const toneFor: Record<string, Tone | undefined> = { critical: 'critical', high: 'high' };

  return (
    <>
      <PageHeader
        title="Risk map"
        meta={
          data ? (
            <>
              {scopeName && <span>{scopeName}</span>}
              <span className="tabular">
                {fmtNumber(data.points.length)} geo-tagged of {fmtNumber(all.length)} most recent findings
              </span>
            </>
          ) : null
        }
      />
      <div className="space-y-4">
        {data && (
          <MetricStrip
            items={[
              ...RISK_ORDER.map((r) => {
                const list = band(r);
                const open = openIn(list);
                return {
                  label: RISK[r]!.label,
                  value: fmtNumber(list.length),
                  hint: `${fmtNumber(open)} open`,
                  tone: open > 0 ? toneFor[r] : undefined,
                };
              }),
              { label: 'Without coordinates', value: fmtNumber(data.ungeotagged.length), hint: 'Not plotted' },
            ]}
          />
        )}

        <Section id="risk-map-panel" title="Map" bodyClassName="overflow-hidden rounded-b-md">
          {!data ? (
            <Skeleton className="h-[460px] w-full rounded-none" />
          ) : !center ? (
            <EmptyState title="No geo-tagged findings and no mine coordinates in scope." />
          ) : (
            <Suspense fallback={<Skeleton className="h-[460px] w-full rounded-none" />}>
              <RiskMap points={data.points} center={center} focusId={search.focus} onOpenObservation={openObservation} />
            </Suspense>
          )}
        </Section>

        <Section title="Geo-tagged findings" bodyClassName="">
          <DataTable
            caption="Geo-tagged findings, highest risk first"
            columns={geoColumns}
            rows={data?.points}
            loading={query.isPending}
            empty={<EmptyState title="No geo-tagged findings in scope." />}
          />
        </Section>

        {data && data.ungeotagged.length > 0 && (
          <Section title="Findings without coordinates" bodyClassName="">
            <ul className="divide-y divide-line">
              {data.ungeotagged.map((f) => (
                <li key={f.id} className="flex items-center justify-between gap-3 px-4 py-2">
                  <RowLink to="/observations/$id" params={{ id: f.id }} sub={[f.category, f.mineName, fmtDate(f.createdAt)].filter(Boolean).join(' · ')}>
                    {f.title}
                  </RowLink>
                  <div className="flex shrink-0 items-center gap-2">
                    {riskTag(f.risk)}
                    <span className="hidden sm:inline-flex">{statusTag(f.status)}</span>
                  </div>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </>
  );
}
