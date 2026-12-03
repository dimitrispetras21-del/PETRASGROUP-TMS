-- 117 VERIFY. Read-only. Expected ONE row, every column true.
SELECT
  NOT EXISTS (SELECT 1 FROM pg_roles r
               WHERE r.rolname IN ('anon', 'authenticated', 'service_role', 'tms_reader', 'tms_check_runner', 'tms_monitor_writer')
                 AND (has_table_privilege(r.rolname, 'public.audit_log', 'UPDATE, DELETE, TRUNCATE')
                      OR has_any_column_privilege(r.rolname, 'public.audit_log', 'UPDATE'))) AS append_only,
  has_table_privilege('service_role', 'public.audit_log', 'INSERT, SELECT') AS worker_writes_reads,
  (SELECT count(*) FROM monitoring.checks WHERE id = 'B-101' AND enabled AND severity = 'P3' AND schedule_tag = 'weekly'
     AND red_op = '>' AND red_value = 250
     AND sql_text = $q$SELECT round(sum(relpages) * 8192 / 1048576.0) FROM pg_class$q$) = 1 AS check_ok;
