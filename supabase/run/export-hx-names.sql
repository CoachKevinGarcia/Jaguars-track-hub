-- Roster names and the history athlete list, for matching name spellings. Only ever run by export-private.yml, which encrypts the output.
select jsonb_build_object(
  'roster', (select jsonb_agg(jsonb_build_array(first_name, last_name, gender, grad_year, role, active)) from public.profiles),
  'aths', (select jsonb_agg(jsonb_build_array(id, name, sex, cls) order by id) from public.h_athletes),
  'results', (select count(*) from public.h_results),
  'by_coach', (select count(*) from public.h_results where added_by is not null)
) as out;
