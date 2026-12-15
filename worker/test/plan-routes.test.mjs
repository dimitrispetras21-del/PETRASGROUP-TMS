// National v5 F2 — /plan/* routes against the real Worker in Node, PostgREST
// stubbed via fetch (harness of stock-lots.test.mjs). Contract under test:
//   - each route calls exactly ONE rpc/plan_* with {p, p_actor, p_role} (writes)
//     or its typed args (reads) — the deferred 071 rules speak at that RPC's
//     COMMIT, a second RPC would run after the first committed;
//   - writes are closed until day L (409 writes_closed, zero DB calls), except
//     {"dry_run": true} on the nine RPCs that support it (072's four, 072b's three, 099's, 131's; decision 22);
//   - the reply is passed through as the DB wrote it (the DB cuts by role),
//     but an `amount` never reaches a role outside owner/accountant;
//   - refusals: plan:<code> → 422 Greek, need_token → 428, 23P01 → truck_busy,
//     missing 072 → 503, another named constraint → 422, input the DB cannot
//     take (22P02/22003/22007/22008/22023, 23502, on a write) → 422, anything else → 500 naming the route, and a
//     write whose outcome is unknown → 422 plan_unknown (a status the legacy
//     client never sends again by itself) — every one in the ONE /plan/* error shape;
//   - the older paths: PATCH /costs/rt/:id on a v5 cycle → 409 before the DB;
//     a facade write refused by a plan: rule → 422 instead of 500;
//   - the Worker writes no audit_log of its own on /plan/* (the DB does).
// Two instances of the same source, the single switch set by a loader hook:
// closed (`?plan-writes-closed`, deploy 1) and open (`?plan-writes-open`, day L),
// whichever value the branch holds (F5 deploy 2 is one line), so the write
// routes can be exercised without a second switch in the source.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC_PATH = path.resolve(HERE, '../src/index.js');

register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === '@cloudflare/puppeteer') return { url: 'data:text/javascript,export default {}', shortCircuit: true };
  return next(spec, ctx);
}
export async function load(url, ctx, next) {
  const q = url.endsWith('/worker/src/index.js?plan-writes-open') ? 'open' : url.endsWith('/worker/src/index.js?plan-writes-closed') ? 'closed' : null;
  if (!q) return next(url, ctx);
  const r = await next(url, { ...ctx, format: 'module' });
  const text = new TextDecoder().decode(r.source);
  // either value in the source: the day-L commit (deploy 2) carries the open switch, and both behaviours stay tested
  const decl = ['var PLAN_WRITES_OPEN = false;', 'var PLAN_WRITES_OPEN = true;'];
  if (decl.reduce((n, d) => n + text.split(d).length - 1, 0) !== 1) throw new Error('plan-routes: the writes switch is not exactly once in index.js');
  const want = 'var PLAN_WRITES_OPEN = ' + (q === 'open') + ';';
  return { format: 'module', source: decl.reduce((t, d) => t.replace(d, want), text), shortCircuit: true };
}`));
const { default: worker } = await import(pathToFileURL(SRC_PATH).href + '?plan-writes-closed');
const { default: workerOpen } = await import(pathToFileURL(SRC_PATH).href + '?plan-writes-open');

const ORIGIN = 'https://dimitrispetras21-del.github.io';
const env = { JWT_SECRET: 'test-secret-not-real', ALLOWED_ORIGIN: ORIGIN, SUPABASE_URL: 'https://db.invalid', SUPABASE_SERVICE_KEY: 'svc-test' };
const ctx = { waitUntil() {} };
const b64u = (b) => Buffer.from(b).toString('base64url');
async function token(role, sub = 'tester') {
  const input = `${b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64u(JSON.stringify({ sub, role, exp: Math.floor(Date.now() / 1000) + 600 }))}`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.JWT_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `${input}.${b64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(input))))}`;
}
async function callOn(w, role, method, p, body) {
  const headers = { Origin: ORIGIN, Authorization: `Bearer ${await token(role)}` };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const raw = body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body);
  const res = await w.fetch(new Request(`https://w.invalid${p}`, { method, headers, body: raw }), env, ctx);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}
const call = (...a) => callOn(worker, ...a);       // as deployed: writes closed
const callOpen = (...a) => callOn(workerOpen, ...a); // day L: writes open

// ---- PostgREST stub ----
const json = (rows, status = 200) => new Response(JSON.stringify(rows), { status, headers: { 'content-type': 'application/json' } });
const pgError = (status, body) => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
let routes, calls;
const realConsole = { log: console.log, error: console.error, warn: console.warn };
const realFetch = globalThis.fetch;
beforeEach(() => {
  console.log = console.error = console.warn = () => {};
  routes = [];
  calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method || 'GET';
    const table = u.pathname.replace(/^\/rest\/v1\//, '');
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, table, params: u.searchParams, body });
    for (const r of routes) {
      if (r.method === method && r.table === table) {
        const out = await r.handler(u, body);
        if (out) return out;
      }
    }
    if (method === 'POST' && table === 'audit_log') return json(Array.isArray(body) ? body : [body], 201);
    if (method === 'POST' && table === 'rpc/log_unknown_field') return json(null);
    throw new Error(`unmocked fetch: ${method} ${table}?${u.searchParams}`);
  };
});
// the real fetch back after each test (review of PR #90, finding 14): hygiene inside this file only — node --test
// runs each file in its own process, so no other file could meet the stub (r2 finding 10)
afterEach(() => { Object.assign(console, realConsole); globalThis.fetch = realFetch; });
const on = (method, table, handler) => routes.push({ method, table, handler });
const rpcCalls = () => calls.filter((c) => c.table.startsWith('rpc/'));
const auditRows = () => calls.filter((c) => c.table === 'audit_log');
const planReject = (code, detail, sqlstate = '23514') => pgError(400, { code: sqlstate, details: null, hint: `plan:${code}`, message: `plan rule broken: ${code}:${detail}` });
const OK = { ok: true, op: 'stub', dry_run: false, ids: {}, warnings: [], notice_ids: [] };

// ─────────────────────────────── reads ───────────────────────────────
test('GET /plan/board?week=<Saturday>: one rpc/plan_board(p_week, p_role); the DB body is served as is (empty = [])', async () => {
  const board = { week: '2026-10-10', cycles: [], waiting: [], hub: [], notices: [] };
  on('POST', 'rpc/plan_board', () => json(board));
  for (const role of ['owner', 'dispatcher', 'management', 'accountant', 'warehouse']) {
    calls.length = 0;
    const r = await call(role, 'GET', '/plan/board?week=2026-10-10');
    assert.equal(r.status, 200, `${role}: ${r.text}`);
    assert.deepEqual(r.json, board);
    assert.deepEqual(rpcCalls().map((c) => [c.table, c.body]), [['rpc/plan_board', { p_week: '2026-10-10', p_role: role }]]);
  }
  assert.equal(auditRows().length, 0);
});

test('GET /plan/board: a week that is not a real Saturday → 400 bad_week before any DB call', async () => {
  for (const q of ['', '?week=', '?week=2026-10-12', '?week=2026-02-30', '?week=10/10/2026', '?week=2026-10-10T00:00']) {
    calls.length = 0;
    const r = await call('owner', 'GET', `/plan/board${q}`);
    assert.equal(r.status, 400, q);
    assert.equal(r.json.error.code, 'bad_week');
    assert.equal(r.json.error.type, 'BAD_REQUEST');
    assert.equal(calls.length, 0, q);
  }
});

test('GET /plan/vs-state: ids deduplicated into p_order_ids; 0, negative, text, empty or > 500 ids → 400', async () => {
  on('POST', 'rpc/plan_vs_state', () => json({ 3: 'missing', 1: { carriers: [], all_executed: false, all_planned: false, first_hub_day: null } }));
  const r = await call('warehouse', 'GET', '/plan/vs-state?order_ids=3,1,3');
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(rpcCalls()[0].body, { p_order_ids: [3, 1] });
  assert.equal(r.json[3], 'missing');
  const many = Array.from({ length: 501 }, (_, i) => i + 1).join(',');
  for (const q of ['', '?order_ids=', '?order_ids=0', '?order_ids=-1', '?order_ids=1,a', `?order_ids=${many}`]) {
    calls.length = 0;
    const bad = await call('owner', 'GET', `/plan/vs-state${q}`);
    assert.equal(bad.status, 400, q.slice(0, 30));
    assert.equal(bad.json.error.code, 'bad_order_ids');
    assert.equal(calls.length, 0);
  }
  calls.length = 0;
  on('POST', 'rpc/plan_vs_state', () => json({}));
  assert.equal((await call('owner', 'GET', `/plan/vs-state?order_ids=${many.split(',').slice(0, 500).join(',')}`)).status, 200, '500 ids pass');
});

test('GET /plan/notices?desk=: p_desk + p_role; another desk → 400', async () => {
  on('POST', 'rpc/plan_notices_list', () => json({ unread: [], recent: [] }));
  const r = await call('management', 'GET', '/plan/notices?desk=natl');
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(rpcCalls()[0].body, { p_desk: 'natl', p_role: 'management' });
  calls.length = 0;
  const bad = await call('owner', 'GET', '/plan/notices?desk=all');
  assert.equal(bad.status, 400);
  assert.equal(bad.json.error.code, 'bad_desk');
  assert.equal(calls.length, 0);
});

// ───────────────────── writes: the closed switch (as deployed) ─────────────────────
// 099's body (owner 2/11): truck A = RT 5 unloads at a free-text point; load 4 splits there - 10 pallets to a new
// truck (trucks[0]), the rest waits at the point
const TRANSFER = { rt_id: 5, point: { text: 'Λαμία, πρατήριο ΕΚΟ' }, side: 'KATHODOS', planned_from: '2026-11-03T10:00:00+02:00',
  planned_to: '2026-11-03T11:00:00+02:00', reason: 'vehicle_breakdown', note: 'βλάβη ψυκτικού',
  loads: [{ piece_id: 4, pallets: 10, go: 0, rest: 'wait' }], trucks: [{ target: { new_rt: { trip_type: 'OWNED', truck_id: 2 }, side: 'KATHODOS' } }],
  request_id: '6f1c2a3e-0000-4000-8000-000000000099' };
// [route, method, body, rpc, idKey/id merged into p]
const WRITES = [
  ['/plan/notices/12/read', 'POST', {}, 'plan_notice_read', { notice_id: 12 }],
  ['/plan/orders', 'POST', { orders: [{ client_id: 1 }] }, 'plan_orders_create', {}],
  ['/plan/orders/17', 'PATCH', { set: { price: 300 } }, 'plan_order_update', { nat_order_id: 17 }],
  ['/plan/legs', 'POST', { pieces: [{ piece_id: 4 }], target: { rt_id: 5, side: 'ANODOS' }, stops: [] }, 'plan_put_pieces', {}],
  ['/plan/legs', 'POST', { group: { order_id: 9 }, target: { rt_id: 5, side: 'KATHODOS' }, stops: [] }, 'plan_put_group', {}],
  ['/plan/move', 'POST', { from: { piece_ids: [4] }, target: { wait: true } }, 'plan_move_pieces', {}],
  ['/plan/pieces/split', 'POST', { piece_id: 4, parts: [{ pallets: 12 }, { pallets: 14 }] }, 'plan_split_piece', {}],
  ['/plan/rt/5', 'PATCH', { set: { driver_id: 8 } }, 'plan_rt_update', { rt_id: 5 }],
  // 072b, owner question 7 = (b): a stop change that removes a handover carries the token of its list, as sent
  ['/plan/rt/5', 'PATCH', { stops: [{ stop_id: 3, planned_from: '2026-10-27T14:05:00+02:00', planned_to: '2026-10-27T14:20:00+02:00' }],
    confirm_token: 'abc' }, 'plan_rt_update', { rt_id: 5 }],
  ['/plan/rt/5/clear', 'POST', { confirm_token: 'abc' }, 'plan_rt_clear', { rt_id: 5 }],
  ['/plan/delete', 'POST', { nat_order_id: 17, reason: 'x', confirm_token: 'abc' }, 'plan_delete', {}],
  ['/plan/vs/day', 'POST', { order_id: 1, day: '2026-10-13' }, 'plan_vs_set_day', {}],
  ['/plan/vs/place', 'POST', { order_stop_id: 3, location_id: 2 }, 'plan_vs_set_place', {}],
  ['/plan/local-loading', 'POST', { rt_stop_id: 3, driver_id: 8, truck_id: 2 }, 'plan_local_loading', {}],
  // 072b — vehicle handover at a point (H-17)
  ['/plan/rt/5/handover', 'POST', { at: '2026-10-27T14:30:00+02:00', place_note: 'Λαμία', reason: 'vehicle_breakdown',
    vehicle: { trip_type: 'OWNED', truck_id: 2, driver_id: 8 }, request_id: '6f1c2a3e-0000-4000-8000-00000000072b' }, 'plan_seg_change', { rt_id: 5 }],
  ['/plan/segments/9', 'PATCH', { set: { place_note: 'Λαμία' } }, 'plan_seg_fix', { segment_id: 9 }],
  ['/plan/segments/9/remove', 'POST', { confirm_token: 'abc' }, 'plan_seg_remove', { segment_id: 9 }],
  // 099 — «Αλλαγή στον δρόμο» (owner 2/11): one act at a point; a load splits there and its part goes to truck 0
  ['/plan/transfer', 'POST', TRANSFER, 'plan_transfer', {}],
  // 102 — shared draft loads («Σύνθεση φορτίων», owner 2/11): the version read rides in p; the path id merges in
  ['/plan/drafts', 'POST', { side: 'KATHODOS', point_location_id: 3, day: '2026-11-04', pieces: [{ piece_id: 4 }],
    request_id: '6f1c2a3e-0000-4000-8000-000000000102' }, 'plan_draft_create', {}],
  ['/plan/drafts/7', 'PATCH', { version: 2, day: '2026-11-05', win: { from: '06:00', to: '10:00' } }, 'plan_draft_update', { draft_id: 7 }],
  ['/plan/drafts/7/pieces', 'POST', { version: 3, add: [{ piece_id: 5 }], remove: [4], ack: [6] }, 'plan_draft_pieces', { draft_id: 7 }],
  ['/plan/drafts/move', 'POST', { piece_ids: [4], from: { draft_id: 7, version: 4 }, to: { draft_id: 8, version: 1 } }, 'plan_draft_move', {}],
  ['/plan/drafts/7/delete', 'POST', { version: 5, reason: 'άλλο φορτηγό' }, 'plan_draft_delete', { draft_id: 7 }],
  ['/plan/drafts/7/realize', 'POST', { version: 6, legs: { pieces: [{ piece_id: 5 }], target: { new_rt: { trip_type: 'OWNED', later: true }, side: 'KATHODOS' }, stops: [] },
    request_id: '6f1c2a3e-0000-4000-8000-0000000102aa' }, 'plan_draft_realize', { draft_id: 7 }],
  // 123 / 131 - an act of the load board; 131 gave it a dry run (the confirmed pallets it would take back)
  ['/plan/loads/apply', 'POST', { expect: { 'gone:41': null }, set: { 'gone:41': 2 }, confirm_token: 'abc' }, 'plan_board_apply', {}]
];
const DRY_CAPABLE = ['plan_move_pieces', 'plan_rt_update', 'plan_rt_clear', 'plan_delete', 'plan_seg_change', 'plan_seg_fix', 'plan_seg_remove', 'plan_transfer', 'plan_board_apply'];
// decision 41 (b): the delete-type acts stay owner + dispatcher (the removal of a handover among them); every
// other write is every role's
const DELETE_TYPE = ['plan_rt_clear', 'plan_delete', 'plan_seg_remove'];
const ALL_ROLES = ['owner', 'dispatcher', 'management', 'accountant', 'warehouse'];
const WRITES_CLOSED = { error: { type: 'WRITES_CLOSED', code: 'writes_closed', message: 'Οι αλλαγές στο Εβδομαδιαίο Εθνικών ανοίγουν την ημέρα της μετάβασης — ως τότε μόνο ανάγνωση και προεπισκόπηση' } };

