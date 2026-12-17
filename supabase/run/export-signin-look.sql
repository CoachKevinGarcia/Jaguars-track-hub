-- Read only. Looks at one family name's roster entries and logins, plus every account still
-- waiting for a coach. Only ever run by export-private.yml, which encrypts the output.
with fam as (
  select lower(last_name) as ln from public.profiles where id::text like 'c57a0847%' or id::text like '399e4b6b%'
), ps as (
  select p.* from public.profiles p where lower(p.last_name) in (select ln from fam)
)
select json_build_object(
  'now', now(),
  'profiles', (select json_agg(json_build_object('id', p.id, 'first', p.first_name, 'last', p.last_name, 'username', p.username,
                 'active', p.active, 'role', p.role, 'grade', p.grade, 'gender', p.gender, 'user_id', p.user_id, 'made', p.created_at,
                 'student_id', pp.student_id, 'email', pp.email, 'has_code', pp.setup_code is not null, 'reset_asked', pp.reset_asked,
                 'seen', (select max(s.seen_at) from public.profile_seen s where s.profile_id = p.id)))
               from ps p left join public.profile_private pp on pp.profile_id = p.id),
  'pending', (select json_agg(json_build_object('id', r.id, 'first', r.first_name, 'last', r.last_name, 'username', r.username,
                 'grade', r.grade, 'gender', r.gender, 'student_id', r.student_id, 'email', r.email, 'user_id', r.user_id, 'row', to_jsonb(r) - 'email' - 'student_id'))
              from public.signup_requests r),
  'logins', (select json_agg(json_build_object('id', u.id, 'login', u.email, 'made', u.created_at, 'last_sign_in', u.last_sign_in_at,
                 'must_change', u.raw_app_meta_data->'must_change_password',
                 'sessions', (select count(*) from auth.sessions s where s.user_id = u.id),
                 'last_session', (select max(coalesce(s.refreshed_at, s.created_at)) from auth.sessions s where s.user_id = u.id)))
             from auth.users u where u.id in (select user_id from ps union select user_id from public.signup_requests)),
  'counts', json_build_object(
     'active_athletes', (select count(*) from public.profiles where role = 'athlete' and active),
     'athlete_logins', (select count(*) from public.profiles where role = 'athlete' and active and user_id is not null),
     'athletes_with_email', (select count(*) from public.profiles p join public.profile_private pp on pp.profile_id = p.id where p.role = 'athlete' and p.active and coalesce(pp.email, '') <> ''),
     'pending', (select count(*) from public.signup_requests),
     'signin_tries_table', to_regclass('public.signin_tries') is not null)
) as out;
