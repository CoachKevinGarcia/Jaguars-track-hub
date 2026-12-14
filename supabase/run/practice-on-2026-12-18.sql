-- Friday Dec 18, 2026: practice day again (remove it from the off list). Plans already hold Friday's rows.
update public.app_docs set data = data - '2026-12-18', updated_at = now() where collection = 'meta' and id = 'off';
select id, data from public.app_docs where collection = 'meta' and id = 'off';
