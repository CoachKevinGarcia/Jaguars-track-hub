-- Check, without keeping anything: who can read and change athlete setups and the how-to library.
-- Puts two test setups in as a coach, looks at them as that coach and as one athlete, then undoes all of it.
-- Prints counts and yes/no only. No names, no setup contents.
do $$
declare a1 record; a2 record; c1 record; r jsonb := '{}'; n int; before int;
begin
  select count(*) into before from public.athlete_setups;
  select id, user_id into a1 from public.profiles where role <> 'coach' and active and user_id is not null order by id limit 1;
  select id into a2 from public.profiles where role <> 'coach' and active and id <> a1.id
    and not exists (select 1 from public.athlete_setups s where s.profile_id = profiles.id) order by id limit 1;
  select id, user_id into c1 from public.profiles where role = 'coach' and active and user_id is not null order by id limit 1;
  if a1.id is null or a2.id is null or c1.id is null or exists (select 1 from public.athlete_setups where profile_id = a1.id) then
    perform set_config('jag.check', '{"status":"not run: no free test accounts"}', false); return;
  end if;
  begin
    perform set_config('request.jwt.claim.sub', c1.user_id::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', c1.user_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    insert into public.athlete_setups (profile_id, data) values (a1.id, '{"hj":{"n":"test"}}'), (a2.id, '{"hj":{"n":"test"}}');
    select count(*) - before into n from public.athlete_setups; r := r || jsonb_build_object('coach_sees_both_test_rows', n = 2);
    update public.athlete_setups set data = '{"hj":{"n":"test 2"}}' where profile_id = a2.id; get diagnostics n = row_count;
    r := r || jsonb_build_object('coach_can_change', n = 1);
    reset role;

    perform set_config('request.jwt.claim.sub', a1.user_id::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', a1.user_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.athlete_setups; r := r || jsonb_build_object('athlete_rows_visible', n);
    select count(*) into n from public.athlete_setups where profile_id = a1.id; r := r || jsonb_build_object('athlete_sees_own', n = 1);
    select count(*) into n from public.athlete_setups where profile_id <> a1.id; r := r || jsonb_build_object('athlete_sees_others', n > 0);
    update public.athlete_setups set data = '{}' where profile_id = a1.id; get diagnostics n = row_count;
    r := r || jsonb_build_object('athlete_can_change_own', n > 0);
    update public.athlete_setups set data = '{}' where profile_id = a2.id; get diagnostics n = row_count;
    r := r || jsonb_build_object('athlete_can_change_others', n > 0);
    delete from public.athlete_setups; get diagnostics n = row_count;
    r := r || jsonb_build_object('athlete_can_delete', n > 0);
    select count(*) into n from public.app_docs where collection = 'guides'; r := r || jsonb_build_object('athlete_reads_guides', n);
    update public.app_docs set data = data where collection = 'guides'; get diagnostics n = row_count;
    r := r || jsonb_build_object('athlete_can_change_guides', n > 0);
    begin
      insert into public.app_docs (collection, id, data) values ('guides', 'zz-test', '{}');
      r := r || jsonb_build_object('athlete_can_add_guides', true);
    exception when others then r := r || jsonb_build_object('athlete_can_add_guides', false);
    end;
    reset role;
    raise exception 'undo';
  exception when others then
    if sqlerrm <> 'undo' then r := r || jsonb_build_object('stopped_with_code', sqlstate); end if;
  end;
  select count(*) into n from public.athlete_setups;
  r := r || jsonb_build_object('status', 'checked', 'test_rows_left_behind', n - before, 'guides_now', (select count(*) from public.app_docs where collection = 'guides'));
  perform set_config('jag.check', r::text, false);
end $$;
select current_setting('jag.check', true)::json as result;
