-- 125 - NATIONAL LOAD BOARD, WAVE 3: WHAT COMES FROM OUTSIDE (owner 5/12/2026: E6, E7, E8, E10).
-- docs/national-v5/load-board-2026-11-29/BUILD-PROPOSAL.md section 3a, rule 8, section 6 (base C), section 8 (wave 3);
-- docs/DECISION_LOG.md 5/12 "changes from the international desk on a plan that has not left".
-- One rule everywhere, on the board and on the Weekly, for a truck that has not left:
--   E6  the international desk lowers (or raises) the pallets of an order: the plan FOLLOWS the order and the national
--       desk gets a notice. No "-3/23" mark waiting for the dispatcher (owner: "OXI -3. ALLAZEI KAI VGAZEI PROEIDOPOIISI").
--   E8  an order that is deleted (or leaves the national side) leaves its truck by itself, with a notice. No line
--       "without an order" stays behind (owner: "Vgainei + eidopoiisi").
--   E7  "these do not exist" on a point of an international order tells the international dispatcher ("loaded 13 of
--       15"); the order itself does not change (owner: "apla enimeronei ton diethnon dispatcher").
-- What the base did before 125 (read 6/12 on the live texts, SELECT only): plan_h_bridge_recut already follows the
-- order and writes vs_pallets_changed, plan_h_bridge_retire already drops the legs and writes vs_withdrawn. 125 keeps
-- both and changes only what the owner's answers make wrong or what the board cannot read:
--   - a lower count takes FIRST what does not exist, THEN what waits, and only then what a truck carries (before: stock,
--     then trucks, then what waits - so the international's correction after an E7 notice cut the truck and left the
--     struck pallets alive); a higher count goes to a piece that waits (before: onto the first truck), onto a truck only
--     when nothing of the point waits, and never grows what "does not exist" (a struck piece is split, the new pallets
--     wait). A truck changes only when what waits is not enough, and then the notice says by how much;
--   - the notices carry what the board needs to word them without a code (plan_notices.data, below);
--   - E7 is new.
-- DRAFT. The owner runs it in the Supabase SQL editor AFTER 15:00, AFTER 124, with an explicit yes, one step at a time:
--   1. 125_plan_board_from_outside_dryrun.sql   this block + its report, then a deliberate error: NOTHING kept
--   2. 125_plan_board_from_outside.sql          (this file)
--   3. 125_plan_board_from_outside_verify.sql   read-only, one row, every column true
-- No Worker change: GET /plan/loads passes plan_loads_read's answer as it is (the new "notes" / "notices" are extra keys
-- a pre-125 screen never reads), POST /plan/loads/apply already returns notice_ids, and POST /plan/notices/:id/read
-- (every role, 072) marks a notice read. Before 125 runs the board simply shows no notice.
-- ASCII only. ONE DO block = ONE statement: an error anywhere undoes all of it.
--
-- WHAT IT CHANGES (SELECT 6/12: 124 has run; every md5 below measured that day, equal on the PGlite copy)
--   PART 1  plan_notices.data jsonb (NULL on every existing row, catalogue only), CHECK: an object. What a notice is
--           about, for a screen to word it (owner 8/11: messages without codes): the point (shipment_id), the counts,
--           the trips it touched, the order in words when the point itself is gone.
--   PART 2  plan_h_notice_with(...): plan_h_notice + data, one insert, audited. Born closed (definer callers only).
--   PART 3  plan_h_bridge_recut (9 hunks): the order of the cut and of the increase (E6, above), and the notice carries
--           {shipment_id, from, to, on_loads (+ came off trucks, - went onto one), struck (more pallets that stayed
--           "do not exist" because the struck piece could not be split - 0 almost always), rt_ids, trucks (every trip
--           whose share changed: {rt_id, from, to, plate, partner, partner_plates, day})}. A lower count that touched no
--           load writes no notice (coordinator 6/12): the audit keeps the trace.
--   PART 4  plan_h_bridge_retire (3 hunks): before the legs go, the notice's data is read - the order in words
--           (reference, client, side, place, day, pallets), why it left ('deleted' / 'left') and every trip that carried
--           it ({rt_id, pallets}).
--   PART 5  plan_board_apply (2 hunks): E7 - a "gone:" key that changes on a point of an international order writes a
--           notice to the international desk (its Weekly shows it at the order, 092's pencil), with the place and the
--           counts and no code; "these exist after all" (back to 0) writes the notice that cancels it. Its id is in the
--           answer's notice_ids and, apart, in ids.told_intl as {id, gone} (notice_ids also holds other notices of the act).
--   PART 6  plan_loads_read (2 hunks): every point carries "notes" - the unread national notices about it (by its
--           shipment_id when the notice has data, else by its order for the five kinds a pre-125 notice about an order
--           has); the answer carries "notices" - the unread vs_withdrawn notices of points that were on a board load,
--           so the board can say a line left although the point is no longer in the read.
--   PART 7  proofs: rights (the new helper for nobody; the patched functions keep theirs), the trigger count unchanged.
-- RUNTIME: one ALTER TABLE ADD COLUMN + CHECK (a scan of ~100 notices), one function created, four replaced. No view, no
-- trigger, no row. lock_timeout 5s.
-- REVERSE: 125_plan_board_from_outside_rollback.sql (the hunks reversed, md5-proven, the helper and the column dropped:
-- the notices keep their Greek message, only the data the board words them from goes).
-- EXPECTED: NOTICE "125 OK: ..."; then verify: every column true.

DO $do$
DECLARE
  -- ===== CONSTANTS (125) - the dry run, the rollback and verify read this block, never a copy =====
  -- production 6/12 (SELECT md5(prosrc)): the texts 125 patches or calls. Any other text = stop.
  m_recut_live CONSTANT text := '53a6022f8f851641de134cdcf1462d55';
  m_recut_new CONSTANT text := '284dbc92f0c83ff669e44436ed379fea';
  m_retire_live CONSTANT text := 'af362bc81559d49e570fdca5f7c86f2c';
  m_retire_new CONSTANT text := 'a53c8fc0ce990a96fed0358329b8b02c';
  m_apply_live CONSTANT text := '02a08263138d3246b5c8bee3504de355';
  m_apply_new CONSTANT text := '1f186d1d980484d1dc90987d22dcb6e9';
  m_read_live CONSTANT text := 'f203ca03fb83b959091e587ad84cbc5b';
  m_read_new CONSTANT text := 'd0a1749849d42ca43bf1514147949fed';
  m_notice_live CONSTANT text := '879f3396df6c4c730edb27550ff08c6b';
  m_drop_live CONSTANT text := '959888e31eb29710d552cd004127c55f';
  m_split_live CONSTANT text := '1b448c4c99736740219b89ce303e826a';
  m_finish_live CONSTANT text := '59d88ec85661d3ef2ac957aecd0e0fcd';
  -- plan_h_bridge_recut
  r_1a CONSTANT text := $h$  lf record;
begin
$h$;
  r_1b CONSTANT text := $h$  lf record;
  v_cut numeric := 0; v_rts bigint[] := '{}'; v_own bigint[];  -- 125: what trucks lost (+) or took (-), and which trips
  v_grew bigint; v_was numeric; v_hub bigint; v_parts bigint[]; v_struck numeric := 0;  -- 125: the piece that took more
  v_before jsonb; v_after jsonb; v_trucks jsonb := '[]';  -- 125: what each trip carries of the point, before and after
begin
$h$;
  r_2a CONSTANT text := $h$    update shipment_pieces set pallets = v_target where id = lf.piece_id;
$h$;
  r_2b CONSTANT text := $h$    update shipment_pieces set pallets = v_target where id = lf.piece_id;
    -- 125 (owner 5/12, E6): one piece on a truck follows the order; the notice says what the truck lost or took
    select coalesce(array_agg(distinct l.rt_id), '{}') into v_own from piece_legs l where l.piece_id = lf.piece_id and l.deleted_at is null;
    if cardinality(v_own) > 0 then v_cut := lf.pallets - v_target; v_rts := v_own; end if;
    if v_target > lf.pallets then v_grew := lf.piece_id; v_was := lf.pallets; end if;
$h$;
  r_3a CONSTANT text := $h$     order by (select min(s.planned_from) from piece_legs l join rt_stops s on s.id = l.pickup_stop_id
                where l.piece_id = ps.piece_id and l.deleted_at is null) nulls last, ps.piece_id limit 1;
$h$;
  r_3b CONSTANT text := $h$     -- 125 (owner 5/12, E6): more pallets go to a piece that waits when there is one; onto a truck (the earliest
     -- loading, as before) only when nothing of the point waits, and the notice says so; a piece marked "does not exist"
     -- is chosen last - and then split below, it never grows
     order by (select q.not_there_at is null from shipment_pieces q where q.id = ps.piece_id) desc, ps.waiting desc,
              (select min(s.planned_from) from piece_legs l join rt_stops s on s.id = l.pickup_stop_id
                where l.piece_id = ps.piece_id and l.deleted_at is null) nulls last, ps.piece_id limit 1;
$h$;
  r_4a CONSTANT text := $h$    update shipment_pieces set pallets = pallets + (v_target - v_sum) where id = lf.piece_id;
$h$;
  r_4b CONSTANT text := $h$    update shipment_pieces set pallets = pallets + (v_target - v_sum) where id = lf.piece_id;
    select coalesce(array_agg(distinct l.rt_id), '{}') into v_own from piece_legs l where l.piece_id = lf.piece_id and l.deleted_at is null;
    if cardinality(v_own) > 0 then v_cut := v_sum - v_target; v_rts := v_own; end if;
    v_grew := lf.piece_id; v_was := lf.pallets;
$h$;
  r_5a CONSTANT text := $h$               order by ps.is_stock desc,
$h$;
  r_5b CONSTANT text := $h$               -- 125 (owner 5/12, E6 + E7): first what does not exist (the international's correction after an E7
               -- notice takes exactly those), then what waits, then as before (stock, then trucks by the earliest loading):
               -- a truck loses pallets only when what waits is not enough
               order by (select q.not_there_at is not null from shipment_pieces q where q.id = ps.piece_id) desc,
                        ps.waiting desc, ps.is_stock desc,
$h$;
  r_6a CONSTANT text := $h$      v_take := least(v_left, lf.pallets);
$h$;
  r_6b CONSTANT text := $h$      v_take := least(v_left, lf.pallets);
      -- read before its legs may go: a piece with legs is on a truck, what it gives is what the truck loses
      select coalesce(array_agg(distinct l.rt_id), '{}') into v_own from piece_legs l where l.piece_id = lf.piece_id and l.deleted_at is null;
      if cardinality(v_own) > 0 then v_cut := v_cut + v_take; v_rts := v_rts || v_own; end if;
$h$;
  r_7a CONSTANT text := $h$    perform plan_h_notice('natl', 'vs_pallets_changed',
      'zp8gzrTOuc61zrjOvc+Ozr0gzqzOu867zrHOvs61IM+EzrnPgiDPgM6xzrvOrc+EzrXPgiDPhM63z4IgVlMgJXM6ICVzIOKGkiAlcw==',
      array[v_ref, v_sum::text, v_target::text], v_order, null, null, p_actor, p_role);
$h$;
  r_7b CONSTANT text := $h$    -- 125: the data lets the board word it without the code (owner 8/11) and put it on the point's line
    perform plan_h_notice_with('natl', 'vs_pallets_changed',
      'zp8gzrTOuc61zrjOvc+Ozr0gzqzOu867zrHOvs61IM+EzrnPgiDPgM6xzrvOrc+EzrXPgiDPhM63z4IgVlMgJXM6ICVzIOKGkiAlcw==',
      array[v_ref, v_sum::text, v_target::text], v_order, null, null,
      jsonb_build_object('shipment_id', p_sh, 'from', v_sum, 'to', v_target, 'on_loads', v_cut, 'struck', v_struck,
                         'rt_ids', to_jsonb(array(select distinct x from unnest(v_rts) x order by x)), 'trucks', v_trucks),
      p_actor, p_role);
$h$;
  r_8a CONSTANT text := $h$  if not plan_h_bridge_executed(p_sh) then
$h$;
  r_8b CONSTANT text := $h$  -- 125 (owner 5/12, E6 + E7): pallets the national desk marked "do not exist" never grow. When the piece that took
  -- more is struck (every piece of the point is: a struck piece is chosen last), the new pallets wait in a piece of their
  -- own, split off it; the old count stays struck. The split needs what plan_h_board_split needs (the piece waits, at its
  -- point or at the hub); where it cannot be, the piece stays grown and struck and the notice says so ('struck') - never a
  -- refusal of the international's save
  if v_grew is not null and exists (select 1 from shipment_pieces q where q.id = v_grew and q.not_there_at is not null) then
    select id into v_hub from locations where is_hub;
    if v_was > 0 and exists (select 1 from v_piece_state ps where ps.piece_id = v_grew and ps.waiting
                               and (ps.position_location_id is not distinct from v_hub
                                    or not exists (select 1 from v_piece_pos pp where pp.piece_id = v_grew and pp.eff_last_leg_id is not null))) then
      v_parts := plan_h_board_split(v_grew, v_was, p_actor, p_role);
      update shipment_pieces set not_there_at = null, not_there_by = null where id = v_parts[2];
      perform plan_h_audit(p_actor, p_role, 'update', 'shipment_pieces', v_parts[2]::text,
                           jsonb_build_object('not_there', true), jsonb_build_object('not_there', false));
    else
      v_struck := v_target - v_sum;
    end if;
  end if;
  -- 125 (coordinator 6/12, (a)): every trip whose share of the point changed, for the notice to say which truck and by how
  -- much ("KZH-1234, Pem 10/12: 23 -> 20"): the plate, the partner, the day it loads the point, before -> after
  select coalesce(jsonb_object_agg(d.rt_id::text, d.n), '{}') into v_after
    from (select q.rt_id, sum(q.pallets) as n
            from (select distinct l.rt_id, sp.id, sp.pallets from piece_legs l
                    join shipment_pieces sp on sp.id = l.piece_id and sp.deleted_at is null
                   where sp.shipment_id = p_sh and l.deleted_at is null) q group by q.rt_id) d;
  select coalesce(jsonb_agg(jsonb_build_object('rt_id', b.key::bigint, 'from', (b.value->>'n')::numeric,
                                               'to', coalesce((v_after->>b.key)::numeric, 0), 'plate', tr.license_plate,
                                               'partner', pa.company_name, 'partner_plates', r.partner_plates,
                                               'day', coalesce(b.value->>'day', r.date_start::text))
                            order by coalesce(b.value->>'day', r.date_start::text) nulls last, b.key::bigint), '[]')
    into v_trucks
    from jsonb_each(v_before) b
    left join ct_round_trips r on r.id = b.key::bigint
    left join trucks tr on tr.id = r.truck_id
    left join partners pa on pa.id = r.partner_id
   where (b.value->>'n')::numeric is distinct from coalesce((v_after->>b.key)::numeric, 0);
  -- 125 (coordinator 6/12, (b)): a lower count that took only what does not exist or what waits changed no load: no notice
  -- to the national desk (the audit rows above keep the trace). A higher count always says where the pallets went (E6)
  if not plan_h_bridge_executed(p_sh) and (v_target > v_sum or jsonb_array_length(v_trucks) > 0) then
$h$;
  r_9a CONSTANT text := $h$  if v_sum = v_target then return; end if;
$h$;
  r_9b CONSTANT text := $h$  if v_sum = v_target then return; end if;
  -- 125 (coordinator 6/12, (a)): what each trip carries of the point before the change, and the Athens day it loads it there
  select coalesce(jsonb_object_agg(d.rt_id::text, jsonb_build_object('n', d.n, 'day', d.day)), '{}') into v_before
    from (select q.rt_id, sum(q.pallets) as n,
                 (select (min(s.planned_from) at time zone 'Europe/Athens')::date
                    from piece_legs l2 join shipment_pieces p2 on p2.id = l2.piece_id and p2.deleted_at is null
                    join rt_stops s on s.id = l2.pickup_stop_id
                   where p2.shipment_id = p_sh and l2.rt_id = q.rt_id and l2.deleted_at is null) as day
            from (select distinct l.rt_id, sp.id, sp.pallets from piece_legs l
                    join shipment_pieces sp on sp.id = l.piece_id and sp.deleted_at is null
                   where sp.shipment_id = p_sh and l.deleted_at is null) q group by q.rt_id) d;
$h$;
  -- plan_h_bridge_retire
  t_1a CONSTANT text := $h$declare s shipments%rowtype; v_live boolean; v_ref text; v_legs bigint[]; x record;
$h$;
  t_1b CONSTANT text := $h$declare s shipments%rowtype; v_live boolean; v_ref text; v_legs bigint[]; x record; v_data jsonb;
$h$;
  t_2a CONSTANT text := $h$  select coalesce(array_agg(l.id order by l.id), '{}') into v_legs
$h$;
  t_2b CONSTANT text := $h$  -- 125 (owner 5/12, E8 "it goes + a notice"): what a screen needs to say it once the point is gone - the order in
  -- words, every trip that carried it ({rt_id, pallets}, each piece once per trip) - read BEFORE the legs go - and why:
  -- 'deleted' (its stop or its order is deleted or gone) or 'left' (it changed so that it no longer goes through the hub:
  -- switch off, 0 pallets, the stop moved to another order), so the words never claim a deletion that did not happen
  select jsonb_build_object('shipment_id', p_sh, 'reference', vs.reference, 'client', cl.company_name,
           'why', case when exists (select 1 from order_stops os join orders o on o.id = os.order_id
                                     where os.id = s.order_stop_id and os.deleted_at is null and o.deleted_at is null)
                       then 'left' else 'deleted' end,
           'side', case vs.kind when 'vs_export' then 'ANODOS' else 'KATHODOS' end,
           'place', case vs.kind when 'vs_export' then lf.name else lt.name end,
           'day', case vs.kind when 'vs_export' then vs.nat_ready_day else vs.nat_due_day end, 'pallets', vs.pallets,
           'loads', coalesce((select jsonb_agg(jsonb_build_object('rt_id', q.rt_id, 'pallets', q.n) order by q.rt_id)
                                from (select d.rt_id, sum(d.pallets) as n
                                        from (select distinct l.rt_id, sp.id, sp.pallets from piece_legs l
                                                join shipment_pieces sp on sp.id = l.piece_id and sp.deleted_at is null
                                               where sp.shipment_id = p_sh and l.deleted_at is null) d
                                       group by d.rt_id) q), '[]'::jsonb))
    into v_data
    from v_shipments vs
    left join clients cl on cl.id = vs.client_id
    left join locations lf on lf.id = vs.nat_from_location_id
    left join locations lt on lt.id = vs.nat_to_location_id
   where vs.shipment_id = p_sh;
  select coalesce(array_agg(l.id order by l.id), '{}') into v_legs
$h$;
  t_3a CONSTANT text := $h$  perform plan_h_notice('natl', 'vs_withdrawn',
    'zpcgVlMgJXMgzrLOs86uzrrOtSDOsc+Az4wgz4TOsSDOtc64zr3Ouc66zqwgKCVzKTogz4TOsSDOus6/zrzOvM6sz4TOuc6xIM+EzrfPgiDOsc+Azr/Pg8+Nz4HOuM63zrrOsc69',
    array[v_ref, p_reason], s.order_id, null, null, p_actor, p_role);
$h$;
  t_3b CONSTANT text := $h$  perform plan_h_notice_with('natl', 'vs_withdrawn',
    'zpcgVlMgJXMgzrLOs86uzrrOtSDOsc+Az4wgz4TOsSDOtc64zr3Ouc66zqwgKCVzKTogz4TOsSDOus6/zrzOvM6sz4TOuc6xIM+EzrfPgiDOsc+Azr/Pg8+Nz4HOuM63zrrOsc69',
    array[v_ref, p_reason], s.order_id, null, null, v_data, p_actor, p_role);
$h$;
  -- plan_board_apply
  a_1a CONSTANT text := $h$  v_ans := plan_h_ok('plan_board_apply', jsonb_build_object('loads', v_loads, 'new', v_newmap), v_warn, v_notices);
$h$;
  a_1b CONSTANT text := $h$  -- 13. 125 (owner 5/12, E7): "these do not exist" on a point of an international order tells the international
  -- dispatcher, in the place and the counts (no code: its Weekly shows the notice at the order); the order does not
  -- change - he corrects it himself. Back to none: the notice that cancels the last one.
  for L in select value from jsonb_array_elements(v_l) x where (x.value->>'gone')::boolean
                                                          and (x.value->>'set')::numeric <> (x.value->>'exp')::numeric loop
    for v_x in select vs.order_id, vs.kind, vs.pallets,
                      coalesce(case vs.kind when 'vs_export' then lf.name else lt.name end, '-') as place
                 from v_shipments vs
                 left join locations lf on lf.id = vs.nat_from_location_id
                 left join locations lt on lt.id = vs.nat_to_location_id
                where vs.shipment_id = (L->>'ship')::bigint and vs.order_id is not null
                  and vs.kind in ('vs_export', 'vs_import') and vs.pallets is not null loop
      v_pid := plan_h_notice_with('intl', 'board_not_there',
        case when (L->>'set')::numeric > 0 and v_x.kind = 'vs_export'
               -- "Ethnika, fortosi %s: fortothikan %s apo %s paletes, %s den yparchoun. An ischyei, diorthose tin paraggelia."
               then 'zpXOuM69zrnOus6sLCDPhs+Mz4HPhM+Jz4POtyAlczogz4bOv8+Bz4TPjs64zrfOus6xzr0gJXMgzrHPgM+MICVzIM+AzrHOu86tz4TOtc+CLCAlcyDOtM61zr0gz4XPgM6sz4HPh86/z4XOvS4gzpHOvSDOuc+Dz4fPjc61zrksIM60zrnPjM+BzrjPic+DzrUgz4TOt869IM+AzrHPgc6xzrPOs861zrvOr86xLg=='
             when (L->>'set')::numeric > 0
               -- "Ethnika, paradosi %s: sti Veroia vrethikan %s apo %s paletes, %s den yparchoun. An ischyei, diorthose tin paraggelia."
               then 'zpXOuM69zrnOus6sLCDPgM6xz4HOrM60zr/Pg863ICVzOiDPg8+EzrcgzpLOrc+Bzr/Ouc6xIM6yz4HOrc64zrfOus6xzr0gJXMgzrHPgM+MICVzIM+AzrHOu86tz4TOtc+CLCAlcyDOtM61zr0gz4XPgM6sz4HPh86/z4XOvS4gzpHOvSDOuc+Dz4fPjc61zrksIM60zrnPjM+BzrjPic+DzrUgz4TOt869IM+AzrHPgc6xzrPOs861zrvOr86xLg=='
             when v_x.kind = 'vs_export'
               -- "Ethnika, fortosi %s: vrethikan kai oi %s paletes. I proigoumeni eidopoiisi gia <<den yparchoun>> den ischyei."
               then 'zpXOuM69zrnOus6sLCDPhs+Mz4HPhM+Jz4POtyAlczogzrLPgc6tzrjOt866zrHOvSDOus6xzrkgzr/OuSAlcyDPgM6xzrvOrc+EzrXPgi4gzpcgz4DPgc6/zrfOs86/z43OvM61zr3OtyDOtc65zrTOv8+Azr/Or863z4POtyDOs865zrEgwqvOtM61zr0gz4XPgM6sz4HPh86/z4XOvcK7IM60zrXOvSDOuc+Dz4fPjc61zrku'
             -- "Ethnika, paradosi %s: vrethikan kai oi %s paletes sti Veroia. I proigoumeni eidopoiisi gia <<den yparchoun>> den ischyei."
             else 'zpXOuM69zrnOus6sLCDPgM6xz4HOrM60zr/Pg863ICVzOiDOss+Bzq3OuM63zrrOsc69IM66zrHOuSDOv865ICVzIM+AzrHOu86tz4TOtc+CIM+Dz4TOtyDOks6tz4HOv865zrEuIM6XIM+Az4HOv863zrPOv8+NzrzOtc69zrcgzrXOuc60zr/PgM6/zq/Ot8+DzrcgzrPOuc6xIMKrzrTOtc69IM+Fz4DOrM+Bz4fOv8+Fzr3CuyDOtM61zr0gzrnPg8+Hz43Otc65Lg==' end,
        case when (L->>'set')::numeric > 0
             then array[v_x.place, (v_x.pallets - (L->>'set')::numeric)::text, v_x.pallets::text, (L->>'set')::text]
             else array[v_x.place, v_x.pallets::text] end,
        v_x.order_id, null, null,
        jsonb_build_object('shipment_id', (L->>'ship')::bigint, 'pallets', v_x.pallets,
                           'not_there', (L->>'set')::numeric, 'was', (L->>'exp')::numeric), p_actor, p_role);
      v_notices := v_notices || to_jsonb(v_pid);
      v_told := v_told || jsonb_build_object('id', v_pid, 'gone', (L->>'set')::numeric > 0);
    end loop;
  end loop;

  -- told_intl: the E7 notices apart from the others in notice_ids (a load's new day writes its own, plan_h_vs_follow),
  -- so the board says "the international dispatcher was told" only when he was, and what: {id, gone} - gone false is
  -- the notice that cancels ("found after all")
  v_ans := plan_h_ok('plan_board_apply', jsonb_build_object('loads', v_loads, 'new', v_newmap, 'told_intl', v_told), v_warn, v_notices);
$h$;
  a_2a CONSTANT text := $h$  v_specs jsonb; v_t jsonb; v_put jsonb; v_warn jsonb := '[]'; v_notices jsonb := '[]'; v_loads jsonb := '{}';
$h$;
  a_2b CONSTANT text := $h$  v_specs jsonb; v_t jsonb; v_put jsonb; v_warn jsonb := '[]'; v_notices jsonb := '[]'; v_loads jsonb := '{}';
  v_told jsonb := '[]';  -- 125 (E7): the notices to the international desk this act wrote, [{id, gone}]
$h$;
  -- plan_loads_read
  l_1a CONSTANT text := $h$                 'board_at', pc.board_at, 'board_by', pc.board_by)
$h$;
  l_1b CONSTANT text := $h$                 'board_at', pc.board_at, 'board_by', pc.board_by,
                 -- 125 (owner 5/12, E6 / E8 "a notice, and on the board"): what the national desk has not read about this
                 -- point, for its line's sign. By the point when the notice says it (125's data), else - a notice from
                 -- before 125 - by its order, for the kinds that are about an order's own pallets / day / place
                 'notes', coalesce((
                   select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'at', n.created_at, 'by', n.created_by,
                                                       'data', n.data) order by n.created_at, n.id)
                     from plan_notices n
                    where n.to_desk = 'natl' and n.read_at is null
                      and case when n.data ? 'shipment_id' then (n.data->>'shipment_id')::bigint = pc.shipment_id
                               else n.kind in ('vs_pallets_changed', 'vs_place_changed', 'vs_day_moved', 'vs_day_moved_kept',
                                               'vs_changed_after_execution')
                                    and (n.order_id = pc.order_id or n.nat_order_id = pc.nat_order_id) end), '[]'::jsonb))
