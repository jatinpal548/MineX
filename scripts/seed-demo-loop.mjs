/**
 * Final presentation data on the FINAL hosted project:
 *   1. supabase db push (applies new migrations, e.g. 0022 classification)
 *   2. supabase/seed/final/demo-loop.sql via psql (Docker postgres:16-alpine, TLS required)
 *   3. uploads the demo photos (before evidence + work-proof "after" photos)
 * Reads supabase/.env.final; never prints secrets.  Usage: node scripts/seed-demo-loop.mjs
 */
import { spawnSync } from 'node:child_process';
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
const dbUrl = env.DATABASE_URL.replace(/^postgresql:/, 'postgres:');
const withSsl = dbUrl.includes('sslmode=') ? dbUrl : `${dbUrl}${dbUrl.includes('?') ? '&' : '?'}sslmode=require`;

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: 'inherit', shell: false, ...opts });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

console.log('> supabase db push (new migrations)');
run('npx.cmd', ['supabase', 'db', 'push', '--yes', `--remote=${dbUrl}`], { shell: true });

console.log('> demo-loop.sql');
run('docker', ['run', '--rm', '-i', '-e', 'MINEX_DB', 'postgres:16-alpine', 'sh', '-c', 'psql "$MINEX_DB" -v ON_ERROR_STOP=1 -q'], {
  input: fs.readFileSync(path.join(ROOT, 'supabase/seed/final/demo-loop.sql')),
  env: { ...process.env, MINEX_DB: withSsl },
  stdio: ['pipe', 'inherit', 'inherit'],
});

const H = { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}` };
async function upload(bucket, objectPath, file) {
  const r = await fetch(`${URL_}/storage/v1/object/${bucket}/${objectPath}`, {
    method: 'POST',
    headers: { ...H, 'Content-Type': 'image/jpeg', 'x-upsert': 'true' },
    body: fs.readFileSync(path.join(ROOT, 'supabase/seed/assets', file)),
  });
  if (!r.ok) throw new Error(`upload ${bucket}/${objectPath} -> ${r.status}`);
  console.log(`uploaded ${bucket}/${objectPath}`);
}
const ev = await (await fetch(`${URL_}/rest/v1/evidence?select=storage_path,file_name&caption=like.DEMO%20PHOTO*`, { headers: H })).json();
for (const e of ev) await upload('evidence', e.storage_path, e.file_name);
await upload('work-proof', 'd8000000-0000-4000-8000-00000000000a.jpg', 'substation-ht-panel.jpg');
await upload('work-proof', 'd8000000-0000-4000-8000-00000000000c.jpg', 'work-proof-barricade.jpg');
console.log('done');
