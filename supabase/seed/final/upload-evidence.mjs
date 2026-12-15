/**
 * Uploads the simulated demo photos referenced by final/demo.sql.
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... node supabase/seed/final/upload-evidence.mjs
 * Reads the two values from the environment only; never prints them.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ASSETS = path.resolve(HERE, '../assets');
const url = (process.env.SUPABASE_URL ?? '').replace(/\/+$/, '');
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? '';
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}
const headers = { apikey: key, Authorization: `Bearer ${key}` };

async function rest(p) {
  const r = await fetch(`${url}/rest/v1/${p}`, { headers });
  if (!r.ok) throw new Error(`GET ${p.split('?')[0]} -> ${r.status}`);
  return r.json();
}
async function upload(bucket, objectPath, file) {
  const body = fs.readFileSync(path.join(ASSETS, file));
  const r = await fetch(`${url}/storage/v1/object/${bucket}/${objectPath}`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'image/jpeg', 'x-upsert': 'true' },
    body,
  });
  if (!r.ok) throw new Error(`upload ${bucket}/${objectPath} -> ${r.status} ${await r.text()}`);
  console.log(`uploaded ${bucket}/${objectPath}`);
}

const rows = await rest('evidence?select=storage_path,file_name&is_simulated=eq.true&caption=like.SIMULATED*');
for (const row of rows) await upload('evidence', row.storage_path, row.file_name);
// Work-proof photo for the action awaiting verification (bucket path = attempt id).
await upload('work-proof', 'c6000000-0000-4000-8000-000000000002.jpg', 'substation-ht-panel.jpg');
console.log(`done: ${rows.length + 1} files`);
