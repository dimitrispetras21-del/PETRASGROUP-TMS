// node --test tests/wn5-logic.test.js
// National v5 F4α Task T4 — core/wn5-logic.js (WN5L): the board model from the JSON of GET /plan/board.
//   - every rule of the base (dim / side_dim / cycle_dim / has_late / has_vehicle / overdue) is COPIED, never
//     computed (spec §3 Board, S-89): a past stop with dim:false stays bold;
//   - days by the Veroia loading day of ΚΑΘΟΔΟΣ, the Veroia window on the side (never on the vehicle, owner 25/10);
//   - an absent `segments` key = one tile from the cycle, a malformed one is loud (OPEN-9);
//   - the fixture is the shape of 072 plan_board, key for key, and carries no money key (drift test, principle 3).
// The module is require()d (UMD) and also run in a vm to prove it adds only WN5L.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = process.env.TMS_ROOT ? path.resolve(process.env.TMS_ROOT) : path.join(__dirname, '..');
const L = require(path.join(ROOT, 'core/wn5-logic.js'));
const FIX_TEXT = fs.readFileSync(path.join(__dirname, 'fixtures/wn5-week.json'), 'utf8');
const fix = () => JSON.parse(FIX_TEXT);
// The Ε-26 keys the live 072 hub[] does NOT carry (072:2450): a variant adds them, as the Worker chain would.
const E26 = { 4101: [2, ['2026-10-12', '14:00', '17:00'], ['2026-10-13', '06:00', '08:00']], 4102: [3, ['2026-10-12', '14:00', '17:00'], ['2026-10-13', '07:00', '09:00']],
  4103: [4, ['2026-10-12', '18:00', '20:00'], ['2026-10-13', '09:00', '11:00']], 4104: [2, ['2026-10-16', '10:00', '12:00'], ['2026-10-17', '06:00', '08:00']],
  4301: [3, ['2026-10-12', '08:00', '10:00'], ['2026-10-13', '10:00', '12:00']], 4302: [4, ['2026-10-13', '08:00', '10:00'], ['2026-10-14', '07:00', '09:00']] };
function withE26(b = fix()) {
  const t = (d, hm) => `${d}T${hm}:00+03:00`;
  for (const h of b.hub) {
    const e = E26[h.piece_id];
    if (e) Object.assign(h, { nat_to_location_id: e[0], load_from: t(e[1][0], e[1][1]), load_to: t(e[1][0], e[1][2]), deliver_from: t(e[2][0], e[2][1]), deliver_to: t(e[2][0], e[2][2]) });
  }
  return b;
}
const TODAY = '2026-10-13';
const M = (b = fix()) => L.model(b, { today: TODAY });
const rowOf = (m, key) => m.days.flatMap((d) => d.rows).find((r) => r.key === key);
const dayOf = (m, key) => (m.days.find((d) => d.rows.some((r) => r.key === key)) || {}).date;

test("owner 8/11: ΚΑΘΟΔΟΣ by its first delivery day, a row without ΚΑΘΟΔΟΣ by its ΑΝΟΔΟΣ loading day; 'Χωρίς κάθοδο'", () => {
  const m = M();
  assert.deepStrictEqual(m.days.map((d) => d.head), ['ΣΑΒΒΑΤΟ 10/10', 'ΚΥΡΙΑΚΗ 11/10', 'ΔΕΥΤΕΡΑ 12/10', 'ΤΡΙΤΗ 13/10', 'ΤΕΤΑΡΤΗ 14/10', 'ΠΕΜΠΤΗ 15/10', 'ΠΑΡΑΣΚΕΥΗ 16/10']);
  // inside a day: cycles first, in tiers (owner 8/12: RT-102 down and back, RT-103 down only, RT-104 partner), each by
  // that delivery's time, then the loads waiting for a vehicle; RT-108 loads Fri 16/10
  // and delivers Sat 17/10 — next week's row, drawn whole at the bottom of this Friday (away 'to'). Owner 8/12: the
  // stock (4301) and the piece a cycle unloaded at Veroia (4302) are rows too, each alone (the Veroia board is gone)
  assert.deepStrictEqual(m.days.map((d) => d.rows.map((r) => r.key)), [
    [], [], ['rt:101', 'wait:4101', 'wait:4103', 'wait:4301'], ['rt:102', 'rt:103', 'rt:104', 'wait:4302'],
    ['rt:106', 'wait:4105'], ['rt:105', 'rt:107'], ['wait:4104', 'rt:108']]);
  assert.strictEqual(rowOf(m, 'rt:106').kath, null, 'an ANODOS-only cycle has no ΚΑΘΟΔΟΣ («Χωρίς κάθοδο»)');
  assert.strictEqual(rowOf(m, 'rt:106').dayKey, rowOf(m, 'rt:106').anod.day, 'without ΚΑΘΟΔΟΣ: the ΑΝΟΔΟΣ loading day');
  assert.deepStrictEqual([rowOf(m, 'rt:105').kath.day, rowOf(m, 'rt:105').dayKey], ['2026-10-14', '2026-10-15'],
    'the first delivery day, not the Veroia loading day (Wed 14/10) as until 8/11');
  assert.deepStrictEqual(m.days.map((d) => d.empty), [true, true, false, false, false, false, false]);
  // VS-T133 comes without nat_ready_day (orders.cross_dock_date empty, a live 072 state): the day before its
  // nat_due_day (owner rule for an import VS, 23/8), never the week's Saturday
  assert.strictEqual(fix().hub.find((h) => h.piece_id === 4104).nat_ready_day, null);
  assert.strictEqual(rowOf(m, 'wait:4104').dayKey, '2026-10-16');
});

test('F4α-T4: cycle numbering «κύκλος 1» alone, «1/2» «2/2» for two cycles of one truck', () => {
  const m = M();
  assert.deepStrictEqual(rowOf(m, 'rt:101').cycleNo, { n: 1, m: 2 });
  assert.deepStrictEqual(rowOf(m, 'rt:107').cycleNo, { n: 2, m: 2 });
  // owner 31/10: the tile names the driver alone; the numbering stays data (cycleNo) for the sheet and the menu
  assert.strictEqual(rowOf(m, 'rt:101').tiles[0].line2, 'Driver Test 01');
  assert.strictEqual(rowOf(m, 'rt:103').tiles[0].line2, 'Driver Test 03');
  assert.strictEqual(rowOf(m, 'rt:104').cycleNo, null, 'a partner is not numbered');
  assert.deepStrictEqual([...L.cycleNumbers(fix().cycles).keys()].sort(), [101, 102, 103, 105, 106, 107]);
});

test('F4α-T4: Veroia window lives on the side (side.veroia), never on the tile', () => {
  const m = M();
  assert.deepStrictEqual(rowOf(m, 'rt:102').kath.veroia, { stopId: 1101, from: '16:00', to: '18:00', allDay: false });
  // live 072: the VS sits in hub[] without load_from/load_to (Ε-26) — «Βέροια» with «—», never an invented time
  assert.deepStrictEqual(rowOf(m, 'wait:4101').kath.veroia, { stopId: null, from: null, to: null, allDay: false }, 'a VS at the hub says «Βέροια» before its window is on the board');
  assert.deepStrictEqual(rowOf(M(withE26()), 'wait:4101').kath.veroia, { stopId: null, from: '14:00', to: '17:00', allDay: false }, 'and its Veroia time once the Ε-26 keys come');
  for (const r of m.days.flatMap((d) => d.rows)) {
    assert.ok(!/\d{1,2}:\d{2}/.test(JSON.stringify(r.tiles)), `${r.key}: a time inside the ΑΝΑΘΕΣΗ tile: ${JSON.stringify(r.tiles)}`);
  }
  assert.strictEqual(rowOf(m, 'rt:101').end.place, 'Βέροια');
  assert.strictEqual(L.athensTime(rowOf(m, 'rt:101').end.by), '22:00');
});

