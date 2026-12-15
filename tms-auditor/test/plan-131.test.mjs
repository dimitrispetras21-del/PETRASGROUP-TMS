// 131 (the load board asks before it reverses confirmed pallets, and writes whole pallets 1 to 99; ValueDriven 15/12/2026,
// ops T232) on the production-shaped PGlite copy as production holds it on 15/12: prod-shaped-093.mjs + the migrations
// since that wrote plan_* + 121, 123-128, 130. The texts 131 guards on are asserted equal to the live md5s (SELECT 15/12).
// Every behaviour case runs inside a transaction that is always rolled back and reads ROWS (pl_movements, shipments,
// shipment_pieces, audit_log), never only an answer. The two bugs are shown first, on the texts before 131.
// Run: cd tms-auditor && npm install && node --test test/plan-131.test.mjs
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { TRG } from './prod-shaped-072.mjs';
import { prodShaped093 } from './prod-shaped-093.mjs';
import { migrationFile } from '../lib/db.mjs';
import { facts, FUNCS } from '../../worker/migrations/drafts/tools/build-131.mjs';

const read = (f) => fs.readFileSync(migrationFile(f), 'utf8');
const one = async (db, sql, p) => (await db.query(sql, p)).rows[0];
const all = async (db, sql, p) => (await db.query(sql, p)).rows;
async function errorOf(db, sql) { try { await db.exec(sql); return null; } catch (e) { return String(e.message); } }
const P = '131_plan_board_confirm';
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

// test rows only: TEST 131 ... names, T131- references. A national order south -> north of p_pal pallets WITH pallet
// exchange (the only points that write the pallet ledger, 073 D-5), sent to the board
const HELPERS = `
CREATE SEQUENCE t131_n;
CREATE FUNCTION t131_loc() RETURNS bigint LANGUAGE sql AS
  $t$ insert into locations (legacy_id, name) values ('r131L' || nextval('t131_n'), 'TEST 131 ' || currval('t131_n')) returning id $t$;
CREATE FUNCTION t131_point(p_day date, p_pal numeric) RETURNS bigint LANGUAGE plpgsql AS $t$
declare n bigint; s bigint;
begin
  insert into national_orders (legacy_id, client_id, reference, price, pallets, direction, pallet_exchange)
  values ('r131N' || nextval('t131_n'), (select min(id) from clients), 'T131-' || currval('t131_n'), 100, p_pal,
          'South' || chr(8594) || 'North', true) returning id into n;
  insert into shipments (nat_order_id, origin_location_id, dest_location_id, pallets, load_from, load_to, deliver_from,
                         deliver_to, created_by)
  values (n, t131_loc(), t131_loc(), p_pal, p_day + time '08:00', p_day + time '09:00', p_day + time '18:00',
          p_day + time '19:00', 'test:131') returning id into s;
  insert into shipment_pieces (shipment_id, pallets, created_by) values (s, p_pal, 'test:131');
  perform plan_board_send(jsonb_build_object('nat_order_id', n, 'sent', true, 'expect', false), 'test:131', 'dispatcher');
  perform set_config('plan.writer', '', true);
  set constraints all deferred;
  return s;
end $t$;`;

const state = (db) => one(db, `SELECT
  ${FUNCS.map((f) => `(SELECT md5(prosrc) FROM pg_proc WHERE oid = '${f.sig}'::regprocedure) AS ${f.col}`).join(', ')},
  ${FUNCS.map((f) => `(SELECT proacl::text || prosecdef::text || provolatile::text FROM pg_proc WHERE oid = '${f.sig}'::regprocedure) AS r_${f.col}`).join(', ')},
  (${TRG}) AS trg`);
