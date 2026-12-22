// node --test tests/wn5-board-join.test.js
// The national load board, wave 2c (owner 5/12/2026), on the Weekly Εθνικών:
//   - the «ΠΡΟΣ ΑΝΑΘΕΣΗ» line of a load without a vehicle (weekly-notes §1): two orders at one place read «15 + 18π»,
//     never «33π» alone; every place is named, never «+1»; no «Κενό γύρισμα · ελεύθερο από …» (no truck to be free);
//   - E2: WN5L.joinTarget reads the base's join rule (124 plan_rt_update) from the board, so the form says before the
//     press which trip the load goes into; the base still judges.
// The REAL core/wi4-logic.js, core/wn5-logic.js and modules/weekly_natl_v5.js run in a vm, as wn5-board-html.test.js.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = process.env.TMS_ROOT ? path.resolve(process.env.TMS_ROOT) : path.join(__dirname, '..');
const FIX = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/wn5-week.json'), 'utf8'));
function load() {
  const store = new Map();
  const ctx = { console: { log() {}, warn() {}, error() {} }, location: { search: '', href: 'https://x/app.html' }, history: { state: null, replaceState() {} },
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    document: { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null } };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const f of ['core/load-plan.js', 'core/wi4-logic.js', 'core/wn5-logic.js', 'modules/weekly_natl_v5.js']) vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
  return ctx;
}
const T = (d, hm) => `${d}T${hm}:00+02:00`;
const leg = (id, piece, order, act, pallets) => ({ leg_id: id, piece_id: piece, act, pallets, kind: 'national', order_id: null, nat_order_id: order,
  reference: 'N-T' + order, client_id: 40 + (order % 5), client: 'ΠΕΛΑΤΗΣ ' + 'ΑΒΓΔΕ'[order % 5], temperature_c: 4 });
const stop = (id, seq, side, loc, name, day, from, to, legs, vehicle) => ({ stop_id: id, seq, side, location_id: loc, location: name,
  planned_from: T(day, from), planned_to: T(day, to), stop_day: day, executed: false, has_vehicle: vehicle, has_late: false, dim: false,
  side_dim: false, cycle_dim: false, local_loading: null, legs });
// a load of the board: no vehicle, KATHODOS only - Veroia, then two orders at one place (15 + 18) and a second place
function boardLoad(day = '2026-10-15') {
  return { rt_id: 901, code: 'RT-T901', trip_type: 'OWNED', truck_id: null, truck: null, trailer_id: null, trailer: null, driver_id: null, driver: null,
    partner_id: null, partner: null, start_at: T(day, '06:00'), end_at: T(day, '18:00'), date_start: day, date_end: day, ended: false,
    board: [{ side: 'KATHODOS', local: false }],
    stops: [
      stop(9011, 1, 'KATHODOS', 1, 'ΒΕΡΟΙΑ TEST', day, '06:00', '07:00', [leg(9101, 9201, 3901, 'load', 15), leg(9102, 9202, 3902, 'load', 18), leg(9103, 9203, 3903, 'load', 6)], false),
      stop(9012, 2, 'KATHODOS', 5, 'Larisa Test', day, '11:00', '12:00', [leg(9101, 9201, 3901, 'unload', 15), leg(9102, 9202, 3902, 'unload', 18)], false),
      stop(9013, 3, 'KATHODOS', 7, 'Athens Test', day, '16:00', '18:00', [leg(9103, 9203, 3903, 'unload', 6)], false),
    ] };
}
const board = () => { const b = JSON.parse(JSON.stringify(FIX)); b.cycles.push(boardLoad()); return b; };
const J = (x) => JSON.parse(JSON.stringify(x));   // vm objects are of another realm
const rowOf = (m, key) => m.days.flatMap((d) => d.rows).find((r) => r.key === key);
const chunk = (h, key) => { const i = h.indexOf(`data-key="${key}"`); assert.ok(i > 0, key); const s = h.lastIndexOf('<div class="wn5-row', i); const e = h.indexOf('<div class="wn5-row', i); return h.slice(s, e < 0 ? undefined : e); };

