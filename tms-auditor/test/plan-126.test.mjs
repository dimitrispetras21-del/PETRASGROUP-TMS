// 126 (the national load board, wave 4: lines without an order, hours; owner 29/11) on the production-shaped PGlite
// copy as production holds it on 6/12 after 125: prod-shaped-093.mjs + the migrations since that wrote plan_* + 121,
// 123, 124, 125. The texts 126 guards on are asserted equal to the live md5s (SELECT 6/12) by the dry run itself. Every
// behaviour case runs inside a transaction that is always rolled back and reads ROWS - shipments, shipment_pieces,
// piece_legs - never only an answer.
// Run: cd tms-auditor && npm install && node --test test/plan-126.test.mjs
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { TRG } from './prod-shaped-072.mjs';
import { prodShaped093 } from './prod-shaped-093.mjs';
import { migrationFile } from '../lib/db.mjs';
import { facts, FUNCS, HELPERS } from '../../worker/migrations/drafts/tools/build-126.mjs';

const read = (f) => fs.readFileSync(migrationFile(f), 'utf8');
const one = async (db, sql, p) => (await db.query(sql, p)).rows[0];
async function errorOf(db, sql, p) { try { if (p) await db.query(sql, p); else await db.exec(sql); return null; } catch (e) { return String(e.message); } }
const P = '126_plan_board_free_lines';
const N = (x) => (x === null || x === undefined ? x : Number(x));
const SINCE_093 = ['095_plan_small_relaxed.sql', '096_plan_handover_accept_busy.sql', '097_plan_vs_state_hub_only.sql',
  '098_plan_transfer_point.sql', '099_plan_transfer.sql', '102_plan_drafts.sql', '109_plan_board_intl_trips.sql',
  '110_plan_rt_expect_change.sql', '112_plan_board_local_truck.sql', '114_plan_split_at_loading.sql', '115_rt_partner_plates.sql',
  '121_plan_load_board.sql', '123_plan_board_apply.sql', '124_plan_board_join.sql', '125_plan_board_from_outside.sql'];
const plus = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Athens' }).format(new Date());
// next Monday: a day the loads use (never a past day, which would count as executed)
const DAY = plus(TODAY, 8 - (new Date(TODAY + 'T00:00:00Z').getUTCDay() || 7));
const FROM = plus(DAY, -7);
let HUB = plus(DAY, 2);

// test rows only: TEST 126 ... names, T126- references
const TEST_HELPERS = `
CREATE SEQUENCE t126_n;
CREATE FUNCTION t126_place() RETURNS bigint LANGUAGE sql AS $t$
  insert into locations (legacy_id, name) values ('r126P' || nextval('t126_n'), 'TEST 126 place ' || currval('t126_n')) returning id $t$;
-- an international VS export with ONE Greek point of p_pal pallets, sent to the board (as plan-125's t125_vs)
CREATE FUNCTION t126_vs(p_hub date, p_pal numeric) RETURNS bigint LANGUAGE plpgsql AS $t$
declare o bigint; hub bigint; lx bigint; lg bigint; r text := nextval('t126_n')::text; s bigint;
begin
  select id into hub from locations where is_hub;
  insert into locations (legacy_id, name) values ('r126X' || r, 'TEST 126 abroad ' || r) returning id into lx;
  insert into locations (legacy_id, name) values ('r126G' || r, 'TEST 126 GR ' || r) returning id into lg;
  insert into orders (legacy_id, order_type, direction, status, veroia_switch, loading_datetime, delivery_datetime,
                      cross_dock_date, reference, client_id)
  values ('r126O' || r, 'International', 'Export', 'Pending', true, p_hub - 2, p_hub + 2, p_hub, 'T126-' || r,
          (select min(id) from clients)) returning id into o;
  insert into order_stops (legacy_id, stop_type, stop_number, datetime, order_id, location_id, pallets)
  values ('r126A' || r, 'Unloading', 1, p_hub + 2, o, lx, p_pal);
  insert into order_stops (legacy_id, stop_type, stop_number, datetime, order_id, location_id, pallets)
  values ('r126H' || r, 'Cross-dock', 1, p_hub, o, hub, p_pal);
  insert into order_stops (legacy_id, stop_type, stop_number, datetime, order_id, location_id, pallets)
  values ('r126S' || r, 'Loading', 1, p_hub - 1, o, lg, p_pal);
  select sh.id into s from shipments sh join order_stops st on st.id = sh.order_stop_id
   where st.legacy_id = 'r126S' || r and sh.deleted_at is null;
  perform plan_board_send(jsonb_build_object('order_id', o, 'sent', true, 'expect', false), 'test:126', 'dispatcher');
  perform set_config('plan.writer', '', true);
  set constraints all deferred;
  return s;
end $t$;`;