test('writes closed: every write route → 409 writes_closed with ZERO DB calls, for every role that has it', async () => {
  for (const role of ALL_ROLES) {
    for (const [p, method, body, fn] of WRITES) {
      if (DELETE_TYPE.includes(fn) && !['owner', 'dispatcher'].includes(role)) continue;
      calls.length = 0;
      const r = await call(role, method, p, body);
      assert.equal(r.status, 409, `${role} ${method} ${p}: ${r.text}`);
      assert.deepEqual(r.json, WRITES_CLOSED);
      assert.equal(calls.length, 0, `${method} ${p}: no DB call`);
    }
  }
});

test('writes closed: dry_run passes ONLY on the nine RPCs that support it; elsewhere it is still 409', async () => {
  for (const fn of DRY_CAPABLE) on('POST', `rpc/${fn}`, (u, b) => json({ ok: true, op: fn, dry_run: true, needs_confirm: false, confirm_token: 'tok', consequences: [], echo: b }));
  for (const [p, method, body, fn, merged] of WRITES) {
    calls.length = 0;
    const r = await call('dispatcher', method, p, { ...body, dry_run: true });
    if (DRY_CAPABLE.includes(fn)) {
      assert.equal(r.status, 200, `${p}: ${r.text}`);
      assert.deepEqual(rpcCalls().map((c) => c.table), [`rpc/${fn}`]);
      assert.deepEqual(rpcCalls()[0].body, { p: { ...body, dry_run: true, ...merged }, p_actor: 'tester', p_role: 'dispatcher' });
      assert.equal(r.json.dry_run, true);
    } else {
      // plan_orders_create & co. have no dry run — the flag would be ignored
      // by the DB and the row written: the switch must not open for it.
      assert.equal(r.status, 409, `${p} with dry_run must stay closed`);
      assert.equal(calls.length, 0);
    }
  }
  // strictly the boolean true
  for (const v of ['true', 1, 'yes']) {
    calls.length = 0;
    assert.equal((await call('owner', 'POST', '/plan/delete', { nat_order_id: 17, dry_run: v })).status, 409, `dry_run ${JSON.stringify(v)}`);
    assert.equal(calls.length, 0);
  }
  assert.equal(auditRows().length, 0);
});

// ───────────────────── writes: day L (switch flipped) ─────────────────────
test('writes open: each route → exactly one rpc/plan_* with {p, p_actor = JWT sub, p_role}; reply served as is', async () => {
  for (const [, , , fn] of WRITES) on('POST', `rpc/${fn}`, () => json({ ...OK, op: fn }));
  for (const [p, method, body, fn, merged] of WRITES) {
    calls.length = 0;
    const r = await callOpen('dispatcher', method, p, body);
    assert.equal(r.status, 200, `${method} ${p}: ${r.text}`);
    assert.deepEqual(r.json, { ...OK, op: fn });
    assert.equal(calls.length, 1, `${method} ${p}: one DB call, no audit of its own`);
    assert.equal(calls[0].table, `rpc/${fn}`);
    assert.deepEqual(calls[0].body, { p: { ...body, ...merged }, p_actor: 'tester', p_role: 'dispatcher' });
  }
});

test('decision 41: management, accountant, warehouse write every non-delete route (one RPC, their role); clear and delete 403, but the accountant deletes an order (owner 4/12/2026, T162)', async () => {
  for (const [, , , fn] of WRITES) on('POST', `rpc/${fn}`, () => json({ ...OK, op: fn }));
  for (const role of ['management', 'accountant', 'warehouse']) {
    for (const [p, method, body, fn, merged] of WRITES) {
      calls.length = 0;
      const r = await callOpen(role, method, p, body);
      if (DELETE_TYPE.includes(fn) && !(role === 'accountant' && fn === 'plan_delete')) {
        assert.equal(r.status, 403, `${role} ${method} ${p}: ${r.text}`);
        assert.equal(calls.length, 0, `${role} ${method} ${p}: no DB call`);
      } else {
        assert.equal(r.status, 200, `${role} ${method} ${p}: ${r.text}`);
        assert.deepEqual(calls.map((c) => [c.table, c.body]),
          [[`rpc/${fn}`, { p: { ...body, ...merged }, p_actor: 'tester', p_role: role }]], `${role} ${method} ${p}`);
      }
    }
  }
});

test('decision 44: request_id rides in p as sent on the four creations; a write is never sent twice (422 plan_unknown, 503, 409)', async () => {
  const RID = '6f1c2a3e-0000-4000-8000-000000000044';
  const CREATE = [['/plan/orders', { orders: [{ client_id: 1 }] }, 'plan_orders_create'],
    ['/plan/pieces/split', { piece_id: 4, parts: [{ pallets: 12 }, { pallets: 14 }] }, 'plan_split_piece'],
    ['/plan/local-loading', { rt_stop_id: 3, driver_id: 8, truck_id: 2 }, 'plan_local_loading'],
    // 072b: a handover creates a segment (plan decision H-5 = decision 44 applied); the path id merges into p.
    // Its deadlock is the 40P01 row of FAILS below: 409 busy_retry, one RPC (H-14)
    ['/plan/rt/5/handover', { at: '2026-10-27T14:30:00+02:00', place_note: 'Λαμία', reason: 'vehicle_breakdown',
      vehicle: { trip_type: 'OWNED', truck_id: 2 } }, 'plan_seg_change', { rt_id: 5 }],
    // 099 / 102 (owner 2/11): the transfer creates stops, legs and pieces; a draft is created; a realize creates the
    // cycle - each replays by its request_id in the DB (plan_h_replay), the Worker sends it once
    ['/plan/transfer', (({ request_id, ...b }) => b)(TRANSFER), 'plan_transfer'],
    ['/plan/drafts', { side: 'ANODOS', point_location_id: 3, day: '2026-11-04' }, 'plan_draft_create'],
    ['/plan/drafts/7/realize', { version: 2, legs: { pieces: [{ piece_id: 5 }], target: { rt_id: 9, side: 'ANODOS' }, stops: [] } }, 'plan_draft_realize', { draft_id: 7 }]];
  const FAILS = [
    [() => new Response('<html>bad gateway</html>', { status: 502 }), 422, 'plan_unknown'],
    [() => pgError(500, { code: '57014', hint: null, details: null, message: 'canceling statement due to statement timeout' }), 503, 'slow'],
    [() => pgError(409, { code: '40P01', hint: null, details: null, message: 'deadlock detected' }), 409, 'busy_retry'],
    [() => planReject('request_reused', RID), 422, 'request_reused'],
    [() => planReject('request_missing', 'plan_orders_create'), 422, 'request_missing']];
  for (const [p, body, fn, merged = {}] of CREATE) {
    routes.length = 0;
    // the DB's answer to a repeat (plan_h_replay): the first answer + replayed, served as is
    on('POST', `rpc/${fn}`, () => json({ ...OK, op: fn, replayed: true }));
    calls.length = 0;
    const r = await callOpen('warehouse', 'POST', p, { ...body, request_id: RID });
    assert.equal(r.status, 200, `${p}: ${r.text}`);
    assert.deepEqual(rpcCalls().map((c) => c.body), [{ p: { ...body, request_id: RID, ...merged }, p_actor: 'tester', p_role: 'warehouse' }]);
    assert.equal(r.json.replayed, true);
    for (const [fail, status, code] of FAILS) {
      routes.length = 0;
      on('POST', `rpc/${fn}`, fail);
      calls.length = 0;
      const f = await callOpen('dispatcher', 'POST', p, { ...body, request_id: RID });
      assert.equal(f.status, status, `${p} ${code}: ${f.text}`);
      assert.equal(f.json.error.code, code);
      assert.equal(rpcCalls().length, 1, `${p} ${code}: one RPC, never a retry by the Worker`);
    }
  }
});

test('writes open: bad bodies → 400 before any DB call; a body id that contradicts the path → 400 id_mismatch', async () => {
  for (const [p, method, raw, code] of [
    ['/plan/orders', 'POST', '{not json', 'bad_json'],
    ['/plan/orders', 'POST', '[1,2]', 'bad_json'],
    ['/plan/orders', 'POST', 'null', 'bad_json'],
    ['/plan/orders', 'POST', '"x"', 'bad_json'],
    ['/plan/rt/5', 'PATCH', JSON.stringify({ rt_id: 6 }), 'id_mismatch'],
    ['/plan/orders/17', 'PATCH', JSON.stringify({ nat_order_id: 18 }), 'id_mismatch']
  ]) {
    calls.length = 0;
    const r = await callOpen('owner', method, p, raw);
    assert.equal(r.status, 400, `${p} ${raw}`);
    assert.equal(r.json.error.code, code);
    assert.equal(calls.length, 0);
  }
  // the same id in body and path is fine; an empty body is {}
  on('POST', 'rpc/plan_rt_update', () => json(OK));
  on('POST', 'rpc/plan_notice_read', () => json({ read_at: '2026-10-22T10:00:00Z', read_by: 'tester', already: false }));
  assert.equal((await callOpen('owner', 'PATCH', '/plan/rt/5', { rt_id: 5 })).status, 200);
  calls.length = 0;
  assert.equal((await callOpen('owner', 'POST', '/plan/notices/12/read')).status, 200);
  assert.deepEqual(calls[0].body, { p: { notice_id: 12 }, p_actor: 'tester', p_role: 'owner' });
});

// cross-cutting input rule (coordinator 25/10): JSON.parse reads 1e999 as Infinity and JSON.stringify would send
// it as null — a rate «cleared» in silence. Refused as bad_input '<field>:finite' before the DB, closed or open.
test('a non-finite number in the body or the path id → 400 bad_input <field>:finite, before any DB call', async () => {
  const nines = '9'.repeat(400);
  for (const [p, method, raw, field] of [
    ['/plan/rt/5', 'PATCH', '{"set":{"partner_rate":1e999}}', 'set.partner_rate'],
    ['/plan/orders', 'POST', '{"orders":[{"client_id":1,"price":-1e999}]}', 'orders[0].price'],
    ['/plan/pieces/split', 'POST', '{"piece_id":4,"parts":[{"pallets":12},{"pallets":1e400}]}', 'parts[1].pallets'],
    ['/plan/move', 'POST', '{"from":{"piece_ids":[1e999]},"target":{"wait":true},"dry_run":true}', 'from.piece_ids[0]'],
    [`/plan/rt/${nines}`, 'PATCH', '{"dry_run":true}', 'rt_id'],
    // 1e20 is finite but not a safe integer: the name a body id gets too (r2 finding 7)
    ['/plan/notices/99999999999999999999/read', 'POST', '{}', 'notice_id:safe_integer']
  ]) {
    for (const fetchOn of [call, callOpen]) {
      calls.length = 0;
      const r = await fetchOn('owner', method, p, raw);
      assert.equal(r.status, 400, `${p.slice(0, 30)} ${raw}: ${r.text}`);
      assert.equal(r.json.error.type, 'BAD_REQUEST');
      assert.equal(r.json.error.code, 'bad_input');
      assert.ok(r.json.error.message.endsWith(`(${field.includes(':') ? field : `${field}:finite`})`), r.json.error.message);
      assert.equal(calls.length, 0, `${p.slice(0, 30)}: no DB call`);
    }
  }
  // the largest finite number still reaches the DB as sent (the DB's own checks judge it)
  on('POST', 'rpc/plan_rt_update', () => json(OK));
  calls.length = 0;
  const r = await callOpen('owner', 'PATCH', '/plan/rt/5', '{"set":{"partner_rate":1e308}}');
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(rpcCalls()[0].body, { p: { set: { partner_rate: 1e308 }, rt_id: 5 }, p_actor: 'tester', p_role: 'owner' });
});

// ───────────────────── refusals → the one /plan/* error shape ─────────────────────
test('plan:<code> → 422 PLAN_RULE with the Greek text + the trip in words, the DB detail apart (owner 8/11); nothing audited by the Worker', async () => {
  on('POST', 'rpc/plan_put_pieces', () => planReject('truck_busy', 'RT-1280'));
  let r = await callOpen('dispatcher', 'POST', '/plan/legs', { pieces: [{ piece_id: 4 }], target: { rt_id: 5, side: 'ANODOS' }, stops: [] });
  assert.equal(r.status, 422, r.text);
  // the trip unread (no stub): the rule's text alone, never the code
  assert.deepEqual(r.json, { error: { type: 'PLAN_RULE', code: 'truck_busy', message: 'Το φορτηγό είναι ήδη σε άλλο δρομολόγιο εκείνες τις ώρες', detail: 'RT-1280' } });
  // the trip read: plate · driver · day (core/plain-ref.js, the screens' own words)
  on('GET', 'ct_round_trips', () => json([{ code: 'RT-1280', trip_type: 'OWNED', truck_id: 7, driver_id: 3, partner_id: null, date_start: '2026-11-02' }]));
  on('GET', 'trucks', () => json([{ id: 7, license_plate: 'ΚΖΗ1234' }]));
  on('GET', 'drivers', () => json([{ id: 3, full_name: 'Σαρίδης Γεώργιος' }]));
  on('GET', 'partners', () => json([]));
  r = await callOpen('dispatcher', 'POST', '/plan/legs', { pieces: [{ piece_id: 4 }], target: { rt_id: 5, side: 'ANODOS' }, stops: [] });
  assert.deepEqual(r.json, { error: { type: 'PLAN_RULE', code: 'truck_busy', message: 'Το φορτηγό είναι ήδη σε άλλο δρομολόγιο εκείνες τις ώρες: ΚΖΗ1234 · Σαρίδης Γ. · Δευ 2/11', detail: 'RT-1280' } });
  assert.equal(auditRows().length, 0);
});

test('need_token → 428 (the screen opens the list), stale_confirm → 422', async () => {
  on('POST', 'rpc/plan_delete', (u, b) => (b.p.confirm_token ? planReject('stale_confirm', '17') : planReject('need_token', '17')));
  let r = await callOpen('owner', 'POST', '/plan/delete', { nat_order_id: 17, reason: 'x' });
  assert.equal(r.status, 428, r.text);
  assert.deepEqual(r.json.error, { type: 'PLAN_RULE', code: 'need_token', message: 'Η πράξη θέλει επιβεβαίωση — δες πρώτα τη λίστα συνεπειών', detail: '17' });
  r = await callOpen('owner', 'POST', '/plan/delete', { nat_order_id: 17, reason: 'x', confirm_token: 'old' });
  assert.equal(r.status, 422);
  assert.equal(r.json.error.code, 'stale_confirm');
});

