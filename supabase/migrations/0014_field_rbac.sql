
begin;

create table public.dispatch_skills (
  code text primary key,
  label text not null
);
insert into public.dispatch_skills values
  ('electrical','Electrical'), ('mechanical','Mechanical'), ('general-safety','General Safety');

alter table public.observations add column required_skill text references public.dispatch_skills(code);
alter table public.dispatch_roster add column skills_valid_until timestamptz;
alter table public.dispatch_skills enable row level security;
create policy signed_in_skill_catalog on public.dispatch_skills for select to authenticated using (true);
grant select on public.dispatch_skills to authenticated;

create function public.field_access(p_roles text[], p_mine uuid default null)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.role_assignments ra join public.profiles p on p.id = ra.profile_id
    where p.id = auth.uid() and p.is_active and ra.role::text = any(p_roles)
      and ra.valid_from <= now() and (ra.valid_to is null or ra.valid_to > now())
      and (p_mine is null or ra.mine_id = p_mine)
  );
$$;
revoke execute on function public.field_access(text[],uuid) from public, anon;

create function public.worker_only()
returns boolean language sql stable security definer set search_path = '' as $$
  select not public.field_access(array['SYSTEM_ADMIN','MINE_MANAGER','REGIONAL_GM','FIELD_INSPECTOR','SAFETY_OFFICER',
   'ENVIRONMENTAL_OFFICER','COMPLIANCE_OFFICER','HR_OFFICER','MAINTENANCE_OFFICER']);
$$;
revoke execute on function public.worker_only() from public, anon;

create policy protect_inspection_templates on public.inspection_templates as restrictive for select to authenticated
  using (not public.worker_only());
create policy protect_inspection_checklist on public.inspection_checklist_items as restrictive for select to authenticated
  using (not public.worker_only());
create policy protect_inspections on public.inspections as restrictive for all to authenticated
  using (not public.worker_only()) with check (not public.worker_only());
create policy protect_inspection_items on public.inspection_items as restrictive for all to authenticated
  using (not public.worker_only()) with check (not public.worker_only());

create policy field_task_read on public.corrective_actions as restrictive for select to authenticated
  using (not public.worker_only() or assigned_to = auth.uid());
create policy field_task_insert on public.corrective_actions as restrictive for insert to authenticated
  with check (not public.worker_only());
create policy field_task_update on public.corrective_actions as restrictive for update to authenticated
  using (not public.worker_only() or assigned_to = auth.uid())
  with check (not public.worker_only() or assigned_to = auth.uid());

create policy field_grievance_read on public.grievances as restrictive for select to authenticated
  using (raised_by_profile_id = auth.uid() or assigned_to = auth.uid()
    or (not public.worker_only() and public.field_access(array['MINE_MANAGER','HR_OFFICER'],mine_id))
    or public.field_access(array['SYSTEM_ADMIN']));
create policy field_grievance_insert on public.grievances as restrictive for insert to authenticated
  with check (raised_by_profile_id = auth.uid() and assigned_to is null and status = 'open');
create policy field_grievance_update on public.grievances as restrictive for update to authenticated
  using (assigned_to = auth.uid() or public.field_access(array['MINE_MANAGER','HR_OFFICER'],mine_id)
    or public.field_access(array['SYSTEM_ADMIN']))
  with check (assigned_to = auth.uid() or public.field_access(array['MINE_MANAGER','HR_OFFICER'],mine_id)
    or public.field_access(array['SYSTEM_ADMIN']));

create policy field_attendance_read on public.attendance as restrictive for select to authenticated
  using (profile_id = auth.uid() or public.field_access(array['MINE_MANAGER','HR_OFFICER'],mine_id)
    or public.field_access(array['SYSTEM_ADMIN']));
create policy field_attendance_insert on public.attendance as restrictive for insert to authenticated
  with check (public.field_access(array['MINE_MANAGER','HR_OFFICER'],mine_id) or public.field_access(array['SYSTEM_ADMIN']));
