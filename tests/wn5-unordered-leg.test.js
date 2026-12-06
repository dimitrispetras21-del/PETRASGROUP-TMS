// tests/wn5-unordered-leg.test.js - run: node --test tests/wn5-unordered-leg.test.js
// 126 (load board wave 4, owner 29/11 «πρώτα φορτίο, μετά παραγγελία»): a leg of a point with no order (plan_board
// leg.unordered) has no client. The Weekly names it «χωρίς παραγγελία» where a client would stand, never a blank, and a
// leg that has a client is never named so. Synthetic week of the v5 rig kit.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const WN5L = require('../core/wn5-logic.js');
const K = require('./critics/wn5-rig-kit.js');

const NO = 'χωρίς παραγγελία';
function weekWith(mark) {
  const b = K.week();
  let done = false;
  for (const c of b.cycles) for (const s of c.stops) for (const l of s.legs || []) {
    if (done || !l.client) continue;
    const who = l.client;
    // both legs of that piece (load and unload) lose the client, as plan_board answers a point with no order
    for (const s2 of c.stops) for (const u of s2.legs || []) if (u.piece_id === l.piece_id) { u.client = null; u.order_id = null; u.nat_order_id = null; if (mark) u.unordered = true; }
    done = who;
  }
  return { b, who: done };
}
test('126: a leg of a point with no order reads «χωρίς παραγγελία» on the Weekly', () => {
  const { b, who } = weekWith(true);
  assert.ok(who, 'the kit week has a leg with a client to take');
  const m = JSON.stringify(WN5L.model(b, { today: '2026-10-13' }));
  assert.ok(m.includes(NO), 'named');
});
test('126: without the mark nothing is named so (a leg whose client is only missing stays as it was)', () => {
  const { b } = weekWith(false);
  assert.ok(!JSON.stringify(WN5L.model(b, { today: '2026-10-13' })).includes(NO));
  assert.ok(!JSON.stringify(WN5L.model(K.week(), { today: '2026-10-13' })).includes(NO));
});
