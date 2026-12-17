-- Read only. Roster names with ids, this week's test days and posted plans, for entering the Dec 16 23/27 test. Runs through the encrypted export only.
select json_build_object(
  'people', (select json_agg(json_build_object('id', id, 'f', first_name, 'l', last_name, 'u', username, 'role', role, 'g', gender, 'gr', grade, 'groups', groups, 'active', active) order by last_name, first_name) from public.profiles),
  'tests', (select json_agg(json_build_object('id', id, 'data', data, 'updated_at', updated_at) order by id) from public.app_docs where collection = 'tests' and id >= '2026-12-14' and id <= '2026-12-20'),
  'plans', (select json_agg(json_build_object('id', id, 'data', data) order by id) from public.app_docs where collection = 'plans' and id like '%-2026-12-14')
) as out;
