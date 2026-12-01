// node --test tests/daily-ops-stock.test.js   (TZ=Europe/Athens)
// Stock lots Φ1 on the Ημερήσιο (impact map 4/10 C-01, C-04, C-05). The REAL
// modules/daily_ops.js runs in a vm (the whole IIFE, as the browser loads it)
// with the REAL OrdersStock (core/orders-common.js) and getLinkedId
// (core/data-helpers.js); the facade (atGetAll/atSafePatch) and the page
// helpers are in-memory stubs. Nothing is sent anywhere.
//   C-01 a LOT's delivery row says «→ ΑΠΟΘΗΚΗ», «Παραλαβή αποθήκης», done
//        «Στην αποθήκη ✓», toast «Στην αποθήκη ✓», and is NOT in ΠΑΡΑΔΟΣΕΙΣ x/y
//   C-04 a PIECE's loading row carries «ΑΠ · 5p · παρτίδα #312»
//   C-05 → round 1 C1-02: a LOOSE piece whose loading passed is in the overdue LOADINGS zone
//        (not the deliveries zone), with the K6 hint and no «Φορτώθηκε»; zone rows carry
//        «ΑΠ · Np · παρτίδα #N» (C4-09)
// Round 1: X1 (critic-3 Σ-02) a REFUSED order write after the stop stamp puts the stamp back
// and never says «δεν γράφτηκε τίποτα. Ξαναδοκίμασε»; X2 C1-08 the lot's late button is a late
// INTAKE; C1-11 section header counts like the KPI; X5 (D1) a piece borrows no vehicle from its
// matched export.
process.env.TZ = 'Europe/Athens';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'core', 'data-helpers.js'), 'utf8'));
global.TmsWeek = require('../core/tms-week.js');
const { OrdersStock } = require('../core/orders-common.js');
const SRC = fs.readFileSync(path.join(ROOT, 'modules', 'daily_ops.js'), 'utf8');

const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dayOff = n => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return ymd(d); };
const TODAY = dayOff(0);

// Today's day window, the overdue deliveries and the overdue loadings — each
// facade query answers with its own fixture list (the filter itself is the
// Worker's job; what is under test is what the screen does with the answer).
function fixtures() {
  const lot = { id: 'recLOT0000000312', fields: { Direction: 'Import', Client: ['recCLIA'], 'Loading DateTime': dayOff(-1), 'Delivery DateTime': TODAY, Status: 'Assigned', Partner: ['recPRT1'], 'Is Partner Trip': true, 'Total Pallets': 33, 'Pallet Exchange': true, 'Own Stock Lot': 'recSTOCKLOT1' } };
  const imp = { id: 'recIMP0000000001', fields: { Direction: 'Import', Client: ['recCLIB'], 'Loading DateTime': dayOff(-2), 'Delivery DateTime': TODAY, Status: 'Assigned', Truck: ['recTRK1'], 'Total Pallets': 20 } };
  const piece = { id: 'recPC10000000001', fields: { Direction: 'Import', Client: ['recCLIA'], 'Loading DateTime': TODAY, 'Delivery DateTime': dayOff(2), Status: 'Assigned', Truck: ['recTRK1'], 'Group ID': 'GI-X|recIMP0000000002', 'Total Pallets': 5, 'Stock Lot': ['recSTOCKLOT1'], 'Stock Lot Order No': 312, 'Stock Lot Source': 'intl' } };
  // back in stock: no truck, no group, Pending, the dates of the truck it left
  const loose1 = { id: 'recPC20000000002', fields: { Direction: 'Import', Client: ['recCLIA'], 'Loading DateTime': dayOff(-3), 'Delivery DateTime': dayOff(-2), Status: 'Pending', 'Total Pallets': 4, 'Stock Lot': ['recSTOCKLOT1'], 'Stock Lot Order No': 312 } };
  const loose2 = { id: 'recPC30000000003', fields: { Direction: 'Import', Client: ['recCLIA'], 'Loading DateTime': dayOff(-2), 'Delivery DateTime': dayOff(1), Status: 'Pending', 'Total Pallets': 6, 'Stock Lot': ['recSTOCKLOT1'], 'Stock Lot Order No': 312 } };
  // an ordinary order that did not load — must stay in the zone
  const old = { id: 'recOLD0000000001', fields: { Direction: 'Export', Client: ['recCLIB'], 'Loading DateTime': dayOff(-2), 'Delivery DateTime': dayOff(1), Status: 'Pending', 'Total Pallets': 12 } };
  // a piece ON a truck that did not load — not loose, stays
  const onTruck = { id: 'recPC40000000004', fields: { Direction: 'Import', Client: ['recCLIA'], 'Loading DateTime': dayOff(-2), 'Delivery DateTime': dayOff(1), Status: 'Assigned', Truck: ['recTRK1'], 'Total Pallets': 3, 'Stock Lot': ['recSTOCKLOT1'], 'Stock Lot Order No': 312 } };
  return { day: [lot, imp, piece], ov: [loose1], ovL: [loose1, loose2, old, onTruck] };
}