$h$;
  l_2a CONSTANT text := $h$      'loads', coalesce((
        select jsonb_agg(x.j order by x.day nulls last, x.rt_id, x.side)
$h$;
  l_2b CONSTANT text := $h$      -- 125 (owner 5/12, E8): a point that left while it was on a board load is no longer in "points"; the notice that
      -- says so stays here, unread, until someone marks it (POST /plan/notices/:id/read)
      'notices', coalesce((
        select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'at', n.created_at, 'by', n.created_by, 'data', n.data)
                         order by n.created_at, n.id)
          from plan_notices n
         where n.to_desk = 'natl' and n.read_at is null and n.kind = 'vs_withdrawn'
           and jsonb_typeof(n.data->'loads') = 'array'
           and exists (select 1 from jsonb_array_elements(n.data->'loads') e
                         join plan_board_loads bl on bl.rt_id = (e->>'rt_id')::bigint)), '[]'::jsonb),
      'loads', coalesce((
        select jsonb_agg(x.j order by x.day nulls last, x.rt_id, x.side)
$h$;
  -- ===== END CONSTANTS =====
  c_helper CONSTANT text := 'public.plan_h_notice_with(text,text,text,text[],bigint,bigint,bigint,jsonb,text,text)';
  v_trg0 int; v_trg1 int; v_g record; v_h record; v_new text; v_lang text; p pg_proc%rowtype;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('search_path', 'public', true);
  PERFORM set_config('statement_timeout', '10min', true);

  -- ===== PART 0: GUARDS (nothing written before them) =====
  IF to_regprocedure('public.plan_board_unjoin(jsonb,text,text)') IS NULL THEN
    RAISE EXCEPTION '125: 124 has not run (no plan_board_unjoin) - run 124 first';
  END IF;
  IF to_regprocedure(c_helper) IS NOT NULL THEN
    RAISE EXCEPTION '125: plan_h_notice_with already exists - 125 has run, nothing to do';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'plan_notices' AND column_name = 'data') THEN
    RAISE EXCEPTION '125: plan_notices.data exists without plan_h_notice_with - stop, look before running';
  END IF;
  FOR v_g IN SELECT * FROM (VALUES
      ('public.plan_h_bridge_recut(bigint,text,text,text)', m_recut_live),
      ('public.plan_h_bridge_retire(bigint,text,text,text)', m_retire_live),
      ('public.plan_board_apply(jsonb,text,text)', m_apply_live),
      ('public.plan_loads_read(date,text)', m_read_live),
      ('public.plan_h_notice(text,text,text,text[],bigint,bigint,bigint,text,text)', m_notice_live),
      ('public.plan_h_bridge_drop(bigint[],text,text,text)', m_drop_live),
      ('public.plan_h_board_split(bigint,numeric,text,text)', m_split_live),
      ('public.plan_h_finish()', m_finish_live)) g(sig, m) LOOP
    IF to_regprocedure(v_g.sig) IS NULL
       OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_g.sig)) IS DISTINCT FROM v_g.m THEN
      RAISE EXCEPTION '125: % is not the text 125 was written for (md5 %) - stop', v_g.sig,
        (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_g.sig));
    END IF;
  END LOOP;
  SELECT count(*) INTO v_trg0 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';

  -- ===== PART 1: THE COLUMN =====
  ALTER TABLE public.plan_notices ADD COLUMN data jsonb;
  ALTER TABLE public.plan_notices ADD CONSTRAINT plan_notices_data_object CHECK (data IS NULL OR jsonb_typeof(data) = 'object');
  COMMENT ON COLUMN public.plan_notices.data IS
    '125 (owner 5/12 E6/E7/E8): what the notice is about, for a screen to word it without a code (shipment_id, counts, trips, the order in words)';

  -- ===== PART 2: THE HELPER =====
  -- plan_h_notice with the data, in the same insert (one row, one audit). Its callers are definer functions (the
  -- bridge triggers, plan_board_apply): nobody else executes it.
  CREATE FUNCTION public.plan_h_notice_with(p_desk text, p_kind text, p_tpl_b64 text, p_args text[], p_order bigint,
                                            p_nat_order bigint, p_rt bigint, p_data jsonb, p_actor text, p_role text)
    RETURNS bigint LANGUAGE plpgsql SET search_path = public AS $f$
