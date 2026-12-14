import { Fragment, useState } from 'react';
import { useSearch } from '@tanstack/react-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight } from 'lucide-react';
import * as q from '@/data/queries';
import { documentText, type ComplianceDocumentRow } from '@/data/compliance';
import { fmtDate, fmtNumber } from '@/lib/format';
import { EmptyState, ErrorState, Mono, PageHeader, Skeleton } from '@/components/ui/primitives';

function fmtSize(bytes: number | null): string {
  if (bytes == null) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileKind(mime: string | null): string {
  if (!mime) return '—';
  if (mime === 'application/pdf') return 'PDF';
  if (mime.startsWith('image/')) return mime.slice(6).toUpperCase();
  return mime;
}

function OcrText({ id }: { id: string }) {
  const text = useQuery(documentText(id));
  if (text.error) return <ErrorState error={text.error} onRetry={() => void text.refetch()} />;
  if (text.isPending)
    return (
      <div className="space-y-2" aria-busy="true" aria-label="Loading extracted text">
        <Skeleton className="h-3.5 w-[90%]" />
        <Skeleton className="h-3.5 w-[75%]" />
        <Skeleton className="h-3.5 w-[82%]" />
      </div>
    );
  if (!text.data?.trim()) return <p className="text-[13px] text-ink-3">No text was extracted from this document.</p>;
  return (
    <pre className="max-h-96 overflow-auto font-mono text-[12px] leading-5 whitespace-pre-wrap text-ink-2">{text.data}</pre>
  );
}

export default function DocumentsPage() {
  const { mine } = useSearch({ strict: false }) as { mine?: string };
  const list = useQuery(q.documents(mine));
  const [open, setOpen] = useState<Set<string>>(new Set());

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const rows = list.data;
  const withText = rows?.filter((r) => r.hasOcr).length ?? 0;

  return (
    <>
      <PageHeader
        title="Compliance documents"
        meta={
          rows ? (
            <>
              <span className="tabular">{fmtNumber(rows.length)} documents{rows.length === 200 ? ' (latest 200)' : ''}</span>
              <span className="tabular">{fmtNumber(withText)} with extracted text</span>
              <span>Captured in MineX Field</span>
            </>
          ) : null
        }
      />
      <div className="panel overflow-hidden">
        {list.error ? (
          <div className="p-4">
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-[13px]">
              <caption className="sr-only">Compliance documents</caption>
              <thead>
                <tr className="border-b border-line bg-sunken text-left">
                  <th scope="col" className="h-8 w-10 pl-4" aria-label="Extracted text" />
                  <th scope="col" className="h-8 px-3 text-[11.5px] font-semibold text-ink-3">Document</th>
                  <th scope="col" className="h-8 px-3 text-[11.5px] font-semibold text-ink-3">Requirement</th>
                  <th scope="col" className="hidden h-8 px-3 text-[11.5px] font-semibold text-ink-3 md:table-cell">Document date</th>
                  <th scope="col" className="hidden h-8 px-3 text-[11.5px] font-semibold text-ink-3 lg:table-cell">File</th>
                  <th scope="col" className="hidden h-8 px-3 text-[11.5px] font-semibold text-ink-3 lg:table-cell">Uploaded by</th>
                  <th scope="col" className="hidden h-8 pr-4 pl-3 text-[11.5px] font-semibold text-ink-3 sm:table-cell">Added</th>
                </tr>
              </thead>
              <tbody>
                {!rows
                  ? Array.from({ length: 8 }, (_, i) => (
                      <tr key={i} className="border-b border-line">
                        <td className="h-11 pl-4" />
                        {Array.from({ length: 6 }, (__, j) => (
                          <td key={j} className="h-11 px-3">
                            <Skeleton className="h-3.5 w-[80%]" />
                          </td>
                        ))}
                      </tr>
                    ))
                  : rows.map((r: ComplianceDocumentRow) => {
                      const expanded = open.has(r.id);
                      const panelId = `ocr-${r.id}`;
                      return (
                        <Fragment key={r.id}>
                          <tr className="border-b border-line hover:bg-sunken">
                            <td className="h-11 pl-4 align-middle">
                              {r.hasOcr ? (
                                <button
                                  type="button"
                                  onClick={() => toggle(r.id)}
                                  aria-expanded={expanded}
                                  aria-controls={expanded ? panelId : undefined}
                                  aria-label={`${expanded ? 'Hide' : 'Show'} extracted text for ${r.title}`}
                                  className="inline-flex size-6 items-center justify-center rounded-sm text-ink-2 hover:bg-neutral-bg hover:text-ink"
                                >
                                  {expanded ? <ChevronDown className="size-4" aria-hidden /> : <ChevronRight className="size-4" aria-hidden />}
                                </button>
                              ) : null}
                            </td>
                            <td className="px-3 py-1.5">
                              <div className="max-w-[46ch] truncate font-medium text-ink">{r.title}</div>
                              <div className="mt-0.5 text-[12px] text-ink-3">
                                {r.mineName ?? '—'}
                                {!r.hasOcr && ' · no extracted text'}
                              </div>
                            </td>
                            <td className="px-3">
                              {r.requirementCode ? (
                                <div className="min-w-0">
                                  <Mono>{r.requirementCode}</Mono>
                                  {r.requirementTitle && <div className="max-w-[32ch] truncate text-[12px] text-ink-3">{r.requirementTitle}</div>}
                                </div>
                              ) : (
                                <span className="text-ink-3">—</span>
                              )}
                            </td>
                            <td className="tabular hidden px-3 text-ink-2 md:table-cell">{fmtDate(r.docDate)}</td>
                            <td className="hidden px-3 text-ink-2 lg:table-cell">
                              {fileKind(r.mimeType)} <span className="tabular text-ink-3">· {fmtSize(r.fileSize)}</span>
                            </td>
                            <td className="hidden px-3 text-ink-2 lg:table-cell">{r.uploadedBy ?? '—'}</td>
                            <td className="tabular hidden pr-4 pl-3 text-ink-2 sm:table-cell">{fmtDate(r.createdAt)}</td>
                          </tr>
                          {expanded && (
                            <tr className="border-b border-line bg-sunken">
                              <td />
                              <td colSpan={6} id={panelId} className="px-3 py-3 pr-4">
                                <OcrText id={r.id} />
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
              </tbody>
            </table>
            {rows && rows.length === 0 && <EmptyState title="No compliance documents in this scope." />}
          </div>
        )}
      </div>
    </>
  );
}
