-- 128 - THE WEEKLY DOES NOT SHOW TWICE WHAT WAS SENT TO THE LOAD BOARD: "board_sent" ON THE VEROIA PIECES (owner 8/12/2026).
-- Owner 8/12: "when you send the load to the board, it must leave the weekly". Since 124 plan_board says "board_sent" on
-- every piece of "waiting" (the point's shipments.board_at, 121). The pieces that stand at Veroia ("hub": the KATHODOS
-- points of a VS import, the parts of a split) never had it, so the Weekly cannot tell which of them the dispatcher
-- already sent to the board. 128 adds the same key, with the same definition, to every piece of "hub". Nothing else.
-- The Weekly (core/wn5-logic.js model) hides a piece with board_sent = true from PROS ANATHESI, ENOMENA and the old
-- requests, and says how many it hid. A screen older than 128 never reads the key; a screen newer than the base finds
-- no key on "hub" and shows the piece as before (absent = not sent), so the order of merge and 128 does not matter.
-- DRAFT. The owner runs it in the Supabase SQL editor AFTER 15:00, with an explicit yes, one step at a time:
--   1. 128_plan_board_hub_sent_dryrun.sql   this block + its report, then a deliberate error: NOTHING kept
--   2. 128_plan_board_hub_sent.sql          (this file)
--   3. 128_plan_board_hub_sent_verify.sql   read-only, one row, every column true
-- No Worker change: GET /plan/board passes the answer as it is.
-- ASCII only. ONE DO block = ONE statement: an error anywhere undoes all of it.
--
-- WHAT IT CHANGES (SELECT 8/12: 127 has run; plan_board is 126's text, md5 measured that day, equal on the PGlite copy)
--   PART 1  plan_board (1 hunk): "board_sent" on each piece of "hub" =
--           (select sh.board_at is not null from shipments sh where sh.id = hb.shipment_id), as on "waiting".
--   PART 2  proofs: the text md5-proven, rights / security / volatility kept, the trigger count unchanged.
--   NOT CHANGED: "waiting_weeks" (the week tabs' badges) still counts the pieces sent to the board. Open with the owner.
-- RUNTIME: one function replaced. No table, no column, no view, no trigger, no row. lock_timeout 5s.
-- REVERSE: 128_plan_board_hub_sent_rollback.sql (the hunk reversed, md5-proven). The Weekly then shows the Veroia
-- pieces sent to the board again, as before 128; nothing else changes.
-- EXPECTED: NOTICE "128 OK: ..."; then verify: every column true.

DO $do$
DECLARE
  -- ===== CONSTANTS (128) - the dry run, the rollback and verify read this block, never a copy =====
  -- production 8/12 (SELECT md5(prosrc)): the text 128 patches. Any other text = stop.
  m_board_live CONSTANT text := '134d98c324e05aa84fb582e5fed6ade0';
  m_board_new CONSTANT text := '21e33b212a37736b53c4bfb104847639';
  -- plan_board
  b_1a CONSTANT text := $h$                                                            where sp.id = hb.piece_id))
                       order by hb.nat_due_day, hb.piece_id)
$h$;
  b_1b CONSTANT text := $h$                                                            where sp.id = hb.piece_id),
                                             -- 128 (owner 8/12): the point was sent to the load board (121 board_at),
                                             -- the rule waiting[] has had since 124: the Weekly shows it once, there
                                             'board_sent', (select sh.board_at is not null from shipments sh
                                                             where sh.id = hb.shipment_id))
                       order by hb.nat_due_day, hb.piece_id)
$h$;
  -- ===== END CONSTANTS =====
  v_trg0 int; v_trg1 int; v_g record; v_h record; v_new text; v_lang text; p pg_proc%rowtype;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('search_path', 'public', true);

  -- ===== PART 0: GUARDS (nothing written before them) =====
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.plan_board(date,text)')) = m_board_new THEN
    RAISE EXCEPTION '128: plan_board already holds 128 - 128 has run, nothing to do';
  END IF;
  SELECT count(*) INTO v_trg0 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';

  -- ===== PART 1: THE HUNK, md5-proven, rights and language kept (124's way) =====
  FOR v_g IN SELECT * FROM (VALUES
      ('public.plan_board(date,text)', m_board_live, m_board_new, ARRAY[b_1a], ARRAY[b_1b])) g(sig, m_live, m, a, b) LOOP
    IF to_regprocedure(v_g.sig) IS NULL
       OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_g.sig)) IS DISTINCT FROM v_g.m_live THEN
      RAISE EXCEPTION '128: % is not the text 128 was written for (md5 %) - stop', v_g.sig,
        (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_g.sig));
    END IF;
    SELECT * INTO p FROM pg_proc WHERE oid = to_regprocedure(v_g.sig);
    SELECT lanname INTO v_lang FROM pg_language WHERE oid = p.prolang;
    IF p.proconfig IS DISTINCT FROM ARRAY['search_path=public'] OR v_lang NOT IN ('plpgsql', 'sql') THEN
      RAISE EXCEPTION '128: % is not a plpgsql/sql function with search_path=public - stop', v_g.sig;
    END IF;
    v_new := p.prosrc;
    FOR v_h IN SELECT * FROM unnest(v_g.a, v_g.b) WITH ORDINALITY h(a, b, k) LOOP
      IF (length(v_new) - length(replace(v_new, v_h.a, ''))) <> length(v_h.a) THEN
        RAISE EXCEPTION '128: hunk % is not in % exactly once - stop', v_h.k, v_g.sig;
      END IF;
      v_new := replace(v_new, v_h.a, v_h.b);
    END LOOP;
    IF md5(v_new) <> v_g.m THEN
      RAISE EXCEPTION '128: the generated text of % is not the one measured (md5 %) - stop', v_g.sig, md5(v_new);
    END IF;
    EXECUTE format('CREATE OR REPLACE FUNCTION public.%I(%s) RETURNS %s LANGUAGE %s %s %s SET search_path = public AS %L',
      p.proname, pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), v_lang,
      CASE p.provolatile WHEN 'i' THEN 'IMMUTABLE' WHEN 's' THEN 'STABLE' ELSE 'VOLATILE' END,
      CASE WHEN p.prosecdef THEN 'SECURITY DEFINER' ELSE 'SECURITY INVOKER' END, v_new);
    IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = p.oid) <> v_g.m
       OR (SELECT proacl::text FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.proacl::text
       OR (SELECT prosecdef FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.prosecdef
       OR (SELECT provolatile FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.provolatile THEN
      RAISE EXCEPTION '128 proof: % does not hold its generated text with its old rights', v_g.sig;
    END IF;
  END LOOP;

  -- ===== PART 2: PROOFS =====
  SELECT count(*) INTO v_trg1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';
  IF v_trg1 <> v_trg0 THEN RAISE EXCEPTION '128: triggers % -> % (B-54 must not move)', v_trg0, v_trg1; END IF;
  PERFORM pg_notify('pgrst', 'reload schema');
  RAISE NOTICE '128 OK: plan_board says board_sent on the Veroia pieces; triggers % (unchanged)', v_trg1;
END $do$;