const state = (db) => one(db, `SELECT
  ${HELPERS.map((h, i) => `to_regprocedure('${h}') IS NOT NULL AS h${i}`).join(', ')},
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'shipments' AND column_name = 'unordered') AS unordered,
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'piece_legs' AND column_name = 'hour_at') AS hour_at,
  (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'shipments_one_parent') AS one_parent,
  ${FUNCS.map((f) => `(SELECT md5(prosrc) FROM pg_proc WHERE oid = '${f.sig}'::regprocedure) AS ${f.col}`).join(', ')},
  (${TRG}) AS trg`);
async function scenario(db, steps) {
  await db.exec('BEGIN');
  try { return await steps(); } finally { await db.exec('ROLLBACK'); }
}
const again = (db) => db.exec(`SELECT set_config('plan.writer', '', true); SET CONSTRAINTS ALL DEFERRED;`);
async function apply(db, expect, set) {
  const a = (await one(db, `SELECT plan_board_apply($1::jsonb, 'test:126', 'dispatcher') AS a`,
    [JSON.stringify({ request_id: crypto.randomUUID(), expect, set })])).a;
  // the deferred checks (plan_chk_*) run here, as at a real commit
  await db.exec('SET CONSTRAINTS ALL IMMEDIATE');
  await again(db);
  return a;
}
// the act refused: its error, the transaction kept usable (a savepoint, as the Worker's one request = one statement)
async function refused(db, expect, set) {
  await db.exec('SAVEPOINT r');
  const e = await errorOf(db, `SELECT plan_board_apply($1::jsonb, 'test:126', 'dispatcher')`,
    [JSON.stringify({ request_id: crypto.randomUUID(), expect, set })]);
  await db.exec('ROLLBACK TO SAVEPOINT r');
  await again(db);
  return e;
}
const board = (db, rt, side) => one(db, 'SELECT plan_h_board_load($1, $2) AS b', [rt, side]).then((x) => x.b);
const loads = (db) => one(db, `SELECT plan_loads_read($1::date, 'dispatcher') AS r`, [FROM]).then((x) => x.r);
const ship = (db, s) => one(db, `SELECT sh.*, (SELECT id FROM locations WHERE is_hub) AS hub FROM shipments sh WHERE id = $1`, [s]);
const live = async (db, s) => {
  const r = await one(db, `SELECT coalesce(sum(sp.pallets), 0) AS n, count(*) AS k,
      count(*) FILTER (WHERE EXISTS (SELECT 1 FROM piece_legs l WHERE l.piece_id = sp.id AND l.deleted_at IS NULL)) AS riding
    FROM shipment_pieces sp WHERE sp.shipment_id = $1 AND sp.deleted_at IS NULL AND sp.split_at IS NULL`, [s]);
  return { n: N(r.n), pieces: N(r.k), riding: N(r.riding) };
};
const lines = (b) => b.lines.map((l) => [N(l.shipment_id), N(l.pallets), l.hour ?? null]);
const place = async (db) => N((await one(db, 'SELECT t126_place() AS p')).p);
// a new board load made of one line without an order
async function freeLoad(db, side, loc, n, hour = null) {
  const key = `load:new1:${side}`;
  const a = await apply(db, { [key]: null }, { [key]: { day: DAY, lines: [{ free: 'x1', location_id: loc, pallets: n, hour }], local: false } });
  return { rt: N(a.ids.new[key]), s: N(a.ids.free.x1), a };
}

