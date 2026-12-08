// Weekly International: the assignment box dragged onto another load (owner 8/12/2026, _wiAsgDrop).
// Owner's answers: an assigned target EXCHANGES with the source; an empty one takes it and the source is cleared;
// a partner that lands asks its fee again. The writes are the popover's save and «Καθαρισμός» — stubbed here, so
// what is checked is WHO is written, in WHAT order, with WHAT, and that nothing follows a target that did not land.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const WI = fs.readFileSync(path.join(__dirname, '..', 'modules/weekly_intl.js'), 'utf8');
const m = WI.match(/const WI_ASG_KEYS=[\s\S]*?\nasync function _wiAsgDropRun\(srcOid,dstOid\)\{[\s\S]*?\n\}\n/);
if (!m) throw new Error('_wiAsgDrop block not found');

function board({ src, dst, fees = {}, save = () => true, clear = () => true, rtOf = null }) {
  const calls = [];
  const toasts = [];
  const rows = [src, dst];
  const ctx = {
    WINTL: { rows, data: { exports: [], imports: [], trucks: [{ id: 'tX', label: 'ΚΖΗ-1' }, { id: 'tY', label: 'ΚΖΗ-2' }], trailers: [], drivers: [], partners: [{ id: 'p1', label: 'Συνεργάτης Α' }] } },
    WIV2: { rowIdOf: (oid) => { const r = ctx.WINTL.rows.find((x) => (x.orderIds || []).includes(oid)); return r ? r.id : null; } },
    _wiBlockReadOnly: () => false,
    _wiClosePopover: () => {},
    _wiOrdTxt: (r, fb) => fb,
    toast: (t, k) => toasts.push([t, k]),
    escapeHtml: (s) => String(s),
    logError: () => {},
    // each load on its own round trip unless the test says otherwise
    _wiRtOf: async (oid) => (rtOf ? rtOf(oid) : { ok: true, rt: { id: 'rt-' + oid } }),
    _wiSaveFromPopover: async (id) => {
      const r = ctx.WINTL.rows.find((x) => x.id === id);
      calls.push(['save', r.orderIds[0], { truckId: r.truckId, partnerId: r.partnerId, partnerRate: r.partnerRate, partnerRateImp: r.partnerRateImp }]);
      const ok = save(r.orderIds[0]);
      // a landed save re-reads the week: new row objects, renumbered
      if (ok) ctx.WINTL.rows = ctx.WINTL.rows.map((x, i) => ({ ...x, id: 100 + i + calls.length * 10 }));
      return ok ? true : undefined;
    },
    _wiClear: async (id, opt) => {
      const r = ctx.WINTL.rows.find((x) => x.id === id);
      calls.push(['clear', r.orderIds[0], opt]);
      return clear() ? true : undefined;
    },
  };
  vm.runInNewContext(m[0], ctx);
  ctx._wiAsgDialog = async () => fees;
  return { ctx, calls, toasts };
}
const own = (id, oid, truck) => ({ id, type: 'export', orderIds: [oid], saved: true, truckId: truck, driverId: 'd-' + truck });
const empty = (id, oid) => ({ id, type: 'export', orderIds: [oid], saved: false });

test('exchange: the target is written first with the source vehicle, then the source with the target one', async () => {
  const b = board({ src: own(1, 'A', 'tX'), dst: own(2, 'B', 'tY') });
  await b.ctx._wiAsgDrop('A', 'B');
  assert.deepStrictEqual(b.calls.map((c) => [c[0], c[1], c[2].truckId]), [['save', 'B', 'tX'], ['save', 'A', 'tY']]);
  assert.strictEqual(b.toasts.length, 0);
});

test('move: an empty target takes it, the source is cleared without a second question', async () => {
  const b = board({ src: own(1, 'A', 'tX'), dst: empty(2, 'B') });
  await b.ctx._wiAsgDrop('A', 'B');
  assert.deepStrictEqual(b.calls.map((c) => c.slice(0, 2)), [['save', 'B'], ['clear', 'A']]);
  assert.strictEqual(b.calls[1][2].asked, true);
});

