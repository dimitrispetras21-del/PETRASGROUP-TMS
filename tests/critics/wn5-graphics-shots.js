// Screenshots before / after of the Weekly National graphics pass (owner 8/12: margins, bands, density), at 1440 and
// 1920. The scenario of wn5-local-old-shots.js (a local pickup and two old requests, so every item of the band shows).
//   WN5_SHOT_TAG=before WN5_TREE=<git archive of origin/main> node tests/critics/wn5-graphics-shots.js --shots <dir>
//   WN5_SHOT_TAG=after  node tests/critics/wn5-graphics-shots.js --shots <dir>
// Prints the measured heights of the bands above the table. Never fails a check. Synthetic data only.
// Prints one «FACTS» line per item (the words on screen). Never fails a check. Synthetic data only.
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
    vs(4404, 2404, 'ΠΕΛΑΤΗΣ Α', 'VS-T404', 3, '2026-10-01', 4));                  // old, far
  return b;
}
const measure = (page) => page.evaluate(() => {
  const h = (s) => { const e = document.querySelector('#content .wn5 ' + s); return e ? Math.round(e.getBoundingClientRect().height) : null; };
  const top = (s) => { const e = document.querySelector('#content .wn5 ' + s); return e ? Math.round(e.getBoundingClientRect().top) : null; };
  return { q: h('.wn5-q'), door: h('.wn5-loads-door'), cols: h('.wn5-cols'), cols_top: top('.wn5-cols'),
    loc_rows: [...document.querySelectorAll('#content .wn5-loc-row')].map((x) => Math.round(x.getBoundingClientRect().height)) };
});

function shot(width) {
  return async ({ browser, origin, shots }) => {
    const { page } = await K.openApp(browser, origin, { board: board(), lookups: lookups(), facadeLocs: facadeLocs(), viewport: { width, height: 1000 } });
    await page.waitForTimeout(800);
    facts(String(width), await measure(page));
    if (shots) {
      await page.screenshot({ path: `${shots}/${TAG}-${width}-top.png` });
      await page.screenshot({ path: `${shots}/${TAG}-${width}-full.png`, fullPage: true });
    }
    await page.context().close();
  };
}

K.run({ scenarios: { w1280: shot(1280), w1440: shot(1440), w1920: shot(1920) }, globals: ['WN5', 'WN5Act'], go: 'screenshots taken (heights printed per width)' });
