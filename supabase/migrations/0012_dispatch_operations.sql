begin;

create table public.dispatch_rules (
  action_id uuid primary key references public.corrective_actions(id) on delete cascade,
  skill text not null default '',
  shift text not null default 'any' check (shift in ('any', 'day', 'night')),
  timeout_minutes integer not null default 1440 check (timeout_minutes between 1 and 1440)
);

create table public.dispatch_roster (
  mine_id uuid not null references public.mines(id) on delete cascade,
  worker_id uuid not null references public.profiles(id) on delete cascade,
  skills text[] not null default '{}',
  shift text not null check (shift in ('any', 'day', 'night')),
  primary key (mine_id, worker_id)
);

create table public.dispatch_rounds (
  id bigint generated always as identity primary key,
  action_id uuid not null references public.corrective_actions(id) on delete cascade,
  manager_id uuid references public.profiles(id) on delete set null,
  opened_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'expired', 'withdrawn')),
  closed_at timestamptz
);
create unique index dispatch_one_pending_round on public.dispatch_rounds(action_id) where status = 'pending';
create index dispatch_pending_expiry on public.dispatch_rounds(expires_at) where status = 'pending';
create index dispatch_rounds_action_history on public.dispatch_rounds(action_id, id desc);

create table public.dispatch_recipients (
  round_id bigint not null references public.dispatch_rounds(id) on delete cascade,
  worker_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'expired', 'withdrawn')),
  responded_at timestamptz,
  primary key (round_id, worker_id)
);

alter table public.dispatch_rules enable row level security;
alter table public.dispatch_roster enable row level security;
alter table public.dispatch_rounds enable row level security;
alter table public.dispatch_recipients enable row level security;
revoke all on public.dispatch_rules, public.dispatch_roster, public.dispatch_rounds, public.dispatch_recipients from public, anon, authenticated;

create function public.can_manage_dispatch(p_mine uuid) returns boolean
language sql stable set search_path = '' as $$
  select exists (
    select from public.role_assignments ra
    join public.profiles p on p.id = ra.profile_id and p.is_active
    join public.mines m on m.id = p_mine
    join public.regions r on r.id = m.region_id
    where ra.profile_id = auth.uid() and ra.valid_from <= now() and (ra.valid_to is null or ra.valid_to > now())
      and (ra.role = 'SYSTEM_ADMIN' or (
        ra.role in ('SAFETY_OFFICER', 'ENVIRONMENTAL_OFFICER', 'COMPLIANCE_OFFICER', 'MINE_MANAGER', 'REGIONAL_GM')
        and (ra.scope_level = 'corporate'
          or (ra.scope_level = 'subsidiary' and ra.subsidiary_id = r.subsidiary_id)
          or (ra.scope_level = 'region' and ra.region_id = m.region_id)
          or (ra.scope_level in ('mine', 'department') and ra.mine_id = p_mine))
      ))
  );
$$;

create function public.can_read_dispatch_round(p_action uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select from public.corrective_actions ca
    where ca.id = p_action and public.can_manage_dispatch(ca.mine_id));
$$;

create policy dispatch_rounds_manager_read on public.dispatch_rounds for select to authenticated
  using (public.can_read_dispatch_round(action_id));
grant select on public.dispatch_rounds to authenticated;
revoke execute on function public.can_read_dispatch_round(uuid) from public, anon;
grant execute on function public.can_read_dispatch_round(uuid) to authenticated;

do $$
begin
  if exists (select from pg_publication where pubname = 'supabase_realtime' and not puballtables)
    and not exists (select from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'dispatch_rounds') then
    alter publication supabase_realtime add table public.dispatch_rounds;
  end if;
end;
$$;

