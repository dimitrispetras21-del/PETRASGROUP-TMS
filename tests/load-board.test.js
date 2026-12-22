// core/load-board.js held to the prototype's own rules (docs/national-v5/load-board-2026-11-29/prototype-fuzz.js), without a browser:
// a few acts by hand, then a seeded random driver that checks the invariants after every step. The screen-side checks of the prototype
// fuzz (what the DOM says) belong to the rig of modules/wn5_loads.js; here only the state.
const test = require('node:test');
const assert = require('node:assert/strict');
const LoadBoard = require('../core/load-board.js');
const { SCENARIOS, TRUCKS } = require('./fixtures/load-board-scenarios.js');

// a base that answers later, on demand: done(true) unless failNext was set
function board(sc) {
  const q = []; let failNext = false, errors = [];
  const lb = LoadBoard.create({ write(p, done) { const f = failNext; failNext = false; q.push(() => done(!f)); }, error(e) { errors.push(e); } });
  lb.load(SCENARIOS[sc]);
  return { lb, land() { q.splice(0).forEach((fn) => fn()); }, fail() { failNext = true; }, errors };
}
const ships = (lb) => lb.S.orders.flatMap((o) => o.ships.map((s) => ({ o, s })));
const same = (x, y) => JSON.stringify(Object.entries(x).sort()) === JSON.stringify(Object.entries(y).sort());

test('load: the scenario arrives whole, nothing placed, nothing in the history', () => {
  const { lb } = board('W');
  assert.equal(lb.S.orders.length, 15);
  assert.equal(lb.S.frames.length, 0);
  assert.equal(lb.ui.undo.length, 0);
  assert.deepEqual(lb.check(), []);
  assert.equal(lb.S.orders.filter((o) => !o.sent).length, 3);
});

test('put → undo → redo returns the same board; the counter follows the history', () => {
  const { lb, land } = board('A');
  const id = ships(lb).find(({ o }) => o.kind === 'A').s.id, n = lb.find(id).s.n;
  const m0 = lb.mine();
  assert.equal(lb.put([id], { day: lb.S.orders[0].day }), true); land();
  assert.equal(lb.rest(id), 0); assert.equal(lb.placed(id), n);
  const m1 = lb.mine();
  lb.undo(); assert.ok(same(m0, lb.mine())); assert.equal(lb.ui.moves, 0);
  lb.redo(); assert.ok(same(m1, lb.mine())); assert.equal(lb.ui.moves, 1);
});

test('a write the base refused takes back that act, and only that act', () => {
  const { lb, land, fail } = board('A');
  const [a, b] = ships(lb).map(({ s }) => s.id);
  const day = lb.S.orders[0].day;
  lb.put([a], { day }); land();
  fail(); lb.put([b], { day }); land();
  assert.equal(lb.rest(a), 0, 'the first act stays');
  assert.equal(lb.rest(b), lb.find(b).s.n, 'the refused act went back');
  assert.equal(lb.ui.moves, lb.ui.undo.length);
});

test('the two kinds never mix in one load', () => {
  const { lb, land } = board('W');
  const a = ships(lb).find(({ o }) => o.kind === 'A' && o.sent).s.id, k = ships(lb).find(({ o }) => o.kind === 'K' && o.sent).s.id;
  lb.put([a], { day: '2026-11-25' }); land();
  const f = lb.S.frames[0], m = lb.mine();
  assert.equal(lb.put([k], { frame: f.id }), false);
  assert.ok(same(m, lb.mine()));
});

test('hours: only what hourOf reads is written', () => {
  for (const [v, want] of [['8', '08:00'], ['830', '08:30'], ['8.30', '08:30'], ['6-9', '06:00–09:00'], ['', ''], ['x', null], ['25', null], ['8:99', null], ['8-9-10', null]]) assert.equal(LoadBoard.hourOf(v), want, v);
});

// E8 (owner 5/12): an order deleted on the international side leaves his loads by itself; nothing else of his work moves.
// What his loads should hold once order o is gone: every frame as it was, without o's lines (an emptied frame without a truck goes)
function withoutOrder(lb, o) { const dead = new Set(o.ships.map((s) => s.id));
  return JSON.stringify(lb.S.frames.map((f) => ({ id: f.id, day: f.day, truck: f.truck, items: f.items.filter((it) => it.free || !dead.has(it.ship)) }))
    .filter((f) => f.items.length || f.truck)); }
const framesNow = (lb) => JSON.stringify(lb.S.frames.map((f) => ({ id: f.id, day: f.day, truck: f.truck, items: f.items })));

test('a truck from the Weekly never changes his own work; a deleted order takes only its own lines out of his loads (E8)', () => {
  const { lb, land } = board('A');
  const id = ships(lb)[0].s.id; lb.put([id], { day: lb.S.orders[0].day }); land();
  const fid = lb.extTruck(null, TRUCKS[0]); assert.ok(fid); assert.deepEqual(lb.frame(fid).truck, TRUCKS[0]);
  const m = lb.mine(); lb.extDelete(lb.S.orders[1].id); assert.ok(same(m, lb.mine()));
  const o0 = lb.S.orders[0], want = withoutOrder(lb, o0), n = lb.placed(id);
  lb.extDelete(o0.id);
  assert.strictEqual(framesNow(lb), want);
  assert.strictEqual(lb.placed(id), 0);
  assert.ok(lb.ui.alerts.at(-1).includes(LoadBoard.pals(n) === '1 παλέτα' ? 'Μία παλέτα της βγήκε' : LoadBoard.pals(n) + ' της βγήκαν'), lb.ui.alerts.at(-1));
});

