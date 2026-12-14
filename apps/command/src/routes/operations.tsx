import { useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import * as q from '@/data/queries';
import type { EnvParameterSummary, EquipmentRow, MaintenanceRow } from '@/data/operations';
import { fmtDate, fmtDateTime, fmtNumber, fmtRelative, titleCase, todayIST } from '@/lib/format';
import { EQUIPMENT_STATUS, meta } from '@/lib/status';
import { EmptyState, ErrorState, MetricStrip, Mono, PageHeader, Section, Tag } from '@/components/ui/primitives';
import { DataTable, type Column } from '@/components/ui/table';
import { ProportionBar, STATUS_COLORS } from '@/components/ui/charts';

const EQUIPMENT_COLOR: Record<string, string> = {
  operational: STATUS_COLORS.low,
  maintenance: STATUS_COLORS.medium,
  breakdown: STATUS_COLORS.critical,
  decommissioned: STATUS_COLORS.neutral,
};

const today = () => todayIST();

const equipmentColumns: Column<EquipmentRow>[] = [
  {
    key: 'name',
    header: 'Equipment',
    cell: (r) => (
      <div className="min-w-0 py-1.5">
        <div className="truncate font-medium text-ink">{r.name}</div>
        <div className="mt-0.5 truncate text-[12px] text-ink-3">{r.category ?? 'Uncategorised'}</div>
      </div>
    ),
  },
  { key: 'code', header: 'Asset code', hideBelow: 'sm', cell: (r) => <Mono>{r.assetCode}</Mono> },
  { key: 'mine', header: 'Mine', hideBelow: 'xl', cell: (r) => <span className="text-ink-2">{r.mineName ?? '—'}</span> },
  { key: 'last', header: 'Last service', hideBelow: 'lg', cell: (r) => <span className="tabular text-ink-2">{fmtDate(r.lastServiceOn)}</span> },
  {
    key: 'next',
    header: 'Next service due',
    hideBelow: 'md',
    cell: (r) => {
      const overdue = r.nextServiceDue !== null && r.nextServiceDue < today() && r.status !== 'decommissioned';
      return <span className={overdue ? 'tabular font-medium text-critical' : 'tabular text-ink-2'}>{fmtDate(r.nextServiceDue)}{overdue ? ' (overdue)' : ''}</span>;
    },
  },
  { key: 'status', header: 'Status', cell: (r) => <Tag tone={meta(EQUIPMENT_STATUS, r.status).tone}>{meta(EQUIPMENT_STATUS, r.status).label}</Tag> },
];

const maintenanceColumns: Column<MaintenanceRow>[] = [
  {
    key: 'equipment',
    header: 'Equipment',
    cell: (r) => (
      <div className="min-w-0 py-1.5">
        <div className="truncate font-medium text-ink">{r.equipmentName ?? '—'}</div>
        {r.description && <div className="mt-0.5 max-w-[46ch] truncate text-[12px] text-ink-3">{r.description}</div>}
      </div>
    ),
  },
  { key: 'type', header: 'Type', hideBelow: 'sm', cell: (r) => <span className="text-ink-2">{titleCase(r.type)}</span> },
  {
    key: 'scheduled',
    header: 'Scheduled',
    cell: (r) => <span className={r.overdue ? 'tabular font-medium text-critical' : 'tabular text-ink-2'}>{fmtDate(r.scheduledFor)}</span>,
  },
  { key: 'performed', header: 'Performed', hideBelow: 'md', cell: (r) => <span className="tabular text-ink-2">{fmtDate(r.performedAt)}</span> },
  { key: 'downtime', header: 'Downtime (h)', align: 'right', hideBelow: 'lg', cell: (r) => (r.downtimeHours == null ? '—' : r.downtimeHours.toFixed(1)) },
  {
    key: 'status',
    header: 'Status',
    cell: (r) =>
      r.overdue ? (
        <Tag tone="critical">Overdue</Tag>
      ) : (
        <Tag tone={r.status === 'completed' ? 'done' : r.status === 'in_progress' ? 'info' : 'neutral'}>{titleCase(r.status)}</Tag>
      ),
  },
];

const fmtValue = (n: number) => (Number.isInteger(n) ? fmtNumber(n) : n.toFixed(2));

/** Latest reading, threshold and the recent history as a sparkline with the threshold drawn in. */
function EnvParameterRow({ p }: { p: EnvParameterSummary }) {
  const w = 160;
  const h = 32;
  const values = p.history.map((x) => x.value);
  const max = Math.max(...values, p.threshold ?? -Infinity);
  const min = Math.min(...values, p.threshold ?? Infinity, 0);
  const span = max - min || 1;
  const x = (i: number) => (values.length > 1 ? (i * w) / (values.length - 1) : w / 2);
  const y = (v: number) => h - 2 - ((v - min) / span) * (h - 4);
  return (
    <tr className="border-b border-line last:border-0">
      <th scope="row" className="h-12 px-3 pl-4 text-left font-medium text-ink">
        {p.parameter}
        {p.stationName && <div className="text-[12px] font-normal text-ink-3">{p.stationName}</div>}
      </th>
      <td className={p.isBreach ? 'px-3 text-right font-semibold text-critical tabular' : 'px-3 text-right text-ink tabular'}>
        {fmtValue(p.latest)} <span className="font-normal text-ink-3">{p.unit}</span>
      </td>
      <td className="hidden px-3 text-right text-ink-2 tabular sm:table-cell">{p.threshold == null ? '—' : `${fmtValue(p.threshold)} ${p.unit}`}</td>
      <td className="hidden px-3 md:table-cell">
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} role="img" aria-label={`${p.parameter}: last ${values.length} readings, ${p.breachesInWindow} above threshold`}>
          {p.threshold != null && (
            <line x1={0} x2={w} y1={y(p.threshold)} y2={y(p.threshold)} stroke={STATUS_COLORS.critical} strokeDasharray="3 3" strokeWidth={1} />
          )}
          <polyline fill="none" stroke="var(--color-ink)" strokeWidth={1.5} strokeLinejoin="round" points={values.map((v, i) => `${x(i)},${y(v)}`).join(' ')} />
        </svg>
      </td>
      <td className="hidden px-3 text-ink-2 tabular lg:table-cell" title={fmtDateTime(p.recordedAt)}>
        {fmtRelative(p.recordedAt)}
      </td>
      <td className="px-3 pr-4">{p.isBreach ? <Tag tone="critical">Breach</Tag> : <Tag tone="done">Within limit</Tag>}</td>
    </tr>
  );
}

