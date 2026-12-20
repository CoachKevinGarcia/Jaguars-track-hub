-- Read only: clearance counts for the Needs attention card (no names, no IDs).
select json_build_object(
  'clearances', (select count(*) from public.clearances),
  'linked', (select count(*) from public.clearances where profile_id is not null),
  'two_for_one_athlete', (select count(*) from (select profile_id from public.clearances where profile_id is not null group by 1 having count(*) > 1) x),
  'active_athletes', (select count(*) from public.profiles where role = 'athlete' and active),
  'athletes_none_on_file', (select count(*) from public.profiles p where p.role = 'athlete' and p.active and not exists (select 1 from public.clearances c where c.profile_id = p.id)),
  'athletes_record_not_cleared', (select count(*) from public.profiles p join public.clearances c on c.profile_id = p.id where p.role = 'athlete' and p.active and not (coalesce(c.cleared, false) and (c.expires_on is null or c.expires_on >= current_date))),
  'rows_added_dec_20_utc', (select count(*) from public.clearances where imported_at >= '2026-12-20' and cleared and status = 'Cleared' and cleared_on = '2026-12-02' and details->>'Source' = 'Home Campus email' and profile_id is not null),
  'rows_from_mail_cleared', (select count(*) from public.clearances where details->>'Source' = 'Home Campus email' and cleared and profile_id is not null)
) as result;