test("F4α-T4 / F5 FE-2: a VS no truck took (hub[]) → row kind 'unassigned', rail red, never dims; «—»; without the Ε-26 keys a shape error, never a waiting line", () => {
  const m = M();
  const r = rowOf(m, 'wait:4101');
  assert.ok(r, 'VS-T118 is in hub[] (071:419 at_hub, 072:2443) and must still be a «ΠΡΟΣ ΑΝΑΘΕΣΗ» row');
  assert.deepStrictEqual({ kind: r.kind, rail: r.rail, rowDim: r.rowDim, pallets: r.kath.pallets, points: r.kath.to.length, group: r.group, pieces: r.pieceIds },
    { kind: 'unassigned', rail: 'red', rowDim: false, pallets: 27, points: 2, group: { order_id: 2101 }, pieces: [4101, 4102] });
  assert.ok(r.kath.to.every((p) => p.dim === false && p.from === null && p.to === null) && r.kath.headDim === false, 'no invented window');
  // FE-2 (owner 28/10): the «… δεν ήρθαν (Worker)» line is gone; from day L 074a sends the keys, so their absence is
  // a broken board in the error strip — one line per row, naming the key
  assert.ok(!('miss' in r), 'no waiting line on the row: ' + r.miss);
  assert.deepStrictEqual(m.errors.filter((e) => /ήρθε χωρίς/.test(e)),
    ['VS-T118: ο πίνακας ήρθε χωρίς «deliver_from» — τα παράθυρα δείχνουν «—»', 'VS-T121: ο πίνακας ήρθε χωρίς «deliver_from» — τα παράθυρα δείχνουν «—»',
     'N-T013: ο πίνακας ήρθε χωρίς «deliver_from» — τα παράθυρα δείχνουν «—»', 'N-T130: ο πίνακας ήρθε χωρίς «deliver_from» — τα παράθυρα δείχνουν «—»',
     'VS-T133: ο πίνακας ήρθε χωρίς «deliver_from» — τα παράθυρα δείχνουν «—»']);
  assert.strictEqual(r.tiles[0].type, 'un');
  assert.ok([4101, 4102, 4103, 4104].every((p) => !m.hub.split.some((x) => x.pieceId === p)), 'a never-assigned VS import is not «για μοίρασμα»');
  const m2 = M(withE26()), r2 = rowOf(m2, 'wait:4101');
  assert.deepStrictEqual(m2.errors, [], 'with the Ε-26 keys the board draws without a shape error');
  // a key PRESENT with null (a stop without a window) is not a broken board: «—», no error
  const bn = withE26();
  for (const h of bn.hub) if (h.piece_id === 4103) h.deliver_from = h.deliver_to = null;
  const mn = M(bn);
  assert.deepStrictEqual([mn.errors, rowOf(mn, 'wait:4103').kath.to.map((p) => p.from)], [[], [null]]);
  assert.deepStrictEqual(r2.kath.to.map((p) => [p.from, p.to]), [['06:00', '08:00'], ['07:00', '09:00']]);
  // a national that loads at Veroia without a truck sits in hub[] too (same 071 rule): a row, never ΕΠΟΜΕΝΑ, never «σπάσιμο»
  const b = fix();
  b.hub.push(Object.assign({}, b.hub.find((h) => h.piece_id === 4101), { piece_id: 4190, shipment_id: 4290, kind: 'national', order_id: null, nat_order_id: 3290, order_stop_id: null, reference: 'N-T090', pallets: 6 }));
  const m3 = M(b);
  assert.strictEqual((rowOf(m3, 'wait:4190') || {}).kind, 'unassigned');
  assert.ok(!m3.hub.split.some((x) => x.pieceId === 4190) && !m3.queue.some((q) => q.pieceId === 4190));
  assert.strictEqual(rowOf(m, 'rt:108').rail, 'red', 'a cycle without a vehicle is «ΠΡΟΣ ΑΝΑΘΕΣΗ» too');
  // one national order that loads at Veroia (hub[]) AND at Lamia (waiting[]), Ε-19 N×1: ONE row, as the base assigns
  // it (plan_put_group takes the order's waiting pieces whole), with the «Βέροια» head AND the Lamia loading point —
  // the lowest piece does not decide alone
  const b4 = fix();
  b4.hub.push(Object.assign({}, b4.hub.find((h) => h.piece_id === 4101), { piece_id: 4191, shipment_id: 4291, kind: 'national', order_id: null, nat_order_id: 3291, order_stop_id: null, reference: 'N-T091', pallets: 5 }));
  b4.waiting.push(Object.assign({}, b4.waiting[0], { piece_id: 4192, shipment_id: 4292, nat_order_id: 3291, reference: 'N-T091', pallets: 7 }));
  const m4 = M(b4), r4 = rowOf(m4, 'wait:4191');
  assert.ok(r4 && !rowOf(m4, 'wait:4192'), 'one row for the order');
  assert.deepStrictEqual({ veroia: r4.kath.veroia, from: r4.kath.from.map((p) => [p.name, p.from, p.to, p.pallets]), pieces: r4.pieceIds, group: r4.group, pallets: r4.kath.pallets, day: r4.dayKey },
    { veroia: { stopId: null, from: null, to: null, allDay: false }, from: [['—', '08:00', '10:00', 7]], pieces: [4191, 4192], group: { nat_order_id: 3291 }, pallets: 12, day: '2026-10-14' });
});

test('F4α-T4: dim/headDim/sideDim/rowDim copied from dim/side_dim/cycle_dim; the model computes no date rule', () => {
  const m = M();
  const r101 = rowOf(m, 'rt:101'), r102 = rowOf(m, 'rt:102');
  assert.strictEqual(r101.rowDim, true);
  assert.deepStrictEqual({ head: r102.kath.headDim, side: r102.kath.sideDim, row: r102.rowDim, to: r102.kath.to.map((p) => p.dim) },
    { head: true, side: false, row: false, to: [false, false, false] });
  // S-89: a stop whose day has passed but the base says dim:false stays bold — and the reverse.
  const b = fix();
  b.cycles.find((c) => c.rt_id === 101).stops.find((s) => s.stop_id === 1002).dim = false;
  b.cycles.find((c) => c.rt_id === 105).stops.find((s) => s.stop_id === 1403).dim = true;
  const m2 = M(b);
  assert.strictEqual(rowOf(m2, 'rt:101').kath.to.find((p) => p.stopId === 1002).dim, false);
  assert.strictEqual(rowOf(m2, 'rt:105').kath.to.find((p) => p.stopId === 1403).dim, true, 'a future stop the base calls dim is dim');
  // and «today» changes no flag
  assert.deepStrictEqual(JSON.stringify(L.model(fix(), { today: '2026-12-31' }).days.map((d) => d.rows.map((r) => r.rowDim))),
    JSON.stringify(M().days.map((d) => d.rows.map((r) => r.rowDim))));
});

test('F4α-T4: capacity sums load legs of the side; over = pallets − 33', () => {
  const c101 = fix().cycles.find((c) => c.rt_id === 101);
  assert.deepStrictEqual(L.capacity(c101.stops.filter((s) => s.side === 'KATHODOS')), { pallets: 31, unknown: 0, over: 0 });
  assert.deepStrictEqual(L.capacity(c101.stops.filter((s) => s.side === 'ANODOS')), { pallets: 14, unknown: 0, over: 0 });
  const big = [{ legs: [{ act: 'load', pallets: 20.5 }, { act: 'load', pallets: 15.6 }, { act: 'unload', pallets: 99 }] }];
  assert.deepStrictEqual(L.capacity(big), { pallets: 36.1, unknown: 0, over: 3.1 });
  assert.strictEqual(rowOf(M(), 'rt:108').kath.over, 0, '33 is full, not over');
});

