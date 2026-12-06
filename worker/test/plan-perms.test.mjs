// National v5 F2 — PLAN_PERMS: 5 roles × every /plan/* route (spec §3
// «Δικαιώματα», plan decisions 25, 26 and 41: owner 23/10 «everyone has
// rights», the delete-type acts stay owner + dispatcher). Two layers, both on
// worker/src/index.js:
//   1. the map lifted from the source equals the plan's table, cell by cell;
//   2. the real Worker in Node: every refused (role, route) is a 403 in the one
//      /plan/* error shape, with ZERO calls to the DB; no token / a bad token
//      is a 401 before anything; an unknown /plan/ path is a 404 after auth.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC_PATH = path.resolve(HERE, '../src/index.js');
const src = readFileSync(SRC_PATH, 'utf8');
const m = src.match(/var PLAN_PERMS = \{[\s\S]*?\n\};\n/);
assert.ok(m, 'PLAN_PERMS not found');
const PLAN_PERMS = new Function(m[0] + '\nreturn PLAN_PERMS;')();

const ROLES = ['owner', 'dispatcher', 'management', 'accountant', 'warehouse'];
const DESK = ['owner', 'dispatcher'];
// resource → method → roles allowed (the plan's PLAN_PERMS table)
const EXPECT = {
  board: { GET: ROLES },
  'vs-state': { GET: ROLES },
  // F5 (plan W1/W2, 074a; streams d1, d3): day L, the board's pickers, the v5 national orders' state and the v5
  // activity of a partner / driver / vehicle / place, every role
  'nat-state': { GET: ROLES },
  activity: { GET: ROLES },
  config: { GET: ROLES },
  lookups: { GET: ROLES },
  notices: { GET: ROLES },
  'notices-read': { POST: ROLES },
  // 077 (F13): the edit form reads the one order it edits - every role that may PATCH it
  orders: { GET: ROLES, POST: ROLES, PATCH: ROLES },
  legs: { POST: ROLES },
  move: { POST: ROLES },
  split: { POST: ROLES },
  rt: { PATCH: ROLES },
  // the delete-type acts (decision 41 (b)): their dry run too
  'rt-clear': { POST: DESK },
  // delete is the v5 national order's own delete: + accountant (owner, email 4/12/2026 «Και Accountant», ops T162)
  delete: { POST: [...DESK, 'accountant'] },
  'vs-day': { POST: ROLES },
  'vs-place': { POST: ROLES },
  'local-loading': { POST: ROLES },
  // 072b, vehicle handover (decision 41, H-17): the handover and its correction are board acts (every role); the
  // removal is delete-type (41 (b) names it): owner + dispatcher, its dry run too (decision 26)
  handover: { POST: ROLES },
  segment: { PATCH: ROLES },
  'segment-remove': { POST: DESK },
  // 099 «Αλλαγή στον δρόμο» (owner 2/11): a board act, every role (decision 41) - not delete-type
  transfer: { POST: ROLES },
  // 102 «Σύνθεση φορτίων» (owner 2/11, E3): read, create, change and delete a draft - every role that writes on the
  // board; its realize is resource legs (above), as POST /plan/legs
  drafts: { GET: ROLES, POST: ROLES, PATCH: ROLES },
  // 121 the national load board (owner 5/12, E1): every role reads it; only owner + dispatcher send to it
  loads: { GET: ROLES },
  'loads-send': { POST: DESK },
  // 123 the board's loads and «δεν υπάρχουν» (owner 5/12, E1): only owner + dispatcher write them
  'loads-apply': { POST: DESK },
  // 124 the undo of a join (owner 5/12, E1/E2): only owner + dispatcher, as the loads themselves
  'loads-unjoin': { POST: DESK },
  // 127 the local driver of a local board load (owner 6/12): given in the Weekly's ΤΟΠΙΚΑ panel, so the same roles as
  // 'local-loading', which it calls per point - not the board's DESK
  'loads-local': { POST: ROLES }
};

test('PLAN_PERMS equals the plan\'s table, cell by cell (nothing more, nothing less)', () => {
  for (const role of ROLES) {
    const want = {};
    for (const [res, byMethod] of Object.entries(EXPECT)) {
      const methods = Object.entries(byMethod).filter(([, roles]) => roles.includes(role)).map(([mm]) => mm);
      if (methods.length) want[res] = methods;
    }
    assert.deepEqual(PLAN_PERMS[role], want, role);
  }
});

