// node --test tests/wn5-board-local.test.js
// 127 («Τοπικό», owner 6/12/2026: «αν φορτιο ειναι τοπικο, τοτε δεν ειναι στον πινακα μακρινων»), on the Weekly Εθνικών:
//   - a load of the board marked local (plan_board cycles[].board [{side, local: true}]) is no row of the lanes, no
//     «ΠΡΟΣ ΑΝΑΘΕΣΗ» and takes no number; the ΤΟΠΙΚΑ panel holds it, one item per load;
//   - the item says its local driver, or «χωρίς τοπικό οδηγό» and «Ανάθεση»; with a driver «Αλλαγή» + «Ακύρωση»;
//   - «!» (words on hover) when the trip has a truck of its own or a point has no loading;
//   - a board load that is not local stays in the lanes as before.
// The REAL core/wi4-logic.js, core/wn5-logic.js and modules/weekly_natl_v5.js run in a vm, as wn5-board-join.test.js.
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
const DAY = '2026-10-15';
// synthetic names only (the repo is public)
const leg = (id, piece, order, act, pallets) => ({ leg_id: id, piece_id: piece, act, pallets, kind: 'national', order_id: null, nat_order_id: order,
  reference: 'N-T' + order, client_id: 40 + (order % 5), client: 'ΠΕΛΑΤΗΣ ' + 'ΑΒΓΔΕ'[order % 5], temperature_c: 4 });
const stop = (id, seq, side, loc, name, from, to, legs, vehicle, ll) => ({ stop_id: id, seq, side, location_id: loc, location: name,
  planned_from: T(DAY, from), planned_to: T(DAY, to), stop_day: DAY, executed: false, has_vehicle: vehicle, has_late: false, dim: false,
  side_dim: false, cycle_dim: false, local_loading: ll || null, legs });
const LL = (id, driverId, driver, truckId, truck) => ({ local_move_id: id, driver_id: driverId, driver, move_date: DAY, time_from: null, time_to: null, truck_id: truckId, truck });
// an ΑΝΟΔΟΣ load of the board: two supplier points, unloaded at Veroia (location 1 = the hub, given as hubId)
function localLoad(o) {
  o = o || {};
  const v = !!o.truck;
  return { rt_id: 950, code: 'RT-T950', trip_type: 'OWNED', truck_id: v ? 77 : null, truck: v ? 'ΤΕΣ-0001' : null, trailer_id: null, trailer: null,
    driver_id: v ? 66 : null, driver: v ? 'Οδηγός Δοκιμής' : null, partner_id: null, partner: null,
    start_at: T(DAY, '06:00'), end_at: T(DAY, '18:00'), date_start: DAY, date_end: DAY, ended: false,
    board: [{ side: 'ANODOS', local: o.local !== false }],
    stops: [
      stop(9501, 1, 'ANODOS', 5, 'Naousa Test', '07:00', '08:00', [leg(9511, 9521, 3951, 'load', 8)], v, o.ll1),
      stop(9502, 2, 'ANODOS', 6, 'Alexandreia Test', '09:00', '10:00', [leg(9512, 9522, 3952, 'load', 5)], v, o.ll2),
      stop(9503, 3, 'ANODOS', 1, 'ΒΕΡΟΙΑ TEST', '11:00', '12:00', [leg(9511, 9521, 3951, 'unload', 8), leg(9512, 9522, 3952, 'unload', 5)], v),
    ] };
}
const board = (o) => { const b = JSON.parse(JSON.stringify(FIX)); b.cycles.push(localLoad(o)); return b; };
const J = (x) => JSON.parse(JSON.stringify(x));   // vm objects are of another realm
const lanes = (m) => m.days.flatMap((d) => d.rows);
const items = (c, m) => J(c.WN5L.localPanel(m)).flatMap((d) => d.drivers.flatMap((g) => g.moves.map((mv) => Object.assign({ day: d.day, group: g.driver }, mv))));
const OPTS = { today: '2026-10-13', hubId: 1 };

test('a local load leaves the lanes: no row, no «ΠΡΟΣ ΑΝΑΘΕΣΗ», no number; it is in m.boardLocals on its day', () => {
  const c = load();
  const m = c.WN5L.model(board(), OPTS);
  assert.ok(!lanes(m).some((r) => r.rtId === 950), 'never a lane row (owner 6/12)');
  assert.ok(!c.WN5L.boardNumbers(m).has(950), 'no truck number');
  assert.deepStrictEqual(J(m.boardLocals.map((x) => [x.day, x.row.rtId, x.row.boardLocal.only])), [[DAY, 950, true]]);
  const h = c.WN5._html(m);
  assert.ok(!h.includes('data-key="rt:950"'), 'no row in the HTML of the lanes');
});

