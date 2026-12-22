-- Monday Dec 21, 2026: what each group did (Kevin's wording). Only a Monday row per group; no other day or week is touched.
-- The athlete's first name on the Sprints plan is read from the roster, so it is not written in this file, and it is masked in the read-back.
with nm as (select first_name as n from public.profiles where id::text like '399e4b6b%' and md5(lower(trim(first_name))) = '4aa753c6e24bf9c5cd836b317f6b0f31'),
nd(id, v, k) as (
  select 'sprint-2026-12-21', E'1\tPlyometric series with hurdle hops\n2\tSled push and sled pull series\n3\tAcceleration series, push-up start or block start\n4\t' || nm.n || ': 27-second drill, 156 meters', '' from nm
  union all select 'hurdles-2026-12-21', E'1\tPlyometric series with hurdle hops\n2\tSled push and sled pull series\n3\tAcceleration series, block start\n4\tHurdles with Coach Scott', ''
  union all select 'jumps-2026-12-21', E'1\tPlyometric series with hurdle hops\n2\tSled push and sled pull series\n3\tJumps introduction: pop-ups with Coach Kevin', ''
  union all select 'throws-2026-12-21', E'1\tPlyometric series with hurdle hops\n2\tSled push and sled pull series\n3\tExtra plyos', ''
  union all select 'distance-2026-12-21', '', 'No practice'
)
insert into public.app_docs (collection, id, data)
  select 'plans', id, jsonb_build_object('rows', jsonb_build_array(jsonb_build_object('days', 'Mon', 'hard', false, 'k', k, 'v', v))) from nd
  on conflict (collection, id) do nothing;
select 'plan' as kind, d.id, d.updated_at::text, replace(d.data::text, (select first_name from public.profiles where id::text like '399e4b6b%'), '(first name)')::jsonb as data
  from public.app_docs d where d.collection = 'plans' and d.id like '%-2026-12-21'
union all select 'name-on-sprint', 'sprint-2026-12-21', '', to_jsonb(d.data->'rows'->0->>'v' like E'%\n4\t' || (select first_name from public.profiles where id::text like '399e4b6b%') || ': 27-second drill, 156 meters')
  from public.app_docs d where d.collection = 'plans' and d.id = 'sprint-2026-12-21'
union all select 'plan-ids', 'all', '', to_jsonb(array_agg(id order by id)) from public.app_docs where collection='plans' and right(id,10) >= '2026-12-14'
union all select 'tests', id, updated_at::text, to_jsonb(1) from public.app_docs where collection='tests' and id >= '2026-12-21'
order by 1, 2;
