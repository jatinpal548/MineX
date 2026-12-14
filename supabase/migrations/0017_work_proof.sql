begin;

alter table public.corrective_actions
  add column proof_prompt text,
  add column proof_checks text[] not null default '{}';

create table public.work_proof_attempts (
  id uuid primary key default gen_random_uuid(),
  action_id uuid not null references public.corrective_actions(id) on delete cascade,
  worker_id uuid not null references public.profiles(id),
  code text not null default upper(left(replace(gen_random_uuid()::text, '-', ''), 8)),
  issued_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default clock_timestamp() + interval '10 minutes',
  superseded_at timestamptz,
  submitted_at timestamptz,
  reviewed_at timestamptz,
  reviewer_id uuid references public.profiles(id),
  decision text check (decision in ('approved', 'new_proof', 'rework')),
  results text[],
  code_visible boolean,
  reason text
);
create index work_proof_action_history on public.work_proof_attempts (action_id, issued_at desc);
create unique index work_proof_pending_review on public.work_proof_attempts (action_id)
  where submitted_at is not null and reviewed_at is null;

alter table public.work_proof_attempts enable row level security;
revoke all on public.work_proof_attempts from public, anon, authenticated;
grant select on public.work_proof_attempts to authenticated;
create policy work_proof_attempt_read on public.work_proof_attempts for select to authenticated
  using (exists (
    select 1 from public.corrective_actions ca where ca.id = action_id
      and (ca.assigned_to = auth.uid() or public.can_manage_dispatch(ca.mine_id))
  ));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('work-proof', 'work-proof', false, 5242880, array['image/jpeg']);

create policy work_proof_photo_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'work-proof' and exists (
    select 1 from public.work_proof_attempts a
    join public.corrective_actions ca on ca.id = a.action_id
    where name = a.id::text || '.jpg' and a.worker_id = auth.uid()
      and ca.assigned_to = auth.uid()
      and ca.status in ('assigned', 'in_progress', 'rejected', 'overdue')
      and a.submitted_at is null and a.superseded_at is null and a.expires_at > clock_timestamp()
  ));
create policy work_proof_photo_read on storage.objects for select to authenticated
  using (bucket_id = 'work-proof' and exists (
    select 1 from public.work_proof_attempts a
    where name = a.id::text || '.jpg'
      and (a.submitted_at is not null or a.worker_id = auth.uid())
  ));

create function public.guard_work_proof() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      if new.proof_prompt is not null or cardinality(new.proof_checks) > 0 then
        raise exception 'Use the work proof setup form.';
      end if;
    elsif new.proof_prompt is distinct from old.proof_prompt or new.proof_checks is distinct from old.proof_checks then
      raise exception 'Use the work proof setup form.';
    elsif old.proof_prompt is not null and (
      (new.status is distinct from old.status and
        (new.status in ('submitted', 'verified', 'closed', 'rejected')
         or old.status in ('submitted', 'verified', 'closed')))
      or new.verified_by is distinct from old.verified_by
      or new.verified_at is distinct from old.verified_at
      or new.closed_at is distinct from old.closed_at
      or new.submitted_at is distinct from old.submitted_at
      or new.rejection_reason is distinct from old.rejection_reason
    ) then
      raise exception 'Use the work proof workflow.';
    end if;
  end if;
  return new;
end;
$$;
create trigger enforce_work_proof before insert or update on public.corrective_actions
for each row execute function public.guard_work_proof();

create function public.configure_work_proof(p_action uuid, p_prompt text, p_checks text[])
returns void language plpgsql security definer set search_path = '' as $$
declare
  task public.corrective_actions;
