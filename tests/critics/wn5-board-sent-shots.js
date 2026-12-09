// Screenshots before / after of «what was sent to the load board leaves the Weekly» (owner 8/12), at 1440.
// The SAME synthetic scenario on two trees (rule 8/11: screenshot + table of differences):
//   WN5_SHOT_TAG=before WN5_TREE=<git archive of origin/main> node tests/critics/wn5-board-sent-shots.js --shots <dir>
//   WN5_SHOT_TAG=after  node tests/critics/wn5-board-sent-shots.js --shots <dir>
// Prints one «FACTS» line per item (the words on screen). Never fails a check. Synthetic data only.
// The board after 128: the national load 4101 (waiting[]) and one of the two pieces of the VS import VS-T201 at Veroia
// (hub[] 4301) were sent to the load board (board_sent true); its other piece 4302 was not (false). The kit's
// waiting / hub pieces otherwise carry no key (a base before 124 / 128: «not sent»).
'use strict';
const K = require('./wn5-rig-kit.js');

const TAG = process.env.WN5_SHOT_TAG || 'shot';
const facts = (item, o) => console.log('FACTS ' + TAG + ' ' + item + ' ' + JSON.stringify(o));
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
const view = (page) => page.evaluate(() => {
  const t = (x) => (x ? x.textContent.replace(/\s+/g, ' ').trim() : null);
  const band = document.querySelector('#content .wn5 .wn5-q');
  return {
    band_head: t(band && band.querySelector('.wi4-q-hd')), band_side: t(band && band.querySelector('.wn5-q-side')),
    band_board: t(band && band.querySelector('.wn5-q-board')),
    band_board_title: (band && band.querySelector('.wn5-q-board') || { title: null }).title,
    band_cards: band ? band.querySelectorAll('.wn5-qcard').length : null,
    rows_visible: [...document.querySelectorAll('#content .wn5-row')].filter((x) => x.getClientRects().length > 0).length,
    tiles: [...document.querySelectorAll('#content .wn5-row .wi4-box.un')].filter((x) => x.getClientRects().length > 0).map(t),
    strips: [...document.querySelectorAll('#content .wn5-strip')].map(t),
  };
});

async function d01({ browser, origin, shots }) {
  const { page } = await K.openApp(browser, origin, { board: board(), viewport: { width: 1440, height: 900 } });
  await page.waitForTimeout(800);
  facts('01-board', await view(page));
  if (shots) await page.screenshot({ path: `${shots}/${TAG}-01-board.png`, fullPage: true });
  if (shots) {
    const band = await page.$('#content .wn5 .wn5-q');
    if (band) await band.screenshot({ path: `${shots}/${TAG}-02-band.png` });
  }
  await page.context().close();
}

// «Στον πίνακα φορτίων» (owner 8/12): the waiting rows at the three widths the screens are made for (1280 / 1440 / 1920):
// the icon visible without hover and the red tile uncut beside it. Nothing sent yet (4101 false)
async function d03({ browser, origin, shots }) {
  for (const width of [1280, 1440, 1920]) {
    const b = board();
    for (const w of b.waiting) w.board_sent = false;
    const { page } = await K.openApp(browser, origin, { board: b, viewport: { width, height: 900 } });
    await page.waitForTimeout(800);
    const f = await page.evaluate(() => [...document.querySelectorAll('#content .wn5-row[data-piece]')].map((r) => {
      const t = r.querySelector('.wi4-box.un .wi4-l1'), i = r.querySelector('.wn5-tob');
      return { piece: r.dataset.piece, tile: t ? t.textContent : null, tileCut: t ? t.scrollWidth > t.clientWidth : null,
        icon: !!i && i.getBoundingClientRect().width > 0, iconColor: i ? getComputedStyle(i).color : null };
    }));
    facts('03-row-' + width, f);
    const rows = await page.$$('#content .wn5-row[data-piece]');
    if (shots && rows.length) {
      const a = await rows[0].boundingBox(), z = await rows[rows.length - 1].boundingBox();
      await page.screenshot({ path: `${shots}/${TAG}-03-rows-${width}.png`, clip: { x: 0, y: a.y - 4, width, height: z.y + z.height - a.y + 8 } });
    }
    await page.context().close();
  }
}

K.run({ scenarios: { d01, d03 }, globals: ['WN5', 'WN5Act'], go: 'screenshots taken (facts printed per item)' });
