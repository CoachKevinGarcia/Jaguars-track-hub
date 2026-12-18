-- Read only: shapes and counts of the data the athlete profile will show. No names, no marks, no notes.
select json_build_object(
  'records_relay_rows', (select json_agg(x) from (
      select d.id as side, e->>'t' as event,
        (select string_agg(k, ',' order by k) from jsonb_object_keys(coalesce(e->'rows'->0, '{}'::jsonb)) k) as row_keys,
        regexp_replace(regexp_replace(coalesce(e->'rows'->0->>'n',''), '[A-Za-z]+', 'x', 'g'), '\d', '9', 'g') as name_pattern,
        jsonb_array_length(coalesce(e->'rows','[]')) as fat_rows, jsonb_array_length(coalesce(e->'a','[]')) as all_rows
      from public.app_docs d, jsonb_array_elements(d.data->'events') e
      where d.collection = 'records' and d.id in ('girls','boys') and (e->>'t') ~* 'relay|4x') x),
  'records_row_keys', (select json_agg(distinct k) from public.app_docs d, jsonb_array_elements(d.data->'events') e, jsonb_array_elements(coalesce(e->'a', e->'rows')) r, jsonb_object_keys(r) k
      where d.collection = 'records' and d.id in ('girls','boys')),
  'records_names_with_comma', (select count(*) from public.app_docs d, jsonb_array_elements(d.data->'events') e, jsonb_array_elements(coalesce(e->'a', e->'rows')) r
      where d.collection = 'records' and d.id in ('girls','boys') and (r->>'n') ~ '[,/&]'),
  'records_events', (select json_agg(json_build_object('side', d.id, 't', e->>'t', 'rows', jsonb_array_length(coalesce(e->'rows','[]')), 'a', jsonb_array_length(coalesce(e->'a','[]')))) from public.app_docs d, jsonb_array_elements(d.data->'events') e where d.collection = 'records' and d.id in ('girls','boys')),
  'points_docs', (select count(*) from public.app_docs where collection = 'points'),
  'points_doc_keys', (select json_agg(distinct k) from public.app_docs d, jsonb_object_keys(d.data) k where d.collection = 'points'),
  'points_row_keys', (select json_agg(distinct k) from public.app_docs d, jsonb_array_elements(coalesce(d.data->'rows','[]')) r, jsonb_object_keys(r) k where d.collection = 'points'),
  'rsvp_answers', (select count(*) from public.app_docs where collection = 'rsvp_ans'),
  'rsvp_events', (select count(distinct data->>'ev') from public.app_docs where collection = 'rsvp_ans'),
  'rsvp_value_keys', (select json_agg(distinct k) from public.app_docs d, jsonb_object_keys(case when jsonb_typeof(d.data->'v') = 'object' then d.data->'v' else '{}'::jsonb end) k where d.collection = 'rsvp_ans'),
  'rsvp_values', (select json_agg(distinct d.data->'v'->>'a') from public.app_docs d where d.collection = 'rsvp_ans'),
  'rsvp_event_id_patterns', (select json_agg(distinct regexp_replace(data->>'ev', '\d', '9', 'g')) from public.app_docs where collection = 'rsvp_ans'),
  'attendance_days', (select count(*) from public.app_docs where collection = 'attendance'),
  'attendance_doc_keys', (select json_agg(distinct k) from public.app_docs d, jsonb_object_keys(d.data) k where d.collection = 'attendance'),
  'attendance_types', (select json_agg(distinct d.data->>'type') from public.app_docs d where d.collection = 'attendance'),
  'attendance_marks', (select json_agg(distinct m.value) from public.app_docs d, jsonb_each_text(coalesce(d.data->'marks','{}')) m where d.collection = 'attendance'),
  'attendance_marks_not_on_roster', (select count(*) from public.app_docs d, jsonb_each_text(coalesce(d.data->'marks','{}')) m where d.collection = 'attendance' and not exists (select 1 from public.profiles p where p.id::text = m.key)),
  'clearance_rows', (select count(*) from public.clearances),
  'clearance_linked', (select count(*) from public.clearances where profile_id is not null),
  'clearance_two_for_one_athlete', (select count(*) from (select profile_id from public.clearances where profile_id is not null group by 1 having count(*) > 1) x),
  'clearance_statuses', (select json_agg(x) from (select cleared, status, count(*) as n, count(expires_on) as with_expiry, count(*) filter (where expires_on < current_date) as past_expiry from public.clearances group by 1, 2 order by 3 desc) x),
  'athlete_goals_set', (select count(*) from public.profiles where role <> 'coach' and active and coalesce(extra->'goals', '{}'::jsonb) <> '{}'::jsonb),
  'my_attendance_exists', to_regprocedure('public.my_attendance()') is not null
) as result;
