-- Read-only: app_docs policies
select policyname, cmd, qual, with_check from pg_policies where schemaname = 'public' and tablename = 'app_docs' order by 1;
