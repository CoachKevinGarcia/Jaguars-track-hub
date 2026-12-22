-- Look for one athlete's roster entries before saving a makeup test mark. Only ever run by export-private.yml, which encrypts the output.
select json_build_object(
  'at', now(),
  'profiles', (select coalesce(json_agg(x), '[]'::json) from (
     select p.id, p.first_name, p.last_name, p.username, p.role, p.active, p.gender, p.grade, p.groups, p.created_at,
            (p.user_id is not null) as has_login,
            (select u.last_sign_in_at from auth.users u where u.id = p.user_id) as last_sign_in,
            (select s.seen_at from public.profile_seen s where s.profile_id = p.id) as seen_at,
            (select coalesce(json_agg(json_build_object('day', d.id, 'marks', d.data->'r'->(p.id::text)) order by d.id), '[]'::json)
               from public.app_docs d where d.collection = 'tests' and d.data->'r' ? (p.id::text)) as tests
     from public.profiles p
     where p.last_name ilike '%brise%' or p.first_name ilike '%aiyan%' or p.first_name ilike '%ayan%' or p.first_name ilike '%lyla%' or p.username ilike '%aiyan%'
  ) x),
  'requests', (select coalesce(json_agg(json_build_object('username', r.username, 'first', r.first_name, 'last', r.last_name, 'created_at', r.created_at)), '[]'::json)
     from public.signup_requests r where r.last_name ilike '%brise%' or r.first_name ilike '%aiyan%' or r.first_name ilike '%lyla%'),
  'dec16', (select json_build_object('updated_at', d.updated_at, 'people', (select count(*) from jsonb_object_keys(d.data->'r')), 'r23', (select count(*) from jsonb_each(d.data->'r') e where e.value ? 'r23'), 'data', d.data)
     from public.app_docs d where d.collection = 'tests' and d.id = '2026-12-16'),
  'dec16_people', (select json_agg(json_build_object('id', e.key, 'gender', p.gender, 'role', p.role, 'active', p.active, 'marks', e.value)) from public.app_docs d, jsonb_each(d.data->'r') e left join public.profiles p on p.id::text = e.key where d.collection = 'tests' and d.id = '2026-12-16'),
  'dec21', (select d.data from public.app_docs d where d.collection = 'tests' and d.id = '2026-12-21'),
  'test_days', (select json_agg(d.id order by d.id) from public.app_docs d where d.collection = 'tests')
) as out;
