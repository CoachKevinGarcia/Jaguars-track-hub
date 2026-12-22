-- Wed Dec 16 testing, 23/27 second drill: one makeup run done Mon Dec 21 (156 m), filed on the test's own day so it ranks with that test.
-- r23_d is the day the run was done; the app shows it as a small makeup tag under the mark. Athlete id only. Other marks are not touched.
select public.app_docs_update('tests', '2026-12-16', $j${"r": {"399e4b6b-a7c6-4309-8df4-b869ba796953": {"r23": 156, "r23_d": "2026-12-21"}}}$j$::jsonb);
select id, updated_at, (select count(*) from jsonb_each(data->'r') e where e.value ? 'r23') as r23_marks, data->'r'->'399e4b6b-a7c6-4309-8df4-b869ba796953' as makeup_entry from public.app_docs where collection='tests' and id='2026-12-16';
