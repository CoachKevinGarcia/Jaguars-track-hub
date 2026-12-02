-- =====================================================================
-- Jaguars Track Hub : update 13 : birthdate and parent / emergency contacts
-- on the clearance list (from the Home Campus download). Same rules as the
-- rest of public.clearances: coaches read, head coach changes, athletes and
-- guests never see it. Safe to run again.
-- =====================================================================
alter table public.clearances add column if not exists birthdate date;
alter table public.clearances add column if not exists contacts jsonb not null default '{}';
-- { "parent1": {first,last,mobile,email}, "parent2": {...}, "emergency": {first,last,relationship,phone} }

select json_build_object('status', 'Update 13 done',
  'columns', (select json_agg(column_name order by ordinal_position) from information_schema.columns
              where table_schema = 'public' and table_name = 'clearances'),
  'anon_can_read', has_table_privilege('anon', 'public.clearances', 'select')) as result;
