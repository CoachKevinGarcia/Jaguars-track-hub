-- =====================================================================
-- JVHS Jaguars Track Hub : update 3 (phone notifications and mute)
-- Safe to run again. Run by .github/workflows/setup-push.yml, which also
-- saves the sender's secret where the trigger below can read it.
-- =====================================================================

create extension if not exists pg_net;

-- Mute a chat for yourself (works for the team chat too, which athletes
-- read without being listed as members)
create table if not exists public.chat_mutes (
  room_id     uuid not null references public.chat_rooms(id) on delete cascade,
  profile_id  uuid not null references public.profiles(id) on delete cascade,
  muted_at    timestamptz not null default now(),
  primary key (room_id, profile_id)
);
alter table public.chat_mutes enable row level security;
drop policy if exists "your own mutes" on public.chat_mutes;
create policy "your own mutes" on public.chat_mutes for all to authenticated
  using (profile_id = public.my_profile_id())
  with check (profile_id = public.my_profile_id() and public.can_read_room(room_id));
grant select, insert, delete on public.chat_mutes to authenticated;
grant all on public.chat_mutes to service_role;
revoke all on public.chat_mutes from anon;

-- Your own notification settings and phone sign-ups
grant select, insert, update, delete on public.notification_settings to authenticated;
grant select, insert, update, delete on public.push_subscriptions to authenticated;
grant usage, select on all sequences in schema public to authenticated;
grant all on public.notification_settings, public.push_subscriptions to service_role;
revoke all on public.notification_settings, public.push_subscriptions from anon;
alter table public.notification_settings alter column profile_id set default public.my_profile_id();
alter table public.push_subscriptions alter column profile_id set default public.my_profile_id();

-- A phone that signs in as someone else takes over that phone's sign-up
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void language plpgsql security definer set search_path = public as $$
declare me uuid := public.my_profile_id();
begin
  if me is null then raise exception 'not signed in'; end if;
  insert into public.push_subscriptions (profile_id, endpoint, p256dh, auth)
  values (me, p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set profile_id = me, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
end $$;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
revoke execute on function public.save_push_subscription(text, text, text) from anon, public;

-- Where the sender lives and the secret it checks (kept out of the app's reach)
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
create table if not exists private.settings (key text primary key, value text not null);
revoke all on private.settings from public, anon, authenticated;

create or replace function private.call_push(payload jsonb)
returns void language plpgsql security definer set search_path = public, private as $$
declare s text;
begin
  select value into s from private.settings where key = 'push_hook_secret';
  if s is null then return; end if;
  perform net.http_post(
    url := 'https://qgfiswvzgtnqpzxcryic.supabase.co/functions/v1/push',
    body := payload,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-hook-secret', s),
    timeout_milliseconds := 8000);
exception when others then
  -- a notification problem never stops a message from being saved
  raise warning 'push not sent: %', sqlerrm;
end $$;
revoke all on function private.call_push(jsonb) from public, anon, authenticated;

create or replace function private.on_new_message()
returns trigger language plpgsql security definer set search_path = public, private as $$
begin
  perform private.call_push(jsonb_build_object('action', 'message', 'id', new.id));
  return new;
end $$;

create or replace function private.on_new_announcement()
returns trigger language plpgsql security definer set search_path = public, private as $$
begin
  perform private.call_push(jsonb_build_object('action', 'announcement', 'id', new.id));
  return new;
end $$;

drop trigger if exists push_new_message on public.messages;
create trigger push_new_message after insert on public.messages
  for each row execute function private.on_new_message();

drop trigger if exists push_new_announcement on public.announcements;
create trigger push_new_announcement after insert on public.announcements
  for each row execute function private.on_new_announcement();

select json_build_object(
  'status', 'Update 3 done',
  'pg_net', exists (select 1 from pg_extension where extname = 'pg_net'),
  'triggers', (select count(*) from pg_trigger where tgname in ('push_new_message', 'push_new_announcement'))
) as result;
