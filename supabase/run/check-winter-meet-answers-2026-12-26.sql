-- Read only: how many sign-up answers the January winter meets hold, and whether any has its own sign-up lock.
-- Counts only, no names. Changes nothing.
select json_build_object(
  'answers_by_meet', (select coalesce(json_agg(x order by x.ev, x.answer), '[]'::json) from (
      select data->>'ev' as ev, data->>'v' as answer, count(*) as n, max(updated_at)::text as newest
      from public.app_docs where collection = 'rsvp_ans' and data->>'ev' like 'm202701%' group by 1, 2) x),
  'meet_ids_with_answers', (select coalesce(json_agg(distinct data->>'ev'), '[]'::json) from public.app_docs where collection = 'rsvp_ans' and data->>'ev' like 'm%'),
  'locks', (select coalesce(json_agg(json_build_object('id', id, 'keys', (select json_agg(k) from jsonb_object_keys(data) k))), '[]'::json)
      from public.app_docs where collection = 'meta' and id = 'locks')
) as result;
