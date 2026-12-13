-- =====================================================================
-- Jaguars Track Hub : update 14 : results history (athlete profiles,
-- meet pages, season lists). Public like athletic.net: anyone can read it
-- through ONE door, public.history_view(). No table gets a grant for anon.
-- Coaches add and remove results through history_add_result() and
-- history_delete_result(). Safe to run again.
-- =====================================================================

create table if not exists public.h_athletes (
  id    serial primary key,
  name  text not null,
  sex   text not null check (sex in ('M', 'W')),
  cls   int                     -- graduating class (year), when known
);

create table if not exists public.h_meets (
  id    serial primary key,
  name  text not null,
  d     date,                   -- meet date, when known
  yr    int not null,           -- season
  kind  text                    -- league, cif, masters, state (else null)
);

create table if not exists public.h_results (
  id    bigserial primary key,
  meet  int not null references public.h_meets(id) on delete cascade,
  ath   int references public.h_athletes(id) on delete cascade,   -- null for relays
  sex   text not null check (sex in ('M', 'W')),
  ev    text not null,          -- 100, 200, 400, 800, 1600, MILE, 3200, HH, 300H, 4x100, 4x200, 4x400, 4x800, SMR800, SMR1600, DMR, SP, SP10, DT, HJ, PV, LJ, TJ
  mark  text not null,          -- as shown: 11.53, 11.54c, 36' 9", DQ
  w     text not null default '',  -- wind, like +2.5
  pl    int,                    -- place
  rnd   text not null default '',  -- Prelims, Finals, Finals H1 ...
  lvl   text not null default '',  -- V, JV, FS
  gr    int,                    -- grade that season
  team  text,                   -- relays: runners, when known
  added_by uuid default public.my_profile_id() references public.profiles(id) on delete set null,
  added_at timestamptz not null default now()
);
create index if not exists h_results_ath on public.h_results(ath);
create index if not exists h_results_meet on public.h_results(meet);

alter table public.h_athletes enable row level security;
alter table public.h_meets    enable row level security;
alter table public.h_results  enable row level security;
revoke all on public.h_athletes, public.h_meets, public.h_results from public, anon, authenticated;
grant select on public.h_athletes, public.h_meets, public.h_results to authenticated;
drop policy if exists "coaches read history" on public.h_athletes;
create policy "coaches read history" on public.h_athletes for select to authenticated using (public.is_coach());
drop policy if exists "coaches read history" on public.h_meets;
create policy "coaches read history" on public.h_meets for select to authenticated using (public.is_coach());
drop policy if exists "coaches read history" on public.h_results;
create policy "coaches read history" on public.h_results for select to authenticated using (public.is_coach());

-- The one public door. Compact arrays, read by the app.
create or replace function public.history_view()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'a', coalesce((select jsonb_agg(jsonb_build_array(id, name, sex, cls) order by id) from h_athletes), '[]'::jsonb),
    'm', coalesce((select jsonb_agg(jsonb_build_array(id, name, d, yr, kind) order by id) from h_meets), '[]'::jsonb),
    'r', coalesce((select jsonb_agg(jsonb_build_array(id, meet, ath, sex, ev, mark, w, pl, rnd, lvl, gr, team) order by id) from h_results), '[]'::jsonb)
  )
$$;
revoke all on function public.history_view() from public;
grant execute on function public.history_view() to anon, authenticated;

-- Coaches: add one result. Meet by id, or a new meet by name + date.
-- Athlete by history id, or by name + sex (found or added).
create or replace function public.history_add_result(r jsonb)
returns bigint language plpgsql security definer set search_path = public as $$
declare m int; a int; nid bigint; yr int; nm text; sx text;
begin
  if not public.is_coach() then raise exception 'Coaches only'; end if;
  sx := r->>'sex'; if sx not in ('M', 'W') then raise exception 'Pick boys or girls'; end if;
  if coalesce(trim(r->>'mark'), '') = '' or coalesce(r->>'ev', '') = '' then raise exception 'Event and mark are needed'; end if;
  m := nullif(r->>'meet', '')::int;
  if m is null then
    nm := trim(coalesce(r->>'meet_name', '')); if nm = '' then raise exception 'Name the meet'; end if;
    yr := coalesce(extract(year from nullif(r->>'meet_d', '')::date)::int, extract(year from now())::int);
    select id into m from h_meets where lower(name) = lower(nm) and h_meets.yr = yr limit 1;
    if m is null then insert into h_meets(name, d, yr) values (nm, nullif(r->>'meet_d', '')::date, yr) returning id into m; end if;
  end if;
  if (r->>'ev') not like '4x%' and (r->>'ev') not like 'SMR%' and (r->>'ev') <> 'DMR' then
    a := nullif(r->>'ath', '')::int;
    if a is null then
      nm := trim(coalesce(r->>'name', '')); if nm = '' then raise exception 'Name the athlete'; end if;
      select id into a from h_athletes where lower(name) = lower(nm) and sex = sx order by cls desc nulls last limit 1;
      if a is null then insert into h_athletes(name, sex, cls) values (nm, sx, nullif(r->>'cls', '')::int) returning id into a; end if;
    end if;
  end if;
  insert into h_results(meet, ath, sex, ev, mark, w, pl, rnd, lvl, gr, team)
  values (m, a, sx, r->>'ev', trim(r->>'mark'), coalesce(r->>'w', ''), nullif(r->>'pl', '')::int, coalesce(r->>'rnd', ''),
          coalesce(r->>'lvl', ''), nullif(r->>'gr', '')::int, nullif(r->>'team', ''))
  returning id into nid;
  return nid;
end $$;
revoke all on function public.history_add_result(jsonb) from public, anon;
grant execute on function public.history_add_result(jsonb) to authenticated;

create or replace function public.history_delete_result(rid bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_coach() then raise exception 'Coaches only'; end if;
  delete from h_results where id = rid;
end $$;
revoke all on function public.history_delete_result(bigint) from public, anon;
grant execute on function public.history_delete_result(bigint) to authenticated;

select json_build_object('status', 'Update 14 done',
  'anon_can_read_results', has_table_privilege('anon', 'public.h_results', 'select'),
  'rows', (select count(*) from public.h_results)) as result;
