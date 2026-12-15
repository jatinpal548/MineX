# MineX Command v2: architecture

## System view

```
 MineX Field (Expo, Android) ──┐                ┌── Supabase (unchanged service)
                               │   PostgREST    │   Postgres + RLS (0001–0021)
 MineX Command v2 (browser) ───┼──────────────► │   Auth (+ native TOTP MFA)
   Vite SPA, React 19          │   Realtime ws  │   Storage (evidence, documents, work-proof)
   TanStack Router + Query     │   Storage      │   Realtime publication
                               │                └── Edge Function dispatch-maintenance (unchanged)
                               │
 Both clients ── POST /api/ai/* ──► Command API (Hono, Node) ── verifies the caller's JWT, then uses
                                    the caller's RLS-scoped client. Holds AI/transcription secrets.
```

**Trust boundary:** Postgres. Every read and write from either client runs as the signed-in user
under RLS and privilege grants, plus triggers that enforce the workflow rules (0019, 0021). The
browser is never trusted. Legacy server actions also ran under the user's JWT, so moving those calls
to the browser removes no protection. The protections that matter now live in the database, where the
mobile app is bound by them too.

## Front end (`apps/command/src`)

| Area | Files | Notes |
|---|---|---|
| Boot | `main.tsx` | Restores the user's persisted query cache from IndexedDB before the first route renders. Shows a blank splash only while auth state is read from storage (under 50 ms). |
| Auth | `lib/auth.tsx` | Session from supabase-js, plus the AAL2 check for MFA. `meQuery` loads profile, roles, mine ids and mines **in one parallel wave**. Only roles inside their validity window grant permissions. Any sign-out clears the in-memory cache and that user's IndexedDB entry. |
| Routing | `router.tsx`, `lib/search.ts` | Code-based TanStack Router. Each page is a lazy chunk, and loaders call `ensureQueryData(..., revalidateIfStale)`, so a cached screen renders at once and refreshes in the background. Data preloads on hover and focus. A skeleton appears only after 300 ms. Every filter is a validated URL search param, and `?mine=` is retained across navigation. |
| Data | `data/*.ts` | `queryOptions` factories. The first query-key element is the domain root, which realtime invalidation relies on. Each screen makes one request with nested PostgREST embeds where legacy made sequential waves. Lists paginate 50 rows with an exact count and prefetch the next page. |
| Realtime | `lib/realtime.ts` | **One** multiplexed channel per session. Each table maps to the query-key roots it affects. Bursts are coalesced (250 ms), and only mounted queries refetch. Notifications are filtered to the recipient. |
| Mutations | `data/governance.ts`, `data/people.ts`, `data/inbox.ts` | Same guards as the legacy server actions, plus a check that a row actually changed (legacy reported success on 0 rows). Updates are optimistic with rollback on error. |
| UI kit | `components/ui/*` | Primitives, tables, hand-written SVG charts and toasts. No component library runtime besides Radix primitives for dialogs. |

## API (`apps/command/server`)

- `app.ts`, `createApi(env)`: CORS allow-list, `secureHeaders`, per-route body limits, per-user rate
  limits, and zod validation. `auth` middleware: verify JWT → reject deactivated profiles → bind the RLS client.
- `prod.ts`: serves `dist/`. Hashed assets get `immutable`; `index.html` gets `no-cache`. Unknown paths fall back to the SPA. Responses are compressed and carry a strict CSP.
- `dev.ts`: API only (Vite serves the SPA in development and proxies `/api`).

## Database changes made by the rebuild

| Migration | Purpose |
|---|---|
| `0020_rls_performance.sql` | Rewrites every public policy to evaluate its helper functions once per statement (InitPlan) instead of per row, with identical semantics (verified). Adds 24 indexes and the `dashboard_summary(p_mine)` RPC (security invoker). |
| `0021_security_hardening.sql` | Profile column privileges; append-only audit log with the actor taken from the session; database-enforced inspection, corrective-action and grievance transitions; `notify_grievance` RPC; scoped evidence uploads; anon execute revoked; oversight roles fixed. |

Both have rollback scripts in `supabase/rollback/`.

## Request budget per screen (cold cache)

| Screen | Legacy | v2 |
|---|---|---|
| Any navigation (identity) | middleware session refresh + profile/roles + mines chain, every time | 0: identity cached for the session |
| Dashboard | ~3 waves, 12–14 requests, up to 5,000 rows transferred | 1 RPC (aggregates only) + 1 activity request, in parallel |
| Corrective action detail | ~4 waves, ~15 requests | 1 embed request + timeline + one signing call per bucket |
| Inspection detail | 2–3 waves | 1 embed request + 1 signing call |
| List pages | 1 request with a count that timed out at volume | 1 request (fast count after 0020) + background prefetch of the next page |
