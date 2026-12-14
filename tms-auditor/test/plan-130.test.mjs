// 130 (a "do not exist" mark survives a move of the Veroia day; ValueDriven 14/12/2026, ops T232) on the production-shaped
// PGlite copy as production holds it on 14/12: prod-shaped-093.mjs + the migrations since that wrote plan_* + 121, 123-128.
// The text 130 guards on is asserted equal to the live md5 (SELECT 14/12). Every behaviour case runs inside a transaction
// that is always rolled back, reads ROWS (shipment_pieces, plan_notices) and ends with SET CONSTRAINTS ALL IMMEDIATE, so
// the deferred checks (the pieces of a point sum to its pallets) run as they would at COMMIT.
// Run: cd tms-auditor && npm install && node --test test/plan-130.test.mjs
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { TRG } from './prod-shaped-072.mjs';
import { prodShaped093 } from './prod-shaped-093.mjs';
import { migrationFile } from '../lib/db.mjs';
import { facts, FUNCS } from '../../worker/migrations/drafts/tools/build-130.mjs';

const read = (f) => fs.readFileSync(migrationFile(f), 'utf8');
const one = async (db, sql, p) => (await db.query(sql, p)).rows[0];
const all = async (db, sql, p) => (await db.query(sql, p)).rows;
async function errorOf(db, sql) { try { await db.exec(sql); return null; } catch (e) { return String(e.message); } }
const P = '130_plan_bridge_keep_mark';
const N = (x) => (x === null || x === undefined ? x : Number(x));
const SINCE_093 = ['095_plan_small_relaxed.sql', '096_plan_handover_accept_busy.sql', '097_plan_vs_state_hub_only.sql',
  '098_plan_transfer_point.sql', '099_plan_transfer.sql', '102_plan_drafts.sql', '109_plan_board_intl_trips.sql',
  '110_plan_rt_expect_change.sql', '112_plan_board_local_truck.sql', '114_plan_split_at_loading.sql', '115_rt_partner_plates.sql',
  '121_plan_load_board.sql', '123_plan_board_apply.sql', '124_plan_board_join.sql', '125_plan_board_from_outside.sql',
  '126_plan_board_free_lines.sql'];
// the days follow the clock (as plan-125): HUB = the Wednesday after next Monday, never before the copy's day L
const plus = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Athens' }).format(new Date());
const DAY = plus(TODAY, 8 - (new Date(TODAY + 'T00:00:00Z').getUTCDay() || 7));
let HUB = plus(DAY, 2);

// test rows only: TEST 130 ... names, T130- references. An international VS export with ONE Greek loading point of p_pal
// pallets (loaded the day before the hub); the bridge (074) makes its v5 point, sent to the board (121) as plan-125 does.
const HELPERS = `
CREATE SEQUENCE t130_n;
CREATE FUNCTION t130_vs(p_hub date, p_pal numeric) RETURNS bigint LANGUAGE plpgsql AS $t$
declare o bigint; hub bigint; lx bigint; lg bigint; r text := nextval('t130_n')::text; s bigint;
begin
  select id into hub from locations where is_hub;
  insert into locations (legacy_id, name) values ('r130X' || r, 'TEST 130 abroad ' || r) returning id into lx;
  insert into locations (legacy_id, name) values ('r130G' || r, 'TEST 130 GR ' || r) returning id into lg;
  insert into orders (legacy_id, order_type, direction, status, veroia_switch, loading_datetime, delivery_datetime,
                      cross_dock_date, reference, client_id)
  values ('r130O' || r, 'International', 'Export', 'Pending', true, p_hub - 2, p_hub + 2, p_hub, 'T130-' || r,
          (select min(id) from clients)) returning id into o;
  insert into order_stops (legacy_id, stop_type, stop_number, datetime, order_id, location_id, pallets)
  values ('r130A' || r, 'Unloading', 1, p_hub + 2, o, lx, p_pal);
  insert into order_stops (legacy_id, stop_type, stop_number, datetime, order_id, location_id, pallets)
  values ('r130H' || r, 'Cross-dock', 1, p_hub, o, hub, p_pal);
  insert into order_stops (legacy_id, stop_type, stop_number, datetime, order_id, location_id, pallets)
  values ('r130S' || r, 'Loading', 1, p_hub - 1, o, lg, p_pal);
  select sh.id into s from shipments sh join order_stops st on st.id = sh.order_stop_id
   where st.legacy_id = 'r130S' || r and sh.deleted_at is null;
  perform plan_board_send(jsonb_build_object('order_id', o, 'sent', true, 'expect', false), 'test:130', 'dispatcher');
  perform set_config('plan.writer', '', true);
  set constraints all deferred;
  return s;
end $t$;
CREATE FUNCTION t130_stop(p_sh bigint) RETURNS bigint LANGUAGE sql AS
  $t$ select order_stop_id from shipments where id = p_sh $t$;`;

