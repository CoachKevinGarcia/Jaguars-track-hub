-- =====================================================================
-- JVHS Jaguars Track Hub : update 9 (who has seen a chat message)
-- Safe to run again. Run with the "Run a SQL file on Supabase" workflow.
-- Uses the read marks the app already saves (chat_reads) when someone
-- has a chat open: anyone who read the chat after a message was sent has
-- seen it. No new table. Coaches only.
-- =====================================================================

-- How many people have seen each message (the sender doesn't count)
create or replace function public.message_view_counts(ids bigint[])
returns table (message_id bigint, viewers int)
language sql stable security definer set search_path = public as $$
  select m.id, count(p.id)::int
  from public.messages m
  left join public.chat_reads cr on cr.room_id = m.room_id
       and cr.last_read_at >= m.created_at and cr.profile_id <> m.sender_id
  left join public.profiles p on p.id = cr.profile_id and p.active
  where public.is_coach() and m.id = any(ids[1:200])
  group by m.id
$$;

-- Who has seen one message
create or replace function public.message_viewers(msg bigint)
returns table (profile_id uuid, seen_at timestamptz)
language sql stable security definer set search_path = public as $$
  select cr.profile_id, cr.last_read_at
  from public.messages m
  join public.chat_reads cr on cr.room_id = m.room_id
       and cr.last_read_at >= m.created_at and cr.profile_id <> m.sender_id
  join public.profiles p on p.id = cr.profile_id and p.active
  where public.is_coach() and m.id = msg
$$;

revoke execute on function public.message_view_counts(bigint[]), public.message_viewers(bigint) from anon, public;
grant execute on function public.message_view_counts(bigint[]), public.message_viewers(bigint) to authenticated, service_role;

select json_build_object('status', 'Update 9 done',
  'counts_fn', to_regprocedure('public.message_view_counts(bigint[])') is not null,
  'viewers_fn', to_regprocedure('public.message_viewers(bigint)') is not null,
  'athletes_cannot_call_as_anon', not has_function_privilege('anon', 'public.message_viewers(bigint)', 'execute')) as result;
