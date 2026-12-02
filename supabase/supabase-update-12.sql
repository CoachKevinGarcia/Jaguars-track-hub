-- =====================================================================
-- Jaguars Track Hub : update 12 : clearances (from CIF Home Campus)
--  * One row per student from the Home Campus download, kept even when the
--    student isn't on the team yet.
--  * Linked to an athlete by student ID. When an athlete has no student ID yet,
--    a single exact name match links them and fills in their student ID.
--  * Coaches read; only the head coach changes rows in the app. Athletes and
--    guests never see it. The download itself is loaded with the encrypted
--    run (run-private-sql.yml), never as plain text in this repo.
-- Safe to run again.
-- =====================================================================

create or replace function public.norm_sid(s text)
returns text language sql immutable as $$
  select nullif(lower(regexp_replace(coalesce(s, ''), '\s+', '', 'g')), '')
$$;

create or replace function public.norm_name(s text)
returns text language sql immutable as $$
  select nullif(regexp_replace(translate(lower(coalesce(s, '')), 'áàâäãéèêëíìîïóòôöõúùûüñç', 'aaaaaeeeeiiiiooooouuuunc'), '[^a-z]', '', 'g'), '')
$$;

create table if not exists public.clearances (
  student_id   text primary key,                 -- as Home Campus shows it
  first_name   text not null default '',
  last_name    text not null default '',
  grade        int,
  gender       text,
  status       text,                             -- Home Campus status, as written there
  cleared      boolean,                          -- true = cleared to practice
  cleared_on   date,
  expires_on   date,
  details      jsonb not null default '{}',      -- every other column of the download
  profile_id   uuid references public.profiles(id) on delete set null,
  imported_at  timestamptz not null default now()
);
create unique index if not exists clearances_sid_key on public.clearances (public.norm_sid(student_id));
create index if not exists clearances_profile_idx on public.clearances (profile_id);

alter table public.clearances enable row level security;
revoke all on public.clearances from anon, public;
grant select, insert, update, delete on public.clearances to authenticated;

drop policy if exists "coaches read clearances" on public.clearances;
create policy "coaches read clearances" on public.clearances for select to authenticated using (public.is_coach());
drop policy if exists "head coach changes clearances" on public.clearances;
create policy "head coach changes clearances" on public.clearances for all to authenticated
  using (public.is_head_coach()) with check (public.is_head_coach());

-- ---------- linking ----------
-- Link every unlinked clearance it can. Returns how many were linked.
create or replace function public.link_clearances()
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; k int;
begin
  -- 1. by student ID
  update public.clearances c set profile_id = pp.profile_id
    from public.profile_private pp join public.profiles p on p.id = pp.profile_id
   where c.profile_id is null and p.role = 'athlete'
     and public.norm_sid(pp.student_id) = public.norm_sid(c.student_id);
  get diagnostics k = row_count; n := n + k;

  -- 2. athletes with no student ID: one exact first+last name match on both sides
  with ath as (
    select p.id, public.norm_name(p.first_name) f, public.norm_name(p.last_name) l
      from public.profiles p left join public.profile_private pp on pp.profile_id = p.id
     where p.role = 'athlete' and public.norm_sid(pp.student_id) is null
       and not exists (select 1 from public.clearances x where x.profile_id = p.id)
  ), cl as (
    select student_id, public.norm_name(first_name) f, public.norm_name(last_name) l
      from public.clearances where profile_id is null
  ), m as (
    select a.id, c.student_id from ath a join cl c on c.f = a.f and c.l = a.l
     where a.f is not null and a.l is not null
       and (select count(*) from ath a2 where a2.f = a.f and a2.l = a.l) = 1
       and (select count(*) from cl c2 where c2.f = c.f and c2.l = c.l) = 1
  ), up as (
    update public.clearances c set profile_id = m.id from m where c.student_id = m.student_id returning m.id, m.student_id
  )
  insert into public.profile_private (profile_id, student_id)
  select id, student_id from up
  on conflict (profile_id) do update set student_id = excluded.student_id
   where public.norm_sid(public.profile_private.student_id) is null;
  get diagnostics k = row_count; n := n + k;
  return n;
end $$;
revoke execute on function public.link_clearances() from anon, public, authenticated;

-- Relink when an athlete's student ID is added or changed
create or replace function public.clearances_on_sid()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and public.norm_sid(new.student_id) is not distinct from public.norm_sid(old.student_id) then return new; end if;
  update public.clearances set profile_id = null
   where profile_id = new.profile_id and public.norm_sid(student_id) is distinct from public.norm_sid(new.student_id)
     and public.norm_sid(new.student_id) is not null;
  perform public.link_clearances();
  return new;
end $$;
revoke all on function public.clearances_on_sid() from public, anon, authenticated;
drop trigger if exists clearances_on_sid on public.profile_private;
create trigger clearances_on_sid after insert or update of student_id on public.profile_private
  for each row execute function public.clearances_on_sid();

-- Relink when an athlete is added or renamed (no student ID case)
create or replace function public.clearances_on_profile()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.role = 'athlete' then perform public.link_clearances(); end if;
  return new;
end $$;
revoke all on function public.clearances_on_profile() from public, anon, authenticated;
drop trigger if exists clearances_on_profile on public.profiles;
create trigger clearances_on_profile after insert or update of first_name, last_name on public.profiles
  for each row execute function public.clearances_on_profile();

-- Link any new rows right after an import
create or replace function public.clearances_after_import()
returns trigger language plpgsql security definer set search_path = public as $$
begin perform public.link_clearances(); return null; end $$;
revoke all on function public.clearances_after_import() from public, anon, authenticated;
drop trigger if exists clearances_after_import on public.clearances;
create trigger clearances_after_import after insert on public.clearances
  for each statement execute function public.clearances_after_import();

-- add_person: keep a student ID that a clearance match already filled in
create or replace function public.add_person(
  p_username text, p_first text, p_last text,
  p_role text default 'athlete', p_groups text[] default '{}',
  p_grade int default null, p_gender text default null, p_student_id text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare pid uuid;
begin
  if not public.is_coach() then raise exception 'coaches only'; end if;
  insert into public.profiles (username, first_name, last_name, role, groups, grade, gender)
  values (nullif(trim(coalesce(p_username, '')), ''), p_first, p_last, p_role, coalesce(p_groups, '{}'), p_grade, p_gender)
  returning id into pid;
  insert into public.profile_private (profile_id, student_id, setup_code)
  values (pid, p_student_id, upper(substr(md5(gen_random_uuid()::text), 1, 6)))
  on conflict (profile_id) do update set student_id = coalesce(excluded.student_id, public.profile_private.student_id);
  return pid;
end $$;

select json_build_object('status', 'Update 12 done',
  'clearances', (select count(*) from public.clearances),
  'linked', (select count(*) from public.clearances where profile_id is not null)) as result;