// a case: always rolled back; the deferred checks run before the rollback, as at COMMIT
async function scenario(db, steps) {
  await db.exec('BEGIN');
  try { const r = await steps(); await db.exec('SET CONSTRAINTS ALL IMMEDIATE'); return r; } finally { await db.exec('ROLLBACK'); }
}
const again = (db) => db.exec(`SELECT set_config('plan.writer', '', true); SET CONSTRAINTS ALL DEFERRED;`);
const call = (db, p) => one(db, `SELECT plan_board_apply($1::jsonb, 'test:131', 'dispatcher') AS a`, [JSON.stringify(p)]).then((x) => x.a);
async function apply(db, expect, set, more = {}) {
  const a = await call(db, { request_id: crypto.randomUUID(), expect, set, ...more });
  await db.exec('SET CONSTRAINTS ALL IMMEDIATE');
  await again(db);
  return a;
}
const dry = (db, expect, set) => call(db, { expect, set, dry_run: true });
// a refusal: its words, the transaction kept usable (a savepoint, as the Worker's one request = one statement)
async function refused(db, p) {
  await db.exec('SAVEPOINT r');
  let e = null;
  try { await call(db, p); } catch (x) { e = String(x.message); }
  await db.exec('ROLLBACK TO SAVEPOINT r');
  return e ?? 'not refused';
}
const act = (expect, set, more = {}) => ({ request_id: crypto.randomUUID(), expect, set, ...more });
const point = (db, n) => one(db, 'SELECT t131_point($1::date, $2) AS s', [DAY, n]).then((x) => N(x.s));
const key = (rt) => `load:${rt}:ANODOS`;
const seen = (db, rt) => one(db, `SELECT plan_h_board_load($1, 'ANODOS') AS b`, [rt]).then((x) => x.b);
const L = (lines) => ({ day: DAY, lines: lines.map(([s, n]) => ({ shipment_id: s, pallets: n, hour: null })), local: false });
async function load(db, lines) {
  const a = await apply(db, { 'load:new1:ANODOS': null }, { 'load:new1:ANODOS': L(lines) });
  return N(a.ids.new['load:new1:ANODOS']);
}
// the live ledger rows of a point's legs, every leg it ever had
const ledger = (db, s) => all(db, `SELECT m.id::int AS id, m.event_type AS ev, m.status, m.taken::int AS taken, m.given::int AS given
    FROM pl_movements m JOIN piece_legs l ON l.id = m.piece_leg_id JOIN shipment_pieces sp ON sp.id = l.piece_id
   WHERE sp.shipment_id = $1 ORDER BY m.id`, [s]);
const confirm = (db, id) => db.query(`UPDATE pl_movements SET status = 'confirmed' WHERE id = $1`, [id]);
// a load of one point whose LOADING is confirmed, as the warehouse does it
async function confirmed(db, n = 6) {
  const s = await point(db, n), rt = await load(db, [[s, n]]);
  const row = (await ledger(db, s)).find((r) => r.ev === 'LOADING');
  assert.ok(row && row.status === 'pending', 'the leg writes a pending LOADING row');
  await confirm(db, row.id);
  return { s, rt, id: row.id };
}
const statusOf = (db, id) => one(db, 'SELECT status FROM pl_movements WHERE id = $1', [id]).then((x) => x.status);
// everything an act could write, counted
const rows = (db) => one(db, `SELECT (SELECT count(*)::int FROM audit_log) AS audit, (SELECT count(*)::int FROM shipments) AS ships,
  (SELECT count(*)::int FROM shipment_pieces) AS pieces, (SELECT count(*)::int FROM piece_legs) AS legs,
  (SELECT count(*)::int FROM piece_legs WHERE deleted_at IS NULL) AS live_legs,
  (SELECT string_agg(id || status, ',' ORDER BY id) FROM pl_movements) AS ledger`);

