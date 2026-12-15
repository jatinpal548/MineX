import { createContext, use, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { queryOptions, useQuery } from '@tanstack/react-query';
import { getRoleDefinition, permissionsForRoles, type Permission } from '@coalguard/config';
import type { OrgScopeLevel, UserRole } from '@coalguard/types';
import { supabase, unwrap } from './supabase';
import { clearUserCache } from './query';

/* ------------------------------------------------------------------------------------------------
 * Session
 * The Supabase session lives in memory (and localStorage) for the lifetime of the tab. Unlike the
 * legacy app, nothing re-derives it per navigation: route changes never touch the network for auth.
 * ---------------------------------------------------------------------------------------------- */

export type AuthStatus = 'loading' | 'signed-out' | 'mfa-required' | 'signed-in';

interface AuthState {
  status: AuthStatus;
  session: Session | null;
}

const AuthContext = createContext<AuthState>({ status: 'loading', session: null });

async function resolveStatus(session: Session | null): Promise<AuthStatus> {
  if (!session) return 'signed-out';
  // Supabase-native MFA: a user with a verified TOTP factor must reach AAL2 before data loads.
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (data && data.nextLevel === 'aal2' && data.currentLevel !== 'aal2') return 'mfa-required';
  return 'signed-in';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading', session: null });

  useEffect(() => {
    let active = true;
    let lastUserId: string | null = null;
    const apply = async (session: Session | null) => {
      // Any sign-out (this tab, another tab, refresh-token expiry) drops the previous user's cache.
      if (lastUserId && session?.user.id !== lastUserId) await clearUserCache(lastUserId);
      lastUserId = session?.user.id ?? null;
      const status = await resolveStatus(session);
      if (active) setState({ status, session });
    };
    void supabase.auth.getSession().then(({ data }) => apply(data.session));
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      // Token refreshes do not change who the user is; avoid re-rendering the whole tree.
      if (event === 'TOKEN_REFRESHED') {
        setState((prev) => (prev.session ? { ...prev, session } : prev));
        return;
      }
      // Never await supabase.auth calls inside this callback: it holds the auth lock (deadlock).
      setTimeout(() => void apply(session), 0);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  return <AuthContext value={state}>{children}</AuthContext>;
}

export function useAuth(): AuthState {
  return use(AuthContext);
}

export async function signOut(userId?: string) {
  if (userId) await clearUserCache(userId);
  await supabase.auth.signOut();
}

/* ------------------------------------------------------------------------------------------------
 * The signed-in user's identity, roles and mine scope, loaded once in a single parallel wave.
 * ---------------------------------------------------------------------------------------------- */

export interface MineOption {
  id: string;
  name: string;
  code: string;
  latitude: number | null;
  longitude: number | null;
}

export interface ScopedRole {
  id: string;
  role: UserRole;
  scope_level: OrgScopeLevel;
  is_primary: boolean;
  valid_from: string;
  valid_to: string | null;
  mine_id: string | null;
  subsidiary: { name: string; code: string } | null;
  region: { name: string } | null;
  mine: { name: string; code: string } | null;
  department: { name: string } | null;
}

export interface Me {
  id: string;
  email: string;
  fullName: string;
  employeeCode: string | null;
  isActive: boolean;
  roles: ScopedRole[];
  /** Roles whose validity window includes now. Only these grant permissions. */
  activeRoles: ScopedRole[];
  permissions: Permission[];
  primaryRoleLabel: string;
  scopeLabel: string;
  scopeKicker: string;
  mines: MineOption[];
  canSeeAllMines: boolean;
  /** Web command access: any active role other than the field-only roles. */
  hasCommandAccess: boolean;
}

const FIELD_ONLY_ROLES: UserRole[] = ['WORKER', 'FIELD_INSPECTOR', 'CONTRACTOR'];

export function isRoleActive(r: Pick<ScopedRole, 'valid_from' | 'valid_to'>, now = Date.now()) {
  return Date.parse(r.valid_from) <= now && (!r.valid_to || Date.parse(r.valid_to) > now);
}

function describeScope(primary: ScopedRole | undefined): { scopeLabel: string; scopeKicker: string } {
  if (!primary) return { scopeLabel: 'No scope assigned', scopeKicker: 'Awaiting role assignment' };
  switch (primary.scope_level) {
    case 'corporate':
      return { scopeLabel: 'All operations', scopeKicker: 'Corporate' };
    case 'subsidiary':
      return { scopeLabel: primary.subsidiary?.name ?? 'Subsidiary', scopeKicker: 'Subsidiary' };
    case 'region':
      return { scopeLabel: primary.region?.name ?? 'Region', scopeKicker: 'Region' };
    case 'mine':
      return { scopeLabel: primary.mine?.name ?? 'Mine', scopeKicker: primary.mine?.code ?? 'Mine' };
    case 'department':
      return {
        scopeLabel: primary.department?.name ?? 'Department',
        scopeKicker: primary.mine?.name ?? 'Department',
      };
  }
}

const ROLE_SELECT = `id, role, scope_level, is_primary, valid_from, valid_to, mine_id,
  subsidiary:subsidiaries(name, code), region:regions(name), mine:mines(name, code), department:departments(name)`;

async function loadMe(userId: string, email: string): Promise<Me> {
  // One wave, four requests in parallel. Legacy needed up to 3 sequential waves for the same facts.
  const [profile, roles, mineIds, mines] = await Promise.all([
    supabase.from('profiles').select('full_name, employee_code, is_active').eq('id', userId).maybeSingle(),
    supabase.from('role_assignments').select(ROLE_SELECT).eq('profile_id', userId),
    supabase.rpc('user_mine_ids'),
    supabase.from('mines').select('id, name, code, latitude, longitude').eq('is_active', true).order('name'),
  ]);

  const roleRows = (unwrap(roles) ?? []) as unknown as ScopedRole[];
  const now = Date.now();
  const activeRoles = roleRows.filter((r) => isRoleActive(r, now));
  const roleNames = activeRoles.map((r) => r.role);
  const primary = activeRoles.find((r) => r.is_primary) ?? activeRoles[0];
  const canSeeAllMines = roleNames.includes('SYSTEM_ADMIN') || activeRoles.some((r) => r.scope_level === 'corporate');

  const allMines = (unwrap(mines) ?? []) as MineOption[];
  const ids = new Set(((mineIds.data ?? []) as unknown[]).map((v) => (typeof v === 'string' ? v : Object.values(v as object)[0] as string)));
  const scopedMines = canSeeAllMines ? allMines : allMines.filter((m) => ids.has(m.id));

  const p = profile.data as { full_name: string | null; employee_code: string | null; is_active: boolean } | null;
  return {
    id: userId,
    email,
    fullName: p?.full_name || email,
    employeeCode: p?.employee_code ?? null,
    isActive: p?.is_active ?? true,
    roles: roleRows,
    activeRoles,
    permissions: permissionsForRoles(roleNames),
    primaryRoleLabel: primary ? getRoleDefinition(primary.role).label : 'No role',
    ...describeScope(primary),
    mines: scopedMines,
    canSeeAllMines,
    hasCommandAccess: activeRoles.some((r) => !FIELD_ONLY_ROLES.includes(r.role)),
  };
}

export const meQuery = (userId: string, email: string) =>
  queryOptions({
    queryKey: ['me', userId],
    queryFn: () => loadMe(userId, email),
    staleTime: 5 * 60_000,
    // Picks up deactivation and role changes while the app stays open.
    refetchInterval: 5 * 60_000,
  });

/** The current user. Only call inside the authenticated app shell. */
export function useMe(): Me {
  const { session } = useAuth();
  const { data } = useQuery(meQuery(session!.user.id, session!.user.email ?? ''));
  if (!data) throw new Error('useMe called before the identity query resolved');
  return data;
}

export function useCan(permission: Permission): boolean {
  const me = useMe();
  return me.permissions.includes(permission);
}
