-- Check update 11 as a regular coach (Coach Soto, Coach Chase) and as the head coach (Coach Kevin).
-- Every change below is undone (each test rolls itself back). Nothing is saved.
create temp table if not exists t11 (n int generated always as identity, test text, want text, got text);

create or replace function pg_temp.t(nm text, who text, q text, want text) returns void language plpgsql as $$
declare k int; got text;
begin
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', (select user_id from public.profiles where username = who), 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', coalesce((select user_id::text from public.profiles where username = who), ''), true);
    perform set_config('role', 'authenticated', true);
    execute q;
    get diagnostics k = row_count;
    raise exception 'undo:%', case when k = 0 then '0rows' else 'ok' end;
  exception when others then
    got := case when sqlerrm like 'undo:%' then substr(sqlerrm, 6) else 'blocked: ' || sqlerrm end;
  end;
  perform set_config('role', 'postgres', true);
  insert into t11 (test, want, got) values (nm, want, got);
end $$;

create or replace function pg_temp.v(nm text, who text, q text) returns void language plpgsql as $$
declare got text;
begin
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', (select user_id from public.profiles where username = who), 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', coalesce((select user_id::text from public.profiles where username = who), ''), true);
    perform set_config('role', 'authenticated', true);
    execute q into got;
    raise exception 'undo:%', got;
  exception when others then
    got := case when sqlerrm like 'undo:%' then substr(sqlerrm, 6) else 'error: ' || sqlerrm end;
  end;
  perform set_config('role', 'postgres', true);
  insert into t11 (test, want, got) values (nm, 'value', got);
end $$;

select pg_temp.t('Soto posts a sprint plan', 'Coach Soto', $q$insert into public.app_docs (collection, id, data) values ('plans', 'sprint-2099-01-05', '{}')$q$, 'ok');
select pg_temp.t('Soto posts a relays plan', 'Coach Soto', $q$insert into public.app_docs (collection, id, data) values ('plans', 'relays-2099-01-05', '{}')$q$, 'ok');
select pg_temp.t('Soto posts a jumps plan', 'Coach Soto', $q$insert into public.app_docs (collection, id, data) values ('plans', 'jumps-2099-01-05', '{}')$q$, 'blocked');
select pg_temp.t('Soto edits an existing jumps plan', 'Coach Soto', $q$update public.app_docs set updated_at = now() where collection = 'plans' and id like 'jumps-%'$q$, '0rows');
select pg_temp.t('Soto edits an existing sprint plan', 'Coach Soto', $q$update public.app_docs set updated_at = now() where collection = 'plans' and id like 'sprint-%'$q$, 'ok');
select pg_temp.t('Soto deletes a jumps plan', 'Coach Soto', $q$delete from public.app_docs where collection = 'plans' and id like 'jumps-%'$q$, '0rows');
select pg_temp.t('Soto saves over a jumps plan (app update)', 'Coach Soto', $q$select public.app_docs_update('plans', 'jumps-2026-11-30', '{"x":1}')$q$, 'blocked');
select pg_temp.t('Soto saves roll', 'Coach Soto', $q$insert into public.app_docs (collection, id, data) values ('attendance', '2099-01-05', '{}')$q$, 'ok');
select pg_temp.t('Chase posts a jumps plan', 'Coach Chase', $q$insert into public.app_docs (collection, id, data) values ('plans', 'jumps-2099-01-05', '{}')$q$, 'ok');
select pg_temp.t('Chase posts a sprint plan', 'Coach Chase', $q$insert into public.app_docs (collection, id, data) values ('plans', 'sprint-2099-01-05', '{}')$q$, 'blocked');
select pg_temp.t('Kevin posts a throws plan', 'Coach Kevin', $q$insert into public.app_docs (collection, id, data) values ('plans', 'throws-2099-01-05', '{}')$q$, 'ok');
select pg_temp.t('Kevin edits a jumps plan', 'Coach Kevin', $q$update public.app_docs set updated_at = now() where collection = 'plans' and id like 'jumps-%'$q$, 'ok');
select pg_temp.t('Soto adds a coach', 'Coach Soto', $q$select public.add_person(null, 'Test', 'Coach', 'coach')$q$, 'blocked');
select pg_temp.t('Soto adds an athlete', 'Coach Soto', $q$select public.add_person(null, 'Test', 'Athlete', 'athlete')$q$, 'ok');
select pg_temp.t('Soto turns off Coach Chase', 'Coach Soto', $q$update public.profiles set active = false where username = 'Coach Chase'$q$, 'blocked');
select pg_temp.t('Soto deletes Coach Chase', 'Coach Soto', $q$delete from public.profiles where username = 'Coach Chase'$q$, 'blocked');
select pg_temp.t('Soto makes himself head coach', 'Coach Soto', $q$update public.profiles set is_head_coach = true where username = 'Coach Soto'$q$, 'blocked');
select pg_temp.t('Soto changes his own groups', 'Coach Soto', $q$update public.profiles set groups = '{Jumps}' where username = 'Coach Soto'$q$, 'blocked');
select pg_temp.t('Soto turns off an athlete', 'Coach Soto', $q$update public.profiles set active = false where id = (select id from public.profiles where role = 'athlete' and active order by created_at limit 1)$q$, 'ok');
select pg_temp.t('Soto new setup code for Coach Raul', 'Coach Soto', $q$select public.new_setup_code((select id from public.profiles where username = 'Coach Raul'))$q$, 'blocked');
select pg_temp.t('Soto sets coach groups', 'Coach Soto', $q$select public.set_coach_groups((select id from public.profiles where username = 'Coach Soto'), '{Jumps}', 'Jumps')$q$, 'blocked');
select pg_temp.t('Kevin adds a coach', 'Coach Kevin', $q$select public.add_person(null, 'Test', 'Coach', 'coach')$q$, 'ok');
select pg_temp.t('Kevin sets Chase groups', 'Coach Kevin', $q$select public.set_coach_groups((select id from public.profiles where username = 'Coach Chase'), '{Jumps,Hurdles}', 'Jumps')$q$, 'ok');
select pg_temp.v('Soto plan groups', 'Coach Soto', $q$select public.my_plan_groups()::text$q$);
select pg_temp.v('Scott plan groups', 'Coach Scott', $q$select public.my_plan_groups()::text$q$);
select pg_temp.v('Kevin plan groups', 'Coach Kevin', $q$select public.my_plan_groups()::text$q$);
select pg_temp.v('Coach private rows Soto can read', 'Coach Soto', $q$select count(*)::text from public.profile_private pp join public.profiles p on p.id = pp.profile_id where p.role = 'coach'$q$);
select pg_temp.v('Athlete private rows Soto can read', 'Coach Soto', $q$select count(*)::text from public.profile_private pp join public.profiles p on p.id = pp.profile_id where p.role = 'athlete'$q$);
select pg_temp.v('Coach private rows Kevin can read', 'Coach Kevin', $q$select count(*)::text from public.profile_private pp join public.profiles p on p.id = pp.profile_id where p.role = 'coach'$q$);
select pg_temp.v('Guest view still works (anon staff count)', 'nobody', $q$select jsonb_array_length(public.guest_view()->'staff')::text$q$);

select json_agg(json_build_object('test', test, 'want', want, 'got', got, 'pass', case when want = 'value' then null when want = 'blocked' then got like 'blocked%' else got = want end) order by n) as result from t11;
