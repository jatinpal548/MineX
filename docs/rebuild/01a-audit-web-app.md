# MineX web app audit (read-only)

**Scope:** `E:\Minor Project - MineX\apps\web\src` (~15.1k lines) and `packages/{ai,config,types,ui}`. Every file in `src` was listed; all routes, data modules and governance components were read in full. A few presentational components were only skimmed: the chart internals, `mine-twin-scene`, `priority-findings`, and the `ai-risk-*`, `activity-timeline` and `location-card` components.

**Short answers to your specific questions:**
- **Dashboard round trips:** about 3 sequential waves, roughly 12–14 HTTP requests in total. Details in §2.
- **`getCommandHeader` round trips:** usually 1 network round trip, sometimes up to 3. Details in §2.
- **Service role key:** never used. `serverEnv()` is dead code.
- **Most serious security problems:**
- `/api/auth/mfa/verify` accepts unauthenticated calls.
- MFA is never enforced at sign-in.
- Role validity dates are ignored when permissions are computed.
- Most pages and some server actions have no server-side permission check.
- Full details in §6.

All paths below are relative to `apps/web/src` unless stated otherwise.

---

## 0. Stack and global setup

**Dependencies** (`apps/web/package.json`):
- next ^15.1.6, react 18.3, @supabase/ssr 0.5.2, supabase-js 2.45.
- recharts 2.15, leaflet 1.9 with react-leaflet 4.2, three 0.169 with @react-three/fiber 9.3.
- @designcodeio/threeui ^1.2.0 is listed but **never imported** (unused dependency).
- lucide-react, tailwind 3.

**`next.config.mjs`:**
- `reactStrictMode: false` (works around react-leaflet double-init).
- `transpilePackages` covers the workspace packages and react-leaflet.
- `experimental.externalDir`.
- `staleTimes {dynamic:20, static:30}`.
- `optimizePackageImports ['lucide-react','recharts']`.
- `distDir` comes from the `NEXT_DIST_DIR` env var.

**Middleware** (`middleware.ts`, `lib/supabase/middleware.ts`):
- The matcher covers everything except static files.
- `PROTECTED_PREFIXES` (l.7-11): /dashboard, /inspections, /observations, /corrective-actions, /risk-map, /urgent-reports, /dispatch, /compliance, /documents, /contractors, /attendance, /grievances, /mine-operations, /reports, /notifications, /profile.
- It calls `auth.getSession()`, which reads the cookie and is not verified (l.49).
- On a protected route with no session it redirects to `/login?next=<path+search>`.
- On `/login` it calls `getUser()` (a network call) and, if signed in, redirects to /dashboard.
- `/api/*` and `/auth/*` are not covered.

**Supabase clients:**
- `lib/supabase/server.ts`: cookie SSR client using the anon key.
- `lib/supabase/client.ts`: browser client.
- `lib/realtime/client.ts` simply re-uses the browser client.
- `lib/env.ts:22 serverEnv()` reads `SUPABASE_SERVICE_ROLE_KEY` but is **never called**, so the service role is not used anywhere.

**Auth helpers** (`lib/auth.ts`):
- `getVerifiedUser` is wrapped in react `cache`. It uses `auth.getClaims()`, which verifies against the local JWKS, or falls back to a network `getUser` for HS256 projects.
- `getSessionUser` is also wrapped in `cache`. It runs `Promise.all` over:
- `profiles.select('*')`, which includes `mfa_secret` and `mfa_backup_codes`;
- `role_assignments.select('*, subsidiary:subsidiaries(name,code), region:regions(name, subsidiary(...)), mine:mines(name,code,region(...))')`.
- If that embed fails, it runs a sequential fallback `role_assignments.select('*')` (l.55-57).
- Permissions come from `permissionsForRoles(roles)` and **ignore `valid_from` / `valid_to`**.
- `requireSessionUser()` redirects to /login. It is **unused**.

**Command layout** (`app/(command)/layout.tsx`):
- `dynamic='force-dynamic'`.
- Calls `getCommandHeader()` and redirects to /login if it returns null.
- Gate at l.11-16: if the user has no currently valid role other than WORKER, FIELD_INSPECTOR or CONTRACTOR, it renders "This account uses MineX Field on Android". This is the only place role validity dates are checked.
- Passes `{scopeLabel, scopeKicker, user{name,email,roleLabel}, permissions}` to the client `CommandShell`.

**Root pages:**
- `app/page.tsx`: static landing page with links to /dashboard and /login.
- `app/layout.tsx`: local fonts (IBM Plex Sans, Space Grotesk, JetBrains Mono), metadata `APP_NAME='MineX'`.
- `app/(command)/error.tsx`: client error boundary with a "Try again" button that calls `reset`.

---

## 1. Feature inventory

### Navigation (`components/command/nav.ts`)

`filterNav` shows an item if the user holds ANY of the listed permissions; an item with no `perm` is always shown. `isActive` matches by prefix, except /dashboard, which needs an exact match.

| Href | Label | Required permission |
|---|---|---|
| /dashboard | Overview | none |
| /inspections | Inspections | inspection:read |
| /observations | Observations | observation:read |
| /urgent-reports | Urgent reports | corrective_action:assign |
| /corrective-actions | Corrective Actions | corrective_action:read |
| /dispatch | Work Dispatch | corrective_action:assign |
| /risk-map | Risk Map | observation:read |
| /compliance | Compliance | compliance:read |
| /documents | Documents | compliance:read |
| /contractors | Contractors | contractor:read |
| /attendance | Attendance | attendance:read |
| /grievances | Grievances | grievance:read |
| /mine-operations | Mine Operations | equipment:read |
| /reports | Reports | none |
| /notifications (utility) | Notifications | none |
| /profile (utility) | Profile | none |

`DOCS_ICON` (l.57) is exported but unused.

**Important:** hiding a nav item is the only gate for most of these pages. Only /dispatch and /urgent-reports check permission on the server (see §6).

### Command shell (`components/command/command-shell.tsx`, client component)

- Sidebar can be collapsed; the state is stored in `localStorage` key `cg.command.sidebar.collapsed`. On mobile it becomes a drawer.
- Header shows:
- the scope label;
- a realtime badge, rendered twice (desktop and compact);
- a global search box: `next/form` GET to `/inspections?q=`;
- a `RefreshButton` (`router.refresh`);
- a notifications bell link (no unread count);
- user initials;
- a sign-out form that POSTs to `/auth/signout`.
- Nav prefetch (l.321): only the CORE_ROUTES (/dashboard, /inspections, /observations, /corrective-actions) are prefetched; other links prefetch on hover or focus.
- Realtime wiring is described in §3.

### Sign-in flow

