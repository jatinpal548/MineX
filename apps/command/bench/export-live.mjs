// Read-only export of a Supabase project's data and storage objects using the service-role key.
// Writes JSON per table plus every storage object, and a SHA-256 manifest.
//   node apps/command/bench/export-live.mjs <outDir>
// Reads NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY from env or apps/web/.env.local. Never prints the key.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const out = process.argv[2];
if (!out) throw new Error('usage: export-live.mjs <outDir>');
let url = process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  const t = fs.readFileSync(path.resolve(import.meta.dirname, '../../web/.env.local'), 'utf8');
  url ||= t.match(/NEXT_PUBLIC_SUPABASE_URL=(.*)/)?.[1].trim();
  key ||= t.match(/SUPABASE_SERVICE_ROLE_KEY=(.*)/)?.[1].trim();
}
const H = { apikey: key, Authorization: `Bearer ${key}` };
const manifest = [];
const write = (rel, buf) => {
  const f = path.join(out, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  if (fs.existsSync(f)) throw new Error(`refusing to overwrite ${f}`);
  fs.writeFileSync(f, buf);
  manifest.push(`${crypto.createHash('sha256').update(buf).digest('hex')}  ${rel.replace(/\\/g, '/')}  ${buf.length}`);
};

const spec = await (await fetch(`${url}/rest/v1/`, { headers: H })).json();
const tables = Object.keys(spec.definitions ?? {}).sort();
const counts = {};
for (const t of tables) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const r = await fetch(`${url}/rest/v1/${t}?select=*`, { headers: { ...H, Range: `${from}-${from + 999}`, 'Range-Unit': 'items' } });
    if (!r.ok) throw new Error(`${t}: HTTP ${r.status} ${await r.text()}`);
    const batch = await r.json();
    rows.push(...batch);
    if (batch.length < 1000) break;
  }
  counts[t] = rows.length;
  write(`tables/${t}.json`, Buffer.from(JSON.stringify(rows, null, 1)));
}

const buckets = await (await fetch(`${url}/storage/v1/bucket`, { headers: H })).json();
let objects = 0;
async function walk(bucket, prefix) {
  for (let offset = 0; ; offset += 1000) {
    const r = await fetch(`${url}/storage/v1/object/list/${bucket}`, {
      method: 'POST', headers: { ...H, 'content-type': 'application/json' },
      body: JSON.stringify({ prefix, limit: 1000, offset, sortBy: { column: 'name', order: 'asc' } }),
    });
    const items = await r.json();
    for (const it of items) {
      const p = prefix ? `${prefix}/${it.name}` : it.name;
      if (it.id === null) await walk(bucket, p);
      else {
        const f = await fetch(`${url}/storage/v1/object/${bucket}/${p.split('/').map(encodeURIComponent).join('/')}`, { headers: H });
        if (!f.ok) throw new Error(`storage ${bucket}/${p}: HTTP ${f.status}`);
        write(`storage/${bucket}/${p}`, Buffer.from(await f.arrayBuffer()));
        objects++;
      }
    }
    if (items.length < 1000) break;
  }
}
for (const b of buckets) await walk(b.id, '');
write('buckets.json', Buffer.from(JSON.stringify(buckets, null, 1)));
write('counts.json', Buffer.from(JSON.stringify({ exportedAt: new Date().toISOString(), host: new URL(url).host, tables: counts, storageObjects: objects }, null, 1)));
fs.writeFileSync(path.join(out, 'SHA256SUMS.txt'), manifest.join('\n') + '\n');
console.log(JSON.stringify({ tables: tables.length, rows: Object.values(counts).reduce((a, b) => a + b, 0), storageObjects: objects }));
