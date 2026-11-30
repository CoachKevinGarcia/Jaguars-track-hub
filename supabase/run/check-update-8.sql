-- Check update 8 as Coach Kevin, then undo everything (nothing is kept, no notifications go out)
create temp table if not exists check8 (result json);
truncate check8;
do $$
declare a bigint; b bigint; rt bigint; n1 int; n2 int; res json;
begin
  begin
    alter table public.messages disable trigger push_new_message;
    perform set_config('request.jwt.claims',
      json_build_object('sub', (select user_id from public.profiles where username = 'Coach Kevin'), 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
    insert into public.messages (room_id, sender_id, body)
      values ((select id from public.chat_rooms where kind = 'team'), public.my_profile_id(), 'zz check') returning id into a;
    insert into public.messages (room_id, sender_id, body, reply_to)
      values ((select id from public.chat_rooms where kind = 'team'), public.my_profile_id(), 'zz reply', a) returning id, reply_to into b, rt;
    insert into public.message_reactions (message_id, emoji) values (a, 'like');
    select count(*) into n1 from public.message_reactions where message_id = a;
    delete from public.message_reactions where message_id = a and emoji = 'like';
    get diagnostics n2 = row_count;
    res := json_build_object('signed_in_as_coach', public.is_coach(), 'reply_kept', rt = a,
                             'reaction_seen', n1, 'reaction_removed', n2);
    raise exception 'undo';
  exception when others then
    if res is null then res := json_build_object('error', sqlerrm); end if;
  end;
  insert into check8 values (res);
end $$;
select result from check8;