1. `app/login/page.tsx` is a static page with a 3D `MineTwin` (three.js loaded via dynamic import) and `<SignInForm/>` inside Suspense.
2. `components/auth/sign-in-form.tsx` (client) calls `supabase.auth.signInWithPassword` in the browser.
3. On success it runs `window.location.replace(next)`. The `next` value is accepted only if it is same-origin; otherwise it goes to /dashboard.
4. **No MFA step exists in the flow.** The `/api/auth/mfa/*` endpoints are never called by the web app or by `apps/mobile` (grep confirmed).

Sign-out: `app/auth/signout/route.ts` POST calls `signOut()` and returns a 303 to /login.

### MFA routes (`app/api/auth/mfa/*`, all `force-dynamic`, POST, JSON)

These are custom TOTP routes, not Supabase MFA. Data lives in `profiles.mfa_enabled`, `mfa_secret` and `mfa_backup_codes`, all stored in plaintext.

- **`generate`:**
- Requires `getUser()`.
- Returns `{secret, otpauth}` from `generateTotpSecret` (16 random bytes, base32) and `buildOtpAuthUri(issuer 'MineX Command')`.
- Nothing is persisted.
- **`enable`** `{secret, code}`:
- Requires `getUser()`.
- Runs `verifyTotp(secret, code)`, which allows ±1 step.
- Generates 8 backup codes (`randomBytes(4)` hex, uppercase).
- Updates the profile: `mfa_enabled=true`, `mfa_secret`, `mfa_backup_codes`.
- Returns `backupCodes`.
- **`disable`** `{code}`:
- Requires `getUser()`.
- Reads the profile and tries TOTP, then backup codes (consuming the used code with an update).
- Then sets `mfa_enabled=false` and clears the secret and codes.
- **`verify`** `{email?, code?, userId?}` — **no authentication**:
- **Mode 1** (email only): looks up `profiles` by email and returns `{mfaRequired, userId}`.
- **Mode 2** (code given): the target is the session user, or **the caller-supplied `userId`**. It reads the secret and verifies TOTP or a backup code (consuming the backup code). If MFA is not enabled it returns `verified:true`.
- `lib/mfa/totp.ts`: RFC 6238 TOTP, SHA-1, 6 digits, 30 s period, Web Crypto.
- `lib/mfa/qr.ts` `generateQrSvg`: hand-rolled "QR" with no Reed-Solomon and no format/version information, so it is not a valid QR code. It is **unused**.

### AI routes (called by the mobile app: `apps/mobile/src/lib/ai/classifyRisk.ts`, `transcribe.ts`)

- **`api/ai/classify-risk`** POST:
- Takes a Bearer token and verifies it with an anon `createClient(...).auth.getUser(token)`.
- Body: `{title (required), description, category, mineType, context}`, each trimmed via `asString`.
- Runs `classifyRisk(input)` from `@coalguard/ai`. With the mock provider it calls `llm.complete` (wasted work) and then returns `localRiskHeuristic`.
- Also runs `analyzeObservation(input)` to add `consequence` and `recommendedAction`.
- Returns `{risk, confidence, rationale, recommendations, simulated, consequence, recommendedAction, provider, model}`; 502 on error.
- No `ai:run` permission check, no rate limit, no size limit.
- **`api/ai/transcribe`** POST:
- Takes a Bearer token; the Supabase client is bound to that JWT, so RLS applies.
- **Multipart mode:** field `audio` must be ≤3.5 MB (checked via content-length and size), MIME must be `audio/mp4`, `audio/m4a` or `audio/x-m4a`; optional `languageHint`. Calls `getTranscriptionProvider().transcribeAudio({bytes})`.
- **JSON mode** `{evidenceId, languageHint}`:
  - Selects the `evidence` row with `evidence_type='voice_note'`; returns 403 if it is not visible.
  - Creates a 600 s signed URL on the `evidence` bucket and passes it to the provider.
- Provider selection (`packages/ai/src/transcription.ts`): `TRANSCRIBE_PROVIDER` = `none` (the default, returns `{available:false}`) or `openai` (key from `TRANSCRIBE_API_KEY` / `OPENAI_API_KEY`, model from `TRANSCRIBE_MODEL`).
- Any error returns `{available:false}`.

### Pages under `app/(command)`

Common patterns:
- All pages are `force-dynamic`, except `/dispatch` and `/urgent-reports`, which set no export but are dynamic anyway because they read cookies.
- "Mine filter" means a `ParamSelect` with key `mine`, shown when the user has more than one accessible mine. On lists it is validated through `loadScopedCommandPage`.
- `FilterBar` (client) writes search params with `router.replace` and a debounced search box, and deletes `page` on any change. `Pagination` writes `page`. The page size is `PAGE_SIZE=20` (`lib/data/shared.ts:3`). `DEFAULT_PAGE_SIZE=25` in config is unused.

**/dashboard** (`dashboard/page.tsx`, `loading.tsx`, Suspense boundaries)
- Parameter: `mine`.
- **Read path:** `getCommandContext()` plus `getDashboardOverview` and `getDashboardData` (§2).
- **Overview metrics:** Open findings, Critical risks, Actions due (overdue + due in 7 days), Verified closures.
- **Operations section:**
- Leaflet survey map with a legend and a "View full map" link (shown if the user has observation:read).
- Top 3 priority findings (links if observation:read).
- Corrective-action lanes Unassigned / In progress / Ready to verify, 2 cards each (shown if corrective_action:read).
- Recent inspections, 6 cards (shown if inspection:read).
- **Collapsed `<details>` "Analytics and field activity":**
- AI Risk Intelligence signals and AI Risk Insights (heuristic).
- Compliance snapshot (link if compliance:read).
- Operational Health (equipment, operational, down, env breaches; links gated by equipment, attendance and grievance read permissions).
- Four Recharts charts: trend, risk distribution, observation status, CA status.
- Activity timeline.
- 3D `MineTwin` with pins.
- No mutations. Realtime comes from the shell.

**/inspections** (list)
- Parameters: `q` (ilike on title), `status` (inspection enum), `risk` (`overall_risk`), `mine`, `page`.
- `listInspections` also accepts `from` / `to`, but the page never passes them.
- Table columns: title + observation count, template, inspector, mine, status, risk, started, completed.

**/inspections/[id]**
- `getInspectionDetail` and `getSessionUser` run in parallel.
- Shows:
- checklist grouped by section with OK / NOT OK / N/A counts;
- observations with risk, status, CA status link, evidence count and photo exception;
- `EvidenceGrid` (signed URLs);
- summary;
- `LocationCard` (treated as simulated if the title starts with "[Simulated] ").
- If the user has `corrective_action:assign`, it also shows the **"Assign inspection issues"** panel (`InspectionAssignment`):
- Issues listed are observations whose CA `caCapabilities(...).canAssign` is true (with `assignedTo:null`), or open observations without a CA.
- Default due date is today + 7 days in Asia/Kolkata.
- No page-level permission check.

