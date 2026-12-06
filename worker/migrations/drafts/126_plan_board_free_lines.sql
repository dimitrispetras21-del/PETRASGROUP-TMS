-- 126 - NATIONAL LOAD BOARD, WAVE 4: LINES WITHOUT AN ORDER, HOURS, "FIRST THE LOAD, THEN THE ORDER" (owner 29/11).
-- docs/national-v5/load-board-2026-11-29/BUILD-PROPOSAL.md section 2 (the rows "line without an order", "hour as a
-- note", "last hour per place"), section 4 ("a new order from a line"), section 5 rule 10, section 6 (base D), section 8.
-- What the dispatcher does today on paper and the board could not hold: he writes "Thessaloniki 6" on a load before
-- anyone has typed the order. Before 126 such a line lived only in the screen ("not written to the base yet"); a reload
-- lost it. 126 makes it a point of its own:
--   - shipments.unordered: a national-shaped point with NO order (the one-parent CHECK allows none only for it). Its
--     place is the line's place, its other end the hub (ANODOS: place -> hub, KATHODOS: hub -> place), its window the
--     load's day, all day (the hour is a note, rule 10). It is born on the board (board_at) and lives only in loads:
--     nothing of it ever waits on the left, where no order holds it.
--   - plan_board_apply takes a line {free: 'x<k>', location_id, pallets, hour} in a load's "set": it makes the point and
--     from then on the line is a line like any other ({shipment_id, pallets, hour}); the answer says which point each
--     "x<k>" became (ids.free). A line made smaller, moved, taken out, or tied (in whole or in part) to an order's point
--     (section 4: the engine sends the order's line up and the free line down in ONE act) changes the point's pallets;
--     at 0 the point is deleted. A free line sits on ONE load (bad_input 'free:two loads' otherwise).
--   - the hour: piece_legs.hour_at says when the note was written, and plan_loads_read answers "hours" - the last hour
--     written per side and place - so the board offers it the next time (section 2, "computed from the base").
--   - plan_loads_read / plan_board / plan_h_board_load know the side of such a point and say "unordered", so the board
--     and the Weekly word it "without an order" instead of a client.
-- "First the load, then the order" (base D) needs no new function: the form writes the order (POST /plan/orders), the
-- board sends it (POST /plan/loads/send) and ties the free line to it (POST /plan/loads/apply) - each step atomic, a
-- failure leaves the order waiting on the left and the line free, and says so.
-- DRAFT. The owner runs it in the Supabase SQL editor AFTER 15:00, AFTER 125, with an explicit yes, one step at a time:
--   1. 126_plan_board_free_lines_dryrun.sql   this block + its report, then a deliberate error: NOTHING kept
--   2. 126_plan_board_free_lines.sql          (this file)
--   3. 126_plan_board_free_lines_verify.sql   read-only, one row, every column true
-- No Worker change: POST /plan/loads/apply passes the body as it is and GET /plan/loads the answer as it is (the new
-- keys are extra keys a pre-126 screen never reads). Until 126 runs the board keeps a line without an order on the screen
-- only and says so (wave 2a's "not written yet").
-- ASCII only. ONE DO block = ONE statement: an error anywhere undoes all of it.
--
-- WHAT IT CHANGES (SELECT 6/12: 125 has run; every md5 below measured that day, equal on the PGlite copy)
--   PART 1  shipments.unordered boolean NOT NULL DEFAULT false (no row changes); shipments_one_parent: none of the two
--           parents only when unordered; shipments_unordered_shape: an unordered point is national-shaped, knows its
--           pallets and is on the board. piece_legs.hour_at timestamptz (NULL on every existing leg).
--   PART 2  plan_h_free_side(bigint): the side of an unordered point (NULL for any other); plan_h_board_free(...): makes
--           one, with its one piece, audited. Born closed (definer callers only).
--   PART 3  plan_board_apply (8 hunks): free lines in, the order rule and the side for them, the point's pallets follow
--           its lines (7a), the hour's time, a last check that nothing of such a point waits, ids.free.
--   PART 4  plan_loads_read (4 hunks): the side, "unordered" on a point, "hours". plan_h_board_load (1 hunk): the side.
--           plan_board (1 hunk): "unordered" on a leg.
--   PART 5  proofs: rights (the helpers for nobody; the patched functions keep theirs), the trigger count unchanged.
-- RUNTIME: two ALTER TABLE ADD COLUMN with a constant default (no rewrite), two CHECKs (a scan of shipments), two
-- functions created, four replaced. No view, no trigger, no row. lock_timeout 5s.
-- REVERSE: 126_plan_board_free_lines_rollback.sql (the hunks reversed, md5-proven, the helpers, the columns and the new
-- CHECK dropped, the old CHECK back). It REFUSES while any unordered point exists, even a deleted one: the old CHECK
-- would not hold. Close the board's free lines first (owner: the board's flag off, the lines taken out).
-- EXPECTED: NOTICE "126 OK: ..."; then verify: every column true.

DO $do$
DECLARE
  -- ===== CONSTANTS (126) - the dry run, the rollback and verify read this block, never a copy =====
  -- production 6/12 (SELECT md5(prosrc)): the texts 126 patches or calls. Any other text = stop.
  m_apply_live CONSTANT text := '1f186d1d980484d1dc90987d22dcb6e9';
  m_apply_new CONSTANT text := '030cbefd2f82f79cb5909400104fca85';
  m_read_live CONSTANT text := 'd0a1749849d42ca43bf1514147949fed';
  m_read_new CONSTANT text := 'e8bdbdfd1c256e270aec39c2b5328868';
  m_load_live CONSTANT text := '2f01697f8ebfd7782cc308093a157b01';
  m_load_new CONSTANT text := '2d39a223f227ff29f819aeb9e232ab70';
  m_board_live CONSTANT text := '72e985f6e09c6b010865f538168a0731';
  m_board_new CONSTANT text := '134d98c324e05aa84fb582e5fed6ade0';
  m_resize_live CONSTANT text := 'b5adbb199b7bff4d7f0fc3d70a34cb7d';
  m_location_live CONSTANT text := '4e852a116a9656eada5bb9ccc1215699';
  m_finish_live CONSTANT text := '59d88ec85661d3ef2ac957aecd0e0fcd';
  -- plan_board_apply
  a_1a CONSTANT text := $h$  v_seen bigint[]; v_line jsonb; v_follow bigint[]; v_stop bigint; v_pid bigint; v_pal numeric;
$h$;
  a_1b CONSTANT text := $h$  v_seen bigint[]; v_line jsonb; v_follow bigint[]; v_stop bigint; v_pid bigint; v_pal numeric;
  v_free jsonb := '{}'; v_lines jsonb; v_fs bigint;  -- 126: the lines without an order this act made, {"x<k>": point}
  v_fday date;  -- 126: the day of the one load a line without an order sits on
$h$;
  a_2a CONSTANT text := $h$    v_rt := case when v_m[1] like 'new%' then null else v_m[1]::bigint end;
$h$;
  a_2b CONSTANT text := $h$    v_rt := case when v_m[1] like 'new%' then null else v_m[1]::bigint end;
    -- 126 (owner 29/11, section 2): a line without an order ({free: 'x<k>', location_id, pallets, hour}, the board's
    -- "+ line") is born here as a point of its own on the load's day, and the rest of the act sees a line like any
    -- other. Only in "set": what the screen saw of a load (expect) has points only
    if jsonb_typeof(v_set) = 'object' and jsonb_typeof(v_set->'lines') = 'array' then
      v_lines := '[]';
      for v_line in select value from jsonb_array_elements(v_set->'lines') loop
        if v_line ? 'free' then
          perform plan_h_keys(v_line, array['free', 'location_id', 'pallets', 'hour'], 'line');
          if jsonb_typeof(v_line->'free') is distinct from 'string' or (v_line->>'free') !~ '^x[0-9]{1,9}$'
             or v_free ? (v_line->>'free') or jsonb_typeof(v_line->'location_id') is distinct from 'number'
             or (v_line->>'location_id') !~ '^[0-9]{1,18}$'
             or jsonb_typeof(v_line->'pallets') is distinct from 'number'
             or jsonb_typeof(v_set->'day') is distinct from 'string' or (v_set->>'day') !~ '^\d{4}-\d{2}-\d{2}$' then
            perform plan_h_raise('bad_input', v_key || ':free');
          end if;
          v_fs := plan_h_board_free((v_line->>'location_id')::bigint, (v_line->>'pallets')::numeric, v_m[2],
                                    (v_set->>'day')::date, p_actor, p_role);
          v_free := v_free || jsonb_build_object(v_line->>'free', v_fs);
          v_line := jsonb_build_object('shipment_id', v_fs, 'pallets', v_line->'pallets', 'hour', v_line->'hour');
        end if;
        v_lines := v_lines || jsonb_build_array(v_line);
      end loop;
      v_set := jsonb_set(v_set, '{lines}', v_lines);
    end if;
$h$;
  a_3a CONSTANT text := $h$                                       and (v2.order_id = vs.order_id or v2.nat_order_id = vs.nat_order_id))
$h$;
  a_3b CONSTANT text := $h$                                       and (v2.order_id = vs.order_id or v2.nat_order_id = vs.nat_order_id
                                            or v2.shipment_id = vs.shipment_id))  -- 126: a line without an order is its own
