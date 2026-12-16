-- Wed Dec 16 testing: marks the head coach confirmed (deadlift lb, push-ups reps). Athlete ids only.
select public.app_docs_update('tests', '2026-12-16', $j${"r": {"7107d8d5-18fd-47ad-8f27-5bbc6eacbeb8": {"dl": 315}, "09732cb1-eb67-484c-ba99-3cf46ea3b4e3": {"dl": 235}, "e45fc47b-4eb2-4ad5-9abc-d77287e2ae86": {"pu": 10}}}$j$::jsonb);
select jsonb_object_keys(data->'r') as athlete, data->'r'->jsonb_object_keys(data->'r') as marks from public.app_docs where collection='tests' and id='2026-12-16';
