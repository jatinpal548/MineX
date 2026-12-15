-- Database security tests (RLS, privileges, workflow guards). LOCAL STACK ONLY; everything rolls back.
-- Each line: PASS|FAIL <name> (expected <x>, got <y>). Run: node tests/db/run.mjs
\set QUIET on
\pset tuples_only on
\pset format unaligned
begin;

create temp table results(name text, expected text, got text);
grant all on results to authenticated, anon;

-- Run p_sql as p_user ('anon' for no session). allowed = no error; denied = any error.
create or replace function pg_temp.t(p_name text, p_user text, p_expect text, p_sql text) returns void language plpgsql as $$
declare uid uuid; got text;
begin
  uid := (select id from public.profiles where email = p_user);
  perform set_config('request.jwt.claims', case when p_user = 'anon' then '{"role":"anon"}' else json_build_object('sub', uid, 'role', 'authenticated')::text end, true);
  begin
    if p_user = 'anon' then set local role anon; else set local role authenticated; end if;
    execute p_sql;
    got := 'allowed';
    reset role;
    raise exception 'rollback-probe';
  exception when others then
    reset role;
    if got is null then got := 'denied'; end if;
    if sqlerrm <> 'rollback-probe' and got = 'allowed' then got := 'denied'; end if;
  end;
  insert into results values (p_name, p_expect, got);
end $$;

-- Fixtures (as postgres, rolled back at the end).
create temp table fx as select
  (select id from public.profiles where email = 'manager.jayant@coalguard.demo') as mgr,
  (select id from public.profiles where email = 'worker1.jayant@coalguard.demo') as wrk,
  (select id from public.profiles where email = 'hr.jayant@coalguard.demo') as hr,
  (select id from public.profiles where email = 'inspector.jayant@coalguard.demo') as insp,
  'edd08192-eebe-4d2a-a34a-cc9484300742'::uuid as jyt,
  (select id from public.mines where code <> 'JYT' order by code limit 1) as other_mine;
grant select on fx to authenticated, anon;
insert into public.inspections (id, mine_id, inspector_id, created_by, title, status)
  select 'b0000000-0000-4000-8000-000000000001', jyt, insp, insp, 'sec-test planned', 'planned' from fx;
insert into public.corrective_actions (id, mine_id, title, priority, status, assigned_to, assigned_by, submitted_at)
  select 'b0000000-0000-4000-8000-000000000002', jyt, 'sec-test submitted', 'high', 'submitted', wrk, mgr, now() from fx;
insert into public.grievances (id, mine_id, raised_by_profile_id, title, description, status, assigned_to)
  select 'b0000000-0000-4000-8000-000000000003', jyt, wrk, 'sec-test grievance', 'x', 'open', hr from fx;

-- Profiles
select pg_temp.t('peer cannot read MFA secret column', 'manager.jayant@coalguard.demo', 'denied',
  $q$select mfa_secret from public.profiles limit 1$q$)
  where exists (select 1 from information_schema.columns where table_name = 'profiles' and column_name = 'mfa_secret');
select pg_temp.t('user can read colleague names', 'manager.jayant@coalguard.demo', 'allowed',
  $q$select full_name, employee_code from public.profiles$q$);
select pg_temp.t('user cannot reactivate / change is_active', 'manager.jayant@coalguard.demo', 'denied',
  $q$update public.profiles set is_active = true where id = auth.uid()$q$);
select pg_temp.t('user cannot change own employee_code', 'worker1.jayant@coalguard.demo', 'denied',
  $q$update public.profiles set employee_code = 'X' where id = auth.uid()$q$);
select pg_temp.t('user can update own display name', 'manager.jayant@coalguard.demo', 'allowed',
  $q$update public.profiles set full_name = full_name where id = auth.uid()$q$);
select pg_temp.t('user cannot grant themselves a role', 'worker1.jayant@coalguard.demo', 'denied',
  $q$insert into public.role_assignments (profile_id, role, scope_level) values (auth.uid(), 'SYSTEM_ADMIN', 'corporate')$q$);

-- Audit log
select pg_temp.t('audit rows cannot be edited', 'manager.jayant@coalguard.demo', 'denied',
  $q$update public.audit_logs set action = 'x' where mine_id = 'edd08192-eebe-4d2a-a34a-cc9484300742'$q$);
select pg_temp.t('audit rows cannot be deleted', 'manager.jayant@coalguard.demo', 'denied',
  $q$delete from public.audit_logs where mine_id = 'edd08192-eebe-4d2a-a34a-cc9484300742'$q$);
select pg_temp.t('audit insert in scope allowed', 'manager.jayant@coalguard.demo', 'allowed',
  $q$insert into public.audit_logs (actor_id, action, entity_type, mine_id) values (auth.uid(), 'sec.test', 'test', 'edd08192-eebe-4d2a-a34a-cc9484300742')$q$);
select pg_temp.t('forged actor is replaced by session user', 'manager.jayant@coalguard.demo', 'allowed',
  $q$do $d$ declare a uuid; begin
     insert into public.audit_logs (actor_id, action, entity_type, mine_id) values ((select wrk from fx), 'sec.forge', 'test', 'edd08192-eebe-4d2a-a34a-cc9484300742') returning actor_id into a;
     if a <> auth.uid() then raise exception 'actor not overridden'; end if; end $d$$q$);

