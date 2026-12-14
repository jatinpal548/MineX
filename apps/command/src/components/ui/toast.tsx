import { useEffect, useState } from 'react';
import { CheckCircle2, XCircle, X } from 'lucide-react';
import { clsx } from 'clsx';

type ToastKind = 'success' | 'error';
interface ToastItem {
  id: number;
  kind: ToastKind;
  message: string;
}

let items: ToastItem[] = [];
let seq = 0;
const subs = new Set<(t: ToastItem[]) => void>();
const emit = () => subs.forEach((s) => s(items));

function push(kind: ToastKind, message: string) {
  const id = ++seq;
  items = [...items.slice(-3), { id, kind, message }];
  emit();
  setTimeout(() => dismiss(id), kind === 'error' ? 8000 : 4000);
}
function dismiss(id: number) {
  items = items.filter((t) => t.id !== id);
  emit();
}

export const toast = {
  success: (m: string) => push('success', m),
  error: (m: string | unknown) => push('error', typeof m === 'string' ? m : m instanceof Error ? m.message : 'Action failed.'),
};

export function Toaster() {
  const [list, setList] = useState(items);
  useEffect(() => {
    subs.add(setList);
    return () => {
      subs.delete(setList);
    };
  }, []);
  return (
    <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-[100] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2">
      {list.map((t) => (
        <div
          key={t.id}
          role={t.kind === 'error' ? 'alert' : 'status'}
          className={clsx(
            'pointer-events-auto flex items-start gap-2.5 rounded-sm border bg-surface px-3 py-2.5 text-[13px] shadow-[0_6px_24px_rgb(22_24_27/0.16)]',
            t.kind === 'error' ? 'border-critical/40' : 'border-line-strong',
          )}
        >
          {t.kind === 'error' ? (
            <XCircle className="mt-0.5 size-4 shrink-0 text-critical" aria-hidden />
          ) : (
            <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-low" aria-hidden />
          )}
          <p className="min-w-0 flex-1 text-ink">{t.message}</p>
          <button type="button" onClick={() => dismiss(t.id)} className="text-ink-3 hover:text-ink" aria-label="Dismiss">
            <X className="size-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
