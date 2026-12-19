-- Read only: counts for the past seasons' dual meet points (update 21). No names, no points per athlete.
with ros as (
  select p.id, lower(trim(coalesce(p.first_name, '') || ' ' || coalesce(p.last_name, ''))) as n
  from public.profiles p where p.role = 'athlete' and p.active
), hn as (
  select a.id, lower(a.name) as n from public.h_athletes a
  union select a.id, lower(x) from public.h_athletes a, unnest(a.aka) x
), linked as (
  select distinct r.id as rid, h.id as hid from ros r join hn h on h.n = r.n
)
select json_build_object(
  'rows', (select count(*) from public.h_points),
  'athletes', (select count(distinct ath) from public.h_points),
  'seasons', (select json_agg(json_build_object('yr', yr, 'athletes', n, 'points', p) order by yr) from (select yr, count(distinct ath) as n, sum(pts) as p from public.h_points group by yr) s),
  'both_levels_in_one_season', (select count(*) from (select yr, ath from public.h_points group by 1, 2 having count(*) > 1) x),
  'roster_athletes', (select count(*) from ros),
  'roster_with_past_points_by_name', (select count(distinct l.rid) from linked l where exists (select 1 from public.h_points p where p.ath = l.hid)),
  'roster_with_2026_points_by_name', (select count(distinct l.rid) from linked l where exists (select 1 from public.h_points p where p.ath = l.hid and p.yr = 2026)),
  'athletes_2026', (select count(distinct ath) from public.h_points where yr = 2026),
  'guest_can_call', has_function_privilege('anon', 'public.points_past()', 'execute'),
  'guest_can_read_table', has_table_privilege('anon', 'public.h_points', 'select'),
  'points_past_without_sign_in_is_empty', (select public.points_past() = '[]'::jsonb)
) as result;