// 072b, owner question 7 = (b) (review R5, DB finding 6): PATCH /plan/rt/:id has a token only since 072b - the same
// mapping as plan_delete, pinned on this route too: no token → 428 (the screen opens the list), another → 422
test('072b: PATCH /plan/rt/:id need_token → 428, stale_confirm → 422; the token reaches p as sent', async () => {
  on('POST', 'rpc/plan_rt_update', (u, b) => (b.p.confirm_token ? planReject('stale_confirm', 'plan_rt_update') : planReject('need_token', 'plan_rt_update')));
  const stops = [{ stop_id: 3, planned_from: '2026-10-27T14:05:00+02:00', planned_to: '2026-10-27T14:20:00+02:00' }];
  let r = await callOpen('warehouse', 'PATCH', '/plan/rt/5', { stops });
  assert.equal(r.status, 428, r.text);
  assert.deepEqual(r.json.error, { type: 'PLAN_RULE', code: 'need_token', message: 'Η πράξη θέλει επιβεβαίωση — δες πρώτα τη λίστα συνεπειών', detail: 'plan_rt_update' });
  calls.length = 0;
  r = await callOpen('warehouse', 'PATCH', '/plan/rt/5', { stops, confirm_token: 'old' });
  assert.equal(r.status, 422, r.text);
  assert.equal(r.json.error.code, 'stale_confirm');
  assert.deepEqual(rpcCalls().map((c) => c.body), [{ p: { stops, confirm_token: 'old', rt_id: 5 }, p_actor: 'tester', p_role: 'warehouse' }]);
  // writes closed (as deployed): the same body is a 409 with zero DB calls, the token changes nothing
  calls.length = 0;
  r = await call('warehouse', 'PATCH', '/plan/rt/5', { stops, confirm_token: 'old' });
  assert.equal(r.status, 409, r.text);
  assert.deepEqual(r.json, WRITES_CLOSED);
  assert.equal(calls.length, 0);
});

// owner 26/10 («σε ένα βήμα»): a stop change that removes a handover AND sets a vehicle answers ONE list in its dry run,
// with a seg_vehicle line (the segment left and the vehicle it gets, the partner rate for every role - decision 41):
// it reaches every role as sent, never the amount_leak tripwire; the body (stops + set) reaches p as sent
test('072b one step: the dry run list with seg_vehicle reaches a role without money; stops and set ride in p together', async () => {
  const list = [{ kind: 'seg_removed', rt_id: 5, code: 'RT-1290', segment_id: 12, at: '2026-10-27T08:00:00Z', at_athens: '27/10 10:00',
                  place_note: 'Λαμία', reason: 'vehicle_breakdown' },
                { kind: 'seg_vehicle', rt_id: 5, segment_id: 11, trip_type: 'PARTNER', truck_id: null, trailer_id: null, driver_id: null,
                  partner_id: 7, partner_rate: 450 }];
  on('POST', 'rpc/plan_rt_update', () => json({ ok: true, op: 'plan_rt_update', dry_run: true, needs_confirm: true, confirm_token: 't',
    consequences: list, preview: { before: {}, after: {}, conflict: null } }));
  const body = { stops: [{ stop_id: 3, planned_from: '2026-10-27T14:05:00+02:00', planned_to: '2026-10-27T14:20:00+02:00' }],
                 set: { trip_type: 'PARTNER', partner_id: 7, partner_rate: 450 }, dry_run: true };
  for (const role of ['dispatcher', 'management', 'warehouse']) {
    calls.length = 0;
    const r = await call(role, 'PATCH', '/plan/rt/5', body);
    assert.equal(r.status, 200, `${role}: ${r.text}`);
    assert.deepEqual(r.json.consequences, list, role);
    assert.deepEqual(rpcCalls().map((c) => c.body), [{ p: { ...body, rt_id: 5 }, p_actor: 'tester', p_role: role }], role);
  }
});

// owner 26/10 (money): a handover to a NEW partner may lower the previous partner's rate in the same act - a line
// of the act's list (partner_rate: not an amount, decision 41, for every role that writes) under one token: the dry run
// reaches a role without money as sent, the execution without the token is 428, and the rate + token ride in p
test('072b previous partner rate: the partner_rate line reaches every role; need_token → 428; prev_partner_rate and the token in p', async () => {
  const list = [{ kind: 'partner_rate', rt_id: 5, segment_id: 11, partner_id: 7, partner: 'Συνεργάτης 1', rate_from: 300, rate_to: 250 }];
  on('POST', 'rpc/plan_seg_change', (u, b) => (b.p.dry_run
    ? json({ ok: true, op: 'plan_seg_change', dry_run: true, needs_confirm: true, confirm_token: 't', consequences: list,
             preview: { segments: [], warnings: [], conflict: null } })
    : planReject('need_token', 'plan_seg_change')));
  const body = { at: '2026-10-27T10:00:00+02:00', place_note: 'Λάρισα', reason: 'planned_truck', prev_partner_rate: 250,
                 vehicle: { trip_type: 'PARTNER', partner_id: 8, partner_rate: 200 } };
  for (const role of ['dispatcher', 'management', 'warehouse']) {
    const r = await call(role, 'POST', '/plan/rt/5/handover', { ...body, dry_run: true });
    assert.equal(r.status, 200, `${role}: ${r.text}`);
    assert.deepEqual(r.json.consequences, list, role);
  }
  calls.length = 0;
  const r = await callOpen('warehouse', 'POST', '/plan/rt/5/handover', { ...body, request_id: 'x' });
  assert.equal(r.status, 428, r.text);
  assert.equal(r.json.error.code, 'need_token');
  assert.deepEqual(rpcCalls().map((c) => c.body), [{ p: { ...body, request_id: 'x', rt_id: 5 }, p_actor: 'tester', p_role: 'warehouse' }]);
});

test('23P01 at the RPC\'s COMMIT (071b EXCLUDE) → 422 truck_busy / driver_busy', async () => {
  for (const [name, code] of [['rt_v2_truck_once', 'truck_busy'], ['rt_v2_driver_once', 'driver_busy']]) {
    routes.length = 0;
    on('POST', 'rpc/plan_rt_update', () => pgError(409, { code: '23P01', details: 'Key conflicts with existing key.', hint: null, message: `conflicting key value violates exclusion constraint "${name}"` }));
    const r = await callOpen('dispatcher', 'PATCH', '/plan/rt/5', { set: { truck_id: 2 } });
    assert.equal(r.status, 422, r.text);
    assert.equal(r.json.error.code, code);
  }
});

test('mapping of plan:vehicle_clear_use_clear (owner 25/10) → 422 PLAN_RULE with the owner\'s text, one RPC (what the DB refuses: rule cases B102-B113)', async () => {
  // the stub refuses every body: this pins the Worker's mapping only, never which change the DB refuses
  on('POST', 'rpc/plan_rt_update', () => planReject('vehicle_clear_use_clear', ''));
  for (const set of [{ truck_id: null }, { driver_id: null }, { trailer_id: null }, { trip_type: 'OWNED' }]) {
    calls.length = 0;
    const r = await callOpen('warehouse', 'PATCH', '/plan/rt/5', { set });
    assert.equal(r.status, 422, `${JSON.stringify(set)}: ${r.text}`);
    assert.deepEqual(r.json.error, { type: 'PLAN_RULE', code: 'vehicle_clear_use_clear', message: 'Για να βγει το όχημα, χρησιμοποίησε «Καθαρισμός ανάθεσης».' });
    assert.equal(rpcCalls().length, 1);
  }
});

test('072 missing in the DB (PostgREST 404 PGRST202) → 503 schema_behind, on reads and dry runs alike', async () => {
  const missing = () => pgError(404, { code: 'PGRST202', details: 'Searched for the function public.plan_board with parameters p_role, p_week', hint: null, message: 'Could not find the function public.plan_board(p_role, p_week) in the schema cache' });
  on('POST', 'rpc/plan_board', missing);
  on('POST', 'rpc/plan_delete', missing);
  for (const [method, p, body] of [['GET', '/plan/board?week=2026-10-10'], ['POST', '/plan/delete', { nat_order_id: 1, dry_run: true }]]) {
    const r = await call('owner', method, p, body);
    assert.equal(r.status, 503, `${p}: ${r.text}`);
    assert.deepEqual(r.json.error, { type: 'SCHEMA_BEHIND', code: 'schema_behind', message: 'Η βάση δεν έχει ακόμη το migration 072 (Εβδομαδιαίο Εθνικών) — ενημέρωσε τον Δημήτρη' });
  }
  // after a rollback of 072, until PostgREST reloads its cache, the call reaches Postgres: a 42883 naming the
  // RPC itself is the same «072 missing»; a 42883 of an inner function is a bug of 072 and stays the 500 path
  routes.length = 0;
  on('POST', 'rpc/plan_board', () => pgError(404, { code: '42883', details: null, hint: null, message: 'function plan_board(date, text) does not exist' }));
  let r = await call('owner', 'GET', '/plan/board?week=2026-10-10');
  assert.equal(r.status, 503, r.text);
  assert.equal(r.json.error.code, 'schema_behind');
  routes.length = 0;
  on('POST', 'rpc/plan_board', () => pgError(400, { code: '42883', details: null, hint: null, message: 'function plan_h_raise(text) does not exist' }));
  r = await call('owner', 'GET', '/plan/board?week=2026-10-10');
  assert.equal(r.status, 500, r.text);
  // the GRANT of PART 5 missing on the RPC itself (42501): named, never the retried 500
  routes.length = 0;
  on('POST', 'rpc/plan_board', () => pgError(401, { code: '42501', details: null, hint: null, message: 'permission denied for function plan_board' }));
  r = await call('owner', 'GET', '/plan/board?week=2026-10-10');
  assert.equal(r.status, 503, r.text);
  assert.deepEqual(r.json.error, { type: 'SCHEMA_BEHIND', code: 'db_grant', message: 'Η βάση δεν δίνει δικαίωμα κλήσης στο plan_board — ενημέρωσε τον Δημήτρη' });
});

test('another named DB constraint inside /plan/* → loud 422 naming it; an unnamed 23514 → 422 with the DB text', async () => {
  on('POST', 'rpc/plan_rt_update', () => pgError(400, { code: '23514', hint: null, details: null, message: 'new row for relation "ct_round_trips" violates check constraint "ct_round_trips_trip_type_check"' }));
  let r = await callOpen('owner', 'PATCH', '/plan/rt/5', { set: { trip_type: 'X' } });
  assert.equal(r.status, 422, r.text);
  assert.deepEqual(r.json.error, { type: 'PLAN_RULE', code: 'ct_round_trips_trip_type_check', message: 'Κανόνας βάσης ct_round_trips_trip_type_check' });
  routes.length = 0;
  on('POST', 'rpc/plan_orders_create', () => pgError(400, { code: '23514', hint: null, details: null, message: 'Δεν σημαίνεται τιμολογημένη χωρίς τιμή' }));
  r = await callOpen('owner', 'POST', '/plan/orders', { orders: [] });
  assert.equal(r.status, 422, r.text);
  assert.deepEqual(r.json.error, { type: 'PLAN_RULE', code: 'db_rule', message: 'Κανόνας βάσης: Δεν σημαίνεται τιμολογημένη χωρίς τιμή' });
});

test('anything else → 500 in the /plan/* shape naming the route (never a CF 1101, never {}); a write says it may have happened (422)', async () => {
  on('POST', 'rpc/plan_split_piece', () => new Response('<html>bad gateway</html>', { status: 502 }));
  let r = await callOpen('dispatcher', 'POST', '/plan/pieces/split', { piece_id: 4, parts: [] });
  // 422, never a 5xx: core/api.js _atRetry would send it twice more by itself (review of PR #90, finding 1)
  assert.equal(r.status, 422, r.text);
  // the link may have dropped AFTER the COMMIT: a write never says «not done» (αρχή 1, decision 44); the route is
  // named by its path (finding 12), never by its resource («POST /plan/split» does not exist)
  assert.deepEqual(r.json.error, { type: 'OUTCOME_UNKNOWN', code: 'plan_unknown', message: 'Η πράξη POST /plan/pieces/split μπορεί να αποθηκεύτηκε — έλεγξε πρώτα στο Εβδομαδιαίο Εθνικών αν φαίνεται, και μόνο αν λείπει ξαναπάτησε το ίδιο κουμπί· ενημέρωσε τον Δημήτρη' });
  // never «refresh» as the fix: a refresh closes the form, and with it its request_id (decision 44, review of PR #84)
  assert.ok(!/ανανέωσε/.test(r.json.error.message));
  routes.length = 0;
  on('POST', 'rpc/plan_delete', () => new Response('<html>bad gateway</html>', { status: 502 }));
  r = await call('owner', 'POST', '/plan/delete', { nat_order_id: 1, dry_run: true });
  assert.equal(r.status, 500, r.text);
  assert.equal(r.json.error.code, 'plan_failed', 'a dry run wrote nothing');
  routes.length = 0;
  on('POST', 'rpc/plan_board', () => new Response('not json', { status: 200 }));
  r = await call('owner', 'GET', '/plan/board?week=2026-10-10');
  assert.equal(r.status, 500);
  assert.equal(r.json.error.code, 'plan_failed');
});

test('a lost lock (40P01 / 40001 / 55P03) → 409 busy_retry; statement_timeout (57014) → 503 slow; never the 500 path; a read never speaks of writing', async () => {
  for (const code of ['40P01', '40001', '55P03']) {
    routes.length = 0;
    on('POST', 'rpc/plan_move_pieces', () => pgError(409, { code, hint: null, details: null, message: 'deadlock detected' }));
    const r = await callOpen('dispatcher', 'POST', '/plan/move', { from: { piece_ids: [1] }, target: { rt_id: 5, side: 'KATHODOS' } });
    assert.equal(r.status, 409, `${code}: ${r.text}`);
    // SERVER, as `slow`: transient, never the business-refusal family PLAN_RULE (finding 13)
    assert.deepEqual(r.json.error, { type: 'SERVER', code: 'busy_retry', message: 'Ταυτόχρονη αλλαγή από άλλον χρήστη — τίποτα δεν γράφτηκε· ξαναδοκίμασε' });
  }
  // a write's statement_timeout: rolled back, and its text says so (polish review 2 r2 m1)
  routes.length = 0;
  on('POST', 'rpc/plan_move_pieces', () => pgError(500, { code: '57014', hint: null, details: null, message: 'canceling statement due to statement timeout' }));
  const w = await callOpen('dispatcher', 'POST', '/plan/move', { from: { piece_ids: [1] }, target: { rt_id: 5, side: 'KATHODOS' } });
  assert.equal(w.status, 503, w.text);
  assert.deepEqual(w.json.error, { type: 'SERVER', code: 'slow', message: 'Η βάση άργησε να απαντήσει — τίποτα δεν γράφτηκε· ξαναδοκίμασε σε λίγο' });
  routes.length = 0;
  on('POST', 'rpc/plan_board', () => pgError(500, { code: '57014', hint: null, details: null, message: 'canceling statement due to statement timeout' }));
  const r = await call('owner', 'GET', '/plan/board?week=2026-10-10');
  assert.equal(r.status, 503, r.text);
  assert.equal(r.json.error.code, 'slow');
  // a read writes nothing: its text never speaks of writing (polish review 2 M2)
  assert.equal(r.json.error.message, 'Η βάση άργησε να απαντήσει — η πράξη GET /plan/board δεν ολοκληρώθηκε· ξαναδοκίμασε σε λίγο');
  routes.length = 0;
  on('POST', 'rpc/plan_board', () => pgError(409, { code: '40001', hint: null, details: null, message: 'could not serialize access due to concurrent update' }));
  const b = await call('owner', 'GET', '/plan/board?week=2026-10-10');
  assert.equal(b.status, 409, b.text);
  assert.deepEqual(b.json.error, { type: 'SERVER', code: 'busy_retry', message: 'Ταυτόχρονη αλλαγή από άλλον χρήστη — η πράξη GET /plan/board δεν ολοκληρώθηκε· ξαναδοκίμασε' });
});

