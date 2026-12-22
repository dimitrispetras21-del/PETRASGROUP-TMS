-- 116 DRY RUN. ASCII only. ONE DO block = ONE statement: its final error undoes everything inside it, the job included
-- (cron.job is a table, and pg_cron sees a job only once it is committed). AFTER 15:00, BEFORE 116_app_errors_retention.sql.
-- The block between the two "verbatim" lines is 116_app_errors_retention.sql's own, unchanged
-- (tests/sql-116-retention.test.js fails on drift).
-- EXPECTED (the red ERROR is deliberate): NOTICE "116 OK: ..." and then
--   ERROR: P0001: DRY RUN 116 finished - EVERYTHING UNDONE, nothing kept.
-- Any other error = stop, 116 is not run.

DO $dry$
BEGIN
  -- ===== 116_app_errors_retention.sql, verbatim =====
DECLARE
  -- ===== CONSTANTS (116) - the dry run, the rollback and verify name the same values =====
  c_job  CONSTANT text := 'retention-app-errors';
  c_when CONSTANT text := '40 2 * * *';
  c_cmd  CONSTANT text := $c$DELETE FROM public.app_errors WHERE created_at < now() - interval '6 months'$c$;
  v_id     bigint;
  v_rows   bigint;
  v_older  bigint;
  v_oldest timestamptz;
BEGIN
  SET LOCAL lock_timeout = '5s';
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    RAISE EXCEPTION '116 refused: pg_cron is not installed';
  END IF;
  IF to_regclass('public.app_errors') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'app_errors'
                      AND column_name = 'created_at' AND data_type = 'timestamp with time zone') THEN
    RAISE EXCEPTION '116 refused: public.app_errors.created_at (timestamptz) not found';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = c_job) THEN
    RAISE EXCEPTION '116 refused: the job % already exists (116 ran before?): run the verify file', c_job;
  END IF;

  SELECT count(*), count(*) FILTER (WHERE created_at < now() - interval '6 months'), min(created_at)
    INTO v_rows, v_older, v_oldest FROM public.app_errors;

  v_id := cron.schedule(c_job, c_when, c_cmd);

  -- proofs: exactly one job by that name, with this schedule and this command, active
  IF (SELECT count(*) FROM cron.job WHERE jobname = c_job AND schedule = c_when AND command = c_cmd AND active) <> 1 THEN
    RAISE EXCEPTION '116 proof: the job % is not there as written', c_job;
  END IF;
  RAISE NOTICE '116 OK: job % (id %) at "%" UTC; app_errors % rows, oldest %, % older than 6 months (the first run deletes them)',
    c_job, v_id, c_when, v_rows, v_oldest, v_older;
END;
  -- ===== end of the verbatim block =====
  RAISE EXCEPTION 'DRY RUN 116 finished - EVERYTHING UNDONE, nothing kept.';
END $dry$;
