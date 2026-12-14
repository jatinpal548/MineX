-- MineX benchmark volume seed: LOCAL DATABASES ONLY.
-- Adds synthetic, clearly labelled ("[SYNTH]") operational history so performance is measured at a
-- realistic size (about 1 year of activity at a large opencast mine plus 3 neighbours), not on the
-- 2-row demo set. Never run this against a production project.
--
--   docker exec -i supabase_db_coalguard psql -U postgres < apps/command/bench/volume-seed.sql
--
-- Rows created: ~1,500 inspections, ~7,500 inspection items, ~6,000 findings, ~2,500 corrective
-- actions, ~4,000 evidence rows, ~5,000 audit entries, 300 notifications, 3,000 env readings.
begin;
set local session_replication_role = replica; -- skip app triggers (validation targets live edits)

do $$
declare
  jyt uuid := 'edd08192-eebe-4d2a-a34a-cc9484300742';
  mgr uuid := (select id from public.profiles where email = 'manager.jayant@coalguard.demo');
  insp uuid := (select id from public.profiles where email = 'inspector.jayant@coalguard.demo');
  wrk uuid := (select id from public.profiles where email = 'worker1.jayant@coalguard.demo');
  tpl uuid := (select id from public.inspection_templates where name = 'Daily Safety Round');
  mines uuid[] := array(select id from public.mines order by (id = 'edd08192-eebe-4d2a-a34a-cc9484300742') desc, name);
  risks public.risk_level[] := array['low','medium','high','critical']::public.risk_level[];
  areas text[] := array['East Highwall','Haul Road 3','Workshop Bay','HT Substation','Crusher House','Coal Stockyard','Dump Yard North','CHP Conveyor','Explosive Magazine','Sump Pump Station'];
  hazards text[] := array['Loose overhang on bench face','Missing berm on haul road edge','Guard removed from conveyor tail pulley','Oil spill near HEMM parking','Earthing strip corroded','Dust suppression sprinkler not working','Blind spot mirror broken on dumper','Unauthorised entry into blast zone','Fire extinguisher overdue for refill','Cable laid across walkway without protection'];
