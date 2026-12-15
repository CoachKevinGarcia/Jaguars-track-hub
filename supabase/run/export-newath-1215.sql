-- Read-only. Only ever run by export-private.yml, which encrypts the output.
select json_build_object(
  'cl', (select json_agg(json_build_object('sid', student_id, 'f', first_name, 'l', last_name, 'gr', grade, 'g', gender, 'st', status, 'c', cleared, 'on', cleared_on, 'exp', expires_on, 'pid', profile_id, 'd', details))
         from public.clearances where public.norm_name(last_name) in ('bustamante','ramirez','delreal','real','zaragoza') or public.norm_name(first_name) in ('katie','johana','johanna','daniel')),
  'ath', (select json_agg(json_build_object('id', p.id, 'f', p.first_name, 'l', p.last_name, 'u', p.username, 'g', p.gender, 'gr', p.grade, 'gy', p.grad_year, 'x', p.extra, 'sid', pp.student_id, 'cl', (select json_build_object('gr', c.grade, 'st', c.status) from public.clearances c where c.profile_id = p.id limit 1)))
         from public.profiles p left join public.profile_private pp on pp.profile_id = p.id where p.role = 'athlete'),
  'cols', (select json_agg(column_name order by ordinal_position) from information_schema.columns where table_schema='public' and table_name='profiles')
) as out;
