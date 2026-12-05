// 124 (the national load board, wave 2c: a board load joins its truck's trip when the Weekly gives the truck; owner
// 5/12/2026 E2) on the production-shaped PGlite copy as production holds it on 5/12 after 123: prod-shaped-093.mjs +
// the migrations since that wrote plan_* (095 ... 115) + 121 + 123. The texts 124 guards on are asserted equal to the
// live md5s (SELECT 5/12) by the dry run itself (it stops on any other text). Every behaviour case runs inside a
// transaction that is always rolled back and reads ROWS - ct_round_trips, rt_stops, piece_legs, plan_board_loads,
// shipments, shipment_pieces - never only an answer. Run: cd tms-auditor && npm install && node --test test/plan-124.test.mjs
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { TRG } from './prod-shaped-072.mjs';
import { prodShaped093 } from './prod-shaped-093.mjs';
import { migrationFile } from '../lib/db.mjs';
import { facts, FUNCS } from '../../worker/migrations/drafts/tools/build-124.mjs';

const read = (f) => fs.readFileSync(migrationFile(f), 'utf8');
const one = async (db, sql, p) => (await db.query(sql, p)).rows[0];
const all = async (db, sql, p) => (await db.query(sql, p)).rows;
async function errorOf(db, sql, p) { try { if (p) await db.query(sql, p); else await db.exec(sql); return null; } catch (e) { return String(e.message); } }
const P = '124_plan_board_join';
const N = (x) => (x === null || x === undefined ? x : Number(x));
const SINCE_093 = ['095_plan_small_relaxed.sql', '096_plan_handover_accept_busy.sql', '097_plan_vs_state_hub_only.sql',
  '098_plan_transfer_point.sql', '099_plan_transfer.sql', '102_plan_drafts.sql', '109_plan_board_intl_trips.sql',
  '110_plan_rt_expect_change.sql', '112_plan_board_local_truck.sql', '114_plan_split_at_loading.sql', '115_rt_partner_plates.sql',
  '121_plan_load_board.sql', '123_plan_board_apply.sql'];
// The days of the cases follow the clock (code review xhigh 5/12): a stop of a past Athens day counts as executed
// (v_rt_stop_state) and the undo refuses what ran, and the board counts a waiting order in today's week at the
// earliest. DAY = the Monday after today (Athens), WEEK = its TMS week (the Saturday before), DAY2 = two days later.
const plus = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Athens' }).format(new Date());
const DAY = plus(TODAY, 8 - (new Date(TODAY + 'T00:00:00Z').getUTCDay() || 7));
const WEEK = plus(DAY, -2), DAY2 = plus(DAY, 2);

// test rows only: TEST 124 ... names, T124- references
const HELPERS = `
CREATE SEQUENCE t124_n;
CREATE FUNCTION t124_loc() RETURNS bigint LANGUAGE sql AS
  $t$ insert into locations (legacy_id, name) values ('r124L' || nextval('t124_n'), 'TEST 124 ' || currval('t124_n')) returning id $t$;
-- a national order of p_pal pallets on p_day, side p_dir ('A' south -> north, 'K' north -> south); sent to the board
-- when p_send; loaded at p_from (Veroia for a load that waits on the hub's shelf) or at a new place
CREATE FUNCTION t124_point(p_dir text, p_day date, p_pal numeric, p_send boolean DEFAULT true, p_from bigint DEFAULT null)
  RETURNS bigint LANGUAGE plpgsql AS $t$
declare n bigint; s bigint;
begin
  insert into national_orders (legacy_id, client_id, reference, price, pallets, direction)
  values ('r124N' || nextval('t124_n'), (select min(id) from clients), 'T124-' || currval('t124_n'), 100, p_pal,
          case p_dir when 'A' then 'South' || chr(8594) || 'North' when 'K' then 'North' || chr(8594) || 'South' end)
  returning id into n;
  insert into shipments (nat_order_id, origin_location_id, dest_location_id, pallets, load_from, load_to, deliver_from,
                         deliver_to, created_by)
  values (n, coalesce(p_from, t124_loc()), t124_loc(), p_pal, p_day + time '08:00', p_day + time '09:00', p_day + time '18:00',
          p_day + time '19:00', 'test:124') returning id into s;
  insert into shipment_pieces (shipment_id, pallets, created_by) values (s, p_pal, 'test:124');
  if p_send then
    perform plan_board_send(jsonb_build_object('nat_order_id', n, 'sent', true, 'expect', false), 'test:124', 'dispatcher');
  end if;
  perform set_config('plan.writer', '', true);
  set constraints all deferred;
  return s;
end $t$;`;