test('F4α-T4: queue = the VS of the «ΠΡΟΣ ΑΝΑΘΕΣΗ» rows (hub[] + waiting[]); late = overdue; no national, no VS already on a truck', () => {
  const q = M().queue;
  assert.deepStrictEqual(q.map((x) => [x.code, x.reason, x.pallets, x.day]),
    [['VS-T118', 'no_truck', 27, '2026-10-12'], ['VS-T121', 'late', 3, '2026-10-12'], ['VS-T133', 'no_truck', 33, '2026-10-16']]);
  assert.ok(!q.some((x) => x.code === 'N-T020'), 'a national load is not in ΕΠΟΜΕΝΑ');
  const b = fix();
  b.hub.push(Object.assign({}, b.hub.find((h) => h.piece_id === 4101), { piece_id: 4199, shipment_id: 4299, order_id: 2199, reference: 'VS-T199', is_stock: true }));
  // owner 8/12: the Veroia board is gone, so VS stock at Veroia is a ΠΡΟΣ ΑΝΑΘΕΣΗ row of its own and, like every VS
  // row waiting for a truck, a card of ΕΠΟΜΕΝΑ (one rule: the queue is the VS rows)
  assert.ok(M(b).queue.some((x) => x.code === 'VS-T199' && x.pieces === 1), 'VS stock is a card of its own');
  // «late» = the base's overdue of a VS still WITHOUT a truck (v_piece_state.overdue). A VS on a cycle that delivers
  // after its day is that row's amber rail (has_late), never an ΕΠΟΜΕΝΑ card: it already has a truck.
  const b2 = fix();
  b2.cycles.find((c) => c.rt_id === 102).stops.find((s) => s.stop_id === 1103).has_late = true;   // VS-T102 delivers late on RT-T102
  const m2 = M(b2);
  assert.ok(rowOf(m2, 'rt:102').late && !m2.queue.some((x) => x.code === 'VS-T102'), 'a VS on a truck that is late stays on its row');
});

test('owner 8/12: every piece at Veroia without a truck is a ΠΡΟΣ ΑΝΑΘΕΣΗ row; stock, unloaded and sent-to-split go alone; hub.split / hub.stock still name them for «Σπάσε…»', () => {
  const m = M(), h = m.hub;
  assert.deepStrictEqual({ split: h.split.map((x) => x.pieceId), stock: h.stock.map((x) => [x.pieceId, x.overdue, x.leave_by]), empty: h.empty },
    { split: [4302], stock: [[4301, true, '2026-10-12']], empty: false });
  // stock (4301) and the piece a cycle unloaded (4302) are rows of their own, no group put: one piece each
  assert.deepStrictEqual([rowOf(m, 'wait:4301').pieceIds, rowOf(m, 'wait:4302').pieceIds], [[4301], [4302]]);
  assert.deepStrictEqual([rowOf(m, 'wait:4301').canSplit, rowOf(m, 'wait:4302').canSplit], [false, true], 'stock does not split; a piece at Veroia does');
  // the Ε-41 key: what was sent to be split is no longer hidden — each piece its own row, and it splits
  const b = fix();
  for (const x of b.hub) if (x.order_id === 2101) x.for_split = true;
  const m2 = M(b);
  assert.deepStrictEqual(m2.hub.split.map((x) => x.pieceId), [4101, 4102, 4302]);
  assert.deepStrictEqual([rowOf(m2, 'wait:4101').pieceIds, rowOf(m2, 'wait:4102').pieceIds], [[4101], [4102]], 'sent to be split: a row per piece');
  assert.ok(rowOf(m2, 'wait:4101').canSplit && L.atHubAlone({ for_split: true }) && !L.atHubAlone({}), 'a sent piece splits from its row');
  // a never-assigned VS at Veroia with two pieces stays ONE row (the order goes whole) and does not offer «Σπάσε…»
  assert.deepStrictEqual([rowOf(m, 'wait:4101').pieceIds, rowOf(m, 'wait:4101').canSplit], [[4101, 4102], false]);
  const b4 = fix(); b4.hub = [];
  assert.strictEqual(M(b4).hub.empty, true);
});

test('F4α-T4: the hub id from base facts; a week with no VS on a truck still says «Βέροια» on hub[] rows, cycles take opts.hubId', () => {
  assert.strictEqual(M().hubId, 1);
  const b = withE26();   // the 074a shape (FE-2): only the hub line may be in errors, compared exactly
  for (const c of b.cycles) for (const s of c.stops) s.legs = s.legs.filter((l) => !String(l.kind).startsWith('vs_'));
  const m = M(b);
  assert.strictEqual(m.hubId, null, 'no VS leg, no vs_export waiting: nothing on the 072 board names the hub (Ε-27)');
  assert.ok(rowOf(m, 'wait:4101').kath.veroia, 'a hub[] row is at Veroia by the base rule (071 at_hub), whatever the id');
  assert.strictEqual(rowOf(m, 'rt:102').kath.veroia, null, 'without an id a cycle cannot name its Veroia stop');
  // ... and the board SAYS so (principle 1, Ε-44): the Veroia times are missing and Veroia reads as an ordinary stop
  assert.deepStrictEqual(m.errors, [L.HUB_UNKNOWN], 'a week whose hub is not identified carries one visible line');
  assert.ok(/Βέροια δεν αναγνωρίστηκε/.test(L.HUB_UNKNOWN), L.HUB_UNKNOWN);
  const mh = L.model(b, { today: TODAY, hubId: 1 });
  assert.deepStrictEqual(rowOf(mh, 'rt:102').kath.veroia, { stopId: 1101, from: '16:00', to: '18:00', allDay: false }, 'opts.hubId (PlanIds.hub) names it');
  assert.deepStrictEqual(mh.errors, [], 'with opts.hubId the line goes');
  const be = withE26(); be.cycles = [];
  assert.deepStrictEqual([M(be).hubId, M(be).errors], [null, [L.HUB_UNKNOWN]],
    'no cycle but a waiting national: its side needs the hub, so the line stays');
  const bn = withE26(); bn.cycles = []; bn.waiting = bn.waiting.filter((w) => w.kind !== 'national');
  assert.deepStrictEqual([M(bn).hubId, M(bn).errors], [null, []], 'no cycle and no waiting national: nothing to place, no line');
});

test('F4α-T4: WN5L.CAP = the over_33 threshold of 072', () => {
  // principle 3: the x/33 of the screen and the base's warning are one number; a change in 072 breaks the build here
  const m = /'over_33'[\s\S]{0,600}?having\s+sum\(pp\.pallets\)\s*>\s*(\d+)/.exec(fs.readFileSync(path.join(ROOT, 'worker/migrations/072_plan_functions.sql'), 'utf8'));
  assert.ok(m, 'the over_33 HAVING of 072 not found');
  assert.strictEqual(L.CAP, Number(m[1]));
});

test("F4α-T4: no segments key → one tile from the cycle (segSource 'cycle'); segments [] or non-array → ShapeError", () => {
  const c = fix().cycles[0];
  assert.deepStrictEqual(L.segmentsOf(c).source, 'cycle');
  assert.strictEqual(L.segmentsOf(c).segments.length, 1);
  assert.strictEqual(rowOf(M(), 'rt:101').segSource, 'cycle');
  for (const bad of [[], 'x', null, {}]) {
    assert.throws(() => L.segmentsOf(Object.assign({}, c, { segments: bad })), L.ShapeError, JSON.stringify(bad));
  }
  const b = fix(); b.cycles[0].segments = [];
  assert.throws(() => M(b), L.ShapeError);
  for (const k of ['cycles', 'waiting', 'hub', 'notices']) {
    const x = fix(); x[k] = {};
    assert.throws(() => M(x), (e) => e instanceof L.ShapeError && e.what === k, k);
  }
});

