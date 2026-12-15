-- Rollback for 0021_security_hardening.sql. Restores the pre-0021 privileges, policies and functions.
-- WARNING: this re-opens the vulnerabilities 0021 closed (S1–S8). Use only to recover from a broken rollout.
begin;

-- profiles: table-level privileges as granted by 0004
revoke select, update on public.profiles from authenticated;
grant select, insert, update, delete on public.profiles to authenticated;
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'mfa_secret') then
    execute $p$create policy "Users can update their own mfa settings" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid())$p$;
  end if;
end $$;

-- audit_logs
grant update, delete on public.audit_logs to authenticated;
create policy scope_update_audit_logs on public.audit_logs for update to authenticated
  using ((select public.is_system_admin()) or mine_id = any ((select public.user_mine_id_array())::uuid[]))
  with check ((select public.is_system_admin()) or mine_id = any ((select public.user_mine_id_array())::uuid[]));
drop trigger if exists audit_actor_from_session on public.audit_logs;
drop function if exists public.audit_actor_from_session();

-- workflow guards
drop trigger if exists guard_inspection_submit_path on public.inspections;
drop function if exists public.guard_inspection_submit_path();
drop trigger if exists guard_ca_verification on public.corrective_actions;
drop function if exists public.guard_ca_verification();
drop trigger if exists guard_grievance_transition on public.grievances;
drop function if exists public.guard_grievance_transition();
drop function if exists public.notify_grievance(uuid);

-- worker_only() as defined in 0014
create or replace function public.worker_only()
returns boolean language sql stable security definer set search_path = '' as $$
  select not public.field_access(array['SYSTEM_ADMIN','MINE_MANAGER','REGIONAL_GM','FIELD_INSPECTOR','SAFETY_OFFICER',
    'ENVIRONMENTAL_OFFICER','COMPLIANCE_OFFICER','HR_OFFICER','MAINTENANCE_OFFICER']);
$$;

-- storage
drop policy if exists minex_scoped_evidence_upload on storage.objects;
drop policy if exists minex_documents_upload on storage.objects;

-- function defaults (0004 behaviour)
alter default privileges in schema public grant execute on functions to anon, authenticated;
grant execute on all functions in schema public to anon;

commit;
