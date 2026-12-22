// node --test tests/audit-updates-changed-only.test.js
// The audit_log standard (ops T126, ValueDriven 3/12/2026): an UPDATE row keeps only the keys that changed, plus the
// keys its readers need, and the audit trail lays each change over the last snapshot instead of replacing it.
// auditSlim is cut verbatim from worker/src/index.js and _auditAttachBefore from modules/audit_trail.js, run in a vm.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const W = fs.readFileSync(path.join(__dirname, '..', 'worker', 'src', 'index.js'), 'utf8');
const T = fs.readFileSync(path.join(__dirname, '..', 'modules', 'audit_trail.js'), 'utf8');
const cut = (src, re, name) => { const m = src.match(re); if (!m) throw new Error(name + ' not found'); return m[0]; };
const w = { __name: () => {} };
vm.runInNewContext([
  cut(W, /const AUDIT_KEEP_KEYS = [^\n]*\n/, 'AUDIT_KEEP_KEYS'),
  cut(W, /const AUDIT_KEEP_BY_TABLE = [^\n]*\n/, 'AUDIT_KEEP_BY_TABLE'),
  cut(W, /function auditPlain\(o\) \{[\s\S]*?\n\}/, 'auditPlain'),
  cut(W, /function auditSlim\(entry\) \{[\s\S]*?\n\}/, 'auditSlim'),
].join('\n') + '\nthis.slim = auditSlim;', w);
const slim = (e) => JSON.parse(JSON.stringify(w.slim(e)));

const order = (o) => ({ id: 863, reference: 'GR-863', truck_id: null, partner_id: 12, price: 3000, notes: 'a', status: 'Pending', updated_at: 't1', ...o });

test('an orders update keeps the changed keys, both sides, plus id, reference, truck_id and partner_id', () => {
  const r = slim({ action: 'update', table: 'orders', before: order(), after: order({ price: 3200, updated_at: 't2' }) });
  assert.deepStrictEqual(r.before, { id: 863, reference: 'GR-863', truck_id: null, partner_id: 12, price: 3000, updated_at: 't1' });
  assert.deepStrictEqual(r.after, { id: 863, reference: 'GR-863', truck_id: null, partner_id: 12, price: 3200, updated_at: 't2' });
});

test('P-03 reads truck_id AND partner_id from before: a truck added to an order with a partner keeps both', () => {
  const r = slim({ action: 'update', table: 'orders', before: order(), after: order({ truck_id: 7 }) });
  assert.strictEqual(r.before.partner_id, 12);
  assert.strictEqual(r.before.truck_id, null);
  assert.strictEqual(r.after.truck_id, 7);
});

test('a value changed to or from null is written out on both sides (noprice view, B-53, P-04 to P-06)', () => {
  const r = slim({ action: 'update', table: 'orders', before: order({ price: 3000 }), after: order({ price: null }) });
  assert.ok('price' in r.before && 'price' in r.after);
  assert.strictEqual(r.after.price, null);
});

test('pl_movements keeps taken and given together, so the pallet history compares the pair', () => {
  const m = { id: 5, code: 'PLM-5', taken: 10, given: 4, note: 'x' };
  const r = slim({ action: 'update', table: 'pl_movements', before: m, after: { ...m, taken: 11 } });
  assert.deepStrictEqual(r.after, { id: 5, code: 'PLM-5', taken: 11, given: 4 });
});

test('nested values compare by content: an unchanged jsonb column is left out', () => {
  const b = { id: 1, meta: { a: 1, b: [1, 2] }, x: 1 };
  const r = slim({ action: 'update', table: 'ct_round_trips', before: b, after: { ...b, meta: { a: 1, b: [1, 2] }, x: 2 } });
  assert.deepStrictEqual(r.after, { id: 1, x: 2 });
});

test('anything else is stored whole, as before: create, delete, no before, a subset, a patch body', () => {
  const full = order(), changed = order({ price: 1 });
  for (const e of [
    { action: 'create', table: 'orders', before: null, after: full },
    { action: 'delete', table: 'orders', before: full, after: null },
    { action: 'update', table: 'orders', before: null, after: full },                          // the before-read failed
    { action: 'update', table: 'stock_lots', before: { closed_note: null }, after: { id: 1, closed_note: 'x' } },
    { action: 'update', table: 'orders', before: full, after: { 'Veroia Switch': true } },        // different keys
    { action: 'cascade_delete', table: 'orders', before: full, after: { n: 3 } },
    { action: 'update', table: 'orders', before: [1], after: [2] },
  ]) assert.deepStrictEqual(slim(e), JSON.parse(JSON.stringify(e)), `${e.action} ${e.table}`);
  assert.notDeepStrictEqual(slim({ action: 'update', table: 'orders', before: full, after: changed }).after, changed);
});

test('audit() and auditMany() both slim every entry before the insert', () => {
  assert.match(cut(W, /async function audit\(env, entry\) \{[\s\S]*?\n\}/, 'audit'), /entry = auditSlim\(entry\);/);
  assert.match(cut(W, /async function auditMany\(env, entries\) \{[\s\S]*?\n\}/, 'auditMany'), /entries\.map\(auditSlim\)/);
});

// The trail: a later row with no before (a trigger row, a failed before-read) is diffed against the record's state,
// which is now the last full snapshot with every slim change laid over it.
const t = { _AUDIT_NO_SNAPSHOT: null };
vm.runInNewContext([
  cut(T, /function _auditParse\(v\) \{[\s\S]*?\n\}/, '_auditParse'),
  cut(T, /const _AUDIT_NO_SNAPSHOT = [^\n]*\n/, '_AUDIT_NO_SNAPSHOT'),
  cut(T, /const _AUDIT_NO_DERIVE = [^\n]*\n/, '_AUDIT_NO_DERIVE'),
  'var _auditFilters = {};',
  cut(T, /function _auditAttachBefore\(entries\) \{[\s\S]*?\n\}/, '_auditAttachBefore'),
].join('\n') + '\nthis.attach = _auditAttachBefore;', t);

test('trail: a row with no before is derived from the merged state, never from a slim row alone', () => {
  const s = (o) => JSON.stringify(o);
  // newest first, as the page holds them
  const entries = [
    { table_name: 'orders', record_id: '863', action: 'update', before_data: null, after_data: s(order({ price: 3200, status: 'Done', updated_at: 't3' })) },
    { table_name: 'orders', record_id: '863', action: 'update', before_data: s({ id: 863, price: 3000, updated_at: 't1' }), after_data: s({ id: 863, price: 3200, updated_at: 't2' }) },
    { table_name: 'orders', record_id: '863', action: 'create', before_data: null, after_data: s(order()) },
  ];
  t.attach(entries);
  const derived = entries[0];
  assert.strictEqual(derived._derived, true);
  // the derived before holds the whole order: the create, with the slim update's price laid over it
  assert.deepStrictEqual(JSON.parse(JSON.stringify(derived._before)), order({ price: 3200, updated_at: 't2' }));
});
