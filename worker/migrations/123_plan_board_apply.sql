-- 123 - NATIONAL LOAD BOARD, WAVE 2b: THE BOARD'S LOADS ARE WRITTEN (owner 5/12/2026: E1, E11).
-- docs/national-v5/load-board-2026-11-29/BUILD-PROPOSAL.md section 4 (plan_board_apply) and section 6 (wave 2b).
-- 121 gave the board its columns, its read and "send to the board"; every other act of the sheet stayed on the screen.
-- This file writes them: a load (its lines, their pallets, hours and order, its day, "local"), a new load (a "later"
-- trip without a truck, 083), a load taken apart, and "these do not exist" (not_there). ONE act of the sheet = ONE call:
-- {request_id, expect, set}. expect is what the screen saw; when the base is not that any more, NOTHING is written
-- (board_changed, rule 5) - another person's work is never overwritten in silence.
-- DRAFT. The owner runs it in the Supabase SQL editor AFTER 15:00, AFTER 121, with an explicit yes, one step at a time:
--   1. 123_plan_board_apply_dryrun.sql   this block + its report, then a deliberate error: NOTHING kept
--   2. 123_plan_board_apply.sql          (this file)
--   3. 123_plan_board_apply_verify.sql   read-only, one row, every column true
-- The Worker route (POST /plan/loads/apply) names migration 123: before it runs it answers 503 schema_behind, in words.
-- The screen stays behind FEATURES.WN_LOADS = false.
-- ASCII only. ONE DO block = ONE statement: an error anywhere undoes all of it.
--
-- WHAT IT CHANGES (SELECT 5/12: no plan_board_apply, plan_h_reseq = 093's text, every md5 below measured that day)
--   PART 1  plan_h_reseq (ONE hunk): a group of stops of one side and one hour whose stops ALL carry the user's order
--           (rt_stops.user_seq, written only by the board) runs in that order; any other group as before (081: the
--           road). 086 (a drop never before its own pickup) still applies after it. A stop the Weekly adds later has
--           no user_seq, so its group goes back to the road: the board never holds the Weekly's stops hostage.
--   PART 2  three new functions: plan_h_board_load (the state of one board load, as plan_loads_read reads it),
--           plan_h_board_split (split a waiting piece at its loading point or at the hub - 114's rows, nothing else),
--           plan_board_apply (the act).
--   PART 3  proofs: rights (the act definer + service_role only; the helpers for nobody), the trigger count unchanged.
-- WHAT IT DOES NOT DO (wave 2c, said in the PR): plan_h_put's rule 6b, the hour / signals in plan_board, struck pieces
--   out of v_piece_state. Free lines (without an order) stay on the screen until wave 4.
-- RUNTIME: one function replaced, three created. No table, no column, no trigger, no row. lock_timeout 5s.
-- REVERSE: 123_plan_board_apply_rollback.sql (refuses while any row holds what the board wrote; runs BEFORE 121's).
-- EXPECTED: NOTICE "123 OK: ..."; then verify: every column true.

DO $do$
DECLARE
  -- ===== CONSTANTS (123) - the dry run, the rollback and verify read this block, never a copy =====
  -- production 5/12 (SELECT md5(prosrc)): the texts 123 calls, mirrors or patches. Any other text = stop.
  m_reseq_live CONSTANT text := 'b02f0d47d0f35cf539131f5e8378bad3';
  m_reseq_new CONSTANT text := '078bd49b9a248fd5e0ae3473e0217250';
  m_read_live CONSTANT text := 'f203ca03fb83b959091e587ad84cbc5b';
  m_put_live CONSTANT text := '3b86b9a173e94a7cd45bb4fb53d9b387';
  m_target_live CONSTANT text := 'a56f5d9fe6a321aeef3db7b030ccdb6e';
  m_drop_live CONSTANT text := 'cb48e1aeba2d8e78191b9fc47eae6d67';
  m_sweep_live CONSTANT text := 'e95fbdd0ad5f082f8895165c726b67ef';
  m_cancel_live CONSTANT text := '2f3cdfe09caa8c548e5a30e0f06c84fa';
  m_follow_live CONSTANT text := '06fdac4113e4b852e2734882bbad4d98';
  m_replay_live CONSTANT text := '28b01f380ea20eea9e38959767310fc2';
  m_remember_live CONSTANT text := 'cd4164c46d887b29e4410c6875381c5a';
  m_finish_live CONSTANT text := '59d88ec85661d3ef2ac957aecd0e0fcd';
  -- the ONE hunk of plan_h_reseq: the group query learns whether all its stops carry the user's order, and in which
  r_1a CONSTANT text := $h$                          < (now() at time zone 'Europe/Athens')::date) as ran
             from rt_stops s join ct_round_trips c on c.id = s.rt_id
            where s.rt_id = p_rt and s.deleted_at is null
            group by 1, 2 order by 1, 2 loop
    if g.ran or cardinality(g.ids) = 1 then
      v_ord := v_ord || g.ids;
      continue;
    end if;
$h$;
  r_1b CONSTANT text := $h$                          < (now() at time zone 'Europe/Athens')::date) as ran,
                  bool_and(s.user_seq is not null) as mine,
                  array_agg(s.id order by s.user_seq, s.seq, s.id) as user_ids
             from rt_stops s join ct_round_trips c on c.id = s.rt_id
            where s.rt_id = p_rt and s.deleted_at is null
            group by 1, 2 order by 1, 2 loop
    if g.ran or cardinality(g.ids) = 1 then
      v_ord := v_ord || g.ids;
      continue;
    end if;
    -- 123 (owner 5/12, board E1): a group whose stops ALL carry the order the user gave them on the board runs in
    -- that order, not by the road; a stop the Weekly added since (no user_seq) puts the group back on the road
    if g.mine then
      v_ord := v_ord || g.user_ids;
      continue;
    end if;
$h$;
  -- ===== END CONSTANTS =====
  c_act CONSTANT text := 'public.plan_board_apply(jsonb,text,text)';
  c_helpers CONSTANT text[] := ARRAY['public.plan_h_board_load(bigint,text)',
                                     'public.plan_h_board_split(bigint,numeric,text,text)'];
  v_sig text; v_trg0 int; v_trg1 int; v_k int; v_g record; v_new text; v_lang text; p pg_proc%rowtype;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('search_path', 'public', true);
  PERFORM set_config('statement_timeout', '10min', true);

  -- ===== PART 0: GUARDS (nothing written before them) =====
  IF to_regclass('public.plan_board_loads') IS NULL OR to_regprocedure('public.plan_loads_read(date,text)') IS NULL THEN
    RAISE EXCEPTION '123: 121 has not run (no plan_board_loads / plan_loads_read) - run 121 first';
  END IF;
  IF to_regprocedure(c_act) IS NOT NULL THEN
    RAISE EXCEPTION '123: plan_board_apply already exists - 123 has run, nothing to do';
  END IF;
  IF to_regprocedure(c_helpers[1]) IS NOT NULL OR to_regprocedure(c_helpers[2]) IS NOT NULL THEN
    RAISE EXCEPTION '123: a helper of 123 exists without plan_board_apply - stop, look before running';
  END IF;
  FOR v_g IN SELECT * FROM (VALUES
      ('public.plan_h_reseq(bigint,text,text)', m_reseq_live),
      ('public.plan_loads_read(date,text)', m_read_live),
      ('public.plan_h_put(jsonb,jsonb,text,text,bigint[])', m_put_live),
      ('public.plan_h_target(jsonb,jsonb,text,text)', m_target_live),
      ('public.plan_h_leg_drop(bigint,text,text,text)', m_drop_live),
      ('public.plan_h_stops_sweep(bigint[],text,text,text)', m_sweep_live),
      ('public.plan_h_rt_cancel_if_empty(bigint,text,text,text)', m_cancel_live),
      ('public.plan_h_vs_follow(bigint[],text,text)', m_follow_live),
      ('public.plan_h_replay(jsonb,text,text)', m_replay_live),
      ('public.plan_h_remember(jsonb,text,jsonb,text,text)', m_remember_live),
      ('public.plan_h_finish()', m_finish_live)) g(sig, m) LOOP
    IF to_regprocedure(v_g.sig) IS NULL
       OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_g.sig)) IS DISTINCT FROM v_g.m THEN
      RAISE EXCEPTION '123: % is not the text 123 was written for (md5 %) - stop', v_g.sig,
        (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(v_g.sig));
    END IF;
  END LOOP;
  SELECT count(*) INTO v_trg0 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';

  -- ===== PART 1: plan_h_reseq, ONE hunk, md5-proven, rights kept (114's way) =====
  SELECT * INTO p FROM pg_proc WHERE oid = to_regprocedure('public.plan_h_reseq(bigint,text,text)');
  SELECT lanname INTO v_lang FROM pg_language WHERE oid = p.prolang;
  IF p.proconfig IS DISTINCT FROM ARRAY['search_path=public'] OR v_lang <> 'plpgsql' THEN
    RAISE EXCEPTION '123: plan_h_reseq is not a plpgsql function with search_path=public - stop';
  END IF;
  v_new := p.prosrc;
  IF (length(v_new) - length(replace(v_new, r_1a, ''))) <> length(r_1a) THEN
    RAISE EXCEPTION '123: the patch target is not in plan_h_reseq exactly once - stop';
  END IF;
  v_new := replace(v_new, r_1a, r_1b);
  IF md5(v_new) <> m_reseq_new THEN
    RAISE EXCEPTION '123: the generated text of plan_h_reseq is not the one measured (md5 %) - stop', md5(v_new);
  END IF;
  EXECUTE format('CREATE OR REPLACE FUNCTION public.plan_h_reseq(%s) RETURNS %s LANGUAGE plpgsql %s %s SET search_path = public AS %L',
    pg_get_function_arguments(p.oid), pg_get_function_result(p.oid),
    CASE p.provolatile WHEN 'i' THEN 'IMMUTABLE' WHEN 's' THEN 'STABLE' ELSE 'VOLATILE' END,
    CASE WHEN p.prosecdef THEN 'SECURITY DEFINER' ELSE 'SECURITY INVOKER' END, v_new);
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = p.oid) <> m_reseq_new
     OR (SELECT proacl::text FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.proacl::text
     OR (SELECT prosecdef FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.prosecdef
     OR (SELECT provolatile FROM pg_proc WHERE oid = p.oid) IS DISTINCT FROM p.provolatile THEN
    RAISE EXCEPTION '123 proof: plan_h_reseq does not hold its generated text with its old rights';
  END IF;

  -- ===== PART 2: THE FUNCTIONS =====
  -- The state of ONE board load as the screen sees it (plan_loads_read, 121): its day, "local", and per point of its
  -- own side the pallets and the hour. Lines sorted by point, never by stop: the order is the user's to give, and a
  -- re-ordering by the base (reseq) must not read as "another person changed it". NULL = no live board load there.
  CREATE FUNCTION public.plan_h_board_load(p_rt bigint, p_side text) RETURNS jsonb
    LANGUAGE sql STABLE SET search_path = public AS $f$
    select jsonb_build_object(
      'day', coalesce((select (min(s.planned_from) at time zone 'Europe/Athens')::date
                         from rt_stops s where s.rt_id = bl.rt_id and s.side = bl.side and s.deleted_at is null),
                      r.date_start),
      'local', bl.local,
      'lines', coalesce((
        select jsonb_agg(jsonb_build_object('shipment_id', q.shipment_id, 'pallets', q.pallets, 'hour', q.hour)
                         order by q.shipment_id)
          from (select sp.shipment_id, sum(sp.pallets) as pallets, max(l.hour_note) as hour
                  from piece_legs l
                  join shipment_pieces sp on sp.id = l.piece_id and sp.deleted_at is null
                  join rt_stops ps on ps.id = l.pickup_stop_id and ps.side = bl.side
                  join v_shipments vs on vs.shipment_id = sp.shipment_id and vs.live
                  left join national_orders nor on nor.id = vs.nat_order_id
                 where l.rt_id = bl.rt_id and l.deleted_at is null
                   and case vs.kind when 'vs_export' then 'ANODOS' when 'vs_import' then 'KATHODOS'
                            else plan_h_dir_side(nor.direction) end = bl.side
                 group by sp.shipment_id) q), '[]'::jsonb))
      from plan_board_loads bl
      join ct_round_trips r on r.id = bl.rt_id and r.status <> 'cancelled'
     where bl.rt_id = p_rt and bl.side = p_side
  $f$;

  -- Split a WAITING piece in two (p_first + the rest) where the base allows it: at its loading point while no truck
  -- took it (114), or at the hub (plan_h_put's stock split). The rows are 114's / plan_h_put's: the parent gets
  -- split_at, the children carry its "these do not exist" mark, the rest keeps the parent's "leaves by" at the hub.
  -- No merge exists: parts that wait stay separate pieces, the read sums them per point.
  CREATE FUNCTION public.plan_h_board_split(p_piece bigint, p_first numeric, p_actor text, p_role text) RETURNS bigint[]
    LANGUAGE plpgsql SET search_path = public AS $f$
declare
  p shipment_pieces%rowtype; ps v_piece_state%rowtype; c1 shipment_pieces%rowtype; c2 shipment_pieces%rowtype;
  v_hub bigint; v_start boolean;
begin
  select * into p from shipment_pieces where id = p_piece for no key update;
  select * into ps from v_piece_state where piece_id = p_piece;
  if p.id is null or p.deleted_at is not null or ps.piece_id is null then perform plan_h_raise('piece_dead', p_piece::text); end if;
  if not ps.waiting then perform plan_h_raise('piece_busy', p_piece::text); end if;
  if ps.pallets is null then perform plan_h_raise('parts_sum', p_piece || ':pallets unknown'); end if;
  if p_first <= 0 or p_first >= ps.pallets then perform plan_h_raise('parts_sum', format('%s:%s<%s', p_piece, p_first, ps.pallets)); end if;
  select id into v_hub from locations where is_hub;
  v_start := ps.position_location_id is distinct from v_hub
     and not exists (select 1 from v_piece_pos pp where pp.piece_id = p.id and pp.eff_last_leg_id is not null);
  if ps.position_location_id is distinct from v_hub and not v_start then
    perform plan_h_raise('not_at_hub', p.id::text);
  end if;
  update shipment_pieces set split_at = now(), split_by = p_actor where id = p.id;
  perform plan_h_audit(p_actor, p_role, 'update', 'shipment_pieces', p.id::text,
                       jsonb_build_object('split_at', null), jsonb_build_object('split_at', now(), 'split_by', p_actor));
  insert into shipment_pieces (shipment_id, parent_piece_id, pallets, not_there_at, not_there_by, created_by)
  values (p.shipment_id, p.id, p_first, p.not_there_at, p.not_there_by, p_actor) returning * into c1;
  insert into shipment_pieces (shipment_id, parent_piece_id, pallets, leave_by, not_there_at, not_there_by, created_by)
  values (p.shipment_id, p.id, ps.pallets - p_first, case when v_start then null else p.leave_by end,
          p.not_there_at, p.not_there_by, p_actor) returning * into c2;
  perform plan_h_audit(p_actor, p_role, 'create', 'shipment_pieces', c1.id::text, null, to_jsonb(c1));
  perform plan_h_audit(p_actor, p_role, 'create', 'shipment_pieces', c2.id::text, null, to_jsonb(c2));
  return array[c1.id, c2.id];
end
$f$;

  -- ONE act of the board: {request_id, expect: {key: state}, set: {key: state}} (BUILD-PROPOSAL section 4).
  --   key   load:<rt_id>:<SIDE>   a board load (121's plan_board_loads row)
  --         load:new<k>:<SIDE>    a load the act creates (expect null); the answer names its trip (new.<key>)
  --         gone:<shipment_id>    how many pallets of the point "do not exist" (not_there)
  --   load state {day, lines: [{shipment_id, pallets, hour}], local} or null (the load is taken apart)
  -- The base is brought to set: lines leave (their legs go; the pieces wait again where they were), lines enter (the
  -- waiting pieces of the point, split where the count asks for part of one), counts, hours, the user's order, the
  -- day (the load's stops move with it), "local"; an emptied load without truck and without money is cancelled, one
  -- with either stays, empty. Every rule of 071 is checked at the end (plan_h_finish): a refusal undoes the whole act.
  CREATE FUNCTION public.plan_board_apply(p jsonb, p_actor text, p_role text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $f$
declare
  v_ans jsonb; v_key text; v_m text[]; v_l jsonb := '[]'; L jsonb; v_rts bigint[] := '{}'; v_ships bigint[] := '{}';
  v_cur jsonb; v_exp jsonb; v_set jsonb; v_rt bigint; v_side text; v_ship bigint; v_n numeric; v_need numeric;
  v_tgt numeric; v_x record; v_y record; v_parts bigint[]; v_stops bigint[] := '{}'; v_pieces jsonb; v_map jsonb;
  v_specs jsonb; v_t jsonb; v_put jsonb; v_warn jsonb := '[]'; v_notices jsonb := '[]'; v_loads jsonb := '{}';
  v_newmap jsonb := '{}'; v_day date; v_old date; v_i int; v_seq int; v_loc bigint; v_ref text; v_hour text;
  v_seen bigint[]; v_line jsonb; v_follow bigint[]; v_stop bigint; v_pid bigint; v_pal numeric;
begin
  perform plan_h_ctx(p_actor, p_role);
  perform plan_h_keys(p, array['request_id', 'expect', 'set'], 'p');
  -- decision 44: a lost answer sent again returns the first answer and writes nothing
  v_ans := plan_h_replay(p, 'plan_board_apply', p_actor);
  if v_ans is not null then return v_ans; end if;
  if jsonb_typeof(p->'expect') is distinct from 'object' or jsonb_typeof(p->'set') is distinct from 'object'
     or (select count(*) from jsonb_object_keys(p->'set')) = 0 then
    perform plan_h_raise('bad_input', 'expect|set');
  end if;
  -- rule 5: the act says what it saw of EVERY key it changes; a key in one half only is no act
  if exists (select 1 from jsonb_object_keys(p->'set') k where not (p->'expect') ? k)
     or exists (select 1 from jsonb_object_keys(p->'expect') k where not (p->'set') ? k) then
    perform plan_h_raise('bad_input', 'expect keys <> set keys');
  end if;

  -- 1. read the keys
  for v_key in select k from jsonb_object_keys(p->'set') k order by k loop
    v_exp := p->'expect'->v_key; v_set := p->'set'->v_key;
    if v_key ~ '^gone:[0-9]{1,18}$' then
      v_ship := substr(v_key, 6)::bigint;
      for v_t in select x from (values (v_exp), (v_set)) a(x) loop
        if not (jsonb_typeof(v_t) = 'null' or (jsonb_typeof(v_t) = 'number' and (v_t #>> '{}')::numeric >= 0
                and (v_t #>> '{}')::numeric = round((v_t #>> '{}')::numeric, 1))) then
          perform plan_h_raise('bad_input', v_key);
        end if;
      end loop;
      v_l := v_l || jsonb_build_array(jsonb_build_object('key', v_key, 'gone', true, 'ship', v_ship,
               'exp', coalesce((v_exp #>> '{}')::numeric, 0), 'set', coalesce((v_set #>> '{}')::numeric, 0)));
      v_ships := v_ships || v_ship;
      continue;
    end if;
    v_m := regexp_match(v_key, '^load:([0-9]{1,18}|new[0-9]{1,9}):(ANODOS|KATHODOS)$');
    if v_m is null then perform plan_h_raise('bad_input', 'key'); end if;
    v_rt := case when v_m[1] like 'new%' then null else v_m[1]::bigint end;
    for v_t in select x from (values (v_exp), (v_set)) a(x) loop
      continue when jsonb_typeof(v_t) = 'null';
      if jsonb_typeof(v_t) <> 'object' or jsonb_typeof(v_t->'lines') is distinct from 'array'
         or jsonb_typeof(v_t->'day') is distinct from 'string' or (v_t->>'day') !~ '^\d{4}-\d{2}-\d{2}$'
         or jsonb_typeof(coalesce(v_t->'local', 'false')) <> 'boolean' then
        perform plan_h_raise('bad_input', v_key);
      end if;
      perform plan_h_keys(v_t, array['day', 'lines', 'local'], 'load');
      perform (v_t->>'day')::date;
      v_seen := '{}';
      for v_line in select value from jsonb_array_elements(v_t->'lines') loop
        perform plan_h_keys(v_line, array['shipment_id', 'pallets', 'hour'], 'line');
        if jsonb_typeof(v_line->'shipment_id') is distinct from 'number' or jsonb_typeof(v_line->'pallets') is distinct from 'number'
           or (v_line->>'pallets')::numeric <= 0 or (v_line->>'pallets')::numeric > 999
           or (v_line->>'pallets')::numeric <> round((v_line->>'pallets')::numeric, 1)
           or jsonb_typeof(coalesce(v_line->'hour', 'null')) not in ('null', 'string')
           or char_length(coalesce(v_line->>'hour', '')) > 11 or coalesce(v_line->>'hour', '') ~ '[[:cntrl:]]' then
          perform plan_h_raise('bad_input', v_key || ':line');
        end if;
        if (v_line->>'shipment_id')::bigint = any (v_seen) then perform plan_h_raise('bad_input', v_key || ':line twice'); end if;
        v_seen := v_seen || (v_line->>'shipment_id')::bigint;
        v_ships := v_ships || (v_line->>'shipment_id')::bigint;
      end loop;
    end loop;
    if v_rt is null and jsonb_typeof(v_exp) <> 'null' then perform plan_h_raise('bad_input', v_key || ':new with expect'); end if;
    -- a load the screen never saw is a new one (load:new<k>), never a trip it names: a trip is made a board load only
    -- by this act's own creation, so no trip of the Weekly can be pulled onto the board by a key
    if v_rt is not null and jsonb_typeof(v_exp) = 'null' then perform plan_h_raise('bad_input', v_key || ':trip without expect'); end if;
    if v_rt is null and (jsonb_typeof(v_set) = 'null' or jsonb_array_length(v_set->'lines') = 0) then
      perform plan_h_raise('bad_input', v_key || ':new without lines');
    end if;
    v_l := v_l || jsonb_build_array(jsonb_build_object('key', v_key, 'gone', false, 'rt', v_rt, 'side', v_m[2],
                                                       'exp', v_exp, 'set', v_set));
    if v_rt is not null then v_rts := v_rts || v_rt; end if;
  end loop;

  -- 2. ONE lock order (as plan_split_piece / plan_move_pieces): the trips by id, then the points by id
  perform 1 from ct_round_trips where id = any (v_rts) order by id for no key update;
  perform 1 from shipments where id = any (v_ships) order by id for no key update;

  -- 3. rule 5: the base must be what the screen saw, key by key; else nothing is written
  for L in select value from jsonb_array_elements(v_l) loop
    if (L->>'gone')::boolean then
      select coalesce(sum(ps.pallets), 0) into v_n
        from v_piece_state ps join shipment_pieces sp on sp.id = ps.piece_id
       where ps.shipment_id = (L->>'ship')::bigint and ps.waiting and sp.not_there_at is not null;
      if v_n <> (L->>'exp')::numeric then perform plan_h_raise('board_changed', L->>'key'); end if;
    elsif L->>'rt' is not null then
      v_cur := plan_h_board_load((L->>'rt')::bigint, L->>'side');
      v_exp := L->'exp';
      if jsonb_typeof(v_exp) = 'object' then
        v_exp := jsonb_build_object('day', v_exp->>'day', 'local', coalesce((v_exp->>'local')::boolean, false),
          'lines', coalesce((select jsonb_agg(jsonb_build_object('shipment_id', (x->>'shipment_id')::bigint,
                                                                  'pallets', (x->>'pallets')::numeric,
                                                                  'hour', nullif(x->>'hour', ''))
                                              order by (x->>'shipment_id')::bigint)
                               from jsonb_array_elements(v_exp->'lines') x), '[]'::jsonb));
      else
        v_exp := null;
      end if;
      if v_cur is distinct from v_exp then perform plan_h_raise('board_changed', L->>'key'); end if;
    end if;
  end loop;

  -- 4. every line of a load a set brings is a live point of the load's own side (a line of one side never sits in a
  -- load of the other, as the read), of an order sent to the board: nothing of an order that is not on the board sits
  -- in a load (the screen's rule, held here for every path; plan_board_send's board_in_use keeps it from the other side).
  -- The ORDER is on the board when any live point of it is (121): a point added to it later is marked only by its next
  -- send, and the screen already shows it under the sent order
  for L in select value from jsonb_array_elements(v_l) x
            where not (x.value->>'gone')::boolean and jsonb_typeof(x.value->'set') = 'object' loop
    for v_line in select value from jsonb_array_elements(L->'set'->'lines') loop
      if not exists (select 1 from v_shipments vs left join national_orders nor on nor.id = vs.nat_order_id
                      where vs.shipment_id = (v_line->>'shipment_id')::bigint and vs.live
                        and exists (select 1 from v_shipments v2 join shipments s2 on s2.id = v2.shipment_id
                                     where v2.live and s2.board_at is not null
                                       and (v2.order_id = vs.order_id or v2.nat_order_id = vs.nat_order_id))
                        and case vs.kind when 'vs_export' then 'ANODOS' when 'vs_import' then 'KATHODOS'
                                 else plan_h_dir_side(nor.direction) end = L->>'side') then
        perform plan_h_raise('board_line', (v_line->>'shipment_id') || ':' || (L->>'side'));
      end if;
    end loop;
  end loop;

  -- 5. what leaves a load: its legs go, smallest piece first, until the line is at its count or below (what is
  -- below is taken back in 8, split from what now waits)
  for L in select value from jsonb_array_elements(v_l) x where not (x.value->>'gone')::boolean and x.value->>'rt' is not null loop
    v_rt := (L->>'rt')::bigint; v_side := L->>'side';
    for v_x in select (x->>'shipment_id')::bigint as ship, (x->>'pallets')::numeric as n
                 from jsonb_array_elements(plan_h_board_load(v_rt, v_side)->'lines') x loop
      v_tgt := coalesce((select (y->>'pallets')::numeric from jsonb_array_elements(
                           case when jsonb_typeof(L->'set') = 'object' then L->'set'->'lines' else '[]'::jsonb end) y
                          where (y->>'shipment_id')::bigint = v_x.ship), 0);
      v_n := v_x.n;
      for v_y in select l.id, sp.pallets, l.pickup_stop_id, l.drop_stop_id
                   from piece_legs l join shipment_pieces sp on sp.id = l.piece_id
                   join rt_stops ps on ps.id = l.pickup_stop_id and ps.side = v_side
                  where l.rt_id = v_rt and l.deleted_at is null and sp.shipment_id = v_x.ship
                  order by sp.pallets, l.id loop
        exit when v_n <= v_tgt;
        perform plan_h_leg_drop(v_y.id, 'board', p_actor, p_role);
        v_stops := v_stops || v_y.pickup_stop_id || v_y.drop_stop_id;
        v_n := v_n - v_y.pallets;
      end loop;
    end loop;
  end loop;

  -- 6. "these exist after all": the struck pieces wait again, smallest first, the last one split if only part of it
  for L in select value from jsonb_array_elements(v_l) x where (x.value->>'gone')::boolean
                                                          and (x.value->>'set')::numeric < (x.value->>'exp')::numeric loop
    v_need := (L->>'exp')::numeric - (L->>'set')::numeric;
    for v_y in select ps.piece_id, ps.pallets from v_piece_state ps join shipment_pieces sp on sp.id = ps.piece_id
                where ps.shipment_id = (L->>'ship')::bigint and ps.waiting and sp.not_there_at is not null
                order by ps.pallets, ps.piece_id loop
      exit when v_need <= 0;
      v_pid := v_y.piece_id; v_pal := v_y.pallets;
      if v_pal > v_need then
        v_parts := plan_h_board_split(v_pid, v_need, p_actor, p_role);
        v_pid := v_parts[1]; v_pal := v_need;
      end if;
      update shipment_pieces set not_there_at = null, not_there_by = null where id = v_pid;
      perform plan_h_audit(p_actor, p_role, 'update', 'shipment_pieces', v_pid::text,
                           jsonb_build_object('not_there', true), jsonb_build_object('not_there', false));
      v_need := v_need - v_pal;
    end loop;
  end loop;

  -- 7. the day: the load's stops of its side move with it, at the same hours (Athens), and the international of a VS
  -- point follows (decision 16). A load without stops has no day of its own to move (its trip's first day)
  for L in select value from jsonb_array_elements(v_l) x where not (x.value->>'gone')::boolean and x.value->>'rt' is not null
                                                          and jsonb_typeof(x.value->'set') = 'object' loop
    v_rt := (L->>'rt')::bigint; v_side := L->>'side';
    v_old := (L->'exp'->>'day')::date; v_day := (L->'set'->>'day')::date;
    if v_old is distinct from v_day then
      if not exists (select 1 from rt_stops where rt_id = v_rt and side = v_side and deleted_at is null) then
        perform plan_h_raise('bad_input', L->>'key' || ':day of a load without stops');
      end if;
      for v_y in select s.id, s.planned_from, s.planned_to from rt_stops s
                  where s.rt_id = v_rt and s.side = v_side and s.deleted_at is null order by s.id loop
        update rt_stops
           set planned_from = ((v_y.planned_from at time zone 'Europe/Athens') + (v_day - v_old) * interval '1 day') at time zone 'Europe/Athens',
               planned_to = ((v_y.planned_to at time zone 'Europe/Athens') + (v_day - v_old) * interval '1 day') at time zone 'Europe/Athens'
         where id = v_y.id;
        perform plan_h_audit(p_actor, p_role, 'update', 'rt_stops', v_y.id::text,
                             jsonb_build_object('planned_from', v_y.planned_from, 'planned_to', v_y.planned_to),
                             (select jsonb_build_object('planned_from', s.planned_from, 'planned_to', s.planned_to)
                                from rt_stops s where s.id = v_y.id));
      end loop;
      select array_agg(distinct l.piece_id) into v_follow
        from piece_legs l join rt_stops ps on ps.id = l.pickup_stop_id and ps.side = v_side
       where l.rt_id = v_rt and l.deleted_at is null;
      v_notices := v_notices || to_jsonb(plan_h_vs_follow(coalesce(v_follow, '{}'), p_actor, p_role));
    end if;
  end loop;

  -- 8. what enters a load: the waiting pieces of the point (never the struck ones), largest first; the last one split
  -- when only part of it is asked. One put per load: its stops are found on the trip by place and side, or made on the
  -- load's day, all day (the hour is a note, rule 10)
  for L in select value from jsonb_array_elements(v_l) x where not (x.value->>'gone')::boolean
                                                          and jsonb_typeof(x.value->'set') = 'object' loop
    v_rt := (L->>'rt')::bigint; v_side := L->>'side'; v_day := (L->'set'->>'day')::date;
    v_cur := case when v_rt is null then null else plan_h_board_load(v_rt, v_side) end;
    v_pieces := '[]'; v_map := '{}'; v_specs := '[]';
    for v_line in select value from jsonb_array_elements(L->'set'->'lines') loop
      v_ship := (v_line->>'shipment_id')::bigint;
      v_need := (v_line->>'pallets')::numeric - coalesce((select (x->>'pallets')::numeric
                                                           from jsonb_array_elements(coalesce(v_cur->'lines', '[]')) x
                                                          where (x->>'shipment_id')::bigint = v_ship), 0);
      continue when v_need <= 0;
      for v_y in select ps.piece_id, ps.pallets, ps.position_location_id as pos, vs.nat_to_location_id as dest
                   from v_piece_state ps join shipment_pieces sp on sp.id = ps.piece_id
                   join v_shipments vs on vs.shipment_id = ps.shipment_id
                  where ps.shipment_id = v_ship and ps.waiting and sp.not_there_at is null
                  order by ps.pallets desc, ps.piece_id loop
        exit when v_need <= 0;
        v_pid := v_y.piece_id; v_pal := v_y.pallets;
        if v_pal > v_need then
          v_parts := plan_h_board_split(v_pid, v_need, p_actor, p_role);
          v_pid := v_parts[1]; v_pal := v_need;
        end if;
        foreach v_loc in array array[v_y.pos, v_y.dest] loop
          v_ref := 'L' || v_loc;
          continue when v_map ? v_ref;
          v_map := v_map || jsonb_build_object(v_ref, true);
          v_stop := null;
          if v_rt is not null then
            select min(s.id) into v_stop from rt_stops s
             where s.rt_id = v_rt and s.side = v_side and s.location_id = v_loc and s.deleted_at is null;
          end if;
          v_specs := v_specs || jsonb_build_array(case when v_stop is not null
            then jsonb_build_object('ref', v_ref, 'stop_id', v_stop)
            else jsonb_build_object('ref', v_ref, 'location_id', v_loc, 'side', v_side,
                   'planned_from', (v_day::timestamp at time zone 'Europe/Athens'),
                   'planned_to', ((v_day + time '23:59') at time zone 'Europe/Athens')) end);
        end loop;
        v_pieces := v_pieces || jsonb_build_array(jsonb_build_object('piece_id', v_pid, 'pickup', 'L' || v_y.pos,
                                                                     'drop', 'L' || v_y.dest));
        v_need := v_need - v_pal;
      end loop;
      if v_need > 0 then perform plan_h_raise('board_short', v_ship || ':' || v_need); end if;
    end loop;
    if jsonb_array_length(v_pieces) > 0 then
      v_t := plan_h_target(case when v_rt is null
                                then jsonb_build_object('new_rt', jsonb_build_object('trip_type', 'OWNED', 'later', true), 'side', v_side)
                                else jsonb_build_object('rt_id', v_rt, 'side', v_side) end, v_specs, p_actor, p_role);
      v_put := plan_h_put(v_pieces, v_t, p_actor, p_role, '{}');
      v_warn := v_warn || coalesce(v_put->'warnings', '[]');
      v_notices := v_notices || coalesce(v_put->'notice_ids', '[]');
      if v_rt is null then
        v_rt := (v_t->>'rt_id')::bigint;
        insert into plan_board_loads (rt_id, side, local, created_by)
        values (v_rt, v_side, coalesce((L->'set'->>'local')::boolean, false), p_actor);
        perform plan_h_audit(p_actor, p_role, 'create', 'plan_board_loads', v_rt || ':' || v_side, null,
                             jsonb_build_object('rt_id', v_rt, 'side', v_side, 'local', coalesce((L->'set'->>'local')::boolean, false)));
        v_newmap := v_newmap || jsonb_build_object(L->>'key', v_rt);
        -- the rest of this act names the new load by its trip
        v_l := (select jsonb_agg(case when x->>'key' = L->>'key' then x || jsonb_build_object('rt', v_rt) else x end)
                  from jsonb_array_elements(v_l) x);
      end if;
    end if;
    v_loads := v_loads || jsonb_build_object(L->>'key', jsonb_build_object('rt_id', v_rt, 'side', v_side));
  end loop;

  -- 9. "these do not exist": the waiting pieces of the point are struck, largest first, the last one split
  for L in select value from jsonb_array_elements(v_l) x where (x.value->>'gone')::boolean
                                                          and (x.value->>'set')::numeric > (x.value->>'exp')::numeric loop
    v_need := (L->>'set')::numeric - (L->>'exp')::numeric;
    for v_y in select ps.piece_id, ps.pallets from v_piece_state ps join shipment_pieces sp on sp.id = ps.piece_id
                where ps.shipment_id = (L->>'ship')::bigint and ps.waiting and sp.not_there_at is null
                order by ps.pallets desc, ps.piece_id loop
      exit when v_need <= 0;
      v_pid := v_y.piece_id; v_pal := v_y.pallets;
      if v_pal > v_need then
        v_parts := plan_h_board_split(v_pid, v_need, p_actor, p_role);
        v_pid := v_parts[1]; v_pal := v_need;
      end if;
      update shipment_pieces set not_there_at = now(), not_there_by = p_actor where id = v_pid;
      perform plan_h_audit(p_actor, p_role, 'update', 'shipment_pieces', v_pid::text,
                           jsonb_build_object('not_there', false), jsonb_build_object('not_there', true));
      v_need := v_need - v_pal;
    end loop;
    if v_need > 0 then perform plan_h_raise('board_short', (L->>'ship') || ':' || v_need); end if;
  end loop;

  -- 10. per load that stays: the hour of each line (a note on its legs), the user's order (user_seq on its stops),
  -- "local". ANODOS: the lines' loadings in his order, every other stop of the side after them; KATHODOS: every other
  -- stop of the side first (the loading at the hub), then the lines' unloadings in his order
  for L in select value from jsonb_array_elements(v_l) x where not (x.value->>'gone')::boolean
                                                          and jsonb_typeof(x.value->'set') = 'object' loop
    v_rt := (L->>'rt')::bigint; v_side := L->>'side';
    continue when v_rt is null;
    v_i := jsonb_array_length(L->'set'->'lines');
    for v_line in select value from jsonb_array_elements(L->'set'->'lines') loop
      v_ship := (v_line->>'shipment_id')::bigint; v_hour := nullif(v_line->>'hour', '');
      for v_y in select l.id, l.hour_note from piece_legs l join shipment_pieces sp on sp.id = l.piece_id
                   join rt_stops ps on ps.id = l.pickup_stop_id and ps.side = v_side
                  where l.rt_id = v_rt and l.deleted_at is null and sp.shipment_id = v_ship
                    and l.hour_note is distinct from v_hour order by l.id loop
        update piece_legs set hour_note = v_hour where id = v_y.id;
        perform plan_h_audit(p_actor, p_role, 'update', 'piece_legs', v_y.id::text,
                             jsonb_build_object('hour_note', v_y.hour_note), jsonb_build_object('hour_note', v_hour));
      end loop;
    end loop;
    for v_y in select s.id, s.user_seq,
                      (select min(o.n) from jsonb_array_elements(L->'set'->'lines') with ordinality o(x, n)
                         join shipment_pieces sp on sp.shipment_id = (o.x->>'shipment_id')::bigint
                         join piece_legs l on l.piece_id = sp.id and l.rt_id = v_rt and l.deleted_at is null
                         join rt_stops ps on ps.id = l.pickup_stop_id and ps.side = v_side
                        where case v_side when 'ANODOS' then l.pickup_stop_id else l.drop_stop_id end = s.id)::int as rank
                 from rt_stops s where s.rt_id = v_rt and s.side = v_side and s.deleted_at is null order by s.id loop
      v_seq := case when v_side = 'ANODOS' then coalesce(v_y.rank, v_i + 1) else coalesce(v_y.rank + 1, 1) end;
      if v_y.user_seq is distinct from v_seq then
        update rt_stops set user_seq = v_seq where id = v_y.id;
        perform plan_h_audit(p_actor, p_role, 'update', 'rt_stops', v_y.id::text,
                             jsonb_build_object('user_seq', v_y.user_seq), jsonb_build_object('user_seq', v_seq));
      end if;
    end loop;
    perform plan_h_reseq(v_rt, p_actor, p_role);
    for v_y in select bl.local from plan_board_loads bl where bl.rt_id = v_rt and bl.side = v_side
                  and bl.local is distinct from coalesce((L->'set'->>'local')::boolean, false) loop
      update plan_board_loads set local = not v_y.local where rt_id = v_rt and side = v_side;
      perform plan_h_audit(p_actor, p_role, 'update', 'plan_board_loads', v_rt || ':' || v_side,
                           jsonb_build_object('local', v_y.local), jsonb_build_object('local', not v_y.local));
    end loop;
  end loop;

  -- 11. a stop that lost its last leg in this act goes (decision 4)
  perform plan_h_stops_sweep(v_stops, 'board', p_actor, p_role);

  -- 12. a load taken apart (set null): without a vehicle and without money it stops being a load, and its trip is
  -- cancelled when nothing else rides on it (decision 11); with either it stays, empty, where the Weekly shows it
  for L in select value from jsonb_array_elements(v_l) x where not (x.value->>'gone')::boolean and x.value->>'rt' is not null
                                                          and jsonb_typeof(x.value->'set') = 'null' loop
    v_rt := (L->>'rt')::bigint; v_side := L->>'side';
    continue when exists (select 1 from ct_round_trips r where r.id = v_rt
                            and (r.truck_id is not null or r.driver_id is not null or r.partner_id is not null))
               or exists (select 1 from dl_entries e where e.rt_id = v_rt and e.deleted_at is null
                            and (e.trip_value is not null or e.advance is not null or e.expenses is not null))
               or exists (select 1 from ct_cost_lines c where c.rt_id = v_rt);
    delete from plan_board_loads where rt_id = v_rt and side = v_side;
    perform plan_h_audit(p_actor, p_role, 'delete', 'plan_board_loads', v_rt || ':' || v_side,
                         jsonb_build_object('rt_id', v_rt, 'side', v_side), null);
    if not exists (select 1 from plan_board_loads where rt_id = v_rt) then
      perform plan_h_rt_cancel_if_empty(v_rt, 'board', p_actor, p_role);
    end if;
  end loop;

  v_ans := plan_h_ok('plan_board_apply', jsonb_build_object('loads', v_loads, 'new', v_newmap), v_warn, v_notices);
  perform plan_h_remember(p, 'plan_board_apply', v_ans, p_actor, p_role);
  perform plan_h_finish();
  return v_ans;
exception
  when invalid_text_representation or invalid_datetime_format or datetime_field_overflow
       or numeric_value_out_of_range or invalid_parameter_value then
    perform plan_h_raise('bad_input', sqlstate);
end
$f$;

  -- ===== PART 3: RIGHTS AND PROOFS =====
  -- born closed: the Worker (service_role) executes the act; the helpers run only inside it (definer)
  EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', c_act);
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', c_act);
  FOREACH v_sig IN ARRAY c_helpers LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', v_sig);
  END LOOP;
  IF NOT (SELECT prosecdef FROM pg_proc WHERE oid = to_regprocedure(c_act))
     OR NOT has_function_privilege('service_role', c_act, 'EXECUTE')
     OR has_function_privilege('anon', c_act, 'EXECUTE') OR has_function_privilege('authenticated', c_act, 'EXECUTE') THEN
    RAISE EXCEPTION '123 proof: plan_board_apply is not definer + service_role only';
  END IF;
  SELECT count(*) INTO v_k FROM unnest(c_helpers) h
   WHERE has_function_privilege('anon', to_regprocedure(h), 'EXECUTE')
      OR has_function_privilege('authenticated', to_regprocedure(h), 'EXECUTE')
      OR has_function_privilege('service_role', to_regprocedure(h), 'EXECUTE');
  IF v_k <> 0 THEN RAISE EXCEPTION '123 proof: % helper(s) callable from outside', v_k; END IF;
  SELECT count(*) INTO v_trg1 FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND n.nspname = 'public';
  IF v_trg1 <> v_trg0 THEN RAISE EXCEPTION '123 proof: triggers % -> % (123 adds none: B-54 must not move)', v_trg0, v_trg1; END IF;
  PERFORM pg_notify('pgrst', 'reload schema');
  RAISE NOTICE '123 OK: plan_board_apply (service_role only), plan_h_reseq honours the board''s order, 2 closed helpers; triggers % (unchanged)', v_trg1;
END $do$;
