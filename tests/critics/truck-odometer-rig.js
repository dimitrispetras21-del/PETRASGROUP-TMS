// Rig — the truck's kilometres (122, owner 14/12/2026): list column, side panel, form. Judged by the DOM and by what
// reached the fake facade. Synthetic trucks only (public repo). SHOTS=<dir> also writes screenshots.
//   fresh  list «Χιλιόμετρα», «—» without a device; the panel's number and hour; the form's field is locked, never sent
//   stale  one old truck is named on the bar; its panel names the day of the number
//   fail   the kilometres' read fails: the bar and the panel say so; a failed SERVICE read leaves the number alone
// Usage: node tests/critics/truck-odometer-rig.js [fresh stale fail]
'use strict';
const path = require('path');
const K = require('./wn5-rig-kit.js');
const NOW = new Date('2026-12-14T08:00:00Z');
const TRUCKS = [['recTrk1', 'TST-1001', 'DAF', 'XG+'], ['recTrk2', 'TST-1002', 'VOLVO', 'FH 500'], ['recTrk3', 'TST-1003', 'SCANIA', 'R450']]
  .map(([id, p, b, m], i) => ({ id, fields: { 'License Plate': p, Country: 'GR', Brand: b, Model: m, Year: 2021 + i, 'Euro Standard': 'Euro 6', 'Tare Weight kg': 7420 + i, VIN: 'TESTVIN000000000' + i, Active: true } }));
const odo = (n, id, km, at) => ({ id: 'odo' + n, fields: { Truck: [id], 'Odometer km': km, 'Checked At': at, Decreased: false } });
const FRESH = [odo(1, 'recTrk1', 503218, '2026-12-14T00:30:00Z'), odo(2, 'recTrk2', 87040, '2026-12-14T00:30:00Z')];
const SERVICE = [{ id: 'recMh1', fields: { Truck: ['recTrk1'], 'Vehicle Plate': 'TST-1001', Date: '2026-10-02', Description: 'Λάδια', Type: 'Service', Cost: 420, 'Odometer km': 488100 } }];

async function open(browser, origin, o = {}) {
  const { page, S } = await K.openApp(browser, origin, { role: 'owner', viewport: o.viewport || { width: 1440, height: 900 } });
  await page.clock.setFixedTime(NOW);
  const st = { patches: [] };
  await page.route(`**/${K.HOST}/v0/**`, async (route) => {
    const req = route.request(); const p = new URL(req.url()).pathname;
    const json = (b, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(b) });
    // a cut answer fails the read without Chrome's own «Failed to load resource» line, which the kit counts as an app error
    const broken = () => route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"records":' });
    if (/tblEAPExIAjiA3asD/.test(p)) {
      if (req.method() === 'PATCH') { const b = JSON.parse(req.postData()); st.patches.push(b); return json({ id: 'recTrk1', fields: TRUCKS[0].fields }); }
      return p.endsWith('/recTrk1') ? json(TRUCKS[0]) : json({ records: TRUCKS });
    }
    if (/tblOdo4Kq9GtXm2Lw/.test(p)) return (o.odo || st.odo) === 'fail' ? broken() : json({ records: o.odo || FRESH });
    if (/tbllPbPPd6N3zEZF1/.test(p)) return o.service === 'fail' ? broken() : json({ records: SERVICE });
    return req.method() === 'GET' ? json({ records: [] }) : route.fallback();
  });
  await page.evaluate(() => navigate('trucks'));
  await page.waitForSelector('#row_recTrk1', { timeout: 8000 });
  await page.waitForTimeout(700);
  return { page, S, st };
}
const list = (page) => page.evaluate(() => {
  const i = [...document.querySelectorAll('#trucks_table th')].findIndex((t) => /Χιλιόμετρα/.test(t.textContent));
  return { col: i, cells: [...document.querySelectorAll('#trucks_table tr[id^="row_"]')].map((r) => r.children[i] && r.children[i].textContent.trim()), note: (document.getElementById('ev2_odo_warn') || {}).textContent || '' };
});
const panel = async (page, id) => { await page.click('#row_' + id); await page.waitForTimeout(500); return page.evaluate((x) => ({ km: document.getElementById(`ec_${x}_km`).textContent.trim(), svc: document.getElementById(`ec_${x}_kmsvc`).textContent.trim() }), id); };
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') }); };

