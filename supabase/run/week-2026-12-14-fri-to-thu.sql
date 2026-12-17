-- Week of Dec 14, 2026 (Kevin, Dec 16): Friday's practice moves to Thursday, Friday is off with a "Start of winter break" chip.
-- Distance had Wednesday off. Throws copies Sprints for every day. Monday and Tuesday rows are untouched.
with nd(id, tail) as (values
  ('sprint-2026-12-14',   $j$[{"days":"Thu","hard":false,"k":"","v":"1\t4x1 introduction\n2\tJumps introduction\n3\tPizza Party for those who participated throughout the week"},{"days":"Fri","hard":false,"k":"No practice","v":"","chip":"Start of winter break"}]$j$::jsonb),
  ('jumps-2026-12-14',    $j$[{"days":"Thu","hard":false,"k":"","v":"1\t4x1 introduction\n2\tJumps introduction\n3\tPizza Party for those who participated throughout the week"},{"days":"Fri","hard":false,"k":"No practice","v":"","chip":"Start of winter break"}]$j$::jsonb),
  ('hurdles-2026-12-14',  $j$[{"days":"Thu","hard":false,"k":"","v":"1\t4x1 introduction\n2\tJumps introduction\n3\tPizza Party for those who participated throughout the week"},{"days":"Fri","hard":false,"k":"No practice","v":"","chip":"Start of winter break"}]$j$::jsonb),
  ('distance-2026-12-14', $j$[{"days":"Wed","hard":false,"k":"No practice","v":""},{"days":"Thu","hard":true,"k":"","v":"1\t1600 meter time trial\n2\tPizza Party for those who participated throughout the week"},{"days":"Fri","hard":false,"k":"No practice","v":"","chip":"Start of winter break"}]$j$::jsonb)
)
update public.app_docs d set data = jsonb_set(d.data, '{rows}', coalesce((
    select jsonb_agg(r order by o) from jsonb_array_elements(d.data->'rows') with ordinality as t(r, o)
    where r->>'days' in ('Mon', 'Tue') or (r->>'days' = 'Wed' and d.id <> 'distance-2026-12-14')), '[]'::jsonb) || nd.tail), updated_at = now()
  from nd where d.collection = 'plans' and d.id = nd.id;
update public.app_docs t set data = s.data, updated_at = now() from public.app_docs s
  where t.collection = 'plans' and t.id = 'throws-2026-12-14' and s.collection = 'plans' and s.id = 'sprint-2026-12-14';
update public.app_docs set data = $j${"rows":[{"days":"Fri","hard":false,"k":"No practice","v":"","chip":"Start of winter break"}]}$j$::jsonb, updated_at = now()
  where collection = 'plans' and id = 'relays-2026-12-14';
update public.app_docs set data = (data - '2026-12-17') || '{"2026-12-18": true}'::jsonb, updated_at = now() where collection = 'meta' and id = 'off';
select 'plan' as kind, id, updated_at::text, data from public.app_docs where collection='plans' and id like '%-2026-12-14'
union all select 'meta', id, updated_at::text, data from public.app_docs where collection='meta' and id='off' order by 1, 2;