function load(extra = {}) {
  const fx = fixtures();
  if (extra.day) fx.day.push(...extra.day);
  if (extra.ovL) fx.ovL.push(...extra.ovL);   // T226: an order in today's list AND the overdue loadings
  if (extra.ov) fx.ov.push(...extra.ov);   // T227: an overdue delivery
  // extra.stops: ORDER STOPS records (their order must list them in 'ORDER STOPS');
  // extra.exps: exports answering the pair-inherit query; S.refuse(table, id, fields) → an Error to throw.
  const stops = extra.stops || [], exps = extra.exps || [];
  const S = { calls: [], patches: [], toasts: [], content: { innerHTML: '' }, refuse: null };
  const clone = a => a.map(r => ({ id: r.id, fields: JSON.parse(JSON.stringify(r.fields)) }));
  const names = { recCLIA: 'Πελάτης Α', recCLIB: 'Πελάτης Β', recTRK1: 'ΑΒΓ-1234', recPRT1: 'Συνεργάτης Α' };
  const ctx = {
    console: { log() {}, warn() {}, error() {} },
    OrdersStock: extra.OrdersStock || OrdersStock, getLinkedId, escapeHtml: s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    TABLES: { ORDERS: 'tblO', ORDER_STOPS: 'tblS' }, F: { STOP_PARENT_ORDER: 'Parent Order', STOP_TYPE: 'Stop Type', STOP_NUMBER: 'Stop Number', STOP_LOCATION: 'Location' },
    FEATURES: {}, localToday: () => TODAY, localTomorrow: () => dayOff(1), _plus: (d, n) => { const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return ymd(x); },
    toLocalDate: raw => { if (!raw) return ''; const d = new Date(String(raw).length === 10 ? raw + 'T12:00:00' : raw); return isNaN(d) ? '' : ymd(d); },
    showLoading: () => '', preloadReferenceData: async () => {}, getRefTrucks: () => [], getRefDrivers: () => [], getRefLocations: () => [], getRefClients: () => [], getRefTrailers: () => [],
    getLocationName: id => (id ? 'Τοποθεσία ' + id : ''), getClientName: id => names[id] || '', getTruckPlate: id => names[id] || '', getDriverName: () => '', getPartnerName: id => names[id] || '',
    isPreorder: () => false, preorderCounterHtml: () => '', preorderChipHtml: () => '', preorderCountryText: () => '', preorderLevel: () => '',
    can: () => 'full', confirmAction: async () => true, fmtDate: d => d,
    toast: (m, t) => S.toasts.push(m),
    atSafePatch: async (t, id, f) => { S.patches.push({ t, id, f }); const e = S.refuse && S.refuse(t, id, f); if (e) throw e; return { id, fields: f }; },
    paSyncStatus: async () => null,
    atGetAll: async (table, opts) => {
      const fm = (opts && opts.filterByFormula) || '';
      S.calls.push({ table, fm, fields: (opts && opts.fields) || null });
      if (table === 'tblS') return clone(stops.filter(s => fm.includes(`"${s.id}"`)));
      if (table !== 'tblO') return [];
      if (fm.startsWith('OR(IS_SAME(')) return clone(fx.day);
      if (fm.startsWith('AND(IS_BEFORE({Delivery DateTime}')) return clone(fx.ov);
      if (fm.startsWith('AND(IS_BEFORE({Loading DateTime}')) return clone(fx.ovL);
      if (fm.includes('{Matched Import ID}=')) return clone(exps.filter(e => fm.includes(`'${e.fields['Matched Import ID']}'`)));
      return [];
    },
    document: { getElementById: id => (id === 'content' ? S.content : null), querySelectorAll: () => [], querySelector: () => null, removeEventListener() {} },
  };
  ctx.window = ctx;
  vm.runInNewContext(SRC, ctx);
  return { ctx, S };
}
const rowOf = (html, id) => { const m = html.match(new RegExp(`<tr id="r_${id}"[\\s\\S]*?</tr>`)); return m ? m[0] : ''; };
const zrowOf = (html, id) => { const m = html.match(new RegExp(`<div class="do-zrow[^"]*" id="r_${id}"[\\s\\S]*?</div>`)); return m ? m[0] : ''; };

test('OPS_FIELDS asks for the stock labels (else the predicates are silently false)', async () => {
  const { ctx, S } = load();
  await ctx.renderDailyOps();
  const day = S.calls.find(c => c.fm.startsWith('OR(IS_SAME('));
  for (const l of ['Own Stock Lot', 'Stock Lot', 'Stock Lot Order No', 'Stock Lot Source', 'Group ID', 'Truck', 'Partner', 'Status'])
    assert.ok(day.fields.includes(l), 'missing ' + l);
});

test('C1-02: a loose piece whose loading passed is in the LOADINGS zone (not deliveries), with the K6 hint and no «Φορτώθηκε»', async () => {
  const { ctx, S } = load();
  await ctx.renderDailyOps();
  const html = S.content.innerHTML;
  assert.deepStrictEqual(ctx.OPS.overdue.map(r => r.id), [], 'a loose piece is listed once — in the loadings zone');
  assert.deepStrictEqual(ctx.OPS.overdueLoads.map(r => r.id).sort(), ['recOLD0000000001', 'recPC20000000002', 'recPC30000000003', 'recPC40000000004']);
  for (const id of ['recPC20000000002', 'recPC30000000003']) {
    const z = zrowOf(html, id);
    assert.ok(z, id + ' is not drawn — the late piece no screen shows (C1-02)');
    assert.ok(!/Φορτώθηκε|Παραδόθηκε/.test(z), z);
    assert.ok(/χωρίς φορτηγό — από το ΑΠΟΘΕΜΑ του Εβδομαδιαίου/.test(z), z);
  }
  assert.match(html, /4 εκκρεμείς φορτώσεις από προηγούμενες ημέρες/);
  assert.ok(/Φορτώθηκε/.test(zrowOf(html, 'recOLD0000000001')), 'an ordinary late loading keeps its button');
  assert.ok(/Φορτώθηκε/.test(zrowOf(html, 'recPC40000000004')), 'a piece ON a truck keeps its button');
});

