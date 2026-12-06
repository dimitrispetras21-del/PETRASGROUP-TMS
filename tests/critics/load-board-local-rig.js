// Rig — «Τοπικό» of the national load board (127, owner 6/12/2026: «αν φορτιο ειναι τοπικο, τοτε δεν ειναι στον πινακα
// μακρινων»), in the WHOLE app: the Weekly National with a fake /plan/* that keeps what is written. Judged by the bodies that
// reached /plan/* and by the DOM, never by a toast. Synthetic data only (public repo).
//   assign   a local load of the board is no row of the lanes and no «ΠΡΟΣ ΑΝΑΘΕΣΗ»; ΤΟΠΙΚΑ holds it with «Ανάθεση»; the form
//            (driver *, truck *) sends ONE POST /plan/loads/local {rt_id, side, driver_id, truck_id, request_id}; after the
//            re-read the panel names the driver and offers «Αλλαγή» + «Ακύρωση»
//   cancel   «Ακύρωση» → confirm → ONE POST {rt_id, side, cancel: true}, no request_id; the load stays local, without a driver
//   warn     a point without a loading: «!» with its words on hover (owner 14/11: no explanations on screen)
// Usage (cwd: the main repo, for playwright): node <worktree>/tests/critics/load-board-local-rig.js [assign cancel warn] [--shots <dir>]
'use strict';
const path = require('path');
const K = require('./wn5-rig-kit.js');

