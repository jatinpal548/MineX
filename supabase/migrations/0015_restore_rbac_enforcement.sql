-- Restore missing baseline policies and re-enable hosted RBAC in one transaction.
begin;

create or replace function public.current_profile_id()
returns uuid
language sql
stable
as $$
  select auth.uid();
$$;

create or replace function public.is_system_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.role_assignments ra
    where ra.profile_id = auth.uid()
      and ra.valid_from <= now()
      and exists (select 1 from public.profiles p where p.id=ra.profile_id and p.is_active)
      and ra.role = 'SYSTEM_ADMIN'
      and (ra.valid_to is null or ra.valid_to > now())
  );
$$;

-- Every mine id the current user is allowed to touch, based on all of their
-- active role assignments. Mirrors packages/config/src/org.ts.
create or replace function public.user_mine_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  with active as (
    select * from public.role_assignments ra
    where ra.profile_id = auth.uid()
      and ra.valid_from <= now()
      and exists (select 1 from public.profiles p where p.id=ra.profile_id and p.is_active)
      and (ra.valid_to is null or ra.valid_to > now())
  )
  -- corporate scope OR regulator-style group access => every mine
  select m.id
  from public.mines m
  where exists (select 1 from active a where a.scope_level = 'corporate')

  union
  -- subsidiary scope => mines under that subsidiary
  select m.id
  from public.mines m
  join public.regions r on r.id = m.region_id
  join active a on a.scope_level = 'subsidiary' and a.subsidiary_id = r.subsidiary_id

  union
  -- region scope
  select m.id
  from public.mines m
  join active a on a.scope_level = 'region' and a.region_id = m.region_id

  union
  -- mine / department scope
  select m.id
  from public.mines m
  join active a on a.scope_level in ('mine', 'department') and a.mine_id = m.id;
$$;

