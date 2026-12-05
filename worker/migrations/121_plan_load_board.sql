-- 121 - NATIONAL LOAD BOARD, WAVE 2a: THE SCHEMA, THE READ AND "SEND TO THE BOARD" (owner 5/12/2026: E1, E9, E11).
-- docs/national-v5/load-board-2026-11-29/BUILD-PROPOSAL.md sections 2, 4, 6 (schema A, functions B). The board of
-- national loads builds loads without a truck that the Weekly National shows; this file gives it the columns it keeps
-- its work in, the ONE read it draws from (GET /plan/loads) and its first write (POST /plan/loads/send). The write of
-- a load itself (plan_board_apply) and the user's stop order in plan_h_reseq come with 122 (wave 2b); the automatic
-- join of a load to its truck's trip on assignment (E2, owner 5/12) with 123 (wave 2c).
-- DRAFT. The owner runs it in the Supabase SQL editor AFTER 15:00, with an explicit yes, one step at a time:
--   1. 121_plan_load_board_dryrun.sql   this block + its report, then a deliberate error: NOTHING kept
--   2. 121_plan_load_board.sql          (this file)
--   3. 121_plan_load_board_verify.sql   read-only, one row, every column true
-- The Worker routes (GET /plan/loads, POST /plan/loads/send) name migration 121: before it runs they answer 503
-- schema_behind, in words. The screen stays behind FEATURES.WN_LOADS = false.
-- ASCII only. ONE DO block = ONE statement: an error anywhere undoes all of it.
--
-- WHAT IT CHANGES (counted 5/12 by SELECT: none of these columns, no plan_board_loads, plan_board = 115's text)
--   PART 1  columns, every one NULL on every existing row (catalogue only, no rewrite):
--           shipments.board_at / board_by          "sent to the board" (one mark per point; the act marks all the
--                                                   points of the order together). Pair CHECK.
--           shipment_pieces.not_there_at / _by     "these do not exist": what was never loaded (written by 122)
--           rt_stops.user_seq                      the user's order of the lines of a load (written by 122)
--           piece_legs.hour_note                   the hour as a free note, at most 11 characters (written by 122);
--                                                   NO function reads it but the board reads (rule 10)
--           Only the columns of wave 2: unordered / lost_ref / over_pallets come with the waves that write them
--           (3 and 4), never earlier (principle 8: a column nothing writes says something false).
--   PART 2  table plan_board_loads (rt_id, side, local): "this side of this trip is a load of the board", so a load
--           that loses its lines or gets a truck stays in the right column. Born closed (principle 5): RLS on, no
--           right for anon / authenticated, the Worker reads it only through the functions.
--   PART 3  plan_loads_read(p_from date, p_role text): the points the board offers from p_from (E9: "from the day it
--           opens"; older waiting pieces stay in the Weekly's old requests) and every board load, in ONE answer.
--           plan_board_send(p jsonb, p_actor text, p_role text): {order_id | nat_order_id, sent, expect}; marks or
--           unmarks every live point of the order; refuses board_changed when the order is not as the screen saw
--           it (rule 5), board_in_use when a point of it is on a board load or struck out.
--   PART 4  proofs: definer + service_role only for the two acts, nothing for anon / authenticated, the read answers
--           on today's data, the trigger count is unchanged (no trigger here: B-54 does not move).
-- RUNTIME: four ALTER TABLE ADD COLUMN (catalogue), four CHECKs (one scan each of shipments, pieces, piece_legs,
-- rt_stops, about 1k rows each), one empty table, two functions, one read. lock_timeout 5s.
-- REVERSE: 121_plan_load_board_rollback.sql (refuses while any row holds what the board wrote).
-- EXPECTED: NOTICE "121 OK: ..."; then verify: every column true.

DO $do$
DECLARE
  -- ===== CONSTANTS (121) - the dry run, the rollback and verify read this block, never a copy =====
  -- plan_board as production holds it 5/12 (SELECT md5(prosrc)): the text 115 wrote. 121 patches nothing; it guards on
  -- it to know it runs on the base it was written for (071 .. 115).
  m_brd_live CONSTANT text := 'ae355c60a2312ed0aa2b850a490de1c0';
  -- ===== END CONSTANTS =====
  c_acts CONSTANT text[] := ARRAY['public.plan_loads_read(date,text)', 'public.plan_board_send(jsonb,text,text)'];
  v_sig text; v_trg0 int; v_trg1 int; v_k int; v_read jsonb;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('search_path', 'public', true);
  PERFORM set_config('statement_timeout', '10min', true);

  -- ===== PART 0: GUARDS (nothing written before them) =====
  IF to_regclass('public.shipments') IS NULL OR to_regclass('public.piece_legs') IS NULL THEN
    RAISE EXCEPTION '121: the v5 tables (071) are not here - wrong database?';
  END IF;
  IF to_regclass('public.plan_board_loads') IS NOT NULL
     OR EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'shipments'
                  AND column_name IN ('board_at', 'board_by')) THEN
    RAISE EXCEPTION '121: plan_board_loads / shipments.board_at already exist - 121 has run, nothing to do';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
               AND ((table_name = 'shipment_pieces' AND column_name IN ('not_there_at', 'not_there_by'))
                 OR (table_name = 'rt_stops' AND column_name = 'user_seq')
                 OR (table_name = 'piece_legs' AND column_name = 'hour_note')))
     OR to_regprocedure('public.plan_loads_read(date,text)') IS NOT NULL
     OR to_regprocedure('public.plan_board_send(jsonb,text,text)') IS NOT NULL THEN
    RAISE EXCEPTION '121: a column or function of 121 exists without plan_board_loads - stop, look before running';
  END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('public.plan_board(date,text)')) IS DISTINCT FROM m_brd_live THEN
    RAISE EXCEPTION '121: plan_board is not the text 115 wrote - the base is not the one 121 was written for - stop';
  END IF;
  IF to_regprocedure('public.plan_h_dir_side(text)') IS NULL OR to_regprocedure('public.plan_h_keys(jsonb,text[],text)') IS NULL
     OR to_regprocedure('public.plan_h_ctx(text,text)') IS NULL OR to_regprocedure('public.plan_h_audit(text,text,text,text,text,jsonb,jsonb)') IS NULL
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'ct_round_trips'
                      AND column_name = 'partner_plates') THEN
    RAISE EXCEPTION '121: a helper of 072 / 075 or the column of 115 is missing - stop';
  END IF;
  SELECT count(*) INTO v_trg0 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';

  -- ===== PART 1: THE COLUMNS =====
  ALTER TABLE public.shipments
    ADD COLUMN board_at timestamptz,
    ADD COLUMN board_by text,
    ADD CONSTRAINT shipments_board_pair CHECK ((board_at IS NULL) = (board_by IS NULL));
  ALTER TABLE public.shipment_pieces
    ADD COLUMN not_there_at timestamptz,
    ADD COLUMN not_there_by text,
    ADD CONSTRAINT pieces_not_there_pair CHECK ((not_there_at IS NULL) = (not_there_by IS NULL));
  ALTER TABLE public.rt_stops
    ADD COLUMN user_seq smallint,
    ADD CONSTRAINT rt_stops_user_seq CHECK (user_seq IS NULL OR user_seq > 0);
  -- a note, never a time: no function decides anything by it (rule 10). 11 characters hold "08:00-10:00".
  ALTER TABLE public.piece_legs
    ADD COLUMN hour_note text,
    ADD CONSTRAINT piece_legs_hour_note CHECK (hour_note IS NULL OR (char_length(hour_note) BETWEEN 1 AND 11
                                                                     AND hour_note !~ '[[:cntrl:]]'));

  -- ===== PART 2: THE LOADS OF THE BOARD =====
  -- One row = one side of one trip is a load the board built. The load has no truck when it is born (a "later" trip,
  -- 083); the Weekly gives it one. Without this row a load that loses its last line, or gets a truck, would leave the
  -- board's right column (BUILD-PROPOSAL section 2). "local" is only a sign on the load, as on the prototype: what it
  -- means for assignment, capacity and payroll is the owner's open question (weekly-notes.md).
  CREATE TABLE public.plan_board_loads (
    rt_id bigint NOT NULL REFERENCES public.ct_round_trips (id) ON DELETE RESTRICT,
    side text NOT NULL,
    local boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now(),
    created_by text NOT NULL,
    PRIMARY KEY (rt_id, side),
    CONSTRAINT plan_board_loads_side CHECK (side IN ('KATHODOS', 'ANODOS'))
  );
  ALTER TABLE public.plan_board_loads ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.plan_board_loads FROM PUBLIC, anon, authenticated, service_role;
  GRANT SELECT ON public.plan_board_loads TO service_role, tms_reader, tms_check_runner;
  CREATE POLICY monitor_read ON public.plan_board_loads FOR SELECT TO tms_check_runner, tms_reader USING (true);

  -- ===== PART 3: THE READ AND THE SEND =====
  CREATE FUNCTION public.plan_loads_read(p_from date, p_role text) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $f$
