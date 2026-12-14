'use client';

import { useEffect, useState } from 'react';
import { status } from '@coalguard/ui/tokens';
import type { RiskLevel } from '@coalguard/types';

// Tuned for the dark operations-centre theme.
export const CHART = {
  grid: 'rgba(148,163,184,0.12)',
  axis: '#64748b',
  axisText: '#94a3b8',
  area: '#fbb03b',
  areaFill: '#f59e0b',
  bar: '#60a5fa',
};

export const RISK_FILL: Record<RiskLevel, string> = {
  low: status.safe.solid,
  medium: status.warning.solid,
  high: status.highRisk.solid,
  critical: status.critical.solid,
};

/** recharts' ResponsiveContainer needs the DOM - render a placeholder until mount. */
export function useMounted(): boolean {
  const [m, setM] = useState(false);
  useEffect(() => setM(true), []);
  return m;
}

export function ChartPlaceholder({ height }: { height: number }) {
  return (
    <div
      className="w-full animate-pulse rounded-md bg-surface-muted"
      style={{ height }}
      aria-hidden
    />
  );
}

export function ChartEmpty({ height, label }: { height: number; label: string }) {
  return (
    <div
      className="flex w-full items-center justify-center rounded-md border border-dashed border-border text-sm text-secondary"
      style={{ height }}
    >
      {label}
    </div>
  );
}

export function chartTooltipStyle() {
  return {
    contentStyle: {
      borderRadius: 10,
      border: '1px solid rgba(148,163,184,0.18)',
      background: 'rgba(14,22,38,0.95)',
      color: '#e8edf5',
      fontSize: 12,
      boxShadow: '0 16px 40px rgba(0,0,0,0.55)',
    },
    labelStyle: { color: '#e8edf5', fontWeight: 600 },
    itemStyle: { color: '#cbd5e1' },
    cursor: { fill: 'rgba(148,163,184,0.06)' },
  };
}
