// 127 ("Local" on the national load board = the local panel + a TOPIKO payroll line; owner 6/12) on the
// production-shaped PGlite copy: prod-shaped-093.mjs + the migrations since that wrote plan_* + 121, 123, 124, 125, then
// 126 (the draft 127 runs after). Every behaviour case runs inside a transaction that is always rolled back and reads
// ROWS - local_moves, dl_entries, plan_board_loads - never only an answer.
// Run: cd tms-auditor && npm install && node --test test/plan-127.test.mjs
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { TRG } from './prod-shaped-072.mjs';
import { prodShaped093 } from './prod-shaped-093.mjs';
import { migrationFile } from '../lib/db.mjs';
import { facts, FUNCS, HELPERS, ACT } from '../../worker/migrations/drafts/tools/build-127.mjs';

const read = (f) => fs.readFileSync(migrationFile(f), 'utf8');
const one = async (db, sql, p) => (await db.query(sql, p)).rows[0];
const all = async (db, sql, p) => (await db.query(sql, p)).rows;
async function errorOf(db, sql, p) { try { if (p) await db.query(sql, p); else await db.exec(sql); return null; } catch (e) { return String(e.message); } }
const P = '127_plan_board_local';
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

// test rows only: TEST 127 ... names
const TEST_HELPERS = `
CREATE SEQUENCE t127_n;
CREATE FUNCTION t127_place() RETURNS bigint LANGUAGE sql AS $t$
  insert into locations (legacy_id, name) values ('r127P' || nextval('t127_n'), 'TEST 127 place ' || currval('t127_n')) returning id $t$;`;

const state = (db) => one(db, `SELECT
  to_regprocedure('${ACT}') IS NOT NULL AS act,
  ${HELPERS.map((h, i) => `to_regprocedure('${h}') IS NOT NULL AS h${i}`).join(', ')},
  EXISTS (SELECT 1 FROM monitoring.checks WHERE id = 'B-66') AS b66,
  ${FUNCS.map((f) => `(SELECT md5(prosrc) FROM pg_proc WHERE oid = '${f.sig}'::regprocedure) AS ${f.col}`).join(', ')},
  (${TRG}) AS trg`);
async function scenario(db, steps) {
  await db.exec('BEGIN');
  try { return await steps(); } finally { await db.exec('ROLLBACK'); }
}
const again = (db) => db.exec(`SELECT set_config('plan.writer', '', true); SET CONSTRAINTS ALL DEFERRED;`);
async function call(db, fn, body, role = 'dispatcher') {
  const a = (await one(db, `SELECT ${fn}($1::jsonb, 'test:127', $2) AS a`, [JSON.stringify(body), role])).a;
  // the deferred checks (plan_chk_*) run here, as at a real commit
  await db.exec('SET CONSTRAINTS ALL IMMEDIATE');
  await again(db);
  return a;
}
async function refused(db, fn, body) {
  await db.exec('SAVEPOINT r');
  const e = await errorOf(db, `SELECT ${fn}($1::jsonb, 'test:127', 'dispatcher')`, [JSON.stringify(body)]);
  await db.exec('ROLLBACK TO SAVEPOINT r');
  await again(db);
  return e ?? '';
}
const apply = (db, expect, set) => call(db, 'plan_board_apply', { request_id: crypto.randomUUID(), expect, set });
const board = (db, rt, side) => one(db, 'SELECT plan_h_board_load($1, $2) AS b', [rt, side]).then((x) => x.b);
const place = async (db) => N((await one(db, 'SELECT t127_place() AS p')).p);
// a new local board load of lines without an order, one per place (126)
async function localLoad(db, side, places, local = true) {
  const key = `load:new1:${side}`;
  const a = await apply(db, { [key]: null }, { [key]: { day: DAY, local,
    lines: places.map((loc, i) => ({ free: `x${i + 1}`, location_id: loc, pallets: 3, hour: null })) } });
  return N(a.ids.new[key]);
}
const vehicle = async (db) => ({
  trk: N((await one(db, `INSERT INTO trucks (license_plate) VALUES ('TEST-127-' || nextval('t127_n')) RETURNING id`)).id),
  drv: N((await one(db, `INSERT INTO drivers (full_name) VALUES ('TEST 127 driver ' || nextval('t127_n')) RETURNING id`)).id),
});
const assign = (db, rt, side, v, rid = crypto.randomUUID()) =>
  call(db, 'plan_board_local_assign', { rt_id: rt, side, driver_id: v.drv, truck_id: v.trk, request_id: rid });