async function fresh({ browser, origin, ok, scn }) {
  const { page, S, st } = await open(browser, origin);
  const l = await list(page);
  ok(scn, 'the list shows the km with a thousands dot, «—» for the truck without a reading', JSON.stringify(l.cells) === JSON.stringify(['503.218 km', '87.040 km', '—']), l);
  ok(scn, 'fresh readings: nothing on the bar', l.note === '', l.note);
  await shot(page, 'list-1440');
  const p = await panel(page, 'recTrk1');
  ok(scn, 'side panel: number, Geotab and hour; the service reading under it', /^503\.218χλμGeotab · Δευ 14\/12 02:30$/.test(p.km) && /488\.100 χλμ/.test(p.svc), p);
  await shot(page, 'panel-1440');
  const p3 = await panel(page, 'recTrk3');
  ok(scn, 'a truck without a reading says so, never 0', p3.km === 'Χωρίς ένδειξη από το Geotab.', p3);
  await page.evaluate(() => openEntityEdit('trucks', 'recTrk1'));
  await page.waitForSelector('#ef__odoText');
  const f = await page.evaluate(() => { const e = document.getElementById('ef__odoText'); return { v: e.value, off: e.disabled }; });
  ok(scn, 'the form shows the km with their day, locked', f.v === '503.218 · Δευ 14/12' && f.off, f);
  await shot(page, 'form-1440');
  await page.fill('#ef_Model', 'XG TEST');
  await page.evaluate(() => saveEntityRecord('trucks', 'recTrk1'));
  await page.waitForTimeout(800);
  ok(scn, 'a save sends the model and never the km', st.patches.length === 1 && /XG TEST/.test(JSON.stringify(st.patches)) && !/odo|Odometer|503/.test(JSON.stringify(st.patches)), st.patches);
  ok(scn, 'after the save the list still shows the km', (await list(page)).cells[0] === '503.218 km', await list(page));
  ok(scn, 'no page errors', !S.pageErrors.length, S.pageErrors);
  await page.context().close();
  for (const w of [1280, 1920]) {
    const x = await open(browser, origin, { viewport: { width: w, height: 900 } });
    await panel(x.page, 'recTrk1'); await shot(x.page, 'panel-' + w);
    await x.page.context().close();
  }
}
async function stale({ browser, origin, ok, scn }) {
  const { page } = await open(browser, origin, { odo: [FRESH[0], odo(2, 'recTrk2', 87040, '2026-12-05T10:31:00Z')] });
  const l = await list(page);
  ok(scn, 'the bar names the truck with the old number', l.note === '⚠ Παλιά χιλιόμετρα: TST-1002', l);
  const p = await panel(page, 'recTrk2');
  ok(scn, 'its panel names the day of the number', /87\.040.*⚠ ένδειξη της Σάβ 5\/12/.test(p.km), p);
  await shot(page, 'stale-1440');
  await page.context().close();
}
async function fail({ browser, origin, ok, scn }) {
  let x = await open(browser, origin, { odo: 'fail' });
  await x.page.waitForTimeout(1500);
  const l = await list(x.page);
  ok(scn, 'the bar says the km did not load; the cells stay «—»', l.note === '⚠ Τα χιλιόμετρα δεν φόρτωσαν' && l.cells.every((c) => c === '—'), l);
  const p = await panel(x.page, 'recTrk1');
  await x.page.waitForTimeout(1000);
  ok(scn, 'the panel says it too', /Δεν φόρτωσαν τα χιλιόμετρα/.test(await x.page.evaluate(() => document.getElementById('ec_recTrk1_km').textContent)), p);
  await x.page.evaluate(() => openEntityEdit('trucks', 'recTrk1'));
  ok(scn, 'the form says it too', (await x.page.evaluate(() => document.getElementById('ef__odoText').value)) === 'δεν φόρτωσαν');
  await x.page.context().close();
  // read once, then the next read fails while the truck list still comes from the cache; two renders at once
  x = await open(browser, origin);
  x.st.odo = 'fail';
  await x.page.evaluate(async () => { invalidateCache(TABLES.TRUCK_ODOMETER); await Promise.all([renderEntity('trucks'), renderEntity('trucks')]); });
  await x.page.waitForTimeout(2500);
  const again = await list(x.page);
  ok(scn, 'a later failed read leaves no earlier number, and one warning', again.cells.every((c) => c === '—') && (await x.page.evaluate(() => document.querySelectorAll('#ev2_odo_warn').length)) === 1, again);
  await x.page.context().close();
  x = await open(browser, origin, { service: 'fail' });
  await panel(x.page, 'recTrk1'); await x.page.waitForTimeout(1500);
  const t = await x.page.evaluate(() => document.getElementById('ec_recTrk1_km').textContent);
  ok(scn, 'a failed service history leaves the Geotab number', /503\.218/.test(t), t);
  await x.page.context().close();
}
K.run({ scenarios: { fresh, stale, fail }, globals: ['OdometerView'],
  // the two reads broken on purpose, and the fake PATCH that does not answer _expect
  designedConsole: [/^\[TMS ERROR\] (trucks odometer|entity card: odometer|entity card: maint history|atPatch _expect ignored)/],
  go: 'the kilometres show where the owner asked' });
