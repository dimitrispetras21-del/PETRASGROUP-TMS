// 128 ("board_sent" on the Veroia pieces of plan_board; owner 8/12: what was sent to the load board leaves the Weekly) on
// the production-shaped PGlite copy as production holds it on 8/12 after 127: prod-shaped-093.mjs + the migrations since
// that wrote plan_* + 121, 123-127. The text 128 guards on is asserted equal to the live md5 (SELECT 8/12). Every case
// runs inside a transaction that is always rolled back and reads what plan_board answers for rows it wrote.
// Run: cd tms-auditor && npm install && node --test test/plan-128.test.mjs
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import { TRG } from './prod-shaped-072.mjs';
import { prodShaped093 } from './prod-shaped-093.mjs';
import { migrationFile } from '../lib/db.mjs';
import { facts, FUNCS } from '../../worker/migrations/drafts/tools/build-128.mjs';

const read = (f) => fs.readFileSync(migrationFile(f), 'utf8');
const one = async (db, sql, p) => (await db.query(sql, p)).rows[0];
async function errorOf(db, sql) { try { await db.exec(sql); return null; } catch (e) { return String(e.message); } }
const P = '128_plan_board_hub_sent';
const N = (x) => (x === null || x === undefined ? x : Number(x));
const SINCE_093 = ['095_plan_small_relaxed.sql', '096_plan_handover_accept_busy.sql', '097_plan_vs_state_hub_only.sql',
  '098_plan_transfer_point.sql', '099_plan_transfer.sql', '102_plan_drafts.sql', '109_plan_board_intl_trips.sql',
  '110_plan_rt_expect_change.sql', '112_plan_board_local_truck.sql', '114_plan_split_at_loading.sql', '115_rt_partner_plates.sql',
  '121_plan_load_board.sql', '123_plan_board_apply.sql', '124_plan_board_join.sql', '125_plan_board_from_outside.sql',
  '126_plan_board_free_lines.sql'];
const plus = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Athens' }).format(new Date());
// next Monday (never a past day), its TMS week (the Saturday before)
const DAY = plus(TODAY, 8 - (new Date(TODAY + 'T00:00:00Z').getUTCDay() || 7));
const WEEK = plus(DAY, -2);

// test rows only: TEST 128 ... names, T128- references. A national KATHODOS order loaded at Veroia waits on the hub's
// shelf (plan_board "hub"); p_send sends it to the board (121 board_at), as plan-124's t124_point.
const HELPERS = `
CREATE SEQUENCE t128_n;
CREATE FUNCTION t128_loc() RETURNS bigint LANGUAGE sql AS
  $t$ insert into locations (legacy_id, name) values ('r128L' || nextval('t128_n'), 'TEST 128 ' || currval('t128_n')) returning id $t$;
CREATE FUNCTION t128_point(p_day date, p_send boolean, p_from bigint) RETURNS bigint LANGUAGE plpgsql AS $t$
declare n bigint; s bigint;
begin
  insert into national_orders (legacy_id, client_id, reference, price, pallets, direction)
  values ('r128N' || nextval('t128_n'), (select min(id) from clients), 'T128-' || currval('t128_n'), 100, 6,
          'North' || chr(8594) || 'South') returning id into n;
  insert into shipments (nat_order_id, origin_location_id, dest_location_id, pallets, load_from, load_to, deliver_from,
                         deliver_to, created_by)
  values (n, coalesce(p_from, t128_loc()), t128_loc(), 6, p_day + time '08:00', p_day + time '09:00', p_day + time '18:00',
          p_day + time '19:00', 'test:128') returning id into s;
  insert into shipment_pieces (shipment_id, pallets, created_by) values (s, 6, 'test:128');
  if p_send then
    perform plan_board_send(jsonb_build_object('nat_order_id', n, 'sent', true, 'expect', false), 'test:128', 'dispatcher');
  end if;
  perform set_config('plan.writer', '', true);
  set constraints all deferred;
  return s;
end $t$;`;

const state = (db) => one(db, `SELECT
  ${FUNCS.map((f) => `(SELECT md5(prosrc) FROM pg_proc WHERE oid = '${f.sig}'::regprocedure) AS ${f.col}`).join(', ')},
  (SELECT proacl::text || prosecdef::text || provolatile::text FROM pg_proc WHERE oid = 'public.plan_board(date,text)'::regprocedure) AS rights,
  (${TRG}) AS trg`);
async function scenario(db, steps) {
  await db.exec('BEGIN');
  try { return await steps(); } finally { await db.exec('ROLLBACK'); }
}
const board = async (db) => (await one(db, `SELECT plan_board($1::date, 'dispatcher') AS b`, [WEEK])).b;
const hubOf = (b, s) => b.hub.find((x) => N(x.shipment_id) === N(s));
const waitOf = (b, s) => b.waiting.find((x) => N(x.shipment_id) === N(s));

