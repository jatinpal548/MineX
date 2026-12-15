-- 0020: Row-level-security performance + missing indexes + one-round-trip dashboard summary.
--
-- Root cause (measured, see docs/rebuild/02-legacy-benchmarks.md): every public policy called
-- SECURITY DEFINER helpers (has_mine_scope(mine_id), worker_only(), is_system_admin()) per ROW.
-- Definer functions with SET search_path cannot be inlined, so Postgres re-ran the role/scope
-- lookups for each scanned row: counting 4,803 visible findings took 11.3 s and list pages hit the
-- 8 s statement timeout.
--
-- Fix: the same predicates, rewritten so the per-user values are computed ONCE per statement
-- (an InitPlan) and compared per row:
--     has_mine_scope(x)  ->  ((SELECT is_system_admin()) OR x = ANY ((SELECT user_mine_id_array())))
--     worker_only()      ->  (SELECT worker_only())
--     is_system_admin()  ->  (SELECT is_system_admin())
--     auth.uid()         ->  (SELECT auth.uid())
-- These are logically identical: every helper depends only on auth.uid() and now(), which are
-- constant within a statement. Policy names, commands, roles and permissive/restrictive modes are
-- unchanged (ALTER POLICY edits only the expressions). Verified by comparing the rows visible to each
-- demo role before and after (apps/command/bench/rls-equivalence.sql).
--
-- Rollback: supabase/rollback/0020_rls_performance.down.sql (restores the original expressions).

begin;

-- 1. Helper: the caller's mine ids as an array (evaluated once per statement when wrapped in SELECT).
create or replace function public.user_mine_id_array()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(m), '{}'::uuid[]) from public.user_mine_ids() m;
$$;
revoke all on function public.user_mine_id_array() from public, anon;
grant execute on function public.user_mine_id_array() to authenticated, service_role;

-- 2. Keep the original expressions so the change is reversible.
create table if not exists public._policy_backup_0020 (
  schemaname text, tablename text, policyname text, qual text, with_check text,
  primary key (schemaname, tablename, policyname)
);
revoke all on public._policy_backup_0020 from public, anon, authenticated;
insert into public._policy_backup_0020
select schemaname, tablename, policyname, qual, with_check
from pg_policies where schemaname = 'public'
on conflict do nothing;

-- 3. Rewrite expressions in place.
do $$
declare
  p record;
  q text;
  c text;
  stmt text;
begin
  for p in
    select pol.polname, cls.relname, pol.polcmd,
           pg_get_expr(pol.polqual, pol.polrelid) as qual,
           pg_get_expr(pol.polwithcheck, pol.polrelid) as wcheck
    from pg_policy pol
    join pg_class cls on cls.oid = pol.polrelid
    join pg_namespace ns on ns.oid = cls.relnamespace
    where ns.nspname = 'public'
  loop
    q := p.qual;
    c := p.wcheck;
    -- order matters: wrap the zero-arg helpers first, then expand has_mine_scope(col).
    q := regexp_replace(q, '(?<![.\w])worker_only\(\)', '(SELECT public.worker_only())', 'g');
    c := regexp_replace(c, '(?<![.\w])worker_only\(\)', '(SELECT public.worker_only())', 'g');
    q := regexp_replace(q, '(?<![.\w])is_system_admin\(\)', '(SELECT public.is_system_admin())', 'g');
    c := regexp_replace(c, '(?<![.\w])is_system_admin\(\)', '(SELECT public.is_system_admin())', 'g');
    q := regexp_replace(q, '(?<![.\w])has_mine_scope\(((?:\w+\.)?\w+)\)',
                       '((SELECT public.is_system_admin()) OR \1 = ANY ((SELECT public.user_mine_id_array())::uuid[]))', 'g');
    c := regexp_replace(c, '(?<![.\w])has_mine_scope\(((?:\w+\.)?\w+)\)',
                       '((SELECT public.is_system_admin()) OR \1 = ANY ((SELECT public.user_mine_id_array())::uuid[]))', 'g');
    q := regexp_replace(q, '(?<!SELECT )auth\.uid\(\)', '(SELECT auth.uid())', 'g');
    c := regexp_replace(c, '(?<!SELECT )auth\.uid\(\)', '(SELECT auth.uid())', 'g');

    if q is distinct from p.qual or c is distinct from p.wcheck then
      stmt := format('alter policy %I on public.%I', p.polname, p.relname);
      -- INSERT policies have no USING clause; only emit what exists.
      if q is not null then stmt := stmt || format(' using (%s)', q); end if;
      if c is not null then stmt := stmt || format(' with check (%s)', c); end if;
      execute stmt;
    end if;
  end loop;
end $$;

