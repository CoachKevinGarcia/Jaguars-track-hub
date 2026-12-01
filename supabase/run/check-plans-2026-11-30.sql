select id, updated_at, data from public.app_docs
where collection = 'plans' and id in ('sprint-2026-11-30','jumps-2026-11-30','relays-2026-11-30','sprint-2026-11-23','jumps-2026-11-23')
order by id;
