import { describe, expect, it, beforeAll } from 'vitest';
import { allowedStatusTargets, caCapabilities } from '@/data/governance';
import { parseComplianceMeta, domainOf } from '@/data/compliance';
import { scoreContractorRisk, summariseDay, GRIEVANCE_NEXT } from '@/data/people';
import { safeActionPath } from '@/data/inbox';
import { actionSearch, inspectionSearch, mineSearch, requirePermission } from '@/lib/search';
import { fmtShortDate, initials, todayIST } from '@/lib/format';
import { isRoleActive } from '@/lib/auth';
import { ilikeTerm } from '@/lib/supabase';

const ME = 'u-1';

describe('corrective action capabilities (parity with legacy ca-permissions.ts)', () => {
  it('assignee can submit only while the work is open', () => {
    for (const status of ['assigned', 'in_progress', 'rejected', 'overdue']) {
      expect(caCapabilities(['WORKER'], ME, { status, assigned_to: ME }).canSubmit).toBe(true);
    }
    for (const status of ['open', 'submitted', 'verified', 'closed']) {
      expect(caCapabilities(['WORKER'], ME, { status, assigned_to: ME }).canSubmit).toBe(false);
    }
  });
  it('non-assignee cannot submit', () => {
    expect(caCapabilities(['MINE_MANAGER'], ME, { status: 'in_progress', assigned_to: 'other' }).canSubmit).toBe(false);
  });
  it('verify requires the verify permission and a submitted action', () => {
    expect(caCapabilities(['MINE_MANAGER'], ME, { status: 'submitted', assigned_to: 'x' }).canVerify).toBe(true);
    expect(caCapabilities(['SAFETY_OFFICER'], ME, { status: 'submitted', assigned_to: 'x' }).canVerify).toBe(true);
    expect(caCapabilities(['MAINTENANCE_OFFICER'], ME, { status: 'submitted', assigned_to: 'x' }).canVerify).toBe(false);
    expect(caCapabilities(['MINE_MANAGER'], ME, { status: 'in_progress', assigned_to: 'x' }).canVerify).toBe(false);
  });
  it('closed actions are terminal: no assignment, evidence or status changes', () => {
    for (const status of ['verified', 'closed']) {
      const c = caCapabilities(['SYSTEM_ADMIN'], ME, { status, assigned_to: ME });
      expect(c).toMatchObject({ isTerminal: true, canAssign: false, canAddEvidence: false, canManageStatus: false });
    }
  });
  it('status targets match legacy', () => {
    expect(allowedStatusTargets('assigned')).toEqual(['in_progress']);
    expect(allowedStatusTargets('in_progress')).toEqual(['assigned']);
    expect(allowedStatusTargets('rejected')).toEqual(['in_progress']);
    expect(allowedStatusTargets('submitted')).toEqual([]);
  });
});

describe('role validity window', () => {
  const now = Date.parse('2026-12-15T00:00:00Z');
  it('active between valid_from and valid_to', () => {
    expect(isRoleActive({ valid_from: '2026-01-01T00:00:00Z', valid_to: null }, now)).toBe(true);
    expect(isRoleActive({ valid_from: '2026-01-01T00:00:00Z', valid_to: '2027-01-01T00:00:00Z' }, now)).toBe(true);
  });
  it('expired and future roles grant nothing (legacy ignored this)', () => {
    expect(isRoleActive({ valid_from: '2026-01-01T00:00:00Z', valid_to: '2026-06-01T00:00:00Z' }, now)).toBe(false);
    expect(isRoleActive({ valid_from: '2027-01-01T00:00:00Z', valid_to: null }, now)).toBe(false);
  });
  it('route guard throws not-found without the permission', () => {
    expect(() => requirePermission({ me: { permissions: ['inspection:read'] } as never }, 'compliance:read')).toThrow();
    expect(() => requirePermission({ me: { permissions: ['compliance:read'] } as never }, 'compliance:read')).not.toThrow();
  });
});

