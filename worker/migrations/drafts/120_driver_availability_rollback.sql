-- 120 ROLLBACK - removes driver_availability and its trigger function; B-54 back by one. ASCII, ONE DO block.
-- It REFUSES while any row exists: a row is a dispatcher's recorded availability; the owner decides first.
-- Before it: roll back the Worker that maps tblDriverAvail (otherwise the facade answers 500 on that table).
-- EXPECTED: NOTICE '120 ROLLBACK OK: ...' and the row result = 'before 120'.
DO $do$
DECLARE v_trg0 int; v_trg1 int; v_k bigint;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  IF to_regclass('public.driver_availability') IS NULL THEN RAISE EXCEPTION '120 rollback: 120 is not in place - nothing to do'; END IF;
  IF (SELECT count(*) FROM public.driver_availability) > 0 THEN
    RAISE EXCEPTION '120 rollback: % row(s) exist - refused (the owner decides first)', (SELECT count(*) FROM public.driver_availability);
  END IF;
  SELECT count(*) INTO v_trg0 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace ns ON ns.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND ns.nspname = 'public';
  DROP TABLE public.driver_availability;     -- its trigger, indexes and policy go with it
  DROP FUNCTION public.davail_h_touch();
  SELECT count(*) INTO v_trg1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace ns ON ns.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND ns.nspname = 'public';
  IF v_trg1 <> v_trg0 - 1 THEN RAISE EXCEPTION '120 rollback: trigger count % -> % (expected -1)', v_trg0, v_trg1; END IF;
  UPDATE monitoring.checks SET red_value = v_trg1 WHERE id = 'B-54' AND red_value::int = v_trg0;
  GET DIAGNOSTICS v_k = ROW_COUNT;
  IF v_k <> 1 THEN RAISE EXCEPTION '120 rollback: B-54 not updated (% rows)', v_k; END IF;
  PERFORM pg_notify('pgrst', 'reload schema');
  RAISE NOTICE '120 ROLLBACK OK: triggers % -> %, B-54 = %', v_trg0, v_trg1, v_trg1;
END $do$;

SELECT CASE WHEN to_regclass('public.driver_availability') IS NULL AND to_regprocedure('public.davail_h_touch()') IS NULL
            THEN 'before 120' ELSE '120 STILL IN PLACE' END AS result,
       (SELECT red_value FROM monitoring.checks WHERE id = 'B-54') AS b54_red_value;
