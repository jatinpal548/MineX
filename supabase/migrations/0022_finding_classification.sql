-- 0022: automatic finding classification for smart assignment.
--
-- Every finding (observation) gets a meaningful category and the trade (required_skill) needed to
-- fix it, derived deterministically from the failed checklist section/prompt, title, category and
-- description. No AI dependency. The manager can still override the trade with set_finding_skill();
-- an explicitly confirmed trade is never overwritten.

insert into public.dispatch_skills (code, label) values
  ('geotechnical', 'Geotechnical / ground control'),
  ('ventilation', 'Ventilation & gas'),
  ('environmental', 'Environment & dust control')
on conflict (code) do update set label = excluded.label;
update public.dispatch_skills set label = 'Electrical' where code = 'electrical';
update public.dispatch_skills set label = 'Machinery & mechanical' where code = 'mechanical';
update public.dispatch_skills set label = 'Safety & housekeeping' where code = 'general-safety';

create or replace function public.classify_finding_text(p_text text)
returns table (category text, skill text)
language sql immutable set search_path = '' as $$
  with t as (select lower(coalesce(p_text, '')) as s)
  select c.category, c.skill from t, lateral (
    select * from (values
      (1, 'Electrical',       'electrical',     '(electric|panel|cable|earthing|earthed|elcb|lock-?out|isolation|interlock|substation|\mht\M|\mlt\M|wiring|transformer|spark|switchgear)'),
      (2, 'Geotechnical',     'geotechnical',   '(highwall|slope|bench|crack|overhang|boulder|berm|strata|roof|ground|subsid|collapse|landslide|dump stability|haul road width)'),
      (3, 'Ventilation',      'ventilation',    '(ventilat|\mfan\M|methane|\mgas\M|oxygen|airflow|air flow|\mco\M)'),
      (4, 'Machinery',        'mechanical',     '(hemm|dumper|shovel|machine|equipment|brake|guard|conveyor|pulley|hydraulic|reverse alarm|seat ?belt|vehicle|tyre|engine|leak|chassis|boom)'),
      (5, 'Environmental',    'environmental',  '(dust|sprinkler|tanker|water|drain|discharge|pond|noise|oil|scrap|plantation|green belt|emission|air quality|pm10)'),
      (6, 'Safety equipment', 'general-safety', '(ppe|helmet|shoe|hi-?vis|goggle|glove|ear protection|extinguisher|first-?aid|rescue|emergency|assembly point|edge protection|barricad)'),
      (7, 'Housekeeping',     'general-safety', '(walkway|spillage|obstruct|trip|housekeeping|spoil|loose material|access route)'),
      (8, 'Compliance',       'general-safety', '(permit|\msop\M|register|danger board|signage|shock-treatment|display|logbook|pre-shift)')
    ) as r(rank, category, skill, pattern)
    where t.s ~ r.pattern
    union all select 99, 'Safety', 'general-safety', ''
    order by 1 limit 1
  ) c;
$$;

create or replace function public.auto_classify_finding()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  item_text text := '';
  result record;
begin
  -- A trade confirmed by a manager (set_finding_skill) is never overwritten.
  if tg_op = 'UPDATE' and old.required_skill is not null then return new; end if;
  if new.required_skill is not null then return new; end if;

  if new.inspection_item_id is not null then
    select coalesce(ii.section, '') || ' ' || coalesce(ii.prompt, '') into item_text
    from public.inspection_items ii where ii.id = new.inspection_item_id;
  end if;

  -- The failed checklist item (section + prompt) is the most reliable signal; free text only
  -- decides when the item alone does not.
  select * into result from public.classify_finding_text(item_text);
  if coalesce(item_text, '') = '' or result.category = 'Safety' then
    select * into result from public.classify_finding_text(
      concat_ws(' ', item_text, new.title, new.category, new.description));
  end if;
  new.required_skill := result.skill;
  new.category := result.category;
  return new;
end;
$$;

-- "zz_" so it runs after protect_observation_trade (BEFORE triggers fire in name order): the
-- guard still sees the client's own values, then classification fills the trade.
drop trigger if exists zz_auto_classify_finding on public.observations;
create trigger zz_auto_classify_finding
  before insert or update of title, category, description, inspection_item_id on public.observations
  for each row execute function public.auto_classify_finding();

revoke execute on function public.auto_classify_finding() from public, anon, authenticated;
grant execute on function public.classify_finding_text(text) to authenticated;

-- Backfill findings that have no trade yet.
update public.observations o set title = o.title where o.required_skill is null;