create or replace function public.dispatch_worker_available(p_worker uuid, p_action uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (select from public.profiles p where p.id = p_worker and p.is_active)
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

-- Retain active offers issued before this migration.
insert into public.dispatch_rounds(action_id, manager_id, expires_at)
select o.action_id, ca.assigned_by, max(o.expires_at)
from public.corrective_action_offers o join public.corrective_actions ca on ca.id = o.action_id
group by o.action_id, ca.assigned_by;

insert into public.dispatch_recipients(round_id, worker_id)
select r.id, o.recipient_id from public.corrective_action_offers o
join public.dispatch_rounds r on r.action_id = o.action_id;

create function public.track_dispatch_offer() returns trigger
language plpgsql set search_path = '' as $$
declare
  tracked_round bigint;
  owner_id uuid;
  recipient_status text;
begin
  if tg_op = 'INSERT' then
    select r.id, r.expires_at into tracked_round, new.expires_at
    from public.dispatch_rounds r where r.action_id = new.action_id and r.status = 'pending';
    if not found then
      insert into public.dispatch_rounds(action_id, manager_id, expires_at)
      select ca.id, ca.assigned_by, now() + make_interval(mins => coalesce(rule.timeout_minutes, 1440))
      from public.corrective_actions ca left join public.dispatch_rules rule on rule.action_id = ca.id
      where ca.id = new.action_id returning id, expires_at into tracked_round, new.expires_at;
    end if;
    insert into public.dispatch_recipients(round_id, worker_id) values (tracked_round, new.recipient_id);
    return new;
  end if;

  select r.id, ca.assigned_to into tracked_round, owner_id
  from public.dispatch_rounds r join public.corrective_actions ca on ca.id = r.action_id
  where r.action_id = old.action_id and r.status = 'pending';
  if not found then return old; end if;

  recipient_status := case when owner_id = old.recipient_id then 'accepted'
    when old.expires_at <= now() then 'expired' else 'withdrawn' end;
  update public.dispatch_recipients d set status = recipient_status, responded_at = now()
  where d.round_id = tracked_round and d.worker_id = old.recipient_id and d.status = 'pending';
  if not exists (select from public.dispatch_recipients d
    where d.round_id = tracked_round and d.status = 'pending') then
    update public.dispatch_rounds r set status = case
      when exists (select from public.dispatch_recipients d where d.round_id = r.id and d.status = 'accepted') then 'accepted'
      when recipient_status = 'expired' then 'expired'
      else 'withdrawn' end, closed_at = now(), updated_at = now()
    where r.id = tracked_round;
  end if;
  return old;
end;
$$;

create trigger track_dispatch_offer_insert before insert on public.corrective_action_offers
for each row execute function public.track_dispatch_offer();
create trigger track_dispatch_offer_delete after delete on public.corrective_action_offers
for each row execute function public.track_dispatch_offer();

create function public.close_dispatch_round(p_round bigint, p_status text) returns void
language plpgsql set search_path = '' as $$
declare
  completed public.dispatch_rounds%rowtype;
begin
  update public.dispatch_rounds set status = p_status, closed_at = now(), updated_at = now()
    where id = p_round and status = 'pending' returning * into completed;
  if not found then return; end if;
  update public.dispatch_recipients set status = case when p_status = 'expired' then 'expired' else 'withdrawn' end,
    responded_at = now() where round_id = p_round and status = 'pending';
  delete from public.corrective_action_offers where action_id = completed.action_id;
  if completed.manager_id is not null and p_status in ('declined', 'expired') then
    insert into public.notifications (recipient_id, title, body, priority, category, resource_type, resource_id, action_url)
    select completed.manager_id, case when p_status = 'expired' then 'Work offer expired' else 'Work offer declined' end,
      ca.title, 'info', 'governance', 'corrective_action', ca.id, '/corrective-actions/' || ca.id
    from public.corrective_actions ca where ca.id = completed.action_id;
  end if;
end;
$$;

create function public.decline_corrective_action_offer(p_action uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  current_round bigint;
begin
  if actor is null then return 'unavailable'; end if;
  perform from public.corrective_actions ca where ca.id = p_action and ca.status = 'open'
    and ca.assigned_to is null and public.dispatch_worker_in_mine(actor, ca.mine_id) for update;
  if not found then return 'unavailable'; end if;
  select r.id into current_round from public.dispatch_rounds r where r.action_id = p_action
    and r.status = 'pending' and r.expires_at > now();
  if not found then return 'unavailable'; end if;
  update public.dispatch_recipients set status = 'declined', responded_at = now()
    where round_id = current_round and worker_id = actor and status = 'pending';
  if not found then return 'unavailable'; end if;
  if exists (select from public.dispatch_recipients where round_id = current_round and status = 'pending') then
    delete from public.corrective_action_offers where action_id = p_action and recipient_id = actor;
    update public.dispatch_rounds set updated_at = now() where id = current_round;
  else
    perform public.close_dispatch_round(current_round, 'declined');
  end if;
  return 'declined';
end;
$$;

create function public.sweep_dispatch_timeouts() returns void
language plpgsql security definer set search_path = '' as $$
declare
  expired record;
begin
  for expired in
    select r.id from public.dispatch_rounds r join public.corrective_actions ca on ca.id = r.action_id
    where r.status = 'pending' and r.expires_at <= now()
    order by r.expires_at limit 100 for update of ca skip locked
  loop
    perform public.close_dispatch_round(expired.id, 'expired');
  end loop;
end;
$$;

create function public.get_dispatch_board(p_action uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'canOffer', ca.status = 'open' and ca.assigned_to is null,
    'skill', coalesce(rule.skill, ''), 'shift', coalesce(rule.shift, 'any'),
    'timeoutMinutes', coalesce(rule.timeout_minutes, 1440),
    'roster', coalesce((
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.full_name, ''), p.email),
        'skills', coalesce(roster.skills, '{}'), 'shift', coalesce(roster.shift, 'any'),
        'available', public.dispatch_worker_available(p.id, ca.id)) order by p.full_name)
      from public.profiles p left join public.dispatch_roster roster on roster.mine_id = ca.mine_id and roster.worker_id = p.id
      where p.is_active and public.dispatch_worker_in_mine(p.id, ca.mine_id)
    ), '[]'),
    'rounds', coalesce((
      select jsonb_agg(jsonb_build_object('id', r.id, 'openedAt', r.opened_at, 'expiresAt', r.expires_at,
        'closedAt', r.closed_at, 'status', case when r.status = 'pending' and r.expires_at <= now() then 'expired' else r.status end,
        'recipients', coalesce((
          select jsonb_agg(jsonb_build_object('id', d.worker_id, 'name', coalesce(nullif(p.full_name, ''), p.email),
            'status', case when d.status = 'pending' and r.expires_at <= now() then 'expired' else d.status end,
            'respondedAt', d.responded_at) order by p.full_name)
          from public.dispatch_recipients d join public.profiles p on p.id = d.worker_id where d.round_id = r.id
        ), '[]')) order by r.id desc)
      from (select * from public.dispatch_rounds where action_id = ca.id order by id desc limit 10) r
    ), '[]')
  )
  from public.corrective_actions ca left join public.dispatch_rules rule on rule.action_id = ca.id
  where ca.id = p_action and public.can_manage_dispatch(ca.mine_id);
