# MineX rebuild: status and resume point

Last updated: 2026-12-15. Read this first when resuming. Standing rules are in `/CLAUDE.md`.

## 1. Where things are

| Item | Location / value |
|---|---|
| Working branch | `rebuild/web-v2`. HEAD `972714a`; the working tree was clean at the last update. |
| Legacy recovery point | branch `backup/legacy-20261214-224142`, tag `legacy-20261214-224142` (commit `78e8dd0`): the exact legacy working tree, including work that was never committed |
| `main` | Untouched (`e1dbdf6`). **It does NOT contain** the legacy uncommitted work (migrations 0008–0019 etc.); that work exists only in the tag above, the bundle and the archive. Never reset or clean `main`. |
| New web app (v2) | `apps/command`: Vite + React 19 + TanStack Router/Query + Supabase + Hono API |
| Legacy web app | `apps/web`: Next.js 15, unchanged and still runnable (`npm run web`) |
| Mobile app | `apps/mobile`: Expo, unchanged (the rebuild is a later phase) |
| Rebuild docs | `docs/rebuild/` (index in section 8) |

## 2. Backups (outside the repo, never overwrite)

| Backup | Path | Verified |
|---|---|---|
| Legacy code: git bundle (all refs), source tar, secrets (env files, debug keystore), `SHA256SUMS.txt` (4,254 files) | `E:\MineX_Backups\MineX_Legacy_20261214-224142` | ✅ Bundle verifies; clone + tag checkout matches the tar for all 319 files (ignoring CRLF). Secrets match by SHA-256. `secrets/` is restricted to the owner, SYSTEM and Administrators. |
| Live data via REST (service role, read-only): 38 tables / 125 rows, 7 storage objects, 5 auth users (no password hashes), `counts.json`, `SHA256SUMS.txt` | `E:\MineX_Backups\MineX_LiveData_20261215-113914` | ✅ Checksummed; owner-only ACL |
| **Missing:** a live `pg_dump` of the full DDL, functions, triggers, grants, policies, and the auth schema | — | ❌ Blocked (section 5) |

Tooling: `apps/command/bench/export-live.mjs <outDir>` performs the REST/storage export. It refuses to overwrite files and never prints the key.

## 3. Database migration status

| Migration | Repo | Local test stack | **Live project** (`wscablgkvzeaxnyptvgx`) |
|---|---|---|---|
| 0001–0007, 0009–0018 | ✅ | ✅ | ✅ applied |
| 0008 legacy custom MFA columns | ✅ | ✅ | ❌ never applied (good: no MFA secrets in production) |
| 0019 field inspection workflow (`photo_exception`, `condition_on_sort_order`, `submit_work_proof_with_capture`) | ✅ | ✅ | ❌ **not applied**, yet the current mobile code and v2 require it |
| 0020 RLS performance + indexes + `dashboard_summary` RPC | ✅ (+ `supabase/rollback/0020…down.sql`) | ✅ | ❌ not applied |
| 0021 security hardening | ✅ (+ `supabase/rollback/0021…down.sql`) | ✅ | ❌ not applied |

Live state was inferred from the PostgREST API surface (read-only). The exact live DDL and policy drift still need the `pg_dump` (section 5).
**No production migration has been applied. Do not apply any without the owner's explicit approval.**

## 4. Completed work (verified)

- **Audit.** `01a` (web), `01b` (DB, RLS, mobile).
  - Measured root cause: per-row RLS helper calls. A findings count took 11.3 s; list pages hit the 8 s timeout; the legacy dashboard showed **0 critical findings** at volume.
- **0020.** Identical visibility for 8 roles × 28 tables (snapshot, plus a deep test comparing the original and rewritten policies on the same data). Identical write-probe results. The count query dropped from 11,334 ms to 12.8 ms; `dashboard_summary` takes 50 ms.
- **0021.** Fixes S1–S8:
  - profile column grants (secrets unreadable, no self-reactivation);
  - append-only audit log with the actor taken from the session;
  - database-enforced inspection submit path, CA verify/reject (verify roles, verifier from the session) and grievance state machine;
  - `notify_grievance` RPC;
  - evidence uploads scoped to the uploader's mines;
  - anon execute revoked, with the `authenticated` set preserved exactly;
  - oversight roles fixed.

  29 DB security tests pass. Rollback tested down → up.
