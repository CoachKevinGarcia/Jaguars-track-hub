-- Update 16: team members (athletes) can read Testing results (app_docs collection 'tests'). Writing stays coaches only.
drop policy if exists "read app data" on public.app_docs;
create policy "read app data" on public.app_docs for select to authenticated using (
  public.is_coach()
  or (public.is_member() and collection in ('results', 'plans', 'points', 'records', 'relays', 'meta', 'rsvp_ans', 'tests'))
  or (collection = 'subs' and data->>'a' = public.my_profile_id()::text)
);
select policyname, qual from pg_policies where schemaname = 'public' and tablename = 'app_docs' and policyname = 'read app data';