test('F4α-T4: partner_rate null → rates.missing (open item, never 0)', () => {
  const r = rowOf(M(), 'rt:104');
  assert.deepStrictEqual(r.rates, { partner_rate: null, missing: true });
  // one-segment cycle = F0 7745 / H1 rows 2–6: line 2 is the partner's plate, which the 072 board does not carry
  // (Ε-35, Ε-36) → nothing (step 2i, coordinator 1/11: no bare «—»); the rate / «κόμιστρο λείπει» lives in Δ1, the move
  // list and the H3 segment tiles (Ε-13)
  assert.deepStrictEqual([r.tiles[0].line1, r.tiles[0].line2, r.tiles[0].missing], ['Partner Test Pelagos', '', false]);
  const b = fix(); b.cycles.find((c) => c.rt_id === 104).partner_rate = 300;
  const r2 = rowOf(M(b), 'rt:104');
  assert.deepStrictEqual(r2.rates, { partner_rate: 300, missing: false });
  assert.deepStrictEqual([r2.tiles[0].line2, r2.tiles[0].partnerRate], ['', 300], 'the rate stays data, never on the one-segment tile');
  const segs = (rate) => [{ segment_id: 1, label: 'initial', trip_type: 'OWNED', truck: 'TST-2104', driver: 'Driver Test 01', has_vehicle: true, stop_ids: [] },
    { segment_id: 2, label: 'final', trip_type: 'PARTNER', partner: 'Partner Test Pelagos', partner_rate: rate, has_vehicle: true, stop_ids: [] }];
  const b2 = fix(); b2.cycles.find((c) => c.rt_id === 104).segments = segs(null);
  assert.deepStrictEqual([rowOf(M(b2), 'rt:104').tiles[1].line2, rowOf(M(b2), 'rt:104').tiles[1].missing], ['κόμιστρο λείπει', true], 'H3 segment tile');
  b2.cycles.find((c) => c.rt_id === 104).segments = segs(300);
  assert.strictEqual(rowOf(M(b2), 'rt:104').tiles[1].line2, '300 €');
});

test('F4α-T4: the module never calls Date.now() / new Date() without an argument', () => {
  const src = fs.readFileSync(path.join(ROOT, 'core/wn5-logic.js'), 'utf8').replace(/\/\/[^\n]*/g, '');
  assert.ok(!/Date\.now\s*\(/.test(src), 'Date.now() in core/wn5-logic.js');
  assert.ok(!/new Date\(\s*\)/.test(src), 'new Date() without an argument in core/wn5-logic.js');
  const ctx = { LoadPlan: require('../core/load-plan.js') }; ctx.window = ctx;   // loads before it in app.html (17/11)
  const before = new Set(Object.keys(ctx));
  vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'core/wn5-logic.js'), 'utf8'), ctx);
  assert.deepStrictEqual(Object.keys(ctx).filter((k) => !before.has(k)), ['WN5L']);
});

// ── drift: the fixture's keys are the jsonb_build_object keys of 072 plan_board (and of the 071 view / table it
//    serialises whole), both ways. A key the base adds or drops fails here, at build time, not on the screen.
const SQL072 = fs.readFileSync(path.join(ROOT, 'worker/migrations/072_plan_functions.sql'), 'utf8');
const SQL071 = fs.readFileSync(path.join(ROOT, 'worker/migrations/071_plan_schema.sql'), 'utf8');
function seg(text, from, to, what) {
  const a = text.indexOf(from); assert.ok(a >= 0, `${what}: «${from}» not found`);
  const b = text.indexOf(to, a); assert.ok(b > a, `${what}: «${to}» not found`);
  return text.slice(a, b);
}
const keysIn = (s) => [...new Set([...s.matchAll(/'([a-z_]+)',/g)].map((m) => m[1]))];
function boardShape() {
  const fn = seg(SQL072, 'CREATE FUNCTION public.plan_board(', 'CREATE FUNCTION public.plan_vs_state(', 'plan_board');
  const view = seg(SQL071, 'CREATE VIEW public.v_hub_bucket', 'WHERE ps.at_hub', 'v_hub_bucket');
  const viewCols = view.slice(view.indexOf('SELECT') + 6, view.indexOf('FROM')).split(',').map((c) => c.trim().split(/\s+AS\s+|\./i).pop().trim());
  const table = seg(SQL071, 'CREATE TABLE public.plan_notices (', 'CONSTRAINT', 'plan_notices');
  return {
    top: ['week', 'cycles', 'waiting', 'hub', 'notices'],
    cycle: [...keysIn(seg(fn, "'rt_id', vc.rt_id", "'stops', coalesce((", 'cycle')), 'stops', 'partner_rate'],
    stop: [...keysIn(seg(fn, "'stop_id', ss.stop_id", "'local_loading', (", 'stop')), 'local_loading', 'legs'],
    local: keysIn(seg(fn, "'local_move_id', lm.id", 'from local_moves lm', 'local_loading')).concat(['time_to']),
    leg: keysIn(seg(fn, "'leg_id', l.id", 'from piece_legs l', 'legs')).concat(['temperature_c']),
    waiting: keysIn(seg(fn, "'piece_id', ps.piece_id", 'from v_piece_state ps', 'waiting')).concat(['deliver_to']),
    hub: [...viewCols, ...keysIn(seg(fn, "jsonb_build_object('client_id', vs.client_id", 'order by hb.nat_due_day', 'hub')), 'temperature_c'],
    notice: [...table.matchAll(/\b([a-z_]+)\s+(?:bigint|text|timestamptz)\b/g)].map((m) => m[1]),
  };
}
const same = (got, want, what) => assert.deepStrictEqual([...new Set(got)].sort(), [...new Set(want)].sort(), what);

test('F4α-T4: fixture keys = jsonb_build_object keys of plan_board in 072; no money key', () => {
  const W = boardShape();
  const f = fix();
  same(Object.keys(f), W.top, 'top level');
  for (const c of f.cycles) {
    same(Object.keys(c), W.cycle, `cycle ${c.rt_id}`);
    for (const s of c.stops) {
      same(Object.keys(s), W.stop, `stop ${s.stop_id}`);
      if (s.local_loading) same(Object.keys(s.local_loading), W.local, `local_loading of ${s.stop_id}`);
      for (const l of s.legs) same(Object.keys(l), W.leg, `leg ${l.leg_id}`);
    }
  }
  // price only on a national waiting load (072: «|| case when ps.nat_order_id is not null then price»)
  for (const w of f.waiting) same(Object.keys(w), w.nat_order_id != null ? W.waiting : W.waiting.filter((k) => k !== 'price'), `waiting ${w.piece_id}`);
  for (const h of f.hub) same(Object.keys(h), W.hub, `hub ${h.piece_id}`);
  for (const n of f.notices) same(Object.keys(n), W.notice, `notice ${n.id}`);
  assert.ok(!/"(amount|advance|expenses|invoice_number)"/.test(FIX_TEXT), 'a money key in the dispatcher fixture');
  // the fixture is the 072 shape (hub[] without the Ε-26 keys): from day L that IS a shape error (FE-2); with the
  // keys 074a adds, it draws clean
  assert.deepStrictEqual(M(withE26()).errors, [], 'the fixture + Ε-26 keys draws without a shape error');
});

