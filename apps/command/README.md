# MineX Command v2

The MineX web command centre: inspections, findings, corrective actions, dispatch, work proof, compliance,
people and operations for mine managers and officers. Field roles use MineX Field (`apps/mobile`).

Stack: Vite + React 19, TanStack Router and Query, Supabase (RLS is the security boundary), and a small Hono API for
the AI endpoints. See `docs/rebuild/04-architecture.md`.

## Run

```
cp .env.example .env.local          # VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY (+ server values)
npm run dev:web                     # http://localhost:5173
npm run dev:api                     # http://127.0.0.1:8788 (only needed for /api/ai/*)
npm run build && npm run start      # production: SPA + API on $PORT (default 8788)
```

From the repo root: `npm run command`, `npm run command:build`, `npm run command:start`.

## Test (local Supabase only)

```
npm run lint && npm run typecheck
npm test                            # unit, API, DB security, MineX Field compatibility
npm run test:e2e                    # Playwright, 23 workflows asserted in the database
RLS_EQUIVALENCE=1 npx vitest run tests/db   # deep check: rewritten vs original RLS (~15 min)
```

## Benchmarks

`bench/`: latency proxy, volume seed (local only), `run-bench.mjs`, RLS equivalence and write probes.
Results are in `bench/results/` and `docs/rebuild/02-benchmarks.md`.
