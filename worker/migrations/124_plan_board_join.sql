-- 124 - NATIONAL LOAD BOARD, WAVE 2c: A BOARD LOAD JOINS ITS TRUCK'S TRIP WHEN THE WEEKLY GIVES THE TRUCK (owner 5/12/2026 E2).
-- docs/national-v5/load-board-2026-11-29/BUILD-PROPOSAL.md section 5 (rule 6b) and section 8 (wave 2), weekly-notes.md
-- section 1, docs/DECISION_LOG.md 5/12 (E2: "order -> leg -> RT"; "automatically, and it says so").
-- A load of the board is a side of a trip born without a truck (083 "later"). When the Weekly gives it an own truck
-- (PATCH /plan/rt/:id -> plan_rt_update) and that truck already has a trip of the same cycle Veroia -> Veroia (the
-- other side, ending or starting on the load's day, and no stop on the load's side yet), the load's side MOVES into that
-- trip in the same transaction as the assignment: one trip, one payroll line. The answer says it ("joined"); the Weekly
-- words it through PlainRef and offers the undo, POST /plan/loads/unjoin -> plan_board_unjoin: the side goes back to a
-- trip of its own with the same vehicle (the pre-124 outcome, the overlap accepted with 086's trace).
-- DRAFT. The owner runs it in the Supabase SQL editor AFTER 15:00, AFTER 123, with an explicit yes, one step at a time:
--   1. 124_plan_board_join_dryrun.sql   this block + its report, then a deliberate error: NOTHING kept
--   2. 124_plan_board_join.sql          (this file)
--   3. 124_plan_board_join_verify.sql   read-only, one row, every column true
-- The Worker route (POST /plan/loads/unjoin) names migration 124: before it runs it answers 503 schema_behind, in words.
-- PATCH /plan/rt/:id forwards the body as it is; the key "join" is sent only by plan_board_unjoin itself (inside the
-- base), never by the screen, so no front end waits for 124 to be safe.
-- ASCII only. ONE DO block = ONE statement: an error anywhere undoes all of it.
--
-- WHAT IT CHANGES (SELECT 5/12 ~15:30: 123 has run; every md5 below measured that day, equal on the PGlite copy)
--   PART 1  plan_rt_update (5 hunks): the key "join" (boolean, default true; false = never join, the undo's own call);
--           the join, FIRST inside the inner block (so a dry run shows it and keeps nothing); the answer and the dry
--           run's preview carry "joined" {rt_id, side, from_rt_id}. Conditions, all of them: the trip is a board load
--           (plan_board_loads) of ONE side, without any vehicle; the call gives an OWNED truck and moves no stop
--           (no "stops", no "shift") and removes no handover; the load has no local loading, no money (payroll
--           amounts, cost lines); exactly ONE other live v5 trip of that truck, with one vehicle segment, the same
--           driver / trailer when the call names one, no stop on the load's side, and its other side touching the
--           load's day (ANODOS load: the trip's last KATHODOS day; KATHODOS load: its first ANODOS day). Two or more:
--           no join, the warning board_join_many. The one trip is locked and the same query runs again (a save of
--           the same moment); a payroll line of it with an amount: no join, the warning board_join_paid. A join the
--           screen would announce that does not happen for any other reason (changed while waiting, a local loading /
--           payroll amount / cost line on the load): the warning board_join_skipped. Otherwise: as before.
--   PART 2  plan_h_put (3 hunks): rule 6b - a piece put on a board load by ANY path marks the points of its order as
--           sent to the board (121 board_at); a struck piece ("these do not exist") put on any trip is no longer
--           struck (warning not_there_cleared): a correction is written and said, never refused; a part taken from
--           struck stock rides unstruck and the stock that stays keeps the mark (123's split rule).
--   PART 3  plan_board (7 hunks): the leg's hour note ("hour"), the trip's board sides ("board": [{side, local}]), the
--           waiting piece's "board_sent"; struck pieces are not in "waiting", "hub" nor "waiting_weeks". v_piece_state is
--           NOT changed (its "waiting" is read by ~20 functions and 7 views, and a view column cannot be taken back by
--           a rollback): the Weekly's lists are where "these do not exist" must not show, and they are filtered here.
--   PART 4  two new functions: plan_h_board_move_side (one side's stops copied onto another trip, its legs written
--           again there with the same numbers and hours - a leg never changes (071 leg_locked) and the composite FKs
--           piece_legs -> rt_stops are not deferrable -, the old stops swept, the board row moved) and plan_board_unjoin (the undo).
--   PART 5  proofs: rights (unjoin definer + service_role only; the helper for nobody), the trigger count unchanged.
-- RUNTIME: three functions replaced, two created. No table, no column, no view, no trigger, no row. lock_timeout 5s.
-- REVERSE: 124_plan_board_join_rollback.sql (the hunks reversed, md5-proven; joined trips stay joined - their rows are
-- ordinary v5 rows the old texts read as they are).
-- EXPECTED: NOTICE "124 OK: ..."; then verify: every column true.

DO $do$
DECLARE
  -- ===== CONSTANTS (124) - the dry run, the rollback and verify read this block, never a copy =====
  -- production 5/12 (SELECT md5(prosrc)): the texts 124 patches or calls. Any other text = stop.
  m_update_live CONSTANT text := '23d63e24988a1a114557b4ac4353b69d';
  m_update_new CONSTANT text := '0cb5ea0990d6f0d3ff36e2caf388521d';
  m_put_live CONSTANT text := '3b86b9a173e94a7cd45bb4fb53d9b387';
  m_put_new CONSTANT text := '939ee2698985f4d6d9b4ee70290a6a5d';
  m_board_live CONSTANT text := 'ae355c60a2312ed0aa2b850a490de1c0';
  m_board_new CONSTANT text := '72e985f6e09c6b010865f538168a0731';
  m_create_live CONSTANT text := 'b61a475bbd24af75597165a0606a9354';
  m_cancel_live CONSTANT text := '2f3cdfe09caa8c548e5a30e0f06c84fa';
  m_reseq_live CONSTANT text := '078bd49b9a248fd5e0ae3473e0217250';
  m_sweep_live CONSTANT text := 'e95fbdd0ad5f082f8895165c726b67ef';
  m_finish_live CONSTANT text := '59d88ec85661d3ef2ac957aecd0e0fcd';
  m_apply_live CONSTANT text := '02a08263138d3246b5c8bee3504de355';
  -- plan_rt_update
  u_1a CONSTANT text := $h$  perform plan_h_keys(p, array['rt_id', 'set', 'stops', 'shift', 'dry_run', 'confirm_token', 'accept_busy', 'expect_change'], 'p');
$h$;
  u_1b CONSTANT text := $h$  perform plan_h_keys(p, array['rt_id', 'set', 'stops', 'shift', 'dry_run', 'confirm_token', 'accept_busy', 'expect_change', 'join'], 'p');
  -- 124 (owner 5/12, E2): join = false keeps a board load on a trip of its own (the undo's call); default true
  if p ? 'join' and jsonb_typeof(p->'join') <> 'boolean' then perform plan_h_raise('bad_input', 'join'); end if;
$h$;
  u_2a CONSTANT text := $h$  v_keep bigint;  -- 072b: the ONE segment such a removal leaves, where a vehicle change of the same call lands
$h$;
  u_2b CONSTANT text := $h$  v_keep bigint;  -- 072b: the ONE segment such a removal leaves, where a vehicle change of the same call lands
  v_join jsonb; v_jts bigint[]; v_js text; v_js2 text; v_jd date; v_j0 bigint; v_jload boolean;  -- 124: a board load joined to its truck's trip
$h$;
  u_3a CONSTANT text := $h$  begin
    -- 095: the Athens day of every stop of this cycle that holds a live local loading, before steps 1-2 move it
$h$;
  u_3b CONSTANT text := $h$  begin
    -- 124 (owner 5/12, E2 "order -> leg -> RT"): a load of the board given an own truck joins that truck's trip of the
    -- same cycle (Veroia -> Veroia), here, before every step, inside the block a dry run undoes. Every condition must
    -- hold; otherwise the call is what it was. The rest of this call then works on the joined trip (v_rt, r).
    if coalesce((p->>'join')::boolean, true) and not (p ? 'stops') and not (p ? 'shift')
       and r.trip_type = 'OWNED' and r.truck_id is null and r.trailer_id is null and r.driver_id is null
       and r.partner_id is null and v_type = 'OWNED' and v_truck is not null and v_partner is null
       and jsonb_array_length(coalesce(v_cut, '[]'::jsonb)) = 0
       and exists (select 1 from plan_board_loads bl where bl.rt_id = v_rt) then
      select min(s.side), max(s.side),
             case min(s.side) when 'ANODOS' then (min(s.planned_from) at time zone 'Europe/Athens')::date
                              else (max(s.planned_to) at time zone 'Europe/Athens')::date end
        into v_js, v_js2, v_jd
        from rt_stops s where s.rt_id = v_rt and s.deleted_at is null;
      if v_js is not null and v_js = v_js2
         and exists (select 1 from plan_board_loads bl where bl.rt_id = v_rt and bl.side = v_js) then
        -- the load itself already carries what a join would move without a word (a local loading, a payroll amount,
        -- a cost line - the screen does not see them): no join; read first, so no other trip is locked for nothing
        v_jload := exists (select 1 from local_moves lm join rt_stops s on s.id = lm.rt_stop_id
                            where s.rt_id = v_rt and lm.deleted_at is null and lm.status <> 'Cancelled')
                   or exists (select 1 from dl_entries e where e.rt_id = v_rt and e.deleted_at is null
                               and (e.trip_value is not null or e.advance is not null or e.expenses is not null))
                   or exists (select 1 from ct_cost_lines cl where cl.rt_id = v_rt);
        -- the trips that could take it. ONE alone is locked and the same query runs again after the lock (code review
        -- xhigh 5/12: a save of the same moment may have cancelled it, moved it, given it the side or another crew),
        -- so the rule is written once and judged on what is committed when the lock is held
        for v_ji in 1..2 loop
          select coalesce(array_agg(c.id order by c.id), '{}') into v_jts
            from ct_round_trips c
           where c.model = 2 and c.status <> 'cancelled' and c.id <> v_rt and c.trip_type = 'OWNED'
             and c.truck_id = v_truck
             and (v_driver is null or c.driver_id is not distinct from v_driver)
             and (v_trailer is null or c.trailer_id is not distinct from v_trailer)
             and (select count(*) from rt_vehicle_segments g where g.rt_id = c.id and g.deleted_at is null) = 1
             and not exists (select 1 from rt_stops s where s.rt_id = c.id and s.deleted_at is null and s.side = v_js)
             and v_jd = case v_js
                          when 'ANODOS' then (select (max(s.planned_to) at time zone 'Europe/Athens')::date from rt_stops s
                                               where s.rt_id = c.id and s.deleted_at is null and s.side = 'KATHODOS')
                          else (select (min(s.planned_from) at time zone 'Europe/Athens')::date from rt_stops s
                                 where s.rt_id = c.id and s.deleted_at is null and s.side = 'ANODOS') end;
          exit when v_ji = 2 or cardinality(v_jts) <> 1 or v_jload;
          v_j0 := v_jts[1];
          perform 1 from ct_round_trips where id = v_j0 for no key update;
        end loop;
        -- Every way a join the screen announced does not happen is said (principle 1): the form reads the same rule
        -- from the board (WN5L.joinTarget) and says "it joins the trip" before the press.
        if v_j0 is not null and v_jts is distinct from array[v_j0] then
          -- it changed while this call waited for it: no join, the call is what it was ("why" tells the screen which)
          v_warn := v_warn || jsonb_build_array(jsonb_build_object('code', 'board_join_skipped', 'why', 'changed',
                                                                   'rt_id', v_rt, 'side', v_js, 'rt_ids', to_jsonb(array[v_j0])));
          v_jts := '{}';
        elsif cardinality(v_jts) > 0 and v_jload then
          v_warn := v_warn || jsonb_build_array(jsonb_build_object('code', 'board_join_skipped', 'why', 'load',
                                                                   'rt_id', v_rt, 'side', v_js, 'rt_ids', to_jsonb(v_jts)));
          v_jts := '{}';
        elsif cardinality(v_jts) > 1 then
          -- two trips of the truck could take it: the base does not guess (principle 1), the screen says it
          v_warn := v_warn || jsonb_build_array(jsonb_build_object('code', 'board_join_many', 'rt_id', v_rt,
                                                                   'side', v_js, 'rt_ids', to_jsonb(v_jts)));
        elsif cardinality(v_jts) = 1
              and exists (select 1 from dl_entries e where e.rt_id = v_jts[1] and e.deleted_at is null
                            and (e.trip_value is not null or e.advance is not null or e.expenses is not null)) then
          -- a payroll line of that trip with an amount was priced without this side: the base does not change what it
          -- covers in silence - no join, and it is said (the load stays a trip of its own, as before 124)
          v_warn := v_warn || jsonb_build_array(jsonb_build_object('code', 'board_join_paid', 'rt_id', v_rt,
                                                                   'side', v_js, 'to_rt_id', v_jts[1]));
          v_jts := '{}';
        end if;
        if cardinality(v_jts) = 1 then
          perform plan_h_board_move_side(v_rt, v_jts[1], v_js, null, 'board_join', p_actor, p_role);
          perform plan_h_rt_cancel_if_empty(v_rt, 'board_join', p_actor, p_role);
          v_join := jsonb_build_object('rt_id', v_jts[1], 'side', v_js, 'from_rt_id', v_rt);
          v_rt := v_jts[1];
          select * into r from ct_round_trips where id = v_rt;
          -- the joined trip keeps its crew: what the call did not name is the trip's own (step 4 then changes nothing)
          v_trailer := coalesce(v_trailer, r.trailer_id);
          v_driver := coalesce(v_driver, r.driver_id);
          v_rate := r.partner_rate;
          v_before := jsonb_build_object('start_at', r.start_at, 'end_at', r.end_at, 'date_start', r.date_start,
                                         'date_end', r.date_end);
          v_seg0 := plan_h_seg_stops(v_rt);
        end if;
      end if;
    end if;
    -- 095: the Athens day of every stop of this cycle that holds a live local loading, before steps 1-2 move it
$h$;
  u_4a CONSTANT text := $h$        'warnings', v_warn);
      -- undo everything above$h$;
  u_4b CONSTANT text := $h$        'warnings', v_warn, 'joined', v_join);
      -- undo everything above$h$;
  u_5a CONSTANT text := $h$    'ids', jsonb_build_object('rt_id', v_rt, 'stop_ids', to_jsonb(v_stop_ids)),
$h$;
  u_5b CONSTANT text := $h$    'ids', jsonb_build_object('rt_id', v_rt, 'stop_ids', to_jsonb(v_stop_ids)),
    'joined', v_join,
$h$;
  -- plan_h_put
  p_1a CONSTANT text := $h$  v_warn jsonb; v_notices bigint[]; v_vs_first boolean;
begin
$h$;
  p_1b CONSTANT text := $h$  v_warn jsonb; v_notices bigint[]; v_vs_first boolean;
  x record; v_w124 jsonb := '[]'::jsonb;  -- 124: rule 6b and the struck pieces put
begin
$h$;
  p_2a CONSTANT text := $h$  perform plan_h_reseq(v_rt, p_actor, p_role);
  v_notices := plan_h_vs_follow(v_follow, p_actor, p_role);
$h$;
  p_2b CONSTANT text := $h$  -- 124 (rule 6b, BUILD-PROPOSAL section 5): a piece put on a board load by ANY path (the Weekly too) marks every
  -- point of its order the board can show as sent, in this transaction: the board never holds a line of an unsent order
  if exists (select 1 from plan_board_loads bl where bl.rt_id = v_rt and bl.side = v_side) then
    for x in select sh.id, sh.board_at, sh.board_by from shipments sh
              where sh.board_at is null
                and sh.id in (select v2.shipment_id from v_shipments v2
                                left join national_orders n2 on n2.id = v2.nat_order_id
                               where v2.live and (v2.kind in ('vs_export', 'vs_import') or plan_h_dir_side(n2.direction) is not null)
                                 and exists (select 1 from shipment_pieces q join v_shipments v1 on v1.shipment_id = q.shipment_id
                                              where q.id = any (v_pcs)
                                                and (v1.order_id = v2.order_id or v1.nat_order_id = v2.nat_order_id)))
              order by sh.id for no key update loop
      update shipments set board_at = now(), board_by = p_actor where id = x.id;
      perform plan_h_audit(p_actor, p_role, 'update', 'shipments', x.id::text,
                           jsonb_build_object('board_at', x.board_at, 'board_by', x.board_by),
                           (select jsonb_build_object('board_at', s2.board_at, 'board_by', s2.board_by) from shipments s2 where s2.id = x.id));
    end loop;
  end if;
  -- 124: a piece marked "these do not exist" (123) that is put on a trip exists after all: the mark goes, and it is said
  for x in select q.id from shipment_pieces q where q.id = any (v_pcs) and q.not_there_at is not null order by q.id loop
    update shipment_pieces set not_there_at = null, not_there_by = null where id = x.id;
    perform plan_h_audit(p_actor, p_role, 'update', 'shipment_pieces', x.id::text,
                         jsonb_build_object('not_there', true), jsonb_build_object('not_there', false));
    v_w124 := v_w124 || jsonb_build_array(jsonb_build_object('code', 'not_there_cleared', 'piece_id', x.id, 'rt_id', v_rt));
  end loop;
  -- a PART of a struck stock piece taken above (take_pallets): the part that rides exists and it is said; the stock
  -- that stays keeps the mark, as 123's own split gives it to both parts (code review xhigh 5/12: it came back as
  -- waiting without a word)
  for x in select c.id, par.id as par, par.not_there_at, par.not_there_by from shipment_pieces c
              join shipment_pieces par on par.id = c.parent_piece_id
             where c.id = any (v_pcs) and c.id = any (v_new) and par.not_there_at is not null order by c.id loop
    update shipment_pieces set not_there_at = x.not_there_at, not_there_by = x.not_there_by
     where parent_piece_id = x.par and id <> x.id and id = any (v_new) and not_there_at is null returning id into v_id;
    if v_id is not null then
      perform plan_h_audit(p_actor, p_role, 'update', 'shipment_pieces', v_id::text,
                           jsonb_build_object('not_there', false), jsonb_build_object('not_there', true, 'from_piece', x.par));
    end if;
    v_w124 := v_w124 || jsonb_build_array(jsonb_build_object('code', 'not_there_cleared', 'piece_id', x.id, 'rt_id', v_rt));
  end loop;
  perform plan_h_reseq(v_rt, p_actor, p_role);
  v_notices := plan_h_vs_follow(v_follow, p_actor, p_role);