// ───────────────────── amounts (decision 9: the DB cuts; the Worker trips) ─────────────────────
// decision 10: a payroll line carries its month, never «paid»
const WITH_AMOUNT = { ok: true, op: 'plan_move_pieces', dry_run: true, needs_confirm: true, confirm_token: 'tok',
  consequences: [{ kind: 'payroll_amount', rt_id: 5, dl_entry_id: 99, month: '2026-10', amount: 230 }] };
const WITHOUT_AMOUNT = { ...WITH_AMOUNT, consequences: [{ kind: 'payroll_amount', rt_id: 5, dl_entry_id: 99, month: '2026-10' }] };
// the move's dry run: an act every role has (decision 41), so the tripwire is tested for each of them
const MOVE_DRY = { from: { piece_ids: [4] }, target: { wait: true }, dry_run: true };

test('an amount is served to owner and accountant, never to dispatcher, management or warehouse (422 amount_leak, the number not in the body)', async () => {
  // a DB bug answering an amount to every role — the Worker must trip on it
  on('POST', 'rpc/plan_move_pieces', () => json(WITH_AMOUNT));
  let r;
  for (const role of ['owner', 'accountant']) {
    r = await call(role, 'POST', '/plan/move', MOVE_DRY);
    assert.equal(r.status, 200, `${role}: ${r.text}`);
    assert.equal(r.json.consequences[0].amount, 230);
  }
  for (const role of ['dispatcher', 'management', 'warehouse']) {
    r = await call(role, 'POST', '/plan/move', MOVE_DRY);
    assert.equal(r.status, 422, `${role}: ${r.text}`);
    assert.equal(r.json.error.code, 'amount_leak');
    assert.ok(!r.text.includes('230'), 'the number never leaves the Worker');
    assert.ok(!/"amount"/.test(r.text));
  }
  routes.length = 0;
  on('POST', 'rpc/plan_move_pieces', () => json(WITHOUT_AMOUNT));
  for (const role of ['dispatcher', 'management', 'warehouse']) {
    r = await call(role, 'POST', '/plan/move', MOVE_DRY);
    assert.equal(r.status, 200, `${role}: ${r.text}`);
    assert.ok(!/"amount"/.test(r.text), 'no amount key anywhere in the body');
    assert.equal(rpcCalls().at(-1).body.p_role, role, 'the role the DB cuts by');
  }
  // every money key the DB cuts trips it, not only `amount` (PLAN_MONEY_KEYS = plan_h_strip_amounts' list)
  for (const k of ['advance', 'expenses', 'invoice_number']) {
    routes.length = 0;
    on('POST', 'rpc/plan_move_pieces', () => json({ ...WITHOUT_AMOUNT, consequences: [{ kind: 'local_payroll', dl_entry_id: 1, [k]: 20 }] }));
    r = await call('warehouse', 'POST', '/plan/move', MOVE_DRY);
    assert.equal(r.status, 422, `${k}: ${r.text}`);
    assert.equal(r.json.error.code, 'amount_leak');
  }
});

// ───────────────────── the dry run's conflict speaks Greek (one source of texts) ─────────────────────
test('plan_rt_update dry run: preview.conflict gets its message from PLAN_RULE_TEXT / PLAN_CHECK_TEXT (F4 keeps no copy)', async () => {
  const preview = (conflict) => ({ ok: true, op: 'plan_rt_update', dry_run: true,
    preview: { before: {}, after: null, next_rt: null, vs_day: [], warnings: [], conflict } });
  on('POST', 'rpc/plan_rt_update', () => json(preview({ code: 'leg_order', sqlstate: '23514', detail: '31' })));
  let r = await call('dispatcher', 'PATCH', '/plan/rt/5', { stops: [], dry_run: true });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.preview.conflict, { code: 'leg_order', sqlstate: '23514', detail: '31',
    message: 'Η φόρτωση γίνεται πριν από την εκφόρτωση στο ίδιο δρομολόγιο' });
  routes.length = 0;
  on('POST', 'rpc/plan_rt_update', () => json(preview({ code: 'rt_v2_window', sqlstate: '23514', detail: null })));
  r = await call('dispatcher', 'PATCH', '/plan/rt/5', { dry_run: true });
  assert.equal(r.json.preview.conflict.message, 'Το δρομολόγιο θέλει ώρα αρχής πριν από την ώρα τέλους');
  routes.length = 0;
  on('POST', 'rpc/plan_rt_update', () => json(preview({ code: 'brand_new_rule', sqlstate: '23514', detail: null })));
  r = await call('dispatcher', 'PATCH', '/plan/rt/5', { dry_run: true });
  assert.equal(r.json.preview.conflict.message, 'Κανόνας βάσης brand_new_rule', 'a rule the texts do not know is still named');
  routes.length = 0;
  on('POST', 'rpc/plan_rt_update', () => json(preview(null)));
  r = await call('dispatcher', 'PATCH', '/plan/rt/5', { dry_run: true });
  assert.equal(r.json.preview.conflict, null, 'no conflict: untouched');
});

// 072b: the three handover previews carry preview.conflict in the same shape (review R1 finding 7: the removal's
// preview runs the busy check) and get the same Greek, through the same one table
test('072b dry runs: preview.conflict of handover, correction and removal get their message; a refused 072b CHECK is Greek', async () => {
  const conflict = { code: 'truck_busy', sqlstate: '23514', detail: 'RT-1290' };
  on('POST', 'rpc/plan_seg_change', () => json({ ok: true, op: 'plan_seg_change', dry_run: true, preview: { segments: null, warnings: [], conflict } }));
  on('POST', 'rpc/plan_seg_fix', () => json({ ok: true, op: 'plan_seg_fix', dry_run: true, preview: { segments: null, warnings: [], conflict } }));
  on('POST', 'rpc/plan_seg_remove', () => json({ ok: true, op: 'plan_seg_remove', dry_run: true, needs_confirm: false, confirm_token: 't',
    consequences: [], preview: { segments: null, warnings: [], conflict } }));
  for (const [method, p, body] of [['POST', '/plan/rt/5/handover', { dry_run: true }], ['PATCH', '/plan/segments/9', { set: {}, dry_run: true }],
    ['POST', '/plan/segments/9/remove', { dry_run: true }]]) {
    const r = await call('dispatcher', method, p, body);
    assert.equal(r.status, 200, `${p}: ${r.text}`);
    assert.equal(r.json.preview.conflict.message, 'Το φορτηγό είναι ήδη σε άλλο δρομολόγιο εκείνες τις ώρες', p);
  }
  // the reason's value is 072b's CHECK (one list): «Άλλο» without its note is a 422 in Greek, never the 500 path
  routes.length = 0;
  on('POST', 'rpc/plan_seg_change', () => pgError(400, { code: '23514', hint: null, details: null,
    message: 'new row for relation "rt_vehicle_segments" violates check constraint "seg_other_note"' }));
  const r = await callOpen('warehouse', 'POST', '/plan/rt/5/handover', { request_id: 'x', reason: 'other' });
  assert.equal(r.status, 422, r.text);
  assert.deepEqual(r.json.error, { type: 'PLAN_RULE', code: 'seg_other_note', message: 'Με λόγο «Άλλο» η σημείωση είναι υποχρεωτική' });
});

// Fix round 1 of the handover Worker review: the removal's list carries the payroll and cost amounts in full
// (072b plan_h_seg_consequences, cut by role only in plan_h_confirm), and dispatcher - a role without money -
// is allowed on that route. The tripwire is generic today; this pins it per 072b route, so a route-specific
// bypass (e.g. skipping plan_seg_*) fails here instead of passing a suite that only tested /plan/move.
test('072b dry runs: an amount trips amount_leak for dispatcher, management and warehouse; owner and accountant get it; dry_run must be the boolean true', async () => {
  const leak = (op) => () => json({ ok: true, op, dry_run: true, needs_confirm: true, confirm_token: 't',
    consequences: [{ kind: 'payroll_amount', rt_id: 5, dl_entry_id: 99, driver_id: 3, amount: 230, advance: 50, expenses: 20 },
      { kind: 'costs', rt_id: 5, pay_source: 'company', count: 2, amount: 412 }],
    preview: { segments: null, warnings: [], conflict: null } });
  on('POST', 'rpc/plan_seg_change', leak('plan_seg_change'));
  on('POST', 'rpc/plan_seg_fix', leak('plan_seg_fix'));
  on('POST', 'rpc/plan_seg_remove', leak('plan_seg_remove'));
  const ROUTES = [['POST', '/plan/rt/5/handover', { dry_run: true }, ['dispatcher', 'management', 'warehouse']],
    ['PATCH', '/plan/segments/9', { set: {}, dry_run: true }, ['dispatcher', 'management', 'warehouse']],
    // the removal: owner + dispatcher only (decision 41 (b)), so dispatcher is the one role to trip on it
    ['POST', '/plan/segments/9/remove', { dry_run: true }, ['dispatcher']]];
  for (const [method, p, body, noMoney] of ROUTES) {
    for (const role of noMoney) {
      calls.length = 0;
      const r = await call(role, method, p, body);
      // 422 since the review of PR #90 (finding 1): a status the legacy _atRetry never retries
      assert.equal(r.status, 422, `${role} ${p}: ${r.text}`);
      assert.equal(r.json.error.code, 'amount_leak', `${role} ${p}`);
      assert.equal(r.json.error.message, 'Η απάντηση της βάσης είχε ποσά για ρόλο χωρίς δικαίωμα — δεν στάλθηκε· ενημέρωσε τον Δημήτρη', `${role} ${p}: a dry run wrote nothing`);
      assert.ok(!/230|412/.test(r.text), `${role} ${p}: the number never leaves the Worker`);
      assert.equal(rpcCalls().length, 1, `${role} ${p}: the tripwire runs on the DB's answer`);
    }
    const r = await call('owner', method, p, body);
    assert.equal(r.status, 200, `owner ${p}: ${r.text}`);
    assert.equal(r.json.consequences[0].amount, 230, `owner ${p}`);
  }
  const r = await call('accountant', 'PATCH', '/plan/segments/9', { set: {}, dry_run: true });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.consequences[1].amount, 412);
  // strictly the boolean true on the 072b routes too (the same rule as /plan/delete): anything else is a write, closed
  for (const [method, p, body] of ROUTES) {
    for (const v of ['true', 1, 'yes']) {
      calls.length = 0;
      const w = await call('owner', method, p, { ...body, dry_run: v });
      assert.equal(w.status, 409, `${p} dry_run ${JSON.stringify(v)}: ${w.text}`);
      assert.equal(w.json.error.code, 'writes_closed', p);
      assert.equal(calls.length, 0, `${p} dry_run ${JSON.stringify(v)}: zero DB calls`);
    }
  }
});

// H-22 (review R2 of the handover plan, DB finding 5): a 503 names the migration that brings the RPC - after a
// rollback of 072b alone (or a deploy before it) «072 is missing» would be false; 072's routes keep 072
test('schema_behind names 072b on the three handover routes and 072 elsewhere; seg_outside is Greek with its detail', async () => {
  const missing = (fn) => () => pgError(404, { code: 'PGRST202', details: null, hint: null, message: `Could not find the function public.${fn}(p, p_actor, p_role) in the schema cache` });
  for (const fn of ['plan_seg_change', 'plan_seg_fix', 'plan_seg_remove', 'plan_rt_update']) on('POST', `rpc/${fn}`, missing(fn));
  for (const [method, p, body, mig] of [['POST', '/plan/rt/5/handover', { dry_run: true }, '072b'], ['PATCH', '/plan/segments/9', { set: {}, dry_run: true }, '072b'],
    ['POST', '/plan/segments/9/remove', { dry_run: true }, '072b'], ['PATCH', '/plan/rt/5', { set: {}, dry_run: true }, '072']]) {
    const r = await call('owner', method, p, body);
    assert.equal(r.status, 503, `${p}: ${r.text}`);
    assert.deepEqual(r.json.error, { type: 'SCHEMA_BEHIND', code: 'schema_behind', message: `Η βάση δεν έχει ακόμη το migration ${mig} (Εβδομαδιαίο Εθνικών) — ενημέρωσε τον Δημήτρη` }, p);
  }
  // PLAN_ROUTES is not exported: read the deployed source (one source), as plan-contract does
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(SRC_PATH, 'utf8').match(/var PLAN_ROUTES = \[[\s\S]*?\n\];\n/)[0];
  assert.deepEqual([...src.matchAll(/rpc: "(plan_\w+)"[^\n]*migration: "(\w+)"/g)].map((m) => [m[1], m[2]]),
    [['plan_config_read', '074a'], ['plan_lookups', '074a'], ['plan_nat_state', '074a'], ['plan_activity', '074a'],
      ['plan_order_read', '077'], ['plan_seg_change', '072b'], ['plan_seg_fix', '072b'], ['plan_seg_remove', '072b'],
      ['plan_transfer', '099'], ['plan_drafts_read', '102'], ['plan_draft_history', '102'], ['plan_draft_create', '102'],
      ['plan_draft_move', '102'], ['plan_draft_update', '102'], ['plan_draft_pieces', '102'], ['plan_draft_delete', '102'],
      ['plan_draft_realize', '102'], ['plan_loads_read', '121'], ['plan_board_send', '121'],
      ['plan_board_apply', '123'], ['plan_board_unjoin', '124'], ['plan_board_local_assign', '127']],
    'only the four 074a reads (F5), the 077 order read, the three handover routes, the transfer (099) and the eight draft routes (102), the load board two (121), its loads (123), the undo of a join (124) and the local driver (127) name another migration');
  // the Move that would narrow a cycle past a handover with the list bypassed: 422, the RT and the time in brackets
  routes.length = 0;
  on('POST', 'rpc/plan_move_pieces', () => planReject('seg_outside', 'RT-1290 26/10 09:00'));
  const r = await callOpen('warehouse', 'POST', '/plan/move', { from: { piece_ids: [4] }, target: { wait: true } });
  assert.equal(r.status, 422, r.text);
  assert.deepEqual(r.json.error, { type: 'PLAN_RULE', code: 'seg_outside',
    message: 'Η πράξη θα άφηνε μια αλλαγή οχήματος έξω από τις ώρες του δρομολογίου — μετακίνησε ή αφαίρεσε πρώτα την αλλαγή', detail: 'RT-1290 26/10 09:00' });
});

