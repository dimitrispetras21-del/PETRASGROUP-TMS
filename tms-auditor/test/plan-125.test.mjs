// 125 (the national load board, wave 3: what comes from outside; owner 5/12/2026 E6 / E7 / E8) on the production-shaped
// PGlite copy as production holds it on 6/12 after 124: prod-shaped-093.mjs + the migrations since that wrote plan_*
// (095 ... 115) + 121 + 123 + 124. The texts 125 guards on are asserted equal to the live md5s (SELECT 6/12) by the dry
// run itself. Every behaviour case runs inside a transaction that is always rolled back and reads ROWS -
// shipment_pieces, piece_legs, plan_notices - never only an answer.
// Run: cd tms-auditor && npm install && node --test test/plan-125.test.mjs
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { TRG } from './prod-shaped-072.mjs';
import { prodShaped093 } from './prod-shaped-093.mjs';
import { migrationFile } from '../lib/db.mjs';
import { facts, FUNCS, HELPER } from '../../worker/migrations/drafts/tools/build-125.mjs';

const read = (f) => fs.readFileSync(migrationFile(f), 'utf8');
const one = async (db, sql, p) => (await db.query(sql, p)).rows[0];
const all = async (db, sql, p) => (await db.query(sql, p)).rows;
async function errorOf(db, sql, p) { try { if (p) await db.query(sql, p); else await db.exec(sql); return null; } catch (e) { return String(e.message); } }
const P = '125_plan_board_from_outside';
const N = (x) => (x === null || x === undefined ? x : Number(x));
const SINCE_093 = ['095_plan_small_relaxed.sql', '096_plan_handover_accept_busy.sql', '097_plan_vs_state_hub_only.sql',
  '098_plan_transfer_point.sql', '099_plan_transfer.sql', '102_plan_drafts.sql', '109_plan_board_intl_trips.sql',
  '110_plan_rt_expect_change.sql', '112_plan_board_local_truck.sql', '114_plan_split_at_loading.sql', '115_rt_partner_plates.sql',
  '121_plan_load_board.sql', '123_plan_board_apply.sql', '124_plan_board_join.sql'];
// The days follow the clock (as plan-124): a stop of a past Athens day counts as executed. HUB (the VS cross-dock day) =
// the Wednesday after next Monday, and never before the copy's day L (plan_cutover_day: the bridge writes nothing for a
// VS of an earlier hub day); an export is loaded in Greece the day before, an import delivered the day after.
const plus = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Athens' }).format(new Date());
const DAY = plus(TODAY, 8 - (new Date(TODAY + 'T00:00:00Z').getUTCDay() || 7));
const FROM = plus(DAY, -7);
let HUB = plus(DAY, 2);

