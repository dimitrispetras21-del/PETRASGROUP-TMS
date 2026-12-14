// node --test tests/odometer-view.test.js — core/odometer-view.js, the truck's kilometres in words (owner 14/12/2026)
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const OV = require('../core/odometer-view.js');

const NOW = Date.parse('2026-12-05T08:00:00Z'); // Σάβ 5/12 10:00 Athens
const F = { 'Odometer km': 503000, 'Read At': '2026-12-04T16:00:00Z', 'Checked At': '2026-12-05T00:30:00Z', Decreased: false };
const OLD = { ...F, 'Checked At': '2026-12-02T00:30:00Z' };

test('athens: weekday, day/month and hour in Athens time, midnight is 00', () => {
  assert.deepStrictEqual(OV.athens('2026-12-05T00:30:00Z'), { day: 'Σάβ 5/12', time: '02:30' });
  assert.deepStrictEqual(OV.athens('2026-12-04T22:05:00Z'), { day: 'Σάβ 5/12', time: '00:05' });
});

test('fresh: the number, its source and its hour; no claim about the last movement', () => {
  const h = OV.cardHtml(F, NOW);
  assert.match(h, /ecard-km-num">503\.000</);
  assert.match(h, />Geotab · Σάβ 5\/12 02:30</);
  assert.doesNotMatch(h, /stale|ecard-odo-sign|κίνηση/);
});

test('older than 48 hours: the number stays, with the day it belongs to', () => {
  assert.match(OV.cardHtml(OLD, NOW), /503\.000.*ecard-km-stale">⚠ ένδειξη της Τετ 2\/12, δεν ενημερώθηκε από τότε</);
  assert.match(OV.cardHtml({ ...F, 'Checked At': undefined }, NOW), /ecard-km-stale">⚠ άγνωστη ημέρα/);
});

test('decreased: the «!» sign carries its message on hover', () => {
  assert.match(OV.cardHtml({ ...F, Decreased: true }, NOW), /class="ecard-odo-sign" title="Ο χιλιομετρητής έπεσε/);
});

test('km: the number, or null when missing (never 0)', () => {
  assert.strictEqual(OV.km(F), 503000);
  for (const f of [{}, undefined, { 'Odometer km': '' }, { 'Odometer km': 'x' }]) assert.strictEqual(OV.km(f), null);
});

test('formText: the number with its day; a missing reading in words', () => {
  assert.strictEqual(OV.formText(OLD), '503.000 · Τετ 2/12');
  assert.strictEqual(OV.formText(undefined), 'χωρίς ένδειξη');
});

test('listNote: silent when fresh, names the few, one day when all are old', () => {
  const r = (plate, fields) => ({ plate, fields });
  assert.strictEqual(OV.listNote([], NOW), '');
  assert.strictEqual(OV.listNote([r('A', F)], NOW), '');
  assert.strictEqual(OV.listNote([r('A', F), r('B', OLD)], NOW), '⚠ Παλιά χιλιόμετρα: B');
  assert.strictEqual(OV.listNote([r('A', F), r('B', OLD), r('C', OLD), r('D', OLD), r('E', OLD)], NOW), '⚠ Παλιά χιλιόμετρα: B, C, D και 1 ακόμη');
  assert.strictEqual(OV.listNote([r('B', OLD), r('C', OLD)], NOW), '⚠ Τα χιλιόμετρα είναι της Τετ 2/12');
});
