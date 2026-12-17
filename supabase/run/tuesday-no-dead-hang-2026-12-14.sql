-- Tuesday Dec 15, 2026: the dead hang test was not run for everyone (Kevin, Dec 16). Take that line off Tuesday in every group's plan; other lines stay, renumbered.
update public.app_docs d set data = jsonb_set(d.data, '{rows}', (
    select jsonb_agg(case when r->>'days' = 'Tue' and r->>'v' = E'1\tOverhead med ball throw, 3 tries\n2\tTrap bar deadlift, one-rep max\n3\tPush-up test\n4\tDead hang test\n5\tRest of the lift'
      then jsonb_set(r, '{v}', to_jsonb(E'1\tOverhead med ball throw, 3 tries\n2\tTrap bar deadlift, one-rep max\n3\tPush-up test\n4\tRest of the lift'::text)) else r end order by o)
    from jsonb_array_elements(d.data->'rows') with ordinality as t(r, o))), updated_at = now()
  where d.collection = 'plans' and d.id like '%-2026-12-14' and d.data::text like '%Dead hang test%';
select 'plan' as kind, id, updated_at::text, data from public.app_docs where collection='plans' and id like '%-2026-12-14'
union all select 'dh marks', id, updated_at::text, to_jsonb((select count(*) from jsonb_each(data->'r') a(aid, m) where m ? 'dh')) from public.app_docs where collection='tests'
union all select 'plans with dead hang', id, updated_at::text, 'null'::jsonb from public.app_docs where collection='plans' and data::text ilike '%dead hang%'
order by 1, 2;
