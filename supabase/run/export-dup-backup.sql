-- Read only. Full copy of six roster entries (three athletes entered twice) before they are merged.
-- Only ever run by export-private.yml, which encrypts the output.
with ids(id) as (values
  ('969d1d29-9372-4903-8a32-29c064cb5a6b'::uuid), ('5e0d17d4-cde7-4b59-b7ca-88471b7b699e'::uuid),
  ('a65cca3d-5d15-4d8e-9c85-a3a1aebdbeaa'::uuid), ('b45cb015-9826-4b8c-8809-c0bc886d74d5'::uuid),
  ('e45fc47b-4eb2-4ad5-9abc-d77287e2ae86'::uuid), ('6038eac6-68c6-4701-aecd-edefd233bf28'::uuid))
select json_build_object(
  'now', now(),
  'profiles', (select json_agg(to_jsonb(p)) from public.profiles p where p.id in (select id from ids)),
  'private', (select json_agg(to_jsonb(pp) - 'setup_code') from public.profile_private pp where pp.profile_id in (select id from ids)),
  'has_code', (select json_agg(json_build_object('profile_id', pp.profile_id, 'has_code', pp.setup_code is not null)) from public.profile_private pp where pp.profile_id in (select id from ids)),
  'logins', (select json_agg(json_build_object('id', u.id, 'login', u.email, 'made', u.created_at, 'last_sign_in', u.last_sign_in_at,
               'app_meta', u.raw_app_meta_data, 'user_meta', u.raw_user_meta_data,
               'sessions', (select count(*) from auth.sessions s where s.user_id = u.id)))
             from auth.users u where u.id in (select user_id from public.profiles where id in (select id from ids))),
  'seen', (select json_agg(to_jsonb(x)) from public.profile_seen x where x.profile_id in (select id from ids)),
  'chat_reads', (select json_agg(to_jsonb(x)) from public.chat_reads x where x.profile_id in (select id from ids)),
  'chat_members', (select json_agg(to_jsonb(x)) from public.chat_members x where x.profile_id in (select id from ids)),
  'chat_mutes', (select json_agg(to_jsonb(x)) from public.chat_mutes x where x.profile_id in (select id from ids)),
  'notification_settings', (select json_agg(to_jsonb(x)) from public.notification_settings x where x.profile_id in (select id from ids)),
  'event_responses', (select json_agg(to_jsonb(x)) from public.event_responses x where x.profile_id in (select id from ids)),
  'clearances', (select json_agg(json_build_object('profile_id', x.profile_id, 'cleared', x.cleared)) from public.clearances x where x.profile_id in (select id from ids)),
  'counts', (select json_agg(json_build_object('id', i.id,
               'attendance', (select count(*) from public.attendance x where x.profile_id = i.id),
               'marks', (select count(*) from public.marks x where x.profile_id = i.id or x.submitted_by = i.id or x.reviewed_by = i.id),
               'meet_points', (select count(*) from public.meet_points x where x.profile_id = i.id),
               'messages', (select count(*) from public.messages x where x.sender_id = i.id or x.deleted_by = i.id),
               'reactions', (select count(*) from public.message_reactions x where x.profile_id = i.id),
               'push_subs', (select count(*) from public.push_subscriptions x where x.profile_id = i.id),
               'videos', (select count(*) from public.videos x where x.uploader = i.id),
               'h_results', (select count(*) from public.h_results x where x.added_by = i.id),
               'announcements', (select count(*) from public.announcements x where x.posted_by = i.id),
               'docs_by', (select count(*) from public.app_docs x where x.updated_by = i.id))) from ids i),
  'docs', (select json_agg(json_build_object('c', d.collection, 'id', d.id, 'data', d.data, 'updated_by', d.updated_by, 'at', d.updated_at))
            from public.app_docs d
            where d.collection in ('tests', 'attendance', 'rsvp_ans')
               or exists (select 1 from ids i where position(i.id::text in d.id) > 0 or position(i.id::text in d.data::text) > 0))
) as out;
