-- =====================================================================
-- JVHS Jaguars Track Hub : Supabase setup
-- Paste this whole file into Supabase > SQL Editor > New query > Run.
-- Safe to run again: it skips anything that already exists.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. Helper: username -> login slug ("Coach Kevin" -> "coach.kevin")
-- ---------------------------------------------------------------------
create or replace function public.username_slug(u text)
returns text language sql immutable as $$
  select trim(both '.' from regexp_replace(lower(coalesce(u, '')), '[^a-z0-9]+', '.', 'g'))
$$;

-- ---------------------------------------------------------------------
-- 1. People
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid unique references auth.users(id) on delete set null,
  username       text not null check (public.username_slug(username) <> ''),
  first_name     text not null default '',
  last_name      text not null default '',
  role           text not null default 'athlete' check (role in ('athlete', 'coach')),
  is_head_coach  boolean not null default false,
  grade          int,
  grad_year      int,
  gender         text check (gender in ('M', 'F')),
  groups         text[] not null default '{}',     -- sprints, distance, jumps, hurdles, throws
  sprint_level   text check (sprint_level in ('Foundation', 'Developing', 'Emerging', 'Elite')),
  lead_coach_id  uuid references public.profiles(id) on delete set null,
  goals          text,
  active         boolean not null default true,     -- false = hidden / inactive
  created_at     timestamptz not null default now()
);
create unique index if not exists profiles_username_slug_key on public.profiles (public.username_slug(username));

-- Coach-only details (never shown to athletes)
create table if not exists public.profile_private (
  profile_id  uuid primary key references public.profiles(id) on delete cascade,
  student_id  text,
  setup_code  text,          -- one-time code a kid uses to set their own password
  coach_notes text
);

-- ---------------------------------------------------------------------
-- 2. Who am I? (used by every security rule below)
-- ---------------------------------------------------------------------
create or replace function public.my_profile_id()
returns uuid language sql stable security definer set search_path = public as $$
  select id from public.profiles where user_id = auth.uid() and active
$$;

create or replace function public.is_member()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where user_id = auth.uid() and active)
$$;

create or replace function public.is_coach()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where user_id = auth.uid() and active and role = 'coach')
$$;

create or replace function public.is_head_coach()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where user_id = auth.uid() and active and role = 'coach' and is_head_coach)
$$;

