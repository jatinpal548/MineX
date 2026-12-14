# Audit (part B): Supabase backend and MineX Field contract

Source: read-only review of `supabase/migrations/0001-0019`, `supabase/functions`, `supabase/seed`, and
`apps/mobile`, 2026-12-14. Migration references use the form `m0014:44` (`0014_field_rbac.sql`, line 44).

## B1. Schema summary

- **Enums**
  - user_role (15 values): FIELD_INSPECTOR, SAFETY_OFFICER, ENVIRONMENTAL_OFFICER, MAINTENANCE_OFFICER,
    HR_OFFICER, CONTRACTOR, WORKER, COMPLIANCE_OFFICER, MINE_MANAGER, INTERNAL_AUDITOR, REGIONAL_GM,
    SUBSIDIARY_HQ, CORPORATE_HQ, REGULATOR, SYSTEM_ADMIN
  - org_scope_level: corporate | subsidiary | region | mine | department
  - inspection_status: planned | in_progress | submitted | under_review | closed | cancelled
  - observation_status: open | action_required | in_progress | resolved | verified | closed
  - incident_severity: minor | moderate | serious | fatal
  - incident_status: reported | investigating | action_pending | closed
  - corrective_action_status: open | assigned | in_progress | submitted | verified | closed | overdue | rejected
  - corrective_action_priority and risk_level: low | medium | high | critical
  - evidence_type: photo | video | document | voice_note
  - compliance_status: compliant | at_risk | non_compliant | pending_review
  - equipment_status: operational | maintenance | breakdown | decommissioned
  - attendance_status: present | absent | leave | half_day
  - grievance_status: open | acknowledged | investigating | resolved | closed
  - notification_status: unread | read | archived
  - notification_priority: info | warning | high | critical
- **Organisation:** subsidiaries → regions → mines → departments.
- **Identity:** profiles (1:1 with auth.users, created by trigger) and role_assignments. Each assignment has a
  role and a scope level, scope ids for subsidiary, region, mine and department, is_primary, valid_from and valid_to.
- **Field data:**
  - inspection_templates and inspection_checklist_items (the checklist items carry `condition_on_sort_order`)
  - inspections → inspection_items
  - observations: risk, status, required_skill and photo_exception
  - incidents: urgent and urgent_acknowledged_at
  - corrective_actions: work_instructions, proof_prompt and proof_checks
  - evidence: one parent of inspection, observation, incident or corrective action; storage_path; is_simulated
- **Compliance:** compliance_requirements, compliance_records, compliance_documents.
- **Operations:** environmental_readings, equipment, maintenance_records, contractors, workers,
  contractor_workers, attendance, grievances.
- **Platform:** notifications, audit_logs, ai_analyses.
- **Dispatch:** work_dispatch_availability, corrective_action_offers, dispatch_rules, dispatch_roster,
  dispatch_rounds, dispatch_recipients, dispatch_devices, dispatch_push_jobs, dispatch_skills.
- **Work proof:** work_proof_attempts. The proof code is 8 hex characters and expires after 10 minutes.
- **Views:** none.
- **Storage buckets:** `evidence`, `documents` and `avatars` (all private), and `work-proof` (private, image/jpeg, 5 MB).

## B2. Workflow rules enforced in the database

- **Inspection submit.** The trigger `validate_inspection_submission` (m0019:68) runs only on `in_progress → submitted`. It requires:
  - every mandatory or triggered conditional item to be answered;
  - every not_ok item to have a finding with a non-simulated photo or a photo_exception.

  It then moves those findings to `action_required`.
- **Corrective actions.** Dispatch is RPC-only (`dispatch_corrective_action`, offers, accept, decline,
  re-offer, timeout sweep). Two triggers guard changes:
  - `guard_field_changes`: workers may only move between assigned/in_progress/overdue/rejected and submitted, and non-workers cannot change `assigned_to` directly.
  - `guard_work_proof`: when `proof_prompt` is set, submit and review must go through the `submit_work_proof` and `review_work_proof` RPCs, and the reviewer cannot be the assignee.
