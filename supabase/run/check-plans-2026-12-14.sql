-- Read-only: plans for the week of Dec 14, the off list, and how many test marks each day of that week holds
select 'plan' as kind, id, updated_at::text, data from public.app_docs where collection='plans' and id like '%-2026-12-14'
union all select 'meta', id, updated_at::text, data from public.app_docs where collection='meta'
union all select 'tests', id, updated_at::text, (select jsonb_object_agg(k, c) from (select t.k, count(*) c from jsonb_each(data->'r') a(aid, m), jsonb_object_keys(m) t(k) group by t.k) s) from public.app_docs where collection='tests' and id >= '2026-12-14' and id <= '2026-12-18'
order by 1, 2;
