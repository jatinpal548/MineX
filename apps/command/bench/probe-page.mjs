// Diagnostic: sign in, open one path, and report what is on screen over time (+ a screenshot).
//   BENCH_PASSWORD=... node apps/command/bench/probe-page.mjs <baseUrl> <path> <screenshot.png>
import { chromium } from '@playwright/test';

const [base, path = '/dashboard', shot] = process.argv.slice(2);
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto(base + '/login');
await p.fill('input[type="email"]', process.env.BENCH_EMAIL ?? 'manager.jayant@coalguard.demo');
await p.fill('input[type="password"]', process.env.BENCH_PASSWORD);
await p.click('button[type="submit"]');
await p.waitForURL((u) => !u.pathname.startsWith('/login'));
const t = Date.now();
await p.goto(base + '/' + path.replace(/^.*?([a-z-]+(\/[\w-]+)*)$/, '$1'), { waitUntil: 'commit' });
for (const at of [300, 1000, 3000, 9000, 15000]) {
  const wait = at - (Date.now() - t);
  if (wait > 0) await p.waitForTimeout(wait);
  const s = await p.evaluate(() => {
    const main = document.querySelector('main');
    return {
      h1: main?.querySelector('h1')?.textContent?.trim().slice(0, 40),
      rows: main?.querySelectorAll('table tbody tr').length,
      skeletons: main?.querySelectorAll('.animate-pulse, .skeleton').length,
      error: /went wrong|could not load|timeout/i.test(main?.innerText ?? ''),
      text: (main?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 160),
    };
  });
  console.log(`${at}ms`, JSON.stringify(s));
}
if (shot) await p.screenshot({ path: shot, fullPage: false });
await b.close();
