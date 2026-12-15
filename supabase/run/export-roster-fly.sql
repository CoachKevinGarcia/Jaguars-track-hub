-- Read-only roster + testing week of Dec 14. Only ever run by export-private.yml, which encrypts the output.
select json_build_object(
  'ath', (select json_agg(json_build_object('id', id, 'f', first_name, 'l', last_name, 'u', username, 'g', gender, 'gr', groups, 'act', active, 'x', extra)) from public.profiles where role = 'athlete'),
  'tests', (select data from public.app_docs where collection = 'tests' and id = '2026-12-14')
) as out;
