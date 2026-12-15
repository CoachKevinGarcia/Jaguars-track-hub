-- Read only: list record event titles per side (no names).
select id, string_agg(e->>'t', ' | ' order by ord) as titles
from app_docs, jsonb_array_elements(data->'events') with ordinality as x(e, ord)
where collection = 'records' and id in ('girls','boys')
group by id;
