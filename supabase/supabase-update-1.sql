-- =====================================================================
-- JVHS Jaguars Track Hub : update 1 (connects the Track Hub app)
-- Run AFTER supabase-setup.sql. Paste into SQL Editor > New query > Run.
-- Safe to run again.
-- =====================================================================

-- Extra athlete details the app keeps (PRs, last season, goals, main group, squad)
alter table public.profiles add column if not exists extra jsonb not null default '{}';

-- New athletes get a username (first + last) and a setup code automatically
create or replace function public.profiles_fill_username()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  base text;
  candidate text;
  n int := 1;
begin
  if new.username is null or public.username_slug(new.username) = '' then
    base := trim(coalesce(new.first_name, '') || ' ' || coalesce(new.last_name, ''));
    if public.username_slug(base) = '' then base := 'Athlete'; end if;
    candidate := base;
    while exists (select 1 from public.profiles
                  where public.username_slug(username) = public.username_slug(candidate)
                    and id <> new.id) loop
      n := n + 1;
      candidate := base || ' ' || n;
    end loop;
    new.username := candidate;
  end if;
  return new;
end $$;

drop trigger if exists profiles_fill_username on public.profiles;
create trigger profiles_fill_username before insert on public.profiles
  for each row execute function public.profiles_fill_username();

create or replace function public.profiles_make_setup_code()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profile_private (profile_id, setup_code)
  values (new.id, upper(substr(md5(gen_random_uuid()::text), 1, 6)))
  on conflict (profile_id) do nothing;
  return new;
end $$;

drop trigger if exists profiles_make_setup_code on public.profiles;
create trigger profiles_make_setup_code after insert on public.profiles
  for each row execute function public.profiles_make_setup_code();

-- add_person now works with the automatic setup code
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
  on conflict (profile_id) do update set student_id = excluded.student_id;
  return pid;
end $$;

-- ---------------------------------------------------------------------
-- The app's own saved data (results, plans, attendance, sign-up answers,
-- submitted times, points, records, settings), one row per saved item.
-- ---------------------------------------------------------------------
create table if not exists public.app_docs (
  collection  text not null,
  id          text not null,
  data        jsonb not null default '{}',
  updated_by  uuid default public.my_profile_id() references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (collection, id)
);

alter table public.app_docs enable row level security;

-- Reading
drop policy if exists "read app data" on public.app_docs;
create policy "read app data" on public.app_docs for select to authenticated using (
  public.is_coach()
  or (public.is_member() and collection in ('results', 'plans', 'points', 'records', 'relays', 'meta', 'rsvp_ans'))
  or (collection = 'subs' and data->>'a' = public.my_profile_id()::text)
);
-- (attendance is coaches only)

-- Coaches can change anything
drop policy if exists "coaches write app data" on public.app_docs;
create policy "coaches write app data" on public.app_docs for all to authenticated
  using (public.is_coach()) with check (public.is_coach());

-- Athletes: answer practices / meets for themselves only
drop policy if exists "answer for yourself" on public.app_docs;
create policy "answer for yourself" on public.app_docs for insert to authenticated
  with check (collection = 'rsvp_ans' and data->>'aid' = public.my_profile_id()::text
              and id like '%|' || public.my_profile_id()::text);
drop policy if exists "change your answer" on public.app_docs;
create policy "change your answer" on public.app_docs for update to authenticated
  using (collection = 'rsvp_ans' and data->>'aid' = public.my_profile_id()::text)
  with check (collection = 'rsvp_ans' and data->>'aid' = public.my_profile_id()::text
              and id like '%|' || public.my_profile_id()::text);
drop policy if exists "remove your answer" on public.app_docs;
create policy "remove your answer" on public.app_docs for delete to authenticated
  using (collection = 'rsvp_ans' and data->>'aid' = public.my_profile_id()::text);

-- Athletes: send a time for approval, and pull back one that's still pending
drop policy if exists "submit your own time" on public.app_docs;
create policy "submit your own time" on public.app_docs for insert to authenticated
  with check (collection = 'subs' and data->>'a' = public.my_profile_id()::text and data->>'status' = 'pending');
drop policy if exists "pull back your pending time" on public.app_docs;
create policy "pull back your pending time" on public.app_docs for delete to authenticated
  using (collection = 'subs' and data->>'a' = public.my_profile_id()::text and data->>'status' = 'pending');

revoke all on public.app_docs from anon;

-- Save part of an item (the app's "update"): merges into what's there, a null removes a field
create or replace function public.jsonb_merge_deep(a jsonb, b jsonb)
returns jsonb language plpgsql immutable as $$
declare k text; v jsonb; r jsonb;
begin
  if a is null or jsonb_typeof(a) <> 'object' or b is null or jsonb_typeof(b) <> 'object' then
    return case when jsonb_typeof(b) = 'object' then jsonb_strip_nulls(b) else b end;
  end if;
  r := a;
  for k, v in select * from jsonb_each(b) loop
    if jsonb_typeof(v) = 'null' then r := r - k;
    elsif jsonb_typeof(v) = 'object' then r := r || jsonb_build_object(k, public.jsonb_merge_deep(r->k, v));
    else r := r || jsonb_build_object(k, v);
    end if;
  end loop;
  return r;
end $$;

create or replace function public.app_docs_update(c text, i text, patch jsonb)
returns void language sql security invoker set search_path = public as $$
  insert into public.app_docs (collection, id, data)
  values (c, i, public.jsonb_merge_deep('{}'::jsonb, patch))
  on conflict (collection, id) do update
    set data = public.jsonb_merge_deep(public.app_docs.data, patch),
        updated_at = now(),
        updated_by = public.my_profile_id();
$$;
grant execute on function public.app_docs_update(text, text, jsonb) to authenticated;
revoke execute on function public.app_docs_update(text, text, jsonb) from anon;

-- Live updates
do $$
declare t text;
begin
  foreach t in array array['app_docs', 'profiles'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

select 'Update 1 done' as status;
