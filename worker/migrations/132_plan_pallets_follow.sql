-- 132 - THE PALLET ROWS FOLLOW A LOAD THAT JOINS A TRIP, LEAVES IT AGAIN, OR CHANGES TRUCK ON THE ROAD
-- (ValueDriven 15/12/2026, ops T264; found while building 131).
-- A leg never changes (071), so three acts drop a leg and write the same load again on a new one: the join of a board
-- load to its truck's trip (124, plan_rt_update), its undo (plan_board_unjoin), both through plan_h_board_move_side, and
-- "Change on the road" (099, plan_transfer). plan_h_leg_drop withdraws every ledger row of the leg, so a CONFIRMED row
-- became reversed and a fresh pending one took its place, and the pallets the desk had counted on a pending row were
-- lost - with no word in the dry run, the warnings or the answer (measured 15/12 on the local copy of production).
-- 131 asks before such a loss, because there the load really leaves. Here the pallets are the same pallets, so there is
-- nothing to ask: the rows move to the new leg as they are.
--   Join and undo: LOADING and DELIVERY follow. The stops are copies (same place, same window), so nothing else changes.
--   Change on the road: LOADING follows (the truck loaded it, at that stop). The delivery is planned again with the next
--   truck. A load somebody already counted at its delivery (confirmed, pallets that came back, or a sheet) is refused:
--   transfer_delivered, nothing written. Until 132 that count was lost without a word. A whole vehicle that changes is
--   no such case: the screen saves it as plan_seg_change, which touches no leg, so its dry run passes as before.
-- DRAFT. Run in the Supabase SQL editor AFTER 15:00, with an explicit yes, one step at a time:
--   1. 132_plan_pallets_follow_dryrun.sql   this block + its report, then a deliberate error: NOTHING kept
--   2. 132_plan_pallets_follow.sql          (this file)
--   3. 132_plan_pallets_follow_verify.sql   read-only, one row, every column true
-- The Worker of the same PR has the words of transfer_delivered; before it the refusal says "a rule without a text"
-- with the code. Either order is safe. No screen changes. ASCII only. ONE DO block = ONE statement: an error anywhere
-- undoes all of it.
--
-- WHAT IT CHANGES (SELECT 15/12 on production: both texts measured that day)
--   PART 1  plan_h_leg_replace: new, a helper the two functions call (no grant to anyone).
--   PART 2  plan_h_board_move_side (2 hunks, one a comment) and plan_transfer (3 hunks) call it.
--   PART 3  proofs: the texts md5-proven, rights / security / volatility kept, the helper closed, the trigger count
--           unchanged.
--   NOT CHANGED: plan_h_pallet_sync, plan_h_leg_drop, plan_h_leg_add, plan_rt_update, plan_board_unjoin. Move, delete and
--   the board's own acts keep their question (073, 131).
-- RUNTIME: one function made, two replaced. No table, no column, no view, no trigger, no row. lock_timeout 5s.
-- REVERSE: 132_plan_pallets_follow_rollback.sql (the hunks reversed, md5-proven, the helper dropped).
-- EXPECTED: NOTICE "132 OK: ..."; then verify: every column true.

DO $do$
DECLARE
  -- ===== CONSTANTS (132) - the dry run, the rollback and verify read this block, never a copy =====
  -- production 15/12 (SELECT md5(prosrc)): the texts 132 patches. Any other text = stop.
  m_move_live CONSTANT text := 'ed8d4ea2ceab2f084035e9494e3a3896';
  m_move_new CONSTANT text := '102257f67069418a9d9bf6147dafbf70';
  m_transfer_live CONSTANT text := 'ed9931c57b6e18a2a6963a5408df5d07';
  m_transfer_new CONSTANT text := 'cd62b17d3162f9f81828e8b493561ab5';
  m_replace_new CONSTANT text := '30b041f78f7fabc5a67d6cd58ef87682';
  -- plan_h_board_move_side
  s_1a CONSTANT text := $h$  -- leg number (as 072 plan_vs_set_place re-points one) and the same hour; the pallet feeder follows (073 E11)
$h$;
  s_1b CONSTANT text := $h$  -- leg number (as 072 plan_vs_set_place re-points one) and the same hour. 132: its open pallet rows follow it
$h$;
  s_2a CONSTANT text := $h$    perform plan_h_leg_drop(x.id, p_reason, p_actor, p_role);
    v_id := plan_h_leg_add(x.piece_id, p_to, (v_map->>x.pickup_stop_id::text)::bigint,
                           (v_map->>x.drop_stop_id::text)::bigint, p_actor, p_role, x.leg_no);
$h$;
  s_2b CONSTANT text := $h$    v_id := plan_h_leg_replace(x.id, p_to, (v_map->>x.pickup_stop_id::text)::bigint,
                               (v_map->>x.drop_stop_id::text)::bigint, array['LOADING', 'DELIVERY'], p_reason,
                               p_actor, p_role);
