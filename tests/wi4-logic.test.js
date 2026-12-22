// tests/wi4-logic.test.js — run: node --test tests/wi4-logic.test.js
// TECH_DESIGN §b (v2Decide) and §d (points, flags, day header, queue,
// keyboard, conflict data, presence pacing, menu sections). Zero dependencies.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const WI4 = require('../core/wi4-logic.js');

const T = '2026-10-06'; // a Tuesday
const add = (d, n) => { const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10) + n)); return t.toISOString().slice(0, 10); };
const codes = (r) => r.reasons.map((x) => x.code);
const reasonOf = (r, code) => r.reasons.find((x) => x.code === code);

// ─── load: node and browser ────────────────────────────────────────────
test('loads as a node module and as a browser global (only window.WI4)', () => {
  assert.strictEqual(typeof WI4.flags, 'function');
  assert.ok(Object.isFrozen(WI4));
  const ctx = { console };
  ctx.window = ctx;
  vm.createContext(ctx);
  const before = new Set(Object.keys(ctx));
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'core/wi4-logic.js'), 'utf8'), ctx, { filename: 'core/wi4-logic.js' });
  assert.deepStrictEqual(Object.keys(ctx).filter((k) => !before.has(k)), ['WI4']);
  assert.strictEqual(typeof ctx.WI4.queue, 'function');
  assert.strictEqual(ctx.WI4.__wi4Placeholder, undefined, 'the WP0 placeholder marker must be gone');
});

// ─── §b v2Decide ───────────────────────────────────────────────────────
test('v2Decide: the nine cases of §b', () => {
  const d = (flag, extra) => WI4.v2Decide(Object.assign({ flag, pilot: ['pilotuser'], user: 'someone' }, extra));
  assert.strictEqual(d('off', { optIn: '1' }), 'old');
  assert.strictEqual(d('off', { user: 'pilotuser' }), 'old');
  assert.strictEqual(d(true, { optIn: '1' }), 'old');
  assert.strictEqual(d('pilot', { optIn: '1' }), 'v4');
  assert.strictEqual(d('pilot', {}), 'old');
  assert.strictEqual(d('pilot', { user: 'pilotuser' }), 'v4');
  assert.strictEqual(d('pilot', { user: 'pilotuser', optIn: '0' }), 'old');
  assert.strictEqual(d('on', { optIn: '0' }), 'old');
  assert.strictEqual(d('on', {}), 'v4');
});

test('v2Decide / normFlag: anything unknown is \'off\' (principle 5)', () => {
  for (const bad of [undefined, null, true, false, 'On', 'pilott', 1, {}]) {
    assert.strictEqual(WI4.normFlag(bad), 'off', String(bad));
    assert.strictEqual(WI4.v2Decide({ flag: bad, optIn: '1', pilot: ['u'], user: 'u' }), 'old');
  }
  assert.strictEqual(WI4.normFlag('pilot'), 'pilot');
  assert.strictEqual(WI4.normFlag('on'), 'on');
  assert.strictEqual(WI4.v2Decide(), 'old');
  // An empty user never matches a pilot list that contains ''.
  assert.strictEqual(WI4.v2Decide({ flag: 'pilot', pilot: [''], user: '' }), 'old');
});

// ─── §d.1 points ───────────────────────────────────────────────────────
const stops = (n) => Array.from({ length: n }, (_, i) => ({ n: i + 1, label: 'Πελάτης ' + (i + 1), place: 'Τόπος ' + (i + 1), pallets: i + 1, done: false }));

test('points: 1, 2, 3 stops at 207px all show; a single stop has no badge', () => {
  const one = WI4.points(stops(1), 207);
  assert.strictEqual(one.shown.length, 1);
  assert.strictEqual(one.shown[0].badge, null);
  assert.strictEqual(one.more, null);
  const two = WI4.points(stops(2), 207);
  assert.deepStrictEqual(two.shown.map((s) => s.badge), [1, 2]);
  const three = WI4.points(stops(3), 207);
  assert.strictEqual(three.shown.length, 3);
  assert.strictEqual(three.more, null);
});

test('points: 4 stops — all from 248px; below it the largest k that fits WITH the chip', () => {
  assert.strictEqual(WI4.points(stops(4), 248).shown.length, 4);
  // With the opts of §d.1 (min 56, gap 8, chip 34) 3 points + «+1» need
  // 3·56 + 3·8 + 34 = 226px. So at 207px and at 200px the rule shows 2 + «+2».
  // The §d.1 prose estimated «3 + +1» there; the arithmetic of its own rule
  // (and Figma 1097:2895, five stops at 207px = 2 + «+3») says 2. Reported.
  for (const w of [207, 200]) {
    const r = WI4.points(stops(4), w);
    assert.strictEqual(r.shown.length, 2, `at ${w}px`);
    assert.deepStrictEqual({ count: r.more.count, pallets: r.more.pallets }, { count: 2, pallets: 3 + 4 });
  }
  const r226 = WI4.points(stops(4), 226);
  assert.strictEqual(r226.shown.length, 3);
  assert.strictEqual(r226.more.count, 1);
  assert.strictEqual(r226.more.pallets, 4);
});

test('points: 5 and 9 stops — first 3 + «+(n−3)», shrunk when 3 + chip do not fit', () => {
  const five = WI4.points(stops(5), 226);
  assert.strictEqual(five.shown.length, 3);
  assert.strictEqual(five.more.count, 2);
  assert.strictEqual(five.more.pallets, 4 + 5);
  const nine = WI4.points(stops(9), 400);
  assert.strictEqual(nine.shown.length, 3, 'never more than 3 for 5+ stops, even with room');
  assert.strictEqual(nine.more.count, 6);
  assert.strictEqual(nine.more.pallets, 4 + 5 + 6 + 7 + 8 + 9);
  const fig = WI4.points(stops(5), 207);  // Figma 1097:2895: «1 · 2 · +3»
  assert.strictEqual(fig.shown.length, 2);
  assert.strictEqual(fig.more.count, 3);
  assert.match(fig.more.title, /Πελάτης 3 · Τόπος 3\nΠελάτης 4 · Τόπος 4\nΠελάτης 5 · Τόπος 5/);
  // Never zero points: at least the first stop, even in a tiny column.
  const tiny = WI4.points(stops(9), 60);
  assert.strictEqual(tiny.shown.length, 1);
  assert.strictEqual(tiny.more.count, 8);
});

// Day dividers (owner 2/11): #616 = Wed, Wed, Thu → a divider before point 3.
const dayed = (days) => stops(days.length).map((s, i) => Object.assign(s, { day: days[i] }));
test('points: brk on the first stop of another day; the fit is unchanged (the divider has no width)', () => {
  const r = WI4.points(dayed(['2026-11-04', '2026-11-04', '2026-11-05']), 400);
  assert.deepStrictEqual(r.shown.map((s) => s.brk), [null, null, '2026-11-05']);
  assert.strictEqual(r.more, null);
  // 3·56 + 2·8 = 184: all three still show, the third point is not pushed behind «+1».
  assert.strictEqual(WI4.points(dayed(['2026-11-04', '2026-11-04', '2026-11-05']), 184).shown.length, 3);
  const tight = WI4.points(dayed(['2026-11-04', '2026-11-04', '2026-11-05']), 183);
  assert.strictEqual(tight.shown.length, 2);
  // The new day is the first hidden stop: the divider line stands on the chip.
  assert.deepStrictEqual(tight.more.brk, { day: '2026-11-05', edge: true });
  // One day only, or no days at all: no divider, the old fit unchanged.
  assert.deepStrictEqual(WI4.points(dayed(['2026-11-04', '2026-11-04', '2026-11-04']), 184).shown.map((s) => s.brk), [null, null, null]);
  assert.strictEqual(WI4.points(stops(3), 184).shown.length, 3);
});
test('points: an EARLIER day also breaks; day0 = the row\'s day names a first stop on another day (#618)', () => {
  const r = WI4.points(dayed(['2026-11-03', '2026-11-02']), 400);
  assert.deepStrictEqual(r.shown.map((s) => [s.n, s.brk]), [[1, null], [2, '2026-11-02']]);
  // #618 as the board draws it: sorted by date (Mon, Tue) on a row that sits on Tuesday.
  const b = WI4.points(dayed(['2026-11-02', '2026-11-03']), 400, { day0: '2026-11-03' });
  assert.deepStrictEqual(b.shown.map((s) => s.brk), ['2026-11-02', '2026-11-03']);
  // #616 on its own day: day0 changes nothing.
  const c = WI4.points(dayed(['2026-11-04', '2026-11-04', '2026-11-05']), 400, { day0: '2026-11-04' });
  assert.deepStrictEqual(c.shown.map((s) => s.brk), [null, null, '2026-11-05']);
});
test('points: a new day inside the fold is told by the chip, without the divider line', () => {
  const r = WI4.points(dayed(['2026-10-09', '2026-10-09', '2026-10-09', '2026-10-09', '2026-10-10']), 226);
  assert.strictEqual(r.shown.length, 3);
  assert.ok(r.shown.every((s) => !s.brk));
  assert.deepStrictEqual(r.more.brk, { day: '2026-10-10', edge: false });
  // A stop without a day neither breaks nor resets: the day before it carries on.
  const gap = WI4.points(dayed(['2026-11-04', '', '2026-11-04', '2026-11-05']), 400);
  assert.deepStrictEqual(gap.shown.map((s) => s.brk), [null, null, null, '2026-11-05']);
});