- **v2 app.** Full feature parity (`06`), Supabase-native TOTP MFA, a deactivated-account lockout (app + API), and the per-user IndexedDB cache cleared on any sign-out.
- **Dependencies.** Same-major overrides plus `next` 15.5.29: critical 4 → 1, high 14 → 8. The remainder is Expo toolchain only and needs Expo 58 (mobile phase).
- **Tests.** All green:
  - ESLint and type-checks (app, server, tests);
  - Vitest: 18 unit, 17 API, 30 DB, 14 MineX Field compatibility tests;
  - Playwright: 23 E2E workflows, each asserted in the database.
- **Performance** (production builds, 40 ms RTT proxy, about 6,000 findings).

  | Measure | Legacy (DB fixed) | v2 |
  |---|---|---|
  | Navigation p95 | 295 ms | 128 ms |
  | Cold LCP | 2,240 ms | 820 ms |
  | INP | 96 ms | 48 ms |
  | JS transferred | 348 kB | 210 kB |
  | Failed navigations | 0 / 45 | 0 / 45 |

- **Build and start.** `npm run build` and `npm run start` in `apps/command` were checked end to end (the tsup config bundles `@coalguard/*`).
- **Documentation:** `02`–`11` written; see section 8.

## 5. Current blocker

**The live Postgres password is not reachable from Claude Code.** The owner set `PGPASSWORD` in their own PowerShell window. This session runs under the Claude desktop app, so the variable is not inherited (checked: Process, User and Machine scopes are empty, and there is no `pgpass.conf`). The value was never printed.
There were no Terminal-panel tabs at the time, and the work was interrupted before one was opened.

Options for the owner (pick one):

1. **Recommended.** Start Claude Code (`claude`) from the PowerShell window where `PGPASSWORD` is set, so it inherits the variable.
2. Run the prepared backup/preflight script (to be written in the next session) in that PowerShell window. It reads `$env:PGPASSWORD`, which psql/pg_dump honour natively.
3. Set `PGPASSFILE` to a pgpass file with owner-only permissions. Delete it afterwards.

Connection (Session Pooler; password only from the environment):

- host `aws-0-ap-northeast-1.pooler.supabase.com`, port `5432`, database `postgres`, user `postgres.wscablgkvzeaxnyptvgx`
- TLS must be verified: `sslmode=verify-full`, plus `sslrootcert=system` (libpq ≥ 16) or the Supabase CA certificate from the dashboard (Database settings → SSL).
- Client tools: none are installed on the host. Use the Docker images `postgres:16-alpine` or `public.ecr.aws/supabase/postgres:15.20.0.006` (`pg_dump` must be ≥ the server major version; check `select version()` first). Pass the variable as `docker run -e PGPASSWORD …` (name only, never the value).

The owner reports that the Supabase auth settings (disable sign-up, enable TOTP) are configured. This has **not yet been re-verified** via `/auth/v1/settings`.

## 6. Exact next steps (backup and preflight only; NO production changes)

