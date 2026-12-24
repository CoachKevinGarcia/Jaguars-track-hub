-- Read only: are phone alerts for new account requests set up to reach the coaches?
-- Counts and yes/no only. No names, no phone details. Changes nothing.
select json_build_object(
  'head_coach_logins', (select json_agg(json_build_object(
      'is_coach_kevin', lower(p.username) = 'coach kevin',
      'has_login', p.user_id is not null,
      'active', p.active,
      'alerts_turned_off', coalesce((select not n.push_enabled from public.notification_settings n where n.profile_id = p.id), false),
      'phones_signed_up', (select count(*) from public.push_subscriptions s where s.profile_id = p.id),
      'newest_phone_signed_up', (select max(s.created_at) from public.push_subscriptions s where s.profile_id = p.id)))
    from public.profiles p where p.role = 'coach' and (p.is_head_coach or lower(p.username) = 'coach kevin')),
  'coaches_with_a_login', (select count(*) from public.profiles where role = 'coach' and active and user_id is not null),
  'coaches_who_would_get_the_alert', (select count(*) from public.profiles p where p.role = 'coach' and p.active and p.user_id is not null
      and exists (select 1 from public.push_subscriptions s where s.profile_id = p.id)
      and not exists (select 1 from public.notification_settings n where n.profile_id = p.id and n.push_enabled = false)),
  'new_request_alert_switched_on', exists (select 1 from pg_trigger where tgname = 'push_new_signup' and tgenabled <> 'D'),
  'sender_secret_saved', exists (select 1 from private.settings where key = 'push_hook_secret'),
  'pending_now', (select count(*) from public.signup_requests)
) as result;
