// tests/driver-queue.test.js — run: node --test tests/driver-queue.test.js
// core/driver-queue.js: the order in which our drivers come back (spec
// docs/superpowers/specs/2026-12-05-driver-queue-design.md, owner 4–5/12).
'use strict';
process.env.TZ = 'Europe/Athens';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const DQ = require('../core/driver-queue.js');

test('loads in node and as window.DriverQueue only', () => {
  const win = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../core/driver-queue.js'), 'utf8'), { window: win });
  assert.deepStrictEqual(Object.keys(win), ['DriverQueue']);
});

const bd = (a, d, v) => DQ.backDay({ loadDate: a, deliveryDate: d, vsDate: v });

test('backDay: real cases of 4/12', () => {
  assert.deepStrictEqual(bd('2026-12-04', '2026-12-05'), { from: '2026-12-05', to: '2026-12-05', warn: null });
  assert.deepStrictEqual(bd('2026-12-04', '2026-12-06'), { from: '2026-12-06', to: '2026-12-06', warn: null });
  assert.deepStrictEqual(bd('2026-12-02', '2026-12-06'), { from: '2026-12-04', to: '2026-12-05', warn: null });
  assert.deepStrictEqual(bd('2026-12-03', '2026-12-08', '2026-12-07'), { from: '2026-12-05', to: '2026-12-06', warn: null });
  assert.deepStrictEqual(bd('2026-12-04', '2026-12-07', '2026-12-06'), { from: '2026-12-06', to: '2026-12-06', warn: null });
});

test('backDay: same-day delivery, delivery = Δ without VS, datetimes', () => {
  assert.strictEqual(bd('2026-12-04', '2026-12-04').from, '2026-12-04');
  assert.deepStrictEqual(bd('2026-12-01', '2026-12-04'), { from: '2026-12-03', to: '2026-12-04', warn: null });
  assert.strictEqual(bd('2026-12-04T08:00:00+02:00', '2026-12-05T23:30:00+02:00').from, '2026-12-05');
});

test('backDay: warnings', () => {
  assert.deepStrictEqual(bd(null, '2026-12-05'), { from: null, to: null, warn: 'no_dates' });
  assert.deepStrictEqual(bd('2026-12-04', ''), { from: null, to: null, warn: 'no_dates' });
  assert.strictEqual(bd('2026-12-01', '2026-12-10', '2026-12-09').warn, 'vs_far');
});

test('availableFrom: +2 days, range kept', () => {
  assert.deepStrictEqual(DQ.availableFrom({ from: '2026-12-05', to: '2026-12-05' }), { from: '2026-12-07', to: '2026-12-07' });
  assert.deepStrictEqual(DQ.availableFrom({ from: '2026-12-04', to: '2026-12-05' }), { from: '2026-12-06', to: '2026-12-07' });
  assert.deepStrictEqual(DQ.availableFrom({ from: null, to: null }), { from: null, to: null });
});

test('dayLabel: long, short, range', () => {
  assert.strictEqual(DQ.dayLabel('2026-12-04'), 'ΠΑΡΑΣΚΕΥΗ');
  assert.strictEqual(DQ.dayLabel('2026-12-07', { short: true }), 'Δευ');
  assert.strictEqual(DQ.dayLabel({ from: '2026-12-04', to: '2026-12-05' }), 'ΠΑΡΑΣΚΕΥΗ/ΣΑΒΒΑΤΟ');
  assert.strictEqual(DQ.dayLabel({ from: '2026-12-06', to: '2026-12-06' }), 'ΚΥΡΙΑΚΗ');
  assert.strictEqual(DQ.dayLabel(null), '');
});