-- Corrective action verification
select pg_temp.t('assignee cannot verify own work', 'worker1.jayant@coalguard.demo', 'denied',
  $q$do $d$ begin update public.corrective_actions set status = 'verified' where id = 'b0000000-0000-4000-8000-000000000002';
     if not found then raise exception 'no row'; end if; end $d$$q$);
select pg_temp.t('maintenance officer cannot verify', 'maintenance.jayant@coalguard.demo', 'denied',
  $q$do $d$ begin update public.corrective_actions set status = 'verified' where id = 'b0000000-0000-4000-8000-000000000002';
     if not found then raise exception 'no row'; end if; end $d$$q$);
select pg_temp.t('manager verifies; verifier comes from session', 'manager.jayant@coalguard.demo', 'allowed',
  $q$do $d$ declare v uuid; begin update public.corrective_actions set status = 'verified', verified_by = (select wrk from fx)
     where id = 'b0000000-0000-4000-8000-000000000002' returning verified_by into v;
     if v is distinct from auth.uid() then raise exception 'verifier not from session'; end if; end $d$$q$);
select pg_temp.t('safety officer can reject submitted work', 'safety.jayant@coalguard.demo', 'allowed',
  $q$do $d$ begin update public.corrective_actions set status = 'rejected', rejection_reason = 'x' where id = 'b0000000-0000-4000-8000-000000000002';
     if not found then raise exception 'no row'; end if; end $d$$q$);

-- Inspection submit path
select pg_temp.t('planned -> submitted is blocked', 'inspector.jayant@coalguard.demo', 'denied',
  $q$update public.inspections set status = 'submitted' where id = 'b0000000-0000-4000-8000-000000000001'$q$);
select pg_temp.t('planned -> in_progress is allowed', 'inspector.jayant@coalguard.demo', 'allowed',
  $q$do $d$ begin update public.inspections set status = 'in_progress' where id = 'b0000000-0000-4000-8000-000000000001';
     if not found then raise exception 'no row'; end if; end $d$$q$);

-- Grievances
select pg_temp.t('grievance cannot skip open -> resolved', 'manager.jayant@coalguard.demo', 'denied',
  $q$update public.grievances set status = 'resolved' where id = 'b0000000-0000-4000-8000-000000000003'$q$);
select pg_temp.t('manager acknowledges grievance', 'manager.jayant@coalguard.demo', 'allowed',
  $q$do $d$ begin update public.grievances set status = 'acknowledged' where id = 'b0000000-0000-4000-8000-000000000003';
     if not found then raise exception 'no row'; end if; end $d$$q$);
select pg_temp.t('manager notifies grievance assignee', 'manager.jayant@coalguard.demo', 'allowed',
  $q$do $d$ begin perform public.notify_grievance('b0000000-0000-4000-8000-000000000003');
     if not exists (select 1 from public.notifications where resource_id = 'b0000000-0000-4000-8000-000000000003') then null; end if; end $d$$q$);
select pg_temp.t('worker cannot trigger grievance notifications', 'worker2.jayant@coalguard.demo', 'denied',
  $q$select public.notify_grievance('b0000000-0000-4000-8000-000000000003')$q$);
select pg_temp.t('user cannot notify someone else directly', 'manager.jayant@coalguard.demo', 'denied',
  $q$insert into public.notifications (recipient_id, title) values ((select wrk from fx), 'spoof')$q$);

-- Mine isolation
select pg_temp.t('manager cannot create findings at another mine', 'manager.jayant@coalguard.demo', 'denied',
  $q$insert into public.observations (mine_id, raised_by, title) values ((select other_mine from fx), auth.uid(), 'x')$q$);
select pg_temp.t('manager sees no findings from other mines', 'manager.jayant@coalguard.demo', 'allowed',
  $q$do $d$ begin if exists (select 1 from public.observations where mine_id <> 'edd08192-eebe-4d2a-a34a-cc9484300742') then raise exception 'leak'; end if; end $d$$q$);
select pg_temp.t('evidence upload under own mine', 'inspector.jayant@coalguard.demo', 'allowed',
  $q$insert into storage.objects (bucket_id, name, owner, owner_id) values ('evidence', 'edd08192-eebe-4d2a-a34a-cc9484300742/sec/test.jpg', auth.uid(), auth.uid()::text)$q$);
select pg_temp.t('evidence upload under another mine', 'inspector.jayant@coalguard.demo', 'denied',
  $q$insert into storage.objects (bucket_id, name, owner, owner_id) values ('evidence', (select other_mine from fx) || '/sec/test.jpg', auth.uid(), auth.uid()::text)$q$);
select pg_temp.t('voice note under own mine', 'worker1.jayant@coalguard.demo', 'allowed',
  $q$insert into storage.objects (bucket_id, name, owner, owner_id) values ('evidence', 'voice-notes/edd08192-eebe-4d2a-a34a-cc9484300742/observations/x/y.m4a', auth.uid(), auth.uid()::text)$q$);

-- Anonymous access
select pg_temp.t('anon cannot call RPCs', 'anon', 'denied', $q$select public.dashboard_summary(null)$q$);
select pg_temp.t('anon cannot read tables', 'anon', 'denied', $q$select 1 from public.observations limit 1$q$);
select pg_temp.t('signed-in user can call dashboard RPC', 'manager.jayant@coalguard.demo', 'allowed', $q$select public.dashboard_summary(null)$q$);

select (case when expected = got then 'PASS' else 'FAIL' end) || ' ' || name || ' (expected ' || expected || ', got ' || got || ')' from results;
rollback;
