// Λήξεις colour bands (vd 20/10): Thodoris's own thresholds from the 15/10 call,
// red from 10 days, orange from 20, yellow from 30, green before; a document with
// its own warning (Bulgarian ΚΤΕΟ, 60 days) stays yellow up to that warning.
// UNIT ONLY: EXPIRY_WARN_DAYS, _expiryWarnDays and _dueText are extracted from the
// module, as in tests/ceo-left-page.test.js, and run in a vm.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const S = fs.readFileSync(path.join(__dirname, '..', 'modules', 'maintenance.js'), 'utf8');
const pick = (re, name) => { const m = S.match(re); if (!m) throw new Error(name + ' not found'); return m[0]; };
const SRC = pick(/const EXPIRY_WARN_DAYS[\s\S]*?\nfunction _dueText\([\s\S]*?\n\}\n/, '_dueText');
const ctx = {};
vm.runInNewContext(SRC + '\nthis._dueText = _dueText; this._expiryWarnDays = _expiryWarnDays;', ctx);
const colour = (days, warn) => ctx._dueText(days, warn).band.replace('mnt-due ', '');

test('his bands: red to 10 days, orange to 20, yellow to 30, green after', () => {
  const want = { 0: 'mnt-due-r', 10: 'mnt-due-r', 11: 'mnt-due-o', 20: 'mnt-due-o',
    21: 'mnt-due-y', 30: 'mnt-due-y', 31: 'mnt-due-g', 365: 'mnt-due-g' };
  for (const [d, c] of Object.entries(want)) assert.strictEqual(colour(Number(d)), c, d + ' days');
});

test('expired and unknown keep their own look', () => {
  assert.strictEqual(colour(-1), 'mnt-due-x');
  assert.deepStrictEqual({ ...ctx._dueText(null) }, { cls: 'mnt-dim', band: '', text: '—' });
});

test('a Bulgarian ΚΤΕΟ stays yellow up to its 60-day warning', () => {
  const warn = ctx._expiryWarnDays('BG', 'KTEO');
  assert.strictEqual(warn, 60);
  assert.strictEqual(colour(45, warn), 'mnt-due-y');
  assert.strictEqual(colour(60, warn), 'mnt-due-y');
  assert.strictEqual(colour(61, warn), 'mnt-due-g');
  assert.strictEqual(colour(15, warn), 'mnt-due-o');
});

test('every band the scale uses has a style, and the old light green is gone', () => {
  for (const c of ['g', 'y', 'o', 'r', 'x']) assert.match(S, new RegExp('\\.mnt-due-' + c + ' \\{'));
  assert.doesNotMatch(S, /mnt-due-lg/);
});