describe('URL search validation', () => {
  it('drops malformed values instead of trusting them', () => {
    expect(mineSearch({ mine: "x' or 1=1" })).toEqual({ mine: undefined });
    expect(inspectionSearch({ status: 'hacked', risk: 'critical', page: '-3' })).toMatchObject({ status: undefined, risk: 'critical', page: undefined });
    expect(actionSearch({ due: 'overdue', priority: 'HIGH' })).toMatchObject({ due: 'overdue', priority: undefined });
  });
  it('escapes ilike wildcards and filter syntax', () => {
    expect(ilikeTerm('50%_off')).toBe('%50\\%\\_off%');
    expect(ilikeTerm('a,b(c)')).toBe('%a b c %');
  });
});

describe('notification links', () => {
  beforeAll(() => {
    (globalThis as { window?: unknown }).window = { location: { origin: 'https://command.minex.test' } };
  });
  it('follows only same-origin relative paths', () => {
    expect(safeActionPath('/corrective-actions/1?x=1')).toBe('/corrective-actions/1?x=1');
    expect(safeActionPath('javascript:alert(1)')).toBeNull();
    expect(safeActionPath('//evil.example/x')).toBeNull();
    expect(safeActionPath('/\\evil.example')).toBeNull();
    expect(safeActionPath('https://evil.example/')).toBeNull();
    expect(safeActionPath(null)).toBeNull();
  });
});

describe('ported business rules', () => {
  it('compliance meta sidecar parses JSON or plain notes', () => {
    expect(parseComplianceMeta('{"ownerName":"A","priority":"high","observationId":"o1"}')).toMatchObject({ ownerName: 'A', priority: 'high', observationId: 'o1' });
    expect(parseComplianceMeta('plain note')).toMatchObject({ note: 'plain note', priority: null });
    expect(parseComplianceMeta('{broken')).toMatchObject({ note: '{broken' });
    expect(parseComplianceMeta('{"priority":"urgent"}').priority).toBeNull();
  });
  it('compliance domains', () => {
    expect(domainOf('Environment - Air')).toBe('Environment');
    expect(domainOf('labour')).toBe('Labour');
    expect(domainOf('production dispatch')).toBe('Production');
    expect(domainOf(null)).toBe('Safety');
  });
  it('contractor risk derivation (legacy contractors.ts)', () => {
    const base = { isActive: true, contractState: 'active' as const, inductionGaps: 0, medicalExpired: 0, medicalExpiring: 0 };
    expect(scoreContractorRisk(base)).toBe('compliant');
    expect(scoreContractorRisk({ ...base, isActive: false })).toBe('watch');
    expect(scoreContractorRisk({ ...base, inductionGaps: 1 })).toBe('critical');
    expect(scoreContractorRisk({ ...base, contractState: 'expired' })).toBe('critical');
    expect(scoreContractorRisk({ ...base, medicalExpiring: 2 })).toBe('high');
  });
  it('attendance rate = (present + half_day/2) / max(rows, active workers)', () => {
    const d = summariseDay('2026-12-14', ['present', 'present', 'half_day', 'absent'], 10);
    expect(d.rate).toBeCloseTo(2.5 / 10);
    expect(summariseDay('2026-12-14', ['present', 'present'], 0).rate).toBe(1);
  });
  it('grievance state machine (mirrors the DB trigger in 0021)', () => {
    expect(GRIEVANCE_NEXT.open).toEqual(['acknowledged']);
    expect(GRIEVANCE_NEXT.acknowledged).toEqual(expect.arrayContaining(['investigating', 'resolved']));
    expect(GRIEVANCE_NEXT.resolved).toEqual(['closed']);
    expect(GRIEVANCE_NEXT.closed).toEqual([]);
  });
});

describe('formatting', () => {
  it('short dates carry the year outside the current year', () => {
    expect(fmtShortDate('2020-12-22')).toMatch(/2020/);
    expect(fmtShortDate(`${todayIST().slice(0, 4)}-01-05`)).not.toMatch(/\d{4}/);
  });
  it('initials', () => {
    expect(initials('Priya Sharma')).toBe('PS');
    expect(initials('manager.jayant@coalguard.demo')).toBe('MJ');
  });
});
