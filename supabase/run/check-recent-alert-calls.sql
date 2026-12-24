-- Read only: the last few calls the database made to the phone alert sender, and what came back.
-- The sender answers with counts only (people, phones, sent). Changes nothing.
select json_agg(x) as result from (
  select created, status_code, timed_out, left(coalesce(content::text, error_msg, ''), 90) as answer
  from net._http_response order by created desc limit 12) x;
