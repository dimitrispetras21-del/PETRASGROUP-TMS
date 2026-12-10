import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeDevices, latestStatus, buildPayload, normalizePlate } from '../src/payload.js';

const NOW = '2026-12-06T00:30:00.000Z';

test('activeDevices drops devices whose activeTo is in the past (archived in Geotab)', () => {
  const ds = [{ id: 'b1', activeTo: '2050-01-01T00:00:00.000Z' }, { id: 'b2', activeTo: '2026-01-01T00:00:00.000Z' }, { id: 'b3' }];
  assert.deepEqual(activeDevices(ds, NOW).map((d) => d.id), ['b1', 'b3']);
});

test('latestStatus picks the newest dateTime, null for an empty or missing list', () => {
  assert.equal(latestStatus([]), null);
  assert.equal(latestStatus(undefined), null);
  const s = latestStatus([{ data: 1, dateTime: '2026-12-04T10:00:00.000Z' }, { data: 2, dateTime: '2026-12-05T10:00:00.000Z' }]);
  assert.deepEqual(s, { data: 2, dateTime: '2026-12-05T10:00:00.000Z' });
});

test('buildPayload: one entry per device, metres kept as metres, a device with no reading has nulls', () => {
  const p = buildPayload({
    startedAt: NOW,
    devices: [
      { id: 'b1', name: 'ΚΖΗ1234', licensePlate: 'KZH-1234', vehicleIdentificationNumber: 'VIN1' },
      { id: 'b2', name: 'CB0142HO', licensePlate: '', vehicleIdentificationNumber: '' },
    ],
    results: [[{ data: 503000499.6, dateTime: '2026-12-05T18:00:00.000Z' }], []],
  });
  assert.equal(p.started_at, NOW);
  assert.equal(p.error, null);
  assert.deepEqual(p.devices[0], { device_id: 'b1', name: 'ΚΖΗ1234', plate: 'KZH-1234', vin: 'VIN1', odometer_m: 503000499.6, read_at: '2026-12-05T18:00:00.000Z' });
  assert.deepEqual(p.devices[1], { device_id: 'b2', name: 'CB0142HO', plate: null, vin: null, odometer_m: null, read_at: null });
});

test('buildPayload with an error and no devices: the database writes a failed run', () => {
  assert.deepEqual(buildPayload({ startedAt: NOW, error: 'Geotab Authenticate: InvalidUserException' }),
    { started_at: NOW, devices: [], error: 'Geotab Authenticate: InvalidUserException' });
});

test('buildPayload refuses a results array that does not line up with the devices', () => {
  assert.throws(() => buildPayload({ startedAt: NOW, devices: [{ id: 'b1' }], results: [] }), /results/);
});

test('normalizePlate: spaces, dashes, Greek homoglyphs and O/0 collapse to one form', () => {
  assert.equal(normalizePlate('ΚΖΗ-1234'), normalizePlate('kzh 1234'));
  assert.equal(normalizePlate('CB 0142 HO'), normalizePlate('CB0142H0'));
  assert.equal(normalizePlate(null), '');
});