// the live local loadings of a trip's side
const loadings = async (db, rt, side) => (await all(db, `SELECT s.location_id, lm.driver_id, lm.truck_id, lm.id FROM local_moves lm
  JOIN rt_stops s ON s.id = lm.rt_stop_id WHERE s.rt_id = $1 AND s.side = $2 AND lm.move_kind = 'nat_loading'
  AND lm.deleted_at IS NULL AND lm.status <> 'Cancelled' ORDER BY s.location_id`, [rt, side]))
  .map((x) => ({ loc: N(x.location_id), drv: N(x.driver_id), trk: N(x.truck_id), id: N(x.id) }));
// the live TOPIKO lines of a driver, their amount and review flag
const topiko = async (db, drv) => (await all(db, `SELECT entry_date::text AS day, trip_value, needs_review FROM dl_entries
  WHERE driver_id = $1 AND local_move_id IS NOT NULL AND deleted_at IS NULL ORDER BY id`, [drv]))
  .map((x) => ({ day: x.day, value: N(x.trip_value), review: x.needs_review }));
const codes = (a) => (a.warnings || []).map((w) => w.code);
// B-66 as the auditor runs it: its own text from the catalog
const b66 = async (db) => {
  const q = await one(db, `SELECT sql_text, ids_sql FROM monitoring.checks WHERE id = 'B-66'`);
  return { n: N(Object.values(await one(db, q.sql_text))[0]), ids: Object.values(await one(db, q.ids_sql))[0] };
};

