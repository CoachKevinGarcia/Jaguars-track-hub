-- Read-only: shows which roles can use the app's tables and functions.
select json_build_object(
  'service_role_can_read_profiles', has_table_privilege('service_role', 'public.profiles', 'select'),
  'service_role_bypasses_rls', (select rolbypassrls from pg_roles where rolname = 'service_role'),
  'authenticated_can_read_profiles', has_table_privilege('authenticated', 'public.profiles', 'select'),
  'tables', (select count(*) from pg_tables where schemaname = 'public'),
  'table_grants', (
    select json_object_agg(t.tablename, (
      select coalesce(json_object_agg(g.grantee, g.privs), '{}'::json)
      from (select grantee, string_agg(privilege_type, ',' order by privilege_type) privs
            from information_schema.role_table_grants
            where table_schema = 'public' and table_name = t.tablename
              and grantee in ('service_role', 'authenticated', 'anon')
            group by grantee) g))
    from pg_tables t where t.schemaname = 'public'),
  'default_privileges', (
    select coalesce(json_agg(json_build_object('owner', pg_get_userbyid(defaclrole), 'type', defaclobjtype, 'acl', defaclacl::text)), '[]'::json)
    from pg_default_acl d join pg_namespace n on n.oid = d.defaclnamespace where n.nspname = 'public')
) as permissions;
