// tests/loc-hours.test.js — run: node --test tests/loc-hours.test.js
// core/loc-hours.js (owner 10/12/2026): a place's hours ON THE STOP'S DAY, the one reader for the driver sheet
// (print.html hoursLine) and the international order form (orders_intl.js _oiLocHoursFill).
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const LH = require('../core/loc-hours.js');

const W = 'Mon–Fri 08:00–16:00 · Sat closed · Sun 08:00–16:00';
const pick = h => h && { wd: h.wd, date: h.date, val: h.val, closed: h.closed, from: h.from, to: h.to };

test('the day of the written date: 13/12/2026 is a Sunday, 12/12 a closed Saturday, 14/12 a Monday', () => {
  assert.deepStrictEqual(pick(LH.on(W, '2026-12-13')), { wd: 0, date: '13/12', val: '08:00–16:00', closed: false, from: '08:00', to: '16:00' });
  assert.deepStrictEqual(pick(LH.on(W, '2026-12-12T07:00:00')), { wd: 6, date: '12/12', val: 'closed', closed: true, from: null, to: null });
  assert.strictEqual(LH.on(W, '2026-12-14').val, '08:00–16:00');
});

test('every hours form the Excel import wrote', () => {
  const D = 'Mon–Fri 24h · Sat until 17:00 · Sun from 06:00';
  assert.deepStrictEqual([LH.on(D, '2026-12-15').from, LH.on(D, '2026-12-15').to], [null, null]);
  assert.deepStrictEqual([LH.on(D, '2026-12-12').from, LH.on(D, '2026-12-12').to], [null, '17:00']);
  assert.deepStrictEqual([LH.on(D, '2026-12-13').from, LH.on(D, '2026-12-13').to], ['06:00', null]);
  const N = 'Mon–Fri 06:00–04:00 next day · Sat 06:00–17:00 · Sun 06:00–18:00';
  assert.deepStrictEqual([LH.on(N, '2026-12-14').from, LH.on(N, '2026-12-14').to], ['06:00', null]);
  const K = 'Tue–Sat 22:00–04:00 · Sun 04:30–07:00 · Mon 03:30–07:00';
  assert.deepStrictEqual([LH.on(K, '2026-12-16').from, LH.on(K, '2026-12-16').to], ['22:00', null], 'a night window has no «to» on the same day');
  assert.strictEqual(LH.on(K, '2026-12-14').val, '03:30–07:00');
  assert.strictEqual(LH.on('Mon–Sun 05:00–10:00', '2026-12-17').to, '10:00');
});

test('a range that wraps the week, and the first segment wins', () => {
  assert.strictEqual(LH.on('Sat–Mon 05:00–09:00 · Tue–Fri 06:00–18:00', '2026-12-13').val, '05:00–09:00');
  assert.strictEqual(LH.on('Sat–Mon 05:00–09:00 · Tue–Fri 06:00–18:00', '2026-12-16').val, '06:00–18:00');
});

test('null, never a guess: hand-written text, a day not listed, no day', () => {
  assert.strictEqual(LH.on('08.00-14.00 (ΣΚ 08.00-12.00)', '2026-12-13'), null);
  assert.strictEqual(LH.on('Mon–Fri 08:00–16:00', '2026-12-12'), null);
  assert.strictEqual(LH.on(W, ''), null);
  assert.strictEqual(LH.on('', '2026-12-13'), null);
  assert.strictEqual(LH.on(W, 'not-a-date'), null);
});

test('said in Greek for the driver, English for the partner', () => {
  const sat = LH.on(W, '2026-12-12'), sun = LH.on('Mon–Fri 24h · Sat until 17:00 · Sun from 06:00', '2026-12-13');
  assert.deepStrictEqual([LH.dayName(sat, 'el'), LH.say(sat, 'el')], ['Σαβ', 'ΚΛΕΙΣΤΑ']);
  assert.deepStrictEqual([LH.dayName(sat, 'en'), LH.say(sat, 'en')], ['Sat', 'CLOSED']);
  assert.strictEqual(LH.say(sun, 'el'), 'από 06:00');
  assert.strictEqual(LH.say(sun, 'en'), 'from 06:00');
});

test('every page that reads hours loads the one reader, and the service worker caches it', () => {
  const root = path.join(__dirname, '..');
  for (const f of ['app.html', 'print.html'])
    assert.match(fs.readFileSync(path.join(root, f), 'utf8'), /<script src="core\/loc-hours\.js\?v=\d+"><\/script>/, f);
  assert.match(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), /'\/PETRASGROUP-TMS\/core\/loc-hours\.js'/);
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'print.html'), 'utf8'), /function hoursOn\(/, 'no second reader in print.html');
});
