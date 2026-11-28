-- =====================================================================
-- JVHS Jaguars Track Hub : update 2 (chat screens)
-- Unread counts and the chat list. Safe to run again.
-- =====================================================================

-- Where each person has read up to in each chat (kept apart from
-- membership, so a coach reading a chat doesn't join it)
create table if not exists public.chat_reads (
  room_id       uuid not null references public.chat_rooms(id) on delete cascade,
  profile_id    uuid not null references public.profiles(id) on delete cascade,
  last_read_at  timestamptz not null default now(),
  primary key (room_id, profile_id)
);
alter table public.chat_reads enable row level security;
drop policy if exists "your own read marks" on public.chat_reads;
create policy "your own read marks" on public.chat_reads for all to authenticated
  using (profile_id = public.my_profile_id())
  with check (profile_id = public.my_profile_id() and public.can_read_room(room_id));
grant select, insert, update, delete on public.chat_reads to authenticated;
grant all on public.chat_reads to service_role;
revoke all on public.chat_reads from anon;

-- Mark a chat read up to now
create or replace function public.mark_room_read(r uuid)
returns void language sql security invoker set search_path = public as $$
  insert into public.chat_reads (room_id, profile_id, last_read_at)
  values (r, public.my_profile_id(), now())
  on conflict (room_id, profile_id) do update set last_read_at = now();
$$;

-- Every chat you can see, with its newest message and your unread count.
-- Unread only counts in the team chat and chats you're in.
create or replace function public.chat_list()
returns table (
  id uuid, kind text, name text, created_at timestamptz,
  members uuid[], is_member boolean,
  last_id bigint, last_sender uuid, last_body text, last_has_photo boolean, last_at timestamptz,
  unread int
)
language sql stable security invoker set search_path = public as $$
  with me as (select public.my_profile_id() as pid,
                     (select p.created_at from public.profiles p where p.id = public.my_profile_id()) as since)
  select r.id, r.kind, r.name, r.created_at,
         coalesce((select array_agg(m.profile_id) from public.chat_members m where m.room_id = r.id), '{}'),
         (r.kind = 'team' or exists (select 1 from public.chat_members m where m.room_id = r.id and m.profile_id = me.pid)),
         lm.id, lm.sender_id, lm.body, lm.media_path is not null, lm.created_at,
         case when r.kind = 'team' or my.profile_id is not null then
           (select count(*)::int from public.messages x
             where x.room_id = r.id and x.deleted_at is null
               and x.sender_id is distinct from me.pid
               and x.created_at > coalesce(rd.last_read_at, my.joined_at, me.since, '-infinity'))
         else 0 end
  from public.chat_rooms r
  cross join me
  left join public.chat_members my on my.room_id = r.id and my.profile_id = me.pid
  left join public.chat_reads rd on rd.room_id = r.id and rd.profile_id = me.pid
  left join lateral (
    select x.id, x.sender_id, x.body, x.media_path, x.created_at
    from public.messages x
    where x.room_id = r.id and x.deleted_at is null
    order by x.created_at desc limit 1
  ) lm on true
  order by coalesce(lm.created_at, r.created_at) desc;
$$;

grant execute on function public.mark_room_read(uuid), public.chat_list() to authenticated;
revoke execute on function public.mark_room_read(uuid), public.chat_list() from anon, public;

select json_build_object(
  'status', 'Update 2 done',
  'team_chat', (select count(*) from public.chat_rooms where kind = 'team'),
  'messages_live', exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'messages'),
  'photos_upload_allowed', has_table_privilege('authenticated', 'storage.objects', 'insert')
) as result;
