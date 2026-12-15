import { createHmac } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { DEMO_PASSWORD, admin, ensurePassword } from '../support/local';

export { admin };
export const JYT = 'edd08192-eebe-4d2a-a34a-cc9484300742';
export const E2E = `[E2E ${Date.now().toString(36)}]`;

export async function userId(email: string): Promise<string> {
  const { data } = await admin.from('profiles').select('id').eq('email', email).single();
  return data!.id as string;
}

export async function login(page: Page, email: string, opts: { expectShell?: boolean } = {}) {
  if (!email.startsWith('manager.') && !email.startsWith('inspector.')) await ensurePassword(email);
  await page.goto('/login');
  await page.getByLabel('Work email').fill(email);
  await page.getByLabel('Password').fill(DEMO_PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  if (opts.expectShell !== false) await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();
}

export async function signOut(page: Page) {
  await page.locator('header button[aria-haspopup="menu"]').click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login/);
}

/** Corrective action fixture at the demo mine. */
export async function makeAction(fields: Record<string, unknown>) {
  const mgr = await userId('manager.jayant@coalguard.demo');
  const { data, error } = await admin
    .from('corrective_actions')
    .insert({ mine_id: JYT, title: `${E2E} action`, priority: 'high', status: 'open', assigned_by: mgr, ...fields })
    .select('id')
    .single();
  if (error) throw error;
  return data.id as string;
}

/** RFC 6238 TOTP (SHA-1, 30 s, 6 digits) for MFA tests. */
export function totp(secretBase32: string, at = Date.now()): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  const clean = secretBase32.replace(/=+$/, '').replace(/\s/g, '').toUpperCase();
  let bits = '';
  for (const ch of clean) bits += alphabet.indexOf(ch).toString(2).padStart(5, '0');
  const bytes = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const h = createHmac('sha1', bytes).update(counter).digest();
  const o = h[h.length - 1]! & 0xf;
  const code = ((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).toString().padStart(6, '0');
  return code;
}

export async function eventually<T>(fn: () => Promise<T>, check: (v: T) => boolean, ms = 8000): Promise<T> {
  const until = Date.now() + ms;
  let v = await fn();
  while (!check(v) && Date.now() < until) {
    await new Promise((r) => setTimeout(r, 250));
    v = await fn();
  }
  return v;
}