test('131 on the production-shaped copy (15/12): dry run, the bugs, GO, the question, whole pallets, rollback', async (t) => {
  const db = await prodShaped093();
  for (const f of SINCE_093) await db.exec(read(f));
  // production (SELECT 15/12) has 127, 128 and 130; 127 refuses while its check B-66 is in the copy's seeded catalog
  await db.exec(`DELETE FROM monitoring.checks WHERE id = 'B-66'`);
  for (const f of ['127_plan_board_local.sql', '128_plan_board_hub_sent.sql', '130_plan_bridge_keep_mark.sql']) await db.exec(read(f));
  await db.exec(HELPERS);
  await db.exec(`UPDATE monitoring.checks SET red_value = (${TRG}), baseline = NULL WHERE id = 'B-54'`);
  const { consts: c } = facts(read(`${P}.sql`));
  const before = await state(db);

  await t.test('the copy holds the texts 131 patches (production 15/12) and the dry run keeps nothing', async () => {
    assert.deepStrictEqual([before.apply_ok, before.free_ok], [c.m_apply_live, c.m_free_live]);
    const msg = await errorOf(db, read(`${P}_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 131 finished - EVERYTHING UNDONE/, msg);
    assert.ok(msg.includes(`131 ran: apply 131, free 131, triggers ${before.trg}`), msg);
    assert.deepStrictEqual(await state(db), before);
  });

  await t.test('before 131 (the bugs, 8/12): an x reverses a confirmed row without a word; 2.5 pallets are written', async () => {
    await scenario(db, async () => {
      const { rt, id } = await confirmed(db);
      await apply(db, { [key(rt)]: await seen(db, rt) }, { [key(rt)]: null });
      assert.strictEqual(await statusOf(db, id), 'reversed');
    });
    // a fraction in a load is refused later (pallet_fraction, 073); one in "do not exist" was not
    await scenario(db, async () => {
      const s = await point(db, 6);
      await apply(db, { [`gone:${s}`]: null }, { [`gone:${s}`]: 2.5 });
      assert.strictEqual(N((await one(db, `SELECT sum(pallets) AS n FROM shipment_pieces WHERE shipment_id = $1 AND deleted_at IS NULL
        AND not_there_at IS NOT NULL`, [s])).n), 2.5);
    });
  });

  await t.test('131 stops on a live count the new rule would refuse', () => scenario(db, async () => {
    const s = await point(db, 6);
    await db.query('UPDATE shipments SET pallets = 100 WHERE id = $1', [s]);
    await db.query('UPDATE shipment_pieces SET pallets = 100 WHERE shipment_id = $1', [s]);
    await db.exec('SAVEPOINT r');
    assert.match(await errorOf(db, read(`${P}.sql`)) ?? '', /131: 2 live points or pieces are not whole pallets from 1 to 99/);
    await db.exec('ROLLBACK TO SAVEPOINT r');
  }));

  await t.test('131 runs; verify is all true; the rights are kept; a second run refuses', async () => {
    assert.strictEqual(await errorOf(db, read(`${P}.sql`)), null);
    const s = await state(db);
    assert.deepStrictEqual([s.apply_ok, s.free_ok, s.r_apply_ok, s.r_free_ok, s.trg],
      [c.m_apply_new, c.m_free_new, before.r_apply_ok, before.r_free_ok, before.trg]);
    const v = await one(db, read(`${P}_verify.sql`));
    assert.ok(Object.values(v).every((x) => x === true), JSON.stringify(v));
    assert.match(await errorOf(db, read(`${P}.sql`)) ?? '', /131 has run, nothing to do/);
  });

  await t.test('(a) a load with a confirmed row taken apart, or its line made smaller: need_token, nothing written', () => scenario(db, async () => {
    const { s, rt, id } = await confirmed(db);
    const was = await rows(db), e = { [key(rt)]: await seen(db, rt) };
    assert.match(await refused(db, act(e, { [key(rt)]: null })), /need_token/);
    assert.match(await refused(db, act(e, { [key(rt)]: L([]) })), /need_token/);
    assert.match(await refused(db, act(e, { [key(rt)]: L([[s, 4]]) })), /need_token/);
    assert.strictEqual(await statusOf(db, id), 'confirmed');
    assert.deepStrictEqual(await rows(db), was);
  }));

  await t.test('(b) the dry run names the one confirmed row, gives a token and writes nothing', () => scenario(db, async () => {
    const { rt, id } = await confirmed(db);
    const was = await rows(db);
    const a = await dry(db, { [key(rt)]: await seen(db, rt) }, { [key(rt)]: null });
    assert.deepStrictEqual([a.ok, a.op, a.dry_run, a.needs_confirm, typeof a.confirm_token], [true, 'plan_board_apply', true, true, 'string']);
    assert.deepStrictEqual(a.consequences.map((x) => [x.kind, N(x.pl_movement_id), x.event_type, N(x.taken)]), [['pallets_confirmed', id, 'LOADING', 6]]);
    assert.deepStrictEqual(await rows(db), was);
  }));

  await t.test('(c) with its token the act runs: the row is reversed, its pieces wait; sent again, the first answer', () => scenario(db, async () => {
    const { s, rt, id } = await confirmed(db);
    const e = { [key(rt)]: await seen(db, rt) }, set = { [key(rt)]: L([[s, 4]]) };
    const { confirm_token } = await dry(db, e, set);
    const rid = crypto.randomUUID();
    const a = await apply(db, e, set, { request_id: rid, confirm_token });
    assert.strictEqual(a.ok, true);
    const now = await ledger(db, s);
    assert.strictEqual(now.find((r) => r.id === id).status, 'reversed');
    assert.deepStrictEqual(now.filter((r) => r.status !== 'reversed').map((r) => [r.ev, r.status, r.taken]).sort(),
      [['DELIVERY', 'pending', 4], ['LOADING', 'pending', 4]]);
    assert.deepStrictEqual((await seen(db, rt)).lines.map((l) => [N(l.shipment_id), N(l.pallets)]), [[s, 4]]);
    const was = await rows(db);
    assert.strictEqual((await call(db, act(e, set, { request_id: rid, confirm_token }))).replayed, true);
    await again(db);
    assert.deepStrictEqual(await rows(db), was);
  }));

  await t.test('(d) another token, or a list that changed since the dry run: stale_confirm, nothing written', () => scenario(db, async () => {
    const { s, rt, id } = await confirmed(db);
    const e = { [key(rt)]: await seen(db, rt) }, set = { [key(rt)]: null };
    assert.match(await refused(db, act(e, set, { confirm_token: 'x' })), /stale_confirm/);
    const { confirm_token } = await dry(db, e, set);
    // the same row would go, but he said yes to another act
    assert.match(await refused(db, act(e, { [key(rt)]: L([[s, 4]]) }, { confirm_token })), /stale_confirm/);
    // the warehouse confirms the DELIVERY too while the question is open
    await confirm(db, (await ledger(db, s)).find((r) => r.ev === 'DELIVERY').id);
    assert.match(await refused(db, act(e, set, { confirm_token })), /stale_confirm/);
    assert.strictEqual(await statusOf(db, id), 'confirmed');
    assert.strictEqual((await dry(db, e, set)).consequences.length, 2);
  }));

  await t.test('(e) a board changed by someone else is said first, on the act and on the dry run', () => scenario(db, async () => {
    const { s, rt } = await confirmed(db);
    const e = { [key(rt)]: L([[s, 5]]) }, set = { [key(rt)]: null };
    assert.match(await refused(db, act(e, set)), /board_changed/);
    assert.match(await refused(db, { expect: e, set, dry_run: true }), /board_changed/);
  }));

  await t.test('(f) a dry run with a line without an order makes no point, in an old load and in a new one', () => scenario(db, async () => {
    const { rt } = await confirmed(db);
    const loc = N((await one(db, 'SELECT t131_loc() AS l')).l), free = { free: 'x1', location_id: loc, pallets: 3, hour: null };
    const e = { [key(rt)]: await seen(db, rt), 'load:new1:ANODOS': null };
    const was = await rows(db);
    const swap = { [key(rt)]: null, 'load:new1:ANODOS': { day: DAY, lines: [free], local: false } };
    const a = await dry(db, e, swap);
    assert.deepStrictEqual([a.needs_confirm, a.consequences.length], [true, 1]);
    assert.deepStrictEqual(await rows(db), was);
    // the same act with the token: the point is made, the row goes
    const b = await apply(db, e, swap, { confirm_token: a.confirm_token });
    assert.ok(N(b.ids.free.x1) > 0);
  }));

  await t.test('(g) only pending rows, a new load, a day, an hour: no question, one request, as before', () => scenario(db, async () => {
    const s = await point(db, 6), rt = await load(db, [[s, 6]]);
    const e = await seen(db, rt);
    assert.deepStrictEqual((({ needs_confirm, consequences }) => [needs_confirm, consequences])(await dry(db, { [key(rt)]: e }, { [key(rt)]: null })), [false, []]);
    await apply(db, { [key(rt)]: e }, { [key(rt)]: null });
    assert.ok((await ledger(db, s)).every((r) => r.status === 'reversed'));
    // a confirmed row whose leg stays is no question: the load moves a day and takes an hour
    const k = await confirmed(db), was = await seen(db, k.rt);
    const moved = { day: plus(DAY, 1), lines: [{ shipment_id: k.s, pallets: 6, hour: '8:30' }], local: false };
    await apply(db, { [key(k.rt)]: was }, { [key(k.rt)]: moved });
    assert.strictEqual(await statusOf(db, k.id), 'confirmed');
  }));

  await t.test('(h) a line moved from one load to another lists its row once', () => scenario(db, async () => {
    const { s, rt, id } = await confirmed(db);
    const s2 = await point(db, 4), rt2 = await load(db, [[s2, 4]]);
    const e = { [key(rt)]: await seen(db, rt), [key(rt2)]: await seen(db, rt2) };
    const set = { [key(rt)]: null, [key(rt2)]: L([[s2, 4], [s, 6]]) };
    const a = await dry(db, e, set);
    assert.deepStrictEqual(a.consequences.map((x) => N(x.pl_movement_id)), [id]);
    await apply(db, e, set, { confirm_token: a.confirm_token });
    assert.strictEqual(await statusOf(db, id), 'reversed');
    assert.strictEqual((await ledger(db, s)).filter((r) => r.ev === 'LOADING' && r.status === 'pending').length, 1);
  }));

  await t.test('the keys: dry_run is a boolean, confirm_token a text; the act still needs its request_id', () => scenario(db, async () => {
    const s = await point(db, 6), e = { 'load:new1:ANODOS': null }, set = { 'load:new1:ANODOS': L([[s, 6]]) };
    assert.match(await refused(db, { expect: e, set, dry_run: 'true' }), /bad_input:dry_run/);
    assert.match(await refused(db, act(e, set, { confirm_token: 5 })), /bad_input:confirm_token/);
    assert.match(await refused(db, { expect: e, set }), /request_missing/);
  }));

  await t.test('whole pallets 1 to 99 in what is written: a line, a line without an order, "do not exist"', () => scenario(db, async () => {
    const s = await point(db, 99), loc = N((await one(db, 'SELECT t131_loc() AS l')).l), e = { 'load:new1:ANODOS': null };
    const was = await rows(db);
    for (const n of [2.5, 0, 0.5, 100]) {
      assert.match(await refused(db, act(e, { 'load:new1:ANODOS': L([[s, n]]) })), /bad_input:load:new1:ANODOS:(pallets|line)/, `line ${n}`);
      assert.match(await refused(db, act(e, { 'load:new1:ANODOS': { day: DAY, lines: [{ free: 'x1', location_id: loc, pallets: n, hour: null }], local: false } })),
        /bad_input:free:pallets/, `free ${n}`);
    }
    assert.match(await refused(db, act({ [`gone:${s}`]: null }, { [`gone:${s}`]: 2.5 })), new RegExp(`bad_input:gone:${s}`));
    assert.deepStrictEqual(await rows(db), was);
    for (const n of [1, 99]) assert.strictEqual(await refused(db, act(e, { 'load:new1:ANODOS': L([[s, n]]) })), 'not refused', `line ${n}`);
    assert.strictEqual(await refused(db, act(e, { 'load:new1:ANODOS': { day: DAY, lines: [{ free: 'x1', location_id: loc, pallets: 99, hour: null }], local: false } })), 'not refused');
    assert.strictEqual(await refused(db, act({ [`gone:${s}`]: null }, { [`gone:${s}`]: 2 })), 'not refused');
  }));

  await t.test('"expect" keeps the old rule: a fraction seen is compared, never refused for its shape', () => scenario(db, async () => {
    const s = await point(db, 6), rt = await load(db, [[s, 6]]);
    assert.match(await refused(db, act({ [key(rt)]: L([[s, 2.5]]) }, { [key(rt)]: null })), /board_changed/);
    assert.match(await refused(db, act({ [`gone:${s}`]: 2.5 }, { [`gone:${s}`]: 0 })), /board_changed/);
  }));

  await t.test('the rollback dry run keeps nothing; the rollback puts the texts back; a second rollback refuses', async () => {
    const after = await state(db);
    const msg = await errorOf(db, read(`${P}_rollback_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 131 ROLLBACK finished - EVERYTHING UNDONE/, msg);
    assert.ok(msg.includes(`131 ran: apply as before, free as before, triggers ${before.trg}`), msg);
    assert.deepStrictEqual(await state(db), after);
    assert.strictEqual(await errorOf(db, read(`${P}_rollback.sql`)), null);
    assert.deepStrictEqual(await state(db), before);
    assert.match(await errorOf(db, read(`${P}_rollback.sql`)) ?? '', /131 has not run, nothing to reverse/);
  });
});
