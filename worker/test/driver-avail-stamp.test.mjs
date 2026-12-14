// Driver queue (120): «Updated By» and the reset's «Deleted At» are written by the Worker, never taken from the browser
// (Dimitris's question 5/12/2026, ops T245). Two layers, both against worker/src/index.js itself:
//   1. the real bundle in Node, PostgREST stubbed over a tiny in-memory driver_availability table: what the table holds
//      after each write is the proof, for the four facade write paths (POST, batch POST, PATCH, batch PATCH);
//   2. worker-guard --dstamp: the marker is in the source exactly once, and a bundle without it stops the deploy.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC_PATH = path.resolve(HERE, '../src/index.js');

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
async function token(claims) {
  const input = `${b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64u(JSON.stringify({ ...claims, exp: Math.floor(Date.now() / 1000) + 600 }))}`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.JWT_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `${input}.${b64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(input))))}`;
}
const DISPATCHER = { sub: 'kelesmitos', role: 'dispatcher', name: 'Κελεσμήτος' };
async function call(method, rec, body, claims = DISPATCHER) {
  const req = new Request(`https://w.invalid/v0/appTEST/tblDriverAvail${rec ? '/' + rec : ''}`, {
    method,
    headers: { Origin: ORIGIN, Authorization: `Bearer ${await token(claims)}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const res = await worker.fetch(req, env, ctx);
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}

// ---- in-memory PostgREST ----
const jsonRes = (rows, status = 200) => new Response(JSON.stringify(rows), { status, headers: { 'content-type': 'application/json' } });
const DRIVERS = [{ id: 46, legacy_id: 'recDRIVER046' }, { id: 47, legacy_id: 'recDRIVER047' }];
const listOf = (v, op) => { const m = new RegExp(`^${op}\\.\\((.*)\\)$`).exec(v || ''); return m ? m[1].split(',').map((s) => s.replace(/^"|"$/g, '')) : null; };
let ROWS, calls, nextId;
const realConsole = { log: console.log, error: console.error, warn: console.warn };
beforeEach(() => {
  console.log = console.warn = console.error = () => {};
  nextId = 1;
  ROWS = [{ id: 900, legacy_id: 'recAVAIL0900', driver_id: 46, week_start: '2026-12-05', available_on: '2026-12-09', status_text: null,
    updated_by: 'Old Name', updated_at: '2026-12-05T07:53:03+00:00', created_at: '2026-12-05T07:53:03+00:00', deleted_at: null }];
  calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const method = init.method || 'GET';
    const table = u.pathname.replace(/^\/rest\/v1\//, '');
    const body = init.body ? JSON.parse(init.body) : undefined;
    const p = u.searchParams;
    calls.push({ method, table, params: [...p], body });
    if (table === 'drivers' && method === 'GET') {
      const ids = listOf(p.get('id'), 'in'); if (ids) return jsonRes(DRIVERS.filter((d) => ids.includes(String(d.id))));
      const leg = listOf(p.get('legacy_id'), 'in'); if (leg) return jsonRes(DRIVERS.filter((d) => leg.includes(d.legacy_id)));
      const eq = p.get('legacy_id'); if (eq?.startsWith('eq.')) return jsonRes(DRIVERS.filter((d) => d.legacy_id === eq.slice(3)));
      return jsonRes(DRIVERS);
    }
    if (table === 'driver_availability') {
      const eq = p.get('legacy_id');
      const leg = listOf(eq, 'in');
      const pick = (r) => (leg ? leg.includes(r.legacy_id) : eq?.startsWith('eq.') ? r.legacy_id === eq.slice(3) : true);
      if (method === 'GET') return jsonRes(ROWS.filter(pick).map((r) => ({ ...r })));
      if (method === 'POST') {
        const out = (Array.isArray(body) ? body : [body]).map((r) => ({ id: 1000 + nextId++, updated_at: '2026-12-07T08:00:00+00:00', created_at: '2026-12-07T08:00:00+00:00', deleted_at: null, status_text: null, available_on: null, ...r }));
        ROWS.push(...out);
        return jsonRes(out.map((r) => ({ ...r })), 201);
      }
      if (method === 'PATCH') {
        const hit = ROWS.filter(pick);
        for (const r of hit) Object.assign(r, body);
        return jsonRes(hit.map((r) => ({ ...r })));
      }
    }
    if (table === 'audit_log' && method === 'POST') return jsonRes(Array.isArray(body) ? body : [body], 201);
    if (table === 'rpc/log_unknown_field') return jsonRes(null);
    throw new Error(`unmocked fetch: ${method} ${table}?${p}`);
  };
});
afterEach(() => { Object.assign(console, realConsole); });
const row = (leg) => ROWS.find((r) => r.legacy_id === leg);
const audits = () => calls.filter((c) => c.table === 'audit_log' && c.method === 'POST');
const isNow = (iso) => Math.abs(Date.now() - Date.parse(iso)) < 60_000;

test('POST: «Updated By» is the token\'s name, whatever the browser sent', async () => {
  const r = await call('POST', null, { fields: { Driver: ['recDRIVER047'], 'Week Start': '2026-12-05', 'Available On': '2026-12-10', 'Updated By': 'Someone Else' } });
  assert.equal(r.status, 201, r.text);
  const created = ROWS.find((x) => x.driver_id === 47);
  assert.ok(created, 'the row was written');
  assert.equal(created.updated_by, 'Κελεσμήτος');
  assert.equal(r.json.fields['Updated By'], 'Κελεσμήτος');
  assert.equal(audits()[0].body.actor, 'kelesmitos');
});

test('POST with no «Updated By» at all still records who did it; a token without a name falls back to its sub', async () => {
  const r = await call('POST', null, { fields: { Driver: ['recDRIVER047'], 'Week Start': '2026-12-05', 'Status Text': 'φεύγει Πέμπτη' } }, { sub: 'pantelis', role: 'dispatcher' });
  assert.equal(r.status, 201, r.text);
  assert.equal(ROWS.find((x) => x.driver_id === 47).updated_by, 'pantelis');
});

test('batch POST: every row gets the token\'s name', async () => {
  const r = await call('POST', null, { records: [
    // the same keys in both rows: real PostgREST refuses a bulk insert whose objects differ (the stub would not)
    { fields: { Driver: ['recDRIVER046'], 'Week Start': '2026-12-12', 'Available On': '2026-12-15', 'Updated By': 'x' } },
    { fields: { Driver: ['recDRIVER047'], 'Week Start': '2026-12-12', 'Available On': '2026-12-16', 'Updated By': 'y' } }
  ] });
  assert.ok(r.status === 200 || r.status === 201, r.text);
  const made = ROWS.filter((x) => x.week_start === '2026-12-12');
  assert.equal(made.length, 2);
  assert.deepEqual(made.map((x) => x.updated_by), ['Κελεσμήτος', 'Κελεσμήτος']);
});

test('PATCH reset: «Deleted At» is the server\'s time, not the browser\'s, and «Updated By» the token\'s name', async () => {
  const r = await call('PATCH', 'recAVAIL0900', { fields: { 'Deleted At': '2001-01-01T00:00:00.000Z', 'Updated By': 'Someone Else' } });
  assert.equal(r.status, 200, r.text);
  const x = row('recAVAIL0900');
  assert.notEqual(x.deleted_at, '2001-01-01T00:00:00.000Z');
  assert.ok(isNow(x.deleted_at), `deleted_at ${x.deleted_at} is the server's now`);
  assert.equal(x.updated_by, 'Κελεσμήτος');
});

test('PATCH restore: «Deleted At» null stays null (bringing a row back still works)', async () => {
  row('recAVAIL0900').deleted_at = '2026-12-05T07:54:42+00:00';
  const r = await call('PATCH', 'recAVAIL0900', { fields: { 'Deleted At': null } });
  assert.equal(r.status, 200, r.text);
  assert.equal(row('recAVAIL0900').deleted_at, null);
  assert.equal(row('recAVAIL0900').updated_by, 'Κελεσμήτος');
});

test('PATCH of the day only: «Deleted At» is not touched, «Updated By» is the token\'s name', async () => {
  const r = await call('PATCH', 'recAVAIL0900', { fields: { 'Available On': '2026-12-11' } });
  assert.equal(r.status, 200, r.text);
  const x = row('recAVAIL0900');
  assert.equal(x.available_on, '2026-12-11');
  assert.equal(x.deleted_at, null);
  assert.equal(x.updated_by, 'Κελεσμήτος');
  const sent = calls.find((c) => c.method === 'PATCH' && c.table === 'driver_availability').body;
  assert.equal('deleted_at' in sent, false, 'a stamp never adds a column the request did not set, except the actor');
});

test('batch PATCH: each patch is stamped', async () => {
  const r = await call('PATCH', null, { records: [{ id: 'recAVAIL0900', fields: { 'Deleted At': '1999-09-09T00:00:00.000Z', 'Updated By': 'z' } }] });
  assert.equal(r.status, 200, r.text);
  const x = row('recAVAIL0900');
  assert.ok(isNow(x.deleted_at), `deleted_at ${x.deleted_at} is the server's now`);
  assert.equal(x.updated_by, 'Κελεσμήτος');
});

test('a request whose only field is «Updated By» is still a write by the caller, never an empty-request bypass', async () => {
  const r = await call('PATCH', 'recAVAIL0900', { fields: { 'Updated By': 'Forged' } });
  assert.equal(r.status, 200, r.text);
  assert.equal(row('recAVAIL0900').updated_by, 'Κελεσμήτος');
});

test('a request with no writable field is still refused: the stamp never turns it into a write', async () => {
  const r = await call('PATCH', 'recAVAIL0900', { fields: { 'Nonexistent Label': 1 } });
  assert.equal(r.status, 400, r.text);
  assert.equal(calls.some((c) => c.method === 'PATCH' && c.table === 'driver_availability'), false);
});

test('a reset value that is not a date ("" or junk) is a 400 with no write, never a silent reset', async () => {
  for (const bad of ['', 'x', 0, false]) {
    calls = [];
    const r = await call('PATCH', 'recAVAIL0900', { fields: { 'Deleted At': bad } });
    assert.equal(r.status, 400, `${JSON.stringify(bad)}: ${r.text}`);
    assert.match(r.json.error, /deleted_at/);
    assert.equal(calls.some((c) => c.method === 'PATCH' && c.table === 'driver_availability'), false);
  }
  assert.equal(row('recAVAIL0900').deleted_at, null);
  const r = await call('POST', null, { fields: { Driver: ['recDRIVER047'], 'Week Start': '2026-12-05', 'Available On': '2026-12-10', 'Deleted At': '' } });
  assert.equal(r.status, 400, r.text);
  assert.equal(ROWS.some((x) => x.driver_id === 47), false);
});

test('DELETE (the owner reaches it through «*»): soft delete at server time, «Updated By» the owner\'s name', async () => {
  const r = await call('DELETE', 'recAVAIL0900', undefined, { sub: 'dimitris', role: 'owner', name: 'Dimitris Petras' });
  assert.equal(r.status, 200, r.text);
  const x = row('recAVAIL0900');
  assert.ok(isNow(x.deleted_at), `deleted_at ${x.deleted_at}`);
  assert.equal(x.updated_by, 'Dimitris Petras');
});

// ---- worker-guard --dstamp ----
const TOOL = path.resolve(HERE, '../tools/worker-guard.mjs');
const index = readFileSync(SRC_PATH, 'utf8');
const rules = readFileSync(path.resolve(HERE, '../src/import-rules.mjs'), 'utf8');
const parser = readFileSync(path.resolve(HERE, '../../core/dkv-parser.js'), 'utf8');
const dir = mkdtempSync(path.join(tmpdir(), 'worker-guard-dstamp-'));
const write = (name, text) => { const f = path.join(dir, name); writeFileSync(f, text); return f; };
const run = (file, ...args) => { const r = spawnSync(process.execPath, [TOOL, file, ...args], { encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
const FLAGS = readFileSync(path.resolve(HERE, '../guard-flags.txt'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#'))[0].split(/\s+/);
const MARK = 'serverStamps: { actor: "updated_by"';
const bundle = index + '\n' + rules + '\n' + parser;
const BUNDLE = write('bundle.js', bundle);
const BEFORE = write('before.js', bundle.split(MARK).join('serverStampsGone: { actor: "updated_by"'));
const TWICE = write('twice.js', bundle + '\n' + MARK + ' },\n');
const WITHOUT = FLAGS.slice(0, FLAGS.indexOf('--dstamp'));

test('guard-flags.txt has --dstamp 1, and this source passes with it', () => {
  assert.equal(FLAGS[FLAGS.indexOf('--dstamp') + 1], '1');
  assert.equal(index.split(MARK).length - 1, 1);
  const r = run(BUNDLE, ...FLAGS);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /GUARD OK \(\d+ markers, .*llocal=1, dstamp=1[,)]/);
  assert.equal(run(BUNDLE, ...WITHOUT, '--dstamp', '0').code, 1);
});

test('the Worker before it: --dstamp 0 OK, --dstamp 1 STOP; twice = STOP; without --dstamp as before', () => {
  assert.equal(run(BEFORE, ...WITHOUT, '--dstamp', '0').code, 0);
  assert.equal(run(BEFORE, ...WITHOUT, '--dstamp', '1').code, 1);
  assert.equal(run(TWICE, ...WITHOUT, '--dstamp', '1').code, 1);
  const a = run(BEFORE, ...WITHOUT), b = run(BUNDLE, ...WITHOUT, '--dstamp', '1');
  assert.equal(a.code, 0, a.out);
  const n = (out) => Number(/GUARD OK \((\d+) markers/.exec(out)[1]);
  assert.equal(n(b.out), n(a.out) + 1);
});

test('usage: --dstamp 1 needs --llocal 1; a wrong flag name or value, or a flag after it, is exit 2, never OK', () => {
  const noLocal = WITHOUT.slice(0, -1).concat('0');
  assert.equal(run(BUNDLE, ...noLocal, '--dstamp', '1').code, 2);
  assert.equal(run(BUNDLE, ...WITHOUT, '--dstampx', '1').code, 2);
  assert.equal(run(BUNDLE, ...WITHOUT, '--dstamp', '2').code, 2);
  assert.equal(run(BUNDLE, ...WITHOUT, '--dstamp', '1', '--zz', '1').code, 2);
});