-- Guard: no public policy may still call the per-row form.
do $$
declare n int;
begin
  select count(*) into n from pg_policies
  where schemaname = 'public'
    and (coalesce(qual, '') ~ '(?<![.\w])has_mine_scope\(' or coalesce(with_check, '') ~ '(?<![.\w])has_mine_scope\(');
  if n > 0 then
    raise exception '0020: % policies still call has_mine_scope() per row', n;
  end if;
end $$;

-- 4. Indexes for columns the policies, list screens and triggers filter or join on.
create index if not exists idx_observations_raised_by on public.observations (raised_by);
create index if not exists idx_observations_inspection_item on public.observations (inspection_item_id);
create index if not exists idx_observations_mine_created on public.observations (mine_id, created_at desc);
create index if not exists idx_ca_inspection on public.corrective_actions (inspection_id);
create index if not exists idx_ca_mine_status on public.corrective_actions (mine_id, status);
create index if not exists idx_ca_mine_updated on public.corrective_actions (mine_id, updated_at desc);
create index if not exists idx_inspections_created_by on public.inspections (created_by);
create index if not exists idx_inspections_template on public.inspections (template_id);
create index if not exists idx_inspections_mine_created on public.inspections (mine_id, created_at desc);
create index if not exists idx_inspection_items_checklist on public.inspection_items (checklist_item_id);
create index if not exists idx_evidence_storage_path on public.evidence (storage_path);
create index if not exists idx_evidence_uploaded_by on public.evidence (uploaded_by);
create index if not exists idx_incidents_reported_by on public.incidents (reported_by);
create index if not exists idx_incidents_urgent_open on public.incidents (mine_id, reported_at desc) where urgent and urgent_acknowledged_at is null;
create index if not exists idx_grievances_raised_by on public.grievances (raised_by_profile_id);
create index if not exists idx_grievances_assigned_to on public.grievances (assigned_to);
create index if not exists idx_attendance_profile_mine_date on public.attendance (profile_id, mine_id, work_date);
create index if not exists idx_notifications_recipient_status_created on public.notifications (recipient_id, status, created_at desc);
create index if not exists idx_ai_analyses_requested_by on public.ai_analyses (requested_by);
create index if not exists idx_audit_logs_mine_created on public.audit_logs (mine_id, created_at desc);
create index if not exists idx_env_readings_mine_recorded on public.environmental_readings (mine_id, recorded_at desc);
create index if not exists idx_compliance_documents_requirement on public.compliance_documents (requirement_id);
create index if not exists idx_dispatch_recipients_worker on public.dispatch_recipients (worker_id);
create index if not exists idx_work_proof_worker on public.work_proof_attempts (worker_id);