// ---- build ----
const WEEK = '2026-12-05'; // W of Sat 5/12; W−1 starts 28/11, W−2 21/11
const order = (load, del, vs) => ({ fields: { 'Loading DateTime': load, 'Delivery DateTime': del, ...(vs ? { 'Veroia Switch': true, 'VS CD Date': vs } : {}) } });
const rt = (id, driver, start, retOrder, extra) => Object.assign({
  id, scope: 'INTL', status: 'open', driver_id: driver, truck_id: 't' + driver, trailer_id: 'r' + driver,
  partner_id: null, date_start: start,
  ct_rt_legs: [{ direction: 'EXPORT', order_id: 'x' + id, seq: 1 }, { direction: 'IMPORT', order_id: retOrder, seq: 2 }],
}, extra || {});
const ordersById = {
  o1: order('2026-12-04', '2026-12-05'),          // back 5 → avail 7
  o2: order('2026-12-02', '2026-12-06'),          // back 4..5 → avail 6..7
  o3: order('2026-12-03', '2026-12-08', '2026-12-07'), // back 5..6 → 7..8
  o4: order('2026-12-01', '2026-12-02'),          // earlier RT of driver 4
  o5: order('2026-12-04', '2026-12-06'),          // later RT of driver 4 → avail 8
  o6: order('2026-11-25', '2026-11-26'),          // W−2 driver, back 26/11 → now
  o7: order('2026-11-28', null),
};
const drivers = [1, 2, 3, 4, 6, 7, 8, 9].map((i) => ({ id: i, full_name: 'D' + i }));
const base = () => ({
  week: WEEK,
  rtsPrev: [
    rt(101, 1, '2026-11-30', 'o1'),
    rt(102, 2, '2026-11-28', 'o2'),
    rt(103, 3, '2026-11-29', 'o3'),
    rt(104, 4, '2026-11-28', 'o4'),
    rt(105, 4, '2026-12-01', 'o5'),
    rt(107, 7, '2026-11-29', 'o7'),
    rt(108, 8, '2026-11-29', 'o1', { partner_id: 'p1' }),
    rt(109, 9, '2026-11-29', 'o1', { status: 'cancelled' }),
    rt(110, 1, '2026-11-29', 'o1', { scope: 'NATL', driver_id: 2 }),
  ],
  rtsPrev2: [rt(106, 6, '2026-11-23', 'o6'), rt(201, 1, '2026-11-22', 'o6')],
  ordersById, drivers, trucks: [], trailers: [], assignedThisWeek: {}, overrides: [],
});

// 3 and 1 are both free from Mon 7/12; 3 loaded its return earlier (3/12) so it is first.
test('build: filters, one row per driver, order, fromPrev2 on top, warn last', () => {
  const r = DQ.build(base());
  assert.deepStrictEqual(r.rows.map((x) => x.driver_id), [6, 2, 3, 1, 4, 7]);
  const by = Object.fromEntries(r.rows.map((x) => [x.driver_id, x]));
  assert.strictEqual(by[6].fromPrev2, true);
  assert.strictEqual(by[6].now, true);
  assert.deepStrictEqual(by[1].available, { from: '2026-12-07', to: '2026-12-07' });
  assert.deepStrictEqual(by[2].available, { from: '2026-12-06', to: '2026-12-07' });
  assert.deepStrictEqual(by[3].back, { from: '2026-12-05', to: '2026-12-06' });
  assert.strictEqual(by[4].rt_id, 105);
  assert.deepStrictEqual(by[4].available, { from: '2026-12-08', to: '2026-12-08' });
  assert.strictEqual(by[7].warn, 'no_dates');
  assert.ok(!by[8] && !by[9]);
  assert.deepStrictEqual(r.counts, { total: 6, free: 6 });
});

test('build: fromPrev2 not "now" when return ends inside the week', () => {
  const a = base();
  a.ordersById = Object.assign({}, ordersById, { o6: order('2026-12-02', '2026-12-06') });
  const r6 = DQ.build(a).rows.find((x) => x.driver_id === 6);
  assert.strictEqual(r6.fromPrev2, true);
  assert.strictEqual(r6.now, false);
});

test('build: overrides (day and text) and assigned', () => {
  const a = base();
  a.overrides = [
    { driver_id: 1, week: WEEK, available_on: '2026-12-05', status_text: null, updated_by: 'sotiris', updated_at: '2026-12-04T10:00:00Z' },
    { driver_id: 3, week: WEEK, available_on: null, status_text: 'ΣΠΑΣΜΕΝΟ ΧΕΡΙ', updated_by: 'sotiris', updated_at: 'x' },
    { driver_id: 2, week: '2026-11-28', available_on: '2026-12-20', status_text: null },
  ];
  a.assignedThisWeek = { 2: { client: 'ΦΑΓΕ', from: 'Βέροια', to: 'Μόναχο', day: '2026-12-07' } };
  const r = DQ.build(a);
  assert.deepStrictEqual(r.rows.map((x) => x.driver_id), [6, 1, 2, 4, 7]);
  const d1 = r.rows.find((x) => x.driver_id === 1);
  assert.strictEqual(d1.manual, true);
  assert.deepStrictEqual(d1.available, { from: '2026-12-05', to: '2026-12-05' });
  assert.strictEqual(d1.updated_by, 'sotiris');
  assert.strictEqual(r.statusRows.length, 1);
  assert.strictEqual(r.statusRows[0].status_text, 'ΣΠΑΣΜΕΝΟ ΧΕΡΙ');
  assert.strictEqual(r.rows.find((x) => x.driver_id === 2).assigned.client, 'ΦΑΓΕ');
  assert.deepStrictEqual(r.counts, { total: 6, free: 4 });
});

