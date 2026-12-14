import { useState } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import * as q from '@/data/queries';
import { CSV_MAX_ROWS, REPORT_TYPES, downloadCsv, type ReportSummary, type ReportType } from '@/data/reports';
import { useMe } from '@/lib/auth';
import { fmtDateTime, fmtNumber, fmtPercent } from '@/lib/format';
import { Button, ErrorState, KeyValue, MetricStrip, PageHeader, Section, Skeleton, buttonClass } from '@/components/ui/primitives';
import { ProportionBar, STATUS_COLORS } from '@/components/ui/charts';
import { toast } from '@/components/ui/toast';

const n = (v: number) => <span className="tabular">{fmtNumber(v)}</span>;
const strong = (v: number, cls: string) => <span className={`tabular font-medium ${v > 0 ? cls : 'text-ink'}`}>{fmtNumber(v)}</span>;

function Summaries({ s }: { s: ReportSummary }) {
  const rate = s.compliance.total ? s.compliance.compliant / s.compliance.total : null;
  return (
    <>
      <MetricStrip
        items={[
          { label: 'Open findings', value: fmtNumber(s.risk.open), hint: `${fmtNumber(s.risk.total)} raised in total` },
          { label: 'Critical + high findings', value: fmtNumber(s.risk.critical + s.risk.high), tone: s.risk.critical + s.risk.high > 0 ? 'high' : undefined },
          { label: 'Actions overdue', value: fmtNumber(s.correctiveActions.overdue), tone: s.correctiveActions.overdue > 0 ? 'critical' : undefined, hint: `${fmtNumber(s.correctiveActions.pending)} pending` },
          { label: 'Compliance rate', value: fmtPercent(rate), hint: `${fmtNumber(s.compliance.compliant)} of ${fmtNumber(s.compliance.total)} compliant` },
        ]}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Inspections">
          <KeyValue
            items={[
              { label: 'Total', value: n(s.inspections.total) },
              { label: 'Submitted / under review', value: n(s.inspections.submitted) },
              { label: 'In progress', value: n(s.inspections.inProgress) },
              { label: 'Closed', value: n(s.inspections.closed) },
              { label: 'Most recent', value: <span className="tabular">{fmtDateTime(s.inspections.latest)}</span> },
            ]}
          />
        </Section>

        <Section title="Findings by risk">
          <ProportionBar
            label="Findings by risk band"
            segments={[
              { key: 'critical', label: 'Critical', value: s.risk.critical, color: STATUS_COLORS.critical },
              { key: 'high', label: 'High', value: s.risk.high, color: STATUS_COLORS.high },
              { key: 'medium', label: 'Medium', value: s.risk.medium, color: STATUS_COLORS.medium },
              { key: 'low', label: 'Low', value: s.risk.low, color: STATUS_COLORS.low },
            ]}
          />
          <div className="mt-4">
            <KeyValue
              items={[
                { label: 'Total findings', value: n(s.risk.total) },
                { label: 'Still open', value: strong(s.risk.open, 'text-high') },
              ]}
            />
          </div>
        </Section>

        <Section title="Corrective actions">
          <KeyValue
            items={[
              { label: 'Total', value: n(s.correctiveActions.total) },
              { label: 'Pending work / verification', value: n(s.correctiveActions.pending) },
              { label: 'Verified / closed', value: n(s.correctiveActions.verified) },
              { label: 'Overdue', value: strong(s.correctiveActions.overdue, 'text-critical') },
            ]}
          />
        </Section>

        <Section title="Compliance">
          <KeyValue
            items={[
              { label: 'Requirements', value: n(s.compliance.total) },
              { label: 'Compliant', value: n(s.compliance.compliant) },
              { label: 'Due in 30 days', value: strong(s.compliance.dueSoon, 'text-medium') },
              {
                label: 'Overdue / at risk',
                value: (
                  <span>
                    {strong(s.compliance.overdueOrAtRisk, 'text-critical')}{' '}
                    <span className="text-[12px] text-ink-3">
                      ({s.compliance.overdue} overdue · {s.compliance.atRisk} at risk · {s.compliance.nonCompliant} non-compliant)
                    </span>
                  </span>
                ),
              },
            ]}
          />
        </Section>
      </div>
    </>
  );
}

function ExportList({ mine }: { mine?: string }) {
  const [busy, setBusy] = useState<ReportType | null>(null);
  const run = async (type: ReportType) => {
    setBusy(type);
    try {
      const res = await downloadCsv(type, mine);
      if (res.truncated) toast.error(`Export limited to the first ${fmtNumber(CSV_MAX_ROWS)} rows. Filter by mine for a complete file.`);
      else toast.success(`${res.filename}: ${fmtNumber(res.rows)} rows.`);
    } catch (e) {
      toast.error(e);
    } finally {
      setBusy(null);
    }
  };
  return (
    <ul className="divide-y divide-line">
      {REPORT_TYPES.map((t) => (
        <li key={t.value} className="flex items-center justify-between gap-3 px-4 py-2.5">
          <span className="text-[13px] text-ink">{t.label}</span>
          <Button
            size="sm"
            icon={<Download className="size-3.5" aria-hidden />}
            loading={busy === t.value}
            disabled={busy !== null && busy !== t.value}
            onClick={() => void run(t.value)}
            aria-label={`Download ${t.label} as CSV`}
          >
            CSV
          </Button>
        </li>
      ))}
    </ul>
  );
}

export default function ReportsPage() {
  const { mine } = useSearch({ strict: false }) as { mine?: string };
  const me = useMe();
  const summary = useQuery(q.reportSummary(mine));
  const scope = (mine && me.mines.find((m) => m.id === mine)?.name) || me.scopeLabel;

  return (
    <>
      <PageHeader
        title="Reports"
        meta={
          <>
            <span>{scope}</span>
            {summary.data && <span className="tabular">Generated {fmtDateTime(summary.data.generatedAt)}</span>}
          </>
        }
        actions={
          <Link to="/reports/print" className={buttonClass('secondary')}>
            Printable report
          </Link>
        }
      />
      <div className="space-y-4">
        {summary.error ? (
          <ErrorState error={summary.error} onRetry={() => void summary.refetch()} />
        ) : summary.data ? (
          <Summaries s={summary.data} />
        ) : (
          <div className="space-y-4" aria-busy="true">
            <Skeleton className="h-[76px] w-full" />
            <Skeleton className="h-48 w-full" />
          </div>
        )}

        <Section title="CSV exports" bodyClassName="p-0">
          <p className="border-b border-line px-4 py-2 text-[12.5px] text-ink-2">
            Scoped to your access{mine ? ` and ${scope}` : ''}. Up to {fmtNumber(CSV_MAX_ROWS)} rows per file.
          </p>
          <ExportList mine={mine} />
        </Section>
      </div>
    </>
  );
}
