-- 122 VERIFY - read-only, ONE row. Run after 122 (and any time after). ASCII.
-- EXPECTED after 122: applied '122 in place', mapped 25, ignored 1, exec_only_sync true, role_login true, other_secdef_exec 0,
--   maint_plan_cols 0, checks_off 2, b54_equals_triggers true. readings_today / last_run_status move from the first night.
-- The proof of a night is readings_today = 25 and last_run_status = 'ok', never the Worker log.
SELECT CASE WHEN to_regclass('public.truck_odometer_readings') IS NOT NULL THEN '122 in place' ELSE 'before 122' END AS applied,
       CASE WHEN to_regclass('public.geotab_devices') IS NULL THEN 0 ELSE (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM public.geotab_devices WHERE truck_id IS NOT NULL', false, true, '')))[1]::text::int END AS mapped,
       CASE WHEN to_regclass('public.geotab_devices') IS NULL THEN 0 ELSE (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM public.geotab_devices WHERE ignored_reason IS NOT NULL', false, true, '')))[1]::text::int END AS ignored,
       coalesce((SELECT has_function_privilege('geotab_sync', p.oid, 'EXECUTE') AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
                   AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
                   AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE')
                   AND NOT coalesce(p.proacl::text ~ '(^|[{,])=X', true)
                   FROM pg_proc p WHERE p.proname = 'geotab_odometer_ingest'), false) AS exec_only_sync,
       coalesce((SELECT rolcanlogin FROM pg_roles WHERE rolname = 'geotab_sync'), false) AS role_login,
       CASE WHEN NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'geotab_sync') THEN 0 ELSE (SELECT count(*) FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.prosecdef AND p.prorettype <> 'trigger'::regtype
          AND p.proname <> 'geotab_odometer_ingest' AND has_function_privilege('geotab_sync', p.oid, 'EXECUTE')) END AS other_secdef_exec,
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'maint_plan'
          AND column_name IN ('current_odometer_km','odometer_reading_date')) AS maint_plan_cols,
       (SELECT count(*) FROM monitoring.checks WHERE id IN ('B-102','B-103') AND NOT enabled) AS checks_off,
       (SELECT red_value::int FROM monitoring.checks WHERE id = 'B-54') = (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
          JOIN pg_namespace ns ON ns.oid = c.relnamespace WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND ns.nspname = 'public') AS b54_equals_triggers,
       CASE WHEN to_regclass('public.truck_odometer_readings') IS NULL THEN 0 ELSE (xpath('/row/c/text()', query_to_xml(
         $q$SELECT count(*) AS c FROM public.truck_odometer_readings WHERE reading_date = (now() AT TIME ZONE 'Europe/Athens')::date$q$, false, true, '')))[1]::text::int END AS readings_today,
       CASE WHEN to_regclass('public.geotab_sync_runs') IS NULL THEN NULL ELSE (xpath('/row/s/text()', query_to_xml(
         'SELECT status AS s FROM public.geotab_sync_runs ORDER BY id DESC LIMIT 1', false, true, '')))[1]::text END AS last_run_status;