create or replace function public.has_mine_scope(target_mine uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_system_admin()
      or exists (select 1 from public.user_mine_ids() mid where mid = target_mine);
$$;

-- ----------------------------------------------------------------------------
-- 2. Enable RLS + blanket SYSTEM_ADMIN policy on every public table
-- ----------------------------------------------------------------------------
do $$
declare
  t text;
  all_tables text[] := array[
    'subsidiaries','regions','mines','departments',
    'profiles','role_assignments',
    'inspection_templates','inspection_checklist_items','inspections','inspection_items',
    'observations','incidents','corrective_actions','evidence',
    'compliance_requirements','compliance_records','compliance_documents',
    'environmental_readings','equipment','contractors','maintenance_records',
    'workers','contractor_workers','attendance','grievances',
    'notifications','audit_logs','ai_analyses'
  ];
begin
  foreach t in array all_tables loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists admin_all_%1$s on public.%1$s', t);
    execute format(
      'create policy admin_all_%1$s on public.%1$s
       for all to authenticated
       using (public.is_system_admin())
       with check (public.is_system_admin())', t
    );
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 3. Org hierarchy - readable by any signed-in user, writable by admin only
-- ----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['subsidiaries','regions','mines','departments'] loop
    execute format('drop policy if exists read_org_%1$s on public.%1$s', t);
    execute format(
      'create policy read_org_%1$s on public.%1$s
       for select to authenticated using (true)', t
    );
  end loop;
end;
$$;

-- ----------------------------------------------------------------------------
-- 4. Identity
-- ----------------------------------------------------------------------------
-- profiles: read your own + anyone in your mine scope; update only your own.
drop policy if exists profiles_read_self on public.profiles;
create policy profiles_read_self on public.profiles
  for select to authenticated
  using (id = auth.uid());

drop policy if exists profiles_read_in_scope on public.profiles;
create policy profiles_read_in_scope on public.profiles
  for select to authenticated
  using (
    exists (
      select 1 from public.role_assignments ra
      where ra.profile_id = public.profiles.id
        and ra.mine_id is not null
        and public.has_mine_scope(ra.mine_id)
    )
  );

drop policy if exists profiles_update_self on public.profiles;
create policy profiles_update_self on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- role_assignments: a user can see their own; admin manages the rest
-- (covered by the blanket admin policy).
drop policy if exists role_assignments_read_self on public.role_assignments;
create policy role_assignments_read_self on public.role_assignments
  for select to authenticated
  using (profile_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 5. Mine-scoped operational tables - SELECT / INSERT / UPDATE within scope
-- ----------------------------------------------------------------------------
do $$
declare
  t text;
  scoped_tables text[] := array[
    'inspections','inspection_items','observations','incidents',
    'corrective_actions','evidence',
    'compliance_records','compliance_documents',
    'environmental_readings','equipment','contractors','maintenance_records',
    'workers','contractor_workers','attendance','grievances','audit_logs'
  ];
begin
  foreach t in array scoped_tables loop
    -- inspection_items has no mine_id of its own; handled separately below
    continue when t = 'inspection_items';

    execute format('drop policy if exists scope_select_%1$s on public.%1$s', t);
    execute format(
      'create policy scope_select_%1$s on public.%1$s
       for select to authenticated using (public.has_mine_scope(mine_id))', t
    );
    execute format('drop policy if exists scope_insert_%1$s on public.%1$s', t);
    execute format(
      'create policy scope_insert_%1$s on public.%1$s
       for insert to authenticated with check (public.has_mine_scope(mine_id))', t
    );
    execute format('drop policy if exists scope_update_%1$s on public.%1$s', t);
    execute format(
      'create policy scope_update_%1$s on public.%1$s
       for update to authenticated
       using (public.has_mine_scope(mine_id))
       with check (public.has_mine_scope(mine_id))', t
    );
  end loop;
end;
$$;

-- inspection_items follow their parent inspection's mine.
drop policy if exists scope_select_inspection_items on public.inspection_items;
create policy scope_select_inspection_items on public.inspection_items
  for select to authenticated
  using (
    exists (
      select 1 from public.inspections i
      where i.id = inspection_id and public.has_mine_scope(i.mine_id)
    )
  );
drop policy if exists scope_write_inspection_items on public.inspection_items;
create policy scope_write_inspection_items on public.inspection_items
  for all to authenticated
  using (
    exists (
      select 1 from public.inspections i
      where i.id = inspection_id and public.has_mine_scope(i.mine_id)
    )
  )
  with check (
    exists (
      select 1 from public.inspections i
      where i.id = inspection_id and public.has_mine_scope(i.mine_id)
    )
  );

-- ----------------------------------------------------------------------------
-- 6. Reference data that everyone signed in may read
-- ----------------------------------------------------------------------------
drop policy if exists read_inspection_templates on public.inspection_templates;
create policy read_inspection_templates on public.inspection_templates
  for select to authenticated using (true);
drop policy if exists read_inspection_checklist_items on public.inspection_checklist_items;
create policy read_inspection_checklist_items on public.inspection_checklist_items
  for select to authenticated using (true);
drop policy if exists read_compliance_requirements on public.compliance_requirements;
create policy read_compliance_requirements on public.compliance_requirements
  for select to authenticated using (true);

-- ----------------------------------------------------------------------------
-- 7. Notifications - only the recipient
-- ----------------------------------------------------------------------------
drop policy if exists notifications_own on public.notifications;
create policy notifications_own on public.notifications
  for select to authenticated using (recipient_id = auth.uid());
drop policy if exists notifications_update_own on public.notifications;
create policy notifications_update_own on public.notifications
  for update to authenticated
  using (recipient_id = auth.uid())
  with check (recipient_id = auth.uid());

-- ----------------------------------------------------------------------------
-- 8. AI analyses - readable by the requester or anyone with scope on the
--    linked entity's mine is deferred to Phase 1; for now: requester + admin.
-- ----------------------------------------------------------------------------
drop policy if exists ai_analyses_read_own on public.ai_analyses;
create policy ai_analyses_read_own on public.ai_analyses
  for select to authenticated using (requested_by = auth.uid());
drop policy if exists ai_analyses_insert_own on public.ai_analyses;
create policy ai_analyses_insert_own on public.ai_analyses
  for insert to authenticated with check (requested_by = auth.uid());


-- Keep legacy permissive policies from widening critical scopes.
drop policy if exists minex_role_read_gate on public.role_assignments;
create policy minex_role_read_gate on public.role_assignments as restrictive for select to authenticated
  using (profile_id=auth.uid() or public.is_system_admin());
drop policy if exists minex_notification_recipient on public.notifications;
create policy minex_notification_recipient on public.notifications as restrictive for all to authenticated
  using (recipient_id=auth.uid() or public.is_system_admin())
  with check (recipient_id=auth.uid() or public.is_system_admin());

do $$
declare t text; c text;
begin
  foreach t in array array['subsidiaries','regions','mines','departments','role_assignments',
    'inspection_templates','inspection_checklist_items','compliance_requirements'] loop
    foreach c in array array['insert','update','delete'] loop
      execute format('drop policy if exists minex_admin_%s on public.%I',c,t);
      execute format('create policy minex_admin_%s on public.%I as restrictive for %s to authenticated %s',
        c,t,c,case c when 'insert' then 'with check (public.is_system_admin())'
          when 'update' then 'using (public.is_system_admin()) with check (public.is_system_admin())'
          else 'using (public.is_system_admin())' end);
    end loop;
  end loop;
  foreach t in array array['inspections','observations','incidents','corrective_actions','evidence',
    'compliance_records','compliance_documents','environmental_readings','equipment','contractors',
    'maintenance_records','workers','contractor_workers','attendance','grievances','audit_logs'] loop
    execute format('drop policy if exists minex_mine_gate on public.%I', t);
    execute format('create policy minex_mine_gate on public.%I as restrictive for all to authenticated using (public.has_mine_scope(mine_id)) with check (public.has_mine_scope(mine_id))', t);
  end loop;
  foreach t in array array['work_dispatch_availability','corrective_action_offers','dispatch_rules','dispatch_roster',
    'dispatch_rounds','dispatch_recipients','dispatch_devices','dispatch_push_jobs','dispatch_skills'] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end;
$$;
revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

commit;
