// 122 (the national load board, wave 2b: POST /plan/loads/apply writes the board's loads; owner 5/12/2026 E1, E11)
// on the production-shaped PGlite copy as production holds it on 5/12: prod-shaped-093.mjs + the migrations since that
// wrote plan_board (095 ... 115) + 121. The texts 122 guards on are asserted equal to the live md5s (SELECT 5/12) by
// the dry run itself (it stops on any other text). Every behaviour case runs inside a transaction that is always
// rolled back and reads ROWS - piece_legs, shipment_pieces, rt_stops, plan_board_loads, ct_round_trips - never only an
// answer. Run: cd tms-auditor && npm install && node --test test/plan-122.test.mjs
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { TRG } from './prod-shaped-072.mjs';
import { prodShaped093 } from './prod-shaped-093.mjs';
import { migrationFile } from '../lib/db.mjs';
import { facts } from '../../worker/migrations/drafts/tools/build-122.mjs';

const read = (f) => fs.readFileSync(migrationFile(f), 'utf8');
const one = async (db, sql, p) => (await db.query(sql, p)).rows[0];
const all = async (db, sql, p) => (await db.query(sql, p)).rows;
async function errorOf(db, sql, p) { try { if (p) await db.query(sql, p); else await db.exec(sql); return null; } catch (e) { return String(e.message); } }
const P = '122_plan_board_apply';
const N = (x) => (x === null || x === undefined ? x : Number(x));
const SINCE_093 = ['095_plan_small_relaxed.sql', '096_plan_handover_accept_busy.sql', '097_plan_vs_state_hub_only.sql',
  '098_plan_transfer_point.sql', '099_plan_transfer.sql', '102_plan_drafts.sql', '109_plan_board_intl_trips.sql',
  '110_plan_rt_expect_change.sql', '112_plan_board_local_truck.sql', '114_plan_split_at_loading.sql', '115_rt_partner_plates.sql',
  '121_plan_load_board.sql'];

// test rows only: TEST 122 ... names, T122- references
const HELPERS = `
CREATE SEQUENCE t122_n;
CREATE FUNCTION t122_loc() RETURNS bigint LANGUAGE sql AS
  $t$ insert into locations (legacy_id, name) values ('r122L' || nextval('t122_n'), 'TEST 122 ' || currval('t122_n')) returning id $t$;
-- a national order of p_pal pallets on p_day, side p_dir ('A' south -> north, 'K' north -> south), sent to the board
CREATE FUNCTION t122_point(p_dir text, p_day date, p_pal numeric) RETURNS bigint LANGUAGE plpgsql AS $t$
declare n bigint; s bigint;
begin
  insert into national_orders (legacy_id, client_id, reference, price, pallets, direction)
  values ('r122N' || nextval('t122_n'), (select min(id) from clients), 'T122-' || currval('t122_n'), 100, p_pal,
          case p_dir when 'A' then 'South' || chr(8594) || 'North' when 'K' then 'North' || chr(8594) || 'South' end)
  returning id into n;
  insert into shipments (nat_order_id, origin_location_id, dest_location_id, pallets, load_from, load_to, deliver_from,
                         deliver_to, created_by)
  values (n, t122_loc(), t122_loc(), p_pal, p_day + time '08:00', p_day + time '09:00', p_day + time '18:00',
          p_day + time '19:00', 'test:122') returning id into s;
  insert into shipment_pieces (shipment_id, pallets, created_by) values (s, p_pal, 'test:122');
  perform plan_board_send(jsonb_build_object('nat_order_id', n, 'sent', true, 'expect', false), 'test:122', 'dispatcher');
  perform set_config('plan.writer', '', true);
  set constraints all deferred;
  return s;
end $t$;`;

const state = (db) => one(db, `SELECT
  (SELECT count(*)::int FROM pg_proc WHERE proname IN ('plan_board_apply', 'plan_h_board_load', 'plan_h_board_split')) AS fns,
  (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.plan_h_reseq(bigint,text,text)'::regprocedure) AS reseq,
  (SELECT red_value FROM monitoring.checks WHERE id = 'B-54') AS b54, (${TRG}) AS trg`);
