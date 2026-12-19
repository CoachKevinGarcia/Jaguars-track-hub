-- =====================================================================
-- JVHS Jaguars Track Hub : update 21 (dual meet points from past seasons)
-- Safe to run again. Run with the "Run a SQL file on Supabase" workflow.
--
-- h_points holds one row per season, history athlete and level (V or JV):
-- the dual meet points that athlete scored that season. Nobody reads the
-- table directly. points_past() hands the rows to signed-in team members
-- (athletes and coaches) only; guests get nothing.
-- =====================================================================

create table if not exists public.h_points (
  yr   int  not null,                                                    -- season
  ath  int  not null references public.h_athletes(id) on delete cascade,
  lvl  text not null check (lvl in ('V', 'JV')),
  pts  int  not null check (pts >= 0),
  primary key (yr, ath, lvl)
);

alter table public.h_points enable row level security;
revoke all on public.h_points from public, anon, authenticated;

-- Compact rows, read by the app: [season, history athlete, level, points]
create or replace function public.points_past()
returns jsonb language sql stable security definer set search_path = public as $$
  select case when public.is_coach() or public.is_member()
    then coalesce((select jsonb_agg(jsonb_build_array(yr, ath, lvl, pts) order by yr, ath, lvl) from h_points), '[]'::jsonb)
    else '[]'::jsonb end
$$;
revoke all on function public.points_past() from public, anon;
grant execute on function public.points_past() to authenticated, service_role;

select json_build_object('status', 'Update 21 done',
  'table', to_regclass('public.h_points') is not null,
  'guest_can_read_table', has_table_privilege('anon', 'public.h_points', 'select'),
  'signed_in_can_read_table', has_table_privilege('authenticated', 'public.h_points', 'select'),
  'guest_can_call', has_function_privilege('anon', 'public.points_past()', 'execute'),
  'signed_in_can_call', has_function_privilege('authenticated', 'public.points_past()', 'execute'),
  'rows', (select count(*) from public.h_points)) as result;