// ─────────────────────────── the real Worker ───────────────────────────
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === '@cloudflare/puppeteer') return { url: 'data:text/javascript,export default {}', shortCircuit: true };
  return next(spec, ctx);
}`));
const { default: worker } = await import(pathToFileURL(SRC_PATH).href);
const ORIGIN = 'https://dimitrispetras21-del.github.io';
const env = { JWT_SECRET: 'test-secret-not-real', ALLOWED_ORIGIN: ORIGIN, SUPABASE_URL: 'https://db.invalid', SUPABASE_SERVICE_KEY: 'svc-test' };
const ctx = { waitUntil() {} };
const b64u = (b) => Buffer.from(b).toString('base64url');
async function token(role, sub = 'tester', secret = env.JWT_SECRET) {
  const input = `${b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64u(JSON.stringify({ sub, role, exp: Math.floor(Date.now() / 1000) + 600 }))}`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `${input}.${b64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(input))))}`;
}
async function send(method, p, { auth, body } = {}) {
  const headers = { Origin: ORIGIN };
  if (auth) headers.Authorization = auth;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await worker.fetch(new Request(`https://w.invalid${p}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env, ctx);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}
const call = async (role, method, p, body) => send(method, p, { auth: `Bearer ${await token(role)}`, body });

let calls;
const realConsole = { log: console.log, error: console.error, warn: console.warn };
const realFetch = globalThis.fetch;
beforeEach(() => {
  console.log = console.error = console.warn = () => {};
  calls = [];
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), method: init.method || 'GET' });
    throw new Error(`unmocked fetch: ${init.method || 'GET'} ${url}`);
  };
});
// the real fetch back after each test (review of PR #90, finding 14)
afterEach(() => { Object.assign(console, realConsole); globalThis.fetch = realFetch; });

// One concrete request per (resource, method) — valid query strings, so a 403
// can only come from PLAN_PERMS.
const REQ = {
  'board GET': ['GET', '/plan/board?week=2026-10-10'],
  'vs-state GET': ['GET', '/plan/vs-state?order_ids=1,2'],
  'nat-state GET': ['GET', '/plan/nat-state?nat_order_ids=1,2'],
  'activity GET': ['GET', '/plan/activity?partner_id=all'],
  'config GET': ['GET', '/plan/config'],
  'lookups GET': ['GET', '/plan/lookups'],
  'notices GET': ['GET', '/plan/notices?desk=natl'],
  'notices-read POST': ['POST', '/plan/notices/12/read', {}],
  'orders GET': ['GET', '/plan/orders/17'],
  'orders POST': ['POST', '/plan/orders', { orders: [] }],
  'orders PATCH': ['PATCH', '/plan/orders/17', { set: {} }],
  'legs POST': ['POST', '/plan/legs', { pieces: [] }],
  'move POST': ['POST', '/plan/move', { from: { piece_ids: [1] }, dry_run: true }],
  'split POST': ['POST', '/plan/pieces/split', { piece_id: 1, parts: [] }],
  'rt PATCH': ['PATCH', '/plan/rt/5', { dry_run: true }],
  'rt-clear POST': ['POST', '/plan/rt/5/clear', { dry_run: true }],
  'delete POST': ['POST', '/plan/delete', { nat_order_id: 17, dry_run: true }],
  'vs-day POST': ['POST', '/plan/vs/day', { order_id: 1, day: '2026-10-13' }],
  'vs-place POST': ['POST', '/plan/vs/place', { order_stop_id: 1, location_id: 2 }],
  'local-loading POST': ['POST', '/plan/local-loading', { rt_stop_id: 1, driver_id: 2, truck_id: 3 }],
  'handover POST': ['POST', '/plan/rt/5/handover', { at: '2026-10-27T14:30:00+02:00', dry_run: true }],
  'segment PATCH': ['PATCH', '/plan/segments/9', { set: {}, dry_run: true }],
  'segment-remove POST': ['POST', '/plan/segments/9/remove', { dry_run: true }],
  'transfer POST': ['POST', '/plan/transfer', { rt_id: 5, dry_run: true }],
  'drafts GET': ['GET', '/plan/drafts?point=3'],
  'drafts POST': ['POST', '/plan/drafts', { side: 'KATHODOS', point_location_id: 3, day: '2026-11-04', request_id: 'r' }],
  'drafts PATCH': ['PATCH', '/plan/drafts/7', { version: 1, day: '2026-11-05' }],
  'loads GET': ['GET', '/plan/loads?from=2026-12-07'],
  'loads-send POST': ['POST', '/plan/loads/send', { order_id: 5, sent: true, expect: false }],
  'loads-apply POST': ['POST', '/plan/loads/apply', { request_id: 'r', expect: { 'gone:41': null }, set: { 'gone:41': 2 } }],
  'loads-unjoin POST': ['POST', '/plan/loads/unjoin', { rt_id: 9, side: 'ANODOS' }],
  'loads-local POST': ['POST', '/plan/loads/local', { rt_id: 9, side: 'ANODOS', driver_id: 4, truck_id: 7, request_id: 'r' }]
};
// every route of the two families is refused to an unknown role and needs a token (the table test above covers the
// resource / method cells; these are the remaining paths of the same resources)
const ROAD_PATHS = [['GET', '/plan/drafts'], ['GET', '/plan/drafts/7/history'], ['POST', '/plan/drafts/move', { piece_ids: [4] }],
  ['POST', '/plan/drafts/7/pieces', { version: 1, add: [] }], ['POST', '/plan/drafts/7/delete', { version: 1 }],
  ['POST', '/plan/drafts/7/realize', { version: 1, legs: {}, request_id: 'r' }]];

