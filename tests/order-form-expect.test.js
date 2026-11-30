// T208 (ValueDriven 30/11/2026): the international order form sends, on an edit, only the fields the user changed,
// with `_expect` = what the form showed for them, plus 'Veroia Switch' always (the plan_bridge_on_order anchor).
//  1. Contract with the Worker: every label the form can write on an edit is one expectParse accepts for ORDERS (an
//     unknown label would be a 400; should one slip through, the form retries without the check and logs it).
//  2. oiPatchPlan and oiConflictText, the pure helpers of modules/orders_intl.js, run with the real WI4.sameValue.
// Run: node --test tests/order-form-expect.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const W = read('worker/src/index.js');
const OI = read('modules/orders_intl.js');
const WI4 = require('../core/wi4-logic.js');

// ── the Worker side, verbatim ──
const pick = (src, re, what) => { const m = src.match(re); assert.ok(m, `${what} not found`); return m[0]; };
const wapi = new Function('__name',
  pick(W, /\nvar TABLES = \{[\s\S]*?\n\};\n/, 'TABLES')
  + pick(W, /\nfunction columnToLabel\(cfg\) \{[\s\S]*?\n\}\n/, 'columnToLabel')
  + pick(W, /\nfunction expectCanon\(cfg, label\) \{[\s\S]*?\n\}\n/, 'expectCanon')
  + pick(W, /\nvar EXPECT_MAX_LABELS = .*\n/, 'EXPECT_MAX_LABELS')
  + pick(W, /\nvar EXPECT_NON_SCALAR = .*\n/, 'EXPECT_NON_SCALAR')
  + pick(W, /\nfunction expectParse\(cfg, raw\) \{[\s\S]*?\n\}\n/, 'expectParse')
  + '\nreturn { TABLES, expectParse, EXPECT_MAX_LABELS };')(() => {});
const ORDERS = Object.values(wapi.TABLES).find((c) => c && c.pg === 'orders');

// ── the front-end helpers, verbatim ──
const oi = new Function(
  pick(OI, /\nconst OI_EXPECT_READ_LABEL = [\s\S]*?\nfunction oiConflictText\(res\) \{[\s\S]*?\n\}\n/, 'oiPatchPlan … oiConflictText')
  + '\nreturn { oiPatchPlan, oiConflictText, OI_EXPECT_ANCHOR };')();
const plan = (fields, seen) => oi.oiPatchPlan(fields, seen, WI4.sameValue);

