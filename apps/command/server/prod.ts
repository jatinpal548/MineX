import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { compress } from 'hono/compress';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApi } from './app';
import { apiEnv, loadEnvFile } from './env';

/**
 * Production server: the API plus the built SPA from ./dist.
 *  - /assets/* are content-hashed: cached for a year, immutable.
 *  - index.html is never cached, so a deploy is picked up on the next navigation.
 *  - Unknown paths fall back to index.html (client-side routing).
 * The SPA can equally be served from any static host/CDN with the same rules; then run this
 * process for /api only.
 */
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
loadEnvFile(root);
const env = apiEnv();
const dist = resolve(root, 'dist');
const indexHtml = readFileSync(resolve(dist, 'index.html'), 'utf8');

const supabaseOrigin = env.supabaseUrl ? new URL(env.supabaseUrl).origin : '';
const supabaseWs = supabaseOrigin.replace(/^http/, 'ws');
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  `img-src 'self' data: blob: ${supabaseOrigin} https://tile.openstreetmap.org https://*.tile.openstreetmap.org`,
  `media-src 'self' blob: ${supabaseOrigin}`,
  `connect-src 'self' ${supabaseOrigin} ${supabaseWs}`,
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const app = createApi(env);
app.use('*', compress());
app.use('*', async (c, next) => {
  await next();
  c.header('Content-Security-Policy', CSP);
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
});
app.use('/assets/*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'public, max-age=31536000, immutable');
});
app.use('*', serveStatic({ root: dist.replace(process.cwd(), '.').replace(/\\/g, '/') || dist }));
app.get('*', (c) => {
  c.header('Cache-Control', 'no-cache');
  return c.html(indexHtml);
});

const port = Number(process.env.PORT ?? 8788);
serve({ fetch: app.fetch, port }, () => console.log(`MineX Command on http://localhost:${port}`));