// test rows only: TEST 125 ... names, T125- references
const HELPERS = `
CREATE SEQUENCE t125_n;
-- an international VS order with ONE Greek point of p_pal pallets (an export loads there the day before the hub, an
-- import is delivered there the day after); the bridge (074) makes its v5 point. Returns the shipment of the point.
CREATE FUNCTION t125_vs(p_dir text, p_hub date, p_pal numeric) RETURNS bigint LANGUAGE plpgsql AS $t$
declare o bigint; hub bigint; lx bigint; lg bigint; r text := nextval('t125_n')::text; s bigint;
begin
  select id into hub from locations where is_hub;
  insert into locations (legacy_id, name) values ('r125X' || r, 'TEST 125 abroad ' || r) returning id into lx;
  insert into locations (legacy_id, name) values ('r125G' || r, 'TEST 125 GR ' || r) returning id into lg;
  insert into orders (legacy_id, order_type, direction, status, veroia_switch, loading_datetime, delivery_datetime,
                      cross_dock_date, reference, client_id)
  values ('r125O' || r, 'International', p_dir, 'Pending', true, p_hub - 2, p_hub + 2, p_hub, 'T125-' || r,
          (select min(id) from clients)) returning id into o;
  insert into order_stops (legacy_id, stop_type, stop_number, datetime, order_id, location_id, pallets)
  values ('r125A' || r, case when p_dir = 'Import' then 'Loading' else 'Unloading' end, 1,
          case when p_dir = 'Import' then p_hub - 2 else p_hub + 2 end, o, lx, p_pal);
  insert into order_stops (legacy_id, stop_type, stop_number, datetime, order_id, location_id, pallets)
  values ('r125H' || r, 'Cross-dock', 1, p_hub, o, hub, p_pal);
  insert into order_stops (legacy_id, stop_type, stop_number, datetime, order_id, location_id, pallets)
  values ('r125S' || r, case when p_dir = 'Import' then 'Unloading' else 'Loading' end, 1,
          case when p_dir = 'Import' then p_hub + 1 else p_hub - 1 end, o, lg, p_pal);
  select sh.id into s from shipments sh join order_stops st on st.id = sh.order_stop_id
   where st.legacy_id = 'r125S' || r and sh.deleted_at is null;
  -- on the board, as the dispatcher sends an order there (121): a load takes only a line of a sent order
  perform plan_board_send(jsonb_build_object('order_id', o, 'sent', true, 'expect', false), 'test:125', 'dispatcher');
  perform set_config('plan.writer', '', true);
  set constraints all deferred;
  return s;
end $t$;
-- the Greek stop of a point (the one the international dispatcher changes)
CREATE FUNCTION t125_stop(p_sh bigint) RETURNS bigint LANGUAGE sql AS
  $t$ select order_stop_id from shipments where id = p_sh $t$;`;

const state = (db) => one(db, `SELECT
  to_regprocedure('${HELPER}') IS NOT NULL AS helper,
  EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'plan_notices' AND column_name = 'data') AS col,
  ${FUNCS.map((f) => `(SELECT md5(prosrc) FROM pg_proc WHERE oid = '${f.sig}'::regprocedure) AS ${f.col}`).join(', ')},
  (${TRG}) AS trg`);
async function scenario(db, steps) {
  await db.exec('BEGIN');
  try { return await steps(); } finally { await db.exec('ROLLBACK'); }
}
const again = (db) => db.exec(`SELECT set_config('plan.writer', '', true); SET CONSTRAINTS ALL DEFERRED;`);
async function apply(db, expect, set) {
  const a = (await one(db, `SELECT plan_board_apply($1::jsonb, 'test:125', 'dispatcher') AS a`,
    [JSON.stringify({ request_id: crypto.randomUUID(), expect, set })])).a;
  await again(db);
  return a;
}
// a new board load of one line on the point's side and day
async function load(db, side, ship, n, day) {
  const key = `load:new1:${side}`;
  const a = await apply(db, { [key]: null }, { [key]: { day, lines: [{ shipment_id: N(ship), pallets: n, hour: '08:00' }], local: false } });
  return N(a.ids.new[key]);
}
const vs = (db, dir, pal) => one(db, `SELECT t125_vs($1, $2::date, $3) AS s`, [dir, HUB, pal]).then((x) => N(x.s));
// the international dispatcher changes the pallets of the Greek stop (the bridge recuts the point)
async function setPallets(db, ship, n) {
  await db.query('UPDATE order_stops SET pallets = $2 WHERE id = t125_stop($1)', [ship, n]);
  await again(db);
}
const loads = (db) => one(db, `SELECT plan_loads_read($1::date, 'dispatcher') AS r`, [FROM]).then((x) => x.r);
const pointOf = (r, ship) => r.points.find((p) => N(p.shipment_id) === N(ship));
// the live pieces of a point by where they are: struck (not there), on a truck (a live leg), waiting
const pieces = async (db, ship) => {
  const r = await one(db, `SELECT
      coalesce(sum(sp.pallets) FILTER (WHERE sp.not_there_at IS NOT NULL), 0) AS struck,
      coalesce(sum(sp.pallets) FILTER (WHERE sp.not_there_at IS NULL AND EXISTS (SELECT 1 FROM piece_legs l WHERE l.piece_id = sp.id AND l.deleted_at IS NULL)), 0) AS truck,
      coalesce(sum(sp.pallets) FILTER (WHERE sp.not_there_at IS NULL AND NOT EXISTS (SELECT 1 FROM piece_legs l WHERE l.piece_id = sp.id AND l.deleted_at IS NULL)), 0) AS waiting
    FROM shipment_pieces sp WHERE sp.shipment_id = $1 AND sp.deleted_at IS NULL AND sp.split_at IS NULL`, [ship]);
  return { struck: N(r.struck), truck: N(r.truck), waiting: N(r.waiting) };
};
const notices = (db, desk, kind, order) => all(db, `SELECT id, message, order_id, data FROM plan_notices
  WHERE to_desk = $1 AND kind = $2 AND ($3::bigint IS NULL OR order_id = $3) ORDER BY id`, [desk, kind, order ?? null]);
