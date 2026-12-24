-- Read only: account activity by day (Pacific time) since Dec 14. Counts only, no names. Changes nothing.
select json_build_object(
  'logins_made_by_day', (select coalesce(json_object_agg(d, n), '{}'::json) from (
      select (created_at at time zone 'America/Los_Angeles')::date::text d, count(*) n from auth.users
      where created_at >= '2026-12-14T08:00:00Z' group by 1 order by 1) x),
  'roster_entries_added_by_day', (select coalesce(json_object_agg(d, n), '{}'::json) from (
      select (created_at at time zone 'America/Los_Angeles')::date::text d, count(*) n from public.profiles
      where created_at >= '2026-12-14T08:00:00Z' group by 1 order by 1) x),
  'sign_in_log_by_day_and_kind', (select coalesce(json_agg(x), '[]'::json) from (
      select (created_at at time zone 'America/Los_Angeles')::date::text d, payload->>'action' kind, count(*) n from auth.audit_log_entries
      where created_at >= '2026-12-21T08:00:00Z' and payload->>'action' not in ('token_refreshed', 'token_revoked', 'login', 'logout')
      group by 1, 2 order by 1, 2) x),
  'forgot_password_waiting_now', (select count(*) from public.profile_private where reset_asked is not null),
  'forgot_password_asked_by_day', (select coalesce(json_object_agg(d, n), '{}'::json) from (
      select (reset_asked at time zone 'America/Los_Angeles')::date::text d, count(*) n from public.profile_private
      where reset_asked is not null group by 1 order by 1) x),
  'marks_waiting_on_a_coach', (select count(*) from public.app_docs where collection = 'subs' and coalesce(data->>'status', '') <> 'dismissed'),
  'pending_account_requests_now', (select count(*) from public.signup_requests)
) as result;
