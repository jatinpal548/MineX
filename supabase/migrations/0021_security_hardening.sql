-- 0021: Security hardening (findings S1–S8 in docs/rebuild/01b-audit-database-and-mobile.md).
-- Every change is additive or a privilege/policy/trigger change; no data is modified or deleted.
-- Safe whether or not 0008 (legacy custom-MFA columns) was applied: the live project never applied it.
-- Rollback: supabase/rollback/0021_security_hardening.down.sql
begin;

------------------------------------------------------------------------------------------------
-- S1 + S2. profiles: column-level privileges.
--   * Nobody using the API can read legacy MFA secrets (mfa_secret, mfa_backup_codes).
--   * Users may edit only their display fields. is_active, email, employee_code and MFA columns
--     can no longer be changed through the API (deactivated users cannot reactivate themselves).
--   Administration of those fields goes through the service role / SQL, as for role assignments.
------------------------------------------------------------------------------------------------
revoke select, insert, update, delete, truncate, references, trigger on public.profiles from anon, authenticated;
grant select (id, full_name, email, phone, employee_code, avatar_url, is_active, created_at, updated_at)
  on public.profiles to authenticated;
grant update (full_name, phone, avatar_url) on public.profiles to authenticated;
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'mfa_enabled') then
    -- Expose only the boolean, never the secret material.
    execute 'grant select (mfa_enabled) on public.profiles to authenticated';
  end if;
end $$;
-- The 0008 policy was granted TO PUBLIC and only existed to let the legacy MFA routes write secrets.
drop policy if exists "Users can update their own mfa settings" on public.profiles;

------------------------------------------------------------------------------------------------
-- S3. audit_logs: append-only for application users; the actor is always the session user.
------------------------------------------------------------------------------------------------
drop policy if exists scope_update_audit_logs on public.audit_logs;
revoke update, delete, truncate on public.audit_logs from anon, authenticated;

create or replace function public.audit_actor_from_session()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Definer RPCs (running as their owner) keep the actor they set; API users cannot choose one.
  if current_user = 'authenticated' then
    new.actor_id := auth.uid();
  end if;
  return new;
end $$;
drop trigger if exists audit_actor_from_session on public.audit_logs;
create trigger audit_actor_from_session before insert on public.audit_logs
  for each row execute function public.audit_actor_from_session();

------------------------------------------------------------------------------------------------
-- S7a. Inspections: "submitted" can only be reached from "in_progress", so the 0019 submission
-- validation (which fires on in_progress -> submitted) can no longer be skipped.
------------------------------------------------------------------------------------------------
create or replace function public.guard_inspection_submit_path()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' and new.status = 'submitted' and old.status <> 'submitted' and old.status <> 'in_progress' then
    raise exception 'inspection_must_be_in_progress' using errcode = 'P0001',
      hint = 'An inspection can only be submitted from in_progress.';
  end if;
  return new;
end $$;
drop trigger if exists guard_inspection_submit_path on public.inspections;
create trigger guard_inspection_submit_path before update of status on public.inspections
  for each row execute function public.guard_inspection_submit_path();

------------------------------------------------------------------------------------------------
-- S7b. Corrective actions: verification/closure and rejection require a role with
-- corrective_action:verify in the action's mine scope (same role set as can_manage_dispatch), and
-- the verifier is recorded from the session, not from the request.
------------------------------------------------------------------------------------------------
create or replace function public.guard_ca_verification()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  if new.status is distinct from old.status and new.status in ('verified', 'closed', 'rejected')
     and not public.can_manage_dispatch(new.mine_id) then
    raise exception 'verify_forbidden' using errcode = '42501',
      hint = 'Only a safety, environmental or compliance officer, mine manager or regional GM for this mine can verify, close or reject.';
  end if;
  if new.status in ('verified', 'closed') and new.status is distinct from old.status then
    new.verified_by := auth.uid();
    new.verified_at := coalesce(new.verified_at, now());
  elsif new.verified_by is distinct from old.verified_by then
    new.verified_by := old.verified_by;
  end if;
  return new;
end $$;
drop trigger if exists guard_ca_verification on public.corrective_actions;
create trigger guard_ca_verification before update on public.corrective_actions
  for each row execute function public.guard_ca_verification();