test('C4-09: overdue loadings zone rows keep «ΑΠ · Np · παρτίδα #N»; an ordinary row says nothing of it', async () => {
  const { ctx, S } = load();
  await ctx.renderDailyOps();
  const html = S.content.innerHTML;
  assert.ok(/<span class="do-sl">ΑΠ · 3p · παρτίδα #312<\/span>/.test(zrowOf(html, 'recPC40000000004')), zrowOf(html, 'recPC40000000004'));
  assert.ok(/ΑΠ · 4p · παρτίδα #312/.test(zrowOf(html, 'recPC20000000002')));
  assert.ok(!/παρτίδα/.test(zrowOf(html, 'recOLD0000000001')));
});

test('C-01: the lot intake row — «→ ΑΠΟΘΗΚΗ», «Παραλαβή αποθήκης», not in ΠΑΡΑΔΟΣΕΙΣ x/y', async () => {
  const { ctx, S } = load();
  await ctx.renderDailyOps();
  const html = S.content.innerHTML;
  const lot = rowOf(html, 'recLOT0000000312'), imp = rowOf(html, 'recIMP0000000001');
  assert.ok(/→ ΑΠΟΘΗΚΗ/.test(lot), lot);
  assert.ok(/>Παραλαβή αποθήκης</.test(lot) && !/>Παραδόθηκε</.test(lot), lot);
  assert.ok(/>Παραδόθηκε</.test(imp) && !/ΑΠΟΘΗΚΗ|Παραλαβή αποθήκης/.test(imp), imp);
  // ΠΑΡΑΔΟΣΕΙΣ counts the client delivery only: 0 / 1, not 0 / 2
  assert.match(html, /ΠΑΡΑΔΟΣΕΙΣ<\/div>\s*<div class="do-kpi-v">0 <small>\/ 1 δηλωμένη<\/small>/);
});

test('C-01: declared lot reads «Στην αποθήκη ✓», the toast says so too, an ordinary delivery is unchanged', async () => {
  const { ctx, S } = load();
  await ctx.renderDailyOps();
  await ctx._opsDel('recLOT0000000312', 'On Time');
  assert.deepStrictEqual(S.patches[0].f['Status'], 'Delivered');            // the same write: Delivered = intake
  assert.strictEqual(S.toasts.slice(-1)[0], 'Στην αποθήκη ✓');
  assert.ok(/Στην αποθήκη ✓/.test(rowOf(S.content.innerHTML, 'recLOT0000000312')));
  await ctx._opsDel('recIMP0000000001', 'On Time');
  assert.strictEqual(S.toasts.slice(-1)[0], 'Παραδόθηκε ✓');
  assert.ok(/Παραδόθηκε ✓/.test(rowOf(S.content.innerHTML, 'recIMP0000000001')));
});

test('C-01: a lot in the overdue deliveries zone carries the tag and the intake button', async () => {
  const { ctx, S } = load();
  await ctx.renderDailyOps();
  const lot = fixtures().day[0];
  ctx.OPS.overdue = [{ id: lot.id, fields: Object.assign({}, lot.fields, { 'Delivery DateTime': dayOff(-1) }) }];
  ctx._opsSetFilter('q', '');
  const z = zrowOf(S.content.innerHTML, lot.id);
  assert.ok(/→ ΑΠΟΘΗΚΗ/.test(z) && /Παραλαβή αποθήκης/.test(S.content.innerHTML), z);
});

test('C-04: the piece loading row says «ΑΠ · 5p · παρτίδα #312»; an ordinary loading row says nothing of it', async () => {
  const { ctx, S } = load();
  await ctx.renderDailyOps();
  assert.ok(/<span class="do-sl">ΑΠ · 5p · παρτίδα #312<\/span>/.test(rowOf(S.content.innerHTML, 'recPC10000000001')));
  assert.ok(!/παρτίδα/.test(rowOf(S.content.innerHTML, 'recIMP0000000001')));
});

test('round-1 K6: a loose piece loading TODAY stays visible but offers no «Φορτώθηκε» — it points to the Weekly ΑΠΟΘΕΜΑ', async () => {
  const looseToday = { id: 'recPC50000000005', fields: { Direction: 'Import', Client: ['recCLIA'], 'Loading DateTime': TODAY, 'Delivery DateTime': dayOff(2), Status: 'Pending', 'Total Pallets': 2, 'Stock Lot': ['recSTOCKLOT1'], 'Stock Lot Order No': 312 } };
  const { ctx, S } = load({ day: [looseToday] });
  await ctx.renderDailyOps();
  const row = rowOf(S.content.innerHTML, 'recPC50000000005');
  assert.ok(row, 'the row is gone — today\'s work must stay visible');
  assert.ok(!/Φορτώθηκε/.test(row), 'a truckless piece offers «Φορτώθηκε»');
  assert.ok(/χωρίς φορτηγό — από το ΑΠΟΘΕΜΑ του Εβδομαδιαίου/.test(row));
  assert.ok(/Φορτώθηκε/.test(rowOf(S.content.innerHTML, 'recPC10000000001')) || /Φορτώθηκε ✓/.test(rowOf(S.content.innerHTML, 'recPC10000000001')), 'a piece ON a truck keeps its action');
});

// ── Round 1 ──────────────────────────────────────────────────────────────────
const rowText = (html, id) => rowOf(html, id);
const refusal = () => Object.assign(new Error('Η παρτίδα είναι τιμολογημένη — η κατάσταση του κομματιού δεν αλλάζει'), { _noRetry: true, _rule: 'lot_invoiced' });
const pc6 = () => ({ id: 'recPC60000000006', fields: { Direction: 'Import', Client: ['recCLIA'], 'Loading DateTime': TODAY, 'Delivery DateTime': dayOff(2), Status: 'Assigned', Truck: ['recTRK1'], 'Total Pallets': 2, 'Stock Lot': ['recSTOCKLOT1'], 'Stock Lot Order No': 312, 'ORDER STOPS': ['recSTP6L00000001'] } });
const st6 = () => ({ id: 'recSTP6L00000001', fields: { 'Parent Order': ['recPC60000000006'], 'Stop Type': 'Loading', 'Stop Number': 1, Location: ['recLOCWH'] } });

test('X1 (Σ-02): a REFUSED «Φορτώθηκε» puts the stop stamp back and says what happened — no «Ξαναδοκίμασε»', async () => {
  const { ctx, S } = load({ day: [pc6()], stops: [st6()] });
  S.refuse = t => (t === 'tblO' ? refusal() : null);
  await ctx.renderDailyOps();
  await ctx._opsStat('recPC60000000006', 'In Transit');
  assert.deepStrictEqual(S.patches.map(p => p.t + ':' + p.id), ['tblS:recSTP6L00000001', 'tblO:recPC60000000006', 'tblS:recSTP6L00000001']);
  assert.deepStrictEqual(JSON.parse(JSON.stringify(S.patches[2].f)), { 'Completed At': null, 'Completed By': null }, 'the rollback writes back what the stop held');
  assert.strictEqual(S.toasts.slice(-1)[0], 'Δεν δηλώθηκε — η σφραγίδα του σημείου αναιρέθηκε· η γραμμή μένει εκκρεμής');
  assert.ok(!S.toasts.some(t => /Ξαναδοκίμασε|δεν γράφτηκε τίποτα/.test(t)), S.toasts.join(' / '));
  assert.ok(!('Completed At' in ctx.OPS._stopsByOrder.recPC60000000006[0].fields));
  const row = rowText(S.content.innerHTML, 'recPC60000000006');
  assert.ok(/>Φορτώθηκε</.test(row) && !/Φορτώθηκε ✓/.test(row), 'the row is pending again, with its button: ' + row);
});

test('X1 (Σ-02): multi-stop — the LAST point stamped, the order refused: only that point is put back, its button returns', async () => {
  const pc7 = { id: 'recPC70000000007', fields: { Direction: 'Import', Client: ['recCLIA'], 'Loading DateTime': dayOff(-1), 'Delivery DateTime': TODAY, Status: 'In Transit', Truck: ['recTRK1'], 'Total Pallets': 6, 'Stock Lot': ['recSTOCKLOT1'], 'Stock Lot Order No': 312, 'ORDER STOPS': ['recSTP7U00000001', 'recSTP7U00000002'] } };
  const st = n => ({ id: 'recSTP7U0000000' + n, fields: { 'Parent Order': ['recPC70000000007'], 'Stop Type': 'Unloading', 'Stop Number': n, Location: ['recLOC' + n] } });
  const { ctx, S } = load({ day: [pc7], stops: [st(1), st(2)] });
  S.refuse = t => (t === 'tblO' ? refusal() : null);
  await ctx.renderDailyOps();
  await ctx._opsMarkStopUI('recPC70000000007', 'recSTP7U00000001', 'On Time');
  await ctx._opsMarkStopUI('recPC70000000007', 'recSTP7U00000002', 'On Time');
  const [a, b] = ctx.OPS._stopsByOrder.recPC70000000007.slice().sort((x, y) => x.fields['Stop Number'] - y.fields['Stop Number']);
  assert.strictEqual(a.fields.Performance, 'On Time', 'an earlier, real declaration stays');
  assert.ok(!('Performance' in b.fields) && !('Completed At' in b.fields), JSON.stringify(b.fields));
  assert.ok(/1\/2 παραδόθηκαν/.test(rowText(S.content.innerHTML, 'recPC70000000007')), rowText(S.content.innerHTML, 'recPC70000000007'));
  assert.strictEqual(S.toasts.slice(-1)[0], 'Δεν δηλώθηκε — η σφραγίδα του σημείου αναιρέθηκε· η γραμμή μένει εκκρεμής');
});

test('X1: a network failure (unknown outcome) keeps the stamp and says to refresh first', async () => {
  const { ctx, S } = load({ day: [pc6()], stops: [st6()] });
  S.refuse = t => (t === 'tblO' ? new TypeError('Failed to fetch') : null);
  await ctx.renderDailyOps();
  await ctx._opsStat('recPC60000000006', 'In Transit');
  assert.deepStrictEqual(S.patches.map(p => p.t), ['tblS', 'tblO'], 'no rollback: the order may have been written');
  assert.ok('Completed At' in ctx.OPS._stopsByOrder.recPC60000000006[0].fields);
  assert.strictEqual(S.toasts.slice(-1)[0], 'Η σφραγίδα γράφτηκε, η παραγγελία ΔΕΝ επιβεβαιώθηκε (σύνδεση) — Ανανέωση πριν ξαναδοκιμάσεις');
});

test('X1: the rollback itself failing is said loudly — the stamp stayed', async () => {
  const { ctx, S } = load({ day: [pc6()], stops: [st6()] });
  S.refuse = (t, _id, f) => (t === 'tblO' ? refusal() : f['Completed At'] === null ? new TypeError('Failed to fetch') : null);
  await ctx.renderDailyOps();
  await ctx._opsStat('recPC60000000006', 'In Transit');
  assert.match(S.toasts.slice(-1)[0], /σφραγίδα του σημείου ΕΜΕΙΝΕ γραμμένη/);
});

test('C1-08: on a lot the late button is a late INTAKE — «Παραλαβή (καθυστέρηση)», its confirm and its toast say so', async () => {
  const { ctx, S } = load();
  await ctx.renderDailyOps();
  const lot = rowText(S.content.innerHTML, 'recLOT0000000312');
  assert.ok(/>Παραλαβή \(καθυστέρηση\)</.test(lot) && !/>Καθυστέρηση?</.test(lot) && !/_opsDelayOpen/.test(lot), lot);
  assert.ok(lot.includes("confirmAction('Παραλήφθηκε στην αποθήκη με καθυστέρηση;')"), lot);
  // 9/10 (Pantelis): an ordinary delivery's late button is «Καθυστέρηση» and opens the reasons panel
  assert.ok(/_opsDelayOpen\(event,'recIMP0000000001','id'\)">Καθυστέρηση</.test(rowText(S.content.innerHTML, 'recIMP0000000001')), 'an ordinary delivery has «Καθυστέρηση» (the reasons panel)');
  await ctx._opsDel('recLOT0000000312', 'Delayed');
  assert.strictEqual(S.patches.find(p => p.t === 'tblO').f['Delivery Performance'], 'Delayed');   // same write
  assert.strictEqual(S.toasts.slice(-1)[0], 'Στην αποθήκη ✓ — με καθυστέρηση');
});

test('C1-11: the import deliveries header counts like the KPI and names the intake apart', async () => {
  const { ctx, S } = load();
  await ctx.renderDailyOps();
  const head = () => (S.content.innerHTML.match(/ΠΑΡΑΔΟΣΕΙΣ ΕΙΣΑΓΩΓΗΣ<span>([^<]*)<\/span>/) || [])[1];
  assert.strictEqual(head(), '1 · 0 δηλωμένες · 1 παραλαβή αποθήκης');
  await ctx._opsDel('recLOT0000000312', 'On Time');
  assert.strictEqual(head(), '1 · 0 δηλωμένες · 1 παραλαβή αποθήκης', 'the intake is not a declared client delivery');
  assert.match(S.content.innerHTML, /ΠΑΡΑΔΟΣΕΙΣ<\/div>\s*<div class="do-kpi-v">0 <small>\/ 1 δηλωμένη/);
});

test('X5 (D1): a piece matched by an export borrows no vehicle — loose, the K6 hint; an ordinary import still inherits', async () => {
  const pcM = { id: 'recPC80000000008', fields: { Direction: 'Import', Client: ['recCLIA'], 'Loading DateTime': TODAY, 'Delivery DateTime': dayOff(2), Status: 'Pending', 'Total Pallets': 3, 'Stock Lot': ['recSTOCKLOT1'], 'Stock Lot Order No': 312 } };
  const impB = { id: 'recIMP9000000009', fields: { Direction: 'Import', Client: ['recCLIB'], 'Loading DateTime': TODAY, 'Delivery DateTime': dayOff(2), Status: 'Assigned', 'Total Pallets': 9 } };
  const exps = [{ id: 'recEXP8', fields: { 'Matched Import ID': 'recPC80000000008', Truck: ['recTRK1'] } }, { id: 'recEXP9', fields: { 'Matched Import ID': 'recIMP9000000009', Truck: ['recTRK1'] } }];
  const { ctx, S } = load({ day: [pcM, impB], exps });
  await ctx.renderDailyOps();
  const pr = rowText(S.content.innerHTML, 'recPC80000000008');
  assert.ok(!/Φορτώθηκε/.test(pr) && /χωρίς φορτηγό — από το ΑΠΟΘΕΜΑ/.test(pr), pr);
  assert.ok(!/ΑΒΓ-1234/.test(pr), 'the piece is drawn with its export\'s truck');
  assert.ok(/ΑΒΓ-1234/.test(rowText(S.content.innerHTML, 'recIMP9000000009')), 'pair-inherit for an ordinary import is unchanged');
});

test('D1 (round-1 isLoose: Group ID does not count): a truckless piece with a stale Group ID is loose here too', async () => {
  const D1 = Object.assign(Object.create(OrdersStock), { isLoose: f => OrdersStock.isPiece(f) && !getLinkedId(f['Truck']) && !getLinkedId(f['Partner']) && f['Status'] !== 'Delivered' });
  const stale = { id: 'recPCA000000000A', fields: { Direction: 'Import', Client: ['recCLIA'], 'Loading DateTime': dayOff(-2), 'Delivery DateTime': dayOff(1), Status: 'Pending', 'Group ID': 'GI-OLD|recIMPX', 'Total Pallets': 4, 'Stock Lot': ['recSTOCKLOT1'], 'Stock Lot Order No': 312 } };
  const { ctx, S } = load({ OrdersStock: D1 });
  ctx.atGetAll = (orig => async (t, o) => { const r = await orig(t, o); return t === 'tblO' && o.filterByFormula.startsWith('AND(IS_BEFORE({Loading DateTime}') ? r.concat([JSON.parse(JSON.stringify(stale))]) : r; })(ctx.atGetAll);
  await ctx.renderDailyOps();
  const z = zrowOf(S.content.innerHTML, 'recPCA000000000A');
  assert.ok(z && !/Φορτώθηκε/.test(z) && /χωρίς φορτηγό — από το ΑΠΟΘΕΜΑ/.test(z), z);
});

// ── Round 3 X3 (critic-1 R2-4) ───────────────────────────────────────────────
// The top-bar Undo of a lot intake also undoes its pallet movement. The facade
// stub arms the undo the way core/api.js atPatch does for a cached ORDERS
// record (type 'patch' + the fields it held); getUndoAction/_undoSet/atPatch
// and the feeder are recorded, nothing runs for real.
function undoWorld() {
  const w = load();
  const { ctx, S } = w;
  S.undo = null; S.seq = [];
  const prev = { Status: 'Assigned', 'Delivery Performance': null, 'Actual Delivery Date': null };
  const orig = ctx.atSafePatch;
  ctx.atSafePatch = async (t, id, f) => { const r = await orig(t, id, f); if (t === 'tblO') S.undo = { type: 'patch', tableId: t, recId: id, prevFields: prev, label: id, ts: Date.now() }; return r; };
  ctx.getUndoAction = () => S.undo;
  ctx._undoSet = a => { S.undo = { ...a, ts: Date.now() }; };
  ctx.atPatch = async (t, id, f) => { S.seq.push(['atPatch', t, id, f]); return { id, fields: f }; };
  ctx.plOnLotIntakeUndone = async id => { S.seq.push(['plOnLotIntakeUndone', id]); };
  return { ...w, prev };
}

test('X3 (R2-4): the Revert of a lot intake takes its pallet movement with it — the order first, then the movement', async () => {
  const { ctx, S, prev } = undoWorld();
  await ctx.renderDailyOps();
  await ctx._opsDel('recLOT0000000312', 'On Time');
  assert.strictEqual(S.undo && S.undo.type, 'create', 'the plain field Revert leaves the pending intake behind: ' + JSON.stringify(S.undo));
  assert.strictEqual(S.undo.recId, 'recLOT0000000312');
  assert.strictEqual(await S.undo.undo(), true);
  assert.deepStrictEqual(S.seq, [['atPatch', 'tblO', 'recLOT0000000312', prev], ['plOnLotIntakeUndone', 'recLOT0000000312']]);
  assert.strictEqual(S.toasts.slice(-1)[0], 'Reverted recLOT0000000312', 'the same words the plain Revert says');
});

test('X3: a lot declared from the overdue zone gets the same undo; an ordinary delivery keeps the plain Revert', async () => {
  const { ctx, S } = undoWorld();
  await ctx.renderDailyOps();
  const lot = fixtures().day[0];
  ctx.OPS.overdue = [{ id: lot.id, fields: Object.assign({}, lot.fields, { 'Delivery DateTime': dayOff(-1) }) }];
  await ctx._opsOvAct(lot.id, 'On Time');
  assert.strictEqual(S.undo && S.undo.type, 'create', JSON.stringify(S.undo));
  await ctx._opsDel('recIMP0000000001', 'On Time');
  assert.strictEqual(S.undo.type, 'patch', 'an ordinary order has no intake movement: its Revert is untouched');
});

// T226 (ValueDriven 1/12/2026): production 1/12, 6 orders. An order in today's list AND the overdue loadings
// (by design, 3/9) named its stops twice; with over 90 stop ids the two copies fell in different batches, both
// came back, and «Φορτώθηκε» on a one-loading order opened two points, stamped one and left the order Assigned.
test('T226: an order in two lists holds each stop once, and «Φορτώθηκε» writes the order', async () => {
  const X = 'recT226X00000001';
  const xo = { id: X, fields: { Direction: 'Export', Client: ['recCLIB'], 'Loading DateTime': dayOff(-1), 'Delivery DateTime': TODAY, Status: 'Assigned', Truck: ['recTRK1'], 'Total Pallets': 10, 'ORDER STOPS': ['recT226L00000001', 'recT226U00000001'] } };
  const xs = [
    { id: 'recT226L00000001', fields: { 'Parent Order': [X], 'Stop Type': 'Loading', 'Stop Number': 1, Location: ['recLOC1'] } },
    { id: 'recT226U00000001', fields: { 'Parent Order': [X], 'Stop Type': 'Unloading', 'Stop Number': 1, Location: ['recLOC2'] } },
  ];
  // 95 other orders with one stop each, AFTER X in today's list: X's first copy is in batch 1, its second in batch 2.
  const pad = n => String(n).padStart(4, '0');
  const fill = Array.from({ length: 95 }, (_, i) => ({ id: 'recT226F00' + pad(i) + 'xx', fields: { Direction: 'Import', Client: ['recCLIA'], 'Loading DateTime': TODAY, 'Delivery DateTime': dayOff(2), Status: 'Assigned', Truck: ['recTRK1'], 'Total Pallets': 1, 'ORDER STOPS': ['recT226S00' + pad(i) + 'xx'] } }));
  const fillStops = fill.map(o => ({ id: o.fields['ORDER STOPS'][0], fields: { 'Parent Order': [o.id], 'Stop Type': 'Loading', 'Stop Number': 1, Location: ['recLOC1'] } }));
  const { ctx, S } = load({ day: [xo, ...fill], ovL: [xo], stops: [...xs, ...fillStops] });
  await ctx.renderDailyOps();
  assert.ok(ctx.OPS.intl.some(r => r.id === X) && ctx.OPS.overdueLoads.some(r => r.id === X), 'X is in both lists');
  assert.ok(S.calls.filter(c => c.table === 'tblS').length >= 2, 'the stops came in more than one batch');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(ctx.OPS._stopsByOrder[X].map(s => s.id).sort())), ['recT226L00000001', 'recT226U00000001'], 'each stop once');
  await ctx._opsStat(X, 'In Transit');
  assert.deepStrictEqual(S.patches.map(p => p.t + ':' + p.id), ['tblS:recT226L00000001', 'tblO:' + X], 'the stop, then the order');
  assert.strictEqual(S.patches[1].f.Status, 'In Transit');
  assert.ok(!ctx.OPS.overdueLoads.some(r => r.id === X), 'the loaded order leaves the zone');
});

// T227 (ValueDriven 1/12/2026): production order 813 had all three loading points stamped and was still Assigned
// (its write never followed, T226). The row's «Φορτώθηκε» only opened the points and a stamped point has no
// button, so nothing on the page could finish it. Once every point is stamped the row's button finishes the order.
const t227 = (stype, perfs, extra = {}) => {
  const X = 'recT227X0000000' + (stype === 'Loading' ? 'L' : 'U');
  const sid = n => 'recT227S' + stype[0] + '000000' + n;
  const o = { id: X, fields: Object.assign({ Direction: 'Export', Client: ['recCLIB'], 'Loading DateTime': stype === 'Loading' ? TODAY : dayOff(-1), 'Delivery DateTime': stype === 'Loading' ? dayOff(2) : TODAY, Status: stype === 'Loading' ? 'Assigned' : 'In Transit', Truck: ['recTRK1'], 'Total Pallets': 10, 'ORDER STOPS': perfs.map((_, i) => sid(i + 1)) }, extra) };
  const stops = perfs.map((p, i) => ({ id: sid(i + 1), fields: Object.assign({ 'Parent Order': [X], 'Stop Type': stype, 'Stop Number': i + 1, Location: ['recLOC' + (i + 1)] }, p ? { Performance: p, 'Completed At': TODAY + 'T06:00:00.000Z', 'Completed By': 'Pantelis' } : {}) }));
  return { X, o, stops };
};
const mainBtn = (html, id, word) => { const m = rowText(html, id).match(new RegExp(`<button class="do-btn"[^>]*onclick="([^"]*)"[^>]*>${word}</button>`)); return m ? m[1] : null; };

test('T227: loading, every point stamped, order Assigned: the row button writes In Transit, and nothing else', async () => {
  const { X, o, stops } = t227('Loading', ['On Time', 'On Time', 'On Time']);
  const { ctx, S } = load({ day: [o], stops });
  await ctx.renderDailyOps();
  const on = mainBtn(S.content.innerHTML, X, 'Φορτώθηκε');
  assert.ok(on && /_opsStat\(/.test(on) && !/_opsToggleStops/.test(on), 'the row button finishes the order: ' + on);
  await ctx._opsStat(X, 'In Transit');
  assert.deepStrictEqual(S.patches.map(p => p.t + ':' + p.id), ['tblO:' + X], 'one write, the order; no point is stamped again');
  assert.strictEqual(S.patches[0].f.Status, 'In Transit');
});

test('T227: loading, one point still open: the row button still opens the points and writes nothing', async () => {
  const { X, o, stops } = t227('Loading', ['On Time', null]);
  const { ctx, S } = load({ day: [o], stops });
  await ctx.renderDailyOps();
  assert.ok(/_opsToggleStops/.test(mainBtn(S.content.innerHTML, X, 'Φορτώθηκε') || ''), 'opens the points');
  await ctx._opsStat(X, 'In Transit');
  assert.deepStrictEqual(S.patches, [], 'nothing written');
});

test('T227: delivery, every point stamped: «Παραδόθηκε» closes the order with the points\' result (one Delayed → Delayed)', async () => {
  const { X, o, stops } = t227('Unloading', ['On Time', 'Delayed']);
  const { ctx, S } = load({ day: [o], stops });
  await ctx.renderDailyOps();
  const on = mainBtn(S.content.innerHTML, X, 'Παραδόθηκε');
  assert.ok(on && /_opsDel\(/.test(on), 'the row button finishes the order: ' + on);
  await ctx._opsDel(X, 'On Time');
  assert.deepStrictEqual(S.patches.map(p => p.t + ':' + p.id), ['tblO:' + X], 'one write, the order');
  assert.strictEqual(S.patches[0].f.Status, 'Delivered');
  assert.strictEqual(S.patches[0].f['Delivery Performance'], 'Delayed', 'the points\' result, not the button\'s On Time');
});

test('T227: «Καθυστέρηση» on a row with several points still opens them, stamped or not', async () => {
  const { X, o, stops } = t227('Loading', ['On Time', 'On Time']);
  const { ctx, S } = load({ day: [o], stops });
  await ctx.renderDailyOps();
  assert.ok(/class="do-late-btn" onclick="event.stopPropagation\(\);_opsToggleStops\('recT227X0000000L'\)"/.test(rowText(S.content.innerHTML, X)), rowText(S.content.innerHTML, X));
});

test('T227: an overdue delivery, every point stamped: «Παραδόθηκε» closes it with the points\' result, on their day', async () => {
  const { X, o, stops } = t227('Unloading', ['Delayed', 'On Time'], { 'Delivery DateTime': dayOff(-2) });
  stops.forEach(x => { x.fields['Completed At'] = dayOff(-2) + 'T09:00:00.000Z'; });
  const { ctx, S } = load({ ov: [o], stops });
  await ctx.renderDailyOps();
  assert.ok(ctx.OPS.overdue.some(r => r.id === X), 'X is in the overdue deliveries');
  await ctx._opsOvAct(X, 'On Time');
  assert.deepStrictEqual(S.patches.map(p => p.t + ':' + p.id), ['tblO:' + X], 'one write, the order');
  assert.strictEqual(S.patches[0].f['Delivery Performance'], 'Delayed');
  assert.strictEqual(S.patches[0].f['Actual Delivery Date'], dayOff(-2), 'the day the points were stamped, not today');
});

test('T227: a Veroia Switch export finished from points stamped yesterday gets yesterday as «VS CD Date»', async () => {
  const { X, o, stops } = t227('Loading', ['On Time', 'On Time'], { 'Veroia Switch': true, 'Loading DateTime': dayOff(-1) });
  stops.forEach(x => { x.fields['Completed At'] = dayOff(-1) + 'T08:00:00.000Z'; });
  const { ctx, S } = load({ ovL: [o], stops });
  await ctx.renderDailyOps();
  await ctx._opsStat(X, 'In Transit');
  assert.strictEqual(S.patches.length, 1, JSON.stringify(S.patches));
  assert.strictEqual(S.patches[0].f.Status, 'In Transit');
  assert.strictEqual(S.patches[0].f['VS CD Date'], dayOff(-1), 'the points\' day; the VS chain moves the national load to it');
});

test('T227: a lot with several intake points keeps «Παραλαβή (καθυστέρηση)» opening the points', async () => {
  const { X, o, stops } = t227('Unloading', ['On Time', 'On Time'], { Direction: 'Import', 'Own Stock Lot': 'recSTOCKLOT1', 'Is Partner Trip': true, Partner: ['recPRT1'], Truck: undefined });
  const { ctx, S } = load({ day: [o], stops });
  await ctx.renderDailyOps();
  const row = rowText(S.content.innerHTML, X);
  assert.ok(/class="do-late-btn do-2l" onclick="event\.stopPropagation\(\);_opsToggleStops\('recT227X0000000U'\)"/.test(row), row);
});

test('T227: a delivery finished from points stamped yesterday writes yesterday as «Actual Delivery Date»', async () => {
  const { X, o, stops } = t227('Unloading', ['On Time', 'On Time']);
  stops.forEach(x => { x.fields['Completed At'] = dayOff(-1) + 'T09:00:00.000Z'; });
  const { ctx, S } = load({ day: [o], stops });
  await ctx.renderDailyOps();
  await ctx._opsDel(X, 'On Time');
  assert.strictEqual(S.patches[0].f['Actual Delivery Date'], dayOff(-1));
});

test('T227: points stamped on different days: the finish takes the latest; the opened points close', async () => {
  const { X, o, stops } = t227('Loading', ['On Time', 'On Time'], { 'Veroia Switch': true, 'Loading DateTime': dayOff(-3) });
  stops[0].fields['Completed At'] = dayOff(-1) + 'T08:00:00.000Z';
  stops[1].fields['Completed At'] = dayOff(-3) + 'T08:00:00.000Z';
  const { ctx, S } = load({ ovL: [o], stops });
  await ctx.renderDailyOps();
  ctx._opsToggleStops(X);
  assert.ok(ctx.OPS._expanded && ctx.OPS._expanded.has(X), 'the points are open before the click');
  await ctx._opsStat(X, 'In Transit');
  assert.strictEqual(S.patches[0].f['VS CD Date'], dayOff(-1), 'the latest point\'s day');
  assert.ok(!ctx.OPS._expanded.has(X), 'the finished row does not stay open');
});