test('ΤΟΠΙΚΑ: one item per load; without a driver «χωρίς τοπικό οδηγό» and «Ανάθεση», no «!»', () => {
  const c = load();
  const m = c.WN5L.model(board(), OPTS);
  const it = items(c, m).filter((x) => x.kind === 'board');
  assert.strictEqual(it.length, 1);
  assert.strictEqual(it[0].day, DAY);
  assert.strictEqual(it[0].driver, 'χωρίς τοπικό οδηγό');
  assert.strictEqual(it[0].assigned, false);
  assert.strictEqual(it[0].warn, null);
  assert.strictEqual(it[0].what, 'Naousa Test · 8π, Alexandreia Test · 5π');
  assert.strictEqual(it[0].side, 'ANODOS');
  const h = c.WN5._html(m);
  assert.match(h, /data-act="local-board" data-rt="950" data-side="ANODOS">Ανάθεση</);
  assert.ok(!h.includes('data-act="local-board-cancel" data-rt="950"'), 'nothing to cancel yet');
  assert.match(h, />προς ανάθεση</);
  assert.ok(!/RT-T950/.test(h.slice(h.indexOf('wn5-locals'))), 'no trip code in the panel (owner 8/11)');
});

test('with its local driver on every point: the driver\'s group, «Αλλαγή» + «Ακύρωση»; the loadings are not repeated as «Φόρτωση»', () => {
  const c = load();
  const ll1 = LL(801, 31, 'Τοπικός Δοκιμής', 41, 'ΤΟΠ-0001'), ll2 = LL(802, 31, 'Τοπικός Δοκιμής', 41, 'ΤΟΠ-0001');
  const m = c.WN5L.model(board({ ll1, ll2 }), OPTS);
  const all = items(c, m).filter((x) => x.rtId === 950);
  assert.deepStrictEqual(all.map((x) => x.kind), ['board'], 'one item, never one per loading');
  assert.strictEqual(all[0].driver, 'Τοπικός Δοκιμής');
  assert.strictEqual(all[0].vehicle, 'ΤΟΠ-0001');
  assert.strictEqual(all[0].driverId, 31);
  assert.strictEqual(all[0].truckId, 41);
  assert.strictEqual(all[0].warn, null);
  const h = c.WN5._html(m);
  assert.match(h, /data-act="local-board" data-rt="950" data-side="ANODOS">Αλλαγή</);
  assert.match(h, /data-act="local-board-cancel" data-rt="950" data-side="ANODOS">Ακύρωση</);
  assert.match(h, /ΤΟΠ-0001 · τοπικός/);
});

test('«!» with its words on hover: a point without a loading, two drivers, a truck of its own (still out of the lanes)', () => {
  const c = load();
  let m = c.WN5L.model(board({ ll1: LL(801, 31, 'Τοπικός Δοκιμής', 41, 'ΤΟΠ-0001') }), OPTS);
  let it = items(c, m).find((x) => x.kind === 'board');
  assert.strictEqual(it.warn, 'Ένα σημείο χωρίς φόρτωση με τοπικό');
  assert.match(c.WN5._html(m), /class="wn5-loc-bang" role="img" tabindex="0" title="Ένα σημείο χωρίς φόρτωση με τοπικό" aria-label="Ένα σημείο χωρίς φόρτωση με τοπικό">!</);
  m = c.WN5L.model(board({ ll1: LL(801, 31, 'Τοπικός Α', 41, 'ΤΟΠ-0001'), ll2: LL(802, 32, 'Τοπικός Β', 41, 'ΤΟΠ-0001') }), OPTS);
  it = items(c, m).find((x) => x.kind === 'board');
  assert.strictEqual(it.warn, 'Δύο οδηγοί στο ίδιο φορτίο');
  assert.strictEqual(it.driverId, null, 'no one driver to pre-fill');
  m = c.WN5L.model(board({ truck: true }), OPTS);
  assert.ok(!lanes(m).some((r) => r.rtId === 950), 'a local load with a truck stays out of the lanes: the «!» says it');
  it = items(c, m).find((x) => x.kind === 'board');
  assert.match(it.warn, /^Έχει και φορτηγό/);
});