$h$;
  p_3a CONSTANT text := $h$  v_warn := coalesce(p_tgt->'warnings', '[]'::jsonb) || v_warn;
$h$;
  p_3b CONSTANT text := $h$  v_warn := coalesce(p_tgt->'warnings', '[]'::jsonb) || v_warn || v_w124;
$h$;
  -- plan_board
  b_1a CONSTANT text := $h$                                       'shipment_id', vs.shipment_id, 'order_stop_id', vs.order_stop_id,
                                       'pallet_exchange', vs.pallet_exchange)
$h$;
  b_1b CONSTANT text := $h$                                       'shipment_id', vs.shipment_id, 'order_stop_id', vs.order_stop_id,
                                       'pallet_exchange', vs.pallet_exchange,
                                       -- 124: the board's free note of the hour, shown where the stop is (rule 10)
                                       'hour', l.hour_note)
$h$;
  b_2a CONSTANT text := $h$               || jsonb_build_object('last_change', plan_h_last_change(vc.rt_id)) as j  -- 072b: the segments
$h$;
  b_2b CONSTANT text := $h$               || jsonb_build_object('last_change', plan_h_last_change(vc.rt_id))
               -- 124: the sides of this trip that are loads of the board, with "local" (the Weekly's signal)
               || jsonb_build_object('board', (select coalesce(jsonb_agg(jsonb_build_object('side', bl.side, 'local', bl.local)
                                                                         order by bl.side), '[]'::jsonb)
                                                 from plan_board_loads bl where bl.rt_id = vc.rt_id)) as j  -- 072b: the segments
$h$;
  b_3a CONSTANT text := $h$               'parent_piece_id', ps.parent_piece_id,
$h$;
  b_3b CONSTANT text := $h$               'parent_piece_id', ps.parent_piece_id,
               -- 124: the point was sent to the load board (121 board_at)
               'board_sent', (select sh.board_at is not null from shipments sh where sh.id = ps.shipment_id),
$h$;
  b_4a CONSTANT text := $h$       where ps.waiting and not ps.at_hub and coalesce(ps.nat_ready_day, p_week) <= p_week + 6), '[]'::jsonb),