$h$;
  a_4a CONSTANT text := $h$                                 else plan_h_dir_side(nor.direction) end = L->>'side') then
$h$;
  a_4b CONSTANT text := $h$                                 else coalesce(plan_h_dir_side(nor.direction), plan_h_free_side(vs.shipment_id)) end = L->>'side') then
$h$;
  a_5a CONSTANT text := $h$  -- 8. what enters a load: the waiting pieces of the point (never the struck ones), largest first; the last one split
$h$;
  a_5b CONSTANT text := $h$  -- 7a. 126 (owner 29/11, sections 2 and 4): a line without an order is a point that lives only in ONE load, so its
  -- pallets are what its line in this act says: a smaller line (or one tied in part to an order) takes the rest out of
  -- the point, a larger one adds to it, a line taken out (or a load taken apart) deletes it. Nothing of it is ever left
  -- waiting on the left, where no order holds it. 5 has already taken its legs off down to the line's count
  for v_ship in select s.id from shipments s where s.id = any (v_ships) and s.unordered and s.deleted_at is null order by s.id loop
    if (select count(*) from jsonb_array_elements(v_l) x, jsonb_array_elements(x.value->'set'->'lines') y
         where not (x.value->>'gone')::boolean and jsonb_typeof(x.value->'set') = 'object'
           and (y.value->>'shipment_id')::bigint = v_ship) > 1
       or exists (select 1 from piece_legs l join shipment_pieces sp on sp.id = l.piece_id and sp.deleted_at is null
                    join rt_stops ps on ps.id = l.pickup_stop_id
                   where sp.shipment_id = v_ship and l.deleted_at is null
                     and not exists (select 1 from jsonb_array_elements(v_l) x
                                      where not (x.value->>'gone')::boolean and (x.value->>'rt')::bigint = l.rt_id
                                        and x.value->>'side' = ps.side)) then
      perform plan_h_raise('bad_input', 'free:two loads:' || v_ship);
    end if;
    v_tgt := coalesce((select sum((y.value->>'pallets')::numeric)
                         from jsonb_array_elements(v_l) x, jsonb_array_elements(x.value->'set'->'lines') y
                        where not (x.value->>'gone')::boolean and jsonb_typeof(x.value->'set') = 'object'
                          and (y.value->>'shipment_id')::bigint = v_ship), 0);
    v_n := (select s.pallets from shipments s where s.id = v_ship);
    if v_tgt = 0 then
      for v_y in select sp.* from shipment_pieces sp where sp.shipment_id = v_ship and sp.deleted_at is null order by sp.id loop
        update shipment_pieces set deleted_at = now(), deleted_reason = 'board: line without an order taken out',
               deleted_by = p_actor where id = v_y.id;
        perform plan_h_audit(p_actor, p_role, 'delete', 'shipment_pieces', v_y.id::text, to_jsonb(v_y),
                             (select to_jsonb(sp) from shipment_pieces sp where sp.id = v_y.id));
      end loop;
      update shipments set deleted_at = now(), deleted_reason = 'board: line without an order taken out', deleted_by = p_actor
       where id = v_ship;
      perform plan_h_audit(p_actor, p_role, 'delete', 'shipments', v_ship::text, jsonb_build_object('pallets', v_n),
                           jsonb_build_object('deleted', true));
    elsif v_tgt <> v_n then
      perform plan_h_resize(v_ship, v_tgt - v_n, p_actor, p_role);
      update shipments set pallets = v_tgt where id = v_ship;
      perform plan_h_audit(p_actor, p_role, 'update', 'shipments', v_ship::text, jsonb_build_object('pallets', v_n),
                           jsonb_build_object('pallets', v_tgt));
    end if;
    -- its window is its load's day, all day: a line moved to a load of another day, or a load whose day moved (7), takes
    -- the point with it. Left on the old day the Weekly would read the stop as late (code review 6/12)
    v_fday := (select (x.value->'set'->>'day')::date
                 from jsonb_array_elements(v_l) x, jsonb_array_elements(x.value->'set'->'lines') y
                where not (x.value->>'gone')::boolean and jsonb_typeof(x.value->'set') = 'object'
                  and (y.value->>'shipment_id')::bigint = v_ship limit 1);
    if v_tgt > 0 and v_fday is not null
       and (select (s.load_from at time zone 'Europe/Athens')::date from shipments s where s.id = v_ship) is distinct from v_fday then
      select s.load_from, s.deliver_to into v_y from shipments s where s.id = v_ship;
      update shipments set load_from = v_fday::timestamp at time zone 'Europe/Athens',
                           load_to = (v_fday + time '23:59') at time zone 'Europe/Athens',
                           deliver_from = v_fday::timestamp at time zone 'Europe/Athens',
                           deliver_to = (v_fday + time '23:59') at time zone 'Europe/Athens'
       where id = v_ship;
      perform plan_h_audit(p_actor, p_role, 'update', 'shipments', v_ship::text,
                           jsonb_build_object('load_from', v_y.load_from, 'deliver_to', v_y.deliver_to),
                           (select jsonb_build_object('load_from', s.load_from, 'deliver_to', s.deliver_to) from shipments s where s.id = v_ship));
    end if;
  end loop;

  -- 8. what enters a load: the waiting pieces of the point (never the struck ones), largest first; the last one split