const state = (db) => one(db, `SELECT
  (SELECT count(*)::int FROM pg_proc WHERE proname IN ('plan_board_unjoin', 'plan_h_board_move_side')) AS fns,
  ${FUNCS.map((f) => `(SELECT md5(prosrc) FROM pg_proc WHERE oid = '${f.sig}'::regprocedure) AS ${f.col}`).join(', ')},
  (SELECT red_value FROM monitoring.checks WHERE id = 'B-54') AS b54, (${TRG}) AS trg`);
async function scenario(db, steps) {
  await db.exec('BEGIN');
  try { return await steps(); } finally { await db.exec('ROLLBACK'); }
}
const again = (db) => db.exec(`SELECT set_config('plan.writer', '', true); SET CONSTRAINTS ALL DEFERRED;`);
async function call(db, fn, body, role = 'dispatcher') {
  const a = (await one(db, `SELECT ${fn}($1::jsonb, 'test:124', $2) AS a`, [JSON.stringify(body), role])).a;
  await again(db);
  return a;
}
async function refused(db, fn, body) {
  await db.exec('SAVEPOINT r');
  const e = await errorOf(db, `SELECT ${fn}($1::jsonb, 'test:124', 'dispatcher')`, [JSON.stringify(body)]);
  await db.exec('ROLLBACK TO SAVEPOINT r');
  return e ?? '';
}
// a new board load of one line, as the board writes it (123)
async function load(db, side, ship, n, day = DAY) {
  const key = `load:new1:${side}`;
  const a = await call(db, 'plan_board_apply', { request_id: crypto.randomUUID(), expect: { [key]: null },
    set: { [key]: { day, lines: [{ shipment_id: N(ship), pallets: n, hour: '08:00' }], local: false } } });
  return N(a.ids.new[key]);
}
const vehicle = async (db) => ({
  trk: N((await one(db, `INSERT INTO trucks (license_plate) VALUES ('TEST-124-' || nextval('t124_n')) RETURNING id`)).id),
  drv: N((await one(db, `INSERT INTO drivers (full_name) VALUES ('TEST 124 driver ' || nextval('t124_n')) RETURNING id`)).id),
});
const assign = (db, rt, v, extra = {}) => call(db, 'plan_rt_update', { rt_id: rt, set: { trip_type: 'OWNED', truck_id: v.trk, driver_id: v.drv }, ...extra });
const trip = (db, rt) => one(db, 'SELECT id, status, truck_id, driver_id FROM ct_round_trips WHERE id = $1', [rt]);
const sides = async (db, rt) => (await all(db, `SELECT side, count(*)::int n FROM rt_stops WHERE rt_id = $1 AND deleted_at IS NULL GROUP BY side ORDER BY side`, [rt])).map((x) => `${x.side}:${x.n}`);
const legsOn = async (db, rt) => N((await one(db, 'SELECT count(*) n FROM piece_legs WHERE rt_id = $1 AND deleted_at IS NULL', [rt])).n);
const boardRows = async (db, rt) => (await all(db, 'SELECT side, local FROM plan_board_loads WHERE rt_id = $1 ORDER BY side', [rt])).map((x) => `${x.side}:${x.local}`);
// the live legs of a trip (one side): piece, leg number, hour - what a move must keep
const legsOf = async (db, rt, side) => (await all(db, `SELECT l.piece_id, l.leg_no, l.hour_note FROM piece_legs l
  JOIN rt_stops s ON s.id = l.pickup_stop_id WHERE l.rt_id = $1 AND l.deleted_at IS NULL AND ($2::text IS NULL OR s.side = $2)
  ORDER BY l.piece_id, l.leg_no`, [rt, side ?? null])).map((x) => ({ piece: N(x.piece_id), no: x.leg_no, hour: x.hour_note }));
const payroll = async (db, drv) => N((await one(db, 'SELECT count(*) n FROM dl_entries WHERE driver_id = $1 AND deleted_at IS NULL', [drv])).n);

