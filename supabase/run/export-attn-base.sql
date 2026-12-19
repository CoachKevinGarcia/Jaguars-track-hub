-- Roster, clearance list, roll days and pending accounts, for matching clearance records to athletes.
-- Only ever run by export-private.yml, which encrypts the output.
select jsonb_build_object(
  'ath', (select jsonb_agg(jsonb_build_object('id', p.id, 'f', p.first_name, 'l', p.last_name, 'u', p.username, 'gr', p.grade, 'gy', p.grad_year,
            'g', p.gender, 'act', p.active, 'login', p.user_id is not null, 'sid', pp.student_id, 'groups', p.groups, 'created', p.created_at))
          from public.profiles p left join public.profile_private pp on pp.profile_id = p.id where p.role = 'athlete'),
  'clr', (select jsonb_agg(jsonb_build_object('sid', c.student_id, 'f', c.first_name, 'l', c.last_name, 'gr', c.grade, 'g', c.gender,
            'status', c.status, 'cleared', c.cleared, 'exp', c.expires_on, 'on', c.cleared_on, 'pid', c.profile_id, 'bd', c.birthdate,
            'sport', c.details->'sport', 'dkeys', (select jsonb_agg(k) from jsonb_object_keys(c.details) k), 'imp', c.imported_at))
          from public.clearances c),
  'att', (select jsonb_agg(jsonb_build_object('id', d.id, 'data', d.data)) from public.app_docs d where d.collection = 'attendance'),
  'req', (select jsonb_agg(jsonb_build_object('f', r.first_name, 'l', r.last_name, 'u', r.username, 'gr', r.grade, 'sid', r.student_id, 'g', r.gender, 'at', r.created_at)) from public.signup_requests r),
  'off', (select jsonb_agg(jsonb_build_object('id', d.id, 'c', d.collection, 'keys', (select jsonb_agg(k) from jsonb_object_keys(d.data) k))) from public.app_docs d where d.collection in ('meta','off','days')),
  'cols', (select jsonb_agg(distinct collection) from public.app_docs)
) as out;
