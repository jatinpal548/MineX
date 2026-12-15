# Security verification report (2026-12-15)

Scope: the legacy web app, the Supabase schema and RLS (0001–0019), the MineX v2 web app and API, and dependencies.
Evidence: `apps/command/tests/db/security.sql` (29 probes), `tests/api` (17), `tests/unit` (18), `tests/e2e`.

## Findings and resolution

| # | Severity | Finding | Resolution | Verified by |
|---|---|---|---|---|
| S1 | Critical | Legacy MFA secrets and backup codes were stored in plaintext and readable by scope peers | 0021 column grants: `mfa_secret` and `mfa_backup_codes` cannot be read through the API. v2 uses Supabase-native TOTP. (The 0008 columns were never applied to the live project.) | DB test "peer cannot read MFA secret column" |
| S2 | Critical | Any user could update any column of their own profile (`is_active`, `mfa_*`, email); deactivated users could reactivate themselves | 0021: users may update only `full_name`, `phone`, `avatar_url`. The PUBLIC MFA policy is dropped. | DB tests: reactivate denied, employee_code denied, name allowed |
| S3 | High | Audit log could be edited, and the actor could be forged | 0021: UPDATE, DELETE and TRUNCATE revoked; the UPDATE policy dropped; a trigger sets `actor_id` from the session | DB tests: edit denied, delete denied, forged actor overridden |
| S4 | High | `restore-dashboard-access.sql` disabled RLS on every table | Quarantined as `supabase/DANGEROUS-disables-all-rls.sql.txt` with a warning header | Manual |
| S5 | High (availability) | Oversight roles (auditor, HQ, regulator) were treated as field workers and blocked from data they are permitted to read | 0021 `worker_only()` includes those roles | Equivalence: no change for the 8 demo roles |
| S6 | Medium | Unscoped uploads to the `evidence` and `documents` buckets | 0021: evidence paths must start with an in-scope mine (or `voice-notes/<mine>`); documents limited to non-field roles | DB tests: own mine allowed, other mine denied, voice-note path allowed |
| S7 | Medium | Inspection submit validation bypassable (planned → submitted); any in-scope non-worker could verify or close actions | 0021 triggers: submit only from `in_progress`; verify, close and reject only by verify roles for that mine; verifier taken from the session. Grievance transitions enforced. | DB tests (6) and E2E |
| S8 | Medium | Functions executable by `anon` by default | 0021: EXECUTE revoked from PUBLIC and anon (anon now has 0); `authenticated`'s existing set preserved exactly | DB tests: anon RPC and table access denied |
| W1 | Critical | `/api/auth/mfa/verify` unauthenticated, enumerable and brute-forceable | Legacy route not carried into v2. Native MFA uses GoTrue's rate-limited verify. | E2E MFA test (wrong code rejected) |
| W2 | High | MFA never enforced at sign-in | v2 requires AAL2 before loading any data when a verified factor exists | E2E MFA test |
| W3 | High | Expired or not-yet-valid roles still granted permissions | v2 grants permissions only from roles inside their validity window | Unit tests |
| W4 | Medium | Most pages had no permission check | Route guards on every gated route, plus RLS | E2E (HR cannot open compliance) |
| W5 | Medium | `javascript:` notification links rendered | `safeActionPath` only follows same-origin paths | Unit tests |
| W6 | Medium | Verify, reject and grievance updates reported success when 0 rows changed | Every guarded update checks the affected rows | E2E + code |
| W7 | Medium | Upload extension taken from the file name (could contain `/`); no type or size check | Type allow-list, 15 MB cap, extension derived from the MIME type | E2E upload test |
| W8 | Medium | AI endpoints: no size limit, no rate limit | 32 kB / 3.5 MB caps, per-user rate limits, zod validation, deactivated-account check | API tests |
| W9 | Low | ilike wildcards not escaped | `ilikeTerm` escapes `%`, `_`, `\` and filter syntax | Unit test |
| W10 | Low | Grievance notifications were silently dropped by RLS | `notify_grievance` definer RPC (assignee only, managers only) | DB + E2E |
| C1 | Medium | Cached data could survive a sign-out from another tab | Every `SIGNED_OUT` clears memory and that user's IndexedDB cache. The cache is keyed per user; signed URLs and search results are never persisted. | E2E (cache key removed) |

## Accepted / deferred

- **S9.** `set_dispatch_device` lets a user re-register a push token already bound to someone else. Exploiting it needs the victim's Expo token. Deferred to the mobile phase together with the device-registration flow.
- **S10.** For anonymous grievances, `raised_by_profile_id` is still readable through the API by managers. The web UI masks it. A column-masking view needs a mobile-coordinated change.
- **Self-signup.** Disabled in `supabase/config.toml` (local). The live project still allows sign-up (`disable_signup: false`): disable it in the dashboard (see 10-migration-guide).
- **Dependencies.** 0 critical or high findings in v2's runtime tree. The remaining 1 critical and 8 high findings are in the Expo/React Native build toolchain (`tar`, `@expo/cli`, `cacache`, `postcss`, `image-size`, `@xmldom/xmldom`, `decode-uri-component`, `query-string`, `@react-navigation/core`). They need Expo 58 or major tooling upgrades and are scheduled with the mobile rebuild. 13 overrides (same-major patches) and `next` 15.5.29 cleared the rest.

## Content Security Policy (production server)

`default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: <supabase> https://*.tile.openstreetmap.org; connect-src 'self' <supabase> <supabase-ws>; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'`, plus `X-Content-Type-Options`, a Referrer-Policy (Hono `secureHeaders`), and a Permissions-Policy blocking camera, microphone and geolocation.
