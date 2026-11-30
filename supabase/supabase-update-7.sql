-- =====================================================================
-- JVHS Jaguars Track Hub : update 7 (last seen, for coaches)
-- Safe to run again. Run with the "Run a SQL file on Supabase" workflow.
-- The app calls touch_seen() when it opens and about once a minute while
-- it's on screen. Only coaches can read the times.
-- =====================================================================

create table if not exists public.profile_seen (
  profile_id  uuid primary key references public.profiles(id) on delete cascade,
  seen_at     timestamptz not null default now()
);
alter table public.profile_seen enable row level security;
drop policy if exists "coaches see last seen" on public.profile_seen;
create policy "coaches see last seen" on public.profile_seen for select to authenticated using (public.is_coach());
revoke all on public.profile_seen from anon, public;
grant select on public.profile_seen to authenticated;
grant all on public.profile_seen to service_role;

create or replace function public.touch_seen()
returns void language sql volatile security definer set search_path = public as $$
  insert into public.profile_seen (profile_id, seen_at)
  select public.my_profile_id(), now() where public.my_profile_id() is not null
  on conflict (profile_id) do update set seen_at = excluded.seen_at;
$$;
revoke execute on function public.touch_seen() from anon, public;
grant execute on function public.touch_seen() to authenticated;

select json_build_object('status', 'Update 7 done',
  'seen_table', to_regclass('public.profile_seen') is not null,
  'athlete_can_read', has_table_privilege('authenticated', 'public.profile_seen', 'select'),
  'rows', (select count(*) from public.profile_seen)) as result;
