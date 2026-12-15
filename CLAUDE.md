# MineX: instructions for Claude

Resume from `docs/rebuild/STATUS.md` (current state, blockers, next steps). Do not repeat completed work.

## Repository

- **Web:** `apps/command` is the new web app (v2: Vite, React 19, TanStack Router/Query, Hono API). The legacy Next.js app (`apps/web`) was removed on 15 Dec 2026 at the owner's request; it is preserved in tag `legacy-20261214-224142` and `E:\MineX_Backups\MineX_Legacy_20261214-224142`.
- **Mobile:** `apps/mobile` is MineX Field (Expo). Do not rebuild it until the web app is fully verified and the owner starts the mobile phase.
- **Database:** `supabase/migrations` (0001–0021). Each rebuild migration has a rollback in `supabase/rollback/`.
- **Working branch:** `rebuild/web-v2`. Legacy recovery point: tag `legacy-20261214-224142`.

## Non-negotiable rules

- **Production database (`wscablgkvzeaxnyptvgx`):**
  - never reset it;
  - never apply migrations, or run destructive or write SQL, without the owner's explicit approval *and* a verified fresh backup;
  - read-only inspection is fine.
- **Never print, log, commit or persist secrets**, including the DB password, service-role key and `.env*` files. Read `PGPASSWORD` only from the environment; check for its presence without echoing it. Keep TLS verification on (`sslmode=verify-full`); never disable certificate checks.
- **Backups:** never overwrite or delete anything in `E:\MineX_Backups\`; write new timestamped folders only.
- **Git:**
  - do not reset, clean or rewrite `main`, the backup branch or the legacy tag;
  - `main` lacks the legacy uncommitted work, which exists only in the tag and the backups;
  - commit only on `rebuild/web-v2` (or a branch the owner names).
- **Tests and seeds** run against the local Supabase stack only (`tests/support/local.ts` enforces this). `bench/volume-seed.sql` is local-only synthetic data.
- **Mobile contract:** do not break MineX Field (`docs/rebuild/11-mobile-compatibility.md`):
  - client UUIDs and `client_ref`;
  - storage paths;
  - status strings;
  - FK names used in embeds;
  - notification titles;
  - `/api/ai/*` contracts.
- **Security boundary:** Postgres RLS, grants and triggers. Do not weaken a policy for performance. Prove equivalence (`bench/rls-equivalence.mjs`, `tests/db`).

## Quality bar

- **Before declaring work done:**
  - `npm run lint`, `npm run typecheck`, `npm test` and `npm run test:e2e` in `apps/command` are green;
  - changes are verified in the browser;
  - mutations are checked in the database, not just the UI.
- **UI:** industrial, dense and anti-AI-slop (`docs/rebuild/05-design-system.md`).
  - No card grids, gradients, glow, emoji or pill badges, and no decorative charts or animation.
  - Performance over decoration.
- **Performance targets** (re-measure with `bench/run-bench.mjs` under the latency proxy): navigation under 200 ms, LCP under 1.5 s, INP under 200 ms, CLS under 0.1, no failed navigations.
- **Status file:** update `docs/rebuild/STATUS.md` after every major milestone.