declare
  v_today date := (now() at time zone 'Europe/Athens')::date;
begin
  if p_from is null or not isfinite(p_from) then perform plan_h_raise('bad_input', 'from'); end if;
  if p_role is null or p_role not in ('owner', 'dispatcher', 'management', 'accountant', 'warehouse') then
    perform plan_h_raise('bad_input', 'role');
  end if;
  -- E9 (owner 5/12): the board offers what waits from the day it opens (p_from); anything already on a board load is
  -- always here, whatever its day, so no line of a load ever points at a point the screen does not have.
  -- A point's side: the loading of an export via Veroia is ANODOS (south -> hub), the delivery of an import via
  -- Veroia KATHODOS (hub -> place), a national order the side its user chose (075). Its day: ANODOS the ready day,
  -- KATHODOS the due day (the order of today's Weekly, owner 8/11). Its place: where the truck stops for it.
  -- n = what the board can work with: what waits + what is struck out + what is on board loads. What a Weekly truck
  -- carries (or delivered) is not the board's, so it never reads as waiting here (elsewhere = pallets - n).
  -- ONE set of points (pt) for both halves of the answer: a load's line counts only for a point of the load's own side
  -- (a line of one side cannot sit in a load of the other on the screen); what a load carries of the other side, or of
  -- a point no longer live, is counted apart as "other", so the screen can say it instead of hiding it (principle 1).
  return (
    with pt as (
      select vs.shipment_id, vs.kind, vs.order_id, vs.nat_order_id, vs.reference, vs.client_id, vs.pallets,
             case vs.kind when 'vs_export' then 'ANODOS' when 'vs_import' then 'KATHODOS'
                  else plan_h_dir_side(nor.direction) end as side,
             vs.nat_ready_day, vs.nat_due_day, vs.nat_from_location_id, vs.nat_to_location_id,
             sh.board_at, sh.board_by
        from v_shipments vs
        join shipments sh on sh.id = vs.shipment_id
        left join national_orders nor on nor.id = vs.nat_order_id
       where vs.live
    ), bleg as (
      -- every live leg on a live board load, with the side of its load and the side of its point (null: not live)
      select l.rt_id, bl.side as load_side, pt.side as point_side, sp.shipment_id, sp.pallets, l.hour_note,
             l.pickup_stop_id, l.drop_stop_id
        from piece_legs l
        join shipment_pieces sp on sp.id = l.piece_id and sp.deleted_at is null
        join rt_stops ps on ps.id = l.pickup_stop_id
        join plan_board_loads bl on bl.rt_id = l.rt_id and bl.side = ps.side
        join ct_round_trips r on r.id = l.rt_id and r.status <> 'cancelled'
        left join pt on pt.shipment_id = sp.shipment_id
       where l.deleted_at is null
    ), ws as (
      -- v_piece_state is recursive (071): read ONCE for every point, never once per point
      select ps.shipment_id,
             sum(ps.pallets) filter (where sp.not_there_at is null) as waiting,
             sum(ps.pallets) filter (where sp.not_there_at is not null) as not_there
        from v_piece_state ps join shipment_pieces sp on sp.id = ps.piece_id
       where ps.waiting
       group by ps.shipment_id
    ), ol as (
      select b.shipment_id, sum(b.pallets) as on_loads
        from bleg b where b.point_side = b.load_side
       group by b.shipment_id
    ), pc as (
      select pt.*, case pt.side when 'ANODOS' then pt.nat_ready_day else pt.nat_due_day end as day,
             case pt.side when 'ANODOS' then pt.nat_from_location_id else pt.nat_to_location_id end as location_id,
             coalesce(ws.waiting, 0) as waiting, coalesce(ws.not_there, 0) as not_there, coalesce(ol.on_loads, 0) as on_loads
        from pt
        left join ws on ws.shipment_id = pt.shipment_id
        left join ol on ol.shipment_id = pt.shipment_id
       where pt.side is not null
    )
    select jsonb_build_object(
      'from', p_from, 'today', v_today,
      'points', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'shipment_id', pc.shipment_id, 'kind', pc.kind, 'side', pc.side, 'order_id', pc.order_id,
                 'nat_order_id', pc.nat_order_id, 'reference', pc.reference, 'client_id', pc.client_id,
                 'client', cl.company_name, 'day', pc.day, 'location_id', pc.location_id, 'place', lo.name,
                 'pallets', pc.pallets, 'n', pc.waiting + pc.not_there + pc.on_loads, 'waiting', pc.waiting,
                 'not_there', pc.not_there, 'on_loads', pc.on_loads, 'sent', pc.board_at is not null,
                 'board_at', pc.board_at, 'board_by', pc.board_by)
               order by pc.side, pc.day nulls last, pc.reference, pc.shipment_id)
          from pc
          left join clients cl on cl.id = pc.client_id
          left join locations lo on lo.id = pc.location_id
         where pc.on_loads > 0 or ((pc.waiting + pc.not_there) > 0 and coalesce(pc.day, p_from) >= p_from)), '[]'::jsonb),
      'loads', coalesce((
        select jsonb_agg(x.j order by x.day nulls last, x.rt_id, x.side)
          from (select bl.rt_id, bl.side, d.day,
                       jsonb_build_object(
                         'rt_id', bl.rt_id, 'side', bl.side, 'local', bl.local, 'trip_type', r.trip_type,
                         'truck_id', r.truck_id, 'truck', tr.license_plate, 'driver_id', r.driver_id, 'driver', dv.full_name,
                         'partner_id', r.partner_id, 'partner', pa.company_name, 'partner_plates', r.partner_plates,
                         'partner_driver', r.partner_driver, 'day', d.day,
                         -- one line per point of this side, in the order of its stop (the user's order once 122 writes it)
                         'lines', coalesce((
                           select jsonb_agg(jsonb_build_object('shipment_id', q.shipment_id, 'pallets', q.pallets,
                                                               'hour', q.hour) order by q.seq, q.shipment_id)
                             from (select b.shipment_id, sum(b.pallets) as pallets, max(b.hour_note) as hour,
                                          min(coalesce(st.user_seq, st.seq)) as seq
                                     from bleg b
                                     join rt_stops st on st.id = case bl.side when 'ANODOS' then b.pickup_stop_id
                                                                              else b.drop_stop_id end
                                    where b.rt_id = bl.rt_id and b.load_side = bl.side and b.point_side = bl.side
                                    group by b.shipment_id) q), '[]'::jsonb),
                         'other', (select coalesce(sum(b.pallets), 0) from bleg b
                                    where b.rt_id = bl.rt_id and b.load_side = bl.side
                                      and b.point_side is distinct from bl.side)) as j
                  from plan_board_loads bl
                  join ct_round_trips r on r.id = bl.rt_id and r.status <> 'cancelled'
                  -- the day of a load = the Athens day of its first stop on this side; an empty load (it keeps its truck,
                  -- section 3b) the trip's first day
                  cross join lateral (select coalesce((select (min(s.planned_from) at time zone 'Europe/Athens')::date
                                                         from rt_stops s
                                                        where s.rt_id = bl.rt_id and s.side = bl.side and s.deleted_at is null),
                                                      r.date_start) as day) d
                  left join trucks tr on tr.id = r.truck_id
                  left join drivers dv on dv.id = r.driver_id
                  left join partners pa on pa.id = r.partner_id) x), '[]'::jsonb)));