begin
  -- Inspections: 80% at the demo mine, spread over the last 365 days.
  insert into public.inspections (id, client_ref, mine_id, template_id, inspector_id, created_by, title, inspection_type,
    status, started_at, submitted_at, overall_risk, created_at, updated_at, sync_status)
  select gen_random_uuid(), gen_random_uuid(),
    case when g % 5 = 0 then mines[2 + (g % 3)] else jyt end,
    tpl, insp, insp,
    '[SYNTH] Daily Safety Round — ' || areas[1 + g % 10],
    'safety_round',
    (case when g % 17 = 0 then 'in_progress' when g % 9 = 0 then 'closed' else 'submitted' end)::public.inspection_status,
    now() - (g * interval '5 hours 50 minutes'),
    case when g % 17 = 0 then null else now() - (g * interval '5 hours 50 minutes') + interval '50 minutes' end,
    risks[1 + (g * 7) % 4],
    now() - (g * interval '5 hours 50 minutes'),
    now() - (g * interval '5 hours 50 minutes'),
    'synced'
  from generate_series(1, 1500) g;

  insert into public.inspection_items (inspection_id, section, prompt, response, sort_order, created_at)
  select i.id, 'General', 'Synthetic checklist point ' || s,
    (case when (s + abs(hashtext(i.id::text))) % 7 = 0 then 'not_ok' when s = 5 then 'na' else 'ok' end)::public.inspection_item_response,
    s, i.created_at
  from public.inspections i cross join generate_series(1, 5) s
  where i.title like '[SYNTH]%';

  -- Findings: 4 per inspection on average.
  insert into public.observations (id, client_ref, inspection_id, mine_id, raised_by, title, description, category, risk, status,
    occurred_at, created_at, updated_at, gps_latitude, gps_longitude, sync_status)
  select gen_random_uuid(), gen_random_uuid(), i.id, i.mine_id, insp,
    '[SYNTH] ' || hazards[1 + (n + abs(hashtext(i.id::text))) % 10] || ' — ' || areas[1 + n % 10],
    'Synthetic benchmark finding.',
    (array['ground_control','haul_road','machine_guarding','electrical','fire','environment'])[1 + n % 6],
    risks[1 + (n * 3 + abs(hashtext(i.id::text))) % 4],
    (case when i.created_at > now() - interval '45 days' then
        (array['open','action_required','in_progress'])[1 + n % 3]
      else (array['resolved','verified','closed','open'])[1 + n % 4] end)::public.observation_status,
    i.created_at, i.created_at, i.created_at,
    24.1190 + ((n * 37 + abs(hashtext(i.id::text))) % 100 - 50) * 0.0002,
    82.6560 + ((n * 53 + abs(hashtext(i.id::text))) % 100 - 50) * 0.0002,
    'synced'
  from public.inspections i cross join generate_series(1, 4) n
  where i.title like '[SYNTH]%';

  -- Corrective actions for high/critical findings and a share of medium ones.
  insert into public.corrective_actions (id, observation_id, inspection_id, mine_id, title, description, priority, status,
    assigned_to, assigned_by, assigned_at, due_date, submitted_at, verified_at, verified_by, closed_at, closure_notes, created_at, updated_at)
  select gen_random_uuid(), o.id, o.inspection_id, o.mine_id, 'Fix: ' || o.title, 'Synthetic benchmark action.',
    (case o.risk when 'critical' then 'critical' when 'high' then 'high' else 'medium' end)::public.corrective_action_priority,
    st.s::public.corrective_action_status,
    case when st.s = 'open' then null else wrk end,
    case when st.s = 'open' then null else mgr end,
    case when st.s = 'open' then null else o.created_at + interval '2 hours' end,
    (o.created_at + interval '7 days')::date,
    case when st.s in ('submitted','verified','closed') then o.created_at + interval '4 days' end,
    case when st.s in ('verified','closed') then o.created_at + interval '5 days' end,
    case when st.s in ('verified','closed') then mgr end,
    case when st.s in ('verified','closed') then o.created_at + interval '5 days' end,
    case when st.s in ('submitted','verified','closed') then 'Synthetic closure note.' end,
    o.created_at, o.created_at
  from public.observations o
  cross join lateral (select case
      when o.created_at > now() - interval '45 days' then (array['open','assigned','in_progress','submitted','overdue','rejected'])[1 + abs(hashtext(o.id::text)) % 6]
      else (array['verified','closed','verified','overdue'])[1 + abs(hashtext(o.id::text)) % 4] end as s) st
  where o.title like '[SYNTH]%'
    and (o.risk in ('high','critical') or abs(hashtext(o.id::text)) % 3 = 0);

  insert into public.evidence (id, client_ref, evidence_type, storage_path, file_name, mime_type, file_size_bytes, is_simulated,
    caption, captured_at, uploaded_by, mine_id, inspection_id, observation_id, created_at, updated_at, sync_status)
  select gen_random_uuid(), gen_random_uuid(), 'photo', o.mine_id || '/' || o.inspection_id || '/' || o.id || '/synthetic.jpg',
    'synthetic.jpg', 'image/jpeg', 180000, true, '[SYNTH] benchmark evidence', o.created_at, insp, o.mine_id, o.inspection_id, o.id,
    o.created_at, o.created_at, 'synced'
  from public.observations o
  where o.title like '[SYNTH]%' and abs(hashtext(o.id::text)) % 3 <> 0;

  insert into public.audit_logs (actor_id, action, entity_type, entity_id, mine_id, after, created_at)
  select case when g % 2 = 0 then mgr else wrk end,
    (array['corrective_action.assigned','corrective_action.progress','corrective_action.submitted','corrective_action.verified'])[1 + g % 4],
    'corrective_action', ca.id, ca.mine_id, jsonb_build_object('note', '[SYNTH]'), ca.created_at + (g % 4) * interval '1 day'
  from (select id, mine_id, created_at, row_number() over () rn from public.corrective_actions where description = 'Synthetic benchmark action.') ca
  cross join generate_series(1, 2) g;

  insert into public.notifications (recipient_id, title, body, priority, status, category, resource_type, resource_id, action_url, created_at)
  select mgr, '[SYNTH] Corrective action submitted', 'Synthetic benchmark notification.',
    (array['info','warning','high','critical'])[1 + g % 4]::public.notification_priority,
    (case when g % 5 = 0 then 'unread' else 'read' end)::public.notification_status,
    'governance', 'corrective_action', null, '/corrective-actions', now() - g * interval '7 hours'
  from generate_series(1, 300) g;

  insert into public.environmental_readings (mine_id, parameter, value, unit, station_name, recorded_at, source, is_breach, threshold)
  select jyt, p.name, p.base + (g % 13) * p.step, p.unit, 'Station ' || (1 + g % 4), now() - g * interval '3 hours', 'sensor',
    p.base + (g % 13) * p.step > p.limit, p.limit
  from generate_series(1, 750) g
  cross join (values ('PM10', 60.0, 4.0, 'µg/m³', 100.0), ('PM2.5', 30.0, 2.5, 'µg/m³', 60.0), ('Noise', 70.0, 1.2, 'dB(A)', 85.0), ('pH', 6.8, 0.05, 'pH', 8.5))
    as p(name, base, step, unit, "limit");
end $$;

commit;
analyze;
