-- 131 - THE LOAD BOARD ASKS BEFORE IT REVERSES CONFIRMED PALLETS, AND WRITES WHOLE PALLETS 1 TO 99
-- (ValueDriven 15/12/2026, ops T232, items 1 and 3 of the review of 8/12).
-- 1. A leg that leaves a board load takes its pallet ledger rows with it: plan_h_pallet_sync sets them to reversed, the
--    confirmed ones too. 073 says a confirmed row goes only after the caller listed it (pallets_confirmed) and got the
--    token; plan_move_pieces and plan_delete do that, plan_board_apply (123) did not, so an x on the board reversed a
--    confirmed count without a word. 131 gives the board's act the same two steps, with the same helpers
--    (plan_h_drop_consequences, plan_h_confirm): an act that would reverse a confirmed row is refused (need_token) until
--    it is sent with the token of its dry run. An act that reverses none runs as before: one request, no question.
--    Only the pallets_confirmed lines ask; the other kinds of that list stay as they were on the board.
-- 2. The screen takes whole pallets from 1 to 99 (wn5_loads.js, whole()); the base took 0.1 to 999. 131 gives what an act
--    WRITES the screen's rule ("set" lines, a line without an order; "do not exist" whole, up to what waits). "expect" keeps the old one:
--    it says what the user saw, so a load that ever held a fraction could still be corrected from the board.
-- DRAFT. Run in the Supabase SQL editor AFTER 15:00, with an explicit yes, one step at a time:
--   1. 131_plan_board_confirm_dryrun.sql   this block + its report, then a deliberate error: NOTHING kept
--   2. 131_plan_board_confirm.sql          (this file)
--   3. 131_plan_board_confirm_verify.sql   read-only, one row, every column true
-- The Worker and the screen of the same PR may go live before or after it: the old sheet shows the refusal's words and
-- puts the act back, and a new sheet on the old base is never asked for a token. ASCII only. ONE DO block = ONE
-- statement: an error anywhere undoes all of it.
--
-- WHAT IT CHANGES (SELECT 15/12 on production: both texts are 127's and 126's, md5 measured that day)
--   PART 1  plan_board_apply (6 hunks): the keys dry_run and confirm_token; a dry run needs no request_id and makes no
--           point for a line without an order; whole pallets; the legs that leave are read first (step 5), their confirmed
--           rows listed and the token asked, then exactly those legs are dropped.
--           plan_h_board_free (1 hunk): whole pallets 1 to 99.
--   PART 2  proofs: both texts md5-proven, rights / security / volatility kept, the trigger count unchanged.
--   NOT CHANGED: plan_h_pallet_sync, plan_h_drop_consequences, plan_h_confirm, plan_h_board_move_side, order entry.
-- RUNTIME: two functions replaced. No table, no column, no view, no trigger, no row. lock_timeout 5s.
-- REVERSE: 131_plan_board_confirm_rollback.sql (the hunks reversed, md5-proven).
-- EXPECTED: NOTICE "131 OK: ..."; then verify: every column true.

DO $do$
DECLARE
  -- ===== CONSTANTS (131) - the dry run, the rollback and verify read this block, never a copy =====
  -- production 15/12 (SELECT md5(prosrc)): the texts 131 patches. Any other text = stop.
  m_apply_live CONSTANT text := 'c16d116af58f98991c4e555f9d030655';
  m_apply_new CONSTANT text := '69ded9008ac2628b9515deb149eb5f7b';
  m_free_live CONSTANT text := 'bd1c0a12d72b69c08673464a612d270c';
  m_free_new CONSTANT text := 'c89735f4df7c7bdb1dcc85d091343a66';
  -- plan_board_apply
  a_1a CONSTANT text := $h$  v_fday date;  -- 126: the day of the one load a line without an order sits on
begin
  perform plan_h_ctx(p_actor, p_role);
  perform plan_h_keys(p, array['request_id', 'expect', 'set'], 'p');
  -- decision 44: a lost answer sent again returns the first answer and writes nothing
  v_ans := plan_h_replay(p, 'plan_board_apply', p_actor);
  if v_ans is not null then return v_ans; end if;
$h$;
  a_1b CONSTANT text := $h$  v_fday date;  -- 126: the day of the one load a line without an order sits on
  v_dry boolean; v_drop bigint[] := '{}'; v_cons jsonb := '[]';  -- 131: the legs that leave and what asks for a yes
begin
  perform plan_h_ctx(p_actor, p_role);
  perform plan_h_keys(p, array['request_id', 'expect', 'set', 'dry_run', 'confirm_token'], 'p');
  if p ? 'dry_run' and jsonb_typeof(p->'dry_run') <> 'boolean' then perform plan_h_raise('bad_input', 'dry_run'); end if;
  if p ? 'confirm_token' and jsonb_typeof(p->'confirm_token') not in ('string', 'null') then
    perform plan_h_raise('bad_input', 'confirm_token');
  end if;
  v_dry := coalesce((p->>'dry_run')::boolean, false);
  -- decision 44: a lost answer sent again returns the first answer and writes nothing. 131: a dry run writes nothing,
  -- so it has no request_id and nothing to replay
  if not v_dry then
    v_ans := plan_h_replay(p, 'plan_board_apply', p_actor);
    if v_ans is not null then return v_ans; end if;
  end if;