create policy field_attendance_update on public.attendance as restrictive for update to authenticated
  using (public.field_access(array['MINE_MANAGER','HR_OFFICER'],mine_id) or public.field_access(array['SYSTEM_ADMIN']))
  with check (public.field_access(array['MINE_MANAGER','HR_OFFICER'],mine_id) or public.field_access(array['SYSTEM_ADMIN']));

create policy field_observation_read on public.observations as restrictive for select to authenticated
  using (not public.worker_only() or raised_by = auth.uid() or exists (
    select 1 from public.corrective_actions ca where ca.observation_id = observations.id and ca.assigned_to = auth.uid()));
create policy field_observation_insert on public.observations as restrictive for insert to authenticated
  with check (not public.worker_only() or (raised_by = auth.uid() and inspection_id is null and required_skill is null));
create policy field_observation_update on public.observations as restrictive for update to authenticated
  using (not public.worker_only() or (raised_by = auth.uid() and inspection_id is null))
  with check (not public.worker_only() or (raised_by = auth.uid() and inspection_id is null and required_skill is null));

create policy field_incident_read on public.incidents as restrictive for select to authenticated
  using (not public.worker_only() or reported_by = auth.uid());
create policy field_incident_insert on public.incidents as restrictive for insert to authenticated
  with check (not public.worker_only() or reported_by = auth.uid());
create policy field_incident_update on public.incidents as restrictive for update to authenticated
  using (not public.worker_only() or reported_by = auth.uid())
  with check (not public.worker_only() or reported_by = auth.uid());

create function public.field_attendance(p_mine uuid, p_check_in boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  day date := (now() at time zone 'Asia/Kolkata')::date;
  entry public.attendance%rowtype;
begin
  if not public.field_access(array['WORKER','FIELD_INSPECTOR'],p_mine) or p_check_in is null
    then raise exception 'Attendance is unavailable for this account'; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text || p_mine::text, 0));
  select * into entry from public.attendance where profile_id = actor and mine_id = p_mine
    and (work_date = day or (not p_check_in and check_in_at is not null and check_out_at is null))
    order by work_date desc, created_at desc limit 1 for update;
  if p_check_in then
    if entry.check_in_at is not null then return 'Already checked in'; end if;
    if entry.id is null then
      insert into public.attendance(mine_id, profile_id, recorded_by, work_date, check_in_at)
        values(p_mine, actor, actor, day, now());
    else
      update public.attendance set check_in_at = now(), status = 'present' where id = entry.id;
    end if;
    return 'Checked in';
  end if;
  if entry.check_in_at is null then return 'Check in first'; end if;
  if entry.check_out_at is not null then return 'Already checked out'; end if;
  update public.attendance set check_out_at = now(),
    hours_worked = round((extract(epoch from now() - entry.check_in_at) / 3600)::numeric, 2) where id = entry.id;
  return 'Checked out';
end;
$$;
revoke execute on function public.field_attendance(uuid,boolean) from public, anon;
grant execute on function public.field_attendance(uuid,boolean), public.field_access(text[],uuid), public.worker_only() to authenticated;

create function public.set_finding_skill(p_finding uuid, p_skill text)
returns void language plpgsql security definer set search_path = '' as $$
declare finding public.observations%rowtype;
begin
  select * into finding from public.observations where id = p_finding for update;
  if not found or not public.can_manage_dispatch(finding.mine_id) then raise exception 'Access denied'; end if;
  if exists (select 1 from public.corrective_actions ca where ca.observation_id = p_finding
    and (ca.assigned_to is not null or exists (select 1 from public.corrective_action_offers where action_id = ca.id and expires_at > now())))
    then raise exception 'Close or withdraw the current assignment before changing the trade'; end if;
  update public.observations set required_skill = p_skill where id = p_finding;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,mine_id,after)
    values(auth.uid(),'observation.skill_confirmed','observation',p_finding,finding.mine_id,jsonb_build_object('skill',p_skill));
