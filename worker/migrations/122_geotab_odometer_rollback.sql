-- 122 ROLLBACK. One DO block, ASCII. Step 1 (always): the role cannot log in any more, the checks go off, maint_plan
-- gets its two columns and its old status view back. Step 2 (ONLY with the flag): the history is dropped - past days
-- cannot be fetched from Geotab again, so it needs an explicit decision of the owner, in the same session first:
--   SELECT set_config('geotab.drop_history', 'yes', false);
DO $do$
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'geotab_sync') THEN ALTER ROLE geotab_sync NOLOGIN; END IF;
  UPDATE monitoring.checks SET enabled = false, disabled_reason = '122 rolled back' WHERE id IN ('B-102','B-103');

  DROP VIEW IF EXISTS public.maint_plan_status;
  ALTER TABLE public.maint_plan ADD COLUMN IF NOT EXISTS current_odometer_km integer, ADD COLUMN IF NOT EXISTS odometer_reading_date date;
  CREATE VIEW public.maint_plan_status WITH (security_invoker = true) AS
  SELECT p.id, p.truck_id, p.service_interval_km, p.last_service_date, p.last_service_odometer_km, p.current_odometer_km,
         p.odometer_reading_date, p.notes, p.created_at, p.updated_at, p.deleted_at, t.license_plate, t.brand, t.model,
         p.last_service_odometer_km + p.service_interval_km AS next_service_km,
         p.last_service_odometer_km + p.service_interval_km - p.current_odometer_km AS km_remaining
    FROM public.maint_plan p JOIN public.trucks t ON t.id = p.truck_id
   WHERE p.deleted_at IS NULL;
  REVOKE ALL ON public.maint_plan_status FROM PUBLIC, anon, authenticated;
  GRANT SELECT ON public.maint_plan_status TO service_role;

  IF current_setting('geotab.drop_history', true) = 'yes' THEN
    DELETE FROM monitoring.checks WHERE id IN ('B-102','B-103');
    DROP VIEW IF EXISTS public.v_truck_odometer;
    DROP FUNCTION IF EXISTS public.geotab_odometer_ingest(jsonb);
    DROP TABLE IF EXISTS public.truck_odometer_readings;
    DROP TABLE IF EXISTS public.geotab_devices;
    DROP TABLE IF EXISTS public.geotab_sync_runs;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'geotab_sync') THEN
      REVOKE USAGE ON SCHEMA public FROM geotab_sync;
      DROP ROLE geotab_sync;
    END IF;
    RAISE NOTICE '122 rolled back, history dropped';
  ELSE
    RAISE NOTICE '122 rolled back: geotab_sync NOLOGIN, maint_plan restored; history KEPT (no geotab.drop_history flag)';
  END IF;
  PERFORM pg_notify('pgrst', 'reload schema');
END
$do$;
