import { useId, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { fmtNumber } from '@/lib/format';

/**
 * Hand-written SVG charts. Every chart in MineX is one of these three forms; a charting library
 * (legacy: Recharts, ~90 kB gzipped) is not justified. All charts:
 *  - carry a text alternative (a visually hidden table) for screen readers;
 *  - use status colours only when the series means a status;
 *  - start bar axes at zero.
 */

export interface Segment {
  key: string;
  label: string;
  value: number;
  /** A CSS colour or var(--color-*) token. */
  color: string;
}

/** Horizontal 100% bar with a legend: composition of a whole (e.g. status distribution). */
export function ProportionBar({ segments, total, label }: { segments: Segment[]; total?: number; label: string }) {
  const sum = total ?? segments.reduce((a, s) => a + s.value, 0);
  return (
    <figure className="space-y-2">
      <div className="flex h-2.5 w-full overflow-hidden rounded-xs bg-neutral-bg" role="img" aria-label={label}>
        {sum > 0 &&
          segments.map((s) =>
            s.value > 0 ? <div key={s.key} style={{ width: `${(s.value / sum) * 100}%`, background: s.color }} title={`${s.label}: ${s.value}`} /> : null,
          )}
      </div>
      <figcaption className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink-2">
        {segments.map((s) => (
          <span key={s.key} className="inline-flex items-center gap-1.5">
            <span aria-hidden className="size-2 rounded-[1px]" style={{ background: s.color }} />
            {s.label} <span className="tabular font-medium text-ink">{fmtNumber(s.value)}</span>
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

/** Column chart for a short ordered series (weeks, days). */
export function ColumnChart({
  data,
  height = 120,
  color = 'var(--color-ink)',
  label,
  format = fmtNumber,
}: {
  data: { key: string; label: string; value: number }[];
  height?: number;
  color?: string;
  label: string;
  format?: (n: number) => string;
}) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <figure>
      <div className="flex items-end gap-1" style={{ height }} role="img" aria-label={label}>
        {data.map((d) => (
          <div key={d.key} className="group relative flex h-full min-w-0 flex-1 flex-col justify-end">
            <div className="w-full rounded-t-[1px]" style={{ height: `${(d.value / max) * 100}%`, minHeight: d.value > 0 ? 2 : 0, background: color }} />
            <span className="pointer-events-none absolute -top-5 left-1/2 hidden -translate-x-1/2 rounded-xs bg-ink px-1 py-0.5 text-[10.5px] whitespace-nowrap text-white group-hover:block">
              {d.label}: {format(d.value)}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[11px] text-ink-3">
        <span>{data[0]?.label}</span>
        <span>{data.at(-1)?.label}</span>
      </div>
      <SrTable caption={label} rows={data.map((d) => [d.label, format(d.value)])} />
    </figure>
  );
}

/** Two series over time as lines (e.g. findings raised vs actions closed per week). */
export function TrendChart({
  points,
  series,
  height = 140,
  label,
}: {
  points: { key: string; label: string; values: number[] }[];
  series: { label: string; color: string }[];
  height?: number;
  label: string;
}) {
  const id = useId();
  const w = 600;
  const h = height;
  const pad = { t: 8, r: 8, b: 4, l: 8 };
  const max = Math.max(1, ...points.flatMap((p) => p.values));
  const x = (i: number) => pad.l + (i * (w - pad.l - pad.r)) / Math.max(1, points.length - 1);
  const y = (v: number) => pad.t + (1 - v / max) * (h - pad.t - pad.b);
  return (
    <figure>
      <div className="mb-2 flex gap-4 text-[12px] text-ink-2">
        {series.map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1.5">
            <span aria-hidden className="h-0.5 w-3" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
        <span className="ml-auto tabular text-ink-3">max {fmtNumber(max)}</span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="block w-full" style={{ height }} role="img" aria-labelledby={`${id}-t`}>
        <title id={`${id}-t`}>{label}</title>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1={0} x2={w} y1={pad.t + f * (h - pad.t - pad.b)} y2={pad.t + f * (h - pad.t - pad.b)} stroke="var(--color-line)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        ))}
        <line x1={0} x2={w} y1={h - pad.b} y2={h - pad.b} stroke="var(--color-line-strong)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        {series.map((s, si) => (
          <polyline
            key={s.label}
            fill="none"
            stroke={s.color}
            strokeWidth={2}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            points={points.map((p, i) => `${x(i)},${y(p.values[si] ?? 0)}`).join(' ')}
          />
        ))}
      </svg>
      <div className="mt-1.5 flex justify-between text-[11px] text-ink-3">
        <span>{points[0]?.label}</span>
        <span>{points.at(-1)?.label}</span>
      </div>
      <SrTable caption={label} head={['Period', ...series.map((s) => s.label)]} rows={points.map((p) => [p.label, ...p.values.map((v) => fmtNumber(v))])} />
    </figure>
  );
}

function SrTable({ caption, head, rows }: { caption: string; head?: string[]; rows: ReactNode[][] }) {
  // sr-only on a <table> does not collapse it in every browser; hide a wrapping block instead.
  return (
    <div className="sr-only">
    <table>
      <caption>{caption}</caption>
      {head && (
        <thead>
          <tr>{head.map((h) => <th key={h}>{h}</th>)}</tr>
        </thead>
      )}
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>
        ))}
      </tbody>
    </table>
    </div>
  );
}

/** Inline meter for a single ratio (e.g. attendance rate). */
export function Meter({ value, max = 1, tone = 'ink', className }: { value: number; max?: number; tone?: 'ink' | 'critical' | 'low' | 'high'; className?: string }) {
  const pct = Math.max(0, Math.min(1, max ? value / max : 0)) * 100;
  const bg = { ink: 'bg-ink', critical: 'bg-critical', low: 'bg-low', high: 'bg-high' }[tone];
  return (
    <div className={clsx('h-1.5 w-full overflow-hidden rounded-xs bg-neutral-bg', className)} role="meter" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
      <div className={clsx('h-full', bg)} style={{ width: `${pct}%` }} />
    </div>
  );
}

export const STATUS_COLORS = {
  critical: 'var(--color-critical)',
  high: 'var(--color-high)',
  medium: '#c9922e',
  low: 'var(--color-low)',
  info: 'var(--color-info)',
  neutral: '#9a9ea3',
  done: 'var(--color-low)',
} as const;
