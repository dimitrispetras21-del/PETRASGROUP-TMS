// 132 (the pallet rows follow a load that joins a trip, leaves it again or changes truck on the road; ValueDriven
// 15/12/2026, ops T264) on the production-shaped PGlite copy as production holds it on 15/12: prod-shaped-093.mjs + the
// migrations since that wrote plan_* + 121, 123-128, 130, 131. The texts 132 guards on are asserted equal to the live
// md5s (SELECT 15/12). Every behaviour case runs inside a transaction that is always rolled back and reads ROWS
// (pl_movements, piece_legs, audit_log), never only an answer. The bug is shown first, on the texts before 132.
// Run: cd tms-auditor && npm install && node --test test/plan-132.test.mjs
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { TRG } from './prod-shaped-072.mjs';
import { prodShaped093 } from './prod-shaped-093.mjs';
import { migrationFile } from '../lib/db.mjs';
import { facts, FUNCS, HELPER } from '../../worker/migrations/drafts/tools/build-132.mjs';

const read = (f) => fs.readFileSync(migrationFile(f), 'utf8');
const one = async (db, sql, p) => (await db.query(sql, p)).rows[0];
const all = async (db, sql, p) => (await db.query(sql, p)).rows;
async function errorOf(db, sql) { try { await db.exec(sql); return null; } catch (e) { return String(e.message); } }
const P = '132_plan_pallets_follow';
const N = (x) => (x === null || x === undefined ? x : Number(x));
const SINCE_093 = ['095_plan_small_relaxed.sql', '096_plan_handover_accept_busy.sql', '097_plan_vs_state_hub_only.sql',
  '098_plan_transfer_point.sql', '099_plan_transfer.sql', '102_plan_drafts.sql', '109_plan_board_intl_trips.sql',
  '110_plan_rt_expect_change.sql', '112_plan_board_local_truck.sql', '114_plan_split_at_loading.sql', '115_rt_partner_plates.sql',
  '121_plan_load_board.sql', '123_plan_board_apply.sql', '124_plan_board_join.sql', '125_plan_board_from_outside.sql',
  '126_plan_board_free_lines.sql'];
const plus = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Athens' }).format(new Date());
// next Monday: a day the loads use (never a past day, which would count as executed)
const DAY = plus(TODAY, 8 - (new Date(TODAY + 'T00:00:00Z').getUTCDay() || 7));

// test rows only: TEST 132 ... names, T132- references. A national order of p_pal pallets, side p_dir ('A' south ->
// north, 'K' north -> south), with or without pallet exchange (only a point with it writes the ledger, 073 D-5)
const HELPERS = `
CREATE SEQUENCE t132_n;
CREATE FUNCTION t132_loc() RETURNS bigint LANGUAGE sql AS
  $t$ insert into locations (legacy_id, name) values ('r132L' || nextval('t132_n'), 'TEST 132 ' || currval('t132_n')) returning id $t$;
CREATE FUNCTION t132_point(p_dir text, p_day date, p_pal numeric, p_exchange boolean) RETURNS bigint LANGUAGE plpgsql AS $t$
declare n bigint; s bigint;
begin
  insert into national_orders (legacy_id, client_id, reference, price, pallets, direction, pallet_exchange)
  values ('r132N' || nextval('t132_n'), (select min(id) from clients), 'T132-' || currval('t132_n'), 100, p_pal,
          case p_dir when 'A' then 'South' || chr(8594) || 'North' else 'North' || chr(8594) || 'South' end, p_exchange)
  returning id into n;
  insert into shipments (nat_order_id, origin_location_id, dest_location_id, pallets, load_from, load_to, deliver_from,
                         deliver_to, created_by)
  values (n, t132_loc(), t132_loc(), p_pal, p_day + time '08:00', p_day + time '09:00', p_day + time '18:00',
          p_day + time '19:00', 'test:132') returning id into s;
  insert into shipment_pieces (shipment_id, pallets, created_by) values (s, p_pal, 'test:132');
  perform plan_board_send(jsonb_build_object('nat_order_id', n, 'sent', true, 'expect', false), 'test:132', 'dispatcher');
  perform set_config('plan.writer', '', true);
  set constraints all deferred;
  return s;
end $t$;`;