**/observations** (list)
- Parameters: `q`, `risk`, `status`, `mine`, `page`.
- Columns: title + category + evidence count, risk, inspection link, mine, inspector, status, created.

**/observations/[id]**
- Sections: description; evidence; AI analysis (from `ai_analyses` via `ai_analysis_id`, falling back to a live `analyzeObservation` result marked "Simulated analysis"); latest corrective action; details; location with a link to `/risk-map?focus=<id>`; timeline built from CA timestamps.
- Read-only.

**/corrective-actions** (list)
- Parameters: `q`, `status`, `priority`, `due` (overdue = `due_date<today` AND pending statuses; upcoming = `due_date>=today`; none = null), `mine`, `page`.
- Columns: title + mine, observation link, assignee, due date (with overdue flag), priority, status, last updated + Verified badge.

**/corrective-actions/[id]** (page plus `actions.ts`)
- Shows:
- description, closure notes and rejection reason;
- related observation;
- before/after evidence: observation evidence (with `corrective_action_id IS NULL`) versus closure evidence;
- **WorkProofPanel**;
- **DispatchActionBoard** (if the user has corrective_action:assign and the RPC returned data);
- **GovernancePanel** (actions, §5);
- details;
- **GovernanceTimeline**: `audit_logs` rows if any exist, otherwise the structured timestamps.
- Reads (§2):
- detail and session;
- `getCorrectiveActionEvidence`, `getGovernanceEvents`, `eligible_ca_assignees` RPC (only if canAssign), `get_dispatch_board` RPC;
- `corrective_actions.proof_prompt,proof_checks`;
- `work_proof_attempts.select('*')` where submitted;
- `work_proof_attempts.id` limit 1, used to decide whether proof can still be configured;
- storage `work-proof` signed URLs for `${attemptId}.jpg`.
- When work proof is enabled, the plain submit and verify buttons are hidden (`canSubmit` / `canVerify` forced false at l.393-394).
- Hard-coded demo action `a4000000-0000-4000-8000-000000000017` enables simulated or practice review mode (l.236).

**/dispatch**
- Server-side check: `hasPermission(corrective_action:assign)`, otherwise `notFound()`.
- RPC `list_dispatch_board()` feeds `DispatchQueue` (client).
- Columns: action link `#dispatch`, mine, dispatch status, recipients, accepted by, offer expires.
- Refreshed by realtime and polling (§3).

**/urgent-reports**
- Server-side check: `permissions.includes('corrective_action:assign')`, otherwise `notFound()`.
- Reads `incidents.select('id,title,description,reported_at,urgent_acknowledged_at').eq('urgent',true)`, limit 100.
- Inline server action `acknowledge(form)` calls RPC `acknowledge_urgent_report({p_id})` then `revalidatePath`. The action itself has no session or permission check.

**/risk-map**
- Parameters: `mine` (defaults to the only mine if the user has exactly one), `focus` (an observation id; the map flies to it and opens its popup).
- `getRiskMapData({includeResolved:true})`.
- Shows KPI cards per risk band, a Leaflet map (OSM tiles, or OpenTopoMap when "terrain" is used; falls back to a list after 6 tile errors), a table of geo-tagged findings, and a list of findings without coordinates.

**/compliance**
- Parameters: `status` (applied in the database), `priority` and `category` (filtered in JavaScript after the fetch), `mine`.
- `getComplianceAuthority` support exists but no UI uses it.
- Shows KPI cards (Total, Compliant %, Due Soon in 30 days, Overdue/At Risk), status distribution bars, owners, upcoming items, domain coverage (Safety, Environment, Labour, Production derived from the category string), and a register table (requirement, authority, priority, status, due, responsible, linked finding).
- Read-only. There is no UI to update compliance records.

**/compliance/[id]**
- Shows the requirement (including `reference_url`), the linked observation (via the JSON stored in `notes`), and status, ownership, period and reviewed date.

**/documents**
- Parameter: `mine`.
- Static "How digitization works" panel.
- Table of `compliance_documents`: title, requirement code, doc date, OCR preview (first 240 characters), added date.
- No upload; the text says capture happens from MineX Field.

**/contractors**
- Parameter: `mine`.
- KPI cards: contractors (and active), contract workforce, at-risk, induction/medical gaps.
- Register table: workforce, contract state, compliance risk.
- Risk derivation (`contractors.ts:211`):
- inactive → watch;
- expired medical, induction gaps or expired contract → critical;
- contract or medical expiring within 30 days → high;
- otherwise compliant.

**/contractors/[id]**
- Workforce table (induction, medical validity, status), compliance and risk summary, contract details.

**/attendance**
- Parameters: `date` (the options are the dates present in the data), `mine`.
- KPI cards: rate = (present + 0.5 × half_day) / max(rows, active workers); present; half day + leave; absent.
- Trend over the last 10 recorded days, and a roster for the selected day.
- Read-only.

**/grievances**
- Parameters: `status`, `mine`. No search and no pagination (limit 300).
- KPI cards: total, open, resolved, average resolution days.
- Table columns: title + mine + age, category, raised by (shows "Anonymous" when `is_anonymous`), responsible, submitted, status.

**/grievances/[id]**
- Shows description, resolution, workflow (`GrievanceActions` client component), details and timeline.
- `canManage` = `grievance:manage`.

**/mine-operations**
- Parameter: `mine`.
- KPI cards, equipment table, maintenance table, environmental readings (latest value per parameter, threshold, breach flag, history), and a "Production Reporting" placeholder (empty state).

**/reports**
- Parameter: `mine`.
- `getReportSummary` (§2) drives summary panels.
- Links:
- `/reports/print?mine=`;
- CSV exports `/reports/export?type={inspections|observations|corrective-actions|compliance}&mine=`.
- No permission check (the nav item is ungated as well).

**/reports/print**
- Parameter: `mine`.
- Runs `getReportSummary`, `getRiskIntelligence` and `getComplianceRegister` in parallel.
- Printable report: summary, top 10 critical/high compliance items, signals, and a `PrintButton` that calls `window.print`.

**/reports/export** (route handler GET)
- Requires `getSessionUser`, otherwise 401.
- Validates `type`, then `buildReportCsv(type, mine)`.
- The `mine` parameter is **not validated** against accessible mines; RLS still applies.
- Response headers: `text/csv`, `attachment`, `no-store`. Errors return 502.
- Limits and columns are listed in §2.

**/notifications**
- Reads `notifications.select('id,title,body,priority,status,category,action_url,created_at')`, limit 50.
- **There is no recipient filter**; it relies on RLS.
- Shows an unread dot and a link to `action_url`.
- There is no mark-as-read, archive or pagination.

