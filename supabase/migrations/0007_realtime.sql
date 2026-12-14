-- 0007_realtime.sql — Realtime for MineX Command
--
-- Makes the Command Center live. Two parts:
--
-- 1. Ensure every table the dashboard cares about is in the `supabase_realtime`
--    publication so Postgres WAL changes flow to subscribed clients.
--
-- 2. `REPLICA IDENTITY FULL` so INSERT/UPDATE payloads carry the full row, not
--    just the primary key. Today the client only needs the *fact* of a change
--    (it re-fetches through RLS), but full payloads let us show live updates
--    without a round-trip later and make optimistic UI possible.
--
-- Additive + idempotent. Safe to re-run.

ALTER TABLE public.inspections REPLICA IDENTITY FULL;
ALTER TABLE public.inspection_items REPLICA IDENTITY FULL;
ALTER TABLE public.observations REPLICA IDENTITY FULL;
ALTER TABLE public.corrective_actions REPLICA IDENTITY FULL;
ALTER TABLE public.evidence REPLICA IDENTITY FULL;
ALTER TABLE public.notifications REPLICA IDENTITY FULL;
ALTER TABLE public.audit_logs REPLICA IDENTITY FULL;
ALTER TABLE public.compliance_records REPLICA IDENTITY FULL;
ALTER TABLE public.compliance_documents REPLICA IDENTITY FULL;
ALTER TABLE public.environmental_readings REPLICA IDENTITY FULL;
ALTER TABLE public.equipment REPLICA IDENTITY FULL;
ALTER TABLE public.maintenance_records REPLICA IDENTITY FULL;
ALTER TABLE public.grievances REPLICA IDENTITY FULL;
ALTER TABLE public.attendance REPLICA IDENTITY FULL;

DO $$
DECLARE
  target_table text;
BEGIN
  FOREACH target_table IN ARRAY ARRAY[
    'inspections', 'inspection_items', 'observations', 'corrective_actions',
    'evidence', 'notifications', 'audit_logs', 'compliance_records',
    'compliance_documents', 'environmental_readings', 'equipment',
    'maintenance_records', 'grievances', 'attendance'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = target_table
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', target_table);
    END IF;
  END LOOP;
END;
$$;
