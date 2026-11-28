-- Read-only: is the Coach Kevin profile ready for first-time setup? (never shows the code)
select json_agg(json_build_object(
  'username', p.username, 'role', p.role, 'active', p.active,
  'already_set_up', p.user_id is not null,
  'has_setup_code', pp.setup_code is not null
)) as coach_profiles
from public.profiles p left join public.profile_private pp on pp.profile_id = p.id
where p.role = 'coach';