**/profile**
- Uses `getCommandContext`.
- Shows identity (name, email, primary role, scope, employee code, active flag), the roles list (label, description, primary, scope level) and effective permissions.
- **No MFA UI** and no editing.

### `loading.tsx` coverage

- `RouteSkeleton`: attendance, compliance, contractors, documents, grievances, mine-operations, notifications, profile, reports, risk-map.
- Custom skeletons: corrective-actions, inspections, observations (tables), dashboard.
- Detail routes ([id]) inherit the parent segment's loading file.
- **No `loading.tsx`** for /dispatch or /urgent-reports.
- `dashboard/loading.tsx` (5 KPI cards, 4 charts) does not match the current layout (4-metric strip plus map).

---

## 2. Data layer (`lib/data/*.ts`)

All modules use the cookie SSR client (anon key plus user JWT), so RLS applies. Wherever "Promise.all" appears it means parallel requests.

### `context.ts`

**`getCommandHeader`** (react `cache`):
- Calls `getSessionUser`:
- `getClaims()`: no network call with asymmetric JWKS (cached), 1 call for HS256.
- Then 1 parallel wave: `profiles` `*` + `role_assignments` with org embeds.
- Plus a sequential fallback query if the embed errors.
- Then `resolveScope`. This normally needs 0 queries because the scope is already joined. If the embed was missing it does 1 sequential query to `subsidiaries`, `regions` or `mines`.
- **Total: 1 network round trip normally, up to 3.**

**`getCommandContext`** (react `cache`):
- Runs `Promise.all([getCommandHeader(), accessibleMines()])`.
- `accessibleMines`:
- corporate or SYSTEM_ADMIN: 1 query (`mines` id,name,code ordered, **no limit**);
- subsidiary scope: up to 3 sequential queries (regions by subsidiary → mines by region → mines by id);
- region scope: 2 sequential;
- mine/department scope: 1.

**`loadScopedCommandPage(mineParam, load)`**:
- No `mine` parameter: context and `load(undefined)` run in parallel; `load` waits only for `getVerifiedUser`.
- With a `mine` parameter: context is awaited first, the mine is validated against `context.mines`, then `load` runs. That is +1 sequential wave.

### `dashboard.ts`

`startDashboardQueries` (react `cache`, keyed by mineId) launches 9 requests immediately and concurrently:

1. `inspections`: id, title, status, dates, overall_risk, gps; count embeds for observations, evidence and corrective_actions; mine name; inspector name. Ordered by created_at, **limit 500**.
2. `observations`: plus description, category, gps, mine, inspection(id,title), raised_by name, **nested `corrective_actions(status, assignee name)`**, `evidence(count)`. **Limit 500**.
3. `corrective_actions`: plus mine and assignee name. Ordered by updated_at, **limit 500**.
4. `environmental_readings.select('is_breach')`, **limit 2000**.
5. `getComplianceRegister({mineId})`: `compliance_records` + requirement + mine, **limit 500**.
6. `evidence` for activity (limit 8).
7. `equipment.select('status')`, **limit 1000**.
8. `maintenance_records.select('status,scheduled_for')`, **limit 2000**.
9. `mines` row for the centre point (only if a mine is selected).

Notes:
- `getDashboardOverview` awaits requests 1–5; `loadDashboardData` adds 6–9. Everything else is computed in memory: KPIs, escalation, trend, distributions, priority findings (top 8), activity (top 12), AI insights (heuristic `analyzeObservation` over up to 30 rows, top 4), signals, map points, centre.
- No `count:'exact'`. Counts are therefore **truncated by the limits**; for example, KPIs are wrong once a scope has more than 500 observations or corrective actions.
- **Dashboard page total:**
- wave A: claims (0–1) + profile/roles (1);
- wave B: accessibleMines (1–3 sequential), running in parallel with the dashboard queries when there is no `mine` parameter, because `page.tsx:45-49` prefetches `getDashboardData` when no mine is requested;
- wave C: the 9 parallel queries above.
- That is about **3 sequential waves and roughly 12–14 HTTP requests**, with large payloads (up to 500 rows with nested embeds, plus about 5,000 tiny rows).
- With a `?mine=` parameter, the 9 queries start only after the context resolves.

### `inspections.ts`

- **`listInspections`:** 1 query, `count:'exact'`, `.range()`, embeds (template, mine, inspector, `observations(count)`). Filters: ilike `title` (wildcards not escaped), status, overall_risk, mine_id, created_at from/to.
- **`getInspectionDetail`:** 1 query (with nested mine → region → subsidiary, template, inspector). **Then** a sequential `Promise.all` of 3:
- `inspection_items` (no limit);
- `observations` + latest CA (referencedTable limit 1) + `evidence(count)`;
- `evidence` (no limit).
- So 2 waves, plus 1 storage signing call when `EvidenceGrid` renders, making 3 waves.

### `observations.ts`

- **`listObservations`:** 1 query, `count:'exact'`, range; embeds for mine, inspection, raised_by, `corrective_actions(count)`, `evidence(count)`.
- **`getObservationDetail`:** 1 query, **then** `Promise.all`:
- `evidence` (no limit);
- latest `corrective_actions` (limit 1, maybeSingle);
- `ai_analyses` by id (conditional).
- Plus 1 storage signing call.
- The heuristic fallback means `aiAnalysis` is never null.

### `corrective-actions.ts`

- **`listCorrectiveActions`:** 1 query, `count:'exact'`, range; embeds mine, observation, assignee. The `due` filters are applied in the database.
- **`getCorrectiveActionDetail`:** 1 query with 5 embeds (mine, observation, assignee, assigner, verifier).

**CA detail page round trips:**
1. detail + session;
2. 8–9 parallel requests: evidence ×2 (both `select('*')`), audit_logs (limit 100), eligible_ca_assignees, get_dispatch_board, proof fields (a duplicate read of the same CA row), work_proof_attempts `*` (**no limit**), the attempts existence check;
3. `createSignedUrls` on `work-proof`;
4. EvidenceGrid signing ×3 in parallel: observation evidence is signed **twice** because it is rendered in both the before/after panel and the WorkProofPanel `beforeEvidence`, plus closure evidence.

That is about **4 waves and roughly 15 requests**.

### `governance.ts`

- `getCorrectiveActionEvidence`: 2 parallel `evidence.select('*')` queries with no limit.
- `getGovernanceEvents`: `audit_logs` + actor name, limit 100.
- `getEligibleAssignees`: RPC `eligible_ca_assignees(p_ca_id)`.
- `getInspectionAssignees`: RPC `eligible_inspection_assignees`. **Dead code.**

### `dispatch.ts`