// ── F4α-T24 (072b): a stop takes its segment ONLY from segments[].stop_ids (H-9) ─────────────────────────────
const WN5L_T24 = require(path.join(ROOT, 'core', 'wn5-logic.js'));
function segCycle() {
  const st = (stop_id, seq, side, from, to) => ({ stop_id, seq, side, location_id: stop_id, location: 'LOC ' + stop_id, planned_from: from, planned_to: to,
    stop_day: from.slice(0, 10), executed: false, has_vehicle: true, has_late: false, dim: false, side_dim: false, cycle_dim: false, local_loading: null, legs: [] });
  return { rt_id: 7, code: 'RT-T7', trip_type: 'OWNED', truck_id: 1, truck: 'TST-1', trailer_id: null, trailer: null, driver_id: 1, driver: 'Driver Test 01',
    partner_id: null, partner: null, partner_rate: null, start_at: '2026-10-12T06:00:00+03:00', end_at: '2026-10-15T22:00:00+03:00',
    date_start: '2026-10-12', date_end: '2026-10-15', ended: false,
    stops: [st(1, 1, 'KATHODOS', '2026-10-12T06:00:00+03:00', '2026-10-12T08:00:00+03:00'),
            st(2, 2, 'KATHODOS', '2026-10-13T18:00:00+03:00', '2026-10-13T20:00:00+03:00'),
            st(3, 3, 'ANODOS', '2026-10-15T10:00:00+03:00', '2026-10-15T12:00:00+03:00')],
    segments: [
      { segment_id: 70, label: 'initial', from_at: '2026-10-12T06:00:00+03:00', to_at: '2026-10-13T14:30:00+03:00', trip_type: 'OWNED', truck_id: 1, truck: 'TST-1', trailer_id: null, trailer: null,
        driver_id: 1, driver: 'Driver Test 01', partner_id: null, partner: null, partner_rate: null, place_note: null, reason: null, reason_note: null, has_vehicle: true, stop_ids: [1] },
      // stop 3 lies inside this segment's TIME window but in no stop_ids: it must get no segment
      { segment_id: 71, label: 'final', from_at: '2026-10-13T14:30:00+03:00', to_at: '2026-10-15T22:00:00+03:00', trip_type: 'OWNED', truck_id: 2, truck: 'TST-2', trailer_id: null, trailer: null,
        driver_id: 2, driver: 'Driver Test 02', partner_id: null, partner: null, partner_rate: null, place_note: 'Λαμία', reason: 'vehicle_breakdown', reason_note: null, has_vehicle: true, stop_ids: [2] }] };
}
test('F4α-T24: a stop is coloured only from segments[].stop_ids (a stop in no stop_ids gets no segment)', () => {
  const m = WN5L_T24.stopSegments(segCycle());
  assert.deepStrictEqual(m.get(1), { segmentId: 70, label: 'initial' });
  assert.deepStrictEqual(m.get(2), { segmentId: 71, label: 'final' });
  assert.strictEqual(m.get(3), undefined);
  const one = segCycle(); one.segments = [Object.assign({}, one.segments[0], { label: null, stop_ids: [1, 2, 3] })];
  assert.strictEqual(WN5L_T24.stopSegments(one).size, 0, 'one segment = exactly today: no label (R-59)');
});
test('F4α-T24: the handover sits between the last stop of the segment before and the first stop after', () => {
  assert.deepStrictEqual(WN5L_T24.handoversOf(segCycle()), [{ at: '2026-10-13T14:30:00+03:00', place_note: 'Λαμία', reason: 'vehicle_breakdown', segmentId: 71, label: 'final', beforeStopId: 1, afterStopId: 2,
    // owner 8/11: who takes over and the note (the «ΤΟΠΙΚΑ» panel names «Παράδοση με τοπικό» by them)
    note: null, driver: 'Driver Test 02', truck: 'TST-2', partner: null, tripType: 'OWNED' }]);
  const no = segCycle(); delete no.segments;
  assert.deepStrictEqual(WN5L_T24.handoversOf(no), []);
});
test('F4α-T24: the board model carries segLabel per point and the handovers per row', () => {
  const mdl = WN5L_T24.model({ week: '2026-10-10', cycles: [segCycle()], waiting: [], hub: [], notices: [] }, { today: '2026-10-13' });
  const row = mdl.days.flatMap((d) => d.rows).find((r) => r.rtId === 7);
  const pts = [row.kath, row.anod].filter(Boolean).flatMap((s) => s.from.concat(s.to));
  const lab = Object.fromEntries(pts.map((p) => [p.stopId, p.segLabel]));
  assert.deepStrictEqual([lab[1], lab[2], lab[3]], ['initial', 'final', null]);
  assert.strictEqual(row.handovers.length, 1);
  assert.strictEqual(row.tiles.length, 2);
});

// Live fixes 28/10 (W45, the first day of the v5 board): waiting / hub places by id → name through opts.place, ΑΝΟΔΟΣ
// ΠΡΟΣ = «Βέροια», temperatures only where known, the queue's piece count.
test('live 28/10: waiting rows name their places from opts.place; an unknown id is «—» and ONE error line; no catalogue = «—», no line', () => {
  const b = { week: '2026-10-10', cycles: [], notices: [],
    waiting: [{ piece_id: 20, kind: 'vs_export', order_id: 616, client: 'ΠΕΛΑΤΗΣ Α', pallets: 24, temperature_c: 7, nat_from_location_id: 6, nat_to_location_id: 1, nat_ready_day: '2026-10-10', load_from: null, load_to: null },
      { piece_id: 21, kind: 'vs_export', order_id: 616, client: 'ΠΕΛΑΤΗΣ Α', pallets: 8, temperature_c: 7, nat_from_location_id: 9, nat_to_location_id: 1, nat_ready_day: '2026-10-10', load_from: null, load_to: null }],
    hub: [{ piece_id: 16, kind: 'vs_import', order_id: 604, client: 'ΠΕΛΑΤΗΣ Β', pallets: 11, temperature_c: null, nat_to_location_id: 3, nat_ready_day: '2026-10-12', is_stock: false, inbound_rt_id: null, deliver_from: null, deliver_to: null }] };
  const names = { 3: 'Aspropyrgos', 6: 'Thessaloniki' };
  const m = L.model(b, { today: TODAY, hubId: 1, place: (id) => (names[id] ? { name: names[id] } : null) });
  const rows = m.days.flatMap((d) => d.rows);
  const ex = rows.find((r) => r.pieceIds.includes(20)), im = rows.find((r) => r.pieceIds.includes(16));
  assert.strictEqual(ex.kath, null);
  assert.deepStrictEqual(ex.anod.from.map((p) => p.name), ['Thessaloniki', '—']);
  assert.deepStrictEqual(ex.anod.to.map((p) => p.name), ['Βέροια'], 'ΠΡΟΣ of a vs_export = the hub');
  assert.deepStrictEqual(ex.anod.from[0].temps, [7]);
  assert.deepStrictEqual(im.kath.to.map((p) => p.name), ['Aspropyrgos']);
  assert.deepStrictEqual(im.kath.to[0].temps, [], 'a missing temperature is no temperature, never 0');
  assert.deepStrictEqual(m.errors, ['τόπος #9 δεν υπάρχει στον κατάλογο τόπων — δείχνεται «—»']);
  assert.deepStrictEqual(m.queue.map((q) => [q.orderId, q.pieces]).sort(), [[604, 1], [616, 2]]);
  const bare = L.model(b, { today: TODAY, hubId: 1 });
  assert.deepStrictEqual(bare.days.flatMap((d) => d.rows).find((r) => r.pieceIds.includes(16)).kath.to.map((p) => p.name), ['—']);
  assert.deepStrictEqual(bare.errors, [], 'no catalogue: the screen says it in its own strip, not as a shape line per id');
});

test('075: waitSide — the hub ends first, then the order\'s own direction, else ΚΑΘΟΔΟΣ (one rule for the board and Δ1)', () => {
  assert.strictEqual(L.waitSide({ kind: 'national', nat_from_location_id: 5, nat_to_location_id: 6, direction: 'ANODOS' }, 1), 'ANODOS');
  assert.strictEqual(L.waitSide({ kind: 'national', nat_from_location_id: 5, nat_to_location_id: 6, direction: 'KATHODOS' }, 1), 'KATHODOS');
  assert.strictEqual(L.waitSide({ kind: 'national', nat_from_location_id: 5, nat_to_location_id: 6 }, 1), 'KATHODOS', 'no key (before 075) = as before');
  assert.strictEqual(L.waitSide({ kind: 'national', nat_from_location_id: 5, nat_to_location_id: 6, direction: null }, 1), 'KATHODOS');
  assert.strictEqual(L.waitSide({ kind: 'national', nat_from_location_id: 5, nat_to_location_id: 1, direction: 'KATHODOS' }, 1), 'ANODOS', 'towards the hub wins over a direction');
  assert.strictEqual(L.waitSide({ kind: 'national', nat_from_location_id: 1, nat_to_location_id: 6, direction: 'ANODOS' }, 1), 'KATHODOS', 'from the hub wins over a direction');
  assert.strictEqual(L.waitSide({ kind: 'vs_export', nat_to_location_id: 1 }, 1), 'ANODOS');
  assert.strictEqual(L.waitSide({ kind: 'vs_import', at_hub: true, nat_to_location_id: 3 }, 1), 'KATHODOS');
});