$h$;
  -- plan_transfer
  t_1a CONSTANT text := $h$  v_seen bigint[] := '{}'; v_go_to jsonb := '{}'; v_wait boolean := false; v_self boolean := false;
$h$;
  t_1b CONSTANT text := $h$  v_seen bigint[] := '{}'; v_go_to jsonb := '{}'; v_wait boolean := false; v_self boolean := false;
  v_counted bigint;  -- 132: a load somebody already counted at its delivery
$h$;
  t_2a CONSTANT text := $h$      perform plan_h_leg_drop(l.id, 'transfer', p_actor, p_role);
      v_legs := v_legs || plan_h_leg_add(v_pid, v_rt, l.pickup_stop_id, v_stop, p_actor, p_role, null);
$h$;
  t_2b CONSTANT text := $h$      -- 132: what somebody counted at the delivery (a confirmed row, pallets that came back, a sheet) says the load was
      -- delivered: refused below, once "whole vehicle" is known. The rows are locked first. The loading happened and
      -- stays as it is
      perform 1 from pl_movements m where m.piece_leg_id = l.id and m.status <> 'reversed' order by m.id for update;
      if exists (select 1 from pl_movements m where m.piece_leg_id = l.id and m.event_type = 'DELIVERY'
                   and (m.status = 'confirmed' or (m.status = 'pending' and (m.taken <> m.given or m.sheet_url is not null
                                                                             or m.sheet_source is not null)))) then
        v_counted := coalesce(v_counted, v_pid);
      end if;
      v_legs := v_legs || plan_h_leg_replace(l.id, v_rt, l.pickup_stop_id, v_stop, array['LOADING'], 'transfer',
                                             p_actor, p_role);
$h$;
  t_3a CONSTANT text := $h$                       where q.rt_id = v_rt and q.deleted_at is null and q.drop_stop_id <> v_stop and b.planned_to >= v_to);
$h$;
  t_3b CONSTANT text := $h$                       where q.rt_id = v_rt and q.deleted_at is null and q.drop_stop_id <> v_stop and b.planned_to >= v_to);
    -- 132: the save would lose that count, so it is refused and its dry run says it. Only the dry run of a whole vehicle
    -- goes on: the screen saves that one as plan_seg_change (072b), which touches no leg and no pallet row
    if v_counted is not null and not (v_dry and v_whole) then perform plan_h_raise('transfer_delivered', v_counted::text); end if;
$h$;
  -- ===== END CONSTANTS =====
  c_helper CONSTANT text := 'public.plan_h_leg_replace(bigint,bigint,bigint,bigint,text[],text,text,text)';
  v_trg0 int; v_trg1 int; v_g record; v_h record; v_new text; v_lang text; p pg_proc%rowtype;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('search_path', 'public', true);

  -- ===== PART 0: GUARDS (nothing written before them) =====
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.plan_transfer(jsonb,text,text)')) = m_transfer_new THEN
    RAISE EXCEPTION '132: plan_transfer already holds 132 - 132 has run, nothing to do';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc f JOIN pg_namespace n ON n.oid = f.pronamespace
              WHERE n.nspname = 'public' AND f.proname = 'plan_h_leg_replace') THEN
    RAISE EXCEPTION '132: a plan_h_leg_replace exists already - stop, look before running';
  END IF;
  SELECT count(*) INTO v_trg0 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';

  -- ===== PART 1: THE NEW HELPER, born closed (runs only inside the functions that call it) =====
  CREATE FUNCTION public.plan_h_leg_replace(p_leg bigint, p_rt bigint, p_pickup bigint, p_drop bigint, p_keep text[],
                                            p_reason text, p_actor text, p_role text) RETURNS bigint
    LANGUAGE plpgsql SET search_path = public AS $f$
declare a piece_legs%rowtype; b piece_legs%rowtype; l piece_legs%rowtype; m pl_movements%rowtype; m2 pl_movements%rowtype;
begin
  -- 132: the same load on a new leg (another trip, or another unloading stop). A leg never changes (071 leg_locked), so
  -- the old one is soft-deleted and a new one is written with its number, as plan_h_leg_drop + plan_h_leg_add do. The
  -- pallets did not change, so the open ledger rows of p_keep (event types) move to the new leg first, as they are: a
  -- confirmed row stays confirmed, what the desk counted stays counted. Then the one feeder runs on both legs: rows
  -- left on the old leg are withdrawn, the new leg gets the rows it still lacks (073 E11).
  select * into a from piece_legs where id = p_leg and deleted_at is null for no key update;
  if a.id is null then perform plan_h_raise('bad_input', 'leg:' || p_leg); end if;
  perform 1 from pl_movements where piece_leg_id = p_leg and status <> 'reversed' order by id for update;
  update piece_legs set deleted_at = now(), deleted_reason = p_reason, deleted_by = p_actor
   where id = p_leg returning * into b;
  perform plan_h_audit(p_actor, p_role, 'delete', 'piece_legs', p_leg::text, to_jsonb(a), to_jsonb(b));
  insert into piece_legs (piece_id, leg_no, rt_id, pickup_stop_id, drop_stop_id, created_by)
  values (a.piece_id, a.leg_no, p_rt, p_pickup, p_drop, p_actor) returning * into l;
  perform plan_h_audit(p_actor, p_role, 'create', 'piece_legs', l.id::text, null, to_jsonb(l));
  for m in select * from pl_movements
            where piece_leg_id = p_leg and status <> 'reversed' and event_type = any (p_keep) order by id loop
    update pl_movements set piece_leg_id = l.id where id = m.id returning * into m2;
    perform plan_h_audit(p_actor, p_role, 'update', 'pl_movements', m.id::text, to_jsonb(m), to_jsonb(m2));
  end loop;
  perform plan_h_pallet_sync(array[p_leg, l.id], p_actor, p_role);
  return l.id;
