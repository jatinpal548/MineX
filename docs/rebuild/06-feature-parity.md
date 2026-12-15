# Feature parity: legacy (`apps/web`) → v2 (`apps/command`)

Status key:
- ✅ **equal:** same behaviour as legacy.
- ➕ **improved:** same feature, behaving better.
- 🔁 **replaced:** the same need met a different way.
- ➖ **removed:** with the reason given.
- **E2E:** covered by the Playwright suite (`tests/e2e`).

## Navigation and shell
| Legacy | v2 | |
|---|---|---|
| 14 nav items + Notifications/Profile, gated by permission | Same items, same permission gates; grouped Operate / Govern / People & assets | ✅ |
| Hidden nav was the only gate on most pages | Route guards (`requirePermission`) on every gated page, plus RLS | ➕ |
| Collapsible sidebar, mobile drawer | Same; preference kept in localStorage | ✅ |
| Global search box → `/inspections?q=` | Command palette (Ctrl/⌘-K, "/"): pages + live search across inspections, findings, actions | ➕ |
| Realtime badge | Live / paused indicator in the rail | ✅ |
| Notification bell (no count) | Bell with unread count | ➕ |
| Mine filter per page (`?mine=`) | One global mine switcher; `?mine=` kept across navigation (E2E) | ➕ |
| Sign-out route | User menu → Sign out; also clears the cache (E2E) | ➕ |

## Screens
| Route | v2 | Notes |
|---|---|---|
| `/login` | ✅ ➕ | Real Supabase MFA step (legacy MFA was never enforced) (E2E) |
| `/dashboard` | ➕ | Accurate figures from one RPC. Legacy showed **zeros** at realistic volume. Attention queue, risk mix, 12-week trend, activity, operations health. The 3D twin, Recharts and decorative charts were removed. |
| `/inspections`, `/inspections/:id` | ✅ ➕ | Filters, pagination, checklist by section, findings, evidence, location; issue assignment (E2E) |
| `/observations`, `/observations/:id` | ✅ ➕ | Labelled "Findings"; AI analysis with a simulated-heuristic fallback; owner assignment from the finding (new) |
| `/corrective-actions`, `/:id` | ✅ ➕ | Due filters; verify, reject and status changes; progress notes; closure evidence (validated type, size and path); owner reassignment; work proof configure and review; dispatch board; audit trail (E2E) |
| `/urgent-reports` | ✅ | Acknowledge via RPC (optimistic). Polls every 30 s because incidents are not in the realtime publication. |
| `/dispatch` | ✅ | Queue via `list_dispatch_board`; per-action board on the action page |
| `/risk-map` | ✅ | Leaflet in its own chunk; `?focus=`; tile-failure fallback list; popups are XSS-safe |
| `/compliance`, `/compliance/:id` | ✅ ➕ | Register, KPIs, domains, owners, deadlines. Fixes the legacy bug where choosing a category hid the other categories. |
| `/documents` | ✅ ➕ | OCR text loads on expand (legacy downloaded the full text for 200 rows) |
| `/contractors`, `/:id` | ✅ | Risk derivation ported exactly (unit-tested) |
| `/attendance` | ✅ | Rate formula ported exactly (unit-tested); recent 10 days |
| `/grievances`, `/:id` | ✅ ➕ | Anonymous raisers masked. Transitions are now also enforced in the database; assignee notifications now actually arrive (E2E). |
| `/mine-operations` | ✅ | Equipment, maintenance, environmental readings with thresholds. The legacy empty "Production reporting" placeholder was removed. |
| `/reports`, `/reports/print` | ✅ ➕ | Exact counts (legacy truncated at 5,000). CSV built in the browser under RLS, up to 20,000 rows (E2E). The simulated "AI insights" block was removed from the print view. |
| `/reports/export` (route) | 🔁 | Replaced by client-side CSV export: same columns and escaping, no server needed |
| `/notifications` | ➕ | Mark read / mark all read, load older; only same-origin links are followed (legacy rendered `javascript:` URLs) (E2E) |
| `/profile` | ➕ | Roles with validity windows; effective permissions; Supabase-native TOTP enrollment and removal (E2E) |
| `/api/ai/classify-risk`, `/api/ai/transcribe` | ✅ ➕ | Same paths and response contract for MineX Field. Added validation, size caps, rate limits and the deactivated-account check (API tests). |
| `/api/auth/mfa/*` (custom TOTP) | ➖ | Insecure: unauthenticated verify, plaintext secrets, never enforced. Replaced by Supabase-native MFA. |
| Hard-coded "practice review" for one demo action | ➖ | A demo-only shortcut tied to a fixed UUID. Real review works on any action (E2E). |

## Workflows
| Workflow | v2 | Verified |
|---|---|---|
| Assign / reassign owner (direct or offer to available workers) | ✅ | E2E: DB `assigned_to` or offers |
| Skill-based inspection-issue assignment, trade confirmation, worker qualifications | ✅ | E2E: required_skill + CA with instructions |
| Status: assigned ↔ in_progress, rejected → in_progress | ✅ | E2E + audit row |
| Submit for verification (assignee) | ✅ | Unit (capabilities); DB guard 0014 |
| Verify / reject (verify roles only) | ✅ ➕ | E2E + DB tests (verifier taken from the session, assignee cannot verify) |
| Work proof: configure, review (approve / new proof / rework) | ✅ | E2E (approve) |
| Closure evidence upload | ➕ | E2E (storage object + row, scoped path) |
| Grievance acknowledge → review → resolve → close | ✅ ➕ | E2E (status, 4 audit rows, notifications) |
| Urgent report acknowledgement | ✅ | Manual browser check |
| Realtime refresh of lists and details | ➕ | E2E (row appears without reload) |
