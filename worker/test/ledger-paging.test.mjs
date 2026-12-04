// GET /costs/ledger/:driver reads EVERY line of the driver's card (ops T6, ValueDriven 4/12/2026). It was one read
// of «limit 2000» while PostgREST answers at most 1,000 rows (db-max-rows): driver 34 had 1,134 lines on 4/12 and
// the card lost the oldest 134 in silence. Now: pages of 1,000 by offset up to the exact count from dl_entries;
// fewer rows than the count is an error (a 500), never a short card. The fake PostgREST honours limit, offset, order
// (entry_date.desc, id.desc), driver_id, the entry_date range, count=exact and db-max-rows.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { register } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === '@cloudflare/puppeteer') return { url: 'data:text/javascript,export default {}', shortCircuit: true };
  return next(spec, ctx);
}`));
const { default: worker } = await import(pathToFileURL(path.resolve(HERE, '../src/index.js')).href);

const ORIGIN = 'https://dimitrispetras21-del.github.io';
const env = { JWT_SECRET: 'test-secret-not-real', ALLOWED_ORIGIN: ORIGIN, SUPABASE_URL: 'https://db.invalid', SUPABASE_SERVICE_KEY: 'svc-test' };
const b64u = (b) => Buffer.from(b).toString('base64url');
async function token(role) {
  const input = `${b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))}.${b64u(JSON.stringify({ sub: 'tester', role, exp: Math.floor(Date.now() / 1000) + 600 }))}`;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.JWT_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return `${input}.${b64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(input))))}`;
}
async function get(q) {
  const res = await worker.fetch(new Request(`https://w.invalid/costs/ledger/${q}`, { headers: { Origin: ORIGIN,
    Authorization: `Bearer ${await token('owner')}` } }), env, { waitUntil() {} });
  return { status: res.status, json: await res.json().catch(() => null) };
}

const MAX_ROWS = 1000;
let lines; let calls; let onPage;
const realFetch = globalThis.fetch;
const realError = console.error;
const inScope = (sp, r) => sp.getAll('driver_id').every((f) => f === `eq.${r.driver_id}`)
  && sp.getAll('entry_date').every((f) => (f.startsWith('gte.') ? r.entry_date >= f.slice(4) : f.startsWith('lte.') ? r.entry_date <= f.slice(4) : assert.fail(f)));
beforeEach(() => {
  console.error = () => {};
  calls = []; onPage = () => {};
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    const name = u.pathname.replace(/^\/rest\/v1\//, '');
    const sp = u.searchParams;
    const prefer = (init.headers || {}).Prefer;
    calls.push({ name, ...Object.fromEntries(sp), prefer });
    const headers = { 'content-type': 'application/json' };
    if (name === 'dl_v_rt_gap') return new Response('[]', { headers });
    if (name === 'dl_v_entries') onPage(calls.filter((c) => c.name === 'dl_v_entries').length); // a write between pages
    const live = lines.filter((r) => inScope(sp, r));
    if (name === 'dl_entries') {
      assert.equal(prefer, 'count=exact');
      headers['content-range'] = live.length ? `0-0/${live.length}` : '*/0';
      return new Response(JSON.stringify(live.slice(0, 1).map((r) => ({ id: r.id }))), { headers });
    }
    assert.equal(name, 'dl_v_entries');
    assert.equal(prefer, undefined, 'never count=exact on the view');
    assert.equal(sp.get('order'), 'entry_date.desc,id.desc');
    const sorted = live.sort((a, b) => (a.entry_date < b.entry_date ? 1 : a.entry_date > b.entry_date ? -1 : b.id - a.id));
    const off = Number(sp.get('offset') || 0);
    return new Response(JSON.stringify(sorted.slice(off, off + Math.min(Number(sp.get('limit')), MAX_ROWS))), { headers });
  };
});
afterEach(() => { globalThis.fetch = realFetch; console.error = realError; });
const mk = (n, driver = 34) => Array.from({ length: n }, (_, i) => ({ id: i + 1, driver_id: driver,
  entry_date: `${2025 + Math.floor(i * 2 / n)}-${String(1 + (i % 12)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}` }));
const views = () => calls.filter((c) => c.name === 'dl_v_entries');

test('1,134 lines (driver 34 on 4/12): two pages, every line, newest first, the oldest included', async () => {
  lines = [...mk(1134), ...mk(50, 7).map((r) => ({ ...r, id: r.id + 5000 }))];
  const r = await get('34');
  assert.equal(r.status, 200);
  assert.equal(r.json.records.length, 1134);
  assert.equal(new Set(r.json.records.map((x) => x.id)).size, 1134, 'no line twice');
  assert.equal(views().length, 2);
  assert.deepStrictEqual(views().map((c) => c.offset), [undefined, '1000']);
  const dates = r.json.records.map((x) => x.entry_date);
  assert.deepStrictEqual(dates, dates.slice().sort().reverse(), 'newest first across the page boundary');
});

test('under 1,000 lines: one read of the view, as before', async () => {
  lines = mk(908);
  const r = await get('34');
  assert.equal(r.status, 200);
  assert.equal(r.json.records.length, 908);
  assert.equal(views().length, 1);
});

test('?year=: the count and every page take the same range', async () => {
  lines = mk(1500);
  const r = await get('34?year=2025');
  const want = lines.filter((x) => x.entry_date.startsWith('2025')).length;
  assert.equal(r.status, 200);
  assert.equal(r.json.records.length, want);
  for (const c of calls.filter((x) => x.name !== 'dl_v_rt_gap')) assert.ok(c.entry_date, `${c.name} carries the range`);
});

test('a line deleted between the pages: an error, never a short card', async () => {
  lines = mk(1134);
  onPage = (n) => { if (n === 2) lines = lines.slice(1); };
  const r = await get('34');
  assert.equal(r.status, 500);
});