async function scenario(db, steps) {
  await db.exec('BEGIN');
  try { return await steps(); } finally { await db.exec('ROLLBACK'); }
}
// one act, as the Worker calls it; after it the next act may run in the same transaction (plan_h_finish left the rules
// immediate): defer them again, as a new PostgREST transaction would
async function apply(db, expect, set, rid = crypto.randomUUID(), role = 'dispatcher') {
  const a = (await one(db, `SELECT plan_board_apply($1::jsonb, 'test:122', $2) AS a`,
    [JSON.stringify({ request_id: rid, expect, set }), role])).a;
  await db.exec(`SELECT set_config('plan.writer', '', true); SET CONSTRAINTS ALL DEFERRED;`);
  return a;
}
async function refused(db, expect, set) {
  await db.exec('SAVEPOINT r');
  const e = await errorOf(db, `SELECT plan_board_apply($1::jsonb, 'test:122', 'dispatcher')`,
    [JSON.stringify({ request_id: crypto.randomUUID(), expect, set })]);
  await db.exec('ROLLBACK TO SAVEPOINT r');
  return e ?? '';
}
const loads = (db, from = '2026-12-01') => one(db, `SELECT plan_loads_read($1::date, 'dispatcher') AS r`, [from]).then((x) => x.r);
const pointOf = (r, ship) => r.points.find((p) => N(p.shipment_id) === N(ship));
const loadOf = (r, rt, side) => r.loads.find((l) => N(l.rt_id) === N(rt) && l.side === side);
// what the screen saw of a load, as the read gives it (the expect of the next act)
const seen = (l) => ({ day: l.day, local: l.local, lines: l.lines.map((x) => ({ shipment_id: N(x.shipment_id), pallets: N(x.pallets), hour: x.hour })) });
const line = (s, n, hour = null) => ({ shipment_id: N(s), pallets: n, hour });
const newLoad = (s, n, extra = {}) => [{ 'load:new1:ANODOS': null }, { 'load:new1:ANODOS': { day: '2026-12-07', lines: [line(s, n)], local: false, ...extra } }];