Types and labels only: `DispatchBoardRow`, `DispatchDetail{canOffer, skill, shift, timeoutMinutes, roster[], rounds[]}`, and statuses unoffered / pending / accepted / declined / expired / withdrawn.

### `evidence.ts`

`signEvidencePaths`: 1 `storage.from('evidence').createSignedUrls(unique, 1800s)` call per `EvidenceGrid` render.

### `grievances.ts`

- `getGrievanceData`: 1 query with 4 embeds (mine, worker, raiser profile, assignee), limit 300, filters mine/status. Counts and average resolution are computed in JavaScript.
- `getGrievanceDetail`: 1 query. The timeline uses `updated_at` as a proxy for the assignment time.

### `attendance.ts`

`Promise.all` of 2:
- `attendance` + worker, **limit 2000**, all dates, grouped in JavaScript;
- `workers` with `count:'exact', head:true`.

### `contractors.ts`

- `listContractors`: 1 query with nested `contractor_workers` (unbounded per contractor), limit 200.
- `getContractorDetail`: 1 query.
- `contractorKpis` is computed in JavaScript.

### `documents.ts`

1 query, limit 200. It fetches the **full `ocr_text`** only to display 240 characters, which is a heavy payload.

### `compliance.ts`

- `getComplianceRegister`: 1 query, limit 500. Priority, category and authority filters are applied in JavaScript. Owner, priority and linked finding come from JSON stored in the `notes` column (`parseComplianceMeta`).
- `getComplianceDetail`: 1 query, then a sequential `observations` lookup for the linked observation.
- `getComplianceSnapshot`: **dead code.**

### `operations.ts`

`Promise.all` of 3:
- `equipment` (limit 500);
- `environmental_readings` (limit 200);
- `maintenance_records` + equipment (limit 200).

### `risk-map.ts`

`Promise.all` of `observations` (limit 300, optionally active statuses only) and the `mines` centre row.

### `risk-intelligence.ts`

`Promise.all` of 6: observations (5000), corrective_actions (5000), environmental_readings (2000), equipment (1000), maintenance_records (2000), and `getComplianceRegister`. Used only by /reports/print.

### `reports.ts`

- `getReportSummary`: `Promise.all` of inspections (2000), observations (5000), corrective_actions (5000) and `getComplianceRegister`.
- **The print page queries compliance 3 times in one render:** inside the summary, inside the risk intelligence, and directly.
- `buildReportCsv`:
- 1 query, limit 5000, for inspections, observations or corrective actions;
- compliance reuses the register.
- CSV values are escaped for quotes, commas and newlines.

### `ai-insights.ts`

`getAiRiskInsights` is **dead code**; only the type is imported. `headlineFor` is duplicated in `dashboard.ts`.

### Caching

- React `cache` is used only for `getVerifiedUser`, `getSessionUser`, `getCommandHeader`, `getCommandContext`, `startDashboardQueries`, `getDashboardOverview` and `loadDashboardData`.
- **No** `unstable_cache`, `fetch` revalidate or `export const revalidate` anywhere.
- `revalidatePath` is used only in server actions.
- `select('*')` appears in: profiles, role_assignments (fallback), evidence ×2, work_proof_attempts.
- Unbounded selects (no limit): `mines` for corporate users, inspection_items, evidence by inspection or observation, work_proof_attempts, nested contractor_workers.
- No true per-row N+1 query loops were found. The closest things are the sequential waterfalls (detail query → children; accessibleMines chain; compliance detail → observation) and the repeated EvidenceGrid signing.

---

## 3. Rendering, bundle and realtime

### Client components (`'use client'`)

- `error.tsx`, `grievance-actions.tsx`, `sign-in-form`.
- All `charts/*` (`breakdown-charts`, `chart-kit`, `inspection-trend-chart`, `lazy-charts`).
- `command-shell`.
- `governance/{dispatch-board, governance-panel, inspection-assignment, work-proof-panel}`.
- `mine-risk-map`, `mine-risk-map-leaflet`, `print-button`, `three/mine-twin`, `mine-twin-scene`.
- `ui/{filter-bar, pagination, param-select, realtime-badge, refresh-button}`.
- `lib/realtime/*`, `lib/supabase/client.ts`.

Everything else, including `EvidenceGrid` (an async server component), renders on the server.

### Heavy dependencies

- **recharts:** only imported by `charts/breakdown-charts.tsx` and `inspection-trend-chart.tsx`. Those are loaded through `charts/lazy-charts.tsx` with `next/dynamic({ssr:false})` and used only on /dashboard, inside a collapsed `<details>`.
- **leaflet / react-leaflet:**
- Only `command/mine-risk-map-leaflet.tsx`, which imports `leaflet/dist/leaflet.css`.
- Loaded through `mine-risk-map.tsx` with `dynamic(...,{ssr:false})`, with an optional IntersectionObserver `lazy` prop that is **never set**.
- Used on /dashboard (above the fold) and /risk-map.
- **three and @react-three/fiber:**
- Only `three/mine-twin-scene.tsx`.
- Loaded through `three/mine-twin.tsx` with `dynamic(ssr:false)`, mounted by IntersectionObserver, paused when off-screen, and honouring reduced motion.
- Used on **/login** (the brand panel, on large screens) and inside the dashboard `<details>`.
- **@designcodeio/threeui:** not imported anywhere.

### What blocks navigation

- Every page is `force-dynamic` and awaits all of its data before streaming. Only the dashboard streams through two Suspense boundaries.
- `loading.tsx` files give instant skeletons, except /dispatch and /urgent-reports.
- The shell refetches the whole RSC payload of the current route on every realtime burst (see below).
- `staleTimes.dynamic = 20 s` lets back/forward navigation reuse the router cache.

### Realtime wiring

**Shell channel** (`lib/realtime/useRealtime.ts`, used in `command-shell.tsx:69-87`):
- There is **one channel for the whole app shell**, not one per page.
- Channel name: `command-all-<sorted tables>`.
- It subscribes to `postgres_changes` `event:'*'` on 7 tables with **no filter**: inspections, inspection_items, observations, corrective_actions, evidence, notifications, grievances.
- `mineId` is supported by the hook but never passed. Row delivery depends on Realtime RLS.
- It calls `realtime.setAuth()` after `getSession` and listens for system errors.
- **Every event sets `lastEventAt`, which triggers a debounced (300 ms) `router.refresh()`** of whatever route is open. On the dashboard that reruns about 12 queries per burst.
- It also refreshes on every reconnect.
- The status badge shows connecting / live / offline / error.

**Dispatch** (`dispatch-board.tsx:229-251`):
- A separate channel `work-dispatch-<actionId|queue>` on `dispatch_rounds`, filtered by `action_id` when one is given.
- **Plus** a `setInterval` every 15 s.
- **Plus** a `visibilitychange` listener.
- All three re-call the RPC from the browser (`list_dispatch_board` or `get_dispatch_board`) and update local state, not `router.refresh`.