// ── the seeded random driver ─────────────────────────────────────────────────────────────────────────────────────────
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

function run(seed, STEPS) {
  const rnd = rng(seed * 7919 + 13), int = (n) => Math.floor(rnd() * n), one = (a) => (a.length ? a[int(a.length)] : undefined);
  const { lb, land, fail } = board(['W', 'B', 'A'][seed % 3]);
  const S = () => lb.S;
  const out = { n: {}, was: {}, truck: {}, order: {}, del: {} };
  ships(lb).forEach(({ s }) => { out.n[s.id] = s.n; out.was[s.id] = 0; }); S().orders.forEach((o) => { out.order[o.id] = 1; });
  const T0 = Object.fromEntries(Object.entries(lb.mine()).filter(([k]) => k[0] === 'T'));
  let tc = 0;
  const days = () => { const d = new Set(S().orders.map((o) => o.day)); S().frames.forEach((f) => d.add(f.day)); return [...d]; };
  const fr = (kind) => S().frames.filter((f) => f.kind === kind), other = () => (S().kind === 'A' ? 'K' : 'A');
  const waiting = (kind) => ships(lb).filter(({ o, s }) => o.kind === kind && o.sent && lb.rest(s.id) > 0).map(({ s }) => s.id);
  function verify(where) {
    const bad = lb.check(); if (bad.length) return where + ': check ' + bad.join(',');
    if (lb.ui.moves !== lb.ui.undo.length) return where + ': counter ' + lb.ui.moves + ' vs history ' + lb.ui.undo.length;
    for (const { o, s } of ships(lb)) {
      if (out.n[s.id] !== s.n || (out.was[s.id] || 0) !== s.was) return where + ': outside number changed on ' + s.id;
      if (!out.order[o.id]) return where + ': an order nobody sent ' + o.id;
      if (!!o.del !== !!out.del[o.id]) return where + ': deletion of ' + o.id + ' changed by itself';
    }
    if (S().orders.length !== Object.keys(out.order).length) return where + ': an order from outside is gone';
    for (const id of Object.keys(out.truck)) { const f = S().frames.find((x) => x.id === id); if (!f || !f.truck) return where + ': a truck vanished ' + id; }
    for (const f of S().frames) { if (f.truck && !out.truck[f.id]) return where + ': a truck nobody gave ' + f.id; if (!f.items.length && !f.truck) return where + ': empty load without truck ' + f.id; }
    return '';
  }
  let err = verify('start');
  for (let step = 1; step <= STEPS && !err; step++) {
    const k = S().kind, w = waiting(k), fs = fr(k), p = rnd() * 100, m0 = lb.mine(), o0 = lb.overs(); let op = '', res, fresh = true;
    const anyItem = () => { const f = one(fs.filter((x) => x.items.length)); if (!f) return null; const it = one(f.items); return { f, it, key: it.free ? it.key : it.ship }; };
    const tgt = () => { if (fs.length && rnd() < 0.65) { const f = one(fs), t = { frame: f.id }; if (rnd() < 0.3) t.at = int(f.items.length + 1); if (rnd() < 0.2) t.fit = true; else if (rnd() < 0.2) t.head = true; return t; } return { day: one(days()) }; };
    if (p < 26 && w.length) { const ids = []; for (let i = 0, n = 1 + int(3); i < n; i++) { const id = one(w); if (!ids.includes(id)) ids.push(id); } op = 'put'; res = lb.put(ids, tgt()); }
    else if (p < 40 && fs.length) { const x = anyItem(); if (x) { const r = rnd(), t = r < 0.25 ? { left: true, del: rnd() < 0.5 } : r < 0.45 ? { frame: x.f.id, at: int(x.f.items.length + 1) } : tgt(); op = 'move'; res = lb.moveItem(x.f.id, x.key, t); } }
    else if (p < 50 && fs.length) { const x = anyItem(); if (x) { const n = one([1, 2, 5, x.it.n - 1, x.it.n + 1, x.it.n + 40, 0, -2, 2.5]); op = 'qty'; res = lb.setQty(x.f.id, x.key, n); if ((n < 1 || n !== Math.round(n)) && res !== false) err = 'step ' + step + ': number ' + n + ' accepted'; if (res === true && same(m0, lb.mine())) res = 'said'; } }
    else if (p < 54 && fs.length) { const f = one(fs); op = 'day'; res = lb.setDay(f.id, one(days())); }
    else if (p < 55.5 && fs.length) { const f = one(fs); op = 'local'; res = lb.setLocal(f.id, !f.local); }
    else if (p < 56.2 && fs.length) { const x = anyItem(); if (x) { const v = one(['8', '830', '14:15', '6-9', '7.30', '', 'x', '25', '8:99', '8-9-10']); op = 'hour'; res = lb.setHour(x.f.id, x.key, v); if (res === true && LoadBoard.hourOf(v) === null) err = 'step ' + step + ': «' + v + '» written as an hour'; } }
    else if (p < 57 && fs.length) { const f = one(fs); op = 'free'; res = lb.addFree(f.id, one(['Free ' + step, 'Argos Pack']), 1 + int(9)); }
    else if (p < 57.6) { op = 'typed'; res = lb.addFreeDay(one(days()), one(['Typed ' + step, 'Patra Market']), 1 + int(30)); }
    else if (p < 58.8) { const x = one(fs.flatMap((f) => f.items.filter((it) => it.free).map((it) => ({ f, it })))); if (x) { const pool = rnd() < 0.75 ? waiting(k) : ships(lb).map(({ s }) => s.id), sid = one(pool); if (sid) { const q = lb.find(sid), r0 = lb.rest(sid), n0 = x.it.n; op = 'tie'; res = lb.linkFree(x.f.id, x.it.key, sid);
        if (res === true && (q.o.kind !== x.f.kind || q.o.del || !q.o.sent || r0 <= 0)) err = 'step ' + step + ': tied to an order it must not be tied to'; if (res === true && lb.rest(sid) !== r0 - Math.min(n0, r0)) err = 'step ' + step + ': tying took the wrong amount'; } } }
    else if (p < 59.4) { const x = one(fs.flatMap((f) => f.items.filter((it) => it.free).map((it) => ({ f, it })))); if (x) { const ref = one(['77' + (1000 + step), 'NEW-' + step, 'x', '', S().orders[0].full]), n0 = x.it.n, pl = x.it.place; op = 'order'; const id = lb.orderFromFree(x.f.id, x.it.key, ref);
        if (id) { const o = lb.order(id); if (!o || o.full !== ref || o.ships.length !== 1 || o.ships[0].n !== n0 || o.ships[0].place !== pl || lb.rest(o.ships[0].id) !== 0) err = 'step ' + step + ': the order made from a line is not that line'; else { out.order[id] = 1; out.n[o.ships[0].id] = n0; out.was[o.ships[0].id] = 0; T0['T:' + id] = '1'; } res = true; } else res = false; } }
    else if (p < 61.5 && w.length) { op = 'gone'; res = lb.strike(one(w)); }
    else if (p < 64) { const g = ships(lb).filter(({ o, s }) => o.kind === k && s.gone); if (g.length) { op = 'ungone'; res = lb.unstrike(one(g).s.id); } }
    else if (p < 67) { const o = one(S().orders.filter((o) => !o.sent)); if (o) { op = 'send'; res = lb.send(o.id); } }
    else if (p < 70) { const o = one(S().orders.filter((o) => o.sent)); if (o) { op = 'unsend'; res = lb.unsend(o.id); } }
    else if (p < 72) { const ids = waiting(other()).slice(0, 1), f = one(fs); if (ids.length && f) { op = 'mix'; res = lb.put(ids, { frame: f.id }); if (res !== false) err = 'step ' + step + ': the two kinds were mixed'; } }
    else if (p < 82) { op = 'undo'; fresh = false; lb.undo(); }
    else if (p < 88) { op = 'redo'; fresh = false; lb.redo(); }
    else if (p < 90) { op = 'tab'; fresh = false; S().kind = other(); lb.ui.sel = {}; }
    else if (p < 94) { const x = one(ships(lb).filter(({ o }) => !o.del)), d = one([1, 2, 3, 4, -1, -2, -3, -6]); if (!x) continue; op = 'outside'; fresh = false; const n = Math.max(1, x.s.n + d);
      if (n !== x.s.n) { out.was[x.s.id] = out.was[x.s.id] || x.s.n; out.n[x.s.id] = n; if (n === out.was[x.s.id]) out.was[x.s.id] = 0; } lb.extChange(d, x.s.id); }
    else if (p < 96 && S().frames.length) { const f = one(S().frames); op = 'truck'; fresh = false; const id = lb.extTruck(f.id, TRUCKS[tc++ % TRUCKS.length]); if (id) out.truck[id] = 1; }
    else if (p < 97) { op = 'arrive'; fresh = false; const id = lb.extArrive(); if (id) { out.order[id] = 1; lb.order(id).ships.forEach((s) => { out.n[s.id] = s.n; out.was[s.id] = 0; }); } }
    else if (p < 97.3) { const o = one(S().orders.filter((o) => !o.del)); if (o) { op = 'delete'; fresh = false; const m = lb.mine(); const want = withoutOrder(lb, o); lb.extDelete(o.id); out.del[o.id] = 1; if (lb.ui.ext.length) { if (!same(m, lb.mine())) err = 'step ' + step + ': an outside delete moved under his hand'; } else if (framesNow(lb) !== want) err = 'step ' + step + ': an outside delete changed more than its own lines'; } }
    else if (p < 98) { op = 'tomorrow'; fresh = false; lb.ui.today = LoadBoard.dAdd(lb.ui.today, 1); }
    else { op = 'fail'; fresh = false; fail(); }
    if (!op) continue;
    if (!err && fresh) { if (res === false && !same(m0, lb.mine())) err = 'step ' + step + ' ' + op + ': a refused act changed the board';
      const o1 = lb.overs(); for (const id in o1) if (o1[id] > (o0[id] || 0)) err = 'step ' + step + ' ' + op + ': put more of ' + id + ' into loads than the order has'; }
    if (!err) err = verify('step ' + step + ' ' + op);
    if (!err && rnd() < 0.3) { land(); err = verify('step ' + step + ' after the writes landed'); }
    if (!err && rnd() < 0.08 && !lb.ui.pending.length && lb.ui.undo.length) { const m = lb.mine(), kind = S().kind; lb.undo(); lb.redo(); if (!same(m, lb.mine())) err = 'step ' + step + ': back and forward did not return the same board'; S().kind = kind; }
  }
  if (!err) { land(); err = verify('end'); }
  if (!err) { const mEnd = lb.mine(); let n = 0; while (lb.ui.undo.length && n < 5000) { lb.undo(); n++; } err = verify('all back');
    if (!err) for (const key of Object.keys(lb.mine())) { const v = lb.mine()[key]; if (key[0] === 'G') err = 'all back: «δεν υπάρχουν» still on ' + key; else if (key[0] === 'F' && (JSON.parse(v)[2].length || !out.truck[key.slice(2)])) err = 'all back: load ' + key + ' still holds something'; else if (key[0] === 'T' && v !== (T0[key] || '0')) err = 'all back: ' + key + ' not as it started'; }
    if (!err) { for (let i = 0; i < n; i++) lb.redo(); err = verify('all forward'); if (!err && !same(mEnd, lb.mine())) err = 'all forward: not the board he had'; } }
  return err;
}

