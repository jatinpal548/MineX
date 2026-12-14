import { serve } from '@hono/node-server';
import { createApi } from './app';
import { apiEnv, loadEnvFile } from './env';

loadEnvFile(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const port = Number(process.env.COMMAND_API_PORT ?? 8788);
serve({ fetch: createApi(apiEnv()).fetch, port, hostname: '127.0.0.1' }, () => {
  console.log(`MineX Command API (dev) on http://127.0.0.1:${port}`);
});
