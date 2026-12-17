-- =====================================================================
-- JVHS Jaguars Track Hub : update 18 (sign in with your name)
-- Safe to run again. Run with the "Run a SQL file on Supabase" workflow.
-- Sign-in now goes through the "accounts" function by first and last name.
-- This table counts wrong passwords for a typed name, so a name that gets
-- too many wrong tries in a row has to wait a few minutes.
-- Only the function (service role) can read or write it.
-- =====================================================================

create table if not exists public.signin_tries (
  name_key      text primary key,          -- the typed name, letters and digits only
  fails         int not null default 0,
  first_at      timestamptz not null default now(),
  locked_until  timestamptz
);
alter table public.signin_tries enable row level security;
revoke all on public.signin_tries from anon, authenticated, public;
grant all on public.signin_tries to service_role;

select json_build_object('status', 'Update 18 done',
  'tries_table', to_regclass('public.signin_tries') is not null,
  'row_security', (select relrowsecurity from pg_class where oid = 'public.signin_tries'::regclass),
  'app_can_read', has_table_privilege('authenticated', 'public.signin_tries', 'select')
                  or has_table_privilege('anon', 'public.signin_tries', 'select')) as result;