test('seeded random driver: 60 runs × 300 steps keep every invariant', () => {
  for (let seed = 1; seed <= 60; seed++) { const err = run(seed, 300); assert.equal(err, '', 'seed ' + seed + ': ' + err); }
});

// wave 2 (BUILD-PROPOSAL §6, owner 5/12): the board opens from the base's read, with its loads, and a fresh read is laid over it
const BASE = () => ({ kind: 'A', today: '2026-12-07', orders: [
  ['A', 'ORD-1001', '2026-12-07', [['Larisa', 10, '', '', { db: 11, gone: 0 }], ['Volos', 6, '', '', { db: 12, gone: 2 }]], false, { key: 'A:o1' }],
  ['A', 'ORD-1002', '2026-12-08', [['Kozani', 8, '', '', { db: 21 }]], true, { key: 'A:o2' }]],
  frames: [{ key: '501:ANODOS', kind: 'A', day: '2026-12-07', local: false, truck: ['KZH-1234', 'Driver A'], items: [[11, 4, '08:00']] }] });
function based(data, hooks) { const lb = LoadBoard.create(hooks || {}); lb.load(data || BASE()); return lb; }

test('load with the base: ids ride along, struck pallets and the loads come back as they were', () => {
  const lb = based();
  assert.deepEqual(lb.check(), []);
  const s11 = lb.byDb(11), s12 = lb.byDb(12);
  assert.equal(lb.placed(s11.id), 4);
  assert.equal(lb.rest(s11.id), 6);
  assert.equal(lb.rest(s12.id), 4);      // 6 less the 2 struck
  assert.equal(lb.S.frames.length, 1);
  assert.deepEqual(lb.S.frames[0].truck, ['KZH-1234', 'Driver A']);
  assert.equal(lb.S.frames[0].items[0].h, '08:00');
  assert.equal(lb.S.orders[1].sent, false);
  assert.equal(lb.ui.undo.length, 0);
});