**Other client refreshes:**
- `WorkProofPanel` calls `router.refresh()` after its RPCs.
- `GovernancePanel` and grievance actions rely on `revalidatePath` inside the server actions.

---

## 4. RBAC

### Roles (`packages/types/src/enums.ts:17`, `packages/config/src/roles.ts`)

| Role | Label | Tier | Group |
|---|---|---|---|
| FIELD_INSPECTOR | Field Inspector | mine | field |
| SAFETY_OFFICER | Safety Officer | department | department |
| ENVIRONMENTAL_OFFICER | Environmental Officer | department | department |
| MAINTENANCE_OFFICER | Maintenance Officer | department | department |
| HR_OFFICER | HR Officer | department | department |
| CONTRACTOR | Contractor | mine | external |
| WORKER | Worker | mine | field |
| COMPLIANCE_OFFICER | Compliance Officer | mine | mine |
| MINE_MANAGER | Mine Manager | mine | mine |
| INTERNAL_AUDITOR | Internal Auditor | subsidiary | oversight |
| REGIONAL_GM | Regional General Manager | region | oversight |
| SUBSIDIARY_HQ | Subsidiary HQ | subsidiary | corporate |
| CORPORATE_HQ | Corporate HQ | corporate | corporate |
| REGULATOR | Regulator | corporate | external |
| SYSTEM_ADMIN | System Administrator | corporate | platform |

### Permissions (`packages/config/src/rbac.ts:25-86`, 47 in total)

- **Inspections:** inspection:{create, read, update, submit, review, close}
- **Observations:** observation:{create, read, update}
- **Evidence:** evidence:{upload, read}
- **Incidents:** incident:{create, read, update, investigate}
- **Corrective actions:** corrective_action:{create, read, assign, execute, submit_closure, verify}
- **Compliance:** compliance:{read, manage, submit}
- **Operations:** environmental:{read, record}, equipment:{read, manage}, maintenance:{read, manage}
- **People:** worker:{read, manage}, contractor:{read, manage}, attendance:{read, record, self}, grievance:{create, read, manage}
- **Oversight:** dashboard:{mine, region, subsidiary, corporate}, audit_log:read, ai:run, notification:read
- **Administration:** org:manage, user:manage, role:assign

### Role to permission map (`rbac.ts:120-300`)

Two bundles are reused:
- **READ_FIELD** = inspection:read, observation:read, evidence:read, incident:read, corrective_action:read, notification:read.
- **OVERSIGHT_READ** = READ_FIELD + compliance:read, environmental:read, equipment:read, maintenance:read, worker:read, contractor:read, attendance:read, grievance:read, audit_log:read.

| Role | Permissions |
|---|---|
| FIELD_INSPECTOR | READ_FIELD; inspection:create, update, submit; attendance:self; grievance:create, read; observation:create, update; evidence:upload; incident:create; corrective_action:create; ai:run; dashboard:mine |
| SAFETY_OFFICER | READ_FIELD; inspection:create, update, submit, review; observation:create, update; evidence:upload; incident:create, update, investigate; corrective_action:create, assign, verify; ai:run; dashboard:mine |
| ENVIRONMENTAL_OFFICER | READ_FIELD; observation:create, update; evidence:upload; environmental:read, record; compliance:read, manage, submit; corrective_action:create, assign, verify; ai:run; dashboard:mine |
| MAINTENANCE_OFFICER | READ_FIELD; observation:create, update; evidence:upload; equipment:read, manage; maintenance:read, manage; corrective_action:create, execute, submit_closure; ai:run; dashboard:mine |
| HR_OFFICER | notification:read; worker:read, manage; contractor:read, manage; attendance:read, record; grievance:read, manage; evidence:upload; dashboard:mine |
| CONTRACTOR | notification:read; corrective_action:read, execute, submit_closure; evidence:upload; worker:read; contractor:read; attendance:read, record |
| WORKER | notification:read; observation:create, read; evidence:upload, read; incident:create, read; corrective_action:read, execute, submit_closure; attendance:self; grievance:create, read |
| COMPLIANCE_OFFICER | READ_FIELD; compliance:read, manage, submit; environmental:read; audit_log:read; corrective_action:create, assign, verify; evidence:upload; ai:run; dashboard:mine |
| MINE_MANAGER | OVERSIGHT_READ; inspection:review, close; observation:update; incident:update, investigate; corrective_action:create, assign, verify; compliance:manage; equipment:manage; maintenance:manage; worker:manage; contractor:manage; grievance:manage; attendance:record; ai:run; dashboard:mine |
| INTERNAL_AUDITOR | OVERSIGHT_READ; ai:run; dashboard:mine, region, subsidiary |
| REGIONAL_GM | OVERSIGHT_READ; inspection:review; corrective_action:assign, verify; ai:run; dashboard:mine, region |
| SUBSIDIARY_HQ | OVERSIGHT_READ; ai:run; dashboard:mine, region, subsidiary |
| CORPORATE_HQ | OVERSIGHT_READ; ai:run; dashboard:mine, region, subsidiary, corporate |
| REGULATOR | inspection:read; observation:read; incident:read; compliance:read; environmental:read; audit_log:read; dashboard:corporate |
| SYSTEM_ADMIN | all permissions |

**Helpers:** `hasPermission` (any role grants it), `hasAllPermissions`, `permissionsForRoles`, `isSystemAdmin`.

**Org scope** (`packages/config/src/org.ts`):
- Hierarchy: corporate → subsidiary → region → mine → department.
- `isWithinScope` and `broadestScopeLevel` are **unused** in the web app.
- Scope is enforced only by database RLS (`user_mine_ids()`) and by the `accessibleMines` picker.

### Server-side enforcement in the web app

- **Identity:** the command layout runs `getCommandHeader`, which verifies the JWT through claims.
- **Capability checks, where they exist:**
- CA server actions use `caCapabilities` (below).
- Grievance actions require `grievance:manage`.
- /dispatch and /urgent-reports require `corrective_action:assign` (the action inside urgent-reports does not).
- Capability-based UI gating on the dashboard, inspection detail, CA detail and grievance detail.
- **Everything else relies on RLS only:** all lists, detail pages, compliance, documents, contractors, attendance, mine-operations, risk-map, reports, CSV export, notifications.
- **`permissions` ignore `valid_from` / `valid_to`.** Only the layout's "Android only" gate looks at validity dates.

### `lib/data/ca-permissions.ts`

`caCapabilities(roles, userId, {status, assignedTo})`:

