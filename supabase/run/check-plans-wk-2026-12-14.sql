-- Read-only: posted plans for the week of Dec 14
select id, updated_at, data from public.app_docs where collection='plans' and id like '%-2026-12-14' order by id;
