-- =====================================================================
-- JVHS Jaguars Track Hub : update 20 (an athlete can see their own attendance)
-- Safe to run again. Run with the "Run a SQL file on Supabase" workflow.
--
-- Roll (app_docs collection 'attendance') stays coaches only: one row per
-- day holds everyone's marks, so athletes still cannot read those rows.
-- my_attendance() hands a signed-in person only their own mark for each
-- day, for the Attendance card on their own profile.
-- =====================================================================

create or replace function public.my_attendance()
returns table (day text, kind text, mark text, at text)
language sql stable security definer set search_path = public as $$
  select d.id, coalesce(d.data->>'type', ''), d.data->'marks'->>(me.id::text), d.data->'times'->>(me.id::text)
  from (select public.my_profile_id() as id) me
  join public.app_docs d on d.collection = 'attendance'
  where me.id is not null and coalesce(d.data->'marks', '{}'::jsonb) ? (me.id::text)
$$;

revoke all on function public.my_attendance() from public, anon;
grant execute on function public.my_attendance() to authenticated, service_role;

select json_build_object('status', 'Update 20 done',
  'function', to_regprocedure('public.my_attendance()') is not null,
  'guest_can_call', has_function_privilege('anon', 'public.my_attendance()', 'execute'),
  'signed_in_can_call', has_function_privilege('authenticated', 'public.my_attendance()', 'execute'),
  'attendance_read_rule_unchanged', (select qual not like '%attendance%' from pg_policies where schemaname = 'public' and tablename = 'app_docs' and policyname = 'read app data')) as result;
