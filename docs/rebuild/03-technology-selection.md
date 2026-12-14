# MineX Command v2: technology selection

Status: decided (2026-12-14). Scope: the web command centre (`apps/command`). The mobile app (MineX Field)
and the Supabase backend stay in place; the web app must stay data- and API-compatible with both.

## Constraints from the audit

| Constraint | Consequence |
|---|---|
| All data, auth, storage and realtime live in Supabase (Postgres + RLS) and are shared with MineX Field. | Keep Supabase. The schema, RLS, RPCs, storage paths, notification titles and FK names are a contract (see `01-audit-report.md`). |
| RLS already enforces row access for every role. The legacy web uses the anon key + the user's JWT, never the service role. | The browser can query Supabase directly with the same guarantees. The server is not a security boundary for data reads. |
| Mobile calls `POST /api/ai/classify-risk` and `POST /api/ai/transcribe` on the web origin with a Bearer token. AI keys and MFA secrets must stay server-side. | The new web origin must still serve these paths. A small server is still needed. |
| Legacy: every route is a dynamic server render (`force-dynamic`), behind middleware that calls Supabase on each request, with a layout that re-loads the user's profile, roles and scope on each navigation. | Every click costs browser → Next server → several Supabase round trips → HTML/RSC payload. The client router cache is 20 s. This is the core latency problem (measured in `02-legacy-benchmarks.md`). |

## Options compared

Scores: 1 (poor) to 5 (best), judged for this workload: an authenticated, data-dense, frequently navigated
internal tool. SEO and anonymous first-visit rendering do not matter here.

| Criterion | Next.js 15 RSC (legacy) | React Router 7 / Remix SSR | SvelteKit SSR | **Vite SPA + TanStack Router/Query + Hono** |
|---|---|---|---|---|
| Internal navigation | 2: server round trip on every click | 3: loaders run on the server, still a round trip | 3: same | **5: cached data renders immediately, background revalidate, preload on hover/intent** |
| Initial load (cold) | 4: streamed HTML | 4 | 5 | 4: static shell from CDN + one direct Supabase hop; mitigated by a small bundle and a persisted cache |
| Repeat load (warm) | 3 | 3 | 3 | **5: IndexedDB-persisted query cache paints before the network** |
| Rendering efficiency | 3 | 3 | 5 | 4: React 19 + fine-grained query subscriptions + virtualization |
| Real-time | 2: `router.refresh()` re-renders the whole route on the server | 3 | 3 | **5: realtime events patch or invalidate only the affected query keys** |
| Optimistic updates with rollback | 2: server actions + refresh | 3 | 3 | **5: first-class in TanStack Query (`onMutate` / rollback)** |
| Supabase compatibility | 5 | 5 | 5 | 5: `supabase-js` in the browser, RLS-enforced |
| Security | 4 | 4 | 4 | 4: same RLS boundary; secrets only in the Hono API; strict CSP possible because there is no SSR inline data |
| Maintainability / types | 3: server/client boundary is easy to get wrong | 4 | 3: smaller ecosystem for data-dense UI | **5: end-to-end typed routes and search params; one data-access layer** |
| Deploy complexity | 3: Node server required for every page | 3 | 3 | **4: static assets + one small API service (or serverless functions)** |
| Team familiarity (React, TS) | 5 | 4 | 2 | 5 |

### Why the selected architecture is faster

1. **Fewer network hops per interaction.** Legacy: browser → Next server → Supabase (×N serial queries) → RSC payload → browser.
   v2: browser → Supabase, with the queries for a screen running in parallel, and nothing at all when the cache is fresh.
2. **No per-navigation identity reload.** The session, profile, roles and scope load once and stay in memory, kept
   fresh by Supabase auth events. Legacy re-derived them in middleware and in the layout on every request.
3. **Stale-while-revalidate everywhere.** Revisiting a list shows the cached rows instantly and refreshes in the background.
   Hover and keyboard focus on a link preload the next screen's data before the click.
4. **Targeted realtime.** One multiplexed channel; each event maps to the query keys it affects.
5. **Aggregation in Postgres.** Dashboard counts come from one `SECURITY INVOKER` RPC (RLS still applies) instead of
   many count queries.
6. **RLS cost fixes and missing indexes** (migration `0020_performance.sql`): `auth.uid()` wrapped in `(select ...)`
   so it is evaluated once per statement, not once per row, plus indexes on the columns the policies and list screens filter on.

## Selected stack

| Layer | Choice | Reason |
|---|---|---|
| Build | Vite 6 | Fast builds, fine-grained code splitting, no server runtime needed for pages |
| UI runtime | React 19 | Same language as the mobile app and the shared packages |
| Routing | TanStack Router (code-based route tree) | Type-safe params and search params, route-level code splitting, intent preloading, `pendingMs` so fast loads never flash a spinner |
| Server state | TanStack Query v5 + IndexedDB persister | Cache, dedupe, parallel queries, optimistic mutations with rollback, background refetch |
| Data | `@supabase/supabase-js` in the browser (anon key + user JWT) | RLS is the authorisation boundary, as it is for mobile |
| Server API | Hono on Node (`apps/command/server`) | Keeps `/api/ai/*`, `/api/auth/mfa/*` and `/reports/export` at the same paths; holds AI and MFA secrets; serves the built SPA |
| Styling | Tailwind CSS v4 + CSS variables design tokens | Zero-runtime CSS, one token source |
| Primitives | Radix UI (Dialog, DropdownMenu, Popover, Tooltip, Tabs) | Accessible behaviour without visual opinions |
| Tables / lists | Hand-built table + TanStack Virtual for long lists | Small, keyboard-accessible |
| Charts | Hand-written SVG chart components | Every chart in the app is a bar, line or stacked bar; Recharts (~90 kB gz) is not justified |
| Map | Leaflet, lazy-loaded on the risk-map route only | Keeps the shell small |
| Validation | Zod (forms + API inputs) | One schema for client checks and server enforcement |
| Tests | Vitest (unit), Playwright (end-to-end, against a local Supabase stack), Lighthouse CI (performance) | |

Removed from the web bundle: Next.js, Recharts, three.js / React Three Fiber / threeui (a decorative 3D scene on
the login screen with no workflow purpose), react-leaflet (plain Leaflet is enough for one map).
