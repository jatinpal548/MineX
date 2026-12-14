import * as React from 'react';
import { cn } from '@/lib/cn';
import type { RiskLevel } from '@coalguard/types';

type Tone = 'neutral' | 'safe' | 'warning' | 'high-risk' | 'critical' | 'info';

const tones: Record<Tone, string> = {
  neutral: 'border-white/10 bg-white/5 text-secondary',
  safe: 'border-safe-500/30 bg-safe-500/10 text-safe-600',
  warning: 'border-warning-500/30 bg-warning-500/10 text-warning-600',
  'high-risk': 'border-high-risk-500/30 bg-high-risk-500/10 text-high-risk-600',
  critical: 'border-critical-500/35 bg-critical-500/10 text-critical-600',
  info: 'border-info-500/30 bg-info-500/10 text-info-600',
};

export function Badge({
  tone = 'neutral',
  className,
  ...props
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold tracking-wide',
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}

const riskTone: Record<RiskLevel, Tone> = {
  low: 'safe',
  medium: 'warning',
  high: 'high-risk',
  critical: 'critical',
};

export function RiskBadge({ risk }: { risk: RiskLevel }) {
  return <Badge tone={riskTone[risk]}>{risk.toUpperCase()}</Badge>;
}
