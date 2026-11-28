-- =====================================================================
-- JVHS Jaguars Track Hub : table permissions
-- This Supabase project doesn't give new tables to the app's roles
-- automatically, so the sign-in function and the app were refused.
-- This gives them back. Row-level security still decides who sees what.
-- Safe to run again.
-- =====================================================================

grant usage on schema public to anon, authenticated, service_role;

-- The sign-in function (admin key) can use everything
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- Signed-in team members: row-level security rules decide what each person can do
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;

-- Chat members: people can only change their own mute and read marker
revoke update on public.chat_members from authenticated;
grant update (muted, last_read_at) on public.chat_members to authenticated;

-- Functions the app calls
grant execute on function
  public.username_slug(text),
  public.my_profile_id(), public.is_member(), public.is_coach(), public.is_head_coach(),
  public.event_open(uuid), public.ensure_practice(date),
  public.can_read_room(uuid), public.can_post_room(uuid),
  public.start_dm(uuid), public.create_group_chat(text, uuid[]),
  public.delete_message(bigint), public.clear_chat_history(timestamptz),
  public.add_person(text, text, text, text, text[], int, text, text),
  public.new_setup_code(uuid),
  public.jsonb_merge_deep(jsonb, jsonb),
  public.app_docs_update(text, text, jsonb)
to authenticated;

-- Signed-out visitors still get nothing
revoke all on all tables in schema public from anon;

-- Tables, sequences and functions added later get the same
alter default privileges for role postgres in schema public grant all on tables to service_role;
alter default privileges for role postgres in schema public grant all on sequences to service_role;
alter default privileges for role postgres in schema public grant execute on functions to service_role;
alter default privileges for role postgres in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges for role postgres in schema public grant usage, select on sequences to authenticated;

select json_build_object(
  'status', 'Permissions done',
  'service_role_can_read_profiles', has_table_privilege('service_role', 'public.profiles', 'select'),
  'service_role_can_update_profile_private', has_table_privilege('service_role', 'public.profile_private', 'update'),
  'authenticated_can_read_profiles', has_table_privilege('authenticated', 'public.profiles', 'select'),
  'anon_can_read_profiles', has_table_privilege('anon', 'public.profiles', 'select')
) as result;
