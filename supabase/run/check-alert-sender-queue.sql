-- Read only: is the phone alert sender still being called? Counts and times only. Changes nothing.
select json_build_object(
  'calls_waiting_unsent', (select count(*) from net.http_request_queue),
  'answers_kept', (select count(*) from net._http_response),
  'newest_answer', (select max(created) from net._http_response),
  'chat_messages_since_newest_answer', (select count(*) from public.messages m where m.created_at > (select max(created) from net._http_response)),
  'newest_chat_message', (select max(created_at) from public.messages),
  'announcements_since_newest_answer', (select count(*) from public.announcements a where a.created_at > (select max(created) from net._http_response)),
  'logins_made_dec_23_pacific', (select count(*) from auth.users u where u.created_at >= '2026-12-23T08:00:00Z' and u.created_at < '2026-12-24T08:00:00Z'),
  'first_and_last_login_made_dec_23', (select json_build_array(min(u.created_at), max(u.created_at)) from auth.users u where u.created_at >= '2026-12-23T08:00:00Z' and u.created_at < '2026-12-24T08:00:00Z'),
  'pg_net_version', (select extversion from pg_extension where extname = 'pg_net'),
  'message_alert_switched_on', exists (select 1 from pg_trigger where tgname = 'push_new_message' and tgenabled <> 'D'),
  'database_started', pg_postmaster_start_time()
) as result;
