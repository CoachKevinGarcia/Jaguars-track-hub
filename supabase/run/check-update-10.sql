-- Update 10 check: what a guest (anon) can and can't reach. Changes nothing (rolled back).
begin;
create function pg_temp.anon_rows() returns text[] language plpgsql as $f$
declare r record; n bigint; seen text[] := '{}';
begin
  for r in select ns.nspname s, c.relname t from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
            where ns.nspname in ('public', 'private', 'storage', 'auth') and c.relkind in ('r', 'v', 'm', 'p') loop
    begin
      execute format('select count(*) from %I.%I', r.s, r.t) into n;
      if n > 0 then seen := seen || (r.s || '.' || r.t || ' ' || n); end if;
    exception when others then null;
    end;
  end loop;
  return seen;
end $f$;
grant execute on function pg_temp.anon_rows() to anon;
set local role anon;
select jsonb_build_object(
  'guest_view_keys', (select array_agg(k order by k) from jsonb_object_keys(public.guest_view()) k),
  'today', public.guest_view()->>'d', 'pick', public.guest_view()->'pick', 'off', public.guest_view()->'off', 'att', public.guest_view()->'att',
  'line_set', public.guest_view()->>'line' is not null,
  'news', jsonb_array_length(public.guest_view()->'news'),
  'staff', (select jsonb_agg(x->>'u') from jsonb_array_elements(public.guest_view()->'staff') x),
  'boys_events', jsonb_array_length(coalesce(public.guest_view()->'records'->'boys'->'events', '[]')),
  'girls_events', jsonb_array_length(coalesce(public.guest_view()->'records'->'girls'->'events', '[]')),
  'honors_rows', jsonb_array_length(coalesce(public.guest_view()->'records'->'honors'->'rows', '[]')),
  'tables_with_rows_anon_can_read', pg_temp.anon_rows()
) as result;
rollback;