// design §5 (owner 2/11): the realize of a draft IS the act of POST /plan/legs, so it is that resource - a later change
// to who may assign (legs) reaches it too; the other draft routes are resource drafts, the transfer its own
test('POST /plan/drafts/:id/realize is resource legs; every other draft route drafts; the transfer transfer', () => {
  const routes = src.match(/var PLAN_ROUTES = \[[\s\S]*?\n\];\n/)[0];
  const res = (fn) => (new RegExp(`resource: "([a-z-]+)", rpc: "${fn}"`).exec(routes) || [])[1];
  assert.equal(res('plan_draft_realize'), 'legs');
  assert.equal(res('plan_put_pieces') || (/re: \/\^\\\/plan\\\/legs\$\/, resource: "legs"/.test(routes) ? 'legs' : null), 'legs');
  for (const fn of ['plan_drafts_read', 'plan_draft_history', 'plan_draft_create', 'plan_draft_move', 'plan_draft_update', 'plan_draft_pieces', 'plan_draft_delete']) {
    assert.equal(res(fn), 'drafts', fn);
  }
  assert.equal(res('plan_transfer'), 'transfer');
});

test('every refused (role, route) → 403 in the /plan/* shape, before any DB call', async () => {
  let refused = 0;
  for (const [res, byMethod] of Object.entries(EXPECT)) {
    for (const [method, allowed] of Object.entries(byMethod)) {
      const [verb, p, body] = REQ[`${res} ${method}`];
      for (const role of ROLES.filter((r) => !allowed.includes(r))) {
        calls.length = 0;
        const r = await call(role, verb, p, body);
        assert.equal(r.status, 403, `${role} ${verb} ${p}: ${r.text}`);
        assert.deepEqual(r.json, { error: { type: 'FORBIDDEN', code: 'forbidden', message: 'Ο ρόλος σου δεν έχει αυτή την πράξη στο Εβδομαδιαίο Εθνικών' } });
        assert.equal(calls.length, 0, `${role} ${verb} ${p}: no DB call`);
        refused += 1;
      }
    }
  }
  // 3 delete-type resources × 3 roles (decision 41), minus the accountant's order delete (owner 4/12/2026, T162),
  // plus the load board's send, its act (123) and the undo of a join (124) × 3 roles each (owner 5/12, E1)
  assert.equal(refused, 17, 'refused cells of the table');
});

test('an unknown role (forged or stale JWT role) is refused everywhere', async () => {
  for (const [verb, p, body] of [...Object.values(REQ), ...ROAD_PATHS]) {
    calls.length = 0;
    const r = await call('driver', verb, p, body);
    assert.equal(r.status, 403, `${verb} ${p}`);
    assert.equal(calls.length, 0);
  }
});

test('no token / a token signed with another secret → 401 before anything; unknown path → 404 after auth', async () => {
  for (const [verb, p, body] of [...Object.values(REQ), ...ROAD_PATHS]) {
    let r = await send(verb, p, { body });
    assert.equal(r.status, 401, `${verb} ${p}`);
    assert.deepEqual(r.json.error, { type: 'AUTH', code: 'unauthorized', message: 'Η σύνδεση έληξε — συνδέσου ξανά' });
    r = await send(verb, p, { body, auth: `Bearer ${await token('owner', 'x', 'another-secret')}` });
    assert.equal(r.status, 401, `forged ${verb} ${p}`);
    // a malformed token (atob throws inside getCaller) is a 401 in the /plan/* shape, never a CF 1101 without CORS
    r = await send(verb, p, { body, auth: 'Bearer a.b.c!!' });
    assert.equal(r.status, 401, `malformed ${verb} ${p}: ${r.text}`);
    assert.equal(r.json.error.type, 'AUTH');
  }
  assert.equal((await send('GET', '/plan/nope')).status, 401, 'auth comes first');
  // the drafts have no DELETE (a delete is POST .../delete, soft) and the transfer no GET / PATCH
  for (const [verb, p] of [['GET', '/plan/nope'], ['POST', '/plan/rt'], ['DELETE', '/plan/orders/17'], ['GET', '/plan/orders'], ['POST', '/plan/restore'],
    ['DELETE', '/plan/drafts/7'], ['GET', '/plan/transfer'], ['PATCH', '/plan/transfer'], ['POST', '/plan/drafts/7'], ['GET', '/plan/drafts/x/history']]) {
    const r = await call('owner', verb, p);
    assert.equal(r.status, 404, `${verb} ${p}`);
    assert.equal(r.json.error.type, 'NOT_FOUND');
  }
  assert.equal(calls.length, 0, 'no DB call on any of these');
});
