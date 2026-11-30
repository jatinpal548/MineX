import { redirect } from 'next/navigation';
import { cache } from 'react';
import type { Profile, RoleAssignment } from '@coalguard/types';
import { permissionsForRoles, type Permission } from '@coalguard/config';
import { createClient } from '@/lib/supabase/server';

/** Org names joined onto each role so the header needs no follow-up query. */
export interface ScopedRoleAssignment extends RoleAssignment {
  subsidiary?: { name?: string; code?: string } | null;
  region?: { name?: string; subsidiary?: { name?: string; code?: string } | null } | null;
  mine?: {
    name?: string;
    code?: string;
    region?: { name?: string; subsidiary?: { code?: string } | null } | null;
  } | null;
}

const ROLE_SELECT = `*,
  subsidiary:subsidiaries(name, code),
  region:regions(name, subsidiary:subsidiaries(name, code)),
  mine:mines(name, code, region:regions(name, subsidiary:subsidiaries(code)))`;

export interface SessionUser {
  id: string;
  email: string;
  profile: Profile | null;
  roles: ScopedRoleAssignment[];
  permissions: Permission[];
}

/**
 * Verify the session JWT. `getClaims()` checks the signature locally against
 * the project's cached JWKS (no Auth round-trip on every navigation) and falls
 * back to a verified `getUser()` call for legacy symmetric (HS256) keys.
 */
export const getVerifiedUser = cache(async (): Promise<{ id: string; email: string } | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub) return null;
  return { id: claims.sub, email: typeof claims.email === 'string' ? claims.email : '' };
});

/** Load the signed-in user with their profile + role assignments. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const user = await getVerifiedUser();
  if (!user) return null;

  const supabase = await createClient();
  const [{ data: profile }, scoped] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', user.id).maybeSingle(),
    supabase.from('role_assignments').select(ROLE_SELECT).eq('profile_id', user.id),
  ]);
  // Never lose the user's roles if the embedded org join is rejected.
  const roles = scoped.error
    ? (await supabase.from('role_assignments').select('*').eq('profile_id', user.id)).data
    : scoped.data;

  const roleList = (roles ?? []) as unknown as ScopedRoleAssignment[];

  return {
    id: user.id,
    email: user.email,
    profile: (profile as Profile | null) ?? null,
    roles: roleList,
    permissions: permissionsForRoles(roleList.map((r) => r.role)),
  };
});

/** Use at the top of a protected page/layout. */
export async function requireSessionUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  return user;
}
