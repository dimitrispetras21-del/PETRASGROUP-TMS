-- 117 ROLLBACK. UPDATE on audit_log back to service_role (production's grants before 117, read 3/12/2026; the
-- DELETE/TRUNCATE no-ops are not granted back); check B-101 out of the catalog, its results
-- removed and its open incidents closed. ASCII only. ONE DO block. EXPECTED: NOTICE "117 rollback OK: ...".

DO $do$
DECLARE
  c_check CONSTANT text := 'B-101';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM monitoring.checks WHERE id = c_check) THEN
    RAISE EXCEPTION '117 rollback refused: no check % (117 never ran, or was already reversed)', c_check;
  END IF;
  GRANT UPDATE ON public.audit_log TO service_role;
  -- B-101 out of the catalog (as 080's and 074b's rollbacks)
  UPDATE monitoring.incidents SET state = 'resolved', resolved_verified_at = clock_timestamp(),
         state_changed_by = '117 rollback (check removed)', state_changed_at = clock_timestamp()
   WHERE state IN ('new', 'confirmed', 'recurred')
     AND (check_id = c_check OR incident_key IN ('MECH:check:' || c_check, 'MECH:stale:' || c_check));
  DELETE FROM monitoring.results WHERE check_id = c_check;
  DELETE FROM monitoring.checks WHERE id = c_check;
  IF NOT has_table_privilege('service_role', 'public.audit_log', 'UPDATE') OR EXISTS (SELECT 1 FROM monitoring.checks WHERE id = c_check) THEN
    RAISE EXCEPTION '117 rollback proof: the grant or the check is not back to the state before 117';
  END IF;
  RAISE NOTICE '117 rollback OK: service_role has UPDATE on audit_log again; % removed', c_check;
END $do$;
