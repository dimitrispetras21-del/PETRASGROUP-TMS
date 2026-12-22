// Rig — National v5, «what was sent to the load board leaves the Weekly» (owner 8/12, code review xhigh 8/12):
// the pieces the board marks board_sent (waiting[] since 124, hub[] since 128) are neither a row, nor a line of a
// cycle's «+», nor taken along when the rest of their order is assigned. Judged by what the press hands to
// WN5Act.assign (the body of the plan write) and by the lines the «+» window lists; never by a toast.
// Board: tests/critics/wn5-board-sent-shots.js's (4101 national sent; VS-T201 at Veroia: 4301 sent, 4302 not).
// Usage (cwd = a tree with node_modules): node tests/critics/wn5-board-sent-rig.js [sent-rows sent-assign sent-plus to-board
//        to-board-part to-board-refused to-board-added to-board-early to-board-off]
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

// «Στον πίνακα» (owner 8/12: «κατευθείαν να ανοίγουν»): one press on a waiting row sends its order (POST /plan/loads/send,
// expect = what the Weekly saw), the row leaves, and the board opens on that order with its point marked
const FROM = '2026-10-12';
function toBoardApp(browser, origin, b0, o = {}) {
  const st = { sends: [], board: b0 };
  const pts = () => [{ shipment_id: 5201, side: 'ANODOS', order_id: null, nat_order_id: 3101, reference: 'N-T101', client: 'ΠΕΛΑΤΗΣ Α', day: '2026-10-14',
    location_id: 3, place: 'ASPROPYRGOS TEST', n: 8, pallets: 8, sent: st.sends.some((x) => x.nat_order_id === 3101) },
  { shipment_id: 5301, side: 'KATHODOS', order_id: 2201, nat_order_id: null, reference: 'VS-T201', client: 'ΠΕΛΑΤΗΣ Β', day: '2026-10-15',
    location_id: 2, place: 'ATHENS TEST', n: 10, pallets: 10, sent: true }];
  return K.openApp(browser, origin, { board: b0, viewport: { width: 1440, height: 900 },
    config: (body) => body.replace(/WN_LOADS:\s*(false|true|'pilot')/, 'WN_LOADS: true').replace(/const WN_LOADS_FROM = '[^']*';/, `const WN_LOADS_FROM = '${o.from || FROM}';`),
    plan: {
      'GET /plan/loads': async () => [200, { from: FROM, today: '2026-10-13', points: pts(), loads: [], notices: [], hours: [] }],
      'POST /plan/loads/send': async (e, S2) => {
        st.sends.push(e.body);
        // o.refuse(body): the base's answer for a send it refuses (expect not what it holds), else it writes
        const no = o.refuse && o.refuse(e.body);
        if (no) return no;
        const b = JSON.parse(JSON.stringify(st.board));
        for (const w of b.waiting.concat(b.hub)) if ((e.body.nat_order_id != null && w.nat_order_id === e.body.nat_order_id) || (e.body.order_id != null && w.order_id === e.body.order_id)) w.board_sent = true;
        st.board = b; S2.board = b;
        return [200, { ok: true, op: 'plan_board_send', dry_run: false, sent: true, ids: { shipment_ids: [] }, warnings: [], notice_ids: [] }];
      },
    } }).then((x) => Object.assign(x, { st }));
}
const sheet = (page) => page.evaluate(() => { const h = document.getElementById('wn5-loads'); const sr = h && h.shadowRoot; const cur = sr && sr.querySelector('#left .row.cur');
  return { open: !!h && !h.hidden, kind: typeof WN5Loads !== 'undefined' && WN5Loads.board ? WN5Loads.board.S.kind : null, cur: cur ? cur.textContent.replace(/\s+/g, ' ').trim() : null,
    msg: sr && sr.querySelector('#msg') ? sr.querySelector('#msg').textContent.trim() : null }; });
