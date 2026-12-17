import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSync } from '../src/index.js';

const ENV = { GEOTAB_DATABASE: 'petrasgroup', GEOTAB_USER: 'u', GEOTAB_PASSWORD: 'SECRET-PW', ODOMETER_DIAGNOSTIC: 'DiagnosticOdometerAdjustmentId', DRY_RUN: '0' };
const NOW = '2026-12-06T00:30:00.000Z';

const geotab = ({ failAuth = 0 } = {}) => {
  let auth = 0;
  return async (_url, init) => {
    const b = JSON.parse(init.body);
    const json = (x) => ({ ok: true, status: 200, json: async () => x });
    if (b.method === 'Authenticate') {
      auth++;
      if (auth <= failAuth) return { ok: false, status: 503, json: async () => ({}) };
      return json({ result: { path: 'ThisServer', credentials: { sessionId: 's' } } });
    }
    if (b.method === 'Get') return json({ result: [{ id: 'b1', name: 'KZH1234' }] });
    return json({ result: [[{ data: 503000400, dateTime: '2026-12-05T18:00:00.000Z' }]] });
  };
};
const deps = (over = {}) => {
  const d = { fetch: geotab(), sleep: async () => { d.slept = (d.slept || 0) + 1; }, now: () => NOW, ingested: [],
    ingest: async (p) => { d.ingested.push(p); return { status: 'ok' }; }, ...over };
  return d;
};

test('a good night: one ingest call with the device and its metres', async () => {
  const d = deps();
  assert.deepEqual(await runSync(ENV, d), { status: 'ok' });
  assert.equal(d.ingested.length, 1);
  assert.deepEqual(d.ingested[0].devices[0], { device_id: 'b1', name: 'KZH1234', plate: null, vin: null, odometer_m: 503000400, read_at: '2026-12-05T18:00:00.000Z' });
  assert.equal(d.ingested[0].error, null);
});

test('Geotab down once: waits and retries, then ingests normally', async () => {
  const d = deps({ fetch: geotab({ failAuth: 1 }) });
  await runSync(ENV, d);
  assert.equal(d.slept, 1);
  assert.equal(d.ingested[0].devices.length, 1);
});

test('Geotab down twice: ingests a failed run with the error, never with the password', async () => {
  const d = deps({ fetch: geotab({ failAuth: 2 }) });
  await runSync(ENV, d);
  assert.deepEqual(d.ingested[0].devices, []);
  assert.equal(d.ingested[0].error, 'Geotab Authenticate: HTTP 503');
  assert.doesNotMatch(JSON.stringify(d.ingested[0]), /SECRET-PW/);
});

test('DRY_RUN=1 reads Geotab and does not write', async () => {
  const d = deps();
  const r = await runSync({ ...ENV, DRY_RUN: '1' }, d);
  assert.equal(r.dry_run, true);
  assert.equal(r.payload.devices.length, 1);
  assert.equal(d.ingested.length, 0);
});

test('a missing secret or diagnostic is an error before any call, not an empty night', async () => {
  const d = deps();
  await assert.rejects(runSync({ ...ENV, GEOTAB_PASSWORD: '' }, d), /missing GEOTAB_PASSWORD/);
  await assert.rejects(runSync({ ...ENV, ODOMETER_DIAGNOSTIC: '' }, d), /missing ODOMETER_DIAGNOSTIC/);
  assert.equal(d.ingested.length, 0);
});

test('the database refusing the ingest is thrown, so the cron run shows as failed in Workers Logs', async () => {
  const d = deps({ ingest: async () => { throw new Error('connection refused'); } });
  await assert.rejects(runSync(ENV, d), /connection refused/);
});
