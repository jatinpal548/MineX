import { notFound } from '@tanstack/react-router';
import type { Permission } from '@coalguard/config';
import type { Me } from './auth';

/**
 * URL search-param schemas. Every filter lives in the URL, so views are shareable and the
 * back button restores them. Unknown or malformed values are dropped rather than trusted.
 */
type Raw = Record<string, unknown>;
/** Search schemas yield optional keys so links never have to spell out every filter. */
const opt = <T extends object>(o: T): Partial<T> => o;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function str(v: unknown, max = 120): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;
}
function oneOf<T extends string>(v: unknown, allowed: readonly T[]): T | undefined {
  return typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;
}
function int(v: unknown, min = 1, max = 10_000): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number.parseInt(v, 10) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
}
function uuid(v: unknown): string | undefined {
  return typeof v === 'string' && UUID.test(v) ? v : undefined;
}

export const RISKS = ['critical', 'high', 'medium', 'low'] as const;
export const INSPECTION_STATUSES = ['planned', 'in_progress', 'submitted', 'under_review', 'closed', 'cancelled'] as const;
export const OBSERVATION_STATUSES = ['open', 'action_required', 'in_progress', 'resolved', 'verified', 'closed'] as const;
export const CA_STATUSES = ['open', 'assigned', 'in_progress', 'submitted', 'verified', 'closed', 'overdue', 'rejected'] as const;
export const DUE_FILTERS = ['overdue', 'upcoming', 'none'] as const;
export const GRIEVANCE_STATUSES = ['open', 'acknowledged', 'investigating', 'resolved', 'closed'] as const;
export const COMPLIANCE_STATUSES = ['compliant', 'at_risk', 'non_compliant', 'pending_review'] as const;

export const mineSearch = (s: Raw) => opt({ mine: uuid(s.mine) });

export const inspectionSearch = (s: Raw) => opt({
  mine: uuid(s.mine),
  q: str(s.q),
  status: oneOf(s.status, INSPECTION_STATUSES),
  risk: oneOf(s.risk, RISKS),
  page: int(s.page),
});
export type InspectionSearch = ReturnType<typeof inspectionSearch>;

export const observationSearch = (s: Raw) => opt({
  mine: uuid(s.mine),
  q: str(s.q),
  status: oneOf(s.status, OBSERVATION_STATUSES),
  risk: oneOf(s.risk, RISKS),
  page: int(s.page),
});
export type ObservationSearch = ReturnType<typeof observationSearch>;

export const actionSearch = (s: Raw) => opt({
  mine: uuid(s.mine),
  q: str(s.q),
  status: oneOf(s.status, CA_STATUSES),
  priority: oneOf(s.priority, RISKS),
  due: oneOf(s.due, DUE_FILTERS),
  page: int(s.page),
});
export type ActionSearch = ReturnType<typeof actionSearch>;

export const grievanceSearch = (s: Raw) => opt({
  mine: uuid(s.mine),
  q: str(s.q),
  status: oneOf(s.status, GRIEVANCE_STATUSES),
});
export type GrievanceSearch = ReturnType<typeof grievanceSearch>;

export const complianceSearch = (s: Raw) => opt({
  mine: uuid(s.mine),
  q: str(s.q),
  status: oneOf(s.status, COMPLIANCE_STATUSES),
  priority: oneOf(s.priority, RISKS),
  category: str(s.category, 60),
});

export const riskMapSearch = (s: Raw) => opt({ mine: uuid(s.mine), focus: uuid(s.focus) });
export const attendanceSearch = (s: Raw) => opt({
  mine: uuid(s.mine),
  date: typeof s.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.date) ? s.date : undefined,
});

/** Route guard: the server (RLS) still decides the data; this keeps users out of screens they cannot use. */
export function requirePermission(context: { me?: Me }, permission: Permission) {
  if (!context.me?.permissions.includes(permission)) throw notFound();
}