async function scnToBoard({ browser, origin, ok, scn, shots }) {
  const b0 = board(); for (const w of b0.waiting) w.board_sent = false;
  const { page, S, st } = await toBoardApp(browser, origin, b0);
  ok(scn, '«Στον πίνακα» on the waiting national row, none on a row of a truck', await K.count(page, `${ROW(4101)} [data-act="to-board"]`) === 1
    && await K.count(page, '#content .wn5-row[data-rt] [data-act="to-board"]') === 0);
  if (shots) await page.screenshot({ path: `${shots}/to-board-01-row.png` });
  await page.click(`${ROW(4101)} [data-act="to-board"]`);
  await page.waitForTimeout(1500);
  ok(scn, 'ONE POST /plan/loads/send {nat_order_id:3101, sent:true, expect:false}', JSON.stringify(st.sends) === JSON.stringify([{ nat_order_id: 3101, sent: true, expect: false }]), st.sends);
  ok(scn, 'the row left the Weekly (board_sent)', await K.count(page, ROW(4101)) === 0);
  const sh = await sheet(page);
  ok(scn, 'the board is open on the ΑΝΟΔΟΣ tab with the order\'s point marked', sh.open && sh.kind === 'A' && /ASPROPYRGOS TEST/.test(sh.cur || ''), sh);
  if (shots) await page.screenshot({ path: `${shots}/to-board-02-open.png` });
  await done(page, S, ok, scn);
}
// an order the board already holds in part (VS-T201: 4301 sent): the send says so (expect true), never board_changed
async function scnToBoardPart({ browser, origin, ok, scn }) {
  const { page, S, st } = await toBoardApp(browser, origin, board());
  await page.click(`${ROW(4302)} [data-act="to-board"]`);
  await page.waitForTimeout(1500);
  ok(scn, 'POST /plan/loads/send {order_id:2201, sent:true, expect:true}', JSON.stringify(st.sends) === JSON.stringify([{ order_id: 2201, sent: true, expect: true }]), st.sends);
  const sh = await sheet(page);
  ok(scn, 'the board opens on the ΚΑΘΟΔΟΣ tab with VS-T201 marked', sh.open && sh.kind === 'K' && /ATHENS TEST/.test(sh.cur || ''), sh);
  await done(page, S, ok, scn);
}
// a refusal (someone changed it meanwhile, both ways refused): said on the Weekly in the Worker's words, the row stays,
// the board does not open. The one retry is «on the board» (expect true), never the other way
async function scnToBoardRefused({ browser, origin, ok, scn }) {
  const b0 = board(); for (const w of b0.waiting) w.board_sent = false;
  const { page, S, st } = await toBoardApp(browser, origin, b0, { refuse: () => K.planErr(422, 'PLAN_RULE', 'board_changed') });
  await page.click(`${ROW(4101)} [data-act="to-board"]`);
  await page.waitForTimeout(1000);
  const strip = await K.text(page, '#content .wn5-strip');
  ok(scn, 'two sends, expect false then true, nothing more', JSON.stringify(st.sends.map((x) => x.expect)) === '[false,true]', st.sends);
  ok(scn, 'refused board_changed → said on the Weekly, the row stays, no board opened', !!strip && await K.count(page, ROW(4101)) === 1
    && !(await sheet(page)).open, strip);
  await done(page, S, ok, scn);
}
// a point added later to an order already on the board: the Weekly sees nothing of it sent, the base refuses expect
// false; the send says «on the board» and the board opens (121: the next send marks the new point)
async function scnToBoardAdded({ browser, origin, ok, scn }) {
  const b0 = board(); for (const w of b0.waiting) w.board_sent = false;
  const { page, S, st } = await toBoardApp(browser, origin, b0, { refuse: (b) => (b.expect ? null : K.planErr(422, 'PLAN_RULE', 'board_changed')) });
  await page.click(`${ROW(4101)} [data-act="to-board"]`);
  await page.waitForTimeout(1500);
  ok(scn, 'expect false refused, expect true written', JSON.stringify(st.sends.map((x) => x.expect)) === '[false,true]', st.sends);
  ok(scn, 'the row left and the board opened on it', await K.count(page, ROW(4101)) === 0 && (await sheet(page)).open, await sheet(page));
  await done(page, S, ok, scn);
}
// an order of a day before the board's first day (WN_LOADS_FROM): sent, it would leave the Weekly and never show on the
// board. Owner 9/12: the row offers no «Στον πίνακα» at all (WN5L.boardEarly); the send keeps the same rule as its safety
// net (an icon drawn before the start day moved): not sent, said why, the row stays
async function scnToBoardEarly({ browser, origin, ok, scn }) {
  const b0 = board(); for (const w of b0.waiting) w.board_sent = false;
  const { page, S, st } = await toBoardApp(browser, origin, b0, { from: '2026-10-16' });
  ok(scn, 'no «Στον πίνακα» on a row before the board\'s first day', await K.count(page, `${ROW(4101)} [data-act="to-board"]`) === 0);
  await page.evaluate((sel) => {
    const row = document.querySelector(sel);
    const b = document.createElement('button'); b.dataset.act = 'to-board'; row.appendChild(b);
    return WN5Act.toBoard(b);
  }, ROW(4101));
  await page.waitForTimeout(800);
  const strip = await K.text(page, '#content .wn5-strip');
  ok(scn, 'no send; «Ο πίνακας φορτίων δείχνει από Παρ 16/10: …»; the row stays; no board', !st.sends.length && /δείχνει από Παρ 16\/10/.test(strip || '')
    && await K.count(page, ROW(4101)) === 1 && !(await sheet(page)).open, { sends: st.sends, strip });
  await done(page, S, ok, scn);
}
// the board switch off: no button (the board is not there to open)
async function scnToBoardOff({ browser, origin, ok, scn }) {
  const b0 = board(); for (const w of b0.waiting) w.board_sent = false;
  const { page, S } = await K.openApp(browser, origin, { board: b0, config: (body) => body.replace(/WN_LOADS:\s*(false|true|'pilot')/, 'WN_LOADS: false') });
  ok(scn, 'WN_LOADS off: no «Στον πίνακα»', await K.count(page, '[data-act="to-board"]') === 0 && await K.count(page, ROW(4101)) === 1);
  await done(page, S, ok, scn);
}

K.run({
  scenarios: { 'sent-rows': scnRows, 'sent-assign': scnAssign, 'sent-plus': scnPlus, 'to-board': scnToBoard, 'to-board-part': scnToBoardPart,
    'to-board-refused': scnToBoardRefused, 'to-board-added': scnToBoardAdded, 'to-board-early': scnToBoardEarly, 'to-board-off': scnToBoardOff },
  globals: ['WN5', 'WN5Act'],
  go: 'a piece sent to the load board is no row, no «+» line, and never assigned with the rest of its order',
}).catch((e) => { console.error(e); process.exit(1); });
