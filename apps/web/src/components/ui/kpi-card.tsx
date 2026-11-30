import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { Tone } from '@/lib/status';

const TONE: Record<Tone, { text: string; tile: string; bar: string }> = {
  neutral: { text: 'text-secondary', tile: 'bg-white/5 text-graphite-200 ring-white/10', bar: 'from-graphite-400/60' },
  safe: { text: 'text-safe-600', tile: 'bg-safe-500/10 text-safe-600 ring-safe-500/25', bar: 'from-safe-500' },
  warning: { text: 'text-warning-600', tile: 'bg-warning-500/10 text-warning-600 ring-warning-500/25', bar: 'from-warning-500' },
  'high-risk': { text: 'text-high-risk-600', tile: 'bg-high-risk-500/10 text-high-risk-600 ring-high-risk-500/25', bar: 'from-high-risk-500' },
  critical: { text: 'text-critical-600', tile: 'bg-critical-500/10 text-critical-600 ring-critical-500/30', bar: 'from-critical-500' },
  info: { text: 'text-info-600', tile: 'bg-info-500/10 text-info-600 ring-info-500/25', bar: 'from-info-500' },
};

export function KpiCard({
  label,
  value,
  hint,
  icon: Icon,
  tone = 'neutral',
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: LucideIcon;
  tone?: Tone;
}) {
  const t = TONE[tone];
  return (
    <div className="cg-card group animate-fade-up overflow-hidden p-5 transition-all duration-300 hover:-translate-y-0.5 hover:border-white/10 hover:shadow-overlay">
      <span
        aria-hidden
        className={cn('absolute inset-x-0 top-0 h-px bg-gradient-to-r to-transparent', t.bar)}
      />
      <div className="flex items-start justify-between gap-3">
        <p className="cg-label">{label}</p>
        {Icon ? (
          <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-md ring-1', t.tile)}>
            <Icon className="h-4 w-4" strokeWidth={2} aria-hidden />
          </span>
        ) : null}
      </div>
      <p className="mt-2 font-display text-[2rem] font-semibold leading-none tracking-tight tabular-nums text-primary">
        {value}
      </p>
      {hint ? <p className={cn('mt-2 text-xs', t.text)}>{hint}</p> : null}
    </div>
  );
}
