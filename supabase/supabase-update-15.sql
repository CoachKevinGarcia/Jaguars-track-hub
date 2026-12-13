-- =====================================================================
-- Jaguars Track Hub : update 15 : other spellings of a history athlete's
-- name (aka), so merged profiles still match records and new results
-- typed with the old spelling. Safe to run again.
-- =====================================================================

alter table public.h_athletes add column if not exists aka text[] not null default '{}';

create or replace function public.history_view()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'a', coalesce((select jsonb_agg(jsonb_build_array(id, name, sex, cls, aka) order by id) from h_athletes), '[]'::jsonb),
    'm', coalesce((select jsonb_agg(jsonb_build_array(id, name, d, yr, kind) order by id) from h_meets), '[]'::jsonb),
    'r', coalesce((select jsonb_agg(jsonb_build_array(id, meet, ath, sex, ev, mark, w, pl, rnd, lvl, gr, team) order by id) from h_results), '[]'::jsonb)
  )
$$;
revoke all on function public.history_view() from public;
grant execute on function public.history_view() to anon, authenticated;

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
      select id into a from h_athletes
        where sex = sx and (lower(name) = lower(nm) or lower(nm) in (select lower(x) from unnest(aka) x))
        order by (lower(name) = lower(nm)) desc, cls desc nulls last limit 1;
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

select json_build_object('status', 'Update 15 done',
  'aka_column', exists(select 1 from information_schema.columns where table_schema = 'public' and table_name = 'h_athletes' and column_name = 'aka'),
  'athletes', (select count(*) from public.h_athletes)) as result;
