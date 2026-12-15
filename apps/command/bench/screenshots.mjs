// Captures every screen at desktop and phone widths for visual review.
//   BENCH_PASSWORD=... node apps/command/bench/screenshots.mjs <baseUrl> <outDir>
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const [base = 'http://localhost:5181', out = 'screens'] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const ROUTES = [
  ['dashboard', '/dashboard'],
  ['inspections', '/inspections'],
  ['inspection-detail', '/inspections/a1000000-0000-4000-8000-000000000001'],
  ['findings', '/observations'],
  ['finding-detail', '/observations/a2000000-0000-4000-8000-000000000001'],
  ['actions', '/corrective-actions'],
  ['action-detail', '/corrective-actions/a4000000-0000-4000-8000-000000000017'],
  ['urgent', '/urgent-reports'],
  ['dispatch', '/dispatch'],
  ['risk-map', '/risk-map'],
  ['compliance', '/compliance'],
  ['documents', '/documents'],
  ['reports', '/reports'],
  ['contractors', '/contractors'],
  ['attendance', '/attendance'],
  ['grievances', '/grievances'],
  ['operations', '/mine-operations'],
  ['notifications', '/notifications'],
  ['profile', '/profile'],
];
const b = await chromium.launch();
for (const [label, vp] of [['desktop', { width: 1440, height: 900 }], ['phone', { width: 390, height: 844 }]]) {
  const ctx = await b.newContext({ viewport: vp, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const errors = [];
  p.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 160)));
  await p.goto(`${base}/login`);
  await p.screenshot({ path: path.join(out, `${label}-login.png`) });
  await p.fill('input[type="email"]', 'manager.jayant@coalguard.demo');
  await p.fill('input[type="password"]', process.env.BENCH_PASSWORD);
  await p.click('button[type="submit"]');
  await p.waitForURL((u) => !u.pathname.startsWith('/login'));
  for (const [name, route] of ROUTES) {
    await p.goto(base + route);
    await p.waitForFunction(() => document.querySelector('main h1') && !document.querySelector('main .skeleton'), null, { timeout: 20_000 }).catch(() => {});
    await p.waitForTimeout(name === 'risk-map' ? 1500 : 400);
    await p.screenshot({ path: path.join(out, `${label}-${name}.png`), fullPage: label === 'desktop' });
  }
  console.log(label, 'console errors:', errors.length ? errors : 'none');
  await ctx.close();
}
await b.close();
