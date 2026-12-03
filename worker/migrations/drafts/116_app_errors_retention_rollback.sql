-- 116 ROLLBACK. The daily job goes. Rows it already deleted do not come back (the nightly dump has them).
-- ASCII only. ONE DO block. EXPECTED: NOTICE "116 rollback OK: ...".

DO $do$
DECLARE
  c_job CONSTANT text := 'retention-app-errors';
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = c_job) THEN
    RAISE EXCEPTION '116 rollback refused: no job % (116 never ran, or was already reversed)', c_job;
  END IF;
  PERFORM cron.unschedule(c_job);
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = c_job) THEN
    RAISE EXCEPTION '116 rollback proof: the job % is still there', c_job;
  END IF;
  RAISE NOTICE '116 rollback OK: job % removed; app_errors keeps every row it has now', c_job;
END $do$;