test('124 on the production-shaped copy (5/12): dry run, GO, the join, the undo, rule 6b, the Weekly read, rollback', async (t) => {
  const db = await prodShaped093();
  for (const f of SINCE_093) await db.exec(read(f));
  await db.exec(HELPERS);
  await db.exec(`UPDATE monitoring.checks SET red_value = (${TRG}), baseline = NULL WHERE id = 'B-54'`);
  const { consts: c } = facts(read(`${P}.sql`));
  const live = await state(db);

  await t.test('the copy holds the texts 124 patches (production 5/12)', () => {
    for (const f of FUNCS) assert.strictEqual(live[f.col], c[f.live], f.sig);
    assert.strictEqual(live.fns, 0);
  });

  await t.test('the dry run runs to its end (every guard passed) and keeps nothing', async () => {
    const msg = await errorOf(db, read(`${P}_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 124 finished - EVERYTHING UNDONE/, msg);
    assert.ok(msg.includes(`unjoin yes, helper yes, update 124, put 124, board 124, triggers ${live.trg}`), msg);
    assert.deepStrictEqual(await state(db), live);
  });

  await t.test('124 runs; verify is all true; a second run refuses', async () => {
    assert.strictEqual(await errorOf(db, read(`${P}.sql`)), null);
    const s = await state(db);
    assert.deepStrictEqual([s.fns, s.trg, ...FUNCS.map((f) => s[f.col])], [2, live.trg, ...FUNCS.map((f) => c[f.neu])]);
    const v = await one(db, read(`${P}_verify.sql`));
    assert.ok(Object.values(v).every((x) => x === true), JSON.stringify(v));
    assert.match(await errorOf(db, read(`${P}.sql`)) ?? '', /124 has run, nothing to do/);
  });

  await t.test('E2: the ANODOS load given the truck of that day\'s KATHODOS joins its trip - one trip, one payroll line', () => scenario(db, async () => {
    const v = await vehicle(db);
    const k = await one(db, `SELECT t124_point('K', $1::date, 12) AS s`, [DAY]).then((x) => x.s);
    const a = await one(db, `SELECT t124_point('A', $1::date, 10) AS s`, [DAY]).then((x) => x.s);
    const rtK = await load(db, 'KATHODOS', k, 12);
    const rtA = await load(db, 'ANODOS', a, 10);
    const first = await assign(db, rtK, v);
    assert.strictEqual(first.joined, null);            // nothing of that truck yet: the trip is its own
    const legs0 = await legsOf(db, rtA);
    const ans = await assign(db, rtA, v);
    assert.deepStrictEqual(ans.joined, { rt_id: rtK, side: 'ANODOS', from_rt_id: rtA });
    assert.strictEqual(N(ans.ids.rt_id), rtK);
    // rows: the ANODOS side now lives on the KATHODOS trip - the same pieces, leg numbers and hour (new leg rows: a leg
    // never changes, 071) -, the old trip cancelled and empty
    assert.deepStrictEqual(await sides(db, rtK), ['ANODOS:2', 'KATHODOS:2']);
    assert.ok(legs0.length > 0 && legs0.every((l) => l.hour === '08:00'), JSON.stringify(legs0));
    assert.deepStrictEqual(await legsOf(db, rtK, 'ANODOS'), legs0);
    const old = await trip(db, rtA);
    assert.deepStrictEqual([old.status, old.truck_id], ['cancelled', null]);
    assert.deepStrictEqual([await sides(db, rtA), await legsOn(db, rtA)], [[], 0]);
    assert.deepStrictEqual(await boardRows(db, rtK), ['ANODOS:false', 'KATHODOS:false']);
    assert.deepStrictEqual(await boardRows(db, rtA), []);
    assert.strictEqual(await payroll(db, v.drv), 1);
    const tk = await trip(db, rtK);
    assert.deepStrictEqual([N(tk.truck_id), N(tk.driver_id)], [v.trk, v.drv]);
    // the board reads ONE trip with both loads
    const rd = (await one(db, `SELECT plan_loads_read($1::date, 'dispatcher') AS r`, [plus(DAY, -6)])).r;
    assert.deepStrictEqual(rd.loads.filter((l) => [rtK, rtA].includes(N(l.rt_id))).map((l) => `${N(l.rt_id)}:${l.side}`).sort(),
      [`${rtK}:ANODOS`, `${rtK}:KATHODOS`]);
    const au = await one(db, `SELECT count(*)::int n FROM piece_legs WHERE rt_id = $1 AND deleted_reason = 'board_join'`, [rtA]);
    assert.strictEqual(au.n, legs0.length);
  }));

  await t.test('E2 the other way: a KATHODOS load joins the truck\'s ANODOS of the same day', () => scenario(db, async () => {
    const v = await vehicle(db);
    const a = await one(db, `SELECT t124_point('A', $1::date, 10) AS s`, [DAY]).then((x) => x.s);
    const k = await one(db, `SELECT t124_point('K', $1::date, 12) AS s`, [DAY]).then((x) => x.s);
    const rtA = await load(db, 'ANODOS', a, 10);
    const rtK = await load(db, 'KATHODOS', k, 12);
    await assign(db, rtA, v);
    const ans = await assign(db, rtK, v);
    assert.deepStrictEqual(ans.joined, { rt_id: rtA, side: 'KATHODOS', from_rt_id: rtK });
    assert.deepStrictEqual(await sides(db, rtA), ['ANODOS:2', 'KATHODOS:2']);
    assert.strictEqual((await trip(db, rtK)).status, 'cancelled');
  }));

  await t.test('no join: another day, another driver named, a partner, join false - the trip stays its own', () => scenario(db, async () => {
    const v = await vehicle(db);
    const k = await one(db, `SELECT t124_point('K', $1::date, 12) AS s`, [DAY]).then((x) => x.s);
    const a = await one(db, `SELECT t124_point('A', $1::date, 10) AS s`, [DAY2]).then((x) => x.s);
    const rtK = await load(db, 'KATHODOS', k, 12);
    const rtA = await load(db, 'ANODOS', a, 10, DAY2);
    await assign(db, rtK, v);
    const ans = await assign(db, rtA, v);
    assert.strictEqual(ans.joined, null);
    assert.deepStrictEqual([await sides(db, rtA), (await trip(db, rtA)).status !== 'cancelled'], [['ANODOS:2'], true]);
    // same day, but the call names another driver: not the same crew, no join
    const a2 = await one(db, `SELECT t124_point('A', $1::date, 5) AS s`, [DAY]).then((x) => x.s);
    const rtA2 = await load(db, 'ANODOS', a2, 5);
    const d2 = N((await one(db, `INSERT INTO drivers (full_name) VALUES ('TEST 124 other') RETURNING id`)).id);
    const e = await refused(db, 'plan_rt_update', { rt_id: rtA2, set: { trip_type: 'OWNED', truck_id: v.trk, driver_id: d2 } });
    assert.match(e, /truck_busy/);                     // as before 124: the truck's two trips overlap that day
    // join false: as before 124 (the undo's own call); with the overlap accepted the trip keeps its own
    const own = await assign(db, rtA2, v, { join: false, accept_busy: true });
    assert.strictEqual(own.joined, null);
    assert.deepStrictEqual(await sides(db, rtA2), ['ANODOS:2']);
    assert.match(await refused(db, 'plan_rt_update', { rt_id: rtA2, join: 'yes', set: {} }), /bad_input/);
  }));

  await t.test('two trips of the truck could take it: no join, the warning board_join_many', () => scenario(db, async () => {
    const v = await vehicle(db);
    const k1 = await one(db, `SELECT t124_point('K', $1::date, 6) AS s`, [DAY]).then((x) => x.s);
    const k2 = await one(db, `SELECT t124_point('K', $1::date, 6) AS s`, [DAY]).then((x) => x.s);
    const a = await one(db, `SELECT t124_point('A', $1::date, 10) AS s`, [DAY]).then((x) => x.s);
    const r1 = await load(db, 'KATHODOS', k1, 6), r2 = await load(db, 'KATHODOS', k2, 6), rtA = await load(db, 'ANODOS', a, 10);
    await assign(db, r1, v);
    await assign(db, r2, v, { join: false, accept_busy: true });
    const ans = await assign(db, rtA, v, { accept_busy: true });
    assert.strictEqual(ans.joined, null);
    assert.deepStrictEqual(ans.warnings.filter((w) => w.code === 'board_join_many').map((w) => w.rt_ids.map(N)), [[r1, r2]]);
    assert.deepStrictEqual(await sides(db, rtA), ['ANODOS:2']);
  }));

  await t.test('the dry run of the assignment shows the join and keeps nothing', () => scenario(db, async () => {
    const v = await vehicle(db);
    const k = await one(db, `SELECT t124_point('K', $1::date, 12) AS s`, [DAY]).then((x) => x.s);
    const a = await one(db, `SELECT t124_point('A', $1::date, 10) AS s`, [DAY]).then((x) => x.s);
    const rtK = await load(db, 'KATHODOS', k, 12), rtA = await load(db, 'ANODOS', a, 10);
    await assign(db, rtK, v);
    const pre = await assign(db, rtA, v, { dry_run: true });
    assert.strictEqual(pre.dry_run, true);
    assert.deepStrictEqual(pre.preview.joined, { rt_id: rtK, side: 'ANODOS', from_rt_id: rtA });
    assert.deepStrictEqual([await sides(db, rtA), await sides(db, rtK), (await trip(db, rtA)).truck_id], [['ANODOS:2'], ['KATHODOS:2'], null]);
  }));

  await t.test('the undo: the side goes to a trip of its own with the same vehicle; the joined trip keeps the other side', () => scenario(db, async () => {
    const v = await vehicle(db);
    const k = await one(db, `SELECT t124_point('K', $1::date, 12) AS s`, [DAY]).then((x) => x.s);
    const a = await one(db, `SELECT t124_point('A', $1::date, 10) AS s`, [DAY]).then((x) => x.s);
    const rtK = await load(db, 'KATHODOS', k, 12), rtA = await load(db, 'ANODOS', a, 10);
    await assign(db, rtK, v);
    await assign(db, rtA, v);
    const legsA = await legsOf(db, rtK, 'ANODOS');
    const u = await call(db, 'plan_board_unjoin', { rt_id: rtK, side: 'ANODOS' });
    const nw = N(u.ids.rt_id);
    assert.ok(nw !== rtK && nw !== rtA, JSON.stringify(u));
    assert.deepStrictEqual([await sides(db, rtK), await sides(db, nw)], [['KATHODOS:2'], ['ANODOS:2']]);
    assert.deepStrictEqual(await legsOf(db, nw, 'ANODOS'), legsA);
    const tn = await trip(db, nw);
    assert.deepStrictEqual([tn.status !== 'cancelled', N(tn.truck_id), N(tn.driver_id)], [true, v.trk, v.drv]);
    assert.deepStrictEqual([await boardRows(db, rtK), await boardRows(db, nw)], [['KATHODOS:false'], ['ANODOS:false']]);
    assert.strictEqual(await payroll(db, v.drv), 2);   // two trips again, as before 124: the user asked for it
    // refused in words: not a joined board side any more
    assert.match(await refused(db, 'plan_board_unjoin', { rt_id: nw, side: 'ANODOS' }), /board_unjoin/);
    assert.match(await refused(db, 'plan_board_unjoin', { rt_id: rtK, side: 'NORTH' }), /bad_input/);
  }));

  await t.test('the trip of that day has an amount on its payroll line: no join, the warning board_join_paid', () => scenario(db, async () => {
    const v = await vehicle(db);
    const k = await one(db, `SELECT t124_point('K', $1::date, 12) AS s`, [DAY]).then((x) => x.s);
    const a = await one(db, `SELECT t124_point('A', $1::date, 10) AS s`, [DAY]).then((x) => x.s);
    const rtK = await load(db, 'KATHODOS', k, 12), rtA = await load(db, 'ANODOS', a, 10);
    await assign(db, rtK, v);
    await db.query('UPDATE dl_entries SET trip_value = 100 WHERE rt_id = $1 AND deleted_at IS NULL', [rtK]);
    // the payroll of that trip is already written: moving a side into it would change a paid line - the load stays its own
    const ans = await assign(db, rtA, v, { accept_busy: true });
    assert.strictEqual(ans.joined, null);
    assert.deepStrictEqual(ans.warnings.filter((w) => w.code === 'board_join_paid').map((w) => [N(w.rt_id), w.side, N(w.to_rt_id)]),
      [[rtA, 'ANODOS', rtK]]);
    assert.deepStrictEqual([await sides(db, rtA), await sides(db, rtK)], [['ANODOS:2'], ['KATHODOS:2']]);
    assert.strictEqual((await trip(db, rtA)).status !== 'cancelled', true);
  }));

  // code review xhigh 5/12: the form announces the join from the board (it does not see the load's cost lines, local
  // loadings or payroll amounts); when the base declines for one of those, the answer says it - never silent
  await t.test('the load already has a cost line: no join, the warning board_join_skipped', () => scenario(db, async () => {
    const v = await vehicle(db);
    const k = await one(db, `SELECT t124_point('K', $1::date, 12) AS s`, [DAY]).then((x) => x.s);
    const a = await one(db, `SELECT t124_point('A', $1::date, 10) AS s`, [DAY]).then((x) => x.s);
    const rtK = await load(db, 'KATHODOS', k, 12), rtA = await load(db, 'ANODOS', a, 10);
    await assign(db, rtK, v);
    await db.query(`INSERT INTO ct_cost_lines (rt_id, category, pay_source, created_by) VALUES ($1, 'other', 'CASH', 'test:124')`, [rtA]);
    const ans = await assign(db, rtA, v, { accept_busy: true });
    assert.strictEqual(ans.joined, null);
    assert.deepStrictEqual(ans.warnings.filter((w) => w.code === 'board_join_skipped').map((w) => [N(w.rt_id), w.side, w.rt_ids.map(N), w.why]),
      [[rtA, 'ANODOS', [rtK], 'load']]);
    assert.deepStrictEqual([await sides(db, rtA), await sides(db, rtK)], [['ANODOS:2'], ['KATHODOS:2']]);
    // no trip of the truck that could take it: nothing announced, nothing to say
    const a2 = await one(db, `SELECT t124_point('A', $1::date, 4) AS s`, [DAY2]).then((x) => x.s);
    const rtA2 = await load(db, 'ANODOS', a2, 4, DAY2);
    await db.query(`INSERT INTO ct_cost_lines (rt_id, category, pay_source, created_by) VALUES ($1, 'other', 'CASH', 'test:124')`, [rtA2]);
    const ans2 = await assign(db, rtA2, v, { accept_busy: true });
    assert.deepStrictEqual([ans2.joined, ans2.warnings.filter((w) => /^board_join/.test(w.code))], [null, []]);
  }));

  await t.test('the undo of a joined trip that has an amount on its payroll line is refused in words; nothing moves', () => scenario(db, async () => {
    const v = await vehicle(db);
    const k = await one(db, `SELECT t124_point('K', $1::date, 12) AS s`, [DAY]).then((x) => x.s);
    const a = await one(db, `SELECT t124_point('A', $1::date, 10) AS s`, [DAY]).then((x) => x.s);
    const rtK = await load(db, 'KATHODOS', k, 12), rtA = await load(db, 'ANODOS', a, 10);
    await assign(db, rtK, v);
    assert.strictEqual((await assign(db, rtA, v)).joined.rt_id, rtK);
    await db.query('UPDATE dl_entries SET advance = 50 WHERE rt_id = $1 AND deleted_at IS NULL', [rtK]);
    const e = await refused(db, 'plan_board_unjoin', { rt_id: rtK, side: 'ANODOS' });
    assert.match(e, /board_unjoin/);
    assert.ok(e.includes(`${rtK}:ANODOS:paid`), e);
    assert.deepStrictEqual(await sides(db, rtK), ['ANODOS:2', 'KATHODOS:2']);
    assert.strictEqual(await payroll(db, v.drv), 1);
  }));

  await t.test('Veroia: a load struck as "do not exist" is not on the shelf nor counted in the weeks; a part of struck stock put keeps the rest struck', () => scenario(db, async () => {
    const hub = N((await one(db, 'SELECT id FROM locations WHERE is_hub')).id);
    const wk = (b) => N((b.waiting_weeks.find((x) => x.week === WEEK) ?? { orders: 0 }).orders);
    const board = async () => (await one(db, `SELECT plan_board($1::date, 'dispatcher') AS b`, [WEEK])).b;
    // a whole load on the shelf, struck: off the shelf and off the week's count
    const h = await one(db, `SELECT t124_point('K', $1::date, 10, true, $2) AS s`, [DAY, hub]).then((x) => x.s);
    const hp = N((await one(db, 'SELECT id FROM shipment_pieces WHERE shipment_id = $1', [h])).id);
    const b0 = await board();
    assert.ok(b0.hub.some((x) => N(x.piece_id) === hp), 'the load waits on the shelf');
    await call(db, 'plan_board_apply', { request_id: crypto.randomUUID(), expect: { [`gone:${h}`]: 0 }, set: { [`gone:${h}`]: 10 } });
    const b1 = await board();
    assert.ok(!b1.hub.some((x) => N(x.shipment_id) === N(h)), JSON.stringify(b1.hub.filter((x) => N(x.shipment_id) === N(h))));
    assert.strictEqual(wk(b1), wk(b0) - 1);
    // stock on the shelf, part of it struck (123 splits it: 4 struck, 6 not); the Weekly takes 1 of the 4 struck: the 1
    // rides and is no longer struck, the 3 that stay are still struck
    const s = await one(db, `SELECT t124_point('K', $1::date, 10, true, $2) AS s`, [DAY, hub]).then((x) => x.s);
    await call(db, 'plan_board_apply', { request_id: crypto.randomUUID(), expect: { [`gone:${s}`]: 0 }, set: { [`gone:${s}`]: 4 } });
    const st = N((await one(db, `SELECT sp.id FROM shipment_pieces sp JOIN v_piece_state ps ON ps.piece_id = sp.id
      WHERE sp.shipment_id = $1 AND sp.not_there_at IS NOT NULL AND ps.is_stock`, [s])).id);
    const to = N((await one(db, 'SELECT dest_location_id d FROM shipments WHERE id = $1', [s])).d);
    const v = await vehicle(db);
    const ans = await call(db, 'plan_put_pieces', { pieces: [{ piece_id: st, take_pallets: 1, pickup: 'p', drop: 'd' }],
      target: { new_rt: { trip_type: 'OWNED', truck_id: v.trk }, side: 'KATHODOS' },
      stops: [{ ref: 'p', location_id: hub, side: 'KATHODOS', planned_from: `${DAY}T06:00:00Z`, planned_to: `${DAY}T07:00:00Z` },
              { ref: 'd', location_id: to, side: 'KATHODOS', planned_from: `${DAY}T15:00:00Z`, planned_to: `${DAY}T16:00:00Z` }] });
    const kids = await all(db, 'SELECT id, pallets, not_there_at IS NOT NULL AS gone FROM shipment_pieces WHERE parent_piece_id = $1 ORDER BY id', [st]);
    assert.deepStrictEqual(kids.map((x) => [Number(x.pallets), x.gone]), [[1, false], [3, true]]);
    assert.deepStrictEqual(ans.ids.piece_ids.map(N), [N(kids[0].id)]);
    assert.ok(ans.warnings.some((w) => w.code === 'not_there_cleared' && N(w.piece_id) === N(kids[0].id)), JSON.stringify(ans.warnings));
    assert.ok(!(await board()).hub.some((x) => N(x.piece_id) === N(kids[1].id)), 'the 3 still struck stay off the shelf');
  }));

  await t.test('rule 6b: the Weekly puts a piece of an unsent order on a board load - the order is marked sent', () => scenario(db, async () => {
    const a = await one(db, `SELECT t124_point('A', $1::date, 10) AS s`, [DAY]).then((x) => x.s);
    const u = await one(db, `SELECT t124_point('A', $1::date, 4, false) AS s`, [DAY]).then((x) => x.s);
    const rtA = await load(db, 'ANODOS', a, 10);
    assert.strictEqual((await one(db, 'SELECT board_at FROM shipments WHERE id = $1', [u])).board_at, null);
    const pc = N((await one(db, 'SELECT id FROM shipment_pieces WHERE shipment_id = $1', [u])).id);
    const st = await all(db, `SELECT id FROM rt_stops WHERE rt_id = $1 AND deleted_at IS NULL ORDER BY seq`, [rtA]);
    const loc = await one(db, 'SELECT origin_location_id o, dest_location_id d FROM shipments WHERE id = $1', [u]);
    await call(db, 'plan_put_pieces', { pieces: [{ piece_id: pc }], target: { rt_id: rtA, side: 'ANODOS' },
      stops: [{ ref: 'p', location_id: N(loc.o), side: 'ANODOS', planned_from: `${DAY}T06:00:00Z`, planned_to: `${DAY}T07:00:00Z` },
              { ref: 'd', location_id: N(loc.d), side: 'ANODOS', planned_from: `${DAY}T15:00:00Z`, planned_to: `${DAY}T16:00:00Z` }] });
    assert.ok(st.length > 0);
    const b = await one(db, 'SELECT board_at, board_by FROM shipments WHERE id = $1', [u]);
    assert.deepStrictEqual([b.board_at !== null, b.board_by], [true, 'test:124']);
  }));

  await t.test('a struck piece put on a trip is no longer struck, and it is said', () => scenario(db, async () => {
    const a = await one(db, `SELECT t124_point('A', $1::date, 10) AS s`, [DAY]).then((x) => x.s);
    const g = await one(db, `SELECT t124_point('A', $1::date, 3) AS s`, [DAY]).then((x) => x.s);
    const rtA = await load(db, 'ANODOS', a, 10);
    await call(db, 'plan_board_apply', { request_id: crypto.randomUUID(), expect: { [`gone:${g}`]: 0 }, set: { [`gone:${g}`]: 3 } });
    const pc = N((await one(db, 'SELECT id FROM shipment_pieces WHERE shipment_id = $1 AND not_there_at IS NOT NULL', [g])).id);
    const loc = await one(db, 'SELECT origin_location_id o, dest_location_id d FROM shipments WHERE id = $1', [g]);
    const ans = await call(db, 'plan_put_pieces', { pieces: [{ piece_id: pc }], target: { rt_id: rtA, side: 'ANODOS' },
      stops: [{ ref: 'p', location_id: N(loc.o), side: 'ANODOS', planned_from: `${DAY}T06:00:00Z`, planned_to: `${DAY}T07:00:00Z` },
              { ref: 'd', location_id: N(loc.d), side: 'ANODOS', planned_from: `${DAY}T15:00:00Z`, planned_to: `${DAY}T16:00:00Z` }] });
    assert.strictEqual((await one(db, 'SELECT not_there_at FROM shipment_pieces WHERE id = $1', [pc])).not_there_at, null);
    assert.ok(JSON.stringify(ans.warnings).includes('not_there_cleared'), JSON.stringify(ans.warnings));
  }));

  await t.test('the Weekly read: the hour on the leg, the board sides of a trip, board_sent; struck pieces do not wait', () => scenario(db, async () => {
    const a = await one(db, `SELECT t124_point('A', $1::date, 10) AS s`, [DAY]).then((x) => x.s);
    const w = await one(db, `SELECT t124_point('A', $1::date, 7) AS s`, [DAY]).then((x) => x.s);
    const g = await one(db, `SELECT t124_point('A', $1::date, 3) AS s`, [DAY]).then((x) => x.s);
    const rtA = await load(db, 'ANODOS', a, 10);
    await call(db, 'plan_board_apply', { request_id: crypto.randomUUID(), expect: { [`gone:${g}`]: 0 }, set: { [`gone:${g}`]: 3 } });
    const b = (await one(db, `SELECT plan_board($1::date, 'dispatcher') AS b`, [WEEK])).b;
    const cy = b.cycles.find((x) => N(x.rt_id) === rtA);
    assert.deepStrictEqual(cy.board, [{ side: 'ANODOS', local: false }]);
    const legs = cy.stops.flatMap((s) => s.legs).filter((l) => l.act === 'load');
    assert.deepStrictEqual(legs.map((l) => l.hour), ['08:00']);
    const wt = b.waiting.filter((x) => [N(w), N(g)].includes(N(x.shipment_id)));
    assert.deepStrictEqual(wt.map((x) => [N(x.shipment_id), x.board_sent]), [[N(w), true]]);
  }));

  await t.test('the rollback dry run keeps nothing; the rollback puts the texts back and keeps a joined trip joined', async () => {
    const before = await state(db);
    const msg = await errorOf(db, read(`${P}_rollback_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 124 ROLLBACK finished - EVERYTHING UNDONE/, msg);
    assert.ok(msg.includes(`unjoin no, helper no, update as before, put as before, board as before, triggers ${live.trg}`), msg);
    assert.deepStrictEqual(await state(db), before);
    assert.strictEqual(await errorOf(db, read(`${P}_rollback.sql`)), null);
    assert.deepStrictEqual(await state(db), live);
    assert.match(await errorOf(db, read(`${P}_rollback.sql`)) ?? '', /124 has not run/);
  });
});
