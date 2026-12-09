// Rig — national load board, wave 4 (126, owner 29/11 «πρώτα φορτίο, μετά παραγγελία»), in the WHOLE app: the sheet over the
// Weekly National, the real national order form, a fake /plan/* that keeps what is written. Judged by the bodies that reached
// /plan/* and by the DOM, never by a toast. Synthetic data only (public repo).
//   type     a line typed on a day: a place of the catalogue + pallets → ONE apply {free, location_id}; a place that is not in
//            the catalogue keeps the field open in red and says why, nothing is sent
//   order    the line's «—» → «Νέα παραγγελία…» → the national order form opens over the sheet filled with the line (side,
//            day, place, pallets, Veroia); saved → POST /plan/orders; the board sends the order (POST /plan/loads/send) and,
//            when the form closes, ties the line (ONE apply: the free point down, the order's point up)
// Usage (cwd: the main repo, for playwright): node <worktree>/tests/critics/load-board-wave4-rig.js [type order] [--shots <dir>]
'use strict';
const path = require('path');
const K = require('./wn5-rig-kit.js');

const FROM = '2026-10-12', DAY = '2026-10-14';
const SHEET = '#wn5-loads';
const ORDER = '.wi4-dlg[role="dialog"][data-wn5="order"]';

// the base the board reads (121 plan_loads_read + 126), kept by the fake writes below
function base() {
  // one order that waits (the board draws days only from what it has), at another place: the «—» offers it before the button
  return { from: FROM, today: '2026-10-13', points: [{ shipment_id: 501, side: 'ANODOS', order_id: null, nat_order_id: 6001, reference: 'NO-6001', client: 'ΠΕΛΑΤΗΣ Β',
    day: DAY, location_id: 2, place: 'ATHENS TEST', n: 4, pallets: 4, sent: true }], loads: [], notices: [], hours: [{ side: 'ANODOS', location_id: 4, place: 'LARISA TEST', hour: '07:30', at: '2026-10-01T05:00:00Z' }] };
}
function plan(st) {
  const place = (id) => (K.LOOKUPS.locations.find((l) => l.id === id) || {}).name;
  return {
    'GET /plan/loads': async () => [200, st.read],
    'POST /plan/loads/apply': async (e) => {
      const b = e.body || {}, ids = { new: {}, free: {} };
      st.applies.push(b);
      for (const [k, v] of Object.entries(b.set || {})) {
        const m = /^load:(\w+):(\w+)$/.exec(k); if (!m) continue;
        let rt = m[1]; if (/^new/.test(rt)) { rt = st.nextRt++; ids.new[k] = rt; } else rt = +rt;
        const L = st.read.loads, i = L.findIndex((l) => l.rt_id === rt && l.side === m[2]);
        if (v === null) { if (i >= 0) L.splice(i, 1); continue; }
        const lines = v.lines.map((x) => {
          if (x.free == null) return x;
          const id = st.nextShip++; ids.free[x.free] = id;
          st.read.points.push({ shipment_id: id, unordered: true, side: m[2], place: place(x.location_id), location_id: x.location_id, n: x.pallets, pallets: x.pallets, day: v.day, sent: true });
          return { shipment_id: id, pallets: x.pallets, hour: x.hour };
        });
        const l = { rt_id: rt, side: m[2], day: v.day, local: v.local, truck: null, lines, other: 0 };
        if (i >= 0) L[i] = l; else L.push(l);
      }
      // a free point no line names any more is deleted, as 126 does (7a, target 0)
      const named = new Set(st.read.loads.flatMap((l) => l.lines.map((x) => x.shipment_id)));
      st.read.points = st.read.points.filter((p) => !p.unordered || named.has(p.shipment_id));
      return [200, { ok: true, ids, notice_ids: [] }];
    },
    'POST /plan/loads/send': async (e) => {
      st.sends.push(e.body);
      st.read.points.filter((p) => p.nat_order_id === e.body.nat_order_id).forEach((p) => { p.sent = e.body.sent; });
      return [200, { ok: true }];
    },
    'POST /plan/orders': async (e) => {
      st.orders.push(e.body);
      const o = (e.body.orders || [])[0] || {}, s = (o.shipments || [])[0] || {};
      st.read.points.push({ shipment_id: 8001, side: e.body.direction || 'ANODOS', order_id: null, nat_order_id: 7001, reference: o.reference || null, client: 'ΠΕΛΑΤΗΣ Α',
        day: DAY, location_id: s.origin_location_id, place: place(s.origin_location_id), n: s.pallets, pallets: s.pallets, sent: false });
      return [200, { ok: true, ids: { nat_order_ids: [7001] }, warnings: [] }];
    },
  };
}
async function open(browser, origin) {
  const st = { read: base(), applies: [], sends: [], orders: [], nextRt: 901, nextShip: 9001 };
  const { page, S } = await K.openApp(browser, origin, { viewport: { width: 1440, height: 900 }, plan: plan(st),
    config: (body) => body.replace(/WN_LOADS:\s*(false|true|'pilot')/, 'WN_LOADS: true').replace(/const WN_LOADS_FROM = '[^']*';/, `const WN_LOADS_FROM = '${FROM}';`) });
  await page.evaluate(() => WN5Loads.open());
  await page.waitForTimeout(700);
  return { page, S, st };
}
const sr = (page, fn, arg) => page.evaluate(([f, a]) => (0, eval)('(' + f + ')')(document.getElementById('wn5-loads').shadowRoot, a), [fn.toString(), arg]);
async function typeLine(page, place, n) {
  await page.locator(`${SHEET} [data-slot="${DAY}"]`).first().click();
  const box = page.locator(`${SHEET} .addin`);
  await box.locator('input').first().fill(place);
  await box.locator('input').last().fill(String(n));
  await box.locator('input').last().press('Enter');
  await page.waitForTimeout(500);
}

async function type({ browser, origin, ok, scn, shots }) {
  const { page, S, st } = await open(browser, origin);
  ok(scn, 'the sheet opened over the Weekly', await page.evaluate(() => !document.getElementById('wn5-loads').hidden), S.pageErrors);
  // a place that is not in the catalogue: the field stays, red, the strip says why, nothing is sent
  await page.locator(`${SHEET} [data-slot="${DAY}"]`).first().click();
  const box = page.locator(`${SHEET} .addin`);
  await box.locator('input').first().fill('NOWHERE TEST');
  await box.locator('input').last().fill('5');
  await box.locator('input').last().press('Enter');
  await page.waitForTimeout(300);
  const bad = await sr(page, (R) => ({ open: !!R.querySelector('.addin'), red: !!R.querySelector('.addin input.bad[aria-invalid="true"]'), msg: (R.querySelector('#msg') || {}).textContent || '' }));
  ok(scn, 'an unknown place keeps the field open in red and says why; nothing sent', bad.open && bad.red && /δεν είναι στις Τοποθεσίες/.test(bad.msg) && !st.applies.length, bad);
  if (shots) await page.screenshot({ path: path.join(shots, 'built-w4-1-unknown-place.png') });
  await box.locator('input').first().press('Escape');
  await page.waitForTimeout(200);
  // the place as he types it (lower case): one place of the catalogue
  await typeLine(page, 'larisa test', 6);
  const a = st.applies[0], set = a && Object.values(a.set)[0];
  ok(scn, 'ONE apply that makes the point: {free, location_id 4, pallets 6}', st.applies.length === 1 && !!set && set.lines.length === 1 && /^x\d+$/.test(set.lines[0].free) && set.lines[0].location_id === 4 && set.lines[0].pallets === 6, st.applies);
  const line = await sr(page, (R) => { const r = R.querySelector('.row.free'); return r ? { text: r.textContent, title: r.getAttribute('title') } : null; });
  ok(scn, 'the line is drawn without an order, under the catalogue\'s name', !!line && /LARISA TEST/.test(line.text) && /χωρίς παραγγελία/.test(line.title), line);
  const hint = await page.evaluate(() => { const B = WN5Loads.board, f = B.S.frames[0], it = f && f.items[0]; return it ? B.hint(f, it) : null; });
  ok(scn, 'the base\'s last hour for the place is offered (126 hours)', hint === '07:30', hint);
  if (shots) await page.screenshot({ path: path.join(shots, 'built-w4-2-free-line.png') });
  ok(scn, 'no page errors', !S.pageErrors.length, S.pageErrors);
  await page.context().close();
}

async function order({ browser, origin, ok, scn, shots }) {
  const { page, S, st } = await open(browser, origin);
  await typeLine(page, 'LARISA TEST', 6);
  // the «—» of the line, then «Νέα παραγγελία…»
  await page.locator(`${SHEET} .row.free .rf`).click();
  await page.waitForTimeout(200);
  const pop = await sr(page, (R) => { const l = R.querySelector('.lk'); return l ? { btn: !!l.querySelector('[data-neworder]'), ref: !!l.querySelector('.lkin'), rows: l.querySelectorAll('.lkrow').length, day: (l.querySelector('.lkrow em') || {}).textContent, focus: !!R.activeElement && R.activeElement.classList.contains('lkrow') } : null; });
  ok(scn, 'the «—» offers the order that waits (focused) and then «Νέα παραγγελία…»; no reference field', !!pop && pop.btn && !pop.ref && pop.rows === 1 && pop.focus, pop);
  ok(scn, 'the row says the day of the order: two orders of one place are told apart without the mouse', !!pop && pop.day === 'Τετ 14/10', pop);
  if (shots) await page.screenshot({ path: path.join(shots, 'built-w4-3-popover.png') });
  await page.locator(`${SHEET} [data-neworder]`).click();
  await page.waitForSelector(ORDER, { timeout: 5000 }).catch(() => {});
  await page.waitForTimeout(400);
  const pre = await page.evaluate((sel) => { const f = document.querySelector(sel); if (!f) return null;
    const rows = (k) => [...f.querySelectorAll(`.wn5f-rows[data-k="${k}"] .wn5f-row`)].map((r) => ({ label: (document.getElementById('ls_' + r.dataset.pid) || {}).value, rec: (document.getElementById('lv_' + r.dataset.pid) || {}).value,
      pal: r.querySelector('[data-f="pal"]').value }));
    return { dir: f.querySelector('#wn5f-dir').value, vday: f.querySelector('#wn5f-vday').value, load: rows('load'), drop: rows('drop'),
      pending: !!document.getElementById('wn5-loads').shadowRoot.querySelector('.row.free.pending') }; }, ORDER);
  ok(scn, 'the form opens over the sheet filled with the line: ΑΝΟΔΟΣ, the place + 6 pallets, Veroia, the day',
    !!pre && pre.dir === 'ANODOS' && pre.load[0].rec === 'recWn5LocLar' && pre.load[0].pal === '6' && pre.drop[0].rec === 'recJucKOhC1zh4IP3' && /14/.test(pre.vday || '') && pre.pending, pre);
  if (shots) await page.screenshot({ path: path.join(shots, 'built-w4-4-form-filled.png') });
  // he adds the client and saves
  await page.evaluate((sel) => { const f = document.querySelector(sel), cid = f.querySelector('[data-cpick]').dataset.cpick; fhPickLinked(cid, 'recWn5Cli41', 'ΠΕΛΑΤΗΣ Α'); }, ORDER);
  await page.locator(`${ORDER} [data-act="save"]`).click();
  await page.waitForTimeout(1200);
  const ob = st.orders[0] || {}, o0 = (ob.orders || [])[0] || {}, s0 = (o0.shipments || [])[0] || {};
  ok(scn, 'ONE POST /plan/orders: client 41, the place → Veroia, 6 pallets', st.orders.length === 1 && o0.client_id === 41 && s0.origin_location_id === 4 && s0.dest_location_id === 1 && s0.pallets === 6, ob);
  ok(scn, 'the board sent the new order to the board (POST /plan/loads/send)', st.sends.length === 1 && st.sends[0].nat_order_id === 7001 && st.sends[0].sent === true, st.sends);
  ok(scn, 'nothing is tied while the form is open (nothing moves under his hand)', st.applies.length === 1, st.applies.length);
  if (shots) await page.screenshot({ path: path.join(shots, 'built-w4-5-saved.png') });
  await page.locator(`${ORDER} .wn5f-ft [data-act="cancel"]`).click();
  await page.waitForTimeout(1000);
  const tie = st.applies[1], ex = tie && Object.values(tie.expect)[0], set = tie && Object.values(tie.set)[0];
  ok(scn, 'closed: ONE apply ties the line - expect the free point 9001 × 6, set the order\'s point 8001 × 6',
    st.applies.length === 2 && !!ex && JSON.stringify(ex.lines) === JSON.stringify([{ shipment_id: 9001, pallets: 6, hour: null }]) && JSON.stringify(set.lines) === JSON.stringify([{ shipment_id: 8001, pallets: 6, hour: null }]), st.applies);
  const after = await sr(page, (R) => ({ free: R.querySelectorAll('.row.free').length, rows: R.querySelectorAll('#right .row[data-ship]').length, left: R.querySelectorAll('#left .row[data-ship]').length, msg: (R.querySelector('#msg') || {}).textContent || '' }));
  ok(scn, 'the line now has its order (on the left the new order stays, faint: all of it is in a load); no line without an order is left', after.free === 0 && after.rows === 1 && after.left === 2 && !/έμεινε χωρίς παραγγελία/.test(after.msg), after);
  if (shots) await page.screenshot({ path: path.join(shots, 'built-w4-6-tied.png') });
  ok(scn, 'no page errors', !S.pageErrors.length, S.pageErrors);
  await page.context().close();
}

K.run({ scenarios: { type, order }, globals: ['WN5Loads', 'WN5Form', 'PlanIds'], go: 'load board wave 4 in the app: free lines from the catalogue, the order form from a line, the tie' });
