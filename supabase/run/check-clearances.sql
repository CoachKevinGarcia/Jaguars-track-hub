-- Read-only: clearance counts (no names)
with a as (
  select p.id, public.norm_sid(pp.student_id) sid, c.cleared, c.status, c.expires_on
    from public.profiles p left join public.profile_private pp on pp.profile_id = p.id
    left join public.clearances c on c.profile_id = p.id
   where p.role = 'athlete' and p.active
)
select json_build_object(
  'active_athletes', (select count(*) from a),
  'with_student_id', (select count(*) from a where sid is not null),
  'linked', (select count(*) from a where status is not null),
  'cleared', (select count(*) from a where cleared and (expires_on is null or expires_on >= current_date)),
  'expiring_30d', (select count(*) from a where cleared and (status ilike '%expiring%' or expires_on between current_date and current_date + 30)),
  'not_cleared', (select count(*) from a where status is not null and not (cleared and (expires_on is null or expires_on >= current_date))),
  'none_on_file', (select count(*) from a where status is null),
  'none_on_file_with_sid', (select count(*) from a where status is null and sid is not null),
  'clearances_not_on_team', (select count(*) from public.clearances where profile_id is null),
  'sid_shapes', (select json_agg(distinct regexp_replace(sid, '\d', '9', 'g')) from a where sid is not null)
) as result;
