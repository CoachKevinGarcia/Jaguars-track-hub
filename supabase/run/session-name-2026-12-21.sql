-- Week of Dec 21, 2026: the Monday and Wednesday rows that had no session name are named "Workout" (Kevin, Dec 23).
-- Only blank names on Mon and Wed change. "No practice" rows, the lines under each day, and every other day or week are untouched.
update public.app_docs d set data = jsonb_set(d.data, '{rows}', (
    select jsonb_agg(case when r->>'days' in ('Mon', 'Wed') and coalesce(r->>'k', '') = '' then jsonb_set(r, '{k}', to_jsonb('Workout'::text)) else r end order by o)
    from jsonb_array_elements(d.data->'rows') with ordinality as t(r, o))), updated_at = now()
  where d.collection = 'plans' and d.id like '%-2026-12-21'
    and exists (select 1 from jsonb_array_elements(d.data->'rows') r where r->>'days' in ('Mon', 'Wed') and coalesce(r->>'k', '') = '');
select id, updated_at::text, jsonb_array_length(data->'rows') as n_rows,
  (select jsonb_agg(jsonb_build_object('days', r->>'days', 'k', r->>'k', 'lines', array_length(string_to_array(r->>'v', E'\n'), 1)) order by o) from jsonb_array_elements(data->'rows') with ordinality t(r, o)) as rows
  from public.app_docs where collection = 'plans' and id like '%-2026-12-21' order by id;
