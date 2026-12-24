-- Week of Dec 21, 2026 (Kevin, Dec 23): Tuesday's three lines move from Sprints to Jumps, Sprints' Tuesday reads like Hurdles', and Distance gets an optional Saturday.
-- Each step only runs on the state it expects. Hurdles, Throws, Relays, every other day and every other week are untouched.
-- Jumps: a Tuesday row with the lines Sprints' Tuesday holds (only if Jumps has no Tuesday row yet).
update public.app_docs d set data = jsonb_set(d.data, '{rows}', (
    select jsonb_agg(x.r order by array_position(array['Mon','Tue','Wed','Thu','Fri','Sat','Sun'], x.r->>'days'), x.o)
    from (select r, o from jsonb_array_elements(d.data->'rows') with ordinality as t(r, o)
          union all select jsonb_build_object('days', 'Tue', 'hard', false, 'k', 'Workout', 'v', E'1\tWorkout with Coach Kevin\n2\tPop-ups\n3\tTriple jump introduction'), 1000) x)), updated_at = now()
  where d.collection = 'plans' and d.id = 'jumps-2026-12-21' and not (d.data->'rows' @> '[{"days":"Tue"}]');
-- Sprints: the Tuesday row's lines become the one line Hurdles' Tuesday has (only if it still holds the three lines).
update public.app_docs d set data = jsonb_set(d.data, '{rows}', (
    select jsonb_agg(case when r->>'days' = 'Tue' and r->>'v' = E'1\tWorkout with Coach Kevin\n2\tPop-ups\n3\tTriple jump introduction'
                          then jsonb_set(r, '{v}', to_jsonb(E'1\tWorkout with Coach Scott'::text)) else r end order by o)
    from jsonb_array_elements(d.data->'rows') with ordinality as t(r, o))), updated_at = now()
  where d.collection = 'plans' and d.id = 'sprint-2026-12-21'
    and exists (select 1 from jsonb_array_elements(d.data->'rows') r where r->>'days' = 'Tue' and r->>'v' = E'1\tWorkout with Coach Kevin\n2\tPop-ups\n3\tTriple jump introduction');
-- Distance: an optional Saturday, in the same form as earlier optional Saturdays (only if Distance has no Saturday row yet).
update public.app_docs d set data = jsonb_set(d.data, '{rows}', (d.data->'rows') ||
    jsonb_build_array(jsonb_build_object('days', 'Sat', 'hard', false, 'home', true, 'opt', true, 'k', 'Optional', 'mi', jsonb_build_array(3, 3), 'v', E'1\t3 miles'))), updated_at = now()
  where d.collection = 'plans' and d.id = 'distance-2026-12-21' and not (d.data->'rows' @> '[{"days":"Sat"}]');
select 'plan' as kind, d.id, d.updated_at::text, d.data,
  not exists (select 1 from public.profiles p where p.role = 'athlete' and length(trim(p.first_name)) > 2 and d.data::text ~* ('\m' || regexp_replace(trim(p.first_name), '([^[:alnum:] ])', '\\\1', 'g') || '\M')) as no_roster_first_name_in_it
  from public.app_docs d where d.collection = 'plans' and d.id like '%-2026-12-21'
order by 1, 2;
