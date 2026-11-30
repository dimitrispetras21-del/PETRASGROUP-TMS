// Drives the board (loads on the left, the formation on the right) with a real mouse and keyboard, counts the moves of the three
// scenarios and measures how much of a week fits on one screen. The random driver (prototype-fuzz.js) covers what no list of cases can.
// Usage (cwd = a folder that has playwright): node docs/national-v5/load-board-2026-11-29/prototype-checks.js [shots dir]
'use strict';
const path = require('path');
const { chromium } = require(require.resolve('playwright', { paths: [process.cwd()] }));
const FILE = 'file://' + path.join(__dirname, 'prototype.html');
const SHOTS = process.argv[2] || require('os').tmpdir();
let fails = 0, count = 0;
const ok = (name, cond, detail) => { count++; if (!cond) fails++; console.log((cond ? '✓ ' : '✗ ') + name + (cond || detail === undefined ? '' : '  → ' + JSON.stringify(detail).slice(0, 500))); };
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'el-GR' });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const ev = (f, a) => page.evaluate(f, a);
  await page.goto(FILE); await page.waitForSelector('.row');
  const shot = async (n) => { await page.mouse.move(720, 886); await page.waitForTimeout(280); await page.screenshot({ path: path.join(SHOTS, n + '.png') }); };
  const ship = (ref, place) => ev(([ref, place]) => { for (const o of LB.S.orders) if (o.ref === ref) for (const s of o.ships) if (s.place === place) return s.id; return null; }, [ref, place]);
  const box = (sel, mid) => ev(([sel, mid]) => { const e = document.querySelector(sel); if (!e) return null; e.scrollIntoView({ block: mid ? 'center' : 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }, [sel, mid]);
  // where on the target the pointer lets go: 'end' = under the last line of a frame (the line goes last), 'head' = on its head, 'mid' = its middle
  const spot = (b, where) => ({ x: b.x + b.w / 2, y: where === 'head' ? b.y + 16 : where === 'top' ? b.y + 5 : where === 'end' ? b.y + b.h - 9 : b.y + b.h / 2 });
  async function pickUp(from) { const a = await box(from); if (!a) throw new Error('no ' + from); await page.mouse.move(a.x + 70, a.y + a.h / 2); await page.mouse.down(); await page.mouse.move(a.x + 80, a.y + a.h / 2 + 4, { steps: 2 }); }
  async function carryTo(to, where) { await box(to, true); const b = await box(to, true); if (!b) throw new Error('no ' + to); const p = spot(b, where || (to.indexOf('.frame[data-frame') === 0 && to.indexOf(' ') < 0 ? 'end' : 'mid')); await page.mouse.move(p.x, p.y, { steps: 10 }); }
  async function drag(from, to, where) { await box(to, true); await pickUp(from); await carryTo(to, where); await page.mouse.up(); await page.waitForTimeout(110); }
  const sdrag = async (from, to, where) => { await page.keyboard.down('Shift'); await drag(from, to, where); await page.keyboard.up('Shift'); };      // Shift held: together with the picked lines
  const L = (id) => '#left .row[data-ship="' + id + '"]', SLOT = (d) => '[data-slot="' + d + '"]', FR = (f) => '.frame[data-frame="' + f + '"]', IN = (f, id) => FR(f) + ' .row[data-ship="' + id + '"]';
  const frameOf = (id) => ev((id) => { const f = LB.S.frames.find((f) => f.items.some((it) => it.ship === id)); return f ? f.id : null; }, id);
  const tot = (f) => ev((f) => { const x = LB.S.frames.find((x) => x.id === f); return x ? LB.total(x) : -1; }, f);
  const totals = () => ev(() => LB.S.frames.filter((f) => f.kind === LB.S.kind).map((f) => f.day.slice(8) + ':' + LB.total(f)));
  const typeN = async (f, id, n) => { await page.click(IN(f, id) + ' .n'); await page.waitForSelector('.nin'); await page.keyboard.type(String(n)); await page.keyboard.press('Enter'); await page.waitForTimeout(110); };
  const lost = () => ev(() => LB.check().length), moves = () => ev(() => LB.ui.moves), msg = () => ev(() => [...document.querySelectorAll('.msg')].map((m) => m.textContent).join(' '));
  const rest = (id) => ev((id) => LB.rest(id), id), dayOf = (f) => ev((f) => (LB.S.frames.find((x) => x.id === f) || {}).day, f);
  const leftN = (id) => ev((id) => { const r = document.querySelector('#left .row[data-ship="' + id + '"]'), st = r.querySelector('.n s'), nt = r.querySelector('.nt'); return { n: r.querySelector('.n b').textContent + (st ? '' : r.querySelector('.n small').textContent), struck: st ? st.textContent : '', done: r.classList.contains('done'), over: r.classList.contains('over'), tip: nt ? nt.dataset.tip : '', col: getComputedStyle(r.querySelector('.n b')).color }; }, id);
  const scen = async (k) => { await page.click('[data-scen="' + k + '"]'); await page.waitForTimeout(140); };
  const W = '2026-11-25', TH = '2026-11-26', AMBER = 'rgb(168, 82, 10)';

  // ---------- what is on the screen
  const vis = (sel, pane) => ev(([sel, pane]) => { const p = document.querySelector(pane).getBoundingClientRect(); return [...document.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(); return r.top >= p.top - 1 && r.bottom <= p.bottom + 1; }).length; }, [sel, pane]);
  ok('opens over the Weekly; on the left the loads that were sent here, by day, each with its shipments', !(await ev(() => document.querySelector('#ov').hidden)) && (await ev(() => document.querySelectorAll('#left .dayh').length)) === 4 && (await ev(() => document.querySelectorAll('#left .ord').length)) === 10);
  ok('the head of an order carries its WHOLE reference, with the end of it in the order\'s colour; every line: the location and the pallets', (await ev((id) => { const r = document.querySelector('#left .row[data-ship="' + id + '"]'), ref = r.closest('.ord').querySelector('.oh .ref'); return [ref.textContent, r.querySelector('.nm').textContent, r.querySelector('.n').textContent, getComputedStyle(ref).color === getComputedStyle(r.closest('.ord'), '::after').backgroundColor].join('|'); }, await ship('7101', 'Argos Pack'))) === '4500127101|Argos Pack|26|true');
  ok('in the whole reference the part before the end steps back (grey), so the end that the lines on the right carry stands out', (await ev(() => { const i = document.querySelector('#left .oh .ref i'); return i.textContent === '450012' && getComputedStyle(i).color === 'rgb(102, 104, 115)'; })));
  ok('ten loads on the board, ten different colours', (await ev(() => new Set([...document.querySelectorAll('#left .ord')].map((o) => o.style.getPropertyValue('--c'))).size)) === 10);
  ok('the order stands on top by itself, as a heading and not as one more point: larger and heavier than a line, with its points a step further in under it', (await ev(() => { const h = document.querySelector('#left .oh .ref'), r = h.closest('.ord').querySelector('.row .nm'); return parseFloat(getComputedStyle(h).fontSize) > parseFloat(getComputedStyle(r).fontSize) && +getComputedStyle(h).fontWeight >= 700 && r.getBoundingClientRect().left - h.getBoundingClientRect().left >= 10 && h.closest('.oh').offsetHeight >= 24; })));
  ok('the colour of an order starts under its reference and runs beside its points only; the reference stands above it, at the same edge', (await ev(() => [...document.querySelectorAll('#left .ord')].every((o) => { const cs = getComputedStyle(o, '::after'), ob = o.getBoundingClientRect(), h = o.querySelector('.oh').getBoundingClientRect(), ref = o.querySelector('.oh .ref').getBoundingClientRect(), rows = o.querySelectorAll('.row'), r0 = rows[0].getBoundingClientRect(), r1 = rows[rows.length - 1].getBoundingClientRect(), top = ob.top + parseFloat(cs.top), bot = top + parseFloat(cs.height), x = ob.left + parseFloat(cs.left); return top >= h.bottom && top >= r0.top && bot <= r1.bottom && bot - top >= 12 && Math.abs(x - ref.left) <= 2 && parseFloat(cs.width) >= 3 && cs.backgroundColor !== 'rgba(0, 0, 0, 0)'; }))));
  ok('the «+» of the empty days stand in one column, whatever the length of the day\'s name', (await ev(() => new Set([...document.querySelectorAll('.rday .plus')].map((e) => Math.round(e.getBoundingClientRect().left))).size)) === 1);
  ok('nothing on the board can be painted blue by a stray drag: text is not selectable there', (await ev(() => getComputedStyle(document.querySelector('#left .day')).userSelect)) === 'none');
  ok('the numbers on the left stand in one column, whatever is written after them', (await ev(() => new Set([...document.querySelectorAll('#left .row .n b')].map((b) => Math.round(b.getBoundingClientRect().right))).size)) === 1);
  const seenOrders = await vis('#left .ord', '#left'), seenRows = await vis('#left .row', '#left');
  console.log('   1440×900, nothing built: ' + seenOrders + ' of ' + (await ev(() => document.querySelectorAll('#left .ord').length)) + ' loads and ' + seenRows + ' of ' + (await ev(() => document.querySelectorAll('#left .row').length)) + ' shipments are fully on the screen without scrolling');
  await shot('p-01-opens');

  // ---------- only what he sends is on the board; what is left from last week is there, in ink under a grey day; nothing is red
  const outside = () => ev(() => { const b = document.querySelector('.outh b'); return b ? +b.textContent : 0; }), onBoard = () => ev(() => document.querySelectorAll('#left .ord').length);
  ok('two loads of the week are not on the board: one quiet line says so', (await outside()) === 2);
  await page.click('.outh'); await page.click('.orow'); await page.waitForTimeout(100);
  ok('one click sends a load to the board: it takes its place under its day, and one is left outside', (await onBoard()) === 11 && (await outside()) === 1 && (await moves()) === 1);
  { const id = await ev(() => LB.S.orders.find((o) => o.ref === '7110').id); await page.hover('#left .oh[data-order="' + id + '"]'); await page.click('#left .oh[data-order="' + id + '"] .back'); await page.waitForTimeout(100); }
  ok('the × on a load with nothing placed sends it back out', (await outside()) === 2 && (await onBoard()) === 10);
  await page.click('[data-h="arrive"]'); await page.waitForTimeout(100);
  ok('a new load from outside does not land on the board by itself: it waits outside (3), and nothing on the board moved', (await outside()) === 3 && (await onBoard()) === 10);
  // what waits from a day that has passed stands in ONE card on top of the left column, «Απόθεμα», with its sum (owner 30/11: «τα πράγματα που μένουν ως απόθεμα … θα έπρεπε κάπου να εμφανίζονται»); nothing on the board is red (owner 30/11: «δεν μου άρεσε αυτό με το κόκκινο»)
  const red = () => ev(() => { const c = document.querySelector('#left .stock'), rows = c ? [...c.querySelectorAll('.row:not(.done)')] : []; return {
    rows: rows.map((r) => r.querySelector('.nm').textContent), n: rows.reduce((a, r) => a + +r.querySelector('.n b').textContent, 0), days: document.querySelectorAll('#left .dayh.past').length,
    top: !!c && c === document.querySelector('#left > section'), name: c ? c.querySelector('.dayh span').textContent : '', sum: c ? +c.querySelector('.dayh b').textContent : -1, sign: !!c && !!c.querySelector('.dayh svg') && c.querySelector('.dayh svg').getBoundingClientRect().width >= 12,
    since: c ? [...c.querySelectorAll('.oh .since')].map((e) => e.textContent) : [], refs: c ? [...c.querySelectorAll('.oh .ref')].map((e) => e.textContent.slice(-4)) : [], faint: c ? [...c.querySelectorAll('.row.done')].map((r) => r.querySelector('.nm').textContent) : [],
    grey: !!c && [...c.querySelectorAll('.oh .since')].every((h) => getComputedStyle(h).color === 'rgb(102, 104, 115)'), ink: rows.every((r) => getComputedStyle(r.querySelector('.n b')).color === 'rgb(0, 0, 16)') && (!c || getComputedStyle(c.querySelector('.dayh span')).color === 'rgb(0, 0, 16)'),
    anyRed: [...document.querySelectorAll('.panel *')].filter((e) => getComputedStyle(e).color === 'rgb(201, 42, 49)' || getComputedStyle(e).backgroundColor === 'rgb(201, 42, 49)').length }; });
  let r0 = await red();
  ok('what is left from last week stands in one card on top of the left column, «Απόθεμα», with a small sign and its sum (5): the order, the day it was for in grey, the line in ink; no grey day is left on that side and nothing on the board is red', r0.rows.join() === 'Kiato Pack' && r0.top && r0.name === 'Απόθεμα' && r0.sign && r0.sum === 5 && r0.refs.join() === '7098' && r0.since.join() === 'Σαβ 21/11' && r0.days === 0 && r0.grey && r0.ink && r0.anyRed === 0, r0);
  await scen('B'); ok('when nothing waits from a day that has passed there is no stock card at all', (await ev(() => !document.querySelector('#left .stock') && document.querySelectorAll('#left .day').length > 0)));
  await scen('W');
  { const kp = await ship('7098', 'Kiato Pack'); await drag(L(kp), SLOT(W)); r0 = await red();
    ok('a line of the stock goes into a load like any other, and it does not jump: it stays in the stock, faint, and the sum of the stock says 0', r0.top && r0.rows.length === 0 && r0.faint.join() === 'Kiato Pack' && r0.sum === 0 && (await ev((id) => !!document.querySelector('.frame .row[data-ship="' + id + '"]'), kp)), r0);
    await page.keyboard.press('Control+z'); await page.waitForTimeout(80); r0 = await red();
    ok('one step back and the stock has it again, in ink (5)', r0.rows.join() === 'Kiato Pack' && r0.sum === 5, r0); }
  await scen('W');

  // ---------- the real Wednesday, one line at a time: 32 · 31 · 32 · 14 · 10 · 1 on Wednesday and 6 held under Thursday
  await drag(L(await ship('7101', 'Nafplio Coop')), SLOT(W)); const F1 = await frameOf(await ship('7101', 'Nafplio Coop'));
  const a26 = await ship('7101', 'Argos Pack');
  ok('dropped on the empty place of Wednesday: a frame of 6, dated Wednesday', (await tot(F1)) === 6 && (await dayOf(F1)) === W);
  ok('the line on the left stays where it was, without ink, and every word of it can still be read; the colour of its load steps back, it does not go', (await ev((id) => { const r = document.querySelector('#left .row[data-ship="' + id + '"]'); return r.classList.contains('done') && r.querySelector('.nm').textContent === 'Nafplio Coop' && r.querySelector('.n').textContent === '6' && r.closest('.ord').querySelector('.oh .ref').textContent === '4500127101'; }, await ship('7101', 'Nafplio Coop'))));
  await drag(L(await ship('7102', 'Nafplio Coop')), FR(F1)); await drag(L(await ship('7103', 'Korinthos Fresh')), FR(F1));
  ok('in a frame each line carries the reference of its load, in the colour that load has on the left', (await ev((f) => [...document.querySelectorAll('.frame[data-frame="' + f + '"] .row')].every((r) => { const o = document.querySelector('#left .row[data-ship="' + r.dataset.ship + '"]').closest('.ord'); return getComputedStyle(r.querySelector('.rf')).color === getComputedStyle(o.querySelector('.oh .ref')).color && r.querySelector('.rf').textContent === '-' + o.querySelector('.oh .ref').textContent.slice(-4); }), F1)));
  await drag(L(a26), SLOT(W)); const F2 = await frameOf(a26); const a15 = await ship('7104', 'Argos Pack'); await drag(L(a15), FR(F2));
  const over = await ev((f) => { const t = document.querySelector('.frame[data-frame="' + f + '"] .tot'); return { text: t.textContent, col: getComputedStyle(t).color }; }, F2);
  ok('over the truck it is said in amber, with how many too many («41+8»), and never refused', (await tot(F2)) === 41 && over.text === '41+8' && over.col === AMBER, over);
  await shot('p-02-over-33');
  await typeN(F2, a15, 5);
  let pn = await leftN(a15);
  ok('the number typed on the line in the frame (5): the frame is 31; on the left the line is in ink again and says 10/15', (await tot(F2)) === 31 && !pn.done && pn.n === '10/15', pn);
  ok('every number of the left column counts the same thing, what still waits: the head of -7104 says 25/30', (await ev(() => document.querySelector('#left .oh[data-order="' + LB.S.orders.find((o) => o.ref === '7104').id + '"] .ot').textContent)) === '25/30');
  ok('in the frame the line says what that load holds and nothing else: 5', (await ev(([f, id]) => document.querySelector('.frame[data-frame="' + f + '"] .row[data-ship="' + id + '"] .n').textContent, [F2, a15])) === '5');
  await drag(L(await ship('7102', 'Argos Pack')), SLOT(W)); await drag(L(await ship('7103', 'Argos Pack')), FR(await frameOf(await ship('7102', 'Argos Pack'))));
  const sp = await ship('7104', 'Sparti Coop'), tr = await ship('7104', 'Tripoli Agro');
  await drag(L(sp), SLOT(W)); const F4 = await frameOf(sp); await drag(L(tr), FR(F4)); await typeN(F4, tr, 12);
  await drag(L(a15), SLOT(W)); await drag(L(tr), SLOT(W));
  const sk2 = await ship('7102', 'Skydra Agro'), sk3 = await ship('7103', 'Skydra Agro');
  await drag(L(sk2), SLOT(TH)); const FT = await frameOf(sk2); await drag(L(sk3), FR(FT));
  let t = (await totals()).sort().join(' ');
  ok('his loads of the Wednesday: 32 · 31 · 32 · 14 · 10 · 1, and 6 held under Thursday', t === ['25:32', '25:31', '25:32', '25:14', '25:10', '25:1', '26:6'].sort().join(' '), t);
  ok('held: a line under another day stays one plain line; the day it was for is in its message', (await ev((f) => [...document.querySelectorAll('.frame[data-frame="' + f + '"] .row')].every((r) => /ήταν για Τετ 25\/11/.test(r.title) && r.offsetHeight < 30), FT)));
  ok('the place for the next load is a slim strip, never the biggest thing in its row', (await ev(() => [...document.querySelectorAll('.frame.new')].every((e) => e.offsetHeight <= 44))));
  ok('the day on the right says how many pallets its loads hold: Wednesday 120, Thursday 6', (await ev(() => [...document.querySelectorAll('.rday b')].map((b) => b.textContent).join())) === '120,6');
  const mW = await moves(); console.log('   MOVES for the Wednesday, one line at a time: ' + mW); ok('15 moves one line at a time (his sheet: 67 cells typed by hand)', mW === 15, mW);
  ok('nothing of the Wednesday is left in ink; nothing lost', (await ev(() => [...document.querySelectorAll('#left .ord')].slice(1, 5).every((o) => o.querySelectorAll('.row:not(.done)').length === 0))) && (await lost()) === 0);
  ok('the loads of one row stand at one height', (await ev(() => { const by = {}; [...document.querySelectorAll('.frame[data-frame]')].forEach((f) => { const r = f.getBoundingClientRect(); (by[Math.round(r.top)] = by[Math.round(r.top)] || []).push(Math.round(r.height)); }); return Object.values(by).every((a) => new Set(a).size === 1); })));
  ok('nothing on this Wednesday needs a look, so nothing asks for one: no «!», no struck number, no word standing next to a name', (await ev(() => document.querySelectorAll('.panel s, .panel .nt, .panel .chip').length === 0)));
  { const c = await ev(() => { const lum = (s) => { const v = s.match(/\d+/g).map((x) => { x /= 255; return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; }; return 1.05 / (lum(getComputedStyle(document.querySelector('#left .row.done .nm')).color) + 0.05); });
    ok('the faint line is still text he can read: ' + c.toFixed(2) + ':1 on white (4.5 or more)', c >= 4.5, c); }
  await shot('p-03-wednesday-built');

  // ---------- going back and forth, and what comes from outside
  await page.selectOption('.date[data-date="' + FT + '"]', '2026-11-27'); await page.waitForTimeout(110);
  ok('the date is chosen on the frame: the held one is now under Friday', (await dayOf(FT)) === '2026-11-27');
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100);
  ok('Ctrl Z: back under Thursday', (await dayOf(FT)) === TH);
  await drag(IN(FT, sk3), FR(F4)); ok('a line from one frame to another moves with its pallets', (await tot(FT)) === 3 && (await tot(F4)) === 17);
  await drag(IN(F4, sk3), '#left'); ok('a line dragged back to the left leaves its frame and is in ink again', (await tot(F4)) === 14 && (await rest(sk3)) === 3);
  await page.hover(IN(F2, a26)); await page.click(IN(F2, a26) + ' .x'); await page.waitForTimeout(100);
  ok('the × on a line of a frame sends it back', (await rest(a26)) === 26);
  await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z'); await page.keyboard.press('Control+z'); await page.waitForTimeout(100);
  await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(100);
  ok('three times back, once forward: the pallets still agree', (await lost()) === 0 && (await ev(() => !!document.querySelector('[data-redo]'))));
  await page.keyboard.press('Control+Shift+z'); await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(100);
  await pickUp(L(sk3)); await carryTo(SLOT(W)); await page.keyboard.press('Escape'); await page.mouse.up(); await page.waitForTimeout(100);
  ok('Escape puts down what he carries; nothing moved', (await rest(sk3)) === 3 && (await ev(() => document.querySelectorAll('.fly').length)) === 0);
  // the order grows under a built frame: said on the line in words, nothing silently corrected; a step back does not erase it
  const mv0 = await moves(); await page.click('[data-h="change"]'); await page.waitForTimeout(100);
  const chgId = await ev(() => LB.S.orders.flatMap((o) => o.ships).find((s) => s.was).id), chg = await ev((id) => { const s = LB.S.orders.flatMap((o) => o.ships).find((s) => s.id === id); return { was: s.was, n: s.n }; }, chgId);
  pn = await leftN(chgId);
  ok('an order grew from outside (+2): its line is in ink again with what waits («2/' + chg.n + '») and carries the one sign for «look here», the «!»', chg.n === chg.was + 2 && !pn.done && pn.n === '2/' + chg.n && pn.tip.includes('έλεγε ' + chg.was + ', τώρα λέει ' + chg.n), pn);
  await page.hover(L(chgId) + ' .nt'); await page.waitForTimeout(60);
  ok('the pointer on the «!» brings its message at once: what the order said and what it says now', String(await ev(() => { const t = document.querySelector('.tip'); return !t.hidden && t.textContent; })).startsWith('Η παραγγελία άλλαξε: έλεγε ' + chg.was + ', τώρα λέει ' + chg.n + '.'));
  await page.screenshot({ path: path.join(SHOTS, 'p-16-the-sign.png') });      // no shot(): the pointer must stay on the sign
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100);
  ok('Ctrl Z takes back his last move only: the change from outside is still there', (await ev((id) => LB.S.orders.flatMap((o) => o.ships).find((s) => s.id === id).was, chgId)) === chg.was && (await moves()) === mv0 - 1 && (await lost()) === 0);
  await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(100);
  await drag(L(chgId), FR(await frameOf(chgId)));
  pn = await leftN(chgId);
  ok('when he has placed the two that were added, the line is faint again and the «!» is gone: nothing is left to do', pn.done && pn.tip === '' && pn.n === String(chg.n), pn);
  // a write that fails
  await page.click('[data-h="fail"]'); await drag(L(sk3), FR(FT)); await page.waitForTimeout(450);
  ok('a write that fails: the line is back on the left in ink, the frame as it was, and it says so', (await rest(sk3)) === 3 && (await tot(FT)) === 3 && /Δεν γράφτηκε: Skydra Agro -7103/.test(await msg()) && (await lost()) === 0, await msg());
  await shot('p-04-failed-write');
  await page.click('[data-msgx]');
  // nothing with a truck ever vanishes
  await scen('W'); await drag(L(await ship('7101', 'Argos Pack')), SLOT(W)); const FP = await frameOf(await ship('7101', 'Argos Pack')); await page.waitForTimeout(160);
  await page.click('[data-h="truck"]'); await page.waitForTimeout(100);
  ok('a truck given by the Weekly is written on the frame, quiet', (await ev(() => document.querySelectorAll('.frame .plate').length)) === 1);
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100);
  ok('Ctrl Z after the truck came: the shipment is back in ink, the frame stays, empty, with its plate', (await rest(await ship('7101', 'Argos Pack'))) === 26 && (await tot(FP)) === 0 && (await ev(() => document.querySelectorAll('.frame .plate').length)) === 1);
  await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(100);
  await drag(IN(FP, await ship('7101', 'Argos Pack')), SLOT(TH)); await page.waitForTimeout(60);
  const afterTruck = await ev((f) => { const x = LB.S.frames.find((x) => x.id === f), y = LB.S.frames.find((x) => x.id !== f); return { n: LB.S.frames.length, day: x && x.day, truck: !!(x && x.truck), items: x ? x.items.length : -1, other: y && y.day, otherTruck: !!(y && y.truck) }; }, FP);
  ok('the only line of a load that has a truck, dragged to another day: a new load starts there; the truck stays on its own day, on its own (now empty) load', afterTruck.n === 2 && afterTruck.day === W && afterTruck.truck && afterTruck.items === 0 && afterTruck.other === TH && !afterTruck.otherTruck, afterTruck);
  // a line with no order behind it
  await page.hover(FR(FP)); await page.click(FR(FP) + ' .add'); await page.waitForSelector('.addin'); await page.keyboard.type('Kiato Pack'); await page.keyboard.press('Enter'); await page.keyboard.type('7'); await page.keyboard.press('Enter'); await page.waitForTimeout(110);
  ok('a line typed straight into a frame (no order behind it): it carries the «!» (it still needs an order) and is counted in the total', (await tot(FP)) === 7 && /^Χωρίς παραγγελία ακόμη\./.test(await ev(() => [...document.querySelectorAll('.row.free .nt')].map((c) => c.dataset.tip).join())));
  await shot('p-05-truck-held-free-line');

  // ---------- the next day: only what has no plan shouts; a day that has passed says so
  await scen('W'); await drag(L(await ship('7101', 'Argos Pack')), SLOT(W)); await page.click('[data-h="tomorrow"]'); await page.waitForTimeout(100);
  r0 = await red();
  ok('the next day: every line of Wednesday that is in no load has gone to the stock, in ink (10, and the one from last week), each order with the day it was for; the number of the stock is their sum; nothing turned red', r0.rows.length === 11 && r0.top && r0.sum === r0.n && r0.sum === 5 + 100 && r0.since.join() === 'Σαβ 21/11,Τετ 25/11,Τετ 25/11,Τετ 25/11,Τετ 25/11' && r0.days === 0 && r0.grey && r0.ink && r0.anyRed === 0, r0);
  ok('in the stock only what remains is listed: the line of -7101 that was loaded yesterday is not there, and its order says 6 of 32', r0.refs.includes('7101') && (await ev(() => { const o = [...document.querySelectorAll('#left .stock .ord')].find((x) => x.querySelector('.ref').textContent.endsWith('7101')); return !!o && o.querySelectorAll('.row').length === 1 && o.querySelector('.row .nm').textContent === 'Nafplio Coop' && o.querySelector('.ot').textContent === '6/32'; })));
  await page.click('[data-past]'); await page.waitForTimeout(80);
  ok('«Περασμένα» shows that order whole again, the loaded line faint next to the one that waits', (await ev(() => { const o = [...document.querySelectorAll('#left .stock .ord')].find((x) => x.querySelector('.ref').textContent.endsWith('7101')); return !!o && o.querySelectorAll('.row').length === 2 && o.querySelectorAll('.row.done').length === 1; })));
  await page.click('[data-past]'); await page.waitForTimeout(80);
  ok('on the right, the day that has passed steps back (grey); it is still there, and a load can still be written under it', (await ev(() => { const d = document.querySelector('.rday.past'); return !!d && getComputedStyle(d).color === 'rgb(102, 104, 115)' && !!d.querySelector('[data-slot]'); })));
  ok('the load he built yesterday has left the board by itself: its day has passed and nothing on it asks for him', (await ev(() => document.querySelectorAll('.frame[data-frame]').length)) === 0 && (await ev(() => (document.querySelector('[data-past]') || {}).textContent)) === 'Περασμένα 1');
  await page.click('[data-past]'); await page.waitForTimeout(80);
  { const f = await frameOf(await ship('7101', 'Argos Pack')); await page.selectOption('.date[data-date="' + f + '"]', '2026-11-22'); await page.waitForTimeout(120);
    ok('a load put on a day that has passed is allowed (some are written after the fact) and said at once', (await dayOf(f)) === '2026-11-22' && /Κυριακή 22\/11 έχει περάσει/.test(await msg()), await msg()); }
  await shot('p-08-next-day');
  // ---------- «these do not exist», and the load as text for the driver and the ramp
  await scen('W'); const tr2 = await ship('7104', 'Tripoli Agro'); await drag(L(tr2), SLOT(W)); const FS = await frameOf(tr2); await typeN(FS, tr2, 12);
  await page.hover(L(tr2)); await page.click(L(tr2) + ' .x'); await page.waitForTimeout(100);
  pn = await leftN(tr2);
  ok('«δεν υπάρχουν» on the 1 that was left: nothing of it waits any more; the line says 12 with the 13 of the order struck out', pn.done && (await rest(tr2)) === 0 && pn.n === '12' && pn.struck === '13' && (await lost()) === 0, pn);
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100);
  ok('Ctrl Z: the 1 waits again', (await rest(tr2)) === 1);
  await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(100);
  await page.hover(FR(FS)); await page.click(FR(FS) + ' .cp'); await page.waitForTimeout(60);
  ok('the load as he writes it himself, ready to paste: day, LOCATION (-reference) pallets, total', (await ev(() => window.__lastCopy)) === 'ΤΕΤΑΡΤΗ 25/11\nTRIPOLI AGRO (-7104)\t12\n\t12', await ev(() => window.__lastCopy));
  { const id = await ship('7102', 'Argos Pack'); await ev((id) => { for (const o of LB.S.orders) for (const s of o.ships) if (s.id === id) s.place = 'Agrotikos Synetairismos Spartis Lakonias Export'; LB.render(); }, id);
    ok('a name of 47 characters goes to a second line; it is never cut', (await ev((id) => { const r = document.querySelector('#left .row[data-ship="' + id + '"]'), p = r.querySelector('.nm'); return p.scrollWidth <= p.clientWidth + 1 && r.offsetHeight > 30; }, id))); }
  await shot('p-09-not-there-and-long-name');

  // ---------- how much of a week fits: every load sent here, each into a frame of its own, then four more
  await scen('W'); await page.click('.outh'); while (await ev(() => !!document.querySelector('.orow'))) { await page.click('.orow'); await page.waitForTimeout(60); }
  for (const o of await ev(() => LB.S.orders.filter((o) => o.kind === 'A' && o.sent).map((o) => [o.id, o.day < LB.ui.today ? LB.ui.today : o.day]))) await drag('#left .oh[data-order="' + o[0] + '"]', SLOT(o[1]));
  for (const [ref, place] of [['7101', 'Nafplio Coop'], ['7102', 'Skydra Agro'], ['7105', 'Skydra Agro'], ['7108', 'Argos Pack']]) { const id = await ship(ref, place); await drag(IN(await frameOf(id), id), SLOT(await ev((id) => LB.S.frames.find((f) => f.items.some((it) => it.ship === id)).day, id))); }
  await ev(() => { document.querySelector('#right').scrollTop = 0; document.querySelector('#left').scrollTop = 0; });
  const seenFrames = await vis('.frame[data-frame]', '#right'), allFrames = await ev(() => LB.S.frames.length), scrollR = await ev(() => { const r = document.querySelector('#right'); return [r.scrollHeight, r.clientHeight]; }), scrollL = await ev(() => { const r = document.querySelector('#left'); return [r.scrollHeight, r.clientHeight]; });
  console.log('   1440×900, the whole week built: ' + seenFrames + ' of ' + allFrames + ' frames fully on the screen; the formation is ' + scrollR[0] + 'px in a window of ' + scrollR[1] + 'px; the left column is ' + scrollL[0] + 'px in ' + scrollL[1] + 'px');
  ok('a whole week (12 loads, 16 frames) needs less than two screens on either side', allFrames === 16 && scrollR[0] < 2 * scrollR[1] && scrollL[0] < 2 * scrollL[1], [allFrames, scrollR, scrollL]);
  await shot('p-06-whole-week');
  // other widths: nothing is cut, nothing scrolls sideways, the × stays in reach
  for (const [w, h] of [[1280, 720], [1920, 1080], [800, 700]]) { await page.setViewportSize({ width: w, height: h }); await page.waitForTimeout(160);
    const g = await ev(() => { const R = document.querySelector('#right').getBoundingClientRect(), fr = [...document.querySelectorAll('.frame[data-frame]')], x = document.querySelector('[data-close]').getBoundingClientRect(), tops = fr.map((f) => Math.round(f.getBoundingClientRect().top));
      return { cut: fr.filter((f) => { const r = f.getBoundingClientRect(); return r.right > R.right + 1 || r.left < R.left - 1 || [...f.querySelectorAll('.tot,.rf,.n')].some((e) => e.getBoundingClientRect().right > r.right + 1); }).length, perRow: Math.max(...Object.values(tops.reduce((m, t) => (m[t] = (m[t] || 0) + 1, m), {}))), side: document.querySelector('.pbw').scrollWidth > document.querySelector('.pbw').clientWidth + 1, x: x.right <= window.innerWidth && x.left >= 0 }; });
    console.log('   ' + w + '×' + h + ': ' + g.perRow + ' loads in a row'); ok('at ' + w + ' px wide no load is cut, nothing scrolls sideways, and the × of the board is on the screen', g.cut === 0 && !g.side && g.x, g);
    if (w !== 800) await shot('p-10-width-' + w); }
  await page.setViewportSize({ width: 1440, height: 900 }); await page.waitForTimeout(150);

  // ---------- the owner's two examples, with the counter
  await scen('B'); const TU = '2026-10-13';
  const b15 = await ship('4471', 'Attiki Market'), b22 = await ship('4493', 'Attiki Market');
  await drag(L(b15), SLOT(TU)); const B1 = await frameOf(b15); await drag(L(b22), FR(B1)); await typeN(B1, b22, 18); await drag(L(b22), SLOT(TU));
  await drag(L(await ship('4471', 'Thermi Foods')), SLOT(TU)); const B3 = await frameOf(await ship('4471', 'Thermi Foods')); await drag(L(await ship('4471', 'Larisa Depot')), FR(B3)); await drag(L(await ship('2231', 'Larisa Depot')), FR(B3));
  await drag(L(await ship('4493', 'Ioannina Foods')), SLOT(TU)); await drag(L(await ship('4480', 'Patra Market')), FR(await frameOf(await ship('4493', 'Ioannina Foods'))));
  t = (await totals()).sort().join(' ');
  ok('example B: 33 · 26 · 28 · 4', t === ['13:33', '13:26', '13:28', '13:4'].sort().join(' '), t);
  ok('an order whose whole reference is short shows it as it is (2231)', (await ev(() => [...document.querySelectorAll('#left .oh .ref')].map((r) => r.textContent).join())) === '3800454471,3800454480,3800454493,2231,3800454502');
  ok('the delivery picked up before the hub says from where («από Naousa Coop»)', (await ev(() => [...document.querySelectorAll('.frame .pl small')].map((x) => x.textContent).join())) === 'από Naousa Coop');
  const mB = await moves(); console.log('   MOVES for example B, one line at a time: ' + mB); ok('9 moves one line at a time', mB === 9, mB);
  await drag(L(await ship('4502', 'Attiki Market')), FR(B3));
  ok('what reaches the hub on Thursday, put in a Tuesday load, carries the «!» on its line there («Φτάνει στον κόμβο Πέμπτη 15/10…»); on the left nothing is said', (await ev(() => [...document.querySelectorAll('.frame .nt')].map((x) => x.dataset.tip).join())) === 'Φτάνει στον κόμβο Πέμπτη 15/10, μετά από αυτό το φορτίο.' && (await ev(() => document.querySelectorAll('#left .nt').length)) === 0);
  await shot('p-07-example-B');
  await scen('A'); const TD = '2026-10-15';
  await drag(L(await ship('5103', 'Volos Pack')), SLOT(TD)); const A1 = await frameOf(await ship('5103', 'Volos Pack')); await drag(L(await ship('5103', 'Trikala Agro')), FR(A1)); await drag(L(await ship('5101', 'Larisa Agro')), FR(A1));
  await drag(L(await ship('5102', 'Naousa Coop')), SLOT(TD)); await drag(L(await ship('5101', 'Katerini Coop')), FR(await frameOf(await ship('5102', 'Naousa Coop'))));
  t = (await totals()).sort().join(' ');
  ok('example A: 30 · 32', t === ['15:30', '15:32'].sort().join(' '), t);
  const mA = await moves(); console.log('   MOVES for example A, one line at a time: ' + mA); ok('5 moves one line at a time', mA === 5, mA);
  await page.click('[data-kind="K"]'); await page.waitForTimeout(80);
  ok('a side with nothing sent to it says so, in one line', (await ev(() => (document.querySelector('#left .empty') || {}).textContent)) === 'Καμία παραγγελία στον πίνακα.' && (await ev(() => document.querySelectorAll('#right .rday').length)) === 0);

  // ---------- several lines at once, «όσες χωρούν», the order of the stops, the keyboard
  const click = async (sel, mods) => { const b = await box(sel); await page.mouse.move(b.x + 70, b.y + b.h / 2); if (mods) await page.keyboard.down(mods); await page.mouse.down(); await page.mouse.up(); if (mods) await page.keyboard.up(mods); await page.waitForTimeout(50); };
  const pill = () => ev(() => { const p = document.querySelector('.selp span'); return p ? p.textContent : ''; }), sel = () => ev(() => document.querySelectorAll('#left .row.sel').length);
  await scen('W'); let clicks = 0;
  const n6 = await ship('7101', 'Nafplio Coop'), n13 = await ship('7102', 'Nafplio Coop'), k13 = await ship('7103', 'Korinthos Fresh');
  await click(L(n6)); await click(L(n13)); clicks += 2;
  ok('a click picks a line that waits; the head of the board adds up what is picked: 19 pallets in 2 lines', (await sel()) === 2 && (await pill()) === '19 παλέτες · 2 γραμμές' && (await moves()) === 0, await pill());
  await click(L(n13)); ok('a second click on a picked line lets it go', (await sel()) === 1 && (await pill()) === '6 παλέτες · 1 γραμμή');
  await click(L(n13));
  await pickUp(L(k13)); await carryTo(SLOT(TH)); await page.waitForTimeout(40);
  ok('a line that is NOT picked goes alone, whatever else is picked (a pick he forgot must never ride along)', (await ev(() => (document.querySelector('.fly .more') || {}).textContent)) === '' && (await ev(() => document.querySelectorAll('.lift').length)) === 1);
  await page.keyboard.press('Escape'); await page.mouse.up(); await page.waitForTimeout(60);
  ok('put down with Escape: nothing moved, and the two lines are still picked', (await moves()) === 0 && (await sel()) === 2);
  await page.keyboard.down('Shift'); await pickUp(L(k13)); await carryTo(SLOT(W)); await page.waitForTimeout(40);
  ok('with Shift held, the line he grabs goes together with the ones he picked, and what he carries says so: 3 lines, 32 pallets', (await ev(() => (document.querySelector('.fly .more') || {}).textContent)) === '3 γραμμές · 32');
  { const g = await ev(() => { const f = document.querySelector('.fly').getBoundingClientRect(), tg = document.querySelector('#right .rday.tg'), nm = tg.querySelector('span').getBoundingClientRect(), pl = tg.querySelector('.plus').getBoundingClientRect(), hit = (a, b) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
      return { ref: document.querySelector('.fly .rf').textContent, coversName: hit(f, nm), belowRight: f.left > pl.left + pl.width / 2 && f.top > pl.top + pl.height / 2, lit: getComputedStyle(tg).backgroundColor }; });
    ok('what he carries rides beside and below the pointer (it does not cover the day he aims at), it carries the reference, and the day lights up', g.ref === '-7103' && !g.coversName && g.belowRight && g.lit === 'rgb(230, 240, 252)', g); }
  await page.keyboard.up('Shift');
  await page.mouse.up(); await page.waitForTimeout(110); const G1 = await frameOf(k13);
  ok('three lines land in one new load with one move, in the order they stand on the left, and nothing stays picked', (await tot(G1)) === 32 && (await moves()) === 1 && (await sel()) === 0 && (await pill()) === '');
  const g26 = await ship('7101', 'Argos Pack'), g15 = await ship('7104', 'Argos Pack');
  await drag(L(g26), SLOT(W)); const G2 = await frameOf(g26);
  await pickUp(L(g15)); await carryTo(FR(G2), 'end'); await page.waitForTimeout(60);
  { const pv = await ev((f) => { const t = document.querySelector('.frame[data-frame="' + f + '"] .tot'); return [t.textContent, getComputedStyle(t).color, document.querySelector('.frame[data-frame="' + f + '"]').dataset.fit || ''].join('|'); }, G2);
    ok('while he carries 15 over the BODY of a load of 26, the load already shows what it will be: «41+8», in amber (everything goes in)', pv === '41+8|' + AMBER + '|', pv);
    ok('over the body too, what he carries is not on top of the load', (await ev((f) => { const a = document.querySelector('.fly').getBoundingClientRect(), b = document.querySelector('.frame[data-frame="' + f + '"]').getBoundingClientRect(); return a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top; }, G2))); }
  await carryTo(FR(G2), 'head'); await page.waitForTimeout(60);
  ok('moved up to the HEAD of the same load, it shows the other outcome before he lets go: «33»', (await ev((f) => document.querySelector('.frame[data-frame="' + f + '"] .tot').textContent, G2)) === '33');
  { const g = await ev((f) => { const fr = document.querySelector('.frame[data-frame="' + f + '"]'), h = fr.querySelector('.fitp'), fl = document.querySelector('.fly').getBoundingClientRect(), R = fr.getBoundingClientRect(), hr = h ? h.getBoundingClientRect() : null, hit = (a, b) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top), loc = fr.querySelector('.loc');
      return { text: h ? h.textContent : '', inPage: document.querySelector('.panel').innerText.includes('χωρούν 7'), wide: hr ? Math.round(hr.width) : 0, inside: !!hr && hr.left >= R.left && hr.right <= R.right, top: hr ? document.elementFromPoint(hr.left + hr.width / 2, hr.top + hr.height / 2) === h : false, flyOnLoad: hit(fl, R), locShown: getComputedStyle(loc).opacity !== '0' && getComputedStyle(loc).display !== 'none' }; }, G2);
    ok('carried over the head of a load that cannot take it all, the head SAYS how many fit («χωρούν 7»): real text on the screen, inside the load, nothing on top of it', g.text === 'χωρούν 7' && g.inPage && g.wide > 40 && g.inside && g.top, g);
    ok('what he carries is never on top of the load he is aiming at, and the word «Τοπικό» does not show while something is in his hand', !g.flyOnLoad && !g.locShown, g); }
  await page.screenshot({ path: path.join(SHOTS, 'p-11-fit.png') }); await page.mouse.up(); await page.waitForTimeout(110);      // no shot(): that would move the pointer off the load
  pn = await leftN(g15);
  ok('let go there: only the 7 that fit go in (33), the other 8 stay on the left in ink («8/15»), with one move and no typing', (await tot(G2)) === 33 && pn.n === '8/15' && !pn.done && (await moves()) === 3, pn);
  await pickUp(L(g15)); await carryTo(FR(G2), 'head'); await page.waitForTimeout(60);
  const full = await ev((f) => document.querySelector('.frame[data-frame="' + f + '"]').dataset.fit, G2); await page.mouse.up(); await page.waitForTimeout(110);
  ok('a load that is full says «γεμάτο» on its head; let go there, nothing goes in and the board says so', full === 'γεμάτο' && (await tot(G2)) === 33 && (await rest(g15)) === 8 && /γεμάτο/.test(await msg()) && (await moves()) === 3, [full, await msg()]);
  await page.click('[data-msgx]'); await page.keyboard.press('Control+z'); await page.waitForTimeout(80); await drag(L(g15), FR(G2)); await typeN(G2, g15, 5);      // his own choice was 5, not all that fit
  const order2 = (f) => ev((f) => LB.S.frames.find((x) => x.id === f).items.map((it) => LB.S.orders.flatMap((o) => o.ships).find((s) => s.id === it.ship).place + ' ' + it.n).join(' | '), f);
  ok('the lines of a load are in the order he put them', (await order2(G1)) === 'Nafplio Coop 6 | Nafplio Coop 13 | Korinthos Fresh 13', await order2(G1));
  const mvS = await moves(); await drag(IN(G1, k13), IN(G1, n6), 'top'); await page.waitForTimeout(60);
  ok('a line dragged above another inside its own load changes the order of the stops; the text for the driver follows', (await order2(G1)) === 'Korinthos Fresh 13 | Nafplio Coop 6 | Nafplio Coop 13' && (await moves()) === mvS + 1 && /^ΤΕΤΑΡΤΗ 25\/11\nKORINTHOS FRESH/.test(await ev((f) => LB.sheet(f), G1)), await order2(G1));
  await page.keyboard.press('Control+z'); await page.waitForTimeout(80);
  ok('Ctrl Z puts the stops back in their order', (await order2(G1)) === 'Nafplio Coop 6 | Nafplio Coop 13 | Korinthos Fresh 13');
  const sk1 = await ship('7102', 'Skydra Agro'); await drag(L(sk1), IN(G1, n13), 'top'); await page.waitForTimeout(60);
  ok('a line from the left let go between two lines of a load lands there, not at the end', (await order2(G1)) === 'Nafplio Coop 6 | Skydra Agro 3 | Nafplio Coop 13 | Korinthos Fresh 13', await order2(G1));
  await page.keyboard.press('Control+z'); await page.waitForTimeout(80);
  // the rest of the Wednesday with several lines at once
  { const o2 = await ev(() => LB.S.orders.find((o) => o.ref === '7105').id), first = await ship('7105', 'Argos Pack'), lastS = await ship('7105', 'Korinthos Fresh');
    await click(L(first)); await click(L(lastS), 'Shift');
    ok('Shift and a click pick every line between: the three lines of -7105, 31 pallets', (await sel()) === 3 && (await pill()) === '31 παλέτες · 3 γραμμές', await pill());
    await page.keyboard.press('Escape'); await page.waitForTimeout(50);
    ok('Escape lets everything go', (await sel()) === 0 && (await pill()) === '');
    await click('#left .oh[data-order="' + o2 + '"]');
    ok('a click on the head of a load picks all of it that waits', (await sel()) === 3 && (await pill()) === '31 παλέτες · 3 γραμμές');
    await page.mouse.click(900, 760); await page.waitForTimeout(50);
    ok('a click on an empty part of the board lets everything go', (await sel()) === 0); }
  await scen('W'); clicks = 0;      // and now the whole Wednesday, counted, the fastest way the board allows: pick, then Shift + drag the last line of each load
  { const id = async (r, p) => L(await ship(r, p));
    await click(await id('7101', 'Nafplio Coop')); await click(await id('7102', 'Nafplio Coop')); clicks += 2; await sdrag(await id('7103', 'Korinthos Fresh'), SLOT(W));      // 32
    await click(await id('7101', 'Argos Pack')); clicks++; await sdrag(await id('7104', 'Argos Pack'), SLOT(W)); const f2 = await frameOf(await ship('7104', 'Argos Pack')); await typeN(f2, await ship('7104', 'Argos Pack'), 5);      // 31
    await click(await id('7102', 'Argos Pack')); clicks++; await sdrag(await id('7103', 'Argos Pack'), SLOT(W));      // 32
    await click(await id('7104', 'Sparti Coop')); clicks++; await sdrag(await id('7104', 'Tripoli Agro'), SLOT(W)); const f4 = await frameOf(await ship('7104', 'Sparti Coop')); await typeN(f4, await ship('7104', 'Tripoli Agro'), 12);      // 14
    await drag(await id('7104', 'Argos Pack'), SLOT(W)); await drag(await id('7104', 'Tripoli Agro'), SLOT(W));      // 10 and 1
    await click(await id('7102', 'Skydra Agro')); clicks++; await sdrag(await id('7103', 'Skydra Agro'), SLOT(TH)); }      // 6 held under Thursday
  t = (await totals()).sort().join(' ');
  const mW2 = await moves(); console.log('   MOVES for the Wednesday with several lines at once: ' + mW2 + ' (and ' + clicks + ' clicks to pick)');
  ok('the same Wednesday with several lines at once: the same loads in 9 moves and 6 clicks', clicks === 6 && t === ['25:32', '25:31', '25:32', '25:14', '25:10', '25:1', '26:6'].sort().join(' ') && mW2 === 9 && (await lost()) === 0, [t, mW2]);
  await shot('p-12-wednesday-9-moves');
  // the keyboard
  await scen('A');
  await page.keyboard.press('ArrowDown'); await page.keyboard.press('Space'); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Space'); await page.waitForTimeout(60);
  ok('the keyboard: ↓ walks the lines that wait, Space picks: 22 pallets in 2 lines', (await pill()) === '22 παλέτες · 2 γραμμές' && (await ev(() => document.querySelectorAll('#left .row.cur').length)) === 1, await pill());
  await page.keyboard.press('Enter'); await page.waitForTimeout(60);
  ok('Enter lifts them and points at the place for a new load on their own day; the head shows the keys', (await ev(() => { const t = document.querySelector('#right .tg'); return !!t && t.dataset.day === '2026-10-15' && document.querySelectorAll('.selp kbd').length === 2; })));
  await shot('p-13-keyboard'); await page.keyboard.press('Enter'); await page.waitForTimeout(120);
  ok('Enter again puts them there: one load of 22, one move, and the cursor is on the next line that waits', (await totals()).join() === '15:22' && (await moves()) === 1 && (await ev(() => (document.querySelector('#left .row.cur .nm') || {}).textContent)) === 'Naousa Coop');
  await page.keyboard.press('Enter'); await page.keyboard.press('ArrowLeft'); await page.waitForTimeout(60);
  const kbTarget = await ev(() => { const t = document.querySelector('#right .frame.tg'); return t ? t.dataset.frame : null; }); await page.keyboard.press('Escape'); await page.waitForTimeout(60);
  ok('← → walk the loads; Escape lets go without moving anything', !!kbTarget && (await moves()) === 1 && (await ev(() => document.querySelectorAll('.tg').length)) === 0 && (await pill()) === '');
  await page.keyboard.press('Escape');

  // ---------- nothing is changed without a word (what the fifth critic found)
  await scen('W'); const q26 = await ship('7101', 'Argos Pack'); await drag(L(q26), SLOT(W)); const FQ0 = await frameOf(q26);
  for (const bad of ['2,5', '1e1', '0', 'abc', '120']) { await page.click(IN(FQ0, q26) + ' .n'); await page.waitForSelector('.nin'); await page.keyboard.type(bad); await page.keyboard.press('Enter'); await page.waitForTimeout(60);
    ok('«' + bad + '» is not a number of pallets: it is not turned into one, the field stays open in red', (await ev(() => document.querySelectorAll('.nin.bad').length)) === 1 && (await tot(FQ0)) === 26); await page.keyboard.press('Escape'); await page.waitForTimeout(40); }
  await page.click(IN(FQ0, q26) + ' .n'); await page.waitForSelector('.nin'); await page.keyboard.type('2,5'); await page.mouse.click(900, 700); await page.waitForTimeout(80);
  ok('clicking away from «2,5»: it is not written, and the board says so', (await tot(FQ0)) === 26 && /θέλει ακέραιες παλέτες/.test(await msg()), await msg());
  await page.click('[data-msgx]');
  await page.click(IN(FQ0, q26) + ' .n'); await page.waitForSelector('.nin'); await page.keyboard.type('9'); const qn6 = await ship('7101', 'Nafplio Coop'); await drag(L(qn6), SLOT(TH));
  ok('a drag started while a number is open: no error; the 9 is written first, then the line goes where it was dropped', !errs.length && (await tot(FQ0)) === 9 && (await dayOf(await frameOf(qn6))) === TH && (await ev(() => document.querySelectorAll('.nin').length)) === 0, errs.slice(0, 1));
  // a write fails while he is already carrying something else: it stays in his hand, and only the move that failed goes back
  await scen('W'); const c1 = await ship('7101', 'Argos Pack'), c2 = await ship('7103', 'Argos Pack');
  await page.click('[data-h="fail"]'); await drag(L(c1), SLOT(W)); await pickUp(L(c2)); await carryTo(SLOT(TH)); await page.waitForTimeout(420);
  ok('the base said no to the first move while he carries a second line: the second is still in his hand', (await ev(() => document.querySelectorAll('.fly').length)) === 1 && (await rest(c1)) === 26 && /Δεν γράφτηκε: Argos Pack -7101\./.test(await msg()), await msg());
  await page.mouse.up(); await page.waitForTimeout(120);
  ok('and it lands where he lets go: the move that did not fail is not lost', (await rest(c2)) === 0 && (await dayOf(await frameOf(c2))) === TH && (await moves()) === 1 && (await lost()) === 0);
  await scen('W'); await page.click('[data-h="slow"]'); await page.click('[data-h="fail"]'); await drag(L(c1), SLOT(W)); await drag(L(c2), SLOT(TH)); await page.waitForTimeout(700);
  ok('a write that takes long is said in the head («Γράφεται…»)', (await ev(() => document.querySelector('#wr').textContent)) === 'Γράφεται…');
  await shot('p-14-being-written'); await page.waitForTimeout(2600);
  ok('two quick moves on different shipments, the first fails: only the first goes back and is named; the second stays', (await rest(c1)) === 26 && (await rest(c2)) === 0 && /Δεν γράφτηκε: Argos Pack -7101\. Γύρισε/.test(await msg()) && (await moves()) === 1 && (await ev(() => document.querySelector('#wr').textContent)) === '', await msg());
  await scen('W'); await page.click('[data-h="fail"]'); await drag(L(c1), SLOT(W)); const FD = await frameOf(c1); await drag(L(await ship('7101', 'Nafplio Coop')), FR(FD)); await page.waitForTimeout(2900);
  ok('two quick moves into the same load, the first fails: the second was built on it, so both go back, and both are named', (await ev(() => LB.S.frames.length)) === 0 && /Δεν γράφτηκαν 2 κινήσεις: Argos Pack -7101 · Nafplio Coop -7101\. Γύρισαν/.test(await msg()) && (await moves()) === 0, await msg());
  await page.click('[data-h="slow"]');
  // a write fails while he is typing: what he typed stays open, and nothing is written for him
  await scen('W'); await drag(L(c1), SLOT(W)); const FF = await frameOf(c1); const nfp = await ship('7101', 'Nafplio Coop');
  await page.click('[data-h="fail"]'); await drag(L(nfp), FR(FF)); await page.click(IN(FF, c1) + ' .n'); await page.keyboard.type('9'); await page.waitForTimeout(500);
  ok('a write fails while he is typing another number: it says what went back, and the 9 he had not confirmed is still open in its field, not written', /Δεν γράφτηκε: Nafplio Coop -7101/.test(await msg()) && (await rest(nfp)) === 6 && (await tot(FF)) === 26 && (await ev(() => (document.querySelector('.nin') || {}).value)) === '9', [await msg(), await tot(FF)]);
  await page.keyboard.press('Enter'); await page.waitForTimeout(120);
  ok('Enter then writes it', (await tot(FF)) === 9);
  // an order shrinks under a load he built
  await scen('W'); await drag(L(c1), SLOT(W)); const FSH = await frameOf(c1); await page.waitForTimeout(160); await page.click('[data-h="less"]'); await page.waitForTimeout(100);
  pn = await leftN(c1); const inF = await ev(([f, id]) => { const b = document.querySelector('.frame[data-frame="' + f + '"] .row[data-ship="' + id + '"] .n b'); return [b.textContent, getComputedStyle(b).color]; }, [FSH, c1]);
  ok('an order shrank from outside (26 → 23) under a load that holds 26: nothing is corrected by the board; the left says «−3/23» in amber, the line in the load is amber and still 26, and both carry the «!»', pn.n === '−3/23' && pn.over && pn.col === AMBER && pn.tip === 'Η παραγγελία άλλαξε: έλεγε 26, τώρα λέει 23. Τα φορτία έχουν 3 παραπάνω. Κλικ: το είδα.' && inF[0] === '26' && inF[1] === AMBER && (await ev((f) => (document.querySelector('.frame[data-frame="' + f + '"] .nt') || { dataset: {} }).dataset.tip, FSH)) === 'Η παραγγελία λέει τώρα 23: τα φορτία έχουν 3 παραπάνω.' && (await tot(FSH)) === 26 && (await lost()) === 0, [pn, inF]);
  await shot('p-15-order-shrank');
  await typeN(FSH, c1, 23); pn = await leftN(c1);
  ok('he types 23 on the load: the line is faint again and says 23, and the «!» is gone from both sides', pn.done && pn.n === '23' && pn.tip === '' && (await ev(() => document.querySelectorAll('.panel .nt').length)) === 0 && (await tot(FSH)) === 23, pn);
  await page.keyboard.press('Control+z'); await page.waitForTimeout(80);
  ok('Ctrl Z brings back his 26; the order still says 23 (what came from outside is never undone)', (await tot(FSH)) === 26 && (await ev((id) => LB.S.orders.flatMap((o) => o.ships).find((s) => s.id === id).n, c1)) === 23);

  // ---------- what the sixth critic found
  await scen('W'); await page.click('[data-h="fail"]'); await drag(L(c1), SLOT(W)); await page.waitForTimeout(320); const al0 = await msg(); await drag(L(c2), SLOT(TH));
  ok('the notice of a failed write is not wiped by his next move: it stays until he closes it', /Δεν γράφτηκε: Argos Pack -7101/.test(al0) && /Δεν γράφτηκε: Argos Pack -7101/.test(await msg()) && (await moves()) === 1, await msg());
  await page.click('[data-msgx]'); await page.waitForTimeout(60); ok('closed by him, it is gone', !/Δεν γράφτηκε/.test(await msg()));
  await scen('W'); await drag(L(c1), SLOT(W)); const FX = await frameOf(c1); await page.waitForTimeout(190);
  await pickUp(IN(FX, c1)); await carryTo(SLOT(TH)); const gave = await ev((f) => LB.extTruck(f), FX); await page.mouse.up(); await page.waitForTimeout(140);
  const d2 = await ev(([f, id]) => { const x = LB.S.frames.find((x) => x.id === f), y = LB.S.frames.find((y) => y.items.some((it) => it.ship === id)); return { truckDay: x && x.day, truck: !!(x && x.truck), items: x ? x.items.length : -1, lineDay: y && y.day, lineTruck: !!(y && y.truck) }; }, [FX, c1]);
  ok('the Weekly gives a truck to a load while he is carrying its only line to another day: the truck stays on the day it was given for, and his line starts a new load on the other day', gave === FX && d2.truck && d2.truckDay === W && d2.items === 0 && d2.lineDay === TH && !d2.lineTruck, d2);
  await scen('W'); await drag(L(c1), SLOT(W)); await page.keyboard.press('Control+z'); await page.waitForTimeout(80); await ev((id) => LB.extChange(-3, id), c1); await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(110);
  ok('a step forward that brings back his 26 after the order shrank to 23 is not refused, and it is said', (await rest(c1)) === -3 && /Στο μεταξύ η παραγγελία μίκρυνε.*Argos Pack -7101 \(3 παραπάνω\)/.test(await msg()), await msg());
  await scen('W'); await drag(L(c1), SLOT(W)); const FC = await frameOf(c1); await page.click(IN(FC, c1) + ' .n'); await page.waitForSelector('.nin'); await page.keyboard.type('20'); await page.click('[data-kind="K"]'); await page.waitForTimeout(140);
  ok('a click on the other tab while a number is open: the number is written AND the tab changes (the click is not lost)', (await ev((f) => LB.total(LB.S.frames.find((x) => x.id === f)), FC)) === 20 && (await ev(() => LB.S.kind)) === 'K');
  await page.click('[data-kind="A"]'); await page.waitForTimeout(80);
  await page.click(IN(FC, c1) + ' .n'); await page.waitForSelector('.nin'); await page.keyboard.type('18'); await page.click('[data-undo]'); await page.waitForTimeout(140);
  ok('a click on «αναίρεση» while a number is open: the number is written and then taken back, in that order', (await tot(FC)) === 20 && (await ev(() => document.querySelectorAll('.nin').length)) === 0, await tot(FC));
  await page.hover(FR(FC)); await page.click(FR(FC) + ' .add'); await page.waitForSelector('.addin'); await page.keyboard.type('Kiato Pack'); await page.keyboard.press('Enter'); await page.keyboard.type('7'); await page.keyboard.press('Enter'); await page.waitForTimeout(120);
  await page.hover(FR(FC) + ' .row.free'); await page.click(FR(FC) + ' .row.free .x'); await page.waitForTimeout(110);
  ok('the × of a line with no order deletes it (a typing mistake is not there for ever)', (await ev(() => document.querySelectorAll('.row.free').length)) === 0 && (await tot(FC)) === 20);
  await page.keyboard.press('Control+z'); await page.waitForTimeout(80); ok('and Ctrl Z brings it back', (await ev(() => document.querySelectorAll('.row.free').length)) === 1 && (await tot(FC)) === 27);
  await page.hover(FR(FC)); await page.click(FR(FC) + ' .cp'); await page.waitForTimeout(60); await page.keyboard.press('ArrowDown'); await page.waitForTimeout(60);
  ok('after the copy button the arrows are his again', (await ev(() => document.querySelectorAll('#left .row.cur').length)) === 1);
  await page.keyboard.press('Escape'); await page.waitForTimeout(40);
  await ev((id) => LB.extChange(-10, id), c1); await page.waitForTimeout(80); const mv9 = await moves(); await drag(L(c1), SLOT(TH));
  ok('an amber line on the left has nothing waiting: it is not picked up, and nothing is said about a move that never started', (await moves()) === mv9 && (await ev(() => document.querySelectorAll('.fly').length)) === 0 && !/δεν έγινε/.test(await msg()), await msg());
  await page.click('[data-close]'); await page.waitForTimeout(100); await page.keyboard.press('Control+z'); await page.waitForTimeout(80);
  ok('with the sheet closed, Ctrl Z does not undo moves of the board behind his back', (await moves()) === mv9); await page.click('[data-open]'); await page.waitForTimeout(100);
  await scen('W'); const g6 = await ship('7101', 'Nafplio Coop'); await page.hover(L(g6)); await page.click(L(g6) + ' .x'); await page.waitForTimeout(100); await ev((id) => LB.extChange(-3, id), g6); await page.waitForTimeout(80);
  pn = await leftN(g6);
  ok('«δεν υπάρχουν» on all 6, then the order shrinks to 3: no amber and no blame on any load; the line is faint and says 0 of the 3', pn.done && !pn.over && pn.n === '0' && pn.struck === '3' && (await lost()) === 0, pn);
  await scen('W'); await drag(L(c1), SLOT(W)); const H1 = await frameOf(c1); const h15 = await ship('7104', 'Argos Pack'); await drag(L(h15), SLOT(W)); const H2 = await frameOf(h15);
  await drag(IN(H2, h15), FR(H1), 'head');
  ok('a line from ANOTHER load let go on the head of a load: only the 7 that fit move (33), the other 8 stay in the load they were in', (await tot(H1)) === 33 && (await tot(H2)) === 8 && (await lost()) === 0, [await tot(H1), await tot(H2)]);
  await drag(IN(H2, h15), FR(H1), 'head');
  ok('and on a load that is full nothing moves and the board says «γεμάτο»', (await tot(H1)) === 33 && (await tot(H2)) === 8 && /γεμάτο/.test(await msg()), await msg());
  await scen('W');
  ok('a past day that still has something waiting keeps its place on the right (Σάββατο 21/11), stepped back in grey', (await ev(() => { const d = document.querySelector('#right .rday'); return d.dataset.day === '2026-11-21' && d.classList.contains('past') && !!d.querySelector('[data-slot]'); })));
  await drag(L(await ship('7098', 'Kiato Pack')), SLOT('2026-11-21'));
  ok('so a load written after the fact is one drop, and the board says that the day has passed', (await dayOf(await frameOf(await ship('7098', 'Kiato Pack')))) === '2026-11-21' && /Σάββατο 21\/11 έχει περάσει/.test(await msg()), await msg());

  // ---------- «να πάει σε τοπικό» (owner 30/11)
  await scen('W'); { const s2 = await ship('7102', 'Skydra Agro'), s3 = await ship('7103', 'Skydra Agro'); await click(L(s2)); await sdrag(L(s3), SLOT(TH)); const FL = await frameOf(s2), mv = await moves();
    ok('a load is not local until he says so; the word to say it shows when the pointer is on the load', (await ev((f) => { const b = document.querySelector('.frame[data-frame="' + f + '"] .loc'); return !!b && !b.classList.contains('on') && b.textContent === 'Τοπικό'; }, FL)));
    await page.hover(FR(FL)); await page.click(FR(FL) + ' .loc'); await page.waitForTimeout(110);
    ok('one click and the load goes to the local driver: it says «Τοπικό» in ink and stays said, with one move', (await ev((f) => { const b = document.querySelector('.frame[data-frame="' + f + '"] .loc'); return b.classList.contains('on') && getComputedStyle(b).opacity === '1' && LB.S.frames.find((x) => x.id === f).local === true; }, FL)) && (await moves()) === mv + 1);
    ok('the text for the driver and the ramp says it too', /\t6\tΤΟΠΙΚΟ$/.test(await ev((f) => LB.sheet(f), FL)), await ev((f) => LB.sheet(f), FL));
    await shot('p-17-local');
    await page.waitForTimeout(160); await ev((f) => LB.extTruck(f), FL); await page.waitForTimeout(80);
    ok('a local load that then gets a truck from the Weekly keeps both: «Τοπικό» stays, the plate is added, and the text for the driver has both', (await ev((f) => { const fr = document.querySelector('.frame[data-frame="' + f + '"]'), x = LB.S.frames.find((y) => y.id === f); return fr.querySelector('.loc').classList.contains('on') && /ΗΜΑ 4102/.test(fr.querySelector('.plate').textContent) && x.local === true && !!x.truck && /\tΤΟΠΙΚΟ\tΗΜΑ 4102$/.test(LB.sheet(f)); }, FL)));
    await page.click('[data-close]'); await page.waitForTimeout(120);
    ok('the Weekly behind shows that load as local', /τοπικό/.test(await ev(() => document.querySelector('#wkrows').textContent)));
    await page.click('[data-open]'); await page.waitForTimeout(120);
    await page.keyboard.press('Control+z'); await page.waitForTimeout(90);
    ok('Ctrl Z takes it back: not local any more, and its lines are where they were', (await ev((f) => LB.S.frames.find((x) => x.id === f).local, FL)) === false && (await tot(FL)) === 6);
    await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(90); await page.click('[data-h="fail"]'); await page.hover(FR(FL)); await page.click(FR(FL) + ' .loc'); await page.waitForTimeout(420);
    ok('a write that fails while he takes it off local: it is local again, and the board says what did not get written', (await ev((f) => LB.S.frames.find((x) => x.id === f).local, FL)) === true && /Δεν γράφτηκε: φορτίο όχι τοπικό/.test(await msg()), await msg()); }

  // ---------- what the seventh critic found
  await scen('W'); await drag(L(c1), SLOT(W)); const FU = await frameOf(c1); await drag(IN(FU, c1), SLOT('2026-11-27')); await page.waitForTimeout(190); await ev((f) => LB.extTruck(f), FU); await page.waitForTimeout(60); await page.keyboard.press('Control+z'); await page.waitForTimeout(110);
  ok('a step back that takes a load with a truck to another day is his own earlier work: it is not refused, and it is said with the plate', (await dayOf(FU)) === W && /Το φορτίο του ΗΜΑ 4102 πήγε Τετάρτη 25\/11/.test(await msg()), await msg());
  await scen('W'); await page.click('[data-kind="K"]'); await drag(L(await ship('4480', 'Patra Market')), SLOT(W)); await page.click('[data-kind="A"]'); await page.waitForTimeout(60);
  { const nf6 = await ship('7101', 'Nafplio Coop'); await pickUp(L(nf6)); await carryTo(SLOT(TH)); await page.keyboard.press('Control+z'); await page.waitForTimeout(80);
    const mid = await ev(() => ({ kind: LB.S.kind, moves: LB.ui.moves, fly: document.querySelectorAll('.fly').length })); await page.mouse.up(); await page.waitForTimeout(130);
    ok('Ctrl Z while something is in his hand does nothing: the tab does not change under the drop, and the drop lands on the tab he sees', mid.kind === 'A' && mid.moves === 1 && mid.fly === 1 && (await ev(() => LB.S.kind)) === 'A' && (await dayOf(await frameOf(nf6))) === TH && (await moves()) === 2, mid); }
  await scen('W'); await drag(L(c1), SLOT(W)); { const FG = await frameOf(c1), n6b = await ship('7101', 'Nafplio Coop'); await pickUp(L(n6b)); await carryTo(FR(FG), 'head'); await ev((id) => LB.extChange(2, id), n6b); await page.mouse.up(); await page.waitForTimeout(140);
    ok('an order grows (6 → 8) while he carries it to the head of a load with room for 7: the head is judged at the drop, 7 go in and 1 stays', (await tot(FG)) === 33 && (await rest(n6b)) === 1 && (await lost()) === 0, [await tot(FG), await rest(n6b)]); }
  await scen('W'); await drag(L(c1), SLOT(W)); { const FE = await frameOf(c1); await typeN(FE, c1, 20); await ev((id) => LB.extChange(-6, id), c1); await page.waitForTimeout(80); pn = await leftN(c1);
    ok('an order shrinks from outside to exactly what is in loads (26 → 20, 20 placed): the line is faint and it STILL carries the «!», until he has seen it', pn.done && pn.n === '20' && /έλεγε 26, τώρα λέει 20/.test(pn.tip), pn);
    await page.click(L(c1) + ' .nt'); await page.waitForTimeout(80); pn = await leftN(c1);
    ok('a click on the «!» says «το είδα»: it goes, and nothing else changes', pn.tip === '' && (await tot(FE)) === 20 && (await moves()) === 2 && (await sel()) === 0, pn); }
  await scen('W'); await page.click('[data-h="slow"]'); await page.click('[data-h="fail"]'); await drag(L(c1), SLOT(W)); await page.keyboard.press('Control+z'); await page.waitForTimeout(60); await drag(L(c1), SLOT(TH)); await page.waitForTimeout(3000);
  ok('a write fails after he had already taken that move back and placed the line elsewhere: nothing on the board goes back, and no notice names a line that is fine', (await dayOf(await frameOf(c1))) === TH && !/Δεν γράφτηκε/.test(await msg()) && (await moves()) === 1, await msg());
  await scen('W'); { const kk = await ship('7103', 'Korinthos Fresh'); await page.click('[data-h="fail"]'); await drag(L(c1), SLOT(W)); await page.hover(L(kk)); await page.click(L(kk) + ' .x'); await page.waitForTimeout(80); await page.keyboard.press('Control+z'); await page.waitForTimeout(2900); await page.keyboard.press('Control+Shift+z'); await page.waitForTimeout(110);
    ok('a write that fails does not throw away a step forward that has nothing to do with it', (await rest(kk)) === 0 && /Δεν γράφτηκε: Argos Pack -7101\./.test(await msg()), [await rest(kk), await msg()]); }
  await page.click('[data-h="slow"]');
  await scen('A'); await click(L(await ship('5102', 'Naousa Coop'))); await page.keyboard.press('ArrowDown'); await page.keyboard.press('Enter'); await page.waitForTimeout(60);
  ok('the keyboard follows the rule of the mouse: Enter on a line that is not picked lifts that line alone', (await pill()) === '12 παλέτες · 1 γραμμή', await pill());
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); await page.waitForTimeout(60);
  await scen('W'); await drag(L(c1), SLOT(W)); { const FH = await frameOf(c1), hn6 = await ship('7101', 'Nafplio Coop'), hs3 = await ship('7102', 'Skydra Agro'), hn13 = await ship('7102', 'Nafplio Coop'); await click(L(hn6)); await click(L(hs3)); await click(L(hn13)); await drag(L(hn13), FR(FH), 'head');
    ok('several picked lines on the head of a load with room for 7: whole lines only (the 6 goes in), no crumb of the next one, and what did not fit is still picked', (await tot(FH)) === 32 && (await rest(hs3)) === 3 && (await rest(hn13)) === 13 && (await sel()) === 2, [await tot(FH), await rest(hs3), await sel()]);
    await page.click('[data-kind="K"]'); await page.click('[data-kind="A"]'); await page.waitForTimeout(60);
    ok('what is picked is still picked after a look at the other tab', (await sel()) === 2); await page.keyboard.press('Escape'); await page.waitForTimeout(40);
    for (let i = 0; i < 9; i++) await page.click('[data-h="tomorrow"]'); await page.waitForTimeout(80); await page.click('[data-past]'); await page.waitForTimeout(80);
    ok('the calendar of a load is never cut by week: nine days later it still offers today, the week after, and its own day', (await ev((f) => { const o = [...document.querySelector('.date[data-date="' + f + '"]').options].map((x) => x.value); return o.includes(LB.ui.today) && o.includes('2026-12-10') && o.includes('2026-11-25'); }, FH))); }
  await scen('W'); for (const r of ['7101', '7102', '7103', '7104']) { await page.click('[data-h="fail"]'); await drag(L(await ship(r, 'Argos Pack')), SLOT(W)); await page.waitForTimeout(270); }
  ok('four writes failed: two notices stand on the board and the older ones wait behind one line («Και 2 ακόμη…»); none is thrown away', (await ev(() => document.querySelectorAll('.msg').length)) === 3 && /Και 2 ακόμη/.test(await msg()), await msg());
  ok('the notices stand in a strip under the head of the board: none of them lies on top of a load or a line', (await ev(() => { const top = document.querySelector('.pbw').getBoundingClientRect().top; return [...document.querySelectorAll('.msg')].every((m) => m.getBoundingClientRect().bottom <= top + 1); })));
  await page.click('[data-allalerts]'); await page.waitForTimeout(60); ok('«Όλες» shows them all', (await ev(() => document.querySelectorAll('.msg').length)) === 4);

  // ---------- the list of the locals (owner 30/11: it stays on the board and is in the list; it leaves the list only when its day has passed)
  await scen('W'); { const s2 = await ship('7102', 'Skydra Agro'), s3 = await ship('7103', 'Skydra Agro'); await click(L(s2)); await sdrag(L(s3), SLOT(TH)); const FL2 = await frameOf(s2), chip = () => ev(() => (document.querySelector('[data-locals]') || {}).textContent || '');
    ok('while no load is local, the head of the board says nothing about locals', (await chip()) === '');
    await page.hover(FR(FL2)); await page.click(FR(FL2) + ' .loc'); await page.waitForTimeout(120);
    ok('a load that goes to local stays on the board and is counted in the list of the locals: «Τοπικά 1»', (await chip()) === 'Τοπικά 1' && (await tot(FL2)) === 6);
    await page.click('[data-locals]'); await page.waitForTimeout(80);
    ok('the list says the day, the side, the places and the pallets of each local load', (await ev(() => [...document.querySelectorAll('.lrow')].map((r) => [...r.children].map((c) => c.textContent).join('|')).join(' / '))) === 'Πεμ 26/11|Άνοδος|Skydra Agro|6');
    await page.screenshot({ path: path.join(SHOTS, 'p-18-locals-list.png') });
    await page.click('[data-kind="K"]'); await page.waitForTimeout(80);
    ok('a press anywhere else closes the list, and that press still does what it was for (the tab changed)', (await ev(() => !document.querySelector('.lpop'))) && (await ev(() => LB.S.kind)) === 'K' && (await chip()) === 'Τοπικά 1');
    await page.click('[data-locals]'); await page.waitForTimeout(60); await page.click('.lrow'); await page.waitForTimeout(110);
    ok('a click on a line of the list takes him to that load, on its own tab', (await ev(() => LB.S.kind)) === 'A' && (await ev((f) => document.querySelector('.frame[data-frame="' + f + '"]').classList.contains('flash'), FL2)) && (await ev(() => !document.querySelector('.lpop'))));
    await page.click('[data-h="tomorrow"]'); await page.waitForTimeout(60);
    ok('on its own day (Thursday) it is still in the list: it is done only when its day has passed', (await chip()) === 'Τοπικά 1');
    await page.click('[data-h="tomorrow"]'); await page.waitForTimeout(60);
    ok('the day after, it is done: it leaves the list and the board, like every load', (await chip()) === '' && (await ev((f) => !document.querySelector('.frame[data-frame="' + f + '"]'), FL2)));
    await page.click('[data-past]'); await page.waitForTimeout(80);
    ok('through «Περασμένα» it is there again, still «Τοπικό»', (await ev((f) => { const fr = document.querySelector('.frame[data-frame="' + f + '"]'); return !!fr && fr.querySelector('.loc').classList.contains('on'); }, FL2))); }

  // ---------- what stays on the board (owner 30/11: a load stays until its day has passed; weekend moves are corrected on Monday; no pile of loads for no reason)
  await scen('W'); { const SAT = '2026-11-28', SUN = '2026-11-29', door = () => ev(() => (document.querySelector('[data-past]') || {}).textContent || ''), onRight = () => ev(() => document.querySelectorAll('.frame[data-frame]').length), ordersLeft = () => ev(() => [...document.querySelectorAll('#left .oh .ref')].map((r) => r.textContent.slice(-4)).join());
    const w1 = await ship('7101', 'Argos Pack'), w2 = await ship('7101', 'Nafplio Coop'), sa = await ship('7107', 'Aigio Fresh'), su = await ship('7108', 'Pyrgos Coop');
    await click(L(w1)); await sdrag(L(w2), SLOT(W)); const FW = await frameOf(w1);                       // all of -7101, for today (Wednesday)
    await drag(L(sa), SLOT(SAT)); const FSA = await frameOf(sa); await drag(L(su), SLOT(SUN)); const FSU = await frameOf(su);      // two loads for the weekend
    ok('today nothing has left: three loads on the board and no «Περασμένα»', (await onRight()) === 1 + 1 + 1 && (await door()) === '');
    await page.click('[data-h="tomorrow"]'); await page.waitForTimeout(80);
    ok('the next day, the load of yesterday has left by itself and so has its order (all of it was placed): one word in the head says where they are, «Περασμένα 1»', (await ev((f) => !document.querySelector('.frame[data-frame="' + f + '"]'), FW)) && !(await ordersLeft()).includes('7101') && (await door()) === 'Περασμένα 1', [await ordersLeft(), await door()]);
    ok('what still waits has NOT left: the other orders of Wednesday are there, in ink, in the stock', (await ordersLeft()).includes('7102') && (await red()).refs.includes('7102') && (await ev(() => [...document.querySelectorAll('.panel *')].filter((e) => getComputedStyle(e).color === 'rgb(201, 42, 49)').length)) === 0);
    for (let i = 0; i < 4; i++) await page.click('[data-h="tomorrow"]'); await page.waitForTimeout(80);      // Monday 30/11: the office was away on Saturday and Sunday
    ok('Monday, after a weekend away: the loads of Saturday and Sunday are not piled on the board («Περασμένα 3»)', (await ev(([a, b]) => !document.querySelector('.frame[data-frame="' + a + '"]') && !document.querySelector('.frame[data-frame="' + b + '"]'), [FSA, FSU])) && (await door()) === 'Περασμένα 3', await door());
    await page.click('[data-past]'); await page.waitForTimeout(80);
    ok('one click on «Περασμένα» brings them back under their own days, stepped back in grey', (await ev(([a, b]) => { const x = document.querySelector('.frame[data-frame="' + a + '"]'), y = document.querySelector('.frame[data-frame="' + b + '"]'); return !!x && !!y && document.querySelectorAll('.rday.past').length >= 3; }, [FSA, FSU])));
    await typeN(FSA, sa, 15); await page.screenshot({ path: path.join(SHOTS, 'p-19-past-door.png') });
    ok('he corrects there what really happened on Saturday (15 went, not 17): allowed, and the 2 that did not go wait again', (await tot(FSA)) === 15 && (await rest(sa)) === 2 && (await lost()) === 0);
    await page.click('[data-past]'); await page.waitForTimeout(80);
    ok('he closes «Περασμένα»: everything that was carried out is away again, the load he has just corrected too (owner: «αν έχει εκτελεστεί θέλω να φεύγει από πίνακα»)', (await ev(([a, b]) => !document.querySelector('.frame[data-frame="' + a + '"]') && !document.querySelector('.frame[data-frame="' + b + '"]'), [FSA, FSU])) && (await door()) === 'Περασμένα 3', await door());
    await page.hover(L(sa)); await page.click(L(sa) + ' .x'); await page.waitForTimeout(100); await page.click('[data-h="tomorrow"]'); await page.waitForTimeout(80);
    ok('the day after, with the 2 marked «δεν υπάρχουν», that load asks for nothing any more and has left; its order is still there only because two other lines of it still wait', (await ev((f) => !document.querySelector('.frame[data-frame="' + f + '"]'), FSA)) && (await ordersLeft()).includes('7107') && (await rest(await ship('7107', 'Argos Pack'))) === 14, await ordersLeft()); }
  await scen('W'); { const b1 = await ship('7101', 'Argos Pack'); await drag(L(b1), SLOT(W)); const FB = await frameOf(b1); await page.click('[data-h="tomorrow"]'); await page.waitForTimeout(60); await page.click('[data-past]'); await page.waitForTimeout(60);
    await page.click('[data-h="fail"]'); await page.hover(IN(FB, b1)); await page.click(IN(FB, b1) + ' .x'); await page.waitForTimeout(60); await page.click('[data-past]'); await page.waitForTimeout(420);
    ok('a write fails on a correction of a past load, with «Περασμένα» closed again: the load that came back is in front of him, not restored out of sight', (await ev((f) => !!document.querySelector('.frame[data-frame="' + f + '"]'), FB)) && (await tot(FB)) === 26 && /Δεν γράφτηκε: Argos Pack -7101/.test(await msg()), await msg()); }
  await scen('W'); { const a1 = await ship('7101', 'Argos Pack'); await drag(L(a1), SLOT(W)); const FA = await frameOf(a1);
    await page.hover(FR(FA)); await page.click(FR(FA) + ' .add'); await page.waitForSelector('.addin'); await page.keyboard.type('Kiato Pack'); await page.keyboard.press('Enter'); await page.keyboard.type('4'); await page.keyboard.press('Enter'); await page.waitForTimeout(120);
    await page.click('[data-h="tomorrow"]'); await page.click('[data-h="tomorrow"]'); await page.waitForTimeout(80);
    const dq = await ev((f) => { const d = document.querySelector('[data-past]'), n = d && d.querySelector('.nt'); return { there: !!document.querySelector('.frame[data-frame="' + f + '"]'), door: d ? d.textContent : '', tip: n ? n.dataset.tip : '', w: n ? Math.round(n.getBoundingClientRect().width) : 0 }; }, FA);
    ok('a load that was carried out leaves even when it holds a line without an order; what still asks for him is not lost: the word «Περασμένα» carries the «!»', !dq.there && dq.door.startsWith('Περασμένα 1') && /γραμμή χωρίς παραγγελία/.test(dq.tip) && dq.w >= 14, dq);
    await page.click('[data-past]'); await page.waitForTimeout(80);
    ok('one click and it is there again with its own «!»; the word itself no longer carries one', (await ev((f) => { const fr = document.querySelector('.frame[data-frame="' + f + '"]'); return !!fr && !!fr.querySelector('.row.free .nt') && !document.querySelector('[data-past] .nt'); }, FA))); }
  // owner 30/11: «ίσως χρειάζεται να διορθώσουμε φορτία με διαφορετικά shipments»: on Monday a load of the weekend turns out to have carried other shipments than the ones he had written
  await scen('W'); { const SAT = '2026-11-28', SUN = '2026-11-29', ai = await ship('7107', 'Aigio Fresh'), py = await ship('7108', 'Pyrgos Coop'), ar = await ship('7108', 'Argos Pack'), s9 = await ship('7109', 'Sparti Coop');
    await drag(L(ai), SLOT(SAT)); const FS = await frameOf(ai); await drag(L(py), SLOT(SUN)); const FU = await frameOf(py); await drag(L(ar), FR(FU));      // written on Friday: Saturday = Aigio 17; Sunday = Pyrgos 21 + Argos 11
    for (let i = 0; i < 5; i++) await page.click('[data-h="tomorrow"]'); await page.waitForTimeout(80); await page.click('[data-past]'); await page.waitForTimeout(80);      // Monday: he opens «Περασμένα»
    await drag(IN(FU, ar), FR(FS)); await drag(L(s9), FR(FU)); await page.hover(IN(FS, ai)); await page.click(IN(FS, ai) + ' .x'); await page.waitForTimeout(110);
    const fixd = await ev(([a, b]) => { const places = (id) => LB.S.frames.find((f) => f.id === id).items.map((it) => LB.S.orders.flatMap((o) => o.ships).find((s) => s.id === it.ship).place + ' ' + it.n).join(' + '); return [places(a), places(b)]; }, [FS, FU]);
    ok('a past load is corrected to the shipments it really carried: a line moves from the Sunday load to the Saturday one, another line goes into Sunday, one comes out of Saturday; all of it as on a load of today', fixd[0] === 'Argos Pack 11' && fixd[1] === 'Pyrgos Coop 21 + Sparti Coop 2' && (await rest(ai)) === 17 && (await lost()) === 0, fixd);
    await page.click('[data-past]'); await page.waitForTimeout(80);
    ok('with «Περασμένα» closed again, both corrected loads have left the board (they were carried out); the line that came out of one was not carried out, so it waits on the left, in ink', (await ev(([a, b]) => !document.querySelector('.frame[data-frame="' + a + '"]') && !document.querySelector('.frame[data-frame="' + b + '"]'), [FS, FU])) && (await ev((id) => getComputedStyle(document.querySelector('#left .row[data-ship="' + id + '"] .n b')).color, ai)) === 'rgb(0, 0, 16)' && (await rest(ai)) === 17); }

  // ---------- what the fourth critic broke
  const ids = () => ev(() => LB.S.frames.map((f) => f.id));
  await scen('W'); await drag(L(await ship('7101', 'Argos Pack')), SLOT(W)); await page.waitForTimeout(160); await page.click('[data-h="truck"]'); await page.waitForTimeout(100);
  await page.keyboard.press('Control+z'); await page.waitForTimeout(100); await drag(L(await ship('7101', 'Nafplio Coop')), SLOT(TH));
  let fi = await ids(); const FTH = await frameOf(await ship('7101', 'Nafplio Coop'));
  await drag(L(await ship('7102', 'Argos Pack')), FR(FTH));
  ok('a truck, an undo, a new frame: no two frames share an id, and a drop on the Thursday frame lands on the Thursday frame', fi.length === 2 && new Set(fi).size === 2 && (await frameOf(await ship('7102', 'Argos Pack'))) === FTH && (await dayOf(FTH)) === TH && (await lost()) === 0, fi);
  await scen('W'); await drag(L(await ship('7098', 'Kiato Pack')), SLOT(W)); const FKI = await frameOf(await ship('7098', 'Kiato Pack'));
  await page.click('[data-h="change"]'); await page.click('[data-h="arrive"]'); await page.click('[data-h="arrive"]'); await page.waitForTimeout(100);
  await page.click('.outh'); await page.click('.orow[data-send="' + (await ev(() => LB.S.orders.find((o) => o.ref === '7112').id)) + '"]'); await page.waitForTimeout(100);
  const ar = await ship('7112', 'Argos Pack'), nf = await ship('7112', 'Nafplio Coop'); await drag(L(ar), FR(FKI)); await page.click('[data-h="change"]'); await page.waitForTimeout(100);
  for (let i = 0; i < 3; i++) await page.keyboard.press('Control+z'); await page.waitForTimeout(120);
  const hist = await ev(([ar, nf]) => { const all = LB.S.orders.flatMap((o) => o.ships); return { ar: all.find((s) => s.id === ar), nf: all.find((s) => s.id === nf) }; }, [ar, nf]);
  ok('a change from outside stays on ITS shipment through three undos: Argos of the new load is 14 (was 12), its Nafplio is still 9', !!hist.ar && hist.ar.n === 14 && hist.ar.was === 12 && hist.nf.n === 9 && !hist.nf.was && (await lost()) === 0, hist);
  await scen('W'); await page.click('[data-kind="K"]'); await drag(L(await ship('4471', 'Attiki Market')), SLOT(W)); await page.click('[data-kind="A"]'); await page.waitForTimeout(80);
  await page.keyboard.press('Control+z'); await page.waitForTimeout(120);
  ok('undo of a move made on the other tab takes him to that tab: he sees what came back', (await ev(() => LB.S.kind)) === 'K' && (await ev(() => LB.S.frames.length)) === 0 && (await ev(() => document.querySelector('.tabs .on').textContent.includes('Κάθοδος'))));
  await scen('W'); await drag(L(await ship('7101', 'Argos Pack')), SLOT(W)); const FQ = await frameOf(await ship('7101', 'Argos Pack')); await page.waitForTimeout(160); await page.click('[data-h="truck"]'); await page.waitForTimeout(100);
  await page.selectOption('.date[data-date="' + FQ + '"]', '2026-11-27'); await page.waitForTimeout(120);
  ok('a load that already has a truck changes day by its calendar: allowed, and said with the plate and the day', /ΗΜΑ 4102 πήγε Παρασκευή 27\/11/.test(await msg()) && (await dayOf(FQ)) === '2026-11-27', await msg());
  await page.hover(FR(FQ)); await page.click(FR(FQ) + ' .add'); await page.waitForSelector('.addin'); await page.keyboard.type('Kiato Pack'); await page.keyboard.press('Enter'); await page.keyboard.type('0'); await page.keyboard.press('Enter'); await page.waitForTimeout(80);
  ok('a line with 0 pallets is not thrown away: the field stays open, in red', (await ev(() => document.querySelectorAll('.addin input.bad').length)) === 1);
  await page.keyboard.press('Backspace'); await page.keyboard.type('7'); await page.keyboard.press('Enter'); await page.waitForTimeout(120);
  await drag(FR(FQ) + ' .row.free', '#left');
  ok('a line with no order behind it cannot be lost by dropping it on the left: it stays in its frame', (await ev(() => document.querySelectorAll('.row.free').length)) === 1 && (await tot(FQ)) === 33);
  const ko = await ship('7103', 'Korinthos Fresh'); await page.hover(L(ko)); await page.click(L(ko) + ' .x'); await page.waitForTimeout(100);
  pn = await leftN(ko);
  ok('«δεν υπάρχουν» on a whole shipment: the line says 0 with the 13 of the order struck out', pn.n === '0' && pn.struck === '13' && pn.done, pn);
  await page.hover(L(ko)); await page.click(L(ko) + ' .x'); await page.waitForTimeout(100);
  ok('and the way back is on the same line: they exist after all, 13 wait again', (await rest(ko)) === 13 && (await lost()) === 0);

  // ---------- first the load, then the order (owner 29/11: «να μπορεί ο χρήστης να ανοίξει νέο shipment γρήγορα με λίγες λέξεις ώστε να το προγραμματίσει, και μετά να πρέπει να το μετασχηματίσει σε παραγγελία, με λίγα βήματα»; «ως την τιμολόγηση»)
  await scen('W'); { const tabA = () => ev(() => +document.querySelector('[data-kind="A"] b').textContent), chip = () => ev(() => (document.querySelector('[data-noord]') || {}).textContent || ''), tab0 = await tabA();
    const freeOf = (f) => ev((f) => LB.S.frames.find((x) => x.id === f).items.filter((it) => it.free).map((it) => it.key + ':' + it.n).join(), f), lines = (f) => ev((f) => [...document.querySelectorAll('.frame[data-frame="' + f + '"] .row')].map((r) => r.querySelector('.nm').textContent + ' ' + r.querySelector('.rf').textContent + ' ' + r.querySelector('.n b').textContent).join(' | '), f);
    const lk = () => ev(() => { const e = document.querySelector('.lk'); return e ? { rows: [...e.querySelectorAll('.lkrow')].map((r) => r.querySelector('b').textContent + ' ' + r.querySelector('span').textContent + ' ' + r.querySelector('i').textContent), field: !!e.querySelector('.lkin'), bad: e.querySelector('.lkin').classList.contains('bad'), inView: e.getBoundingClientRect().bottom <= innerHeight && e.getBoundingClientRect().right <= innerWidth } : null; });
    await page.click(SLOT(TH)); await page.waitForSelector('.frame.typing .addin'); await page.keyboard.type('Argos Pack'); await page.keyboard.press('Enter'); await page.keyboard.type('12'); await page.keyboard.press('Enter'); await page.waitForTimeout(130);
    const FN = await ev(() => { const f = LB.S.frames.find((f) => f.items.some((it) => it.free)); return f ? f.id : null; });
    ok('a load can start with no order behind it: the «+» of a day takes a place and a number, and the load is there on that day, with 12', !!FN && (await dayOf(FN)) === TH && (await tot(FN)) === 12 && (await lines(FN)) === 'Argos Pack — 12' && (await moves()) === 1, await lines(FN));
    ok('it took nothing from any order (the tab of what waits is as it was), and the head of the board counts it: «Χωρίς παραγγελία 1»', (await tabA()) === tab0 && /^Χωρίς παραγγελία\s*1$/.test(await chip()), [await tabA(), await chip()]);
    ok('its «!» says it has no order, that an order for the same place waits on the left, and where to click', await ev((f) => { const t = document.querySelector('.frame[data-frame="' + f + '"] .row.free .nt').dataset.tip; return /Χωρίς παραγγελία ακόμη\./.test(t) && /Αριστερά περιμένει το -7101 για το ίδιο σημείο\./.test(t) && /Κλικ/.test(t); }, FN));
    await page.click(FR(FN) + ' .row.free .rf'); await page.waitForSelector('.lk'); let l0 = await lk(); await page.screenshot({ path: path.join(SHOTS, 'p-23-tie-list.png') });
    ok('a click on its «—» opens a short list: the orders that wait, the same place first, and one field for a new order; all of it inside the window', !!l0 && l0.rows.length === 6 && l0.rows[0] === '-7101 Argos Pack 26' && l0.rows.slice(0, 4).every((r) => / Argos Pack /.test(r)) && l0.field && l0.inView, l0);
    await page.keyboard.press('Escape'); await page.waitForTimeout(80);
    ok('Esc closes the list and nothing changed', (await lk()) === null && (await lines(FN)) === 'Argos Pack — 12' && (await moves()) === 1);
    await page.click(FR(FN) + ' .row.free .nt'); await page.waitForSelector('.lk'); await page.click('.lk .lkrow'); await page.waitForTimeout(140);
    const a1 = await ship('7101', 'Argos Pack');
    ok('one click on an order ties the line to it: it is now an ordinary line of -7101 with its colour, 12 of the 26; 14 still wait on the left; nothing is counted as «Χωρίς παραγγελία» any more', (await lines(FN)) === 'Argos Pack -7101 12' && (await rest(a1)) === 14 && (await leftN(a1)).n === '14/26' && (await chip()) === '' && (await tabA()) === tab0 - 12 && (await lost()) === 0, [await lines(FN), await chip()]);
    await page.keyboard.press('Control+z'); await page.waitForTimeout(90);
    ok('one step back unties it: the line is without an order again, and the 26 wait again', (await lines(FN)) === 'Argos Pack — 12' && (await rest(a1)) === 26 && /1$/.test(await chip()));
    const fk = (await freeOf(FN)).split(':')[0]; await typeN(FN, fk, 30);
    await page.click(FR(FN) + ' .row.free .rf'); await page.waitForSelector('.lk'); await page.click('.lk .lkrow'); await page.waitForTimeout(140);
    ok('a line with more pallets than the order has left (30 against 26) is tied for as many as the order has; the 4 that are over stay a line without an order, and the board says so', (await lines(FN)) === 'Argos Pack -7101 26 | Argos Pack — 4' && (await rest(a1)) === 0 && /δέθηκαν αυτές, 4 μένουν χωρίς παραγγελία/.test(await msg()) && (await tot(FN)) === 30, [await lines(FN), await msg()]);
    const before = await onBoard();
    await page.click(FR(FN) + ' .row.free .rf'); await page.waitForSelector('.lk'); await page.click('.lk .lkin'); await page.keyboard.type('x'); await page.keyboard.press('Enter'); await page.waitForTimeout(80); l0 = await lk();
    ok('a reference that cannot be one is not accepted: the field stays open, marked, and no order was made', !!l0 && l0.bad && (await onBoard()) === before);
    await page.keyboard.press('Backspace'); await page.keyboard.type('4500127102'); await page.keyboard.press('Enter'); await page.waitForTimeout(90); l0 = await lk();
    ok('a reference that already exists does not make a second order: the board says to tie the line to that one', !!l0 && l0.bad && (await onBoard()) === before && /Υπάρχει ήδη παραγγελία 4500127102/.test(await msg()), await msg());
    await page.keyboard.press('Control+a'); await page.keyboard.press('Backspace'); await ev(() => { document.querySelector('.lkin').value = ''; }); await page.keyboard.type('4500129001'); await page.keyboard.press('Enter'); await page.waitForTimeout(140);
    const no = await ev(() => { const o = LB.S.orders.find((o) => o.full === '4500129001'); return o ? { day: o.day, kind: o.kind, ships: o.ships.map((s) => s.place + ' ' + s.n).join(), rest: LB.rest(o.ships[0].id), onLeft: [...document.querySelectorAll('#left .oh .ref')].some((r) => r.textContent === '4500129001') } : null; });
    ok('or it becomes a new order in two steps (its «—», the reference, Enter): the order is on the left under the day of the load, with that place and those 4 pallets, all of them in the load', !!no && no.day === TH && no.kind === 'A' && no.ships === 'Argos Pack 4' && no.rest === 0 && no.onLeft && (await onBoard()) === before + 1 && (await lines(FN)) === 'Argos Pack -7101 26 | Argos Pack -9001 4' && (await chip()) === '' && (await lk()) === null, [no, await lines(FN)]);
    await page.screenshot({ path: path.join(SHOTS, 'p-22-first-load.png') });
    await page.keyboard.press('Control+z'); await page.waitForTimeout(90);
    ok('a step back unties the line but does not take the order away (the order form wrote it, not the board): it waits on the left with its 4, and the line counts again as «Χωρίς παραγγελία»', (await lines(FN)) === 'Argos Pack -7101 26 | Argos Pack — 4' && (await ev(() => { const o = LB.S.orders.find((o) => o.full === '4500129001'); return !!o && LB.rest(o.ships[0].id) === 4; })) && /1$/.test(await chip()) && (await lost()) === 0);
    await scen('W'); await page.click(SLOT(W)); await page.waitForSelector('.frame.typing .addin'); await page.keyboard.type('Tripoli Agro'); await page.keyboard.press('Tab'); await page.keyboard.type('7'); await page.keyboard.press('Enter'); await page.waitForTimeout(130);
    const FP2 = await ev(() => LB.S.frames.find((f) => f.items.some((it) => it.free)).id);
    await page.click('[data-h="tomorrow"]'); await page.waitForTimeout(90);
    ok('the next day that load has left the board like every other, and it is still counted: «Χωρίς παραγγελία 1» stays in the head until the line has an order', (await ev((f) => !document.querySelector('.frame[data-frame="' + f + '"]'), FP2)) && /^Χωρίς παραγγελία\s*1$/.test(await chip()), await chip());
    await page.click('[data-noord]'); await page.waitForSelector('.lpop .lrow'); const lr1 = await ev(() => document.querySelector('.lpop .lrow').textContent); await page.screenshot({ path: path.join(SHOTS, 'p-24-no-order-list.png') });
    ok('the count opens as a list: the day, the direction, the place and the pallets of each', /Τετ 25\/11/.test(lr1) && /Άνοδος/.test(lr1) && /Tripoli Agro/.test(lr1) && /7$/.test(lr1), lr1);
    await page.click('.lpop .lrow'); await page.waitForTimeout(120);
    ok('a click on one shows its load, even when the load has left: «Περασμένα» opens by itself and the load is there', (await ev((f) => !!document.querySelector('.frame[data-frame="' + f + '"]'), FP2)) && (await ev(() => document.querySelector('[data-past]').classList.contains('on'))));
    await scen('W'); await page.click(SLOT(TH)); await page.waitForSelector('.frame.typing .addin'); await page.keyboard.type('Argos'); await page.screenshot({ path: path.join(SHOTS, 'p-25-typed-load.png') }); for (let i = 0; i < 5; i++) await page.keyboard.press('Backspace'); await page.keyboard.press('Escape'); await page.waitForTimeout(90);
    ok('a «+» he opened and left empty makes nothing: no load, no move', (await ev(() => LB.S.frames.length)) === 0 && (await moves()) === 0 && (await ev(() => !document.querySelector('.frame.typing')))); }

  // ---------- hours: a note he may write on a stop. Never asked for, stops nothing; the board offers the last one it knows for that place (owner 29/11: «Δίνουμε απλά δυνατότητα να σημειώσει ώρες. Όχι δεσμευτικό ή υποχρεωτικό. Μπορεί απλά να κάνει σύσταση το σύστημα την επόμενη φορά εκ μνήμης»)
  await scen('W'); { const a1 = await ship('7101', 'Argos Pack'), a2 = await ship('7102', 'Argos Pack'), sk = await ship('7102', 'Skydra Agro');
    await drag(L(a1), SLOT(W)); const FH = await frameOf(a1);
    const hr = (f, id) => ev(([f, id]) => { const r = document.querySelector('.frame[data-frame="' + f + '"] .row[data-ship="' + id + '"]'), h = r && r.querySelector('.hr'); if (!h) return null; const i = h.querySelector('i');
      return { text: h.textContent, none: h.classList.contains('none'), w: Math.round(h.getBoundingClientRect().width), shown: i ? +getComputedStyle(i).opacity : 1, col: getComputedStyle(h).color, tip: h.dataset.tip, st: (LB.S.frames.find((x) => x.id === f).items.find((it) => it.ship === id) || {}).h || '' }; }, [f, id]);
    const openH = async (f, id) => { await page.hover(IN(f, id)); await page.waitForTimeout(150); await page.click(IN(f, id) + ' .hr' + ((await hr(f, id)).none ? ' i' : '')); await page.waitForSelector('.hin'); };
    const typeH = async (f, id, v, key) => { await openH(f, id); if (v === '') await page.keyboard.press('Backspace'); else if (v != null) await page.keyboard.type(v); await page.keyboard.press(key || 'Enter'); await page.mouse.move(1300, 760); await page.waitForTimeout(130); };
    const field = () => ev(() => { const i = document.querySelector('.hin'); return i ? { v: i.value, sel: i.selectionEnd - i.selectionStart, bad: i.classList.contains('bad') } : null; });
    let h0 = await hr(FH, a1);
    ok('a line of a load has no hour unless he writes one: nothing is shown, and nothing takes room in the line', h0.none && h0.text === '' && h0.w === 0 && h0.shown === 0, h0);
    await page.hover(IN(FH, a1)); await page.waitForTimeout(170); h0 = await hr(FH, a1);
    ok('with the pointer on the line a small clock shows: that is where an hour is written', h0.shown === 1 && /Ώρα, αν θέλεις\./.test(h0.tip), h0);
    await typeH(FH, a1, '8'); h0 = await hr(FH, a1);
    ok('«8» and Enter: the line says 08:00 beside the name, small and grey; the pallets and the total did not move', h0.text === '08:00' && h0.st === '08:00' && !h0.none && h0.col === 'rgb(102, 104, 115)' && (await tot(FH)) === 26 && (await rest(a1)) === 0, h0);
    await typeH(FH, a1, '830'); const f1 = (await hr(FH, a1)).text; await typeH(FH, a1, '8.15'); const f2 = (await hr(FH, a1)).text; await typeH(FH, a1, '8-10'); const f3 = (await hr(FH, a1)).text;
    ok('he jots it as he likes: «830» → 08:30, «8.15» → 08:15, «8-10» → 08:00–10:00', f1 === '08:30' && f2 === '08:15' && f3 === '08:00–10:00', [f1, f2, f3]);
    const fitsName = (f, id) => ev(([f, id]) => { const r = document.querySelector('.frame[data-frame="' + f + '"] .row[data-ship="' + id + '"]'), nm = r.querySelector('.nm'), h = r.querySelector('.hr'), rg = document.createRange(); rg.selectNodeContents(nm); const nr = nm.getBoundingClientRect(), hb = h.getBoundingClientRect();
      return { lines: rg.getClientRects().length, under: hb.top >= nr.bottom - 1, beside: Math.abs((hb.top + hb.bottom) / 2 - (nr.top + nr.bottom) / 2) < 3 && hb.left >= nr.right, rowH: Math.round(r.getBoundingClientRect().height) }; }, [f, id]);
    const fn = await fitsName(FH, a1);
    ok('a long hour never squeezes the name: «Argos Pack» is still on one line, and the hour stands beside it or, when the line has no room, under it', fn.lines === 1 && (fn.beside || fn.under), fn);
    await openH(FH, a1); await page.keyboard.type('πρωί'); await page.keyboard.press('Enter'); await page.waitForTimeout(80); const fb = await field();
    ok('something that is not an hour is not turned into one: the field stays open, marked', !!fb && fb.bad && fb.v === 'πρωί', fb);
    await page.keyboard.press('Escape'); await page.waitForTimeout(90);
    ok('Esc leaves the hour as it was', (await hr(FH, a1)).text === '08:00–10:00' && (await field()) === null);
    ok('the text for the driver carries the hour beside the place', /ARGOS PACK \(-7101\) 08:00–10:00\t26/.test(await ev((f) => LB.sheet(f), FH)), await ev((f) => LB.sheet(f), FH));
    await drag(L(a2), SLOT(TH)); const FH2 = await frameOf(a2); await drag(L(sk), FR(FH2));
    await page.hover(IN(FH2, a2)); await page.waitForTimeout(160);
    ok('the next time the same place goes into a load, nothing is written by itself: the line has no hour, and the clock says what he wrote there last', (await hr(FH2, a2)).st === '' && /Την προηγούμενη φορά εδώ: 08:00–10:00\./.test((await hr(FH2, a2)).tip), await hr(FH2, a2));
    await openH(FH2, a2); let fo = await field();
    ok('when he goes to write the hour there, the board offers it inside the field, selected', !!fo && fo.v === '08:00–10:00' && fo.sel === fo.v.length, fo);
    await page.mouse.click(1300, 700); await page.waitForTimeout(110);
    ok('leaving the field does not write what the board offered: an hour is his word, never the board\'s', (await hr(FH2, a2)).st === '' && (await field()) === null, await hr(FH2, a2));
    await typeH(FH2, a2, null);
    ok('one Enter takes it', (await hr(FH2, a2)).st === '08:00–10:00');
    await openH(FH2, sk); fo = await field(); await page.keyboard.press('Escape'); await page.waitForTimeout(80);
    ok('a place he never wrote an hour for is offered nothing: the field is empty', !!fo && fo.v === '', fo);
    await page.screenshot({ path: path.join(SHOTS, 'p-21-hours.png') });
    { const hb = await box(IN(FH2, a2) + ' .hr'), tb = await box(FR(FH)); await page.mouse.move(hb.x + hb.w / 2, hb.y + hb.h / 2); await page.mouse.down(); await page.mouse.move(hb.x + 40, hb.y + 30, { steps: 4 }); await page.mouse.move(tb.x + tb.w / 2, tb.y + tb.h / 2, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(140); }
    const fm = await frameOf(a2);
    ok('pressed on its hour and dragged, the line goes to another load like from anywhere else on it, and the hour travels with it', fm === FH && (await hr(FH, a2)).st === '08:00–10:00' && (await field()) === null, [fm, await hr(FH, a2)]);
    await typeH(FH, a2, '');
    ok('an empty field and Enter takes the hour away', (await hr(FH, a2)).st === '' && (await hr(FH, a2)).none);
    await page.keyboard.press('Control+z'); await page.waitForTimeout(90);
    ok('and it is one step back like everything else he does', (await hr(FH, a2)).st === '08:00–10:00' && (await lost()) === 0);
    ok('an hour raised no sign and no message anywhere: it is a note, no rule reads it', (await ev(() => document.querySelectorAll('.frame .nt').length)) === 0 && !/ώρα/i.test((await msg()).replace(/, ώρα [0-9:–]+/g, '')), await msg()); }

  // ---------- an order is deleted outside while pallets of it are in a load (owner 30/11, of the list of what was still missing: «Παραγγελία που σβήνεται από αλλού ενώ είναι ήδη σε φορτίο» … «κάνε αυτά»)
  await scen('W'); { const a1 = await ship('7101', 'Argos Pack'), n1 = await ship('7101', 'Nafplio Coop'), s2 = await ship('7102', 'Skydra Agro');
    await drag(L(a1), SLOT(W)); const FD = await frameOf(a1); await drag(L(s2), FR(FD));
    const tabA = () => ev(() => +document.querySelector('[data-kind="A"] b').textContent), tab0 = await tabA(), mine0 = await ev(() => JSON.stringify(LB.mine()));
    await ev(() => { LB.extDelete(LB.S.orders.find((o) => o.ref === '7101').id); }); await page.waitForTimeout(80);
    const lostRow = () => ev(([f, id]) => { const r = document.querySelector('.frame[data-frame="' + f + '"] .row[data-ship="' + id + '"]'); if (!r) return null; const rf = r.querySelector('.rf'), nt = r.querySelector('.nt');
      return { lost: r.classList.contains('lost'), n: r.querySelector('.n b').textContent, ref: rf.textContent, struck: getComputedStyle(rf).textDecorationLine === 'line-through', refCol: getComputedStyle(rf).color, mark: getComputedStyle(r.querySelector('.mk')).backgroundColor, tip: nt ? nt.dataset.tip : '' }; }, [FD, a1]);
    let lr = await lostRow();
    ok('an order deleted outside: the load is not emptied. Its 26 pallets stay where he put them, the load still says 29, and nothing of his own work changed', (await tot(FD)) === 29 && !!lr && lr.n === '26' && (await ev((m) => JSON.stringify(LB.mine()) === m, mine0)), lr);
    ok('the line says its order is gone: no colour, the reference still there to read but struck, and the «!» names the order and the two ways out', lr.lost && lr.struck && lr.ref === '-7101' && lr.refCol === 'rgb(102, 104, 115)' && lr.mark === 'rgb(201, 205, 212)' && /4500127101 σβήστηκε/.test(lr.tip) && /×/.test(lr.tip), lr);
    ok('the order has left the left column with what was still waiting of it (6), and the tab counts 6 fewer', !(await ev(() => [...document.querySelectorAll('#left .oh .ref')].some((r) => r.textContent.endsWith('7101')))) && !(await ev((id) => !!document.querySelector('#left .row[data-ship="' + id + '"]'), n1)) && (await tabA()) === tab0 - 6, [tab0, await tabA()]);
    ok('a notice says it in words', /Η παραγγελία 4500127101 σβήστηκε\. 26 παλέτες της μένουν στα φορτία σου/.test(await msg()), await msg());
    await drag(L(await ship('7102', 'Nafplio Coop')), SLOT(TH));
    ok('and his next move does not take the notice away: it stays until he closes it', /4500127101 σβήστηκε/.test(await msg()), await msg());
    await drag(IN(FD, a1), '#left');
    ok('a drop on the left does not lose that line (its order is not there to take it back)', (await lostRow()) !== null && (await tot(FD)) === 29 && (await lost()) === 0);
    await typeN(FD, a1, 30); lr = await lostRow();
    ok('its number cannot go up, and the board says why: there is no order to take more from', lr.n === '26' && (await tot(FD)) === 29 && /σβήστηκε: ο αριθμός της γραμμής μόνο μικραίνει/.test(await msg()), [lr, await msg()]);
    await typeN(FD, a1, 20); lr = await lostRow();
    ok('it can go down (20), as he corrects what was really loaded', lr.n === '20' && (await tot(FD)) === 23, lr);
    ok('the text for the driver still lists it: the pallets are on the truck', /ARGOS PACK \(-7101\)\t20/.test(await ev((f) => LB.sheet(f), FD)), await ev((f) => LB.sheet(f), FD));
    await page.hover(IN(FD, a1)); await page.click(IN(FD, a1) + ' .x'); await page.waitForTimeout(110);
    ok('its × takes it out of the load (3 left)', (await lostRow()) === null && (await tot(FD)) === 3);
    await page.keyboard.press('Control+z'); await page.waitForTimeout(90); lr = await lostRow();
    ok('one step back brings it back as it was, still marked: no step back or forward can lose it', !!lr && lr.lost && lr.n === '20' && (await lost()) === 0, lr);
    await page.screenshot({ path: path.join(SHOTS, 'p-20-order-deleted.png') });
    await page.click('[data-h="tomorrow"]'); await page.waitForTimeout(90);
    ok('the next day that load has left like every other, and the word «Περασμένα» carries the «!»: something in there still asks for him', (await ev((f) => !document.querySelector('.frame[data-frame="' + f + '"]'), FD)) && (await ev(() => !!document.querySelector('[data-past] .nt'))));
    await scen('W'); const before = await onBoard(); await ev(() => { LB.extDelete(LB.S.orders.find((o) => o.ref === '7104').id); }); await page.waitForTimeout(80);
    ok('an order deleted outside with nothing of it in a load simply leaves the left, and the notice says only that', (await onBoard()) === before - 1 && /Η παραγγελία 4500127104 σβήστηκε\.$/.test((await msg()).replace(/×\s*$/, '').trim()), await msg());
    await scen('W'); await drag(L(await ship('7102', 'Skydra Agro')), SLOT(W)); await page.click('[data-h="delete"]'); await page.waitForTimeout(90);
    ok('the button of the test strip deletes the first order that has pallets in a load', (await ev(() => document.querySelectorAll('.frame .row.lost').length)) === 1 && /4500127102 σβήστηκε/.test(await msg())); }

  // ---------- the two kinds never mix; closing and opening
  await scen('W'); await page.click('[data-kind="K"]'); await page.waitForTimeout(100);
  ok('Κάθοδος: its own loads, with the location of the delivery, and none of the άνοδος', (await ev(() => document.querySelector('#left .row .nm').textContent)) === 'Attiki Market' && (await ev(() => document.querySelectorAll('#left .ord').length)) === 2 && (await outside()) === 1);
  await drag(L(await ship('4480', 'Patra Market')), SLOT(W));
  ok('a line of the άνοδος cannot be put into a load of the κάθοδος, by any way', (await ev(([id, f]) => LB.put([id], { frame: f }), [await ship('7101', 'Argos Pack'), await frameOf(await ship('4480', 'Patra Market'))])) === false && (await lost()) === 0);
  await page.click('[data-close]'); await page.waitForTimeout(140);
  ok('closed: the Weekly behind shows what was built, without a truck', (await ev(() => document.querySelector('#ov').hidden)) && (await ev(() => document.querySelectorAll('#wkrows .ld').length)) === 1);
  await page.click('[data-open]'); await page.waitForTimeout(120);
  ok('the button of the Weekly opens it again as it was', !(await ev(() => document.querySelector('#ov').hidden)) && (await ev(() => document.querySelectorAll('.frame[data-frame]').length)) === 1);
  ok('nothing lost, no page errors', (await lost()) === 0 && !errs.length, errs.slice(0, 2));
  await browser.close(); console.log(fails ? '\nNO-GO: ' + fails + ' of ' + count + ' checks failed' : '\nGO (' + count + ' checks)'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
