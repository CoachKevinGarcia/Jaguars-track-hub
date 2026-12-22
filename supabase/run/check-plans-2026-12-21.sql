-- Read-only: plans for the week of Dec 21, the off list, test mark counts for Dec 21, and one roster check (no names printed)
select 'plan' as kind, id, updated_at::text, data from public.app_docs where collection='plans' and id like '%-2026-12-21'
union all select 'plan-ids', 'all', '', to_jsonb(array_agg(id order by id)) from public.app_docs where collection='plans' and right(id,10) >= '2026-12-14'
union all select 'meta', id, updated_at::text, data from public.app_docs where collection='meta' and id='off'
union all select 'tests', id, updated_at::text, (select jsonb_object_agg(k, c) from (select t.k, count(*) c from jsonb_each(data->'r') a(aid, m), jsonb_object_keys(m) t(k) group by t.k) s) from public.app_docs where collection='tests' and id >= '2026-12-21' and id <= '2026-12-26'
union all select 'roster-check', left(id, 8), '', jsonb_build_object('first_matches', md5(lower(trim(data->>'first'))) = '4aa753c6e24bf9c5cd836b317f6b0f31', 'first_len', length(data->>'first'), 'status', data->'status', 'groups', data->'groups') from public.app_docs where collection='athletes' and id like '399e4b6b%'
order by 1, 2;