test('the line without a vehicle: bare, «Χωρίς άνοδο» (never «Κενό γύρισμα»), the point of two orders keeps 15 + 18', () => {
  const c = load();
  const m = c.WN5L.model(board(), { today: '2026-10-13' });
  const r = rowOf(m, 'rt:901');
  assert.strictEqual(r.bare, true);
  assert.strictEqual(r.rail, 'red');
  assert.strictEqual(r.anod.gap.text, 'Χωρίς άνοδο');
  assert.deepStrictEqual(J(r.kath.to.map((p) => [p.name, p.pallets, p.parts])), [['Larisa Test', 33, [15, 18]], ['Athens Test', 6, null]]);
  // a cycle WITH a truck keeps its words and its single figures (nothing else on the board moved)
  const t103 = rowOf(m, 'rt:103');
  assert.strictEqual(t103.bare, false);
  assert.match(t103.anod.gap.text, /^Κενό γύρισμα · ελεύθερο από /);
  // bare = no tile with a vehicle; every other cycle of the week keeps bare false
  for (const x of m.days.flatMap((d) => d.rows).filter((y) => y.kind === 'cycle')) {
    assert.strictEqual(x.bare, x.tiles.every((t) => t.type === 'un'), x.key);
    // a truck's row keeps one figure per point (its cells are drawn for one line): no «15 + 18π» there
    if (!x.bare) for (const p of [...(x.kath ? x.kath.from.concat(x.kath.to) : []), ...x.anod.from, ...x.anod.to]) assert.strictEqual(p.parts, null, x.key);
  }
});

test('«15 + 18π» counts ORDERS: two pieces of one international (a VS split) are one number, two internationals two', () => {
  const c = load();
  const vs = (id, piece, order, act, pallets) => Object.assign(leg(id, piece, 0, act, pallets), { kind: 'vs_import', order_id: order, nat_order_id: null });
  const b = board();
  const k = b.cycles.find((x) => x.rt_id === 901);
  k.stops[0].legs = [vs(9101, 9201, 2201, 'load', 15), vs(9102, 9202, 2201, 'load', 18), vs(9103, 9203, 2202, 'load', 6)];
  k.stops[1].legs = [vs(9101, 9201, 2201, 'unload', 15), vs(9102, 9202, 2201, 'unload', 18)];
  k.stops[2].legs = [vs(9103, 9203, 2202, 'unload', 6)];
  let r = rowOf(c.WN5L.model(b, { today: '2026-10-13' }), 'rt:901');
  assert.deepStrictEqual(J(r.kath.to.map((p) => [p.pallets, p.parts])), [[33, null], [6, null]]);
  k.stops[1].legs[1] = vs(9102, 9202, 2203, 'unload', 18);
  r = rowOf(c.WN5L.model(b, { today: '2026-10-13' }), 'rt:901');
  assert.deepStrictEqual(J(r.kath.to.map((p) => [p.pallets, p.parts])), [[33, [15, 18]], [6, null]]);
});

