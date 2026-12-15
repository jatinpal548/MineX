// Same-conditions benchmark for the legacy (Next.js) and rebuilt (v2) command centre.
//
//   node apps/command/bench/run-bench.mjs <label> <baseUrl> [rounds=3]
//
// Conditions (documented in docs/rebuild/02-legacy-benchmarks.md):
//  - Both apps use the same local Supabase stack, behind bench/latency-proxy.mjs (+20 ms each way ≈ the
//    measured 40 ms RTT to the hosted project), loaded with bench/volume-seed.sql.
//  - Production builds, Chromium (Playwright), 1440x900 viewport, no CPU throttling, cache enabled.
//  - Signed in as the demo Mine Manager (mine scope, the primary web persona).
//
// Metrics:
//  - cold: first load of /dashboard in a fresh tab (signed-in state restored) -> LCP, CLS, JS bytes,
//    time until the page is "ready" (h1 visible, no skeleton/busy markers in <main>).
//  - nav: click on a sidebar link -> time until the destination is ready. First visit and revisit.
//  - INP proxy: the longest Event Timing entry for those clicks (input delay + processing + paint).
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const [label = 'app', base = 'http://localhost:3100', roundsArg = '3'] = process.argv.slice(2);
const rounds = Number(roundsArg);
const EMAIL = process.env.BENCH_EMAIL ?? 'manager.jayant@coalguard.demo';
const PASSWORD = process.env.BENCH_PASSWORD; // demo seed password, supplied via env, never hard-coded here
if (!PASSWORD) throw new Error('Set BENCH_PASSWORD to the demo seed password.');

const ROUTE_SEQUENCE = [
  '/inspections',
  '/observations',
  '/corrective-actions',
  '/compliance',
  '/grievances',
  '/dashboard',
  '/inspections', // revisits
  '/corrective-actions',
  '/dashboard',
];

const READY = `() => {
  const main = document.querySelector('main');
  if (!main) return false;
  const h1 = main.querySelector('h1');
  if (!h1 || !h1.textContent.trim()) return false;
  return !main.querySelector('.animate-pulse, .skeleton, [aria-busy="true"]');
}`;

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : null;
};

async function signIn(page) {
  await page.goto(`${base}/login`);
  await page.fill('input[type="email"]', EMAIL);
  await page.fill('input[type="password"]', PASSWORD);
  await page.click('button[type="submit"]');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 30_000 });
  await page.waitForFunction(READY, null, { timeout: 30_000 });
}

async function observeVitals(page) {
  await page.addInitScript(() => {
    window.__vitals = { lcp: 0, cls: 0, events: [] };
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) window.__vitals.lcp = e.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) if (!e.hadRecentInput) window.__vitals.cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) window.__vitals.events.push({ name: e.name, duration: e.duration });
    }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
  });
}

const browser = await chromium.launch();
const results = { label, base, date: new Date().toISOString(), rounds, cold: [], nav: {} };

// Sign in once, reuse the session for every round (cookies for legacy, localStorage for v2).
const authCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const authPage = await authCtx.newPage();
await signIn(authPage);
const storage = await authCtx.storageState();
await authCtx.close();

