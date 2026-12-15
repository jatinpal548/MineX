-- ============================================================================
-- MineX final demonstration seed (runs after all migrations and seed/seed.sql)
-- ----------------------------------------------------------------------------
-- Small, internally consistent DEMO dataset for Jayant OC (Demo). Every person,
-- mine and record here is fictional and generated for demonstration; evidence
-- rows are flagged is_simulated and captioned "SIMULATED FIELD EVIDENCE".
-- AI analyses are labelled as rule-based demo output, not model results.
--
-- Accounts (password for all: Coalguard#123, local/demo only - change for any
-- real deployment):
--   manager.jayant@coalguard.demo    Priya Sharma   MINE_MANAGER
--   inspector.jayant@coalguard.demo  Ravi Kumar     FIELD_INSPECTOR
--   worker1/worker2, maintenance, safety, contractor, hr  (supporting roles)
--
-- Idempotent: fixed UUIDs + "on conflict do nothing". Safe to re-run.
-- ============================================================================

do $seed$
declare
  jyt uuid := (select id from public.mines where code = 'JYT');
  d_safety uuid := (select id from public.departments where mine_id = (select id from public.mines where code = 'JYT') and dept_type = 'safety');
  d_maint uuid := (select id from public.departments where mine_id = (select id from public.mines where code = 'JYT') and dept_type = 'maintenance');
  d_env uuid := (select id from public.departments where mine_id = (select id from public.mines where code = 'JYT') and dept_type = 'environment');
  d_hr uuid := (select id from public.departments where mine_id = (select id from public.mines where code = 'JYT') and dept_type = 'hr');

  u_mgr uuid := 'b0000000-0000-4000-8000-000000000001';
  u_ins uuid := 'b0000000-0000-4000-8000-000000000002';
  u_w1  uuid := 'b0000000-0000-4000-8000-000000000003';
  u_w2  uuid := 'b0000000-0000-4000-8000-000000000004';
  u_mnt uuid := 'b0000000-0000-4000-8000-000000000005';
  u_saf uuid := 'b0000000-0000-4000-8000-000000000006';
  u_ctr uuid := 'b0000000-0000-4000-8000-000000000007';
  u_hr  uuid := 'b0000000-0000-4000-8000-000000000008';

  t_daily uuid := (select id from public.inspection_templates where name = 'Daily Safety Round' order by version desc limit 1);
  t_elec  uuid := (select id from public.inspection_templates where name = 'Electrical Safety Inspection' order by version desc limit 1);
  t_equip uuid := (select id from public.inspection_templates where name = 'Equipment & Machinery Inspection' order by version desc limit 1);
  t_env   uuid := (select id from public.inspection_templates where name = 'Environmental Compliance Inspection' order by version desc limit 1);
  t_ppe   uuid := (select id from public.inspection_templates where name = 'Safety & PPE Inspection' order by version desc limit 1);
  t_ops   uuid := (select id from public.inspection_templates where name = 'Coal Mine Operational Safety Round' order by version desc limit 1);

  i1 uuid := 'c1000000-0000-4000-8000-000000000001'; -- daily round, critical
  i2 uuid := 'c1000000-0000-4000-8000-000000000002'; -- electrical, high
  i3 uuid := 'c1000000-0000-4000-8000-000000000003'; -- equipment, closed
  i4 uuid := 'c1000000-0000-4000-8000-000000000004'; -- environmental, medium
  i5 uuid := 'c1000000-0000-4000-8000-000000000005'; -- PPE, newest submission
  i6 uuid := 'c1000000-0000-4000-8000-000000000006'; -- equipment draft (in progress)
  i7 uuid := 'c1000000-0000-4000-8000-000000000007'; -- planned for tomorrow

  o1 uuid := 'c2000000-0000-4000-8000-000000000001';
  o2 uuid := 'c2000000-0000-4000-8000-000000000002';
  o3 uuid := 'c2000000-0000-4000-8000-000000000003';
  o4 uuid := 'c2000000-0000-4000-8000-000000000004';
  o5 uuid := 'c2000000-0000-4000-8000-000000000005';
  o7 uuid := 'c2000000-0000-4000-8000-000000000007';
  o8 uuid := 'c2000000-0000-4000-8000-000000000008';

  ca1 uuid := 'c3000000-0000-4000-8000-000000000001';
  ca2 uuid := 'c3000000-0000-4000-8000-000000000002';
  ca3 uuid := 'c3000000-0000-4000-8000-000000000003';
  ca4 uuid := 'c3000000-0000-4000-8000-000000000004';
  ca5 uuid := 'c3000000-0000-4000-8000-000000000005';
  ca6 uuid := 'c3000000-0000-4000-8000-000000000006';
  ca7 uuid := 'c3000000-0000-4000-8000-000000000007';

  wp2 uuid := 'c6000000-0000-4000-8000-000000000002';
  wp4 uuid := 'c6000000-0000-4000-8000-000000000004';
  wp6 uuid := 'c6000000-0000-4000-8000-000000000006';

  ai1 uuid := 'c5000000-0000-4000-8000-000000000001';
  ai2 uuid := 'c5000000-0000-4000-8000-000000000002';

  lat float8 := 24.1190; lng float8 := 82.6560;
  pw text := extensions.crypt('Coalguard#123', extensions.gen_salt('bf'));
  acct record;
