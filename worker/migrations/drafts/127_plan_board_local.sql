-- 127 - NATIONAL LOAD BOARD: "LOCAL" MEANS THE LOCAL PANEL AND A TOPIKO PAYROLL LINE (owner 6/12).
-- docs/national-v5/load-board-2026-11-29/BUILD-PROPOSAL.md section 2 (the row "Local"), DECISION_LOG 2026-12-06.
-- The owner, in his words: "if you mark it local, it goes to the local panel of the Weekly National, a panel apart
-- from the long-haul trips, and it is written as a payroll line on the local." And (6/12): both directions; "if a load
-- is local, it is not on the long-haul board" - no truck is ever given to it there; to give it one the dispatcher
-- first takes "Local" off, its local loadings are cancelled and it goes back to "to assign".
-- Before 127 "Local" was a flag only (plan_board_loads.local, 121/123): nothing read it. 127 gives it its meaning
-- with the mechanism that already pays a local driver (072 B6 + 095 + 060), no new money logic:
--   - plan_board_local_assign(p, actor, role) (POST /plan/loads/local): a local driver (and his truck, his trailer)
--     for a local load, in ONE transaction: one nat_loading per stop of the side that loads something (ANODOS: the
--     suppliers; KATHODOS: the hub), each through plan_local_loading itself (its rules, its audit, its day). The
--     TOPIKO line is written by the existing sync (060 dl_local_day_sync): one per driver and day, NO amount -
--     accounting writes it, as on every TOPIKO line since 5/10. A second call with another driver ("Change") cancels
--     what differs and writes the new; {cancel: true} cancels them all.
--   - "Local" taken off, from either side (owner 6/12: the board's sheet unticks it, the Weekly's local panel has
--     "Se makrino" - POST /plan/loads/local {local: false}), goes through ONE helper (plan_h_board_local_set): its
--     loadings are cancelled in the same act (060: a TOPIKO line without amounts goes, one with amounts goes to
--     accounting's review, B-08), the load is back in "to assign" of the long-haul board, and the answer says it
--     (board_local_off, with the local drivers' names). A local load taken apart, or one that stays but lost a stop in
--     the act: those loadings go too.
--   - a vehicle given to a local load from another path (the API, a join of 124) is saved - corrective moves are
--     written (owner 15/11) - and said by plan_rt_update (board_local_vehicle, in the preview and in the answer);
--     the new monitoring check B-66 keeps it red until it is settled (two payroll lines for one transport).
--   - the cancel of one loading lives in ONE helper (plan_h_local_cancel): plan_local_loading's own cancel uses it.
-- DRAFT. The owner runs it in the Supabase SQL editor AFTER 15:00, AFTER 126, with an explicit yes, one step at a time:
--   1. 127_plan_board_local_dryrun.sql   this block + its report, then a deliberate error: NOTHING kept
--   2. 127_plan_board_local.sql          (this file)
--   3. 127_plan_board_local_verify.sql   read-only, one row, every column true
--   then the Worker with POST /plan/loads/local (its guard flag --llocal 1). The Weekly's local panel draws its "assign" as soon
--   as the front end is merged; until the Worker is deployed it answers 404 no_route, and until 127 runs 503
--   schema_behind, each said on the page in Greek - nothing is written.
-- ASCII only. ONE DO block = ONE statement: an error anywhere undoes all of it.
--
-- WHAT IT CHANGES (SELECT 6/12: 126 not run yet - its texts below measured on the PGlite copy with 126 applied;
-- plan_local_loading, plan_rt_update, dl_local_day_sync equal in production and on the copy)
--   PART 1  plan_h_local_cancel(bigint,text,text): cancels one live loading, audited, with decision 33's warning;
--           plan_h_board_local_off(bigint,text,text,text,text): cancels the loadings of a side (all, or only those
--           whose stop went), with board_local_off; plan_h_board_local_set(bigint,text,boolean,text,text): "Local" on
--           or off, audited, off = the loadings go (the ONE way, for the board and the Weekly). Born closed.
--   PART 2  plan_board_local_assign(jsonb,text,text): SECURITY DEFINER, service_role only.
--   PART 3  plan_local_loading (1 hunk): its cancel through the helper. plan_board_apply (1 hunk): "Local" off, a
--           stop gone, a load taken apart. plan_rt_update (1 hunk): board_local_vehicle.
--   PART 4  monitoring check B-66 (text generated from tms-auditor/checks/B-66.sql), proven to run as the auditor.
--   PART 5  proofs: rights, the trigger count unchanged (B-54).
-- RUNTIME: four functions created, three replaced, one catalog row. No table, no column, no trigger, no data row.
-- REVERSE: 127_plan_board_local_rollback.sql (hunks reversed md5-proven, the four functions dropped, B-66 out).
-- The loadings and TOPIKO lines written meanwhile stay: they are the 072/060 rows every local loading is.
-- EXPECTED: NOTICE "127 OK: ..."; then verify: every column true.

DO $do$
DECLARE
  -- ===== CONSTANTS (127) - the dry run, the rollback and verify read this block, never a copy =====
  -- the texts 127 patches or relies on (production 6/12 + the PGlite copy after 126). Any other text = stop.
  m_local_live CONSTANT text := '32447e628bbe27c725172ba19b9f17ea';
  m_local_new CONSTANT text := '83a0738fcf492d1c037635433951546a';
  m_apply_live CONSTANT text := '030cbefd2f82f79cb5909400104fca85';
  m_apply_new CONSTANT text := 'c16d116af58f98991c4e555f9d030655';
  m_rtupd_live CONSTANT text := '0cb5ea0990d6f0d3ff36e2caf388521d';
  m_rtupd_new CONSTANT text := '1ce2193e371f5fe70981cbf93476edff';
  m_daysync_live CONSTANT text := '151dab06e2676f3c8885d7298d0ac6af';
  m_ctx_live CONSTANT text := '3977cf1c3284b0d776384b045de95c36';
  m_finish_live CONSTANT text := '59d88ec85661d3ef2ac957aecd0e0fcd';
  -- plan_local_loading
  c_1a CONSTANT text := $h$    -- decision 33: cancelling a loading whose TOPIKO line already has amounts sends that line to accounting's
    -- review (060, B-08): said in the answer, never silent
    select coalesce(jsonb_agg(jsonb_build_object('code', 'local_payroll_review', 'dl_entry_id', e.id,
                                                 'local_move_id', v_lm)), '[]'::jsonb)
      into v_warn from dl_entries e
     where e.driver_id = lm.driver_id and e.entry_date = lm.move_date and e.local_move_id is not null
       and e.deleted_at is null and (e.trip_value is not null or e.advance is not null or e.expenses is not null);
    v_old := to_jsonb(lm);
    update local_moves set status = 'Cancelled' where id = v_lm;
    perform plan_h_audit(p_actor, p_role, 'update', 'local_moves', v_lm::text, v_old,
                         (select to_jsonb(m) from local_moves m where m.id = v_lm));
$h$;
  c_1b CONSTANT text := $h$    -- 127: the cancel, its audit and decision 33's review warning (a TOPIKO line with amounts goes to
    -- accounting's review, 060, B-08) live in ONE helper, shared with the load board's "Local": two copies of "a cancel
    -- tells accounting" would drift (principle 3)
    v_warn := plan_h_local_cancel(v_lm, p_actor, p_role);
$h$;
  -- plan_board_apply
  a_1a CONSTANT text := $h$      update plan_board_loads set local = not v_y.local where rt_id = v_rt and side = v_side;
      perform plan_h_audit(p_actor, p_role, 'update', 'plan_board_loads', v_rt || ':' || v_side,
                           jsonb_build_object('local', v_y.local), jsonb_build_object('local', not v_y.local));
    end loop;
  end loop;

  -- 11. a stop that lost its last leg in this act goes (decision 4)
  perform plan_h_stops_sweep(v_stops, 'board', p_actor, p_role);
$h$;
  a_1b CONSTANT text := $h$      -- 127 (owner 6/12): "Local" on or off through the ONE helper the Weekly's "Se makrino" calls too (POST
      -- /plan/loads/local {local: false}) - two ways back to the long-haul board would drift (principle 3). Off = the
      -- local driver's loadings are cancelled in this act (060: a TOPIKO line without amounts goes, one with amounts
      -- goes to accounting's review, B-08) and the answer says it (board_local_off), never silent
      v_warn := v_warn || plan_h_board_local_set(v_rt, v_side, not v_y.local, p_actor, p_role);
    end loop;
  end loop;

  -- 11. a stop that lost its last leg in this act goes (decision 4)
  -- 127: BEFORE the sweep, in a local load: the loading of a stop that no longer loads anything is cancelled
  -- through the one helper, so the answer says it (board_local_off, and decision 33's review warning when its TOPIKO
  -- line has amounts) - a stop taken out of a load that stays ('stop'), every stop of a load taken apart ('apart').
  -- The sweep would delete them too (072), but silently: a local driver is never paid for a place the load no
  -- longer visits, and the dispatcher hears that his loading went
  for L in select value from jsonb_array_elements(v_l) x where not (x.value->>'gone')::boolean
                                                          and jsonb_typeof(x.value->'set') in ('object', 'null')
                                                          and x.value->>'rt' is not null loop
    if exists (select 1 from plan_board_loads bl where bl.rt_id = (L->>'rt')::bigint and bl.side = L->>'side' and bl.local) then
      v_warn := v_warn || plan_h_board_local_off((L->>'rt')::bigint, L->>'side',
                                                 case jsonb_typeof(L->'set') when 'null' then 'apart' else 'stop' end,
                                                 p_actor, p_role);
    end if;
  end loop;
  perform plan_h_stops_sweep(v_stops, 'board', p_actor, p_role);
$h$;
  -- plan_rt_update
  u_1a CONSTANT text := $h$    v_warn := v_warn || plan_h_side_warn(v_rt);
$h$;
  u_1b CONSTANT text := $h$    v_warn := v_warn || plan_h_side_warn(v_rt);
    -- 127 (owner 6/12: "a local load is not on the long-haul board"): the screen never gives a vehicle to a local
    -- load; one given from another path (the API, a join) is saved - corrective moves are written (owner 15/11) - and
    -- said here, in the preview and in the answer. B-66 keeps it red until the dispatcher settles it
    if r2.truck_id is not null or r2.driver_id is not null or r2.trip_type = 'PARTNER' then
      v_warn := v_warn || coalesce((select jsonb_agg(jsonb_build_object('code', 'board_local_vehicle', 'rt_id', v_rt,
                                                                        'side', bl.side) order by bl.side)
                                      from plan_board_loads bl where bl.rt_id = v_rt and bl.local), '[]'::jsonb);
    end if;
$h$;
  -- ===== END CONSTANTS =====
  c_cancel CONSTANT text := 'public.plan_h_local_cancel(bigint,text,text)';
  c_off CONSTANT text := 'public.plan_h_board_local_off(bigint,text,text,text,text)';
  c_set CONSTANT text := 'public.plan_h_board_local_set(bigint,text,boolean,text,text)';
  c_act CONSTANT text := 'public.plan_board_local_assign(jsonb,text,text)';
  v_trg0 int; v_trg1 int; v_g record; v_h record; v_new text; v_lang text; p pg_proc%rowtype; v_f text;
  v_k int; v_v numeric; v_sql text; v_ids text; v_a text[];
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('search_path', 'public', true);
  PERFORM set_config('statement_timeout', '10min', true);

  -- ===== PART 0: GUARDS (nothing written before them) =====
  IF to_regprocedure('public.plan_h_board_free(bigint,numeric,text,date,text,text)') IS NULL THEN
    RAISE EXCEPTION '127: 126 has not run (no plan_h_board_free) - run 126 first';
  END IF;
  IF to_regprocedure(c_act) IS NOT NULL THEN
    RAISE EXCEPTION '127: plan_board_local_assign already exists - 127 has run, nothing to do';
  END IF;
  IF to_regprocedure(c_cancel) IS NOT NULL OR to_regprocedure(c_off) IS NOT NULL OR to_regprocedure(c_set) IS NOT NULL
     OR EXISTS (SELECT 1 FROM monitoring.checks WHERE id = 'B-66') THEN
    RAISE EXCEPTION '127: part of 127 exists without plan_board_local_assign - stop, look before running';
  END IF;
  FOR v_g IN SELECT * FROM (VALUES
      ('public.plan_local_loading(jsonb,text,text)', m_local_live),
      ('public.plan_board_apply(jsonb,text,text)', m_apply_live),
      ('public.plan_rt_update(jsonb,text,text)', m_rtupd_live),
      ('public.dl_local_day_sync(bigint,date)', m_daysync_live),
      ('public.plan_h_ctx(text,text)', m_ctx_live),
      ('public.plan_h_finish()', m_finish_live)) g(sig, m) LOOP
    IF to_regprocedure(v_g.sig) IS NULL
       OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_g.sig)) IS DISTINCT FROM v_g.m THEN
      RAISE EXCEPTION '127: % is not the text 127 was written for (md5 %) - stop', v_g.sig,
        (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_g.sig));
    END IF;
  END LOOP;
  SELECT count(*) INTO v_trg0 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';

  -- ===== PART 1: THE HELPERS =====
  -- One live local loading cancelled: decision 33's warning first (read before the cancel), then the cancel and its
  -- audit - plan_local_loading's own cancel, moved here unchanged. 060's trigger does the TOPIKO line. Anything but a
  -- live nat_loading is refused (bad_input), never a silent no-op: every caller has just found a live one.
  CREATE FUNCTION public.plan_h_local_cancel(p_lm bigint, p_actor text, p_role text) RETURNS jsonb
    LANGUAGE plpgsql SET search_path = public AS $f$
