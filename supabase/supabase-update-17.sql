-- Forgot password: when an athlete asks for help signing in, the "accounts"
-- function stamps this time. Coaches see the request on the Coach page;
-- a coach reset (or Dismiss) clears it. Coaches-only table, policy unchanged.
alter table public.profile_private add column if not exists reset_asked timestamptz;
select column_name, data_type from information_schema.columns
where table_schema = 'public' and table_name = 'profile_private' and column_name = 'reset_asked';
