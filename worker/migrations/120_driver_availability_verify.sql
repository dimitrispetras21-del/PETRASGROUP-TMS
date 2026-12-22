-- 120 VERIFY - read-only, ONE row. Run after 120_driver_availability.sql (and any time after). ASCII.
-- EXPECTED after 120: applied = '120 in place', policies 1, open_to_api 0, service_role_rw true, live_index true,
--   b54_equals_triggers true, rows <count>, live_rows <count>. Before 120: applied = 'before 120' and zeros.
-- The proof of a save from the screen is rows / live_rows here, never the toast.
SELECT CASE WHEN to_regclass('public.driver_availability') IS NOT NULL THEN '120 in place' ELSE 'before 120' END AS applied,
       (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'driver_availability' AND policyname = 'monitor_read') AS policies,
       (SELECT count(*) FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'driver_availability'
          AND (has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE')
            OR has_table_privilege('service_role', c.oid, 'DELETE,TRUNCATE'))) AS open_to_api,
       coalesce((SELECT has_table_privilege('service_role', c.oid, 'SELECT') AND has_table_privilege('service_role', c.oid, 'INSERT')
                   AND has_table_privilege('service_role', c.oid, 'UPDATE')
                   FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relname = 'driver_availability'), false) AS service_role_rw,
       coalesce((SELECT i.indisunique FROM pg_index i WHERE i.indexrelid = to_regclass('public.driver_availability_live')), false) AS live_index,
       (SELECT red_value::int FROM monitoring.checks WHERE id = 'B-54') = (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
          JOIN pg_namespace ns ON ns.oid = c.relnamespace WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND ns.nspname = 'public') AS b54_equals_triggers,
       CASE WHEN to_regclass('public.driver_availability') IS NULL THEN 0
            ELSE (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM public.driver_availability', false, true, '')))[1]::text::int END AS rows,
       CASE WHEN to_regclass('public.driver_availability') IS NULL THEN 0
            ELSE (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM public.driver_availability WHERE deleted_at IS NULL', false, true, '')))[1]::text::int END AS live_rows;
