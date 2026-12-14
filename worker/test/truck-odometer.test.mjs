// TRUCK ODOMETER (122, owner 14/12/2026): the truck's kilometres through the facade. The real bundle in Node, PostgREST
// stubbed: what each role reads, that nobody writes, and the deploy guard's --odo marker.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, '../src/index.js');
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === '@cloudflare/puppeteer') return { url: 'data:text/javascript,export default {}', shortCircuit: true };
  return next(spec, ctx);
}`));
const { default: worker } = await import(pathToFileURL(SRC).href);

const ORIGIN = 'https://dimitrispetras21-del.github.io';
const env = { JWT_SECRET: 'test-secret-not-real', ALLOWED_ORIGIN: ORIGIN, SUPABASE_URL: 'https://db.invalid', SUPABASE_SERVICE_KEY: 'svc-test' };
const b64u = (b) => Buffer.from(b).toString('base64url');
async function call(method, role, rec, body) {
  const input = `${b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64u(JSON.stringify({ sub: 'u', role, name: 'U', exp: Math.floor(Date.now() / 1000) + 600 }))}`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.JWT_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = b64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(input))));
  const res = await worker.fetch(new Request(`https://w.invalid/v0/appTEST/tblOdo4Kq9GtXm2Lw${rec ? '/' + rec : ''}`, {
    method, headers: { Origin: ORIGIN, Authorization: `Bearer ${input}.${sig}`, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body)
  }), env, { waitUntil() {} });
  return { status: res.status, json: await res.json().catch(() => null) };
}

// the view's own columns (122): a select of anything else answers 400, as PostgREST does
const COLS = ['id', 'legacy_id', 'truck_id', 'odometer_km', 'read_at', 'checked_at', 'source', 'decreased', 'checked_age_hours', 'deleted_at'];
let writes;
before(() => {
  writes = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url); const table = u.pathname.replace(/^\/rest\/v1\//, '');
    const reply = (rows, status = 200) => new Response(JSON.stringify(rows), { status, headers: { 'content-type': 'application/json' } });
    if (table === 'trucks') return reply([{ id: 7, legacy_id: 'recTRUCK007' }]);
    if (table !== 'v_truck_odometer') return reply([]);
    if ((init.method || 'GET') !== 'GET') { writes.push(init.method); return reply([]); }
    const asked = (u.searchParams.get('select') || '*').split(',').filter((c) => c !== '*');
    const order = (u.searchParams.get('order') || '').split(',').filter(Boolean).map((c) => c.split('.')[0]);
    const bad = [...asked, ...order].find((c) => !COLS.includes(c));
    if (bad) return reply({ code: '42703', message: `column ${bad} does not exist` }, 400);
    return reply([{ id: 7, legacy_id: 'odo7', truck_id: 7, odometer_km: 503000, checked_at: '2026-12-14T00:30:00+00:00', decreased: false, deleted_at: null }]);
  };
});

test('owner, management, accountant and dispatcher read the km, linked to the truck; warehouse does not', async () => {
  for (const role of ['owner', 'management', 'accountant', 'dispatcher']) {
    const r = await call('GET', role);
    assert.equal(r.status, 200, role + JSON.stringify(r.json));
    assert.deepEqual(r.json.records.map((x) => x.fields), [{ 'Odometer km': 503000, 'Checked At': '2026-12-14T00:30:00+00:00', Decreased: false, Truck: ['recTRUCK007'] }]);
  }
  assert.equal((await call('GET', 'warehouse')).status, 403);
});

test('nobody writes the km through the facade, owner included', async () => {
  for (const role of ['owner', 'management', 'accountant', 'dispatcher', 'warehouse']) {
    assert.equal((await call('POST', role, null, { fields: { 'Odometer km': 1 } })).status, 403, role);
    assert.equal((await call('PATCH', role, 'odo7', { fields: { 'Odometer km': 1 } })).status, 403, role);
    assert.equal((await call('DELETE', role, 'odo7')).status, 403, role);
  }
  assert.deepEqual(writes, []);
});

test('guard --odo: the marker exactly once; missing, twice, or a wrong flag never says OK', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'guard-odo-'));
  const src = ['../src/index.js', '../src/import-rules.mjs', '../../core/dkv-parser.js'].map((f) => readFileSync(path.join(HERE, f), 'utf8')).join('\n');
  const MARK = 'pg: "v_truck_odometer"';
  const file = (name, text) => { const f = path.join(dir, name); writeFileSync(f, text); return f; };
  const flags = readFileSync(path.join(HERE, '../guard-flags.txt'), 'utf8').split('\n').find((l) => l.startsWith('--')).trim().split(' ');
  assert.deepEqual(flags.slice(-2), ['--odo', '1']);
  const run = (f, args) => spawnSync(process.execPath, [path.join(HERE, '../tools/worker-guard.mjs'), f, ...args], { encoding: 'utf8' });
  const base = flags.slice(0, -2);
  const now = file('now.js', src), before = file('before.js', src.replace(MARK, 'pg: "gone"')), twice = file('twice.js', src + '\n' + MARK);
  const ok = run(now, flags);
  assert.equal(ok.status, 0, ok.stdout + ok.stderr);
  assert.match(ok.stdout, /GUARD OK \(\d+ markers, .*dstamp=1, odo=1\)/);
  assert.equal(run(now, [...base, '--odo', '0']).status, 1);
  assert.equal(run(before, [...base, '--odo', '0']).status, 0);
  assert.equal(run(before, flags).status, 1);
  assert.equal(run(twice, flags).status, 1);
  assert.equal(run(now, [...base, '--odox', '1']).status, 2);
  assert.equal(run(now, [...base.slice(0, -1), '0', '--odo', '1']).status, 2);
});