// F64 (owner 31/10): one reader rule for the board and the driver sheet — the base stores «the same hour» as one
// minute, and an arrival «ως 23:59» as 23:58–23:59; neither is printed as a window nobody agreed.
test('F64: winText — one minute is «στις HH:MM», the day\'s last minute «ως 23:59», the whole day and a window as before', () => {
  const W = require(path.join(ROOT, 'core/wn5-logic.js'));
  assert.strictEqual(W.winText('08:00', '08:01', false), 'στις 08:00');
  assert.strictEqual(W.winText('08:00', '08:00', false), '08:00–08:00');   // a 24 h window stored before F64: as it is
  assert.strictEqual(W.winText('23:58', '23:59', false), 'ως 23:59');
  assert.strictEqual(W.winText('00:00', '23:59', true), 'όλη η ημέρα');
  assert.strictEqual(W.winText('06:00', '08:00', false), '06:00–08:00');
  assert.strictEqual(W.winText('22:00', '02:00', false), '22:00–02:00');   // a night window is never an instant
  assert.strictEqual(W.winText(null, '08:00', false), null);
});

test('boardNumbers (owner 2/11, 8/11): the board order of its cycle rows, 1…N; waiting and carried rows have none', () => {
  const m = M();
  const nums = L.boardNumbers(m);
  const cycles = m.days.flatMap((d) => d.rows).filter((r) => r.kind === 'cycle' && !r.carried);
  assert.deepStrictEqual([...nums.values()], cycles.map((_, i) => i + 1), 'continuous from 1 in board order');
  assert.deepStrictEqual([...nums.keys()], cycles.map((r) => r.rtId));
  for (const r of m.days.flatMap((d) => d.rows)) if (r.kind !== 'cycle') assert.ok(!nums.has(r.rtId), 'a waiting row has no number');
  // a cycle carried from the week before is numbered there, not here (3d)
  const first = cycles[0];
  first.carried = true;
  const n2 = L.boardNumbers(m);
  assert.ok(!n2.has(first.rtId));
  assert.strictEqual(n2.get(cycles[1].rtId), 1);
  assert.strictEqual(L.boardNumbers(null).size, 0);
});

// Owner 8/11: «επίσης όπως το διεθνών, θέλω να εμφανίζεται η ημέρα παράδοσης των ΑΝΟΔΩΝ» — the ΑΝΟΔΟΣ side names its
// delivery day (its first delivery, else its arrival at Veroia), as the ΚΑΘΟΔΟΣ «→».
test('owner 8/11: ΑΝΟΔΟΣ toDay = its first delivery, else the Veroia arrival; a waiting ΑΝΟΔΟΣ its delivery / due day', () => {
  const m = M();
  const r102 = rowOf(m, 'rt:102'), r101 = rowOf(m, 'rt:101');
  assert.strictEqual(r102.anod.toDay, '2026-10-14');
  assert.strictEqual(r101.anod.to.length, 0);
  assert.strictEqual(r101.anod.toDay, L.athensDay(r101.end.by), 'no delivery: the cycle end at Veroia');
  // a waiting vs_export (ΑΝΟΔΟΣ to Veroia) with no window: the base's due day, never null when the board knows it
  const b = fix();
  const hub = L.hubFromBoard(b);
  b.waiting.push(Object.assign({}, b.waiting[0], { piece_id: 4199, shipment_id: 4299, kind: 'vs_export', order_id: 2199, nat_order_id: null,
    reference: 'VS-T199', nat_to_location_id: hub, load_from: '2026-10-13T06:00:00+03:00', load_to: '2026-10-13T08:00:00+03:00',
    deliver_from: null, deliver_to: null, nat_ready_day: '2026-10-13', nat_due_day: '2026-10-15' }));
  const r = rowOf(M(b), 'wait:4199');
  assert.deepStrictEqual([r.kath, r.anod.day, r.anod.toDay, r.dayKey], [null, '2026-10-13', '2026-10-15', '2026-10-13'],
    'a waiting ΑΝΟΔΟΣ: its loading day for the row, its due day as the delivery');
});

// Owner 8/11: «τα φορτία άλλης εβδομάδας που όμως έχουν συνέχεια στην άλλη, θέλω να εμφανίζονται και στην άλλη ολόκληρα
// όμως με ένα διακριτικό» + «15 · W45»: a cycle of another week is a whole row here (away), numbered in its own week.
test('owner 8/11: a cycle of another week is a whole away row, first day (earlier) or last day (later); numbered there', () => {
  const m = M();
  const r108 = rowOf(m, 'rt:108');
  assert.deepStrictEqual([r108.carried, r108.away, dayOf(m, 'rt:108')], [true, { week: '2026-10-17', dir: 'to' }, '2026-10-16']);
  assert.ok(!L.boardNumbers(m).has(108), 'not numbered in this week');
  assert.deepStrictEqual(L.awayWeeks(m), ['2026-10-17']);
  // the next week's board: RT-108 is its own row there, numbered 1 (its first row)
  const b2 = fix(); b2.week = '2026-10-17';
  const m2 = L.model(b2, { today: TODAY });
  assert.strictEqual(rowOf(m2, 'rt:108').away, null);
  assert.ok(m2.days[0].rows.some((r) => r.key === 'rt:108'), 'Sat 17/10: its delivery day');
  const n = L.boardNumbers(m2).get(108);
  assert.ok(Number.isInteger(n));
  assert.deepStrictEqual([...L.awayNumbers(m, new Map([['2026-10-17', m2]]))], [[108, { n, week: '2026-10-17' }]]);
  assert.deepStrictEqual([...L.awayNumbers(m, new Map())], [], 'a week not read: no number (the screen says why)');
  // in that week the rows of 10/10–16/10 are earlier-week rows, drawn whole at the top of its Saturday
  const sat = m2.days[0].rows;
  const fromRows = sat.filter((r) => r.away && r.away.dir === 'from').map((r) => r.key);
  assert.ok(fromRows.length > 0 && fromRows.every((k, i) => sat[i].key === k), 'the earlier weeks\' rows stand first: ' + sat.map((r) => r.key));
  assert.ok(fromRows.every((k) => rowOf(m2, k).away.week === '2026-10-10'));
});

test('weekOf: the TMS week (Saturday) of a day', () => {
  assert.deepStrictEqual(['2026-10-31', '2026-11-01', '2026-11-06', '2026-11-07', '2026-10-30', 'x'].map(L.weekOf),
    ['2026-10-31', '2026-10-31', '2026-10-31', '2026-11-07', '2026-10-24', null]);
});

// Code review high 8/11: a waiting ΚΑΘΟΔΟΣ loaded this week and delivered next week stays on this week (its last day),
// as on its delivery day next week; a load of next week only is not here. loadDayOf = the day the screens of «which
// trucks work that day» read (not the board's delivery-day dayKey).
test('code review 8/11: a waiting load delivered after the week stands on the last day of the week it loads in', () => {
  const b = fix();
  const w0 = b.waiting.find((w) => w.kind === 'national') || b.waiting[0];
  b.waiting.push(Object.assign({}, w0, { piece_id: 4198, shipment_id: 4298, nat_order_id: 3298, order_id: null, reference: 'N-T098',
    load_from: '2026-10-16T06:00:00+03:00', load_to: '2026-10-16T08:00:00+03:00', deliver_from: '2026-10-19T06:00:00+03:00', deliver_to: '2026-10-19T08:00:00+03:00',
    nat_ready_day: '2026-10-16', nat_due_day: '2026-10-19', direction: 'KATHODOS' }));
  b.waiting.push(Object.assign({}, w0, { piece_id: 4197, shipment_id: 4297, nat_order_id: 3297, order_id: null, reference: 'N-T097',
    load_from: '2026-10-19T06:00:00+03:00', load_to: '2026-10-19T08:00:00+03:00', deliver_from: '2026-10-20T06:00:00+03:00', deliver_to: '2026-10-20T08:00:00+03:00',
    nat_ready_day: '2026-10-16', nat_due_day: '2026-10-20', direction: 'KATHODOS' }));
  const m = M(b);
  const r = rowOf(m, 'wait:4198');
  assert.ok(r && r.kath, 'the Friday loading for Monday is on this week');
  assert.deepStrictEqual([r.dayKey, L.loadDayOf(r), dayOf(m, 'wait:4198')], ['2026-10-19', '2026-10-16', '2026-10-16']);
  assert.strictEqual(rowOf(m, 'wait:4197'), undefined, 'a load that loads next week is not here');
  // re-review: one that loaded BEFORE the week and is delivered after it is on the current week's Saturday only (1a),
  // never on the Friday of every week in between
  const b2 = fix();
  b2.waiting.push(Object.assign({}, w0, { piece_id: 4196, shipment_id: 4296, nat_order_id: 3296, order_id: null, reference: 'N-T096',
    load_from: '2026-10-05T06:00:00+03:00', load_to: '2026-10-05T08:00:00+03:00', deliver_from: '2026-10-26T06:00:00+03:00', deliver_to: '2026-10-26T08:00:00+03:00',
    nat_ready_day: '2026-10-05', nat_due_day: '2026-10-26', direction: 'KATHODOS' }));
  assert.strictEqual(dayOf(M(b2), 'wait:4196'), '2026-10-10', 'current week: carried to its Saturday');
  assert.strictEqual(dayOf(L.model(b2, { today: '2026-10-25' }), 'wait:4196'), undefined, 'another week: not here');
  assert.strictEqual(L.loadDayOf(rowOf(m, 'rt:105')), '2026-10-14', 'a cycle: its ΚΑΘΟΔΟΣ (Veroia) day');
  assert.strictEqual(L.loadDayOf(rowOf(m, 'rt:106')), rowOf(m, 'rt:106').anod.day, 'without ΚΑΘΟΔΟΣ: its ΑΝΟΔΟΣ day');
});

