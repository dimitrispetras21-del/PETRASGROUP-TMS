// Screenshots before / after of «what was sent to the load board leaves the Weekly» (owner 8/12), at 1440.
// The SAME synthetic scenario on two trees (rule 8/11: screenshot + table of differences):
//   WN5_SHOT_TAG=before WN5_TREE=<git archive of origin/main> node tests/critics/wn5-board-sent-shots.js --shots <dir>
//   WN5_SHOT_TAG=after  node tests/critics/wn5-board-sent-shots.js --shots <dir>
// Prints one «FACTS» line per item (the words on screen). Never fails a check. Synthetic data only.
// The board after 128: the VS import at Veroia (hub[], pieces 4101 + 4102) and the national order (waiting[], 4105)
// were sent to the load board (board_sent true); the other pieces were not (false / absent).
'use strict';
const K = require('./wn5-rig-kit.js');

const TAG = process.env.WN5_SHOT_TAG || 'shot';
const facts = (item, o) => console.log('FACTS ' + TAG + ' ' + item + ' ' + JSON.stringify(o));
function board() {
  const b = K.week();
  for (const w of b.waiting.concat(b.hub)) w.board_sent = [4101, 4102, 4105].includes(w.piece_id);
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

K.run({ scenarios: { d01 }, globals: ['WN5', 'WN5Act'], go: 'screenshots taken (facts printed per item)' });
