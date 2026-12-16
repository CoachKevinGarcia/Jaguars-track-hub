-- Read only. Follow-up to the check for athletes entered twice: clearance rows for the
-- four last names in question, and the small docs that hold test marks, roll and answers.
-- Only ever run by export-private.yml, which encrypts the output.
select json_build_object(
  'clear', (select coalesce(json_agg(json_build_object('first', c.first_name, 'last', c.last_name, 'grade', c.grade, 'gender', c.gender,
              'sid_h', md5(public.norm_sid(c.student_id)), 'bd_h', md5(coalesce(c.birthdate::text, '')), 'has_bd', c.birthdate is not null,
              'cleared', c.cleared, 'cleared_on', c.cleared_on, 'profile_id', c.profile_id)), '[]'::json)
            from public.clearances c
            where regexp_replace(lower(c.last_name), '[^a-z]', '', 'g') in ('briseno', 'gupta', 'olmedo', 'delreal')),
  'docs', (select json_agg(json_build_object('c', d.collection, 'id', d.id, 'data', d.data, 'at', d.updated_at))
            from public.app_docs d where d.collection in ('tests', 'attendance', 'rsvp_ans'))
) as out;