declare lm local_moves%rowtype; v_warn jsonb; v_old jsonb;
begin
  select * into lm from local_moves where id = p_lm for no key update;
  if lm.id is null or lm.move_kind <> 'nat_loading' or lm.deleted_at is not null or lm.status = 'Cancelled' then
    perform plan_h_raise('bad_input', 'local_move_id');
  end if;
  -- decision 33: cancelling a loading whose TOPIKO line already has amounts sends that line to accounting's
  -- review (060, B-08): said in the answer, never silent
  select coalesce(jsonb_agg(jsonb_build_object('code', 'local_payroll_review', 'dl_entry_id', e.id,
                                               'local_move_id', p_lm)), '[]'::jsonb)
    into v_warn from dl_entries e
   where e.driver_id = lm.driver_id and e.entry_date = lm.move_date and e.local_move_id is not null
     and e.deleted_at is null and (e.trip_value is not null or e.advance is not null or e.expenses is not null);
  v_old := to_jsonb(lm);
  update local_moves set status = 'Cancelled' where id = p_lm;
  perform plan_h_audit(p_actor, p_role, 'update', 'local_moves', p_lm::text, v_old,
                       (select to_jsonb(m) from local_moves m where m.id = p_lm));
  return v_warn;
end
$f$;
  -- The live loadings of one side of a trip cancelled: all of them, or (p_why 'stop') only those whose stop went or
  -- no longer loads anything. p_why ('off' / 'apart' / 'stop') puts board_local_off first in the warnings, so the
  -- board and the Weekly say what happened; NULL (the panel's own "Cancel", which the dispatcher asked for) says only
  -- decision 33's review warnings. board_local_off names the local drivers (drivers: full names): once cancelled their
  -- loadings are no longer on the board the screen reads again, and the line says whose loading went (owner 6/12).
  CREATE FUNCTION public.plan_h_board_local_off(p_rt bigint, p_side text, p_why text, p_actor text, p_role text)
    RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $f$
declare x record; v_ids bigint[] := '{}'; v_drv bigint[] := '{}'; v_warn jsonb := '[]';
begin
  for x in select lm.id, lm.driver_id from local_moves lm join rt_stops s on s.id = lm.rt_stop_id
            where s.rt_id = p_rt and s.side = p_side and lm.move_kind = 'nat_loading'
              and lm.deleted_at is null and lm.status <> 'Cancelled'
              and (p_why is distinct from 'stop' or s.deleted_at is not null
                   or not exists (select 1 from piece_legs l where l.pickup_stop_id = s.id and l.deleted_at is null))
            order by lm.id loop
    v_warn := v_warn || plan_h_local_cancel(x.id, p_actor, p_role);
    v_ids := v_ids || x.id;
    v_drv := v_drv || x.driver_id;
  end loop;
  if p_why is not null and cardinality(v_ids) > 0 then
    v_warn := jsonb_build_array(jsonb_build_object('code', 'board_local_off', 'why', p_why, 'rt_id', p_rt,
                                                   'side', p_side, 'local_move_ids', to_jsonb(v_ids),
                                                   'drivers', (select coalesce(jsonb_agg(d.full_name order by d.full_name), '[]'::jsonb)
                                                                 from drivers d where d.id = any(v_drv)))) || v_warn;
  end if;
  return v_warn;
end
$f$;
  -- "Local" of one side of a load set on or off: the ONE way, for the board's sheet (plan_board_apply) and the Weekly's
  -- "Se makrino" (plan_board_local_assign {local: false}) - two ways back to the long-haul board would drift
  -- (principle 3). No change = nothing written, nothing said. Off = the load is back in "to assign" of the long-haul
  -- board and its local loadings are cancelled in the same act, said (board_local_off). On writes only the flag: the
  -- local driver is given from the Weekly's local panel (POST /plan/loads/local).
  CREATE FUNCTION public.plan_h_board_local_set(p_rt bigint, p_side text, p_local boolean, p_actor text, p_role text)
    RETURNS jsonb LANGUAGE plpgsql SET search_path = public AS $f$
declare v_was boolean;
begin
  select bl.local into v_was from plan_board_loads bl where bl.rt_id = p_rt and bl.side = p_side for no key update;
  if v_was is null or p_local is null or v_was = p_local then return '[]'::jsonb; end if;
  update plan_board_loads set local = p_local where rt_id = p_rt and side = p_side;
  perform plan_h_audit(p_actor, p_role, 'update', 'plan_board_loads', p_rt || ':' || p_side,
                       jsonb_build_object('local', v_was), jsonb_build_object('local', p_local));
  if v_was then return plan_h_board_local_off(p_rt, p_side, 'off', p_actor, p_role); end if;
  return '[]'::jsonb;
end
$f$;

  -- ===== PART 2: THE ACT =====
  -- POST /plan/loads/local. {rt_id, side, driver_id, truck_id, trailer_id?, request_id} = the local driver of a
  -- local load; {rt_id, side, cancel: true} = none any more; {rt_id, side, local: false} = the Weekly's "Se makrino"
  -- (owner 6/12): "Local" off through the board's own helper (plan_h_board_local_set) - its loadings cancelled, the
  -- load back in "to assign" of the long-haul board; a load that is not local any more answers already = true. Refused: a load that is not on the board any more
  -- (board_local_gone), one that is not local (board_not_local - first "Local" on the board), one with nothing to
  -- load (board_local_empty). Each stop's loading is plan_local_loading's own (its checks: the driver is not the
  -- trip's own driver, the day is the stop's), under a request_id derived from the screen's one, so a lost answer
  -- sent again returns the first answer (decision 44) and never a second set of loadings.
  CREATE FUNCTION public.plan_board_local_assign(p jsonb, p_actor text, p_role text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
declare
  v_rt bigint; v_side text; v_driver bigint; v_truck bigint; v_trailer bigint; v_cancel boolean; v_off boolean;
  bl plan_board_loads%rowtype; r ct_round_trips%rowtype; x record; v_r jsonb; v_ans jsonb;
  v_warn jsonb := '[]'; v_ids bigint[] := '{}'; v_kept bigint[] := '{}'; v_n int := 0;
begin
  perform plan_h_ctx(p_actor, p_role);
  -- an unknown key is refused, never ignored (principle 1): {"cancle": true} must not assign
  perform plan_h_keys(p, array['rt_id', 'side', 'driver_id', 'truck_id', 'trailer_id', 'cancel', 'request_id', 'local'], 'p');
  if exists (select 1 from unnest(array['rt_id', 'driver_id', 'truck_id', 'trailer_id']) f
              where p ? f and jsonb_typeof(p->f) not in ('number', 'null'))
     or (p ? 'cancel' and jsonb_typeof(p->'cancel') <> 'boolean')
     or jsonb_typeof(p->'side') is distinct from 'string' or p->>'side' not in ('ANODOS', 'KATHODOS') then
    perform plan_h_raise('bad_input', 'p');
  end if;
  begin
    v_rt := (p->>'rt_id')::bigint;
    v_driver := (p->>'driver_id')::bigint;
    v_truck := (p->>'truck_id')::bigint;
    v_trailer := (p->>'trailer_id')::bigint;
  exception when invalid_text_representation or numeric_value_out_of_range then
    perform plan_h_raise('bad_input', 'ids');
  end;
  v_side := p->>'side';
  v_cancel := coalesce((p->>'cancel')::boolean, false);
  if v_rt is null then perform plan_h_raise('bad_input', 'rt_id'); end if;
  -- "local" is only ever false here, and alone with rt_id and side: "Local" is set on from the board's sheet, and a
  -- {local: false, driver_id ...} would be two acts in one (no request_id: a second "off" is already harmless)
  v_off := p ? 'local';
  if v_off and (p->'local' is distinct from 'false'::jsonb or (p - 'rt_id' - 'side' - 'local') <> '{}'::jsonb) then
    perform plan_h_raise('bad_input', 'local');
  end if;
  if v_off then
    null;
  elsif v_cancel then
    -- decision 44: request_id is for the creation; a second cancel is already harmless (already = true)
    if p ? 'request_id' or v_driver is not null or v_truck is not null or v_trailer is not null then
      perform plan_h_raise('bad_input', 'cancel');
    end if;
  else
    -- decision 44: the same request_id again = the first answer, before any state is read
    v_ans := plan_h_replay(p, 'plan_board_local_assign', p_actor);
    if v_ans is not null then return v_ans; end if;
    if v_driver is null or v_truck is null then perform plan_h_raise('bad_input', 'driver_id and truck_id'); end if;
  end if;
  select * into bl from plan_board_loads where rt_id = v_rt and side = v_side for no key update;
  select * into r from ct_round_trips where id = v_rt;
  if bl.rt_id is null or r.id is null or r.model is distinct from 2 or r.status = 'cancelled' then
    perform plan_h_raise('board_local_gone', v_rt || ':' || v_side);
  end if;
  if v_off then
    v_warn := plan_h_board_local_set(v_rt, v_side, false, p_actor, p_role);
    select coalesce(array_agg(i.lm::bigint order by i.lm::bigint), '{}') into v_ids
      from jsonb_array_elements(v_warn) w, jsonb_array_elements_text(w.value->'local_move_ids') i(lm)
     where w.value->>'code' = 'board_local_off';
    perform plan_h_finish();
    return plan_h_ok('plan_board_local_assign', jsonb_build_object('rt_id', v_rt, 'side', v_side, 'local', false,
                       'local_move_ids', to_jsonb(v_ids)), v_warn, '[]'::jsonb)
           || jsonb_build_object('already', not bl.local);
  end if;
  -- a cancel too only on a local load: the per-stop local loadings of a long-haul board load are the Weekly's menu's
  -- (/plan/local-loading), never this act's (/code-review xhigh 6/12)
  if not bl.local then perform plan_h_raise('board_not_local', v_rt || ':' || v_side); end if;
  if v_cancel then
    select coalesce(array_agg(lm.id order by lm.id), '{}') into v_ids
      from local_moves lm join rt_stops s on s.id = lm.rt_stop_id
     where s.rt_id = v_rt and s.side = v_side and lm.move_kind = 'nat_loading'
       and lm.deleted_at is null and lm.status <> 'Cancelled';
    v_warn := plan_h_board_local_off(v_rt, v_side, null, p_actor, p_role);
    perform plan_h_finish();
    return plan_h_ok('plan_board_local_assign', jsonb_build_object('rt_id', v_rt, 'side', v_side,
                       'local_move_ids', to_jsonb(v_ids)), v_warn, '[]'::jsonb)
           || jsonb_build_object('already', cardinality(v_ids) = 0);
  end if;
  -- the stops of the side that load something: ANODOS the suppliers, KATHODOS the hub (where the local driver loads)
  for x in select s.id,
                  (select m.id from local_moves m where m.rt_stop_id = s.id and m.move_kind = 'nat_loading'
                      and m.deleted_at is null and m.status <> 'Cancelled') as lm_id
             from rt_stops s
            where s.rt_id = v_rt and s.side = v_side and s.deleted_at is null
              and exists (select 1 from piece_legs l where l.pickup_stop_id = s.id and l.deleted_at is null)
            order by s.seq, s.id loop
    v_n := v_n + 1;
    -- the same driver, truck and trailer already there: kept as it is ("Change" touches only what differs). The trailer
    -- counts only when the request names one: the Weekly does not know a loading's trailer (plan_board does not send
    -- it), and a "Change" that kept driver and truck must not rewrite the loadings - nor send a TOPIKO line with
    -- amounts to review - for a trailer nobody touched (/code-review xhigh 6/12)
    if exists (select 1 from local_moves m where m.id = x.lm_id and m.driver_id = v_driver and m.truck_id = v_truck
                 and (not (p ? 'trailer_id') or m.trailer_id is not distinct from v_trailer)) then
      v_kept := v_kept || x.lm_id;
      continue;
    end if;
    if x.lm_id is not null then v_warn := v_warn || plan_h_local_cancel(x.lm_id, p_actor, p_role); end if;
    v_r := plan_local_loading(jsonb_strip_nulls(jsonb_build_object('rt_stop_id', x.id, 'driver_id', v_driver,
             'truck_id', v_truck, 'trailer_id', v_trailer,
             'request_id', md5(lower(p->>'request_id') || ':' || x.id)::uuid::text)), p_actor, p_role);
    v_ids := v_ids || (v_r->'ids'->>'local_move_id')::bigint;
    v_warn := v_warn || coalesce(v_r->'warnings', '[]'::jsonb);
  end loop;
  if v_n = 0 then perform plan_h_raise('board_local_empty', v_rt || ':' || v_side); end if;
  -- a loading left on a stop that no longer loads anything goes (the same rule as the board's act)
  v_warn := v_warn || plan_h_board_local_off(v_rt, v_side, 'stop', p_actor, p_role);
  -- a local load with a vehicle came from another path: said here too (B-66)
  if r.truck_id is not null or r.driver_id is not null or r.trip_type = 'PARTNER' then
    v_warn := v_warn || jsonb_build_array(jsonb_build_object('code', 'board_local_vehicle', 'rt_id', v_rt, 'side', v_side));
  end if;
  v_ans := plan_h_ok('plan_board_local_assign', jsonb_build_object('rt_id', v_rt, 'side', v_side,
             'local_move_ids', to_jsonb(v_ids), 'kept', to_jsonb(v_kept)), v_warn, '[]'::jsonb)
           || jsonb_build_object('already', false);
  perform plan_h_remember(p, 'plan_board_local_assign', v_ans, p_actor, p_role);
  perform plan_h_finish();
  return v_ans;
end
$f$;

  -- ===== PART 3: THE HUNKS, md5-proven, rights and language kept (124's way) =====
  FOR v_g IN SELECT * FROM (VALUES
      ('public.plan_local_loading(jsonb,text,text)', m_local_new, ARRAY[c_1a], ARRAY[c_1b]),
      ('public.plan_board_apply(jsonb,text,text)', m_apply_new, ARRAY[a_1a], ARRAY[a_1b]),
      ('public.plan_rt_update(jsonb,text,text)', m_rtupd_new, ARRAY[u_1a], ARRAY[u_1b])) g(sig, m, a, b) LOOP
    SELECT * INTO p FROM pg_proc WHERE oid = to_regprocedure(v_g.sig);
    SELECT lanname INTO v_lang FROM pg_language WHERE oid = p.prolang;
    IF p.proconfig IS DISTINCT FROM ARRAY['search_path=public'] OR v_lang <> 'plpgsql' THEN
      RAISE EXCEPTION '127: % is not a plpgsql function with search_path=public - stop', v_g.sig;
    END IF;
    v_new := p.prosrc;
    FOR v_h IN SELECT * FROM unnest(v_g.a, v_g.b) WITH ORDINALITY h(a, b, k) LOOP
      IF (length(v_new) - length(replace(v_new, v_h.a, ''))) <> length(v_h.a) THEN
        RAISE EXCEPTION '127: hunk % is not in % exactly once - stop', v_h.k, v_g.sig;
      END IF;
      v_new := replace(v_new, v_h.a, v_h.b);
    END LOOP;
    IF md5(v_new) <> v_g.m THEN
      RAISE EXCEPTION '127: the generated text of % is not the one measured (md5 %) - stop', v_g.sig, md5(v_new);
    END IF;
    EXECUTE format('CREATE OR REPLACE FUNCTION public.%I(%s) RETURNS %s LANGUAGE %s %s %s SET search_path = public AS %L',
      p.proname, pg_get_function_arguments(p.oid), pg_get_function_result(p.oid), v_lang,
      CASE p.provolatile WHEN 'i' THEN 'IMMUTABLE' WHEN 's' THEN 'STABLE' ELSE 'VOLATILE' END,
      CASE WHEN p.prosecdef THEN 'SECURITY DEFINER' ELSE 'SECURITY INVOKER' END, v_new);
    IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = p.oid) <> v_g.m
       OR (SELECT proacl::text FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.proacl::text
       OR (SELECT prosecdef FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.prosecdef
       OR (SELECT provolatile FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.provolatile THEN
      RAISE EXCEPTION '127 proof: % does not hold its generated text with its old rights', v_g.sig;
    END IF;
  END LOOP;

  -- ===== PART 4: B-66 (GENERATED by build-127.mjs from tms-auditor/checks/B-66.sql - do not edit by hand) =====
  -- the net for what the screen never does (owner 6/12): a local load with a vehicle, from another path. Its text is
  -- tms-auditor/checks/B-66.sql (md5-proven), it passes the runner's guard and runs as the auditor's role. Its value
  -- today is said in the NOTICE, not required to be 0: a local load given a truck before 127 runs is what it is for.
  INSERT INTO monitoring.checks (id, title, flows, sql_text, ids_sql, entity_table, red_op, red_value, baseline, severity,
    schedule_tag, is_queue, impact, next_step, exceptions, tolerance, enabled, disabled_reason) VALUES
    ($m$B-66$m$,
     convert_from(decode('zqTOv8+AzrnOus+MIM+Gzr/Pgc+Ezq/OvyDPhM6/z4Ugz4DOr869zrHOus6xIM68zrUgz4bOv8+Bz4TOt86zz4wgzq4gz4PPhc69zrXPgc6zzqzPhM63', 'base64'), 'UTF8'),
     ARRAY[$m$F-35$m$]::text[],
     $m$SELECT count(*) FROM plan_board_loads bl JOIN ct_round_trips r ON r.id = bl.rt_id
 WHERE bl.local AND r.status <> 'cancelled' AND (r.truck_id IS NOT NULL OR r.driver_id IS NOT NULL OR r.trip_type = 'PARTNER')$m$,
     $m$SELECT coalesce(array_agg(x ORDER BY x), '{}') FROM (SELECT r.code || ':' || bl.side AS x FROM plan_board_loads bl JOIN ct_round_trips r ON r.id = bl.rt_id
 WHERE bl.local AND r.status <> 'cancelled' AND (r.truck_id IS NOT NULL OR r.driver_id IS NOT NULL OR r.trip_type = 'PARTNER') ORDER BY 1 LIMIT 50) s$m$,
     $m$ct_round_trips$m$,
     $m$>$m$,
     0,
     NULL,
     $m$P2$m$,
     $m$daily$m$,
     false,
     convert_from(decode('zqTOvyDPhM6/z4DOuc66z4wgz4bOv8+Bz4TOr86/IM+AzrvOt8+Bz47Ovc61z4TOsc65IM68zrUgzrPPgc6xzrzOvM6uIM6kzp/OoM6ZzprOnyDPhM6/z4Ugz4TOv8+AzrnOus6/z40gzr/OtM63zrPOv8+NwrcgzrHOvSDPhM6/IM60z4HOv868zr/Ou8+MzrPOuc+MIM+Ezr/PhSDOrc+HzrXOuSDOus6xzrkgzrTOuc66z4wgzrzOsc+CIM6/zrTOt86zz4wgzq4gz4bOv8+Bz4TOt86zz4wgzrPPgc6sz4bOtc+EzrHOuSDOus6xzrkgzrPPgc6xzrzOvM6uIM60z4HOv868zr/Ou86/zrPOr86/z4UsIM60zrfOu86xzrTOriDOtM+Nzr8gz4DOu863z4HPic68zq3PgiDOs865zrEgzrzOr86xIM68zrXPhM6xz4bOv8+BzqwuIM6jz4XOvc61z4HOs86sz4TOt8+CIM+DzrUgz4TOv8+AzrnOus+MIM+Gzr/Pgc+Ezq/OvyDPg863zrzOsc6vzr3Otc65IM+Mz4TOuSDPhM6/IM+Gzr/Pgc+Ezq/OvyDOtM61zr0gzrXOr869zrHOuSDPgM65zrEgz4TOv8+AzrnOus+MLg==', 'base64'), 'UTF8'),
     convert_from(decode('zpXOss60zr/OvM6xzrTOuc6xzq/OvyDOlc64zr3Ouc66z47OvSDihpIgwqvOpM6fzqDOmc6azpHCuzogz4TOvyDPhs6/z4HPhM6vzr8gzrzOtSDCqyHCuy4gzokgz4POss6uz4POtSDPhM6/IMKrzqTOv8+AzrnOus+Mwrsgz4PPhM6/zr0gz4DOr869zrHOus6xIM+Gzr/Pgc+Ezq/Pic69ICjOv865IM+Gzr/Pgc+Ez47Pg861zrnPgiDPhM6/z4Ugz4TOv8+AzrnOus6/z40gzrHOus+Fz4HPjs69zr/Ovc+EzrHOuSksIM6uIM6yzrPOrM67zrUgz4TOvyDPhs6/z4HPhM63zrPPjCDOsc+Az4wgz4TOvyDOtM+Bzr/OvM6/zrvPjM6zzrnOvy4gzpvOv86zzrnPg8+Ezq7Pgc65zr86IM68zrcgzrTPjs+DzrXOuc+CIM+Azr/Pg8+MIM66zrHOuSDPg8+EzrnPgiDOtM+Nzr8gzrPPgc6xzrzOvM6tz4Iu', 'base64'), 'UTF8'),
     convert_from(decode('aWRzID0gPM60z4HOv868zr/Ou8+MzrPOuc6/Pjo8z4DOu861z4XPgc6sPi4gzpcgzr/OuM+Mzr3OtyDOtM61zr0gzrTOr869zrXOuSDPhs6/z4HPhM63zrPPjCDPg861IM+Ezr/PgM65zrrPjCDPhs6/z4HPhM6vzr8gKG93bmVyIDYvMTI6IMKrzrHOvSDPhs6/z4HPhM6vzr8gzrXOr869zrHOuSDPhM6/z4DOuc66z4wsIM+Ez4zPhM61IM60zrXOvSDOtc6vzr3Osc65IM+Dz4TOv869IM+Azq/Ovc6xzrrOsSDOvM6xzrrPgc65zr3Pjs69wrspwrcgzrXOtM+OIM+GzrHOr869zrXPhM6xzrkgz4wsz4TOuSDOs8+BzqzPhs+EzrfOus61IM6xz4DPjCDOrM67zrvOtyDOtM65zrHOtM+Bzr/OvM6uIChBUEksIM61zrogz4TPic69IM+Fz4PPhM6tz4HPic69KS4gzpcgzrLOrM+Dzrcgz4TOvyDOtM6tz4fOtc+EzrHOuSDOus6xzrkgz4DPgc6/zrXOuc60zr/PgM6/zrnOtc6vIChib2FyZF9sb2NhbF92ZWhpY2xlKSwgzrTOtc69IM6xz4HOvc61zq/PhM6xzrk6IM66zrnOvc6uz4POtc65z4IgzrXOuiDPhM+Jzr0gz4XPg8+Ezq3Pgc+Jzr0gzrPPgc6sz4bOv869z4TOsc65IChvd25lciAxNS8xMSku', 'base64'), 'UTF8'),
     NULL,
     true,
     NULL);
  GET DIAGNOSTICS v_k = ROW_COUNT;
  IF v_k <> 1 THEN RAISE EXCEPTION '127: B-66 inserted % times, expected once', v_k; END IF;
  IF (SELECT md5(sql_text) <> '6591af187aa2dff241e0b891d7e61fb4' OR md5(coalesce(ids_sql, '')) <> '674b7f837bff90c01c440fab870c45cf' OR enabled <> true
        FROM monitoring.checks WHERE id = 'B-66') THEN
    RAISE EXCEPTION '127 proof: B-66 is not the text (or the on/off) of its file';
  END IF;
  SELECT sql_text, ids_sql INTO v_sql, v_ids FROM monitoring.checks WHERE id = 'B-66';
  PERFORM monitoring.check_sql_guard(v_sql);
  PERFORM monitoring.check_sql_guard(v_ids);
  SET LOCAL ROLE tms_check_runner;
  EXECUTE v_sql INTO v_v;
  EXECUTE v_ids INTO STRICT v_a;
  RESET ROLE;
  IF v_v IS NULL OR v_a IS NULL OR cardinality(v_a) <> least(v_v, 50) THEN
    RAISE EXCEPTION '127 proof: B-66 gives % and names % - the count and the ids disagree', v_v, v_a;
  END IF;
  -- ===== END B-66 =====

  -- ===== PART 5: RIGHTS AND PROOFS =====
  -- born closed (principle 5): the Worker (service_role) executes the act; the helpers run only inside definers
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', c_act);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', c_act);
  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = to_regprocedure(c_act))
     OR NOT has_function_privilege('service_role', c_act, 'EXECUTE')
     OR has_function_privilege('anon', c_act, 'EXECUTE') OR has_function_privilege('authenticated', c_act, 'EXECUTE') THEN
    RAISE EXCEPTION '127 proof: plan_board_local_assign is not definer + service_role only';
  END IF;
  FOREACH v_f IN ARRAY ARRAY[c_cancel, c_off, c_set] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', v_f);
    IF has_function_privilege('service_role', v_f, 'EXECUTE') OR has_function_privilege('anon', v_f, 'EXECUTE')
       OR has_function_privilege('authenticated', v_f, 'EXECUTE') THEN
      RAISE EXCEPTION '127 proof: % is callable from outside', v_f;
    END IF;
  END LOOP;
  SELECT count(*) INTO v_trg1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';
  IF v_trg1 <> v_trg0 THEN RAISE EXCEPTION '127: triggers % -> % (B-54 must not move)', v_trg0, v_trg1; END IF;
  PERFORM pg_notify('pgrst', 'reload schema');
  RAISE NOTICE '127 OK: plan_board_local_assign (service_role only), 3 closed helpers, local loading / board apply / rt update; B-66 = % today; triggers % (unchanged)', v_v, v_trg1;
END $do$;
