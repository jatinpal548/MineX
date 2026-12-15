-- ============================================================================
-- MineX final presentation data: trade workers + 4 curated inspections.
-- Runs on the final project after migration 0022. Fictional, labelled demo data.
-- Idempotent (fixed UUIDs, on conflict do nothing). Password for all: Coalguard#123
--
--   A  Electrical Safety - 11 kV Substation   fail -> Electrical  -> Neha   -> VERIFIED (full loop done)
--   B  Daily Safety Round - East Highwall      fail -> Geotechnical -> UNASSIGNED (assign live)
--   C  Safety & PPE - Bench 3 Edge Protection  fail -> Safety eqpt -> Amit  -> SUBMITTED (approve live)
--   D  Equipment & Machinery - Dumper Fleet    all pass (normal inspection)
-- ============================================================================
do $seed$
declare
  jyt uuid := (select id from public.mines where code = 'JYT');
  d_safety uuid := (select id from public.departments where mine_id = (select id from public.mines where code = 'JYT') and dept_type = 'safety');
  d_maint uuid := (select id from public.departments where mine_id = (select id from public.mines where code = 'JYT') and dept_type = 'maintenance');
  u_mgr uuid := 'b0000000-0000-4000-8000-000000000001';
  u_ins uuid := 'b0000000-0000-4000-8000-000000000002';
  u_w1  uuid := 'b0000000-0000-4000-8000-000000000003'; -- Amit Verma, safety
  u_w2  uuid := 'b0000000-0000-4000-8000-000000000004'; -- Neha Singh, electrical
  u_w3  uuid := 'b0000000-0000-4000-8000-000000000009'; -- Imran Khan, machinery
  u_w4  uuid := 'b0000000-0000-4000-8000-00000000000a'; -- Sunil Oraon, geotechnical/environment
  t_elec uuid := (select id from public.inspection_templates where name = 'Electrical Safety Inspection' order by version desc limit 1);
  t_daily uuid := (select id from public.inspection_templates where name = 'Daily Safety Round' order by version desc limit 1);
  t_ppe uuid := (select id from public.inspection_templates where name = 'Safety & PPE Inspection' order by version desc limit 1);
  t_equip uuid := (select id from public.inspection_templates where name = 'Equipment & Machinery Inspection' order by version desc limit 1);
  ia uuid := 'd5000000-0000-4000-8000-00000000000a';
  ib uuid := 'd5000000-0000-4000-8000-00000000000b';
  ic uuid := 'd5000000-0000-4000-8000-00000000000c';
  id_ uuid := 'd5000000-0000-4000-8000-00000000000d';
  oa uuid := 'd6000000-0000-4000-8000-00000000000a';
  ob uuid := 'd6000000-0000-4000-8000-00000000000b';
  oc uuid := 'd6000000-0000-4000-8000-00000000000c';
  caa uuid := 'd7000000-0000-4000-8000-00000000000a';
  cac uuid := 'd7000000-0000-4000-8000-00000000000c';
  wpa uuid := 'd8000000-0000-4000-8000-00000000000a';
  wpc uuid := 'd8000000-0000-4000-8000-00000000000c';
  lat float8 := 24.1190; lng float8 := 82.6560;
  pw text := extensions.crypt('Coalguard#123', extensions.gen_salt('bf'));
  acct record;