const state = (db) => one(db, `SELECT
  ${FUNCS.map((f) => `(SELECT md5(prosrc) FROM pg_proc WHERE oid = '${f.sig}'::regprocedure) AS ${f.col}`).join(', ')},
  (SELECT proacl::text || prosecdef::text || provolatile::text FROM pg_proc WHERE oid = '${FUNCS[0].sig}'::regprocedure) AS rights,
  (${TRG}) AS trg`);
// a case: always rolled back; the deferred checks run before the rollback, as at COMMIT
async function scenario(db, steps) {
  await db.exec('BEGIN');
  try { const r = await steps(); await db.exec('SET CONSTRAINTS ALL IMMEDIATE'); return r; } finally { await db.exec('ROLLBACK'); }
}
const again = (db) => db.exec(`SELECT set_config('plan.writer', '', true); SET CONSTRAINTS ALL DEFERRED;`);
async function apply(db, expect, set) {
  const a = (await one(db, `SELECT plan_board_apply($1::jsonb, 'test:130', 'dispatcher') AS a`,
    [JSON.stringify({ request_id: crypto.randomUUID(), expect, set })])).a;
  await again(db);
  return a;
}
const vs = (db, pal) => one(db, `SELECT t130_vs($1::date, $2) AS s`, [HUB, pal]).then((x) => N(x.s));
const mark = (db, s, from, n) => apply(db, { [`gone:${s}`]: from }, { [`gone:${s}`]: n });
// the international dispatcher moves the Greek stop's day (and its pallets, when given) in one save
async function moveDay(db, s, pallets) {
  await db.query(`UPDATE order_stops SET datetime = datetime + interval '1 day', pallets = coalesce($2, pallets)
                   WHERE id = t130_stop($1)`, [s, pallets ?? null]);
  await again(db);
}
const orderOf = (db, s) => one(db, 'SELECT order_id FROM shipments WHERE id = $1', [s]).then((x) => N(x.order_id));
// the live leaves of a point (v_piece_state, what the board and the sum check read), each with its mark
const leaves = (db, s) => all(db, `SELECT ps.piece_id::int AS id, ps.pallets::int AS pallets, sp.not_there_at IS NOT NULL AS marked,
    sp.not_there_at::text AS at FROM v_piece_state ps JOIN shipment_pieces sp ON sp.id = ps.piece_id
   WHERE ps.shipment_id = $1 ORDER BY ps.piece_id`, [s]);
const split = (rows) => ({ struck: rows.filter((r) => r.marked).reduce((a, r) => a + r.pallets, 0),
  waiting: rows.filter((r) => !r.marked).reduce((a, r) => a + r.pallets, 0), n: rows.length });
const notices = async (db, kind, o) => N((await one(db, `SELECT count(*) n FROM plan_notices WHERE to_desk = 'natl' AND kind = $1
  AND order_id = $2`, [kind, o])).n);
const rootOf = (db, s) => one(db, 'SELECT id FROM shipment_pieces WHERE shipment_id = $1 AND parent_piece_id IS NULL AND deleted_at IS NULL', [s]).then((x) => N(x.id));