export default function OperationsPage() {
  const { mine } = useSearch({ strict: false }) as { mine?: string };
  const query = useQuery(q.operations(mine));
  const d = query.data;

  if (query.error && !d) {
    return (
      <>
        <PageHeader title="Mine operations" />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </>
    );
  }

  const operational = d?.equipment.filter((e) => e.status === 'operational').length ?? 0;
  const down = d?.equipment.filter((e) => e.status === 'breakdown').length ?? 0;
  const paramBreaches = d?.envParameters.filter((p) => p.isBreach).length ?? 0;
  const maintenanceRows = d ? [...d.maintenance].sort((a, b) => Number(b.overdue) - Number(a.overdue)) : undefined;

  return (
    <>
      <PageHeader title="Mine operations" />
      {d && !d.hasData ? (
        <div className="panel">
          <EmptyState title="No equipment, maintenance or environmental records in scope." />
        </div>
      ) : (
        <div className="space-y-4">
          {d && (
            <MetricStrip
              items={[
                { label: 'Equipment', value: fmtNumber(d.equipment.length), hint: `${fmtNumber(operational)} operational` },
                { label: 'Breakdowns', value: fmtNumber(down), tone: down > 0 ? 'critical' : undefined },
                { label: 'Open maintenance', value: fmtNumber(d.maintenanceOpen), hint: `${fmtNumber(d.maintenanceOverdue)} overdue`, tone: d.maintenanceOverdue > 0 ? 'high' : undefined },
                {
                  label: 'Parameters in breach',
                  value: `${fmtNumber(paramBreaches)} / ${fmtNumber(d.envParameters.length)}`,
                  hint: 'Latest reading above threshold',
                  tone: paramBreaches > 0 ? 'critical' : undefined,
                },
              ]}
            />
          )}

          <Section title="Environmental readings, latest per parameter" bodyClassName="">
            {d && d.envParameters.length === 0 ? (
              <EmptyState title="No environmental readings recorded." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-[13px]">
                  <caption className="sr-only">Latest environmental reading per parameter with threshold and recent history</caption>
                  <thead>
                    <tr className="border-b border-line bg-sunken text-left text-[11.5px] font-semibold text-ink-3">
                      <th scope="col" className="h-8 px-3 pl-4">Parameter</th>
                      <th scope="col" className="h-8 px-3 text-right">Latest</th>
                      <th scope="col" className="hidden h-8 px-3 text-right sm:table-cell">Threshold</th>
                      <th scope="col" className="hidden h-8 px-3 md:table-cell">Last 12 readings</th>
                      <th scope="col" className="hidden h-8 px-3 lg:table-cell">Recorded</th>
                      <th scope="col" className="h-8 px-3 pr-4">State</th>
                    </tr>
                  </thead>
                  <tbody>{d?.envParameters.map((p) => <EnvParameterRow key={p.parameter} p={p} />)}</tbody>
                </table>
              </div>
            )}
          </Section>

          {d && d.equipmentByStatus.length > 0 && (
            <Section title="Fleet availability">
              <ProportionBar
                label="Equipment by status"
                segments={d.equipmentByStatus.map((s) => ({
                  key: s.status,
                  label: meta(EQUIPMENT_STATUS, s.status).label,
                  value: s.count,
                  color: EQUIPMENT_COLOR[s.status] ?? STATUS_COLORS.neutral,
                }))}
              />
            </Section>
          )}

          <Section title="Equipment" bodyClassName="">
            <DataTable
              caption="Equipment register"
              columns={equipmentColumns}
              rows={d?.equipment}
              loading={query.isPending}
              empty={<EmptyState title="No equipment registered." />}
            />
          </Section>

          <Section title="Maintenance" bodyClassName="">
            <DataTable
              caption="Maintenance schedule"
              columns={maintenanceColumns}
              rows={maintenanceRows}
              loading={query.isPending}
              empty={<EmptyState title="No maintenance records." />}
            />
          </Section>
        </div>
      )}
    </>
  );
}