for (let r = 0; r < rounds; r++) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, storageState: storage });
  const page = await ctx.newPage();
  await observeVitals(page);
  let jsBytes = 0;
  page.on('response', async (res) => {
    if (res.request().resourceType() === 'script') {
      const len = Number(res.headers()['content-length'] ?? 0);
      jsBytes += len || (await res.body().catch(() => Buffer.alloc(0))).length;
    }
  });

  // Track in-flight data requests (Next RSC fetches, Supabase REST/RPC/storage), not static assets.
  const inflight = new Set();
  const isData = (r) => ['fetch', 'xhr'].includes(r.resourceType()) && !r.url().includes('/_next/static') && !r.url().includes('/realtime/');
  page.on('request', (r) => isData(r) && inflight.add(r));
  page.on('requestfinished', (r) => inflight.delete(r));
  page.on('requestfailed', (r) => inflight.delete(r));
  const settle = async () => {
    let quietSince = Date.now();
    for (;;) {
      if (inflight.size > 0) quietSince = Date.now();
      if (Date.now() - quietSince >= 150) return Date.now() - 150;
      await new Promise((res) => setTimeout(res, 10));
    }
  };

  // Truly cold: no persisted query cache (v2 keeps one in IndexedDB; legacy has none).
  await page.goto(`${base}/favicon.svg`).catch(() => {});
  await page.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('keyval-store'); q.onsuccess = q.onerror = q.onblocked = () => r(null); }));
  const t0 = Date.now();
  await page.goto(`${base}/dashboard`, { waitUntil: 'commit' });
  await page.waitForFunction(READY, null, { timeout: 60_000, polling: 16 });
  const readyMs = Date.now() - t0;
  const coldSettledMs = (await settle()) - t0;
  await page.waitForTimeout(1500); // let LCP/CLS settle
  const v = await page.evaluate(() => window.__vitals);
  const ttfb = await page.evaluate(() => performance.getEntriesByType('navigation')[0]?.responseStart ?? null);
  // Bytes on the wire (compressed), measured identically for both apps by the browser.
  jsBytes = await page.evaluate(() =>
    performance
      .getEntriesByType('resource')
      .filter((e) => new URL(e.name).pathname.endsWith('.js'))
      .reduce((a, e) => a + (e.encodedBodySize || e.transferSize || 0), 0),
  );
  results.cold.push({ readyMs, settledMs: Math.max(readyMs, coldSettledMs), lcp: Math.round(v.lcp), cls: Number(v.cls.toFixed(4)), ttfb: ttfb && Math.round(ttfb), jsKB: Math.round(jsBytes / 1024) });

  for (const [i, route] of ROUTE_SEQUENCE.entries()) {
    const key = `${i < 6 ? 'first' : 'revisit'} ${route}`;
    const link = page.locator(`nav a[href^="${route}"]`).first();
    await page.evaluate(() => (window.__vitals.events = []));
    const start = Date.now();
    await link.click();
    await page.waitForURL((u) => u.pathname === route, { timeout: 60_000 });
    await page.waitForFunction(READY, null, { timeout: 60_000, polling: 16 });
    const ms = Date.now() - start;
    const settledMs = (await settle()) - start;
    await page.waitForFunction(READY, null, { timeout: 60_000, polling: 16 });
    const failed = await page.evaluate(() => /went wrong|could not load|statement timeout/i.test(document.querySelector('main')?.innerText ?? ''));
    const inp = await page.evaluate(() => Math.max(0, ...window.__vitals.events.map((e) => e.duration)));
    (results.nav[key] ??= []).push({ ms, settledMs: Math.max(ms, settledMs), inp: Math.round(inp), failed });
    await page.waitForTimeout(300);
  }
  await ctx.close();
}
await browser.close();

const summary = {
  label,
  cold: {
    readyMs: median(results.cold.map((c) => c.readyMs)),
    settledMs: median(results.cold.map((c) => c.settledMs)),
    lcp: median(results.cold.map((c) => c.lcp)),
    cls: median(results.cold.map((c) => c.cls)),
    ttfb: median(results.cold.map((c) => c.ttfb)),
    jsKB: median(results.cold.map((c) => c.jsKB)),
  },
  nav: Object.fromEntries(
    Object.entries(results.nav).map(([k, xs]) => [k, { visibleMs: median(xs.map((x) => x.ms)), settledMs: median(xs.map((x) => x.settledMs)), inp: median(xs.map((x) => x.inp)), failed: xs.filter((x) => x.failed).length }]),
  ),
};
const allNav = Object.values(results.nav).flat();
const p95 = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.95)] ?? null;
summary.navVisibleMedianMs = median(allNav.map((x) => x.ms));
summary.navVisibleP95Ms = p95(allNav.map((x) => x.ms));
summary.navSettledMedianMs = median(allNav.map((x) => x.settledMs));
summary.navSettledP95Ms = p95(allNav.map((x) => x.settledMs));
summary.inpMax = Math.max(...allNav.map((x) => x.inp));
summary.failedNavigations = `${allNav.filter((x) => x.failed).length}/${allNav.length}`;

const outDir = path.resolve(import.meta.dirname, 'results');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, `${label}.json`), JSON.stringify({ summary, raw: results }, null, 2));
console.log(JSON.stringify(summary, null, 2));
