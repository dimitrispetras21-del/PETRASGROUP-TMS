// 121 (the national load board, wave 2a: schema, GET /plan/loads, POST /plan/loads/send; owner 5/12/2026 E1, E9, E11)
// on the production-shaped PGlite copy as production holds it on 5/12: prod-shaped-093.mjs + the migrations since that
// wrote plan_board (095 ... 115). The copy's plan_board is asserted equal to the live md5 121 guards on (SELECT 5/12).
// Every behaviour case runs inside a transaction that is always rolled back and reads ROWS - shipments, audit_log,
// plan_board_loads - never only an answer.
// Run: cd tms-auditor && npm install && node --test test/plan-121.test.mjs
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { TRG } from './prod-shaped-072.mjs';
import { prodShaped093 } from './prod-shaped-093.mjs';
import { migrationFile } from '../lib/db.mjs';
import { facts } from '../../worker/migrations/drafts/tools/build-121.mjs';

const read = (f) => fs.readFileSync(migrationFile(f), 'utf8');
const one = async (db, sql, p) => (await db.query(sql, p)).rows[0];
async function errorOf(db, sql, p) { try { if (p) await db.query(sql, p); else await db.exec(sql); return null; } catch (e) { return String(e.message); } }
const P = '121_plan_load_board';
const N = (x) => (x === null || x === undefined ? x : Number(x));
// production on 5/12 (SELECT): the migrations after 093 that wrote plan_board, in their order, then 114 and 115
const SINCE_093 = ['095_plan_small_relaxed.sql', '096_plan_handover_accept_busy.sql', '097_plan_vs_state_hub_only.sql',
  '098_plan_transfer_point.sql', '099_plan_transfer.sql', '102_plan_drafts.sql', '109_plan_board_intl_trips.sql',
  '110_plan_rt_expect_change.sql', '112_plan_board_local_truck.sql', '114_plan_split_at_loading.sql', '115_rt_partner_plates.sql'];

// test rows only: TEST 121 ... names, T121- references
const HELPERS = `
CREATE SEQUENCE t121_n;
CREATE FUNCTION t121_loc() RETURNS bigint LANGUAGE sql AS
  $t$ insert into locations (legacy_id, name) values ('r121L' || nextval('t121_n'), 'TEST 121 ' || currval('t121_n')) returning id $t$;
CREATE FUNCTION t121_truck() RETURNS bigint LANGUAGE sql AS
  $t$ insert into trucks (license_plate) values ('TEST-121-' || nextval('t121_n')) returning id $t$;
-- a national order of p_pal pallets on p_day, side p_dir ('A' south -> north, 'K' north -> south, null = none)
CREATE FUNCTION t121_order(p_dir text, p_day date, p_pal numeric) RETURNS bigint LANGUAGE plpgsql AS $t$
declare n bigint;
begin
  insert into national_orders (legacy_id, client_id, reference, price, pallets, direction)
  values ('r121N' || nextval('t121_n'), (select min(id) from clients), 'T121-' || currval('t121_n'), 100, p_pal,
          case p_dir when 'A' then 'South' || chr(8594) || 'North' when 'K' then 'North' || chr(8594) || 'South' end)
  returning id into n;
  insert into shipments (nat_order_id, origin_location_id, dest_location_id, pallets, load_from, load_to, deliver_from,
                         deliver_to, created_by)
  values (n, t121_loc(), t121_loc(), p_pal, p_day + time '08:00', p_day + time '09:00', p_day + time '18:00',
          p_day + time '19:00', 'test:121');
  insert into shipment_pieces (shipment_id, pallets, created_by)
  select id, p_pal, 'test:121' from shipments where nat_order_id = n;
  return n;
end $t$;
CREATE FUNCTION t121_piece(p_nat bigint) RETURNS bigint LANGUAGE sql AS
  $t$ select sp.id from shipment_pieces sp join shipments sh on sh.id = sp.shipment_id where sh.nat_order_id = p_nat $t$;
CREATE FUNCTION t121_ship(p_nat bigint) RETURNS bigint LANGUAGE sql AS $t$ select id from shipments where nat_order_id = p_nat $t$;
-- the normal way (POST /plan/legs): a NEW trip takes the piece from its start to its end on its day
CREATE FUNCTION t121_put(p_piece bigint, p_new_rt jsonb, p_side text) RETURNS bigint LANGUAGE plpgsql AS $t$
declare r jsonb; v record;
begin
  select vs.nat_from_location_id f, vs.nat_to_location_id t, vs.nat_ready_day d into v
    from shipment_pieces sp join v_shipments vs on vs.shipment_id = sp.shipment_id where sp.id = p_piece;
  r := plan_put_pieces(jsonb_build_object(
         'pieces', jsonb_build_array(jsonb_build_object('piece_id', p_piece, 'pickup', 'p', 'drop', 'd')),
         'target', jsonb_build_object('new_rt', p_new_rt, 'side', p_side),
         'stops', jsonb_build_array(
           jsonb_build_object('ref', 'p', 'location_id', v.f, 'side', p_side,
             'planned_from', (v.d + time '08:00')::text || '+02', 'planned_to', (v.d + time '09:00')::text || '+02'),
           jsonb_build_object('ref', 'd', 'location_id', v.t, 'side', p_side,
             'planned_from', (v.d + time '18:00')::text || '+02', 'planned_to', (v.d + time '19:00')::text || '+02'))),
       'test:121', 'dispatcher');
  perform set_config('plan.writer', '', true);
  set constraints all deferred;
  return (r->'ids'->>'rt_id')::bigint;
end $t$;`;

