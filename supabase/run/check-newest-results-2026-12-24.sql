-- Read only: which Ranks data is newest. Counts and dates only, no names, no marks. Changes nothing.
select json_build_object(
  'test_days', (select coalesce(json_agg(x order by x.day desc), '[]'::json) from (
      select d.id as day, d.updated_at::text as saved,
        (select json_object_agg(k, n) from (
            select regexp_replace(f.key, '_(d|a)$', '\0') as k, count(*) n
            from jsonb_each(d.data->'r') p, jsonb_each(p.value) f
            where f.value <> 'null'::jsonb group by 1) q) as marks_by_field,
        (select coalesce(json_agg(distinct f.value #>> '{}'), '[]'::json)
            from jsonb_each(d.data->'r') p, jsonb_each(p.value) f where f.key like '%\_d') as makeup_days
      from public.app_docs d where d.collection = 'tests') x),
  'logged_marks', (select json_build_object('count', count(*), 'newest_day', max(data->>'d'), 'oldest_day', min(data->>'d'),
      'newest_saved', to_timestamp(max((data->>'ts')::numeric) / 1000)::text) from public.app_docs where collection = 'results'),
  'logged_marks_by_day', (select coalesce(json_object_agg(d, n), '{}'::json) from (
      select data->>'d' d, count(*) n from public.app_docs where collection = 'results' group by 1 order by 1 desc limit 12) y),
  'points_docs', (select coalesce(json_agg(json_build_object('id', id, 'rows', jsonb_array_length(coalesce(data->'rows', '[]'::jsonb)), 'saved', updated_at::text) order by id desc), '[]'::json)
      from public.app_docs where collection = 'points'),
  'records_asof', (select coalesce(json_object_agg(id, data->>'asof'), '{}'::json) from public.app_docs where collection = 'records')
) as result;
