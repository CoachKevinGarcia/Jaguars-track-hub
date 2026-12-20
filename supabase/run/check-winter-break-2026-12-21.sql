-- Read-only: plans for the weeks of Dec 14 to Jan 4, the off list, how many docs each collection holds, and roll days saved from Dec 21 to Jan 9 (day type and note only, no names)
select 'plan' as kind, id, updated_at::text, data from public.app_docs where collection='plans' and (id like '%-2026-12-21' or id like '%-2026-12-28' or id like '%-2027-01-04')
union all select 'plan-ids', 'all', '', to_jsonb(array_agg(id order by id)) from public.app_docs where collection='plans' and id >= 'a' and right(id,10) >= '2026-12-07'
union all select 'meta', id, updated_at::text, data from public.app_docs where collection='meta'
union all select 'collections', collection, max(updated_at)::text, to_jsonb(count(*)) from public.app_docs group by collection
union all select 'rollday', id, updated_at::text, jsonb_build_object('type', data->'type', 'note', data->'note', 'keys', (select jsonb_agg(k) from jsonb_object_keys(data) k)) from public.app_docs where collection in ('days','att','attendance','roll') and id >= '2026-12-14' and id <= '2027-01-09'
order by 1, 2;
