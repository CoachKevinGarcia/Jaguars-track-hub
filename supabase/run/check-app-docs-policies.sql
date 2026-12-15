-- Read-only: app_docs policies, and which tests docs exist
select policyname, cmd, qual, with_check from pg_policies where schemaname = 'public' and tablename = 'app_docs' order by 1;
select id, updated_at, (select count(*) from jsonb_object_keys(coalesce(data->'r','{}'::jsonb))) as athletes from public.app_docs where collection = 'tests' order by id;
