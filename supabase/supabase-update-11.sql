-- =====================================================================
-- Jaguars Track Hub : update 11 : coach groups and head coach powers
--  1. Each coach is linked to event groups (profiles.groups, main group in extra.main)
--  2. Coaches post and edit plans only for their own groups; the head coach posts for all
--  3. Adding, removing or changing coach accounts is head coach only
--     (any coach can still reset passwords and turn off athlete accounts)
-- Safe to run again.
-- =====================================================================

-- ---------- group names -> plan keys (plans are app_docs 'plans', id '<key>-YYYY-MM-DD') ----------
create or replace function public.group_key(label text)
returns text language sql immutable set search_path = public as $$
  select case lower(trim(coalesce(label, '')))
    when 'sprints' then 'sprint' when 'sprint' then 'sprint'
    when 'distance' then 'distance'
    when 'jumps' then 'jumps' when 'jump' then 'jumps'
    when 'hurdles' then 'hurdles' when 'hurdle' then 'hurdles'
    when 'throws' then 'throws' when 'throw' then 'throws'
    when 'relays' then 'relays' when 'relay' then 'relays'
  end
$$;

-- The signed-in coach's plan groups (head coach: every group)
create or replace function public.my_plan_groups()
returns text[] language sql stable security definer set search_path = public as $$
  select case when public.is_head_coach()
    then array['sprint', 'distance', 'jumps', 'hurdles', 'throws', 'relays']
    else coalesce((select array_agg(distinct public.group_key(g)) filter (where public.group_key(g) is not null)
                   from public.profiles p, unnest(p.groups) g
                   where p.user_id = auth.uid() and p.active and p.role = 'coach'), '{}')
  end
$$;

