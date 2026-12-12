-- Shape check for the boys sprint and relay records (no names printed).
select d.id, e->>'t' as event,
  jsonb_array_length(coalesce(e->'rows','[]')) as fat_rows,
  jsonb_array_length(coalesce(e->'a','[]')) as all_rows,
  (select count(*) from jsonb_array_elements(coalesce(e->'a', e->'rows')) r where r->>'y' in ('1998','1999')) as old_marks,
  (select r->>'w' from jsonb_array_elements(e->'rows') r where coalesce(r->>'w','') <> '' limit 1) as wind_example,
  (select string_agg(k, ',') from jsonb_object_keys(e->'rows'->0) k) as row_keys,
  e->'rows'->0->>'m' as top_fat, e->'a'->0->>'m' as top_all
from public.app_docs d, jsonb_array_elements(d.data->'events') e
where d.collection = 'records' and d.id = 'boys'
  and e->>'t' in ('100 Meters','200 Meters','400 Meters','4x100 Relay','4x400 Relay')
order by 2;