test('points: places hide when a point keeps less than badge + 46px', () => {
  // 3 stops at 186px: all fit (184), each point gets (186−16)/3 = 56.7px,
  // 56.7 − 12 < 46 → the place hides, the label keeps the width.
  const tight = WI4.points(stops(3), 186);
  assert.strictEqual(tight.shown.length, 3);
  assert.strictEqual(tight.hidePlace, true);
  // 4 stops at 170px: 2 + «+2», each point (170 − 8 − 8 − 34)/2 = 60px → room
  // for the place (60 − 12 = 48 ≥ 46). The §d.1 case list expected hidden
  // places here; under its own rule they show. Reported with the 3+«+1» case.
  const r170 = WI4.points(stops(4), 170);
  assert.strictEqual(r170.shown.length, 2);
  assert.strictEqual(r170.hidePlace, false);
  assert.strictEqual(WI4.points(stops(2), 207).hidePlace, false);
});

test('points: no double tick on a single loading with a date tick; ticks on two done stops; delay kept', () => {
  const single = [{ n: 1, label: 'Α', place: 'Χ', pallets: 33, done: true }];
  assert.strictEqual(WI4.points(single, 207, { dateTick: true }).shown[0].tick, false);
  assert.strictEqual(WI4.points(single, 207, { dateTick: false }).shown[0].tick, true);
  const two = [{ n: 1, label: 'Α', done: true }, { n: 2, label: 'Β', done: true }];
  assert.deepStrictEqual(WI4.points(two, 207, { dateTick: true }).shown.map((s) => s.tick), [true, true]);
  const delayed = [{ n: 1, label: 'Α', done: false, delayH: 4 }, { n: 2, label: 'Β', done: false }];
  assert.strictEqual(WI4.points(delayed, 207).shown[0].delayH, 4);
});

test('points: an unmeasured width never shrinks on a guess', () => {
  assert.strictEqual(WI4.points(stops(4), 0).shown.length, 4);
  assert.strictEqual(WI4.points(stops(4), NaN).hidePlace, false);
  assert.strictEqual(WI4.points(stops(7), undefined).shown.length, 3);
  assert.deepStrictEqual(WI4.points([], 207), { shown: [], more: null, hidePlace: false });
});

// ─── §d.2 flags ────────────────────────────────────────────────────────
const exp = (o) => Object.assign({ kind: 'export', saved: true, partner: false, hasReturn: true, pallets: 20 }, o);
const OFFS = [-1, 0, 1, 2, 3, 6];

test('NO_TRUCK: red up to tomorrow (past included), amber beyond — never silent', () => {
  const want = { '-1': 'red', 0: 'red', 1: 'red', 2: 'amber', 3: 'amber', 6: 'amber' };
  for (const k of OFFS) {
    const r = WI4.flags(exp({ saved: false, loadDate: add(T, k) }), T);
    assert.strictEqual(reasonOf(r, 'NO_TRUCK').level, want[k], `today${k >= 0 ? '+' : ''}${k}`);
    assert.strictEqual(reasonOf(r, 'NO_TRUCK').text, 'χωρίς φορτηγό');
    assert.strictEqual(reasonOf(r, 'NO_TRUCK').act, 'assign');
  }
  assert.strictEqual(reasonOf(WI4.flags(exp({ saved: false }), T), 'NO_TRUCK').level, 'red', 'no loading date = red');
  // An own import without a truck is a truck row too.
  assert.ok(codes(WI4.flags({ kind: 'import', saved: false, partner: false, loadDate: add(T, 6) }, T)).includes('NO_TRUCK'));
  // A partner is an assignment; sub-rows never carry one.
  assert.ok(!codes(WI4.flags(exp({ saved: false, partner: true, loadDate: T }), T)).includes('NO_TRUCK'));
  for (const kind of ['leg', 'split', 'relay']) assert.ok(!codes(WI4.flags({ kind, saved: false, loadDate: T }, T)).includes('NO_TRUCK'), kind);
});

test('NO_TRUCK on an executing row with no truck still flags', () => {
  const r = WI4.flags(exp({ saved: false, executing: true, loadDate: add(T, -2) }), T);
  assert.strictEqual(r.level, 'red');
  assert.ok(codes(r).includes('NO_TRUCK'));
});

test('EMPTY_RETURN: nothing while R > today+2, amber R−2…R, red after R', () => {
  const want = { '-1': null, 0: 'amber', 1: 'amber', 2: 'amber', 3: null, 6: null }; // keyed by R − today, negated below
  for (const k of [-1, 0, 1, 2, 3, 6]) {
    // R = today + k: today − R = −k.
    const r = WI4.flags(exp({ hasReturn: false, returnDate: add(T, k), returnPlace: 'Τόπος, CZ' }), T);
    const er = reasonOf(r, 'EMPTY_RETURN');
    const expected = k < 0 ? 'red' : want[k];
    assert.strictEqual(er ? er.level : null, expected, `R = today${k >= 0 ? '+' : ''}${k}`);
  }
  const past = reasonOf(WI4.flags(exp({ hasReturn: false, returnDate: add(T, -3), returnPlace: 'Τόπος, CZ' }), T), 'EMPTY_RETURN');
  assert.strictEqual(past.text, 'κενό γύρισμα · από Σάβ 3/10 · Τόπος, CZ');
  assert.strictEqual(past.age, 3);
  assert.strictEqual(past.act, 'newImport');
  assert.strictEqual(reasonOf(WI4.flags(exp({ hasReturn: false }), T), 'EMPTY_RETURN').level, 'amber', 'no R = amber');
});

test('EMPTY_RETURN: a partner row never gets it; an import never gets it', () => {
  for (const k of OFFS) assert.ok(!codes(WI4.flags(exp({ partner: true, saved: false, hasReturn: false, returnDate: add(T, k), loadDate: add(T, 9) }), T)).includes('EMPTY_RETURN'));
  assert.ok(!codes(WI4.flags({ kind: 'import', saved: true, hasReturn: false, returnDate: add(T, -2) }, T)).includes('EMPTY_RETURN'));
});

// Owner 11/10 21:20: Weekly Intl carries NO national work. A leg without
// carrier, a missing national load, an unread national read and a VS date
// pair (DATE_MISMATCH, obsolete under the one synchronized VS date) raise no
// reason here — national work lives on Weekly National. These guard against
// reintroduction: the facts that USED to raise them are fed in on purpose.
const NAT_CODES = ['NAT_NO_CARRIER', 'NAT_MISSING', 'NAT_UNKNOWN', 'DATE_MISMATCH'];
const vsFacts = (o) => exp(Object.assign({
  natState: 'ok', natLegs: [{ side: 'to', date: T, carrier: false }, { side: 'from', date: add(T, -1), carrier: false, missing: true }],
  vsCdDate: add(T, 3), natDelDate: add(T, 1), natLoadDate: add(T, 4),
}, o));