1. Confirm `PGPASSWORD` is visible to the session (check presence only, never print it). `psql "host=… sslmode=verify-full sslrootcert=system" -c "select version(), current_user"`.
2. Create `E:\MineX_Backups\MineX_LiveDB_<timestamp>\` with:
   - `pg_dump --format=custom --no-owner` of the whole database, covering the `public`, `auth`, `storage` and `supabase_migrations` schemas, data included;
   - `pg_dump --schema-only` as readable SQL;
   - `pg_dumpall --globals-only`, or a roles listing if the pooler forbids it;
   - CSV listings of `pg_policies`, function definitions, triggers, indexes and grants;
   - storage objects: the REST export already exists; re-run `export-live.mjs` into the same folder;
   - `SHA256SUMS.txt`, with ACL restricted to the owner.
3. Restore test: load the custom dump into a throwaway local Postgres container (the supabase/postgres image, so the `auth` and `storage` schemas exist). Compare row counts per table against live and against `counts.json`, and check that policies, functions and triggers exist.
4. Drift report: compare the live schema dump against the repository migrations 0001–0018. Read `supabase_migrations.schema_migrations` if it exists. Diff the policies and function bodies. Confirm 0008 and 0019 are absent.
5. Prerequisites: does 0019's template seed conflict with the live template ids? Are the constraint and trigger names 0019–0021 reference present? Are the policy names 0020/0021 alter or drop present? Does `can_manage_dispatch` exist? Do the `field_access` and `worker_only` signatures match?
6. Rehearsal: on the restored copy, apply 0019 → 0020 → 0021 in order. Run the 0020 guard query, `tests/db/security.sql` (adapting the demo emails to the live accounts or creating rehearsal fixtures), the RLS equivalence (`bench/rls-equivalence.mjs` with live users) and `tests/api/mobile-compat.test.ts` against a stack started on the restored data. Check row counts and integrity (FKs, orphans) before and after.
7. Write `docs/rebuild/12-production-preflight.md` with the results and a go/no-go, then **ask the owner for approval**. Do not apply migrations to production before that approval.

## 7. Important architectural decisions (see `03`, `04`)

- Keep Supabase; **Postgres RLS, grants and triggers are the security boundary** for both web and mobile. The browser queries Supabase directly with the user's JWT, which is the same trust model as legacy server actions and mobile. No service-role key is used in v2.
- SPA with cached-data-first navigation (TanStack Query, persisted to IndexedDB per user). One realtime channel invalidates query-key roots. Route loaders use `ensureQueryData(revalidateIfStale)`. Skeletons appear only after 300 ms.
- Hono API only for secret-bearing work: `/api/ai/classify-risk` and `/api/ai/transcribe` keep the legacy contract used by MineX Field.
- Native Supabase TOTP MFA replaces the legacy custom MFA (insecure, never enforced). Legacy `/api/auth/mfa/*` was not carried over.
- CSV export moved to the client under RLS (replaces `/reports/export`).
- `rebuild/web-v2` sits on the legacy snapshot. The legacy app keeps working against the 0020+0021 database (benchmarked), so the web rollback needs no database change.
- Local test stack: Supabase run from a scratch copy of `supabase/` (another local project uses port 54324). The demo-seed copies are patched for local IDs/http. The synthetic volume seed is `apps/command/bench/volume-seed.sql` (local only).

## 8. Document index (`docs/rebuild/`)

| File | Contents |
|---|---|
| `01a-audit-web-app.md`, `01b-audit-database-and-mobile.md` | Audit |
| `02-benchmarks.md` | Benchmarks |
| `03-technology-selection.md` | Technology selection |
| `04-architecture.md` | Architecture |
| `05-design-system.md` | Design system |
| `06-feature-parity.md` | Feature parity |
| `07-security-report.md` | Security report |
| `08-test-report.md` | Test report |
| `09-backup-verification.md` | Backup verification |
| `10-deployment-migration-rollback.md` | Deployment, migration and rollback |
| `11-mobile-compatibility.md` | Mobile compatibility |
| `evidence/`, `screens/` | Supporting evidence and screenshots |

## 9. Deferred (mobile phase)

- Mobile defects (`01b` §B7).
- S9 (push-token re-registration).
- S10 (anonymous grievance raiser visible through the API).
- The Expo 58 upgrade (remaining toolchain advisories).
- Physical-device testing.
- Dropping the legacy `profiles.mfa_*` columns where 0008 exists (owner decision).

## Final submission sprint (2026-12-15, in progress)

- [x] Mobile checkpoint: tag `mobile-pre-sprint-20261215`.
- [x] Final demo seed: `supabase/seed/final/demo.sql` (fixed IDs, fictional, labelled demo) + `upload-evidence.mjs`; registered in `config.toml [db.seed]`. Dry-run passed locally (rolled back).
- [x] AI: Groq/OpenAI-compatible LLM + Whisper transcription providers (`AI_PROVIDER=groq`, `TRANSCRIBE_PROVIDER=groq`, `GROQ_API_KEY`); falls back to the labelled heuristic without a key.
- [ ] New hosted Supabase project: blocked on `npx supabase login` (owner action). Then `projects create`, `link`, `db push --include-seed`, `config push`, upload evidence.
- [ ] Point `apps/command/.env.local` and `apps/mobile/.env` at the new project; verify web; emulator test; APK (local Gradle build, `android/`).
- Mobile app renamed "MineX" in `app.json`.