// ───────────────────── the older paths ─────────────────────
test('PATCH /costs/rt/:id on a v5 cycle (model 2) → 409 in Greek, no PATCH; a v1 cycle is patched as today', async () => {
  on('GET', 'ct_round_trips', (u) => json([{ id: Number(u.searchParams.get('id').slice(3)), model: u.searchParams.get('id') === 'eq.5' ? 2 : 1, status: 'planned', date_start: '2026-10-12' }]));
  on('PATCH', 'ct_round_trips', (u, b) => json([{ id: 7, model: 1, ...b }]));
  let r = await call('dispatcher', 'PATCH', '/costs/rt/5', { date_start: '2026-10-13' });
  assert.equal(r.status, 409, r.text);
  assert.deepEqual(r.json, { error: 'Ο κύκλος ανήκει στο Εβδομαδιαίο Εθνικών — αλλάζει μόνο από εκεί' });
  assert.equal(calls.filter((c) => c.method === 'PATCH').length, 0);
  assert.equal(auditRows().length, 0);
  calls.length = 0;
  r = await call('dispatcher', 'PATCH', '/costs/rt/7', { date_start: '2026-10-13' });
  assert.equal(r.status, 200, r.text);
  assert.equal(calls.filter((c) => c.method === 'PATCH' && c.table === 'ct_round_trips').length, 1);
  assert.equal(auditRows().length, 1);
});

test('facade PATCH ORDER STOPS refused by a plan: rule (bridge stop, 071) → 422; since 111 «Via Hub» and the stop hours are the desk\'s inputs (owner 8/11)', async () => {
  const STOPS = '/v0/appTEST/tblaeY5QOHAS1gyE8';
  on('GET', 'order_stops', (u) => (u.searchParams.get('select') === '*' ? json([{ id: 31, legacy_id: 'recSTOP1', pallets: 20, via_hub: null }]) : null));
  on('PATCH', 'order_stops', (u, b) => {
    if (b.pallets === 19) return planReject('pieces_sum', '12:19<>20');
    if (b.via_hub === true && b.notes === 'national') return pgError(400, { code: '23514', hint: null, details: null, message: 'new row for relation "order_stops" violates check constraint "order_stops_via_hub_intl"' });
    if (b.time_from === '8:00') return pgError(400, { code: '23514', hint: null, details: null, message: 'new row for relation "order_stops" violates check constraint "order_stops_time_from_fmt"' });
    return json([{ id: 31, legacy_id: 'recSTOP1', pallets: 20, ...b }]);
  });
  let r = await call('dispatcher', 'PATCH', `${STOPS}/recSTOP1`, { fields: { Pallets: 19 } });
  assert.equal(r.status, 422, r.text);
  assert.deepEqual(r.json, { error: { type: 'PLAN_RULE', code: 'pieces_sum', message: 'Τα κομμάτια δεν αθροίζουν στις παλέτες της αποστολής' } });
  // 111: «Via Hub» true / false / null and «Time From» / «Time To» reach the row as written (never dropped with a 200)
  for (const [fields, want] of [[{ 'Via Hub': true }, { via_hub: true }], [{ 'Via Hub': false }, { via_hub: false }],
    [{ 'Via Hub': null }, { via_hub: null }], [{ 'Time From': '08:00', 'Time To': '14:30' }, { time_from: '08:00', time_to: '14:30' }],
    [{ 'Time From': null, 'Time To': null }, { time_from: null, time_to: null }]]) {
    calls.length = 0;
    r = await call('dispatcher', 'PATCH', `${STOPS}/recSTOP1`, { fields });
    assert.equal(r.status, 200, `${JSON.stringify(fields)}: ${r.text}`);
    const w = calls.find((c) => c.method === 'PATCH');
    assert.ok(w, 'a PATCH reached the base');
    for (const [col, v] of Object.entries(want)) assert.equal(w.body[col], v, `${col} written as sent`);
  }
  // the base's refusals reach the screen in Greek, named: a tick on a national stop, an hour not HH:MM
  r = await call('dispatcher', 'PATCH', `${STOPS}/recSTOP1`, { fields: { 'Via Hub': true, Notes: 'national' } });
  assert.equal(r.status, 422, r.text);
  assert.equal(r.json.error.message, 'Το «μέσω Βέροιας» υπάρχει μόνο σε στάση διεθνούς παραγγελίας');
  r = await call('dispatcher', 'PATCH', `${STOPS}/recSTOP1`, { fields: { 'Time From': '8:00' } });
  assert.equal(r.status, 422, r.text);
  assert.equal(r.json.error.message, 'Ώρα σε μορφή ΩΩ:ΛΛ (π.χ. 07:00)');
  // the roles are as before 111: whoever may PATCH a stop may write it (the accountant too - she already PATCHes
  // orders, Veroia Switch included)
  r = await call('accountant', 'PATCH', `${STOPS}/recSTOP1`, { fields: { 'Pallets Exchanged': 3, 'Via Hub': false } });
  assert.equal(r.status, 200, r.text);
  // a Worker on a base without 111: said by name (111_missing), never a bare 500
  routes.length = 0;
  on('GET', 'order_stops', (u) => (u.searchParams.get('select') === '*' ? json([{ id: 31, legacy_id: 'recSTOP1', pallets: 20, via_hub: null }]) : null));
  on('PATCH', 'order_stops', (u, b) => (b.time_from !== undefined
    ? pgError(400, { code: 'PGRST204', hint: null, details: null, message: "Could not find the 'time_from' column of 'order_stops' in the schema cache" })
    : pgError(400, { code: '23502', hint: null, details: null, message: 'null value in column "via_hub" of relation "order_stops" violates not-null constraint' })));
  for (const fields of [{ 'Time From': '08:00' }, { 'Via Hub': null }]) {
    r = await call('dispatcher', 'PATCH', `${STOPS}/recSTOP1`, { fields });
    assert.equal(r.status, 422, r.text);
    assert.equal(r.json.error.code, '111_missing', JSON.stringify(fields));
    assert.match(r.json.error.message, /migration 111/);
  }
  // and it is still read by every path (NULL = the field is absent, facade trap 2)
  r = await call('dispatcher', 'GET', `${STOPS}/recSTOP1`);
  assert.equal(r.status, 200, r.text);
  assert.ok(!('Via Hub' in r.json.fields), 'NULL is not a field');
});

test('113: «Load Seq» reaches order_stops.load_seq as written and is read back; a base without 113 is said by name (113_missing)', async () => {
  const STOPS = '/v0/appTEST/tblaeY5QOHAS1gyE8';
  on('GET', 'order_stops', (u) => (u.searchParams.get('select') === '*' ? json([{ id: 31, legacy_id: 'recSTOP1', pallets: 20, load_seq: 2 }]) : null));
  on('PATCH', 'order_stops', (u, b) => {
    if (b.load_seq === 0) return pgError(400, { code: '23514', hint: null, details: null, message: 'new row for relation "order_stops" violates check constraint "order_stops_load_seq_pos"' });
    return json([{ id: 31, legacy_id: 'recSTOP1', pallets: 20, ...b }]);
  });
  for (const v of [3, null]) {
    calls.length = 0;
    const r = await call('dispatcher', 'PATCH', `${STOPS}/recSTOP1`, { fields: { 'Load Seq': v } });
    assert.equal(r.status, 200, r.text);
    const w = calls.find((c) => c.method === 'PATCH');
    assert.ok(w, 'a PATCH reached the base');
    assert.equal(w.body.load_seq, v, 'load_seq written as sent, never dropped with a 200');
    if (v !== null) assert.equal(r.json.fields['Load Seq'], v, 'the answer carries it back');
  }
  let r = await call('dispatcher', 'GET', `${STOPS}/recSTOP1`);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.fields['Load Seq'], 2, 'read back on a plain GET');
  r = await call('dispatcher', 'PATCH', `${STOPS}/recSTOP1`, { fields: { 'Load Seq': 0 } });
  assert.equal(r.status, 422, r.text);
  assert.equal(r.json.error.message, 'Η σειρά σημείου στο groupage ξεκινά από 1 και μπαίνει μόνο σε σημείο διεθνούς παραγγελίας');
  // a Worker on a base without 113
  routes.length = 0;
  on('GET', 'order_stops', (u) => (u.searchParams.get('select') === '*' ? json([{ id: 31, legacy_id: 'recSTOP1', pallets: 20 }]) : null));
  on('PATCH', 'order_stops', () => pgError(400, { code: 'PGRST204', hint: null, details: null, message: "Could not find the 'load_seq' column of 'order_stops' in the schema cache" }));
  r = await call('dispatcher', 'PATCH', `${STOPS}/recSTOP1`, { fields: { 'Load Seq': 1 } });
  assert.equal(r.status, 422, r.text);
  assert.equal(r.json.error.code, '113_missing');
  assert.match(r.json.error.message, /migration 113/);
  assert.doesNotMatch(r.json.error.message, /rec[A-Za-z0-9]{5,}|RT-\d/);
});

// ───────────────────── K1 review r1: what a write's failure says ─────────────────────
test('a write the DB answered with an unmapped SQLSTATE rolled back → 500 plan_failed «δεν ολοκληρώθηκε», never plan_unknown', async () => {
  // 22P02 / 23502 moved to the 422 bad_input test below (finding 5); a class-22 fault of 072 itself stays here (r2 finding 2);
  // 22023 moved too (r3 finding 5): 072 catches it as input in six RPCs, so the other seven answer it the same way
  for (const pg of [{ code: '42883', message: 'function public.plan_h_missing(bigint) does not exist' },
    { code: '22012', message: 'division by zero' }, { code: '22004', message: 'null value not allowed' },
    { code: '22001', message: 'value too long for type character varying(20)' },
    { code: 'P0001', message: 'raise without a plan: hint' },
    // polish review 2 r2 m1: idle-in-transaction fires only while the session is idle, before any COMMIT
    { code: '25P03', message: 'terminating connection due to idle-in-transaction timeout' }]) {
    routes.length = 0;
    on('POST', 'rpc/plan_move_pieces', () => pgError(400, { ...pg, hint: null, details: null }));
    calls.length = 0;
    const r = await callOpen('dispatcher', 'POST', '/plan/move', { from: { piece_ids: [1] }, target: { rt_id: 5, side: 'KATHODOS' } });
    assert.equal(r.status, 500, `${pg.code}: ${r.text}`);
    assert.deepEqual(r.json.error, { type: 'SERVER', code: 'plan_failed', message: 'Η πράξη POST /plan/move δεν ολοκληρώθηκε — ενημέρωσε τον Δημήτρη' }, pg.code);
    assert.equal(rpcCalls().length, 1, `${pg.code}: one RPC, never a second`);
  }
});

test('amount_leak after a write says the act was kept and must not be pressed again; a dry run keeps the plain text', async () => {
  on('POST', 'rpc/plan_move_pieces', () => json({ ...WITH_AMOUNT, dry_run: false, needs_confirm: undefined }));
  let r = await callOpen('warehouse', 'POST', '/plan/move', { from: { piece_ids: [4] }, target: { wait: true } });
  // the COMMIT is done: a status the legacy client never sends again (finding 1), one RPC
  assert.equal(r.status, 422, r.text);
  assert.equal(r.json.error.code, 'amount_leak');
  assert.equal(rpcCalls().length, 1);
  assert.match(r.json.error.message, /^Η πράξη αποθηκεύτηκε, .*μην την ξαναπατήσεις/);
  assert.ok(!r.text.includes('230'), 'the number never leaves the Worker');
  r = await call('warehouse', 'POST', '/plan/move', MOVE_DRY);
  assert.equal(r.status, 422, r.text);
  assert.equal(r.json.error.message, 'Η απάντηση της βάσης είχε ποσά για ρόλο χωρίς δικαίωμα — δεν στάλθηκε· ενημέρωσε τον Δημήτρη');
});

// ───────────────────── K1 review r2: a lost answer with a JSON body; the preview's code ─────────────────────
test('a write answered by a JSON body without a SQLSTATE (gateway 502 / 504, PGRST000), class 08, a FATAL (57P, 25P04) or a class a PANIC carries (58, XX) → plan_unknown; a dry run → plan_failed', async () => {
  const LOST = [[502, { message: 'An invalid response was received from the upstream server' }],
    [504, { message: 'The upstream server is timing out' }],
    [503, { code: 'PGRST000', details: 'connection to server failed', hint: null, message: 'Could not connect with the database' }],
    [500, { code: '08006', details: null, hint: null, message: 'could not send data to client: Broken pipe' }],
    // polish review I1: these FATAL terminations can follow the COMMIT, so they prove no rollback
    [503, { code: '57P01', details: null, hint: null, message: 'terminating connection due to administrator command' }],
    [503, { code: '57P02', details: null, hint: null, message: 'terminating connection because of crash of another server process' }],
    // polish review 2 M1: transaction_timeout (PG 17) is FATAL as well
    [503, { code: '25P04', details: null, hint: null, message: 'terminating connection due to transaction timeout' }],
    // polish review 2 r2 m3: PostgREST forwards no severity, and these PANICs can follow the commit record
    [500, { code: '58030', details: null, hint: null, message: 'could not fsync file "pg_wal/000000010000000000000001": Input/output error' }],
    [500, { code: 'XX000', details: null, hint: null, message: 'cannot abort transaction 1234, it was already committed' }]];
  for (const [status, body] of LOST) {
    routes.length = 0;
    on('POST', 'rpc/plan_move_pieces', () => pgError(status, body));
    calls.length = 0;
    let r = await callOpen('dispatcher', 'POST', '/plan/move', { from: { piece_ids: [1] }, target: { rt_id: 5, side: 'KATHODOS' } });
    assert.equal(r.status, 422, `${status} ${body.code || ''}: ${r.text}`);
    assert.equal(r.json.error.type, 'OUTCOME_UNKNOWN');
    // the COMMIT may have happened before the link dropped: never «δεν ολοκληρώθηκε» (decision 44, αρχή 1)
    assert.equal(r.json.error.code, 'plan_unknown', `${status} ${body.code || ''}`);
    assert.equal(rpcCalls().length, 1, `${status}: one RPC, never a second`);
    r = await call('dispatcher', 'POST', '/plan/move', MOVE_DRY);
    assert.equal(r.json.error.code, 'plan_failed', `${status}: a dry run wrote nothing`);
  }
});

test('plan_rt_update dry run: a constraint with a 072 code of its own is previewed under that code and text, as its execution answers', async () => {
  const preview = (conflict) => ({ ok: true, op: 'plan_rt_update', dry_run: true,
    preview: { before: {}, after: null, next_rt: null, vs_day: [], warnings: [], conflict } });
  for (const [name, sqlstate, code] of [['rt_v2_truck_once', '23P01', 'truck_busy'], ['rt_v2_driver_once', '23P01', 'driver_busy'],
    ['local_moves_nat_loading_once', '23505', 'local_exists']]) {
    routes.length = 0;
    const message = sqlstate === '23P01' ? `conflicting key value violates exclusion constraint "${name}"`
      : `duplicate key value violates unique constraint "${name}"`;
    on('POST', 'rpc/plan_rt_update', (u, b) => (b.p.dry_run === true ? json(preview({ code: name, sqlstate, detail: null }))
      : pgError(409, { code: sqlstate, details: null, hint: null, message })));
    const exec = await callOpen('dispatcher', 'PATCH', '/plan/rt/5', { set: { truck_id: 2 } });
    assert.equal(exec.status, 422, `${name}: ${exec.text}`);
    assert.equal(exec.json.error.code, code, name);
    const dry = await call('dispatcher', 'PATCH', '/plan/rt/5', { set: { truck_id: 2 }, dry_run: true });
    assert.equal(dry.status, 200, `${name}: ${dry.text}`);
    assert.deepEqual(dry.json.preview.conflict, { code, sqlstate, detail: null, message: exec.json.error.message }, name);
  }
});