| Capability | Rule |
|---|---|
| canAssign | `corrective_action:assign` AND status in open / assigned / in_progress / rejected / overdue |
| canManageStatus | (assign permission OR isAssignee) AND status in assigned / in_progress / rejected |
| canSubmit | isAssignee AND status in assigned / in_progress / rejected / overdue |
| canVerify | `corrective_action:verify` AND status = submitted |
| canAddEvidence | (isAssignee OR assign OR verify) AND not terminal |
| isTerminal | status is verified or closed |

`allowedStatusTargets`:
- assigned → in_progress
- in_progress → assigned
- rejected → in_progress
- overdue → in_progress (**unreachable**, because `canManageStatus` excludes overdue)

Note that `corrective_action:execute` and `corrective_action:submit_closure` are never checked; only being the assignee matters.

---

## 5. Business workflows

### Corrective action lifecycle

**Statuses:** open, assigned, in_progress, submitted, verified, closed, overdue, rejected.

**Server actions** (`corrective-actions/[id]/actions.ts`):

**`assignCorrectiveAction` / `assignInspectionIssue`** → `dispatch()` (l.102-147):
- Validates that an assignee is present and the due date is `YYYY-MM-DD`.
- Calls RPC `dispatch_corrective_action(p_action, p_assignee, p_due, p_note, p_inspection, p_observation)`.
- The RPC creates the CA if needed and returns `{outcome:'assigned'|'offered', count, actionId, observationId}` or `{error}`.
- "Offered" means the chosen person was busy or unavailable, so the work was offered to other available workers.
- Revalidates the CA, list, dashboard, notifications, observation and inspection paths.
- **No `getSessionUser` or permission check in the action**; it relies on the RPC.

**`updateCorrectiveActionStatus`**:
- `loadCa` (session + CA row), requires `canManageStatus` and an allowed target.
- Optimistic-concurrency update guarded with `.eq(status)` and `.eq(assigned_to)` plus `.single()`.
- Writes audit `corrective_action.progress {from,to,note}`.

**`addProgressNote`**:
- Allowed for the assignee, canAssign or canVerify while not terminal.
- Writes audit only: `corrective_action.progress {note}`.

**`submitCorrectiveAction`**:
- Requires `canSubmit` and non-empty closure notes.
- Updates `status='submitted', submitted_at, closure_notes`, guarded by `assigned_to=userId` and the current status.
- Writes audit `submitted`.
- RPC `notify_governance(p_ca_id, p_recipient=assigned_by, p_kind='submitted')`.

**`verifyCorrectiveAction`**:
- Requires `canVerify`.
- Updates `status='verified', verified_by, verified_at, closed_at`, guarded by `status='submitted'`.
- **It does not check that any row was affected.**
- Writes audit `verified {note}` and notifies the assignee with `verified`.
- The `closed` status is never set by the web app.

**`rejectCorrectiveAction`**:
- Requires `canVerify` and a reason.
- Updates `status='rejected', rejection_reason` (affected rows not checked).
- Writes audit and notifies the assignee with `rejected`.

**`attachClosureEvidence`**:
- The client first uploads to storage bucket `evidence` at `${mineId}/corrective-actions/${caId}/${uuid}.${ext}` (`governance-panel.tsx:616-641`).
- The action requires `canAddEvidence` and a path prefix of `${mine_id}/`.
- Inserts an `evidence` row: type photo or document by MIME, `is_simulated=false`, `uploaded_by`, `mine_id`, `corrective_action_id`, `observation_id`.
- Writes audit `evidence_added`.

**Audit:** rows go to `audit_logs` with `entity_type='corrective_action'`, inserted by the user's own session. Failures are only `console.warn`ed.

**`overdue` status:** set only by the database or other processes; the web app never sets it.

**UI** (`governance-panel.tsx`):
- Buttons: Verify & close, Reject, Assign/Reassign owner (modal listing eligible assignees with due date ≥ today and a note), Update status, Submit for verification, Add closure evidence (accepts `image/*` and PDF), Add progress note.
- Error codes are mapped to messages at l.36-57.

### Work proof (`work-proof-panel.tsx`, client)

- **Configure** (when canAssign and no attempt exists yet): RPC `configure_work_proof(p_action, p_prompt 3–500 characters, p_checks 1–6 lines)`.
- **Attempts:** come from the mobile app; each has a `code` and a photo at `work-proof/<attemptId>.jpg`.
- **Review** (canVerify and not the assignee): RPC `review_work_proof(p_action, p_attempt, p_decision ∈ approved|new_proof|rework, p_results[] pass|fail|unclear, p_code_visible, p_reason)`.
- Client-side rule: approval requires a photo, a code match, and "pass" on every check.
- Any other decision requires a reason of at least 3 characters.
- **Practice mode:** only for the demo CA id; nothing is saved.
- **History:** a list of past attempts with their results.
- When proof is enabled, the plain submit and verify buttons are hidden, so completion goes through proof review.

### Dispatch (`dispatch-board.tsx`)

**Queue** (/dispatch): RPC `list_dispatch_board()`.

**Per-action board:** RPC `get_dispatch_board(p_action)` returns rounds with recipients and their statuses.

**Editors (canAssign):**
- `save_dispatch_rules(p_action, p_skill ≤60, p_shift any|day|night, p_timeout 1–1440 minutes)`.
- `save_dispatch_roster(p_action, p_worker, p_skills csv, p_shift)`.

**Offer:** when `canOffer` and no pending round, `reoffer_corrective_action(p_action, p_due)`, which returns `'offered'`, `'no_available_workers'` or `true`.

### Inspection assignment (`inspection-assignment.tsx`)

- Loads `dispatch_skills(code,label)` and RPC `finding_dispatch_roster(p_inspection)`.
- Selecting an issue loads `observations.required_skill` and RPC `finding_dispatch_candidates(p_inspection, p_finding)`.
- `set_finding_skill(p_finding, p_skill)` confirms the trade.
- Drag-and-drop or click, then a confirmation step with work instructions, then the `assignInspectionIssue` server action.
- "Worker qualifications" form: RPC `set_worker_qualification(p_inspection, p_worker, p_skills[], p_shift, p_valid_until)`.
- All of these RPCs are called directly from the browser.

### Grievances (`grievances/[id]/actions.ts`)

**Statuses:** open → acknowledged → (investigating) → resolved → closed. Allowed transitions (`NEXT`, l.20-26):

| From | Allowed next |
|---|---|
| open | acknowledged |
| acknowledged | investigating, resolved |
| investigating | resolved |
| resolved | closed |

**Actions:**
- `acknowledgeGrievance`
- `startGrievanceReview` (moves to investigating)
- `resolveGrievance(note ≥5 characters)`: sets `resolution_notes` and `resolved_at`
- `closeGrievance(optional note)`

