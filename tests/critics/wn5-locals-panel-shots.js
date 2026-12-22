// Screenshots before / after (owner 9/12/2026, «τα τοπικα θελω να εμφανιζονται στον κατω πινακα με τα τοπικα»): the
// local pickups near Veroia leave the days of the trucks' table for «ΤΟΠΙΚΑ», at 1440. The SAME synthetic scenario on
// two trees (rule 8/11: screenshot + table of differences):
//   WN5_SHOT_TAG=before WN5_TREE=<git archive of origin/main> node tests/critics/wn5-locals-panel-shots.js --shots <dir>
//   WN5_SHOT_TAG=after  node tests/critics/wn5-locals-panel-shots.js --shots <dir>
// Prints one «FACTS» line per item; on the after tree it also presses «Ανάθεση» of a pickup in ΤΟΠΙΚΑ and checks that the
// assignment window opens on that load (no write: the window is only opened). Synthetic data only.
'use strict';
const K = require('./wn5-rig-kit.js');

const TAG = process.env.WN5_SHOT_TAG || 'shot';
const facts = (item, o) => console.log('FACTS ' + TAG + ' ' + item + ' ' + JSON.stringify(o));
// Veroia (1) at 40.52 / 22.20; a pickup 14 km away (6), Athens far (2); coordinates only in the reference LOCATIONS
const COORD = { recJucKOhC1zh4IP3: [40.52, 22.2], recWn5LocAth: [37.98, 23.72], recWn5LocAsp: [38.06, 23.59], recWn5LocLar: [39.64, 22.42],
  recWn5LocThe: [40.64, 22.94], recWn5LocNea: [40.64, 22.25] };
function lookups() {
  const lk = K.clone(K.LOOKUPS);
  lk.locations.push({ id: 6, legacy_id: 'recWn5LocNea', name: 'NEAR TEST', address: 'Test Street 6, 59100', city: 'Veria area', phone: 'TEST-PHONE-06' });
  return lk;
}
const facadeLocs = () => lookups().locations.map((l) => ({ id: l.legacy_id, fields: { Name: l.name, City: l.city, Country: 'GR', Latitude: COORD[l.legacy_id][0], Longitude: COORD[l.legacy_id][1] } }));
function board() {
  const b = K.week();
  const vs = (piece_id, order_id, client, ref, from, day, pallets) => ({ piece_id, shipment_id: piece_id + 1000, kind: 'vs_export', order_id, nat_order_id: null,
    order_stop_id: null, pallets, leave_by: null, position_location_id: from, nat_from_location_id: from, nat_to_location_id: 1, nat_ready_day: day, nat_due_day: day,
    overdue: day < '2026-10-10', is_stock: false, client_id: 41, client, reference: ref, temperature_c: 4, pallet_exchange: false, load_from: null, load_to: null,
    deliver_from: null, deliver_to: null, price: null });
  b.waiting.push(vs(4401, 2401, 'ΠΕΛΑΤΗΣ Α', 'VS-T401', 6, '2026-10-14', 8),      // local pickup this week
    vs(4402, 2402, 'ΠΕΛΑΤΗΣ Γ', 'VS-T402', 2, '2026-10-14', 12),                  // far, this week
    vs(4403, 2403, 'ΠΕΛΑΤΗΣ Β', 'VS-T403', 2, '2026-09-29', 6),                   // old, far
    vs(4404, 2404, 'ΠΕΛΑΤΗΣ Α', 'VS-T404', 3, '2026-10-01', 4),                   // old, far
    vs(4405, 2405, 'ΠΕΛΑΤΗΣ Δ', 'VS-T405', 6, '2026-10-15', 5),                   // local pickup, another day
    vs(4406, 2406, 'ΠΕΛΑΤΗΣ Ε', 'VS-T406', 6, '2026-10-02', 3));                  // old local pickup
  b.waiting[b.waiting.length - 6].parent_piece_id = null;   // a base from 114 on: 4401 can split, so «⋯» shows in the shot
  return b;
}
const view = (page) => page.evaluate(() => {
  const t = (x) => (x ? x.textContent.replace(/\s+/g, ' ').trim() : null);
  const vis = (x) => x.getClientRects().length > 0;
  return {
    day_groups: [...document.querySelectorAll('#content .wn5 .wn5-dgrp-h')].map(t),
    rows: [...document.querySelectorAll('#content .wn5-row[data-piece]')].filter(vis).map((x) => x.dataset.piece),
    loc_tiles: [...document.querySelectorAll('#content .wn5-row .wn5-un-loc')].filter(vis).length,
    band_loc: t(document.querySelector('#content .wn5-q-loc')),
    locals_head: t(document.querySelector('#content .wn5-locals > summary')),
    locals_picks: [...document.querySelectorAll('#content .wn5-locals .wn5-loc-pick')].map((x) => x.dataset.piece + '@' + x.dataset.date + (vis(x) ? '' : ' (folded)')),
    locals_old: t(document.querySelector('#content .wn5-locals .wn5-loc-old > summary')),
    locals_more: [...document.querySelectorAll('#content .wn5-locals .wn5-loc-pick .wn5-wmore')].map((x) => x.closest('.wn5-loc-pick').dataset.piece),
    day_heads: [...document.querySelectorAll('#content .wn5-dayloc')].map(t),
  };
});

