-- Write-path (WITH CHECK) probes for the RLS rewrite. Every probe runs in a savepoint and is rolled
-- back; output is one line per probe: name | allowed/denied. Run before and after a policy change and
-- diff. LOCAL DATABASES ONLY.
\set QUIET on
\pset tuples_only on
\pset format unaligned
create or replace function pg_temp.probe(p_name text, p_user text, p_sql text) returns text language plpgsql as $$
declare uid uuid := (select id from public.profiles where email = p_user);
begin
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  begin
    set local role authenticated;
    execute p_sql;
    reset role;
    raise exception 'probe-rollback-allowed';
  exception
    when others then
      reset role;
      if sqlerrm = 'probe-rollback-allowed' then return p_name || ' | allowed'; end if;
      return p_name || ' | denied (' || sqlstate || ')';
  end;
end $$;

begin;
select pg_temp.probe('worker inserts quick observation (own, no inspection)', 'worker1.jayant@coalguard.demo',
  $q$insert into public.observations (mine_id, raised_by, title, risk) values ('edd08192-eebe-4d2a-a34a-cc9484300742', auth.uid(), 'probe', 'low')$q$);
select pg_temp.probe('worker inserts observation linked to an inspection', 'worker1.jayant@coalguard.demo',
  $q$insert into public.observations (mine_id, raised_by, title, risk, inspection_id) values ('edd08192-eebe-4d2a-a34a-cc9484300742', auth.uid(), 'probe', 'low', (select id from public.inspections limit 1))$q$);
select pg_temp.probe('worker inserts observation for another mine', 'worker1.jayant@coalguard.demo',
  $q$insert into public.observations (mine_id, raised_by, title, risk) values ((select id from public.mines where code <> 'JYT' limit 1), auth.uid(), 'probe', 'low')$q$);
select pg_temp.probe('inspector inserts inspection at own mine', 'inspector.jayant@coalguard.demo',
  $q$insert into public.inspections (mine_id, inspector_id, created_by, title, status) values ('edd08192-eebe-4d2a-a34a-cc9484300742', auth.uid(), auth.uid(), 'probe', 'in_progress')$q$);
select pg_temp.probe('inspector inserts inspection at other mine', 'inspector.jayant@coalguard.demo',
  $q$insert into public.inspections (mine_id, inspector_id, created_by, title, status) values ((select id from public.mines where code <> 'JYT' limit 1), auth.uid(), auth.uid(), 'probe', 'in_progress')$q$);
select pg_temp.probe('manager updates corrective action at own mine', 'manager.jayant@coalguard.demo',
  $q$update public.corrective_actions set description = description where id = (select id from public.corrective_actions where mine_id = 'edd08192-eebe-4d2a-a34a-cc9484300742' limit 1)$q$);
select pg_temp.probe('manager moves corrective action to another mine', 'manager.jayant@coalguard.demo',
  $q$do $d$ begin if (with u as (update public.corrective_actions set mine_id = (select id from public.mines where code <> 'JYT' limit 1) where id = (select id from public.corrective_actions where mine_id = 'edd08192-eebe-4d2a-a34a-cc9484300742' limit 1) returning 1) select count(*) from u) = 0 then raise exception 'no rows'; end if; end $d$$q$);
select pg_temp.probe('worker updates a task not assigned to them', 'worker2.jayant@coalguard.demo',
  $q$do $d$ begin if (with u as (update public.corrective_actions set closure_notes = 'x' where assigned_to is distinct from auth.uid() and mine_id = 'edd08192-eebe-4d2a-a34a-cc9484300742' returning 1) select count(*) from u) = 0 then raise exception 'no rows'; end if; end $d$$q$);
select pg_temp.probe('worker inserts evidence on own observation', 'worker1.jayant@coalguard.demo',
  $q$with o as (insert into public.observations (mine_id, raised_by, title, risk) values ('edd08192-eebe-4d2a-a34a-cc9484300742', auth.uid(), 'probe', 'low') returning id)
     insert into public.evidence (evidence_type, storage_path, uploaded_by, mine_id, observation_id) select 'photo', 'x/y.jpg', auth.uid(), 'edd08192-eebe-4d2a-a34a-cc9484300742', id from o$q$);
select pg_temp.probe('worker inserts evidence on someone else''s finding', 'worker1.jayant@coalguard.demo',
  $q$insert into public.evidence (evidence_type, storage_path, uploaded_by, mine_id, observation_id) values ('photo', 'x/y.jpg', auth.uid(), 'edd08192-eebe-4d2a-a34a-cc9484300742', (select id from public.observations where raised_by <> auth.uid() limit 1))$q$);
select pg_temp.probe('hr inserts attendance at own mine', 'hr.jayant@coalguard.demo',
  $q$insert into public.attendance (mine_id, worker_id, work_date, status) values ('edd08192-eebe-4d2a-a34a-cc9484300742', (select id from public.workers where mine_id = 'edd08192-eebe-4d2a-a34a-cc9484300742' limit 1), current_date + 400, 'present')$q$);
select pg_temp.probe('worker inserts attendance', 'worker1.jayant@coalguard.demo',
  $q$insert into public.attendance (mine_id, worker_id, work_date, status) values ('edd08192-eebe-4d2a-a34a-cc9484300742', (select id from public.workers limit 1), current_date + 401, 'present')$q$);
select pg_temp.probe('worker raises grievance (own, open, unassigned)', 'worker1.jayant@coalguard.demo',
  $q$insert into public.grievances (mine_id, raised_by_profile_id, title, description) values ('edd08192-eebe-4d2a-a34a-cc9484300742', auth.uid(), 'probe', 'probe')$q$);
select pg_temp.probe('manager writes audit log for own mine', 'manager.jayant@coalguard.demo',
  $q$insert into public.audit_logs (actor_id, action, entity_type, mine_id) values (auth.uid(), 'probe', 'probe', 'edd08192-eebe-4d2a-a34a-cc9484300742')$q$);
select pg_temp.probe('inspector writes inspection item on own-mine inspection', 'inspector.jayant@coalguard.demo',
  $q$insert into public.inspection_items (inspection_id, prompt, sort_order) values ((select id from public.inspections where mine_id = 'edd08192-eebe-4d2a-a34a-cc9484300742' limit 1), 'probe', 999)$q$);
select pg_temp.probe('contractor reads-only: inserts compliance record', 'contractor.jayant@coalguard.demo',
  $q$insert into public.compliance_records (requirement_id, mine_id, status, period_start) values ((select id from public.compliance_requirements limit 1), 'edd08192-eebe-4d2a-a34a-cc9484300742', 'pending_review', current_date + 500)$q$);
rollback;