test('no national reason on Weekly Intl: legs without carrier / missing / a VS date pair emit none of the four codes', () => {
  for (const k of OFFS) {
    const r = WI4.flags(vsFacts({ natLegs: [{ side: 'to', date: add(T, k), carrier: false }, { side: 'from', date: add(T, k), carrier: false, missing: true }] }), T);
    assert.deepStrictEqual(codes(r).filter((c) => NAT_CODES.includes(c)), [], `today${k >= 0 ? '+' : ''}${k}`);
    assert.strictEqual(r.level, null, 'a clean VS row with national gaps is not intl work');
  }
  for (const kind of ['export', 'import']) {
    const r = WI4.flags(vsFacts({ kind, natState: 'err' }), T);
    assert.deepStrictEqual(codes(r), [], kind + ': no reason at all');
  }
  assert.deepStrictEqual(WI4.items(vsFacts(), T, { key: 'recA1234567' }), [], 'no queue item');
});

test('sourceReasons: the national read is never a source; one SOURCE_UNKNOWN per failed source', () => {
  assert.deepStrictEqual(WI4.sourceReasons({ natState: 'err' }), []);
  assert.deepStrictEqual(WI4.sourceReasons({ natState: 'loading' }), []);
  const all = WI4.sourceReasons({ natState: 'err', crossWeekOk: false, relayState: 'err', stockState: 'failed' });
  assert.deepStrictEqual(all.map((r) => [r.code, r.source]), [['SOURCE_UNKNOWN', 'crossWeek'], ['SOURCE_UNKNOWN', 'relay'], ['SOURCE_UNKNOWN', 'stock']]);
  assert.strictEqual(all[0].text, 'Δεν φορτώθηκε: φορτώσεις W+1 — δεν σημαίνει ότι δεν υπάρχουν');
  assert.ok(all.every((r) => r.act === 'retry'));
  assert.deepStrictEqual(WI4.sourceReasons({ crossWeekOk: true, relayState: 'ok', stockState: 'ok' }), []);
});

test('TEXT / ACT / GROUP / PLURAL hold no national key', () => {
  for (const c of NAT_CODES) {
    assert.ok(!(c in WI4.TEXT), 'TEXT.' + c);
    assert.ok(!(c in WI4.ACT), 'ACT.' + c);
    assert.ok(!(c in WI4.GROUP), 'GROUP.' + c);
  }
  for (const k of ['natNoCarrier', 'natMissing']) assert.ok(!(k in WI4.PLURAL), 'PLURAL.' + k);
  assert.ok(!Object.values(WI4.ACT).some((a) => a === 'national' || a === 'date'), 'no queue act opens Weekly National or a VS date');
});

test('the amber reasons: OVER_33 (33 allowed), SAME_DAY, LATE', () => {
  assert.ok(!codes(WI4.flags(exp({ pallets: 33 }), T)).includes('OVER_33'));
  assert.strictEqual(reasonOf(WI4.flags(exp({ pallets: 34 }), T), 'OVER_33').text, 'πάνω από 33π');
  const sd = reasonOf(WI4.flags(exp({ sameDayClash: 'Ίδιο φορτηγό σε δύο φορτώσεις την ίδια μέρα' }), T), 'SAME_DAY');
  assert.strictEqual(sd.text, 'Ίδιο φορτηγό σε δύο φορτώσεις την ίδια μέρα');
  assert.strictEqual(reasonOf(WI4.flags(exp({ late: true }), T), 'LATE').level, 'amber');
  for (const c of ['OVER_33', 'SAME_DAY', 'LATE']) assert.strictEqual(WI4.GROUP[c] || 'look', 'look');
});

test('PALLETS_UNKNOWN: near 33 with an unwritten member is a look; over 33 stays OVER_33; nothing written at all says nothing', () => {
  const pu = reasonOf(WI4.flags(exp({ pallets: 30, palletsUnknown: 1 }), T), 'PALLETS_UNKNOWN');
  assert.ok(pu && pu.level === 'amber' && pu.act === 'open' && pu.text === 'παλέτες χωρίς καταγραφή', JSON.stringify(pu));
  assert.deepStrictEqual(codes(WI4.flags(exp({ pallets: 34, palletsUnknown: 1 }), T)).filter((c) => /33|PALLETS/.test(c)), ['OVER_33'], 'over 33 even with a gap');
  assert.ok(!codes(WI4.flags(exp({ pallets: 20, palletsUnknown: 1 }), T)).includes('PALLETS_UNKNOWN'), 'far from 33: the cell says «N+?», no flag');
  assert.ok(!codes(WI4.flags(exp({ pallets: null, palletsUnknown: 2 }), T)).includes('PALLETS_UNKNOWN'), 'all unknown: «—» in the cell, no number to judge');
});