// Review 5/12: a vs_far row has its days, so it keeps its availability place.
test('vs_far keeps its place, no_return goes last', () => {
  const DQ = require('../core/driver-queue.js');
  const rt = (id, drv, ord) => ({ id, scope: 'INTL', status: 'planned', driver_id: drv, date_start: '2026-11-30',
    ct_rt_legs: ord ? [{ direction: 'IMPORT', order_id: ord, seq: 2 }] : [] });
  const orders = {
    1: { fields: { 'Loading DateTime': '2026-12-03', 'Delivery DateTime': '2026-12-11', 'Veroia Switch': true, 'VS CD Date': '2026-12-10' } },
    2: { fields: { 'Loading DateTime': '2026-12-07', 'Delivery DateTime': '2026-12-09' } },
  };
  const res = DQ.build({ week: '2026-12-05', rtsPrev: [rt(10, 1, 1), rt(11, 2, 2), rt(12, 3, null)], ordersById: orders });
  require('node:assert').deepStrictEqual(res.rows.map((r) => r.driver_id), [1, 2, 3]);
  require('node:assert').strictEqual(res.rows[0].warn, 'vs_far');
});

// Audit 5/12: the export of the driver's own W−1 trip delivers this week and sits on this week's board.
// It is the trip he is on, not a new assignment; only an export outside his own trips strikes him.
test('assigned: his own last-week export is not a new assignment', () => {
  const a = base();
  const legs = (exp, imp) => [{ direction: 'EXPORT', order_id: exp, seq: 1 }, { direction: 'IMPORT', order_id: imp, seq: 2 }];
  a.rtsPrev = [
    Object.assign(rt(104, 4, '2026-11-28', 'o4'), { ct_rt_legs: legs(818, 'o4') }),
    Object.assign(rt(105, 4, '2026-12-01', 'o5'), { ct_rt_legs: legs(879, 'o5') }),
    Object.assign(rt(101, 1, '2026-11-30', 'o1'), { ct_rt_legs: legs(870, 'o1') }),
  ];
  a.rtsPrev2 = [];
  a.assignedThisWeek = {
    4: [{ text: 'own trip', orderNo: 879 }],                                   // only his own export → free
    1: [{ text: 'own trip', orderNo: 870 }, { text: 'new export', orderNo: 900 }], // own + a new one → the new one
  };
  const r = DQ.build(a);
  const by = Object.fromEntries(r.rows.map((x) => [x.driver_id, x]));
  assert.strictEqual(by[4].assigned, null);
  assert.strictEqual(by[1].assigned.text, 'new export');
  assert.deepStrictEqual(r.counts, { total: 2, free: 1 });
  // An earlier trip of the same week is his own too (two W−1 trips, as in production).
  a.assignedThisWeek = { 4: [{ text: 'first trip', orderNo: '818' }] };
  assert.strictEqual(DQ.build(a).rows.find((x) => x.driver_id === 4).assigned, null);
});

test('assigned: an export of his CANCELLED last-week trip, given to him again, is a new assignment', () => {
  const a = base();
  a.rtsPrev = [
    Object.assign(rt(101, 1, '2026-11-30', 'o1'), { ct_rt_legs: [{ direction: 'EXPORT', order_id: 870, seq: 1 }, { direction: 'IMPORT', order_id: 'o1', seq: 2 }] }),
    Object.assign(rt(111, 1, '2026-11-29', 'o1', { status: 'cancelled' }), { ct_rt_legs: [{ direction: 'EXPORT', order_id: 905, seq: 1 }] }),
  ];
  a.rtsPrev2 = [];
  a.assignedThisWeek = { 1: [{ text: 'again', orderNo: 905 }] };
  assert.strictEqual(DQ.build(a).rows.find((x) => x.driver_id === 1).assigned.text, 'again');
});

