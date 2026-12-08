// Rig — National v5, «what was sent to the load board leaves the Weekly» (owner 8/12, code review xhigh 8/12):
// the pieces the board marks board_sent (waiting[] since 124, hub[] since 128) are neither a row, nor a line of a
// cycle's «+», nor taken along when the rest of their order is assigned. Judged by what the press hands to
// WN5Act.assign (the body of the plan write) and by the lines the «+» window lists; never by a toast.
// Board: tests/critics/wn5-board-sent-shots.js's (4101 national sent; VS-T201 at Veroia: 4301 sent, 4302 not).
// Usage (cwd = a tree with node_modules): node tests/critics/wn5-board-sent-rig.js [sent-rows sent-assign sent-plus]
//        WN5_TREE=<git archive origin/main> node tests/critics/wn5-board-sent-rig.js   (plain-main proof: NO-GO, exit 1)
// Exit: 0 green · 1 a check failed · 2 unknown scenario.
'use strict';
const K = require('./wn5-rig-kit.js');

const ROW = (id) => `#content .wn5-row[data-piece="${id}"]`;
const hubPiece = (piece_id, order_stop_id, pallets, board_sent) => ({ piece_id, shipment_id: piece_id + 1000, kind: 'vs_import', order_id: 2201,
  nat_order_id: null, order_stop_id, pallets, is_stock: false, leave_by: null, overdue: false, nat_ready_day: '2026-10-14', nat_due_day: '2026-10-15',
  inbound_rt_id: null, client_id: 42, client: 'ΠΕΛΑΤΗΣ Β', reference: 'VS-T201', temperature_c: 2, nat_to_location_id: 2, for_split: false,
  load_from: '2026-10-14T05:00:00+00:00', load_to: '2026-10-14T07:00:00+00:00', deliver_from: '2026-10-15T06:00:00+00:00', deliver_to: '2026-10-15T08:00:00+00:00',
  board_sent });
function board() {
  const b = K.week();
  for (const w of b.waiting) w.board_sent = w.piece_id === 4101;
  b.hub = [hubPiece(4301, 6301, 6, true), hubPiece(4302, 6302, 4, false)];
  return b;
}
async function done(page, S, ok, scn) {
  ok(scn, 'no page errors', !S.pageErrors.length, S.pageErrors);
  await page.context().close();
}

async function scnRows({ browser, origin, ok, scn }) {
  const { page, S } = await K.openApp(browser, origin, { board: board() });
  ok(scn, 'the sent national load 4101 is no row', await K.count(page, ROW(4101)) === 0);
  ok(scn, 'VS-T201 is one row of its piece not sent (4302), 4 pallets', await K.count(page, ROW(4302)) === 1 && await K.count(page, ROW(4301)) === 0,
    await K.text(page, ROW(4302)));
  ok(scn, 'the band counts what left: «στον πίνακα · 2»', /στον πίνακα · 2/.test(await K.text(page, '#content .wn5-q-board')), await K.text(page, '#content .wn5-q-board'));
  await done(page, S, ok, scn);
}
// an order sent in part: its row assigns the pieces the Weekly shows, never the sent one (plan_put_group would take it)
async function scnAssign({ browser, origin, ok, scn }) {
  const { page, S } = await K.openApp(browser, origin, { board: board() });
  await page.evaluate(() => { const f = WN5Act.assign; window.__src = []; WN5Act.assign = function (src) { window.__src.push(JSON.parse(JSON.stringify(src))); return f.apply(this, arguments); }; });
  await page.click(`${ROW(4302)} [data-act="assign"]`);
  await page.waitForTimeout(600);
  const src = await page.evaluate(() => window.__src);
  ok(scn, '«ΠΡΟΣ ΑΝΑΘΕΣΗ» of VS-T201 → assign {pieces:[4302], band:{order_id:2201}}, no group, never 4301',
    JSON.stringify(src) === JSON.stringify([{ pieces: [{ piece_id: 4302 }], band: { order_id: 2201 } }]), src);
  await done(page, S, ok, scn);
}
// a cycle's «+» lists what waits for a truck: the sent pieces are the load board's
async function scnPlus({ browser, origin, ok, scn }) {
  const { page, S } = await K.openApp(browser, origin, { board: board() });
  const lines = [];
  for (const side of ['KATHODOS', 'ANODOS']) {
    await page.click(`#content .wn5-row[data-rt="102"] .wn5-plus[data-side="${side}"]`).catch(() => {});
    await page.waitForTimeout(500);
    lines.push(...await page.evaluate(() => [...document.querySelectorAll('.wn5-pline[data-piece]')].map((x) => Number(x.dataset.piece))));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
  }
  ok(scn, 'the «+» of both sides lists 4302 and neither 4101 nor 4301', lines.includes(4302) && !lines.includes(4101) && !lines.includes(4301), lines);
  await done(page, S, ok, scn);
}

K.run({
  scenarios: { 'sent-rows': scnRows, 'sent-assign': scnAssign, 'sent-plus': scnPlus },
  globals: ['WN5', 'WN5Act'],
  go: 'a piece sent to the load board is no row, no «+» line, and never assigned with the rest of its order',
}).catch((e) => { console.error(e); process.exit(1); });