begin
  select * into task from public.corrective_actions where id = p_action for update;
  if not found or not public.can_manage_dispatch(task.mine_id) then
    raise exception 'You cannot configure proof for this task.';
  end if;
  if task.status not in ('open', 'assigned', 'in_progress', 'rejected', 'overdue')
    or exists (select 1 from public.work_proof_attempts where action_id = p_action) then
    raise exception 'Proof requirements are locked when a worker starts verification.';
  end if;
  if p_prompt is null or char_length(btrim(p_prompt)) not between 3 and 500
    or p_checks is null or cardinality(p_checks) not between 1 and 6
    or exists (select 1 from unnest(p_checks) as c where c is null or char_length(btrim(c)) not between 3 and 160)
  then
    raise exception 'Enter a proof challenge and 1 to 6 checklist items.';
  end if;
  update public.corrective_actions set proof_prompt = btrim(p_prompt),
    proof_checks = array(select btrim(check_text) from unnest(p_checks) as check_text)
    where id = p_action;
end;
$$;

create function public.issue_work_proof(p_action uuid, p_replace boolean default false)
returns public.work_proof_attempts language plpgsql security definer set search_path = '' as $$
declare
  task public.corrective_actions;
  attempt public.work_proof_attempts;
begin
  select * into task from public.corrective_actions where id = p_action for update;
  if not found or auth.uid() is null or task.assigned_to is distinct from auth.uid()
    or not public.has_mine_scope(task.mine_id) or task.proof_prompt is null
    or task.status not in ('assigned', 'in_progress', 'rejected', 'overdue') then
    raise exception 'Proof is unavailable for this assignment.';
  end if;
  select * into attempt from public.work_proof_attempts
    where action_id = p_action and worker_id = auth.uid() and submitted_at is null
      and superseded_at is null and expires_at > clock_timestamp()
    order by issued_at desc limit 1;
  if found and not p_replace then return attempt; end if;

  update public.work_proof_attempts set superseded_at = clock_timestamp()
    where action_id = p_action and submitted_at is null and superseded_at is null;
  insert into public.work_proof_attempts (action_id, worker_id)
    values (p_action, auth.uid()) returning * into attempt;
  return attempt;
end;
$$;

create function public.submit_work_proof(p_action uuid, p_attempt uuid, p_code text, p_notes text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  task public.corrective_actions;
  attempt public.work_proof_attempts;
begin
  select * into task from public.corrective_actions where id = p_action for update;
  if not found or auth.uid() is null or task.assigned_to is distinct from auth.uid()
    or not public.has_mine_scope(task.mine_id) or task.proof_prompt is null then
    raise exception 'You cannot submit proof for this task.';
  end if;
  select * into attempt from public.work_proof_attempts where id = p_attempt and action_id = p_action;
  if not found or attempt.worker_id is distinct from auth.uid() or attempt.code is distinct from p_code then
    raise exception 'The proof code does not match this assignment.';
  end if;
  if attempt.submitted_at is not null then return; end if;
  if attempt.superseded_at is not null or attempt.expires_at <= clock_timestamp()
    or task.status not in ('assigned', 'in_progress', 'rejected', 'overdue') then
    raise exception 'This code has expired or been replaced. Start a new proof attempt.';
  end if;
  if char_length(coalesce(p_notes, '')) > 2000 then raise exception 'Use up to 2000 characters for notes.'; end if;
  if not exists (select 1 from storage.objects
    where bucket_id = 'work-proof' and name = p_attempt::text || '.jpg'
      and owner_id = auth.uid()::text) then
    raise exception 'Capture and upload a proof photo first.';
  end if;

  update public.work_proof_attempts set submitted_at = clock_timestamp() where id = p_attempt;
  update public.corrective_actions set status = 'submitted', submitted_at = clock_timestamp(),
    closure_notes = nullif(btrim(p_notes), ''), rejection_reason = null where id = p_action;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, mine_id, after)
    values (auth.uid(), 'corrective_action.proof_submitted', 'corrective_action', p_action, task.mine_id,
      jsonb_build_object('attempt_id', p_attempt));
  if task.assigned_by is not null and task.assigned_by <> auth.uid() then
    insert into public.notifications (recipient_id, title, body, category, resource_type, resource_id, action_url)
      values (task.assigned_by, 'Work proof ready for review', task.title, 'governance',
        'corrective_action', p_action, '/corrective-actions/' || p_action::text);
  end if;
