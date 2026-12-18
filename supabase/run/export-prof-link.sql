-- Roster names with grade, and the results history, to check which roster athletes join to which history profile. Only ever run by export-private.yml, which encrypts the output.
select jsonb_build_object(
  'roster', (select jsonb_agg(jsonb_build_array(id, first_name, last_name, gender, grade, role, active, user_id is not null, extra->>'gradeText')) from public.profiles),
  'hx', public.history_view()
) as out;
