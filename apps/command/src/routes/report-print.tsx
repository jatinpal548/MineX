import type { ReactNode } from 'react';
import { Link, useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { Printer } from 'lucide-react';
import * as q from '@/data/queries';
import { useMe } from '@/lib/auth';
import { fmtDate, fmtDateTime, fmtNumber, fmtPercent } from '@/lib/format';
import { COMPLIANCE_STATUS, PRIORITY, meta } from '@/lib/status';
import { Button, ErrorState, Mono, Skeleton } from '@/components/ui/primitives';

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 border-b border-line py-1.5 text-[13px] last:border-b-0">
      <dt className="text-ink-2">{label}</dt>
      <dd className="tabular font-medium text-ink">{value}</dd>
    </div>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="break-inside-avoid" aria-label={title}>
      <h2 className="label-caps mb-1.5">{title}</h2>
      <dl>{children}</dl>
    </section>
  );
}

export default function ReportPrintPage() {
  const { mine } = useSearch({ strict: false }) as { mine?: string };
  const me = useMe();
  const summary = useQuery(q.reportSummary(mine));
  const register = useQuery(q.compliance(mine));
  const scope = (mine && me.mines.find((m) => m.id === mine)?.name) || me.scopeLabel;

  const error = summary.error ?? register.error;
  if (error)
    return (
      <ErrorState
        error={error}
        onRetry={() => {
          void summary.refetch();
          void register.refetch();
        }}
      />
    );
  const s = summary.data;
  const reg = register.data;
  if (!s || !reg)
    return (
      <div className="mx-auto max-w-3xl space-y-3" aria-busy="true">
        <Skeleton className="h-8 w-72" />
        <Skeleton className="h-64 w-full" />
      </div>
    );

  const priorityRows = reg.rows.filter((r) => r.priority === 'critical' || r.priority === 'high').slice(0, 10);
  const rate = s.compliance.total ? s.compliance.compliant / s.compliance.total : null;

  return (
    <article className="mx-auto max-w-3xl space-y-6 bg-surface p-6 print:max-w-none print:p-0">
      <div className="no-print flex items-center justify-between gap-3">
        <Link to="/reports" className="text-[13px] text-ink-2 hover:text-ink hover:underline">
          Back to reports
        </Link>
        <Button variant="primary" icon={<Printer className="size-3.5" aria-hidden />} onClick={() => window.print()}>
          Print
        </Button>
      </div>

      <header className="border-b border-line-strong pb-4">
        <p className="label-caps">MineX · Governance and compliance</p>
        <h1 className="mt-1 text-[20px] font-semibold text-ink">Compliance and risk report</h1>
        <p className="mt-1 text-[13px] text-ink-2">
          {scope} · generated <span className="tabular">{fmtDateTime(s.generatedAt)}</span> by {me.fullName}
        </p>
      </header>

      <div className="grid gap-6 sm:grid-cols-2 print:grid-cols-2">
        <Block title="Compliance">
          <Row label="Statutory requirements" value={fmtNumber(s.compliance.total)} />
          <Row label="Compliant" value={fmtNumber(s.compliance.compliant)} />
          <Row label="Compliance rate" value={fmtPercent(rate)} />
          <Row label="Due within 30 days" value={fmtNumber(s.compliance.dueSoon)} />
          <Row label="Overdue / at risk" value={fmtNumber(s.compliance.overdueOrAtRisk)} />
        </Block>
        <Block title="Findings">
          <Row label="Total findings" value={fmtNumber(s.risk.total)} />
          <Row label="Critical" value={fmtNumber(s.risk.critical)} />
          <Row label="High" value={fmtNumber(s.risk.high)} />
          <Row label="Medium / low" value={`${fmtNumber(s.risk.medium)} / ${fmtNumber(s.risk.low)}`} />
          <Row label="Still open" value={fmtNumber(s.risk.open)} />
        </Block>
        <Block title="Corrective actions">
          <Row label="Total" value={fmtNumber(s.correctiveActions.total)} />
          <Row label="Pending work / verification" value={fmtNumber(s.correctiveActions.pending)} />
          <Row label="Verified / closed" value={fmtNumber(s.correctiveActions.verified)} />
          <Row label="Overdue" value={fmtNumber(s.correctiveActions.overdue)} />
        </Block>
        <Block title="Inspections and environment">
          <Row label="Total inspections" value={fmtNumber(s.inspections.total)} />
          <Row label="Submitted / under review" value={fmtNumber(s.inspections.submitted)} />
          <Row label="In progress" value={fmtNumber(s.inspections.inProgress)} />
          <Row label="Most recent" value={fmtDateTime(s.inspections.latest)} />
          <Row label="Environmental threshold breaches" value={fmtNumber(s.environment.breaches)} />
          <Row label="Equipment down / in maintenance" value={fmtNumber(s.equipment.down)} />
        </Block>
      </div>

      <section className="break-inside-avoid" aria-label="Critical and high-priority requirements">
        <h2 className="label-caps mb-1.5">Critical and high-priority requirements</h2>
        {priorityRows.length === 0 ? (
          <p className="text-[13px] text-ink-2">No critical or high-priority requirements in this scope.</p>
        ) : (
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="border-b border-line-strong text-left text-[11.5px] text-ink-3">
                <th scope="col" className="py-1.5 pr-3 font-semibold">Code</th>
                <th scope="col" className="py-1.5 pr-3 font-semibold">Requirement</th>
                <th scope="col" className="py-1.5 pr-3 font-semibold">Priority</th>
                <th scope="col" className="py-1.5 pr-3 font-semibold">Status</th>
                <th scope="col" className="py-1.5 font-semibold">Due</th>
              </tr>
            </thead>
            <tbody>
              {priorityRows.map((r) => (
                <tr key={r.id} className="border-b border-line">
                  <td className="py-1.5 pr-3 align-top">
                    <Mono>{r.code}</Mono>
                  </td>
                  <td className="py-1.5 pr-3 align-top text-ink">{r.title}</td>
                  <td className="py-1.5 pr-3 align-top">{meta(PRIORITY, r.priority).label}</td>
                  <td className="py-1.5 pr-3 align-top">{meta(COMPLIANCE_STATUS, r.status).label}</td>
                  <td className={`tabular py-1.5 align-top whitespace-nowrap ${r.overdue ? 'font-medium text-critical' : ''}`}>
                    {fmtDate(r.dueDate)}
                    {r.overdue ? ' (overdue)' : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <footer className="border-t border-line pt-3 text-[12px] text-ink-3">
        Figures are live counts from MineX within the signed-in user's access scope at {fmtDateTime(s.generatedAt)}.
      </footer>
    </article>
  );
}