test('load: a load line whose point the read did not bring is said, not dropped in silence', () => {
  const d = BASE(); d.frames[0].items.push([99, 2, '']);
  const lb = based(d);
  assert.equal(lb.S.frames[0].items.length, 1);
  assert.equal(lb.ui.alerts.length, 1);
});

test('sync: an outside send, a bigger order, a new order and a new truck land; history untouched', () => {
  const lb = based();
  const d = BASE(); d.orders[1][4] = false; d.orders[0][3][0][1] = 12; d.frames[0].truck = ['KZH-9999', 'Driver B'];
  d.orders.push(['K', 'ORD-1003', '2026-12-09', [['Patra', 5, '', '', { db: 31 }]], true, { key: 'K:o3' }]);
  lb.sync(d);
  assert.equal(lb.S.orders[1].sent, true);
  const s11 = lb.byDb(11); assert.equal(s11.n, 12); assert.equal(s11.was, 10);
  assert.equal(lb.S.orders.length, 3);
  assert.deepEqual(lb.S.frames[0].truck, ['KZH-9999', 'Driver B']);
  assert.equal(lb.ui.undo.length, 0);
  assert.deepEqual(lb.check(), []);
});

test('sync: an order that left the read goes when nothing of it is in a load; with pallets still in a load of his it stays, marked and said', () => {
  let lb = based();
  const d = BASE(); d.orders.splice(1, 1); lb.sync(d);
  assert.equal(lb.S.orders.length, 1, 'ORD-1002 had nothing in a load: it goes');
  assert.equal(lb.ui.alerts.length, 0);
  // the read drops ORD-1001 while the load (whose write is still his, pending) holds 4 of it: kept, marked, said
  const q = []; lb = based(BASE(), { write(p, done) { q.push(done); } });
  const f = lb.S.frames[0]; assert.ok(lb.setLocal(f.id, true));
  const d2 = BASE(); d2.orders.splice(0, 1); lb.sync(d2);
  const o1 = lb.S.orders.find((o) => o.full === 'ORD-1001');
  assert.ok(o1 && !o1.del, 'while his write is on its way, its answer decides: the order stays as it is');
  q.splice(0).forEach((done) => done(true));
  lb.sync(d2);
  assert.ok(o1.del, 'then the next read marks it');
  assert.equal(lb.ui.alerts.length, 1);
});

