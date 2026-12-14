-- Availability-aware dispatch and first-accept-wins work offers.
create table if not exists public.work_dispatch_availability (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  accepting_work boolean not null
);

create table if not exists public.corrective_action_offers (
  action_id uuid not null references public.corrective_actions(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  expires_at timestamptz not null,
  primary key (action_id, recipient_id)
);

alter table public.work_dispatch_availability enable row level security;
alter table public.corrective_action_offers enable row level security;
revoke all on public.work_dispatch_availability, public.corrective_action_offers from public, anon, authenticated;

create index if not exists corrective_action_offers_recipient_idx
  on public.corrective_action_offers(recipient_id, expires_at);
create index if not exists corrective_actions_dispatch_workload_idx
  on public.corrective_actions(assigned_to)
  where status in ('assigned', 'in_progress', 'overdue', 'rejected');

create or replace function public.dispatch_worker_available(p_worker uuid, p_action uuid)
returns boolean
language sql stable
set search_path = ''
as $$
  select exists (
    select from public.profiles p where p.id = p_worker and p.is_active
  ) and coalesce((
    select a.accepting_work from public.work_dispatch_availability a where a.profile_id = p_worker
  ), true) and not exists (
    select from public.corrective_actions ca
    where ca.assigned_to = p_worker and ca.id <> p_action
      and ca.status in ('assigned', 'in_progress', 'overdue', 'rejected')
  );
$$;

create or replace function public.dispatch_worker_in_mine(p_worker uuid, p_mine uuid)
returns boolean
language sql stable
set search_path = ''
as $$
  select exists (
    select from public.role_assignments ra
    where ra.profile_id = p_worker and ra.mine_id = p_mine
      and ra.role in ('WORKER', 'MAINTENANCE_OFFICER', 'CONTRACTOR')
      and ra.valid_from <= now() and (ra.valid_to is null or ra.valid_to > now())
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
  creating boolean := false;
  already_offered boolean;
begin
  if actor is null or p_assignee is null or p_due is null then
    return jsonb_build_object('error', 'invalid_request');
  end if;

  if p_inspection is not null and p_observation is not null and p_action is null then
    select o.* into finding
    from public.observations o join public.inspections i on i.id = o.inspection_id and i.mine_id = o.mine_id
    where o.id = p_observation and i.id = p_inspection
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

  if public.dispatch_worker_available(p_assignee, action.id) then
    candidates := array[p_assignee];
  else
    select coalesce(array_agg(distinct ra.profile_id), array[]::uuid[]) into candidates
    from public.role_assignments ra
    where ra.mine_id = mine and ra.profile_id <> p_assignee
      and public.dispatch_worker_in_mine(ra.profile_id, mine)
      and public.dispatch_worker_available(ra.profile_id, action.id);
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
    set assigned_to = p_assignee, assigned_by = actor, assigned_at = now(), due_date = p_due, status = 'assigned'
    where id = action.id;
    perform public.notify_governance(action.id, p_assignee, 'assigned');
    insert into public.audit_logs (actor_id, action, entity_type, entity_id, mine_id, after)
    values (actor, 'corrective_action.assigned', 'corrective_action', action.id, mine,
      jsonb_build_object('assignee', p_assignee, 'due_date', p_due, 'note', nullif(btrim(p_note), '')));
    return jsonb_build_object('outcome', 'assigned', 'actionId', action.id, 'observationId', action.observation_id);
  end if;

  update public.corrective_actions
  set assigned_to = null, assigned_by = actor, assigned_at = null, due_date = p_due, status = 'open'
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

create or replace function public.my_corrective_action_offers()
returns table (id uuid, title text, due_date date, expires_at timestamptz)
language sql stable security definer
set search_path = ''
as $$
  select ca.id, ca.title, ca.due_date, o.expires_at
  from public.corrective_action_offers o
  join public.corrective_actions ca on ca.id = o.action_id
  where o.recipient_id = auth.uid() and o.expires_at > now() and ca.assigned_to is null and ca.status = 'open'
    and public.dispatch_worker_in_mine(auth.uid(), ca.mine_id)
    and public.dispatch_worker_available(auth.uid(), ca.id)
  order by o.expires_at, ca.id;
$$;

create or replace function public.accept_corrective_action_offer(p_action uuid)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  action public.corrective_actions%rowtype;
begin
  if actor is null then return 'unavailable'; end if;
  select ca.* into action from public.corrective_actions ca where ca.id = p_action for update;
  if not found then return 'unavailable'; end if;
  if action.assigned_to = actor then return 'accepted'; end if;
  if action.assigned_to is not null or action.status <> 'open' or not exists (
    select from public.corrective_action_offers o
    where o.action_id = p_action and o.recipient_id = actor and o.expires_at > now()
  ) then return 'unavailable'; end if;

  perform 1 from public.profiles p where p.id = actor and p.is_active for no key update;
  if not found or not public.dispatch_worker_in_mine(actor, action.mine_id) then return 'unavailable'; end if;
  if not public.dispatch_worker_available(actor, action.id) then return 'busy'; end if;

  update public.corrective_actions
  set assigned_to = actor, assigned_at = now(), status = 'assigned'
  where id = p_action;
  delete from public.corrective_action_offers where action_id = p_action;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, mine_id, after)
  values (actor, 'corrective_action.offer_accepted', 'corrective_action', p_action, action.mine_id,
    jsonb_build_object('assignee', actor));
  if action.assigned_by is not null then
    insert into public.notifications (recipient_id, title, body, priority, category, resource_type, resource_id, action_url)
    values (action.assigned_by, 'Work offer accepted', action.title, 'info', 'governance',
      'corrective_action', p_action, '/corrective-actions/' || p_action::text);
  end if;
  return 'accepted';
end;
$$;

create or replace function public.my_work_dispatch_availability(p_available boolean default null)
returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare actor uuid := auth.uid();
begin
  if actor is null or not exists (
    select from public.role_assignments ra
    where ra.profile_id = actor and ra.mine_id is not null
      and public.dispatch_worker_in_mine(actor, ra.mine_id)
  ) then return null; end if;

  if p_available is not null then
    perform 1 from public.profiles p where p.id = actor and p.is_active for no key update;
    if not found then return null; end if;
    insert into public.work_dispatch_availability (profile_id, accepting_work) values (actor, p_available)
    on conflict (profile_id) do update set accepting_work = excluded.accepting_work;
  end if;
  return coalesce((select a.accepting_work from public.work_dispatch_availability a where a.profile_id = actor), true);
end;
$$;

revoke execute on function public.dispatch_worker_available(uuid,uuid) from public, anon, authenticated;
revoke execute on function public.dispatch_worker_in_mine(uuid,uuid) from public, anon, authenticated;
revoke execute on function public.dispatch_corrective_action(uuid,uuid,date,text,uuid,uuid) from public, anon;
revoke execute on function public.my_corrective_action_offers() from public, anon;
revoke execute on function public.accept_corrective_action_offer(uuid) from public, anon;
revoke execute on function public.my_work_dispatch_availability(boolean) from public, anon;
grant execute on function public.dispatch_corrective_action(uuid,uuid,date,text,uuid,uuid) to authenticated;
grant execute on function public.my_corrective_action_offers() to authenticated;
grant execute on function public.accept_corrective_action_offer(uuid) to authenticated;
grant execute on function public.my_work_dispatch_availability(boolean) to authenticated;
