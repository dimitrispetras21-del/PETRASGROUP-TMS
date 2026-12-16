// Rig — national load board, wave 1 (BUILD-PROPOSAL.md): the sheet of modules/wn5_loads.js in a real browser, the flag open,
// with an in-memory «base» (the fixture adapter), next to the approved prototype. It writes the asked↔built pictures to
// docs/national-v5/load-board-2026-11-29/wave1/ and checks, on the screen, what the prototype's own fuzz checks: the tabs, the
// lines on the left and their numbers, the loads on the right and their totals, a refused write going back, the keys staying
// in the sheet. No server, no base, no Worker: the scripts are loaded from the files.
// Run from the MAIN repo root (Playwright lives there): node <worktree>/tests/critics/load-board-rig.js
const { chromium } = require('playwright');
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
const DIR = path.join(ROOT, 'docs/national-v5/load-board-2026-11-29');
const OUT = path.join(DIR, process.env.LB_RIG_OUT || 'wave1');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const errs = [];
  // ── asked: the prototype, scenario W ──
  const proto = await ctx.newPage();
  await proto.goto('file://' + path.join(DIR, 'prototype.html'));
  await proto.waitForTimeout(600);
  await proto.screenshot({ path: path.join(OUT, 'asked-1-open.png') });
  // ── built: the module, flag open, the fixture base ──
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  page.on('pageerror', (e) => errs.push(String(e)));
  await page.setContent('<!doctype html><html lang="el"><head><meta charset="utf-8"></head><body style="margin:0;background:#F4F6F9;font-family:system-ui">'
    + '<div id="weekly" style="padding:24px">Εβδομαδιαίο Εθνικών (υποκατάστατο)</div></body></html>');
  await page.addScriptTag({ content: "var FEATURES = { WN_LOADS: true }; function featureOn(n) { return FEATURES[n] === true; } var WN5L = { CAP: 33 }; var WN_LOADS_FROM = '';"
    // the base of wave 2a, faked at planFetch (core/plan-api.js): a 121 read, and the send it answers
    + " window.__calls = []; window.__read = null; async function planFetch(m, p, o) { window.__calls.push([m, p, o && o.body, o && o.requestId, !!(o && o.dry)]); if (m === 'GET') return JSON.parse(JSON.stringify(window.__read));"
    // core/plan-api.js's own contract: request_id is never in the body, and only the request routes take one (a UUID)
    + " if (o.body && 'request_id' in o.body) throw new Error('client_body_key'); if ((p === '/plan/loads/apply' && !o.dry) !== (o.requestId !== undefined)"
    + "   || (o.requestId !== undefined && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(o.requestId))) throw new Error('client_request_route');"
    + " if (o.body.order_id === 9) { const e = new Error('Η παραγγελία άλλαξε στον πίνακα από άλλον — ξαναδιαβάστηκε· τίποτα δεν γράφτηκε'); e.kind = 'refusal'; throw e; }"
    + " if (window.__slow) await new Promise((r) => setTimeout(r, window.__slow));"
    // wave 2b: the 123 act, kept by the fake base in its read (a new load becomes rt 777), or refused as the base would
    + " if (p === '/plan/loads/apply') { if (window.__refuseApply) { const e = new Error('Δεν περιμένουν τόσες παλέτες για αυτό το σημείο — ξαναδιαβάστηκε· τίποτα δεν γράφτηκε'); e.kind = 'refusal'; window.__refuseApply = false; throw e; }"
    // 131: an act that takes back confirmed pallets: need_token, then the list and the token of its dry run, then the act
    + "   const no = (kind, text) => Object.assign(new Error(text), { kind: kind }); if (o.dry) return { ok: true, dry_run: true, needs_confirm: window.__confirmed.length > 0, confirm_token: 'tok' + window.__confirmed.length, consequences: window.__confirmed };"
    + "   if (o.body.confirm_token && o.body.confirm_token !== 'tok' + window.__confirmed.length) throw no('stale', 'Κάτι άλλαξε από τότε που είδες τη λίστα');"
    + "   if (window.__confirmed.length && !o.body.confirm_token) { if (window.__unconfirm) window.__confirmed = []; throw no('need_token', 'Η πράξη θέλει επιβεβαίωση'); }"
    + "   const nw = {}; Object.keys(o.body.set).forEach((k) => { const m = /^load:(\\w+):(\\w+)$/.exec(k), v = o.body.set[k]; if (!m) return; const L = window.__read.loads;"
    + "     let rt = m[1]; if (/^new/.test(rt)) { rt = window.__nextRt++; nw[k] = rt; } else rt = +rt; const i = L.findIndex((l) => l.rt_id === rt && l.side === m[2]);"
    // wave 4 (126): a line {free: 'x<k>', location_id} becomes a point of its own (unordered), answered in ids.free
    + "     if (v === null) { if (i >= 0) L.splice(i, 1); return; } const lines = v.lines.map((x) => { if (x.free == null) return x; const id = window.__nextShip++; window.__free[x.free] = id;"
    + "       window.__read.points.push({ shipment_id: id, unordered: true, side: m[2], place: (window.__places.find((q) => q.id === x.location_id) || {}).label, location_id: x.location_id, n: x.pallets, pallets: x.pallets, day: v.day, sent: true });"
    + "       return { shipment_id: id, pallets: x.pallets, hour: x.hour }; });"
    + "     const l = { rt_id: rt, side: m[2], day: v.day, local: v.local, truck: i >= 0 ? L[i].truck : null, driver: i >= 0 ? L[i].driver : null, lines: lines, other: 0 };"
    + "     if (i >= 0) L[i] = l; else L.push(l); }); window.__calls.push(['END', p]);"
    // an answer lost after the base kept the act (net_unknown: it may have been saved)
    + "   if (window.__lostApply) { window.__lostApply = false; const e = new Error('Χάθηκε η απάντηση'); e.kind = 'unknown'; e.maybeSaved = true; throw e; }"
    + "   const fr = Object.assign({}, window.__free); window.__free = {};"
    + "   return { ok: true, ids: { new: nw, free: fr, told_intl: window.__toldIntl || [] }, notice_ids: (window.__noticeIds || []).concat((window.__toldIntl || []).map((x) => x.id)) }; }"
    + " window.__calls.push(['END', p]); return { ok: true }; }"
    + " var PlanApi = { isDesigned: (e) => !!e && ['refusal', 'need_token', 'stale'].includes(e.kind), slot: () => ({ id: 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16)) }) };"
    + " window.__nextRt = 777; window.__nextShip = 9001; window.__free = {}; window.__confirmed = []; window.__unconfirm = false;"
    // the catalogue (PlanIds) as the board reads it for a line typed without an order: synthetic places, the hub is 1
    + " window.__places = [{ id: 1, label: 'VEROIA TEST' }, { id: 7, label: 'TRIKALA TEST' }, { id: 8, label: 'KOZANI TEST' }];"
    + " var PlanIds = { load: async () => ({ ok: true }), hub: () => 1, list: () => window.__places.map((x) => Object.assign({ active: true }, x)), place: (id) => { const x = window.__places.find((q) => q.id === id); return x ? { id: x.id, name: x.label, legacy_id: 'rec' + x.id } : null; } };" });
  await page.addScriptTag({ path: path.join(ROOT, 'core/plain-ref.js') });      /* the order in plain words (app.html loads it before the board) */
  await page.addScriptTag({ path: path.join(ROOT, 'core/load-board.js') });
  await page.addScriptTag({ path: path.join(ROOT, 'tests/fixtures/load-board-scenarios.js') });
  await page.addScriptTag({ path: path.join(ROOT, 'modules/wn5_loads.js') });
  await page.addScriptTag({ content: `
    window.__writes = []; window.__failNext = false;
    window.__LB_ADAPTER = {
      load: async () => JSON.parse(JSON.stringify(LB_SCENARIOS.SCENARIOS.W)),
      write: (p, done) => { const f = window.__failNext; window.__failNext = false; window.__writes.push(p); setTimeout(() => done(!f), 140); } };
    window.__keysBehind = 0; document.addEventListener('keydown', () => { window.__keysBehind++; });` });
  ok(await page.evaluate(() => WN5Loads.doorHTML().includes('WN5Loads.open()')), 'the door on the Weekly opens the sheet');
  await page.evaluate(() => WN5Loads.open());
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(OUT, 'built-1-open.png') });
  const host = page.locator('#wn5-loads');
  const st = () => page.evaluate(() => { const B = WN5Loads.board, R = document.getElementById('wn5-loads').shadowRoot;
    const waits = (k) => B.S.orders.reduce((t, o) => t + (o.kind === k && o.sent && !o.del ? o.ships.reduce((u, s) => u + Math.max(0, B.rest(s.id)), 0) : 0), 0);
    return { tabA: +R.querySelector('[data-kind="A"] b').textContent, tabK: +R.querySelector('[data-kind="K"] b').textContent, wA: waits('A'), wK: waits('K'),
      left: R.querySelectorAll('#left .row').length, frames: R.querySelectorAll('#right .frame[data-frame]').length, sFrames: B.S.frames.filter((f) => f.kind === B.S.kind).length,
      bad: !!R.querySelector('.bad'), msg: (R.querySelector('#msg') || {}).textContent || '', moves: B.ui.moves, open: !document.getElementById('wn5-loads').hidden }; });
  let s = await st();
  ok(s.open, 'the sheet is open over the page');
  ok(s.tabA === s.wA && s.tabK === s.wK, 'the tabs say what waits (Άνοδος ' + s.tabA + ', Κάθοδος ' + s.tabK + ')');
  ok(s.left > 0 && !s.bad, 'the left has its lines (' + s.left + ') and the pallets agree');
  // a real drag: the first line on the left onto the «+» of its day
  const row = host.locator('#left .row[data-ship]').first();
  const slot = host.locator('#right [data-slot]').first();
  const a = await row.boundingBox(), b = await slot.boundingBox();
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2); await page.mouse.down();
  await page.mouse.move(a.x + 40, a.y + 20, { steps: 4 }); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
  await page.screenshot({ path: path.join(OUT, 'built-2-carry.png') });
  await page.mouse.up(); await page.waitForTimeout(400);
  s = await st();
  ok(s.frames === 1 && s.sFrames === 1 && s.moves === 1, 'a drag onto a day makes one load, one move (loads ' + s.frames + ', moves ' + s.moves + ')');
  ok(await page.evaluate(() => window.__writes.length) === 1, 'the move went to the base once');
  await page.screenshot({ path: path.join(OUT, 'built-3-one-load.png') });
  // the base says no: the act goes back and it is said
  await page.evaluate(() => { window.__failNext = true; });
  const row2 = host.locator('#left .row[data-ship]:not(.done)').first(), fr = host.locator('#right .frame[data-frame]').first();
  const c = await row2.boundingBox(), d = await fr.boundingBox();
  await page.mouse.move(c.x + c.width / 2, c.y + c.height / 2); await page.mouse.down();
  await page.mouse.move(c.x + 40, c.y + 20, { steps: 4 }); await page.mouse.move(d.x + d.width / 2, d.y + d.height - 10, { steps: 12 }); await page.mouse.up();
  await page.waitForTimeout(500);
  s = await st();
  ok(s.moves === 1 && /Δεν γράφτηκε/.test(s.msg + await page.evaluate(() => WN5Loads.board.ui.alerts.join(' '))), 'a refused write goes back and the board says it');
  await page.screenshot({ path: path.join(OUT, 'built-4-refused.png') });
  // keys: Ctrl+Z inside the sheet undoes, and the page behind never hears it
  await page.keyboard.press('Control+z'); await page.waitForTimeout(300);
  s = await st();
  ok(s.moves === 0 && s.frames === 0, 'Ctrl+Z takes the load back');
  ok(await page.evaluate(() => window.__keysBehind) === 0, 'the Weekly behind does not hear the keys of the sheet');
  // close
  await host.locator('[data-close]').click(); await page.waitForTimeout(200);
  ok(!(await st()).open, 'the × closes the sheet');
  // the real adapter (wave 2a): without the day it starts from, it does not read, and says so
  await page.evaluate(() => { window.__LB_ADAPTER = null; return WN5Loads.open(); }); await page.waitForTimeout(300);
  ok(/από ποια ημέρα ξεκινά/.test((await st()).msg) && (await page.evaluate(() => window.__calls.length)) === 0, 'without WN_LOADS_FROM the sheet does not read and says why');
  await page.screenshot({ path: path.join(OUT, 'built-5-no-from.png') });
  await page.evaluate(() => WN5Loads.close());
  // with it: the 121 read becomes the sheet, its board load included; a send goes to the base with what he saw
  await page.evaluate(() => {
    WN_LOADS_FROM = '2026-12-07';
    window.__read = { from: '2026-12-07', today: '2026-12-07', points: [
      { shipment_id: 11, side: 'ANODOS', order_id: 5, nat_order_id: null, reference: 'ORD-1005', client: 'Client A', day: '2026-12-07', place: 'Larisa', n: 10, waiting: 6, not_there: 0, on_loads: 4, sent: true },
      { shipment_id: 12, side: 'ANODOS', order_id: 6, nat_order_id: null, reference: 'ORD-1006', client: 'Client B', day: '2026-12-08', place: 'Volos', n: 8, waiting: 8, not_there: 0, on_loads: 0, sent: false },
      { shipment_id: 13, side: 'ANODOS', order_id: 9, nat_order_id: null, reference: 'ORD-1009', client: 'Client C', day: '2026-12-08', place: 'Kozani', n: 5, waiting: 5, not_there: 0, on_loads: 0, sent: false }],
      loads: [{ rt_id: 501, side: 'ANODOS', local: false, truck: 'KZH-1234', driver: 'Driver A', day: '2026-12-07', lines: [{ shipment_id: 11, pallets: 4, hour: '08:00' }], other: 2 }] };
    return WN5Loads.open(); });
  await page.waitForTimeout(400);
  s = await st();
  ok((await page.evaluate(() => window.__calls[0][1])) === '/plan/loads?from=2026-12-07', 'it reads GET /plan/loads from the day it starts');
  ok(s.frames === 1 && s.wA === 6, 'the board load and what waits come from the read (loads ' + s.frames + ', waits ' + s.wA + ')');
  ok(await page.evaluate(() => WN5Loads.board.ui.alerts.some((a) => /^Ένα φορτίο του πίνακα έχει και 2 παλέτες της άλλης πλευράς/.test(a))),
    'what a load carries of the other side is said, not hidden');
  const sent = await page.evaluate(async () => { const B = WN5Loads.board, o = B.S.orders.find((x) => x.full === 'ORD-1006'); B.send(o.id); await new Promise((r) => setTimeout(r, 300));
    return window.__calls.filter((c) => c[0] === 'POST').map((c) => [c[1], c[2]]); });
  ok(JSON.stringify(sent) === JSON.stringify([['/plan/loads/send', { order_id: 6, sent: true, expect: false }]]), 'a send is one POST /plan/loads/send with what he saw: ' + JSON.stringify(sent));
  ok((await page.evaluate(() => window.__calls.filter((c) => c[0] === 'GET').length)) === 2, 'after his write the board reads the base again');
  const refused = await page.evaluate(async () => { const B = WN5Loads.board, o = B.S.orders.find((x) => x.full === 'ORD-1009'); B.send(o.id); await new Promise((r) => setTimeout(r, 300));
    return { sent: o.sent, alert: B.ui.alerts.join(' ') }; });
  ok(!refused.sent && /άλλαξε στον πίνακα από άλλον/.test(refused.alert), 'a send the base refuses goes back and says the base\'s words');
  // a send and its undo before the base answered: they reach the base in the order he made them, the second after the first ended
  // (the fake base keeps no write, so its read put ORD-1006 back out of the board: it can be sent again)
  const inOrder = await page.evaluate(async () => { const B = WN5Loads.board, o = B.S.orders.find((x) => x.full === 'ORD-1006'), n0 = window.__calls.length, a0 = B.ui.alerts.length;
    window.__slow = 150; B.send(o.id); B.undo(); await new Promise((r) => setTimeout(r, 700)); window.__slow = 0;
    return { sent: o.sent, alerts: B.ui.alerts.length - a0, calls: window.__calls.slice(n0).filter((c) => c[0] !== 'GET').map((c) => c[0] + (c[2] ? ':' + c[2].sent : '')) }; });
  ok(!inOrder.sent && !inOrder.alerts && JSON.stringify(inOrder.calls) === JSON.stringify(['POST:true', 'END', 'POST:false', 'END']),
    'two writes in a row reach the base one after the other, in his order: ' + JSON.stringify(inOrder));
  // the sheet closed and opened again while a write waits its turn: the waiting write still goes, and to ITS order. The board
  // reloads with ids made afresh, and here the new read has another order first, so the old id now names a different order
  const kept = await page.evaluate(async () => { const B = WN5Loads.board, o = B.S.orders.find((x) => x.full === 'ORD-1006'), n0 = window.__calls.length, r0 = window.__read;
    window.__read = Object.assign({}, r0, { points: [{ shipment_id: 10, side: 'ANODOS', order_id: 4, nat_order_id: null, reference: 'ORD-1004', client: 'Client D', day: '2026-12-07',
      place: 'Lamia', n: 3, waiting: 3, not_there: 0, on_loads: 0, sent: true }].concat(r0.points) });
    window.__slow = 200; B.send(o.id); B.undo(); WN5Loads.close(); await WN5Loads.open(); await new Promise((r) => setTimeout(r, 800)); window.__slow = 0;
    window.__read = r0; WN5Loads.close(); await WN5Loads.open();
    return window.__calls.slice(n0).filter((c) => c[0] !== 'GET').map((c) => c[0] + (c[2] ? ':' + c[2].order_id + ':' + c[2].sent : '')); });
  ok(JSON.stringify(kept) === JSON.stringify(['POST:6:true', 'END', 'POST:6:false', 'END']),
    'a write waiting its turn is not lost, nor sent for another order, when the sheet is opened again: ' + JSON.stringify(kept));
  // wave 2b: a placement goes to the base as one POST /plan/loads/apply, with what he saw (a new load: null) and what he made
  const placed = await page.evaluate(async () => { const B = WN5Loads.board, sh = B.byDb(11), n0 = window.__calls.length; B.put([sh.id], { day: '2026-12-08' });
    await new Promise((r) => setTimeout(r, 300)); const f = B.S.frames.filter((x) => x.day === '2026-12-08');
    return { posts: window.__calls.slice(n0).filter((c) => c[0] === 'POST').map((c) => [c[1], c[2].expect, c[2].set, /^[0-9a-f-]{36}$/.test(c[3])]), frames: f.length, db: f[0] && f[0].db, alerts: B.ui.alerts.join(' ') }; });
  ok(JSON.stringify(placed.posts) === JSON.stringify([['/plan/loads/apply', { 'load:new1:ANODOS': null },
    { 'load:new1:ANODOS': { day: '2026-12-08', lines: [{ shipment_id: 11, pallets: 6, hour: null }], local: false } }, true]]),
    'a placement on a new load is one POST /plan/loads/apply, expect null, set its day and lines: ' + JSON.stringify(placed.posts));
  ok(placed.frames === 1 && placed.db === '777:ANODOS' && !/Δεν γράφτηκε/.test(placed.alerts), 'the new load takes the base\'s id from the answer, and the read does not draw it twice');
  // a change of that load names it by the base's id and carries what he saw
  const changed = await page.evaluate(async () => { const B = WN5Loads.board, f = B.S.frames.find((x) => x.db === '777:ANODOS'), n0 = window.__calls.length;
    B.setQty(f.id, f.items[0].ship, 4); await new Promise((r) => setTimeout(r, 300));
    return window.__calls.slice(n0).filter((c) => c[0] === 'POST').map((c) => [c[2].expect, c[2].set]); });
  ok(JSON.stringify(changed) === JSON.stringify([[{ 'load:777:ANODOS': { day: '2026-12-08', lines: [{ shipment_id: 11, pallets: 6, hour: null }], local: false } },
    { 'load:777:ANODOS': { day: '2026-12-08', lines: [{ shipment_id: 11, pallets: 4, hour: null }], local: false } }]]),
    'a change of a load the base holds: expect what he saw, set what he made: ' + JSON.stringify(changed));
  // «δεν υπάρχουν» is gone:<point>: what was struck before (null) → how many now
  const struck = await page.evaluate(async () => { const B = WN5Loads.board, sh = B.byDb(11), n0 = window.__calls.length; B.strike(sh.id); await new Promise((r) => setTimeout(r, 300));
    return window.__calls.slice(n0).filter((c) => c[0] === 'POST').map((c) => [c[2].expect, c[2].set]); });
  ok(JSON.stringify(struck) === JSON.stringify([[{ 'gone:11': null }, { 'gone:11': 2 }]]), '«δεν υπάρχουν» is one gone:<point>, before → after: ' + JSON.stringify(struck));
  // emptied: the load is taken apart (set null), named by its id even though the engine no longer has the frame
  const emptied = await page.evaluate(async () => { const B = WN5Loads.board, f = B.S.frames.find((x) => x.db === '777:ANODOS'), n0 = window.__calls.length;
    B.moveItem(f.id, f.items[0].ship, { left: true }); await new Promise((r) => setTimeout(r, 300));
    return { sets: window.__calls.slice(n0).filter((c) => c[0] === 'POST').map((c) => c[2].set), frames: B.S.frames.filter((x) => x.day === '2026-12-08').length }; });
  // (the fake base keeps no «δεν υπάρχουν»: its read already took the strike back)
  ok(JSON.stringify(emptied.sets) === JSON.stringify([{ 'load:777:ANODOS': null }]) && emptied.frames === 0 && JSON.stringify(emptied.sets[0]) === JSON.stringify({ 'load:777:ANODOS': null }) && emptied.frames === 0,
    'a load emptied of its last line goes from the base by its id (set null): ' + JSON.stringify(emptied));
  // a step back of that removal makes a NEW load (the old one is gone in the base); a change made before its answer names the
  // new load, never the one taken apart
  const reborn = await page.evaluate(async () => { const B = WN5Loads.board, n0 = window.__calls.length; window.__slow = 150; B.undo();
    const f = B.S.frames.find((x) => x.day === '2026-12-08'); B.setQty(f.id, f.items[0].ship, 3); await new Promise((r) => setTimeout(r, 900)); window.__slow = 0;
    return { keys: window.__calls.slice(n0).filter((c) => c[0] === 'POST').map((c) => Object.keys(c[2].set)[0]), db: (B.S.frames.find((x) => x.day === '2026-12-08') || {}).db,
      alerts: B.ui.alerts.join(' ') }; });
  ok(JSON.stringify(reborn.keys) === JSON.stringify(['load:new1:ANODOS', 'load:778:ANODOS']) && reborn.db === '778:ANODOS' && !/Δεν γράφτηκε/.test(reborn.alerts),
    'after a step back of a removed load, the next change names the new load, not the old one: ' + JSON.stringify(reborn));
  // a new load whose answer is lost: it goes back with what was built on it, nothing more is sent, and the read draws the base's copy once
  const lost = await page.evaluate(async () => { const B = WN5Loads.board, sh = B.byDb(11), n0 = window.__calls.length, a0 = B.ui.alerts.length;
    window.__lostApply = true; window.__slow = 150; B.put([sh.id], { day: '2026-12-11' }); const f = B.S.frames.find((x) => x.day === '2026-12-11');
    B.setQty(f.id, f.items[0].ship, 1); await new Promise((r) => setTimeout(r, 900)); window.__slow = 0;
    const fs = B.S.frames.filter((x) => x.day === '2026-12-11');
    return { posts: window.__calls.slice(n0).filter((c) => c[0] === 'POST').length, frames: fs.length, db: fs[0] && fs[0].db, alert: B.ui.alerts.slice(a0).join(' ') }; });
  ok(lost.posts === 1 && lost.frames === 1 && lost.db === '779:ANODOS' && /Δεν ήρθε απάντηση από τη βάση για το νέο φορτίο/.test(lost.alert),
    'a new load whose answer is lost is drawn once, from the base: ' + JSON.stringify(lost));
  // the base says no (board_short): the act goes back and the board says the base's words
  const refusedA = await page.evaluate(async () => { const B = WN5Loads.board, f = B.S.frames.find((x) => x.db === '501:ANODOS'); window.__refuseApply = true;
    B.setQty(f.id, f.items[0].ship, 2); await new Promise((r) => setTimeout(r, 300)); return { n: B.S.frames.find((x) => x.db === '501:ANODOS').items[0].n, alert: B.ui.alerts.join(' ') }; });
  ok(refusedA.n === 4 && /Δεν περιμένουν τόσες παλέτες/.test(refusedA.alert), 'a change the base refuses goes back and says the base\'s words');
  // 131 (ops T232): an act that takes back confirmed pallets asks first. need_token → the dry run's list in a modal over the sheet →
  // «Επιβεβαίωση» sends the same act with the token, «Άκυρο» and Escape put the act back with nothing sent
  {
    await page.addScriptTag({ path: path.join(ROOT, 'core/wn5-labels.js') });
    const ROW = { kind: 'pallets_confirmed', leg_id: 5, pl_movement_id: 7, event_type: 'LOADING', taken: 4, given: 0 };
    const dlg = page.locator('#wn5-loads dialog.cf');
    const start = (n, rows, gone) => page.evaluate(([n, rows, gone]) => { const B = WN5Loads.board, f = B.S.frames.find((x) => x.db === '501:ANODOS');
      window.__confirmed = rows; window.__unconfirm = !!gone; window.__n0 = window.__calls.length; window.__a0 = B.ui.alerts.length; B.setQty(f.id, f.items[0].ship, n); }, [n, rows, gone]);
    // until the write is answered and the question gone (never a fixed wait: a busy machine takes its time)
    const settled = () => page.waitForFunction(() => { const B = WN5Loads.board; return !B.ui.pending.length && !document.getElementById('wn5-loads').shadowRoot.querySelector('dialog.cf') && window.__calls.slice(window.__n0).some((c) => c[0] === 'POST'); });
    const after = async () => { await settled(); return page.evaluate(() => { const B = WN5Loads.board;
      return { n: B.S.frames.find((x) => x.db === '501:ANODOS').items[0].n, alert: B.ui.alerts.slice(window.__a0).join(' '), dialogs: document.getElementById('wn5-loads').shadowRoot.querySelectorAll('dialog').length,
        posts: window.__calls.slice(window.__n0).filter((c) => c[0] === 'POST').map((c) => [c[4] ? 'dry' : 'act', c[2].confirm_token || null, c[3] || null]), sets: window.__calls.slice(window.__n0).filter((c) => c[0] === 'POST').map((c) => JSON.stringify([c[2].expect, c[2].set])) }; }); };
    await start(3, [ROW]); await dlg.waitFor();
    const open = await page.evaluate(() => { const d = document.getElementById('wn5-loads').shadowRoot.querySelector('dialog.cf'), r = d.getBoundingClientRect();
      return { modal: d.matches(':modal'), text: d.textContent, focus: document.getElementById('wn5-loads').shadowRoot.activeElement.textContent, inView: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, wide: d.scrollWidth <= d.clientWidth }; });
    await page.screenshot({ path: path.join(OUT, 'built-6b-confirm.png') });
    ok(open.modal && open.inView && open.wide && open.focus === 'Άκυρο' && /επιβεβαιωμένη γραμμή παλετών · φόρτωση · πήραμε 4 · δώσαμε 0/.test(open.text), '131: confirmed pallets are listed in a modal, the focus on «Άκυρο»: ' + JSON.stringify(open));
    await page.keyboard.press('Escape'); let c = await after();
    ok(c.n === 4 && c.dialogs === 0 && JSON.stringify(c.posts.map((x) => x[0])) === '["act","dry"]' && /Δεν γράφτηκε: .+ Γύρισε όπως ήταν\./.test(c.alert) && await page.evaluate(() => WN5Loads.board.S.open),
      '131: Escape is «Άκυρο»: the act goes back, nothing more is sent, the sheet stays open: ' + JSON.stringify(c));
    await start(3, [ROW]); await dlg.locator('button', { hasText: 'Άκυρο' }).click(); c = await after();
    ok(c.n === 4 && c.posts.length === 2, '131: «Άκυρο» the same');
    await start(3, [ROW]); await dlg.locator('button', { hasText: 'Επιβεβαίωση' }).click(); c = await after();
    ok(c.n === 3 && !c.alert && c.dialogs === 0 && c.posts.length === 3 && c.posts[2][1] === 'tok1' && c.posts[2][2] && c.posts[2][2] !== c.posts[0][2] && new Set(c.sets).size === 1,
      '131: «Επιβεβαίωση» sends the same act with the token, as a new request: ' + JSON.stringify(c.posts));
    // one more row confirmed while the question is open: the base refuses, the act goes back, its words are said
    await start(2, [ROW]); await dlg.waitFor(); await page.evaluate((r) => { window.__confirmed = [r, r]; }, ROW); await dlg.locator('button.go').click(); c = await after();
    ok(c.n === 3 && /Κάτι άλλαξε/.test(c.alert), '131: a list that changed meanwhile is refused and said: ' + c.alert);
    // not confirmed any more when the list is read: nothing to ask, the act goes
    await start(4, [ROW], true); c = await after();
    ok(c.n === 4 && c.dialogs === 0 && c.posts.length === 3 && !c.alert, '131: an empty list asks nothing: ' + JSON.stringify(c.posts));
    // closed before the answer: a no, said by the app; the writes after it still go
    await page.evaluate(() => { window.__toasts = []; window.toast = (t) => window.__toasts.push(t); });
    await start(2, [ROW]); await dlg.waitFor(); await page.evaluate(async () => { WN5Loads.close(); for (let i = 0; i < 100 && !window.__toasts.length; i++) await new Promise((r) => setTimeout(r, 50)); window.__confirmed = []; await WN5Loads.open(); });
    c = await after();
    ok(c.n === 4 && c.dialogs === 0 && await page.evaluate(() => /Δεν γράφτηκε: .+-\d+.*έκλεισε πριν την επιβεβαιώσεις/.test(window.__toasts.join(' '))), '131: the sheet closed under the question: nothing is written, and it is said by name');
    // closed and opened again while the dry run is on its way: still a no, never a question over the new opening
    await page.evaluate(() => { window.__toasts = []; window.__slow = 400; }); await start(2, [ROW]);
    await page.evaluate(async () => { WN5Loads.close(); await WN5Loads.open(); window.__slow = 0; }); await page.waitForFunction(() => window.__toasts.length > 0); c = await after();
    ok(c.n === 4 && c.dialogs === 0 && JSON.stringify(c.posts.map((x) => x[0])) === '["act","dry"]', '131: opened again before the list came: a no, nothing asked over the new sheet: ' + JSON.stringify(c.posts));
    // a number the base does not take (an order may hold 10,5 or 120): said with its cause, nothing sent
    await page.evaluate(() => { window.__confirmed = []; window.__n0 = window.__calls.length; window.__a0 = WN5Loads.board.ui.alerts.length; });
    const odd = await page.evaluate(() => { const B = WN5Loads.board, o = B.S.orders.find((x) => x.sent && !x.del && x.ships.some((y) => y.db != null)), sh = o.ships.find((y) => y.db != null), n = sh.n;
      const out = []; for (const extra of [0.5, 120]) { sh.n = B.placed(sh.id) + extra; const a0 = B.ui.alerts.length; if (extra === 120) B.put([sh.id], { day: o.day }); else B.strike(sh.id); out.push(B.ui.alerts.slice(a0).join(' ')); } sh.n = n; B.ui.alerts.splice(window.__a0);
      return { out: out, posts: window.__calls.slice(window.__n0).filter((c) => c[0] === 'POST').length, bad: B.check() }; });
    ok(odd.posts === 0 && odd.out.length === 2 && odd.out.every((t) => /ακέραιες, από 1 έως 99/.test(t)), '131: 120 pallets dragged and 0,5 struck are refused with their cause, nothing sent: ' + JSON.stringify(odd));
    await start(3, []); c = await after(); ok(c.n === 3 && c.posts.length === 1, '131: the next act goes as always, one request');
    await start(4, []); await after();
    // ops T1018: the last line of a load without a truck, then «Άκυρο»: after the next read the load is on the screen once, as in the base
    const last = await page.evaluate(() => { const B = WN5Loads.board, f = B.S.frames.find((x) => !x.truck && x.db && x.items.length === 1);
      const was = { id: f.id, db: f.db, n: B.S.frames.length };
      window.__confirmed = [{ kind: 'pallets_confirmed', event_type: 'LOADING', taken: 3, given: 0 }]; window.__n0 = window.__calls.length; B.moveItem(f.id, f.items[0].ship, { left: true, del: true }); return was; });
    await dlg.waitFor(); await dlg.locator('button', { hasText: 'Άκυρο' }).click(); await settled();
    await page.waitForFunction(() => window.__calls.slice(window.__n0).some((c) => c[0] === 'GET')); await page.waitForTimeout(200);
    const once = await page.evaluate((l) => { const B = WN5Loads.board; window.__confirmed = []; return { frames: B.S.frames.length, same: B.S.frames.filter((x) => x.db === l.db).map((x) => x.id),
      drawn: document.getElementById('wn5-loads').shadowRoot.querySelectorAll('#right .frame[data-frame]').length, over: Object.keys(B.overs()).length }; }, last);
    ok(last.n === once.frames && once.drawn === once.frames && once.over === 0 && JSON.stringify(once.same) === JSON.stringify([last.id]), 'T1018: «Άκυρο» on the last line of a load leaves one load, not two: ' + JSON.stringify([last, once]));
    // his hand is busy when the question comes: it waits for him to finish
    await page.evaluate(() => { window.__slow = 1000; }); await start(3, [ROW]);
    await page.locator('#wn5-loads #right .frame[data-frame] .row .n').first().dblclick().catch(() => {}); const typing = await page.evaluate(() => !!document.getElementById('wn5-loads').shadowRoot.querySelector('.nin'));
    await page.waitForFunction(() => window.__calls.slice(window.__n0).some((c) => c[4])); await page.waitForTimeout(1500); const held = await dlg.count(); await page.keyboard.press('Escape'); await dlg.waitFor(); await dlg.locator('button', { hasText: 'Άκυρο' }).click();
    await page.evaluate(() => { window.__slow = 0; window.__confirmed = []; delete window.toast; }); c = await after();
    ok(typing && held === 0 && c.n === 4, '131: the question waits while he types: typing ' + typing + ', dialogs meanwhile ' + held);
  }
  // wave 4 (126): a line without an order that names no place of the catalogue cannot be made: it goes back, said; nothing reaches the base
  const free = await page.evaluate(async () => { const B = WN5Loads.board, n0 = window.__calls.length, a0 = B.ui.alerts.length; B.addFreeDay('2026-12-10', 'Trikala', 3);
    await new Promise((r) => setTimeout(r, 200)); return { posts: window.__calls.slice(n0).filter((c) => c[0] === 'POST').length, frames: B.S.frames.filter((x) => x.day === '2026-12-10').length, alert: B.ui.alerts.slice(a0).join(' ') }; });
  ok(free.posts === 0 && free.frames === 0 && /δεν έχει τοποθεσία του καταλόγου/.test(free.alert), 'a free line with no place of the catalogue goes back, and says so: ' + JSON.stringify(free));
  // with its place: ONE apply that makes the point ({free, location_id}); the base's id comes back (ids.free) and the next change names it
  const free2 = await page.evaluate(async () => { const B = WN5Loads.board, n0 = window.__calls.length; B.addFreeDay('2026-12-10', 'TRIKALA TEST', 3, 7);
    await new Promise((r) => setTimeout(r, 400)); const f = B.S.frames.find((x) => x.day === '2026-12-10'), it = f && f.items[0];
    B.setQty(f.id, it.key, 2); await new Promise((r) => setTimeout(r, 400));
    const posts = window.__calls.slice(n0).filter((c) => c[0] === 'POST').map((c) => [c[2].expect, c[2].set]);
    const g = B.S.frames.find((x) => x.day === '2026-12-10'), it2 = g && g.items[0];
    return { posts: posts, key: it && it.key, same: !!it2 && it2.key === it.key && it2.free === 1, n: it2 && it2.n, fdb: it2 ? B.ui.fdb[it2.key] : null }; });
  const fp = free2.posts, newSet = fp[0] && fp[0][1]['load:new1:ANODOS'];
  ok(fp.length === 2 && newSet && JSON.stringify(newSet.lines) === JSON.stringify([{ free: free2.key, location_id: 7, pallets: 3, hour: null }])
    && JSON.stringify(Object.values(fp[1][0])[0].lines) === JSON.stringify([{ shipment_id: 9001, pallets: 3, hour: null }])
    && JSON.stringify(Object.values(fp[1][1])[0].lines) === JSON.stringify([{ shipment_id: 9001, pallets: 2, hour: null }])
    && free2.same && free2.n === 2 && free2.fdb === 9001,
    'a free line is written as a point of its own, then named by its id; a fresh read keeps its key: ' + JSON.stringify(free2));
  await page.screenshot({ path: path.join(OUT, 'built-6-real-read.png') });
  // ── wave 3 (125, owner 5/12 E6 / E7 / E8): what comes from the international side. The read brings a note on a point (E6: the pallets
  // changed and two left a load) and a deleted order that left a load (E8); the line's «!» says it in plain words, the strip says the deletion
  // with «Το είδα», and each «Το είδα» marks its notice in the base (POST /plan/notices/:id/read). E7: an act whose answer has notice_ids says
  // that the international dispatcher was told. The checks run on every run; the pictures in every folder the rig writes.
  {
    const w3 = await page.evaluate(async () => {
      const R = window.__read, p11 = R.points.find((p) => p.shipment_id === 11);
      p11.notes = [{ id: 41, kind: 'vs_pallets_changed', at: '2026-12-06T10:00:00Z', by: 'test', data: { shipment_id: 11, from: 12, to: 10, on_loads: 2, rt_ids: [501], trucks: [{ rt_id: 501, from: 6, to: 4, plate: 'TST-1001', day: '2026-12-08' }] } }];
      R.notices = [{ id: 42, kind: 'vs_withdrawn', at: '2026-12-06T10:01:00Z', by: 'test', data: { shipment_id: 99, reference: 'ORD-7101', client: 'Client Z', why: 'deleted',
        side: 'ANODOS', place: 'Trikala', day: '2026-12-08', pallets: 6, loads: [{ rt_id: 501, pallets: 6 }] } }];
      WN5Loads.close(); await WN5Loads.open(); await new Promise((r) => setTimeout(r, 300));
      const B = WN5Loads.board, SR = document.getElementById('wn5-loads').shadowRoot, sh = B.byDb(11);
      const bang = SR.querySelector('[data-notes="' + sh.id + '"]');
      return { tip: bang ? bang.getAttribute('data-tip') : '', strip: (SR.querySelector('[data-leftread="42"]') || {}).parentElement ? SR.querySelector('[data-leftread="42"]').parentElement.textContent : '',
        name: (B.find(sh.id).o.db || {}).name || '' };
    });
    ok(/^Client A, από Larisa · .+ \(-1005\)\. Τα διεθνή άλλαξαν τις παλέτες από 12 σε 10\. 2 βγήκαν από φορτίο: TST-1001 · Τρί 8\/12: 6 → 4\. Κλικ: το είδα\.$/.test(w3.tip), 'E6 + (a): the line says the order, the change and which truck by how much, in plain words: ' + w3.tip);
    // E10 on the board's own orders: the end of the order's reference, never of its client
    ok(/\(-1005\)$/.test(w3.name), 'E10: the order\'s name ends with its reference: ' + w3.name);
    ok(w3.strip.startsWith('Σβήστηκε στα διεθνή: Client Z, από Trikala · Τρί 8/12 (-7101). 6 παλέτες της βγήκαν από φορτίο.') && !/ORD-|#/.test(w3.strip.replace('(-7101)', '')),
      'E8 + E10: the deletion is said once, in plain words with the end of the reference last: ' + w3.strip);
    await page.screenshot({ path: path.join(OUT, 'built-10-notes.png') });
    await page.locator('[data-notes]').first().hover(); await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(OUT, 'built-11-note-tip.png') });
    await page.mouse.move(5, 5);
    const seen = await page.evaluate(async () => {
      const B = WN5Loads.board, SR = document.getElementById('wn5-loads').shadowRoot, sh = B.byDb(11), n0 = window.__calls.length;
      SR.querySelector('[data-notes="' + sh.id + '"]').click(); SR.querySelector('[data-leftread="42"]').click();
      await new Promise((r) => setTimeout(r, 200));
      return { posts: window.__calls.slice(n0).filter((c) => c[0] === 'POST').map((c) => c[1]), bang: !!SR.querySelector('[data-notes]'), strip: !!SR.querySelector('[data-leftread]') };
    });
    ok(JSON.stringify(seen.posts) === JSON.stringify(['/plan/notices/41/read', '/plan/notices/42/read']) && !seen.bang && !seen.strip,
      '«Το είδα» takes the notes off and marks each in the base: ' + JSON.stringify(seen));
    // E7: the apply's answer carries ids.told_intl → the board says the international dispatcher was told; other notices of an act
    // (notice_ids alone, e.g. a load's new day) say nothing of the kind
    const told = await page.evaluate(async () => {
      const B = WN5Loads.board, a0 = B.ui.alerts.length, sh = B.S.orders.flatMap((o) => o.ships).find((x) => B.rest(x.id) > 0); window.__noticeIds = [76];
      const did = B.strike(sh.id); await new Promise((r) => setTimeout(r, 600)); window.__noticeIds = null;
      const other = B.ui.alerts.slice(a0).join(' '), a1 = B.ui.alerts.length;
      // the fake base keeps no strike, so the read after the write gives the line its pallets back: struck again, now with an E7 notice
      const sh2 = B.S.orders.flatMap((o) => o.ships).find((x) => B.rest(x.id) > 0);
      window.__toldIntl = [{ id: 77, gone: true }]; const did2 = sh2 && B.strike(sh2.id); await new Promise((r) => setTimeout(r, 600)); window.__toldIntl = null;
      const toldS = B.ui.alerts.slice(a1).join(' '), a2 = B.ui.alerts.length;
      // «υπάρχουν τελικά»: the notice that cancels is said as what it is
      const sh3 = B.S.orders.flatMap((o) => o.ships).find((x) => B.rest(x.id) > 0);
      window.__toldIntl = [{ id: 78, gone: false }]; const did3 = sh3 && B.strike(sh3.id); await new Promise((r) => setTimeout(r, 600)); window.__toldIntl = null;
      return { other: did ? other : 'nothing to strike', told: did2 ? toldS : 'nothing to strike', found: did3 ? B.ui.alerts.slice(a2).join(' ') : 'nothing to strike' };
    });
    ok(!/Ενημερώθηκε ο υπεύθυνος διεθνών/.test(told.other) && told.other !== 'nothing to strike', 'E7: a notice that is not E7 does not say the international dispatcher was told: ' + told.other);
    ok(/Ενημερώθηκε ο υπεύθυνος διεθνών για όσες δεν υπάρχουν/.test(told.told), 'E7: «δεν υπάρχουν» on an international order says that its dispatcher was told: ' + told.told);
    ok(/Ενημερώθηκε ο υπεύθυνος διεθνών ότι βρέθηκαν τελικά/.test(told.found) && !/δεν υπάρχουν/.test(told.found), 'E7: the notice that cancels is said as «βρέθηκαν τελικά»: ' + told.found);
  }
  // the flag closed: no door, open() does nothing
  ok(await page.evaluate(async () => { FEATURES.WN_LOADS = false; WN5Loads.close(); return !WN5Loads.on() && (await WN5Loads.open()) === false; }), 'flag closed: WN5Loads.on() is false and open() does nothing');
  // ── wave 2c: the Weekly Εθνικών (BUILD-PROPOSAL wave 2γ, weekly-notes §1, E2) ──
  // asked = the line of a load without a vehicle as origin/main draws it (the three faults of weekly-notes §1: «33π», «+1»,
  // «Κενό γύρισμα · ελεύθερο από…»); built = the same board with this branch's files. Then the joined strip of 124 and its
  // «Αναίρεση» (POST /plan/loads/unjoin), on a fake planFetch. The built checks run on every run of the rig (a later wave
  // must not lose them silently); the comparison with origin/main and the screenshots only for wave2c's own folder
  // (after the merge main draws the built line, and the screenshots belong to that wave).
  {
    const W2C = process.env.LB_RIG_OUT === 'wave2c';
    const fsx = require('fs'), os = require('os'), { execFileSync } = require('child_process');
    const FIXW = JSON.parse(fsx.readFileSync(path.join(ROOT, 'tests/fixtures/wn5-week.json'), 'utf8'));
    const T = (d, hm) => `${d}T${hm}:00+02:00`;
    const lg = (id, piece, order, act, pallets) => ({ leg_id: id, piece_id: piece, act, pallets, kind: 'national', order_id: null, nat_order_id: order,
      reference: 'N-T' + order, client_id: 40 + (order % 5), client: 'ΠΕΛΑΤΗΣ ' + 'ΑΒΓΔΕ'[order % 5], temperature_c: 4 });
    const sp = (id, seq, loc, name, day, from, to, legs) => ({ stop_id: id, seq, side: 'KATHODOS', location_id: loc, location: name, planned_from: T(day, from),
      planned_to: T(day, to), stop_day: day, executed: false, has_vehicle: false, has_late: false, dim: false, side_dim: false, cycle_dim: false, local_loading: null, legs });
    const day = '2026-10-15';
    FIXW.cycles.push({ rt_id: 901, code: 'RT-T901', trip_type: 'OWNED', truck_id: null, truck: null, trailer_id: null, trailer: null, driver_id: null, driver: null,
      partner_id: null, partner: null, start_at: T(day, '06:00'), end_at: T(day, '18:00'), date_start: day, date_end: day, ended: false, board: [{ side: 'KATHODOS', local: false }],
      stops: [sp(9011, 1, 1, 'ΒΕΡΟΙΑ TEST', day, '06:00', '07:00', [lg(9101, 9201, 3901, 'load', 15), lg(9102, 9202, 3902, 'load', 18), lg(9103, 9203, 3903, 'load', 6)]),
        sp(9012, 2, 5, 'Larisa Test', day, '11:00', '12:00', [lg(9101, 9201, 3901, 'unload', 15), lg(9102, 9202, 3902, 'unload', 18)]),
        sp(9013, 3, 7, 'Athens Test', day, '16:00', '18:00', [lg(9103, 9203, 3903, 'unload', 6)])] });
    const FILES = ['core/load-plan.js', 'core/wi4-logic.js', 'core/plain-ref.js', 'core/plan-api.js', 'core/wn5-logic.js', 'core/wn5-labels.js', 'modules/weekly_natl_v5.js', 'modules/wn5_actions.js'];
    const oldDir = fsx.mkdtempSync(path.join(os.tmpdir(), 'lb-rig-main-'));
    const fileOf = (f, main) => { if (!main) return path.join(ROOT, f); const p = path.join(oldDir, f.replace(/\//g, '_'));
      fsx.writeFileSync(p, execFileSync('git', ['-C', ROOT, 'show', 'origin/main:' + f])); return p; };
    const weekly = async (main) => {
      const p = await ctx.newPage();
      p.on('console', (m) => { if (m.type() === 'error') errs.push('weekly: ' + m.text()); });
      p.on('pageerror', (e) => errs.push('weekly: ' + String(e)));
      await p.setContent('<!doctype html><html lang="el"><head><meta charset="utf-8"></head><body><div id="content"></div></body></html>');
      await p.addStyleTag({ path: path.join(ROOT, 'assets/style.css') });
      await p.addScriptTag({ content: 'var FEATURES = {}; function featureOn() { return false; } function toast(t, k) { window.__toast = [t, k]; }' });
      for (const f of FILES) await p.addScriptTag({ path: fileOf(f, main) });
      await p.evaluate((b) => { const m = WN5L.model(b, { today: '2026-10-13' });
        document.getElementById('content').innerHTML = '<div class="wn5">' + WN5._html(m) + '</div>';
        window.__board = b; window.__model = m;
        // the fake base of the unjoin: answers once, or refuses with the Worker's words (board_unjoin)
        window.__calls = []; window.planFetch = async (mth, pth, o) => { window.__calls.push([mth, pth, o && o.body]);
          if (window.__refuse) { const e = new Error('Το φορτίο δεν βγαίνει πια χωριστά: δεν είναι μαζί με άλλο φορτίο του φορτηγού, ή κάτι του έχει ήδη γίνει (εκτελέστηκε ή έχει ποσό στη μισθοδοσία) — ξαναδιαβάστηκε· τίποτα δεν γράφτηκε'); e.kind = PlanApi.KIND.REFUSAL; throw e; }
          return { ok: true, warnings: [] }; };
        WN5.state = () => ({ board: window.__board, model: window.__model }); WN5.reload = async () => { window.__reloads = (window.__reloads || 0) + 1; return true; };
        WN5.focusRow = () => {}; WN5.active = () => true; }, FIXW);
      return p;
    };
    const lineOf = (p) => p.evaluate(() => { const r = document.querySelector('#content [data-key="rt:901"]'); r.scrollIntoView({ block: 'center' }); return r.textContent.replace(/\s+/g, ' '); });
    const shot = async (loc, f) => { if (W2C) await loc.screenshot({ path: path.join(OUT, f) }); };
    const shotRow = (p, f) => shot(p.locator('#content [data-key="rt:901"]').first(), f);
    if (W2C) {
      const asked = await weekly(true);
      const before = await lineOf(asked);
      await shotRow(asked, 'asked-7-weekly-line-main.png');
      ok(/33π/.test(before) && /Κενό γύρισμα/.test(before), 'main today: the line reads «33π» and «Κενό γύρισμα» (weekly-notes §1): ' + before.slice(0, 160));
    }
    const built = await weekly(false);
    const after = await lineOf(built);
    await shotRow(built, 'built-7-weekly-line.png');
    ok(/15 \+ 18π/.test(after) && !/Κενό γύρισμα|ελεύθερο από/.test(after) && /Χωρίς άνοδο/.test(after), 'built: «15 + 18π», «Χωρίς άνοδο», no «Κενό γύρισμα»: ' + after.slice(0, 160));
    ok(/Larisa Test/.test(after) && /Athens Test/.test(after) && !(await built.locator('#content [data-key="rt:901"] .wi4-more').count()), 'built: both places named, no «+N»');
    const cut = await built.evaluate(() => [...document.querySelectorAll('#content [data-key="rt:901"] .wn5-pts :is(.wi4-l1, .wi4-l2)')]
      .filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
    ok(cut.length === 0, 'built: no place or pallet text of the line is cut (no «15 …»): ' + JSON.stringify(cut));
    // the joined strip: a save whose answer carries joined (124) - the load went into the trip of rt 103
    const j = await built.evaluate(async () => { await WN5Act._kit.afterSave({ ok: true, warnings: [], joined: { rt_id: 103, side: 'ANODOS', from_rt_id: 901 } }, 'Αποθηκεύτηκε', { reloaded: true });
      const s = document.querySelector('.wn5-strip[data-kind="joined"]'); s.scrollIntoView({ block: 'center' });
      return { head: s.querySelector('.wn5-strip-h').textContent, text: s.querySelector('.wn5-strip-t').textContent, btn: !!s.querySelector('[data-act="unjoin"]') }; });
    await shot(built.locator('.wn5-strip[data-kind="joined"]'), 'built-8-joined-strip.png');
    ok(j.head === 'ΣΤΟ ΙΔΙΟ ΔΡΟΜΟΛΟΓΙΟ' && /^Η άνοδος μπήκε στο δρομολόγιο/.test(j.text) && /μία γραμμή μισθοδοσίας/.test(j.text) && j.btn, 'the joined strip says it in words, with «Αναίρεση»: ' + j.text);
    ok(!/RT-|#\d/.test(j.text), 'no code in the joined words (owner 8/11)');
    await built.locator('.wn5-strip[data-kind="joined"] [data-act="unjoin"]').click(); await built.waitForTimeout(150);
    const u = await built.evaluate(() => ({ calls: window.__calls, strip: !!document.querySelector('.wn5-strip[data-kind="joined"]'), toast: window.__toast }));
    ok(JSON.stringify(u.calls) === JSON.stringify([['POST', '/plan/loads/unjoin', { rt_id: 103, side: 'ANODOS' }]]) && !u.strip && /^Αναιρέθηκε/.test(u.toast[0]),
      '«Αναίρεση» is one POST /plan/loads/unjoin {rt_id, side}, the strip goes, the toast says it: ' + JSON.stringify(u));
    // the session ended mid-press (sign-in again): the strip stays and «Αναίρεση» can be pressed again
    const g = await built.evaluate(async () => { window.__calls = [];
      window.planFetch = ((f) => async (...a) => { if (window.__gone) { window.__calls.push(a.slice(0, 2)); throw Object.assign(new Error('session'), { _sessionGone: true }); } return f(...a); })(window.planFetch);
      window.__gone = true;
      await WN5Act._kit.afterSave({ ok: true, warnings: [], joined: { rt_id: 103, side: 'ANODOS', from_rt_id: 901 } }, 'Αποθηκεύτηκε', { reloaded: true });
      document.querySelector('.wn5-strip[data-kind="joined"] [data-act="unjoin"]').click(); await new Promise((x) => setTimeout(x, 150));
      const b = document.querySelector('.wn5-strip[data-kind="joined"] [data-act="unjoin"]');
      window.__gone = false;
      return { strip: !!b, off: b ? b.disabled : null, n: window.__calls.length }; });
    ok(g.strip && g.off === false && g.n === 1, 'a session that ended mid-press leaves «Αναίρεση» pressable again: ' + JSON.stringify(g));
    // refused (board_unjoin): the strip goes, the board is read again (the words say «ξαναδιαβάστηκε») and the Worker's
    // words stay on the board
    const r = await built.evaluate(async () => { window.__refuse = true; window.__calls = []; window.__reloads = 0;
      await WN5Act._kit.afterSave({ ok: true, warnings: [], joined: { rt_id: 103, side: 'ANODOS', from_rt_id: 901 } }, 'Αποθηκεύτηκε', { reloaded: true });
      document.querySelector('.wn5-strip[data-kind="joined"] [data-act="unjoin"]').click(); await new Promise((x) => setTimeout(x, 150));
      return { joined: !!document.querySelector('.wn5-strip[data-kind="joined"]'), said: (document.querySelector('.wn5-acthost') || {}).textContent || '', n: window.__calls.length,
        reloads: window.__reloads }; });
    await shot(built.locator('.wn5-acthost'), 'built-9-unjoin-refused.png');
    ok(!r.joined && r.n === 1 && r.reloads === 1 && /δεν βγαίνει πια χωριστά/.test(r.said), 'a refused «Αναίρεση» reads the board again and shows the Worker\'s words, sent once: ' + JSON.stringify(r).slice(0, 220));
    fsx.rmSync(oldDir, { recursive: true, force: true });
  }
  ok(errs.length === 0, 'no error in the console' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  await browser.close();
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
