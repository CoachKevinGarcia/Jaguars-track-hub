-- Read only. Counts only. Confirms the Dec 16 merge of three twice-entered athletes is fully in place.
select json_build_object(
  'kept_entries', (select count(*) from public.profiles where active and role = 'athlete'
     and id in ('969d1d29-9372-4903-8a32-29c064cb5a6b', 'a65cca3d-5d15-4d8e-9c85-a3a1aebdbeaa', 'e45fc47b-4eb2-4ad5-9abc-d77287e2ae86')),
  'kept_on_current_login', (select count(*) from public.profiles p join auth.users u on u.id = p.user_id
     where (p.id, p.user_id) in (('969d1d29-9372-4903-8a32-29c064cb5a6b', '2fef30c7-faae-4748-80e7-415368e870c2'),
                                 ('a65cca3d-5d15-4d8e-9c85-a3a1aebdbeaa', '97fc301f-c486-4e07-8456-a79651982551'),
                                 ('e45fc47b-4eb2-4ad5-9abc-d77287e2ae86', 'd74e8f6b-bd95-4c56-a2f7-82924a7fc3c2'))),
  'newer_entries_left', (select count(*) from public.profiles
     where id in ('5e0d17d4-cde7-4b59-b7ca-88471b7b699e', 'b45cb015-9826-4b8c-8809-c0bc886d74d5', '6038eac6-68c6-4701-aecd-edefd233bf28')),
  'old_logins_left', (select count(*) from auth.users
     where id in ('070ee4dd-b2fd-4f78-b83d-6fbea40d90c2', 'ce7238a5-82c1-4976-ac95-60c62366c3c8')),
  'saved_items_naming_removed_entries', (select count(*) from public.app_docs x
     where x.id ~ '5e0d17d4-cde7-4b59-b7ca-88471b7b699e|b45cb015-9826-4b8c-8809-c0bc886d74d5|6038eac6-68c6-4701-aecd-edefd233bf28'
        or x.data::text ~ '5e0d17d4-cde7-4b59-b7ca-88471b7b699e|b45cb015-9826-4b8c-8809-c0bc886d74d5|6038eac6-68c6-4701-aecd-edefd233bf28'),
  'answers_on_kept', (select count(*) from public.app_docs x where x.collection = 'rsvp_ans'
     and x.data->>'aid' in ('969d1d29-9372-4903-8a32-29c064cb5a6b', 'e45fc47b-4eb2-4ad5-9abc-d77287e2ae86')),
  'test_day_rows_on_kept', (select count(*) from public.app_docs x, unnest(array['969d1d29-9372-4903-8a32-29c064cb5a6b', 'a65cca3d-5d15-4d8e-9c85-a3a1aebdbeaa', 'e45fc47b-4eb2-4ad5-9abc-d77287e2ae86']) k
     where x.collection = 'tests' and x.data->'r' ? k),
  'active_athletes', (select count(*) from public.profiles where role = 'athlete' and active),
  'private_rows_on_kept', (select count(*) from public.profile_private
     where profile_id in ('969d1d29-9372-4903-8a32-29c064cb5a6b', 'a65cca3d-5d15-4d8e-9c85-a3a1aebdbeaa', 'e45fc47b-4eb2-4ad5-9abc-d77287e2ae86'))
) as out;