test('130 on the production-shaped copy (14/12): dry run, the bug, GO, a mark survives a day move, rollback', async (t) => {
  const db = await prodShaped093();
  for (const f of SINCE_093) await db.exec(read(f));
  // production (SELECT 14/12) has 127 and 128; 127 refuses while its check B-66 is in the copy's seeded catalog (plan-127's way)
  await db.exec(`DELETE FROM monitoring.checks WHERE id = 'B-66'`);
  await db.exec(read('127_plan_board_local.sql'));
  await db.exec(read('128_plan_board_hub_sent.sql'));
  await db.exec(HELPERS);
  await db.exec(`UPDATE monitoring.checks SET red_value = (${TRG}), baseline = NULL WHERE id = 'B-54'`);
  const { consts: c } = facts(read(`${P}.sql`));
  const before = await state(db);
  const L = (await one(db, 'SELECT plan_cutover_day()::text AS l')).l;
  if (HUB < L) HUB = plus(L, 4);

  await t.test('the copy holds the text 130 patches (production 14/12) and the dry run keeps nothing', async () => {
    assert.strictEqual(before.unplan_ok, c.m_unplan_live);
    assert.strictEqual(c.m_unplan_live, 'b4450bcd533afcb24348e8f46e914276');
    const msg = await errorOf(db, read(`${P}_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 130 finished - EVERYTHING UNDONE/, msg);
    assert.ok(msg.includes(`130 ran: unplan 130, triggers ${before.trg}`), msg);
    assert.deepStrictEqual(await state(db), before);
  });

  await t.test('before 130 (the bug, 8/12): 5 of 31 marked, the day moves, 31 come back unmarked and the notice says so', () => scenario(db, async () => {
    const s = await vs(db, 31), o = await orderOf(db, s);
    await mark(db, s, null, 5);
    assert.deepStrictEqual(split(await leaves(db, s)), { struck: 5, waiting: 26, n: 2 });
    await moveDay(db, s);
    assert.deepStrictEqual(split(await leaves(db, s)), { struck: 0, waiting: 31, n: 1 });
    assert.strictEqual(await notices(db, 'vs_day_moved', o), 1);
  }));

  await t.test('130 runs; verify is all true; the rights are kept; a second run refuses', async () => {
    assert.strictEqual(await errorOf(db, read(`${P}.sql`)), null);
    const s = await state(db);
    assert.deepStrictEqual([s.unplan_ok, s.rights, s.trg], [c.m_unplan_new, before.rights, before.trg]);
    const v = await one(db, read(`${P}_verify.sql`));
    assert.ok(Object.values(v).every((x) => x === true), JSON.stringify(v));
    assert.match(await errorOf(db, read(`${P}.sql`)) ?? '', /130 has run, nothing to do/);
  });

  await t.test('(a) 5 of 31 marked, the day moves: the same pieces, pallets and marks; no "back to assignment" notice', () => scenario(db, async () => {
    const s = await vs(db, 31), o = await orderOf(db, s);
    await mark(db, s, null, 5);
    const was = await leaves(db, s);
    assert.deepStrictEqual(split(was), { struck: 5, waiting: 26, n: 2 });
    await moveDay(db, s);
    assert.deepStrictEqual(await leaves(db, s), was);
    assert.strictEqual(await notices(db, 'vs_day_moved', o), 0);
  }));

  await t.test('(b) the day and the pallets change in one save (31 -> 28): the recut cuts the marked first (125), the mark stays', () => scenario(db, async () => {
    const s = await vs(db, 31), o = await orderOf(db, s);
    await mark(db, s, null, 5);
    const ids = (await leaves(db, s)).map((r) => r.id);
    await moveDay(db, s, 28);
    const now = await leaves(db, s);
    assert.deepStrictEqual(split(now), { struck: 2, waiting: 26, n: 2 });
    assert.deepStrictEqual(now.map((r) => r.id), ids);
    assert.strictEqual(await notices(db, 'vs_day_moved', o), 0);
  }));

  await t.test('(c) a split point with no mark is unsplit as before 130, with its notice', () => scenario(db, async () => {
    const s = await vs(db, 31), o = await orderOf(db, s);
    await db.query(`SELECT plan_h_board_split($1, 10, 'test:130', 'dispatcher')`, [await rootOf(db, s)]);
    await again(db);
    assert.deepStrictEqual(split(await leaves(db, s)), { struck: 0, waiting: 31, n: 2 });
    await moveDay(db, s);
    assert.deepStrictEqual(split(await leaves(db, s)), { struck: 0, waiting: 31, n: 1 });
    assert.strictEqual(await notices(db, 'vs_day_moved', o), 1);
  }));

  await t.test('(d) a split point marked whole keeps both pieces marked', () => scenario(db, async () => {
    const s = await vs(db, 31), o = await orderOf(db, s);
    await db.query(`SELECT plan_h_board_split($1, 10, 'test:130', 'dispatcher')`, [await rootOf(db, s)]);
    await again(db);
    await mark(db, s, null, 31);
    const was = await leaves(db, s);
    assert.deepStrictEqual(split(was), { struck: 31, waiting: 0, n: 2 });
    await moveDay(db, s);
    assert.deepStrictEqual(await leaves(db, s), was);
    assert.strictEqual(await notices(db, 'vs_day_moved', o), 0);
  }));

  await t.test('(e) the order\'s cross-dock day moves (plan_bridge_on_order): the marked point is kept the same way', () => scenario(db, async () => {
    const s = await vs(db, 31), o = await orderOf(db, s);
    await mark(db, s, null, 5);
    const was = await leaves(db, s);
    await db.query(`UPDATE orders SET cross_dock_date = cross_dock_date + 1 WHERE id = $1`, [o]);
    await again(db);
    assert.deepStrictEqual(await leaves(db, s), was);
    assert.strictEqual(await notices(db, 'vs_day_moved', o), 0);
  }));

  await t.test('(f) a marked point of the same order next to an unmarked split one: only the unmarked is unsplit', () => scenario(db, async () => {
    // two Greek points of one export: the second is added to the same order, as the international desk does
    const s = await vs(db, 31), o = await orderOf(db, s);
    const st2 = N((await one(db, `INSERT INTO order_stops (legacy_id, stop_type, stop_number, datetime, order_id, location_id, pallets)
        VALUES ('r130S2-' || $2::text, 'Loading', 2, (SELECT datetime FROM order_stops WHERE id = t130_stop($1)), $2::bigint,
                (SELECT id FROM locations WHERE legacy_id LIKE 'r130X%' ORDER BY id DESC LIMIT 1), 12) RETURNING id`, [s, o])).id);
    await again(db);
    const s2 = N((await one(db, 'SELECT id FROM shipments WHERE order_stop_id = $1 AND deleted_at IS NULL', [st2])).id);
    await mark(db, s, null, 5);
    await db.query(`SELECT plan_h_board_split($1, 4, 'test:130', 'dispatcher')`, [await rootOf(db, s2)]);
    await again(db);
    const was = await leaves(db, s);
    await db.query(`UPDATE orders SET cross_dock_date = cross_dock_date + 1 WHERE id = $1`, [o]);
    await again(db);
    assert.deepStrictEqual(await leaves(db, s), was);
    assert.deepStrictEqual(split(await leaves(db, s2)), { struck: 0, waiting: 12, n: 1 });
    assert.strictEqual(await notices(db, 'vs_day_moved', o), 1);
  }));

  await t.test('the rollback dry run keeps nothing; the rollback puts the text back; a second rollback refuses', async () => {
    const after = await state(db);
    const msg = await errorOf(db, read(`${P}_rollback_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 130 ROLLBACK finished - EVERYTHING UNDONE/, msg);
    assert.ok(msg.includes(`130 ran: unplan as before, triggers ${before.trg}`), msg);
    assert.deepStrictEqual(await state(db), after);
    assert.strictEqual(await errorOf(db, read(`${P}_rollback.sql`)), null);
    assert.deepStrictEqual(await state(db), before);
    assert.match(await errorOf(db, read(`${P}_rollback.sql`)) ?? '', /130 has not run, nothing to reverse/);
  });
});