- **Urgent incidents.** The `notify_urgent_incident` trigger notifies the mine's managers and safety officers.
  `acknowledge_urgent_report` is the only way to acknowledge.
- **Dispatch maintenance.** The Edge Function `dispatch-maintenance` (authenticated by a shared secret) sweeps
  timed-out offers and sends Expo pushes. It has to be scheduled externally.

## B3. RLS model and its cost (root cause of slow queries)

Every mine-scoped table stacks four checks:
- the permissive `admin_all_*` (`is_system_admin()`)
- `scope_*` (`has_mine_scope(mine_id)`)
- the restrictive `minex_mine_gate` (`has_mine_scope(mine_id)` again)
- the restrictive field policies (`worker_only()`, EXISTS subqueries on other RLS tables)

All the helpers are `SECURITY DEFINER` with `SET search_path`, so Postgres cannot inline them.
`has_mine_scope(mine_id)` takes a column argument, so it runs once per row. Each run executes
`is_system_admin()` plus a 4-way UNION in `user_mine_ids()`. The zero-argument helpers and `auth.uid()` are called
bare instead of as `(select ...)` initPlans. List queries and `count: 'exact'` pay this cost on every scanned row,
and realtime re-evaluates the policies for every subscriber on every change.

**Fix** (migration `0020_performance.sql`, written for v2; not yet applied to production):
- wrap the helpers in `(select ...)`
- use `mine_id = any((select public.user_mine_id_array()))`
- add the missing indexes (B4)

These rewrites keep the same set of visible rows.

## B4. Missing indexes on columns that RLS or the screens filter on

- observations: raised_by, inspection_item_id, created_at
- corrective_actions: inspection_id, (mine_id, status), created_at
- inspections: created_by, template_id, (mine_id, status), created_at
- inspection_items: checklist_item_id
- evidence: storage_path (used by every storage RLS check), uploaded_by
- incidents: reported_by, created_at, partial index where urgent
- grievances: raised_by_profile_id, assigned_to, created_at
- attendance: (profile_id, mine_id, work_date)
- notifications: (recipient_id, status, created_at desc)
- ai_analyses: requested_by
- audit_logs: (mine_id, created_at desc)
- environmental_readings: (mine_id, recorded_at desc)
- compliance_documents: requirement_id
- dispatch_recipients: worker_id
- work_proof_attempts: worker_id

## B5. Security findings (database)

| # | Severity | Finding | Location |
|---|---|---|---|
| S1 | Critical | `profiles.mfa_secret` and `mfa_backup_codes` are stored in plaintext. Any user in the same mine scope can read them through `profiles_read_same_scope`. | m0006:43, m0008 |
| S2 | Critical | `profiles_update_self` and the MFA update policy (granted to PUBLIC) allow updating any column of your own profile: `is_active`, `mfa_enabled = false`, `mfa_secret`. A deactivated user can reactivate themselves, and anyone can skip the MFA verify step. | m0015:150, m0008:12 |
| S3 | High | `audit_logs` can be updated by any in-scope user, and inserts do not pin `actor_id` to `auth.uid()`. The audit trail can be edited and forged. | m0015:168-196 |
| S4 | High | `supabase/restore-dashboard-access.sql` disables RLS on every public table. Running it exposes all data to every signed-in user. | restore-dashboard-access.sql:10-17 |
| S5 | High | `worker_only()` treats INTERNAL_AUDITOR, REGULATOR, CORPORATE_HQ, SUBSIDIARY_HQ and REGIONAL-scoped oversight roles as workers, which hides inspections and compliance data from them. `field_access(..., mine)` needs an exact mine match, so region-scoped managers fail it. | m0014:28-31 |
| S6 | Medium | Any authenticated user (including self-signups, with confirmation off locally) can upload to the `evidence` and `documents` buckets without a scope check. | m0003:20,30 |
| S7 | Medium | Changing an inspection straight from `planned` to `submitted` skips submit validation. Corrective actions without `proof_prompt` can be set to verified or closed by any in-scope non-worker. | m0019, m0014 |
| S8 | Medium | Functions get EXECUTE granted to `anon` by default (m0004:30-31). This default was never revoked. | m0004 |
| S9 | Low | `set_dispatch_device` lets a user take over another user's Expo push token. | m0013:33 |
| S10 | Low | Anonymous grievances still expose `raised_by_profile_id` to readers. | m0014:52 |

