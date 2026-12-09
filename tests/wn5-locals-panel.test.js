// node --test tests/wn5-locals-panel.test.js
// Owner 9/12/2026 («τα τοπικα θελω να εμφανιζονται στον κατω πινακα με τα τοπικα»): a local pickup (a VS export loaded
// within 80 km of Veroia, owner 25/11) leaves the days of the trucks' table and stands in «ΤΟΠΙΚΑ» under the board, on
// its day, as a «Παραλαβή» item that keeps every act of the row it was: «Ανάθεση», «Στον πίνακα φορτίων», «⋯ Σπάσε»,
// the drag onto a truck (data-piece), the search key. The model stays as it was (the printed week reads it).
// The REAL files run in a vm; synthetic data only. NO-GO on origin/main (TMS_ROOT=<git archive>): the pickup is a
// row of its day, in «Τοπικές παραλαβές · N», and localPanel has no «pickup» item.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = process.env.TMS_ROOT ? path.resolve(process.env.TMS_ROOT) : path.join(__dirname, '..');
const src = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

function screen(opts) {
  const o = opts || {};
  const store = new Map();
  const ctx = { console: { log() {}, warn() {}, error() {} }, location: { search: '', href: 'https://x/app.html' }, history: { state: null, replaceState() {} },
    localStorage: { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
    document: { querySelector: () => null, querySelectorAll: () => [], getElementById: () => null } };
  ctx.window = ctx;
  if (o.loads) ctx.WN5Loads = { on: () => true, doorHTML: () => '' };
  if (o.loads) ctx.WN_LOADS_FROM = o.from || '2026-12-08';
  if (o.hub) ctx.WN5Hub = { waitMore() {} };
  vm.createContext(ctx);
  for (const f of ['core/load-plan.js', 'core/wi4-logic.js', 'core/wn5-logic.js', 'modules/weekly_natl_v5.js']) vm.runInContext(src(f), ctx, { filename: f });
  return ctx;
}

const HUB = 1;
// hub at 40.52 / 22.20; place 6 ≈ 14 km (local), place 9 ≈ 300 km (far)
const COORDS = { 1: { lat: 40.52, lon: 22.2 }, 6: { lat: 40.64, lon: 22.25 }, 9: { lat: 37.98, lon: 23.72 } };
const coord = (id) => COORDS[id] || null;
const place = (id) => ({ name: { 1: 'Βέροια', 6: 'ΚΟΝΤΙΝΟΣ ΤΟΠΟΣ', 9: 'ΜΑΚΡΙΝΟΣ ΤΟΠΟΣ' }[id] || 'ΤΟΠΟΣ ' + id });
const vsExp = (piece, order, from, day, extra) => Object.assign({ piece_id: piece, kind: 'vs_export', order_id: order, client: 'ΠΕΛΑΤΗΣ ' + order, reference: 'T-' + order,
  pallets: 10, position_location_id: from, nat_from_location_id: from, nat_to_location_id: HUB, nat_ready_day: day, nat_due_day: day,
  load_from: null, load_to: null, deliver_from: null, deliver_to: null, parent_piece_id: null }, extra || {});
const WEEK = '2026-12-05';   // Saturday of W50
const board = (waiting) => ({ week: WEEK, cycles: [], waiting, hub: [], notices: [] });
const OPTS = { hubId: HUB, today: '2026-12-09', coord, place };

test('localPanel: a local pickup is a «pickup» item on the day the board placed it, with its row and piece', () => {
  const c = screen();
  const m = c.WN5L.model(board([vsExp(1, 11, 6, '2026-12-09'), vsExp(2, 12, 9, '2026-12-09')]), OPTS);
  const items = c.WN5L.localPanel(m).flatMap((d) => d.drivers.flatMap((g) => g.moves.map((mv) => Object.assign({ day: d.day, group: g.driver }, mv))));
  const p = items.filter((x) => x.kind === 'pickup');
  assert.strictEqual(p.length, 1, 'only the near one');
  assert.strictEqual(p[0].day, '2026-12-09');
  assert.strictEqual(p[0].pieceId, 1);
  assert.strictEqual(p[0].key, 'wait:1');
  assert.strictEqual(p[0].group, 'χωρίς τοπικό οδηγό');
  assert.match(p[0].what, /ΚΟΝΤΙΝΟΣ ΤΟΠΟΣ · 10π → Βέροια/);
  assert.strictEqual(p[0].why, 'ΠΕΛΑΤΗΣ 11');
  assert.strictEqual(p[0].old, null);
  // the model is unchanged: the pickup is still a row of its day (the printed week and the numbers read it)
  assert.ok(m.days.find((d) => d.date === '2026-12-09').rows.some((r) => r.pickupLocal && r.pieceIds[0] === 1));
});

test('localPanel: an old local pickup (current week) is on the first day and says its own day', () => {
  const c = screen();
  const m = c.WN5L.model(board([vsExp(1, 11, 6, '2026-12-02')]), OPTS);
  const p = c.WN5L.localPanel(m).flatMap((d) => d.drivers.flatMap((g) => g.moves.map((mv) => Object.assign({ day: d.day }, mv)))).filter((x) => x.kind === 'pickup');
  assert.strictEqual(p.length, 1);
  assert.strictEqual(p[0].day, WEEK);
  assert.strictEqual(p[0].old, '2026-12-02');
});

test('screen: the pickup is no row of a day; it is a «Παραλαβή» in ΤΟΠΙΚΑ with its piece, key, day and «Ανάθεση»', () => {
  const c = screen();
  const m = c.WN5L.model(board([vsExp(1, 11, 6, '2026-12-09'), vsExp(2, 12, 9, '2026-12-09')]), OPTS);
  const h = c.WN5._html(m);
  const rows = h.slice(0, h.indexOf('class="wn5-locals'));
  const locals = h.slice(h.indexOf('class="wn5-locals'));
  assert.ok(!rows.includes('data-piece="1"'), 'the local pickup left the trucks\' table');
  assert.ok(rows.includes('data-piece="2"'), 'the far one stays a ΠΡΟΣ ΑΝΑΘΕΣΗ row');
  assert.ok(!h.includes('wn5-dgrp-loc') && !h.includes('Τοπικές παραλαβές ·') && !h.includes('wn5-un-loc'), 'no group, no «ΤΟΠΙΚΟΣ» tile');
  const it = locals.slice(locals.indexOf('wn5-loc-pick'));
  assert.match(it, /^wn5-loc-pick" data-piece="1" data-qi="wait:1" data-key="wait:1" data-date="2026-12-09" draggable="true">/);
  assert.match(it, />Παραλαβή</);
  assert.match(it, /data-act="assign"[^>]*>Ανάθεση</);
  assert.match(locals, /προς ανάθεση/, 'the group says it still needs giving');
});

test('screen: «Στον πίνακα φορτίων» and «⋯ Σπάσε» stay with the pickup when the row offered them', () => {
  const c = screen({ loads: true, hub: true });
  const m = c.WN5L.model(board([vsExp(1, 11, 6, '2026-12-09')]), OPTS);
  assert.strictEqual(m.days.find((d) => d.date === '2026-12-09').rows[0].canSplit, true, 'the fixture is a load that may split');
  const h = c.WN5._html(m);
  const it = h.slice(h.indexOf('wn5-loc-pick'));
  assert.match(it, /data-act="to-board"/);
  assert.match(it, /WN5Hub\.waitMore\(1, this\)/);
});

test('screen: a day with only local pickups says «μόνο τοπικά», draws no column heads, and the band leads to ΤΟΠΙΚΑ', () => {
  const c = screen();
  const m = c.WN5L.model(board([vsExp(1, 11, 6, '2026-12-09')]), OPTS);
  const h = c.WN5._html(m);
  assert.match(h, /data-date="2026-12-09"[^]*?· μόνο τοπικά</);
  assert.ok(!h.includes('class="wn5-cols"'), 'no heads over a table with no row');
  assert.match(h, /data-q-loc="1"[^>]*onclick="WN5\._toLocals\(\)">τοπικές παραλαβές · 1</);
});

test('actions: «Ανάθεση», «Στον πίνακα» and the drag find the piece on a ΤΟΠΙΚΑ item too', () => {
  const act = src('modules/wn5_actions.js');
  assert.match(act, /el\.closest\('\.wn5-row'\) \|\| el\.closest\('\.wn5-loc-pick\[data-piece\]'\)/);
  assert.match(act, /closest\('\.wn5-row\[data-piece\], \.wn5-loc-pick\[data-piece\]'\)/);
  assert.match(act, /\.wn5-loc-pick\[data-piece\]\[draggable="true"\]/);
});

test('screen: old local pickups of the week\'s first day fold into «παλιά αιτήματα · N» inside ΤΟΠΙΚΑ, still whole items', () => {
  const c = screen();
  const m = c.WN5L.model(board([vsExp(1, 11, 6, '2026-12-02'), vsExp(3, 13, 6, '2026-12-05')]), OPTS);
  const h = c.WN5._html(m);
  const locals = h.slice(h.indexOf('class="wn5-locals'));
  assert.match(locals, /<details class="wn5-loc-old"[^>]*><summary class="wn5-loc-row">[^]*?παλιά αιτήματα · 1<\/span><\/summary>[^]*?data-piece="1"[^]*?από Τετ 2\/12/);
  const before = locals.slice(0, locals.indexOf('wn5-loc-old'));
  assert.ok(before.includes('data-piece="3"'), 'the week\'s own pickup is not folded');
});

test('boardEarly: one rule for the icon and the send - a piece before WN_LOADS_FROM (ΑΝΟΔΟΣ ready day, ΚΑΘΟΔΟΣ due day), or no start day', () => {
  const c = screen();
  const up = vsExp(1, 11, 9, '2026-12-07');
  assert.strictEqual(c.WN5L.boardEarly([up], HUB, '2026-12-08'), true, 'ΑΝΟΔΟΣ ready the day before');
  assert.strictEqual(c.WN5L.boardEarly([Object.assign({}, up, { nat_ready_day: '2026-12-08' })], HUB, '2026-12-08'), false);
  const down = { piece_id: 2, kind: 'national', nat_from_location_id: HUB, nat_to_location_id: 9, nat_ready_day: '2026-12-01', nat_due_day: '2026-12-09' };
  assert.strictEqual(c.WN5L.boardEarly([down], HUB, '2026-12-08'), false, 'ΚΑΘΟΔΟΣ counts its due day, not its ready day');
  assert.strictEqual(c.WN5L.boardEarly([down, up], HUB, '2026-12-08'), true, 'one early piece keeps the whole order');
  assert.strictEqual(c.WN5L.boardEarly([down], HUB, ''), true, 'no start day: the board cannot open');
  assert.match(src('modules/wn5_actions.js'), /if \(WN5L\.boardEarly\(_groupItems\(ref\), m && m\.hubId != null \? m\.hubId : null, from\)\) \{/);
});

test('screen: a row whose order is before the board\'s first day offers no «Στον πίνακα φορτίων» (owner 9/12, W50)', () => {
  const c = screen({ loads: true, from: '2026-12-08' });
  const b = board([vsExp(1, 11, 9, '2026-12-05'), vsExp(2, 12, 9, '2026-12-09')]);
  const m = c.WN5L.model(b, OPTS);
  const h = c.WN5._html(m, b);
  const row = (p) => h.split('<div class="wn5-row').filter((x) => x.includes(`data-piece="${p}"`)).join('');
  assert.ok(!row(1).includes('data-act="to-board"'), 'Sat 5/12 < Tue 8/12: no icon');
  assert.ok(row(2).includes('data-act="to-board"'), 'Wed 9/12: the icon stays');
});

test('localPanel: a pickup with several points names each with its own window (code review 9/12)', () => {
  const c = screen();
  const b = board([vsExp(1, 11, 6, '2026-12-09', { load_from: '2026-12-09T06:00:00Z', load_to: '2026-12-09T08:00:00Z' }),
    vsExp(2, 11, 7, '2026-12-09', { load_from: '2026-12-09T11:00:00Z', load_to: '2026-12-09T13:00:00Z' })]);
  const opts = Object.assign({}, OPTS, { coord: (id) => (id === 7 ? { lat: 40.6, lon: 22.3 } : coord(id)) });
  const m = c.WN5L.model(b, opts);
  const p = c.WN5L.localPanel(m).flatMap((d) => d.drivers.flatMap((g) => g.moves)).filter((x) => x.kind === 'pickup');
  assert.strictEqual(p.length, 1, 'one order, one pickup');
  assert.strictEqual(p[0].at, '');
  assert.match(p[0].what, /^08:00–10:00 ΚΟΝΤΙΝΟΣ ΤΟΠΟΣ · 10π, 13:00–15:00 [^·]+ · 10π → Βέροια$/);
});

test('screen: a week before day L with only local pickups still draws ΤΟΠΙΚΑ (code review 9/12)', () => {
  const src0 = src('modules/weekly_natl_v5.js');
  assert.match(src0, /if \(preL && !m\.days\.some\(\(d\) => d\.rows\.length\)\) return _preLHTML\(\);/);
});
