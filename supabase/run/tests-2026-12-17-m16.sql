-- Thu Dec 17 testing: 1600 m time trial, one mark, in seconds (6:01 = 361). Athlete id only.
select public.app_docs_update('tests', '2026-12-17', $j${"r": {"90894bc9-f4c9-4249-ba89-e394d54dc756": {"m16": 361}}}$j$::jsonb);
select id, updated_at, data from public.app_docs where collection='tests' and id >= '2026-12-14' and id <= '2026-12-20' order by id;
