/**
 * Test fixtures for the LOCAL Supabase stack only. These are the public, well-known local-development
 * keys printed by `supabase start`; they grant nothing on any hosted project. Tests refuse to run against
 * a non-local URL so a misconfigured environment can never touch production.
 */
import { createClient } from '@supabase/supabase-js';

export const LOCAL_URL = process.env.TEST_SUPABASE_URL ?? 'http://127.0.0.1:54321';
export const LOCAL_ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0';
export const LOCAL_SERVICE =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5Nn0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU';
export const DEMO_PASSWORD = process.env.TEST_DEMO_PASSWORD ?? 'Coalguard#123';

if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(LOCAL_URL)) {
  throw new Error(`Refusing to run tests against non-local Supabase: ${LOCAL_URL}`);
}

export const admin = createClient(LOCAL_URL, LOCAL_SERVICE, { auth: { persistSession: false } });

export async function tokenFor(email: string): Promise<{ token: string; userId: string }> {
  const c = createClient(LOCAL_URL, LOCAL_ANON, { auth: { persistSession: false } });
  const { data, error } = await c.auth.signInWithPassword({ email, password: DEMO_PASSWORD });
  if (error || !data.session) throw new Error(`sign-in failed for ${email}: ${error?.message}`);
  return { token: data.session.access_token, userId: data.user.id };
}

/** Demo accounts other than manager/inspector get random passwords from the seed; reset them for tests. */
export async function ensurePassword(email: string) {
  const { data } = await admin.auth.admin.listUsers({ perPage: 200 });
  const u = data.users.find((x) => x.email === email);
  if (!u) throw new Error(`no such demo user ${email}`);
  await admin.auth.admin.updateUserById(u.id, { password: DEMO_PASSWORD });
  return u.id;
}