$h$;
  a_2a CONSTANT text := $h$      v_l := v_l || jsonb_build_array(jsonb_build_object('key', v_key, 'gone', true, 'ship', v_ship,
$h$;
  a_2b CONSTANT text := $h$      -- 131: whole pallets in what is written; "expect" says what was seen and keeps the old rule
      if (v_set #>> '{}')::numeric <> trunc((v_set #>> '{}')::numeric) then perform plan_h_raise('bad_input', v_key); end if;
      v_l := v_l || jsonb_build_array(jsonb_build_object('key', v_key, 'gone', true, 'ship', v_ship,
$h$;
  a_3a CONSTANT text := $h$          v_fs := plan_h_board_free((v_line->>'location_id')::bigint, (v_line->>'pallets')::numeric, v_m[2],
$h$;
  a_3b CONSTANT text := $h$          -- 131: a dry run makes no point. A line born in this act has no leg yet, so it cannot change the list
          continue when v_dry;
          v_fs := plan_h_board_free((v_line->>'location_id')::bigint, (v_line->>'pallets')::numeric, v_m[2],
$h$;
  a_4a CONSTANT text := $h$    if v_rt is null and (jsonb_typeof(v_set) = 'null' or jsonb_array_length(v_set->'lines') = 0) then
      perform plan_h_raise('bad_input', v_key || ':new without lines');
    end if;
$h$;
  a_4b CONSTANT text := $h$    if v_rt is null and (jsonb_typeof(v_set) = 'null' or (jsonb_array_length(v_set->'lines') = 0 and not v_dry)) then
      perform plan_h_raise('bad_input', v_key || ':new without lines');
    end if;
    -- 131: what is written is whole pallets, 1 to 99, the screen's rule (wn5_loads.js, whole())
    if jsonb_typeof(v_set) = 'object'
       and exists (select 1 from jsonb_array_elements(v_set->'lines') x
                    where (x.value->>'pallets')::numeric not between 1 and 99
                       or (x.value->>'pallets')::numeric <> trunc((x.value->>'pallets')::numeric)) then
      perform plan_h_raise('bad_input', v_key || ':pallets');
    end if;
$h$;
  a_5a CONSTANT text := $h$  -- 5. what leaves a load: its legs go, smallest piece first, until the line is at its count or below (what is
  -- below is taken back in 8, split from what now waits)
$h$;
  a_5b CONSTANT text := $h$  -- 5. what leaves a load: its legs go, smallest piece first, until the line is at its count or below (what is
  -- below is taken back in 8, split from what now waits). 131: they are read first and dropped after the question, so
  -- the list the user saw and the legs that go are one set
$h$;
  a_6a CONSTANT text := $h$        perform plan_h_leg_drop(v_y.id, 'board', p_actor, p_role);
        v_stops := v_stops || v_y.pickup_stop_id || v_y.drop_stop_id;
        v_n := v_n - v_y.pallets;
      end loop;
    end loop;
  end loop;
$h$;
  a_6b CONSTANT text := $h$        v_drop := v_drop || v_y.id;
        v_stops := v_stops || v_y.pickup_stop_id || v_y.drop_stop_id;
        v_n := v_n - v_y.pallets;
      end loop;
    end loop;
  end loop;
  -- 131 (073, D-8): a confirmed pallet row goes only after the user saw it listed and said yes, as in plan_move_pieces
  -- and plan_delete. The rows are locked first: one confirmed at this moment is either in the list or waits for this act
  if cardinality(v_drop) > 0 then
    perform 1 from pl_movements where piece_leg_id = any (v_drop) and status <> 'reversed' order by id for update;
    select coalesce(jsonb_agg(c.value order by c.value::text), '[]'::jsonb) into v_cons
      from jsonb_array_elements(plan_h_drop_consequences(v_drop, null)) c where c.value->>'kind' = 'pallets_confirmed';
  end if;
  -- the token holds the whole act, not only its list: a yes to one act is never a yes to another
  v_ans := plan_h_confirm('plan_board_apply', md5((p->'set')::text), v_cons, p, p_role);
  if v_ans is not null then return v_ans; end if;
  for v_i in 1 .. cardinality(v_drop) loop
    perform plan_h_leg_drop(v_drop[v_i], 'board', p_actor, p_role);
  end loop;
$h$;
  -- plan_h_board_free
  f_1a CONSTANT text := $h$  if p_pallets is null or p_pallets <= 0 or p_pallets > 999 or p_pallets <> round(p_pallets, 1) then
$h$;
  f_1b CONSTANT text := $h$  -- 131: whole pallets, 1 to 99, the screen's rule
  if p_pallets is null or p_pallets not between 1 and 99 or p_pallets <> trunc(p_pallets) then
$h$;
  -- ===== END CONSTANTS =====
  v_trg0 int; v_trg1 int; v_bad int; v_g record; v_h record; v_new text; v_lang text; p pg_proc%rowtype;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('search_path', 'public', true);

  -- ===== PART 0: GUARDS (nothing written before them) =====
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.plan_board_apply(jsonb,text,text)')) = m_apply_new THEN
    RAISE EXCEPTION '131: plan_board_apply already holds 131 - 131 has run, nothing to do';
  END IF;
  -- no live count the new rule would refuse: a board line the screen shows must stay one the act can send
  SELECT count(*) INTO v_bad FROM (
    SELECT pallets FROM shipments WHERE deleted_at IS NULL
    UNION ALL SELECT pallets FROM shipment_pieces WHERE deleted_at IS NULL) x
   WHERE x.pallets <> trunc(x.pallets) OR x.pallets NOT BETWEEN 1 AND 99;
  IF v_bad > 0 THEN
    RAISE EXCEPTION '131: % live points or pieces are not whole pallets from 1 to 99 - look at them first, stop', v_bad;
  END IF;
  SELECT count(*) INTO v_trg0 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';

  -- ===== PART 1: THE HUNKS, md5-proven, rights and language kept (124's, 128's and 130's way) =====
  FOR v_g IN SELECT * FROM (VALUES
      ('public.plan_board_apply(jsonb,text,text)', m_apply_live, m_apply_new,
       ARRAY[a_1a, a_2a, a_3a, a_4a, a_5a, a_6a], ARRAY[a_1b, a_2b, a_3b, a_4b, a_5b, a_6b]),
      ('public.plan_h_board_free(bigint,numeric,text,date,text,text)', m_free_live, m_free_new, ARRAY[f_1a], ARRAY[f_1b])) g(sig, m_live, m, a, b) LOOP
    IF to_regprocedure(v_g.sig) IS NULL
       OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_g.sig)) IS DISTINCT FROM v_g.m_live THEN
      RAISE EXCEPTION '131: % is not the text 131 was written for (md5 %) - stop', v_g.sig,
        (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_g.sig));
    END IF;
    SELECT * INTO p FROM pg_proc WHERE oid = to_regprocedure(v_g.sig);
    SELECT lanname INTO v_lang FROM pg_language WHERE oid = p.prolang;
    IF p.proconfig IS DISTINCT FROM ARRAY['search_path=public'] OR v_lang NOT IN ('plpgsql', 'sql') THEN
      RAISE EXCEPTION '131: % is not a plpgsql/sql function with search_path=public - stop', v_g.sig;
    END IF;
    v_new := p.prosrc;
    FOR v_h IN SELECT * FROM unnest(v_g.a, v_g.b) WITH ORDINALITY h(a, b, k) LOOP
      IF (length(v_new) - length(replace(v_new, v_h.a, ''))) <> length(v_h.a) THEN
        RAISE EXCEPTION '131: hunk % is not in % exactly once - stop', v_h.k, v_g.sig;
      END IF;
      v_new := replace(v_new, v_h.a, v_h.b);
    END LOOP;
    IF md5(v_new) <> v_g.m THEN
      RAISE EXCEPTION '131: the generated text of % is not the one measured (md5 %) - stop', v_g.sig, md5(v_new);
    END IF;
    EXECUTE format('CREATE OR REPLACE FUNCTION public.%I(%s) RETURNS %s LANGUAGE %s %s %s SET search_path = public AS %L',
      p.proname, pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), v_lang,
      CASE p.provolatile WHEN 'i' THEN 'IMMUTABLE' WHEN 's' THEN 'STABLE' ELSE 'VOLATILE' END,
      CASE WHEN p.prosecdef THEN 'SECURITY DEFINER' ELSE 'SECURITY INVOKER' END, v_new);
    IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = p.oid) <> v_g.m
       OR (SELECT proacl::text FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.proacl::text
       OR (SELECT prosecdef FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.prosecdef
       OR (SELECT provolatile FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.provolatile THEN
      RAISE EXCEPTION '131 proof: % does not hold its generated text with its old rights', v_g.sig;
    END IF;
  END LOOP;

  -- ===== PART 2: PROOFS =====
  SELECT count(*) INTO v_trg1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';
  IF v_trg1 <> v_trg0 THEN RAISE EXCEPTION '131: triggers % -> % (B-54 must not move)', v_trg0, v_trg1; END IF;
  PERFORM pg_notify('pgrst', 'reload schema');
  RAISE NOTICE '131 OK: plan_board_apply asks before it reverses confirmed pallets, whole pallets 1 to 99; triggers % (unchanged)', v_trg1;
END $do$;
