# Deployment, database migration and rollback guide

> Nothing in this guide has been applied to production. Every production step needs the owner's
> explicit approval and a fresh backup (step 1). All of it has been rehearsed on the local stack.

## 0. Where production stands (checked 2026-12-15, read-only)

The live project (`wscablgkvzeaxnyptvgx`) is reachable again. The HTTP 526 errors seen on 2026-12-14 have stopped. Its API surface shows:

| Migration | Live | Needed by |
|---|---|---|
| 0001–0007, 0009–0018 | applied | everything |
| 0008 (legacy custom MFA columns) | **not applied** | nothing (v2 uses native MFA; 0021 handles both cases) |
| 0019 (field inspection workflow: `photo_exception`, `condition_on_sort_order`, `submit_work_proof_with_capture`) | **not applied** | the current MineX Field code **and** v2 |
| 0020, 0021 | not applied | v2 (`dashboard_summary`, `notify_grievance`, hardening) |

Also on live: public sign-up is enabled (`disable_signup: false`).

## 1. Back up production first

1. **Data and storage.** These were already captured once in `E:\MineX_Backups\MineX_LiveData_20261215-113914` (see 09). Take a fresh one immediately before migrating:
   ```
   node apps/command/bench/export-live.mjs E:\MineX_Backups\MineX_LiveData_<timestamp>
   ```
2. **Schema, policies and functions.** These need the database password from Supabase dashboard → Project Settings → Database:
   ```
   npx supabase db dump --db-url "postgresql://postgres:<password>@db.wscablgkvzeaxnyptvgx.supabase.co:5432/postgres" -f live-schema.sql
   npx supabase db dump --db-url "<same>" --data-only -f live-data.sql
   ```
3. Supabase dashboard → Database → Backups: confirm a recent point-in-time or daily backup exists.

## 2. Supabase dashboard settings (owner action)

1. **Authentication → Sign In / Providers → Email:** disable "Allow new users to sign up". MineX accounts are provisioned by administrators.
2. **Authentication → Multi-Factor:** TOTP must be **enabled** (enroll + verify) for v2's two-step verification.
3. **Authentication → URL Configuration:** add the v2 origin (e.g. `https://command.<domain>`) to the Site URL and Redirect URLs.
4. **API → CORS** (if restricted): allow the v2 origin.

## 3. Apply migrations (in order, each in its own transaction)

```
npx supabase link --project-ref wscablgkvzeaxnyptvgx
npx supabase db push            # applies pending files from supabase/migrations
```

Or run each file in the SQL editor in this order:

1. `0019_field_inspection_workflow.sql`. Required by the current mobile code; it is purely additive.
2. `0020_rls_performance.sql`. Same visibility (verified); adds indexes, so expect a few seconds of index builds on small tables.
3. `0021_security_hardening.sql`.

After each one, run these checks (SQL editor):

```sql
select count(*) from pg_policies where schemaname = 'public' and (qual ~ 'has_mine_scope\(' or with_check ~ 'has_mine_scope\(');  -- 0 after 0020
select has_function_privilege('anon', 'public.dashboard_summary(uuid)', 'execute');                                            -- false after 0021
```

## 4. Deploy MineX Command v2

**Requirements:** Node ≥ 20, plus one small process that serves both the SPA and the API. Alternatively, serve `dist/` from a CDN and run the process for `/api` only.

```
npm ci
cd apps/command
cp .env.example .env.local          # fill in the values below
npm run build                       # type-check + vite build + server bundle (dist/, dist-server/)
npm run start                       # node dist-server/prod.js on $PORT (default 8788)
```

| Variable | Where | Value |
|---|---|---|
| `VITE_SUPABASE_URL` | build time (browser) | `https://wscablgkvzeaxnyptvgx.supabase.co` |
| `VITE_SUPABASE_ANON_KEY` | build time (browser) | the project's anon / publishable key (public by design; RLS protects data) |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | server runtime | same values; used to verify callers' JWTs and for the CSP |
| `ALLOWED_ORIGINS` | server runtime | comma-separated browser origins for `/api` (e.g. `https://command.<domain>`) |
| `PORT` | server runtime | listen port (default 8788) |
| `AI_PROVIDER`, `AI_API_KEY` | server runtime | `mock` (default, labelled simulated) or a real provider |
| `TRANSCRIBE_PROVIDER`, `TRANSCRIBE_API_KEY` | server runtime | `none` (default) or `openai` |

No service-role key is used anywhere in v2.

**MineX Field:** set `EXPO_PUBLIC_WEB_API_URL` to the v2 origin. `/api/ai/classify-risk` and `/api/ai/transcribe` keep the legacy request/response contract (API tests), so no app change is needed beyond the URL. Builds that still point at the legacy origin keep working for as long as legacy runs.

**Cut-over:** run v2 alongside legacy on a new hostname, check it with the manager account, then move the primary hostname. Legacy keeps working against the migrated database (benchmarked: 0 failed navigations after 0021), so both can run in parallel during the transition.

## 5. Rollback

| Situation | Action |
|---|---|
| v2 has a problem | Point the hostname back at legacy (`npm run web` / the previous deployment). No database change needed: legacy runs on 0020+0021. |
| 0021 blocks a legitimate workflow | Run `supabase/rollback/0021_security_hardening.down.sql`. This **re-opens** S1–S8; fix forward as soon as possible. |
| 0020 must be reverted | Run `supabase/rollback/0021…down.sql` (if applied), then `supabase/rollback/0020_rls_performance.down.sql`. It restores the exact original policy text from `public._policy_backup_0020`. |
| Data loss | Restore from the Supabase backup (step 1.3), or re-insert from the JSON or SQL dumps (09, section 3). |
| Code | `git checkout legacy-20261214-224142`, or the bundle in `E:\MineX_Backups\MineX_Legacy_20261214-224142` (09). |

Both rollback scripts were tested on the local stack (0021: down then up with all 29 security tests; 0020: down, write probes, up).

## 6. Local development

```
npx supabase start                  # local stack (Docker); see supabase/config.toml
node supabase/seed/demo-seed.mjs    # with NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY set to the LOCAL values
npm run command                     # v2 on http://localhost:5173 (+ API on 8788 via npm run dev:api in apps/command)
npm run command:test                # unit + API + DB + mobile compatibility
npm run command:e2e                 # Playwright end-to-end
```

| Port | Service |
|---|---|
| 5173 | v2 dev |
| 8788 | v2 API / production server |
| 3000 | legacy web |
| 54321 | local Supabase API |
| 54322 | local Postgres |
