/**
 * Deploy MineX Command (apps/command) to Vercel: web app + /api serverless function.
 *   node scripts/vercel-deploy.mjs
 * Requires `npx vercel login` once. Reads values from supabase/.env.final (git-ignored)
 * and sends them to Vercel through stdin; nothing secret is printed or written to the repo.
 * Builds locally (vercel build) and uploads the prebuilt output, so the monorepo's
 * workspace packages never need to be installed on Vercel.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'apps/command');
const PROJECT = process.env.VERCEL_PROJECT || 'minex-command';

const env = {};
for (const line of fs.readFileSync(path.join(ROOT, 'supabase/.env.final'), 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m && m[2]) env[m[1]] = m[2].replace(new RegExp(`^${m[1]}=`), '').replace(/^['"]|['"]$/g, '');
}
for (const k of ['SUPABASE_URL', 'SUPABASE_ANON_KEY']) if (!env[k]) throw new Error(`${k} missing in supabase/.env.final`);

function vercel(args, input) {
  console.log(`> vercel ${args.join(' ')}`);
  const r = spawnSync('npx', ['-y', 'vercel@latest', ...args], {
    cwd: APP, shell: true, input, encoding: 'utf8', stdio: [input == null ? 'inherit' : 'pipe', 'pipe', 'inherit'],
  });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.status !== 0) process.exit(r.status ?? 1);
  return r.stdout ?? '';
}

vercel(['link', '--yes', '--project', PROJECT]);

const vars = {
  VITE_SUPABASE_URL: env.SUPABASE_URL,
  VITE_SUPABASE_ANON_KEY: env.SUPABASE_ANON_KEY,
  SUPABASE_URL: env.SUPABASE_URL,
  SUPABASE_ANON_KEY: env.SUPABASE_ANON_KEY,
  AI_PROVIDER: env.GROQ_API_KEY ? 'groq' : 'mock',
  TRANSCRIBE_PROVIDER: env.GROQ_API_KEY ? 'groq' : 'none',
  ...(env.GROQ_API_KEY ? { GROQ_API_KEY: env.GROQ_API_KEY } : {}),
};
for (const [name, value] of Object.entries(vars)) {
  // Supabase URL + anon key are public by design (they ship in the browser bundle); the Groq key is secret.
  const type = name === 'GROQ_API_KEY' ? 'secret' : 'config';
  vercel(['env', 'add', name, '--environment', 'production', '--type', type, '--yes', '--force'], value);
}

const r = spawnSync('npm', ['run', 'build:vercel-api'], { cwd: APP, shell: true, stdio: 'inherit' });
if (r.status !== 0) process.exit(1);
vercel(['pull', '--yes', '--environment=production']);
vercel(['build', '--prod']);
const out = vercel(['deploy', '--prebuilt', '--prod']);
const url = out.match(/https:\/\/[^\s]+\.vercel\.app/g)?.pop();
if (url) {
  const h = await fetch(`${url}/healthz`).catch(() => null);
  console.log(`\nDeployed: ${url}\nAPI health: ${h ? h.status : 'unreachable'}`);
}