const state = (db) => one(db, `SELECT
  (SELECT count(*)::int FROM information_schema.columns WHERE table_schema = 'public' AND (
       (table_name = 'shipments' AND column_name IN ('board_at', 'board_by'))
    OR (table_name = 'shipment_pieces' AND column_name IN ('not_there_at', 'not_there_by'))
    OR (table_name = 'rt_stops' AND column_name = 'user_seq')
    OR (table_name = 'piece_legs' AND column_name = 'hour_note'))) AS cols,
  to_regclass('public.plan_board_loads') IS NOT NULL AS tbl,
  (SELECT count(*)::int FROM pg_proc WHERE proname IN ('plan_loads_read', 'plan_board_send')) AS fns,
  (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.plan_board(date,text)'::regprocedure) AS brd,
  (SELECT red_value FROM monitoring.checks WHERE id = 'B-54') AS b54, (${TRG}) AS trg`);
async function scenario(db, steps) {
  await db.exec('BEGIN');
  try { return await steps(); } finally { await db.exec('ROLLBACK'); }
}
const loads = (db, from) => one(db, `SELECT plan_loads_read($1::date, 'dispatcher') AS r`, [from]).then((x) => x.r);
const send = (db, body, role = 'dispatcher') => one(db, `SELECT plan_board_send($1::jsonb, 'test:121', $2) AS a`, [JSON.stringify(body), role]).then((x) => x.a);
const errSend = (db, body) => errorOf(db, `SELECT plan_board_send($1::jsonb, 'test:121', 'dispatcher')`, [JSON.stringify(body)]);
const pointOf = (r, ship) => r.points.find((p) => Number(p.shipment_id) === Number(ship));

