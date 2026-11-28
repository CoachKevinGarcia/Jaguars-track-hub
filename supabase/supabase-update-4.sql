-- =====================================================================
-- JVHS Jaguars Track Hub : update 4 (team video on Cloudflare R2)
-- Safe to run again. Run by .github/workflows/setup-video.yml.
-- The clips themselves live in Cloudflare R2; this keeps one row per clip
-- so the "video" Edge Function can check who may see it and the daily limit.
-- =====================================================================

create table if not exists public.videos (
  key           text primary key,               -- path of the clip in R2
  room_id       uuid not null references public.chat_rooms(id) on delete cascade,
  uploader      uuid not null references public.profiles(id) on delete cascade,
  size_bytes    bigint,
  content_type  text,
  created_at    timestamptz not null default now()
);
create index if not exists videos_uploader_day on public.videos (uploader, created_at);
alter table public.videos enable row level security;
-- no policies: only the video function (admin key) reads or writes this table
revoke all on public.videos from anon, authenticated;
grant all on public.videos to service_role;

-- Clips someone sent today (Pacific time), for the daily limit
create or replace function public.videos_today(p uuid)
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from public.videos
  where uploader = p
    and created_at >= (date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles');
$$;
revoke execute on function public.videos_today(uuid) from public, anon, authenticated;
grant execute on function public.videos_today(uuid) to service_role;

-- Room list: say whether the last message was a photo or a video
drop function if exists public.chat_list();
create function public.chat_list()
returns table (
  id uuid, kind text, name text, created_at timestamptz,
  members uuid[], is_member boolean,
  last_id bigint, last_sender uuid, last_body text, last_has_photo boolean, last_at timestamptz, last_media text,
  unread int
)
language sql stable security invoker set search_path = public as $$
  with me as (select public.my_profile_id() as pid,
                     (select p.created_at from public.profiles p where p.id = public.my_profile_id()) as since)
  select r.id, r.kind, r.name, r.created_at,
         coalesce((select array_agg(m.profile_id) from public.chat_members m where m.room_id = r.id), '{}'),
         (r.kind = 'team' or exists (select 1 from public.chat_members m where m.room_id = r.id and m.profile_id = me.pid)),
         lm.id, lm.sender_id, lm.body, lm.media_path is not null, lm.created_at, lm.media_type,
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
    select x.id, x.sender_id, x.body, x.media_path, x.media_type, x.created_at
    from public.messages x
    where x.room_id = r.id and x.deleted_at is null
    order by x.created_at desc limit 1
  ) lm on true
  order by coalesce(lm.created_at, r.created_at) desc;
$$;
grant execute on function public.chat_list() to authenticated;
revoke execute on function public.chat_list() from anon, public;

select json_build_object('status', 'Update 4 done',
  'videos_table', to_regclass('public.videos') is not null) as result;
