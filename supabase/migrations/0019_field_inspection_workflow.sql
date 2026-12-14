begin;

alter table public.inspection_checklist_items
  add column condition_on_sort_order integer;
alter table public.evidence add column location_captured_at timestamptz;
alter table public.observations
  add column photo_exception text
  check (photo_exception is null or char_length(btrim(photo_exception)) between 10 and 500);

insert into public.inspection_templates (id, name, description, version)
values ('edc4ab71-05f7-4f24-9025-fb5649aa0031', 'Coal Mine Operational Safety Round',
  'Category-based surface and underground checks. Use the approved site plans and procedures when determining applicability and acceptance.', 1);

insert into public.inspection_checklist_items
  (template_id, sort_order, section, prompt, condition_on_sort_order, is_mandatory)
select 'edc4ab71-05f7-4f24-9025-fb5649aa0031'::uuid, q.order_no, q.category, q.prompt, q.parent_no, true
from (values
  (1, 'Electrical safety', 'Are switchgear enclosures closed, interlocks operational, and danger notices visible?', null),
  (2, 'Electrical safety', 'Are trailing cables protected from damage, with intact insulation and approved terminations?', null),
  (3, 'Electrical safety', 'Are isolation, lockout and proof of de-energisation documented for maintenance in progress?', null),
  (4, 'Electrical safety', 'Has the failed control been isolated or made safe and reported to the shift supervisor?', 1),
  (11, 'Fire safety', 'Are in-date extinguishers accessible at electrical rooms, fuelling points and belt drives?', null),
  (12, 'Fire safety', 'Are conveyor fire detection and suppression systems available and inspection logs current?', null),
  (13, 'Fire safety', 'Are oil leaks, coal accumulations and ignition sources controlled around hot surfaces?', null),
  (14, 'Fire safety', 'Has the failed control been isolated or made safe and reported to the shift supervisor?', 11),
  (21, 'Machinery and equipment', 'Are guards fitted to conveyor drives, pulleys, couplings and exposed moving parts?', null),
  (22, 'Machinery and equipment', 'Have emergency stops and pull-cord switches passed the required pre-use checks?', null),
  (23, 'Machinery and equipment', 'Are brakes, alarms and steering defects recorded and affected equipment isolated?', null),
  (24, 'Machinery and equipment', 'Has the failed control been isolated or made safe and reported to the shift supervisor?', 21),
  (31, 'Personal protective equipment (PPE)', 'Are approved helmets, cap lamps and protective footwear issued, serviceable and worn?', null),
  (32, 'Personal protective equipment (PPE)', 'Do workers have the respirators, hearing protection and eye protection specified for the task?', null),
  (33, 'Personal protective equipment (PPE)', 'Where required, are self-rescuers issued, inspected and carried correctly?', null),
  (34, 'Personal protective equipment (PPE)', 'Has the failed control been isolated or made safe and reported to the shift supervisor?', 31),
  (41, 'Ventilation and air quality', 'Are fan operating records and airflow measurements within the approved ventilation plan?', null),
  (42, 'Ventilation and air quality', 'Are stoppings, doors, regulators and auxiliary ducting intact and unobstructed?', null),
  (43, 'Ventilation and air quality', 'Are alarms and withdrawal arrangements understood where ventilation can be interrupted?', null),
  (44, 'Ventilation and air quality', 'Has the failed control been isolated or made safe and reported to the shift supervisor?', 41),
  (51, 'Dust and gas monitoring', 'Are methane, oxygen and other required gas measurements recorded at the designated points?', null),
  (52, 'Dust and gas monitoring', 'Are gas detectors bump-tested and within calibration before use?', null),
  (53, 'Dust and gas monitoring', 'Are sprays, dust collectors and dust-control measures working at cutting and transfer points?', null),
  (54, 'Dust and gas monitoring', 'Has the failed control been isolated or made safe and reported to the shift supervisor?', 51),
  (61, 'Structural and roof safety', 'Do roof and rib supports match the approved support plan in active workings?', null),
  (62, 'Structural and roof safety', 'Are loose strata, roof falls or unstable highwall sections barricaded and reported?', null),
  (63, 'Structural and roof safety', 'Are strata monitoring records current and all trigger-action responses documented?', null),
  (64, 'Structural and roof safety', 'Has the failed control been isolated or made safe and reported to the shift supervisor?', 61),
  (71, 'Emergency preparedness', 'Are escapeways marked, passable and consistent with the current emergency plan?', null),
  (72, 'Emergency preparedness', 'Are communications, refuge facilities and first-aid supplies accessible and checked?', null),
  (73, 'Emergency preparedness', 'Are emergency contacts, muster arrangements and rescue procedures available to the shift?', null),
  (74, 'Emergency preparedness', 'Has the failed control been isolated or made safe and reported to the shift supervisor?', 71),
  (81, 'Transportation and haulage', 'Are pedestrian routes separated from haul roads and mobile equipment by effective controls?', null),
  (82, 'Transportation and haulage', 'Are berms, signage, visibility and road surface suitable for the haul fleet?', null),
  (83, 'Transportation and haulage', 'Are haulage signals and safeguards functioning on the sections inspected?', null),
  (84, 'Transportation and haulage', 'Has the failed control been isolated or made safe and reported to the shift supervisor?', 81),
  (91, 'Environmental compliance', 'Are drains, silt traps and water treatment controls available and maintained?', null),
  (92, 'Environmental compliance', 'Are fuel and oil stores bunded and spill response materials ready?', null),
  (93, 'Environmental compliance', 'Are dust suppression and monitoring logs current for roads, stockpiles and transfer points?', null),
  (94, 'Environmental compliance', 'Has the failed control been isolated or made safe and reported to the shift supervisor?', 91),
  (101, 'Worker safety and welfare', 'Are workers inducted and authorised for assigned high-risk tasks?', null),
  (102, 'Worker safety and welfare', 'Are drinking water, sanitation, rest facilities and first aid accessible for the shift?', null),
  (103, 'Worker safety and welfare', 'Are shift handovers recording significant hazards and outstanding controls?', null),
  (104, 'Worker safety and welfare', 'Has the failed control been isolated or made safe and reported to the shift supervisor?', 101),
  (111, 'Housekeeping and operational safety', 'Are walkways, access platforms and exits clear of spills, material and trip hazards?', null),
  (112, 'Housekeeping and operational safety', 'Are materials stacked securely and waste removed from operating areas?', null),
  (113, 'Housekeeping and operational safety', 'Are barricades and signs in place around restricted areas and work in progress?', null),
  (114, 'Housekeeping and operational safety', 'Has the failed control been isolated or made safe and reported to the shift supervisor?', 111)
) as q(order_no, category, prompt, parent_no);

