-- =====================================================================
-- JVHS Jaguars Track Hub : update 6 (phone alert to coaches for a new account)
-- Safe to run again. Run with the "Run a SQL file on Supabase" workflow.
-- Needs update 3 (notifications) and update 5 (create an account).
-- =====================================================================

create or replace function private.on_new_signup()
returns trigger language plpgsql security definer set search_path = public, private as $$
begin
  perform private.call_push(jsonb_build_object('action', 'signup', 'id', new.id));
  return new;
end $$;
revoke all on function private.on_new_signup() from public, anon, authenticated;

drop trigger if exists push_new_signup on public.signup_requests;
create trigger push_new_signup after insert on public.signup_requests
  for each row execute function private.on_new_signup();

select json_build_object('status', 'Update 6 done',
  'trigger', exists (select 1 from pg_trigger where tgname = 'push_new_signup')) as result;
