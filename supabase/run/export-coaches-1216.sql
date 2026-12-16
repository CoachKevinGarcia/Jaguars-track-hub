-- Read-only: coach profiles. Only ever run by export-private.yml, which encrypts the output.
select json_build_object(
  'co', (select json_agg(json_build_object('id', id, 'u', username, 'f', first_name, 'l', last_name, 'g', gender, 'act', active, 'head', is_head_coach, 'gr', groups)) from public.profiles where role = 'coach'),
  'tests', (select json_object_agg(id, data) from public.app_docs where collection = 'tests' and id >= '2026-12-15' and id <= '2026-12-20')
) as out;