test('128 on the production-shaped copy: dry run, GO, board_sent on the hub, rollback', async (t) => {
  const db = await prodShaped093();
  for (const f of SINCE_093) await db.exec(read(f));
  // production (SELECT 8/12) has 127; 127 refuses while its check B-66 is in the copy's seeded catalog (plan-127's way)
  await db.exec(`DELETE FROM monitoring.checks WHERE id = 'B-66'`);
  await db.exec(read('127_plan_board_local.sql'));
  await db.exec(HELPERS);
  await db.exec(`UPDATE monitoring.checks SET red_value = (${TRG}), baseline = NULL WHERE id = 'B-54'`);
  const { consts: c } = facts(read(`${P}.sql`));
  const before = await state(db);
  const hub = N((await one(db, 'SELECT id FROM locations WHERE is_hub')).id);

  await t.test('the copy holds the text 128 patches (production 8/12) and the dry run keeps nothing', async () => {
    assert.strictEqual(before.board_ok, c.m_board_live);
    assert.strictEqual(c.m_board_live, '134d98c324e05aa84fb582e5fed6ade0');
    const msg = await errorOf(db, read(`${P}_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 128 finished - EVERYTHING UNDONE/, msg);
    assert.ok(msg.includes(`128 ran: board 128, triggers ${before.trg}`), msg);
    assert.deepStrictEqual(await state(db), before);
  });

  await t.test('before 128: hub pieces have no board_sent key (the screen reads absent = not sent)', () => scenario(db, async () => {
    const s = await one(db, `SELECT t128_point($1::date, true, $2) AS s`, [DAY, hub]).then((x) => x.s);
    const h = hubOf(await board(db), s);
    assert.ok(h, 'the load waits on the shelf');
    assert.ok(!('board_sent' in h));
  }));

  await t.test('128 runs; verify is all true; the rights are kept; a second run refuses', async () => {
    assert.strictEqual(await errorOf(db, read(`${P}.sql`)), null);
    const s = await state(db);
    assert.deepStrictEqual([s.board_ok, s.rights, s.trg], [c.m_board_new, before.rights, before.trg]);
    const v = await one(db, read(`${P}_verify.sql`));
    assert.ok(Object.values(v).every((x) => x === true), JSON.stringify(v));
    assert.match(await errorOf(db, read(`${P}.sql`)) ?? '', /128 has run, nothing to do/);
  });

  await t.test('hub: sent = true, not sent = false, taken off the board = false again; waiting as before', () => scenario(db, async () => {
    const sent = await one(db, `SELECT t128_point($1::date, true, $2) AS s`, [DAY, hub]).then((x) => x.s);
    const kept = await one(db, `SELECT t128_point($1::date, false, $2) AS s`, [DAY, hub]).then((x) => x.s);
    const away = await one(db, `SELECT t128_point($1::date, true, null) AS s`, [DAY]).then((x) => x.s);
    const b = await board(db);
    assert.deepStrictEqual([hubOf(b, sent)?.board_sent, hubOf(b, kept)?.board_sent, waitOf(b, away)?.board_sent], [true, false, true]);
    // "Out of the board" (board_at back to null) shows it on the Weekly again
    const n = N((await one(db, 'SELECT nat_order_id FROM shipments WHERE id = $1', [sent])).nat_order_id);
    await db.query(`SELECT plan_board_send($1::jsonb, 'test:128', 'dispatcher')`,
      [JSON.stringify({ nat_order_id: n, sent: false, expect: true })]);
    await db.exec(`SELECT set_config('plan.writer', '', true); SET CONSTRAINTS ALL DEFERRED;`);
    assert.strictEqual(hubOf(await board(db), sent)?.board_sent, false);
  }));

  await t.test('the rollback dry run keeps nothing; the rollback puts the text back; a second rollback refuses', async () => {
    const after = await state(db);
    const msg = await errorOf(db, read(`${P}_rollback_dryrun.sql`));
    assert.match(msg ?? '', /DRY RUN 128 ROLLBACK finished - EVERYTHING UNDONE/, msg);
    assert.ok(msg.includes(`128 ran: board as before, triggers ${before.trg}`), msg);
    assert.deepStrictEqual(await state(db), after);
    assert.strictEqual(await errorOf(db, read(`${P}_rollback.sql`)), null);
    assert.deepStrictEqual(await state(db), before);
    assert.match(await errorOf(db, read(`${P}_rollback.sql`)) ?? '', /128 has not run, nothing to reverse/);
  });
});
