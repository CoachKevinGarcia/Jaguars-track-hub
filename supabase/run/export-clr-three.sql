-- A before copy of three athletes' clearance rows, plus the shape of rows added from Home Campus mail.
-- Only ever run by export-private.yml, which encrypts the output.
select jsonb_build_object(
  'at', now(),
  'ath', (select jsonb_agg(jsonb_build_object('id', p.id, 'f', p.first_name, 'l', p.last_name, 'u', p.username, 'gr', p.grade, 'g', p.gender, 'act', p.active, 'login', p.user_id is not null, 'sid', pp.student_id, 'created', p.created_at))
          from public.profiles p left join public.profile_private pp on pp.profile_id = p.id
          where p.role = 'athlete' and lower(p.last_name) in ('olden', 'del real', 'delreal', 'ramirez')),
  'clr', (select jsonb_agg(to_jsonb(c) - 'contacts' - 'birthdate') from public.clearances c
          where lower(c.last_name) in ('olden', 'del real', 'delreal', 'ramirez', 'valdivia') or c.profile_id in (select id from public.profiles where lower(last_name) in ('olden', 'del real', 'delreal', 'ramirez'))),
  'sources', (select jsonb_agg(x) from (select details->>'Source' as source, count(*) as n, count(expires_on) as with_exp, min(imported_at) as first_at, max(imported_at) as last_at from public.clearances group by 1) x),
  'counts', jsonb_build_object('clearances', (select count(*) from public.clearances), 'linked', (select count(*) from public.clearances where profile_id is not null))
) as out;
