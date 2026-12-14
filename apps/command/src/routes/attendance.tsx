import { useNavigate, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import * as q from '@/data/queries';
import { summariseDay, type AttendanceEntry } from '@/data/people';
import { fmtDate, fmtNumber, fmtPercent, fmtShortDate } from '@/lib/format';
import { ATTENDANCE_STATUS, meta } from '@/lib/status';
import { EmptyState, ErrorState, MetricStrip, PageHeader, Section, Tag } from '@/components/ui/primitives';
import { DataTable, type Column } from '@/components/ui/table';
import { ColumnChart, ProportionBar, STATUS_COLORS } from '@/components/ui/charts';

const columns: Column<AttendanceEntry>[] = [
  {
    key: 'worker',
    header: 'Worker',
    cell: (r) => (
      <div className="min-w-0 py-1.5">
        <div className="truncate font-medium text-ink">{r.workerName}</div>
        {r.designation && <div className="mt-0.5 truncate text-[12px] text-ink-3">{r.designation}</div>}
      </div>
    ),
  },
  { key: 'code', header: 'Employee code', hideBelow: 'sm', cell: (r) => <span className="font-mono text-[12px] text-ink-2">{r.workerCode ?? '—'}</span> },
  { key: 'shift', header: 'Shift', hideBelow: 'md', cell: (r) => <span className="text-ink-2">{r.shift ?? '—'}</span> },
  { key: 'hours', header: 'Hours', align: 'right', hideBelow: 'md', cell: (r) => (r.hoursWorked == null ? '—' : r.hoursWorked.toFixed(1)) },
  { key: 'status', header: 'Status', cell: (r) => <Tag tone={meta(ATTENDANCE_STATUS, r.status).tone}>{meta(ATTENDANCE_STATUS, r.status).label}</Tag> },
];

const STATUS_ORDER: Record<string, number> = { absent: 0, half_day: 1, leave: 2, present: 3 };

export default function AttendancePage() {
  const search = useSearch({ strict: false }) as { mine?: string; date?: string };
  const navigate = useNavigate();
  const query = useQuery(q.attendance(search.mine));
  const data = query.data;

  const latest = data?.dates[0] ?? null;
  const selected = search.date && data?.dates.includes(search.date) ? search.date : latest;
  const rosterQuery = useQuery({
    ...q.attendanceRoster(search.mine, selected ?? ''),
    enabled: Boolean(selected && selected !== latest),
  });
  const roster = selected && selected === latest ? data?.latestRoster : rosterQuery.data;
  const day = data && selected ? data.trend.find((d) => d.date === selected) ?? summariseDay(selected, [], data.activeWorkers) : null;
  const rows = roster ? [...roster].sort((a, b) => (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9) || a.workerName.localeCompare(b.workerName)) : undefined;
  const unrecorded = day ? Math.max(0, day.total - (day.present + day.halfDay + day.leave + day.absent)) : 0;

  return (
    <>
      <PageHeader
        title="Attendance"
        meta={data ? <span className="tabular">{fmtNumber(data.activeWorkers)} active workers on roll</span> : null}
        actions={
          data && data.dates.length > 0 ? (
            <label className="flex items-center gap-2 text-[12.5px] text-ink-2">
              Day
              <select
                className="input w-auto pr-7"
                value={selected ?? ''}
                onChange={(e) =>
                  void navigate({
                    to: '.',
                    search: (prev: Record<string, unknown>) => ({ ...prev, date: e.target.value === latest ? undefined : e.target.value }),
                    replace: true,
                  })
                }
              >
                {data.dates.map((d) => (
                  <option key={d} value={d}>
                    {fmtDate(d)}
                  </option>
                ))}
              </select>
            </label>
          ) : null
        }
      />
      {query.error && !data ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : data && data.dates.length === 0 ? (
        <div className="panel">
          <EmptyState title="No attendance has been recorded in scope." />
        </div>
      ) : (
        <div className="space-y-4">
          {day && (
            <MetricStrip
              items={[
                {
                  label: 'Attendance rate',
                  value: fmtPercent(day.rate),
                  hint: `${fmtDate(day.date)} · half days count 0.5`,
                },
                { label: 'Present', value: fmtNumber(day.present), hint: `of ${fmtNumber(day.total)} expected` },
                { label: 'Half day', value: fmtNumber(day.halfDay) },
                { label: 'Leave', value: fmtNumber(day.leave) },
                { label: 'Absent', value: fmtNumber(day.absent), tone: day.absent > 0 ? 'critical' : undefined },
              ]}
            />
          )}
          {data && day && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Section title={`Attendance rate, last ${data.trend.length} recorded days`}>
                <ColumnChart
                  label="Attendance rate by recorded day"
                  data={data.trend.map((d) => ({ key: d.date, label: fmtShortDate(d.date), value: Math.round(d.rate * 100) }))}
                  format={(n) => `${n}%`}
                />
              </Section>
              <Section title={`Workforce status, ${fmtDate(day.date)}`}>
                <ProportionBar
                  label="Workforce status for the selected day"
                  total={day.total}
                  segments={[
                    { key: 'present', label: 'Present', value: day.present, color: STATUS_COLORS.low },
                    { key: 'half_day', label: 'Half day', value: day.halfDay, color: STATUS_COLORS.medium },
                    { key: 'leave', label: 'Leave', value: day.leave, color: STATUS_COLORS.info },
                    { key: 'absent', label: 'Absent', value: day.absent, color: STATUS_COLORS.critical },
                    { key: 'unrecorded', label: 'Not recorded', value: unrecorded, color: STATUS_COLORS.neutral },
                  ]}
                />
              </Section>
            </div>
          )}
          <Section title={selected ? `Roster, ${fmtDate(selected)}` : 'Roster'} bodyClassName="">
            <DataTable
              caption="Attendance roster"
              columns={columns}
              rows={rows}
              loading={query.isPending || rosterQuery.isLoading}
              error={rosterQuery.error}
              onRetry={() => void rosterQuery.refetch()}
              empty={<EmptyState title="No attendance rows for this day." />}
            />
          </Section>
        </div>
      )}
    </>
  );
}
