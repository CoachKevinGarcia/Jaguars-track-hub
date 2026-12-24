-- Wednesday Dec 23, 2026: the workout every group did (Kevin's wording), with the makeup line under it.
-- Only a Wednesday row is added to each group's plan for the week of Dec 21. A plan that already has a Wednesday row is left alone. No other day or week is touched.
with nd(id) as (values ('sprint-2026-12-21'), ('hurdles-2026-12-21'), ('jumps-2026-12-21'), ('throws-2026-12-21'), ('distance-2026-12-21')),
w(r) as (select jsonb_build_object('days', 'Wed', 'hard', false, 'k', '', 'v',
  E'1\tPlyo push-ups 3x10\n2\tLateral raises 3x10\n3\tFront raises 3x10\n4\tRear delt flies 3x10\n5\tChest flies 3x10\n6\tBattle ropes 2x30 seconds\n7\tCore, your choice x3\n8\tHip mobility 90-90s\n9\tBent over rows 3x10\nOr make up Monday and Tuesday'))
insert into public.app_docs as d (collection, id, data)
  select 'plans', nd.id, jsonb_build_object('rows', jsonb_build_array(w.r)) from nd, w
  on conflict (collection, id) do update set data = jsonb_set(d.data, '{rows}', (d.data->'rows') || (excluded.data->'rows')), updated_at = now()
    where not (d.data->'rows' @> '[{"days":"Wed"}]');
select id, updated_at::text, jsonb_array_length(data->'rows') as n_rows,
  (select jsonb_agg(r->>'days' order by o) from jsonb_array_elements(data->'rows') with ordinality t(r, o)) as days,
  (select jsonb_agg(r) from jsonb_array_elements(data->'rows') r where r->>'days' = 'Wed') as wed
  from public.app_docs where collection = 'plans' and id like '%-2026-12-21' order by id;