------------------------------------------------------------------------------------------------
-- Grievances: status machine enforced in the database (legacy enforced it only in the web app).
--   open -> acknowledged -> (investigating) -> resolved -> closed
------------------------------------------------------------------------------------------------
create or replace function public.guard_grievance_transition()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if current_user = 'authenticated' and new.status is distinct from old.status and not (
       (old.status = 'open' and new.status = 'acknowledged')
    or (old.status = 'acknowledged' and new.status in ('investigating', 'resolved'))
    or (old.status = 'investigating' and new.status = 'resolved')
    or (old.status = 'resolved' and new.status = 'closed')
  ) then
    raise exception 'invalid_transition' using errcode = 'P0001',
      hint = format('A grievance cannot move from %s to %s.', old.status, new.status);
  end if;
  return new;
end $$;
drop trigger if exists guard_grievance_transition on public.grievances;
create trigger guard_grievance_transition before update of status on public.grievances
  for each row execute function public.guard_grievance_transition();

-- Notify a grievance's assignee. RLS correctly blocks users from inserting notifications for other
-- people, which silently broke legacy grievance notifications. This definer RPC sends exactly one
-- kind of message, only to the grievance's own assignee, only for someone allowed to manage it.
create or replace function public.notify_grievance(p_grievance uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  g record;
begin
  select id, mine_id, title, status, assigned_to into g from public.grievances where id = p_grievance;
  if g.id is null or g.assigned_to is null or g.assigned_to = auth.uid() then
    return;
  end if;
  if not (public.is_system_admin() or public.field_access(array['MINE_MANAGER', 'HR_OFFICER'], g.mine_id)) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.notifications (recipient_id, title, body, priority, category, resource_type, resource_id, action_url)
  values (g.assigned_to, 'Grievance ' || g.status::text, format('"%s" was marked %s.', left(g.title, 160), g.status),
          case when g.status in ('resolved', 'closed') then 'info' else 'warning' end::public.notification_priority,
          'grievance', 'grievance', g.id, '/grievances/' || g.id);
end $$;
revoke all on function public.notify_grievance(uuid) from public, anon;
grant execute on function public.notify_grievance(uuid) to authenticated;

------------------------------------------------------------------------------------------------
-- S5. Oversight roles (internal auditor, subsidiary/corporate HQ, regulator) hold read permissions
-- (OVERSIGHT_READ) but worker_only() treated them as field workers and hid inspections and
-- compliance from them. Mine scope still applies through the scope policies.
------------------------------------------------------------------------------------------------
create or replace function public.worker_only()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not public.field_access(array['SYSTEM_ADMIN','MINE_MANAGER','REGIONAL_GM','FIELD_INSPECTOR','SAFETY_OFFICER',
    'ENVIRONMENTAL_OFFICER','COMPLIANCE_OFFICER','HR_OFFICER','MAINTENANCE_OFFICER',
    'INTERNAL_AUDITOR','SUBSIDIARY_HQ','CORPORATE_HQ','REGULATOR']);
$$;

------------------------------------------------------------------------------------------------
-- S6. Storage: uploads to "evidence" must be under a mine in the uploader's scope
-- ({mine}/... or voice-notes/{mine}/...), matching every path MineX Field and the web app write.
-- "documents" uploads are limited to non-field roles.
------------------------------------------------------------------------------------------------
drop policy if exists minex_scoped_evidence_upload on storage.objects;
create policy minex_scoped_evidence_upload on storage.objects as restrictive for insert to authenticated
with check (
  bucket_id <> 'evidence'
  or (select public.is_system_admin())
  or (
    (case when split_part(name, '/', 1) = 'voice-notes' then split_part(name, '/', 2) else split_part(name, '/', 1) end)
      ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    and (case when split_part(name, '/', 1) = 'voice-notes' then split_part(name, '/', 2) else split_part(name, '/', 1) end)::uuid
      = any ((select public.user_mine_id_array())::uuid[])
  )
);
drop policy if exists minex_documents_upload on storage.objects;
create policy minex_documents_upload on storage.objects as restrictive for insert to authenticated
with check (bucket_id <> 'documents' or not (select public.worker_only()));

------------------------------------------------------------------------------------------------
-- S8. Anonymous callers can execute no function in public (now or in future migrations).
------------------------------------------------------------------------------------------------
-- authenticated's current EXECUTE set is preserved exactly: record it, remove PUBLIC/anon, re-grant.
do $$
declare
  fns oid[];
  f oid;
begin
  select coalesce(array_agg(p.oid), '{}') into fns
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute');
  execute 'revoke execute on all functions in schema public from public, anon';
  foreach f in array fns loop
    execute format('grant execute on function %s to authenticated', f::regprocedure);
  end loop;
end $$;
alter default privileges in schema public revoke execute on functions from public, anon;
alter default privileges in schema public grant execute on functions to authenticated, service_role;
grant execute on all functions in schema public to service_role;

commit;