test('121 on the production-shaped copy (5/12): before, dry run, GO, the read, the send, rollback', async (t) => {
  const db = await prodShaped093();
  for (const f of SINCE_093) await db.exec(read(f));
  await db.exec(HELPERS);
  await db.exec(`UPDATE monitoring.checks SET red_value = (${TRG}), baseline = NULL WHERE id = 'B-54'`);
  const { consts: c } = facts(read(`${P}.sql`));
  const live = await state(db);

  await t.test('the copy holds the plan_board text 121 guards on (production 5/12)', () => {
    assert.strictEqual(live.brd, c.m_brd_live);
    assert.deepStrictEqual([live.cols, live.tbl, live.fns], [0, false, 0]);
  });

  await t.test('the dry run runs to its end and keeps nothing', async () => {
    const msg = await errorOf(db, read(`${P}_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 121 finished - EVERYTHING UNDONE/, msg);
    assert.ok(msg.includes(`columns 6, table yes, read yes, send yes, triggers ${live.trg}`), msg);
    assert.deepStrictEqual(await state(db), live);
  });

  await t.test('121 runs; verify is all true; a second run refuses; plan_board is untouched', async () => {
    assert.strictEqual(await errorOf(db, read(`${P}.sql`)), null);
    const s = await state(db);
    assert.deepStrictEqual([s.cols, s.tbl, s.fns, s.brd, s.trg], [6, true, 2, c.m_brd_live, live.trg]);
    const v = await one(db, read(`${P}_verify.sql`));
    assert.ok(Object.values(v).every((x) => x === true), JSON.stringify(v));
    assert.match(await errorOf(db, read(`${P}.sql`)) ?? '', /121 has run, nothing to do/);
  });

  await t.test('the read: the side, the day and the place of a point; from p_from on (E9); n = what the board can use', () => scenario(db, async () => {
    const a = N((await one(db, `SELECT t121_order('A', '2026-12-07', 10) AS id`)).id);
    const k = N((await one(db, `SELECT t121_order('K', '2026-12-08', 6) AS id`)).id);
    const none = N((await one(db, `SELECT t121_order(null, '2026-12-07', 4) AS id`)).id);
    const r = await loads(db, '2026-12-07');
    const pa = pointOf(r, (await one(db, 'SELECT t121_ship($1) AS s', [a])).s);
    assert.deepStrictEqual([pa.side, pa.day, N(pa.n), N(pa.waiting), N(pa.on_loads), pa.sent, N(pa.nat_order_id)], ['ANODOS', '2026-12-07', 10, 10, 0, false, a]);
    assert.match(pa.place, /^TEST 121 /);
    const pk = pointOf(r, (await one(db, 'SELECT t121_ship($1) AS s', [k])).s);
    assert.deepStrictEqual([pk.side, pk.day, N(pk.n)], ['KATHODOS', '2026-12-08', 6]);
    assert.strictEqual(pointOf(r, (await one(db, 'SELECT t121_ship($1) AS s', [none])).s), undefined, 'an order without a side is not the board\'s');
    // E9: before the day it opens, nothing older is offered
    assert.strictEqual(pointOf(await loads(db, '2026-12-08'), pa.shipment_id), undefined);
    assert.deepStrictEqual(r.loads, []);
    // a point a Weekly truck carries is not the board's (n = 0): it never reads as waiting here
    await one(db, `SELECT t121_put(t121_piece($1), jsonb_build_object('trip_type', 'OWNED', 'truck_id', t121_truck()), 'ANODOS')`, [a]);
    assert.strictEqual(pointOf(await loads(db, '2026-12-07'), pa.shipment_id), undefined);
  }));

  await t.test('the send marks every point and writes one audit row each; again = already; rule 5 refuses a stale screen', () => scenario(db, async () => {
    const a = N((await one(db, `SELECT t121_order('A', '2026-12-07', 10) AS id`)).id);
    const ship = N((await one(db, 'SELECT t121_ship($1) AS s', [a])).s);
    const ans = await send(db, { nat_order_id: a, sent: true, expect: false });
    assert.deepStrictEqual([ans.ok, ans.already, ans.sent], [true, false, true]);
    const row = await one(db, 'SELECT board_at IS NOT NULL AS on, board_by FROM shipments WHERE id = $1', [ship]);
    assert.deepStrictEqual([row.on, row.board_by], [true, 'test:121']);
    const au = await one(db, `SELECT count(*)::int n FROM audit_log WHERE table_name = 'shipments' AND record_id = $1 AND actor = 'test:121'`, [String(ship)]);
    assert.strictEqual(au.n, 1);
    assert.strictEqual(pointOf(await loads(db, '2026-12-07'), ship).sent, true);
    assert.strictEqual((await send(db, { nat_order_id: a, sent: true, expect: true })).already, true);
    await db.exec('SAVEPOINT s');
    assert.match(await errSend(db, { nat_order_id: a, sent: false, expect: false }) ?? '', /board_changed:\d+:2026-/);
    await db.exec('ROLLBACK TO SAVEPOINT s');
    // out again while untouched
    assert.strictEqual((await send(db, { nat_order_id: a, sent: false, expect: true })).sent, false);
    assert.strictEqual((await one(db, 'SELECT board_at FROM shipments WHERE id = $1', [ship])).board_at, null);
    assert.match(await errSend(db, { nat_order_id: a, sent: true, expect: true }) ?? '', /board_changed:\d+:out/);
  }));

  await t.test('a board load: its lines, the point always read (whatever its day), and the send cannot take it out', () => scenario(db, async () => {
    const a = N((await one(db, `SELECT t121_order('A', '2026-12-07', 10) AS id`)).id);
    const ship = N((await one(db, 'SELECT t121_ship($1) AS s', [a])).s);
    await send(db, { nat_order_id: a, sent: true, expect: false });
    const rt = N((await one(db, `SELECT t121_put(t121_piece($1), '{"trip_type":"OWNED","later":true}'::jsonb, 'ANODOS') AS id`, [a])).id);
    await db.query(`INSERT INTO plan_board_loads (rt_id, side, created_by) VALUES ($1, 'ANODOS', 'test:121')`, [rt]);
    const r = await loads(db, '2026-12-20');
    const p = pointOf(r, ship);
    assert.deepStrictEqual([N(p.n), N(p.waiting), N(p.on_loads)], [10, 0, 10]);
    assert.strictEqual(r.loads.length, 1);
    const l = r.loads[0];
    assert.deepStrictEqual([N(l.rt_id), l.side, l.day, l.local, l.truck, l.lines.length], [rt, 'ANODOS', '2026-12-07', false, null, 1]);
    assert.deepStrictEqual([N(l.lines[0].shipment_id), N(l.lines[0].pallets), l.lines[0].hour], [ship, 10, null]);
    assert.strictEqual(N(l.other), 0);
    await db.exec('SAVEPOINT s');
    assert.match(await errSend(db, { nat_order_id: a, sent: false, expect: true }) ?? '', /board_in_use:/);
    await db.exec('ROLLBACK TO SAVEPOINT s');
    // the hour is a free note; the base keeps its shape only
    assert.match(await errorOf(db, `UPDATE piece_legs SET hour_note = '08:00-10:00:00' WHERE rt_id = $1`, [rt]) ?? '', /piece_legs_hour_note/);
    await db.exec('ROLLBACK TO SAVEPOINT s');
    await db.query(`UPDATE piece_legs SET hour_note = '08:00-10:00' WHERE rt_id = $1`, [rt]);
    assert.strictEqual((await loads(db, '2026-12-07')).loads[0].lines[0].hour, '08:00-10:00');
    // a cancelled trip is no load
    await db.query(`UPDATE ct_round_trips SET status = 'cancelled' WHERE id = $1`, [rt]);
    assert.deepStrictEqual((await loads(db, '2026-12-07')).loads, []);
  }));

  await t.test('a point added to a sent order is marked by the next send of it (expect true); the rest stay as they were', () => scenario(db, async () => {
    const a = N((await one(db, `SELECT t121_order('A', '2026-12-07', 10) AS id`)).id);
    const first = N((await one(db, 'SELECT t121_ship($1) AS s', [a])).s);
    await send(db, { nat_order_id: a, sent: true, expect: false });
    const at0 = (await one(db, 'SELECT board_at FROM shipments WHERE id = $1', [first])).board_at;
    // the point and its piece in ONE statement: the pieces-sum rule (071) is checked at its end
    const added = N((await one(db, `WITH s AS (INSERT INTO shipments (nat_order_id, origin_location_id, dest_location_id, pallets, load_from,
        load_to, deliver_from, deliver_to, created_by)
      SELECT nat_order_id, origin_location_id, dest_location_id, 3, load_from, load_to, deliver_from, deliver_to, 'test:121'
        FROM shipments WHERE id = $1 RETURNING id), p AS (INSERT INTO shipment_pieces (shipment_id, pallets, created_by)
      SELECT id, 3, 'test:121' FROM s) SELECT id FROM s`, [first])).id);
    assert.strictEqual(pointOf(await loads(db, '2026-12-07'), added).sent, false);
    const ans = await send(db, { nat_order_id: a, sent: true, expect: true });
    assert.deepStrictEqual([ans.already, ans.sent], [false, true]);
    assert.strictEqual(pointOf(await loads(db, '2026-12-07'), added).sent, true);
    assert.deepStrictEqual((await one(db, 'SELECT board_at FROM shipments WHERE id = $1', [first])).board_at, at0, 'the first point keeps its mark');
    assert.strictEqual((await send(db, { nat_order_id: a, sent: true, expect: true })).already, true);
  }));

  await t.test('a board load counts only the points of its own side; what it carries of the other side is "other", never a line', () => scenario(db, async () => {
    const a = N((await one(db, `SELECT t121_order('A', '2026-12-07', 10) AS id`)).id);
    const err = await errorOf(db, `SELECT t121_put(t121_piece($1), '{"trip_type":"OWNED","later":true}'::jsonb, 'KATHODOS')`, [a]);
    if (err) { t.diagnostic('plan_put_pieces refuses an ANODOS point on KATHODOS stops: ' + err); return; }
    const rt = N((await one(db, `SELECT max(rt_id) AS id FROM piece_legs WHERE piece_id = t121_piece($1)`, [a])).id);
    await db.query(`INSERT INTO plan_board_loads (rt_id, side, created_by) VALUES ($1, 'KATHODOS', 'test:121')`, [rt]);
    const r = await loads(db, '2026-12-07');
    const l = r.loads.find((x) => N(x.rt_id) === rt);
    assert.deepStrictEqual([l.side, l.lines.length, N(l.other)], ['KATHODOS', 0, 10]);
    const ship = N((await one(db, 'SELECT t121_ship($1) AS s', [a])).s);
    const p = pointOf(r, ship);
    assert.ok(!p || N(p.on_loads) === 0, 'the ANODOS point does not count a KATHODOS load as its own');
  }));

  await t.test('refused in words: unknown key, both ids or none, no expect, no side, the role; the base pairs behind them', () => scenario(db, async () => {
    const a = N((await one(db, `SELECT t121_order('A', '2026-12-07', 10) AS id`)).id);
    const none = N((await one(db, `SELECT t121_order(null, '2026-12-07', 4) AS id`)).id);
    const cases = [
      [{ nat_order_id: a, sent: true, expect: false, x: 1 }, /bad_input:p\.x/],
      [{ nat_order_id: a, order_id: 1, sent: true, expect: false }, /bad_input:order_id\|nat_order_id/],
      [{ sent: true, expect: false }, /bad_input:order_id\|nat_order_id/],
      [{ nat_order_id: String(a), sent: true, expect: false }, /bad_input:order_id\|nat_order_id/],
      [{ nat_order_id: a, sent: 'yes', expect: false }, /bad_input:sent/],
      [{ nat_order_id: a, sent: true }, /bad_input:expect/],
      [{ nat_order_id: none, sent: true, expect: false }, /board_no_points:/],
    ];
    for (const [body, re] of cases) {
      await db.exec('SAVEPOINT s');
      assert.match(await errSend(db, body) ?? '', re, JSON.stringify(body));
      await db.exec('ROLLBACK TO SAVEPOINT s');
    }
    await db.exec('SAVEPOINT s');
    assert.match(await errorOf(db, `SELECT plan_board_send($1::jsonb, 'test:121', 'driver')`, [JSON.stringify({ nat_order_id: a, sent: true, expect: false })]) ?? '', /no_actor:role/);
    await db.exec('ROLLBACK TO SAVEPOINT s');
    assert.match(await errorOf(db, `SELECT plan_loads_read('infinity'::date, 'dispatcher')`) ?? '', /bad_input:from/);
    await db.exec('ROLLBACK TO SAVEPOINT s');
    assert.match(await errorOf(db, `UPDATE shipments SET board_at = now() WHERE nat_order_id = $1`, [a]) ?? '', /shipments_board_pair/);
    await db.exec('ROLLBACK TO SAVEPOINT s');
    assert.match(await errorOf(db, `INSERT INTO plan_board_loads (rt_id, side, created_by) SELECT min(id), 'NORTH', 'x' FROM ct_round_trips`) ?? '', /plan_board_loads_side/);
    await db.exec('ROLLBACK TO SAVEPOINT s');
  }));

  await t.test('the rollback refuses while a point is sent; its dry run keeps nothing; then everything is back', async () => {
    const a = N((await one(db, `SELECT t121_order('A', '2026-12-07', 10) AS id`)).id);
    await send(db, { nat_order_id: a, sent: true, expect: false });
    assert.match(await errorOf(db, read(`${P}_rollback.sql`)) ?? '', /1 rows hold what the board wrote/);
    await send(db, { nat_order_id: a, sent: false, expect: true });
    const before = await state(db);
    const msg = await errorOf(db, read(`${P}_rollback_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 121 ROLLBACK finished - EVERYTHING UNDONE/, msg);
    assert.ok(msg.includes(`columns 0, table no, read no, send no, triggers ${live.trg}`), msg);
    assert.deepStrictEqual(await state(db), before);
    assert.strictEqual(await errorOf(db, read(`${P}_rollback.sql`)), null);
    assert.deepStrictEqual(await state(db), live, 'every column, table and count as before 121');
    assert.match(await errorOf(db, read(`${P}_rollback.sql`)) ?? '', /121 has not run, nothing to reverse/);
  });

  await t.test('after the rollback 121 runs again (the reverse is complete)', async () => {
    assert.strictEqual(await errorOf(db, read(`${P}.sql`)), null);
    assert.strictEqual((await state(db)).fns, 2);
  });
});
