-- Read only. Roster entries and logins side by side, to find athletes entered twice.
-- Only ever run by export-private.yml, which encrypts the output.
with p as (
  select pr.id, pr.username, pr.first_name, pr.last_name, pr.role, pr.is_head_coach, pr.grade, pr.grad_year,
         pr.gender, pr.groups, pr.active, pr.created_at, pr.extra, pr.user_id,
         u.created_at as login_made, u.last_sign_in_at,
         (select max(greatest(s.created_at, s.updated_at)) from auth.sessions s where s.user_id = pr.user_id) as session_last,
         (select seen_at from public.profile_seen ps where ps.profile_id = pr.id) as seen_at,
         md5(public.norm_sid(pp.student_id)) as sid_h, (pp.student_id is not null and pp.student_id <> '') as has_sid,
         md5(lower(pp.email)) as email_h, (pp.setup_code is not null) as has_code
  from public.profiles pr
  left join auth.users u on u.id = pr.user_id
  left join public.profile_private pp on pp.profile_id = pr.id
),
cnt as (
  select p.id,
    (select count(*) from public.attendance x where x.profile_id = p.id) as attendance,
    (select count(*) from public.marks x where x.profile_id = p.id) as marks,
    (select count(*) from public.meet_points x where x.profile_id = p.id) as meet_points,
    (select count(*) from public.event_responses x where x.profile_id = p.id) as event_responses,
    (select count(*) from public.chat_members x where x.profile_id = p.id) as chat_rooms,
    (select count(*) from public.messages x where x.sender_id = p.id) as messages,
    (select max(created_at) from public.messages x where x.sender_id = p.id) as last_message,
    (select count(*) from public.chat_reads x where x.profile_id = p.id) as chat_reads,
    (select count(*) from public.message_reactions x where x.profile_id = p.id) as reactions,
    (select count(*) from public.push_subscriptions x where x.profile_id = p.id) as push_subs,
    (select count(*) from public.videos x where x.uploader = p.id) as videos,
    (select count(*) from public.clearances x where x.profile_id = p.id) as clearances,
    (select coalesce(json_agg(json_build_object('c', d.collection, 'id', d.id, 'in_id', position(p.id::text in d.id) > 0)), '[]'::json)
       from public.app_docs d where position(p.id::text in d.id) > 0 or position(p.id::text in d.data::text) > 0) as docs
  from p
)
select json_build_object(
  'now', now(),
  'profiles', (select json_agg(to_jsonb(p) || to_jsonb(cnt) order by p.last_name, p.first_name) from p join cnt using (id)),
  'requests', (select coalesce(json_agg(json_build_object('username', r.username, 'first', r.first_name, 'last', r.last_name,
                 'grade', r.grade, 'gender', r.gender, 'sid_h', md5(public.norm_sid(r.student_id)), 'email_h', md5(lower(r.email)), 'at', r.created_at)), '[]'::json)
               from public.signup_requests r),
  'loose_logins', (select coalesce(json_agg(json_build_object('email', u.email, 'made', u.created_at, 'last', u.last_sign_in_at)), '[]'::json)
               from auth.users u
               where not exists (select 1 from public.profiles q where q.user_id = u.id)
                 and not exists (select 1 from public.signup_requests r where r.user_id = u.id)),
  'collections', (select json_agg(json_build_object('c', collection, 'n', n)) from (select collection, count(*) n from public.app_docs group by 1) t)
) as out;
