-- Read-only: plans for weeks of Dec 7 and Dec 14
select id, updated_at, data from public.app_docs where collection='plans' and (id like '%-2026-12-14' or id like '%-2026-12-07') order by id;
