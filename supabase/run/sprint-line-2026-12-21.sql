-- Monday Dec 21, 2026, Sprints plan: line 4 becomes "27-second drill" (Kevin, Dec 21). Nothing else changes.
update public.app_docs d set data = jsonb_set(d.data, '{rows}', (
    select jsonb_agg(case when r->>'days' = 'Mon' then jsonb_set(r, '{v}', to_jsonb(regexp_replace(r->>'v', E'\n4\t[^\n]*$', E'\n4\t27-second drill'))) else r end order by o)
    from jsonb_array_elements(d.data->'rows') with ordinality as t(r, o))), updated_at = now()
  where d.collection = 'plans' and d.id = 'sprint-2026-12-21' and d.data->'rows'->0->>'v' ~ E'\n4\t[^\n]*: 27-second drill, 156 meters$';
select 'plan' as kind, d.id, d.updated_at::text, d.data,
  not exists (select 1 from public.profiles p where p.role = 'athlete' and length(trim(p.first_name)) > 2 and d.data::text ilike '%' || trim(p.first_name) || '%') as no_roster_first_name_in_it
  from public.app_docs d where d.collection = 'plans' and d.id = 'sprint-2026-12-21';
