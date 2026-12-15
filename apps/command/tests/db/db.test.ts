import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const psql = (sql: string) =>
  execFileSync('docker', ['exec', '-i', 'supabase_db_coalguard', 'psql', '-U', 'postgres'], { input: sql, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });

describe('database security (RLS, privileges, workflow guards)', () => {
  const out = psql(readFileSync(resolve(import.meta.dirname, 'security.sql'), 'utf8'));
  const lines = out.split(/\r?\n/).filter((l) => /^(PASS|FAIL) /.test(l));
  it('runs every probe', () => expect(lines.length).toBeGreaterThanOrEqual(29));
  for (const line of lines) {
    it(line.replace(/^(PASS|FAIL) /, ''), () => expect(line.startsWith('PASS')).toBe(true));
  }
});

// Deep check (slow by design: it runs the ORIGINAL per-row policies). Enable with RLS_EQUIVALENCE=1.
describe.runIf(process.env.RLS_EQUIVALENCE === '1')('0020 rewrite is equivalent to the original policies', () => {
  it('every demo role sees exactly the same rows under both policy versions', () => {
    const run = (args: string[]) =>
      execFileSync('node', [resolve(import.meta.dirname, '../../bench/rls-equivalence.mjs'), ...args], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
    expect(run([])).toBe(run(['--original']));
  }, 30 * 60_000);
});