$h$;
  b_4b CONSTANT text := $h$       where ps.waiting and not ps.at_hub and coalesce(ps.nat_ready_day, p_week) <= p_week + 6
         -- 124: a piece marked "these do not exist" (123) waits for nobody: not a row of PROS ANATHESI
         and not exists (select 1 from shipment_pieces nt where nt.id = ps.piece_id and nt.not_there_at is not null)), '[]'::jsonb),
$h$;
  b_5a CONSTANT text := $h$                               where ps.waiting and not ps.at_hub
$h$;
  b_5b CONSTANT text := $h$                               where ps.waiting and not ps.at_hub
                                 and not exists (select 1 from shipment_pieces nt where nt.id = ps.piece_id and nt.not_there_at is not null)
$h$;
  b_6a CONSTANT text := $h$       where coalesce(hb.nat_ready_day, p_week) <= p_week + 6), '[]'::jsonb),
$h$;
  b_6b CONSTANT text := $h$       where coalesce(hb.nat_ready_day, p_week) <= p_week + 6
         -- 124: a piece at Veroia the board marked "these do not exist" (a VS import's KATHODOS point) is not on the
         -- Veroia shelf either (code review xhigh 5/12)
         and not exists (select 1 from shipment_pieces nt where nt.id = hb.piece_id and nt.not_there_at is not null)), '[]'::jsonb),