test('sync, E8 (125): an order the base took out of its loads simply goes - no line left behind, no «μένουν» (its notice says it)', () => {
  const lb = based();
  const d = BASE(); d.orders.splice(0, 1); d.frames[0].items = [];
  d.left = [{ id: 7, text: 'Σβήστηκε στα διεθνή: ΤΕΣΤ, Λάρισα · Τρί 8/12 (-1001). 4 παλέτες της βγήκαν από φορτίο.' }];
  lb.sync(d);
  assert.ok(!lb.S.orders.some((o) => o.full === 'ORD-1001'), 'the order is gone');
  assert.equal(lb.S.frames.length, 1, 'the load keeps its truck');
  assert.deepEqual(lb.S.frames[0].items, []);
  assert.equal(lb.ui.alerts.length, 0);
  assert.deepEqual(lb.ui.left.map((x) => x.id), [7]);
  assert.deepEqual(lb.check(), []);
});

test('sync, E8: a point the base took out of a load while its order stays goes at once - no waiting line of pallets that no longer exist', () => {
  const lb = based();
  const d = BASE(); d.orders[0][3].splice(0, 1); d.frames[0].items = [];
  lb.sync(d);
  assert.ok(!lb.byDb(11), 'the point is gone');
  assert.ok(lb.byDb(12), 'the order\'s other point stays');
  assert.deepEqual(lb.S.frames[0].items, []);
  assert.equal(lb.ui.alerts.length, 0);
  assert.deepEqual(lb.check(), []);
});

test('sync, E8: an order that left the read while a write of his holds a line of it waits for that write - not marked, no «μένουν»', () => {
  const q = [];
  const lb = based(BASE(), { write(p, done) { q.push(done); } });
  const s12 = lb.byDb(12), o1 = lb.find(s12.id).o;
  assert.ok(lb.put([s12.id], { day: '2026-12-07' }));
  assert.equal(q.length, 1, 'his write is on its way');
  const d = BASE(); d.orders.splice(0, 1); d.frames[0].items = [];
  lb.sync(d);
  assert.ok(lb.S.orders.includes(o1), 'its answer decides');
  assert.ok(!o1.del, 'not marked as a deletion');
  assert.equal(lb.ui.alerts.length, 0);
  assert.ok(lb.placed(s12.id) > 0, 'his line stays as he made it');
});

test('notes (125): a note on a line that is away («Περασμένα» closed) asks, like a change he has not seen', () => {
  const d = BASE(); d.today = '2026-12-09';
  d.notes = { 11: [{ id: 5, kind: 'vs_pallets_changed', data: { from: 10, to: 8, on_loads: 0 } }] };
  const lb = based(d);
  assert.equal(lb.showF(lb.S.frames[0]), false, 'the load of 7/12 is away');
  assert.equal(lb.awayAsks('A'), true);
  lb.markRead([5]);
  assert.equal(lb.awayAsks('A'), false);
});

test('notes (125): by point, they bring a hidden line back; «Το είδα» takes them off and a read that still has them does not bring them back', () => {
  const lb = based();
  const d = BASE(); d.notes = { 21: [{ id: 5, kind: 'vs_pallets_changed', data: { from: 10, to: 8, on_loads: 0 } }] }; d.left = [{ id: 6, text: 'x' }];
  lb.sync(d);
  const s21 = lb.byDb(21);
  assert.deepEqual(lb.notesOf(s21).map((n) => n.id), [5]);
  assert.equal(lb.showS(lb.find(s21.id).o, s21), true);
  lb.markRead([5, 6]);
  assert.deepEqual(lb.notesOf(s21), []); assert.deepEqual(lb.ui.left, []);
  lb.sync(d);
  assert.deepEqual(lb.notesOf(s21), [], 'marked here, not yet read back: stays off');
  lb.unread([5]); lb.sync(d);
  assert.deepEqual(lb.notesOf(s21).map((n) => n.id), [5], 'not marked in the base: it comes back');
});