end;
$$;

create function public.worker_matches_finding(p_worker uuid, p_finding uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from public.observations o join public.dispatch_roster r on r.mine_id = o.mine_id and r.worker_id = p_worker
    where o.id = p_finding and o.required_skill = any(r.skills)
      and (r.skills_valid_until is null or r.skills_valid_until > now())
      and public.dispatch_worker_in_mine(p_worker, o.mine_id)
      and r.shift in ('any', case when (now() at time zone 'Asia/Kolkata')::time >= time '06:00'
        and (now() at time zone 'Asia/Kolkata')::time < time '18:00' then 'day' else 'night' end)
  );
$$;

create function public.finding_dispatch_candidates(p_inspection uuid, p_finding uuid)
returns table(id uuid, full_name text, email text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.full_name, p.email from public.observations o
  join public.inspections i on i.id = o.inspection_id and i.mine_id = o.mine_id
  join public.dispatch_roster r on r.mine_id = o.mine_id
  join public.profiles p on p.id = r.worker_id
  where o.id = p_finding and i.id = p_inspection and i.status::text in ('submitted','under_review','closed')
    and public.can_manage_dispatch(o.mine_id)
    and public.worker_matches_finding(p.id,o.id)
    and public.dispatch_worker_available(p.id,coalesce((select ca.id from public.corrective_actions ca
      where ca.observation_id = o.id order by ca.created_at desc, ca.id desc limit 1),o.id))
  order by p.full_name, p.id;
$$;

revoke execute on function public.worker_matches_finding(uuid,uuid) from public, anon, authenticated;
revoke execute on function public.set_finding_skill(uuid,text), public.finding_dispatch_candidates(uuid,uuid) from public, anon;
grant execute on function public.set_finding_skill(uuid,text), public.finding_dispatch_candidates(uuid,uuid) to authenticated;




alter table public.incidents add column urgent_acknowledged_at timestamptz;
create function public.acknowledge_urgent_report(p_id uuid)
returns void language plpgsql security definer set search_path='' as $$
declare report public.incidents%rowtype;
begin
  select * into report from public.incidents where id=p_id and urgent for update;
  if not found or not public.can_manage_dispatch(report.mine_id) then raise exception 'Access denied'; end if;
  if report.urgent_acknowledged_at is not null then return; end if;
  update public.incidents set urgent_acknowledged_at=now() where id=p_id;
  insert into public.notifications(recipient_id,title,body,resource_type,resource_id)
    values(report.reported_by,'Urgent report acknowledged','Mine management has acknowledged your report.','incident',p_id);
end;
$$;
revoke execute on function public.acknowledge_urgent_report(uuid) from public,anon;
grant execute on function public.acknowledge_urgent_report(uuid) to authenticated;

alter table public.corrective_actions add column work_instructions text;
create policy restrict_field_evidence on public.evidence as restrictive for select to authenticated
  using (not public.worker_only() or uploaded_by=auth.uid() or exists (
    select 1 from public.corrective_actions ca where ca.assigned_to=auth.uid()
      and (ca.id=evidence.corrective_action_id or ca.observation_id=evidence.observation_id)));
create policy restrict_field_evidence_insert on public.evidence as restrictive for insert to authenticated
  with check (not public.worker_only() or (uploaded_by=auth.uid() and (
    exists(select 1 from public.corrective_actions ca where ca.id=evidence.corrective_action_id and ca.assigned_to=auth.uid())
    or exists(select 1 from public.observations o where o.id=evidence.observation_id and o.raised_by=auth.uid())
    or exists(select 1 from public.incidents i where i.id=evidence.incident_id and i.reported_by=auth.uid())
  )));
create policy restrict_field_evidence_update on public.evidence as restrictive for update to authenticated
  using (not public.worker_only() or uploaded_by=auth.uid()) with check (not public.worker_only() or uploaded_by=auth.uid());

do $$
declare t text;
begin
  foreach t in array array['compliance_records','compliance_documents','environmental_readings','equipment',
    'contractors','maintenance_records','workers','contractor_workers'] loop
    execute format('create policy field_role_guard on public.%I as restrictive for all to authenticated using (not public.worker_only()) with check (not public.worker_only())',t);
  end loop;
end;
$$;

create function public.guard_field_changes() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user <> 'authenticated' then return new; end if;
  if tg_table_name = 'observations' then
    if (tg_op = 'INSERT' and new.required_skill is not null)
      or (tg_op = 'UPDATE' and new.required_skill is distinct from old.required_skill) then
      raise exception 'Use the finding classification action';
    end if;
  elsif public.worker_only() then
    if (to_jsonb(new) - array['status','closure_notes','submitted_at','updated_at'])
      <> (to_jsonb(old) - array['status','closure_notes','submitted_at','updated_at'])
      or not ((new.status = old.status and old.status in ('assigned','in_progress','overdue','rejected'))
        or (old.status in ('assigned','overdue','rejected') and new.status = 'in_progress')
        or (old.status in ('assigned','in_progress','overdue','rejected') and new.status = 'submitted')) then
      raise exception 'Invalid worker task change';
    end if;
  elsif new.assigned_to is distinct from old.assigned_to then
    raise exception 'Use the assignment action';
  end if;
  return new;
end;
$$;
create trigger protect_observation_trade before insert or update on public.observations
  for each row execute function public.guard_field_changes();
create trigger protect_task_changes before update on public.corrective_actions
  for each row execute function public.guard_field_changes();

alter table public.incidents add column urgent boolean not null default false;
create function public.notify_urgent_incident() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not new.urgent then return new; end if;
  if tg_op = 'UPDATE' and old.urgent then return new; end if;
  insert into public.notifications(recipient_id,title,body,resource_type,resource_id,action_url)
  select distinct ra.profile_id,'Urgent field report','Review the urgent report in MineX Command.',
    'incident',new.id,'/urgent-reports'
  from public.role_assignments ra join public.profiles p on p.id=ra.profile_id
  where ra.mine_id=new.mine_id and ra.role in ('MINE_MANAGER','SAFETY_OFFICER') and p.is_active
    and ra.valid_from <= now() and (ra.valid_to is null or ra.valid_to > now());
  return new;
end;
$$;
create trigger notify_urgent_incident after insert or update of urgent on public.incidents
  for each row execute function public.notify_urgent_incident();

create function public.finding_dispatch_roster(p_inspection uuid)
returns table(id uuid, full_name text, skills text[], shift text, valid_until timestamptz)
language sql stable security definer set search_path = '' as $$
  select p.id,p.full_name,coalesce(r.skills,'{}'),coalesce(r.shift,'any'),r.skills_valid_until
  from public.inspections i
  join public.role_assignments ra on ra.mine_id=i.mine_id
  join public.profiles p on p.id=ra.profile_id
  left join public.dispatch_roster r on r.mine_id=i.mine_id and r.worker_id=p.id
  where i.id=p_inspection and public.can_manage_dispatch(i.mine_id)
    and p.is_active and public.dispatch_worker_in_mine(p.id,i.mine_id)
  group by p.id,p.full_name,r.skills,r.shift,r.skills_valid_until order by p.full_name,p.id;
$$;
create function public.set_worker_qualification(p_inspection uuid,p_worker uuid,p_skills text[],p_shift text,p_valid_until timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare v_mine uuid;
begin
  select mine_id into v_mine from public.inspections where id=p_inspection;
  if v_mine is null or not public.can_manage_dispatch(v_mine) or not public.dispatch_worker_in_mine(p_worker,v_mine)
    or p_shift is null or p_shift not in ('any','day','night') or p_skills is null
    or exists(select 1 from unnest(p_skills) s(code) where not exists(select 1 from public.dispatch_skills d where d.code=s.code))
    then raise exception 'Invalid worker qualifications'; end if;
  perform 1 from public.profiles where id=p_worker and is_active for no key update;
  if not found then raise exception 'Inactive worker'; end if;
  insert into public.dispatch_roster (mine_id,worker_id,skills,shift,skills_valid_until)
   values(v_mine,p_worker,p_skills,p_shift,p_valid_until)
  on conflict(mine_id,worker_id) do update set skills=excluded.skills,shift=excluded.shift,skills_valid_until=excluded.skills_valid_until;
  insert into public.audit_logs(actor_id,action,entity_type,entity_id,mine_id,after)
   values(auth.uid(),'dispatch.qualifications_updated','profile',p_worker,v_mine,jsonb_build_object('skills',p_skills,'shift',p_shift));
end;
$$;
revoke execute on function public.finding_dispatch_roster(uuid),public.set_worker_qualification(uuid,uuid,text[],text,timestamptz) from public,anon;
grant execute on function public.finding_dispatch_roster(uuid),public.set_worker_qualification(uuid,uuid,text[],text,timestamptz) to authenticated;

create or replace function public.dispatch_worker_available(p_worker uuid, p_action uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (select from public.profiles p where p.id = p_worker and p.is_active)
    and not exists (select 1 from public.corrective_actions ca where ca.id=p_action
      and ca.observation_id is not null and not public.worker_matches_finding(p_worker,ca.observation_id))
    and coalesce((select a.accepting_work from public.work_dispatch_availability a where a.profile_id = p_worker), true)
    and not exists (
      select from public.corrective_actions ca where ca.assigned_to = p_worker and ca.id <> p_action
        and ca.status in ('assigned', 'in_progress', 'overdue', 'rejected')
    )
    and not exists (
      select from public.dispatch_rules rule
      join public.corrective_actions ca on ca.id = rule.action_id
      left join public.dispatch_roster roster on roster.worker_id = p_worker and roster.mine_id = ca.mine_id
      where rule.action_id = p_action and (
        (rule.skill <> '' and not coalesce(rule.skill = any(roster.skills), false))
        or (rule.shift <> 'any' and (
          coalesce(roster.shift, '') not in (rule.shift, 'any')
          or rule.shift <> case when (now() at time zone 'Asia/Kolkata')::time >= time '06:00'
            and (now() at time zone 'Asia/Kolkata')::time < time '18:00' then 'day' else 'night' end
        ))
      )
    );
$$;
create or replace function public.dispatch_corrective_action(
  p_action uuid, p_assignee uuid, p_due date, p_note text default null,
  p_inspection uuid default null, p_observation uuid default null
)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  action public.corrective_actions%rowtype;
  finding public.observations%rowtype;
  mine uuid;
  candidates uuid[];
  existing_action_id uuid;
  finding_id uuid;
  creating boolean := false;
  already_offered boolean;
begin
  if actor is null or p_assignee is null or p_due is null then
    return jsonb_build_object('error', 'invalid_request');
  end if;

  if p_inspection is not null and p_observation is not null and p_action is null then
    select o.* into finding
    from public.observations o join public.inspections i on i.id = o.inspection_id and i.mine_id = o.mine_id
    where o.id = p_observation and i.id = p_inspection and i.status::text in ('submitted','under_review','closed')
    for update of o;
    if not found then return jsonb_build_object('error', 'not_found'); end if;
    mine := finding.mine_id;
  elsif p_action is not null and p_inspection is null and p_observation is null then
    select ca.mine_id into mine from public.corrective_actions ca where ca.id = p_action;
    if not found then return jsonb_build_object('error', 'not_found'); end if;
  else
    return jsonb_build_object('error', 'invalid_request');
  end if;

  if not exists (
    select from public.role_assignments ra
    join public.profiles p on p.id = actor and p.is_active
    join public.mines m on m.id = mine
    join public.regions r on r.id = m.region_id
    where ra.profile_id = actor and ra.valid_from <= now() and (ra.valid_to is null or ra.valid_to > now())
      and (ra.role = 'SYSTEM_ADMIN' or (
        ra.role in ('SAFETY_OFFICER', 'ENVIRONMENTAL_OFFICER', 'COMPLIANCE_OFFICER', 'MINE_MANAGER', 'REGIONAL_GM')
        and (ra.scope_level = 'corporate'
          or (ra.scope_level = 'subsidiary' and ra.subsidiary_id = r.subsidiary_id)
          or (ra.scope_level = 'region' and ra.region_id = m.region_id)
          or (ra.scope_level in ('mine', 'department') and ra.mine_id = mine))
      ))
  ) then
    return jsonb_build_object('error', 'forbidden');
  end if;

  existing_action_id := p_action;
  if existing_action_id is null then
    select ca.id into existing_action_id
    from public.corrective_actions ca
    where ca.observation_id = finding.id and ca.mine_id = mine
    order by ca.created_at desc, ca.id desc limit 1;
  end if;

  if existing_action_id is not null then
    select ca.* into action from public.corrective_actions ca
    where ca.id = existing_action_id and ca.mine_id = mine for update;
    if not found then return jsonb_build_object('error', 'not_found'); end if;
    if action.status not in ('open','assigned','in_progress','rejected','overdue') then
      return jsonb_build_object('error', 'forbidden');
    end if;
  else
    if finding.status not in ('open', 'action_required', 'in_progress') then
      return jsonb_build_object('error', 'forbidden');
    end if;
    creating := true;
    action.id := finding.id;
    action.observation_id := finding.id;
    action.inspection_id := finding.inspection_id;
    action.mine_id := mine;
    action.title := finding.title;
  end if;

  finding_id := action.observation_id;
  if finding_id is not null and not public.worker_matches_finding(p_assignee, finding_id) then
    return jsonb_build_object('error','assignee_ineligible');
  end if;

  -- Direct dispatch and acceptance take the same worker lock before reading workload.
  perform 1 from public.profiles p where p.id = p_assignee and p.is_active for no key update;
  if not found or not exists (
    select from public.role_assignments ra
    where ra.profile_id = p_assignee and ra.mine_id = mine
      and ra.valid_from <= now() and (ra.valid_to is null or ra.valid_to > now())
  ) then
    return jsonb_build_object('error', 'assignee_ineligible');
  end if;

  if not creating and action.assigned_to = p_assignee and action.due_date = p_due
    and action.status = 'assigned' and nullif(btrim(p_note), '') is null then
    return jsonb_build_object('outcome', 'assigned', 'actionId', action.id, 'observationId', action.observation_id);
  end if;

  if public.dispatch_worker_available(p_assignee, action.id)
    and (finding_id is null or public.worker_matches_finding(p_assignee, finding_id)) then
    candidates := array[p_assignee];
  else
    select coalesce(array_agg(distinct ra.profile_id), array[]::uuid[]) into candidates
    from public.role_assignments ra
    where ra.mine_id = mine and ra.profile_id <> p_assignee
      and public.dispatch_worker_in_mine(ra.profile_id, mine)
      and public.dispatch_worker_available(ra.profile_id, action.id)
      and (finding_id is null or public.worker_matches_finding(ra.profile_id, finding_id));
    if cardinality(candidates) = 0 then
      return jsonb_build_object('error', 'no_available_workers');
    end if;
    already_offered := not creating and action.assigned_to is null
      and action.assigned_by = actor and action.due_date = p_due
      and nullif(btrim(p_note), '') is null and (
        select count(*) = cardinality(candidates)
          and coalesce(bool_and(o.recipient_id = any(candidates)), false)
        from public.corrective_action_offers o where o.action_id = action.id and o.expires_at > now()
      );
    if already_offered then
      return jsonb_build_object('outcome', 'offered', 'count', cardinality(candidates),
        'actionId', action.id, 'observationId', action.observation_id);
    end if;
  end if;

  if creating then
    insert into public.corrective_actions (id, observation_id, inspection_id, mine_id, title, description, priority)
    values (action.id, finding.id, finding.inspection_id, mine, finding.title, finding.description,
      coalesce(finding.risk::text, 'medium')::public.corrective_action_priority);
  end if;

  delete from public.corrective_action_offers where action_id = action.id;

  if p_assignee = any(candidates) then
    update public.corrective_actions
    set assigned_to = p_assignee, assigned_by = actor, assigned_at = now(), due_date = p_due, status = 'assigned', work_instructions = coalesce(nullif(btrim(p_note), ''), work_instructions)
    where id = action.id;
    perform public.notify_governance(action.id, p_assignee, 'assigned');
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, mine_id, after)
    values (actor, 'corrective_action.assigned', 'corrective_action', action.id, mine,
      jsonb_build_object('assignee', p_assignee, 'due_date', p_due, 'note', nullif(btrim(p_note), '')));
    return jsonb_build_object('outcome', 'assigned', 'actionId', action.id, 'observationId', action.observation_id);
  end if;

  update public.corrective_actions
  set assigned_to = null, assigned_by = actor, assigned_at = null, due_date = p_due, status = 'open', work_instructions = coalesce(nullif(btrim(p_note), ''), work_instructions)
  where id = action.id;
  insert into public.corrective_action_offers (action_id, recipient_id, expires_at)
  select action.id, recipient, now() + interval '24 hours' from unnest(candidates) as x(recipient);
  insert into public.notifications (recipient_id, title, body, priority, category, resource_type, resource_id, action_url)
  select recipient, 'New work offer', action.title, 'info', 'governance', 'corrective_action', action.id, '/corrective-actions'
  from unnest(candidates) as x(recipient);
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, mine_id, after)
  values (actor, 'corrective_action.offered', 'corrective_action', action.id, mine,
    jsonb_build_object('requested_assignee', p_assignee, 'offer_count', cardinality(candidates),
      'due_date', p_due, 'note', nullif(btrim(p_note), '')));
  return jsonb_build_object('outcome', 'offered', 'count', cardinality(candidates),
    'actionId', action.id, 'observationId', action.observation_id);
end;
$$;

create or replace function public.eligible_ca_assignees(p_ca_id uuid)
returns table(id uuid, full_name text, email text)
language sql stable security definer set search_path='' as $$
  select p.id,p.full_name,p.email from public.corrective_actions ca
  join public.profiles p on p.is_active
  where ca.id=p_ca_id and public.can_manage_dispatch(ca.mine_id)
    and public.dispatch_worker_in_mine(p.id,ca.mine_id)
    and public.dispatch_worker_available(p.id,ca.id)
  order by p.full_name,p.id;
$$;
revoke execute on function public.eligible_inspection_assignees(uuid) from authenticated;

create policy field_attachment_read on storage.objects as restrictive for select to authenticated
  using (case
    when bucket_id='evidence' then owner=auth.uid() or exists(select 1 from public.evidence e where e.storage_path=objects.name)
    when bucket_id='documents' then not public.worker_only() and exists(select 1 from public.compliance_documents d where d.storage_path=objects.name)
    else true end);


create function public.protect_urgent_acknowledgement() returns trigger
language plpgsql set search_path='' as $$
begin
  if current_user = 'authenticated'
      and ((tg_op = 'INSERT' and new.urgent_acknowledged_at is not null)
        or (tg_op = 'UPDATE' and new.urgent_acknowledged_at is distinct from old.urgent_acknowledged_at)) then
    raise exception 'Use the urgent report acknowledgement action';
  end if;
  return new;
end;
$$;
create trigger protect_urgent_acknowledgement before insert or update on public.incidents
  for each row execute function public.protect_urgent_acknowledgement();

commit;





