import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApi } from '../../server/app';
import { LOCAL_ANON, LOCAL_URL, admin, ensurePassword, tokenFor } from '../support/local';

const app = createApi({ supabaseUrl: LOCAL_URL, supabaseAnonKey: LOCAL_ANON, allowedOrigins: ['http://localhost:5173'] });
const post = (path: string, body: unknown, token?: string) =>
  app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

let manager: string;
let worker2: { token: string; userId: string };

beforeAll(async () => {
  manager = (await tokenFor('manager.jayant@coalguard.demo')).token;
  await ensurePassword('worker2.jayant@coalguard.demo');
  worker2 = await tokenFor('worker2.jayant@coalguard.demo');
});
afterAll(async () => {
  await admin.from('profiles').update({ is_active: true }).eq('id', worker2.userId);
});

describe('POST /api/ai/classify-risk (contract used by MineX Field)', () => {
  it('rejects a missing token', async () => {
    expect((await post('/api/ai/classify-risk', { title: 'x' })).status).toBe(401);
  });
  it('rejects a forged token', async () => {
    expect((await post('/api/ai/classify-risk', { title: 'x' }, 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.bad')).status).toBe(401);
  });
  it('validates the body', async () => {
    expect((await post('/api/ai/classify-risk', { title: '' }, manager)).status).toBe(400);
    expect((await post('/api/ai/classify-risk', '{not json', manager)).status).toBe(400);
    expect((await post('/api/ai/classify-risk', { title: 'x'.repeat(301) }, manager)).status).toBe(400);
  });
  it('caps the request size', async () => {
    expect((await post('/api/ai/classify-risk', { title: 'x', description: 'y'.repeat(40_000) }, manager)).status).toBe(413);
  });
  it('returns the legacy response shape', async () => {
    const r = await post('/api/ai/classify-risk', { title: 'Loose overhang on bench face', description: 'Cracks above the haul road', category: 'ground_control' }, manager);
    expect(r.status).toBe(200);
    const j = (await r.json()) as Record<string, unknown>;
    expect(j.risk).toMatch(/^(low|medium|high|critical)$/);
    for (const k of ['confidence', 'rationale', 'recommendations', 'simulated', 'consequence', 'recommendedAction', 'provider', 'model']) {
      expect(j).toHaveProperty(k);
    }
  });
  it('refuses deactivated accounts even with a valid token', async () => {
    await admin.from('profiles').update({ is_active: false }).eq('id', worker2.userId);
    expect((await post('/api/ai/classify-risk', { title: 'x' }, worker2.token)).status).toBe(403);
    await admin.from('profiles').update({ is_active: true }).eq('id', worker2.userId);
    expect((await post('/api/ai/classify-risk', { title: 'x' }, worker2.token)).status).toBe(200);
  });
  it('rate-limits per user', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 32; i++) statuses.push((await post('/api/ai/classify-risk', { title: `burst ${i}` }, worker2.token)).status);
    expect(statuses).toContain(429);
  });
});

describe('POST /api/ai/transcribe (contract used by MineX Field)', () => {
  it('requires auth', async () => {
    expect((await post('/api/ai/transcribe', { evidenceId: crypto.randomUUID() })).status).toBe(401);
  });
  it('rejects invalid evidence ids', async () => {
    expect((await post('/api/ai/transcribe', { evidenceId: 'nope' }, manager)).status).toBe(400);
  });
  it('returns 403 for evidence the caller cannot see', async () => {
    expect((await post('/api/ai/transcribe', { evidenceId: crypto.randomUUID() }, manager)).status).toBe(403);
  });
  it('rejects non-M4A multipart uploads', async () => {
    const form = new FormData();
    form.append('audio', new Blob(['x'], { type: 'text/plain' }), 'x.txt');
    const r = await app.request('/api/ai/transcribe', { method: 'POST', headers: { authorization: `Bearer ${manager}` }, body: form });
    expect(r.status).toBe(400);
  });
});

describe('CORS and headers', () => {
  it('does not reflect unknown browser origins', async () => {
    const r = await app.request('/api/ai/classify-risk', { method: 'OPTIONS', headers: { origin: 'https://evil.example', 'access-control-request-method': 'POST' } });
    expect(r.headers.get('access-control-allow-origin')).toBeNull();
  });
  it('allows the configured origin', async () => {
    const r = await app.request('/api/ai/classify-risk', { method: 'OPTIONS', headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'POST' } });
    expect(r.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
  });
  it('sends security headers', async () => {
    expect((await app.request('/healthz')).headers.get('x-content-type-options')).toBe('nosniff');
  });
});
