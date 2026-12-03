-- 117 DRY RUN. ASCII only. ONE DO block = ONE statement: its final error undoes everything inside it (the REVOKE and
-- B-101 included). AFTER 15:00, BEFORE 117_audit_log_standard.sql.
-- The block between the two "verbatim" lines is 117_audit_log_standard.sql's own, unchanged
-- (tests/sql-117-audit-standard.test.js fails on drift).
-- EXPECTED (the red ERROR is deliberate): NOTICE "117 OK: ..." and then
--   ERROR: P0001: DRY RUN 117 finished - EVERYTHING UNDONE, nothing kept.
-- Any other error = stop, 117 is not run.

DO $dry$
BEGIN
  -- ===== 117_audit_log_standard.sql, verbatim =====
DECLARE
  -- ===== CONSTANTS (117) - the dry run, the rollback and verify name the same values =====
  c_check CONSTANT text := 'B-101';
  c_sql   CONSTANT text := $q$SELECT round(sum(relpages) * 8192 / 1048576.0) FROM pg_class$q$;
  c_red   CONSTANT numeric := 250;
  v_mb    numeric;
  v_bad   text;
BEGIN
  SET LOCAL lock_timeout = '5s';
  IF to_regclass('public.audit_log') IS NULL OR to_regclass('monitoring.checks') IS NULL THEN
    RAISE EXCEPTION '117 refused: public.audit_log or monitoring.checks not found';
  END IF;
  IF EXISTS (SELECT 1 FROM monitoring.checks WHERE id = c_check) THEN
    RAISE EXCEPTION '117 refused: check % already exists (117 ran before?): run the verify file', c_check;
  END IF;
  PERFORM monitoring.check_sql_guard(c_sql);          -- the same guard run_checks applies before every run
  EXECUTE c_sql INTO v_mb;
  IF v_mb IS NULL OR v_mb <= 0 THEN RAISE EXCEPTION '117 refused: the size query returned %', v_mb; END IF;

  -- PART 1: append-only
  REVOKE UPDATE, DELETE, TRUNCATE ON public.audit_log FROM anon, authenticated, service_role;

  -- PART 2: the size check
  INSERT INTO monitoring.checks (id, title, flows, sql_text, ids_sql, entity_table, red_op, red_value, baseline, severity,
    schedule_tag, is_queue, impact, next_step, exceptions, tolerance, enabled, disabled_reason) VALUES
    (c_check,
     convert_from(decode('zpzOrc6zzrXOuM6/z4Igz4TOt8+CIM6yzqzPg863z4Igz4POtSBNQiAoz4DOtc+Bzq/PgM6/z4UpOiDPgM67zrfPg865zqzOts61zrkgz4TOvyDPjM+BzrnOvyDPhM6/z4UgRnJlZSBwbGFuICg1MDAgTUIp', 'base64'), 'UTF8'),
     '{}'::text[],
     c_sql, NULL, NULL, '>', c_red, NULL, 'P3', 'weekly', false,
     convert_from(decode('zqDOrM69z4kgzrHPgM+MIDI1MCBNQiDOtc60z44gKM+AzrXPgc6vz4DOv8+FIDI5MCBNQiDPgM+BzrHOs868zrHPhM65zrrOrCkgzrcgzrLOrM+Dzrcgz4DOu863z4POuc6szrbOtc65IM+Ezr8gz4zPgc65zr8gz4TPic69IDUwMCBNQiDPhM6/z4UgRnJlZSBwbGFuLiDOpM6/IM65z4PPhM6/z4HOuc66z4wgzrHOu867zrHOs8+Ozr0gKGF1ZGl0X2xvZykgzrXOr869zrHOuSDOvyDOvM61zrPOsc67z43PhM61z4HOv8+CIM+Azq/Ovc6xzrrOsc+CLg==', 'base64'), 'UTF8'),
     convert_from(decode('zprOsc+Ezqwgz4TOvyDPgM+Bz4zPhM+Fz4DOvyDPhM63z4IgMy8xMi8yMDI2OiDOv865IM68zq7Ovc61z4Igz4TOv8+FIGF1ZGl0X2xvZyDPgM6szr3PiSDOsc+Az4wgMjQgzrzOrs69zrXPgiDPgM63zrPOsc6vzr3Ov8+Fzr0gz4POtSDOsc+Bz4fOtc6vzrEgYXJjaGl2ZSDOvM6xzrbOryDOvM61IM+Ezr8gb2ZmLXNpdGUgYmFja3VwLCDOus6xzrkgz4POss6uzr3Ov869z4TOsc65IM6xz4DPjCDPhM63IM6yzqzPg863IM68z4zOvc6/IM6xz4bOv8+NIM61z4DOuc6yzrXOss6xzrnPic64zrXOryDPhM6/IGFyY2hpdmUuIM6Vzr3Ot868zq3Pgc+Jz4POtSDPhM63IFZhbHVlRHJpdmVuLg==', 'base64'), 'UTF8'),
     NULL, NULL, true, NULL);

  -- proofs
  SELECT string_agg(r.rolname, ', ') INTO v_bad FROM pg_roles r
   WHERE r.rolname IN ('anon', 'authenticated', 'service_role', 'tms_reader', 'tms_check_runner', 'tms_monitor_writer')
     AND (has_table_privilege(r.rolname, 'public.audit_log', 'UPDATE, DELETE, TRUNCATE')
          OR has_any_column_privilege(r.rolname, 'public.audit_log', 'UPDATE'));
  IF v_bad IS NOT NULL THEN RAISE EXCEPTION '117 proof: % can still change audit_log', v_bad; END IF;
  IF NOT has_table_privilege('service_role', 'public.audit_log', 'INSERT, SELECT') THEN
    RAISE EXCEPTION '117 proof: the Worker lost INSERT or SELECT on audit_log';
  END IF;
  IF (SELECT count(*) FROM monitoring.checks WHERE id = c_check AND sql_text = c_sql AND red_op = '>' AND red_value = c_red
        AND severity = 'P3' AND schedule_tag = 'weekly' AND enabled) <> 1 THEN
    RAISE EXCEPTION '117 proof: check % is not there as written', c_check;
  END IF;
  RAISE NOTICE '117 OK: audit_log append-only for every API role; % weekly, red above % MB, reads % MB now',
    c_check, c_red, v_mb;
END;
  -- ===== end of the verbatim block =====
  RAISE EXCEPTION 'DRY RUN 117 finished - EVERYTHING UNDONE, nothing kept.';
END $dry$;