test('OVER_33 / PALLETS_UNKNOWN follow the load\'s capacity by pallet type (palCap, core/load-plan.js, owner 17/11)', () => {
  // 26 industrial: 27 is over, said with ITS number; 26 is full, not over
  assert.strictEqual(reasonOf(WI4.flags(exp({ pallets: 27, palCap: 26 }), T), 'OVER_33').text, 'πάνω από 26π');
  assert.ok(!codes(WI4.flags(exp({ pallets: 26, palCap: 26 }), T)).includes('OVER_33'));
  // near the capacity with a gap: within 5 of it
  assert.ok(codes(WI4.flags(exp({ pallets: 21, palletsUnknown: 1, palCap: 26 }), T)).includes('PALLETS_UNKNOWN'));
  assert.ok(!codes(WI4.flags(exp({ pallets: 20, palletsUnknown: 1, palCap: 26 }), T)).includes('PALLETS_UNKNOWN'));
  // no palCap = the euro capacity of LoadPlan (33), never a number of this file's own
  assert.strictEqual(reasonOf(WI4.flags(exp({ pallets: 34 }), T), 'OVER_33').text, 'πάνω από ' + require('../core/load-plan.js').capacity({}) + 'π');
  assert.doesNotMatch(fs.readFileSync(path.join(__dirname, '../core/wi4-logic.js'), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n'), /\b33\b/, 'no 33 in the code');
});

test('MATCH_UNREAD: a matched import outside the week is an amber look, never an open slot', () => {
  const r = reasonOf(WI4.flags({ kind: 'import', saved: true, matchUnread: true, loadDate: add(T, 1) }, T), 'MATCH_UNREAD');
  assert.ok(r && r.level === 'amber' && r.act === 'open' && r.text === 'εισαγωγή εκτός προβολής', JSON.stringify(r));
});

test('PREORDER follows preorderLevel; SAVE_FAILED is red', () => {
  assert.strictEqual(reasonOf(WI4.flags(exp({ preorder: { level: 'red' } }), T), 'PREORDER').level, 'red');
  assert.strictEqual(reasonOf(WI4.flags(exp({ preorder: { level: 'amber' } }), T), 'PREORDER').level, 'amber');
  assert.ok(!codes(WI4.flags(exp({ preorder: { level: 'normal' } }), T)).includes('PREORDER'));
  const sf = reasonOf(WI4.flags(exp({ syncErr: 'Save failed' }), T), 'SAVE_FAILED');
  assert.strictEqual(sf.level, 'red');
  assert.strictEqual(sf.text, 'δεν αποθηκεύτηκε');
});

test('RELAY_NO_DRIVER: a local relay without a driver — red up to tomorrow, amber beyond, never silent', () => {
  const rel = (o) => Object.assign({ kind: 'relay', relayNoDriver: true, loadDate: T }, o);
  assert.strictEqual(reasonOf(WI4.flags(rel({}), T), 'RELAY_NO_DRIVER').level, 'red');
  assert.strictEqual(reasonOf(WI4.flags(rel({ loadDate: add(T, 1) }), T), 'RELAY_NO_DRIVER').level, 'red');
  assert.strictEqual(reasonOf(WI4.flags(rel({ loadDate: add(T, 4) }), T), 'RELAY_NO_DRIVER').level, 'amber');
  assert.strictEqual(reasonOf(WI4.flags(rel({ loadDate: '' }), T), 'RELAY_NO_DRIVER').level, 'red', 'no date is never «plenty of time»');
  assert.deepStrictEqual(WI4.flags(rel({ relayNoDriver: false }), T), { level: null, reasons: [] }, 'a relay with a driver says nothing');
  assert.ok(!codes(WI4.flags(exp({ relayNoDriver: true }), T)).includes('RELAY_NO_DRIVER'), 'only relay facts carry it');
  assert.strictEqual(reasonOf(WI4.flags(rel({ syncErr: 'δεν επιβεβαιώθηκε' }), T), 'SAVE_FAILED').level, 'red', 'a relay save error is SAVE_FAILED');
  const day = [exp({}), rel({})];
  const c = WI4.dayCounts(day, T);
  assert.strictEqual(c.trucks, 1, 'a relay is not a truck');
  assert.strictEqual(c.byCode.RELAY_NO_DRIVER, 1);
  const it = WI4.items(rel({}), T, { key: 'recA1234567' })[0];
  assert.strictEqual(it.group, 'stop');
  assert.strictEqual(it.act, 'relay');
});

test('ACT: one action name per reason, the names WI4Actions._queueAct switches on', () => {
  const known = ['assign', 'newImport', 'retry', 'open', 'convert', 'pieces', 'lot', 'relay'];
  for (const [code, act] of Object.entries(WI4.ACT)) assert.ok(known.includes(act), `${code} → «${act}» has no case in _queueAct`);
  const src = fs.readFileSync(path.join(ROOT, 'modules/wi4_actions.js'), 'utf8');
  for (const act of new Set(Object.values(WI4.ACT))) assert.match(src, new RegExp(`case '${act}'`), `_queueAct has no case '${act}'`);
});

test('two reasons → the worst wins; a clean row has level null', () => {
  const r = WI4.flags(exp({ pallets: 34, saved: false, loadDate: T }), T);
  assert.deepStrictEqual(codes(r).sort(), ['NO_TRUCK', 'OVER_33']);
  assert.strictEqual(r.level, 'red');
  const a = WI4.flags(exp({ pallets: 34, late: true }), T);
  assert.strictEqual(a.level, 'amber');
  assert.deepStrictEqual(WI4.flags(exp({}), T), { level: null, reasons: [] });
});

// ─── §d.3 plurals, day header ──────────────────────────────────────────
test('plural: n=1 and n=2 for every key', () => {
  const want = {
    truck: ['1 φορτηγό', '2 φορτηγά'], load: ['1 φορτίο', '2 φορτία'],
    emptyReturn: ['1 κενό γύρισμα', '2 κενά γυρίσματα'],
    pending: ['1 εκκρεμές', '2 εκκρεμή'], urgent: ['1 επείγον', '2 επείγοντα'], day: ['1 ημέρα', '2 ημέρες'],
    relayNoDriver: ['1 τοπική χωρίς οδηγό', '2 τοπικές χωρίς οδηγό'],
  };
  assert.deepStrictEqual(Object.keys(WI4.PLURAL).sort(), Object.keys(want).sort());
  for (const [k, [one, two]] of Object.entries(want)) {
    assert.strictEqual(WI4.plural(1, k), one);
    assert.strictEqual(WI4.plural(2, k), two);
  }
  assert.throws(() => WI4.plural(2, 'nope'), /unknown key/);
});

test('dayCounts + dayText: both parenthesis forms; national legs say nothing', () => {
  // Figma: «4 φορτηγά · 2 κενά γυρίσματα (1 από σήμερα)».
  const day = [
    exp({ hasReturn: false, returnDate: T }),
    exp({ hasReturn: false, returnDate: add(T, -3) }),
    exp({}), { kind: 'import', saved: true, partner: false },
    { kind: 'relay', saved: true },
  ];
  const c = WI4.dayCounts(day, T);
  assert.deepStrictEqual(c, { trucks: 4, byCode: { EMPTY_RETURN: 2 }, todayEmpty: 1, emptyOldest: 3 });
  assert.strictEqual(WI4.dayText(c), '4 φορτηγά · 2 κενά γυρίσματα (1 από σήμερα)');
  // «(N ημέρες)» with the oldest gap when none starts today.
  // A VS row with a leg without carrier counts as a truck, never as a reason
  // (owner 11/10 21:20).
  const c2 = WI4.dayCounts([exp({ hasReturn: false, returnDate: add(T, -3) }), vsFacts()], T);
  assert.strictEqual(WI4.dayText(c2), '2 φορτηγά · 1 κενό γύρισμα (3 ημέρες)');
  const c3 = WI4.dayCounts([exp({ hasReturn: false, returnDate: add(T, -1) })], T);
  assert.strictEqual(WI4.dayText(c3), '1 φορτηγό · 1 κενό γύρισμα (1 ημέρα)');
  // No parenthesis when every gap is still ahead.
  assert.strictEqual(WI4.dayText(WI4.dayCounts([exp({ hasReturn: false, returnDate: add(T, 2) })], T)), '1 φορτηγό · 1 κενό γύρισμα');
  // NO_TRUCK is counted in words, never dropped from the header.
  assert.strictEqual(WI4.dayText(WI4.dayCounts([exp({ saved: false, loadDate: T })], T)), '1 φορτηγό · 1 χωρίς φορτηγό');
  // No national words, whatever the national read did (a stale caller's
  // second argument is ignored).
  for (const st of ['ok', 'err', 'loading']) {
    const t = WI4.dayText(WI4.dayCounts([vsFacts({ natState: st }), vsFacts({ kind: 'import', natState: st })], T), { natState: st });
    assert.doesNotMatch(t, /εθνικ|μεταφορέα/, st);
    assert.strictEqual(t, '2 φορτηγά', st);
  }
  assert.strictEqual(WI4.dayText({ trucks: 0, byCode: {} }), '0 φορτηγά');
});

// ─── §d.3 queue — 10 scenarios (PLAN Φ3) ───────────────────────────────
const it = (code, level, date, key, extra) => Object.assign({ code, level, date, key, group: WI4.GROUP[code] || 'look' }, extra || {});
const order = (list) => WI4.queue(list, T).map((x) => `${x.code}:${x.key}`);

test('queue 1: red before amber', () => {
  assert.deepStrictEqual(order([it('NO_TRUCK', 'amber', add(T, 3), 'a'), it('LATE', 'red', add(T, 5), 'b')]), ['LATE:b', 'NO_TRUCK:a']);
});
test('queue 2: inside a level, stop → cost → look', () => {
  assert.deepStrictEqual(order([it('OVER_33', 'amber', T, 'a'), it('EMPTY_RETURN', 'amber', T, 'b', { age: 0 }), it('NO_TRUCK', 'amber', add(T, 4), 'c')]),
    ['NO_TRUCK:c', 'EMPTY_RETURN:b', 'OVER_33:a']);
});
test('queue 3: stop — nearest loading first', () => {
  assert.deepStrictEqual(order([it('NO_TRUCK', 'red', add(T, 1), 'a'), it('SAVE_FAILED', 'red', T, 'z'), it('NO_TRUCK', 'red', add(T, -1), 'b')]),
    ['NO_TRUCK:b', 'SAVE_FAILED:z', 'NO_TRUCK:a']);
});
test('queue 4: cost — oldest gap first', () => {
  assert.deepStrictEqual(order([it('EMPTY_RETURN', 'red', add(T, -1), 'a', { age: 1 }), it('EMPTY_RETURN', 'red', add(T, -4), 'b', { age: 4 }), it('STOCK_LATE', 'red', add(T, -2), 'c')]),
    ['EMPTY_RETURN:b', 'STOCK_LATE:c', 'EMPTY_RETURN:a']);
});
test('queue 5: look — by date', () => {
  assert.deepStrictEqual(order([it('LATE', 'amber', add(T, 2), 'a'), it('SAME_DAY', 'amber', T, 'b'), it('OVER_33', 'amber', add(T, 1), 'c')]),
    ['SAME_DAY:b', 'OVER_33:c', 'LATE:a']);
});
test('queue 6: ties break by key (order id), never by fetch order', () => {
  const a = [it('NO_TRUCK', 'red', T, 'recB'), it('NO_TRUCK', 'red', T, 'recA'), it('NO_TRUCK', 'red', T, 'recC')];
  const want = ['NO_TRUCK:recA', 'NO_TRUCK:recB', 'NO_TRUCK:recC'];
  assert.deepStrictEqual(order(a), want);
  assert.deepStrictEqual(order(a.slice().reverse()), want);
});
test('queue 7: a stop item without a date comes first (unknown ≠ plenty of time)', () => {
  assert.deepStrictEqual(order([it('NO_TRUCK', 'red', T, 'a'), it('NO_TRUCK', 'red', null, 'b')]), ['NO_TRUCK:b', 'NO_TRUCK:a']);
});
test('queue 8: items without a level are dropped', () => {
  assert.deepStrictEqual(order([it('LATE', null, T, 'a'), it('LATE', 'amber', T, 'b'), null]), ['LATE:b']);
});
test('queue 9: an unknown code is «look»; an explicit group wins; unknown sources sit with the looks', () => {
  const src = WI4.sourceReasons({ natState: 'err', crossWeekOk: false, relayState: 'err' }).map((r, i) => Object.assign({}, r, { key: 'src' + i }));
  assert.deepStrictEqual(order([it('NEXT_WEEK', 'amber', T, 'n', { group: undefined }), it('STOCK_LOOSE', 'amber', T, 'm', { group: 'cost' }), ...src, it('NO_TRUCK', 'amber', add(T, 5), 'x')]),
    ['NO_TRUCK:x', 'STOCK_LOOSE:m', 'SOURCE_UNKNOWN:src0', 'SOURCE_UNKNOWN:src1', 'NEXT_WEEK:n']);
});
test('queue 10: a full board — fixed order whatever the input order, input untouched', () => {
  const board = [
    it('OVER_33', 'amber', add(T, 2), 'r5'), it('EMPTY_RETURN', 'amber', add(T, 1), 'r4', { age: 0 }),
    it('NO_TRUCK', 'red', add(T, 1), 'r2'), it('PREORDER', 'red', T, 'r9'),
    it('EMPTY_RETURN', 'red', add(T, -2), 'r3', { age: 2 }), it('NO_TRUCK', 'amber', add(T, 4), 'r6'),
    it('RELAY_NO_DRIVER', 'red', T, 'r1'), it('LATE', 'amber', T, 'r7'),
  ];
  const want = ['RELAY_NO_DRIVER:r1', 'NO_TRUCK:r2', 'EMPTY_RETURN:r3', 'PREORDER:r9', 'NO_TRUCK:r6', 'EMPTY_RETURN:r4', 'LATE:r7', 'OVER_33:r5'];
  const snapshot = JSON.stringify(board);
  assert.deepStrictEqual(order(board), want);
  assert.deepStrictEqual(order(board.slice().reverse()), want);
  assert.deepStrictEqual(order([...board.slice(3), ...board.slice(0, 3)]), want);
  assert.strictEqual(JSON.stringify(board), snapshot, 'queue must not mutate its input');
});

test('items: one queue item per reason, keyed by order id; a day\'s counts equal its items', () => {
  const day = [
    { f: exp({ saved: false, loadDate: T, pallets: 34 }), key: 'recA1234567', rowKey: 1 },
    { f: exp({ hasReturn: false, returnDate: add(T, -1) }), key: 'recB1234567', rowKey: 2 },
    // A VS row with national gaps adds its intl reason only (LATE), to both.
    { f: vsFacts({ late: true, delDate: add(T, 3) }), key: 'recC1234567', rowKey: 3 },
  ];
  const all = day.flatMap((d) => WI4.items(d.f, T, { key: d.key, rowKey: d.rowKey }));
  const c = WI4.dayCounts(day.map((d) => d.f), T);
  const total = Object.values(c.byCode).reduce((s, n) => s + n, 0);
  assert.strictEqual(all.length, total, 'day header totals = queue items of the day');
  assert.ok(all.every((x) => x.key && x.group));
  assert.deepStrictEqual(WI4.items(day[0].f, T, { key: 'recA1234567', rowKey: 1 }).map((x) => [x.code, x.group, x.key, x.rowKey]),
    [['NO_TRUCK', 'stop', 'recA1234567', 1], ['OVER_33', 'look', 'recA1234567', 1]]);
});

// ─── §d.3 no auto-collapse, openDay ───────────────────────────────────
// Owner 12/10: every day is open by default; only the user closes one. The
// rule that decided a «clean» day folds by itself is gone, not just unused —
// a leftover export would invite the next change to call it again.
test('no auto-collapse rule: WI4 has no collapsible', () => {
  assert.strictEqual(WI4.collapsible, undefined);
});

test('openDay: the first day holding a red reason, else today', () => {
  const days = [
    { date: add(T, 2), facts: [exp({ saved: false, loadDate: add(T, 1) })] },
    { date: add(T, -1), facts: [exp({ pallets: 40 })] },
    { date: add(T, 1), facts: [exp({ syncErr: 'x' })] },
  ];
  assert.strictEqual(WI4.openDay(days, T), add(T, 1));
  assert.strictEqual(WI4.openDay([{ date: add(T, -1), facts: [exp({ late: true })] }], T), T);
  assert.strictEqual(WI4.openDay([], T), T);
});

// ─── §d.4 keyboard ─────────────────────────────────────────────────────
const ST = { menuOpen: false, panelOpen: false, popoverOpen: false, dialogOpen: false, datePanelOpen: false, modalOpen: false, paletteOpen: false, onPage: true, rootPresent: true, hasFocusRow: true };
const ka = (ev, st) => WI4.keyAction(Object.assign({ shift: false, ctrl: false, meta: false, alt: false, targetTag: 'DIV', editable: false }, ev), Object.assign({}, ST, st));

test('keyAction: each key by code, Latin or Greek layout alike', () => {
  const map = [
    ['ArrowUp', 'ArrowUp', 'ArrowUp', 'rowPrev'], ['ArrowDown', 'ArrowDown', 'ArrowDown', 'rowNext'],
    ['Enter', 'Enter', 'Enter', 'menu'], ['KeyA', 'a', 'α', 'assign'], ['KeyD', 'd', 'δ', 'date'],
    ['KeyP', 'p', 'π', 'print'], ['KeyN', 'n', 'ν', 'newImport'], ['KeyO', 'o', 'ο', 'open'],
    ['KeyQ', 'q', ';', 'queueNext'], ['Slash', '/', '/', 'search'], ['Escape', 'Escape', 'Escape', 'escape'],
  ];
  for (const [code, latin, greek, action] of map) {
    assert.strictEqual(ka({ code, key: latin }), action, `${code} latin`);
    assert.strictEqual(ka({ code, key: greek }), action, `${code} greek`);
  }
  assert.strictEqual(ka({ code: 'Slash', key: '?', shift: true }), 'help');
  assert.strictEqual(ka({ code: 'KeyA', key: 'A', shift: true }), null, 'shift only for «?»');
});

test('keyAction: never acts in fields, with modifiers, under overlays, off-page or on the v1 fallback', () => {
  const k = { code: 'KeyA', key: 'a' };
  for (const tag of ['INPUT', 'TEXTAREA', 'SELECT', 'input']) assert.strictEqual(ka(Object.assign({ targetTag: tag }, k)), null, tag);
  assert.strictEqual(ka(Object.assign({ editable: true }, k)), null, 'contenteditable');
  for (const m of ['ctrl', 'meta', 'alt']) assert.strictEqual(ka(Object.assign({ [m]: true }, k)), null, m);
  for (const s of ['menuOpen', 'panelOpen', 'popoverOpen', 'dialogOpen', 'datePanelOpen', 'modalOpen', 'paletteOpen']) {
    assert.strictEqual(ka(k, { [s]: true }), null, s);
    assert.strictEqual(ka({ code: 'Escape', key: 'Escape' }, { [s]: true }), null, `${s}: Esc belongs to the overlay`);
  }
  assert.strictEqual(ka(k, { onPage: false }), null, 'off-page');
  assert.strictEqual(ka(k, { rootPresent: false }), null, 'root absent (v1 fallback)');
  assert.strictEqual(ka(k, { hasFocusRow: false }), null, 'a row action needs a focus row');
  assert.strictEqual(ka({ code: 'ArrowDown', key: 'ArrowDown' }, { hasFocusRow: false }), 'rowNext', '↓ picks the first row');
});

test('keyAction: the part switch is not bound — ←/→, E, I, [ ] return null', () => {
  for (const [code, key] of [['ArrowLeft', 'ArrowLeft'], ['ArrowRight', 'ArrowRight'], ['KeyE', 'e'], ['KeyI', 'i'], ['BracketLeft', '['], ['BracketRight', ']'], ['KeyZ', 'z'], ['Delete', 'Delete'], ['Backspace', 'Backspace']]) {
    assert.strictEqual(ka({ code, key }), null, code);
  }
});

test('KEYMAP: the «?» list equals the keys keyAction answers; hints come from it', () => {
  const answered = WI4.KEYMAP.filter((k) => ka({ code: k.code, key: 'x', shift: k.shift }) === k.action);
  assert.strictEqual(answered.length, WI4.KEYMAP.length);
  assert.deepStrictEqual(WI4.KEYMAP.map((k) => k.keys), ['↑', '↓', 'Enter', 'A', 'D', 'P', 'N', 'O', 'Q', '/', '?', 'Esc']);
  assert.ok(WI4.KEYMAP.every((k) => k.label && typeof k.label === 'string'));
  assert.strictEqual(WI4.keyHint('assign'), 'A');
  assert.strictEqual(WI4.keyHint('print'), 'P');
  assert.strictEqual(WI4.keyHint('open'), 'O');
  assert.strictEqual(WI4.keyHint('undo'), '');
  assert.ok(Object.isFrozen(WI4.KEYMAP) && Object.isFrozen(WI4.KEYMAP[0]));
});

// ─── §d.5 conflict data ────────────────────────────────────────────────
test('sameValue runs the shared vectors file (the Worker runs the same one)', () => {
  const vectors = JSON.parse(fs.readFileSync(path.join(ROOT, 'worker/test/fixtures/expect-vectors.json'), 'utf8'));
  assert.ok(vectors.length >= 20);
  for (const v of vectors) {
    assert.strictEqual(WI4.sameValue(v.a, v.b, v.label), v.same, `${v.label}: ${JSON.stringify(v.a)} vs ${JSON.stringify(v.b)}${v.note ? ' — ' + v.note : ''}`);
    assert.strictEqual(WI4.sameValue(v.b, v.a, v.label), v.same, `symmetric: ${v.label}`);
  }
});

test('CONFLICT_LABELS: the ten labels of §d.5', () => {
  assert.deepStrictEqual([...WI4.CONFLICT_LABELS], ['Truck', 'Trailer', 'Driver', 'Partner', 'Partner Truck Plates',
    'Is Partner Trip', 'Matched Import ID', 'Loading DateTime', 'Delivery DateTime', 'VS CD Date']);
  for (const l of WI4.CONFLICT_LABELS) assert.ok(WI4.LABELS_GR[l], `Greek word for ${l}`);
});

test('buildExpect: only checked labels present; absent = null (never dropped by JSON); undefined when nothing to check', () => {
  const rec = { id: 'recA1234567', fields: { Truck: ['recT1234567'], 'Loading DateTime': '2026-10-08T06:00:00.000Z', Notes: 'x' } };
  assert.deepStrictEqual(WI4.buildExpect(['Truck', 'Driver', 'Notes'], rec), { Truck: ['recT1234567'], Driver: null });
  assert.deepStrictEqual(JSON.parse(JSON.stringify(WI4.buildExpect(['Driver'], rec))), { Driver: null }, 'survives JSON');
  assert.deepStrictEqual(WI4.buildExpect({ 'Loading DateTime': '2026-10-09T06:00' }, rec), { 'Loading DateTime': '2026-10-08T06:00:00.000Z' });
  assert.strictEqual(WI4.buildExpect(['Notes'], rec), undefined);
  assert.strictEqual(WI4.buildExpect([], rec), undefined);
  assert.strictEqual(WI4.buildExpect(['Truck'], undefined), undefined, 'record missing (group member of another week)');
  assert.strictEqual(WI4.buildExpect(['Truck'], {}), undefined);
});

test('describeConflict: who, when, theirs vs mine — never a guessed name', () => {
  const base = { fields: ['Loading DateTime'], at: '2026-10-06T06:00:00Z', now: Date.parse('2026-10-06T06:00:05Z'),
    expected: { 'Loading DateTime': 'Πέμ 8/10' }, current: { 'Loading DateTime': 'Παρ 9/10' }, mine: { 'Loading DateTime': 'Σάβ 10/10' } };
  const named = WI4.describeConflict(Object.assign({ by: 'Χρήστης Α' }, base));
  // Under a minute is «μόλις τώρα» (review 11/10: «πριν 0″» read as a glitch).
  assert.strictEqual(named.text, 'Χρήστης Α την άλλαξε μόλις τώρα: Πέμ 8/10 → Παρ 9/10 · Η δική σου επιλογή: Σάβ 10/10. Ποια κρατάμε;');
  assert.deepStrictEqual(named.lines[0], { label: 'Loading DateTime', name: 'ημερομηνία φόρτωσης', before: 'Πέμ 8/10', theirs: 'Παρ 9/10', mine: 'Σάβ 10/10' });
  assert.match(WI4.describeConflict(Object.assign({ by: 'user' }, base)).lead, /^Άλλος χρήστης την άλλαξε μόλις τώρα$/);
  assert.match(WI4.describeConflict(Object.assign({}, base, { by: 'user', now: Date.parse('2026-10-06T06:03:00Z') })).lead, /πριν 3΄$/);
  // My own earlier write (a second tab, a board that did not re-read): never «another user».
  const me = WI4.describeConflict(Object.assign({ by: 'demo_dispatcher', me: 'demo_dispatcher' }, base));
  assert.strictEqual(me.lead, 'Την άλλαξες εσύ (άλλη καρτέλα ή πριν την ανανέωση)');
  assert.match(WI4.describeConflict(Object.assign({ by: 'Χρήστης Α', me: 'demo_dispatcher' }, base)).lead, /^Χρήστης Α την άλλαξε/);
  assert.match(WI4.describeConflict(Object.assign({ by: 'auto' }, base)).lead, /^Άλλαξε από αυτόματη ενημέρωση/);
  assert.strictEqual(WI4.describeConflict(Object.assign({ by: null }, base)).lead, 'Άλλαξε από τότε που την άνοιξες');
  const multi = WI4.describeConflict({ fields: ['Truck', 'Driver'], by: 'user', current: { Truck: ['recX1234567'] }, mine: {}, expected: {} });
  assert.strictEqual(multi.lines.length, 2);
  assert.match(multi.text, /φορτηγό: κενό → recX1234567 · Η δική σου επιλογή: κενό · οδηγός: κενό → κενό/);
  const fmt = WI4.describeConflict(Object.assign({ by: 'user' }, base), null, (l, v) => `[${v}]`);
  assert.strictEqual(fmt.lines[0].theirs, '[Παρ 9/10]');
  const later = WI4.describeConflict(Object.assign({}, base, { by: 'user', now: Date.parse('2026-10-06T08:10:00Z') }));
  assert.match(later.lead, /πριν 2ω$/);
});

// ─── §d.5 beatDelay ────────────────────────────────────────────────────
const CFG = { active: 5000, idle: 30000, idleAfter: 120000 };
const bd = (o) => WI4.beatDelay(Object.assign({ visible: true, lastInputAgoMs: 1000, failures: 0, lastStatus: 200, cfg: CFG }, o));

test('beatDelay: active 5 s, idle 30 s, server next_ms wins when larger, never below 2.5 s', () => {
  assert.strictEqual(bd({}), 5000);
  assert.strictEqual(bd({ lastInputAgoMs: 120000 }), 30000);
  assert.strictEqual(bd({ serverNextMs: 10000 }), 10000);
  assert.strictEqual(bd({ serverNextMs: 1000 }), 5000);
  assert.strictEqual(bd({ cfg: { active: 100, idle: 200, idleAfter: 120000 } }), 2500, 'floor 2.5 s');
  assert.strictEqual(bd({ visible: false }), null, 'hidden → stop for now');
});

test('beatDelay: 401 / 403 / 410 / stop:true → stop for the session', () => {
  for (const s of [401, 403, 410]) assert.strictEqual(bd({ lastStatus: s, failures: 1 }), 'stop', String(s));
  assert.strictEqual(bd({ stop: true }), 'stop');
});

test('beatDelay: 404 back-off 60 s ×2 cap 600 s; 5xx/network 15 s ×2 cap 120 s', () => {
  assert.deepStrictEqual([1, 2, 3, 4, 5, 6].map((n) => bd({ lastStatus: 404, failures: n })), [60000, 120000, 240000, 480000, 600000, 600000]);
  assert.deepStrictEqual([1, 2, 3, 4, 5].map((n) => bd({ lastStatus: 503, failures: n })), [15000, 30000, 60000, 120000, 120000]);
  assert.strictEqual(bd({ lastStatus: 0, failures: 1 }), 15000, 'network error');
  assert.strictEqual(bd({ lastStatus: 500 }), 15000, 'failures missing counts as 1');
});

test('beatDelay: 429 waits retry_after_ms (or 5 s), never below 2.5 s', () => {
  assert.strictEqual(bd({ lastStatus: 429, retryAfterMs: 2500 }), 2500);
  assert.strictEqual(bd({ lastStatus: 429, retryAfterMs: 8000 }), 8000);
  assert.strictEqual(bd({ lastStatus: 429 }), 5000);
  assert.strictEqual(bd({ lastStatus: 429, retryAfterMs: 100 }), 2500);
});

// ─── §e.9 menu sections and icons ──────────────────────────────────────
test('menuSection: truck / import / export by handler name', () => {
  assert.strictEqual(WI4.menuSection('_wiPanelAssign'), 'truck');
  assert.strictEqual(WI4.menuSection('_wiPanelAssign(12,true,\'recA1234567\');_wiCtxClose()'), 'truck', 'truck wins on an import row');
  assert.strictEqual(WI4.menuSection('_wiClear(3);_wiCtxClose()'), 'truck');
  assert.strictEqual(WI4.menuSection('_wiStockPanel(3)'), 'truck', 'stock piece → truck');
  assert.strictEqual(WI4.menuSection('_wiUnmatchRow(3)'), 'import');
  assert.strictEqual(WI4.menuSection('_wiUnmatch'), 'import');
  assert.strictEqual(WI4.menuSection('_wiMenuPrint(12,true);_wiCtxClose()'), 'import');
  assert.strictEqual(WI4.menuSection('_wiMenuPrint(12,false);_wiCtxClose()'), 'export');
  // «Άνοιγμα στη φόρμα» / «Κάν' το groupage» (owner 15/11): the side is the 2nd argument
  assert.strictEqual(WI4.menuSection("_wiGroupForm('recA1234567',true,false)"), 'import');
  assert.strictEqual(WI4.menuSection("_wiGroupForm('recA1234567',false,true)"), 'export');
  assert.strictEqual(WI4.menuSection('_wiPanelRota(5)'), 'export');
  assert.strictEqual(WI4.menuSection('_wiPanelRota(5)', 'imp'), 'import', 'from _wiImpCtxItems');
  assert.strictEqual(WI4.menuSection('_wk3Edit(\'recA1234567\')'), 'export');
  assert.strictEqual(WI4.menuSection(''), 'export');
});

test('MENU_ICON: every icon exists in core/icons.js', () => {
  const src = fs.readFileSync(path.join(ROOT, 'core/icons.js'), 'utf8');
  for (const [fn, ic] of Object.entries(WI4.MENU_ICON)) {
    assert.match(src, new RegExp(`^\\s+${ic}:`, 'm'), `${fn} → ${ic} not in ICONS_LIB`);
  }
  for (const fn of ['_wiPanelAssign', '_wiMenuPrint', '_wk3Edit']) assert.ok(WI4.MENU_ICON[fn], fn);
});

test('dayLabel / dayDiff: local days only, no DST drift', () => {
  assert.strictEqual(WI4.dayLabel('2026-10-06'), 'Τρί 6/10');
  assert.strictEqual(WI4.dayLabel('2026-10-03'), 'Σάβ 3/10');
  assert.strictEqual(WI4.dayLabel('2026-10-06T06:00:00Z'), '', 'a datetime is not a day');
  assert.strictEqual(WI4.dayDiff('2026-10-24', '2026-10-26'), 2, 'across the 25/10 DST change');
  assert.strictEqual(WI4.dayDiff('x', '2026-10-26'), null);
});

test('dayBreaks: the one rule both boards read — another day than the point before (day0 for the first); empty days carry on', () => {
  assert.deepStrictEqual(WI4.dayBreaks(['2026-11-04', '2026-11-04', '2026-11-05']), [null, null, '2026-11-05']);
  assert.deepStrictEqual(WI4.dayBreaks(['2026-11-02', '2026-11-03'], '2026-11-03'), ['2026-11-02', '2026-11-03']);
  assert.deepStrictEqual(WI4.dayBreaks(['2026-11-04', '', null, '2026-11-04'], '2026-11-04'), [null, null, null, null]);
  assert.deepStrictEqual(WI4.dayBreaks(null), []);
});

test('rowDt: a row is filed by its EARLIEST delivery (export) / loading (import) stop (owner 3/11)', () => {
  // #618 shape: stop 1 Tue (the field), stop 2 Mon → Monday
  const exp = { 'Delivery DateTime': '2026-11-03', 'Loading DateTime': '2026-10-30', _stopsD: [{ dt: '2026-11-03' }, { dt: '2026-11-02' }] };
  assert.strictEqual(WI4.rowDt(exp, 'export'), '2026-11-02');
  assert.strictEqual(WI4.rowDt(Object.assign({}, exp, { _stopsD: undefined }), 'export'), '2026-11-03', 'no stops read: the field, as before');
  assert.strictEqual(WI4.rowDt({ 'Loading DateTime': '2026-10-30' }, 'export'), '2026-10-30', 'an export without a delivery: its loading');
  // the loading stops do not move an export; the delivery stops do not move an import
  assert.strictEqual(WI4.rowDt(Object.assign({}, exp, { _stopsL: [{ dt: '2026-10-01' }] }), 'export'), '2026-11-02');
  const imp = { 'Loading DateTime': '2026-11-04', 'Delivery DateTime': '2026-11-06', _stopsL: [{ dt: '2026-11-04' }, { dt: '2026-11-03' }], _stopsD: [{ dt: '2026-11-01' }] };
  assert.strictEqual(WI4.rowDt(imp, 'import'), '2026-11-03');
  assert.strictEqual(WI4.rowDt({ 'Loading DateTime': '2026-11-04T08:00:00Z', _stopsL: [{ dt: '2026-11-04' }] }, 'import'), '2026-11-04T08:00:00Z', 'a tie keeps the field');
  assert.strictEqual(WI4.rowDt(null, 'import'), '');
});

test('boardNumbers / weekBoard: a load with stops on two days sits on the earlier one', () => {
  const dayOf = (v) => String(v || '').slice(0, 10);
  const rec = (id, f) => ({ id, fields: Object.assign({ Type: 'International', 'Order ID': id.slice(3) }, f) });
  const recs = [
    rec('rec1', { Direction: 'Export', 'Loading DateTime': '2026-10-30', 'Delivery DateTime': '2026-11-03' }),
    rec('rec2', { Direction: 'Export', 'Loading DateTime': '2026-10-30', 'Delivery DateTime': '2026-11-03', _stopsD: [{ dt: '2026-11-03' }, { dt: '2026-11-02' }] }),
    rec('rec3', { Direction: 'Import', 'Loading DateTime': '2026-11-05', _stopsL: [{ dt: '2026-11-05' }, { dt: '2026-11-04' }] }),
  ];
  const b = WI4.weekBoard({ recs, wsDate: new Date(2026, 9, 31), dayOf: (v) => (v instanceof Date ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}` : dayOf(v)) });
  const nb = WI4.boardNumbers(b.built.rows, { ws: '2026-10-31', dayOf, fOf: (r) => b.byId.get(r.orderId).fields });
  const dayOfRow = (oid) => nb.days.find((d) => d.exps.concat(d.imps).some((r) => r.orderId === oid)).date;
  assert.strictEqual(dayOfRow('rec1'), '2026-11-03');
  assert.strictEqual(dayOfRow('rec2'), '2026-11-02', 'Monday stop wins over stop 1 on Tuesday');
  assert.strictEqual(dayOfRow('rec3'), '2026-11-04');
  // numbers follow the days: Monday's export before Tuesday's
  const no = WI4.numberOf(b.built, b.no);
  assert.ok(no.get('rec2') < no.get('rec1'));
});

test('boardNumbers: a group sits on the EARLIEST day of ANY of its orders, whatever its lead (owner 11/11)', () => {
  // W47 shape: two grouped exports, one delivers Sun 15/11, the other Tue 17/11. The lead is the first
  // of the read (an order patched in place moves it), so the row went to Tuesday on a stale read.
  const dayOf = (v) => String(v || '').slice(0, 10);
  const F = {
    a: { Direction: 'Export', 'Loading DateTime': '2026-11-14', 'Delivery DateTime': '2026-11-17' },
    b: { Direction: 'Export', 'Loading DateTime': '2026-11-13', 'Delivery DateTime': '2026-11-15' },
    i1: { Direction: 'Import', 'Loading DateTime': '2026-11-18', _stopsL: [{ dt: '2026-11-18' }] },
    i2: { Direction: 'Import', 'Loading DateTime': '2026-11-19', _stopsL: [{ dt: '2026-11-19' }, { dt: '2026-11-16' }] },
  };
  const rows = [
    { type: 'export', orderId: 'a', orderIds: ['a', 'b'] },        // lead delivers Tuesday
    { type: 'import', orderId: 'i1', orderIds: ['i1', 'i2'] },     // lead (stop order) loads Wednesday
  ];
  const fOf = (r) => F[r.orderIds[0]];
  const fsOf = (r) => r.orderIds.map((id) => F[id]);
  const nb = WI4.boardNumbers(rows, { ws: '2026-11-14', dayOf, fOf, fsOf });
  const dayOfRow = (oid) => nb.days.find((d) => d.exps.concat(d.imps).some((r) => r.orderId === oid)).date;
  assert.strictEqual(dayOfRow('a'), '2026-11-15', 'the member delivering Sunday files the group');
  assert.strictEqual(dayOfRow('i1'), '2026-11-16', 'an import group: its members\' earliest loading stop');
  // without fsOf: the lead alone, as before
  const nb0 = WI4.boardNumbers(rows, { ws: '2026-11-14', dayOf, fOf });
  assert.strictEqual(nb0.days.find((d) => d.exps.length).date, '2026-11-17');
});

test('boardNumbers: inside a day a group is ordered by its earliest member too', () => {
  const dayOf = (v) => String(v || '').slice(0, 10);
  const F = {
    g1: { Direction: 'Export', 'Delivery DateTime': '2026-11-15T14:00:00Z' },
    g2: { Direction: 'Export', 'Delivery DateTime': '2026-11-15T06:00:00Z' },
    s: { Direction: 'Export', 'Delivery DateTime': '2026-11-15T10:00:00Z' },
  };
  const rows = [{ type: 'export', orderId: 's', orderIds: ['s'] }, { type: 'export', orderId: 'g1', orderIds: ['g1', 'g2'] }];
  const nb = WI4.boardNumbers(rows, { ws: '2026-11-14', dayOf, fOf: (r) => F[r.orderIds[0]], fsOf: (r) => r.orderIds.map((id) => F[id]) });
  assert.deepStrictEqual(nb.days.find((d) => d.exps.length).exps.map((r) => r.orderId), ['g1', 's']);
});

test('boardNumbers / groupDt: a member of another week never moves the group out of Σαβ–Παρ (code review 11/11)', () => {
  const dayOf = (v) => String(v || '').slice(0, 10);
  const F = {
    i1: { Direction: 'Import', 'Loading DateTime': '2026-11-16' },
    i2: { Direction: 'Import', 'Loading DateTime': '2026-11-12' },   // the previous week (imports read ±8 days)
  };
  const rows = [{ type: 'import', orderId: 'i1', orderIds: ['i1', 'i2'] }];
  const nb = WI4.boardNumbers(rows, { ws: '2026-11-14', dayOf, fOf: (r) => F[r.orderIds[0]], fsOf: (r) => r.orderIds.map((id) => F[id]) });
  assert.strictEqual(nb.days.find((d) => d.imps.length).date, '2026-11-16');
  assert.ok(!nb.days.some((d) => d.date < '2026-11-14'), 'no day section before Saturday');
  assert.strictEqual(WI4.groupDt([F.i1, F.i2], 'import', dayOf, '2026-11-14'), '2026-11-16');
  assert.strictEqual(WI4.groupDt([F.i1, F.i2], 'import', dayOf), '2026-11-12', 'without ws: the earliest of all');
  assert.strictEqual(WI4.groupDt([], 'import', dayOf, '2026-11-14'), '');
});

test('weekBoard: an import group whose stop-order lead loads later sits on its earliest member\'s day (Εβδομάδα = board)', () => {
  const dayOf = (v) => (v instanceof Date ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}` : String(v || '').slice(0, 10));
  const rec = (id, f) => ({ id, fields: Object.assign({ Type: 'International', Direction: 'Import', 'Order ID': id.slice(3) }, f) });
  // the Group ID's stop order names rec1 (Tuesday) first → the lead; rec2 loads Sunday
  const recs = [
    rec('rec1', { 'Group ID': 'GI-x|rec1,rec2', 'Loading DateTime': '2026-11-17' }),
    rec('rec2', { 'Group ID': 'GI-x|rec1,rec2', 'Loading DateTime': '2026-11-15' }),
    rec('rec3', { 'Loading DateTime': '2026-11-16' }),
  ];
  const b = WI4.weekBoard({ recs, wsDate: new Date(2026, 10, 14), dayOf });
  const no = WI4.numberOf(b.built, b.no);
  assert.ok(no.get('rec1') < no.get('rec3') && no.get('rec2') < no.get('rec3'), 'the group (Sunday) is numbered before Monday\'s import');
});

test('weekBoard: an import moved here by «Plan Week Start» has a number whatever its loading day (Εβδομάδα = board, 22/12)', () => {
  const dayOf = (v) => (v instanceof Date ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}` : String(v || '').slice(0, 10));
  const rec = (id, f) => ({ id, fields: Object.assign({ Type: 'International', Direction: 'Import', 'Order ID': id.slice(3) }, f) });
  const recs = [rec('rec1', { 'Loading DateTime': '2027-01-04', 'Plan Week Start': '2026-12-19' }), rec('rec2', { 'Loading DateTime': '2026-12-21' })];
  const b = WI4.weekBoard({ recs, wsDate: new Date(2026, 11, 19), dayOf });
  const no = WI4.numberOf(b.built, b.no);
  assert.strictEqual(no.get('rec2'), 1); assert.strictEqual(no.get('rec1'), 2);
});

test('boardNumbers: a «μεταφέρθηκε» group (outOfWindow) keeps its lead\'s real day, never an in-week member\'s', () => {
  const dayOf = (v) => String(v || '').slice(0, 10);
  const F = { a: { Direction: 'Export', 'Delivery DateTime': '2026-11-23' }, b: { Direction: 'Export', 'Delivery DateTime': '2026-11-15' } };
  const rows = [{ type: 'export', orderId: 'a', orderIds: ['a', 'b'], outOfWindow: true }];
  const nb = WI4.boardNumbers(rows, { ws: '2026-11-14', dayOf, fOf: (r) => F[r.orderIds[0]], fsOf: (r) => r.orderIds.map((id) => F[id]) });
  const d = nb.days.find((x) => x.exps.length);
  assert.strictEqual(d.date, '2026-11-23'); assert.strictEqual(d.extra, true);
});
