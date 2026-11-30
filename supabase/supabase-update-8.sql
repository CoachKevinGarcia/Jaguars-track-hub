-- =====================================================================
-- JVHS Jaguars Track Hub : update 8 (chat reactions and replies)
-- Safe to run again. Run with the "Run a SQL file on Supabase" workflow.
-- Long-press a message: react, copy, reply, delete.
-- =====================================================================

-- Replies: a message can quote an earlier message in the same chat
alter table public.messages add column if not exists reply_to bigint references public.messages(id) on delete set null;

create or replace function public.check_reply_to()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.reply_to is not null and not exists (
    select 1 from public.messages where id = new.reply_to and room_id = new.room_id
  ) then
    new.reply_to := null;
  end if;
  return new;
end $$;
drop trigger if exists check_reply_to on public.messages;
create trigger check_reply_to before insert on public.messages
  for each row execute function public.check_reply_to();

-- Reactions: one of six, one row per person per reaction per message
create table if not exists public.message_reactions (
  message_id  bigint not null references public.messages(id) on delete cascade,
  profile_id  uuid not null default public.my_profile_id() references public.profiles(id) on delete cascade,
  emoji       text not null check (emoji in ('like', 'heart', 'laugh', 'sad', 'wow', 'dislike')),
  created_at  timestamptz not null default now(),
  primary key (message_id, profile_id, emoji)
);
create index if not exists message_reactions_profile_idx on public.message_reactions (profile_id);

-- See reactions on messages you can see; react in chats you can post in
create or replace function public.can_read_message(msg bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.messages m
                 where m.id = msg and public.can_read_room(m.room_id)
                   and (m.deleted_at is null or public.is_coach()))
$$;
create or replace function public.can_react_message(msg bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.messages m
                 where m.id = msg and m.deleted_at is null and public.can_post_room(m.room_id))
$$;

alter table public.message_reactions enable row level security;
drop policy if exists "see reactions" on public.message_reactions;
create policy "see reactions" on public.message_reactions for select to authenticated
  using (public.can_read_message(message_id));
drop policy if exists "react as yourself" on public.message_reactions;
create policy "react as yourself" on public.message_reactions for insert to authenticated
  with check (profile_id = public.my_profile_id() and public.can_react_message(message_id));
drop policy if exists "take back your reaction" on public.message_reactions;
create policy "take back your reaction" on public.message_reactions for delete to authenticated
  using (profile_id = public.my_profile_id());

revoke all on public.message_reactions from anon, public;
grant select, insert, delete on public.message_reactions to authenticated;
grant all on public.message_reactions to service_role;
revoke execute on function public.can_read_message(bigint), public.can_react_message(bigint), public.check_reply_to() from anon, public;
grant execute on function public.can_read_message(bigint), public.can_react_message(bigint) to authenticated;

-- Live updates
do $$
begin
  if not exists (select 1 from pg_publication_tables
                 where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'message_reactions') then
    alter publication supabase_realtime add table public.message_reactions;
  end if;
end $$;

select json_build_object('status', 'Update 8 done',
  'reply_column', exists (select 1 from information_schema.columns
                          where table_schema = 'public' and table_name = 'messages' and column_name = 'reply_to'),
  'reactions_table', to_regclass('public.message_reactions') is not null,
  'can_react', has_table_privilege('authenticated', 'public.message_reactions', 'insert'),
  'realtime', exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and tablename = 'message_reactions')) as result;
