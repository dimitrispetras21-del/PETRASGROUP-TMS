-- 116 - APP_ERRORS: KEEP 6 MONTHS, A DAILY JOB DELETES THE OLDER ROWS (ValueDriven 3/12/2026, ops T126).
-- app_errors had no cleanup: 4,276 rows, 3.4 MB from 28/7 to 3/12/2026. Every question asked of it so far looked back
-- days or weeks; the monitoring checks read at most 8 days (B-34, B-34b). Six months keeps a season to compare with.
-- audit_log is NOT touched here: it is the record of who changed what, and its retention is the owner's decision.
-- DRAFT. The owner runs it in the Supabase SQL editor AFTER 15:00, with an explicit yes, one step at a time:
--   1. 116_app_errors_retention_dryrun.sql   this block + its report, then a deliberate error: NOTHING kept
--   2. 116_app_errors_retention.sql          (this file)
--   3. 116_app_errors_retention_verify.sql   read-only, one row, every column true
-- No Worker or front-end change. ASCII only. ONE DO block = ONE statement: an error anywhere undoes all of it.
--
-- WHAT IT CHANGES
--   one pg_cron job "retention-app-errors", daily 02:40 UTC (04:40 Athens in winter, 05:40 in summer; after the
--   monitoring "daily" run of 02:10 and "weekly" of 02:20), that deletes app_errors rows older than 6 months.
--   The job's name does NOT start with "tms-", so 048's reverse (unschedule every 'tms-%') leaves it alone.
--   Nothing is deleted the day it runs: the first row (28/7/2026) is 6 months old on 28/1/2027.
-- RUNTIME: one row in cron.job. The first deletion, on 28/1/2027, takes the rows of one day; app_errors_created_idx
-- (created_at DESC) finds them.
-- REVERSE: 116_app_errors_retention_rollback.sql (the job goes; no row comes back: rows it already deleted are gone).
-- EXPECTED: NOTICE "116 OK: ..."; then verify: every column true.

DO $do$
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
END $do$;
