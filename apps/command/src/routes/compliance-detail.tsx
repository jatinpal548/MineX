import { Link, useParams } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import * as q from '@/data/queries';
import type { ComplianceDetail } from '@/data/compliance';
import { fmtDate, fmtDateTime, fmtNumber } from '@/lib/format';
import { COMPLIANCE_STATUS, OBSERVATION_STATUS, PRIORITY, RISK, meta } from '@/lib/status';
import { ErrorState, KeyValue, Mono, PageHeader, Section, Skeleton, Tag, buttonClass } from '@/components/ui/primitives';

function Due({ row }: { row: ComplianceDetail }) {
  if (!row.dueDate) return <span className="text-ink-3">—</span>;
  if (row.overdue) return <span className="tabular font-medium text-critical">{fmtDate(row.dueDate)} · {Math.abs(row.daysToDue ?? 0)} days overdue</span>;
  if (row.dueSoon) return <span className="tabular font-medium text-medium">{fmtDate(row.dueDate)} · due in {row.daysToDue} days</span>;
  return <span className="tabular">{fmtDate(row.dueDate)}</span>;
}

/** Only http(s) reference links are rendered as links. */
function safeHttpUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

export default function ComplianceDetailPage() {
  const { id } = useParams({ strict: false }) as { id: string };
  const record = useQuery(q.complianceRecord(id));

  if (record.error) return <ErrorState error={record.error} onRetry={() => void record.refetch()} />;
  const r = record.data;
  if (!r)
    return (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-6 w-80" />
        <Skeleton className="h-40 w-full" />
      </div>
    );

  const status = meta(COMPLIANCE_STATUS, r.status);
  const reference = safeHttpUrl(r.referenceUrl);
  const obs = r.linkedObservation;

  return (
    <>
      <PageHeader
        kicker={
          <Link to="/compliance" className="hover:underline">
            Compliance
          </Link>
        }
        title={r.title}
        meta={
          <>
            <Mono>{r.code}</Mono>
            <Tag tone={status.tone}>{status.label}</Tag>
            {r.priority && <Tag tone={meta(PRIORITY, r.priority).tone}>{meta(PRIORITY, r.priority).label} priority</Tag>}
            <span>{r.authority}</span>
            {r.mineName && <span>{r.mineName}</span>}
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-4">
          <Section title="Requirement">
            {r.description ? <p className="max-w-prose text-[13px] whitespace-pre-line text-ink">{r.description}</p> : <p className="text-[13px] text-ink-3">No description recorded.</p>}
            <div className="mt-4">
              <KeyValue
                items={[
                  { label: 'Authority', value: r.authority },
                  { label: 'Category', value: r.category ?? '—' },
                  { label: 'Frequency', value: r.frequency ?? '—' },
                  {
                    label: 'Reference',
                    value: reference ? (
                      <a href={reference} target="_blank" rel="noopener noreferrer" className="break-all text-ink underline">
                        {reference}
                      </a>
                    ) : (
                      '—'
                    ),
                  },
                ]}
              />
            </div>
          </Section>

          <Section title="Linked finding">
            {!r.observationId ? (
              <p className="text-[13px] text-ink-3">No finding is linked to this record.</p>
            ) : !obs ? (
              <p className="text-[13px] text-ink-2">The linked finding is outside your scope or no longer exists.</p>
            ) : (
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <Link to="/observations/$id" params={{ id: obs.id }} className="text-[13px] font-medium text-ink hover:underline">
                    {obs.title}
                  </Link>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[12px] text-ink-2">
                    {obs.risk && <Tag tone={meta(RISK, obs.risk).tone}>{meta(RISK, obs.risk).label}</Tag>}
                    <Tag tone={meta(OBSERVATION_STATUS, obs.status).tone}>{meta(OBSERVATION_STATUS, obs.status).label}</Tag>
                    <span className="tabular">{fmtNumber(obs.evidenceCount)} evidence item{obs.evidenceCount === 1 ? '' : 's'}</span>
                  </div>
                </div>
                <Link to="/observations/$id" params={{ id: obs.id }} className={buttonClass('secondary', 'sm')}>
                  Open finding
                </Link>
              </div>
            )}
          </Section>

          {r.note && (
            <Section title="Note">
              <p className="max-w-prose text-[13px] whitespace-pre-line text-ink">{r.note}</p>
            </Section>
          )}
        </div>

        <Section title="Status and ownership">
          <KeyValue
            items={[
              { label: 'Status', value: <Tag tone={status.tone}>{status.label}</Tag> },
              { label: 'Due', value: <Due row={r} /> },
              { label: 'Period', value: r.periodStart || r.periodEnd ? `${fmtDate(r.periodStart)} – ${fmtDate(r.periodEnd)}` : '—' },
              { label: 'Last reviewed', value: fmtDateTime(r.reviewedAt) },
              { label: 'Responsible', value: r.ownerName ?? '—' },
              { label: 'Role', value: r.ownerRole ?? '—' },
              { label: 'Mine', value: r.mineName ?? '—' },
            ]}
          />
        </Section>
      </div>
    </>
  );
}