const ALL = [...FUNCS.map((f) => [f.col, f.sig])];
const state = (db) => one(db, `SELECT
  ${ALL.map(([c, sig]) => `(SELECT md5(prosrc) FROM pg_proc WHERE oid = '${sig}'::regprocedure) AS ${c}`).join(', ')},
  ${ALL.map(([c, sig]) => `(SELECT proacl::text || prosecdef::text || provolatile::text FROM pg_proc WHERE oid = '${sig}'::regprocedure) AS r_${c}`).join(', ')},
  (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure('${HELPER}')) AS helper, (${TRG}) AS trg`);
// a case: always rolled back; the deferred checks run before the rollback, as at COMMIT
async function scenario(db, steps) {
  await db.exec('BEGIN');
  try { const r = await steps(); await db.exec('SET CONSTRAINTS ALL IMMEDIATE'); return r; } finally { await db.exec('ROLLBACK'); }
}
async function call(db, fn, body) {
  const a = (await one(db, `SELECT ${fn}($1::jsonb, 'test:132', 'dispatcher') AS a`, [JSON.stringify(body)])).a;
  await db.exec(`SET CONSTRAINTS ALL IMMEDIATE; SELECT set_config('plan.writer', '', true); SET CONSTRAINTS ALL DEFERRED;`);
  return a;
}
// a refusal: its words, the transaction kept usable (a savepoint, as the Worker's one request = one statement)
async function refused(db, fn, body) {
  await db.exec('SAVEPOINT r');
  let e = null;
  try { await call(db, fn, body); } catch (x) { e = String(x.message); }
  await db.exec('ROLLBACK TO SAVEPOINT r');
  return e ?? 'not refused';
}
const point = (db, dir, n, exchange = true) => one(db, 'SELECT t132_point($1, $2::date, $3, $4) AS s', [dir, DAY, n, exchange]).then((x) => N(x.s));
async function load(db, side, ship, n) {
  const k = `load:new1:${side}`;
  const a = await call(db, 'plan_board_apply', { request_id: crypto.randomUUID(), expect: { [k]: null },
    set: { [k]: { day: DAY, lines: [{ shipment_id: ship, pallets: n, hour: '08:00' }], local: false } } });
  return N(a.ids.new[k]);
}
const vehicle = async (db) => ({
  trk: N((await one(db, `INSERT INTO trucks (license_plate) VALUES ('TEST-132-' || nextval('t132_n')) RETURNING id`)).id),
  drv: N((await one(db, `INSERT INTO drivers (full_name) VALUES ('TEST 132 driver ' || nextval('t132_n')) RETURNING id`)).id),
});
const crew = (rt, v) => ({ rt_id: rt, set: { trip_type: 'OWNED', truck_id: v.trk, driver_id: v.drv } });
// every ledger row of a point, every leg it ever had: id, event, status, taken, given, trip of its leg, leg alive
const ledger = (db, s) => all(db, `SELECT m.id::int AS id, m.event_type AS ev, m.status, m.taken::int AS taken, m.given::int AS given,
    m.sheet_url AS sheet, l.rt_id::int AS rt, l.deleted_at IS NULL AS alive
    FROM pl_movements m JOIN piece_legs l ON l.id = m.piece_leg_id JOIN shipment_pieces sp ON sp.id = l.piece_id
   WHERE sp.shipment_id = $1 ORDER BY m.id`, [s]);
const rowOf = async (db, s, ev) => (await ledger(db, s)).filter((r) => r.ev === ev && r.status !== 'reversed')[0];
const write = (db, id, set) => db.query(`UPDATE pl_movements SET ${set} WHERE id = $1`, [id]);
// what an act could write, counted
const rows = (db) => one(db, `SELECT (SELECT count(*)::int FROM audit_log) AS audit, (SELECT count(*)::int FROM rt_stops) AS stops,
  (SELECT count(*)::int FROM shipment_pieces) AS pieces, (SELECT count(*)::int FROM piece_legs) AS legs,
  (SELECT string_agg(id || status || piece_leg_id, ',' ORDER BY id) FROM pl_movements WHERE piece_leg_id IS NOT NULL) AS ledger`);