end;
$$;

create function public.review_work_proof(
  p_action uuid, p_attempt uuid, p_decision text, p_results text[], p_code_visible boolean, p_reason text
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  task public.corrective_actions;
  attempt public.work_proof_attempts;
  review_note text := nullif(btrim(p_reason), '');
  review_time timestamptz := clock_timestamp();
begin
  select * into task from public.corrective_actions where id = p_action for update;
  if not found or not public.can_manage_dispatch(task.mine_id) or task.assigned_to = auth.uid() then
    raise exception 'An authorized reviewer other than the assignee must review this proof.';
  end if;
  select * into attempt from public.work_proof_attempts
    where id = p_attempt and action_id = p_action and submitted_at is not null;
  if not found or attempt.reviewed_at is not null or task.status <> 'submitted'
    or attempt.worker_id is distinct from task.assigned_to then
    raise exception 'This proof attempt is no longer awaiting review.';
  end if;
  if p_decision is null or p_decision not in ('approved', 'new_proof', 'rework')
    or p_code_visible is null or p_results is null
    or cardinality(p_results) <> cardinality(task.proof_checks)
    or exists (select 1 from unnest(p_results) as r where r is null or r not in ('pass', 'fail', 'unclear'))
    or char_length(review_note) > 2000 then
    raise exception 'Complete the checklist before recording a decision.';
  end if;
  if p_decision = 'approved' and (not p_code_visible or not ('pass' = all(p_results))) then
    raise exception 'Approval requires a matching visible code and all checklist items passed.';
  elsif p_decision <> 'approved' and (review_note is null or char_length(review_note) < 3) then
    raise exception 'Explain what the worker needs to provide or fix.';
  end if;

  update public.work_proof_attempts set reviewed_at = review_time, reviewer_id = auth.uid(),
    decision = p_decision, results = p_results, code_visible = p_code_visible, reason = review_note
    where id = p_attempt;
  if p_decision = 'approved' then
    update public.corrective_actions set status = 'verified', verified_by = auth.uid(),
      verified_at = review_time, closed_at = review_time, rejection_reason = null where id = p_action;
  else
    update public.corrective_actions set status = 'rejected',
      rejection_reason = (case p_decision when 'new_proof' then 'New proof requested: ' else 'Rework requested: ' end) || review_note
      where id = p_action;
  end if;
  insert into public.audit_logs (actor_id, action, entity_type, entity_id, mine_id, after)
    values (auth.uid(), 'corrective_action.proof_reviewed', 'corrective_action', p_action, task.mine_id,
      jsonb_build_object('attempt_id', p_attempt, 'decision', p_decision, 'results', p_results, 'reason', review_note));
  insert into public.notifications (recipient_id, title, body, category, resource_type, resource_id, action_url)
    values (attempt.worker_id, case p_decision when 'approved' then 'Work proof approved'
      when 'new_proof' then 'New work proof requested' else 'Corrective action rework requested' end,
      coalesce(review_note, task.title), 'governance', 'corrective_action', p_action, '/corrective-actions/' || p_action::text);
end;
$$;

revoke execute on function public.guard_work_proof() from public, anon, authenticated;
revoke execute on function public.configure_work_proof(uuid, text, text[]),
  public.issue_work_proof(uuid, boolean), public.submit_work_proof(uuid, uuid, text, text),
  public.review_work_proof(uuid, uuid, text, text[], boolean, text) from public, anon;
grant execute on function public.configure_work_proof(uuid, text, text[]),
  public.issue_work_proof(uuid, boolean), public.submit_work_proof(uuid, uuid, text, text),
  public.review_work_proof(uuid, uuid, text, text[], boolean, text) to authenticated;

commit;