test('127 on the production-shaped copy: dry run, GO, the local driver of a load, "Local" off, the net, rollback', async (t) => {
  const db = await prodShaped093();
  for (const f of SINCE_093) await db.exec(read(f));
  await db.exec(TEST_HELPERS);
  await db.exec(`UPDATE monitoring.checks SET red_value = (${TRG}), baseline = NULL WHERE id = 'B-54'`);
  // the copy's catalog is seeded from every check file, B-66 included; production (SELECT 6/12) has no B-66 - 127 adds it
  await db.exec(`DELETE FROM monitoring.checks WHERE id = 'B-66'`);
  const { consts: c } = facts(read(`${P}.sql`));
  const before = await state(db);
  const hub = N((await one(db, 'SELECT id FROM locations WHERE is_hub')).id);

  await t.test('the copy holds the texts 127 patches (production 6/12 + 126)', () => {
    for (const f of FUNCS) assert.strictEqual(before[f.col], c[f.live], f.sig);
    assert.deepStrictEqual([before.act, before.h0, before.h1, before.h2, before.b66], [false, false, false, false, false]);
  });

  await t.test('the dry run runs to its end (every guard passed) and keeps nothing', async () => {
    const msg = await errorOf(db, read(`${P}_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 127 finished - EVERYTHING UNDONE/, msg);
    assert.ok(msg.includes(`act yes, helpers yes, local loading 127, apply 127, rt update 127, B-66 yes, triggers ${before.trg}`), msg);
    assert.deepStrictEqual(await state(db), before);
  });

  await t.test('127 runs; verify is all true; a second run refuses', async () => {
    assert.strictEqual(await errorOf(db, read(`${P}.sql`)), null);
    const s = await state(db);
    assert.deepStrictEqual([s.act, s.h0, s.h1, s.h2, s.b66, s.trg, ...FUNCS.map((f) => s[f.col])],
      [true, true, true, true, true, before.trg, ...FUNCS.map((f) => c[f.neu])]);
    const v = await one(db, read(`${P}_verify.sql`));
    assert.ok(Object.values(v).every((x) => x === true), JSON.stringify(v));
    assert.match(await errorOf(db, read(`${P}.sql`)) ?? '', /127 has run, nothing to do/);
    // the helpers run only inside the definers; the act only for the Worker
    const r = await one(db, `SELECT has_function_privilege('anon', '${ACT}', 'EXECUTE') a,
      has_function_privilege('service_role', '${HELPERS[0]}', 'EXECUTE') h`);
    assert.deepStrictEqual([r.a, r.h], [false, false]);
  });

  await t.test('ANODOS: one loading per place, one TOPIKO line without amount; the same request again = the first answer', () => scenario(db, async () => {
    const [p1, p2] = [await place(db), await place(db)];
    const rt = await localLoad(db, 'ANODOS', [p1, p2]);
    const v = await vehicle(db);
    const rid = crypto.randomUUID();
    const a = await assign(db, rt, 'ANODOS', v, rid);
    assert.deepStrictEqual([a.ok, a.already, N(a.ids.rt_id), a.ids.side, a.ids.local_move_ids.length, codes(a)],
      [true, false, rt, 'ANODOS', 2, []]);
    const ls = await loadings(db, rt, 'ANODOS');
    assert.deepStrictEqual(ls.map((x) => [x.loc, x.drv, x.trk]), [[p1, v.drv, v.trk], [p2, v.drv, v.trk]]);
    // the hub (where the load unloads) gets none
    assert.ok(!ls.some((x) => x.loc === hub));
    // the money: ONE line for the driver and the day, no amount - accounting writes it (owner 5/10)
    assert.deepStrictEqual(await topiko(db, v.drv), [{ day: DAY, value: null, review: false }]);
    // sent again (the answer lost): the first answer, nothing new written
    const b = await assign(db, rt, 'ANODOS', v, rid);
    assert.deepStrictEqual([b.replayed, b.ids.local_move_ids], [true, a.ids.local_move_ids]);
    assert.strictEqual((await loadings(db, rt, 'ANODOS')).length, 2);
    // the same driver again with a new request: everything kept, nothing written
    const k = await assign(db, rt, 'ANODOS', v);
    assert.deepStrictEqual([k.ids.local_move_ids, k.ids.kept.length], [[], 2]);
    // still not on the long-haul board: the trip has no vehicle
    const r = await one(db, 'SELECT truck_id, driver_id FROM ct_round_trips WHERE id = $1', [rt]);
    assert.deepStrictEqual([r.truck_id, r.driver_id], [null, null]);
  }));

  await t.test('KATHODOS: the local driver loads at the hub', () => scenario(db, async () => {
    const rt = await localLoad(db, 'KATHODOS', [await place(db)]);
    const v = await vehicle(db);
    await assign(db, rt, 'KATHODOS', v);
    assert.deepStrictEqual((await loadings(db, rt, 'KATHODOS')).map((x) => [x.loc, x.drv]), [[hub, v.drv]]);
    assert.deepStrictEqual(await topiko(db, v.drv), [{ day: DAY, value: null, review: false }]);
  }));

  await t.test('Change of driver: the old loadings and his empty TOPIKO line go, the new driver gets his', () => scenario(db, async () => {
    const rt = await localLoad(db, 'ANODOS', [await place(db)]);
    const [v1, v2] = [await vehicle(db), await vehicle(db)];
    await assign(db, rt, 'ANODOS', v1);
    const a = await assign(db, rt, 'ANODOS', v2);
    assert.deepStrictEqual([a.ids.local_move_ids.length, a.ids.kept.length], [1, 0]);
    assert.deepStrictEqual((await loadings(db, rt, 'ANODOS')).map((x) => x.drv), [v2.drv]);
    assert.deepStrictEqual([await topiko(db, v1.drv), (await topiko(db, v2.drv)).length], [[], 1]);
  }));

  await t.test('Change that keeps driver and truck and names no trailer: the loadings and their trailer are kept, no review', () => scenario(db, async () => {
    // /code-review xhigh 6/12: the Weekly does not know a loading's trailer; a «Change» that touched nothing must not
    // rewrite the loadings (and send a TOPIKO line with amounts to review) for the trailer
    const rt = await localLoad(db, 'ANODOS', [await place(db)]);
    const v = await vehicle(db);
    const trl = N((await one(db, `INSERT INTO trailers (license_plate) VALUES ('TEST-127-T' || nextval('t127_n')) RETURNING id`)).id);
    await call(db, 'plan_board_local_assign', { rt_id: rt, side: 'ANODOS', driver_id: v.drv, truck_id: v.trk, trailer_id: trl, request_id: crypto.randomUUID() });
    const [l0] = await loadings(db, rt, 'ANODOS');
    await db.query('UPDATE dl_entries SET trip_value = 40 WHERE driver_id = $1 AND deleted_at IS NULL', [v.drv]);
    const a = await assign(db, rt, 'ANODOS', v);
    assert.deepStrictEqual([a.ids.local_move_ids, a.ids.kept, codes(a)], [[], [l0.id], []]);
    assert.deepStrictEqual(N((await one(db, 'SELECT trailer_id FROM local_moves WHERE id = $1', [l0.id])).trailer_id), trl);
    assert.deepStrictEqual(await topiko(db, v.drv), [{ day: DAY, value: 40, review: false }]);
  }));

  await t.test('Cancel: every loading goes; a TOPIKO line with amounts goes to review, said; a second cancel = already', () => scenario(db, async () => {
    const rt = await localLoad(db, 'ANODOS', [await place(db)]);
    const v = await vehicle(db);
    await assign(db, rt, 'ANODOS', v);
    await db.query('UPDATE dl_entries SET trip_value = 40 WHERE driver_id = $1 AND deleted_at IS NULL', [v.drv]);
    const a = await call(db, 'plan_board_local_assign', { rt_id: rt, side: 'ANODOS', cancel: true });
    assert.deepStrictEqual([a.already, a.ids.local_move_ids.length, codes(a)], [false, 1, ['local_payroll_review']]);
    assert.deepStrictEqual(await loadings(db, rt, 'ANODOS'), []);
    assert.deepStrictEqual(await topiko(db, v.drv), [{ day: DAY, value: 40, review: true }]);
    const b = await call(db, 'plan_board_local_assign', { rt_id: rt, side: 'ANODOS', cancel: true });
    assert.deepStrictEqual([b.already, b.ids.local_move_ids], [true, []]);
  }));

  await t.test('refusals: a load that is not local, not on the board, without truck; unknown keys', () => scenario(db, async () => {
    const rt = await localLoad(db, 'ANODOS', [await place(db)], false);
    const v = await vehicle(db);
    const req = (x) => ({ rt_id: rt, side: 'ANODOS', driver_id: v.drv, truck_id: v.trk, request_id: crypto.randomUUID(), ...x });
    assert.match(await refused(db, 'plan_board_local_assign', req({})), /board_not_local/);
    // a cancel too: the per-stop loadings of a long-haul board load are not this act's (/code-review xhigh 6/12)
    assert.match(await refused(db, 'plan_board_local_assign', { rt_id: rt, side: 'ANODOS', cancel: true }), /board_not_local/);
    assert.match(await refused(db, 'plan_board_local_assign', req({ side: 'KATHODOS' })), /board_local_gone/);
    assert.match(await refused(db, 'plan_board_local_assign', req({ truck_id: undefined })), /bad_input/);
    assert.match(await refused(db, 'plan_board_local_assign', req({ request_id: undefined })), /request_missing/);
    assert.match(await refused(db, 'plan_board_local_assign', { rt_id: rt, side: 'ANODOS', cancle: true }), /bad_input/);
    assert.match(await refused(db, 'plan_board_local_assign', { rt_id: rt, side: 'ANODOS', cancel: true, driver_id: v.drv }), /bad_input/);
    assert.match(await refused(db, 'plan_board_local_assign', { rt_id: String(rt), side: 'ANODOS', cancel: true }), /bad_input/);
    assert.match(await refused(db, 'plan_board_local_assign', { rt_id: rt, side: 'NORTH', cancel: true }), /bad_input/);
    // "local" is only false, and alone: "Local" is set on from the board's sheet, and an off with a driver is two acts
    assert.match(await refused(db, 'plan_board_local_assign', { rt_id: rt, side: 'ANODOS', local: true }), /bad_input/);
    assert.match(await refused(db, 'plan_board_local_assign', { rt_id: rt, side: 'ANODOS', local: 'false' }), /bad_input/);
    assert.match(await refused(db, 'plan_board_local_assign', { rt_id: rt, side: 'ANODOS', local: false, cancel: true }), /bad_input/);
    assert.match(await refused(db, 'plan_board_local_assign', { rt_id: rt, side: 'ANODOS', local: false, request_id: crypto.randomUUID() }), /bad_input/);
    assert.match(await refused(db, 'plan_board_local_assign', { rt_id: rt, side: 'KATHODOS', local: false }), /board_local_gone/);
    assert.deepStrictEqual(await loadings(db, rt, 'ANODOS'), []);
  }));

  await t.test('"Local" taken off on the board: the loadings go in the same act, the empty TOPIKO line too, said', () => scenario(db, async () => {
    const rt = await localLoad(db, 'ANODOS', [await place(db), await place(db)]);
    const v = await vehicle(db);
    await assign(db, rt, 'ANODOS', v);
    const k = `load:${rt}:ANODOS`;
    const b = await board(db, rt, 'ANODOS');
    assert.strictEqual(b.local, true);
    const a = await apply(db, { [k]: b }, { [k]: { ...b, local: false } });
    const off = a.warnings.find((w) => w.code === 'board_local_off');
    const name = (await one(db, 'SELECT full_name FROM drivers WHERE id = $1', [v.drv])).full_name;
    assert.deepStrictEqual([off.why, N(off.rt_id), off.side, off.local_move_ids.length, off.drivers], ['off', rt, 'ANODOS', 2, [name]]);
    assert.deepStrictEqual([await loadings(db, rt, 'ANODOS'), await topiko(db, v.drv)], [[], []]);
    assert.strictEqual(N((await one(db, 'SELECT count(*) n FROM plan_board_loads WHERE rt_id = $1 AND NOT local', [rt])).n), 1);
  }));

  await t.test('"Se makrino" from the Weekly ({local: false}): the same helper, the same rows as the board\'s untick; a second = already', () => scenario(db, async () => {
    // owner 6/12: a local load goes back to the long-haul board from either side, through ONE function of the base
    const rt = await localLoad(db, 'KATHODOS', [await place(db)]);
    const v = await vehicle(db);
    await assign(db, rt, 'KATHODOS', v);
    await db.query('UPDATE dl_entries SET advance = 20 WHERE driver_id = $1 AND deleted_at IS NULL', [v.drv]);
    const [lm] = await loadings(db, rt, 'KATHODOS');
    const a = await call(db, 'plan_board_local_assign', { rt_id: rt, side: 'KATHODOS', local: false });
    const name = (await one(db, 'SELECT full_name FROM drivers WHERE id = $1', [v.drv])).full_name;
    assert.deepStrictEqual([a.ok, a.already, a.ids.local, a.ids.local_move_ids, codes(a)],
      [true, false, false, [lm.id], ['board_local_off', 'local_payroll_review']]);
    assert.deepStrictEqual([a.warnings[0].why, a.warnings[0].drivers], ['off', [name]]);
    // the rows: not local any more (back in "to assign"), no live loading, the TOPIKO line with amounts in review
    assert.strictEqual((await board(db, rt, 'KATHODOS')).local, false);
    assert.deepStrictEqual(await loadings(db, rt, 'KATHODOS'), []);
    assert.deepStrictEqual((await topiko(db, v.drv)).map((x) => x.review), [true]);
    const r = await one(db, 'SELECT truck_id, driver_id, status FROM ct_round_trips WHERE id = $1', [rt]);
    assert.deepStrictEqual([r.truck_id, r.driver_id, r.status === 'cancelled'], [null, null, false]);
    // audited as the board's untick is: the same entry, written by the same helper
    const au = await all(db, `SELECT before_data AS before, after_data AS after FROM audit_log WHERE table_name = 'plan_board_loads' AND record_id = $1 ORDER BY id`, [rt + ':KATHODOS']);
    assert.deepStrictEqual(au.at(-1), { before: { local: true }, after: { local: false } });
    const b = await call(db, 'plan_board_local_assign', { rt_id: rt, side: 'KATHODOS', local: false });
    assert.deepStrictEqual([b.already, b.ids.local_move_ids, b.warnings], [true, [], []]);
    // a load without a local driver goes back too, said with no loading cancelled
    const rt2 = await localLoad(db, 'ANODOS', [await place(db)]);
    const c2 = await call(db, 'plan_board_local_assign', { rt_id: rt2, side: 'ANODOS', local: false });
    assert.deepStrictEqual([c2.already, c2.warnings, (await board(db, rt2, 'ANODOS')).local], [false, [], false]);
  }));

  await t.test('"Local" off with amounts on the TOPIKO line: the line goes to accounting\'s review (B-08), said', () => scenario(db, async () => {
    const rt = await localLoad(db, 'ANODOS', [await place(db)]);
    const v = await vehicle(db);
    await assign(db, rt, 'ANODOS', v);
    await db.query('UPDATE dl_entries SET advance = 20 WHERE driver_id = $1 AND deleted_at IS NULL', [v.drv]);
    const k = `load:${rt}:ANODOS`;
    const b = await board(db, rt, 'ANODOS');
    const a = await apply(db, { [k]: b }, { [k]: { ...b, local: false } });
    assert.deepStrictEqual(codes(a).filter((x) => x.startsWith('board_local') || x === 'local_payroll_review'),
      ['board_local_off', 'local_payroll_review']);
    assert.deepStrictEqual((await topiko(db, v.drv)).map((x) => x.review), [true]);
  }));

  await t.test('a stop taken out of a local load, then the load taken apart: those loadings go with them, said', () => scenario(db, async () => {
    const [p1, p2] = [await place(db), await place(db)];
    const rt = await localLoad(db, 'ANODOS', [p1, p2]);
    const v = await vehicle(db);
    await assign(db, rt, 'ANODOS', v);
    const k = `load:${rt}:ANODOS`;
    let b = await board(db, rt, 'ANODOS');
    // one line out (its point goes, 126): its stop goes, its loading with it; the other stays
    const a = await apply(db, { [k]: b }, { [k]: { ...b, lines: [b.lines[0]] } });
    const off = a.warnings.find((w) => w.code === 'board_local_off');
    assert.deepStrictEqual([off?.why, off?.local_move_ids.length], ['stop', 1]);
    assert.strictEqual((await loadings(db, rt, 'ANODOS')).length, 1);
    // the load taken apart: the last loading goes, the TOPIKO line too
    b = await board(db, rt, 'ANODOS');
    const z = await apply(db, { [k]: b }, { [k]: null });
    assert.deepStrictEqual(z.warnings.filter((w) => w.code === 'board_local_off').map((w) => w.why), ['apart']);
    assert.deepStrictEqual([await loadings(db, rt, 'ANODOS'), await topiko(db, v.drv)], [[], []]);
  }));

  await t.test('a vehicle given to a local load from another path: saved and said (board_local_vehicle), B-66 red until "Local" is off', () => scenario(db, async () => {
    const rt = await localLoad(db, 'ANODOS', [await place(db)]);
    assert.deepStrictEqual(await b66(db), { n: 0, ids: [] });
    const v = await vehicle(db);
    const a = await call(db, 'plan_rt_update', { rt_id: rt, set: { trip_type: 'OWNED', truck_id: v.trk, driver_id: v.drv } });
    assert.deepStrictEqual(a.warnings.filter((w) => w.code === 'board_local_vehicle').map((w) => [N(w.rt_id), w.side]), [[rt, 'ANODOS']]);
    assert.strictEqual(N((await one(db, 'SELECT truck_id FROM ct_round_trips WHERE id = $1', [rt])).truck_id), v.trk);
    const r = await b66(db);
    assert.deepStrictEqual([r.n, r.ids.length, r.ids[0].endsWith(':ANODOS')], [1, 1, true]);
    // the dispatcher settles it: "Local" off on the board
    const k = `load:${rt}:ANODOS`;
    const b = await board(db, rt, 'ANODOS');
    await apply(db, { [k]: b }, { [k]: { ...b, local: false } });
    assert.deepStrictEqual(await b66(db), { n: 0, ids: [] });
  }));

  await t.test('the cancel of a single loading from the Weekly\'s menu answers as before (now through the helper)', () => scenario(db, async () => {
    const rt = await localLoad(db, 'ANODOS', [await place(db)]);
    const v = await vehicle(db);
    await assign(db, rt, 'ANODOS', v);
    const [lm] = await loadings(db, rt, 'ANODOS');
    const a = await call(db, 'plan_local_loading', { local_move_id: lm.id, cancel: true });
    assert.deepStrictEqual([a.op, a.already, N(a.ids.local_move_id), a.warnings], ['plan_local_loading', false, lm.id, []]);
    const b = await call(db, 'plan_local_loading', { local_move_id: lm.id, cancel: true });
    assert.strictEqual(b.already, true);
    assert.deepStrictEqual(await topiko(db, v.drv), []);
  }));

  await t.test('the rollback dry run keeps nothing; the rollback brings back the texts of 6/12 and takes B-66 out', async () => {
    const after = await state(db);
    const msg = await errorOf(db, read(`${P}_rollback_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 127 ROLLBACK finished - EVERYTHING UNDONE/, msg);
    assert.deepStrictEqual(await state(db), after);
    assert.strictEqual(await errorOf(db, read(`${P}_rollback.sql`)), null);
    assert.deepStrictEqual(await state(db), before);
    assert.match(await errorOf(db, read(`${P}_rollback.sql`)) ?? '', /127 has not run/);
  });
});