test('122 on the production-shaped copy (5/12): dry run, GO, the act, refusals, rollback', async (t) => {
  const db = await prodShaped093();
  for (const f of SINCE_093) await db.exec(read(f));
  await db.exec(HELPERS);
  await db.exec(`UPDATE monitoring.checks SET red_value = (${TRG}), baseline = NULL WHERE id = 'B-54'`);
  const { consts: c } = facts(read(`${P}.sql`));
  const live = await state(db);

  await t.test('the copy holds the plan_h_reseq text 122 patches (production 5/12)', () => {
    assert.strictEqual(live.reseq, c.m_reseq_live);
    assert.strictEqual(live.fns, 0);
  });

  await t.test('the dry run runs to its end (every guard passed) and keeps nothing', async () => {
    const msg = await errorOf(db, read(`${P}_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 122 finished - EVERYTHING UNDONE/, msg);
    assert.ok(msg.includes(`apply yes, helpers 2, reseq board, triggers ${live.trg}`), msg);
    assert.deepStrictEqual(await state(db), live);
  });

  await t.test('122 runs; verify is all true; a second run refuses', async () => {
    assert.strictEqual(await errorOf(db, read(`${P}.sql`)), null);
    const s = await state(db);
    assert.deepStrictEqual([s.fns, s.reseq, s.trg], [3, c.m_reseq_new, live.trg]);
    const v = await one(db, read(`${P}_verify.sql`));
    assert.ok(Object.values(v).every((x) => x === true), JSON.stringify(v));
    assert.match(await errorOf(db, read(`${P}.sql`)) ?? '', /122 has run, nothing to do/);
  });

  await t.test('a new load: a later trip without a truck, its board row, its line with the hour; the point is on it', () => scenario(db, async () => {
    const s = await one(db, `SELECT t122_point('A', '2026-12-07', 10) AS s`).then((x) => x.s);
    const ans = await apply(db, { 'load:new1:ANODOS': null },
      { 'load:new1:ANODOS': { day: '2026-12-07', lines: [line(s, 10, '08:00')], local: true } });
    assert.strictEqual(ans.ok, true);
    const rt = N(ans.ids.new['load:new1:ANODOS']);
    assert.ok(rt > 0);
    assert.deepStrictEqual([N(ans.ids.loads['load:new1:ANODOS'].rt_id), ans.ids.loads['load:new1:ANODOS'].side], [rt, 'ANODOS']);
    const r = await one(db, 'SELECT status, truck_id, driver_id, partner_id FROM ct_round_trips WHERE id = $1', [rt]);
    assert.deepStrictEqual([r.truck_id, r.driver_id, r.partner_id], [null, null, null]);
    assert.notStrictEqual(r.status, 'cancelled');
    assert.strictEqual((await one(db, `SELECT local FROM plan_board_loads WHERE rt_id = $1 AND side = 'ANODOS'`, [rt])).local, true);
    const legs = await all(db, 'SELECT l.hour_note, sp.pallets FROM piece_legs l JOIN shipment_pieces sp ON sp.id = l.piece_id WHERE l.rt_id = $1 AND l.deleted_at IS NULL', [rt]);
    assert.deepStrictEqual(legs.map((x) => [x.hour_note, N(x.pallets)]), [['08:00', 10]]);
    const rd = await loads(db);
    const p = pointOf(rd, s);
    assert.deepStrictEqual([N(p.waiting), N(p.on_loads)], [0, 10]);
    assert.deepStrictEqual(seen(loadOf(rd, rt, 'ANODOS')), { day: '2026-12-07', local: true, lines: [line(s, 10, '08:00')] });
    const au = await one(db, `SELECT count(*)::int n FROM audit_log WHERE actor = 'test:122' AND table_name = 'plan_board_loads'`);
    assert.strictEqual(au.n, 1);
  }));

  await t.test('part of a point: the piece splits at its loading point (114); more, less, and the rest waits as parts', () => scenario(db, async () => {
    const s = await one(db, `SELECT t122_point('A', '2026-12-07', 10) AS s`).then((x) => x.s);
    const a1 = await apply(db, ...newLoad(s, 4));
    const rt = N(a1.ids.new['load:new1:ANODOS']), key = `load:${rt}:ANODOS`;
    let rd = await loads(db), p = pointOf(rd, s);
    assert.deepStrictEqual([N(p.waiting), N(p.on_loads), N(p.n)], [6, 4, 10]);
    const split = await one(db, 'SELECT count(*) FILTER (WHERE split_at IS NOT NULL)::int AS parents, count(*) FILTER (WHERE parent_piece_id IS NOT NULL)::int AS parts FROM shipment_pieces WHERE shipment_id = $1', [s]);
    assert.deepStrictEqual([split.parents, split.parts], [1, 2]);
    let l = loadOf(rd, rt, 'ANODOS');
    await apply(db, { [key]: seen(l) }, { [key]: { ...seen(l), lines: [line(s, 10)] } });
    rd = await loads(db); p = pointOf(rd, s);
    assert.deepStrictEqual([N(p.waiting), N(p.on_loads)], [0, 10]);
    // down to 3: the smallest leg goes (4), then 1 of what now waits is taken back - a leg is never changed in place
    l = loadOf(rd, rt, 'ANODOS');
    await apply(db, { [key]: seen(l) }, { [key]: { ...seen(l), lines: [line(s, 3)] } });
    rd = await loads(db); p = pointOf(rd, s);
    assert.deepStrictEqual([N(p.waiting), N(p.on_loads), N(p.n)], [7, 3, 10]);
    assert.deepStrictEqual(seen(loadOf(rd, rt, 'ANODOS')).lines, [line(s, 3)]);
    const sum = await one(db, 'SELECT sum(sp.pallets)::int AS n FROM piece_legs l JOIN shipment_pieces sp ON sp.id = l.piece_id WHERE l.rt_id = $1 AND l.deleted_at IS NULL', [rt]);
    assert.strictEqual(sum.n, 3);
  }));

  await t.test('rule 5: a load not as the screen saw it is refused (board_changed) and NOTHING of the act is written', () => scenario(db, async () => {
    const s = await one(db, `SELECT t122_point('A', '2026-12-07', 10) AS s`).then((x) => x.s);
    const s2 = await one(db, `SELECT t122_point('A', '2026-12-07', 5) AS s`).then((x) => x.s);
    const a1 = await apply(db, ...newLoad(s, 10));
    const rt = N(a1.ids.new['load:new1:ANODOS']), key = `load:${rt}:ANODOS`;
    const l = seen(loadOf(await loads(db), rt, 'ANODOS'));
    const legs0 = await one(db, 'SELECT count(*)::int n FROM piece_legs');
    const e = await refused(db, { [key]: { ...l, lines: [line(s, 9)] }, 'load:new2:ANODOS': null },
      { [key]: { ...l, lines: [] }, 'load:new2:ANODOS': { day: '2026-12-07', lines: [line(s2, 5)], local: false } });
    assert.match(e, /board_changed/);
    assert.ok(e.includes(key), e);
    assert.strictEqual((await one(db, 'SELECT count(*)::int n FROM piece_legs')).n, legs0.n);
    assert.match(await refused(db, { [`gone:${s2}`]: 2 }, { [`gone:${s2}`]: 0 }), /board_changed/);
  }));

  await t.test('his order of the lines is the order of the stops, and he can turn it round', () => scenario(db, async () => {
    const a = await one(db, `SELECT t122_point('A', '2026-12-07', 4) AS s`).then((x) => x.s);
    const b = await one(db, `SELECT t122_point('A', '2026-12-07', 3) AS s`).then((x) => x.s);
    const a1 = await apply(db, { 'load:new1:ANODOS': null }, { 'load:new1:ANODOS': { day: '2026-12-07', lines: [line(b, 3), line(a, 4)], local: false } });
    const rt = N(a1.ids.new['load:new1:ANODOS']), key = `load:${rt}:ANODOS`;
    const order = async () => (await all(db, `SELECT sh.id AS ship FROM rt_stops st
        JOIN piece_legs l ON l.pickup_stop_id = st.id AND l.deleted_at IS NULL
        JOIN shipment_pieces sp ON sp.id = l.piece_id JOIN shipments sh ON sh.id = sp.shipment_id
       WHERE st.rt_id = $1 AND st.deleted_at IS NULL ORDER BY st.seq`, [rt])).map((x) => N(x.ship));
    assert.deepStrictEqual(await order(), [N(b), N(a)]);
    assert.deepStrictEqual(loadOf(await loads(db), rt, 'ANODOS').lines.map((x) => N(x.shipment_id)), [N(b), N(a)]);
    const l = seen(loadOf(await loads(db), rt, 'ANODOS'));
    await apply(db, { [key]: l }, { [key]: { ...l, lines: [line(a, 4), line(b, 3)] } });
    assert.deepStrictEqual(await order(), [N(a), N(b)]);
    const us = await all(db, `SELECT user_seq FROM rt_stops WHERE rt_id = $1 AND deleted_at IS NULL ORDER BY seq`, [rt]);
    assert.ok(us.every((x) => x.user_seq !== null), JSON.stringify(us));
  }));

  await t.test('KATHODOS: his order is the order of the unloadings; the loadings come first', () => scenario(db, async () => {
    const a = await one(db, `SELECT t122_point('K', '2026-12-08', 4) AS s`).then((x) => x.s);
    const b = await one(db, `SELECT t122_point('K', '2026-12-08', 3) AS s`).then((x) => x.s);
    const a1 = await apply(db, { 'load:new1:KATHODOS': null }, { 'load:new1:KATHODOS': { day: '2026-12-08', lines: [line(b, 3), line(a, 4)], local: false } });
    const rt = N(a1.ids.new['load:new1:KATHODOS']), key = `load:${rt}:KATHODOS`;
    const drops = async () => (await all(db, `SELECT sh.id AS ship FROM rt_stops st
        JOIN piece_legs l ON l.drop_stop_id = st.id AND l.deleted_at IS NULL
        JOIN shipment_pieces sp ON sp.id = l.piece_id JOIN shipments sh ON sh.id = sp.shipment_id
       WHERE st.rt_id = $1 AND st.deleted_at IS NULL ORDER BY st.seq`, [rt])).map((x) => N(x.ship));
    assert.deepStrictEqual(await drops(), [N(b), N(a)]);
    const l = seen(loadOf(await loads(db), rt, 'KATHODOS'));
    assert.deepStrictEqual(l.lines.map((x) => x.shipment_id), [N(b), N(a)]);
    await apply(db, { [key]: l }, { [key]: { ...l, lines: [line(a, 4), line(b, 3)] } });
    assert.deepStrictEqual(await drops(), [N(a), N(b)]);
    // every loading before every unloading
    const seq = await one(db, `SELECT max(ps.seq) AS lastpick, min(ds.seq) AS firstdrop FROM piece_legs l
        JOIN rt_stops ps ON ps.id = l.pickup_stop_id JOIN rt_stops ds ON ds.id = l.drop_stop_id
       WHERE l.rt_id = $1 AND l.deleted_at IS NULL`, [rt]);
    assert.ok(N(seq.lastpick) < N(seq.firstdrop), JSON.stringify(seq));
  }));

  await t.test('"these do not exist": struck from what waits (split when part), counted apart; and back', () => scenario(db, async () => {
    const s = await one(db, `SELECT t122_point('A', '2026-12-07', 10) AS s`).then((x) => x.s);
    await apply(db, { [`gone:${s}`]: null }, { [`gone:${s}`]: 2 });
    let p = pointOf(await loads(db), s);
    assert.deepStrictEqual([N(p.waiting), N(p.not_there), N(p.n)], [8, 2, 10]);
    const st = await one(db, `SELECT count(*)::int n, max(not_there_by) AS by FROM shipment_pieces WHERE shipment_id = $1 AND not_there_at IS NOT NULL AND split_at IS NULL`, [s]);
    assert.deepStrictEqual([st.n, st.by], [1, 'test:122']);
    assert.match(await refused(db, ...newLoad(s, 9)), /board_short/);
    await apply(db, { [`gone:${s}`]: 2 }, { [`gone:${s}`]: 1 });
    p = pointOf(await loads(db), s);
    assert.deepStrictEqual([N(p.waiting), N(p.not_there)], [9, 1]);
    await apply(db, { [`gone:${s}`]: 1 }, { [`gone:${s}`]: null });
    p = pointOf(await loads(db), s);
    assert.deepStrictEqual([N(p.waiting), N(p.not_there)], [10, 0]);
  }));

  await t.test('the day of a load: its stops move with it at their hours; the read says the new day', () => scenario(db, async () => {
    const s = await one(db, `SELECT t122_point('A', '2026-12-07', 6) AS s`).then((x) => x.s);
    const a1 = await apply(db, ...newLoad(s, 6));
    const rt = N(a1.ids.new['load:new1:ANODOS']), key = `load:${rt}:ANODOS`;
    const l = seen(loadOf(await loads(db), rt, 'ANODOS'));
    await apply(db, { [key]: l }, { [key]: { ...l, day: '2026-12-09' } });
    assert.strictEqual(loadOf(await loads(db), rt, 'ANODOS').day, '2026-12-09');
    const w = await all(db, `SELECT to_char(planned_from AT TIME ZONE 'Europe/Athens', 'YYYY-MM-DD HH24:MI') f,
        to_char(planned_to AT TIME ZONE 'Europe/Athens', 'YYYY-MM-DD HH24:MI') t FROM rt_stops WHERE rt_id = $1 AND deleted_at IS NULL`, [rt]);
    assert.ok(w.length > 0 && w.every((x) => x.f === '2026-12-09 00:00' && x.t === '2026-12-09 23:59'), JSON.stringify(w));
  }));

  await t.test('a load taken apart: without truck and money its trip is cancelled and the row goes; with money it stays empty', () => scenario(db, async () => {
    const s = await one(db, `SELECT t122_point('A', '2026-12-07', 6) AS s`).then((x) => x.s);
    const a1 = await apply(db, ...newLoad(s, 6));
    const rt = N(a1.ids.new['load:new1:ANODOS']), key = `load:${rt}:ANODOS`;
    const l = seen(loadOf(await loads(db), rt, 'ANODOS'));
    await apply(db, { [key]: l }, { [key]: null });
    assert.strictEqual((await one(db, 'SELECT status FROM ct_round_trips WHERE id = $1', [rt])).status, 'cancelled');
    assert.strictEqual((await one(db, 'SELECT count(*)::int n FROM plan_board_loads WHERE rt_id = $1', [rt])).n, 0);
    assert.strictEqual(N(pointOf(await loads(db), s).waiting), 6);
    assert.strictEqual((await one(db, 'SELECT count(*)::int n FROM rt_stops WHERE rt_id = $1 AND deleted_at IS NULL', [rt])).n, 0);
    const a2 = await apply(db, ...newLoad(s, 6));
    const rt2 = N(a2.ids.new['load:new1:ANODOS']), key2 = `load:${rt2}:ANODOS`;
    // money on the trip (a cost line): taken apart, it stays a load, empty - its money is never cancelled with it
    await db.query(`INSERT INTO ct_cost_lines (rt_id, category, net, line_date, created_by, pay_source) VALUES ($1, 'tolls', 37, current_date, 'test:122', 'REVOLUT')`, [rt2]);
    const l2 = seen(loadOf(await loads(db), rt2, 'ANODOS'));
    await apply(db, { [key2]: l2 }, { [key2]: null });
    const after = loadOf(await loads(db), rt2, 'ANODOS');
    assert.ok(after, 'the load with money is still on the board');
    assert.deepStrictEqual(after.lines, []);
    assert.notStrictEqual((await one(db, 'SELECT status FROM ct_round_trips WHERE id = $1', [rt2])).status, 'cancelled');
  }));

  await t.test('the same request sent again returns the first answer and writes nothing (decision 44)', () => scenario(db, async () => {
    const s = await one(db, `SELECT t122_point('A', '2026-12-07', 6) AS s`).then((x) => x.s);
    const rid = crypto.randomUUID();
    const a1 = await apply(db, ...newLoad(s, 6), rid);
    const n0 = (await one(db, 'SELECT count(*)::int n FROM ct_round_trips')).n;
    const a2 = await apply(db, ...newLoad(s, 6), rid);
    assert.strictEqual(a2.replayed, true);
    assert.deepStrictEqual(a2.ids, a1.ids);
    assert.strictEqual((await one(db, 'SELECT count(*)::int n FROM ct_round_trips')).n, n0);
  }));

  await t.test('bad input is refused by name, never half-written', () => scenario(db, async () => {
    const s = await one(db, `SELECT t122_point('A', '2026-12-07', 6) AS s`).then((x) => x.s);
    const k = await one(db, `SELECT t122_point('K', '2026-12-07', 6) AS s`).then((x) => x.s);
    const set = (lines) => ({ 'load:new1:ANODOS': { day: '2026-12-07', lines, local: false } });
    assert.match(await refused(db, {}, set([line(s, 6)])), /expect keys/);
    assert.match(await refused(db, { 'load:new1:ANODOS': { day: '2026-12-07', lines: [], local: false } }, set([line(s, 6)])), /new with expect/);
    assert.match(await refused(db, { 'load:new1:ANODOS': null }, set([])), /new without lines/);
    assert.match(await refused(db, { 'load:77:ANODOS': null }, { 'load:77:ANODOS': { day: '2026-12-07', lines: [line(s, 6)], local: false } }), /trip without expect/);
    assert.match(await refused(db, { 'load:new1:ANODOS': null }, set([line(s, 3), line(s, 3)])), /line twice/);
    assert.match(await refused(db, { 'load:new1:ANODOS': null }, set([line(k, 6)])), /board_line/);
    assert.match(await refused(db, { 'load:new1:ANODOS': null }, set([line(s, 7)])), /board_short/);
    assert.match(await refused(db, { 'load:new1:ANODOS': null }, set([line(s, 6, '08:00-10:00:00')])), /bad_input/);
    assert.match(await refused(db, { 'load:new1:NORTH': null }, { 'load:new1:NORTH': null }), /bad_input/);
    // an order taken back «εκτός πίνακα»: its points never go into a load, whoever calls (code review xhigh 5/12)
    const nat = await one(db, `SELECT nat_order_id AS n FROM shipments WHERE id = $1`, [s]).then((x) => x.n);
    await one(db, `SELECT plan_board_send($1::jsonb, 'test:122', 'dispatcher') AS a`, [JSON.stringify({ nat_order_id: N(nat), sent: false, expect: true })]);
    await db.exec(`SELECT set_config('plan.writer', '', true); SET CONSTRAINTS ALL DEFERRED;`);
    assert.match(await refused(db, { 'load:new1:ANODOS': null }, set([line(s, 6)])), /board_line/);
    assert.strictEqual((await one(db, 'SELECT count(*)::int n FROM plan_board_loads')).n, 0);
    // but a point added later to an order that IS on the board (not marked until its next send) is placed: the order is
    // on the board when any point of it is (121)
    await one(db, `SELECT plan_board_send($1::jsonb, 'test:122', 'dispatcher') AS a`, [JSON.stringify({ nat_order_id: N(nat), sent: true, expect: false })]);
    await db.exec(`SELECT set_config('plan.writer', '', true); SET CONSTRAINTS ALL DEFERRED;`);
    await db.exec(`UPDATE shipments SET board_at = NULL, board_by = NULL WHERE id = ${N(s)}`);
    await db.exec(`INSERT INTO shipments (nat_order_id, origin_location_id, dest_location_id, pallets, load_from, load_to, deliver_from, deliver_to, created_by, board_at, board_by)
      SELECT nat_order_id, origin_location_id, dest_location_id, 1, load_from, load_to, deliver_from, deliver_to, 'test:122', now(), 'test:122' FROM shipments WHERE id = ${N(s)}`);
    await db.exec(`INSERT INTO shipment_pieces (shipment_id, pallets, created_by) SELECT max(id), 1, 'test:122' FROM shipments`);
    const a = await apply(db, { 'load:new1:ANODOS': null }, set([line(s, 6)]));
    assert.ok(N(a.ids.new['load:new1:ANODOS']) > 0, 'the unmarked point of a sent order is placed');
  }));

  await t.test('the rollback refuses while the board holds work; its dry run keeps nothing; then 122 is gone', async () => {
    await db.exec('BEGIN');
    const s = await one(db, `SELECT t122_point('A', '2026-12-07', 6) AS s`).then((x) => x.s);
    const a1 = await apply(db, ...newLoad(s, 6));
    const rt = N(a1.ids.new['load:new1:ANODOS']);
    await db.exec('SAVEPOINT a');
    assert.match(await errorOf(db, read(`${P}_rollback.sql`)) ?? '', /rows hold what the board wrote/);
    await db.exec('ROLLBACK TO SAVEPOINT a');
    assert.match(await errorOf(db, read('121_plan_load_board_rollback.sql')) ?? '', /run its rollback first/);
    await db.exec('ROLLBACK');
    assert.ok(rt > 0);
    const before = await state(db);
    const msg = await errorOf(db, read(`${P}_rollback_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 122 ROLLBACK finished - EVERYTHING UNDONE/, msg);
    assert.ok(msg.includes(`apply no, helpers 0, reseq as before, triggers ${live.trg}`), msg);
    assert.deepStrictEqual(await state(db), before);
    assert.strictEqual(await errorOf(db, read(`${P}_rollback.sql`)), null);
    assert.deepStrictEqual(await state(db), live, 'plan_h_reseq and the functions as before 122');
    assert.match(await errorOf(db, read(`${P}_rollback.sql`)) ?? '', /122 has not run, nothing to reverse/);
  });

  await t.test('after the rollback 122 runs again (the reverse is complete)', async () => {
    assert.strictEqual(await errorOf(db, read(`${P}.sql`)), null);
    assert.strictEqual((await state(db)).fns, 3);
  });
});
