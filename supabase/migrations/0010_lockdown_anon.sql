-- ============================================================================
-- 0010_lockdown_anon.sql — close anonymous read access to app tables
-- ----------------------------------------------------------------------------
-- A probe with only the public anon key returned rows from nearly every table
-- (profiles, role_assignments, inspections, observations, notifications,
-- audit_logs, workers ...). The policies in 0002 are all `to authenticated`,
-- so the live database had RLS switched off on those tables, or it carried
-- extra policies that 0002 never created.
--
-- The web and mobile apps only read tables after sign-in, so `anon` needs no
-- table access at all. This migration revokes every table / sequence
-- privilege from `anon`, now and for tables created later.
-- Auth sign-in (supabase.auth.*) and Storage are not affected.
--
-- RLS is deliberately NOT re-enabled here: the live database is missing the
-- 0002 row policies, so enabling RLS hid all data from signed-in users.
-- Re-enable it only together with restoring those policies.
-- ============================================================================

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;

alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;

-- ----------------------------------------------------------------------------
-- After applying, check for policies 0002 never created (run manually):
--
--   select tablename, policyname, roles, cmd, qual
--   from pg_policies
--   where schemaname = 'public'
--   order by tablename, policyname;
--
-- Any policy whose roles include {public} or {anon} with `qual = true` was
-- added outside the migrations and should be reviewed or dropped.
-- ----------------------------------------------------------------------------
