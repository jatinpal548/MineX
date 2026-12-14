import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseConfigured = Boolean(url && anonKey);

/**
 * The browser Supabase client. It holds only the public anon key; every query runs
 * as the signed-in user, so Postgres row-level security decides what is visible.
 * This is the same trust model MineX Field (mobile) uses.
 */
export const supabase: SupabaseClient = createClient(url ?? 'http://invalid.local', anonKey ?? 'missing', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
    storageKey: 'minex.command.auth',
  },
  realtime: { params: { eventsPerSecond: 20 } },
});

/** Throw a readable error for a PostgREST/RPC failure, so the query layer can surface it. */
export function unwrap<T>(result: { data: T | null; error: { message: string; code?: string } | null }): T {
  if (result.error) {
    const err = new Error(result.error.message) as Error & { code?: string };
    err.code = result.error.code;
    throw err;
  }
  return result.data as T;
}

/** Escape a user search term for PostgREST `ilike` (legacy passed % and _ through unescaped). */
export function ilikeTerm(term: string): string {
  return `%${term.replace(/[\\%_]/g, (c) => `\\${c}`).replace(/[,()]/g, ' ')}%`;
}
