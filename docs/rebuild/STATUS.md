# MineX rebuild: status (updated 2026-12-15)

Branch: `rebuild/web-v2` (on top of the legacy snapshot `legacy-20261214-224142`). `main` is untouched.
New app: `apps/command`. Legacy app: `apps/web` (unchanged, still runs).

## Acceptance criteria

| Criterion | State | Evidence |
|---|---|---|
| All existing features implemented and verified | ✅ | `06-feature-parity.md`; 23 E2E workflows checked against the database |
| Critical security vulnerabilities resolved | ✅ (DB and web) | `07-security-report.md`; 29 DB security tests; 0021 |
| Critical workflows pass automated tests | ✅ | `08-test-report.md`: 76 Vitest + 23 Playwright, all green |
| Production build succeeds | ✅ | `npm run build` (SPA + server bundle); `npm run start` checked |
| No unresolved critical browser or console errors | ✅ | 40 screenshots with 0 console errors (`screens/`) |
| Performance targets verified | ✅ | `02-benchmarks.md`: nav p95 128 ms, LCP 820 ms cold, INP 48 ms, CLS 0, 0 failures |
| Mobile compatibility confirmed | ✅ | `11-mobile-compatibility.md`: 14 compatibility tests |
| Legacy backup verified and restorable | ✅ | `09-backup-verification.md` |
| Deployment and rollback documented | ✅ | `10-deployment-migration-rollback.md` |
| **Production rollout** | ⏸ **awaiting owner approval** | needs: fresh backup + `db dump` (DB password), dashboard settings (TOTP on, sign-up off), migrations 0019→0021, deploy |

## Documents (docs/rebuild)

| File | Contents |
|---|---|
| `01a`, `01b` | Audit: web, DB and RLS, mobile |
| `02-benchmarks.md` | Benchmarks and root-cause measurements |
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

## Backups

- `E:\MineX_Backups\MineX_Legacy_20261214-224142`: code bundle, archive and secrets (verified, with SHA256SUMS).
- `E:\MineX_Backups\MineX_LiveData_20261215-113914`: live tables, storage and auth users (read-only export).

Both secret-bearing folders are restricted to the owner account.

## Database migrations added by the rebuild

- `0020_rls_performance.sql` (+ rollback). Applied locally only.
- `0021_security_hardening.sql` (+ rollback). Applied locally only.
- Live is at 0018 without 0008 and 0019: see `10`, section 0.

## Local environment used for testing

- **Stack:** local Supabase started from a scratch copy of `supabase/` (mail port moved because another local stack uses 54324): `npx supabase start --workdir <scratch>/sb`. The repo `supabase/config.toml` now enables TOTP and disables sign-up.
- **Seeding:** demo seeds, then `apps/command/bench/volume-seed.sql` for realistic volume (local only).

## Deferred to the mobile phase

- Mobile defects listed in `01b` §B7.
- S9 (push-token re-registration).
- The Expo 58 upgrade, which clears the remaining toolchain advisories (1 critical and 8 high, none in v2's runtime).
- Physical-device testing.

## Owner decisions still open

1. Approve the production rollout (`10`, sections 1–4).
2. Supabase dashboard: disable public sign-up; confirm TOTP MFA is enabled.
3. Whether to drop the legacy `profiles.mfa_*` columns once v2 is primary. They exist only on databases that applied 0008; live never did.
