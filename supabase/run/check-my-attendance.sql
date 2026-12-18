-- Check, without keeping anything: an athlete sees only their own roll marks through my_attendance(), and still cannot read roll rows.
-- Puts one made-up roll day in, looks at it as one athlete and as one coach, then undoes all of it. Prints counts and yes/no only. No names.
do $$
declare a1 record; a2 record; c1 record; r jsonb := '{}'; n int; m text; before int;
begin
  select count(*) into before from public.app_docs where collection = 'attendance';
  select id, user_id into a1 from public.profiles where role <> 'coach' and active and user_id is not null order by id limit 1;
  select id into a2 from public.profiles where role <> 'coach' and active and id <> a1.id order by id limit 1;
  select id, user_id into c1 from public.profiles where role = 'coach' and active and user_id is not null order by id limit 1;
  if a1.id is null or a2.id is null or c1.id is null then
    perform set_config('jag.check', '{"status":"not run: no test accounts"}', false); return;
  end if;
  begin
    insert into public.app_docs (collection, id, data) values ('attendance', '1999-01-04',
      jsonb_build_object('marks', jsonb_build_object(a1.id::text, 'L', a2.id::text, 'A'), 'times', jsonb_build_object(a1.id::text, '4:12 PM')));

    perform set_config('request.jwt.claim.sub', a1.user_id::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', a1.user_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.my_attendance() where day = '1999-01-04'; r := r || jsonb_build_object('athlete_gets_own_test_day', n = 1);
    select mark || '|' || coalesce(at, '') || '|' || kind into m from public.my_attendance() where day = '1999-01-04'; r := r || jsonb_build_object('own_mark_and_time_right', m = 'L|4:12 PM|');
    select count(*) into n from public.my_attendance() t where t.mark is null; r := r || jsonb_build_object('rows_without_own_mark', n);
    select count(*) into n from public.app_docs where collection = 'attendance'; r := r || jsonb_build_object('athlete_reads_roll_rows', n);
    reset role;

    perform set_config('request.jwt.claim.sub', c1.user_id::text, true);
    perform set_config('request.jwt.claims', json_build_object('sub', c1.user_id, 'role', 'authenticated')::text, true);
    set local role authenticated;
    select count(*) into n from public.my_attendance(); r := r || jsonb_build_object('coach_rows_from_function', n);
    select count(*) - before into n from public.app_docs where collection = 'attendance'; r := r || jsonb_build_object('coach_still_reads_roll', n = 1);
    reset role;

    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.jwt.claims', '{"role":"anon"}', true);
    set local role anon;
    begin
      select count(*) into n from public.my_attendance(); r := r || jsonb_build_object('guest_can_call', true);
    exception when insufficient_privilege then r := r || jsonb_build_object('guest_can_call', false);
    end;
    reset role;
    raise exception 'undo';
  exception when others then
    if sqlerrm <> 'undo' then r := r || jsonb_build_object('stopped_with_code', sqlstate, 'stopped_at', sqlerrm); end if;
  end;
  select count(*) into n from public.app_docs where collection = 'attendance';
  r := r || jsonb_build_object('status', 'checked', 'test_rows_left_behind', n - before);
  perform set_config('jag.check', r::text, false);
end $$;
select current_setting('jag.check', true)::json as result;