test('a board load that is not local stays in the lanes, «ΠΡΟΣ ΑΝΑΘΕΣΗ», and is no item of ΤΟΠΙΚΑ', () => {
  const c = load();
  const m = c.WN5L.model(board({ local: false }), OPTS);
  const r = lanes(m).find((x) => x.rtId === 950);
  assert.ok(r, 'in the lanes');
  assert.strictEqual(r.boardLocal, null);
  assert.strictEqual(r.bare, true);
  assert.strictEqual(m.boardLocals.length, 0);
  assert.ok(!items(c, m).some((x) => x.rtId === 950));
});

test('a ΚΑΘΟΔΟΣ local load: its loading point is Veroia (where the local driver loads)', () => {
  const c = load();
  const b = JSON.parse(JSON.stringify(FIX));
  const l = localLoad();
  l.board = [{ side: 'KATHODOS', local: true }];
  l.stops = [stop(9601, 1, 'KATHODOS', 1, 'ΒΕΡΟΙΑ TEST', '06:00', '07:00', [leg(9611, 9621, 3961, 'load', 10)], false),
    stop(9602, 2, 'KATHODOS', 5, 'Naousa Test', '09:00', '10:00', [leg(9611, 9621, 3961, 'unload', 10)], false)];
  b.cycles.push(l);
  const m = c.WN5L.model(b, OPTS);
  assert.ok(!lanes(m).some((r) => r.rtId === 950));
  const it = items(c, m).find((x) => x.kind === 'board');
  assert.strictEqual(it.side, 'KATHODOS');
  assert.strictEqual(it.what, 'ΒΕΡΟΙΑ TEST · 10π');
});

test('a load local on both sides: one item per side, each with its own «Ανάθεση» (the act takes one side)', () => {
  const c = load();
  const b = JSON.parse(JSON.stringify(FIX));
  const l = localLoad({ ll1: LL(801, 31, 'Τοπικός Δοκιμής', 41, 'ΤΟΠ-0001'), ll2: LL(802, 31, 'Τοπικός Δοκιμής', 41, 'ΤΟΠ-0001') });
  l.board = [{ side: 'KATHODOS', local: true }, { side: 'ANODOS', local: true }];
  l.stops.unshift(stop(9600, 0, 'KATHODOS', 1, 'ΒΕΡΟΙΑ TEST', '05:00', '05:30', [leg(9610, 9620, 3960, 'load', 10)], false),
    stop(9604, 0, 'KATHODOS', 7, 'Edessa Test', '05:40', '05:50', [leg(9610, 9620, 3960, 'unload', 10)], false));
  b.cycles.push(l);
  const m = c.WN5L.model(b, OPTS);
  assert.ok(!lanes(m).some((r) => r.rtId === 950));
  const it = items(c, m).filter((x) => x.kind === 'board').sort((x, y) => x.side.localeCompare(y.side));
  assert.deepStrictEqual(it.map((x) => [x.side, x.assigned, x.warn, x.what]),
    [['ANODOS', true, null, 'Naousa Test · 8π, Alexandreia Test · 5π'], ['KATHODOS', false, null, 'ΒΕΡΟΙΑ TEST · 10π']]);
  const h = c.WN5._html(m);
  assert.match(h, /data-act="local-board" data-rt="950" data-side="KATHODOS">Ανάθεση</);
  assert.match(h, /data-act="local-board" data-rt="950" data-side="ANODOS">Αλλαγή</);
});

test('a side whose loading day is outside the week drawn sits on the row\'s day, never nowhere', () => {
  const c = load();
  const b = JSON.parse(JSON.stringify(FIX));
  const l = localLoad();
  // the ΑΝΟΔΟΣ loads on the next week's Monday; the row is in this week
  l.stops = l.stops.map((s) => Object.assign(s, { planned_from: T('2026-10-19', '07:00'), planned_to: T('2026-10-19', '08:00'), stop_day: '2026-10-19' }));
  b.cycles.push(l);
  const m = c.WN5L.model(b, OPTS);
  const x = m.boardLocals.find((y) => y.row.rtId === 950);
  assert.ok(x, 'the row is in this week (its start_at)');
  const it = items(c, m).find((y) => y.kind === 'board');
  assert.ok(m.days.some((d) => d.date === it.day), 'drawn on a day of the week: ' + it.day);
});
