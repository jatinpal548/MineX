import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Dialog } from 'radix-ui';
import { FileText, Mic, Video, X } from 'lucide-react';
import { SIMULATED_EVIDENCE_LABEL } from '@coalguard/config';
import { signedUrls, type EvidenceRow } from '@/data/core';
import { fmtDateTime } from '@/lib/format';
import { EmptyState, Skeleton } from '@/components/ui/primitives';

export function EvidenceGrid({ items, empty = 'No evidence attached.' }: { items: EvidenceRow[]; empty?: string }) {
  const paths = items.map((e) => e.storage_path);
  const urls = useQuery({ ...signedUrls('evidence', paths), enabled: paths.length > 0 });
  const [open, setOpen] = useState<EvidenceRow | null>(null);

  if (items.length === 0) return <EmptyState title={empty} />;

  return (
    <>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-2">
        {items.map((e) => {
          const url = urls.data?.[e.storage_path];
          return (
            <li key={e.id}>
              <button
                type="button"
                onClick={() => setOpen(e)}
                className="group block w-full overflow-hidden rounded-sm border border-line bg-sunken text-left hover:border-ink-3"
                aria-label={`Open ${e.evidence_type.replace('_', ' ')}${e.caption ? `: ${e.caption}` : ''}`}
              >
                <div className="relative aspect-[4/3] w-full">
                  {e.evidence_type === 'photo' && url ? (
                    <img src={url} alt={e.caption ?? 'Evidence photo'} loading="lazy" decoding="async" className="absolute inset-0 size-full object-cover" />
                  ) : e.evidence_type === 'photo' && urls.isPending ? (
                    <Skeleton className="absolute inset-0 size-full" />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center text-ink-3">
                      {e.evidence_type === 'voice_note' ? <Mic className="size-6" /> : e.evidence_type === 'video' ? <Video className="size-6" /> : <FileText className="size-6" />}
                    </div>
                  )}
                  {e.is_simulated && (
                    <span className="absolute inset-x-0 bottom-0 bg-ink/80 px-1.5 py-0.5 text-[9.5px] font-semibold tracking-[0.06em] text-signal uppercase">
                      {SIMULATED_EVIDENCE_LABEL}
                    </span>
                  )}
                </div>
                <div className="truncate px-2 py-1.5 text-[11.5px] text-ink-2">{e.caption || e.file_name || fmtDateTime(e.captured_at ?? e.created_at)}</div>
              </button>
            </li>
          );
        })}
      </ul>

      <Dialog.Root open={!!open} onOpenChange={(o) => !o && setOpen(null)}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-ink/70" />
          <Dialog.Content className="fixed top-1/2 left-1/2 z-50 flex max-h-[92vh] w-[min(1000px,94vw)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-md bg-surface" aria-describedby={undefined}>
            {open && (
              <>
                <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
                  <Dialog.Title className="truncate text-[13px] font-semibold">{open.caption || open.file_name || 'Evidence'}</Dialog.Title>
                  <Dialog.Close className="p-1 text-ink-2 hover:text-ink" aria-label="Close">
                    <X className="size-4" />
                  </Dialog.Close>
                </div>
                <div className="min-h-0 flex-1 overflow-auto bg-shell">
                  <EvidenceMedia item={open} url={urls.data?.[open.storage_path]} />
                </div>
                <dl className="grid grid-cols-2 gap-x-6 gap-y-1 border-t border-line px-4 py-3 text-[12.5px] sm:grid-cols-4">
                  <div>
                    <dt className="text-ink-3">Captured</dt>
                    <dd className="tabular">{fmtDateTime(open.captured_at ?? open.created_at)}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-3">Location</dt>
                    <dd className="tabular font-mono text-[12px]">
                      {open.gps_latitude != null && open.gps_longitude != null ? `${open.gps_latitude.toFixed(5)}, ${open.gps_longitude.toFixed(5)}` : 'Not recorded'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-ink-3">Type</dt>
                    <dd>{open.evidence_type.replace('_', ' ')}</dd>
                  </div>
                  <div>
                    <dt className="text-ink-3">Source</dt>
                    <dd className={open.is_simulated ? 'font-medium text-high' : ''}>{open.is_simulated ? 'Simulated (demo)' : 'Field capture'}</dd>
                  </div>
                </dl>
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

function EvidenceMedia({ item, url }: { item: EvidenceRow; url?: string }) {
  if (!url) return <p className="p-8 text-[13px] text-shell-ink">The file is not available. It may still be syncing from MineX Field.</p>;
  switch (item.evidence_type) {
    case 'photo':
      return <img src={url} alt={item.caption ?? 'Evidence photo'} className="mx-auto max-h-[70vh] object-contain" />;
    case 'video':
      return <video src={url} controls className="mx-auto max-h-[70vh]" />;
    case 'voice_note':
      return (
        <div className="p-8">
          <audio src={url} controls className="w-full" />
        </div>
      );
    default:
      return (
        <div className="p-8">
          <a href={url} target="_blank" rel="noreferrer noopener" className="text-[13px] text-white underline">
            Open document
          </a>
        </div>
      );
  }
}