$$;

create function public.list_dispatch_board()
returns table (id uuid, title text, mine text, status text, expires_at timestamptz, recipients bigint, accepted_by text)
language sql stable security definer set search_path = '' as $$
  select ca.id, ca.title, m.name,
    case when r.status = 'pending' and r.expires_at <= now() then 'expired'
      else coalesce(r.status, 'unoffered') end,
    r.expires_at,
    (select count(*) from public.dispatch_recipients d where d.round_id = r.id),
    (select coalesce(nullif(p.full_name, ''), p.email)
      from public.dispatch_recipients d join public.profiles p on p.id = d.worker_id
      where d.round_id = r.id and d.status = 'accepted' limit 1)
  from public.corrective_actions ca join public.mines m on m.id = ca.mine_id
  left join lateral (select * from public.dispatch_rounds dr where dr.action_id = ca.id order by dr.id desc limit 1) r on true
  where (ca.status = 'open' and ca.assigned_to is null or r.id is not null)
    and public.can_manage_dispatch(ca.mine_id)
  order by (ca.status = 'open' and ca.assigned_to is null) desc,
    coalesce(r.opened_at, ca.created_at) desc limit 100;
$$;

create function public.save_dispatch_rules(p_action uuid, p_skill text, p_shift text, p_timeout integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare action public.corrective_actions%rowtype;
begin
  select ca.* into action from public.corrective_actions ca where ca.id = p_action for update;
  if not found or not public.can_manage_dispatch(action.mine_id)
    or action.status not in ('open', 'assigned', 'in_progress', 'overdue', 'rejected')
    or p_skill is null or char_length(btrim(p_skill)) > 60
    or p_shift is null or p_shift not in ('any', 'day', 'night')
    or p_timeout is null or p_timeout not between 1 and 1440
    or exists (select from public.dispatch_rounds where action_id = p_action and status = 'pending' and expires_at > now())
  then return false; end if;
  insert into public.dispatch_rules values (p_action, lower(btrim(p_skill)), p_shift, p_timeout)
    on conflict (action_id) do update set skill = excluded.skill, shift = excluded.shift, timeout_minutes = excluded.timeout_minutes;
  return true;
end;
$$;

create function public.save_dispatch_roster(p_action uuid, p_worker uuid, p_skills text, p_shift text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare action_mine uuid;
begin
  select ca.mine_id into action_mine from public.corrective_actions ca where ca.id = p_action;
  if not found or not public.can_manage_dispatch(action_mine) or not public.dispatch_worker_in_mine(p_worker, action_mine)
    or p_skills is null or char_length(p_skills) > 600
    or p_shift is null or p_shift not in ('any', 'day', 'night') then return false; end if;
  perform from public.profiles where id = p_worker and is_active for no key update;
  if not found then return false; end if;
  insert into public.dispatch_roster values (action_mine, p_worker,
    array(select distinct lower(btrim(s)) from unnest(string_to_array(p_skills, ',')) s where btrim(s) <> ''), p_shift)
    on conflict (mine_id, worker_id) do update set skills = excluded.skills, shift = excluded.shift;
  return true;
end;
$$;

create function public.reoffer_corrective_action(p_action uuid, p_due date) returns text
language plpgsql security definer set search_path = '' as $$
declare
  action public.corrective_actions%rowtype;
  current_round public.dispatch_rounds%rowtype;
  candidates uuid[];
begin
  select ca.* into action from public.corrective_actions ca where ca.id = p_action for update;
  if not found or not public.can_manage_dispatch(action.mine_id) or action.status <> 'open'
    or action.assigned_to is not null or p_due is null then return 'unavailable'; end if;
  select * into current_round from public.dispatch_rounds where action_id = p_action and status = 'pending';
  if found then
    if current_round.expires_at > now() then return 'already_offered'; end if;
    perform public.close_dispatch_round(current_round.id, 'expired');
  end if;
  select array(select distinct ra.profile_id from public.role_assignments ra
    where ra.mine_id = action.mine_id and public.dispatch_worker_in_mine(ra.profile_id, action.mine_id)
      and public.dispatch_worker_available(ra.profile_id, p_action)
      and not exists (select from public.dispatch_recipients d join public.dispatch_rounds r on r.id = d.round_id
        where d.worker_id = ra.profile_id and d.status = 'declined' and r.action_id = p_action))
  into candidates;
  if cardinality(candidates) = 0 then return 'no_available_workers'; end if;
  update public.corrective_actions set assigned_by = auth.uid(), due_date = p_due where id = p_action;
  insert into public.corrective_action_offers (action_id, recipient_id, expires_at)
    select p_action, candidate, now() from unnest(candidates) candidate;
  insert into public.notifications (recipient_id, title, body, priority, category, resource_type, resource_id, action_url)
    select candidate, 'New work offer', action.title, 'info', 'governance', 'corrective_action', p_action, '/corrective-actions'
    from unnest(candidates) candidate;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, mine_id, after)
    values (auth.uid(), 'corrective_action.offered', 'corrective_action', p_action, action.mine_id,
      jsonb_build_object('offer_count', cardinality(candidates), 'due_date', p_due));
  return 'offered';
end;
$$;

revoke execute on function public.can_manage_dispatch(uuid), public.track_dispatch_offer(),
  public.close_dispatch_round(bigint,text), public.sweep_dispatch_timeouts() from public, anon, authenticated;
revoke execute on function public.get_dispatch_board(uuid), public.list_dispatch_board(), public.save_dispatch_rules(uuid,text,text,integer),
  public.save_dispatch_roster(uuid,uuid,text,text), public.reoffer_corrective_action(uuid,date),
  public.decline_corrective_action_offer(uuid) from public, anon;
grant execute on function public.get_dispatch_board(uuid), public.list_dispatch_board(), public.save_dispatch_rules(uuid,text,text,integer),
  public.save_dispatch_roster(uuid,uuid,text,text), public.reoffer_corrective_action(uuid,date),
  public.decline_corrective_action_offer(uuid) to authenticated;
grant execute on function public.sweep_dispatch_timeouts() to service_role;

commit;
