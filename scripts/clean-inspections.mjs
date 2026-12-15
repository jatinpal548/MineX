/**
 * Clear inspection history on the FINAL hosted project (not the old one), keeping
 * templates, checklists, mines, accounts, roles, skills, compliance, grievances,
 * urgent reports and audit logs.
 *
 *   node scripts/clean-inspections.mjs            # dry run: counts only
 *   node scripts/clean-inspections.mjs --apply    # snapshot to E:\MineX_Backups, then delete
 *
 * Deletes: inspections, inspection_items, observations (findings), corrective actions
 * raised from findings/inspections, their work-proof attempts and offers, linked
 * evidence rows + storage files, AI analyses of findings, and notifications that
 * point at any deleted record.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = {};
for (const line of fs.readFileSync(path.join(ROOT, 'supabase/.env.final'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m && m[2]) env[m[1]] = m[2].replace(new RegExp(`^${m[1]}=`), '').replace(/^['"]|['"]$/g, '');
}
const URL_ = env.SUPABASE_URL.replace(/\/+$/, '');
if (URL_.includes('wscablgkvzeaxnyptvgx')) throw new Error('Refusing: old project.');
const KEY = env.SUPABASE_SERVICE_ROLE_KEY;
const H = { apikey: KEY, Authorization: `Bearer ${KEY}` };
const apply = process.argv.includes('--apply');

async function rest(method, p, body) {
  const r = await fetch(`${URL_}/rest/v1/${p}`, {
    method,
    headers: { ...H, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`${method} ${p.split('?')[0]} -> ${r.status} ${await r.text()}`);
  return r.status === 204 ? [] : r.json();
}
const all = (t, filter = '') => rest('GET', `${t}?select=*${filter ? `&${filter}` : ''}`);
const inList = (ids) => `in.(${ids.join(',')})`;
const chunk = (a, n = 80) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

const inspections = await all('inspections');
const inspIds = inspections.map((r) => r.id);
const observations = await all('observations');
const obsIds = observations.map((r) => r.id);
const actions = (await all('corrective_actions')).filter(
  (a) => a.observation_id || a.inspection_id,
);
const caIds = actions.map((r) => r.id);
const items = inspIds.length ? (await Promise.all(chunk(inspIds).map((c) => all('inspection_items', `inspection_id=${inList(c)}`)))).flat() : [];
const attempts = caIds.length ? (await Promise.all(chunk(caIds).map((c) => all('work_proof_attempts', `action_id=${inList(c)}`)))).flat() : [];
const offers = caIds.length ? (await Promise.all(chunk(caIds).map((c) => all('corrective_action_offers', `action_id=${inList(c)}`)))).flat() : [];
const evidence = (await all('evidence')).filter(
  (e) => e.inspection_id || (e.observation_id && obsIds.includes(e.observation_id)) || (e.corrective_action_id && caIds.includes(e.corrective_action_id)),
);
const aiIds = new Set(observations.map((o) => o.ai_analysis_id).filter(Boolean));
const analyses = (await all('ai_analyses')).filter((a) => aiIds.has(a.id) || (a.entity_type === 'observation' && obsIds.includes(a.entity_id)));
const doomed = new Set([...inspIds, ...obsIds, ...caIds]);
const notifications = (await all('notifications')).filter((n) => n.resource_id && doomed.has(n.resource_id));

const plan = { inspections, inspection_items: items, observations, corrective_actions: actions, work_proof_attempts: attempts, corrective_action_offers: offers, evidence, ai_analyses: analyses, notifications };
for (const [t, rows] of Object.entries(plan)) console.log(`${t.padEnd(26)} ${rows.length}`);
const files = [
  ...evidence.map((e) => ['evidence', e.storage_path]),
  ...attempts.map((a) => ['work-proof', `${a.id}.jpg`]),
];
console.log(`storage files (max)        ${files.length}`);
if (!apply) process.exit(0);

// 1. snapshot
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
const dir = `E:/MineX_Backups/MineX_PrePolish_Inspections_${stamp}`;
fs.mkdirSync(dir, { recursive: false });
fs.writeFileSync(path.join(dir, 'records.json'), JSON.stringify({ project: URL_, takenAt: new Date().toISOString(), ...plan }, null, 1));
fs.mkdirSync(path.join(dir, 'storage'));
let saved = 0;
for (const [bucket, p] of files) {
  const r = await fetch(`${URL_}/storage/v1/object/${bucket}/${p}`, { headers: H });
  if (!r.ok) continue;
  const out = path.join(dir, 'storage', bucket, p);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
  saved += 1;
}
console.log(`\nSnapshot: ${dir} (${saved} files)`);

// 2. delete children first
async function del(t, col, ids) {
  for (const c of chunk(ids)) if (c.length) await rest('DELETE', `${t}?${col}=${inList(c)}`);
}
await del('notifications', 'id', notifications.map((r) => r.id));
await del('corrective_action_offers', 'action_id', caIds);
await del('work_proof_attempts', 'action_id', caIds);
await del('evidence', 'id', evidence.map((r) => r.id));
await del('corrective_actions', 'id', caIds);
await del('observations', 'id', obsIds);
await del('ai_analyses', 'id', analyses.map((r) => r.id));
await del('inspection_items', 'inspection_id', inspIds);
await del('inspections', 'id', inspIds);

// 3. storage objects
for (const bucket of ['evidence', 'work-proof']) {
  const prefixes = files.filter(([b]) => b === bucket).map(([, p]) => p);
  for (const c of chunk(prefixes, 100)) {
    if (!c.length) continue;
    await fetch(`${URL_}/storage/v1/object/${bucket}`, {
      method: 'DELETE', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ prefixes: c }),
    });
  }
}
const left = await Promise.all(['inspections', 'observations', 'evidence'].map(async (t) => [t, (await all(t, 'limit=1')).length]));
console.log('remaining:', Object.fromEntries(left));
