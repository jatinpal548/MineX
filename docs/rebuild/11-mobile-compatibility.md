# MineX Field (mobile) compatibility report

**Scope:** the existing Expo app, unchanged, against the database after 0020 and 0021 and the v2 API.
**Method:** `apps/command/tests/api/mobile-compat.test.ts` replays the mobile app's real write shapes (from the
mobile audit, 01b §B6) through supabase-js **as the field users themselves**, plus API contract tests.
All 14 pass. The mobile app also type-checks after the dependency changes.

| Contract | Status | Evidence |
|---|---|---|
| Client-generated UUIDs, `client_ref`, upsert on `id`, a replay returns 23505 | ✅ | inspection insert and replay |
| `inspection_items` full-set upsert | ✅ | |
| Observations with 0019 fields (photo, GPS), AI-analysis link | ✅ | requires 0019 on live (see 10) |
| Evidence path `{mine}/{inspection}/{observation}/{id}.jpg` | ✅ | storage upload and row |
| Voice path `voice-notes/{mine}/observations/{obs}/{id}.m4a` | ✅ | |
| Quick observation, including the known `{mine}/undefined/...` path bug | ✅ (still accepted) | 0021 scopes on the first segment only |
| Inspection submit `in_progress → submitted` (0019 validation trigger) | ✅ | 0021 blocks only `planned → submitted`, which mobile never sends |
| Incident upsert ("Type:" encoding, severity mapping, urgent) | ✅ | |
| Assignee start/submit; manager verify (mobile verify path) | ✅ | the verifier is now set from the session (same value mobile sends) |
| Grievance insert (field services) | ✅ | |
| RPCs: `my_corrective_action_offers`, `my_work_dispatch_availability`, `field_attendance` | ✅ | every RPC executable by `authenticated` before 0021 still is (diffed) |
| Profile read (`full_name, employee_code, is_active`), roles, mine embeds | ✅ | column grants include every column mobile reads |
| Audit rows written by mobile | ✅ | the actor is forced to the caller; mobile already sends its own id |
| `/api/ai/classify-risk`, `/api/ai/transcribe` request and response | ✅ | API tests (shape, 401/403/400/413) |
| Realtime: `notifications` INSERT filtered by recipient | ✅ unchanged | the publication was not modified |
| Notification titles relied on by mobile (`New work offer`, `Corrective action assigned to you`) | ✅ unchanged | v2 does not create these; RPCs untouched |
| Shared packages (`@coalguard/types`, `config`, `ai`, `ui`) | ✅ unchanged | v2 consumes them read-only |

## Behaviour changes a field user could notice

1. **Deactivated accounts** get HTTP 403 from the AI endpoints (previously they still worked until the token expired).
2. **Evidence uploads to a mine outside the user's scope** are rejected. The app never does this in normal use.
3. **AI endpoint rate limits:** 30 classifications and 10 transcriptions per user per minute.

## Mobile defects found (to fix in the mobile phase; not changed now)

See 01b §B7:
- editing an observation nulls `department_id`;
- an incident re-save resets its status;
- a corrective-action create replay resets its status;
- the quick-observation path contains `undefined`;
- local records are never pruned;
- redundant profile queries and realtime channels.

Also deferred to that phase:
- **S9:** a push token can be re-registered to another account.
- **The Expo 58 upgrade:** clears the remaining toolchain advisories.
