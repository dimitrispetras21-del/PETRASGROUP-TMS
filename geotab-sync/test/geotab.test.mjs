import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geotabCall, authenticate, readOdometers } from '../src/geotab.js';

const fakeFetch = (handler) => {
  const calls = [];
  const fn = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    const out = handler(body, url);
    return { ok: out.status ? out.status < 400 : true, status: out.status || 200, json: async () => out.json };
  };
  fn.calls = calls;
  return fn;
};

test('authenticate uses the server Geotab returns in path, my.geotab.com for ThisServer', async () => {
  let f = fakeFetch(() => ({ json: { result: { path: 'my123.geotab.com', credentials: { sessionId: 's' } } } }));
  assert.deepEqual(await authenticate(f, { database: 'd', userName: 'u', password: 'p' }), { server: 'my123.geotab.com', credentials: { sessionId: 's' } });
  assert.equal(f.calls[0].url, 'https://my.geotab.com/apiv1');
  f = fakeFetch(() => ({ json: { result: { path: 'ThisServer', credentials: { sessionId: 's' } } } }));
  assert.equal((await authenticate(f, { database: 'd', userName: 'u', password: 'p' })).server, 'my.geotab.com');
});

test('a Geotab error is thrown with the method name and never with the password', async () => {
  const f = fakeFetch(() => ({ json: { error: { name: 'JSONRPCError', message: 'Incorrect login credentials' } } }));
  await assert.rejects(authenticate(f, { database: 'd', userName: 'u', password: 'SECRET-PW' }), (e) => {
    assert.match(e.message, /^Geotab Authenticate: Incorrect login credentials$/);
    assert.doesNotMatch(e.message, /SECRET-PW/);
    return true;
  });
});

test('an HTTP failure is thrown, not read as an empty answer', async () => {
  const f = fakeFetch(() => ({ status: 503, json: {} }));
  await assert.rejects(geotabCall(f, 'my.geotab.com', 'Get', {}), /Geotab Get: HTTP 503/);
});

test('readOdometers: Get Device, then ONE ExecuteMultiCall with one StatusData call per active device, fromDate = toDate = now', async () => {
  const NOW = '2026-12-06T00:30:00.000Z';
  const f = fakeFetch((b) => {
    if (b.method === 'Get') return { json: { result: [{ id: 'b1' }, { id: 'b2', activeTo: '2020-01-01T00:00:00.000Z' }] } };
    return { json: { result: [[{ data: 1000, dateTime: NOW }]] } };
  });
  const r = await readOdometers(f, { server: 's.geotab.com', credentials: { sessionId: 'x' } }, 'DiagnosticOdometerAdjustmentId', NOW);
  assert.deepEqual(r.devices.map((d) => d.id), ['b1']);
  assert.equal(f.calls.length, 2);
  const mc = f.calls[1].body;
  assert.equal(mc.method, 'ExecuteMultiCall');
  assert.equal(mc.params.calls.length, 1);
  assert.deepEqual(mc.params.calls[0].params.search, { deviceSearch: { id: 'b1' }, diagnosticSearch: { id: 'DiagnosticOdometerAdjustmentId' }, fromDate: NOW, toDate: NOW });
  assert.deepEqual(mc.params.credentials, { sessionId: 'x' });
});

test('readOdometers with no active device makes no MultiCall', async () => {
  const f = fakeFetch(() => ({ json: { result: [] } }));
  const r = await readOdometers(f, { server: 's', credentials: {} }, 'X', '2026-12-06T00:30:00.000Z');
  assert.deepEqual(r, { devices: [], results: [] });
  assert.equal(f.calls.length, 1);
});