test('126 on the production-shaped copy (6/12): dry run, GO, lines without an order, hours, rollback', async (t) => {
  const db = await prodShaped093();
  for (const f of SINCE_093) await db.exec(read(f));
  await db.exec(TEST_HELPERS);
  await db.exec(`UPDATE monitoring.checks SET red_value = (${TRG}), baseline = NULL WHERE id = 'B-54'`);
  const { consts: c } = facts(read(`${P}.sql`));
  const before = await state(db);
  const L = (await one(db, 'SELECT plan_cutover_day()::text AS l')).l;
  if (HUB < L) HUB = plus(L, 4);

  await t.test('the copy holds the texts 126 patches (production 6/12)', () => {
    for (const f of FUNCS) assert.strictEqual(before[f.col], c[f.live], f.sig);
    assert.deepStrictEqual([before.h0, before.h1, before.unordered, before.hour_at], [false, false, false, false]);
  });

  await t.test('the dry run runs to its end (every guard passed) and keeps nothing', async () => {
    const msg = await errorOf(db, read(`${P}_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 126 finished - EVERYTHING UNDONE/, msg);
    assert.ok(msg.includes(`unordered yes, hour_at yes, helpers yes, apply 126, read 126, board load 126, board 126, triggers ${before.trg}`), msg);
    assert.deepStrictEqual(await state(db), before);
  });

  await t.test('126 runs; verify is all true; a second run refuses', async () => {
    assert.strictEqual(await errorOf(db, read(`${P}.sql`)), null);
    const s = await state(db);
    assert.deepStrictEqual([s.h0, s.h1, s.unordered, s.hour_at, s.trg, ...FUNCS.map((f) => s[f.col])],
      [true, true, true, true, before.trg, ...FUNCS.map((f) => c[f.neu])]);
    const v = await one(db, read(`${P}_verify.sql`));
    assert.ok(Object.values(v).every((x) => x === true), JSON.stringify(v));
    assert.match(await errorOf(db, read(`${P}.sql`)) ?? '', /126 has run, nothing to do/);
  });

  await t.test('a line without an order (ANODOS) is born a point of its own, rides its load, the board reads it', () => scenario(db, async () => {
    const loc = await place(db);
    const { rt, s } = await freeLoad(db, 'ANODOS', loc, 6, '08:30');
    const sh = await ship(db, s);
    assert.deepStrictEqual([sh.unordered, sh.order_id, sh.nat_order_id, N(sh.origin_location_id), N(sh.dest_location_id), N(sh.pallets), sh.board_by],
      [true, null, null, loc, N(sh.hub), 6, 'test:126']);
    assert.deepStrictEqual(await live(db, s), { n: 6, pieces: 1, riding: 1 });
    assert.deepStrictEqual(lines(await board(db, rt, 'ANODOS')), [[s, 6, '08:30']]);
    const r = await loads(db);
    const p = r.points.find((x) => N(x.shipment_id) === s);
    assert.deepStrictEqual([p.unordered, p.side, N(p.location_id), p.day, p.client ?? null, N(p.n)], [true, 'ANODOS', loc, DAY, null, 6]);
    assert.deepStrictEqual(r.loads.find((l) => N(l.rt_id) === rt).lines.map((l) => [N(l.shipment_id), N(l.pallets)]), [[s, 6]]);
    // the hour is remembered by place and side, with when it was written
    assert.deepStrictEqual(r.hours.filter((x) => N(x.location_id) === loc).map((x) => [x.side, x.hour]), [['ANODOS', '08:30']]);
    assert.strictEqual(N((await one(db, `SELECT count(*) n FROM piece_legs l JOIN shipment_pieces sp ON sp.id = l.piece_id
      WHERE sp.shipment_id = $1 AND l.hour_at IS NOT NULL`, [s])).n), 1);
    // the Weekly's read says "without an order" on its leg
    const wk = JSON.stringify((await one(db, `SELECT plan_board($1::date, 'dispatcher') AS b`, [plus(DAY, -2)])).b);
    assert.ok(/"unordered": ?true/.test(wk), 'plan_board marks the leg');
  }));

  await t.test('KATHODOS: from the hub to the place; the last hour per place is the last one written', () => scenario(db, async () => {
    const loc = await place(db);
    const { rt, s } = await freeLoad(db, 'KATHODOS', loc, 4, '07:00');
    const sh = await ship(db, s);
    assert.deepStrictEqual([N(sh.origin_location_id), N(sh.dest_location_id)], [N(sh.hub), loc]);
    const k = `load:${rt}:KATHODOS`;
    const b = await board(db, rt, 'KATHODOS');
    await apply(db, { [k]: b }, { [k]: { ...b, lines: [{ shipment_id: s, pallets: 4, hour: '10:15' }] } });
    const h = (await loads(db)).hours.filter((x) => N(x.location_id) === loc);
    assert.deepStrictEqual(h.map((x) => [x.side, x.hour]), [['KATHODOS', '10:15']]);
  }));

  await t.test('the line made smaller, then larger: the point follows its line, one piece, on its load', () => scenario(db, async () => {
    const loc = await place(db);
    const { rt, s } = await freeLoad(db, 'ANODOS', loc, 6);
    const k = `load:${rt}:ANODOS`;
    let b = await board(db, rt, 'ANODOS');
    await apply(db, { [k]: b }, { [k]: { ...b, lines: [{ shipment_id: s, pallets: 4, hour: null }] } });
    assert.deepStrictEqual([N((await ship(db, s)).pallets), await live(db, s)], [4, { n: 4, pieces: 1, riding: 1 }]);
    b = await board(db, rt, 'ANODOS');
    await apply(db, { [k]: b }, { [k]: { ...b, lines: [{ shipment_id: s, pallets: 9, hour: null }] } });
    assert.deepStrictEqual([N((await ship(db, s)).pallets), await live(db, s)], [9, { n: 9, pieces: 1, riding: 1 }]);
    assert.deepStrictEqual(lines(await board(db, rt, 'ANODOS')), [[s, 9, null]]);
  }));

  await t.test('taken out of its load, or the load taken apart: the point is deleted, nothing waits', () => scenario(db, async () => {
    const loc = await place(db);
    const { rt, s } = await freeLoad(db, 'ANODOS', loc, 6);
    const vs = N((await one(db, 'SELECT t126_vs($1::date, 5) AS s', [HUB])).s);
    const k = `load:${rt}:ANODOS`;
    let b = await board(db, rt, 'ANODOS');
    // the free line goes, an order's line comes: the load stays
    await apply(db, { [k]: b }, { [k]: { ...b, lines: [{ shipment_id: vs, pallets: 5, hour: null }] } });
    let sh = await ship(db, s);
    assert.ok(sh.deleted_at && sh.deleted_reason, 'deleted, with its reason');
    assert.deepStrictEqual(await live(db, s), { n: 0, pieces: 0, riding: 0 });
    assert.strictEqual((await loads(db)).points.find((x) => N(x.shipment_id) === s), undefined);
    // a second free line, then the whole load taken apart
    const p2 = await freeLoad(db, 'ANODOS', loc, 3);
    const k2 = `load:${p2.rt}:ANODOS`;
    b = await board(db, p2.rt, 'ANODOS');
    await apply(db, { [k2]: b }, { [k2]: null });
    sh = await ship(db, p2.s);
    assert.ok(sh.deleted_at);
    assert.deepStrictEqual(await live(db, p2.s), { n: 0, pieces: 0, riding: 0 });
  }));

  await t.test('section 4: a free line tied in part to an order, in ONE act - the order rides, the free line keeps the rest', () => scenario(db, async () => {
    const vs = N((await one(db, 'SELECT t126_vs($1::date, 10) AS s', [HUB])).s);
    const loc = N((await one(db, 'SELECT location_id FROM order_stops WHERE id = (SELECT order_stop_id FROM shipments WHERE id = $1)', [vs])).location_id);
    const { rt, s } = await freeLoad(db, 'ANODOS', loc, 6, '09:00');
    const k = `load:${rt}:ANODOS`;
    const b = await board(db, rt, 'ANODOS');
    // the order's 4 take the free line's place (the engine copies the hour), 2 stay free
    await apply(db, { [k]: b }, { [k]: { ...b, lines: [{ shipment_id: vs, pallets: 4, hour: '09:00' }, { shipment_id: s, pallets: 2, hour: '09:00' }] } });
    const byShip = (x, y) => x[0] - y[0];
    assert.deepStrictEqual(lines(await board(db, rt, 'ANODOS')).sort(byShip), [[vs, 4, '09:00'], [s, 2, '09:00']].sort(byShip));
    assert.deepStrictEqual([N((await ship(db, s)).pallets), await live(db, s)], [2, { n: 2, pieces: 1, riding: 1 }]);
    // and in whole: the free line goes, the order takes all of it
    const b2 = await board(db, rt, 'ANODOS');
    await apply(db, { [k]: b2 }, { [k]: { ...b2, lines: [{ shipment_id: vs, pallets: 6, hour: '09:00' }] } });
    assert.ok((await ship(db, s)).deleted_at);
    assert.deepStrictEqual(lines(await board(db, rt, 'ANODOS')), [[vs, 6, '09:00']]);
  }));

  await t.test('moved to another load in one act: the same point, on the other load', () => scenario(db, async () => {
    const loc = await place(db);
    const { rt, s } = await freeLoad(db, 'ANODOS', loc, 5);
    const k = `load:${rt}:ANODOS`, kn = 'load:new2:ANODOS';
    const b = await board(db, rt, 'ANODOS');
    const a = await apply(db, { [k]: b, [kn]: null }, { [k]: null, [kn]: { day: DAY, lines: [{ shipment_id: s, pallets: 5, hour: null }], local: true } });
    const rt2 = N(a.ids.new[kn]);
    assert.deepStrictEqual(lines(await board(db, rt2, 'ANODOS')), [[s, 5, null]]);
    assert.ok(!(await ship(db, s)).deleted_at);
    assert.deepStrictEqual(await live(db, s), { n: 5, pieces: 1, riding: 1 });
  }));

  await t.test('the point keeps its load\'s day: a line moved to a load of another day, or a load whose day moved (code review 6/12)', () => scenario(db, async () => {
    const day = async (s) => (await one(db, `SELECT (load_from AT TIME ZONE 'Europe/Athens')::date::text AS a,
      (deliver_to AT TIME ZONE 'Europe/Athens')::date::text AS b FROM shipments WHERE id = $1`, [s]));
    // DAY is a Monday: its week starts on the Saturday before (plan_board's week)
    const late = async () => /"has_late": ?true/.test(JSON.stringify((await one(db, `SELECT plan_board($1::date, 'dispatcher') AS b`, [plus(DAY, -2)])).b));
    const loc = await place(db);
    const { rt, s } = await freeLoad(db, 'ANODOS', loc, 5);
    const k = `load:${rt}:ANODOS`, kn = 'load:new2:ANODOS';
    const a = await apply(db, { [k]: await board(db, rt, 'ANODOS'), [kn]: null },
      { [k]: null, [kn]: { day: plus(DAY, 1), lines: [{ shipment_id: s, pallets: 5, hour: null }], local: false } });
    assert.deepStrictEqual(await day(s), { a: plus(DAY, 1), b: plus(DAY, 1) });
    assert.strictEqual(await late(), false);
    const k2 = `load:${N(a.ids.new[kn])}:ANODOS`;
    await apply(db, { [k2]: await board(db, N(a.ids.new[kn]), 'ANODOS') },
      { [k2]: { day: plus(DAY, 2), lines: [{ shipment_id: s, pallets: 5, hour: null }], local: false } });
    assert.deepStrictEqual(await day(s), { a: plus(DAY, 2), b: plus(DAY, 2) });
    assert.strictEqual(await late(), false);
  }));

  await t.test('refused, nothing written: the hub as a place, bad pallets, an unknown key, a free line in expect or on two loads', () => scenario(db, async () => {
    const hub = N((await one(db, 'SELECT id FROM locations WHERE is_hub')).id);
    const loc = await place(db);
    const k = 'load:new1:ANODOS';
    const n0 = N((await one(db, 'SELECT count(*) n FROM shipments WHERE unordered')).n);
    const set = (lns) => ({ [k]: { day: DAY, lines: lns, local: false } });
    for (const lns of [
      [{ free: 'x1', location_id: hub, pallets: 3 }],
      [{ free: 'x1', location_id: loc, pallets: 0 }],
      [{ free: 'x1', location_id: loc, pallets: 1.25 }],
      [{ free: 'x1', location_id: 999999999, pallets: 3 }],
      [{ free: 'x1', location_id: loc, pallets: 3 }, { free: 'x1', location_id: loc, pallets: 2 }],
      [{ free: 'x1', location_id: loc, pallets: 3, client: 1 }],
      [{ free: 'y1', location_id: loc, pallets: 3 }],
    ]) assert.match(await refused(db, { [k]: null }, set(lns)) ?? '', /bad_input/, JSON.stringify(lns));
    assert.strictEqual(N((await one(db, 'SELECT count(*) n FROM shipments WHERE unordered')).n), n0);
    const { rt, s } = await freeLoad(db, 'ANODOS', loc, 6);
    const kk = `load:${rt}:ANODOS`;
    const b = await board(db, rt, 'ANODOS');
    assert.match(await refused(db, { [kk]: { ...b, lines: [{ free: 'x1', location_id: loc, pallets: 6 }] } }, { [kk]: b }) ?? '', /bad_input/);
    // the same free point on two loads in one act
    assert.match(await refused(db, { [kk]: b, 'load:new2:ANODOS': null },
      { [kk]: b, 'load:new2:ANODOS': { day: DAY, lines: [{ shipment_id: s, pallets: 1, hour: null }], local: false } }) ?? '', /bad_input/);
    assert.strictEqual(N((await one(db, 'SELECT count(*) n FROM shipments WHERE unordered')).n), n0 + 1);
    // the base itself (principle 4): no point without a parent unless it says so, and then on the board with pallets
    await db.exec('SAVEPOINT c');
    assert.match(await errorOf(db, `INSERT INTO shipments (origin_location_id, dest_location_id, pallets, load_from, load_to, deliver_from, deliver_to, created_by)
      VALUES (${loc}, ${hub}, 2, now(), now(), now(), now(), 't')`) ?? '', /shipments_one_parent/);
    await db.exec('ROLLBACK TO SAVEPOINT c');
    assert.match(await errorOf(db, `INSERT INTO shipments (origin_location_id, dest_location_id, pallets, load_from, load_to, deliver_from, deliver_to, unordered, created_by)
      VALUES (${loc}, ${hub}, 2, now(), now(), now(), now(), true, 't')`) ?? '', /shipments_unordered_shape/);
    await db.exec('ROLLBACK TO SAVEPOINT c');
    // while a point without an order exists the rollback refuses (its old CHECK would not hold)
    assert.match(await errorOf(db, read(`${P}_rollback.sql`)) ?? '', /without an order exist/);
    await db.exec('ROLLBACK TO SAVEPOINT c');
  }));

  await t.test('an order\'s line is untouched by 126: a VS export on a load reads as before', () => scenario(db, async () => {
    const vs = N((await one(db, 'SELECT t126_vs($1::date, 7) AS s', [HUB])).s);
    const k = 'load:new1:ANODOS';
    const a = await apply(db, { [k]: null }, { [k]: { day: plus(HUB, -1), lines: [{ shipment_id: vs, pallets: 7, hour: null }], local: false } });
    assert.deepStrictEqual(a.ids.free, {});
    const p = (await loads(db)).points.find((x) => N(x.shipment_id) === vs);
    assert.deepStrictEqual([p.unordered, p.side, N(p.on_loads)], [false, 'ANODOS', 7]);
  }));

  await t.test('the rollback dry run keeps nothing; the rollback brings back the texts and the CHECK of 6/12', async () => {
    const after = await state(db);
    const msg = await errorOf(db, read(`${P}_rollback_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 126 ROLLBACK finished - EVERYTHING UNDONE/, msg);
    assert.deepStrictEqual(await state(db), after);
    assert.strictEqual(await errorOf(db, read(`${P}_rollback.sql`)), null);
    assert.deepStrictEqual(await state(db), before);
    assert.match(await errorOf(db, read(`${P}_rollback.sql`)) ?? '', /126 has not run/);
  });
});