test('noteSay / leftSay: plain words from the notice\'s data, never a code, never a claim the base did not make', () => {
  const say = LoadBoard.noteSay;
  assert.equal(say({ kind: 'vs_pallets_changed', data: { from: 10, to: 8, on_loads: 0 } }), 'Τα διεθνή άλλαξαν τις παλέτες από 10 σε 8. Κανένα φορτίο δεν άλλαξε.');
  assert.equal(say({ kind: 'vs_pallets_changed', data: { from: 8, to: 4, on_loads: 1 } }), 'Τα διεθνή άλλαξαν τις παλέτες από 8 σε 4. Μία βγήκε από φορτίο.');
  assert.equal(say({ kind: 'vs_pallets_changed', data: { from: 8, to: 4, on_loads: 3 } }), 'Τα διεθνή άλλαξαν τις παλέτες από 8 σε 4. 3 βγήκαν από φορτίο.');
  assert.equal(say({ kind: 'vs_pallets_changed', data: { from: 10, to: 13 } }), 'Τα διεθνή άλλαξαν τις παλέτες από 10 σε 13. Οι 3 παραπάνω περιμένουν.');
  assert.equal(say({ kind: 'vs_pallets_changed', data: { from: 10, to: 11, on_loads: 0, struck: 0 } }), 'Τα διεθνή άλλαξαν τις παλέτες από 10 σε 11. Η μία παραπάνω περιμένει.');
  // nothing waited: the base put them on the truck (on_loads < 0)
  assert.equal(say({ kind: 'vs_pallets_changed', data: { from: 10, to: 12, on_loads: -2 } }), 'Τα διεθνή άλλαξαν τις παλέτες από 10 σε 12. Οι 2 παραπάνω μπήκαν σε φορτίο.');
  assert.equal(say({ kind: 'vs_pallets_changed', data: { from: 10, to: 11, on_loads: -1 } }), 'Τα διεθνή άλλαξαν τις παλέτες από 10 σε 11. Η μία παραπάνω μπήκε σε φορτίο.');
  // a struck piece the base could not split
  assert.equal(say({ kind: 'vs_pallets_changed', data: { from: 10, to: 12, on_loads: 0, struck: 2 } }), 'Τα διεθνή άλλαξαν τις παλέτες από 10 σε 12. Οι 2 παραπάνω σημειώθηκαν κι αυτές «δεν υπάρχουν».');
  // coordinator 6/12 (a): which truck and by how much, the truck as the sheet names it; a board load with no truck yet is «φορτίο» and its day
  // without PlainRef (this test) the board's own short day («Πεμ»); in the app PlainRef's («Πέμ»), below
  const T = { rt_id: 7, from: 23, to: 20, plate: 'ΚΖΗ-1234', day: '2026-12-10' };
  assert.equal(say({ kind: 'vs_pallets_changed', data: { from: 26, to: 23, on_loads: 3, trucks: [T] } }),
    'Τα διεθνή άλλαξαν τις παλέτες από 26 σε 23. 3 βγήκαν από φορτίο: ΚΖΗ-1234 · Πεμ 10/12: 23 → 20.');
  assert.equal(say({ kind: 'vs_pallets_changed', data: { from: 10, to: 12, on_loads: -2, trucks: [{ rt_id: 8, from: 10, to: 12, partner: 'ΣΥΝΕΡΓΑΤΗΣ', partner_plates: 'ΧΧΧ-1', day: '2026-12-11' }] } }),
    'Τα διεθνή άλλαξαν τις παλέτες από 10 σε 12. Οι 2 παραπάνω μπήκαν σε φορτίο: ΧΧΧ-1 · Παρ 11/12: 10 → 12.');
  assert.equal(say({ kind: 'vs_pallets_changed', data: { from: 8, to: 4, on_loads: 4, trucks: [{ rt_id: 9, from: 3, to: 0, day: '2026-12-10' }, T] } }),
    'Τα διεθνή άλλαξαν τις παλέτες από 8 σε 4. 4 βγήκαν από φορτίο: φορτίο Πεμ 10/12: 3 → 0; ΚΖΗ-1234 · Πεμ 10/12: 23 → 20.');
  // the same words through PlainRef in the browser (the only maker of a trip's name, CLAUDE.md)
  globalThis.PlainRef = require('../core/plain-ref.js');
  try { assert.equal(say({ kind: 'vs_pallets_changed', data: { from: 26, to: 23, on_loads: 3, trucks: [T] } }),
    'Τα διεθνή άλλαξαν τις παλέτες από 26 σε 23. 3 βγήκαν από φορτίο: ΚΖΗ-1234 · Πέμ 10/12: 23 → 20.'); } finally { delete globalThis.PlainRef; }
  assert.equal(say({ kind: 'vs_pallets_changed', data: null }), 'Τα διεθνή άλλαξαν τις παλέτες.');
  assert.equal(say({ kind: 'vs_day_moved_kept' }), 'Τα διεθνή άλλαξαν την ημέρα.');
  assert.equal(say({ kind: 'vs_place_changed' }), 'Τα διεθνή άλλαξαν τον τόπο.');
  assert.equal(say({ kind: 'legacy_nl_replaced' }), 'Τα διεθνή άλλαξαν την παραγγελία.');
  assert.equal(LoadBoard.leftSay(6, 1, 'ΤΕΣΤ, Λάρισα · Τρί 8/12 (-7101)', 'deleted'), 'Σβήστηκε στα διεθνή: ΤΕΣΤ, Λάρισα · Τρί 8/12 (-7101). 6 παλέτες της βγήκαν από φορτίο.');
  assert.equal(LoadBoard.leftSay(1, 2, 'Χ', 'deleted'), 'Σβήστηκε στα διεθνή: Χ. Μία παλέτα της βγήκε από 2 φορτία.');
  // switch off, 0 pallets, the stop moved to another order: never «σβήστηκε»
  assert.equal(LoadBoard.leftSay(5, 1, 'Χ', 'left'), 'Άλλαξε στα διεθνή και βγήκε από τα εθνικά: Χ. 5 παλέτες της βγήκαν από φορτίο.');
  assert.equal(LoadBoard.leftSay(0, 0, ''), 'Άλλαξε στα διεθνή και βγήκε από τα εθνικά: μια παραγγελία.');
});

