-- Read-only: the Sprints plan lines for Mon Dec 21 and Wed Dec 16, to check the Results link rule against the posted words. Plans hold no names.
select d.id, d.updated_at::text, r->>'days' as day, r->>'k' as k, r->>'v' as v
  from public.app_docs d, jsonb_array_elements(d.data->'rows') r
  where d.collection = 'plans' and ((d.id = 'sprint-2026-12-21' and r->>'days' = 'Mon') or (d.id like '%-2026-12-14' and r->>'days' = 'Wed') or (d.id like '%-2026-12-21' and r->>'days' = 'Mon'))
  order by d.id;