begin
  if jyt is null or t_daily is null or t_elec is null then
    raise exception 'Run migrations and seed/seed.sql before final/demo.sql';
  end if;

  /* ---- 1. demo accounts ------------------------------------------------ */
  for acct in
    select * from (values
      (u_mgr, 'manager',     'Priya Sharma', 'JYT-MGR-01', 'MINE_MANAGER',        d_safety),
      (u_ins, 'inspector',   'Ravi Kumar',   'JYT-INS-01', 'FIELD_INSPECTOR',     d_safety),
      (u_w1,  'worker1',     'Amit Verma',   'JYT-WRK-01', 'WORKER',              d_safety),
      (u_w2,  'worker2',     'Neha Singh',   'JYT-WRK-02', 'WORKER',              d_maint),
      (u_mnt, 'maintenance', 'Karan Mehta',  'JYT-MNT-01', 'MAINTENANCE_OFFICER', d_maint),
      (u_saf, 'safety',      'Ananya Rao',   'JYT-SAF-01', 'SAFETY_OFFICER',      d_safety),
      (u_ctr, 'contractor',  'Vikram Das',   'JYT-CTR-01', 'CONTRACTOR',          null::uuid),
      (u_hr,  'hr',          'Meera Joshi',  'JYT-HR-01',  'HR_OFFICER',          d_hr)
    ) as v(id, handle, full_name, code, role, dept)
  loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token)
    values ('00000000-0000-0000-0000-000000000000', acct.id, 'authenticated', 'authenticated',
      acct.handle || '.jayant@coalguard.demo', pw, now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('full_name', acct.full_name), now(), now(), '', '', '', '')
    on conflict (id) do nothing;

    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (acct.id, acct.id, acct.id::text,
      jsonb_build_object('sub', acct.id::text, 'email', acct.handle || '.jayant@coalguard.demo', 'email_verified', true),
      'email', now(), now(), now())
    on conflict do nothing;

    update public.profiles set full_name = acct.full_name, employee_code = acct.code, is_active = true
     where id = acct.id;

    insert into public.role_assignments (profile_id, role, scope_level, mine_id, department_id, is_primary)
    select acct.id, acct.role::public.user_role, 'mine', jyt, null, true
    where not exists (select 1 from public.role_assignments where profile_id = acct.id);
  end loop;

  /* ---- 2. dispatch roster (skill-based assignment) ---------------------- */
  insert into public.dispatch_skills (code, label) values
    ('electrical', 'Electrical'), ('mechanical', 'Mechanical'), ('general-safety', 'General Safety')
  on conflict do nothing;
  insert into public.dispatch_roster (mine_id, worker_id, skills, shift, skills_valid_until) values
    (jyt, u_w1,  array['general-safety','mechanical'], 'any', now() + interval '180 days'),
    (jyt, u_w2,  array['electrical','general-safety'], 'any', now() + interval '180 days'),
    (jyt, u_mnt, array['mechanical','electrical'],     'any', now() + interval '180 days')
  on conflict do nothing;
  insert into public.work_dispatch_availability (profile_id, accepting_work) values
    (u_w1, true), (u_w2, true), (u_mnt, true)
  on conflict do nothing;

  /* ---- 3. inspections (inserted in_progress, items added, then submitted) */
  insert into public.inspections (id, mine_id, department_id, template_id, title, inspection_type, status,
      scheduled_for, started_at, inspector_id, gps_latitude, gps_longitude, location_accuracy_m, created_by, sync_status, created_at)
  values
    (i1, jyt, d_safety, t_daily, 'Daily Safety Round - East Highwall & Haul Road 2', 'routine', 'in_progress',
      now() - interval '3 days 2 hours', now() - interval '3 days 2 hours', u_ins, lat, lng, 8, u_ins, 'synced', now() - interval '3 days 2 hours'),
    (i2, jyt, d_maint, t_elec, 'Electrical Safety - 11 kV Substation', 'routine', 'in_progress',
      now() - interval '2 days 3 hours', now() - interval '2 days 3 hours', u_ins, lat + 0.004, lng - 0.003, 6, u_ins, 'synced', now() - interval '2 days 3 hours'),
    (i3, jyt, d_maint, t_equip, 'Equipment Check - Dumper Fleet', 'routine', 'in_progress',
      now() - interval '10 days', now() - interval '10 days', u_ins, lat - 0.002, lng + 0.004, 10, u_ins, 'synced', now() - interval '10 days'),
    (i4, jyt, d_env, t_env, 'Environmental Compliance - Haul Roads & Drains', 'routine', 'in_progress',
      now() - interval '1 day 4 hours', now() - interval '1 day 4 hours', u_ins, lat + 0.006, lng + 0.002, 12, u_ins, 'synced', now() - interval '1 day 4 hours'),
    (i5, jyt, d_safety, t_ppe, 'Safety & PPE - Coal Face Bench 3', 'routine', 'in_progress',
      now() - interval '5 hours', now() - interval '5 hours', u_ins, lat - 0.003, lng - 0.002, 7, u_ins, 'synced', now() - interval '5 hours'),
    (i6, jyt, d_maint, t_equip, 'Equipment Check - Shovel SHOVEL-01', 'routine', 'in_progress',
      now() - interval '40 minutes', now() - interval '40 minutes', u_ins, null, null, null, u_ins, 'synced', now() - interval '40 minutes'),
    (i7, jyt, d_safety, t_ops, 'Operational Safety Round - Night Shift Handover', 'routine', 'planned',
      date_trunc('day', now()) + interval '1 day 9 hours', null, u_ins, null, null, null, u_mgr, 'synced', now() - interval '1 day')
  on conflict (id) do nothing;

  -- checklist answers copied from the templates; failed items listed per inspection
  insert into public.inspection_items (inspection_id, checklist_item_id, section, prompt, response, notes, risk, sort_order)
  select x.insp, c.id, c.section, c.prompt,
         case when c.sort_order = any (x.fails) then 'not_ok'
              when c.sort_order = any (x.nas) then 'na'
              when x.upto is not null and c.sort_order > x.upto then null
              else 'ok' end::public.inspection_item_response,
         case when c.sort_order = any (x.fails) then 'See linked finding.' end,
         case when c.sort_order = any (x.fails) then x.risk end::public.risk_level,
         c.sort_order
  from (values
    (i1, t_daily, array[1,4,8], array[]::int[], null::int, 'high'),
    (i2, t_elec,  array[1],     array[7],       null::int, 'high'),
    (i3, t_equip, array[7],     array[]::int[], null::int, 'low'),
    (i4, t_env,   array[1],     array[5],       null::int, 'medium'),
    (i5, t_ppe,   array[1],     array[]::int[], null::int, 'medium'),
    (i6, t_equip, array[]::int[], array[]::int[], 3,       null)
  ) as x(insp, tpl, fails, nas, upto, risk)
  join public.inspection_checklist_items c on c.template_id = x.tpl
  where not exists (select 1 from public.inspection_items ii where ii.inspection_id = x.insp);

  -- per-item risk for the critical highwall item
  update public.inspection_items set risk = 'critical'
   where inspection_id = i1 and sort_order = 4 and risk is distinct from 'critical';

  /* ---- 4. findings (observations) --------------------------------------- */
  insert into public.observations (id, inspection_id, inspection_item_id, mine_id, department_id, raised_by, title,
      description, category, risk, status, gps_latitude, gps_longitude, occurred_at, required_skill, sync_status, created_at)
  values
    (o1, i1, (select id from public.inspection_items where inspection_id = i1 and sort_order = 4), jyt, d_safety, u_ins,
      'Tension crack on East highwall, bench 4',
      'Fresh tension crack about 6 m long and 40 mm wide, 3 m behind the crest of bench 4. Loose material on the face below. Area barricaded pending geotechnical assessment.',
      'Slopes & Benches', 'critical', 'action_required', lat + 0.001, lng + 0.001, now() - interval '3 days 1 hour', 'general-safety', 'synced', now() - interval '3 days 1 hour'),
    (o7, i1, (select id from public.inspection_items where inspection_id = i1 and sort_order = 1), jyt, d_safety, u_ins,
      'Berm below axle height on Haul Road 2',
      'Safety berm on the outer edge of Haul Road 2 is about 0.8 m for a 1.4 m axle height over a 60 m stretch near the ramp.',
      'Haul Roads', 'high', 'action_required', lat + 0.002, lng - 0.001, now() - interval '3 days 1 hour', 'general-safety', 'synced', now() - interval '3 days 1 hour'),
    (o8, i1, (select id from public.inspection_items where inspection_id = i1 and sort_order = 8), jyt, d_safety, u_ins,
      'First-aid station missing burn dressings',
      'First-aid station at the pit office lacks burn dressings and two items are past expiry. Rescue contact list is displayed.',
      'Emergency', 'low', 'in_progress', lat, lng, now() - interval '3 days', 'general-safety', 'synced', now() - interval '3 days'),
    (o2, i2, (select id from public.inspection_items where inspection_id = i2 and sort_order = 1), jyt, d_maint, u_ins,
      'HT panel door interlock defeated at 11 kV substation',
      'Door interlock on HT panel 2 is bypassed with a wire link and the panel door does not lock. Water seepage near the cable trench.',
      'Electrical', 'high', 'in_progress', lat + 0.004, lng - 0.003, now() - interval '2 days 2 hours', 'electrical', 'synced', now() - interval '2 days 2 hours'),
    (o5, i3, (select id from public.inspection_items where inspection_id = i3 and sort_order = 7), jyt, d_maint, u_ins,
      'Fire extinguisher past service date on dumper JYT-DUMPER-01',
      'Cab fire extinguisher service tag expired last month. Replaced from stores during the inspection.',
      'HEMM', 'low', 'closed', lat - 0.002, lng + 0.004, now() - interval '10 days', 'mechanical', 'synced', now() - interval '10 days'),
    (o4, i4, (select id from public.inspection_items where inspection_id = i4 and sort_order = 1), jyt, d_env, u_ins,
      'Dust suppression not running on Haul Road 1',
      'Water sprinkler line on Haul Road 1 was off during the shift; visible dust at the lease boundary. Tanker schedule not followed.',
      'Environment', 'medium', 'verified', lat + 0.006, lng + 0.002, now() - interval '1 day 3 hours', 'mechanical', 'synced', now() - interval '1 day 3 hours'),
    (o3, i5, (select id from public.inspection_items where inspection_id = i5 and sort_order = 1), jyt, d_safety, u_ins,
      'Two contract workers without safety shoes at Bench 3',
      'Two contract workers on the coal face crew were wearing sandals. Stopped from work until proper footwear was issued.',
      'PPE', 'medium', 'in_progress', lat - 0.003, lng - 0.002, now() - interval '4 hours 30 minutes', 'general-safety', 'synced', now() - interval '4 hours 30 minutes')
  on conflict (id) do nothing;
  update public.observations set photo_exception = 'Demo dataset: simulated evidence only, no real field photo.'
   where id in (o1, o2, o3, o4, o5, o7, o8) and photo_exception is null;

  /* ---- 5. rule-based AI risk notes (demo, not model output) ------------- */
  insert into public.ai_analyses (id, analysis_type, status, provider, model, input, output, risk, confidence, summary,
      recommendations, entity_type, entity_id, requested_by, created_at, completed_at)
  values
    (ai1, 'risk_classification', 'completed', 'rule-based', 'minex-heuristic-v1',
      jsonb_build_object('observation', o1), jsonb_build_object('simulated', true, 'method', 'keyword rules (demo)'),
      'critical', 0.9, 'Highwall tension crack indicates possible slope failure. Treat as critical.',
      '["Keep the area barricaded and stop work below the face","Get a geotechnical assessment before resuming","Monitor crack width every shift"]'::jsonb,
      'observation', o1, u_ins, now() - interval '3 days', now() - interval '3 days'),
    (ai2, 'risk_classification', 'completed', 'rule-based', 'minex-heuristic-v1',
      jsonb_build_object('observation', o2), jsonb_build_object('simulated', true, 'method', 'keyword rules (demo)'),
      'high', 0.85, 'Defeated interlock on a live HT panel exposes workers to electrocution.',
      '["Isolate and lock out the panel","Restore the interlock and test it","Seal the cable trench against water"]'::jsonb,
      'observation', o2, u_ins, now() - interval '2 days', now() - interval '2 days')
  on conflict (id) do nothing;
  update public.observations set ai_analysis_id = ai1 where id = o1 and ai_analysis_id is null;
  update public.observations set ai_analysis_id = ai2 where id = o2 and ai_analysis_id is null;

  /* ---- 6. corrective actions in each workflow stage ---------------------- */
  insert into public.corrective_actions (id, observation_id, inspection_id, mine_id, title, description, priority, status,
      assigned_to, assigned_by, assigned_at, due_date, submitted_at, verified_by, verified_at, closed_at, closure_notes,
      rejection_reason, work_instructions, proof_prompt, proof_checks, created_at)
  values
    -- open, unassigned: the live-demo assignment
    (ca1, o1, i1, jyt, 'Stabilise East highwall bench 4', 'Keep barricade, scale loose material, get geotechnical sign-off.',
      'critical', 'open', null, null, null, (now() + interval '2 days')::date, null, null, null, null, null, null,
      null, null, '{}', now() - interval '3 days'),
    -- submitted with work proof: awaiting the manager's verification
    (ca2, o2, i2, jyt, 'Restore HT panel 2 interlock and seal cable trench', 'Remove the bypass link, repair the interlock, seal the trench.',
      'high', 'submitted', u_w2, u_mgr, now() - interval '2 days', (now() + interval '1 day')::date, now() - interval '3 hours',
      null, null, null, null, null,
      'Isolate the panel first. Permit to work required.', 'Photo of the closed panel door with the interlock engaged and the code card visible.',
      array['Interlock engaged','Trench sealed'], now() - interval '2 days'),
    -- assigned, not started yet (worker1)
    (ca3, o3, i5, jyt, 'Issue safety shoes to Bench 3 contract crew', 'Issue correct-size safety shoes and brief the crew.',
      'medium', 'assigned', u_w1, u_mgr, now() - interval '3 hours', (now() + interval '3 days')::date, null, null, null, null, null, null,
      'Record shoe sizes; keep the issue register signed.', 'Photo of the crew wearing safety shoes with the code card visible.',
      array['All crew in safety shoes'], now() - interval '3 hours'),
    -- verified
    (ca4, o4, i4, jyt, 'Restart Haul Road 1 sprinkler line', 'Repair the pump trip and restore the tanker schedule.',
      'medium', 'verified', u_w1, u_mgr, now() - interval '1 day', (now() + interval '2 days')::date, now() - interval '20 hours',
      u_mgr, now() - interval '18 hours', null, 'Sprinklers running; tanker log updated.', null,
      null, 'Photo of the sprinkler line running.', array['Sprinklers running'], now() - interval '1 day'),
    -- closed
    (ca5, o5, i3, jyt, 'Replace expired extinguisher on JYT-DUMPER-01', 'Fit a serviced extinguisher and update the tag.',
      'low', 'closed', u_mnt, u_mgr, now() - interval '10 days', (now() - interval '7 days')::date, now() - interval '9 days',
      u_mgr, now() - interval '8 days', now() - interval '8 days', 'Replaced from stores; tag dated.', null,
      null, null, '{}', now() - interval '10 days'),
    -- rejected (rework requested)
    (ca6, o7, i1, jyt, 'Raise Haul Road 2 berm to axle height', 'Build the berm to at least 1.4 m along the 60 m stretch.',
      'high', 'rejected', u_w1, u_mgr, now() - interval '3 days', (now() + interval '2 days')::date, now() - interval '1 day',
      null, null, null, null, 'Photo shows only part of the stretch; berm near the ramp still low.',
      'Use the dozer; check height with a marked pole.', 'Photo of the full berm stretch with the marked pole and code card.',
      array['Berm at axle height','Full 60 m covered'], now() - interval '3 days'),
    -- in progress and past due: shows as overdue
    (ca7, o8, i1, jyt, 'Restock pit-office first-aid station', 'Replace expired items and add burn dressings.',
      'low', 'in_progress', u_w2, u_mgr, now() - interval '3 days', (now() - interval '1 day')::date, null, null, null, null, null, null,
      null, null, '{}', now() - interval '3 days')
  on conflict (id) do nothing;

  insert into public.work_proof_attempts (id, action_id, worker_id, code, issued_at, expires_at, submitted_at, reviewed_at,
      reviewer_id, decision, results, code_visible, reason, photo_captured_at, gps_latitude, gps_longitude, location_accuracy_m, location_captured_at)
  values
    (wp2, ca2, u_w2, '4821', now() - interval '4 hours', now() + interval '20 hours', now() - interval '3 hours', null,
      null, null, null, null, null, now() - interval '3 hours 5 minutes', lat + 0.004, lng - 0.003, 9, now() - interval '3 hours 5 minutes'),
    (wp4, ca4, u_w1, '7360', now() - interval '22 hours', now() + interval '2 hours', now() - interval '20 hours', now() - interval '18 hours',
      u_mgr, 'approved', array['pass'], true, null, now() - interval '20 hours', lat + 0.006, lng + 0.002, 11, now() - interval '20 hours'),
    (wp6, ca6, u_w1, '1937', now() - interval '26 hours', now() - interval '2 hours', now() - interval '1 day', now() - interval '20 hours',
      u_mgr, 'rework', array['fail','fail'], true, 'Photo shows only part of the stretch; berm near the ramp still low.',
      now() - interval '1 day', lat + 0.002, lng - 0.001, 14, now() - interval '1 day')
  on conflict (id) do nothing;

  /* ---- 7. evidence (files uploaded by final/upload-evidence.mjs) -------- */
  insert into public.evidence (id, evidence_type, storage_path, file_name, mime_type, is_simulated, caption, captured_at,
      gps_latitude, gps_longitude, location_accuracy_m, location_captured_at, uploaded_by, mine_id, inspection_id, observation_id,
      corrective_action_id, sync_status, created_at)
  values
    ('c4000000-0000-4000-8000-000000000001', 'photo', jyt || '/' || i1 || '/' || o1 || '/c4000000-0000-4000-8000-000000000001.jpg',
      'east-highwall.jpg', 'image/jpeg', true, 'SIMULATED FIELD EVIDENCE - highwall crack', now() - interval '3 days 1 hour',
      lat + 0.001, lng + 0.001, 8, now() - interval '3 days 1 hour', u_ins, jyt, i1, o1, null, 'synced', now() - interval '3 days 1 hour'),
    ('c4000000-0000-4000-8000-000000000002', 'photo', jyt || '/' || i2 || '/' || o2 || '/c4000000-0000-4000-8000-000000000002.jpg',
      'substation-ht-panel.jpg', 'image/jpeg', true, 'SIMULATED FIELD EVIDENCE - HT panel', now() - interval '2 days 2 hours',
      lat + 0.004, lng - 0.003, 6, now() - interval '2 days 2 hours', u_ins, jyt, i2, o2, null, 'synced', now() - interval '2 days 2 hours')
  on conflict (id) do nothing;

  -- submit / close the finished inspections (overall risk = worst finding)
  update public.inspections set status = 'submitted', submitted_at = now() - interval '3 days',
         overall_risk = 'critical', summary = '8 items checked, 3 failed. Critical highwall crack barricaded.' where id = i1 and status = 'in_progress';
  update public.inspections set status = 'submitted', submitted_at = now() - interval '2 days 1 hour',
         overall_risk = 'high', summary = '7 items checked, 1 failed, 1 not applicable.' where id = i2 and status = 'in_progress';
  update public.inspections set status = 'closed', submitted_at = now() - interval '10 days', closed_at = now() - interval '8 days',
         overall_risk = 'low', summary = '7 items checked, 1 failed and fixed on the spot.' where id = i3 and status = 'in_progress';
  update public.inspections set status = 'submitted', submitted_at = now() - interval '1 day 2 hours',
         overall_risk = 'medium', summary = '7 items checked, 1 failed, 1 not applicable.' where id = i4 and status = 'in_progress';
  update public.inspections set status = 'submitted', submitted_at = now() - interval '4 hours',
         overall_risk = 'medium', summary = '8 items checked, 1 failed. Workers stopped until PPE issued.' where id = i5 and status = 'in_progress';

  /* ---- 8. urgent reports ------------------------------------------------- */
  insert into public.incidents (id, mine_id, department_id, reported_by, title, description, severity, status, occurred_at, reported_at,
      gps_latitude, gps_longitude, people_affected, immediate_action, urgent, sync_status)
  values
    ('c9000000-0000-4000-8000-000000000001', jyt, d_safety, u_ins, 'Near miss: dumper reversed close to pedestrian',
      'Dumper reversed at the crusher hopper with a helper walking behind. Reverse alarm was faint. No injury.',
      'moderate', 'reported', now() - interval '2 hours', now() - interval '2 hours', lat - 0.001, lng + 0.003, 0,
      'Stopped the dumper; helper moved to the walkway.', true, 'synced'),
    ('c9000000-0000-4000-8000-000000000002', jyt, d_maint, u_w2, 'Minor hand cut at workshop',
      'Helper cut a finger on a sheet edge while removing a guard. First aid given.',
      'minor', 'investigating', now() - interval '4 days', now() - interval '4 days', lat - 0.002, lng + 0.001, 1,
      'First aid given; gloves issued.', false, 'synced')
  on conflict (id) do nothing;

  /* ---- 9. compliance register ------------------------------------------- */
  insert into public.compliance_records (id, requirement_id, mine_id, status, period_start, period_end, due_date, submitted_at, reviewed_by, reviewed_at, notes)
  select v.id, r.id, jyt, v.status::public.compliance_status, v.ps, v.pe, v.due, v.sub, v.rev, v.rev_at, v.notes
  from (values
    ('d1000000-0000-4000-8000-000000000001'::uuid, 'DGMS-DSR', 'compliant', current_date, current_date, current_date,
      now() - interval '2 hours', u_mgr, now() - interval '1 hour', 'Daily safety report submitted on time.'),
    ('d1000000-0000-4000-8000-000000000002'::uuid, 'DGMS-MINE-PLAN', 'compliant', date_trunc('month', current_date)::date, (date_trunc('month', current_date) + interval '1 month - 1 day')::date, (current_date + 20),
      now() - interval '5 days', u_mgr, now() - interval '4 days', 'Survey confirms working within the approved plan.'),
    ('d1000000-0000-4000-8000-000000000003'::uuid, 'MOEFCC-EC', 'at_risk', (current_date - 150), (current_date + 30), (current_date + 10),
      null, null, null, 'Half-yearly report draft pending air-quality annexure.'),
    ('d1000000-0000-4000-8000-000000000004'::uuid, 'CPCB-AAQ', 'non_compliant', (current_date - 35), (current_date - 5), (current_date - 5),
      null, null, null, 'PM10 above limit at boundary station AQ-2 during dust-suppression outage (see finding on Haul Road 1).'),
    ('d1000000-0000-4000-8000-000000000005'::uuid, 'CGWA-WATER', 'pending_review', (current_date - 90), current_date, (current_date + 15),
      now() - interval '1 day', null, null, 'Quarterly abstraction return submitted; awaiting review.'),
    ('d1000000-0000-4000-8000-000000000006'::uuid, 'DGMS-FIRSTAID', 'at_risk', (current_date - 60), (current_date + 30), (current_date + 7),
      null, null, null, 'Pit-office first-aid station restock is overdue (see corrective action).')
  ) as v(id, code, status, ps, pe, due, sub, rev, rev_at, notes)
  join public.compliance_requirements r on r.code = v.code
  on conflict (id) do nothing;

  /* ---- 10. grievances ---------------------------------------------------- */
  insert into public.grievances (id, mine_id, department_id, raised_by_profile_id, is_anonymous, category, title, description,
      status, assigned_to, resolution_notes, resolved_at, created_at)
  values
    ('c8000000-0000-4000-8000-000000000001', jyt, d_hr, u_w1, false, 'workload', 'Overtime always given to the same few workers',
      'Request a transparent overtime roster for the shovel crew.', 'open', null, null, null, now() - interval '1 day'),
    ('c8000000-0000-4000-8000-000000000002', jyt, d_hr, u_w2, false, 'welfare', 'No drinking water point near the pit',
      'Nearest water point is 600 m away from the working bench.', 'acknowledged', u_hr, null, null, now() - interval '3 days'),
    ('c8000000-0000-4000-8000-000000000003', jyt, d_hr, null, true, 'welfare', 'Canteen hygiene in the evening shift',
      'Plates are not washed properly in the evening shift.', 'investigating', u_hr, null, null, now() - interval '5 days'),
    ('c8000000-0000-4000-8000-000000000004', jyt, d_hr, u_w1, false, 'safety', 'Safety shoes not available in size 10',
      'Stores have no size 10 safety shoes.', 'resolved', u_hr, 'Stock received; shoes issued to 6 workers.', now() - interval '6 days', now() - interval '9 days')
  on conflict (id) do nothing;

  /* ---- 11. attendance + contractor workforce ----------------------------- */
  insert into public.attendance (mine_id, department_id, worker_id, work_date, status, shift, check_in_at, check_out_at, hours_worked, recorded_by)
  select jyt, d_safety, w.id, (current_date - g)::date,
         (case when w.employee_code = 'JYT-W3' and g = 2 then 'absent' when w.employee_code = 'JYT-W2' and g = 4 then 'half_day' else 'present' end)::public.attendance_status,
         'A',
         case when w.employee_code = 'JYT-W3' and g = 2 then null else (current_date - g) + time '06:00' end,
         case when w.employee_code = 'JYT-W3' and g = 2 then null else (current_date - g) + time '14:00' end,
         case when w.employee_code = 'JYT-W3' and g = 2 then 0 when w.employee_code = 'JYT-W2' and g = 4 then 4 else 8 end,
         u_hr
  from public.workers w cross join generate_series(1, 5) g
  where w.mine_id = jyt
    and not exists (select 1 from public.attendance a where a.worker_id = w.id and a.work_date = (current_date - g)::date);

  insert into public.contractor_workers (id, contractor_id, mine_id, full_name, id_proof_type, id_proof_number, designation,
      induction_done, induction_date, medical_valid_until, is_active)
  select v.id, c.id, jyt, v.name, 'Demo ID', v.idno, v.des, v.ind, v.ind_date, v.med, true
  from (values
    ('d2000000-0000-4000-8000-000000000001'::uuid, 'Suresh Yadav (Demo)', 'DEMO-1001', 'Helper', true, (current_date - 60), (current_date + 200)),
    ('d2000000-0000-4000-8000-000000000002'::uuid, 'Ramesh Patel (Demo)', 'DEMO-1002', 'Driller', true, (current_date - 40), (current_date - 10)),
    ('d2000000-0000-4000-8000-000000000003'::uuid, 'Mohan Lal (Demo)',    'DEMO-1003', 'Helper', false, null::date, (current_date + 20))
  ) as v(id, name, idno, des, ind, ind_date, med)
  cross join lateral (select id from public.contractors where mine_id = jyt order by created_at limit 1) c
  on conflict (id) do nothing;

  /* ---- 12. notifications ------------------------------------------------- */
  insert into public.notifications (id, recipient_id, title, body, priority, status, category, resource_type, resource_id, action_url, created_at)
  values
    ('c7000000-0000-4000-8000-000000000001', u_mgr, 'Inspection submitted', 'Ravi Kumar submitted Safety & PPE - Coal Face Bench 3 (1 finding).',
      'info', 'unread', 'inspection', 'inspection', i5, '/inspections/' || i5, now() - interval '4 hours'),
    ('c7000000-0000-4000-8000-000000000002', u_mgr, 'Critical finding', 'Tension crack on East highwall, bench 4 needs a corrective action.',
      'critical', 'unread', 'observation', 'observation', o1, '/observations/' || o1, now() - interval '3 days'),
    ('c7000000-0000-4000-8000-000000000003', u_mgr, 'Work proof submitted', 'Neha Singh submitted proof for: Restore HT panel 2 interlock and seal cable trench.',
      'high', 'unread', 'corrective_action', 'corrective_action', ca2, '/corrective-actions/' || ca2, now() - interval '3 hours'),
    ('c7000000-0000-4000-8000-000000000004', u_mgr, 'Urgent report', 'Near miss: dumper reversed close to pedestrian.',
      'critical', 'unread', 'incident', 'incident', 'c9000000-0000-4000-8000-000000000001', '/urgent-reports', now() - interval '2 hours'),
    ('c7000000-0000-4000-8000-000000000005', u_ins, 'Inspection scheduled', 'Operational Safety Round - Night Shift Handover is planned for tomorrow 09:00.',
      'info', 'unread', 'inspection', 'inspection', i7, null, now() - interval '1 day'),
    ('c7000000-0000-4000-8000-000000000006', u_w1, 'New task assigned', 'Issue safety shoes to Bench 3 contract crew. Due in 3 days.',
      'warning', 'unread', 'corrective_action', 'corrective_action', ca3, null, now() - interval '3 hours'),
    ('c7000000-0000-4000-8000-000000000007', u_w1, 'Rework requested', 'Raise Haul Road 2 berm to axle height: photo shows only part of the stretch.',
      'high', 'unread', 'corrective_action', 'corrective_action', ca6, null, now() - interval '20 hours'),
    ('c7000000-0000-4000-8000-000000000008', u_w2, 'Task overdue', 'Restock pit-office first-aid station was due yesterday.',
      'warning', 'unread', 'corrective_action', 'corrective_action', ca7, null, now() - interval '6 hours')
  on conflict (id) do nothing;
end
$seed$;
