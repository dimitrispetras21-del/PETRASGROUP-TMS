// A /costs/* READ that meets the statement timeout (PostgREST 57014, 8 s) answers 503 with words the Costs page shows,
// not the bare «Costs request failed» 500 (ops T233/T234, production 2/12: ct_v_rt_pnl timed out while the database
// swapped, and the page said only «Costs request failed»). Same rule as /plan/* «slow», which also counts PostgREST's
// PGRST003 (no free connection) and PGRST002 (schema cache not ready). Any other failure, and a write, keeps the 500. Runs the real Worker with a fake PostgREST.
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
async function call(p, method = 'GET', body) {
  const res = await worker.fetch(new Request(`https://w.invalid${p}`, { method, headers: { Origin: ORIGIN,
    'Content-Type': 'application/json', Authorization: `Bearer ${await token('owner')}` },
  body: body ? JSON.stringify(body) : undefined }), env, { waitUntil() {} });
  return { status: res.status, json: await res.json().catch(() => null) };
}

// What PostgREST sends when the statement timeout cancels a query (the body the production Worker logged 2/12).
const TIMEOUT = { code: '57014', details: null, hint: null, message: 'canceling statement due to statement timeout' };
const OTHER = { code: 'XX000', details: null, hint: null, message: 'internal error' };
let answer; let calls;
const realFetch = globalThis.fetch;
const realError = console.error;
beforeEach(() => {
  console.error = () => {};
  calls = 0;
  globalThis.fetch = async () => { calls++; return new Response(JSON.stringify(answer), { status: 500, headers: { 'content-type': 'application/json' } }); };
});
afterEach(() => { globalThis.fetch = realFetch; console.error = realError; });

for (const p of ['/costs/pnl', '/costs/rt', '/costs/lookups']) {
  test(`GET ${p} that times out: 503 with the slow words, never «Costs request failed»`, async () => {
    answer = TIMEOUT;
    const r = await call(p);
    assert.ok(calls > 0, 'the fake database was reached');
    assert.equal(r.status, 503);
    assert.match(r.json.error, /^Η βάση άργησε να απαντήσει, τα νούμερα δεν φορτώθηκαν· ξαναδοκίμασε σε λίγο \(slow\)$/);
  });
}

for (const [code, words] of [['PGRST003', 'Η βάση δεν είχε ελεύθερη σύνδεση'], ['PGRST002', 'Η βάση δεν ήταν έτοιμη']]) {
  test(`GET /costs/pnl answered ${code} by PostgREST: 503 «${words}», the same as /plan/*`, async () => {
    answer = { code, details: null, hint: null, message: 'x' };
    const r = await call('/costs/pnl');
    assert.equal(r.status, 503);
    assert.equal(r.json.error, `${words}, τα νούμερα δεν φορτώθηκαν· ξαναδοκίμασε σε λίγο (slow)`);
  });
}

test('GET /costs/pnl failing for another reason: today\'s 500, unchanged', async () => {
  answer = OTHER;
  const r = await call('/costs/pnl');
  assert.equal(r.status, 500);
  assert.equal(r.json.error, 'Costs request failed');
});

test('a write that times out keeps the 500: one statement timing out says nothing about the others', async () => {
  answer = TIMEOUT;
  const r = await call('/costs/ledger/50', 'PATCH', { cancel: true, reason: 'δεν έγινε' });   // reads the line first: that read times out
  assert.ok(calls > 0, 'the write reached the fake database');
  assert.notEqual(r.status, 503);
  assert.doesNotMatch(String(r.json && r.json.error), /άργησε/);
});
