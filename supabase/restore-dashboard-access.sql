-- Restore dashboard data for signed-in users (run once in the Supabase SQL Editor).
--
-- 0010 turned RLS on for every table, but the live database is missing the
-- row policies from 0002, so signed-in users saw nothing. This switches RLS
-- back off, exactly as it was before 0010.
--
-- Anonymous (anon key, not logged in) access STAYS revoked, so the public
-- data leak 0010 closed stays closed.

do $$
declare
  t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I disable row level security', t.tablename);
  end loop;
end $$;