end
$f$;
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', c_helper);

  -- ===== PART 2: THE HUNKS, md5-proven, rights and language kept (124's, 128's, 130's and 131's way) =====
  FOR v_g IN SELECT * FROM (VALUES
      ('public.plan_h_board_move_side(bigint,bigint,text,jsonb,text,text,text)', m_move_live, m_move_new,
       ARRAY[s_1a, s_2a], ARRAY[s_1b, s_2b]),
      ('public.plan_transfer(jsonb,text,text)', m_transfer_live, m_transfer_new, ARRAY[t_1a, t_2a, t_3a], ARRAY[t_1b, t_2b, t_3b])) g(sig, m_live, m, a, b) LOOP
    IF to_regprocedure(v_g.sig) IS NULL
       OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_g.sig)) IS DISTINCT FROM v_g.m_live THEN
      RAISE EXCEPTION '132: % is not the text 132 was written for (md5 %) - stop', v_g.sig,
        (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_g.sig));
    END IF;
    SELECT * INTO p FROM pg_proc WHERE oid = to_regprocedure(v_g.sig);
    SELECT lanname INTO v_lang FROM pg_language WHERE oid = p.prolang;
    IF p.proconfig IS DISTINCT FROM ARRAY['search_path=public'] OR v_lang NOT IN ('plpgsql', 'sql') THEN
      RAISE EXCEPTION '132: % is not a plpgsql/sql function with search_path=public - stop', v_g.sig;
    END IF;
    v_new := p.prosrc;
    FOR v_h IN SELECT * FROM unnest(v_g.a, v_g.b) WITH ORDINALITY h(a, b, k) LOOP
      IF (length(v_new) - length(replace(v_new, v_h.a, ''))) <> length(v_h.a) THEN
        RAISE EXCEPTION '132: hunk % is not in % exactly once - stop', v_h.k, v_g.sig;
      END IF;
      v_new := replace(v_new, v_h.a, v_h.b);
    END LOOP;
    IF md5(v_new) <> v_g.m THEN
      RAISE EXCEPTION '132: the generated text of % is not the one measured (md5 %) - stop', v_g.sig, md5(v_new);
    END IF;
    EXECUTE format('CREATE OR REPLACE FUNCTION public.%I(%s) RETURNS %s LANGUAGE %s %s %s SET search_path = public AS %L',
      p.proname, pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), v_lang,
      CASE p.provolatile WHEN 'i' THEN 'IMMUTABLE' WHEN 's' THEN 'STABLE' ELSE 'VOLATILE' END,
      CASE WHEN p.prosecdef THEN 'SECURITY DEFINER' ELSE 'SECURITY INVOKER' END, v_new);
    IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = p.oid) <> v_g.m
       OR (SELECT proacl::text FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.proacl::text
       OR (SELECT prosecdef FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.prosecdef
       OR (SELECT provolatile FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.provolatile THEN
      RAISE EXCEPTION '132 proof: % does not hold its generated text with its old rights', v_g.sig;
    END IF;
  END LOOP;

  -- ===== PART 3: PROOFS =====
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(c_helper)) IS DISTINCT FROM m_replace_new
     OR (SELECT prosecdef FROM pg_proc WHERE oid = to_regprocedure(c_helper))
     OR has_function_privilege('service_role', c_helper, 'EXECUTE')
     OR has_function_privilege('anon', c_helper, 'EXECUTE')
     OR has_function_privilege('authenticated', c_helper, 'EXECUTE') THEN
    RAISE EXCEPTION '132 proof: plan_h_leg_replace is not the text measured, or is not closed';
  END IF;
  SELECT count(*) INTO v_trg1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';
  IF v_trg1 <> v_trg0 THEN RAISE EXCEPTION '132: triggers % -> % (B-54 must not move)', v_trg0, v_trg1; END IF;
  PERFORM pg_notify('pgrst', 'reload schema');
  RAISE NOTICE '132 OK: the pallet rows follow a load that joins, leaves a trip again or changes truck on the road; triggers % (unchanged)', v_trg1;
END $do$;
