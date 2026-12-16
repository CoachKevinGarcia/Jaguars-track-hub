-- Merge three athletes who were each on the roster twice (Kevin's yes, Dec 16).
-- For each pair: keep the older entry (marks, groups, roll, clearance), point the login the
-- athlete uses now at it, move their answers over, remove the empty newer entry, and delete
-- the older unused login. All or nothing: any surprise stops the whole run and changes nothing.
do $$
declare
  dry boolean := false;
  pairs uuid[][] := array[
    array['969d1d29-9372-4903-8a32-29c064cb5a6b'::uuid, '5e0d17d4-cde7-4b59-b7ca-88471b7b699e'::uuid],
    array['a65cca3d-5d15-4d8e-9c85-a3a1aebdbeaa'::uuid, 'b45cb015-9826-4b8c-8809-c0bc886d74d5'::uuid],
    array['e45fc47b-4eb2-4ad5-9abc-d77287e2ae86'::uuid, '6038eac6-68c6-4701-aecd-edefd233bf28'::uuid]];
  a uuid; b uuid; ua uuid; ub uuid; uname text; pa public.profiles; pb public.profiles;
  n int; i int; d record; newid text; moved int := 0; gone_logins int := 0; note text := '';
begin
  for i in 1 .. array_length(pairs, 1) loop
    a := pairs[i][1]; b := pairs[i][2];
    select * into pa from public.profiles where id = a;
    select * into pb from public.profiles where id = b;
    if pa.id is null or pb.id is null then raise exception 'pair %: an entry is missing', i; end if;
    if pa.role <> 'athlete' or pb.role <> 'athlete' then raise exception 'pair %: not athletes', i; end if;
    if public.norm_name(pa.first_name) is distinct from public.norm_name(pb.first_name)
       or public.norm_name(pa.last_name) is distinct from public.norm_name(pb.last_name) then
      raise exception 'pair %: names differ', i; end if;
    ua := pa.user_id; ub := pb.user_id; uname := pb.username;
    if ub is null then raise exception 'pair %: newer entry has no login', i; end if;
    if not exists (select 1 from auth.users where id = ub) then raise exception 'pair %: login row missing', i; end if;

    -- the newer entry must hold nothing this script does not move
    select (select count(*) from public.attendance where profile_id = b)
         + (select count(*) from public.marks where profile_id = b or submitted_by = b or reviewed_by = b)
         + (select count(*) from public.meet_points where profile_id = b)
         + (select count(*) from public.event_responses where profile_id = b)
         + (select count(*) from public.chat_members where profile_id = b)
         + (select count(*) from public.chat_mutes where profile_id = b)
         + (select count(*) from public.messages where sender_id = b or deleted_by = b)
         + (select count(*) from public.message_reactions where profile_id = b)
         + (select count(*) from public.push_subscriptions where profile_id = b)
         + (select count(*) from public.notification_settings where profile_id = b)
         + (select count(*) from public.videos where uploader = b)
         + (select count(*) from public.clearances where profile_id = b)
         + (select count(*) from public.announcements where posted_by = b)
         + (select count(*) from public.h_results where added_by = b)
         + (select count(*) from public.profiles where lead_coach_id = b)
      into n;
    if n > 0 then raise exception 'pair %: newer entry holds % rows this script does not move', i, n; end if;
    select count(*) into n from public.app_docs x
     where x.collection <> 'rsvp_ans' and (position(b::text in x.id) > 0 or position(b::text in x.data::text) > 0);
    if n > 0 then raise exception 'pair %: newer entry is named in % other saved items', i, n; end if;

    -- answers (going / late / can't) move to the kept entry; if both answered, the newer answer wins
    for d in select * from public.app_docs x where x.collection = 'rsvp_ans' and (x.data->>'aid' = b::text or position(b::text in x.id) > 0) loop
      newid := replace(d.id, b::text, a::text);
      if exists (select 1 from public.app_docs y where y.collection = 'rsvp_ans' and y.id = newid and y.updated_at >= d.updated_at) then
        delete from public.app_docs where collection = 'rsvp_ans' and id = d.id;
      else
        delete from public.app_docs where collection = 'rsvp_ans' and id = newid;
        update public.app_docs set id = newid, data = jsonb_set(data, '{aid}', to_jsonb(a::text)), updated_by = a
         where collection = 'rsvp_ans' and id = d.id;
        moved := moved + 1;
      end if;
    end loop;

    insert into public.chat_reads (room_id, profile_id, last_read_at)
      select room_id, a, last_read_at from public.chat_reads where profile_id = b
    on conflict (room_id, profile_id) do update set last_read_at = greatest(public.chat_reads.last_read_at, excluded.last_read_at);
    insert into public.profile_seen (profile_id, seen_at)
      select a, seen_at from public.profile_seen where profile_id = b
    on conflict (profile_id) do update set seen_at = greatest(public.profile_seen.seen_at, excluded.seen_at);
    update public.app_docs set updated_by = a where updated_by = b;

    -- personal email typed at the newest sign-up; student ID on the kept entry stays as it is
    update public.profile_private x
       set email = coalesce((select y.email from public.profile_private y where y.profile_id = b), x.email),
           setup_code = null, reset_asked = null
     where x.profile_id = a;

    delete from public.profiles where id = b;
    update public.profiles set user_id = ub, username = uname, active = true where id = a;

    if ua is not null and ua <> ub then
      if exists (select 1 from public.profiles where user_id = ua) then raise exception 'pair %: old login still in use', i; end if;
      delete from auth.users where id = ua;
      gone_logins := gone_logins + 1;
    end if;

    -- checks
    if not exists (select 1 from public.profiles p join auth.users u on u.id = p.user_id where p.id = a and p.user_id = ub and p.active) then
      raise exception 'pair %: kept entry is not on the current login', i; end if;
    if exists (select 1 from public.profiles where id = b) then raise exception 'pair %: newer entry still there', i; end if;
    if ua is not null and ua <> ub and exists (select 1 from auth.users where id = ua) then raise exception 'pair %: old login still there', i; end if;
    select count(*) into n from public.app_docs x where position(b::text in x.id) > 0 or position(b::text in x.data::text) > 0;
    if n > 0 then raise exception 'pair %: removed entry still named in % saved items', i, n; end if;
    select count(*) into n from public.app_docs x where x.collection = 'tests' and x.data->'r' ? a::text;
    note := note || format('pair %s ok, test days on kept entry %s; ', i, n);
  end loop;
  note := note || format('answers moved %s, old logins deleted %s, athletes now %s', moved, gone_logins,
            (select count(*) from public.profiles where role = 'athlete' and active));
  if dry then raise exception 'DRY RUN, nothing changed: %', note; end if;
  raise notice '%', note;
end $$;

select json_build_object(
  'kept_on_login', (select count(*) from public.profiles p join auth.users u on u.id = p.user_id
     where p.id in ('969d1d29-9372-4903-8a32-29c064cb5a6b', 'a65cca3d-5d15-4d8e-9c85-a3a1aebdbeaa', 'e45fc47b-4eb2-4ad5-9abc-d77287e2ae86')),
  'newer_entries_left', (select count(*) from public.profiles
     where id in ('5e0d17d4-cde7-4b59-b7ca-88471b7b699e', 'b45cb015-9826-4b8c-8809-c0bc886d74d5', '6038eac6-68c6-4701-aecd-edefd233bf28')),
  'active_athletes', (select count(*) from public.profiles where role = 'athlete' and active),
  'logins', (select count(*) from auth.users)
) as out;