declare n plan_notices%rowtype;
begin
  -- decision 25 (as plan_h_notice): the base writes the Greek text, so every desk reads the same words
  insert into plan_notices (to_desk, kind, message, order_id, nat_order_id, rt_id, created_by, data)
  values (p_desk, p_kind, format(convert_from(decode(p_tpl_b64, 'base64'), 'UTF8'), variadic p_args),
          p_order, p_nat_order, p_rt, p_actor, p_data) returning * into n;
  perform plan_h_audit(p_actor, p_role, 'create', 'plan_notices', n.id::text, null, to_jsonb(n));
  return n.id;
end
$f$;

  -- ===== PARTS 3-6: THE HUNKS, md5-proven, rights kept (124's way) =====
  FOR v_g IN SELECT * FROM (VALUES
      ('public.plan_h_bridge_recut(bigint,text,text,text)', m_recut_new,
       ARRAY[r_1a, r_2a, r_3a, r_4a, r_5a, r_6a, r_7a, r_8a, r_9a], ARRAY[r_1b, r_2b, r_3b, r_4b, r_5b, r_6b, r_7b, r_8b, r_9b]),
      ('public.plan_h_bridge_retire(bigint,text,text,text)', m_retire_new,
       ARRAY[t_1a, t_2a, t_3a], ARRAY[t_1b, t_2b, t_3b]),
      ('public.plan_board_apply(jsonb,text,text)', m_apply_new, ARRAY[a_1a, a_2a], ARRAY[a_1b, a_2b]),
      ('public.plan_loads_read(date,text)', m_read_new, ARRAY[l_1a, l_2a], ARRAY[l_1b, l_2b])) g(sig, m, a, b) LOOP
    SELECT * INTO p FROM pg_proc WHERE oid = to_regprocedure(v_g.sig);
    SELECT lanname INTO v_lang FROM pg_language WHERE oid = p.prolang;
    IF p.proconfig IS DISTINCT FROM ARRAY['search_path=public'] OR v_lang <> 'plpgsql' THEN
      RAISE EXCEPTION '125: % is not a plpgsql function with search_path=public - stop', v_g.sig;
    END IF;
    v_new := p.prosrc;
    FOR v_h IN SELECT * FROM unnest(v_g.a, v_g.b) WITH ORDINALITY h(a, b, k) LOOP
      IF (length(v_new) - length(replace(v_new, v_h.a, ''))) <> length(v_h.a) THEN
        RAISE EXCEPTION '125: hunk % is not in % exactly once - stop', v_h.k, v_g.sig;
      END IF;
      v_new := replace(v_new, v_h.a, v_h.b);
    END LOOP;
    IF md5(v_new) <> v_g.m THEN
      RAISE EXCEPTION '125: the generated text of % is not the one measured (md5 %) - stop', v_g.sig, md5(v_new);
    END IF;
    EXECUTE format('CREATE OR REPLACE FUNCTION public.%I(%s) RETURNS %s LANGUAGE plpgsql %s %s SET search_path = public AS %L',
      p.proname, pg_get_function_arguments(p.oid), pg_get_function_result(p.oid),
      CASE p.provolatile WHEN 'i' THEN 'IMMUTABLE' WHEN 's' THEN 'STABLE' ELSE 'VOLATILE' END,
      CASE WHEN p.prosecdef THEN 'SECURITY DEFINER' ELSE 'SECURITY INVOKER' END, v_new);
    IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = p.oid) <> v_g.m
       OR (SELECT proacl::text FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.proacl::text
       OR (SELECT prosecdef FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.prosecdef
       OR (SELECT provolatile FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.provolatile THEN
      RAISE EXCEPTION '125 proof: % does not hold its generated text with its old rights', v_g.sig;
    END IF;
  END LOOP;

  -- ===== PART 7: RIGHTS AND PROOFS =====
  -- born closed (principle 5): the helper runs only inside the definer functions that call it
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', c_helper);
  IF has_function_privilege('service_role', c_helper, 'EXECUTE') OR has_function_privilege('anon', c_helper, 'EXECUTE')
     OR has_function_privilege('authenticated', c_helper, 'EXECUTE') THEN
    RAISE EXCEPTION '125 proof: plan_h_notice_with is callable from outside';
  END IF;
  SELECT count(*) INTO v_trg1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';
  IF v_trg1 <> v_trg0 THEN RAISE EXCEPTION '125: triggers % -> % (B-54 must not move)', v_trg0, v_trg1; END IF;
  PERFORM pg_notify('pgrst', 'reload schema');
  RAISE NOTICE '125 OK: plan_notices.data, plan_h_notice_with, recut (E6) / retire (E8) / apply (E7) / loads read (notes); triggers % (unchanged)', v_trg1;
END $do$;
