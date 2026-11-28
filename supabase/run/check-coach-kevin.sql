-- Read-only: coach profiles and what's in the database (never shows codes)
select json_build_object(
  'coaches', (select json_agg(json_build_object(
      'username', p.username, 'head_coach', p.is_head_coach, 'active', p.active,
      'already_set_up', p.user_id is not null, 'has_setup_code', pp.setup_code is not null) order by p.username)
    from public.profiles p left join public.profile_private pp on pp.profile_id = p.id where p.role = 'coach'),
  'athletes', (select count(*) from public.profiles where role = 'athlete'),
  'app_docs_by_collection', (select coalesce(json_object_agg(collection, n), '{}'::json)
    from (select collection, count(*) n from public.app_docs group by collection) x),
  'storage_buckets', (select json_agg(id) from storage.buckets)
) as summary;