begin
  if jyt is null or t_elec is null then raise exception 'Base data missing'; end if;

  /* ---- trade workers ---------------------------------------------------- */
  for acct in select * from (values
      (u_w3, 'worker3', 'Imran Khan',  'JYT-WRK-03'),
      (u_w4, 'worker4', 'Sunil Oraon', 'JYT-WRK-04')) as v(id, handle, full_name, code)
  loop
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, email_change, email_change_token_new, recovery_token)
    values ('00000000-0000-0000-0000-000000000000', acct.id, 'authenticated', 'authenticated', acct.handle || '.jayant@coalguard.demo', pw, now(),
      '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('full_name', acct.full_name), now(), now(), '', '', '', '')
    on conflict (id) do nothing;
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (acct.id, acct.id, acct.id::text, jsonb_build_object('sub', acct.id::text, 'email', acct.handle || '.jayant@coalguard.demo', 'email_verified', true),
      'email', now(), now(), now()) on conflict do nothing;
    update public.profiles set full_name = acct.full_name, employee_code = acct.code, is_active = true where id = acct.id;
    insert into public.role_assignments (profile_id, role, scope_level, mine_id, is_primary)
    select acct.id, 'WORKER', 'mine', jyt, true where not exists (select 1 from public.role_assignments where profile_id = acct.id);
  end loop;

  -- trades (one clear specialism each, so recommendations are meaningful)
  insert into public.dispatch_roster (mine_id, worker_id, skills, shift, skills_valid_until) values
    (jyt, u_w1, array['general-safety'], 'any', now() + interval '365 days'),
    (jyt, u_w2, array['electrical'], 'any', now() + interval '365 days'),
    (jyt, u_w3, array['mechanical'], 'any', now() + interval '365 days'),
    (jyt, u_w4, array['geotechnical','environmental','ventilation'], 'any', now() + interval '365 days')
  on conflict (mine_id, worker_id) do update set skills = excluded.skills, shift = 'any', skills_valid_until = excluded.skills_valid_until;
  update public.dispatch_roster set skills = array['mechanical','electrical'] where worker_id = 'b0000000-0000-4000-8000-000000000005' and mine_id = jyt;
  insert into public.work_dispatch_availability (profile_id, accepting_work) values (u_w1, true), (u_w2, true), (u_w3, true), (u_w4, true)
  on conflict (profile_id) do update set accepting_work = true;

  /* ---- inspections (inserted as completed; items answered) ----------------- */
  insert into public.inspections (id, mine_id, department_id, template_id, title, inspection_type, status, scheduled_for, started_at, submitted_at,
      inspector_id, summary, overall_risk, gps_latitude, gps_longitude, location_accuracy_m, created_by, sync_status, created_at)
  values
    (ia, jyt, d_maint, t_elec, 'Electrical Safety - 11 kV Substation', 'routine', 'submitted', now() - interval '3 days', now() - interval '3 days', now() - interval '3 days' + interval '40 minutes',
      u_ins, '7 checks, 1 failed: HT panel interlock bypassed. Panel isolated on the spot.', 'high', lat + 0.004, lng - 0.003, 6, u_ins, 'synced', now() - interval '3 days'),
    (ib, jyt, d_safety, t_daily, 'Daily Safety Round - East Highwall', 'routine', 'submitted', now() - interval '5 hours', now() - interval '5 hours', now() - interval '4 hours',
      u_ins, '8 checks, 1 failed: fresh tension crack behind bench 4 crest. Area barricaded.', 'critical', lat + 0.001, lng + 0.001, 8, u_ins, 'synced', now() - interval '5 hours'),
    (ic, jyt, d_safety, t_ppe, 'Safety & PPE - Bench 3 Edge Protection', 'routine', 'submitted', now() - interval '1 day', now() - interval '1 day', now() - interval '1 day' + interval '35 minutes',
      u_ins, '8 checks, 1 failed: edge barricade missing at bench 3 drop.', 'high', lat - 0.003, lng - 0.002, 7, u_ins, 'synced', now() - interval '1 day'),
    (id_, jyt, d_maint, t_equip, 'Equipment & Machinery - Dumper Fleet', 'routine', 'submitted', now() - interval '2 days', now() - interval '2 days', now() - interval '2 days' + interval '30 minutes',
      u_ins, '7 checks, all passed. Fleet fit for shift.', 'low', lat - 0.002, lng + 0.004, 9, u_ins, 'synced', now() - interval '2 days')
  on conflict (id) do nothing;

  insert into public.inspection_items (inspection_id, checklist_item_id, section, prompt, response, notes, risk, sort_order)
  select x.insp, c.id, c.section, c.prompt,
    (case when c.sort_order = x.fail then 'not_ok' when c.sort_order = x.na then 'na' else 'ok' end)::public.inspection_item_response,
    case when c.sort_order = x.fail then 'See finding.' end,
    case when c.sort_order = x.fail then x.risk::public.risk_level end, c.sort_order
  from (values (ia, t_elec, 1, 0, 'high'), (ib, t_daily, 4, 0, 'critical'), (ic, t_ppe, 4, 0, 'high'), (id_, t_equip, 0, 7, null)) x(insp, tpl, fail, na, risk)
  join public.inspection_checklist_items c on c.template_id = x.tpl
  where not exists (select 1 from public.inspection_items ii where ii.inspection_id = x.insp);

  /* ---- findings (category + trade are set by the 0022 classifier) --------- */
  insert into public.observations (id, inspection_id, inspection_item_id, mine_id, department_id, raised_by, title, description, risk, status,
      gps_latitude, gps_longitude, occurred_at, sync_status, created_at)
  values
    (oa, ia, (select id from public.inspection_items where inspection_id = ia and sort_order = 1), jyt, d_maint, u_ins,
      'HT panel 2 door interlock bypassed at 11 kV substation',
      'Interlock on HT panel 2 bypassed with a wire link; door does not lock. Water seepage near the cable trench. Panel isolated and tagged.',
      'high', 'verified', lat + 0.004, lng - 0.003, now() - interval '3 days', 'synced', now() - interval '3 days'),
    (ob, ib, (select id from public.inspection_items where inspection_id = ib and sort_order = 4), jyt, d_safety, u_ins,
      'Tension crack behind crest of East highwall bench 4',
      'Fresh tension crack ~6 m long, 40 mm wide, 3 m behind the crest of bench 4. Loose material on the face below. Work stopped below the face; area barricaded.',
      'critical', 'action_required', lat + 0.001, lng + 0.001, now() - interval '4 hours 20 minutes', 'synced', now() - interval '4 hours 20 minutes'),
    (oc, ic, (select id from public.inspection_items where inspection_id = ic and sort_order = 4), jyt, d_safety, u_ins,
      'Edge barricade missing at bench 3 drop',
      'No edge protection along ~15 m of the bench 3 drop next to the access route. Crew rerouted until barricade is installed.',
      'high', 'in_progress', lat - 0.003, lng - 0.002, now() - interval '1 day', 'synced', now() - interval '1 day')
  on conflict (id) do nothing;

  /* ---- before evidence (illustrative demo photos) -------------------------- */
  insert into public.evidence (id, evidence_type, storage_path, file_name, mime_type, is_simulated, caption, captured_at,
      gps_latitude, gps_longitude, location_accuracy_m, location_captured_at, uploaded_by, mine_id, inspection_id, observation_id, sync_status)
  values
    ('d9000000-0000-4000-8000-00000000000a', 'photo', jyt || '/' || ia || '/' || oa || '/d9000000-0000-4000-8000-00000000000a.jpg', 'substation-ht-panel.jpg', 'image/jpeg', true,
      'DEMO PHOTO - HT panel 2 before repair', now() - interval '3 days', lat + 0.004, lng - 0.003, 6, now() - interval '3 days', u_ins, jyt, ia, oa, 'synced'),
    ('d9000000-0000-4000-8000-00000000000b', 'photo', jyt || '/' || ib || '/' || ob || '/d9000000-0000-4000-8000-00000000000b.jpg', 'east-highwall.jpg', 'image/jpeg', true,
      'DEMO PHOTO - tension crack, bench 4', now() - interval '4 hours 20 minutes', lat + 0.001, lng + 0.001, 8, now() - interval '4 hours 20 minutes', u_ins, jyt, ib, ob, 'synced'),
    ('d9000000-0000-4000-8000-00000000000c', 'photo', jyt || '/' || ic || '/' || oc || '/d9000000-0000-4000-8000-00000000000c.jpg', 'work-proof-barricade-before.jpg', 'image/jpeg', true,
      'DEMO PHOTO - bench 3 edge without barricade', now() - interval '1 day', lat - 0.003, lng - 0.002, 7, now() - interval '1 day', u_ins, jyt, ic, oc, 'synced')
  on conflict (id) do nothing;

  /* ---- AI notes (Groq-style advisory, labelled) --------------------------- */
  insert into public.ai_analyses (id, analysis_type, status, provider, model, input, output, risk, confidence, summary, recommendations, entity_type, entity_id, requested_by, created_at, completed_at)
  values
    ('da000000-0000-4000-8000-00000000000b', 'risk_classification', 'completed', 'rule-based', 'minex-demo', jsonb_build_object('observation', ob),
      jsonb_build_object('simulated', true, 'note', 'Demo record'), 'critical', 0.9,
      'Tension crack behind a working highwall indicates possible slope failure; treat as critical until a geotechnical assessment.',
      '["Keep the area barricaded and stop work below the face","Geotechnical assessment before resuming","Monitor crack width every shift"]'::jsonb,
      'observation', ob, u_ins, now() - interval '4 hours', now() - interval '4 hours')
  on conflict (id) do nothing;
  update public.observations set ai_analysis_id = 'da000000-0000-4000-8000-00000000000b' where id = ob and ai_analysis_id is null;

  /* ---- corrective actions ------------------------------------------------ */
  insert into public.corrective_actions (id, observation_id, inspection_id, mine_id, title, description, priority, status, assigned_to, assigned_by, assigned_at,
      due_date, submitted_at, verified_by, verified_at, closed_at, closure_notes, work_instructions, proof_prompt, proof_checks, created_at)
  values
    (caa, oa, ia, jyt, 'Restore HT panel 2 interlock and seal cable trench', 'Remove the bypass link, repair and test the interlock, seal the trench.',
      'high', 'verified', u_w2, u_mgr, now() - interval '3 days', (now() - interval '1 day')::date, now() - interval '2 days', u_mgr, now() - interval '2 days' + interval '2 hours', null,
      'Interlock restored and tested; trench sealed.', 'Isolate the panel first. Permit to work required.',
      'Photo of the closed panel door with interlock engaged and the code card visible.', array['Interlock engaged','Trench sealed'], now() - interval '3 days'),
    (cac, oc, ic, jyt, 'Install edge barricade along bench 3 drop', 'Install rigid barricade with reflective signage along the 15 m edge.',
      'high', 'submitted', u_w1, u_mgr, now() - interval '20 hours', (now() + interval '1 day')::date, now() - interval '50 minutes', null, null, null,
      null, 'Use the standard rigid barricade set; keep 1 m from the crest.',
      'Photo of the full barricade length with the code card visible.', array['Barricade full length','Signage fixed'], now() - interval '20 hours')
  on conflict (id) do nothing;

  insert into public.work_proof_attempts (id, action_id, worker_id, code, issued_at, expires_at, submitted_at, reviewed_at, reviewer_id, decision, results, code_visible,
      photo_captured_at, gps_latitude, gps_longitude, location_accuracy_m, location_captured_at)
  values
    (wpa, caa, u_w2, '4821', now() - interval '2 days 1 hour', now() - interval '2 days' + interval '23 hours', now() - interval '2 days', now() - interval '2 days' + interval '2 hours', u_mgr,
      'approved', array['pass','pass'], true, now() - interval '2 days', lat + 0.004, lng - 0.003, 9, now() - interval '2 days'),
    (wpc, cac, u_w1, '7360', now() - interval '1 hour', now() + interval '23 hours', now() - interval '50 minutes', null, null, null, null, null,
      now() - interval '52 minutes', lat - 0.003, lng - 0.002, 8, now() - interval '52 minutes')
  on conflict (id) do nothing;

  /* ---- notifications -------------------------------------------------------- */
  insert into public.notifications (id, recipient_id, title, body, priority, status, category, resource_type, resource_id, action_url, created_at) values
    ('db000000-0000-4000-8000-000000000001', u_mgr, 'Critical finding', 'Tension crack behind crest of East highwall bench 4: assign a geotechnical worker.',
      'critical', 'unread', 'observation', 'observation', ob, '/inspections/' || ib, now() - interval '4 hours'),
    ('db000000-0000-4000-8000-000000000002', u_mgr, 'Work proof submitted', 'Amit Verma submitted proof for: Install edge barricade along bench 3 drop.',
      'high', 'unread', 'corrective_action', 'corrective_action', cac, '/corrective-actions/' || cac, now() - interval '50 minutes'),
    ('db000000-0000-4000-8000-000000000003', u_w2, 'Task verified', 'Restore HT panel 2 interlock: approved by Priya Sharma.',
      'info', 'read', 'corrective_action', 'corrective_action', caa, null, now() - interval '2 days')
  on conflict (id) do nothing;
end
$seed$;