test('sync waits while he carries or types, and never overwrites a fact a write of his still carries', () => {
  let busy = true; const q = [];
  const lb = based(BASE(), { busy() { return busy; }, write(p, done) { q.push(done); } });
  const d = BASE(); d.orders[1][4] = false; lb.sync(d);
  assert.equal(lb.S.orders[1].sent, false, 'nothing moves under his hand');
  busy = false; lb.flushExt();
  assert.equal(lb.S.orders[1].sent, true);
  // his own unsend is on its way: a read that still says «sent» does not undo it on the screen
  const o2 = lb.S.orders[1]; assert.ok(lb.unsend(o2.id)); assert.equal(o2.sent, false);
  lb.sync(d); assert.equal(o2.sent, false);
  q.splice(0).forEach((done) => done(true));
});

test('a refused write goes back and says why, in the base\'s own words', () => {
  const q = [];
  const lb = based(BASE(), { write(p, done) { q.push(done); } });
  const o2 = lb.S.orders[1]; assert.ok(lb.send(o2.id));
  q.splice(0).forEach((done) => done(false, 'Η παραγγελία άλλαξε στον πίνακα από άλλον.'));
  assert.equal(o2.sent, false);
  assert.match(lb.ui.alerts[lb.ui.alerts.length - 1], /άλλαξε στον πίνακα από άλλον/);
});

test('a step back is a write of its own (after → before); refused, the act returns and it is said', () => {
  const q = [];
  const lb = based(BASE(), { write(p, done) { q.push([p, done]); } });
  const o2 = lb.S.orders[1]; assert.ok(lb.send(o2.id)); q.shift()[1](true);
  lb.undo();
  assert.equal(o2.sent, false);
  assert.equal(q.length, 1, 'the undo went to the base');
  const [p, done] = q.shift();
  assert.deepEqual([p.b['T:' + o2.id], p.a['T:' + o2.id]], ['1', '0'], 'it carries what the screen showed before it');
  done(false, 'Η παραγγελία άλλαξε στον πίνακα από άλλον.');
  assert.equal(o2.sent, true, 'the base kept the send: the screen says so');
  assert.equal(lb.ui.undo.length, 1); assert.equal(lb.ui.redo.length, 0); assert.equal(lb.ui.moves, 1);
  assert.match(lb.ui.alerts[lb.ui.alerts.length - 1], /αναίρεση/);
  lb.redo(); assert.equal(q.length, 0, 'nothing to bring forward'); lb.undo(); q.shift()[1](true);
  assert.equal(o2.sent, false); assert.equal(lb.ui.redo.length, 1);
});

test('an act the base refused after he had taken it back: its refused undo says nothing (it would name an act that never happened)', () => {
  const q = [];
  const lb = based(BASE(), { write(p, done) { q.push([p, done]); } });
  const o2 = lb.S.orders[1]; assert.ok(lb.send(o2.id)); lb.undo();
  assert.equal(q.length, 2, 'the act and its undo are both on their way');
  const n0 = lb.ui.alerts.length;
  q.shift()[1](false, 'Η παραγγελία άλλαξε στον πίνακα από άλλον.');
  q.shift()[1](false, 'Η παραγγελία άλλαξε στον πίνακα από άλλον.');
  assert.equal(o2.sent, false, 'the screen shows what the base holds');
  assert.equal(lb.ui.alerts.length, n0, 'nothing to say: he had already taken it back');
  assert.equal(lb.ui.undo.length, 0); assert.equal(lb.ui.redo.length, 0); assert.equal(lb.ui.moves, 0);
});

test('sync: pallets that left for a Weekly truck change the count, not «the order changed»', () => {
  const d0 = BASE(); d0.orders[0][3][0][4].tot = 10;
  const lb = based(d0);
  const d = BASE(); d.orders[0][3][0][4].tot = 10; d.orders[0][3][0][1] = 7; lb.sync(d);
  const s11 = lb.byDb(11); assert.equal(s11.n, 7); assert.equal(s11.was, 0);
  const d2 = BASE(); d2.orders[0][3][0][4].tot = 12; d2.orders[0][3][0][1] = 9; lb.sync(d2);
  assert.equal(s11.was, 7, 'the order itself grew: said');
  const d3 = BASE(); d3.orders[0][3][0][4].tot = 12; d3.orders[0][3][0][1] = 6; lb.sync(d3);
  assert.equal(s11.n, 6); assert.equal(s11.was, 7, 'then the Weekly took some: the change he has not seen yet is still marked');
});