const DLG = '.wi4-dlg[role="dialog"][data-wn5="local"]';
const P = '/plan/loads/local';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const pick = (page, sel, value) => page.$eval(sel, (s, v) => { s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, value);
const name = (list, id, k) => (K.LOOKUPS[list].find((x) => x.id === id) || {})[k] || null;

// the kit week + a local ΑΝΟΔΟΣ load of the board on Wed 14/10: two supplier points (Larisa 6π, Athens 4π) → Veroia
function board(ll) {
  const b = K.week();
  const NX = { nat_order_id: 3301, reference: 'N-T301', client_id: 43, client: 'ΠΕΛΑΤΗΣ Γ', temperature_c: 4 };
  const NY = { nat_order_id: 3302, reference: 'N-T302', client_id: 42, client: 'ΠΕΛΑΤΗΣ Β', temperature_c: 4 };
  const st = (id, seq, loc, from, to, legs, l) => Object.assign(K.stop(id, seq, 'ANODOS', loc, from, to, legs), { has_vehicle: false, local_loading: l || null });
  b.cycles.push({ rt_id: 960, code: 'RT-T960', trip_type: 'OWNED', truck_id: null, truck: null, trailer_id: null, trailer: null, driver_id: null, driver: null,
    partner_id: null, partner: null, partner_rate: null, start_at: '2026-10-14T07:00:00+03:00', end_at: '2026-10-14T13:00:00+03:00',
    date_start: '2026-10-14', date_end: '2026-10-14', ended: false, board: [{ side: 'ANODOS', local: true }],
    stops: [
      st(1601, 1, 4, '2026-10-14T07:00:00+03:00', '2026-10-14T08:00:00+03:00', [K.leg(5601, 4601, 'load', 6, NX)], ll && ll[0]),
      st(1602, 2, 2, '2026-10-14T09:00:00+03:00', '2026-10-14T10:00:00+03:00', [K.leg(5602, 4602, 'load', 4, NY)], ll && ll[1]),
      st(1603, 3, 1, '2026-10-14T12:00:00+03:00', '2026-10-14T13:00:00+03:00', [K.leg(5601, 4601, 'unload', 6, NX), K.leg(5602, 4602, 'unload', 4, NY)])] });
  return b;
}
const loading = (id, d, t) => ({ local_move_id: id, driver_id: d, driver: name('drivers', d, 'full_name'), move_date: '2026-10-14', time_from: null, time_to: null,
  truck_id: t, truck: name('trucks', t, 'license_plate') });
function plan(st) {
  return {
    [`POST ${P}`]: async (e, S) => {
      const b = e.body || {};
      st.posts.push(b);
      const c = S.board.cycles.find((x) => x.rt_id === b.rt_id);
      const pts = c.stops.filter((s) => s.side === b.side && s.legs.some((l) => l.act === 'load'));
      if (b.cancel) {
        const ids = pts.filter((s) => s.local_loading).map((s) => s.local_loading.local_move_id);
        pts.forEach((s) => { s.local_loading = null; });
        return [200, { ok: true, op: 'plan_board_local_assign', dry_run: false, ids: { rt_id: b.rt_id, side: b.side, local_move_ids: ids }, warnings: [], notice_ids: [], already: !ids.length }];
      }
      const ids = pts.map((s) => { s.local_loading = loading(st.next++, b.driver_id, b.truck_id); return s.local_loading.local_move_id; });
      return [200, { ok: true, op: 'plan_board_local_assign', dry_run: false, already: false, ids: { rt_id: b.rt_id, side: b.side, local_move_ids: ids, kept: [] }, warnings: [], notice_ids: [] }];
    },
  };
}
async function open(browser, origin, ll) {
  const st = { posts: [], next: 7101 };
  const { page, S } = await K.openApp(browser, origin, { viewport: { width: 1440, height: 900 }, board: board(ll), plan: plan(st) });
  await page.waitForSelector('#content .wn5-locals', { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(400);
  return { page, S, st };
}
const panel = (page) => page.evaluate(() => {
  const mv = document.querySelector('#content .wn5-locals [data-lb="960"]');
  const row = mv && mv.closest('.wn5-loc-row');
  return mv ? { text: mv.textContent, who: row.querySelector('.wn5-loc-who').textContent,
    acts: [...mv.querySelectorAll('button')].map((b) => b.dataset.act + ':' + b.textContent),
    bang: (mv.querySelector('.wn5-loc-bang') || {}).title || null } : null;
});
async function shotLocals(page, shots, file) {
  if (!shots) return;
  await page.$eval('#content .wn5-locals', (e) => e.scrollIntoView({ block: 'center' })).catch(() => {});
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(shots, file) });
}

async function assign({ browser, origin, ok, scn, shots }) {
  const { page, S, st } = await open(browser, origin);
  const lanes = await page.evaluate(() => !!document.querySelector('#wn5-rows [data-key="rt:960"]'));
  ok(scn, 'the local load is no row of the lanes (no «ΠΡΟΣ ΑΝΑΘΕΣΗ», no number)', !lanes, lanes);
  const p0 = await panel(page);
  ok(scn, 'ΤΟΠΙΚΑ: one «Φορτίο» with its points and «Ανάθεση», «προς ανάθεση», no trip code', !!p0 && /Φορτίο/.test(p0.text) && /LARISA TEST · 6π, ATHENS TEST · 4π/.test(p0.text)
    && JSON.stringify(p0.acts) === JSON.stringify(['local-board:Ανάθεση']) && /προς ανάθεση/.test(p0.who) && !/RT-T960/.test(p0.text) && !p0.bang, p0);
  await shotLocals(page, shots, 'built-127-1-panel.png');
  await page.click('#content .wn5-locals [data-act="local-board"][data-rt="960"]');
  await page.waitForSelector(DLG, { timeout: 5000 }).catch(() => {});
  const f0 = await page.evaluate((D) => { const d = document.querySelector(D); return d ? { title: d.textContent.slice(0, 120), what: (d.querySelector('[data-what]') || {}).textContent,
    off: d.querySelector('[data-act="save"]').disabled } : null; }, DLG);
  ok(scn, 'the form: «Τοπικό φορτίο · Άνοδος · Τετ 14/10», the points, save off until driver and truck', !!f0 && /Τοπικό φορτίο · Άνοδος/.test(f0.title) && /Τετ 14\/10/.test(f0.title)
    && /LARISA TEST · 6π, ATHENS TEST · 4π/.test(f0.what) && f0.off, f0);
  await pick(page, `${DLG} select[data-driver]`, '33');
  await pick(page, `${DLG} select[data-truck]`, '13');
  if (shots) await page.screenshot({ path: path.join(shots, 'built-127-2-form.png') });
  await page.click(`${DLG} [data-act="save"]`);
  await page.waitForTimeout(1200);
  const b = st.posts[0] || {};
  ok(scn, 'ONE POST /plan/loads/local {rt_id 960, side ANODOS, driver 33, truck 13} + a request_id', st.posts.length === 1 && b.rt_id === 960 && b.side === 'ANODOS'
    && b.driver_id === 33 && b.truck_id === 13 && !('trailer_id' in b) && UUID.test(b.request_id || ''), st.posts);
  ok(scn, 'the board was read again after the save', S.plan.filter((x) => x.m === 'GET' && x.path === '/plan/board').length >= 2, S.plan.map((x) => x.m + ' ' + x.path));
  const p1 = await panel(page);
  ok(scn, 'the panel names the driver and the plate, «Αλλαγή» + «Ακύρωση»; still no lane row', !!p1 && /Driver Test 03/.test(p1.who) && /TST-2106 · τοπικός/.test(p1.who)
    && JSON.stringify(p1.acts) === JSON.stringify(['local-board:Αλλαγή', 'local-board-cancel:Ακύρωση'])
    && !(await page.evaluate(() => !!document.querySelector('#wn5-rows [data-key="rt:960"]'))), p1);
  await shotLocals(page, shots, 'built-127-3-assigned.png');
  ok(scn, 'no page errors', !S.pageErrors.length, S.pageErrors);
  await page.context().close();
}

async function cancel({ browser, origin, ok, scn, shots }) {
  const { page, S, st } = await open(browser, origin, [loading(7001, 31, 11), loading(7002, 31, 11)]);
  await page.click('#content .wn5-locals [data-act="local-board-cancel"][data-rt="960"]');
  await page.waitForSelector(DLG, { timeout: 5000 }).catch(() => {});
  if (shots) await page.screenshot({ path: path.join(shots, 'built-127-4-cancel.png') });
  await page.click(`${DLG} [data-act="confirm"]`);
  await page.waitForTimeout(1200);
  ok(scn, 'ONE POST {rt_id 960, side ANODOS, cancel true}, no request_id', st.posts.length === 1 && JSON.stringify(st.posts[0]) === JSON.stringify({ rt_id: 960, side: 'ANODOS', cancel: true }), st.posts);
  const p = await panel(page);
  ok(scn, 'the load stays local, without a driver: «Ανάθεση» again', !!p && JSON.stringify(p.acts) === JSON.stringify(['local-board:Ανάθεση']) && /χωρίς τοπικό οδηγό/.test(p.who), p);
  ok(scn, 'no page errors', !S.pageErrors.length, S.pageErrors);
  await page.context().close();
}

async function warn({ browser, origin, ok, scn, shots }) {
  const { page, S } = await open(browser, origin, [loading(7001, 31, 11), null]);
  const p = await panel(page);
  ok(scn, 'one point without a loading: «!» whose words are on hover', !!p && p.bang === 'Ένα σημείο χωρίς φόρτωση με τοπικό', p);
  if (shots) {
    await page.$eval('#content .wn5-locals', (e) => e.scrollIntoView({ block: 'center' })).catch(() => {});
    await page.hover('#content .wn5-locals [data-lb="960"] .wn5-loc-bang').catch(() => {});
    await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(shots, 'built-127-5-warn.png') });
  }
  ok(scn, 'no page errors', !S.pageErrors.length, S.pageErrors);
  await page.context().close();
}

K.run({ scenarios: { assign, cancel, warn }, globals: ['WN5Act', 'PlanIds'], go: '«Τοπικό» in the app: out of the lanes, its local driver from ΤΟΠΙΚΑ, the cancel, the «!»' });
