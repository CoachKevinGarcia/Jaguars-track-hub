-- Monday Dec 14, 2026: replace the Monday lines with what each group actually did (Kevin's wording). Other days untouched.
with nv(id, v) as (values
  ('sprint-2026-12-14',   E'1\t2-3 broad jumps\n2\t2-3 10m flys\n3\tRegular track practice'),
  ('jumps-2026-12-14',    E'1\t2-3 broad jumps\n2\t2-3 10m flys\n3\tRegular track practice'),
  ('hurdles-2026-12-14',  E'1\t2-3 broad jumps\n2\t2-3 10m flys\n3\tHurdle work with Coach Scott'),
  ('distance-2026-12-14', E'1\t2-3 broad jumps\n2\t2-3 10m flys\n3\t1.5 miles easy')
)
update public.app_docs d set data = jsonb_set(d.data, '{rows}', (
    select jsonb_agg(case when r->>'days' = 'Mon' then jsonb_set(r, '{v}', to_jsonb(nv.v)) else r end order by o)
    from jsonb_array_elements(d.data->'rows') with ordinality as t(r, o))), updated_at = now()
  from nv where d.collection = 'plans' and d.id = nv.id;
select id, updated_at, (select jsonb_agg(r) from jsonb_array_elements(data->'rows') r where r->>'days' = 'Mon') as mon, jsonb_array_length(data->'rows') as n
  from public.app_docs where collection = 'plans' and id like '%-2026-12-14' order by id;