// a truck's trip with a KATHODOS load (no pallet exchange) and an ANODOS load of 10 that would join it
async function pair(db) {
  const v = await vehicle(db);
  const k = await point(db, 'K', 12, false), s = await point(db, 'A', 10);
  const rtK = await load(db, 'KATHODOS', k, 12), rtA = await load(db, 'ANODOS', s, 10);
  await call(db, 'plan_rt_update', crew(rtK, v));
  return { v, s, rtK, rtA };
}
// a load of 10 on its own truck, and the body of "Change on the road" at 12:00 to 13:00 of its day
async function onRoad(db) {
  const v = await vehicle(db), s = await point(db, 'A', 10), rt = await load(db, 'ANODOS', s, 10);
  await call(db, 'plan_rt_update', crew(rt, v));
  const pc = N((await one(db, 'SELECT id FROM shipment_pieces WHERE shipment_id = $1 AND deleted_at IS NULL', [s])).id);
  const loc = N((await one(db, 'SELECT t132_loc() AS l')).l);
  const dest = N((await one(db, 'SELECT dest_location_id AS l FROM shipments WHERE id = $1', [s])).l);
  const at = (h) => one(db, `SELECT (($1::date + make_time($2, 0, 0)) AT TIME ZONE 'Europe/Athens')::text AS t`, [DAY, h]).then((x) => x.t);
  const base = { rt_id: rt, point: { location_id: loc }, side: 'ANODOS', planned_from: await at(12), planned_to: await at(13), reason: 'meeting' };
  const b = await vehicle(db);
  const toB = { target: { new_rt: { trip_type: 'OWNED', truck_id: b.trk, driver_id: b.drv }, side: 'ANODOS' },
    stops: [{ ref: 'd', location_id: dest, side: 'ANODOS', planned_from: await at(17), planned_to: await at(18) }] };
  return { s, rt, pc, body: (more) => ({ request_id: crypto.randomUUID(), ...base, ...more }), toB };
}
const short = (r) => [r.id, r.ev, r.status, r.taken, r.given, r.rt, r.alive];