// ───────────────────── K1 review r3 m1: an answer that proves the RPC never ran ─────────────────────
test('a write the gateway refused (401 / 403, any body) or PostgREST never ran (PGRST003) → 503 «δεν αποθηκεύτηκε», never plan_unknown; a read → «δεν εκτελέστηκε»', async () => {
  const NOT_RUN = [
    [401, { message: 'Invalid API key' }, 'db_refused'],
    [401, { code: 'PGRST301', details: null, hint: null, message: 'JWSError (CompactDecodeError Invalid number of parts: Expected 3 parts; got 1)' }, 'db_refused'],
    [403, { message: 'Forbidden' }, 'db_refused'],
    [403, '<html><body>403 Forbidden</body></html>', 'db_refused'],
    [504, { code: 'PGRST003', details: null, hint: null, message: 'Timed out acquiring connection from connection pool.' }, 'slow']];
  for (const [status, body, code] of NOT_RUN) {
    const label = `${status} ${typeof body === 'string' ? 'page' : body.code || body.message}`;
    routes.length = 0;
    on('POST', 'rpc/plan_move_pieces', () => pgError(status, body));
    calls.length = 0;
    let r = await callOpen('dispatcher', 'POST', '/plan/move', { from: { piece_ids: [1] }, target: { rt_id: 5, side: 'KATHODOS' } });
    assert.equal(r.status, 503, `${label}: ${r.text}`);
    assert.equal(r.json.error.code, code, label);
    assert.equal(r.json.error.message, code === 'slow'
      ? 'Η βάση δεν είχε ελεύθερη σύνδεση — τίποτα δεν αποθηκεύτηκε· ξαναδοκίμασε σε λίγο'
      : `Η βάση αρνήθηκε την κλήση (${status}) — η πράξη POST /plan/move δεν αποθηκεύτηκε· ενημέρωσε τον Δημήτρη`, label);
    assert.equal(rpcCalls().length, 1, `${label}: one RPC, never a second`);
    r = await call('dispatcher', 'POST', '/plan/move', MOVE_DRY);
    assert.equal(r.json.error.code, code, `${label}: a dry run says the same`);
    // a read saves nothing: the same code, a text that never says «αποθηκεύτηκε» (polish review m1)
    routes.length = 0;
    on('POST', 'rpc/plan_board', () => pgError(status, body));
    r = await call('dispatcher', 'GET', '/plan/board?week=2026-10-10');
    assert.equal(r.status, 503, `${label} read: ${r.text}`);
    assert.equal(r.json.error.code, code, `${label} read`);
    assert.equal(r.json.error.message, code === 'slow'
      ? 'Η βάση δεν είχε ελεύθερη σύνδεση — η πράξη GET /plan/board δεν εκτελέστηκε· ξαναδοκίμασε σε λίγο'
      : `Η βάση αρνήθηκε την κλήση (${status}) — η πράξη GET /plan/board δεν εκτελέστηκε· ενημέρωσε τον Δημήτρη`, `${label} read`);
  }
  // a 403 that carries a real SQLSTATE stays with it: an inner 42501 rolled back (plan_failed), the RPC's own is db_grant
  routes.length = 0;
  on('POST', 'rpc/plan_move_pieces', () => pgError(403, { code: '42501', details: null, hint: null, message: 'permission denied for table piece_legs' }));
  const r = await callOpen('dispatcher', 'POST', '/plan/move', { from: { piece_ids: [1] }, target: { rt_id: 5, side: 'KATHODOS' } });
  assert.equal(r.status, 500, r.text);
  assert.equal(r.json.error.code, 'plan_failed');
});