test('a partner landing carries the fees of the dialog, never the old ones silently', async () => {
  const src = { id: 1, type: 'export', orderIds: ['A'], saved: true, partnerId: 'p1', partnerRate: '900', partnerRateImp: '' };
  const dst = { ...own(2, 'B', 'tY'), importId: 'I' };
  const b = board({ src, dst, fees: { dR: '1200', dI: '700' } });
  await b.ctx._wiAsgDrop('A', 'B');
  assert.deepStrictEqual(b.calls[0][2], { truckId: '', partnerId: 'p1', partnerRate: '1200', partnerRateImp: '700' });
  assert.strictEqual(b.calls[1][2].truckId, 'tY', 'the source takes the own truck, no fee');
  assert.strictEqual(b.calls[1][2].partnerRate, '');
});

test('the target refused, cancelled or queued: nothing else is written, both rows hold what they had, and it is said', async () => {
  const src = own(1, 'A', 'tX');
  const dst = own(2, 'B', 'tY');
  const b = board({ src, dst, save: () => false });
  await b.ctx._wiAsgDrop('A', 'B');
  assert.deepStrictEqual(b.calls.map((c) => c[0]), ['save']);
  assert.strictEqual(src.truckId, 'tX');
  assert.strictEqual(dst.truckId, 'tY');
  assert.strictEqual(b.toasts.length, 1);
  assert.match(b.toasts[0][0], /δεν άλλαξε/);
});

test('an exchange inside one round trip, or with a trip that cannot be read, is refused before any write', async () => {
  for (const rtOf of [() => ({ ok: true, rt: { id: 'same' } }), (oid) => (oid === 'B' ? { ok: false, msg: 'δεν διαβάστηκε' } : { ok: true, rt: null })]) {
    const b = board({ src: own(1, 'A', 'tX'), dst: own(2, 'B', 'tY'), rtOf });
    await b.ctx._wiAsgDrop('A', 'B');
    assert.strictEqual(b.calls.length, 0);
    assert.strictEqual(b.toasts[0][1], 'warn');
  }
  // a move onto an empty load does not ask (the clear takes the source leg off first)
  const b = board({ src: own(1, 'A', 'tX'), dst: empty(2, 'B'), rtOf: () => ({ ok: true, rt: { id: 'same' } }) });
  await b.ctx._wiAsgDrop('A', 'B');
  assert.strictEqual(b.calls.length, 2);
});

test('one drag at a time: a second drop while the first is writing is refused', async () => {
  let release;
  const b = board({ src: own(1, 'A', 'tX'), dst: own(2, 'B', 'tY') });
  const save0 = b.ctx._wiSaveFromPopover;
  b.ctx._wiSaveFromPopover = async (id) => { await new Promise((r) => { release = r; }); b.ctx._wiSaveFromPopover = save0; return save0(id); };
  const first = b.ctx._wiAsgDrop('A', 'B');
  await new Promise((r) => setImmediate(r));
  await b.ctx._wiAsgDrop('B', 'A');
  assert.match(b.toasts[0][0], /γράφεται ακόμη/);
  release();
  await first;
});

test('the target lands, the source does not: a warning in words, never silence', async () => {
  const b = board({ src: own(1, 'A', 'tX'), dst: empty(2, 'B'), clear: () => false });
  await b.ctx._wiAsgDrop('A', 'B');
  assert.strictEqual(b.toasts.length, 1);
  assert.strictEqual(b.toasts[0][1], 'warn');
  assert.match(b.toasts[0][0], /ΔΕΝ άλλαξε/);
  assert.doesNotMatch(b.toasts[0][0], /#|rec|RT-/, 'no codes in the message');
});

test('dialog cancelled: nothing is written', async () => {
  const b = board({ src: own(1, 'A', 'tX'), dst: own(2, 'B', 'tY') });
  b.ctx._wiAsgDialog = async () => null;
  await b.ctx._wiAsgDrop('A', 'B');
  assert.strictEqual(b.calls.length, 0);
});

test('a source without an assignment, a split load, or the same load: refused before any dialog', async () => {
  for (const [src, dst] of [[empty(1, 'A'), own(2, 'B', 'tY')], [{ ...own(1, 'A', 'tX'), hasSplitLegs: true }, own(2, 'B', 'tY')]]) {
    const b = board({ src, dst });
    let opened = false;
    b.ctx._wiAsgDialog = async () => { opened = true; return {}; };
    await b.ctx._wiAsgDrop('A', 'B');
    assert.strictEqual(opened, false);
    assert.strictEqual(b.calls.length, 0);
  }
  const b = board({ src: own(1, 'A', 'tX'), dst: own(2, 'B', 'tY') });
  await b.ctx._wiAsgDrop('A', 'A');
  assert.strictEqual(b.calls.length, 0);
});
