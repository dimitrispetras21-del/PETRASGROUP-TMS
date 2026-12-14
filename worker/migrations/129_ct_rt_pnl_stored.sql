-- DRAFT (ValueDriven 11/12/2026, ops T259) - THE TRIP P&L LIST READS A STORED COPY, REFRESHED EVERY 5 MINUTES.
-- WHY: in production the database spends 0.9 to 6.5 s only PLANNING ct_v_rt_pnl (15 nested views, a ~560-node plan),
-- while running it takes ~50 ms (local copy, 11/12). The Worker's reads stop at 8 s (authenticator statement_timeout),
-- so /costs/pnl hit 57014 on 2/12 and 4/12 and can again whenever the planner is slow (ops T233).
-- A materialized view is planned once per refresh, in the background, where no 8 s limit applies; the page then
-- reads a plain table. The paper (/costs/pnl-paper) keeps reading the live view: it proves its totals against it.
--
-- WHAT IT CHANGES (one DO block = one statement: an error anywhere undoes all of it)
--   0. ct_setting (001): the same query with «public.» before ct_settings (step 0 below says why).
--   1. materialized view ct_rt_pnl_stored = select * from ct_v_rt_pnl, unique index on id, index on date_start;
--      select for service_role only, as the view (011).
--   2. table ct_rt_pnl_stored_meta, one row: when the copy was taken and how long the refresh took (the page can say
--      «υπολογίστηκε στις HH:MM»). RLS on, no policy: anon and authenticated read nothing.
--   3. function ct_rt_pnl_stored_refresh(): REFRESH ... CONCURRENTLY (readers are never blocked) + the meta row
--      (when, how long, trips the view drops, whether the copy still has the view's columns).
--   4. pg_cron job "pnl-stored-refresh", every 5 minutes. The name does not start with "tms-" (048's reverse).
-- KNOWN LIMITS
--   - The list is up to 5 minutes old. A cost saved now shows in the list at the next refresh (or call the function).
--   - The Worker does not use a copy that is missing, unreadable, older than 15 minutes or whose columns differ from
--     the view's: it reads the live view as before (answer "source": "live") and logs why.
--   - The copy has the view's columns AS OF CREATION. After any change to ct_v_rt_pnl's columns, drop and recreate
--     ct_rt_pnl_stored (this file's step 1) or the new column is missing from the list. DROP VIEW ct_v_rt_pnl now
--     fails while the copy depends on it: that is deliberate. A rollback script that drops the view (073, 080 do)
--     must drop the copy first (the ROLLBACK block below) and re-run this file after.
--   - REFRESH runs with search_path pg_catalog, pg_temp (Postgres 17). Every function the view chain calls must name
--     its tables with the schema (public.x) or carry SET search_path, or the refresh fails, the copy goes stale and
--     the list falls back to the slow live view. ct_setting was the one that did not (step 0 fixes it).
--   - The pages that save (new trip, cost, close, settings) reload the list at once and see the copy as it was; the
--     page must say so (open question to the owner, ops T259).
-- RESTORE: a dump brings the copy back EMPTY and without the pg_cron job (cron is not in the dump). After a restore:
--   select public.ct_rt_pnl_stored_refresh();  and re-create the job (step 4). Until then the Worker reads the live view.
-- REVERSE: the ROLLBACK block at the bottom (job, function, table, copy; the live view is untouched).

DO $do$
DECLARE
  c_job  CONSTANT text := 'pnl-stored-refresh';
  c_when CONSTANT text := '*/5 * * * *';
  c_cmd  CONSTANT text := 'SELECT public.ct_rt_pnl_stored_refresh()';
  v_view bigint;
  v_copy bigint;
BEGIN
  SET LOCAL lock_timeout = '5s';
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    RAISE EXCEPTION 'pnl_stored refused: pg_cron is not installed';
  END IF;
  IF to_regclass('public.ct_v_rt_pnl') IS NULL THEN
    RAISE EXCEPTION 'pnl_stored refused: public.ct_v_rt_pnl not found';
  END IF;
  IF to_regclass('public.ct_rt_pnl_stored') IS NOT NULL OR EXISTS (SELECT 1 FROM cron.job WHERE jobname = c_job) THEN
    RAISE EXCEPTION 'pnl_stored refused: ct_rt_pnl_stored or the job % already exists (ran before?)', c_job;
  END IF;

  -- 0. ct_setting (001) names ct_settings without a schema. Postgres 17 runs CREATE/REFRESH MATERIALIZED VIEW with
  --    search_path = pg_catalog, pg_temp, so the copy fails with «relation "ct_settings" does not exist». The body is
  --    the same query with the schema written out; a SQL function with a SET clause would no longer be inlined,
  --    so the schema goes in the body instead. The other three functions of the chain already SET search_path.
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.ct_setting(text)'::regprocedure)
     NOT IN ('0c24249eb581a5004a3fb7db044eba2a', 'add8888676203d675d6f61615f2c1399') THEN   -- 001's body, or this file's after a rollback
    RAISE EXCEPTION 'pnl_stored refused: ct_setting is not the 001 body any more: read it before running this';
  END IF;
  CREATE OR REPLACE FUNCTION public.ct_setting(p_key text) RETURNS numeric
    LANGUAGE sql STABLE AS $s$ select value from public.ct_settings where key = p_key $s$;

  CREATE MATERIALIZED VIEW public.ct_rt_pnl_stored AS SELECT * FROM public.ct_v_rt_pnl WITH DATA;
  CREATE UNIQUE INDEX ct_rt_pnl_stored_id_uidx ON public.ct_rt_pnl_stored (id);   -- CONCURRENTLY needs it
  CREATE INDEX ct_rt_pnl_stored_date_start_idx ON public.ct_rt_pnl_stored (date_start);
  REVOKE ALL ON public.ct_rt_pnl_stored FROM public, anon, authenticated;
  GRANT SELECT ON public.ct_rt_pnl_stored TO service_role;

  CREATE TABLE public.ct_rt_pnl_stored_meta (
    id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    refreshed_at timestamptz NOT NULL,
    took_ms integer NOT NULL,
    missing integer NOT NULL,    -- live trips (not cancelled) the copy lacks: the view's joins dropped them
    columns_match boolean NOT NULL   -- the copy still has exactly the view's columns (false after a column change)
  );
  ALTER TABLE public.ct_rt_pnl_stored_meta ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.ct_rt_pnl_stored_meta FROM public, anon, authenticated;
  GRANT SELECT ON public.ct_rt_pnl_stored_meta TO service_role;   -- Supabase's default grants already give service_role
                                                                    -- ALL on a new table; the Worker only reads it
  INSERT INTO public.ct_rt_pnl_stored_meta (refreshed_at, took_ms, missing, columns_match) VALUES (now(), 0, 0, true);

  CREATE FUNCTION public.ct_rt_pnl_stored_refresh() RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  DECLARE t0 timestamptz := clock_timestamp();
  BEGIN
    -- a dump (supabase db dump / pg_dump) recreates the copy WITH NO DATA and carries no REFRESH, and CONCURRENTLY
    -- refuses an empty copy: after a restore the first refresh is a plain one (it blocks readers for that one run)
    IF (SELECT relispopulated FROM pg_class WHERE oid = 'public.ct_rt_pnl_stored'::regclass) THEN
      REFRESH MATERIALIZED VIEW CONCURRENTLY public.ct_rt_pnl_stored;
    ELSE
      REFRESH MATERIALIZED VIEW public.ct_rt_pnl_stored;
    END IF;
    UPDATE public.ct_rt_pnl_stored_meta
       SET refreshed_at = t0,
           took_ms = (extract(epoch FROM clock_timestamp() - t0) * 1000)::integer,
           -- the check /costs/pnl made on every load (ct_round_trips against the view's rows), now made once per
           -- refresh: the page says «truncated» when the view drops a trip, as before. Only trips the copy should hold:
           -- live, not newer than its newest trip, and absent from it. A trip created or cancelled between the REFRESH
           -- and this statement (they are seconds apart in production) is then neither a false drop nor a negative
           -- count that hides a real one (code review 11/12)
           missing = (SELECT count(*) FROM public.ct_round_trips r
                       WHERE r.status <> 'cancelled'
                         AND r.id <= (SELECT coalesce(max(id), 0) FROM public.ct_rt_pnl_stored)
                         AND NOT EXISTS (SELECT 1 FROM public.ct_rt_pnl_stored s WHERE s.id = r.id)),
           -- a column added to or changed in ct_v_rt_pnl does not reach the copy: the Worker then reads the live
           -- view (its fallback) until the copy is recreated, and the scorecard says so
           columns_match = (SELECT array_agg(attname || ':' || format_type(atttypid, atttypmod) ORDER BY attnum)
                              FROM pg_attribute WHERE attrelid = 'public.ct_v_rt_pnl'::regclass AND attnum > 0 AND NOT attisdropped)
                         = (SELECT array_agg(attname || ':' || format_type(atttypid, atttypmod) ORDER BY attnum)
                              FROM pg_attribute WHERE attrelid = 'public.ct_rt_pnl_stored'::regclass AND attnum > 0 AND NOT attisdropped)
     WHERE id = 1;
  END $f$;
  REVOKE ALL ON FUNCTION public.ct_rt_pnl_stored_refresh() FROM public, anon, authenticated;

  PERFORM cron.schedule(c_job, c_when, c_cmd);
  PERFORM public.ct_rt_pnl_stored_refresh();   -- fills the meta row now, not 5 minutes from now

  -- proofs
  SELECT count(*) INTO v_view FROM public.ct_v_rt_pnl;
  SELECT count(*) INTO v_copy FROM public.ct_rt_pnl_stored;
  IF v_view <> v_copy THEN
    RAISE EXCEPTION 'pnl_stored proof: the copy has % rows, the view %', v_copy, v_view;
  END IF;
  IF (SELECT count(*) FROM cron.job WHERE jobname = c_job AND schedule = c_when AND command = c_cmd AND active) <> 1 THEN
    RAISE EXCEPTION 'pnl_stored proof: the job % is not there as written', c_job;
  END IF;
  IF has_table_privilege('anon', 'public.ct_rt_pnl_stored', 'SELECT')
     OR has_table_privilege('authenticated', 'public.ct_rt_pnl_stored', 'SELECT') THEN
    RAISE EXCEPTION 'pnl_stored proof: anon or authenticated can read the copy';
  END IF;
  RAISE NOTICE 'pnl_stored OK: % trips copied, job % at "%"', v_copy, c_job, c_when;
END $do$;

-- VERIFY (read-only, every column true):
--   select (select count(*) from ct_rt_pnl_stored) = (select count(*) from ct_v_rt_pnl) as same_count,
--          not exists (select * from ct_v_rt_pnl except select * from ct_rt_pnl_stored) as same_rows,
--          (select refreshed_at > now() - interval '6 minutes' and missing = 0 and columns_match from ct_rt_pnl_stored_meta) as fresh,
--          exists (select 1 from cron.job where jobname = 'pnl-stored-refresh' and active) as job_on;
--   (same_rows can be false for a moment if a trip changed since the last refresh; run the function, then again)
--
-- ROLLBACK (one block; ct_setting keeps its «public.», the same query):
-- DO $r$ BEGIN
--   PERFORM cron.unschedule('pnl-stored-refresh');
--   DROP FUNCTION IF EXISTS public.ct_rt_pnl_stored_refresh();
--   DROP TABLE IF EXISTS public.ct_rt_pnl_stored_meta;
--   DROP MATERIALIZED VIEW IF EXISTS public.ct_rt_pnl_stored;
-- END $r$;
