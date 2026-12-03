-- 116 VERIFY. Read-only. Expected ONE row, every column true. older_rows_gone is true from the job's first run after
-- 28/1/2027 (until then nothing is older than 6 months, so it is true from the start).
SELECT
  (SELECT count(*) FROM cron.job WHERE jobname = 'retention-app-errors') = 1 AS job_ok,
  (SELECT schedule = '40 2 * * *' AND active FROM cron.job WHERE jobname = 'retention-app-errors') AS schedule_ok,
  (SELECT command = $c$DELETE FROM public.app_errors WHERE created_at < now() - interval '6 months'$c$
     FROM cron.job WHERE jobname = 'retention-app-errors') AS command_ok,
  NOT EXISTS (SELECT 1 FROM public.app_errors WHERE created_at < now() - interval '6 months' - interval '2 days') AS older_rows_gone;