$h$;
  a_6a CONSTANT text := $h$        update piece_legs set hour_note = v_hour where id = v_y.id;
$h$;
  a_6b CONSTANT text := $h$        -- 126 (section 2): when the note was written, so "the last hour at this place" is the last one written
        update piece_legs set hour_note = v_hour, hour_at = now() where id = v_y.id;
$h$;
  a_7a CONSTANT text := $h$  -- told_intl: the E7 notices apart from the others in notice_ids (a load's new day writes its own, plan_h_vs_follow),
$h$;
  a_7b CONSTANT text := $h$  -- 126 (principle 1): a point without an order that still waits somewhere after the act would be a line nobody
  -- sees (the left lists orders); 7a and 8 never leave one, and if they ever do, the act is refused, not kept
  if exists (select 1 from v_piece_state ps join shipments s on s.id = ps.shipment_id
              where s.id = any (v_ships) and s.unordered and ps.waiting) then
    perform plan_h_raise('bad_input', 'free waits');
  end if;

  -- told_intl: the E7 notices apart from the others in notice_ids (a load's new day writes its own, plan_h_vs_follow),
$h$;
  a_8a CONSTANT text := $h$  v_ans := plan_h_ok('plan_board_apply', jsonb_build_object('loads', v_loads, 'new', v_newmap, 'told_intl', v_told), v_warn, v_notices);
$h$;
  a_8b CONSTANT text := $h$  v_ans := plan_h_ok('plan_board_apply', jsonb_build_object('loads', v_loads, 'new', v_newmap, 'told_intl', v_told,
                                                        'free', v_free), v_warn, v_notices);  -- 126: {"x<k>": point}
$h$;
  -- plan_loads_read
  l_1a CONSTANT text := $h$                  else plan_h_dir_side(nor.direction) end as side,
$h$;
  l_1b CONSTANT text := $h$                  else coalesce(plan_h_dir_side(nor.direction), plan_h_free_side(vs.shipment_id)) end as side,
$h$;
  l_2a CONSTANT text := $h$             sh.board_at, sh.board_by
$h$;
  l_2b CONSTANT text := $h$             sh.board_at, sh.board_by, sh.unordered
$h$;
  l_3a CONSTANT text := $h$                 'board_at', pc.board_at, 'board_by', pc.board_by,
$h$;
  l_3b CONSTANT text := $h$                 'board_at', pc.board_at, 'board_by', pc.board_by,
                 'unordered', pc.unordered,  -- 126: a line without an order, worded so, never with a client
$h$;
  l_4a CONSTANT text := $h$      'notices', coalesce((
$h$;
  l_4b CONSTANT text := $h$      -- 126 (owner 29/11, section 2 "last hour per place"): the last hour written for a place on a side, for the board
      -- to offer it again. Computed from the legs (a dropped leg's note counts: it was written), never stored apart
      'hours', coalesce((
        select jsonb_agg(jsonb_build_object('side', h.side, 'location_id', h.location_id, 'place', lo.name,
                                            'hour', h.hour_note, 'at', h.at) order by h.side, h.location_id)
          from (select distinct on (q.side, q.location_id) q.side, q.location_id, q.hour_note, q.at
                  from (select ps.side, case ps.side when 'ANODOS' then ps.location_id else ds.location_id end as location_id,
                               l.hour_note, coalesce(l.hour_at, l.created_at) as at, l.id
                          from piece_legs l
                          join rt_stops ps on ps.id = l.pickup_stop_id
                          join rt_stops ds on ds.id = l.drop_stop_id
                         where l.hour_note is not null) q
                 order by q.side, q.location_id, q.at desc, q.id desc) h
          left join locations lo on lo.id = h.location_id), '[]'::jsonb),
      'notices', coalesce((
$h$;
  -- plan_h_board_load
  k_1a CONSTANT text := $h$                            else plan_h_dir_side(nor.direction) end = bl.side
$h$;
  k_1b CONSTANT text := $h$                            else coalesce(plan_h_dir_side(nor.direction), plan_h_free_side(vs.shipment_id)) end = bl.side
$h$;
  -- plan_board
  g_1a CONSTANT text := $h$                                       'hour', l.hour_note)
$h$;
  g_1b CONSTANT text := $h$                                       'hour', l.hour_note,
                                       -- 126: a point without an order (from the load board): no client to show
                                       'unordered', vs.order_id is null and vs.nat_order_id is null)
$h$;
  -- ===== END CONSTANTS =====
  c_side CONSTANT text := 'public.plan_h_free_side(bigint)';
  c_free CONSTANT text := 'public.plan_h_board_free(bigint,numeric,text,date,text,text)';
  v_trg0 int; v_trg1 int; v_g record; v_h record; v_new text; v_lang text; p pg_proc%rowtype; v_f text;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('search_path', 'public', true);
  PERFORM set_config('statement_timeout', '10min', true);

  -- ===== PART 0: GUARDS (nothing written before them) =====
  IF to_regprocedure('public.plan_h_notice_with(text,text,text,text[],bigint,bigint,bigint,jsonb,text,text)') IS NULL THEN
    RAISE EXCEPTION '126: 125 has not run (no plan_h_notice_with) - run 125 first';
  END IF;
  IF to_regprocedure(c_free) IS NOT NULL THEN
    RAISE EXCEPTION '126: plan_h_board_free already exists - 126 has run, nothing to do';
  END IF;
  IF to_regprocedure(c_side) IS NOT NULL
     OR EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
                  AND ((table_name = 'shipments' AND column_name = 'unordered') OR (table_name = 'piece_legs' AND column_name = 'hour_at'))) THEN
    RAISE EXCEPTION '126: part of 126 exists without plan_h_board_free - stop, look before running';
  END IF;
  IF (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'shipments_one_parent'
        AND conrelid = 'public.shipments'::regclass) IS DISTINCT FROM 'CHECK ((num_nonnulls(order_id, nat_order_id) = 1))' THEN
    RAISE EXCEPTION '126: shipments_one_parent is not the CHECK 126 was written for - stop';
  END IF;
  FOR v_g IN SELECT * FROM (VALUES
      ('public.plan_board_apply(jsonb,text,text)', m_apply_live),
      ('public.plan_loads_read(date,text)', m_read_live),
      ('public.plan_h_board_load(bigint,text)', m_load_live),
      ('public.plan_board(date,text)', m_board_live),
      ('public.plan_h_resize(bigint,numeric,text,text)', m_resize_live),
      ('public.plan_h_location(bigint)', m_location_live),
      ('public.plan_h_finish()', m_finish_live)) g(sig, m) LOOP
    IF to_regprocedure(v_g.sig) IS NULL
       OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_g.sig)) IS DISTINCT FROM v_g.m THEN
      RAISE EXCEPTION '126: % is not the text 126 was written for (md5 %) - stop', v_g.sig,
        (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_g.sig));
    END IF;
  END LOOP;
  SELECT count(*) INTO v_trg0 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';

  -- ===== PART 1: THE COLUMNS AND THE RULES (principle 4: the base holds them for every path) =====
  ALTER TABLE public.shipments ADD COLUMN unordered boolean NOT NULL DEFAULT false;
  COMMENT ON COLUMN public.shipments.unordered IS
    '126 (owner 29/11, load board section 2): a point without an order, made by a line of the load board; lives only in a load';
  ALTER TABLE public.shipments DROP CONSTRAINT shipments_one_parent;
  ALTER TABLE public.shipments ADD CONSTRAINT shipments_one_parent
    CHECK (num_nonnulls(order_id, nat_order_id) = CASE WHEN unordered THEN 0 ELSE 1 END);
  ALTER TABLE public.shipments ADD CONSTRAINT shipments_unordered_shape
    CHECK (NOT unordered OR (order_stop_id IS NULL AND pallets IS NOT NULL AND board_at IS NOT NULL));
  ALTER TABLE public.piece_legs ADD COLUMN hour_at timestamptz;
  COMMENT ON COLUMN public.piece_legs.hour_at IS
    '126 (load board section 2): when hour_note was written, for "the last hour at this place"';

  -- ===== PART 2: THE HELPERS =====
  -- The side of a point without an order: ANODOS when it goes to the hub, KATHODOS when it comes from it. NULL for
  -- every other point, so coalesce(plan_h_dir_side(...), plan_h_free_side(...)) changes nothing for them.
  CREATE FUNCTION public.plan_h_free_side(p_ship bigint) RETURNS text
    LANGUAGE sql STABLE SET search_path = public AS $f$
  select case when s.dest_location_id = h.id then 'ANODOS' else 'KATHODOS' end
    from shipments s left join locations h on h.is_hub
   where s.id = p_ship and s.unordered
$f$;
  -- A line without an order becomes a point: the place and the hub, the load's day all day (the hour is a note, rule
  -- 10), on the board from birth, one piece. Refused (bad_input, nothing written): a place that is not a live
  -- location, the hub itself, pallets out of 0 < n <= 999 in tenths.
  CREATE FUNCTION public.plan_h_board_free(p_loc bigint, p_pallets numeric, p_side text, p_day date, p_actor text, p_role text)
    RETURNS bigint LANGUAGE plpgsql SET search_path = public AS $f$
