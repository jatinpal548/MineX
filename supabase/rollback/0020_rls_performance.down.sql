-- Rollback for 0020_rls_performance.sql: restores every public policy expression to the exact text
-- saved by 0020 in public._policy_backup_0020, then drops the objects 0020 added.
-- Indexes are dropped too; they are harmless to keep, remove the DROP INDEX block to keep them.
begin;

do $$
declare
  b record;
  stmt text;
begin
  if to_regclass('public._policy_backup_0020') is null then
    raise exception 'public._policy_backup_0020 not found: 0020 was not applied (or the backup was removed)';
  end if;
  for b in select * from public._policy_backup_0020 where schemaname = 'public' loop
    if not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = b.tablename and p.policyname = b.policyname) then
      continue;
    end if;
    stmt := format('alter policy %I on public.%I', b.policyname, b.tablename);
    if b.qual is not null then stmt := stmt || format(' using (%s)', b.qual); end if;
    if b.with_check is not null then stmt := stmt || format(' with check (%s)', b.with_check); end if;
    execute stmt;
  end loop;
end $$;

drop function if exists public.dashboard_summary(uuid);

drop index if exists public.idx_observations_raised_by, public.idx_observations_inspection_item, public.idx_observations_mine_created,
  public.idx_ca_inspection, public.idx_ca_mine_status, public.idx_ca_mine_updated, public.idx_inspections_created_by,
  public.idx_inspections_template, public.idx_inspections_mine_created, public.idx_inspection_items_checklist,
  public.idx_evidence_storage_path, public.idx_evidence_uploaded_by, public.idx_incidents_reported_by, public.idx_incidents_urgent_open,
  public.idx_grievances_raised_by, public.idx_grievances_assigned_to, public.idx_attendance_profile_mine_date,
  public.idx_notifications_recipient_status_created, public.idx_ai_analyses_requested_by, public.idx_audit_logs_mine_created,
  public.idx_env_readings_mine_recorded, public.idx_compliance_documents_requirement, public.idx_dispatch_recipients_worker,
  public.idx_work_proof_worker;

-- user_mine_id_array() is no longer referenced by any policy once the originals are restored.
drop function if exists public.user_mine_id_array();
drop table public._policy_backup_0020;

commit;