// Every label submitIntlOrder writes, read from its source, so a new label fails here until it is checked.
const submitSrc = pick(OI, /\nasync function submitIntlOrder\(recId, G\) \{[\s\S]*?\n\}\n/, 'submitIntlOrder');
const formLabels = [...new Set([...submitSrc.matchAll(/fields\['([^']+)'\]\s*=[^=]/g)].map((m) => m[1]))];
const stopLabels = [];
for (let i = 1; i <= 10; i++) for (const s of ['Loading Location', 'Loading Pallets', 'Unloading Location', 'Unloading Pallets']) stopLabels.push(`${s} ${i}`);
// What a groupage save adds through G.inherit (modules/orders_intl_group.js assignmentOf) and G.gid.
const inheritLabels = ['Truck', 'Trailer', 'Driver', 'Partner', 'Matched Import ID', 'Group ID'];
const CREATE_ONLY = new Set(['Brand', 'Type', 'Status']);   // written only when recId is empty: never checked

test('contract: every label the order form writes on an edit is accepted by the Worker\'s expectParse', () => {
  assert.ok(ORDERS, 'ORDERS config');
  assert.ok(formLabels.length >= 20, `labels read from submitIntlOrder: ${formLabels.length}`);
  const labels = [...formLabels.filter((l) => !CREATE_ONLY.has(l)), ...stopLabels, ...inheritLabels, oi.OI_EXPECT_ANCHOR];
  const refused = labels.filter((l) => wapi.expectParse(ORDERS, { [l]: null }).error);
  assert.deepStrictEqual(refused, []);
});

test('contract: the form writes stops 1 to 10, and an empty stop is not sent at all', () => {
  assert.match(submitSrc, /for \(let i = 0; i < 10; i\+\+\)/);
  const p = plan({ 'Loading Location 10': [], 'Loading Pallets 10': null, 'Veroia Switch': false }, { 'Veroia Switch': false });
  assert.deepStrictEqual(Object.keys(p.send), ['Veroia Switch']);
});

test('the edit PATCH goes through the plan, and a 400 on _expect retries once without it and logs', () => {
  assert.match(submitSrc, /atSafePatch\(TABLES\.ORDERS, recId, plan\.send, plan\.expect \? \{ expect: plan\.expect \} : undefined\)/);
  assert.doesNotMatch(submitSrc, /atSafePatch\(TABLES\.ORDERS, recId, fields\)/);
  assert.match(submitSrc, /\/_expect\/\.test\(String\(e && e\.message\)\)/);
  assert.match(submitSrc, /logError\(e, 'submitIntlOrder _expect refused, sent without it '/);
});

test('a 409 gives the button back and names what is there now', () => {
  const block = pick(submitSrc, /if \(result\?\.conflict\) \{[\s\S]*?\n {4}\}\n/, 'conflict block');
  assert.match(block, /btn\.disabled = false/);
  assert.match(block, /oiConflictText\(result\)/);
  assert.match(block, /return;/);
});

const SEEN = {
  Goods: 'Kiwi', Price: 2905, Reference: '6100136814', Direction: 'Import', Client: ['recCLIENT01'],
  'Veroia Switch': false, 'Pallet Exchange': true, 'Loading DateTime': '2026-11-23', 'Delivery DateTime': '2026-11-25',
  'Loading Location 1': ['recLOCAT01'], 'Loading Pallets 1': 18, 'VS CD Date': '2026-11-24',
};
// What the form builds from SEEN when the user touches nothing (empty stops 2..10 as [] / null).
function formOf(seen, over) {
  const f = {
    Direction: seen.Direction, Goods: seen.Goods, Reference: seen.Reference, Price: seen.Price,
    'Temp Per CMR': false, 'High Risk Flag': false, 'Veroia Switch': seen['Veroia Switch'], 'National Groupage': false,
    'Pallet Exchange': seen['Pallet Exchange'], Client: seen.Client.slice(),
    'Loading DateTime': seen['Loading DateTime'], 'Delivery DateTime': seen['Delivery DateTime'],
  };
  for (let i = 0; i < 10; i++) {
    f[`Loading Location ${i + 1}`] = i === 0 ? seen['Loading Location 1'].slice() : [];
    f[`Loading Pallets ${i + 1}`] = i === 0 ? seen['Loading Pallets 1'] : null;
    f[`Unloading Location ${i + 1}`] = [];
    f[`Unloading Pallets ${i + 1}`] = null;
  }
  return Object.assign(f, over || {});
}
// Booleans the Worker omits when null are written as false by the form: today's behaviour, and checked as null.
const BOOL_NOISE = ['Temp Per CMR', 'High Risk Flag', 'National Groupage'];

test('nothing changed → only the Veroia Switch goes (the chain re-runs as before), checked against what was shown', () => {
  const p = plan(formOf(SEEN), Object.assign({}, SEEN, { 'Temp Per CMR': false, 'High Risk Flag': false, 'National Groupage': false }));
  assert.deepStrictEqual(p.send, { 'Veroia Switch': false });
  assert.deepStrictEqual(p.expect, { 'Veroia Switch': false });
});

test('one field changed → it and the Veroia Switch go; _expect holds what the form showed', () => {
  const p = plan(formOf(SEEN, { Price: 3000 }), SEEN);
  for (const k of BOOL_NOISE) delete p.send[k], delete p.expect[k];
  assert.deepStrictEqual(p.send, { Price: 3000, 'Veroia Switch': false });
  assert.deepStrictEqual(p.expect, { 'Veroia Switch': false, Price: 2905 });
});

test('a number shown as text, a trimmed space, empty against absent and the same link are not changes', () => {
  const p = plan(formOf(SEEN, { Price: '2905', Goods: ' Kiwi ' }), SEEN);
  for (const k of BOOL_NOISE) delete p.send[k];
  assert.deepStrictEqual(Object.keys(p.send), ['Veroia Switch']);
});

test('a date shown as a day and stored as a timestamp of that day is not a change', () => {
  const seen = Object.assign({}, SEEN, { 'Loading DateTime': '2026-11-23T00:00:00+00:00' });
  const p = plan(formOf(SEEN), seen);
  assert.ok(!('Loading DateTime' in p.send));
});

test('«Cross-dock Date» is compared with, and checked against, what the Worker reads back as «VS CD Date»', () => {
  const same = plan(formOf(SEEN, { 'Cross-dock Date': '2026-11-24' }), SEEN);
  assert.ok(!('Cross-dock Date' in same.send), 'the same day is not a change');
  const moved = plan(formOf(SEEN, { 'Cross-dock Date': '2026-11-25' }), SEEN);
  assert.strictEqual(moved.send['Cross-dock Date'], '2026-11-25');
  assert.strictEqual(moved.expect['Cross-dock Date'], '2026-11-24');
  assert.ok(!wapi.expectParse(ORDERS, { 'Cross-dock Date': null }).error);
});

test('a field emptied → null is written and checked against what was there; a changed VS is checked once', () => {
  const p = plan(formOf(SEEN, { Goods: null, 'Veroia Switch': true }), SEEN);
  assert.strictEqual(p.send.Goods, null);
  assert.strictEqual(p.expect.Goods, 'Kiwi');
  assert.strictEqual(p.send['Veroia Switch'], true);
  assert.strictEqual(p.expect['Veroia Switch'], false);
  assert.strictEqual(Object.keys(p.expect).filter((k) => k === 'Veroia Switch').length, 1);
});

test('more than 12 changes → all are written, 12 are checked, the Veroia Switch among them', () => {
  const over = {};
  for (let i = 2; i <= 9; i++) { over[`Loading Location ${i}`] = [`recLOC${i}XXXX`]; over[`Loading Pallets ${i}`] = i; }
  const p = plan(formOf(SEEN, over), SEEN);
  assert.ok(Object.keys(p.send).length > 12);
  for (const k of Object.keys(over)) assert.deepStrictEqual(p.send[k], over[k]);
  assert.strictEqual(Object.keys(p.expect).length, wapi.EXPECT_MAX_LABELS);
  assert.ok('Veroia Switch' in p.expect);
  assert.ok(!wapi.expectParse(ORDERS, p.expect).error, 'the Worker takes this _expect');
});

test('a new order, or a retry of one this form created (nothing seen) → the whole form, unchecked as before', () => {
  const f = formOf(SEEN);
  const p = plan(f, null);
  assert.strictEqual(p.send, f);
  assert.strictEqual(p.expect, null);
  assert.strictEqual(p.unchecked, false);
});

test('without WI4.sameValue the edit goes whole and says so (unchecked: true, logged by the caller)', () => {
  const f = formOf(SEEN);
  const p = oi.oiPatchPlan(f, SEEN, null);
  assert.strictEqual(p.send, f);
  assert.strictEqual(p.expect, null);
  assert.strictEqual(p.unchecked, true);
});

test('the 409 text: values in words, a link named only, booleans as ναι/όχι, empty as κενό, stops by number', () => {
  const t = oi.oiConflictText({
    fields: ['Price', 'Client', 'Veroia Switch', 'Goods', 'Loading Pallets 2', 'Unloading Location 1'],
    current: { Price: 3100, Client: ['recCLIENT02'], 'Veroia Switch': true, Goods: null, 'Loading Pallets 2': 4, 'Unloading Location 1': ['recLOC9'] },
  });
  assert.strictEqual(t, 'Τιμή: «3100», Πελάτης, Veroia Switch: ναι, Εμπόρευμα: κενό, Φόρτωση 2 παλέτες: «4», Εκφόρτωση 1');
  assert.doesNotMatch(t, /rec[A-Z0-9]/);
});