end
$f$;

  CREATE FUNCTION public.plan_board_send(p jsonb, p_actor text, p_role text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
declare
  v_order bigint; v_nat bigint; v_sent boolean; v_expect boolean; v_now boolean; v_all boolean; v_at timestamptz;
  v_ids bigint[]; v_k int; s record;
begin
  perform plan_h_ctx(p_actor, p_role);
  perform plan_h_keys(p, array['order_id', 'nat_order_id', 'sent', 'expect'], 'p');
  if num_nonnulls(p->'order_id', p->'nat_order_id') <> 1
     or jsonb_typeof(coalesce(p->'order_id', p->'nat_order_id')) <> 'number' then
    perform plan_h_raise('bad_input', 'order_id|nat_order_id');
  end if;
  if jsonb_typeof(p->'sent') is distinct from 'boolean' then perform plan_h_raise('bad_input', 'sent'); end if;
  -- rule 5: the screen says what it saw; without it the act would undo another person's send in silence
  if jsonb_typeof(p->'expect') is distinct from 'boolean' then perform plan_h_raise('bad_input', 'expect'); end if;
  begin
    v_order := (p->>'order_id')::bigint;
    v_nat := (p->>'nat_order_id')::bigint;
  exception when invalid_text_representation or numeric_value_out_of_range then
    perform plan_h_raise('bad_input', 'order_id|nat_order_id');
  end;
  v_sent := (p->>'sent')::boolean;
  v_expect := (p->>'expect')::boolean;
  -- the live points of the order that the board can show (a side), locked in id order: two people sending the same
  -- order meet here, and the second one reads what the first one wrote
  select array_agg(vs.shipment_id order by vs.shipment_id) into v_ids
    from v_shipments vs
    left join national_orders nor on nor.id = vs.nat_order_id
   where (vs.order_id = v_order or vs.nat_order_id = v_nat) and vs.live
     and (vs.kind in ('vs_export', 'vs_import') or plan_h_dir_side(nor.direction) is not null);
  if v_ids is null then perform plan_h_raise('board_no_points', coalesce(v_order, v_nat)::text); end if;
  perform 1 from shipments where id = any (v_ids) order by id for no key update;
  -- the order is on the board when any of its points is. A point added to it later is marked by the next send of the
  -- order (expect true, sent true): only the points not yet marked are written
  select bool_or(board_at is not null), bool_and(board_at is not null), max(board_at) into v_now, v_all, v_at
    from shipments where id = any (v_ids);
  if v_now is distinct from v_expect then
    -- ASCII only in the detail (072 plan_h_raise): the Worker words it; the time says when it was sent, if it was
    perform plan_h_raise('board_changed', coalesce(v_order, v_nat)::text || ':'
                         || coalesce(to_char(v_at at time zone 'Europe/Athens', 'YYYY-MM-DD"T"HH24:MI'), 'out'));
  end if;
  if (v_sent and v_all) or (not v_sent and not v_now) then
    return jsonb_build_object('ok', true, 'op', 'plan_board_send', 'dry_run', false, 'already', true, 'sent', v_sent,
                              'ids', jsonb_build_object('shipment_ids', to_jsonb(v_ids)), 'warnings', '[]'::jsonb,
                              'notice_ids', '[]'::jsonb);
  end if;
  if not v_sent then
    -- out of the board only while nothing of it was worked on there: a line on a board load, or "these do not exist"
    -- (the screen allows it only then, untouched(); this is the same rule where every path meets it)
    select count(*) into v_k
      from shipment_pieces sp
     where sp.shipment_id = any (v_ids) and sp.deleted_at is null
       and (sp.not_there_at is not null
            or exists (select 1 from piece_legs l join rt_stops ps on ps.id = l.pickup_stop_id
                         join plan_board_loads bl on bl.rt_id = l.rt_id and bl.side = ps.side
                         join ct_round_trips r on r.id = l.rt_id and r.status <> 'cancelled'
                        where l.piece_id = sp.id and l.deleted_at is null));
    if v_k > 0 then perform plan_h_raise('board_in_use', coalesce(v_order, v_nat)::text); end if;
  end if;
  for s in select sh.id, sh.board_at, sh.board_by from shipments sh where sh.id = any (v_ids) order by sh.id loop
    if v_sent and s.board_at is null then
      update shipments set board_at = now(), board_by = p_actor where id = s.id;
    elsif not v_sent and s.board_at is not null then
      update shipments set board_at = null, board_by = null where id = s.id;
    else
      continue;
    end if;
    perform plan_h_audit(p_actor, p_role, 'update', 'shipments', s.id::text,
                         jsonb_build_object('board_at', s.board_at, 'board_by', s.board_by),
                         (select jsonb_build_object('board_at', x.board_at, 'board_by', x.board_by)
                            from shipments x where x.id = s.id));
  end loop;
  perform plan_h_finish();
  return jsonb_build_object('ok', true, 'op', 'plan_board_send', 'dry_run', false, 'already', false, 'sent', v_sent,
                            'ids', jsonb_build_object('shipment_ids', to_jsonb(v_ids)), 'warnings', '[]'::jsonb,
                            'notice_ids', '[]'::jsonb);
end
$f$;

  -- born closed: the Worker (service_role) executes the two acts, nobody else; the helpers they call keep their rights
  FOREACH v_sig IN ARRAY c_acts LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', v_sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', v_sig);
  END LOOP;

  -- ===== PART 4: PROOFS =====
  SELECT count(*) INTO v_k FROM unnest(c_acts) a
   WHERE (SELECT prosecdef FROM pg_proc WHERE oid = to_regprocedure(a))
     AND has_function_privilege('service_role', to_regprocedure(a), 'EXECUTE')
     AND NOT has_function_privilege('anon', to_regprocedure(a), 'EXECUTE')
     AND NOT has_function_privilege('authenticated', to_regprocedure(a), 'EXECUTE');
  IF v_k <> 2 THEN RAISE EXCEPTION '121 proof: the 2 acts are not definer + service_role only (% of 2)', v_k; END IF;
  IF has_table_privilege('anon', 'public.plan_board_loads', 'SELECT') OR has_table_privilege('authenticated', 'public.plan_board_loads', 'SELECT')
     OR has_table_privilege('service_role', 'public.plan_board_loads', 'INSERT') THEN
    RAISE EXCEPTION '121 proof: plan_board_loads is not born closed';
  END IF;
  IF (SELECT count(*) FROM public.shipments WHERE board_at IS NOT NULL) + (SELECT count(*) FROM public.shipment_pieces WHERE not_there_at IS NOT NULL)
     + (SELECT count(*) FROM public.rt_stops WHERE user_seq IS NOT NULL) + (SELECT count(*) FROM public.piece_legs WHERE hour_note IS NOT NULL)
     + (SELECT count(*) FROM public.plan_board_loads) <> 0 THEN
    RAISE EXCEPTION '121 proof: a new column or table holds a row - nothing may be back-filled';
  END IF;
  v_read := public.plan_loads_read((now() AT TIME ZONE 'Europe/Athens')::date, 'dispatcher');
  IF jsonb_typeof(v_read->'points') <> 'array' OR jsonb_typeof(v_read->'loads') <> 'array' OR jsonb_array_length(v_read->'loads') <> 0 THEN
    RAISE EXCEPTION '121 proof: plan_loads_read did not answer points[] and an empty loads[]';
  END IF;
  SELECT count(*) INTO v_trg1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';
  IF v_trg1 <> v_trg0 THEN RAISE EXCEPTION '121 proof: triggers % -> % (121 adds none: B-54 must not move)', v_trg0, v_trg1; END IF;
  PERFORM pg_notify('pgrst', 'reload schema');
  RAISE NOTICE '121 OK: 6 columns, plan_board_loads, plan_loads_read + plan_board_send (service_role only); the read offers % points from today; triggers % (unchanged)',
    jsonb_array_length(v_read->'points'), v_trg1;
END $do$;
