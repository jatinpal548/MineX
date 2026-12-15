# Performance benchmarks: legacy vs MineX Command v2

## Conditions (identical for both apps)

- **Data:** local Supabase with migrations 0001–0021 (the "original DB" rows use 0001–0019), loaded with the demo seed plus `apps/command/bench/volume-seed.sql`: 1,502 inspections, 6,003 findings, about 4,000 corrective actions, about 4,000 evidence rows and 8,000 audit entries. Every synthetic row is labelled `[SYNTH]`.
- **Network:** `bench/latency-proxy.mjs` adds 20 ms each way (40 ms RTT), the measured distance to the hosted project.
- **Builds:** production builds (`next build` / `vite build`) served by their production servers; Chromium through Playwright, 1440×900, no CPU throttling.
- **User:** the demo Mine Manager.
- **Runs:** `bench/run-bench.mjs`, 5 rounds × 9 navigations = 45 per app. Raw results are in `apps/command/bench/results/*.json` and `docs/rebuild/evidence/`.
- **Definitions:**
  - *Visible:* the click until the destination's `h1` and data are rendered with no skeleton.
  - *Settled:* additionally, all data requests have finished. For v2 this includes background revalidation and the next-page prefetch; no user waits on those.
  - *INP proxy:* the longest Event Timing entry for the navigation clicks.
  - *JS:* compressed bytes (`encodedBodySize`) for the first load.

## Root cause measured in Postgres (manager session, RLS active)

| Query | Before 0020 | After 0020 |
|---|---|---|
| `count(*)` of visible findings (4,803) | **11,334 ms** | **12.8 ms** |
| First 20 findings, newest first | 10,293 ms | 5.2 ms |
| `count(*)` corrective actions | 6,698 ms | 4.9 ms |
| Dashboard summary RPC (new) | n/a | 50 ms |
| Visibility snapshot, 8 roles × 28 tables | about 15 min | 3.7 s |

## Results

| Metric | Legacy, original DB | Legacy, DB with 0020+0021 | **v2, DB with 0020+0021** | Target |
|---|---|---|---|---|
| Failed navigations (error screens) | **15 / 27** | 0 / 45 | **0 / 45** | 0 |
| Dashboard figures correct at volume | **No**: showed 0 open and 0 critical findings | Yes | **Yes** | |
| Navigation, visible, p50 | (cached errors) | 100 ms | **56 ms** | <200 ms |
| Navigation, visible, p95 | 6,188 ms | 295 ms | **128 ms** | <200 ms |
| Revisit of a cached screen, visible | n/a | 70–224 ms | **43–61 ms** | |
| Cold first load LCP (no cache) | 652 ms (rendering zeros) | **2,240 ms** | **820 ms** | <1.5 s |
| CLS | 0.0001 | 0.0001 | **0** | <0.1 |
| INP proxy, worst of 45 | 56 ms | 96 ms | **48 ms** | <200 ms |
| JS transferred, first load | 192 kB (measured differently) | 348 kB | **210 kB** | |
| Full-page loaders during navigation | skeleton route per click | skeleton per click | **none** for cached screens; a skeleton only after 300 ms | 0 unnecessary |

Run-to-run variance across three v2 runs: navigation p95 82–128 ms; LCP 268–820 ms (the low figures
came from runs where the persisted cache was warm); INP 40–56 ms after the deferred-rows change.

## Improvements made during verification

1. **Cold-start redirect loop.** The router was invalidated while auth was still loading, so it went to `/login` and back on every cold start (a visible flash, about 250 ms). Fixed in `main.tsx`.
2. **Interaction latency on revisits.** Rendering 50 cached rows inside the click frame cost up to 176 ms. Tables now render the first 16 rows immediately and the rest at lower priority, bringing the worst case to 48 ms.
3. **Dashboard RPC.** It scanned an unindexed CTE for the attention queue (about 4,800 × 3,200 comparisons). Indexed lookups and grouped trends cut it from 294 ms to 50 ms with identical output (MD5 compared).

## Network behaviour (v2, verified in traces)

- **Cold start:** HTML, then one JS wave, then 4 identity requests in parallel, then 1 dashboard RPC. The activity feed and unread count load alongside and never block.
- **Navigation:** 0 identity requests. Lists make 1 request plus a background prefetch of the next page. Detail screens make 1 embed request plus one signing request per bucket.
- **Realtime:** one channel per session, with no polling except urgent reports (30 s; incidents are not published) and dispatch expiry (60 s).
- **Signed out:** the persisted cache is keyed per user and deleted on every sign-out. Signed URLs and search results are never persisted.
