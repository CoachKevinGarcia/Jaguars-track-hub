-- Read-only: coach accounts and plan ids (for update 11)
select json_build_object(
  'coaches', (select json_agg(json_build_object('u', username, 'head', is_head_coach, 'groups', groups, 'main', extra->>'main', 'set_up', user_id is not null, 'active', active) order by username) from public.profiles where role = 'coach'),
  'plan_prefixes', (select json_agg(distinct split_part(id, '-', 1)) from public.app_docs where collection = 'plans'),
  'plan_count', (select count(*) from public.app_docs where collection = 'plans'),
  'weekly_plans_rows', (select count(*) from public.weekly_plans),
  'athlete_groups', (select json_agg(distinct g) from public.profiles, unnest(groups) g where role = 'athlete'),
  'collections', (select json_agg(distinct collection) from public.app_docs),
  'att_sample', (select json_build_object('id', id, 'keys', (select json_agg(k) from jsonb_object_keys(data) k), 'type', data->>'type') from public.app_docs where collection = 'attendance' order by id desc limit 1),
  'policies_app_docs', (select json_agg(policyname) from pg_policies where tablename = 'app_docs'),
  'policies_profiles', (select json_agg(policyname) from pg_policies where tablename = 'profiles'),
  'triggers_profiles', (select json_agg(tgname) from pg_trigger where tgrelid = 'public.profiles'::regclass and not tgisinternal)
) as result;
