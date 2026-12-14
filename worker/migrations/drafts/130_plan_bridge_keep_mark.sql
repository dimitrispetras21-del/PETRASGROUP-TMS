-- 130 - A "DO NOT EXIST" MARK SURVIVES A MOVE OF THE VEROIA DAY (ValueDriven 14/12/2026, ops T232, bug found 8/12).
-- The national desk marks part of a point "do not exist" on the load board (123 plan_board_apply: the point is split and
-- one piece carries not_there_at). When the international desk then moves the VS day (the Greek stop's datetime, or the
-- order's cross_dock_date), plan_h_bridge_unplan (082) undoes the split of every point that rides no trip: the children
-- go, the root takes the stop's pallets back, unmarked. The mark is lost and the notice says the pallets came back to
-- PROS ANATHESI. Measured 8/12 on the local copy of production: order 909 (VS 2168), 5 of 31 marked, day moved, 31
-- unmarked. 130 leaves such a point as it is: same pieces, pallets and mark, and no vs_day_moved notice for it.
-- Points with no mark are unsplit as before; points that ride a trip keep 082's rule. A pallet change in the same save
-- is recut first (125, E6: the marked pallets are cut first), so the pieces still sum to the stop's pallets.
-- DRAFT. The owner runs it in the Supabase SQL editor AFTER 15:00, with an explicit yes, one step at a time:
--   1. 130_plan_bridge_keep_mark_dryrun.sql   this block + its report, then a deliberate error: NOTHING kept
--   2. 130_plan_bridge_keep_mark.sql          (this file)
--   3. 130_plan_bridge_keep_mark_verify.sql   read-only, one row, every column true
-- No Worker and no screen change. ASCII only. ONE DO block = ONE statement: an error anywhere undoes all of it.
--
-- WHAT IT CHANGES (SELECT 14/12: plan_h_bridge_unplan is 082's text, md5 measured that day, equal on the local copy)
--   PART 1  plan_h_bridge_unplan (1 hunk): after the riding / free split, the free points that hold a live marked piece
--           are dropped from the set whose split is undone and whose root is resized.
--   PART 2  proofs: the text md5-proven, rights / security / volatility kept, the trigger count unchanged.
--   NOT CHANGED: plan_bridge_on_stop, plan_bridge_on_order, plan_h_bridge_recut, the notices' wording.
-- RUNTIME: one function replaced. No table, no column, no view, no trigger, no row. lock_timeout 5s.
-- REVERSE: 130_plan_bridge_keep_mark_rollback.sql (the hunk reversed, md5-proven): a day move undoes a marked split
-- again, as before 130.
-- EXPECTED: NOTICE "130 OK: ..."; then verify: every column true.

DO $do$
DECLARE
  -- ===== CONSTANTS (130) - the dry run, the rollback and verify read this block, never a copy =====
  -- production 14/12 (SELECT md5(prosrc)): the text 130 patches (082's, unchanged since). Any other text = stop.
  m_unplan_live CONSTANT text := 'b4450bcd533afcb24348e8f46e914276';
  m_unplan_new CONSTANT text := '1fe33a4e0eea0569e438276c4c10e503';
  -- plan_h_bridge_unplan
  u_1a CONSTANT text := $h$  v_sh := v_free;
$h$;
  u_1b CONSTANT text := $h$  v_sh := v_free;
  -- 130 (ValueDriven 14/12/2026, ops T232): a point the national desk marked "do not exist" on part or all of it (a live
  -- piece with not_there_at) keeps its pieces as they are: same ids, pallets and mark. Undoing its split gave the root
  -- every pallet back unmarked, so the mark was lost and the pallets showed as waiting again. The recut that runs before
  -- this call on a pallet change has already made the pieces sum to the stop's pallets (it cuts the marked ones first).
  select coalesce(array_agg(q order by q), '{}') into v_sh from unnest(v_free) q
   where not exists (select 1 from shipment_pieces sp where sp.shipment_id = q and sp.deleted_at is null
                       and sp.not_there_at is not null);
$h$;
  -- ===== END CONSTANTS =====
  v_trg0 int; v_trg1 int; v_g record; v_h record; v_new text; v_lang text; p pg_proc%rowtype;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('search_path', 'public', true);

  -- ===== PART 0: GUARDS (nothing written before them) =====
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.plan_h_bridge_unplan(bigint,bigint,text,text,text)')) = m_unplan_new THEN
    RAISE EXCEPTION '130: plan_h_bridge_unplan already holds 130 - 130 has run, nothing to do';
  END IF;
  SELECT count(*) INTO v_trg0 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';

  -- ===== PART 1: THE HUNK, md5-proven, rights and language kept (124's and 128's way) =====
  FOR v_g IN SELECT * FROM (VALUES
      ('public.plan_h_bridge_unplan(bigint,bigint,text,text,text)', m_unplan_live, m_unplan_new, ARRAY[u_1a], ARRAY[u_1b])) g(sig, m_live, m, a, b) LOOP
    IF to_regprocedure(v_g.sig) IS NULL
       OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_g.sig)) IS DISTINCT FROM v_g.m_live THEN
      RAISE EXCEPTION '130: % is not the text 130 was written for (md5 %) - stop', v_g.sig,
        (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_g.sig));
    END IF;
    SELECT * INTO p FROM pg_proc WHERE oid = to_regprocedure(v_g.sig);
    SELECT lanname INTO v_lang FROM pg_language WHERE oid = p.prolang;
    IF p.proconfig IS DISTINCT FROM ARRAY['search_path=public'] OR v_lang NOT IN ('plpgsql', 'sql') THEN
      RAISE EXCEPTION '130: % is not a plpgsql/sql function with search_path=public - stop', v_g.sig;
    END IF;
    v_new := p.prosrc;
    FOR v_h IN SELECT * FROM unnest(v_g.a, v_g.b) WITH ORDINALITY h(a, b, k) LOOP
      IF (length(v_new) - length(replace(v_new, v_h.a, ''))) <> length(v_h.a) THEN
        RAISE EXCEPTION '130: hunk % is not in % exactly once - stop', v_h.k, v_g.sig;
      END IF;
      v_new := replace(v_new, v_h.a, v_h.b);
    END LOOP;
    IF md5(v_new) <> v_g.m THEN
      RAISE EXCEPTION '130: the generated text of % is not the one measured (md5 %) - stop', v_g.sig, md5(v_new);
    END IF;
    EXECUTE format('CREATE OR REPLACE FUNCTION public.%I(%s) RETURNS %s LANGUAGE %s %s %s SET search_path = public AS %L',
      p.proname, pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), v_lang,
      CASE p.provolatile WHEN 'i' THEN 'IMMUTABLE' WHEN 's' THEN 'STABLE' ELSE 'VOLATILE' END,
      CASE WHEN p.prosecdef THEN 'SECURITY DEFINER' ELSE 'SECURITY INVOKER' END, v_new);
    IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = p.oid) <> v_g.m
       OR (SELECT proacl::text FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.proacl::text
       OR (SELECT prosecdef FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.prosecdef
       OR (SELECT provolatile FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.provolatile THEN
      RAISE EXCEPTION '130 proof: % does not hold its generated text with its old rights', v_g.sig;
    END IF;
  END LOOP;

  -- ===== PART 2: PROOFS =====
  SELECT count(*) INTO v_trg1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';
  IF v_trg1 <> v_trg0 THEN RAISE EXCEPTION '130: triggers % -> % (B-54 must not move)', v_trg0, v_trg1; END IF;
  PERFORM pg_notify('pgrst', 'reload schema');
  RAISE NOTICE '130 OK: plan_h_bridge_unplan keeps a marked point as it is on a day move; triggers % (unchanged)', v_trg1;
END $do$;