declare v_hub bigint; sh shipments%rowtype; pc shipment_pieces%rowtype; v_from timestamptz; v_to timestamptz;
begin
  perform plan_h_location(p_loc);
  select id into v_hub from locations where is_hub;
  if v_hub is null or p_loc = v_hub then perform plan_h_raise('bad_input', 'free:place'); end if;
  if p_side is null or p_side not in ('ANODOS', 'KATHODOS') or p_day is null or not isfinite(p_day) then
    perform plan_h_raise('bad_input', 'free:side|day');
  end if;
  if p_pallets is null or p_pallets <= 0 or p_pallets > 999 or p_pallets <> round(p_pallets, 1) then
    perform plan_h_raise('bad_input', 'free:pallets');
  end if;
  v_from := p_day::timestamp at time zone 'Europe/Athens';
  v_to := (p_day + time '23:59') at time zone 'Europe/Athens';
  insert into shipments (origin_location_id, dest_location_id, pallets, load_from, load_to, deliver_from, deliver_to,
                         unordered, board_at, board_by, created_by)
  values (case p_side when 'ANODOS' then p_loc else v_hub end, case p_side when 'ANODOS' then v_hub else p_loc end,
          p_pallets, v_from, v_to, v_from, v_to, true, now(), p_actor, p_actor)
  returning * into sh;
  perform plan_h_audit(p_actor, p_role, 'create', 'shipments', sh.id::text, null, to_jsonb(sh));
  insert into shipment_pieces (shipment_id, pallets, created_by) values (sh.id, sh.pallets, p_actor) returning * into pc;
  perform plan_h_audit(p_actor, p_role, 'create', 'shipment_pieces', pc.id::text, null, to_jsonb(pc));
  return sh.id;