// Owner 8/11 (rota = a real load, a normal leg; Figma 2607:7796): a load picked up AFTER another delivery of the same
// side (base's seq) leaves the side's cells and pallets and is row.rota[]; a delivery and a pickup at ONE stop counts
// (the truck delivers and reloads there); Veroia is never a rota; nothing changes for a cycle without one.
test('owner 8/11: rota legs by the base\'s stop order — out of the side, its own line and pallets', () => {
  const b = fix();
  const c = b.cycles.find((x) => x.rt_id === 101);
  const base = M(fix()).days.flatMap((d) => d.rows).find((r) => r.rtId === 101);
  assert.deepStrictEqual(base.rota, [], 'no rota on the plain fixture');
  const mk = (id, loc, legs) => Object.assign(JSON.parse(JSON.stringify(c.stops[1])), { stop_id: id, location_id: loc, location: 'P' + loc, legs });
  const leg = (act, legId, pieceId, pallets) => Object.assign(JSON.parse(JSON.stringify(c.stops[1].legs[0])), { act, leg_id: legId, piece_id: pieceId, pallets, client: 'ROTA C', nat_order_id: 9001 });
  // pickup at the 2nd delivery's own stop (1003, deliver + reload), delivered at a new stop before the ΑΝΟΔΟΣ
  c.stops.find((s) => s.stop_id === 1003).legs.push(leg('load', 5901, 4901, 7));
  c.stops.splice(4, 0, mk(1099, 5, [leg('unload', 5901, 4901, 7)]));
  c.stops.forEach((s, i) => { s.seq = i + 1; });
  const r = M(b).days.flatMap((d) => d.rows).find((x) => x.rtId === 101);
  assert.strictEqual(r.rota.length, 1);
  assert.strictEqual(r.rota[0].legId, 5901);
  assert.strictEqual(r.rota[0].side, 'KATHODOS');
  assert.strictEqual(r.rota[0].pallets, 7);
  assert.strictEqual(r.rota[0].natOrderId, 9001);
  assert.strictEqual(r.kath.pallets, base.kath.pallets, 'the side keeps its own pallets');
  assert.deepStrictEqual(r.kath.to.map((p) => p.stopId), base.kath.to.map((p) => p.stopId), 'the side\'s deliveries are unchanged');
  // a pickup BEFORE every delivery (a milk run's first load) is not a rota
  const b2 = fix();
  const c2 = b2.cycles.find((x) => x.rt_id === 101);
  c2.stops.find((s) => s.stop_id === 1002).legs.unshift(leg('load', 5902, 4902, 3));
  c2.stops.find((s) => s.stop_id === 1004).legs.push(leg('unload', 5902, 4902, 3));
  const r2 = M(b2).days.flatMap((d) => d.rows).find((x) => x.rtId === 101);
  assert.strictEqual(r2.rota.length, 1, 'loaded at the 1st delivery stop = after a delivery there: a rota');
});

test('owner 8/11: «ΤΟΠΙΚΑ» — a local loading and a «Παράδοση με τοπικό» change by day and driver', () => {
  const m = { days: [{ rows: [
    { kind: 'cycle', rtId: 7, tiles: [{ line1: 'TST-1 · TRL-1' }], local: [{ local_move_id: 70, driver: 'Loc A', move_date: '2026-10-12', time_from: '09:00', time_to: null,
      side: 'ANODOS', pickup: { who: 'C1', place: 'P1', pallets: 4, palUnknown: 0 }, forStops: [], dim: false }],
    handovers: [{ at: '2026-10-13T15:00:00+03:00', place_note: 'Λαμία', note: 'Παράδοση με τοπικό', driver: 'Loc B', truck: 'TST-9', tripType: 'OWNED', segmentId: 5 },
      { at: '2026-10-13T16:00:00+03:00', place_note: 'X', note: 'βλάβη', driver: 'Other', truck: 'TST-8', tripType: 'OWNED', segmentId: 6 }] }] }] };
  const p = L.localPanel(m);
  assert.deepStrictEqual(p.map((x) => x.day), ['2026-10-12', '2026-10-13']);
  assert.strictEqual(p[0].drivers[0].moves[0].kind, 'load');
  assert.strictEqual(p[0].drivers[0].moves[0].side, 'ANODOS');
  assert.strictEqual(p[1].drivers.length, 1, 'only the change made as «Παράδοση με τοπικό», never a breakdown change');
  assert.strictEqual(p[1].drivers[0].driver, 'Loc B');
  assert.strictEqual(p[1].drivers[0].vehicle, 'TST-9');
  assert.match(p[1].drivers[0].moves[0].why, /TST-1 · TRL-1 ελεύθερο από 15:00/);
});

test('owner 8/11: a rota on the ΑΝΟΔΟΣ — delivered north, then another pickup before Veroia', () => {
  const b = fix();
  const c = b.cycles.find((x) => x.rt_id === 101);
  const leg = (act, legId, pieceId, pallets) => Object.assign(JSON.parse(JSON.stringify(c.stops[1].legs[0])), { act, leg_id: legId, piece_id: pieceId, pallets, client: 'ROTA A', nat_order_id: 9101 });
  const st = (id, loc, legs) => Object.assign(JSON.parse(JSON.stringify(c.stops[4])), { stop_id: id, location_id: loc, location: 'Q' + loc, legs });
  // ΑΝΟΔΟΣ: 1005 load 4011, 1006 load 4012 … then a delivery of 4011 at loc 6 (not Veroia), a new pickup at 6, its drop at 5
  const end = c.stops.find((s) => s.stop_id === 1007);
  const drop4011 = Object.assign(JSON.parse(JSON.stringify(end.legs.find((l) => l.leg_id === 5004))), {});
  end.legs = end.legs.filter((l) => l.leg_id !== 5004);
  c.stops.splice(6, 0, st(1101, 6, [drop4011, leg('load', 5911, 4911, 5)]), st(1102, 5, [leg('unload', 5911, 4911, 5)]));
  c.stops.forEach((s, i) => { s.seq = i + 1; });
  const r = M(b).days.flatMap((d) => d.rows).find((x) => x.rtId === 101);
  assert.deepStrictEqual(r.rota.map((x) => [x.legId, x.side, x.pallets]), [[5911, 'ANODOS', 5]]);
});

test('migration 112 (owner 8/11): «ΤΟΠΙΚΑ» names the local driver\'s truck of a loading when the board carries it', () => {
  const b = fix();
  const c = b.cycles.find((x) => x.rt_id === 101);
  const st = c.stops.find((s) => s.stop_id === 1005);
  st.local_loading = { local_move_id: 801, driver_id: 9, driver: 'Loc C', move_date: st.stop_day || '2026-10-13', time_from: null, time_to: null, truck_id: 19, truck: 'TST-LOC' };
  const m = M(b);
  const g = L.localPanel(m).flatMap((d) => d.drivers).find((x) => x.driver === 'Loc C');
  assert.ok(g, 'the loading is in the panel');
  assert.strictEqual(g.vehicle, 'TST-LOC');
  // before 112 the key is absent: no plate, never a guess
  delete st.local_loading.truck;
  const g2 = L.localPanel(M(b)).flatMap((d) => d.drivers).find((x) => x.driver === 'Loc C');
  assert.strictEqual(g2.vehicle, null);
});

