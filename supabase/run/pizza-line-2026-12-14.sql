-- Friday Dec 18: reword the pizza party line in every group's plan for the week of Dec 14. Nothing else changes.
update public.app_docs d set data = jsonb_set(d.data, '{rows}',
  (select jsonb_agg(case when r->>'days' = 'Fri' then jsonb_set(r, '{v}', to_jsonb(replace(r->>'v', E'\tPizza party', E'\tPizza Party for those who participated throughout the week'))) else r end order by n)
   from jsonb_array_elements(d.data->'rows') with ordinality t(r, n))), updated_at = now()
where d.collection = 'plans' and d.id like '%-2026-12-14' and d.data->'rows' @> '[{"days":"Fri"}]';
select id, r->>'v' as friday from public.app_docs, jsonb_array_elements(data->'rows') r where collection = 'plans' and id like '%-2026-12-14' and r->>'days' = 'Fri' order by id;
