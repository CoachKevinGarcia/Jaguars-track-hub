-- Roster (to match one athlete by name) and this week's test docs. Only ever run by export-private.yml, which encrypts the output.
select jsonb_build_object(
  'roster', (select jsonb_agg(jsonb_build_array(id, first_name, last_name, gender, grad_year, groups, role, active)) from public.profiles),
  'tests', (select jsonb_agg(jsonb_build_object('id', id, 'updated_at', updated_at, 'data', data) order by id) from public.app_docs where collection='tests' and id >= '2026-12-14' and id <= '2026-12-20'),
  'plans', (select jsonb_agg(jsonb_build_object('id', id, 'data', data) order by id) from public.app_docs where collection='plans' and id like '%2026-12-14'),
  'off', (select data from public.app_docs where collection='meta' and id='off')
) as out;
