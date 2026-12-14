# MineX rebuild: status and recovery (2026-12-14)

## Recovery: the legacy app is preserved in three places
1. **Git branch `backup/legacy-20261214-224142` and tag `legacy-20261214-224142`.** These hold the exact working tree, including all uncommitted and untracked work such as migrations 0008–0019. Secrets are excluded.
   - Restore: `git checkout -b restore legacy-20261214-224142`.
   - Warning: `main` does NOT contain the previously uncommitted work. Do not reset or clean `main`.
2. **`E:\MineX_Backups\MineX_Legacy_20261214-224142\`**:
   - `git/minex-all-refs.bundle`: every ref. Restore with `git clone <bundle> MineX-restored`.
   - `source/minex-working-tree.tar`: the working tree, excluding node_modules, build output and env files.
   - `secrets/`: env files and the debug keystore, kept locally only. Never commit them.
3. **Legacy app code** is untouched in `apps/web`. Run it with `npm run web`.

Not backed up: live Supabase data and storage. The hosted project returned HTTP 526 for Auth and REST throughout this session, while Supabase's status page showed no platform incident. It needs owner attention in the Supabase dashboard. Once it is back, export the data before applying any migration.

## Done
- **Audit** (`01a`, `01b`). Root cause, measured: per-row RLS helper calls. Counting visible findings took 11.3 s; list pages hit the 8 s statement timeout; the legacy dashboard showed 0 critical findings at volume (evidence/).
- **`supabase/migrations/0020_rls_performance.sql` and rollback.** Same visibility for all 8 roles × 28 tables, and the same write-probe results. The count query dropped from 11,334 ms to 13 ms. **Applied locally only. Production needs approval.**
- **v2 app** (`apps/command`: Vite + React 19 + TanStack Router/Query + Hono API). All legacy screens and workflows are rebuilt. Type-check is clean.
  - Browser-tested: sign-in, dashboard, every nav page, and the corrective-action verify workflow (database, audit and notification writes confirmed).
- **Benchmarks** (`apps/command/bench/results`, same conditions: +40 ms RTT, synthetic volume):

  | | Legacy, original DB | Legacy + 0020 | v2 |
  |---|---|---|---|
  | Failed navigations | 15 of 27 | 0 of 27 | 0 of 27 |
  | Navigation p95 (content visible) | 6,188 ms | 443 ms | 119 ms |
  | LCP | 652 ms | 748 ms | 492 ms |

## Remaining
- **0021 security hardening.** S1–S3 and S8 in 01b, plus a definer RPC for grievance notifications, which RLS currently blocks for non-admins as it did in legacy.
- **Remaining browser checks.** Grievance transitions, work-proof review, issue assignment, MFA enrollment, risk-map focus and CSV export have not yet been exercised in a browser.
- **Automated tests:** Vitest unit tests and Playwright end-to-end tests.
- **Remaining docs:** architecture, design system, parity checklist, security report, deployment guide.
- **Repeat legacy runs.** The legacy dashboard probe should be re-run under the bench harness.
- **Deployment.** Apply 0020/0021 to production (with approval and after a data export), set the apps/command env (`.env.example`), and point MineX Field's `EXPO_PUBLIC_WEB_API_URL` at the new origin. The `/api/ai/*` contract is unchanged.
