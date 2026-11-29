-- =====================================================================
-- JVHS Jaguars Track Hub : update 5 (create an account, coach approves)
-- Safe to run again. Run with the "Run a SQL file on Supabase" workflow.
-- Anyone can ask for an account from the sign-in screen. The login is made
-- right away but can't open the app until a coach approves it, which links
-- it to the athlete already on the roster (by student ID) or adds a new one.
-- =====================================================================

alter table public.profile_private add column if not exists email text;

create table if not exists public.signup_requests (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null unique references auth.users(id) on delete cascade,
  username    text not null,
  first_name  text not null,
  last_name   text not null,
  email       text,
  grade       int,
  student_id  text,
  gender      text check (gender in ('M', 'F')),
  created_at  timestamptz not null default now()
);
create unique index if not exists signup_requests_username_slug_key on public.signup_requests (public.username_slug(username));
alter table public.signup_requests enable row level security;
drop policy if exists "coaches see requests" on public.signup_requests;
create policy "coaches see requests" on public.signup_requests for select to authenticated using (public.is_coach());
revoke all on public.signup_requests from anon;
grant select on public.signup_requests to authenticated;
grant all on public.signup_requests to service_role;

-- Is my login waiting on a coach? ('pending' or null)
create or replace function public.my_signup_status()
returns text language sql stable security definer set search_path = public as $$
  select case when exists (select 1 from public.signup_requests where user_id = auth.uid()) then 'pending' end;
$$;
grant execute on function public.my_signup_status() to authenticated;
revoke execute on function public.my_signup_status() from anon, public;

select json_build_object('status', 'Update 5 done',
  'requests_table', to_regclass('public.signup_requests') is not null,
  'email_column', exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'profile_private' and column_name = 'email')) as result;