end
$f$;

  -- ===== PARTS 3-4: THE HUNKS, md5-proven, rights and language kept (124's way) =====
  FOR v_g IN SELECT * FROM (VALUES
      ('public.plan_board_apply(jsonb,text,text)', m_apply_new,
       ARRAY[a_1a, a_2a, a_3a, a_4a, a_5a, a_6a, a_7a, a_8a], ARRAY[a_1b, a_2b, a_3b, a_4b, a_5b, a_6b, a_7b, a_8b]),
      ('public.plan_loads_read(date,text)', m_read_new, ARRAY[l_1a, l_2a, l_3a, l_4a], ARRAY[l_1b, l_2b, l_3b, l_4b]),
      ('public.plan_h_board_load(bigint,text)', m_load_new, ARRAY[k_1a], ARRAY[k_1b]),
      ('public.plan_board(date,text)', m_board_new, ARRAY[g_1a], ARRAY[g_1b])) g(sig, m, a, b) LOOP
    SELECT * INTO p FROM pg_proc WHERE oid = to_regprocedure(v_g.sig);
    SELECT lanname INTO v_lang FROM pg_language WHERE oid = p.prolang;
    IF p.proconfig IS DISTINCT FROM ARRAY['search_path=public'] OR v_lang NOT IN ('plpgsql', 'sql') THEN
      RAISE EXCEPTION '126: % is not a plpgsql/sql function with search_path=public - stop', v_g.sig;
    END IF;
    v_new := p.prosrc;
    FOR v_h IN SELECT * FROM unnest(v_g.a, v_g.b) WITH ORDINALITY h(a, b, k) LOOP
      IF (length(v_new) - length(replace(v_new, v_h.a, ''))) <> length(v_h.a) THEN
        RAISE EXCEPTION '126: hunk % is not in % exactly once - stop', v_h.k, v_g.sig;
      END IF;
      v_new := replace(v_new, v_h.a, v_h.b);
    END LOOP;
    IF md5(v_new) <> v_g.m THEN
      RAISE EXCEPTION '126: the generated text of % is not the one measured (md5 %) - stop', v_g.sig, md5(v_new);
    END IF;
    EXECUTE format('CREATE OR REPLACE FUNCTION public.%I(%s) RETURNS %s LANGUAGE %s %s %s SET search_path = public AS %L',
      p.proname, pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), v_lang,
      CASE p.provolatile WHEN 'i' THEN 'IMMUTABLE' WHEN 's' THEN 'STABLE' ELSE 'VOLATILE' END,
      CASE WHEN p.prosecdef THEN 'SECURITY DEFINER' ELSE 'SECURITY INVOKER' END, v_new);
    IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = p.oid) <> v_g.m
       OR (SELECT proacl::text FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.proacl::text
       OR (SELECT prosecdef FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.prosecdef
       OR (SELECT provolatile FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.provolatile THEN
      RAISE EXCEPTION '126 proof: % does not hold its generated text with its old rights', v_g.sig;
    END IF;
  END LOOP;

  -- ===== PART 5: RIGHTS AND PROOFS =====
  -- born closed (principle 5): the helpers run only inside the definer functions that call them
  FOREACH v_f IN ARRAY ARRAY[c_side, c_free] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', v_f);
    IF has_function_privilege('service_role', v_f, 'EXECUTE') OR has_function_privilege('anon', v_f, 'EXECUTE')
       OR has_function_privilege('authenticated', v_f, 'EXECUTE') THEN
      RAISE EXCEPTION '126 proof: % is callable from outside', v_f;
    END IF;
  END LOOP;
  SELECT count(*) INTO v_trg1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';
  IF v_trg1 <> v_trg0 THEN RAISE EXCEPTION '126: triggers % -> % (B-54 must not move)', v_trg0, v_trg1; END IF;
  PERFORM pg_notify('pgrst', 'reload schema');
  RAISE NOTICE '126 OK: shipments.unordered + CHECKs, piece_legs.hour_at, plan_h_free_side, plan_h_board_free, apply / loads read / board load / board; triggers % (unchanged)', v_trg1;
END $do$;
