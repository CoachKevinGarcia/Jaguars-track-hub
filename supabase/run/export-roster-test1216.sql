-- Read-only roster + testing days for the week of Dec 14. Only ever run by export-private.yml, which encrypts the output.
select json_build_object(
  'ath', (select json_agg(json_build_object('id', id, 'f', first_name, 'l', last_name, 'u', username, 'g', gender, 'gr', groups, 'act', active)) from public.profiles where role = 'athlete'),
  'tests', (select json_object_agg(id, data) from public.app_docs where collection = 'tests' and id >= '2026-12-14' and id <= '2026-12-20')
) as out;
