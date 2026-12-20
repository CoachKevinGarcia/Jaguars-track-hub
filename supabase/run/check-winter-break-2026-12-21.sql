-- Read-only: plans for the weeks of Dec 21, Dec 28 and Jan 4, the off list, and roll days already saved from Dec 21 to Jan 9 (day type and note only, no names)
select 'plan' as kind, id, updated_at::text, data from public.app_docs where collection='plans' and (id like '%-2026-12-21' or id like '%-2026-12-28' or id like '%-2027-01-04')
union all select 'meta', id, updated_at::text, data from public.app_docs where collection='meta'
union all select 'collections', collection, max(updated_at)::text, to_jsonb(count(*)) from public.app_docs group by collection
order by 1, 2;
select table_name from information_schema.tables where table_schema='public' order by 1;
