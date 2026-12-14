import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { ApiEnv } from './app';

/** Load apps/command/.env.local (if present) without overriding real environment variables. */
export function loadEnvFile(dir: string) {
  for (const name of ['.env.local', '.env']) {
    const file = resolve(dir, name);
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^['"]|['"]$/g, '');
    }
  }
}

export function apiEnv(): ApiEnv {
  return {
    supabaseUrl: process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '',
    supabaseAnonKey: process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || '',
    allowedOrigins: (process.env.ALLOWED_ORIGINS ?? 'http://localhost:5173,http://localhost:4173')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  };
}