**Behaviour of every transition:**
- All require `grievance:manage`.
- The update is guarded by the current status, but affected rows are not checked.
- Writes audit `grievance.<to>`.
- If an assignee exists and is not the actor, it inserts directly into `notifications` (`recipient_id`, title, body, priority, category `'grievance'`, `resource_type`, `resource_id`, `action_url /grievances/<id>`).
- **There is no action to assign a grievance owner**, and no creation from the web app.

### Other workflows

- **Urgent reports:** list urgent incidents and acknowledge them via RPC.
- **Observations, compliance, contractors, attendance, documents, mine operations, risk map:** read-only in the web app. There are no create or update actions; data comes from MineX Field or seed data.
- **Notifications:** read-only, newest 50, no mark-as-read.
- **Profile:** read-only.

---

## 6. Security issues

### Severe

1. **`/api/auth/mfa/verify` accepts unauthenticated calls** (`verify/route.ts:20-85`):
 - Email-only mode reveals whether an email exists, whether MFA is on, and the user's UUID.
 - Code mode accepts any `userId`, so anyone can brute-force 6-digit TOTP codes (±1 window, no rate limit or lockout) and burn backup codes.
 - Works only to the extent the anon role can read `profiles`; that depends on RLS.
2. **MFA is never enforced.**
 - Sign-in (`sign-in-form.tsx:23-31`) and middleware never check `mfa_enabled`. There is no AAL check.
 - No UI uses the MFA routes, so MFA is effectively dead and misleading.
3. **MFA secrets and backup codes stored in plaintext** in `profiles`.
 - `getSessionUser` loads them with `select('*')` (`auth.ts:51`).
 - Any RLS policy that lets managers read other users' profiles would expose those secrets.
 - Backup codes are compared without constant-time comparison.
4. **Role validity is not applied to permissions.**
 - `permissionsForRoles` in `auth.ts:66` includes expired or not-yet-valid roles, which then grant UI capabilities and pass server-action checks (CA, grievance, dispatch page).
 - The command layout gate does check validity, but only to decide whether to show the "Android only" screen.

### Missing server-side authorization (RLS is the only line of defence)

5. **Pages:** every list and detail page except /dispatch and /urgent-reports has no permission check. Nav hiding is cosmetic. `/reports/export` checks only that a session exists.
6. **Server actions:**
 - `assignCorrectiveAction` and `assignInspectionIssue` (`actions.ts:102-147`) do no session or permission check; they rely entirely on the `dispatch_corrective_action` RPC.
 - The `acknowledge` action on /urgent-reports does no check.
 - Browser-side RPCs (dispatch rules/roster/offer, set_worker_qualification, set_finding_skill, configure/review_work_proof) rely entirely on the security of the SECURITY DEFINER functions.
7. **AI routes:**
 - No `ai:run` check, no rate limit and no body-size cap on `classify-risk`.
 - When transcription is configured, the OpenAI calls are paid, so unlimited calls cost money.

### Integrity issues

8. **Audit logs and notifications are written by the end-user session client** (`actions.ts:49-62`, grievances `actions.ts:231-286`).
 - If RLS permits these inserts, users can forge audit or notification rows with arbitrary `actor_id` or `action_url`.
 - Audit failures are silently ignored, so a governance step can succeed with no audit row.
9. **Unvalidated `action_url` rendered as a `<Link href>`** in `notifications/page.tsx:74-80`. React 18 does not block `javascript:` URLs, so a crafted notification could run script when clicked.
10. **Updates report success when nothing changed:**
  - verify and reject (`actions.ts:281-286`, `318-323`) and grievance transitions (l.256-261) do not check affected rows.
  - An RLS denial or a concurrent change therefore returns `ok:true`.
11. **Closure evidence upload:**
  - Client-chosen file type and size; no server-side MIME or size validation.
  - `ext` comes from the filename, unsanitised and possibly containing `/` (`governance-panel.tsx:623-624`).
  - The server checks only the `${mine_id}/` prefix.
12. **Other minor issues:**
  - ilike search terms do not escape `%` or `_`.
  - The CSV export `mine` parameter is not checked against accessible mines (RLS still scopes the result).
  - Middleware relies on the unverified `getSession`; acceptable only because the layout verifies the JWT.

### Correctness and performance issues

13. **Dashboard and report KPIs are computed from capped row fetches** (500, 2000, 5000) instead of counts, so they are silently wrong at scale.
14. **Compliance filters:** priority and category are filtered after `limit(500)`. The category options are built from the already-filtered rows, so choosing one category removes the others from the dropdown.
15. **The CA detail page signs observation evidence twice** and reads the CA row twice (detail query plus proof fields).
16. **Realtime refreshes too much:**
  - Every change on 7 unfiltered tables triggers a full `router.refresh()` of the current page, for every user in scope.
  - The dispatch board polls every 15 s in addition to its realtime channel.
17. **/documents** fetches full OCR text for 200 rows to show 240 characters each.

### Dead or redundant code

- **Unused modules and functions:**
- `lib/mfa/qr.ts` (also not a valid QR encoder);
- `getAiRiskInsights` (`ai-insights.ts`; only the type is used);
- `getComplianceSnapshot`, `getInspectionAssignees`, `useIsRealtimeLive`;
- `components/command/priority-findings.tsx`;
- `DOCS_ICON`, `serverEnv()`, `requireSessionUser()`;
- `DEFAULT_PAGE_SIZE` (config);
- `isWithinScope` / `broadestScopeLevel` (config/org).
- **Unused options and dependencies:**
- the `MineRiskMap` `lazy` prop (never passed);
- `listInspections` / `listObservations` `from` / `to` parameters (never passed);
- the `useRealtime` `mineId` option;
- the `@designcodeio/threeui` dependency.
- **Unreachable logic:**
- `allowedStatusTargets('overdue')`;
- the observation-detail "AI analysis not available" empty state (the fallback always fills it);
- `GovernanceTimeline` drops the structured timeline whenever any audit rows exist.
- **Duplicated code:**
- `headlineFor` (`dashboard.ts` and `ai-insights.ts`);
- `isOverdue` / `isDueSoon` (`dashboard.ts`, `risk-intelligence.ts`, `corrective-actions.ts`);
- evidence row mappers ×3 (`inspections.ts:167`, `observations.ts:156`, `governance.ts:32`);
- `rel` vs `one` helpers;
- `risk-intelligence.ts` largely duplicates what `dashboard.ts` computes;
- the compliance register is queried three times on /reports/print.
- **Wasted work:** `classifyRisk` calls the mock `llm.complete` before discarding its result (`packages/ai/src/index.ts:84-98`).
- **Stale or hard-coded items:**
- `dashboard/loading.tsx` no longer matches the page layout;
- hard-coded demo UUID at `corrective-actions/[id]/page.tsx:236`.
