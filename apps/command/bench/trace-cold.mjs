// Diagnostic: timeline of a cold (no persisted cache) dashboard load.
//   BENCH_PASSWORD=... node bench/trace-cold.mjs <baseUrl>
import { chromium } from '@playwright/test';

const base = process.argv[2] ?? 'http://localhost:4180';
const b = await chromium.launch();
const auth = await b.newContext();
const ap = await auth.newPage();
await ap.goto(base + '/login');
await ap.fill('input[type="email"]', 'manager.jayant@coalguard.demo');
await ap.fill('input[type="password"]', process.env.BENCH_PASSWORD);
await ap.click('button[type="submit"]');
await ap.waitForURL((u) => !u.pathname.startsWith('/login'));
await ap.waitForTimeout(2500);
const storage = await auth.storageState({ indexedDB: true });
console.log('storageState origins:', storage.origins.map((o) => ({ origin: o.origin, ls: o.localStorage.length, idb: (o.indexedDB ?? []).length })));
await auth.close();

const ctx = await b.newContext({ storageState: storage });
const p = await ctx.newPage();
await p.goto(base + '/favicon.svg');
const dbs = await p.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
console.log('IDB databases before delete:', dbs);
await p.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase('keyval-store'); q.onsuccess = q.onerror = q.onblocked = () => r(null); }));
await p.addInitScript(() => {
  const t0 = performance.now();
  window.__nav = [];
  for (const m of ['pushState', 'replaceState']) {
    const orig = history[m].bind(history);
    history[m] = (st, t, url) => {
      window.__nav.push([Math.round(performance.now() - t0), m, String(url), new Error().stack.split('\n').slice(2, 5).join(' | ').slice(0, 300)]);
      return orig(st, t, url);
    };
  }
});
const t0 = Date.now();
const log = [];
p.on('requestfinished', (r) => log.push([Date.now() - t0, r.url().replace(/^https?:\/\/[^/]+/, '').slice(0, 70)]));
await p.goto(base + '/dashboard', { waitUntil: 'commit' });
await p.waitForFunction(() => document.querySelector('main h1') && !document.querySelector('main .skeleton'), null, { polling: 10 });
console.log('ready at', Date.now() - t0, 'ms; h1 =', await p.evaluate(() => document.querySelector('main h1')?.textContent));
await p.waitForTimeout(1500);
for (const [t, u] of log) console.log(String(t).padStart(5), u);
console.log('history:', JSON.stringify(await p.evaluate(() => window.__nav), null, 1));
await b.close();
