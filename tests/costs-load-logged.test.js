// node --test tests/costs-load-logged.test.js
// A failed Costs load writes ONE /app-errors row through logError (principle 1). Until 3/12 it reached only the Worker's
// own log, so how often owners met it was unknown (ops T233/T234: production 2/12, /costs/pnl timed out while the
// database swapped; 0 app_errors rows ever from #costs). Runs the REAL ctReload from modules/costs.js in a vm.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SRC = fs.readFileSync(path.join(__dirname, '..', 'modules', 'costs.js'), 'utf8');
function load(fetchImpl, withLogError = true) {
  const els = {};
  const el = (id) => (els[id] = els[id] || { id, innerHTML: '', style: {} });
  const logged = [];
  const ctx = { console: { log() {}, warn() {}, error() {} }, icon: () => '⚠', document: { getElementById: el } };
  if (withLogError) ctx.logError = (e, where) => logged.push({ msg: e && e.message, where });
  ctx.window = ctx;
  vm.runInNewContext(SRC + '\nthis._ct = _ct; this.ctReload = ctReload;', ctx);
  ctx.ctFetch = fetchImpl;
  for (const f of ['ctEnrich', 'ctStockLoad', 'ctRenderSummary', 'ctRenderVehBar', 'ctRenderList', 'ctRecon']) ctx[f] = async () => {};
  return { ctx, els, logged };
}
const SLOW = 'Η βάση άργησε να απαντήσει, τα νούμερα δεν φορτώθηκαν· ξαναδοκίμασε σε λίγο (slow)';
const slowFetch = async (p) => {
  if (p === '/costs/pnl') { const e = new Error(SLOW); e.status = 503; throw e; }
  return p === '/costs/lookups' ? {} : { records: [] };
};

test('/costs/pnl times out: the error card shows the Worker\'s words, and ONE row is logged as «costs load»', async () => {
  const { ctx, els, logged } = load(slowFetch);
  await ctx.ctReload();
  assert.strictEqual(ctx._ct.loadFailed, true);
  assert.deepStrictEqual(logged, [{ msg: SLOW, where: 'costs load' }]);
  const card = Object.values(els).map((e) => e.innerHTML).join('');
  assert.match(card, /Η βάση άργησε να απαντήσει, τα νούμερα δεν φορτώθηκαν/);
  assert.match(card, /Δοκίμασε ξανά/);
});

test('every failed load is one row: «Δοκίμασε ξανά» that fails again logs again, once', async () => {
  const { ctx, logged } = load(slowFetch);
  await ctx.ctReload();
  await ctx.ctReload();
  assert.strictEqual(logged.length, 2);
});

test('the read the count says is cut (an empty list with a total) is a failed load too, and logged', async () => {
  const { ctx, logged } = load(async (p) => (p === '/costs/pnl' ? { records: [], truncated: true, total: 198 } : p === '/costs/lookups' ? {} : { records: [] }));
  await ctx.ctReload();
  assert.strictEqual(ctx._ct.loadFailed, true);
  assert.strictEqual(logged.length, 1);
  assert.match(logged[0].msg, /το P&L ήρθε κενό ενώ υπάρχουν 198 δρομολόγια/);
});

test('a load that works logs nothing', async () => {
  const { ctx, logged } = load(async (p) => (p === '/costs/pnl' ? { records: [{ id: 1 }], truncated: false, total: 1 } : p === '/costs/lookups' ? {} : { records: [] }));
  await ctx.ctReload();
  assert.strictEqual(ctx._ct.loadFailed, false);
  assert.deepStrictEqual(logged, []);
});

test('no logError on the page (a test harness, an old core/utils.js): the error card still shows, nothing throws', async () => {
  const { ctx, els } = load(slowFetch, false);
  await ctx.ctReload();
  assert.strictEqual(ctx._ct.loadFailed, true);
  assert.match(Object.values(els).map((e) => e.innerHTML).join(''), /Δοκίμασε ξανά/);
});
