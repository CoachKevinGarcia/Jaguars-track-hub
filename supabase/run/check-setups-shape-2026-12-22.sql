-- Read only: what is saved in athlete setups, as counts. No names, no values, no notes.
select json_build_object(
  'rows', (select count(*) from public.athlete_setups),
  'rows_with_anything', (select count(*) from public.athlete_setups where data <> '{}'::jsonb),
  'by_section_and_field', (select coalesce(json_agg(x), '[]'::json) from (
      select s.key as section, f.key as field, count(*) as athletes
      from public.athlete_setups a, jsonb_each(a.data) s, jsonb_each(case when jsonb_typeof(s.value) = 'object' then s.value else '{}'::jsonb end) f
      where f.value <> 'null'::jsonb and f.value <> '""'::jsonb
      group by 1, 2 order by 1, 2) x),
  'athletes_with_more_than_one_block_setup', (select count(*) from public.athlete_setups a
      where (case when a.data->'blsp' is not null and a.data->'blsp' <> '{}'::jsonb then 1 else 0 end
           + case when a.data->'blhu' is not null and a.data->'blhu' <> '{}'::jsonb then 1 else 0 end
           + case when a.data->'blre' is not null and a.data->'blre' <> '{}'::jsonb then 1 else 0 end) > 1),
  'last_change', (select max(updated_at) from public.athlete_setups)
) as result;
