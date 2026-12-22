// node --test tests/own-truck-fee.test.js
// The partner's fee leaves with the partner (owner 11/12 and 22/12/2026, orders 159, 926, 929): Weekly International
// wrote «Partner Rate» only for a partner, so a load switched to our own truck, or cleared, kept the old fee.
// UNIT ONLY: _wiSaveFromPopover and _wiClear run verbatim from the module source against stubbed facade calls.
// WI_SRC=<path> runs it against another copy of weekly_intl.js. A copy from before this change needs WI_FEE_GONE and
// _wiHadFee (and WI_FEE_KEPT) added first: then every case that expects the fee gone fails.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const WI = fs.readFileSync(process.env.WI_SRC || path.join(__dirname, '..', 'modules/weekly_intl.js'), 'utf8');
const grab = (re, name) => { const m = WI.match(re); if (!m) throw new Error(name + ' not found'); return m[0]; };
const F = (name) => grab(new RegExp('(?:async )?function ' + name + '\\([^)]*\\)\\{[\\s\\S]*?\\n\\}\\n'), name);
const L = (re, name) => grab(re, name);
const code = [
  L(/const WI_EXECUTING=\[[^\]]*\];\n/, 'WI_EXECUTING'),
  L(/const WI_FEE_GONE=[^\n]*\n/, 'WI_FEE_GONE'),
  L(/const WI_FEE_KEPT=[^\n]*\n/, 'WI_FEE_KEPT'),
  L(/function _wiHadFee\(recs\)\{[^\n]*\n/, '_wiHadFee'),
  L(/function _wiRecOf\(id\)\{[^\n]*\n/, '_wiRecOf'),
  F('_wiStatusLive'), F('_wiExecutingLive'), F('_wiPlanPatch'), F('_wiLiveOrders'), F('_wiRateMemberId'),
  F('_wiSaveFromPopover'), F('_wiSaveFromPopoverRun'), F('_wiClear'), F('_wiRejoinLegs'),
].join('\n');

const rec = (id, f) => ({ id, fields: f });
function board({ exports: ex = [], imports: im = [], others = [], row }) {
  const all = [...ex, ...im, ...others]; const patches = {}; const toasts = []; const errors = [];
  const ctx = {
    console, WINTL: { rows: [row], ui: {}, data: { exports: ex, imports: im, trucks: [], trailers: [], drivers: [], partners: [] } },
    TABLES: { ORDERS: 'O' }, WI_PIECE_OWN_ONLY: '', document: { getElementById: () => null, querySelector: () => null }, _tmsLog: () => {},
    toast: (t) => toasts.push(t), reportError: (t, e) => errors.push([t, e]), logError: (e) => errors.push(e), escapeHtml: String,
    confirmAction: async () => true, getLinkedId: (v) => (Array.isArray(v) ? v[0] : v) || null,
    atGetOne: async (_t, id) => {
      const r = all.find((x) => x.id === id); if (!r) throw new Error('unread');
      return { id, fields: { ...r.fields, ...(patches[id] || {}) } };
    },
    atSafePatch: async (_t, id, f) => { patches[id] = f; return { id, fields: f }; },
    LoadGroup: { readMembers: async (gid) => all.filter((r) => r.fields['Group ID'] === gid) },
    _wiGiGroup: async (id) => {
      const g = all.find((r) => r.id === id)?.fields['Group ID'];
      return { lead: id, members: g ? all.filter((r) => r.fields['Group ID'] === g).map((r) => r.id) : [id] };
    },
    _wiLoadOrderIds: (_t, ids) => ids, _wiIsPiece: () => false, _wiPieceIn: () => [], _wiSameDayConflict: () => '',
    _wiExecConfirmText: () => '', _wiSync: () => {}, _wiV2Active: () => false, _wiExpectOpt: () => ({}), _wiQuietOpt: () => ({}),
    _wiExpectNote: () => '', _wiClosePopover: () => {}, _wiErrList: String, _wiBlockReadOnly: () => false,
    _wiCreatePartnerAssignments: async () => {}, _wiDeletePartnerAssignments: async () => {}, renderWeeklyIntl: async () => {},
    // «Ένωση ξανά»
    ROLE: 'owner', _wiOrdTxt: () => '', rtFindForOrder: async () => ({ pg: null, rt: null }), invalidateCache: () => {},
    atWithDeleteConfirm: async (f) => f(''), atDelete: async () => {}, atPatch: async (_t, id, f) => { patches[id] = f; return { id, fields: f }; },
    _wiRtOf: async () => ({ ok: true, pg: 1, rt: null }), _wiRtLeave: async () => ({ ok: true }),
  };
  vm.runInNewContext(code + '\nthis.save=_wiSaveFromPopover;this.clear=_wiClear;this.rejoin=_wiRejoinLegs;', ctx);
  return { ctx, patches, toasts, errors };
}
const GONE = /το κόμιστρο του συνεργάτη σβήστηκε/, KEPT = /το κόμιστρο του συνεργάτη έμεινε/;
const ownRow = (o) => ({ id: 1, type: 'export', saved: true, truckId: 'recT', trailerId: '', driverId: 'recD', partnerId: '', partnerRate: '', partnerRateImp: '', importId: null, ...o });

test('own truck: the fee goes from every order the save writes — group, matched import, GI member of another week', async () => {
  const b = board({
    exports: [rec('E1', { Status: 'Assigned', 'Partner Rate': 2700 }), rec('E2', { Status: 'Assigned', 'Partner Rate': 300 })],
    imports: [rec('I1', { Status: 'Assigned', 'Group ID': 'GI-1', 'Partner Rate': 900 })],
    others: [rec('I2', { Status: 'Assigned', 'Group ID': 'GI-1', 'Partner Rate': 50 })],
    row: ownRow({ orderIds: ['E1', 'E2'], importId: 'I1' }),
  });
  assert.strictEqual(await b.ctx.save(1), true);
  assert.deepStrictEqual(b.errors, []);
  assert.deepStrictEqual(Object.keys(b.patches).sort(), ['E1', 'E2', 'I1', 'I2']);
  for (const [id, f] of Object.entries(b.patches)) { assert.strictEqual(f['Partner Rate'], null, id); assert.strictEqual(f.Truck[0], 'recT', id); }
  assert.match(b.toasts.join(), GONE);
});

test('own truck on a Delivered order (159, 929): fee cleared, Status not written', async () => {
  const b = board({ exports: [rec('E1', { Status: 'Delivered', 'Partner Rate': 2600 })], row: ownRow({ orderIds: ['E1'] }) });
  assert.strictEqual(await b.ctx.save(1), true);
  assert.strictEqual(b.patches.E1['Partner Rate'], null);
  assert.ok(!('Status' in b.patches.E1));
});

test('own truck with no fee before: the toast says nothing about one', async () => {
  const b = board({ exports: [rec('E1', { Status: 'Pending' })], row: ownRow({ orderIds: ['E1'], saved: false }) });
  assert.strictEqual(await b.ctx.save(1), true);
  assert.doesNotMatch(b.toasts.join(), GONE);
});

test('partner: as before — the fee on one member of each load, the others and the GI member untouched', async () => {
  const b = board({
    exports: [rec('E1', { Status: 'Assigned' }), rec('E2', { Status: 'Assigned' })],
    imports: [rec('I1', { Status: 'Assigned', 'Group ID': 'GI-1' })], others: [rec('I2', { Status: 'Assigned', 'Group ID': 'GI-1' })],
    row: ownRow({ orderIds: ['E1', 'E2'], importId: 'I1', truckId: '', driverId: '', partnerId: 'recP', partnerRate: '1500', partnerRateImp: '700' }),
  });
  assert.strictEqual(await b.ctx.save(1), true);
  assert.strictEqual(b.patches.E1['Partner Rate'], 1500);
  assert.strictEqual(b.patches.I1['Partner Rate'], 700);
  assert.ok(!('Partner Rate' in b.patches.E2) && !('Partner Rate' in b.patches.I2));
  assert.doesNotMatch(b.toasts.join(), GONE);
});

test('clear: a planned load loses its fee; with a member executing or unreadable the whole load keeps it', async () => {
  const b = board({ exports: [rec('P', { Status: 'Assigned', 'Partner Rate': 800 }), rec('Q', { Status: 'Pending' })], row: ownRow({ orderIds: ['P', 'Q'] }) });
  assert.strictEqual(await b.ctx.clear(1), true);
  assert.strictEqual(b.patches.P['Partner Rate'], null);
  assert.match(b.toasts.join(), GONE); assert.doesNotMatch(b.toasts.join(), KEPT);
  // the planned P holds the fee of the load that T already drives; X = its status could not be read
  for (const other of ['T', 'D', 'X']) {
    const e = board({ exports: [rec('P', { Status: 'Assigned', 'Partner Rate': 800 }), rec('T', { Status: 'In Transit' }), rec('D', { Status: 'Delivered' })], row: ownRow({ orderIds: ['P', other] }) });
    assert.strictEqual(await e.ctx.clear(1), true);
    for (const id of ['P', other]) { assert.strictEqual(e.patches[id].Partner.length, 0, id); assert.ok(!('Partner Rate' in e.patches[id]), other + ': ' + id); }
    assert.doesNotMatch(e.toasts.join(), GONE); assert.match(e.toasts.join(), KEPT);
  }
});

test('clear: the export and its matched import are two loads, each with its own fee', async () => {
  const b = board({
    exports: [rec('E1', { Status: 'In Transit', 'Partner Rate': 900 })], imports: [rec('I1', { Status: 'Assigned', 'Partner Rate': 700 })],
    row: ownRow({ orderIds: ['E1'], importId: 'I1' }),
  });
  assert.strictEqual(await b.ctx.clear(1), true);
  assert.ok(!('Partner Rate' in b.patches.E1)); assert.strictEqual(b.patches.I1['Partner Rate'], null);
  assert.match(b.toasts.join(), GONE); assert.match(b.toasts.join(), KEPT);
});

test('own truck: a fee held only by a GI member of another week is said too', async () => {
  const b = board({
    exports: [rec('E1', { Status: 'Assigned' })], imports: [rec('I1', { Status: 'Assigned', 'Group ID': 'GI-1' })],
    others: [rec('I2', { Status: 'Assigned', 'Group ID': 'GI-1', 'Partner Rate': 50 })], row: ownRow({ orderIds: ['E1'], importId: 'I1' }),
  });
  assert.strictEqual(await b.ctx.save(1), true);
  assert.match(b.toasts.join(), GONE);
});

test('«Ένωση ξανά»: the parent keeps its fee only while leg 1 is on a partner', async () => {
  const run = async (leg1) => {
    const b = board({ exports: [rec('PA', { 'Partner Rate': 1500 }), rec('L1', leg1), rec('L2', { Status: 'Pending' })], row: ownRow({ orderIds: ['PA'] }) });
    b.ctx.WINTL._splitLegs = { PA: [{ orderIds: ['L1'], splitLegNo: 1 }, { orderIds: ['L2'], splitLegNo: 2 }] };
    await b.ctx.rejoin(1);
    assert.deepStrictEqual(b.errors, []);
    assert.strictEqual(GONE.test(b.toasts.join()), b.patches.PA['Partner Rate'] === null);
    return b.patches.PA;
  };
  const own = await run({ Status: 'Assigned', Truck: ['recT'] });
  assert.strictEqual(own['Partner Rate'], null); assert.strictEqual(own.Truck[0], 'recT');
  assert.strictEqual((await run({ Status: 'Pending' }))['Partner Rate'], null);
  assert.strictEqual((await run({ Status: 'Assigned', Partner: ['recP2'], 'Is Partner Trip': true, 'Partner Rate': 900 }))['Partner Rate'], 900, 'the fee agreed on leg 1');
  const partner = await run({ Status: 'Assigned', Partner: ['recP'], 'Is Partner Trip': true });
  assert.ok(!('Partner Rate' in partner), 'still on the partner: the fee on the parent stays');
});
