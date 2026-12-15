# Automated test report (2026-12-15, branch `rebuild/web-v2`)

All suites run against the **local** Supabase stack. `tests/support/local.ts` refuses any non-local URL.

| Suite | Command (in `apps/command`) | Result |
|---|---|---|
| Lint (ESLint 9, TS + react-hooks) | `npm run lint` | clean |
| Types (app, server, tests) | `npm run typecheck` | clean |
| Unit: business rules, permissions, validation, formatting | `npx vitest run tests/unit` | 18 / 18 |
| API: auth, validation, size caps, rate limits, deactivated accounts, CORS, mobile contract | `npx vitest run tests/api/api.test.ts` | 17 / 17 |
| MineX Field compatibility: mobile write shapes as field users | `npx vitest run tests/api/mobile-compat.test.ts` | 14 / 14 |
| Database security: RLS, privileges, workflow triggers (29 probes, positive and negative) | `npx vitest run tests/db` | 30 / 30 |
| Deep RLS equivalence: original vs rewritten policies, same data | `RLS_EQUIVALENCE=1 npx vitest run tests/db` | pass (about 15 min) |
| End-to-end (Playwright, Chromium), each asserted in the database | `npx playwright test` | 23 / 23 |
| Production build | `npx vite build` | OK (41 chunks) |
| Legacy build (dependency changes) | `next build` | OK |
| Mobile type-check (dependency and DB changes) | `tsc --noEmit` (apps/mobile) | OK |

## End-to-end coverage

- **Authentication:**
  - wrong password;
  - a protected deep link redirects to sign-in and returns afterwards;
  - the session survives a reload;
  - sign-out clears both the session and the per-user cache.
- **RBAC:**
  - inspector and worker are sent to MineX Field;
  - HR sees people screens only, and is refused compliance by URL;
  - a manager cannot open another mine's action (RLS);
  - a deactivated account is locked out.
- **Corrective actions:**
  - verify: status, verifier taken from the session, audit row, notification; then no further workflow and no dispatch board, and a single verification entry;
  - reject with a reason;
  - status change plus audit row;
  - assign through dispatch;
  - closure evidence: a storage object and a row under the mine path;
  - realtime: the row appears without a reload.
- **MFA:** enroll TOTP, sign-in requires AAL2, a wrong code is rejected, a correct code from a fresh window is accepted, then the factor is removed.
- **Skill-based issue assignment:** confirm the trade, choose a qualified worker, then check the corrective action's instructions.
- **Grievances:** open → acknowledged → investigating → resolved (note) → closed, with 4 audit rows, the manager as actor, and assignee notifications.
- **Work proof:** answer the checks, approve, then check the attempt decision and that the action is verified.
- **Other screens:**
  - CSV export row count equals the database count;
  - notifications are marked read;
  - evidence thumbnails load and the full-size view opens and closes;
  - the mine switcher scopes counts and survives navigation;
  - an unknown record or route shows a scoped error, not a crash.

## Defects found and fixed while testing

1. **Grievance note wiped.** A resolution note typed while "Start review" was still in flight was cleared by that step's success handler.
2. **Cold-start redirect loop.** The app went to `/login` and back on every cold start (see 02-benchmarks).
3. **Phone list layout.** On phones the status column was pushed off-screen.
4. **Ambiguous dates.** Short dates from another year showed without the year (for example "22 Dec" for an overdue item from last year).
5. **Duplicate audit entry.** The verification appeared twice in the audit timeline.
6. **Dispatch board on closed actions.** It remained visible after an action was closed.
7. **Test harness errors.** Three bugs in my own tooling were caught and fixed: probes used PL/pgSQL syntax inside `EXECUTE`; JS bytes were measured inconsistently; and a fixture collision made a worker look "busy".

## Not automated

- Lighthouse (LCP, CLS and INP are measured by the Playwright harness instead).
- Physical phone devices (layouts are checked at 390 px).
- The transcription provider (requires a paid API key).
- Push notifications (require Expo credentials).
