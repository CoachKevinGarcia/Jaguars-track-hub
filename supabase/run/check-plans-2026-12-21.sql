-- Read-only: plans for the week of Dec 21 (the athlete's first name on the Sprints plan is masked) and which days of that week hold test marks
select 'plan' as kind, d.id, d.updated_at::text, replace(d.data::text, (select first_name from public.profiles where id::text like '399e4b6b%'), '(first name)')::jsonb as data
  from public.app_docs d where d.collection='plans' and d.id like '%-2026-12-21'
union all select 'tests', id, updated_at::text, (select jsonb_object_agg(k, c) from (select t.k, count(*) c from jsonb_each(data->'r') a(aid, m), jsonb_object_keys(m) t(k) group by t.k) s) from public.app_docs where collection='tests' and id >= '2026-12-21' and id <= '2026-12-26'
order by 1, 2;