test('132 on the production-shaped copy (15/12): the bug, dry run, GO, join, undo, change on the road, rollback', async (t) => {
  const db = await prodShaped093();
  for (const f of SINCE_093) await db.exec(read(f));
  // production (SELECT 15/12) has 127, 128, 130 and 131; 127 refuses while its check B-66 is in the copy's seeded catalog
  await db.exec(`DELETE FROM monitoring.checks WHERE id = 'B-66'`);
  for (const f of ['127_plan_board_local.sql', '128_plan_board_hub_sent.sql', '130_plan_bridge_keep_mark.sql', '131_plan_board_confirm.sql']) await db.exec(read(f));
  await db.exec(HELPERS);
  await db.exec(`UPDATE monitoring.checks SET red_value = (${TRG}), baseline = NULL WHERE id = 'B-54'`);
  const { consts: c } = facts(read(`${P}.sql`));
  const before = await state(db);

  await t.test('the copy holds the texts 132 patches (production 15/12) and the dry run keeps nothing', async () => {
    assert.deepStrictEqual([before.move_ok, before.transfer_ok, before.helper], [c.m_move_live, c.m_transfer_live, null]);
    const msg = await errorOf(db, read(`${P}_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 132 finished - EVERYTHING UNDONE/, msg);
    assert.ok(msg.includes(`132 ran: move 132, transfer 132, helper yes, triggers ${before.trg}`), msg);
    assert.deepStrictEqual(await state(db), before);
  });

  await t.test('before 132 (the bug): a join and a change on the road reverse a confirmed row, with no word in the answer', async () => {
    await scenario(db, async () => {
      const { v, s, rtK, rtA } = await pair(db);
      const id = (await rowOf(db, s, 'LOADING')).id;
      await write(db, id, `status = 'confirmed'`);
      const a = await call(db, 'plan_rt_update', crew(rtA, v));
      assert.deepStrictEqual([N(a.joined.rt_id), a.warnings], [rtK, []]);
      assert.strictEqual((await ledger(db, s)).find((r) => r.id === id).status, 'reversed');
    });
    await scenario(db, async () => {
      const { s, pc, body } = await onRoad(db);
      const id = (await rowOf(db, s, 'LOADING')).id;
      await write(db, id, `status = 'confirmed'`);
      assert.deepStrictEqual((await call(db, 'plan_transfer', body({ loads: [{ piece_id: pc, go: 'wait' }] }))).warnings, []);
      assert.strictEqual((await ledger(db, s)).find((r) => r.id === id).status, 'reversed');
    });
  });

  await t.test('132 runs; verify is all true; the rights are kept, the helper is closed; a second run refuses', async () => {
    assert.strictEqual(await errorOf(db, read(`${P}.sql`)), null);
    const s = await state(db);
    assert.deepStrictEqual(s, { ...before, move_ok: c.m_move_new, transfer_ok: c.m_transfer_new, helper: c.m_replace_new });
    const v = await one(db, read(`${P}_verify.sql`));
    assert.ok(Object.values(v).every((x) => x === true), JSON.stringify(v));
    assert.match(await errorOf(db, read(`${P}.sql`)) ?? '', /132 has run, nothing to do/);
  });

  await t.test('(a) join: the same two rows on the joined trip - confirmed stays confirmed, a count stays, nothing is reversed', () => scenario(db, async () => {
    const { v, s, rtK, rtA } = await pair(db);
    const L = await rowOf(db, s, 'LOADING'), D = await rowOf(db, s, 'DELIVERY');
    await write(db, L.id, `status = 'confirmed', given = 2, confirmed_by = 'test'`);
    await write(db, D.id, `taken = 3, sheet_url = 'sheet-132'`);
    const a = await call(db, 'plan_rt_update', crew(rtA, v));
    assert.deepStrictEqual(a.joined, { rt_id: rtK, side: 'ANODOS', from_rt_id: rtA });
    const now = await ledger(db, s);
    assert.deepStrictEqual(now.map(short).sort((x, y) => x[0] - y[0]),
      [[L.id, 'LOADING', 'confirmed', 10, 2, rtK, true], [D.id, 'DELIVERY', 'pending', 3, 10, rtK, true]].sort((x, y) => x[0] - y[0]));
    assert.strictEqual(now.find((r) => r.id === D.id).sheet, 'sheet-132');
    // the move of each row is an audit row by the person: only the leg changed
    const au = await all(db, `SELECT before_data - 'piece_leg_id' = after_data - 'piece_leg_id' AS same, actor FROM audit_log
      WHERE table_name = 'pl_movements' AND action = 'update' AND record_id = ANY($1::text[])`, [[L.id, D.id].map(String)]);
    assert.deepStrictEqual(au, [{ same: true, actor: 'test:132' }, { same: true, actor: 'test:132' }]);
  }));

  await t.test('(b) its undo: the rows go back with the load, as they are now', () => scenario(db, async () => {
    const { v, s, rtK, rtA } = await pair(db);
    const L = await rowOf(db, s, 'LOADING'), D = await rowOf(db, s, 'DELIVERY');
    await call(db, 'plan_rt_update', crew(rtA, v));
    await write(db, L.id, `status = 'confirmed'`);
    const u = await call(db, 'plan_board_unjoin', { rt_id: rtK, side: 'ANODOS' });
    const back = N(u.ids.rt_id);
    assert.ok(back !== rtK && back !== rtA);
    assert.deepStrictEqual((await ledger(db, s)).map(short).sort((x, y) => x[0] - y[0]),
      [[L.id, 'LOADING', 'confirmed', 10, 0, back, true], [D.id, 'DELIVERY', 'pending', 10, 10, back, true]].sort((x, y) => x[0] - y[0]));
  }));

  await t.test('(c) a leg keeps its number and its hour, the old one is soft-deleted with its reason; a load without exchange has no row', () => scenario(db, async () => {
    const { v, s, rtK, rtA } = await pair(db);
    const legs = (w) => all(db, `SELECT l.leg_no, l.hour_note, l.deleted_reason FROM piece_legs l JOIN shipment_pieces sp ON sp.id = l.piece_id
      WHERE sp.shipment_id = $1 AND ${w}`, [s]);
    const was = await legs('l.deleted_at IS NULL');
    await call(db, 'plan_rt_update', crew(rtA, v));
    assert.deepStrictEqual(await legs('l.deleted_at IS NULL'), was);
    assert.deepStrictEqual((await legs('l.deleted_at IS NOT NULL')).map((l) => l.deleted_reason), ['board_join']);
    const other = await one(db, `SELECT count(*)::int AS n FROM pl_movements m JOIN piece_legs l ON l.id = m.piece_leg_id
      WHERE l.rt_id = $1 AND l.deleted_at IS NULL`, [rtK]);
    assert.strictEqual(other.n, 2, 'only the exchange load wrote rows');
  }));

  await t.test('(d) change on the road, the whole load waits or goes to another truck: the loading stays, the delivery is planned again', async () => {
    await scenario(db, async () => {
      const { s, rt, pc, body } = await onRoad(db);
      const L = await rowOf(db, s, 'LOADING'), D = await rowOf(db, s, 'DELIVERY');
      await write(db, L.id, `status = 'confirmed', given = 2`);
      await call(db, 'plan_transfer', body({ loads: [{ piece_id: pc, go: 'wait' }] }));
      const now = await ledger(db, s);
      assert.deepStrictEqual(short(now.find((r) => r.id === L.id)), [L.id, 'LOADING', 'confirmed', 10, 2, rt, true]);
      assert.deepStrictEqual(now.filter((r) => r.id !== L.id).map((r) => [r.id, r.status]), [[D.id, 'reversed']]);
    });
    await scenario(db, async () => {
      const { s, rt, pc, body, toB } = await onRoad(db);
      const L = await rowOf(db, s, 'LOADING'), D = await rowOf(db, s, 'DELIVERY');
      await write(db, L.id, `status = 'confirmed'`);
      const a = await call(db, 'plan_transfer', body({ loads: [{ piece_id: pc, go: 0 }], trucks: [toB] }));
      const live = (await ledger(db, s)).filter((r) => r.status !== 'reversed');
      assert.deepStrictEqual(live.map((r) => [r.ev, r.status, r.taken, r.given, r.rt]).sort(),
        [['DELIVERY', 'pending', 10, 10, N(a.ids.rt_ids[0])], ['LOADING', 'confirmed', 10, 0, rt]]);
      assert.strictEqual(live.find((r) => r.ev === 'LOADING').id, L.id);
      assert.strictEqual((await ledger(db, s)).find((r) => r.id === D.id).status, 'reversed');
    });
  });

  await t.test('(e) a split on the road: one loading of 10, the two deliveries follow the parts', () => scenario(db, async () => {
    const { s, rt, pc, body, toB } = await onRoad(db);
    const L = await rowOf(db, s, 'LOADING');
    await write(db, L.id, `status = 'confirmed'`);
    const a = await call(db, 'plan_transfer', body({ loads: [{ piece_id: pc, pallets: 6, go: 0, rest: 'stay' }], trucks: [toB] }));
    const live = (await ledger(db, s)).filter((r) => r.status !== 'reversed');
    assert.deepStrictEqual(live.map((r) => [r.ev, r.status, r.taken, r.rt]).sort(),
      [['DELIVERY', 'pending', 4, rt], ['DELIVERY', 'pending', 6, N(a.ids.rt_ids[0])], ['LOADING', 'confirmed', 10, rt]]);
  }));

  await t.test('(f) a delivery somebody counted (confirmed, pallets back, a sheet, a half-done confirm) is refused, in the dry run too, and nothing is written', () => scenario(db, async () => {
    const { s, pc, body } = await onRoad(db);
    const D = await rowOf(db, s, 'DELIVERY');
    const act = body({ loads: [{ piece_id: pc, go: 'wait' }] });
    for (const set of [`status = 'confirmed'`, 'taken = 3', `sheet_url = 'sheet-132'`, `sheet_source = 'MANUAL'`]) {
      await db.exec('SAVEPOINT c');
      await write(db, D.id, set);
      const was = await rows(db);
      assert.match(await refused(db, 'plan_transfer', act), new RegExp(`transfer_delivered:${pc}`), set);
      const { request_id, ...look } = act;
      const d = await call(db, 'plan_transfer', { ...look, dry_run: true });
      assert.strictEqual(d.preview.conflict.code, 'transfer_delivered', set);
      assert.deepStrictEqual(await rows(db), was, set);
      await db.exec('ROLLBACK TO SAVEPOINT c');
    }
    assert.strictEqual(await refused(db, 'plan_transfer', act), 'not refused', 'an untouched delivery is no obstacle');
  }));

  await t.test('(h) a whole vehicle that changes: its dry run passes with a counted delivery (saved as plan_seg_change, no leg moves), the transfer itself is refused', () => scenario(db, async () => {
    const { s, rt, pc, body, toB } = await onRoad(db);
    for (const r of await ledger(db, s)) await write(db, r.id, `status = 'confirmed'`);
    const act = body({ loads: [{ piece_id: pc, go: 0 }], trucks: [toB] }), { request_id, ...look } = act, was = await ledger(db, s);
    const { preview } = await call(db, 'plan_transfer', { ...look, dry_run: true });
    assert.deepStrictEqual([preview.conflict, preview.whole_vehicle], [null, true]);
    assert.match(await refused(db, 'plan_transfer', act), /transfer_delivered/);
    await call(db, 'plan_seg_change', { rt_id: rt, at: look.planned_from, place_note: 'TEST 132', reason_note: 'test', same_driver: true,
      vehicle: { trip_type: 'OWNED', truck_id: toB.target.new_rt.truck_id }, request_id: crypto.randomUUID() });
    assert.deepStrictEqual(await ledger(db, s), was, 'both rows stay confirmed on their leg');
  }));

  await t.test('(i) after a carry the plan still leads: the order corrected 10 to 8 moves the pending row, the desk\'s side and a confirmed row stay', () => scenario(db, async () => {
    const { v, s, rtK, rtA } = await pair(db);
    const L = await rowOf(db, s, 'LOADING'), D = await rowOf(db, s, 'DELIVERY');
    await write(db, L.id, `status = 'confirmed'`);
    await write(db, D.id, 'taken = 3');
    await call(db, 'plan_rt_update', crew(rtA, v));
    const nat = N((await one(db, 'SELECT nat_order_id AS n FROM shipments WHERE id = $1', [s])).n);
    await call(db, 'plan_order_update', { nat_order_id: nat, shipments: [{ shipment_id: s, pallets: 8 }] });
    const now = await ledger(db, s);
    assert.deepStrictEqual(short(now.find((r) => r.id === L.id)), [L.id, 'LOADING', 'confirmed', 10, 0, rtK, true]);
    assert.deepStrictEqual(short(now.find((r) => r.id === D.id)), [D.id, 'DELIVERY', 'pending', 3, 8, rtK, true]);
    assert.strictEqual(now.length, 2);
  }));

  await t.test('(g) an x on the board still asks for a confirmed row (131)', () => scenario(db, async () => {
    const s = await point(db, 'A', 10), rt = await load(db, 'ANODOS', s, 10), k = `load:${rt}:ANODOS`;
    await write(db, (await rowOf(db, s, 'LOADING')).id, `status = 'confirmed'`);
    const seen = (await one(db, `SELECT plan_h_board_load($1, 'ANODOS') AS b`, [rt])).b;
    assert.match(await refused(db, 'plan_board_apply', { request_id: crypto.randomUUID(), expect: { [k]: seen }, set: { [k]: null } }), /need_token/);
  }));

  await t.test('the rollback dry run keeps nothing; the rollback puts the texts back; a second rollback refuses', async () => {
    const after = await state(db);
    const msg = await errorOf(db, read(`${P}_rollback_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 132 ROLLBACK finished - EVERYTHING UNDONE/, msg);
    assert.ok(msg.includes(`132 ran: move as before, transfer as before, helper none, triggers ${before.trg}`), msg);
    assert.deepStrictEqual(await state(db), after);
    assert.strictEqual(await errorOf(db, read(`${P}_rollback.sql`)), null);
    assert.deepStrictEqual(await state(db), before);
    assert.match(await errorOf(db, read(`${P}_rollback.sql`)) ?? '', /132 has not run, nothing to reverse/);
  });
});