create function public.validate_inspection_submission() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.status <> 'in_progress' or new.status <> 'submitted' then return new; end if;

  if exists (
    select 1 from public.inspection_checklist_items as template_item
    left join public.inspection_items as answer
      on answer.inspection_id = new.id and answer.checklist_item_id = template_item.id
    where template_item.template_id = new.template_id
      and template_item.is_mandatory and answer.response is null
      and (template_item.condition_on_sort_order is null or exists (
        select 1 from public.inspection_items as parent
        join public.inspection_checklist_items as parent_template on parent_template.id = parent.checklist_item_id
        where parent.inspection_id = new.id and parent_template.template_id = new.template_id
          and parent_template.sort_order = template_item.condition_on_sort_order and parent.response = 'not_ok'
      ))
  ) then raise exception 'Answer every applicable required check before submitting.'; end if;

  if exists (
    select 1 from public.inspection_items as answer
    left join public.inspection_checklist_items as template_item on template_item.id = answer.checklist_item_id
    where answer.inspection_id = new.id and answer.response = 'not_ok'
      and (template_item.condition_on_sort_order is null or exists (
        select 1 from public.inspection_items as parent
        where parent.inspection_id = new.id and parent.sort_order = template_item.condition_on_sort_order
          and parent.response = 'not_ok'
      ))
      and not exists (
        select 1 from public.observations as finding
        where finding.inspection_id = new.id and finding.inspection_item_id = answer.id
          and (finding.photo_exception is not null or exists (
            select 1 from public.evidence as photo
            where photo.observation_id = finding.id and photo.mine_id = new.mine_id
              and photo.evidence_type = 'photo' and not photo.is_simulated
          ))
      )
  ) then raise exception 'Every failed check needs a finding and photo or a documented photography exception.'; end if;

  update public.observations as finding set status = 'action_required'
  from public.inspection_items as answer
  left join public.inspection_checklist_items as template_item on template_item.id = answer.checklist_item_id
  where finding.inspection_id = new.id and finding.inspection_item_id = answer.id
    and answer.inspection_id = new.id and answer.response = 'not_ok' and finding.status = 'open'
    and (template_item.condition_on_sort_order is null or exists (
      select 1 from public.inspection_items as parent
      where parent.inspection_id = new.id and parent.sort_order = template_item.condition_on_sort_order
        and parent.response = 'not_ok'
    ));
  return new;
end;
$$;

create trigger validate_inspection_submission
before update of status on public.inspections
for each row execute function public.validate_inspection_submission();

alter table public.work_proof_attempts
  add column photo_captured_at timestamptz,
  add column gps_latitude double precision,
  add column gps_longitude double precision,
  add column location_accuracy_m double precision,
  add column location_captured_at timestamptz;

create function public.submit_work_proof_with_capture(
  p_action uuid, p_attempt uuid, p_code text, p_notes text,
  p_photo_at timestamptz, p_lat double precision, p_lng double precision,
  p_accuracy double precision, p_fix_at timestamptz
) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.submit_work_proof(p_action, p_attempt, p_code, p_notes);
  if p_photo_at is not null then
    update public.work_proof_attempts set photo_captured_at = p_photo_at,
      gps_latitude = case when p_fix_at is not null and p_lat between -90 and 90 and p_lng between -180 and 180 then p_lat end,
      gps_longitude = case when p_fix_at is not null and p_lat between -90 and 90 and p_lng between -180 and 180 then p_lng end,
      location_accuracy_m = case when p_fix_at is not null and p_accuracy >= 0 then p_accuracy end,
      location_captured_at = p_fix_at
      where id = p_attempt and action_id = p_action and worker_id = auth.uid()
        and photo_captured_at is null and reviewed_at is null;
  end if;
end;
$$;

revoke execute on function public.submit_work_proof_with_capture(uuid, uuid, text, text, timestamptz, double precision, double precision, double precision, timestamptz) from public, anon;
grant execute on function public.submit_work_proof_with_capture(uuid, uuid, text, text, timestamptz, double precision, double precision, double precision, timestamptz) to authenticated;

do $publication$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime' and not puballtables) then
    if not exists (select 1 from pg_catalog.pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'work_proof_attempts') then
      alter publication supabase_realtime add table public.work_proof_attempts;
    end if;
  end if;
end;
$publication$;

commit;
