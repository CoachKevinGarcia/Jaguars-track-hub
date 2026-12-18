-- =====================================================================
-- JVHS Jaguars Track Hub : update 19 (personal event setups, how-tos and warm-ups)
-- Safe to run again. Run with the "Run a SQL file on Supabase" workflow.
--
-- 1. athlete_setups: one row per athlete holding their own event setup
--    (block pedals, jump marks and steps, throws notes).
--    An athlete can read only their own row. Coaches read and write every row.
--    Athletes cannot write.
-- 2. app_docs collection 'guides': the shared how-to and warm-up library.
--    Everyone on the team reads it; coaches write it (existing coach rule).
-- =====================================================================

create table if not exists public.athlete_setups (
  profile_id  uuid primary key references public.profiles(id) on delete cascade,
  data        jsonb not null default '{}',
  updated_by  uuid default public.my_profile_id() references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now()
);

alter table public.athlete_setups enable row level security;

revoke all on public.athlete_setups from anon, public;
grant select, insert, update, delete on public.athlete_setups to authenticated;
grant all on public.athlete_setups to service_role;

drop policy if exists "read your own setup" on public.athlete_setups;
create policy "read your own setup" on public.athlete_setups for select to authenticated
  using (public.is_coach() or profile_id = public.my_profile_id());

drop policy if exists "coaches write setups" on public.athlete_setups;
create policy "coaches write setups" on public.athlete_setups for all to authenticated
  using (public.is_coach()) with check (public.is_coach());

-- The team can read the how-to and warm-up library. A rule of its own, so the existing read rule stays as it is.
drop policy if exists "team reads guides" on public.app_docs;
create policy "team reads guides" on public.app_docs for select to authenticated
  using (collection = 'guides' and public.is_member());

-- Live updates
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'athlete_setups') then
    alter publication supabase_realtime add table public.athlete_setups;
  end if;
end $$;

select json_build_object('status', 'Update 19 done',
  'setups_table', to_regclass('public.athlete_setups') is not null,
  'row_security', (select relrowsecurity from pg_class where oid = 'public.athlete_setups'::regclass),
  'guest_can_read', has_table_privilege('anon', 'public.athlete_setups', 'select'),
  'policies', (select count(*) from pg_policies where schemaname = 'public' and tablename = 'athlete_setups'),
  'live', exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'athlete_setups'),
  'team_reads_guides', exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'app_docs' and policyname = 'team reads guides'),
  'app_docs_read_rules', (select count(*) from pg_policies where schemaname = 'public' and tablename = 'app_docs' and cmd = 'SELECT')) as result;