test('the line drawn: «15 + 18π», both places named (no «+1»), «Χωρίς άνοδο» and no «ελεύθερο από»', () => {
  const c = load();
  const h = c.WN5._html(c.WN5L.model(board(), { today: '2026-10-13' }));
  const row = chunk(h, 'rt:901');
  assert.ok(row.includes('15 + 18π'), row);
  assert.ok(!/>33π</.test(row) && !/· 33π</.test(row), 'the sum alone is back');
  assert.ok(row.includes('Larisa Test') && row.includes('Athens Test'), 'both places named');
  assert.ok(!/class="wi4-more/.test(row), '«+N» on a line without a vehicle');
  assert.ok(row.includes('Χωρίς άνοδο') && !row.includes('ελεύθερο από') && !row.includes('Κενό γύρισμα'), row);
  // a cycle with a truck still folds (owner 1/11, ΑΝΟΔΟΣ one point whole, the rest «+N») - untouched
  assert.ok(chunk(h, 'rt:103').includes('Κενό γύρισμα'));
  // the line without a vehicle wraps its points (assets/style.css .wn5-bare), never cuts «15 + 18π» to «15 …»
  assert.ok(/class="wn5-row[^"]* wn5-bare"/.test(row) && !/wn5-bare/.test(chunk(h, 'rt:103')));
});

test('E2 joinTarget: the one own trip of that truck with the other side on the same day; none, two, or not a board load', () => {
  const c = load();
  const L = c.WN5L;
  const k = boardLoad('2026-10-15');
  // the load is an ANODOS of Thu 15/10; trip 950 of truck 13 has its KATHODOS ending that day and no ANODOS
  const a = JSON.parse(JSON.stringify(k));
  a.rt_id = 902; a.board = [{ side: 'ANODOS', local: false }];
  a.stops = [stop(9021, 1, 'ANODOS', 5, 'Larisa Test', '2026-10-15', '14:00', '15:00', [leg(9104, 9204, 3904, 'load', 10)], false),
    stop(9022, 2, 'ANODOS', 1, 'ΒΕΡΟΙΑ TEST', '2026-10-15', '20:00', '22:00', [leg(9104, 9204, 3904, 'unload', 10)], false)];
  const trip = (id, truck, driver, kDay, extra) => Object.assign({ rt_id: id, code: 'RT-T' + id, trip_type: 'OWNED', truck_id: truck, truck: 'TST-' + truck, trailer_id: null,
    driver_id: driver, driver: 'Driver Test ' + driver, partner_id: null,
    stops: [stop(id * 10 + 1, 1, 'KATHODOS', 1, 'ΒΕΡΟΙΑ TEST', kDay, '05:00', '06:00', [], true), stop(id * 10 + 2, 2, 'KATHODOS', 7, 'Athens Test', kDay, '10:00', '12:00', [], true)] }, extra || {});
  const t950 = trip(950, 13, 33, '2026-10-15');
  const v = { truck: 13, driver: null, trailer: null };
  const one = L.joinTarget([a, t950, trip(951, 14, 34, '2026-10-15')], 902, v);
  assert.deepStrictEqual(J([one.one.rt_id, one.side, one.day]), [950, 'ANODOS', '2026-10-15']);
  assert.strictEqual(L.joinTarget([a, t950], 902, { truck: 13, driver: 99, trailer: null }), null, 'another driver named: not that crew');
  assert.strictEqual(L.joinTarget([a, trip(952, 13, 33, '2026-10-14')], 902, v), null, 'another day');
  assert.strictEqual(L.joinTarget([a, trip(953, 13, 33, '2026-10-15', { trip_type: 'PARTNER' })], 902, v), null, 'a partner trip');
  const two = L.joinTarget([a, t950, trip(954, 13, 33, '2026-10-15')], 902, v);
  assert.deepStrictEqual(J(two.many.map((x) => x.rt_id)), [950, 954], 'two: the base joins none and says it');
  const full = trip(955, 13, 33, '2026-10-15');
  full.stops.push(stop(9553, 3, 'ANODOS', 5, 'Larisa Test', '2026-10-15', '13:00', '14:00', [], true));
  assert.strictEqual(L.joinTarget([a, full], 902, v), null, 'the trip already has an ΑΝΟΔΟΣ');
  const notBoard = Object.assign({}, a, { board: [] });
  assert.strictEqual(L.joinTarget([notBoard, t950], 902, v), null, 'a trip the board did not make');
  assert.strictEqual(L.joinTarget([Object.assign({}, a, { truck_id: 13 }), t950], 902, v), null, 'it already has a truck');
  assert.strictEqual(L.joinTarget([a, t950], 902, { truck: null }), null, 'no truck picked');
});
