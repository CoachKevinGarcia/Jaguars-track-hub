-- Wednesday Dec 23, 2026: same nine exercises in Kevin's new order (grouped by muscle), makeup line still under them.
-- Only a Wednesday row that still holds the first order changes. Sets, reps, the session name and every other day or week are untouched.
with o(old, new) as (values (
  E'1\tPlyo push-ups 3x10\n2\tLateral raises 3x10\n3\tFront raises 3x10\n4\tRear delt flies 3x10\n5\tChest flies 3x10\n6\tBattle ropes 2x30 seconds\n7\tCore, your choice x3\n8\tHip mobility 90-90s\n9\tBent over rows 3x10\nOr make up Monday and Tuesday',
  E'1\tPlyo push-ups 3x10\n2\tChest flies 3x10\n3\tBent over rows 3x10\n4\tFront raises 3x10\n5\tRear delt flies 3x10\n6\tLateral raises 3x10\n7\tBattle ropes 2x30 seconds\n8\tCore, your choice x3\n9\tHip mobility 90-90s\nOr make up Monday and Tuesday'))
update public.app_docs d set data = jsonb_set(d.data, '{rows}', (
    select jsonb_agg(case when r->>'days' = 'Wed' and r->>'v' = o.old then jsonb_set(r, '{v}', to_jsonb(o.new)) else r end order by n)
    from jsonb_array_elements(d.data->'rows') with ordinality as t(r, n))), updated_at = now()
  from o where d.collection = 'plans' and d.id like '%-2026-12-21'
    and exists (select 1 from jsonb_array_elements(d.data->'rows') r where r->>'days' = 'Wed' and r->>'v' = o.old);
select id, updated_at::text, jsonb_array_length(data->'rows') as n_rows, r->>'k' as k, r->>'v' as wed
  from public.app_docs, jsonb_array_elements(data->'rows') r where collection = 'plans' and id like '%-2026-12-21' and r->>'days' = 'Wed' order by id;