test('«ΤΟΠΙΚΑ»: a local driver with two trucks on one day shows both plates, in time order', () => {
  const m = { days: [{ rows: [
    { kind: 'cycle', rtId: 7, tiles: [{ line1: 'TST-1' }], handovers: [], local: [
      { local_move_id: 1, driver: 'Loc D', move_date: '2026-10-12', time_from: '06:00', side: 'KATHODOS', truck: 'TST-A', pickup: null, forStops: [] },
      { local_move_id: 2, driver: 'Loc D', move_date: '2026-10-12', time_from: '14:00', side: 'ANODOS', truck: 'TST-B', pickup: null, forStops: [] }] }] }] };
  const g = L.localPanel(m)[0].drivers[0];
  assert.strictEqual(g.vehicle, 'TST-A / TST-B');
  assert.strictEqual(g.moves.length, 2);
});

// ── owner 8/12: what was sent to the load board leaves the Weekly ─────────────────────────────────────────────
// plan_board says board_sent on waiting[] (124) and on hub[] (128). ONE rule in model(): a piece with board_sent === true
// is no «ΠΡΟΣ ΑΝΑΘΕΣΗ» row, no ΕΠΟΜΕΝΑ card, no old request; m.onBoard counts the rows this week would have drawn.
// The fixture stays the 072 shape (the drift test above); these cases add the key, as the base does after 124 / 128.
const sent = (b, ids, v = true) => { for (const w of b.waiting.concat(b.hub)) if (ids.includes(w.piece_id)) w.board_sent = v; return b; };
const waitRows = (m) => m.days.flatMap((d) => d.rows).filter((r) => r.kind === 'unassigned');

test('owner 8/12: a piece sent to the board (waiting[] or hub[]) is not a row, not in ΕΠΟΜΕΝΑ; onBoard counts it', () => {
  const base = M(withE26());
  assert.strictEqual(base.onBoard, 0);
  // the VS import at Veroia (hub[], order 2101: pieces 4101 + 4102) and the national order waiting off Veroia (4105)
  const m = M(sent(withE26(), [4101, 4102, 4105]));
  assert.deepStrictEqual(waitRows(m).map((r) => r.key), waitRows(base).map((r) => r.key).filter((k) => k !== 'wait:4101' && k !== 'wait:4105'));
  assert.deepStrictEqual(m.queue.map((q) => q.pieceId), base.queue.map((q) => q.pieceId).filter((id) => id !== 4101));
  assert.strictEqual(m.onBoard, 2, 'two loads: the VS order and the national order');
  assert.deepStrictEqual(m.errors, []);
});

test('owner 8/12: an absent key (hub[] before 128) or false is «not sent» - shown as before, never hidden', () => {
  const base = M(withE26());
  const f = M(sent(withE26(), [4101, 4102, 4103, 4104, 4105, 4301, 4302], false));
  assert.deepStrictEqual(waitRows(f).map((r) => r.key), waitRows(base).map((r) => r.key));
  assert.strictEqual(f.onBoard, 0);
  // only a literal true hides: a string, 1 or null from a broken answer is not a «sent»
  const odd = withE26();
  odd.hub[0].board_sent = 'true'; odd.hub[1].board_sent = 1; odd.waiting[0].board_sent = null;
  assert.deepStrictEqual(waitRows(M(odd)).map((r) => r.key), waitRows(base).map((r) => r.key));
  // the same one predicate the screen's «+» lists and the row's assignment use (wn5_actions.js _onBoard)
  assert.deepStrictEqual([true, false, 'true', 1, null, undefined].map((v) => L.onBoard({ board_sent: v })), [true, false, false, false, false, false]);
  assert.deepStrictEqual([L.onBoard({}), L.onBoard(null), L.onBoard(undefined)], [false, false, false]);
});

test('owner 8/12: an order sent in part keeps a row for the pieces not sent', () => {
  const m = M(sent(withE26(), [4102]));
  const r = waitRows(m).find((x) => x.pieceIds.includes(4101));
  assert.deepStrictEqual([r.pieceIds, m.onBoard], [[4101], 1]);
  assert.ok(!waitRows(m).some((x) => x.pieceIds.includes(4102)));
});

test('owner 8/12: an old request sent to the board leaves «παλιά αιτήματα» too, and is counted', () => {
  // the national order made a request of the week before (ready 7/10), carried to this current week's first day
  const old = () => { const b = withE26(); Object.assign(b.waiting[0], { nat_ready_day: '2026-10-07', nat_due_day: '2026-10-07',
    load_from: '2026-10-07T08:00:00+03:00', load_to: '2026-10-07T10:00:00+03:00', deliver_from: '2026-10-07T14:00:00+03:00',
    deliver_to: '2026-10-07T16:00:00+03:00' }); return b; };
  const before = M(old());
  assert.ok(waitRows(before).some((r) => r.old && r.pieceIds.includes(4105)), 'an old request before it is sent');
  const m = M(sent(old(), [4105]));
  assert.ok(!waitRows(m).some((r) => r.pieceIds.includes(4105)));
  assert.strictEqual(m.onBoard, 1);
  // in a week that is not today's, the old request is on no day and is not counted either (placeOf, one rule)
  assert.strictEqual(L.model(sent(old(), [4105]), { today: '2026-11-03' }).onBoard, 0);
});

test('128: the hunk adds to hub[] the very board_sent definition waiting[] has had since 124', () => {
  // drafts/ until the owner runs 128, then one up (CLAUDE.md rule 5)
  const f128 = ['worker/migrations/drafts', 'worker/migrations'].map((d) => path.join(ROOT, d, '128_plan_board_hub_sent.sql')).find((f) => fs.existsSync(f));
  const src128 = fs.readFileSync(f128, 'utf8');
  const src124 = fs.readFileSync(path.join(ROOT, 'worker/migrations/124_plan_board_join.sql'), 'utf8');
  const def = (s, alias) => (new RegExp(`'board_sent', \\(select sh\\.board_at is not null from shipments sh\\s+where sh\\.id = ${alias}\\.shipment_id\\)`).exec(s) || [])[0];
  assert.ok(def(src124, 'ps'), '124 waiting[]');
  assert.ok(def(src128, 'hb'), '128 hub[]');
  assert.strictEqual(def(src128, 'hb').replace(/\s+/g, ' ').replace('hb.', 'ps.'), def(src124, 'ps').replace(/\s+/g, ' '));
});

test('owner 8/12: a day\'s cycles in tiers — our truck both sides, our truck one side, partner, no vehicle — then time', () => {
  const m = M();
  assert.deepStrictEqual(['rt:102', 'rt:103', 'rt:104', 'rt:108'].map((k) => rowOf(m, k).tier), [0, 1, 2, 3]);
  const r = (key, tier, at) => ({ dayKey: '2026-10-13', kind: 'cycle', tier, sortAt: at, key });
  const rows = [r('par', 2, '2026-10-13T04:00:00Z'), r('one', 1, '2026-10-13T03:00:00Z'), { dayKey: '2026-10-13', kind: 'unassigned', sortAt: '2026-10-13T01:00:00Z', key: 'w' },
    r('both-late', 0, '2026-10-13T09:00:00Z'), r('both', 0, '2026-10-13T05:00:00Z'), r('bare', 3, '2026-10-13T02:00:00Z')];
  assert.deepStrictEqual(rows.sort(L.rowOrder).map((x) => x.key), ['both', 'both-late', 'one', 'par', 'bare', 'w']);
  // the truck numbers follow the new order (boardNumbers counts the rows as they stand)
  const no = L.boardNumbers(m);
  assert.ok(no.get(102) < no.get(103) && no.get(103) < no.get(104));
});
