/**
 * Vercel serverless entry for the MineX Command API (/api/ai/*, /healthz).
 * Bundled by tsup.vercel.config.ts into api/index.mjs (all dependencies inlined),
 * because the @coalguard/* workspace packages ship as TypeScript source.
 * Env (Vercel project settings): SUPABASE_URL, SUPABASE_ANON_KEY, AI_PROVIDER,
 * GROQ_API_KEY, TRANSCRIBE_PROVIDER, ALLOWED_ORIGINS.
 */
import { createApi } from './app';
import { apiEnv } from './env';

const app = createApi(apiEnv());
const handler = (request: Request) => app.fetch(request);

export { handler as GET, handler as POST, handler as OPTIONS };
