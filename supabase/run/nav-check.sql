-- Track Hub season labels: compare history class years with current roster grades. Only ever run by export-private.yml, which encrypts the output.
select coalesce(jsonb_agg(jsonb_build_array(h.id, h.cls, p.grade, p.grad_year, p.role, p.active)), '[]'::jsonb) as out
from public.h_athletes h
join public.profiles p
  on lower(trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, ''))) = lower(h.name)
   or lower(trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, ''))) = any (select lower(x) from unnest(coalesce(h.aka, '{}')) x);
