-- Read-only: plans for the week of Dec 21, test mark counts for that week, and a roster spelling check (no names printed)
select 'plan' as kind, id, updated_at::text, data from public.app_docs where collection='plans' and id like '%-2026-12-21'
union all select 'tests', id, updated_at::text, (select jsonb_object_agg(k, c) from (select t.k, count(*) c from jsonb_each(data->'r') a(aid, m), jsonb_object_keys(m) t(k) group by t.k) s) from public.app_docs where collection='tests' and id >= '2026-12-21' and id <= '2026-12-26'
union all select 'roster-check', left(id::text, 8), '', jsonb_build_object('first_matches', md5(lower(trim(first_name))) = '4aa753c6e24bf9c5cd836b317f6b0f31', 'first_len', length(first_name), 'trimmed', first_name = trim(first_name), 'cased', first_name = initcap(first_name), 'active', active, 'role', role, 'groups', groups) from public.profiles where id::text like '399e4b6b%' or md5(lower(trim(first_name))) = '4aa753c6e24bf9c5cd836b317f6b0f31'
order by 1, 2;
