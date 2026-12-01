-- =====================================================================
-- Jaguars Track Hub : update 10 : guest view (no account)
-- Guests (the "anon" role) get ONE door: public.guest_view().
-- No table gets a policy or grant for anon, so every private table stays shut.
-- =====================================================================

-- 1. Announcements a coach marks public
alter table public.announcements add column if not exists is_public boolean not null default false;

-- 2. Guest settings live in app_docs, collection 'guest' (coaches already write app_docs):
--    guest/site   {line}
--    guest/today  {d:'YYYY-MM-DD', kind:'practice'|'meeting'|'meet'|'off'}   (a coach's pick for one day)
--    Athletes can't read collection 'guest' (not in the "read app data" list); coaches can.

-- 3. The one thing a guest can call. Returns only public-safe fields.
create or replace function public.guest_view()
returns jsonb language sql stable security definer set search_path = public as $$
  with t as (select (now() at time zone 'America/Los_Angeles')::date::text as d),
  off as (select data -> t.d as v from app_docs, t where collection = 'meta' and id = 'off')
  select jsonb_build_object(
    'd',     (select d from t),
    'line',  (select data->>'line' from app_docs where collection = 'guest' and id = 'site'),
    'pick',  (select data->>'kind' from app_docs, t
               where collection = 'guest' and id = 'today' and data->>'d' = t.d
                 and data->>'kind' in ('practice', 'meeting', 'meet', 'off')),
    'off',   coalesce((select v is not null and v not in ('null'::jsonb, 'false'::jsonb, '""'::jsonb, '0'::jsonb) from off), false),
    'att',   (select data->>'type' from app_docs, t
               where collection = 'attendance' and id = t.d and data->>'type' in ('off', 'meet')),
    'news',  coalesce((select jsonb_agg(jsonb_build_object('body', body, 'at', created_at) order by created_at desc)
                         from announcements
                        where is_public and (ends_at is null or ends_at > now())), '[]'::jsonb),
    'records', jsonb_build_object(
        'boys',   (select data from app_docs where collection = 'records' and id = 'boys'),
        'girls',  (select data from app_docs where collection = 'records' and id = 'girls'),
        'honors', (select data from app_docs where collection = 'records' and id = 'honors')),
    'staff', coalesce((select jsonb_agg(jsonb_build_object('u', username, 'first', first_name, 'last', last_name)
                                       order by is_head_coach desc, username)
                         from profiles where role = 'coach' and active), '[]'::jsonb)
  )
$$;

revoke all on function public.guest_view() from public;
grant execute on function public.guest_view() to anon, authenticated;

select 'Update 10 done' as result;
