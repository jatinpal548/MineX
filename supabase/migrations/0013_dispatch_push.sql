begin;

create table public.dispatch_devices (
  token text primary key,
  profile_id uuid not null references public.profiles(id) on delete cascade
);
create index dispatch_devices_profile on public.dispatch_devices(profile_id);

create table public.dispatch_push_jobs (
  id bigint generated always as identity primary key,
  round_id bigint not null references public.dispatch_rounds(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  token text not null references public.dispatch_devices(token) on delete cascade,
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  finished_at timestamptz,
  unique (round_id, recipient_id, token)
);

alter table public.dispatch_devices enable row level security;
alter table public.dispatch_push_jobs enable row level security;
revoke all on public.dispatch_devices, public.dispatch_push_jobs from public, anon, authenticated;

create function public.set_dispatch_device(p_token text, p_enabled boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare actor uuid := auth.uid();
begin
  if actor is null or p_token is null or char_length(p_token) > 256
    or p_token !~ '^(ExpoPushToken|ExponentPushToken)\[[A-Za-z0-9_-]+\]$' then return; end if;
  if not p_enabled then
    delete from public.dispatch_devices where token = p_token and profile_id = actor;
  elsif exists (select from public.profiles where id = actor and is_active) then
    insert into public.dispatch_devices values (p_token, actor)
      on conflict (token) do update set profile_id = excluded.profile_id;
  end if;
end;
$$;

create function public.enqueue_dispatch_push() returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  if new.title = 'New work offer' and new.resource_type = 'corrective_action' then
    insert into public.dispatch_push_jobs(round_id, recipient_id, token)
    select r.id, new.recipient_id, dev.token from public.dispatch_rounds r
    join public.dispatch_recipients d on d.round_id = r.id and d.worker_id = new.recipient_id
    join public.dispatch_devices dev on dev.profile_id = d.worker_id
    where r.action_id = new.resource_id and r.status = 'pending' and d.status = 'pending'
    on conflict do nothing;
  end if;
  return new;
end;
$$;

create trigger enqueue_dispatch_push after insert on public.notifications
for each row execute function public.enqueue_dispatch_push();

create function public.claim_dispatch_push() returns table (id bigint, token text, attempts integer, expires_at timestamptz)
language sql security definer set search_path = '' as $$
  with pending as (
    select j.id, r.expires_at from public.dispatch_push_jobs j
    join public.dispatch_devices dev on dev.token = j.token and dev.profile_id = j.recipient_id
    join public.dispatch_rounds r on r.id = j.round_id
    join public.dispatch_recipients d on d.round_id = r.id and d.worker_id = j.recipient_id
    join public.corrective_actions ca on ca.id = r.action_id
    where j.finished_at is null and j.next_attempt_at <= now() and j.attempts < 5
      and d.status = 'pending' and r.status = 'pending' and r.expires_at > now()
      and ca.status = 'open' and ca.assigned_to is null
      and public.dispatch_worker_in_mine(j.recipient_id, ca.mine_id)
      and public.dispatch_worker_available(j.recipient_id, ca.id)
    order by j.id limit 100 for update of j skip locked
  )
  update public.dispatch_push_jobs j set attempts = j.attempts + 1, next_attempt_at = now() + interval '2 minutes'
    from pending where j.id = pending.id returning j.id, j.token, j.attempts, pending.expires_at;
$$;

create function public.finish_dispatch_push(p_job bigint, p_attempt integer, p_result text) returns void
language plpgsql security definer set search_path = '' as $$
declare finished public.dispatch_push_jobs%rowtype;
begin
  if p_result not in ('retry', 'sent', 'invalid_token', 'failed') or p_result is null then return; end if;
  update public.dispatch_push_jobs set
    finished_at = case when p_result = 'retry' and p_attempt < 5 then null else now() end
  where id = p_job and attempts = p_attempt and finished_at is null returning * into finished;
  if found and p_result = 'invalid_token' then
    delete from public.dispatch_devices where token = finished.token and profile_id = finished.recipient_id;
  end if;
end;
$$;

revoke execute on function public.set_dispatch_device(text,boolean) from public, anon;
grant execute on function public.set_dispatch_device(text,boolean) to authenticated;
revoke execute on function public.enqueue_dispatch_push(), public.claim_dispatch_push(),
  public.finish_dispatch_push(bigint,integer,text) from public, anon, authenticated;
grant execute on function public.claim_dispatch_push(), public.finish_dispatch_push(bigint,integer,text) to service_role;

commit;
