-- Tuesday Dec 22, 2026 (Kevin, Dec 23): a Tuesday row for Sprints, Hurdles and Throws, and Distance off Mon, Tue and Wed.
-- A plan that already has a Tuesday row is left alone. Jumps, Relays, Monday, Wednesday (except Distance's) and every other week are untouched.
with nd(id, v) as (values
  ('sprint-2026-12-21', E'1\tWorkout with Coach Kevin\n2\tPop-ups\n3\tTriple jump introduction'),
  ('hurdles-2026-12-21', E'1\tWorkout with Coach Scott'),
  ('throws-2026-12-21', E'1\t3x3 broad jumps'))
update public.app_docs d set data = jsonb_set(d.data, '{rows}', (
    select jsonb_agg(x.r order by array_position(array['Mon','Tue','Wed','Thu','Fri','Sat','Sun'], x.r->>'days'), x.o)
    from (select r, o from jsonb_array_elements(d.data->'rows') with ordinality as t(r, o)
          union all select jsonb_build_object('days', 'Tue', 'hard', false, 'k', 'Workout', 'v', nd.v), 1000) x)), updated_at = now()
  from nd where d.collection = 'plans' and d.id = nd.id and not (d.data->'rows' @> '[{"days":"Tue"}]');
-- Distance: Monday stays as it was (No practice); Tuesday and Wednesday read No practice too. Thursday and Friday are already off for everybody.
update public.app_docs d set data = jsonb_set(d.data, '{rows}', (
    select jsonb_agg(x.r order by array_position(array['Mon','Tue','Wed','Thu','Fri','Sat','Sun'], x.r->>'days'), x.o)
    from (select r, o from jsonb_array_elements(d.data->'rows') with ordinality as t(r, o) where r->>'days' not in ('Tue', 'Wed')
          union all select jsonb_build_object('days', dd, 'hard', false, 'k', 'No practice', 'v', ''), 1000 from unnest(array['Tue', 'Wed']) dd) x)), updated_at = now()
  where d.collection = 'plans' and d.id = 'distance-2026-12-21';
select 'plan' as kind, d.id, d.updated_at::text, d.data,
  not exists (select 1 from public.profiles p where p.role = 'athlete' and length(trim(p.first_name)) > 2 and d.data::text ~* ('\m' || regexp_replace(trim(p.first_name), '([^[:alnum:] ])', '\\\1', 'g') || '\M')) as no_roster_first_name_in_it
  from public.app_docs d where d.collection = 'plans' and d.id like '%-2026-12-21'
union all select 'tests', id, updated_at::text, to_jsonb(1), null from public.app_docs where collection = 'tests' and id >= '2026-12-21'
order by 1, 2;