async function d01({ browser, origin, ok, shots }) {
  const { page, S } = await K.openApp(browser, origin, { board: board(), lookups: lookups(), facadeLocs: facadeLocs(), viewport: { width: 1440, height: 900 } });
  await page.waitForTimeout(800);   // the reference LOCATIONS land and the board paints again
  facts('01-board', await view(page));
  if (shots) await page.screenshot({ path: `${shots}/${TAG}-01-board.png`, fullPage: true });
  const loc = await page.$('#content .wn5-locals');
  if (loc) {
    const old = await page.$('#content .wn5-locals .wn5-loc-old > summary');
    if (old) await old.click();
    await page.waitForTimeout(150);
    await loc.scrollIntoViewIfNeeded();
    facts('02-locals', await view(page));
    if (shots) await loc.screenshot({ path: `${shots}/${TAG}-02-locals.png` });
  }
  if (TAG === 'after') {
    const v = await view(page);
    ok('d01', 'the local pickups are no rows of a day', !v.rows.includes('4401') && !v.rows.includes('4405') && !v.rows.includes('4406'), v.rows);
    ok('d01', 'the far ones stay rows', v.rows.includes('4402'), v.rows);
    ok('d01', 'ΤΟΠΙΚΑ holds the three pickups, each on its day', ['4401@2026-10-14', '4405@2026-10-15', '4406@2026-10-10'].every((x) => v.locals_picks.includes(x)), v.locals_picks);
    ok('d01', '«⋯ Σπάσε» stays on the pickup that can split', v.locals_more.includes('4401'), v.locals_more);
    const b = await page.$('#content .wn5-locals .wn5-loc-pick[data-piece="4401"] [data-act="assign"]');
    ok('d01', '«Ανάθεση» on the pickup', !!b);
    if (b) {
      const before = S.plan.filter((x) => x.m !== 'GET').length;
      await b.click();
      await page.waitForTimeout(500);
      const dlg = await page.evaluate(() => { const d = document.querySelector('.wi4-dlg[role="dialog"], .wn5-dlg'); return d ? d.textContent.replace(/\s+/g, ' ').slice(0, 200) : null; });
      ok('d01', 'the assignment window opens on that load', !!dlg && /VS-T401|ΠΕΛΑΤΗΣ Α|NEAR TEST/.test(dlg), dlg);
      ok('d01', 'opening it writes nothing', S.plan.filter((x) => x.m !== 'GET').length === before);
      if (shots) await page.screenshot({ path: `${shots}/${TAG}-03-assign.png` });
    }
  }
  await page.context().close();
}

// «Στον πίνακα φορτίων» only on a row the load board would show (owner 9/12: the icon on a W50 row before Tue 8/12 only
// said «μένει εδώ»). The board open (WN_LOADS) from Wed 14/10: the rows of the days before it and the old requests carry
// no icon, the rows from 14/10 on keep it.
async function d02({ browser, origin, ok, shots }) {
  const { page } = await K.openApp(browser, origin, { board: board(), lookups: lookups(), facadeLocs: facadeLocs(), viewport: { width: 1440, height: 900 },
    config: (body) => body.replace(/WN_LOADS:\s*(false|true|'pilot')/, 'WN_LOADS: true').replace(/const WN_LOADS_FROM = '[^']*';/, "const WN_LOADS_FROM = '2026-10-14';") });
  await page.waitForTimeout(800);
  const old = await page.$('#content .wn5-dgrp-old > summary');
  if (old) await old.click();
  await page.waitForTimeout(150);
  const tob = await page.evaluate(() => [...document.querySelectorAll('#content [data-act="to-board"]')]
    .map((x) => x.closest('[data-piece]')).filter(Boolean).map((x) => x.dataset.piece));
  facts('04-to-board', { tob });
  if (TAG === 'after') {
    ok('d02', 'no «Στον πίνακα» on loads before the board\'s first day (4403, 4404 old; 4406 old pickup)', !['4403', '4404', '4406'].some((p) => tob.includes(p)), tob);
    ok('d02', 'the icon stays from 14/10 on (4402, 4401, 4405)', ['4402', '4401', '4405'].every((p) => tob.includes(p)), tob);
  }
  if (shots) await page.screenshot({ path: `${shots}/${TAG}-04-to-board.png`, fullPage: true });
  await page.context().close();
}

K.run({ scenarios: { d01, d02 }, globals: ['WN5', 'WN5Act'], go: 'pickups in ΤΟΠΙΚΑ, «Ανάθεση» opens the window' });
