/**
 * Display vocabulary for the database enums. Values must match supabase/migrations/0001_init.sql.
 * Labels are unchanged from the legacy command centre so users and the field app keep one language.
 * Tones are chosen by meaning: red = needs action now, orange = high attention, amber = waiting on
 * someone, blue = moving, green = done/safe, grey = inert.
 */
import type { Tone } from '@/components/ui/primitives';

type Meta = { label: string; tone: Tone };

export const RISK: Record<string, Meta & { rank: number }> = {
  critical: { label: 'Critical', tone: 'critical', rank: 4 },
  high: { label: 'High', tone: 'high', rank: 3 },
  medium: { label: 'Medium', tone: 'medium', rank: 2 },
  low: { label: 'Low', tone: 'low', rank: 1 },
};
export const RISK_ORDER = ['critical', 'high', 'medium', 'low'] as const;

export const INSPECTION_STATUS: Record<string, Meta> = {
  planned: { label: 'Planned', tone: 'neutral' },
  in_progress: { label: 'In progress', tone: 'info' },
  submitted: { label: 'Submitted', tone: 'medium' },
  under_review: { label: 'Under review', tone: 'medium' },
  closed: { label: 'Closed', tone: 'done' },
  cancelled: { label: 'Cancelled', tone: 'neutral' },
};

export const OBSERVATION_STATUS: Record<string, Meta> = {
  open: { label: 'Open', tone: 'high' },
  action_required: { label: 'Action required', tone: 'critical' },
  in_progress: { label: 'In progress', tone: 'info' },
  resolved: { label: 'Resolved', tone: 'done' },
  verified: { label: 'Verified', tone: 'done' },
  closed: { label: 'Closed', tone: 'neutral' },
};
export const OBSERVATION_OPEN = ['open', 'action_required', 'in_progress'];

export const CA_STATUS: Record<string, Meta> = {
  open: { label: 'Open', tone: 'high' },
  assigned: { label: 'Assigned', tone: 'info' },
  in_progress: { label: 'In progress', tone: 'info' },
  submitted: { label: 'Submitted', tone: 'medium' },
  verified: { label: 'Verified', tone: 'done' },
  closed: { label: 'Closed', tone: 'neutral' },
  overdue: { label: 'Overdue', tone: 'critical' },
  rejected: { label: 'Rejected', tone: 'critical' },
};
export const CA_PENDING = ['open', 'assigned', 'in_progress', 'submitted', 'overdue', 'rejected'];

export const PRIORITY: Record<string, Meta> = {
  critical: { label: 'Critical', tone: 'critical' },
  high: { label: 'High', tone: 'high' },
  medium: { label: 'Medium', tone: 'medium' },
  low: { label: 'Low', tone: 'low' },
};

export const GRIEVANCE_STATUS: Record<string, Meta> = {
  open: { label: 'Open', tone: 'high' },
  acknowledged: { label: 'Acknowledged', tone: 'info' },
  investigating: { label: 'Investigating', tone: 'info' },
  resolved: { label: 'Resolved', tone: 'done' },
  closed: { label: 'Closed', tone: 'neutral' },
};

export const COMPLIANCE_STATUS: Record<string, Meta> = {
  compliant: { label: 'Compliant', tone: 'done' },
  at_risk: { label: 'At risk', tone: 'high' },
  non_compliant: { label: 'Non-compliant', tone: 'critical' },
  pending_review: { label: 'Pending review', tone: 'medium' },
};

export const EQUIPMENT_STATUS: Record<string, Meta> = {
  operational: { label: 'Operational', tone: 'done' },
  maintenance: { label: 'Maintenance', tone: 'medium' },
  breakdown: { label: 'Breakdown', tone: 'critical' },
  decommissioned: { label: 'Decommissioned', tone: 'neutral' },
};

export const ATTENDANCE_STATUS: Record<string, Meta> = {
  present: { label: 'Present', tone: 'done' },
  half_day: { label: 'Half day', tone: 'medium' },
  leave: { label: 'Leave', tone: 'info' },
  absent: { label: 'Absent', tone: 'critical' },
};

export const INCIDENT_SEVERITY: Record<string, Meta> = {
  fatal: { label: 'Fatal', tone: 'critical' },
  serious: { label: 'Serious', tone: 'high' },
  moderate: { label: 'Moderate', tone: 'medium' },
  minor: { label: 'Minor', tone: 'low' },
};

export const DISPATCH_STATUS: Record<string, Meta> = {
  unoffered: { label: 'Not offered', tone: 'neutral' },
  pending: { label: 'Offer open', tone: 'medium' },
  accepted: { label: 'Accepted', tone: 'done' },
  declined: { label: 'Declined', tone: 'high' },
  expired: { label: 'Expired', tone: 'high' },
  withdrawn: { label: 'Withdrawn', tone: 'neutral' },
};

export function meta(map: Record<string, Meta>, value: string | null | undefined): Meta {
  if (!value) return { label: '—', tone: 'neutral' };
  return map[value] ?? { label: value.replace(/_/g, ' '), tone: 'neutral' };
}

export function optionsOf(map: Record<string, Meta>) {
  return Object.entries(map).map(([value, m]) => ({ value, label: m.label }));
}
