import { useDeferredValue, useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react';
import { clsx } from 'clsx';
import { fmtNumber } from '@/lib/format';
import { EmptyState, ErrorState, Skeleton } from './primitives';

/* ----------------------------------------------------------------------------------------------
 * DataTable: dense, keyboard reachable, whole-row navigation via the primary cell link.
 * -------------------------------------------------------------------------------------------- */

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  className?: string;
  /** Hide below this breakpoint to keep the table readable on small screens. */
  hideBelow?: 'sm' | 'md' | 'lg' | 'xl';
  align?: 'right';
}

const HIDE = { sm: 'hidden sm:table-cell', md: 'hidden md:table-cell', lg: 'hidden lg:table-cell', xl: 'hidden xl:table-cell' };

export function DataTable<T extends { id: string | number }>({
  columns,
  rows,
  loading,
  error,
  onRetry,
  empty,
  stale,
  caption,
}: {
  columns: Column<T>[];
  rows: T[] | undefined;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  empty?: ReactNode;
  /** Previous page shown while the next loads: dim slightly, never blank. */
  stale?: boolean;
  caption?: string;
}) {
  // Interaction latency: when a cached list renders inside a click, build the first screenful in that
  // frame and the remaining rows in a lower-priority pass (React 19 deferred value with an initial value).
  const shown = useDeferredValue(rows, rows?.slice(0, 16));
  if (error) return <div className="p-4"><ErrorState error={error} onRetry={onRetry} /></div>;
  return (
    <div className="overflow-x-auto">
      <table className={clsx('w-full border-collapse text-[13px] transition-opacity', stale && 'opacity-60')}>
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr className="border-b border-line bg-sunken text-left">
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={clsx(
                  'h-8 px-3 text-[11.5px] font-semibold whitespace-nowrap text-ink-3 first:pl-4 last:pr-4',
                  c.hideBelow && HIDE[c.hideBelow],
                  c.align === 'right' && 'text-right',
                  c.className,
                )}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {loading && !rows
            ? Array.from({ length: 10 }, (_, i) => (
                <tr key={i} className="border-b border-line last:border-0">
                  {columns.map((c) => (
                    <td key={c.key} className={clsx('h-11 px-3 first:pl-4 last:pr-4', c.hideBelow && HIDE[c.hideBelow])}>
                      <Skeleton className="h-3.5 w-[80%]" />
                    </td>
                  ))}
                </tr>
              ))
            : shown?.map((row) => (
                <tr key={row.id} className="group border-b border-line last:border-0 hover:bg-sunken">
                  {columns.map((c) => (
                    <td
                      key={c.key}
                      className={clsx(
                        'h-11 px-3 align-middle first:pl-4 last:pr-4',
                        c.hideBelow && HIDE[c.hideBelow],
                        c.align === 'right' && 'text-right tabular',
                        c.className,
                      )}
                    >
                      {c.cell(row)}
                    </td>
                  ))}
                </tr>
              ))}
        </tbody>
      </table>
      {rows && rows.length === 0 && (empty ?? <EmptyState title="Nothing matches these filters." />)}
    </div>
  );
}

/** Primary cell: the row's title, linked. Stretched so the whole row is clickable. */
export function RowLink({ to, params, children, sub }: { to: string; params?: Record<string, string>; children: ReactNode; sub?: ReactNode }) {
  return (
    <div className="min-w-0 py-1.5">
      <Link to={to} params={params} className="block max-w-[56vw] truncate font-medium text-ink hover:underline sm:max-w-[46ch]">
        <>{children}</>
      </Link>
      {sub && <div className="mt-0.5 max-w-[56vw] truncate text-[12px] text-ink-3 sm:max-w-[46ch]">{sub}</div>}
    </div>
  );
}

/* ----------------------------------------------------------------------------------------------
 * Filter bar bound to URL search params.
 * -------------------------------------------------------------------------------------------- */

export interface FilterDef {
  key: string;
  label: string;
  options: { value: string; label: string }[];
}

export function FilterBar({
  search,
  filters,
  values,
  placeholder = 'Search by title',
  right,
}: {
  search?: boolean;
  filters: FilterDef[];
  values: Record<string, string | number | undefined>;
  placeholder?: string;
  right?: ReactNode;
}) {
  const navigate = useNavigate();
  const set = (patch: Record<string, string | undefined>) =>
    void navigate({
      to: '.',
      search: (prev: Record<string, unknown>) => ({ ...prev, ...patch, page: undefined }),
      replace: true,
    });

  const [term, setTerm] = useState(String(values.q ?? ''));
  useEffect(() => setTerm(String(values.q ?? '')), [values.q]);
  useEffect(() => {
    if (!search) return;
    const next = term.trim() || undefined;
    if (next === (values.q || undefined)) return;
    const t = setTimeout(() => set({ q: next }), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term]);

  const active = filters.filter((f) => values[f.key]).length + (values.q ? 1 : 0);

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
      {search && (
        <label className="relative w-full sm:w-64">
          <span className="sr-only">Search</span>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-ink-3" aria-hidden />
          <input className="input pl-8" value={term} placeholder={placeholder} onChange={(e) => setTerm(e.target.value)} />
        </label>
      )}
      {filters.map((f) => (
        <label key={f.key} className="flex items-center">
          <span className="sr-only">{f.label}</span>
          <select
            className={clsx('input w-auto pr-7', values[f.key] ? 'border-ink font-medium' : 'text-ink-2')}
            value={String(values[f.key] ?? '')}
            onChange={(e) => set({ [f.key]: e.target.value || undefined })}
          >
            <option value="">{f.label}: all</option>
            {f.options.map((o) => (
              <option key={o.value} value={o.value}>
                {f.label}: {o.label}
              </option>
            ))}
          </select>
        </label>
      ))}
      {active > 0 && (
        <button
          type="button"
          className="inline-flex h-8 items-center gap-1 px-1.5 text-[12.5px] text-ink-2 hover:text-ink"
          onClick={() => set(Object.fromEntries([...filters.map((f) => [f.key, undefined]), ['q', undefined]]))}
        >
          <X className="size-3.5" aria-hidden /> Clear
        </button>
      )}
      {right && <div className="ml-auto flex items-center gap-2">{right}</div>}
    </div>
  );
}

export function Pagination({ page, pageCount, total, pageSize }: { page: number; pageCount: number; total: number; pageSize: number }) {
  const navigate = useNavigate();
  const go = (p: number) =>
    void navigate({ to: '.', search: (prev: Record<string, unknown>) => ({ ...prev, page: p > 1 ? p : undefined }) });
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2 text-[12.5px] text-ink-2">
      <span className="tabular">
        {fmtNumber(from)}–{fmtNumber(to)} of {fmtNumber(total)}
      </span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="inline-flex size-7 items-center justify-center rounded-sm border border-line-strong bg-surface hover:bg-sunken disabled:opacity-40"
          disabled={page <= 1}
          onClick={() => go(page - 1)}
          aria-label="Previous page"
        >
          <ChevronLeft className="size-4" />
        </button>
        <span className="tabular px-2">
          {page} / {pageCount}
        </span>
        <button
          type="button"
          className="inline-flex size-7 items-center justify-center rounded-sm border border-line-strong bg-surface hover:bg-sunken disabled:opacity-40"
          disabled={page >= pageCount}
          onClick={() => go(page + 1)}
          aria-label="Next page"
        >
          <ChevronRight className="size-4" />
        </button>
      </div>
    </div>
  );
}