-- 5. Dashboard summary in one round trip. SECURITY INVOKER: every count is RLS-filtered for the caller.
create or replace function public.dashboard_summary(p_mine uuid default null)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with
  today as (select (now() at time zone 'Asia/Kolkata')::date as d),
  obs as (
    select o.id, o.title, o.risk, o.status, o.created_at, o.mine_id
    from public.observations o
    where (p_mine is null or o.mine_id = p_mine)
  ),
  ca as (
    select c.id, c.title, c.status, c.priority, c.due_date, c.submitted_at, c.verified_at, c.closed_at,
           c.assigned_to, c.updated_at, c.mine_id, c.observation_id
    from public.corrective_actions c
    where (p_mine is null or c.mine_id = p_mine)
  ),
  insp as (
    select i.status, i.submitted_at, i.created_at
    from public.inspections i
    where (p_mine is null or i.mine_id = p_mine)
  ),
  weeks as (
    select generate_series(date_trunc('week', now()) - interval '11 weeks', date_trunc('week', now()), interval '1 week') as wk
  )
  select jsonb_build_object(
    'generated_at', now(),
    'findings', (select jsonb_build_object(
        'open', count(*) filter (where status in ('open','action_required','in_progress')),
        'open_critical', count(*) filter (where status in ('open','action_required','in_progress') and risk = 'critical'),
        'open_high', count(*) filter (where status in ('open','action_required','in_progress') and risk = 'high'),
        'open_medium', count(*) filter (where status in ('open','action_required','in_progress') and risk = 'medium'),
        'open_low', count(*) filter (where status in ('open','action_required','in_progress') and risk = 'low'),
        'raised_7d', count(*) filter (where created_at >= now() - interval '7 days'),
        'total', count(*)) from obs),
    'actions', (select jsonb_build_object(
        'pending', count(*) filter (where status in ('open','assigned','in_progress','submitted','overdue','rejected')),
        'unassigned', count(*) filter (where status = 'open' and assigned_to is null),
        'in_progress', count(*) filter (where status in ('assigned','in_progress','rejected')),
        'awaiting_verification', count(*) filter (where status = 'submitted'),
        'overdue', count(*) filter (where status in ('open','assigned','in_progress','submitted','overdue','rejected')
                                     and due_date < (select d from today)),
        'due_7d', count(*) filter (where status in ('open','assigned','in_progress','overdue','rejected')
                                     and due_date >= (select d from today) and due_date <= (select d from today) + 7),
        'verified_30d', count(*) filter (where status in ('verified','closed') and coalesce(verified_at, closed_at) >= now() - interval '30 days'),
        'by_status', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from ca group by status) s)
      ) from ca),
    'inspections', (select jsonb_build_object(
        'submitted_7d', count(*) filter (where submitted_at >= now() - interval '7 days'),
        'in_progress', count(*) filter (where status = 'in_progress'),
        'total', count(*)) from insp),
    'urgent_unacknowledged', (select count(*) from public.incidents x
        where x.urgent and x.urgent_acknowledged_at is null and (p_mine is null or x.mine_id = p_mine)),
    'compliance', (select jsonb_build_object(
        'total', count(*),
        'compliant', count(*) filter (where status = 'compliant'),
        'at_risk', count(*) filter (where status = 'at_risk'),
        'non_compliant', count(*) filter (where status = 'non_compliant'),
        'pending_review', count(*) filter (where status = 'pending_review'),
        'due_30d', count(*) filter (where status <> 'compliant' and due_date between (select d from today) and (select d from today) + 30),
        'overdue', count(*) filter (where status <> 'compliant' and due_date < (select d from today)))
      from public.compliance_records r where (p_mine is null or r.mine_id = p_mine)),
    'equipment', (select jsonb_build_object(
        'total', count(*),
        'operational', count(*) filter (where status = 'operational'),
        'down', count(*) filter (where status in ('breakdown','maintenance')))
      from public.equipment e where (p_mine is null or e.mine_id = p_mine)),
    'env_breaches_7d', (select count(*) from public.environmental_readings er
        where er.is_breach and er.recorded_at >= now() - interval '7 days' and (p_mine is null or er.mine_id = p_mine)),
    -- One grouped pass per table (not 2 correlated subqueries per week).
    'trend', (select coalesce(jsonb_agg(jsonb_build_object(
        'week', to_char(w.wk, 'YYYY-MM-DD'),
        'raised', coalesce(r.n, 0),
        'closed', coalesce(c.n, 0)
      ) order by w.wk), '[]')
      from weeks w
      left join (select date_trunc('week', created_at) wk, count(*) n from obs
                 where created_at >= date_trunc('week', now()) - interval '11 weeks' group by 1) r on r.wk = w.wk
      left join (select date_trunc('week', coalesce(verified_at, closed_at)) wk, count(*) n from ca
                 where coalesce(verified_at, closed_at) >= date_trunc('week', now()) - interval '11 weeks' group by 1) c on c.wk = w.wk),
    'attention', jsonb_build_object(
      'awaiting_verification', (select coalesce(jsonb_agg(x), '[]') from (
          select id, title, priority, submitted_at, due_date from ca where status = 'submitted'
          order by submitted_at asc nulls last limit 6) x),
      'overdue', (select coalesce(jsonb_agg(x), '[]') from (
          select id, title, priority, status, due_date from ca
          where status in ('open','assigned','in_progress','overdue','rejected') and due_date < (select d from today)
          order by due_date asc, case priority when 'critical' then 0 when 'high' then 1 when 'medium' then 2 else 3 end limit 6) x),
      'unassigned_critical', (select coalesce(jsonb_agg(x), '[]') from (
          select o.id, o.title, o.risk, o.created_at,
                 (select c.id from public.corrective_actions c where c.observation_id = o.id order by c.updated_at desc limit 1) as action_id
          from obs o
          where o.status in ('open','action_required','in_progress') and o.risk in ('critical','high')
            -- indexed table, not the CTE: a CTE has no index and made this O(findings x actions)
            and not exists (select 1 from public.corrective_actions c where c.observation_id = o.id and c.assigned_to is not null)
          order by case o.risk when 'critical' then 0 else 1 end, o.created_at desc limit 6) x),
      'urgent', (select coalesce(jsonb_agg(x), '[]') from (
          select i.id, i.title, i.reported_at from public.incidents i
          where i.urgent and i.urgent_acknowledged_at is null and (p_mine is null or i.mine_id = p_mine)
          order by i.reported_at desc limit 5) x)
    )
  );
$$;
revoke all on function public.dashboard_summary(uuid) from public, anon;
grant execute on function public.dashboard_summary(uuid) to authenticated;

commit;
