-- Check update 9, then undo everything (nothing is kept, no notifications go out)
create temp table if not exists check9 (result json);
truncate check9;
do $$
declare a bigint; team uuid; coach uuid; kid uuid; n_coach int; n_list int; n_kid int; res json;
begin
  begin
    alter table public.messages disable trigger push_new_message;
    select id into team from public.chat_rooms where kind = 'team';
    select id into coach from public.profiles where username = 'Coach Kevin';
    select id into kid from public.profiles where role = 'athlete' and active and user_id is not null limit 1;
    -- a message from the coach, then a pretend athlete reads the team chat
    insert into public.messages (room_id, sender_id, body) values (team, coach, 'zz check') returning id into a;
    if kid is not null then
      insert into public.chat_reads (room_id, profile_id, last_read_at) values (team, kid, now() + interval '1 second')
        on conflict (room_id, profile_id) do update set last_read_at = now() + interval '1 second';
    end if;
    -- as Coach Kevin
    perform set_config('request.jwt.claims',
      json_build_object('sub', (select user_id from public.profiles where id = coach), 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    select viewers into n_coach from public.message_view_counts(array[a]);
    select count(*) into n_list from public.message_viewers(a);
    -- as the athlete (should get nothing)
    if kid is not null then
      perform set_config('request.jwt.claims',
        json_build_object('sub', (select user_id from public.profiles where id = kid), 'role', 'authenticated')::text, true);
      select count(*) into n_kid from public.message_view_counts(array[a]);
    end if;
    res := json_build_object('athlete_with_login_found', kid is not null, 'coach_count', n_coach,
                             'coach_list', n_list, 'athlete_sees_rows', n_kid);
    raise exception 'undo';
  exception when others then
    if res is null then res := json_build_object('error', sqlerrm); end if;
  end;
  insert into check9 values (res);
end $$;
select result from check9;