-- ---------------------------------------------------------------------
-- 3. Weekly plans (one row per group per week; Monday = week_start)
-- ---------------------------------------------------------------------
create table if not exists public.weekly_plans (
  group_name  text not null,                 -- sprints, distance, jumps, hurdles, throws
  week_start  date not null check (extract(isodow from week_start) = 1),
  days        jsonb not null default '{}',   -- { "mon": {...}, "tue": {...}, ... }
  updated_by  uuid references public.profiles(id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (group_name, week_start)
);

-- ---------------------------------------------------------------------
-- 4. Schedule: practices, meets, holidays, key dates
-- ---------------------------------------------------------------------
create table if not exists public.events (
  id               uuid primary key default gen_random_uuid(),
  kind             text not null check (kind in
                     ('practice', 'dual', 'invitational', 'winter', 'championship', 'cif',
                      'league', 'holiday', 'no_practice', 'key_date')),
  title            text not null,
  on_date          date not null,
  end_date         date,
  start_time       time,
  arrive_time      time,
  location         text,
  fee_note         text,
  notes            text,
  signup_open      boolean not null default false,
  answers          text not null default 'three' check (answers in ('three', 'two')),
                     -- three = going / late / can't ; two = available / not available
  answer_deadline  timestamptz,
  created_by       uuid references public.profiles(id) on delete set null,
  created_at       timestamptz not null default now()
);
create unique index if not exists events_one_practice_per_day on public.events (on_date) where kind = 'practice';
create index if not exists events_on_date_idx on public.events (on_date);

create table if not exists public.event_responses (
  event_id    uuid not null references public.events(id) on delete cascade,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  answer      text not null check (answer in ('going', 'late', 'cant', 'available', 'unavailable')),
  reason      text,
  updated_at  timestamptz not null default now(),
  primary key (event_id, profile_id),
  check (answer not in ('late', 'cant') or length(trim(coalesce(reason, ''))) > 0)
);

-- Is this event still taking answers right now?
create or replace function public.event_open(e uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.events ev
    where ev.id = e
      and ev.signup_open
      and (ev.answer_deadline is null or now() < ev.answer_deadline)
      and (ev.kind <> 'practice'
           or (now() at time zone 'America/Los_Angeles')::date = ev.on_date)   -- practices: day-of only
  )
$$;

-- Get (or make) the practice for a weekday. Answers lock at 3:30 PM that day.
create or replace function public.ensure_practice(d date)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  pid uuid;
begin
  if not public.is_member() then raise exception 'not signed in'; end if;
  select id into pid from public.events where kind = 'practice' and on_date = d;
  if pid is not null then return pid; end if;
  if extract(isodow from d) > 5 then return null; end if;
  if exists (select 1 from public.events where on_date = d and kind in ('holiday', 'no_practice')) then
    return null;
  end if;
  insert into public.events (kind, title, on_date, start_time, signup_open, answers, answer_deadline)
  values ('practice', 'Practice', d, '16:00', true, 'three',
          (d + time '15:30') at time zone 'America/Los_Angeles')
  on conflict do nothing
  returning id into pid;
  if pid is null then
    select id into pid from public.events where kind = 'practice' and on_date = d;
  end if;
  return pid;
end $$;

-- ---------------------------------------------------------------------
-- 5. Attendance (coaches only)
-- ---------------------------------------------------------------------
create table if not exists public.attendance (
  practice_date  date not null,
  profile_id     uuid not null references public.profiles(id) on delete cascade,
  status         text not null check (status in ('P', 'A', 'L', 'E')),
  note           text,
  marked_by      uuid references public.profiles(id) on delete set null,
  updated_at     timestamptz not null default now(),
  primary key (practice_date, profile_id)
);

-- ---------------------------------------------------------------------
-- 6. Marks, meet points, school records
-- ---------------------------------------------------------------------
create table if not exists public.marks (
  id            bigint generated always as identity primary key,
  profile_id    uuid not null references public.profiles(id) on delete cascade,
  event_name    text not null,                 -- "100", "1600", "Long jump", "110 hurdles" ...
  mark          text not null,                 -- as written: "12.54", "18-04.5"
  mark_value    numeric,                       -- seconds for running, inches for field
  timing        text check (timing in ('FAT', 'hand')),
  wind          text,
  meet_name     text,
  mark_date     date not null default current_date,
  season        text,                          -- "2026-27"
  status        text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  note          text,
  submitted_by  uuid default public.my_profile_id() references public.profiles(id) on delete set null,
  reviewed_by   uuid references public.profiles(id) on delete set null,
  reviewed_at   timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists marks_profile_idx on public.marks (profile_id);

create table if not exists public.meet_points (
  id          bigint generated always as identity primary key,
  season      text not null,
  meet_name   text not null,
  meet_date   date,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  event_name  text,
  points      numeric not null default 0,
  created_at  timestamptz not null default now()
);

create table if not exists public.school_records (
  id            bigint generated always as identity primary key,
  event_name    text not null,
  gender        text check (gender in ('M', 'F')),
  rank          int,
  athlete_name  text not null,
  mark          text not null,
  year          text
);

-- ---------------------------------------------------------------------
-- 7. Chat
-- ---------------------------------------------------------------------
create table if not exists public.chat_rooms (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('team', 'group', 'dm')),
  name        text,
  created_by  uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
create unique index if not exists chat_one_team_room on public.chat_rooms (kind) where kind = 'team';

create table if not exists public.chat_members (
  room_id       uuid not null references public.chat_rooms(id) on delete cascade,
  profile_id    uuid not null references public.profiles(id) on delete cascade,
  muted         boolean not null default false,
  last_read_at  timestamptz,
  joined_at     timestamptz not null default now(),
  primary key (room_id, profile_id)
);

create table if not exists public.messages (
  id          bigint generated always as identity primary key,
  room_id     uuid not null references public.chat_rooms(id) on delete cascade,
  sender_id   uuid not null default public.my_profile_id() references public.profiles(id) on delete set null,
  body        text,
  media_path  text,      -- photo path in the chat-photos bucket (video comes later)
  media_type  text,
  created_at  timestamptz not null default now(),
  deleted_at  timestamptz,   -- athlete "deleted" it: hidden from athletes, kept for coaches
  deleted_by  uuid references public.profiles(id) on delete set null,
  check (body is not null or media_path is not null)
);
create index if not exists messages_room_time_idx on public.messages (room_id, created_at desc);

create table if not exists public.announcements (
  id          bigint generated always as identity primary key,
  body        text not null,
  posted_by   uuid default public.my_profile_id() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  ends_at     timestamptz      -- empty = stays up (pinned) until a coach takes it down
);

create table if not exists public.notification_settings (
  profile_id     uuid primary key references public.profiles(id) on delete cascade,
  push_enabled   boolean not null default true,
  announcements  boolean not null default true,
  updated_at     timestamptz not null default now()
);

create table if not exists public.push_subscriptions (
  id          bigint generated always as identity primary key,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  created_at  timestamptz not null default now()
);

-- Chat access checks
create or replace function public.can_read_room(r uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_coach()
      or (public.is_member() and exists (select 1 from public.chat_rooms where id = r and kind = 'team'))
      or exists (select 1 from public.chat_members where room_id = r and profile_id = public.my_profile_id())
$$;

create or replace function public.can_post_room(r uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select (public.is_member() and exists (select 1 from public.chat_rooms where id = r and kind = 'team'))
      or exists (select 1 from public.chat_members where room_id = r and profile_id = public.my_profile_id())
$$;

-- Start (or reopen) a direct message with someone
create or replace function public.start_dm(other uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me uuid := public.my_profile_id();
  rid uuid;
begin
  if me is null then raise exception 'not signed in'; end if;
  if other = me then raise exception 'pick someone else'; end if;
  if not exists (select 1 from public.profiles where id = other and active) then
    raise exception 'that person is not on the team';
  end if;
  select r.id into rid
  from public.chat_rooms r
  join public.chat_members a on a.room_id = r.id and a.profile_id = me
  join public.chat_members b on b.room_id = r.id and b.profile_id = other
  where r.kind = 'dm'
  limit 1;
  if rid is not null then return rid; end if;
  insert into public.chat_rooms (kind, created_by) values ('dm', me) returning id into rid;
  insert into public.chat_members (room_id, profile_id) values (rid, me), (rid, other);
  return rid;
end $$;

-- Coach makes a group chat with the people picked
create or replace function public.create_group_chat(group_name text, member_ids uuid[])
returns uuid language plpgsql security definer set search_path = public as $$
declare
  me uuid := public.my_profile_id();
  rid uuid;
begin
  if not public.is_coach() then raise exception 'only coaches make group chats'; end if;
  insert into public.chat_rooms (kind, name, created_by) values ('group', group_name, me) returning id into rid;
  insert into public.chat_members (room_id, profile_id)
  select rid, p from unnest(array_append(member_ids, me)) as p
  on conflict do nothing;
  return rid;
end $$;

-- "Delete" a message: hidden for athletes, copy kept for coaches
create or replace function public.delete_message(msg bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  update public.messages
     set deleted_at = now(), deleted_by = public.my_profile_id()
   where id = msg
     and deleted_at is null
     and (sender_id = public.my_profile_id() or public.is_coach());
end $$;

-- Head coach only: wipe chat history older than a date
create or replace function public.clear_chat_history(before timestamptz)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not public.is_head_coach() then raise exception 'head coach only'; end if;
  delete from public.messages where created_at < before;
  get diagnostics n = row_count;
  return n;
end $$;

-- Coach adds an athlete (or coach) to the roster with a fresh setup code
create or replace function public.add_person(
  p_username text, p_first text, p_last text,
  p_role text default 'athlete', p_groups text[] default '{}',
  p_grade int default null, p_gender text default null, p_student_id text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare pid uuid;
begin
  if not public.is_coach() then raise exception 'coaches only'; end if;
  insert into public.profiles (username, first_name, last_name, role, groups, grade, gender)
  values (p_username, p_first, p_last, p_role, coalesce(p_groups, '{}'), p_grade, p_gender)
  returning id into pid;
  insert into public.profile_private (profile_id, student_id, setup_code)
  values (pid, p_student_id, upper(substr(md5(gen_random_uuid()::text), 1, 6)));
  return pid;
end $$;

-- Coach makes a new setup code (kid lost it, or needs to set up again)
create or replace function public.new_setup_code(p uuid)
returns text language plpgsql security definer set search_path = public as $$
declare c text := upper(substr(md5(gen_random_uuid()::text), 1, 6));
begin
  if not public.is_coach() then raise exception 'coaches only'; end if;
  insert into public.profile_private (profile_id, setup_code) values (p, c)
  on conflict (profile_id) do update set setup_code = excluded.setup_code;
  return c;
end $$;

-- ---------------------------------------------------------------------
-- 8. Security rules (row level security)
-- ---------------------------------------------------------------------
alter table public.profiles              enable row level security;
alter table public.profile_private       enable row level security;
alter table public.weekly_plans          enable row level security;
alter table public.events                enable row level security;
alter table public.event_responses       enable row level security;
alter table public.attendance            enable row level security;
alter table public.marks                 enable row level security;
alter table public.meet_points           enable row level security;
alter table public.school_records        enable row level security;
alter table public.chat_rooms            enable row level security;
alter table public.chat_members          enable row level security;
alter table public.messages              enable row level security;
alter table public.announcements         enable row level security;
alter table public.notification_settings enable row level security;
alter table public.push_subscriptions    enable row level security;

-- profiles: whole team can see the roster; coaches edit it
drop policy if exists "team reads roster" on public.profiles;
create policy "team reads roster" on public.profiles for select to authenticated using (public.is_member());
drop policy if exists "coaches edit roster" on public.profiles;
create policy "coaches edit roster" on public.profiles for all to authenticated
  using (public.is_coach()) with check (public.is_coach());

-- profile_private: coaches only
drop policy if exists "coaches only" on public.profile_private;
create policy "coaches only" on public.profile_private for all to authenticated
  using (public.is_coach()) with check (public.is_coach());

-- weekly plans, events, points, records: team reads, coaches write
do $$
declare t text;
begin
  foreach t in array array['weekly_plans', 'events', 'meet_points', 'school_records'] loop
    execute format('drop policy if exists "team reads" on public.%I', t);
    execute format('create policy "team reads" on public.%I for select to authenticated using (public.is_member())', t);
    execute format('drop policy if exists "coaches write" on public.%I', t);
    execute format('create policy "coaches write" on public.%I for all to authenticated using (public.is_coach()) with check (public.is_coach())', t);
  end loop;
end $$;

-- event responses: names visible to the team; you answer for yourself before the deadline
drop policy if exists "team reads answers" on public.event_responses;
create policy "team reads answers" on public.event_responses for select to authenticated using (public.is_member());
drop policy if exists "answer for yourself" on public.event_responses;
create policy "answer for yourself" on public.event_responses for insert to authenticated
  with check (profile_id = public.my_profile_id() and public.event_open(event_id));
drop policy if exists "change your answer" on public.event_responses;
create policy "change your answer" on public.event_responses for update to authenticated
  using (profile_id = public.my_profile_id() and public.event_open(event_id))
  with check (profile_id = public.my_profile_id() and public.event_open(event_id));
drop policy if exists "remove your answer" on public.event_responses;
create policy "remove your answer" on public.event_responses for delete to authenticated
  using (profile_id = public.my_profile_id() and public.event_open(event_id));
drop policy if exists "coaches manage answers" on public.event_responses;
create policy "coaches manage answers" on public.event_responses for all to authenticated
  using (public.is_coach()) with check (public.is_coach());

-- attendance: coaches only (kids never see it)
drop policy if exists "coaches only" on public.attendance;
create policy "coaches only" on public.attendance for all to authenticated
  using (public.is_coach()) with check (public.is_coach());

-- marks: team sees approved marks; you see your own pending ones; kids submit their own for approval
drop policy if exists "read marks" on public.marks;
create policy "read marks" on public.marks for select to authenticated
  using (public.is_member() and (status = 'approved' or profile_id = public.my_profile_id() or public.is_coach()));
drop policy if exists "submit your own" on public.marks;
create policy "submit your own" on public.marks for insert to authenticated
  with check (profile_id = public.my_profile_id() and status = 'pending' and reviewed_by is null);
drop policy if exists "pull back your pending" on public.marks;
create policy "pull back your pending" on public.marks for delete to authenticated
  using (profile_id = public.my_profile_id() and status = 'pending');
drop policy if exists "coaches manage marks" on public.marks;
create policy "coaches manage marks" on public.marks for all to authenticated
  using (public.is_coach()) with check (public.is_coach());

-- chat rooms
drop policy if exists "see your rooms" on public.chat_rooms;
create policy "see your rooms" on public.chat_rooms for select to authenticated using (public.can_read_room(id));
drop policy if exists "coaches manage rooms" on public.chat_rooms;
create policy "coaches manage rooms" on public.chat_rooms for all to authenticated
  using (public.is_coach()) with check (public.is_coach());

-- chat members
drop policy if exists "see room members" on public.chat_members;
create policy "see room members" on public.chat_members for select to authenticated using (public.can_read_room(room_id));
drop policy if exists "your own mute and read marker" on public.chat_members;
create policy "your own mute and read marker" on public.chat_members for update to authenticated
  using (profile_id = public.my_profile_id()) with check (profile_id = public.my_profile_id());
drop policy if exists "coaches manage members" on public.chat_members;
create policy "coaches manage members" on public.chat_members for all to authenticated
  using (public.is_coach()) with check (public.is_coach());
-- kids may only change "muted" and "last_read_at" on their own row
revoke update on public.chat_members from authenticated;
grant update (muted, last_read_at) on public.chat_members to authenticated;

-- messages: read rooms you're in (coaches read all, including deleted); post as yourself
drop policy if exists "read messages" on public.messages;
create policy "read messages" on public.messages for select to authenticated
  using (public.can_read_room(room_id) and (deleted_at is null or public.is_coach()));
drop policy if exists "post as yourself" on public.messages;
create policy "post as yourself" on public.messages for insert to authenticated
  with check (sender_id = public.my_profile_id() and public.can_post_room(room_id) and deleted_at is null);
drop policy if exists "head coach clears" on public.messages;
create policy "head coach clears" on public.messages for delete to authenticated using (public.is_head_coach());
-- no update policy: "delete" goes through delete_message(), which keeps a copy

-- announcements: team reads, any coach posts or takes down
drop policy if exists "team reads" on public.announcements;
create policy "team reads" on public.announcements for select to authenticated using (public.is_member());
drop policy if exists "coaches post" on public.announcements;
create policy "coaches post" on public.announcements for all to authenticated
  using (public.is_coach()) with check (public.is_coach());

-- notification settings and push sign-ups: your own only
drop policy if exists "your own" on public.notification_settings;
create policy "your own" on public.notification_settings for all to authenticated
  using (profile_id = public.my_profile_id()) with check (profile_id = public.my_profile_id());
drop policy if exists "your own" on public.push_subscriptions;
create policy "your own" on public.push_subscriptions for all to authenticated
  using (profile_id = public.my_profile_id()) with check (profile_id = public.my_profile_id());

-- Nobody signed out can read or write anything
revoke all on all tables in schema public from anon;
revoke execute on all functions in schema public from anon, public;
grant execute on function public.username_slug(text) to anon, authenticated;
grant execute on function
  public.my_profile_id(), public.is_member(), public.is_coach(), public.is_head_coach(),
  public.event_open(uuid), public.ensure_practice(date),
  public.can_read_room(uuid), public.can_post_room(uuid),
  public.start_dm(uuid), public.create_group_chat(text, uuid[]),
  public.delete_message(bigint), public.clear_chat_history(timestamptz),
  public.add_person(text, text, text, text, text[], int, text, text),
  public.new_setup_code(uuid)
to authenticated;

-- ---------------------------------------------------------------------
-- 9. Live updates (chat, announcements, sign-ups refresh on their own)
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['messages', 'announcements', 'event_responses', 'events', 'weekly_plans', 'chat_rooms', 'chat_members'] loop
    if not exists (select 1 from pg_publication_tables
                   where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 10. Photo storage (chat photos are private; logos are public)
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('chat-photos', 'chat-photos', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'image/gif'])
on conflict (id) do nothing;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('branding', 'branding', true, 5242880,
        array['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'])
on conflict (id) do nothing;

-- chat photos are stored as  <room id>/<file name>
drop policy if exists "chat photos: read rooms you can read" on storage.objects;
create policy "chat photos: read rooms you can read" on storage.objects for select to authenticated
  using (bucket_id = 'chat-photos' and public.can_read_room(((storage.foldername(name))[1])::uuid));
drop policy if exists "chat photos: post to rooms you're in" on storage.objects;
create policy "chat photos: post to rooms you're in" on storage.objects for insert to authenticated
  with check (bucket_id = 'chat-photos' and public.can_post_room(((storage.foldername(name))[1])::uuid));
drop policy if exists "chat photos: head coach clears" on storage.objects;
create policy "chat photos: head coach clears" on storage.objects for delete to authenticated
  using (bucket_id = 'chat-photos' and public.is_head_coach());

drop policy if exists "branding: coaches upload" on storage.objects;
create policy "branding: coaches upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'branding' and public.is_coach());
drop policy if exists "branding: coaches replace" on storage.objects;
create policy "branding: coaches replace" on storage.objects for update to authenticated
  using (bucket_id = 'branding' and public.is_coach());
drop policy if exists "branding: coaches remove" on storage.objects;
create policy "branding: coaches remove" on storage.objects for delete to authenticated
  using (bucket_id = 'branding' and public.is_coach());

-- ---------------------------------------------------------------------
-- 11. Starting data: team chat room and the coaching staff
-- ---------------------------------------------------------------------
insert into public.chat_rooms (kind, name)
select 'team', 'Jaguars Track & Field'
where not exists (select 1 from public.chat_rooms where kind = 'team');

insert into public.profiles (username, first_name, last_name, role, is_head_coach)
values
  ('Coach Kevin',   'Coach', 'Kevin',   'coach', true),
  ('Coach Scott',   'Coach', 'Scott',   'coach', false),
  ('Coach Hidalgo', 'Coach', 'Hidalgo', 'coach', false),
  ('Coach Soto',    'Coach', 'Soto',    'coach', false),
  ('Coach Chase',   'Coach', 'Chase',   'coach', false),
  ('Coach Raul',    'Coach', 'Raul',    'coach', false),
  ('Coach Naomy',   'Coach', 'Naomy',   'coach', false)
on conflict do nothing;

insert into public.profile_private (profile_id, setup_code)
select p.id, upper(substr(md5(gen_random_uuid()::text), 1, 6))
from public.profiles p
where p.role = 'coach'
on conflict (profile_id) do nothing;

-- ---------------------------------------------------------------------
-- Done. The results grid shows each coach's one-time setup code.
-- ---------------------------------------------------------------------
select p.username, pp.setup_code
from public.profiles p
join public.profile_private pp on pp.profile_id = p.id
where p.role = 'coach' and p.user_id is null
order by p.is_head_coach desc, p.username;
