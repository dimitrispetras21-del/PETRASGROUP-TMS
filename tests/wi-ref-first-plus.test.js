// node --test tests/wi-ref-first-plus.test.js
// Weekly Διεθνών: a load with several references shows the FIRST and «+N»,
// the whole list in the tooltip (owner 8/12: the long list ran onto the city).
// Runs the REAL helpers, extracted verbatim from the module source.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const WI = fs.readFileSync(path.join(__dirname, '..', 'modules/weekly_intl.js'), 'utf8');
const fn = name => {
  const m = WI.match(new RegExp('function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}\\n'));
  if (!m) throw new Error(name + ' not found');
  return m[0];
};
const UT = fs.readFileSync(path.join(__dirname, '..', 'core/utils.js'), 'utf8');
const esc = UT.match(/function escapeHtml\(str\) \{[\s\S]*?\n\}\n/)[0];
const ctx = {};
const P = r => JSON.parse(ctx.parts(r));
vm.runInNewContext(esc + fn('_wiRefParts') + fn('_wiRefHTML') + 'this.parts=r=>JSON.stringify(_wiRefParts(r));this.html=_wiRefHTML;', ctx);

test('one reference stays whole, no +N', () => {
  for (const r of ['6100143292', 'GI-12', 'PO-2026-7', '0285532770']) {
    assert.deepStrictEqual(P(r), [r]);
    assert.ok(!/wi2-ref-more/.test(ctx.html(r)), r);
  }
});

test('the Feldkirchen + Voitsberg load: first reference and +10, all eleven in the tooltip', () => {
  const r = '2299 – 2076 – 2218 – 2192REST, 2298-2287-2291-2292-2289-2290-2284';
  const p = P(r);
  assert.deepStrictEqual(p, ['2299', '2076', '2218', '2192REST', '2298', '2287', '2291', '2292', '2289', '2290', '2284']);
  const h = ctx.html(r);
  assert.match(h, />2299<b class="wi2-ref-more">\+10<\/b><\/span>$/);
  assert.match(h, /class="wi2-ref many"/);
  for (const x of p) assert.ok(h.includes(x), x);
});

test('other separators seen in production split too', () => {
  assert.deepStrictEqual(P('2066, 2053 / 2058 / 2215 / 2099'), ['2066', '2053', '2058', '2215', '2099']);
  assert.deepStrictEqual(P('02162511, 102162512'), ['02162511', '102162512']);
  assert.deepStrictEqual(P('2294 – 2293 - 2286'), ['2294', '2293', '2286']);
  assert.deepStrictEqual(P('A · B'), ['A', 'B']);
});

test('empty reference draws nothing; HTML in a reference is escaped', () => {
  assert.strictEqual(ctx.html(''), '');
  assert.strictEqual(ctx.html(null), '');
  assert.ok(!ctx.html('<b>x</b>').includes('<b>x'));
});