// Owner 5/12 (W50): a trip with only its export entered has no return yet. Taking the export as the return
// showed the driver free on the day he unloads in Europe; the row goes last with «!» (spec), never with a day.
test('export-only trip has no return: no day, warned, last', () => {
  const DQ = require('../core/driver-queue.js');
  const assert = require('node:assert');
  const rt = (id, drv, legs) => ({ id, scope: 'INTL', status: 'planned', driver_id: drv, date_start: '2026-11-30', ct_rt_legs: legs });
  const orders = {
    878: { fields: { 'Loading DateTime': '2026-12-04', 'Delivery DateTime': '2026-12-08', 'Veroia Switch': true, 'VS CD Date': '2026-12-06' } },
    2: { fields: { 'Loading DateTime': '2026-12-07', 'Delivery DateTime': '2026-12-09' } },
  };
  const res = DQ.build({ week: '2026-12-05', ordersById: orders, rtsPrev: [
    rt(608, 1, [{ direction: 'EXPORT', order_id: 878, seq: 1 }]),
    rt(11, 2, [{ direction: 'EXPORT', order_id: 9, seq: 1 }, { direction: 'IMPORT', order_id: 2, seq: 2 }]),
  ] });
  assert.deepStrictEqual(res.rows.map((r) => r.driver_id), [2, 1]);
  assert.strictEqual(res.rows[1].warn, 'no_return');
  assert.deepStrictEqual(res.rows[1].available, { from: null, to: null });
  assert.deepStrictEqual(DQ.returnLegs(rt(608, 1, [{ direction: 'EXPORT', order_id: 878, seq: 1 }])), []);
});

// Review 5/12: an export after the import ends the trip abroad; the earlier import is not the return.
test('export after import: no return', () => {
  const DQ = require('../core/driver-queue.js');
  const legs = [{ direction: 'IMPORT', order_id: 1, seq: 1 }, { direction: 'EXPORT', order_id: 2, seq: 2 }];
  require('node:assert').deepStrictEqual(DQ.returnLegs({ ct_rt_legs: legs }), []);
  const ok = [{ direction: 'EXPORT', order_id: 2, seq: 1 }, { direction: 'IMPORT', order_id: 1, seq: 2 }, { direction: 'IMPORT', order_id: 3, seq: 2 }];
  require('node:assert').deepStrictEqual(DQ.returnLegs({ ct_rt_legs: ok }).map((l) => l.order_id), [1, 3]);
});

// Owner 8/12 (W51): a trip counts in the week its RETURN loads, not the week it starts. Five drivers left on
// Wednesday–Friday of W−2, loaded their return in W−1 and sat on top as «back from W−2 · ΤΩΡΑ».
test('splitWeeks: by the return loading day; no return = by start', () => {
  const DQ = require('../core/driver-queue.js');
  const assert = require('node:assert');
  const W = '2026-12-12'; // W51 board week (Sat); W−1 from 5/12, W−2 from 28/11, W−3 from 21/11
  const o = (load, del) => ({ fields: { 'Loading DateTime': load, 'Delivery DateTime': del } });
  const orders = { a: o('2026-12-08', '2026-12-10'), b: o('2026-12-03', '2026-12-05'), c: o('2026-12-01', '2026-12-03'),
    d: o('2026-12-14', '2026-12-16'), e: o('2026-11-26', '2026-11-28') };
  const rt = (id, start, ret) => ({ id, scope: 'INTL', status: 'planned', driver_id: id, date_start: start,
    ct_rt_legs: [{ direction: 'EXPORT', order_id: 'x', seq: 1 }].concat(ret ? [{ direction: 'IMPORT', order_id: ret, seq: 2 }] : []) });
  const all = [
    rt(1, '2026-12-04', 'a'), // left Fri of W−2, return loads Tue of W−1 → W−1
    rt(2, '2026-11-30', 'b'), // W−2 both → W−2
    rt(3, '2026-11-27', 'c'), // left in W−3, return loads in W−2 → W−2
    rt(4, '2026-12-11', 'd'), // left in W−1, return loads this week → W−1 (still away)
    rt(5, '2026-12-07', null), // no return yet → by start, W−1
    rt(6, '2026-12-03', null), // no return yet, started W−2 → W−2
    rt(7, '2026-11-24', 'e'), // return loaded in W−3 → out of the queue
  ];
  const s = DQ.splitWeeks(all, orders, W);
  assert.deepStrictEqual(s.rtsPrev.map((r) => r.id), [1, 4, 5]);
  assert.deepStrictEqual(s.rtsPrev2.map((r) => r.id), [2, 3, 6]);
  const res = DQ.build({ week: W, ...s, ordersById: orders });
  const one = res.rows.find((r) => r.driver_id === 1);
  assert.strictEqual(one.fromPrev2, false);
  assert.strictEqual(one.now, false);
});