// ───────────────────── review of PR #90 (Worker 39842d18), round 1 ─────────────────────
// finding 1, the Worker's side of the pin (the client's side: tests/api-plan-no-resend.test.mjs): the status of
// an answer whose write may be kept is one core/api.js _atRetry answers at once, never sends again by itself.
test('finding 1: plan_unknown / amount_leak use a status the legacy _atRetry never retries (read from core/api.js)', async () => {
  const { readFileSync } = await import('node:fs');
  const api = readFileSync(path.resolve(HERE, '../../core/api.js'), 'utf8');
  const noRetry = /if \(res\.status === 400 \|\| res\.status === 422\) \{[\s\S]*?_e\._noRetry = true;/.exec(api);
  assert.ok(noRetry, 'core/api.js: the 400/422 branch that throws _noRetry is gone — PLAN_NO_RESEND must follow it');
  const src = readFileSync(SRC_PATH, 'utf8');
  assert.equal((src.match(/^var PLAN_NO_RESEND = (\d+);$/m) || [])[1], '422');
  for (const code of ['plan_unknown', 'amount_leak']) {
    assert.ok(new RegExp(`planError\\(PLAN_NO_RESEND, "[A-Z_]+", "${code}"`).test(src), `${code} answers PLAN_NO_RESEND`);
    assert.ok(!new RegExp(`planError\\(5\\d\\d, "[A-Z_]+", "${code}"`).test(src), `${code} never a 5xx`);
  }
});

test('finding 5 (narrowed in r2 finding 2): input the DB cannot take → 422 bad_input with the SQLSTATE and «ενημέρωσε τον Δημήτρη», one RPC; on a read → 500 plan_failed', async () => {
  for (const pg of [{ code: '22P02', message: 'invalid input syntax for type bigint: "abc"' },
    { code: '22003', message: 'value "99999999999" is out of range for type integer' },
    { code: '22007', message: 'invalid input syntax for type timestamp with time zone: "x"' },
    { code: '22008', message: 'date/time field value out of range: "2026-13-45"' },
    { code: '22023', message: 'cannot extract elements from a scalar' },
    { code: '23502', message: 'null value in column "rt_id" violates not-null constraint' }]) {
    routes.length = 0;
    on('POST', 'rpc/plan_move_pieces', () => pgError(400, { ...pg, hint: null, details: null }));
    calls.length = 0;
    let r = await callOpen('dispatcher', 'POST', '/plan/move', { from: { piece_ids: [1] }, target: { rt_id: 5, side: 'KATHODOS' } });
    assert.equal(r.status, 422, `${pg.code}: ${r.text}`);
    assert.deepEqual(r.json.error, { type: 'BAD_REQUEST', code: 'bad_input', message: `Το αίτημα δεν έχει τη μορφή που περιμένει η βάση — ανανέωσε τη σελίδα· αν ξανασυμβεί, ενημέρωσε τον Δημήτρη (${pg.code})` }, pg.code);
    assert.equal(rpcCalls().length, 1, `${pg.code}: one RPC`);
    // a read's arguments are the Worker's own (checked before the DB): the same SQLSTATE there is a fault of 072
    routes.length = 0;
    on('POST', 'rpc/plan_board', () => pgError(400, { ...pg, hint: null, details: null }));
    r = await call('owner', 'GET', '/plan/board?week=2026-10-10');
    assert.equal(r.status, 500, `${pg.code} read: ${r.text}`);
    assert.deepEqual(r.json.error, { type: 'SERVER', code: 'plan_failed', message: 'Η πράξη GET /plan/board δεν ολοκληρώθηκε — ενημέρωσε τον Δημήτρη' }, pg.code);
  }
  // a plan: hint on a class-22 SQLSTATE is still the rule it names (the hint is the marker, whatever SQLSTATE)
  routes.length = 0;
  on('POST', 'rpc/plan_move_pieces', () => planReject('parts_sum', '4', '22023'));
  const r = await callOpen('dispatcher', 'POST', '/plan/move', { from: { piece_ids: [1] }, target: { wait: true } });
  assert.equal(r.json.error.code, 'parts_sum');
});

// Review r4 of PR #90, finding 1: ONE type for every bad_input inside /plan/*, whatever the RPC and whatever the
// detail. The fixtures are what 072 really sends: plan_rt_update catches its input casts as plan:bad_input 'body'
// (072_plan_functions.sql l.1611-1631), plan_move_pieces catches the same SQLSTATEs per statement as
// plan:bad_input '<SQLSTATE>' (l.1263-1266), and 'target.side' is a structural one (l.249). rt_update raises its
// bad_input BEFORE its dry-run block (l.1713), so a dry run answers the same error, never a preview.conflict.
test('r4 finding 1: every plan:bad_input → 422 BAD_REQUEST bad_input «ενημέρωσε τον Δημήτρη (<detail>)», whichever RPC, dry run too', async () => {
  const TEXT = 'Το αίτημα δεν έχει τη μορφή που περιμένει η βάση — ανανέωσε τη σελίδα· αν ξανασυμβεί, ενημέρωσε τον Δημήτρη';
  const MOVE = { from: { piece_ids: [1] }, target: { rt_id: 5, side: 'KATHODOS' } };
  const cases = [
    ['rpc/plan_rt_update', 'body', () => callOpen('dispatcher', 'PATCH', '/plan/rt/5', { set: { truck_id: 2 } })],
    ['rpc/plan_rt_update', 'body', () => call('dispatcher', 'PATCH', '/plan/rt/5', { set: { truck_id: 2 }, dry_run: true })],
    ['rpc/plan_move_pieces', '22P02', () => callOpen('dispatcher', 'POST', '/plan/move', MOVE)],
    ['rpc/plan_move_pieces', '22023', () => callOpen('dispatcher', 'POST', '/plan/move', MOVE)],
    ['rpc/plan_move_pieces', 'target.side', () => callOpen('dispatcher', 'POST', '/plan/move', MOVE)]];
  const types = new Set();
  for (const [rpc, detail, send] of cases) {
    routes.length = 0;
    on('POST', rpc, () => planReject('bad_input', detail));
    calls.length = 0;
    const r = await send();
    assert.equal(r.status, 422, `${rpc} ${detail}: ${r.text}`);
    assert.deepEqual(r.json.error, { type: 'BAD_REQUEST', code: 'bad_input', message: `${TEXT} (${detail})` }, `${rpc} ${detail}`);
    assert.equal(rpcCalls().length, 1, `${rpc} ${detail}: one RPC`);
    types.add(r.json.error.type);
  }
  // a raw input SQLSTATE that gets past 072's cast blocks (a 23502 of a NOT NULL) has the same type and text shape
  routes.length = 0;
  on('POST', 'rpc/plan_rt_update', () => pgError(400, { code: '23502', details: null, hint: null, message: 'null value in column "rt_id" violates not-null constraint' }));
  const raw = await callOpen('dispatcher', 'PATCH', '/plan/rt/5', { set: { truck_id: 2 } });
  assert.deepEqual(raw.json.error, { type: 'BAD_REQUEST', code: 'bad_input', message: `${TEXT} (23502)` });
  types.add(raw.json.error.type);
  assert.deepEqual([...types], ['BAD_REQUEST'], 'one type for every bad_input');
});

test('finding 6: a PostgREST code that proves the RPC never ran → 503 «δεν αποθηκεύτηκε»; one that may follow the SQL stays plan_unknown', async () => {
  const MOVE = { from: { piece_ids: [1] }, target: { rt_id: 5, side: 'KATHODOS' } };
  for (const [status, code, want, text] of [
    [300, 'PGRST203', 'db_refused', 'Η βάση αρνήθηκε την κλήση (PGRST203) — η πράξη POST /plan/move δεν αποθηκεύτηκε· ενημέρωσε τον Δημήτρη'],
    [400, 'PGRST102', 'db_refused', 'Η βάση αρνήθηκε την κλήση (PGRST102) — η πράξη POST /plan/move δεν αποθηκεύτηκε· ενημέρωσε τον Δημήτρη'],
    [415, 'PGRST107', 'db_refused', 'Η βάση αρνήθηκε την κλήση (PGRST107) — η πράξη POST /plan/move δεν αποθηκεύτηκε· ενημέρωσε τον Δημήτρη'],
    [404, 'PGRST205', 'db_refused', 'Η βάση αρνήθηκε την κλήση (PGRST205) — η πράξη POST /plan/move δεν αποθηκεύτηκε· ενημέρωσε τον Δημήτρη'],
    [503, 'PGRST002', 'slow', 'Η βάση δεν ήταν έτοιμη (PGRST002) — τίποτα δεν αποθηκεύτηκε· ξαναδοκίμασε σε λίγο'],
    [504, 'PGRST003', 'slow', 'Η βάση δεν είχε ελεύθερη σύνδεση — τίποτα δεν αποθηκεύτηκε· ξαναδοκίμασε σε λίγο']]) {
    routes.length = 0;
    on('POST', 'rpc/plan_move_pieces', () => pgError(status, { code, details: null, hint: null, message: 'x' }));
    calls.length = 0;
    const r = await callOpen('dispatcher', 'POST', '/plan/move', MOVE);
    assert.equal(r.status, 503, `${code}: ${r.text}`);
    assert.deepEqual(r.json.error, { type: 'SERVER', code: want, message: text }, code);
    assert.equal(rpcCalls().length, 1);
    routes.length = 0;
    on('POST', 'rpc/plan_board', () => pgError(status, { code, details: null, hint: null, message: 'x' }));
    const rd = await call('owner', 'GET', '/plan/board?week=2026-10-10');
    assert.equal(rd.json.error.code, want, `${code} read`);
    assert.ok(!/αποθηκεύτηκε/.test(rd.json.error.message), `${code} read: a read never speaks of saving`);
  }
  // after the SQL ran (or may have): the outcome stays unknown
  for (const [status, code] of [[503, 'PGRST000'], [503, 'PGRST001'], [500, 'PGRST111'], [500, 'PGRST112'], [406, 'PGRST116'],
    [500, 'PGRST121'], [400, 'PGRST124'], [400, 'PGRST128'], [500, 'PGRSTX00'], [400, 'PGRST999']]) {
    routes.length = 0;
    on('POST', 'rpc/plan_move_pieces', () => pgError(status, { code, details: null, hint: null, message: 'x' }));
    const r = await callOpen('dispatcher', 'POST', '/plan/move', MOVE);
    assert.equal(r.status, 422, `${code}: ${r.text}`);
    assert.equal(r.json.error.code, 'plan_unknown', code);
  }
});

test('finding 4: a dry run previews every family as its execution answers it (relay, stock, unknown plan code, unknown constraint)', async () => {
  const preview = (conflict) => ({ ok: true, op: 'plan_rt_update', dry_run: true,
    preview: { before: {}, after: null, next_rt: null, vs_day: [], warnings: [], conflict } });
  const CASES = [
    // a 060 CHECK the trigger of plan_rt_update can meet (relay family, its own type and text)
    [{ code: 'local_moves_relay_points', sqlstate: '23514', detail: null }, { code: '23514', hint: null, details: null, message: 'new row for relation "local_moves" violates check constraint "local_moves_relay_points"' }],
    // a 060 unique index: its code is relay_exists, not the index name
    [{ code: 'local_moves_relay_once', sqlstate: '23505', detail: null }, { code: '23505', hint: null, details: null, message: 'duplicate key value violates unique constraint "local_moves_relay_once"' }],
    // a 057 unique index: lot_exists
    [{ code: 'stock_lots_order_live', sqlstate: '23505', detail: null }, { code: '23505', hint: null, details: null, message: 'duplicate key value violates unique constraint "stock_lots_order_live"' }],
    // a 057 CHECK
    [{ code: 'stock_lots_one_source', sqlstate: '23514', detail: null }, { code: '23514', hint: null, details: null, message: 'new row for relation "stock_lots" violates check constraint "stock_lots_one_source"' }],
    // a plan: code the Worker does not know yet, with its detail
    [{ code: 'brand_new', sqlstate: '23514', detail: 'RT-7' }, { code: '23514', hint: 'plan:brand_new', details: null, message: 'plan rule broken: brand_new:RT-7' }],
    // a known plan: code with an empty detail
    [{ code: 'rt_window', sqlstate: '23514', detail: '' }, { code: '23514', hint: 'plan:rt_window', details: null, message: 'plan rule broken: rt_window:' }],
    // a foreign key nobody names
    [{ code: 'rt_stops_location_id_fkey', sqlstate: '23503', detail: null }, { code: '23503', hint: null, details: null, message: 'insert or update on table "rt_stops" violates foreign key constraint "rt_stops_location_id_fkey"' }],
    // a NOT NULL with a name (PG 18 names them, so 072's dry run fills `code`): bad_input on both sides (r2 finding 9)
    [{ code: 'rt_stops_planned_from_not_null', sqlstate: '23502', detail: null }, { code: '23502', hint: null, details: null, message: 'null value in column "planned_from" of relation "rt_stops" violates not-null constraint' }]];
  for (const [conflict, pg] of CASES) {
    routes.length = 0;
    on('POST', 'rpc/plan_rt_update', (u, b) => (b.p.dry_run === true ? json(preview({ ...conflict })) : pgError(409, pg)));
    const exec = await callOpen('dispatcher', 'PATCH', '/plan/rt/5', { set: { truck_id: 2 } });
    assert.equal(exec.status, 422, `${conflict.code}: ${exec.text}`);
    const dry = await call('dispatcher', 'PATCH', '/plan/rt/5', { set: { truck_id: 2 }, dry_run: true });
    assert.equal(dry.status, 200, `${conflict.code}: ${dry.text}`);
    assert.equal(dry.json.preview.conflict.code, exec.json.error.code, `${conflict.code}: the same code`);
    assert.equal(dry.json.preview.conflict.message, exec.json.error.message, `${conflict.code}: the same text`);
  }
});

test('finding 9: a body id that is not a safe integer → 400 bad_input <path>:safe_integer before any DB call; an amount is not an id', async () => {
  for (const [p, method, raw, field] of [
    ['/plan/move', 'POST', '{"from":{"piece_ids":[4,9007199254740993]},"target":{"wait":true},"dry_run":true}', 'from.piece_ids[1]'],
    ['/plan/rt/5', 'PATCH', '{"set":{"truck_id":9007199254740993},"dry_run":true}', 'set.truck_id'],
    ['/plan/delete', 'POST', '{"nat_order_id":1.5,"dry_run":true}', 'nat_order_id'],
    ['/plan/legs', 'POST', '{"pieces":[{"id":12345678901234567890}],"target":{"rt_id":5}}', 'pieces[0].id']
  ]) {
    for (const fetchOn of [call, callOpen]) {
      calls.length = 0;
      const r = await fetchOn('owner', method, p, raw);
      assert.equal(r.status, 400, `${p} ${raw}: ${r.text}`);
      assert.equal(r.json.error.code, 'bad_input');
      assert.ok(r.json.error.message.endsWith(`(${field}:safe_integer)`), r.json.error.message);
      assert.equal(calls.length, 0, `${p}: no DB call`);
    }
  }
  // a safe id and a large amount still reach the DB as sent
  on('POST', 'rpc/plan_rt_update', () => json(OK));
  calls.length = 0;
  const r = await callOpen('owner', 'PATCH', '/plan/rt/5', '{"set":{"truck_id":9007199254740991,"partner_rate":1e300}}');
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(rpcCalls()[0].body.p.set, { truck_id: 9007199254740991, partner_rate: 1e300 });
});

test('finding 12: the route is named by its path, record id included', async () => {
  on('POST', 'rpc/plan_rt_update', () => new Response('<html>bad gateway</html>', { status: 502 }));
  let r = await callOpen('dispatcher', 'PATCH', '/plan/rt/42', { set: { truck_id: 2 } });
  assert.equal(r.json.error.code, 'plan_unknown');
  assert.match(r.json.error.message, /^Η πράξη PATCH \/plan\/rt\/42 μπορεί να αποθηκεύτηκε/);
  routes.length = 0;
  on('POST', 'rpc/plan_notice_read', () => pgError(400, { code: 'P0001', hint: null, details: null, message: 'x' }));
  r = await callOpen('owner', 'POST', '/plan/notices/7/read', {});
  assert.equal(r.json.error.message, 'Η πράξη POST /plan/notices/7/read δεν ολοκληρώθηκε — ενημέρωσε τον Δημήτρη');
});

test('finding 2: a v5 LOCAL MOVES row (nat_loading) is never changed or deleted through the facade — 422 plan_owned, nothing written', async () => {
  const LM = '/v0/appTEST/local_moves';
  const ROWS = {
    recNAT: { id: 1, legacy_id: 'recNAT', move_kind: 'nat_loading', rt_stop_id: 3, status: 'Assigned', driver_id: null },
    recLOC: { id: 2, legacy_id: 'recLOC', move_kind: 'local', rt_stop_id: null, status: 'Assigned', driver_id: null }
  };
  let readFails = false;
  on('GET', 'local_moves', (u) => {
    if (readFails) return pgError(500, { message: 'down' });
    const eq = (u.searchParams.get('legacy_id') || '').replace(/^eq\./, '');
    const ids = eq.startsWith('in.(') ? eq.slice(4, -1).split(',').map((x) => x.replace(/"/g, '')) : [eq];
    return json(ids.map((id) => ROWS[id]).filter(Boolean));
  });
  on('PATCH', 'local_moves', (u, b) => json([{ ...ROWS[u.searchParams.get('legacy_id').slice(3)], ...b }]));
  const writes = () => calls.filter((c) => c.table === 'local_moves' && c.method === 'PATCH').length;
  const owned = (r, label) => {
    assert.equal(r.status, 422, `${label}: ${r.text}`);
    assert.equal(r.json.error.type, 'PLAN_RULE');
    assert.equal(r.json.error.code, 'plan_owned');
    assert.match(r.json.error.message, /Εβδομαδιαίο Εθνικών.*\/plan\/local-loading/);
  };
  for (const role of ['owner', 'dispatcher']) {
    calls.length = 0;
    owned(await call(role, 'PATCH', `${LM}/recNAT`, { fields: { Notes: 'x' } }), `${role} PATCH`);
    owned(await call(role, 'PATCH', `${LM}/recNAT`, { fields: { Status: 'Cancelled' } }), `${role} cancel`);
    owned(await call(role, 'PATCH', LM, { records: [{ id: 'recLOC', fields: { Notes: 'x' } }, { id: 'recNAT', fields: { Notes: 'x' } }] }), `${role} batch`);
    owned(await call(role, 'DELETE', `${LM}/recNAT`), `${role} DELETE`);
    assert.equal(writes(), 0, `${role}: nothing written, not even the batch's first (plain) row`);
    assert.equal(auditRows().length, 0);
  }
  // a plain local move is changed and deleted as today
  calls.length = 0;
  let r = await call('dispatcher', 'PATCH', `${LM}/recLOC`, { fields: { Notes: 'x' } });
  assert.equal(r.status, 200, r.text);
  r = await call('dispatcher', 'DELETE', `${LM}/recLOC`);
  assert.equal(r.status, 200, r.text);
  assert.equal(writes(), 2);
  // the row could not be read: nothing written (fail closed), a 503 the user may press again
  readFails = true;
  calls.length = 0;
  for (const [method, p, body] of [['PATCH', `${LM}/recLOC`, { fields: { Notes: 'x' } }], ['PATCH', LM, { records: [{ id: 'recLOC', fields: { Notes: 'x' } }] }], ['DELETE', `${LM}/recLOC`]]) {
    r = await call('dispatcher', method, p, body);
    assert.equal(r.status, 503, `${method} ${p}: ${r.text}`);
  }
  assert.equal(writes(), 0);
});

// ───────────── 099 «Αλλαγή στον δρόμο» + 102 «Σύνθεση φορτίων» (owner 2/11, one Worker chain) ─────────────
test('102 reads: GET /plan/drafts → p_point null (every draft, the Weekly mark E1) or the point; history → p_draft; every role, writes closed too', async () => {
  const drafts = { point_location_id: null, today: '2026-11-02', drafts: [{ draft_id: 7, version: 3, pieces: [] }] };
  on('POST', 'rpc/plan_drafts_read', () => json(drafts));
  on('POST', 'rpc/plan_draft_history', () => json({ draft_id: 7, rows: [] }));
  for (const role of ALL_ROLES) {
    calls.length = 0;
    let r = await call(role, 'GET', '/plan/drafts');
    assert.equal(r.status, 200, `${role}: ${r.text}`);
    assert.deepEqual(r.json, drafts);
    r = await call(role, 'GET', '/plan/drafts?point=31');
    assert.equal(r.status, 200, r.text);
    r = await call(role, 'GET', '/plan/drafts/7/history');
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(rpcCalls().map((c) => [c.table, c.body]), [['rpc/plan_drafts_read', { p_point: null, p_role: role }],
      ['rpc/plan_drafts_read', { p_point: 31, p_role: role }], ['rpc/plan_draft_history', { p_draft: 7, p_role: role }]]);
  }
  assert.equal(auditRows().length, 0);
});

test('102 reads: a point that is not a positive id, another key, or a repeated point → 400 bad_point; history id 0 → 400; zero DB calls', async () => {
  for (const q of ['?point=0', '?point=-3', '?point=x', '?point=all', '?point=', '?pont=3', '?point=3&point=4', '?point=3&week=2026-10-31', '?point=1e3']) {
    calls.length = 0;
    const r = await call('dispatcher', 'GET', `/plan/drafts${q}`);
    assert.equal(r.status, 400, `${q}: ${r.text}`);
    assert.equal(r.json.error.code, 'bad_point', q);
    assert.equal(r.json.error.type, 'BAD_REQUEST', q);
    assert.equal(calls.length, 0, q);
  }
  calls.length = 0;
  const r = await call('dispatcher', 'GET', '/plan/drafts/0/history');
  assert.equal(r.status, 400, r.text);
  assert.equal(r.json.error.code, 'bad_draft_id');
  assert.equal(calls.length, 0);
});

test('121: GET /plan/loads?from= → plan_loads_read(p_from, p_role) for every role; a bad or missing from, another key → 400 bad_from, zero DB calls', async () => {
  const body = { from: '2026-12-07', today: '2026-12-05', points: [], loads: [] };
  on('POST', 'rpc/plan_loads_read', () => json(body));
  for (const role of ALL_ROLES) {
    calls.length = 0;
    const r = await call(role, 'GET', '/plan/loads?from=2026-12-07');
    assert.equal(r.status, 200, `${role}: ${r.text}`);
    assert.deepEqual(r.json, body);
    assert.deepEqual(rpcCalls().map((c) => [c.table, c.body]), [['rpc/plan_loads_read', { p_from: '2026-12-07', p_role: role }]]);
  }
  for (const q of ['', '?from=', '?from=2026-02-30', '?from=7/12/2026', '?from=2026-12-07&week=2026-12-05', '?form=2026-12-07', '?from=2026-12-07&from=2026-12-08']) {
    calls.length = 0;
    const r = await call('dispatcher', 'GET', `/plan/loads${q}`);
    assert.equal(r.status, 400, `${q}: ${r.text}`);
    assert.equal(r.json.error.code, 'bad_from', q);
    assert.equal(calls.length, 0, q);
  }
});

test('121: POST /plan/loads/send → one plan_board_send {p, p_actor, p_role} for owner / dispatcher; board_changed → 422 in Greek with its detail', async () => {
  const ok = { ok: true, op: 'plan_board_send', dry_run: false, already: false, sent: true, ids: { shipment_ids: [41] }, warnings: [], notice_ids: [] };
  on('POST', 'rpc/plan_board_send', () => json(ok));
  const send = { order_id: 5, sent: true, expect: false };
  for (const role of ['owner', 'dispatcher']) {
    calls.length = 0;
    const r = await callOpen(role, 'POST', '/plan/loads/send', send);
    assert.equal(r.status, 200, `${role}: ${r.text}`);
    assert.deepEqual(r.json, ok);
    assert.deepEqual(rpcCalls().map((c) => c.table), ['rpc/plan_board_send']);
    assert.deepEqual(rpcCalls()[0].body.p, send);
    assert.equal(rpcCalls()[0].body.p_role, role);
  }
  routes.length = 0;
  on('POST', 'rpc/plan_board_send', () => planReject('board_changed', '41:2026-12-05T09:10'));
  const r = await callOpen('dispatcher', 'POST', '/plan/loads/send', send);
  assert.equal(r.status, 422, r.text);
  assert.equal(r.json.error.code, 'board_changed');
  assert.equal(r.json.error.detail, '41:2026-12-05T09:10');
  assert.match(r.json.error.message, /άλλαξε στον πίνακα/);
});

test('123: POST /plan/loads/apply → one plan_board_apply {p, p_actor, p_role} for owner / dispatcher; board_short / board_line / board_changed → 422 in Greek with the detail apart', async () => {
  const ok = { ok: true, op: 'plan_board_apply', dry_run: false, already: false, ids: { loads: { 'load:new1:ANODOS': { rt_id: 9, side: 'ANODOS' } }, new: { 'load:new1:ANODOS': 9 } },
    warnings: [], notice_ids: [] };
  on('POST', 'rpc/plan_board_apply', () => json(ok));
  const body = { request_id: 'r-1', expect: { 'load:new1:ANODOS': null }, set: { 'load:new1:ANODOS': { day: '2026-12-07', lines: [{ shipment_id: 41, pallets: 6, hour: null }], local: false } } };
  for (const role of ['owner', 'dispatcher']) {
    calls.length = 0;
    const r = await callOpen(role, 'POST', '/plan/loads/apply', body);
    assert.equal(r.status, 200, `${role}: ${r.text}`);
    assert.deepEqual(r.json, ok);
    assert.deepEqual(rpcCalls().map((c) => c.table), ['rpc/plan_board_apply']);
    assert.deepEqual(rpcCalls()[0].body.p, body);
    assert.equal(rpcCalls()[0].body.p_role, role);
  }
  for (const [code, detail, text] of [['board_short', '41:2', /Δεν περιμένουν τόσες παλέτες/], ['board_line', '41:ANODOS', /δεν ανήκει σε αυτή την κατεύθυνση/],
    ['board_changed', 'load:9:ANODOS', /άλλαξε στον πίνακα/]]) {
    routes.length = 0;
    on('POST', 'rpc/plan_board_apply', () => planReject(code, detail));
    const r = await callOpen('dispatcher', 'POST', '/plan/loads/apply', body);
    assert.equal(r.status, 422, r.text);
    assert.equal(r.json.error.code, code);
    assert.equal(r.json.error.detail, detail);
    assert.match(r.json.error.message, text);
    assert.doesNotMatch(r.json.error.message, /RT-\d|\(\d/, `${code}: no code in the text (owner 8/11)`);
  }
});

test('131: an act of the board that takes back confirmed pallets: 428 need_token, its dry run as the base wrote it, then the act with the token; a list that changed → 422', async () => {
  const set = { 'load:9:ANODOS': null }, expect = { 'load:9:ANODOS': { day: '2026-12-17', lines: [{ shipment_id: 41, pallets: 6, hour: null }], local: false } };
  const list = [{ kind: 'pallets_confirmed', leg_id: 5, pl_movement_id: 7, event_type: 'LOADING', taken: 6, given: 0 }];
  on('POST', 'rpc/plan_board_apply', (u, b) => (b.p.dry_run
    ? json({ ok: true, op: 'plan_board_apply', dry_run: true, needs_confirm: true, confirm_token: 'tok', consequences: list })
    : !b.p.confirm_token ? planReject('need_token', 'plan_board_apply')
      : b.p.confirm_token !== 'tok' ? planReject('stale_confirm', 'plan_board_apply') : json({ ok: true, op: 'plan_board_apply', dry_run: false, ids: {}, warnings: [], notice_ids: [] })));
  const no = await callOpen('dispatcher', 'POST', '/plan/loads/apply', { request_id: 'r-1', expect, set });
  assert.equal(no.status, 428, no.text);
  assert.equal(no.json.error.code, 'need_token');
  const dry = await callOpen('dispatcher', 'POST', '/plan/loads/apply', { expect, set, dry_run: true });
  assert.equal(dry.status, 200, dry.text);
  assert.deepEqual(dry.json.consequences, list);
  assert.equal((await callOpen('dispatcher', 'POST', '/plan/loads/apply', { request_id: 'r-2', expect, set, confirm_token: 'old' })).json.error.code, 'stale_confirm');
  const yes = await callOpen('dispatcher', 'POST', '/plan/loads/apply', { request_id: 'r-3', expect, set, confirm_token: 'tok' });
  assert.equal(yes.status, 200, yes.text);
});

test('124: POST /plan/loads/unjoin → one plan_board_unjoin {p, p_actor, p_role} for owner / dispatcher; board_unjoin → 422 in Greek with the detail apart; 503 before 124', async () => {
  const ok = { ok: true, op: 'plan_board_unjoin', dry_run: false, ids: { rt_id: 31, side: 'ANODOS', from_rt_id: 9 }, warnings: [], notice_ids: [] };
  on('POST', 'rpc/plan_board_unjoin', () => json(ok));
  const body = { rt_id: 9, side: 'ANODOS' };
  for (const role of ['owner', 'dispatcher']) {
    calls.length = 0;
    const r = await callOpen(role, 'POST', '/plan/loads/unjoin', body);
    assert.equal(r.status, 200, `${role}: ${r.text}`);
    assert.deepEqual(r.json, ok);
    assert.deepEqual(rpcCalls().map((c) => c.table), ['rpc/plan_board_unjoin']);
    assert.deepEqual(rpcCalls()[0].body.p, body);
    assert.equal(rpcCalls()[0].body.p_role, role);
  }
  for (const detail of ['9:ANODOS', '9:ANODOS:ran', '9:ANODOS:across']) {
    routes.length = 0;
    on('POST', 'rpc/plan_board_unjoin', () => planReject('board_unjoin', detail));
    const r = await callOpen('dispatcher', 'POST', '/plan/loads/unjoin', body);
    assert.equal(r.status, 422, r.text);
    assert.equal(r.json.error.code, 'board_unjoin');
    assert.equal(r.json.error.detail, detail);
    assert.match(r.json.error.message, /δεν βγαίνει πια χωριστά/);
    assert.doesNotMatch(r.json.error.message, /RT-\d|\(\d/, 'no code in the text (owner 8/11)');
  }
});

test('127: POST /plan/loads/local → one plan_board_local_assign {p, p_actor, p_role} for the five roles of local-loading; its three refusals → 422 in Greek, no code; 503 before 127', async () => {
  const ok = { ok: true, op: 'plan_board_local_assign', dry_run: false, already: false,
    ids: { rt_id: 9, side: 'ANODOS', local_move_ids: [51, 52], kept: [] },
    warnings: [{ code: 'board_local_vehicle', rt_id: 9, side: 'ANODOS' }], notice_ids: [] };
  on('POST', 'rpc/plan_board_local_assign', () => json(ok));
  const body = { rt_id: 9, side: 'ANODOS', driver_id: 4, truck_id: 7, request_id: '7a1c0e52-2b8e-4f0a-9d55-0c6a3e7d9b21' };
  for (const role of ALL_ROLES) {
    calls.length = 0;
    const r = await callOpen(role, 'POST', '/plan/loads/local', body);
    assert.equal(r.status, 200, `${role}: ${r.text}`);
    assert.deepEqual(r.json, ok, 'the warning board_local_vehicle reaches the screen as is');
    assert.deepEqual(rpcCalls().map((c) => c.table), ['rpc/plan_board_local_assign']);
    assert.deepEqual(rpcCalls()[0].body.p, body);
    assert.equal(rpcCalls()[0].body.p_role, role);
  }
  for (const [code, words] of [['board_local_gone', /δεν υπάρχει πια/], ['board_not_local', /δεν είναι πια «Τοπικό»/], ['board_local_empty', /σημεία φόρτωσης/]]) {
    routes.length = 0;
    on('POST', 'rpc/plan_board_local_assign', () => planReject(code, '9:ANODOS'));
    const r = await callOpen('dispatcher', 'POST', '/plan/loads/local', body);
    assert.equal(r.status, 422, r.text);
    assert.equal(r.json.error.code, code);
    assert.equal(r.json.error.detail, '9:ANODOS');
    assert.match(r.json.error.message, words);
    assert.doesNotMatch(r.json.error.message, /RT-\d|\(\d/, 'no code in the text (owner 8/11)');
  }
  routes.length = 0;
  on('POST', 'rpc/plan_board_local_assign', () => pgError(404, { code: 'PGRST202', details: null, hint: null, message: 'Could not find the function public.plan_board_local_assign in the schema cache' }));
  const r = await callOpen('owner', 'POST', '/plan/loads/local', body);
  assert.equal(r.status, 503, r.text);
  assert.equal(r.json.error.message, 'Η βάση δεν έχει ακόμη το migration 127 (Εβδομαδιαίο Εθνικών) — ενημέρωσε τον Δημήτρη');
});

test('099 dry run: the preview is served as is (trucks, vs_day, waiting, whole_vehicle) to every role; its conflict gets the Greek text', async () => {
  const preview = { trucks: [{ rt_id: 5, code: 'RT-1300', stops: [] }], vs_day: [{ order_id: 3, from: '2026-11-03', to: '2026-11-04' }],
    waiting: [{ piece_id: 41, pallets: 16 }], whole_vehicle: false, warnings: [], conflict: null };
  on('POST', 'rpc/plan_transfer', () => json({ ok: true, op: 'plan_transfer', dry_run: true, preview }));
  for (const role of ALL_ROLES) {
    calls.length = 0;
    const r = await call(role, 'POST', '/plan/transfer', { ...TRANSFER, request_id: undefined, dry_run: true });
    assert.equal(r.status, 200, `${role}: ${r.text}`);
    assert.deepEqual(r.json, { ok: true, op: 'plan_transfer', dry_run: true, preview });
    assert.equal(rpcCalls().length, 1);
    assert.equal(rpcCalls()[0].body.p.dry_run, true);
    assert.equal(rpcCalls()[0].body.p_role, role);
  }
  // the preview SHOWS the rule the save would break (099 plan_seg_change's pattern): one code and one text
  for (const [code, detail, text] of [['transfer_left', '41', 'Ένα φορτίο έμεινε στο σημείο της αλλαγής χωρίς φορτηγό'],
    ['transfer_not_on_board', '4', 'Το φορτίο δεν είναι πάνω στο φορτηγό'], ['truck_busy', 'RT-1290', 'Το φορτηγό είναι ήδη σε άλλο δρομολόγιο']]) {
    routes.length = 0;
    on('POST', 'rpc/plan_transfer', () => json({ ok: true, op: 'plan_transfer', dry_run: true,
      preview: { trucks: null, vs_day: [], waiting: [], whole_vehicle: false, warnings: [], conflict: { code, sqlstate: '23514', detail } } }));
    const r = await call('warehouse', 'POST', '/plan/transfer', { rt_id: 5, dry_run: true });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.preview.conflict.code, code);
    assert.ok(r.json.preview.conflict.message.startsWith(text), `${code}: ${r.json.preview.conflict.message}`);
    assert.doesNotMatch(r.json.preview.conflict.message, /RT-\d|\(\d/, `${code}: no code in the text (owner 8/11)`);
    assert.equal(r.json.preview.conflict.detail, detail, `${code}: the detail stays for machines`);
  }
  // strictly the boolean true: anything else is a save, closed until the switch opens - and refused before the DB
  for (const v of ['true', 1, 'yes']) {
    calls.length = 0;
    const w = await call('owner', 'POST', '/plan/transfer', { ...TRANSFER, dry_run: v });
    assert.equal(w.status, 409, `dry_run ${JSON.stringify(v)}: ${w.text}`);
    assert.equal(calls.length, 0);
  }
});

test('every new refusal code (098 / 099 / 102) and the three widened ones → 422 PLAN_RULE in Greek with the DB detail, one RPC', async () => {
  const { readFileSync } = await import('node:fs');
  const rt = readFileSync(SRC_PATH, 'utf8').match(/const PLAN_RULE_TEXT = \{[\s\S]*?\n\};\n/)[0];
  const TEXT = new Function(rt + 'return PLAN_RULE_TEXT;')();
  const CASES = [
    ['/plan/transfer', 'plan_transfer', TRANSFER, ['transfer_at_hub', 'transfer_not_on_board', 'transfer_next_leg', 'transfer_delivered', 'transfer_chain', 'transfer_left',
      'leg_place', 'split_not_at_hub', 'not_at_hub']],
    ['/plan/drafts', 'plan_draft_create', { side: 'KATHODOS', point_location_id: 3, day: '2026-11-04', pieces: [{ piece_id: 4 }], request_id: 'r' },
      ['draft_side', 'piece_in_draft']],
    ['/plan/drafts/7/pieces', 'plan_draft_pieces', { version: 1, add: [{ piece_id: 4 }] }, ['draft_gone', 'draft_stale', 'draft_piece_missing', 'draft_not_ready']],
    ['/plan/drafts/7/realize', 'plan_draft_realize', { version: 1, legs: {}, request_id: 'r' }, ['draft_empty', 'draft_pieces', 'draft_not_ready']]
  ];
  for (const [p, fn, body, codes] of CASES) {
    for (const code of codes) {
      // the details the DB writes: a piece, a draft:version, piece:draft[:same], piece:race
      for (const detail of code === 'piece_in_draft' ? ['41:7', '41:7:same', '41:race'] : code === 'draft_stale' ? ['7:4'] : ['41']) {
        routes.length = 0;
        on('POST', `rpc/${fn}`, () => planReject(code, detail, 'P0001'));
        calls.length = 0;
        const r = await callOpen('warehouse', 'POST', p, body);
        assert.equal(r.status, 422, `${code}: ${r.text}`);
        assert.deepEqual(r.json.error, { type: 'PLAN_RULE', code, message: TEXT[code], detail }, code);
        assert.match(r.json.error.message, /[α-ωΑ-Ω]/, `${code} is Greek`);
        assert.equal(rpcCalls().length, 1, `${code}: one RPC, never a retry by the Worker`);
      }
    }
  }
  // 098's reason list is a CHECK (one list): an unknown reason is a 422 in Greek, never the 500 path
  routes.length = 0;
  on('POST', 'rpc/plan_transfer', () => pgError(400, { code: '23514', hint: null, details: null,
    message: 'new row for relation "rt_stops" violates check constraint "rt_stops_transfer_reason"' }));
  const r = await callOpen('dispatcher', 'POST', '/plan/transfer', { ...TRANSFER, reason: 'lunch' });
  assert.equal(r.status, 422, r.text);
  assert.deepEqual(r.json.error, { type: 'PLAN_RULE', code: 'rt_stops_transfer_reason', message: 'Άγνωστος λόγος για «Αλλαγή στον δρόμο» — διάλεξε από τη λίστα' });
});

test('099 / 102 not run yet (PGRST202) → 503 schema_behind naming 099 or 102, on the dry run, the reads and the writes', async () => {
  const missing = (fn) => () => pgError(404, { code: 'PGRST202', details: null, hint: null, message: `Could not find the function public.${fn} in the schema cache` });
  for (const fn of ['plan_transfer', 'plan_drafts_read', 'plan_draft_history', 'plan_draft_create', 'plan_draft_realize']) on('POST', `rpc/${fn}`, missing(fn));
  for (const [w, method, p, body, mig] of [[call, 'POST', '/plan/transfer', { rt_id: 5, dry_run: true }, '099'], [callOpen, 'POST', '/plan/transfer', TRANSFER, '099'],
    [call, 'GET', '/plan/drafts', undefined, '102'], [call, 'GET', '/plan/drafts/7/history', undefined, '102'],
    [callOpen, 'POST', '/plan/drafts', { side: 'ANODOS', point_location_id: 3, day: '2026-11-04', request_id: 'r' }, '102'],
    [callOpen, 'POST', '/plan/drafts/7/realize', { version: 1, legs: {}, request_id: 'r' }, '102']]) {
    const r = await w('owner', method, p, body);
    assert.equal(r.status, 503, `${p}: ${r.text}`);
    assert.deepEqual(r.json.error, { type: 'SCHEMA_BEHIND', code: 'schema_behind', message: `Η βάση δεν έχει ακόμη το migration ${mig} (Εβδομαδιαίο Εθνικών) — ενημέρωσε τον Δημήτρη` }, p);
  }
});

test('102: a body draft_id that contradicts the path → 400 id_mismatch; dry_run on a draft write reaches the DB (no dry run: its key check refuses it)', async () => {
  for (const [p, body] of [['/plan/drafts/7/pieces', { draft_id: 8, version: 1, add: [] }], ['/plan/drafts/7/delete', { draft_id: 8, version: 1 }],
    ['/plan/drafts/7/realize', { draft_id: 8, version: 1, legs: {}, request_id: 'r' }]]) {
    calls.length = 0;
    const r = await callOpen('dispatcher', 'POST', p, body);
    assert.equal(r.status, 400, `${p}: ${r.text}`);
    assert.equal(r.json.error.code, 'id_mismatch');
    assert.equal(calls.length, 0);
  }
  // writes closed: dry_run never opens a draft route (it has no dry run, the DB would write)
  calls.length = 0;
  const closed = await call('owner', 'POST', '/plan/drafts/7/delete', { version: 1, dry_run: true });
  assert.equal(closed.status, 409, closed.text);
  assert.equal(calls.length, 0);
  // writes open: sent as is, and 102's plan_h_keys refuses the unknown key - a 422 bad_input, never a silent write
  on('POST', 'rpc/plan_draft_delete', () => planReject('bad_input', 'p.dry_run', 'P0001'));
  const r = await callOpen('owner', 'POST', '/plan/drafts/7/delete', { version: 1, dry_run: true });
  assert.equal(r.status, 422, r.text);
  assert.equal(r.json.error.code, 'bad_input');
  assert.deepEqual(rpcCalls().map((c) => c.body.p), [{ version: 1, dry_run: true, draft_id: 7 }]);
});
