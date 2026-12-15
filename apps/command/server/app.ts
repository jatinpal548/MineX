import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { analyzeObservation, classifyRisk, getLlmProvider, getTranscriptionProvider } from '@coalguard/ai';

/**
 * MineX Command API. Small on purpose: data reads and writes go browser → Supabase under RLS.
 * This server exists only for work that needs a secret or must not run in a browser:
 *   POST /api/ai/classify-risk   (called by MineX Field and the web app; same contract as legacy)
 *   POST /api/ai/transcribe      (called by MineX Field; same contract as legacy)
 * Callers authenticate with their Supabase access token (Authorization: Bearer <jwt>).
 */

export interface ApiEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
  allowedOrigins: string[];
}

type Vars = { user: { id: string }; token: string; db: SupabaseClient };

/** In-memory fixed-window limiter per user. One instance per process is enough for this API's volume. */
function limiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; reset: number }>();
  return (key: string) => {
    const now = Date.now();
    const h = hits.get(key);
    if (!h || h.reset <= now) {
      hits.set(key, { n: 1, reset: now + windowMs });
      if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
      return true;
    }
    h.n += 1;
    return h.n <= max;
  };
}

const ClassifyBody = z.object({
  title: z.string().trim().min(1, 'A title is required.').max(300),
  description: z.string().trim().max(5000).nullish(),
  category: z.string().trim().max(80).nullish(),
  mineType: z.string().trim().max(40).nullish(),
  context: z.string().trim().max(2000).nullish(),
});

const TranscribeJson = z.object({
  evidenceId: z.string().uuid('evidenceId is required.'),
  languageHint: z.string().max(16).nullish(),
});

const AUDIO_TYPES = ['audio/mp4', 'audio/m4a', 'audio/x-m4a'];
const MAX_AUDIO_BYTES = 3_500_000;
const blank = (v: string | null | undefined) => (v && v.trim() ? v.trim() : null);

export function createApi(env: ApiEnv) {
  const app = new Hono<{ Variables: Vars }>();
  const aiLimit = limiter(30, 60_000);
  const transcribeLimit = limiter(10, 60_000);

  app.use('*', secureHeaders());
  app.use(
    '/api/*',
    cors({
      // Mobile calls are not browser requests and are unaffected; this only governs browsers.
      origin: (origin) => (env.allowedOrigins.includes(origin) ? origin : null),
      allowMethods: ['POST', 'OPTIONS'],
      allowHeaders: ['Authorization', 'Content-Type'],
      maxAge: 600,
    }),
  );

  app.get('/healthz', (c) => c.json({ ok: true }));

  /** Verify the caller's Supabase JWT and bind an RLS-scoped client to it. */
  const auth = async (c: Context<{ Variables: Vars }>, next: () => Promise<void>) => {
    const header = c.req.header('authorization') ?? '';
    const token = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
    if (!token) return c.json({ error: 'Missing authorization token.' }, 401);
    if (!env.supabaseUrl || !env.supabaseAnonKey) return c.json({ error: 'Server not configured.' }, 500);
    const db = createClient(env.supabaseUrl, env.supabaseAnonKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await db.auth.getUser(token);
    if (error || !data.user) return c.json({ error: 'Invalid or expired session.' }, 401);
    // A valid JWT is not enough: deactivated accounts are refused until their token expires.
    const { data: profile } = await db.from('profiles').select('is_active').eq('id', data.user.id).maybeSingle();
    if (!profile?.is_active) return c.json({ error: 'This account is deactivated.' }, 403);
    c.set('user', { id: data.user.id });
    c.set('token', token);
    c.set('db', db);
    await next();
  };

  app.post('/api/ai/classify-risk', bodyLimit({ maxSize: 32 * 1024, onError: (c) => c.json({ error: 'Request too large.' }, 413) }), auth, async (c) => {
    if (!aiLimit(c.get('user').id)) return c.json({ error: 'Too many requests. Try again in a minute.' }, 429);
    let raw: unknown;
    try {
      raw = await c.req.json();
    } catch {
      return c.json({ error: 'Invalid request body.' }, 400);
    }
    const parsed = ClassifyBody.safeParse(raw);
    if (!parsed.success) return c.json({ error: parsed.error.issues[0]?.message ?? 'Invalid request body.' }, 400);
    const input = {
      title: parsed.data.title,
      description: blank(parsed.data.description),
      category: blank(parsed.data.category),
      mineType: blank(parsed.data.mineType),
      context: blank(parsed.data.context),
    };
    try {
      const provider = getLlmProvider();
      const result = await classifyRisk(input);
      const { consequence, recommendedAction } = analyzeObservation(input);
      return c.json({ ...result, consequence, recommendedAction, provider: provider.name, model: provider.model });
    } catch {
      return c.json({ error: 'Risk analysis is temporarily unavailable.' }, 502);
    }
  });

  app.post(
    '/api/ai/transcribe',
    bodyLimit({ maxSize: MAX_AUDIO_BYTES + 8192, onError: (c) => c.json({ error: 'Recording is missing or too large.' }, 413) }),
    auth,
    async (c) => {
      if (!transcribeLimit(c.get('user').id)) return c.json({ error: 'Too many requests. Try again in a minute.' }, 429);
      const provider = getTranscriptionProvider();

      if ((c.req.header('content-type') ?? '').startsWith('multipart/form-data')) {
        try {
          const form = await c.req.formData();
          const audio = form.get('audio');
          if (!(audio instanceof File) || !audio.size || audio.size > MAX_AUDIO_BYTES || !AUDIO_TYPES.includes(audio.type)) {
            return c.json({ error: 'Expected an M4A recording.' }, 400);
          }
          const hint = form.get('languageHint');
          return c.json(
            await provider.transcribeAudio({
              bytes: new Uint8Array(await audio.arrayBuffer()),
              mimeType: audio.type,
              languageHint: typeof hint === 'string' ? hint.slice(0, 16) : null,
            }),
          );
        } catch {
          return c.json({ available: false, simulated: false, provider: 'none' });
        }
      }

      let raw: unknown;
      try {
        raw = await c.req.json();
      } catch {
        return c.json({ error: 'Invalid request body.' }, 400);
      }
      const parsed = TranscribeJson.safeParse(raw);
      if (!parsed.success) return c.json({ error: 'evidenceId is required.' }, 400);

      // Authorisation through the caller's own RLS: can they see this voice note?
      const db = c.get('db');
      const { data: ev, error } = await db
        .from('evidence')
        .select('id, storage_path, evidence_type')
        .eq('id', parsed.data.evidenceId)
        .eq('evidence_type', 'voice_note')
        .maybeSingle();
      if (error || !ev) return c.json({ error: 'Voice note not found or not accessible.' }, 403);
      try {
        const { data: signed } = await db.storage.from('evidence').createSignedUrl(ev.storage_path as string, 600);
        return c.json(await provider.transcribeAudio({ audioUrl: signed?.signedUrl, mimeType: 'audio/m4a', languageHint: parsed.data.languageHint ?? null }));
      } catch {
        return c.json({ available: false, simulated: false, provider: 'none' });
      }
    },
  );

  return app;
}