S1, S2, S3 and S8 are fixed in `0021_security_hardening.sql`, which is written and tested locally but **not applied to
production without approval**. S4: the script is quarantined, and v2 docs say never to run it. S5 and S6 change
who can see data, so they are documented for an owner decision rather than changed silently.

## B6. MineX Field compatibility contract (the web rebuild must not break these)

- **Client-generated UUIDs and upsert-on-id** for inspections, inspection_items, observations, ai_analyses,
  corrective_actions, evidence and incidents. `client_ref` is unique, and `sync_status = 'synced'`.
- **Status strings written by mobile:**
  - inspections: in_progress, submitted, cancelled
  - corrective actions: open, in_progress, submitted, verified, rejected
  - incidents: reported
  - observations: closed
  - ai_analyses: completed / risk_classification
- **FK constraint names used in PostgREST embeds:**
  - `profiles!corrective_actions_assigned_to_fkey`, `profiles!corrective_actions_verified_by_fkey`
  - `mines!corrective_actions_mine_id_fkey`, `observations!corrective_actions_observation_id_fkey`
  - `profiles!audit_logs_actor_id_fkey`
  - `mines!incidents_mine_id_fkey`, `profiles!incidents_reported_by_fkey`
- **Notification titles matched exactly by mobile:** `New work offer`, `Corrective action assigned to you`.
  Push data must carry `kind: 'mine-work-offer'`.
- **audit_logs action strings:** `corrective_action.status|note|submitted|verified|rejected|assigned|progress|proof_submitted|proof_reviewed`.
- **Storage paths in the `evidence` bucket:**
  - `{mine}/{inspection}/{observation}/{id}.jpg|mp4|mov`
  - `{mine}/incidents/{incident}/{id}.jpg`
  - `{mine}/corrective-actions/{ca}/{id}.jpg`
  - `voice-notes/{mine}/{observations|incidents|corrective-actions}/{parent}/{id}.m4a`
  - In the `work-proof` bucket: `{attemptId}.jpg`
- **Incident description encoding:** `"Type: <Label>\n\n<body>"`. UI severity maps to the database as
  critical→fatal, high→serious, medium→moderate, low→minor.
- **RPCs mobile calls:**
  - field_attendance
  - my_corrective_action_offers, my_work_dispatch_availability, accept_corrective_action_offer, decline_corrective_action_offer
  - notify_governance
  - issue_work_proof, submit_work_proof_with_capture
  - set_dispatch_device
- **HTTP endpoints on the web origin that mobile calls** (Bearer = Supabase access token):
  - `POST /api/ai/classify-risk`: RiskClassificationInput → result + {provider, model}, 12 s timeout
  - `POST /api/ai/transcribe`: multipart `audio` or JSON `{evidenceId, languageHint}` → `{available, text, language, simulated, provider}`, 45 s timeout

## B7. Mobile defects found (to fix in the mobile phase, not in this web rebuild)

1. Editing an observation writes `department_id = null` and resets `occurred_at` (offlineRepo.ts:345).
2. Re-saving an incident always writes `status = 'reported'`, which can overwrite the web's investigating or closed status. Each replay also inserts an orphan ai_analyses row.
3. A replayed corrective-action create upsert resets the status to `open`.
4. Quick-observation evidence gets the path `{mine}/undefined/{obs}/...` because no inspection id is passed, and video is stored as image/jpeg.
5. Local SQLite records are never pruned, so the lists do N+1 lookups and slow down over time. Drafts leak between users on a shared device.
6. `useFieldUser` re-queries profile, roles and mine in about 15 screens. Three realtime channels subscribe to the same filter, and `WorkOffers` also polls every 15 s.
7. Smaller issues: voice notes write `inspection_id` null; CA audit rows write `mine_id` null; the CA notes read-modify-write is racy; deleting evidence can orphan the storage object.