$h$;
  b_7a CONSTANT text := $h$                               where hb.is_stock is not true and hb.inbound_rt_id is null and sp.for_split_at is null) x
$h$;
  b_7b CONSTANT text := $h$                               where hb.is_stock is not true and hb.inbound_rt_id is null and sp.for_split_at is null
                                 and sp.not_there_at is null) x
$h$;
  -- ===== END CONSTANTS =====
  c_unjoin CONSTANT text := 'public.plan_board_unjoin(jsonb,text,text)';
  c_helper CONSTANT text := 'public.plan_h_board_move_side(bigint,bigint,text,jsonb,text,text,text)';
  v_trg0 int; v_trg1 int; v_g record; v_h record; v_new text; v_lang text; p pg_proc%rowtype;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('search_path', 'public', true);
  PERFORM set_config('statement_timeout', '10min', true);

  -- ===== PART 0: GUARDS (nothing written before them) =====
  IF to_regprocedure('public.plan_board_apply(jsonb,text,text)') IS NULL THEN
    RAISE EXCEPTION '124: 123 has not run (no plan_board_apply) - run 123 first';
  END IF;
  IF to_regprocedure(c_unjoin) IS NOT NULL THEN
    RAISE EXCEPTION '124: plan_board_unjoin already exists - 124 has run, nothing to do';
  END IF;
  IF to_regprocedure(c_helper) IS NOT NULL THEN
    RAISE EXCEPTION '124: plan_h_board_move_side exists without plan_board_unjoin - stop, look before running';
  END IF;
  FOR v_g IN SELECT * FROM (VALUES
      ('public.plan_rt_update(jsonb,text,text)', m_update_live),
      ('public.plan_h_put(jsonb,jsonb,text,text,bigint[])', m_put_live),
      ('public.plan_board(date,text)', m_board_live),
      ('public.plan_rt_create(jsonb,text,text)', m_create_live),
      ('public.plan_h_rt_cancel_if_empty(bigint,text,text,text)', m_cancel_live),
      ('public.plan_h_reseq(bigint,text,text)', m_reseq_live),
      ('public.plan_h_stops_sweep(bigint[],text,text,text)', m_sweep_live),
      ('public.plan_h_finish()', m_finish_live),
      ('public.plan_board_apply(jsonb,text,text)', m_apply_live)) g(sig, m) LOOP
    IF to_regprocedure(v_g.sig) IS NULL
       OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_g.sig)) IS DISTINCT FROM v_g.m THEN
      RAISE EXCEPTION '124: % is not the text 124 was written for (md5 %) - stop', v_g.sig,
        (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_g.sig));
    END IF;
  END LOOP;
  SELECT count(*) INTO v_trg0 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';

  -- ===== PARTS 1-3: THE HUNKS, md5-proven, rights kept (114's / 123's way) =====
  FOR v_g IN SELECT * FROM (VALUES
      ('public.plan_rt_update(jsonb,text,text)', m_update_new,
       ARRAY[u_1a, u_2a, u_3a, u_4a, u_5a], ARRAY[u_1b, u_2b, u_3b, u_4b, u_5b]),
      ('public.plan_h_put(jsonb,jsonb,text,text,bigint[])', m_put_new,
       ARRAY[p_1a, p_2a, p_3a], ARRAY[p_1b, p_2b, p_3b]),
      ('public.plan_board(date,text)', m_board_new,
       ARRAY[b_1a, b_2a, b_3a, b_4a, b_5a, b_6a, b_7a], ARRAY[b_1b, b_2b, b_3b, b_4b, b_5b, b_6b, b_7b])) g(sig, m, a, b) LOOP
    SELECT * INTO p FROM pg_proc WHERE oid = to_regprocedure(v_g.sig);
    SELECT lanname INTO v_lang FROM pg_language WHERE oid = p.prolang;
    IF p.proconfig IS DISTINCT FROM ARRAY['search_path=public'] OR v_lang <> 'plpgsql' THEN
      RAISE EXCEPTION '124: % is not a plpgsql function with search_path=public - stop', v_g.sig;
    END IF;
    v_new := p.prosrc;
    FOR v_h IN SELECT * FROM unnest(v_g.a, v_g.b) WITH ORDINALITY h(a, b, k) LOOP
      IF (length(v_new) - length(replace(v_new, v_h.a, ''))) <> length(v_h.a) THEN
        RAISE EXCEPTION '124: hunk % is not in % exactly once - stop', v_h.k, v_g.sig;
      END IF;
      v_new := replace(v_new, v_h.a, v_h.b);
    END LOOP;
    IF md5(v_new) <> v_g.m THEN
      RAISE EXCEPTION '124: the generated text of % is not the one measured (md5 %) - stop', v_g.sig, md5(v_new);
    END IF;
    EXECUTE format('CREATE OR REPLACE FUNCTION public.%I(%s) RETURNS %s LANGUAGE plpgsql %s %s SET search_path = public AS %L',
      p.proname, pg_get_function_arguments(p.oid), pg_get_function_result(p.oid),
      CASE p.provolatile WHEN 'i' THEN 'IMMUTABLE' WHEN 's' THEN 'STABLE' ELSE 'VOLATILE' END,
      CASE WHEN p.prosecdef THEN 'SECURITY DEFINER' ELSE 'SECURITY INVOKER' END, v_new);
    IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = p.oid) <> v_g.m
       OR (SELECT proacl::text FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.proacl::text
       OR (SELECT prosecdef FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.prosecdef
       OR (SELECT provolatile FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.provolatile THEN
      RAISE EXCEPTION '124 proof: % does not hold its generated text with its old rights', v_g.sig;
    END IF;
  END LOOP;

  -- ===== PART 4: THE NEW FUNCTIONS =====
  -- One side of a trip onto another trip: its live stops copied there (p_map: stops already made there, old id -> new
  -- id, e.g. by plan_rt_create; a stop cannot change trip under its legs: piece_legs -> rt_stops are composite FKs,
  -- not deferrable), its live legs written again there, the old stops swept, the board row moved (merged into a
  -- board row the target already has for that side: "local" kept if either had it). Leg numbers, hours and the
  -- user's order (user_seq) stay; leg ids are new (a leg never changes, 071). Runs only inside plan_rt_update /
  -- plan_board_unjoin (no grant).
  CREATE FUNCTION public.plan_h_board_move_side(p_from bigint, p_to bigint, p_side text, p_map jsonb, p_reason text,
                                                p_actor text, p_role text) RETURNS jsonb
    LANGUAGE plpgsql SET search_path = public AS $f$
declare
  s rt_stops%rowtype; v_map jsonb := coalesce(p_map, '{}'::jsonb); v_id bigint; v_old bigint[] := '{}';
  x record; b plan_board_loads%rowtype; t plan_board_loads%rowtype;
begin
  for s in select * from rt_stops where rt_id = p_from and side = p_side and deleted_at is null order by seq, id loop
    if not v_map ? s.id::text then
      v_id := plan_h_stop_add(p_to, s.location_id, s.side, s.planned_from, s.planned_to, p_actor, p_role);
      v_map := v_map || jsonb_build_object(s.id::text, v_id);
    end if;
    if s.user_seq is not null then
      update rt_stops set user_seq = s.user_seq where id = (v_map->>s.id::text)::bigint;
    end if;
    v_old := v_old || s.id;
  end loop;
  -- every live leg of the side has both of its stops on it (a leg that left the side would lose a stop: refused)
  if exists (select 1 from piece_legs l where l.rt_id = p_from and l.deleted_at is null
               and ((l.pickup_stop_id = any (v_old)) <> (l.drop_stop_id = any (v_old)))) then
    perform plan_h_raise('board_unjoin', p_from::text || ':' || p_side || ':across');
  end if;
  -- a leg never changes (071 leg_locked): each is soft-deleted and written again on the copied stops with the same
  -- leg number (as 072 plan_vs_set_place re-points one) and the same hour; the pallet feeder follows (073 E11)
  for x in select l.id, l.piece_id, l.leg_no, l.pickup_stop_id, l.drop_stop_id, l.hour_note from piece_legs l
            where l.rt_id = p_from and l.deleted_at is null and l.pickup_stop_id = any (v_old) order by l.id loop
    perform plan_h_leg_drop(x.id, p_reason, p_actor, p_role);
    v_id := plan_h_leg_add(x.piece_id, p_to, (v_map->>x.pickup_stop_id::text)::bigint,
                           (v_map->>x.drop_stop_id::text)::bigint, p_actor, p_role, x.leg_no);
    if x.hour_note is not null then
      update piece_legs set hour_note = x.hour_note where id = v_id;
    end if;
  end loop;
  perform plan_h_stops_sweep(v_old, p_reason, p_actor, p_role);
  select * into b from plan_board_loads where rt_id = p_from and side = p_side;
  if b.rt_id is not null then
    select * into t from plan_board_loads where rt_id = p_to and side = p_side;
    if t.rt_id is null then
      update plan_board_loads set rt_id = p_to where rt_id = p_from and side = p_side;
      perform plan_h_audit(p_actor, p_role, 'update', 'plan_board_loads', p_from || ':' || p_side,
                           jsonb_build_object('rt_id', p_from, 'side', p_side),
                           jsonb_build_object('rt_id', p_to, 'side', p_side, 'reason', p_reason));
    else
      if b.local and not t.local then
        update plan_board_loads set local = true where rt_id = p_to and side = p_side;
      end if;
      delete from plan_board_loads where rt_id = p_from and side = p_side;
      perform plan_h_audit(p_actor, p_role, 'delete', 'plan_board_loads', p_from || ':' || p_side,
                           jsonb_build_object('rt_id', p_from, 'side', p_side, 'local', b.local),
                           jsonb_build_object('into', p_to || ':' || p_side, 'reason', p_reason));
    end if;
  end if;
  perform plan_h_reseq(p_to, p_actor, p_role);
  if exists (select 1 from rt_stops where rt_id = p_from and deleted_at is null) then
    perform plan_h_reseq(p_from, p_actor, p_role);
  end if;
  return v_map;
end
$f$;

  -- The undo of a join (owner 5/12, E2: "the user takes it out with the undo"): the board side of a trip goes to a
  -- trip of its own with the trip's vehicle - what the assignment gave before 124 -, through plan_rt_update itself
  -- (join false, the overlap accepted with 086's trace). ONE transaction. Refused, in words, when the side is not a
  -- board load on a trip that also holds the other side, or when any of it already ran (a past day is history).
  CREATE FUNCTION public.plan_board_unjoin(p jsonb, p_actor text, p_role text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
declare
  v_rt bigint; v_side text; r ct_round_trips%rowtype; v_t jsonb; v_new bigint; v_up jsonb; v_stops jsonb;
begin
  perform plan_h_ctx(p_actor, p_role);
  set constraints all deferred;
  perform plan_h_keys(p, array['rt_id', 'side'], 'p');
  if jsonb_typeof(p->'rt_id') is distinct from 'number' or p->>'side' is null or p->>'side' not in ('KATHODOS', 'ANODOS') then
    perform plan_h_raise('bad_input', 'rt_id, side');
  end if;
  v_rt := (p->>'rt_id')::bigint;
  v_side := p->>'side';
  select * into r from ct_round_trips where id = v_rt for no key update;
  if r.id is null or r.model <> 2 then perform plan_h_raise('rt_gone', v_rt::text); end if;
  if r.status = 'cancelled' then perform plan_h_raise('rt_cancelled', r.code); end if;
  if r.trip_type <> 'OWNED' or r.truck_id is null
     or not exists (select 1 from plan_board_loads bl where bl.rt_id = v_rt and bl.side = v_side)
     or not exists (select 1 from rt_stops s where s.rt_id = v_rt and s.side = v_side and s.deleted_at is null)
     or not exists (select 1 from rt_stops s where s.rt_id = v_rt and s.side <> v_side and s.deleted_at is null)
     or (select count(*) from rt_vehicle_segments g where g.rt_id = v_rt and g.deleted_at is null) <> 1 then
    perform plan_h_raise('board_unjoin', v_rt::text || ':' || v_side);
  end if;
  -- the trip's payroll line already has an amount for what it carries now (both sides): taking a side out would leave
  -- that amount on one side and open a second line for the other - refused in words (code review xhigh 5/12)
  if exists (select 1 from dl_entries e where e.rt_id = v_rt and e.deleted_at is null
               and (e.trip_value is not null or e.advance is not null or e.expenses is not null)) then
    perform plan_h_raise('board_unjoin', v_rt::text || ':' || v_side || ':paid');
  end if;
  if exists (select 1 from v_rt_stop_state ss where ss.rt_id = v_rt and ss.side = v_side and ss.executed)
     or exists (select 1 from local_moves lm join rt_stops s on s.id = lm.rt_stop_id
                 where s.rt_id = v_rt and s.side = v_side and s.deleted_at is null and lm.deleted_at is null
                   and lm.status <> 'Cancelled') then
    perform plan_h_raise('board_unjoin', v_rt::text || ':' || v_side || ':ran');
  end if;
  select jsonb_agg(jsonb_build_object('ref', s.id::text, 'location_id', s.location_id, 'side', s.side,
                                      'planned_from', s.planned_from, 'planned_to', s.planned_to) order by s.seq, s.id)
    into v_stops
    from rt_stops s where s.rt_id = v_rt and s.side = v_side and s.deleted_at is null;
  v_t := plan_rt_create(jsonb_build_object('new_rt', jsonb_build_object('trip_type', 'OWNED', 'later', true),
                                           'side', v_side, 'stops', v_stops), p_actor, p_role);
  v_new := (v_t->>'rt_id')::bigint;
  perform plan_h_board_move_side(v_rt, v_new, v_side, v_t->'stops', 'board_unjoin', p_actor, p_role);
  v_up := plan_rt_update(jsonb_build_object('rt_id', v_new, 'join', false, 'accept_busy', true,
                           'set', jsonb_build_object('trip_type', 'OWNED', 'truck_id', r.truck_id,
                                                     'trailer_id', r.trailer_id, 'driver_id', r.driver_id)),
                         p_actor, p_role);
  perform plan_h_finish();
  return jsonb_build_object('ok', true, 'op', 'plan_board_unjoin', 'dry_run', false,
                            'ids', jsonb_build_object('rt_id', v_new, 'side', v_side, 'from_rt_id', v_rt),
                            'warnings', coalesce(v_up->'warnings', '[]'::jsonb),
                            'notice_ids', coalesce(v_up->'notice_ids', '[]'::jsonb));
end
$f$;

  -- ===== PART 5: RIGHTS AND PROOFS =====
  -- born closed: the Worker (service_role) executes the undo; the helper runs only inside definer functions
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', c_unjoin);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', c_unjoin);
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', c_helper);
  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = to_regprocedure(c_unjoin))
     OR NOT has_function_privilege('service_role', c_unjoin, 'EXECUTE')
     OR has_function_privilege('anon', c_unjoin, 'EXECUTE')
     OR has_function_privilege('authenticated', c_unjoin, 'EXECUTE')
     OR has_function_privilege('service_role', c_helper, 'EXECUTE')
     OR has_function_privilege('anon', c_helper, 'EXECUTE') THEN
    RAISE EXCEPTION '124 proof: the rights of the new functions are not as born closed';
  END IF;
  SELECT count(*) INTO v_trg1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';
  IF v_trg1 <> v_trg0 THEN RAISE EXCEPTION '124: triggers % -> % (B-54 must not move)', v_trg0, v_trg1; END IF;
  PERFORM pg_notify('pgrst', 'reload schema');
  RAISE NOTICE '124 OK: plan_rt_update joins, plan_h_put rule 6b, plan_board hour / board / sent, unjoin + helper; triggers % (unchanged)', v_trg1;
END $do$;