const orderOf = (db, ship) => one(db, 'SELECT st.order_id FROM shipments sh JOIN order_stops st ON st.id = sh.order_stop_id WHERE sh.id = $1', [ship]).then((x) => N(x.order_id));
const legsOn = async (db, rt) => N((await one(db, 'SELECT count(*) n FROM piece_legs WHERE rt_id = $1 AND deleted_at IS NULL', [rt])).n);

test('125 on the production-shaped copy (6/12): dry run, GO, E6, E7, E8, the board read, rollback', async (t) => {
  const db = await prodShaped093();
  for (const f of SINCE_093) await db.exec(read(f));
  await db.exec(HELPERS);
  await db.exec(`UPDATE monitoring.checks SET red_value = (${TRG}), baseline = NULL WHERE id = 'B-54'`);
  const { consts: c } = facts(read(`${P}.sql`));
  const live = await state(db);
  const L = (await one(db, 'SELECT plan_cutover_day()::text AS l')).l;
  if (HUB < L) HUB = plus(L, 4);

  await t.test('the copy holds the texts 125 patches (production 6/12)', () => {
    for (const f of FUNCS) assert.strictEqual(live[f.col], c[f.live], f.sig);
    assert.deepStrictEqual([live.helper, live.col], [false, false]);
  });

  await t.test('the dry run runs to its end (every guard passed) and keeps nothing', async () => {
    const msg = await errorOf(db, read(`${P}_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 125 finished - EVERYTHING UNDONE/, msg);
    assert.ok(msg.includes(`column yes, helper yes, recut 125, retire 125, apply 125, read 125, triggers ${live.trg}`), msg);
    assert.deepStrictEqual(await state(db), live);
  });

  await t.test('125 runs; verify is all true; a second run refuses', async () => {
    assert.strictEqual(await errorOf(db, read(`${P}.sql`)), null);
    const s = await state(db);
    assert.deepStrictEqual([s.helper, s.col, s.trg, ...FUNCS.map((f) => s[f.col])], [true, true, live.trg, ...FUNCS.map((f) => c[f.neu])]);
    const v = await one(db, read(`${P}_verify.sql`));
    assert.ok(Object.values(v).every((x) => x === true), JSON.stringify(v));
    assert.match(await errorOf(db, read(`${P}.sql`)) ?? '', /125 has run, nothing to do/);
  });

  await t.test('E7: "these do not exist" on a VS export tells the international desk, in place and counts; back to none says so', () => scenario(db, async () => {
    const s = await vs(db, 'Export', 10), o = await orderOf(db, s);
    const k = `gone:${s}`;
    const a1 = await apply(db, { [k]: null }, { [k]: 2 });
    let ns = await notices(db, 'intl', 'board_not_there', o);
    assert.strictEqual(ns.length, 1);
    assert.deepStrictEqual(a1.notice_ids.map(N), [N(ns[0].id)]);
    // apart from the act's other notices, so the board says "told" only for these
    assert.deepStrictEqual(a1.ids.told_intl.map((x) => [N(x.id), x.gone]), [[N(ns[0].id), true]]);
    assert.deepStrictEqual({ ...ns[0].data, shipment_id: N(ns[0].data.shipment_id) },
      { shipment_id: s, pallets: 10, not_there: 2, was: 0 });
    assert.match(ns[0].message, /TEST 125 GR/);
    assert.ok(ns[0].message.includes(' 8 ') && ns[0].message.includes(' 10 ') && ns[0].message.includes(' 2 '), ns[0].message);
    assert.ok(!/T125-|#/.test(ns[0].message), 'no code in the words');
    // the order itself does not change: the international dispatcher corrects it
    assert.strictEqual(N((await one(db, 'SELECT pallets FROM order_stops WHERE id = t125_stop($1)', [s])).pallets), 10);
    // back to none: the notice that cancels, said apart (gone false) so the board words it as "found"
    const a2 = await apply(db, { [k]: 2 }, { [k]: null });
    ns = await notices(db, 'intl', 'board_not_there', o);
    assert.strictEqual(ns.length, 2);
    assert.deepStrictEqual([N(ns[1].data.not_there), N(ns[1].data.was)], [0, 2]);
    assert.deepStrictEqual(a2.ids.told_intl.map((x) => [N(x.id), x.gone]), [[N(ns[1].id), false]]);
    assert.ok(ns[1].message.includes(' 10 '), ns[1].message);
  }));

  await t.test('E7: a national order\'s "these do not exist" tells nobody (the national dispatcher owns it)', () => scenario(db, async () => {
    const n = N((await one(db, `INSERT INTO national_orders (legacy_id, client_id, reference, price, pallets, direction)
      VALUES ('r125N' || nextval('t125_n'), (SELECT min(id) FROM clients), 'T125-N', 100, 6, 'South' || chr(8594) || 'North') RETURNING id`)).id);
    const s = N((await one(db, `INSERT INTO shipments (nat_order_id, origin_location_id, dest_location_id, pallets, load_from, load_to,
        deliver_from, deliver_to, created_by)
      VALUES ($1, (SELECT min(id) FROM locations WHERE NOT is_hub), (SELECT max(id) FROM locations WHERE NOT is_hub), 6,
        $2::date + time '08:00', $2::date + time '09:00', $2::date + time '18:00', $2::date + time '19:00', 'test:125') RETURNING id`, [n, DAY])).id);
    await db.query(`INSERT INTO shipment_pieces (shipment_id, pallets, created_by) VALUES ($1, 6, 'test:125')`, [s]);
    await db.query(`SELECT plan_board_send(jsonb_build_object('nat_order_id', $1::bigint, 'sent', true, 'expect', false), 'test:125', 'dispatcher')`, [n]);
    await again(db);
    const before = (await notices(db, 'intl', 'board_not_there')).length;
    const a = await apply(db, { [`gone:${s}`]: null }, { [`gone:${s}`]: 1 });
    assert.deepStrictEqual([a.notice_ids, a.ids.told_intl], [[], []]);
    assert.strictEqual((await notices(db, 'intl', 'board_not_there')).length, before);
  }));

  // three reductions from the same start (coordinator 6/12): 10 = 2 struck + 5 on a board load + 3 waiting
  async function start(db) {
    const s = await vs(db, 'Export', 10), o = await orderOf(db, s);
    await apply(db, { [`gone:${s}`]: null }, { [`gone:${s}`]: 2 });
    const rt = await load(db, 'ANODOS', s, 5, plus(HUB, -1));
    assert.deepStrictEqual(await pieces(db, s), { struck: 2, truck: 5, waiting: 3 });
    const n0 = (await notices(db, 'natl', 'vs_pallets_changed', o)).length;
    const a0 = N((await one(db, `SELECT count(*) n FROM audit_log WHERE table_name = 'shipment_pieces'`)).n);
    return { s, o, rt, n0, a0 };
  }
  const audits = async (db, a0) => N((await one(db, `SELECT count(*) n FROM audit_log WHERE table_name = 'shipment_pieces'`)).n) - a0;

  await t.test('E6 reduce 1: only what does not exist is cut (the correction after E7): no load changes, no notice, an audit row', () => scenario(db, async () => {
    const { s, o, rt, n0, a0 } = await start(db);
    await setPallets(db, s, 8);
    assert.deepStrictEqual(await pieces(db, s), { struck: 0, truck: 5, waiting: 3 });
    assert.strictEqual((await notices(db, 'natl', 'vs_pallets_changed', o)).length, n0);
    assert.ok(await audits(db, a0) >= 1);
    assert.strictEqual(await legsOn(db, rt), 1);
    assert.deepStrictEqual(pointOf(await loads(db), s).notes || [], []);
  }));

  await t.test('E6 reduce 2: what does not exist, then what waits: no load changes, no notice, audit rows', () => scenario(db, async () => {
    const { s, o, rt, n0, a0 } = await start(db);
    await setPallets(db, s, 6);
    assert.deepStrictEqual(await pieces(db, s), { struck: 0, truck: 5, waiting: 1 });
    assert.strictEqual((await notices(db, 'natl', 'vs_pallets_changed', o)).length, n0);
    assert.ok(await audits(db, a0) >= 2);
    assert.strictEqual(await legsOn(db, rt), 1);
  }));

  await t.test('E6 reduce 3: it reaches the truck - the notice says which trip and by how much, and the board line carries it', () => scenario(db, async () => {
    const { s, o, rt, n0 } = await start(db);
    // 10 -> 4: the 2 struck, the 3 waiting, then 1 off the load
    await setPallets(db, s, 4);
    assert.deepStrictEqual(await pieces(db, s), { struck: 0, truck: 4, waiting: 0 });
    const ns = await notices(db, 'natl', 'vs_pallets_changed', o);
    assert.strictEqual(ns.length, n0 + 1);
    const d = ns.at(-1).data;
    assert.deepStrictEqual([N(d.from), N(d.to), N(d.on_loads), d.rt_ids.map(N), N(d.shipment_id)], [10, 4, 1, [rt], s]);
    assert.deepStrictEqual(d.trucks.map((x) => [N(x.rt_id), N(x.from), N(x.to), x.day]), [[rt, 5, 4, plus(HUB, -1)]]);
    // a board load without a truck yet: no plate, the board says «φορτίο» and the day
    assert.deepStrictEqual([d.trucks[0].plate ?? null, d.trucks[0].partner ?? null], [null, null]);
    // once the Weekly gave it a truck, the next cut names its plate
    const tr = await one(db, 'SELECT id, license_plate FROM trucks WHERE license_plate IS NOT NULL ORDER BY id LIMIT 1');
    await db.query('UPDATE ct_round_trips SET truck_id = $2 WHERE id = $1', [rt, tr.id]);
    await again(db);
    await setPallets(db, s, 3);
    const d2 = (await notices(db, 'natl', 'vs_pallets_changed', o)).at(-1).data;
    assert.deepStrictEqual(d2.trucks.map((x) => [N(x.rt_id), N(x.from), N(x.to), x.plate]), [[rt, 4, 3, tr.license_plate]]);
    assert.strictEqual(await legsOn(db, rt), 1);
    const p = pointOf(await loads(db), s);
    assert.deepStrictEqual(p.notes.map((x) => [x.kind, N(x.data.to)]), [['vs_pallets_changed', 4], ['vs_pallets_changed', 3]]);
    await db.query(`UPDATE plan_notices SET read_at = now(), read_by = 'test:125' WHERE id = $1`, [ns.at(-1).id]);
    assert.deepStrictEqual(pointOf(await loads(db), s).notes.map((x) => N(x.data.to)), [3]);
  }));

  await t.test('E6 increase: with a piece that waits it goes there; without one, onto the truck (as before), and the notice says which', () => scenario(db, async () => {
    const s = await vs(db, 'Export', 10), o = await orderOf(db, s);
    await load(db, 'ANODOS', s, 6, plus(HUB, -1));
    assert.deepStrictEqual(await pieces(db, s), { struck: 0, truck: 6, waiting: 4 });
    await setPallets(db, s, 13);
    assert.deepStrictEqual(await pieces(db, s), { struck: 0, truck: 6, waiting: 7 });
    let d = (await notices(db, 'natl', 'vs_pallets_changed', o)).at(-1).data;
    assert.deepStrictEqual([N(d.from), N(d.to), N(d.on_loads), N(d.struck), d.rt_ids, d.trucks], [10, 13, 0, 0, [], []]);
    // one piece, all of it on a truck (the single-piece path): the truck takes the two more, on_loads -2
    const s2 = await vs(db, 'Export', 10), o2 = await orderOf(db, s2);
    const rt2 = await load(db, 'ANODOS', s2, 10, plus(HUB, -1));
    await setPallets(db, s2, 12);
    assert.deepStrictEqual(await pieces(db, s2), { struck: 0, truck: 12, waiting: 0 });
    d = (await notices(db, 'natl', 'vs_pallets_changed', o2)).at(-1).data;
    assert.deepStrictEqual([N(d.on_loads), N(d.struck), d.rt_ids.map(N)], [-2, 0, [rt2]]);
    assert.deepStrictEqual(d.trucks.map((x) => [N(x.rt_id), N(x.from), N(x.to)]), [[rt2, 10, 12]]);
    // struck + a truck, nothing waits: the truck grows, what "does not exist" does not
    const s3 = await vs(db, 'Export', 10), o3 = await orderOf(db, s3);
    await apply(db, { [`gone:${s3}`]: null }, { [`gone:${s3}`]: 4 });
    const rt3 = await load(db, 'ANODOS', s3, 6, plus(HUB, -1));
    await setPallets(db, s3, 12);
    assert.deepStrictEqual(await pieces(db, s3), { struck: 4, truck: 8, waiting: 0 });
    d = (await notices(db, 'natl', 'vs_pallets_changed', o3)).at(-1).data;
    assert.deepStrictEqual([N(d.on_loads), d.rt_ids.map(N)], [-2, [rt3]]);
  }));

  await t.test('E6: a count marked "do not exist" never grows - the new pallets wait in a piece of their own', () => scenario(db, async () => {
    // all of one piece struck (the single-piece path)
    const s = await vs(db, 'Export', 10), o = await orderOf(db, s);
    await apply(db, { [`gone:${s}`]: null }, { [`gone:${s}`]: 10 });
    assert.deepStrictEqual(await pieces(db, s), { struck: 10, truck: 0, waiting: 0 });
    await setPallets(db, s, 12);
    assert.deepStrictEqual(await pieces(db, s), { struck: 10, truck: 0, waiting: 2 });
    const d = (await notices(db, 'natl', 'vs_pallets_changed', o)).at(-1).data;
    assert.deepStrictEqual([N(d.from), N(d.to), N(d.on_loads), N(d.struck)], [10, 12, 0, 0]);
    // the board reads it: 2 wait, 10 struck
    const p = pointOf(await loads(db), s);
    assert.deepStrictEqual([N(p.n), N(p.not_there)], [12, 10]);
    // every piece struck, in two acts (the many-piece path)
    const s2 = await vs(db, 'Import', 10);
    await apply(db, { [`gone:${s2}`]: null }, { [`gone:${s2}`]: 4 });
    await apply(db, { [`gone:${s2}`]: 4 }, { [`gone:${s2}`]: 10 });
    assert.deepStrictEqual(await pieces(db, s2), { struck: 10, truck: 0, waiting: 0 });
    await setPallets(db, s2, 13);
    assert.deepStrictEqual(await pieces(db, s2), { struck: 10, truck: 0, waiting: 3 });
  }));

  await t.test('E8: a deleted VS order leaves its board load; the notice names the order and the load, the board shows it apart', () => scenario(db, async () => {
    const s = await vs(db, 'Export', 10), o = await orderOf(db, s);
    const rt = await load(db, 'ANODOS', s, 6, plus(HUB, -1));
    // delete_order_cascade's statements in its order (stops, then the order)
    await db.query('UPDATE order_stops SET deleted_at = now() WHERE order_id = $1 AND deleted_at IS NULL', [o]);
    await db.query('UPDATE orders SET deleted_at = now() WHERE id = $1', [o]);
    await again(db);
    assert.strictEqual(await legsOn(db, rt), 0);
    const ns = await notices(db, 'natl', 'vs_withdrawn', o);
    assert.strictEqual(ns.length, 1);
    const d = ns[0].data;
    assert.deepStrictEqual([N(d.shipment_id), d.side, N(d.pallets), d.loads.map((x) => [N(x.rt_id), N(x.pallets)])],
      [s, 'ANODOS', 10, [[rt, 6]]]);
    assert.match(d.place, /TEST 125 GR/);
    assert.ok(d.client && d.day, JSON.stringify(d));
    assert.strictEqual(d.why, 'deleted');
    const r = await loads(db);
    assert.strictEqual(pointOf(r, s), undefined, 'the point has left the board');
    // the emptied load keeps its board row (the read shows no empty load), so the notice is the board's to show
    assert.strictEqual(N((await one(db, 'SELECT count(*) n FROM plan_board_loads WHERE rt_id = $1', [rt])).n), 1);
    assert.strictEqual(r.loads.filter((l) => N(l.rt_id) === rt).length, 0);
    assert.strictEqual(r.notices.filter((x) => N(x.id) === N(ns[0].id)).length, 1);
    // a point never on a load: its withdrawal notice is not the board's
    const s2 = await vs(db, 'Export', 3), o2 = await orderOf(db, s2);
    await db.query('UPDATE order_stops SET deleted_at = now() WHERE order_id = $1 AND deleted_at IS NULL', [o2]);
    await db.query('UPDATE orders SET deleted_at = now() WHERE id = $1', [o2]);
    await again(db);
    const n2 = await notices(db, 'natl', 'vs_withdrawn', o2);
    assert.deepStrictEqual(n2.map((x) => x.data.loads), [[]]);
    assert.strictEqual((await loads(db)).notices.filter((x) => N(x.id) === N(n2[0].id)).length, 0);
  }));

  await t.test('E8: a point that leaves the national side without a deletion (0 pallets) leaves its load too; its notice says "left"', () => scenario(db, async () => {
    const s = await vs(db, 'Import', 8), o = await orderOf(db, s);
    const rt = await load(db, 'KATHODOS', s, 5, plus(HUB, 1));
    await setPallets(db, s, 0);
    assert.strictEqual(await legsOn(db, rt), 0);
    const ns = await notices(db, 'natl', 'vs_withdrawn', o);
    assert.strictEqual(ns.length, 1);
    assert.deepStrictEqual([ns[0].data.why, ns[0].data.side, ns[0].data.loads.map((x) => [N(x.rt_id), N(x.pallets)])], ['left', 'KATHODOS', [[rt, 5]]]);
    assert.strictEqual((await loads(db)).notices.filter((x) => N(x.id) === N(ns[0].id)).length, 1);
  }));

  await t.test('a notice from before 125 (no data) still reaches its point by the order', () => scenario(db, async () => {
    const s = await vs(db, 'Import', 4), o = await orderOf(db, s);
    const id = N((await one(db, `INSERT INTO plan_notices (to_desk, kind, message, order_id, created_by)
      VALUES ('natl', 'vs_day_moved', 'old', $1, 'test:125') RETURNING id`, [o])).id);
    const p = pointOf(await loads(db), s);
    assert.ok(p.notes.some((x) => N(x.id) === id && x.data === null), JSON.stringify(p.notes));
    await db.exec('SAVEPOINT c');
    assert.ok(await errorOf(db, `INSERT INTO plan_notices (to_desk, kind, message, data, created_by) VALUES ('natl', 'x', 'x', '[1]', 't')`),
      'data is an object or nothing');
    await db.exec('ROLLBACK TO SAVEPOINT c');
  }));

  await t.test('the rollback dry run keeps nothing; the rollback brings back the texts of 6/12', async () => {
    const after = await state(db);
    const msg = await errorOf(db, read(`${P}_rollback_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 125 ROLLBACK finished - EVERYTHING UNDONE/, msg);
    assert.deepStrictEqual(await state(db), after);
    assert.strictEqual(await errorOf(db, read(`${P}_rollback.sql`)), null);
    assert.deepStrictEqual(await state(db), live);
    assert.match(await errorOf(db, read(`${P}_rollback.sql`)) ?? '', /125 has not run/);
  });
});