// 126 (wave 4): a line without an order that the base holds comes back as a free line, under the key it already had
const FREE = () => { const d = BASE(); d.frames[0].items.push([901, 5, '07:30', { free: 'Trikala', loc: 7 }]); d.hours = { 'A|trikala': '07:30', 'K|larisa': '10:00' }; return d; };
test('126: a line without an order comes back from the base as a free line, with its place, its id and its hour', () => {
  const lb = based(FREE());
  const f = lb.S.frames[0], it = f.items.find((x) => x.free);
  assert.ok(it, 'free line drawn');
  assert.equal(it.place, 'Trikala'); assert.equal(it.n, 5); assert.equal(it.loc, 7); assert.equal(it.h, '07:30');
  assert.equal(lb.ui.fdb[it.key], 901, 'its point is known');
  assert.match(it.key, /^x[0-9]+$/, 'a key the base accepts');
  assert.deepEqual(lb.check(), []);
  assert.equal(lb.loose().length, 1, '«Χωρίς παραγγελία» counts it');
  assert.equal(lb.hint(f, it), '07:30', 'the base\'s last hour for the place');
  assert.equal(lb.ui.hmem['K|larisa'], '10:00');
});
test('126: a fresh read keeps the key of a free line; a line the base no longer holds leaves', () => {
  const lb = based(FREE());
  const k0 = lb.S.frames[0].items.find((x) => x.free).key;
  const d = FREE(); d.frames[0].items[1][1] = 3; lb.sync(d);
  const it = lb.S.frames[0].items.find((x) => x.free);
  assert.equal(it.key, k0, 'same key'); assert.equal(it.n, 3);
  const d2 = BASE(); lb.sync(d2);
  assert.equal(lb.S.frames[0].items.some((x) => x.free), false);
});
test('126: a typed free line carries its catalogue place (loc); a part moved to another load keeps it', () => {
  const lb = based(BASE());
  assert.ok(lb.addFreeDay('2026-12-09', 'Trikala', 6, 7));
  const f = lb.S.frames.find((x) => x.day === '2026-12-09'), it = f.items[0];
  assert.equal(it.loc, 7); assert.equal(lb.ui.fdb[it.key], undefined, 'not in the base yet');
assert.ok(lb.moveItem(f.id, it.key, { frame: lb.S.frames[0].id }));
  assert.equal(lb.S.frames[0].items.filter((x) => x.free).length, 1, 'moved whole into the other load');
  assert.deepEqual(lb.check(), []);
  lb.S.frames.forEach((g) => g.items.filter((x) => x.free).forEach((x) => assert.equal(x.loc, 7)));
});

// ops T1018: a load that left the screen whole comes back without its id of the base; the next read must know it, never draw it twice.
// `was` is the sheet's memory (modules/wn5_loads.js, seen): the ids a load of the base had on this screen
function emptied() { const q = [], d = BASE(); d.frames[0].truck = null; let was = [];
  const lb = based(d, { write(p, done) { q.push(done); }, was: () => was });
  const f = lb.S.frames[0]; was = [f.id];
  assert.ok(lb.moveItem(f.id, f.items[0].ship, { left: true, del: true })); assert.equal(lb.S.frames.length, 0);
  return { lb, q, d, id: f.id, took() { was = []; } }; }
const one = (lb, id) => { assert.deepEqual(lb.S.frames.map((f) => [f.id, f.db, lb.total(f)]), [[id, '501:ANODOS', 4]]); assert.deepEqual(lb.overs(), {}); assert.deepEqual(lb.check(), []); };
test('T1018: the base refused to empty a load: the next read finds it again, it is not drawn twice', () => {
  const { lb, q, d, id } = emptied(); q.shift()(false); assert.equal(lb.S.frames.length, 1);
  lb.sync(d); one(lb, id); lb.sync(d); one(lb, id);
});
test('T1018: a read that lands while the act waits for its answer does not bring the load back', () => {
  const { lb, q, d, id } = emptied(); lb.sync(d); assert.equal(lb.S.frames.length, 0, 'that write\'s answer decides it');
  q.shift()(false); lb.sync(d); one(lb, id);
});
test('T1018: taken back before the answer, and the act refused: still one load', () => {
  const { lb, q, d, id } = emptied(); lb.undo(); lb.sync(d); assert.equal(lb.S.frames.length, 1);
  q.shift()(false); q.shift()(false); lb.sync(d); one(lb, id);
});
test('T1018: the base took the load apart: a step back is a new load, never the old id', () => {
  const { lb, q, took } = emptied(); took(); q.shift()(true); lb.undo();
  const d2 = BASE(); d2.frames = []; lb.sync(d2); assert.equal(lb.S.frames.length, 1); assert.equal(lb.S.frames[0].db, undefined);
});
