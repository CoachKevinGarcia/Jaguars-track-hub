select id, updated_at, data from public.app_docs
where collection = 'plans' and id in ('distance-2026-12-07','distance-2026-11-30','distance-2026-12-14')
order by id;