create or replace function public.can_post_group(k text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_coach() and public.group_key(k) = any(public.my_plan_groups())
$$;

create or replace function public.can_post_plan(plan_id text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.can_post_group(split_part(coalesce(plan_id, ''), '-', 1))
$$;

revoke execute on function public.my_plan_groups(), public.can_post_group(text), public.can_post_plan(text) from anon, public;
grant execute on function public.my_plan_groups(), public.can_post_group(text), public.can_post_plan(text) to authenticated;

-- ---------- plans: own groups only (enforced on insert, update and delete) ----------
drop policy if exists "coaches write app data" on public.app_docs;
create policy "coaches write app data" on public.app_docs for all to authenticated
  using (public.is_coach() and (collection <> 'plans' or public.can_post_plan(id)))
  with check (public.is_coach() and (collection <> 'plans' or public.can_post_plan(id)));

-- (old weekly_plans table: unused, same rule)
drop policy if exists "coaches write" on public.weekly_plans;
create policy "coaches write" on public.weekly_plans for all to authenticated
  using (public.can_post_group(group_name)) with check (public.can_post_group(group_name));

-- ---------- coach accounts: head coach only ----------
-- Applies to signed-in app users. The accounts server function (service role) and the SQL editor skip it;
-- the accounts function checks the head coach itself.
create or replace function public.guard_coach_rows()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_head_coach() then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.role = 'coach' or new.is_head_coach then raise exception 'Only the head coach can add coaches.'; end if;
    return new;
  elsif tg_op = 'DELETE' then
    if old.role = 'coach' then raise exception 'Only the head coach can remove coaches.'; end if;
    return old;
  end if;
  if old.role = 'coach' or new.role = 'coach' or new.is_head_coach is distinct from old.is_head_coach then
    raise exception 'Only the head coach can change coach accounts.';
  end if;
  return new;
end $$;
revoke all on function public.guard_coach_rows() from public, anon, authenticated;

drop trigger if exists guard_coach_rows on public.profiles;
create trigger guard_coach_rows before insert or update or delete on public.profiles
  for each row execute function public.guard_coach_rows();

-- New setup code for a coach: head coach only (a code lets someone set up that login)
create or replace function public.new_setup_code(p uuid)
returns text language plpgsql security definer set search_path = public as $$
declare c text := upper(substr(md5(gen_random_uuid()::text), 1, 6));
begin
  if not public.is_coach() then raise exception 'coaches only'; end if;
  if not public.is_head_coach() and exists (select 1 from public.profiles where id = p and role = 'coach') then
    raise exception 'Only the head coach can do that for a coach.';
  end if;
  insert into public.profile_private (profile_id, setup_code) values (p, c)
  on conflict (profile_id) do update set setup_code = excluded.setup_code;
  return c;
end $$;

-- Coaches' setup codes and private details: head coach only
drop policy if exists "coaches only" on public.profile_private;
create policy "coaches only" on public.profile_private for all to authenticated
  using (public.is_head_coach() or (public.is_coach() and exists (select 1 from public.profiles x where x.id = profile_id and x.role = 'athlete')))
  with check (public.is_head_coach() or (public.is_coach() and exists (select 1 from public.profiles x where x.id = profile_id and x.role = 'athlete')));

-- Head coach sets a coach's groups and main group
create or replace function public.set_coach_groups(p uuid, g text[], main text)
returns void language plpgsql security definer set search_path = public as $$
declare ok text[] := array['Sprints', 'Distance', 'Jumps', 'Hurdles', 'Throws', 'Relays'];
        clean text[];
begin
  if not public.is_head_coach() then raise exception 'Only the head coach can set coach groups.'; end if;
  if not exists (select 1 from public.profiles where id = p and role = 'coach') then raise exception 'Not a coach.'; end if;
  select coalesce(array_agg(x order by array_position(ok, x)), '{}') into clean
    from (select distinct x from unnest(coalesce(g, '{}')) x where x = any(ok)) s;
  if main is not null and main <> '' and not (public.group_key(main) = any(select public.group_key(x) from unnest(clean) x)) then
    raise exception 'Main group has to be one of their groups.';
  end if;
  update public.profiles
     set groups = clean,
         extra = case when coalesce(main, '') = '' then extra - 'main' else extra || jsonb_build_object('main', public.group_key(main)) end
   where id = p;
end $$;
revoke execute on function public.set_coach_groups(uuid, text[], text) from anon, public;
grant execute on function public.set_coach_groups(uuid, text[], text) to authenticated;

-- ---------- the coaches' groups (from Kevin, Dec 2) ----------
update public.profiles set groups = array['Sprints', 'Distance', 'Jumps', 'Hurdles', 'Throws', 'Relays'], extra = extra || '{"main":"distance"}' where role = 'coach' and public.username_slug(username) = public.username_slug('Coach Kevin');
update public.profiles set groups = array['Throws'],                       extra = extra || '{"main":"throws"}'   where role = 'coach' and public.username_slug(username) = public.username_slug('Coach Hidalgo');
update public.profiles set groups = array['Jumps'],                        extra = extra || '{"main":"jumps"}'    where role = 'coach' and public.username_slug(username) = public.username_slug('Coach Chase');
update public.profiles set groups = array['Sprints', 'Relays'],            extra = extra || '{"main":"sprint"}'   where role = 'coach' and public.username_slug(username) = public.username_slug('Coach Raul');
update public.profiles set groups = array['Sprints', 'Hurdles', 'Relays'], extra = extra || '{"main":"hurdles"}'  where role = 'coach' and public.username_slug(username) = public.username_slug('Coach Naomy');
update public.profiles set groups = array['Sprints', 'Relays'],            extra = extra || '{"main":"sprint"}'   where role = 'coach' and public.username_slug(username) = public.username_slug('Coach Soto');
update public.profiles set groups = array['Sprints', 'Hurdles', 'Relays'], extra = extra || '{"main":"hurdles"}'  where role = 'coach' and public.username_slug(username) = public.username_slug('Coach Scott');

select json_build_object(
  'status', 'Update 11 done',
  'coaches', (select json_agg(json_build_object('u', username, 'groups', groups, 'main', extra->>'main') order by username) from public.profiles where role = 'coach'),
  'guard_trigger', exists (select 1 from pg_trigger where tgname = 'guard_coach_rows')
) as result;
