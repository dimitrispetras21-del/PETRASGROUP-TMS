// The critic as a machine. Drives the board with thousands of random acts (the same acts the pointer makes), mixed with what comes from
// outside (an order grows or shrinks, the Weekly gives a truck, a new order arrives), with steps back and forward and with writes that fail
// at random moments. After EVERY step it checks what must always hold:
//   1. the board's own check is clean, and no script error happened;
//   2. nothing from outside was changed by a step back, a step forward or a failed write (its own record of what it sent is the judge);
//   3. no act of his put more of a shipment into loads than the order has (only a change from outside may leave it so);
//   4. the screen says what the state says: every line, every number, every total, the counters of the tabs;
//   5. the screen itself adds up: for every shipment, what the loads show + what the left shows + «δεν υπάρχουν» = what the order says;
//   6. an act that is refused changes nothing; a step back followed by a step forward changes nothing;
//   7. at the end, taking everything back leaves no work of his on the board (trucks stay), and going forward again gives back what he had.
// A failure prints the seed and the last steps, so it can be replayed: node prototype-fuzz.js 1 <steps> <that seed>
// Usage (cwd = a folder that has playwright): node docs/national-v5/load-board-2026-11-29/prototype-fuzz.js [seeds=40] [steps=300] [first=1]
'use strict';
const path = require('path');
const { chromium } = require(require.resolve('playwright', { paths: [process.cwd()] }));
const FILE = 'file://' + path.join(__dirname, 'prototype.html');
const SEEDS = +(process.argv[2] || 40), STEPS = +(process.argv[3] || 300), FIRST = +(process.argv[4] || 1);
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, locale: 'el-GR' });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto(FILE); await page.waitForSelector('.row');
  let total = 0, acts = 0, failed = null; const t0 = Date.now(), tally = {};
  for (let seed = FIRST; seed < FIRST + SEEDS && !failed; seed++) {
    const r = await page.evaluate(async ([seed, STEPS]) => {
      const LB = window.LB, $$ = (s, r) => [...(r || document).querySelectorAll(s)], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
      LB.cfg.writeMs = 0; LB.cfg.sayAfter = 1e9;
      let a = seed * 2654435761 >>> 0; const rnd = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
      const int = (n) => Math.floor(rnd() * n), one = (arr) => arr[int(arr.length)];
      LB.start(['W', 'B', 'A'][seed % 3]);
      const S = () => LB.S, ships = () => S().orders.flatMap((o) => o.ships.map((s) => ({ o, s })));
      // its own record of what came from outside
      const out = { n: {}, was: {}, truck: {}, order: {}, del: {} }; ships().forEach(({ s }) => { out.n[s.id] = s.n; out.was[s.id] = 0; }); S().orders.forEach((o) => { out.order[o.id] = 1; });
      const T0 = Object.fromEntries(Object.entries(LB.mine()).filter(([k]) => k[0] === 'T'));
      const log = [], tally = {}; let acts = 0;
      const placedOf = (id) => S().frames.reduce((t, f) => t + f.items.reduce((u, it) => u + (it.ship === id ? it.n : 0), 0), 0);
      const goneOf = (s) => Math.min(s.gone, Math.max(0, s.n - placedOf(s.id)));      // «δεν υπάρχουν» counts only up to what the order has left
      const overs = () => { const m = {}; ships().forEach(({ s }) => { const v = placedOf(s.id) - s.n; if (v > 0) m[s.id] = v; }); return m; };
      const days = () => { const d = new Set(S().orders.map((o) => o.day)); S().frames.forEach((f) => d.add(f.day)); return [...d]; };
      const fr = (kind) => S().frames.filter((f) => f.kind === kind), other = () => (S().kind === 'A' ? 'K' : 'A');
      const waiting = (kind) => ships().filter(({ o, s }) => o.kind === kind && o.sent && LB.rest(s.id) > 0).map(({ s }) => s.id);
      function verify(where) {
        const bad = LB.check(); if (bad.length) return where + ': the board\'s own check: ' + bad.join(',');
        if (LB.ui.moves !== LB.ui.undo.length) return where + ': the counter says ' + LB.ui.moves + ', the history has ' + LB.ui.undo.length;
        // 2. outside facts
        for (const { o, s } of ships()) { if (out.n[s.id] !== s.n || (out.was[s.id] || 0) !== s.was) return where + ': an outside number changed by itself on ' + s.id + ' (' + s.n + '/' + s.was + ', sent ' + out.n[s.id] + '/' + out.was[s.id] + ')'; if (!out.order[o.id]) return where + ': an order nobody sent: ' + o.id; if (!!o.del !== !!out.del[o.id]) return where + ': order ' + o.id + ' is ' + (o.del ? 'deleted, nobody deleted it' : 'back, it was deleted outside'); }
        if (S().orders.length !== Object.keys(out.order).length) return where + ': an order from outside is gone';
        for (const id of Object.keys(out.truck)) { const f = S().frames.find((x) => x.id === id); if (!f || !f.truck) return where + ': a load with a truck vanished or lost its truck: ' + id; }
        for (const f of S().frames) { if (f.truck && !out.truck[f.id]) return where + ': a truck nobody gave: ' + f.id; if (!f.items.length && !f.truck) return where + ': an empty load without a truck stayed: ' + f.id; }
        // 4 + 5. the screen
        const k = S().kind, dom = {};
        if (document.querySelector('.bad')) return where + ': the screen says the pallets do not agree';
        for (const kind of ['A', 'K']) { let w = 0; ships().forEach(({ o, s }) => { if (o.kind === kind && o.sent && !o.del) w += Math.max(0, LB.rest(s.id)); }); const b = document.querySelector('[data-kind="' + kind + '"] b'); if (+b.textContent !== w) return where + ': tab ' + kind + ' says ' + b.textContent + ', waits ' + w; }
        const outs = S().orders.filter((o) => o.kind === k && !o.sent && !o.del).length, ob = document.querySelector('.outh b'); if ((ob ? +ob.textContent : 0) !== outs) return where + ': «Εκτός πίνακα» says ' + (ob ? ob.textContent : 0) + ', there are ' + outs;
        { const loose = S().frames.reduce((t, f) => t + f.items.filter((it) => it.free || ships().find(({ s }) => s.id === it.ship).o.del).length, 0), chip = document.querySelector('[data-noord] b'); if ((chip ? +chip.textContent : 0) !== loose) return where + ': «Χωρίς παραγγελία» says ' + (chip ? chip.textContent : 0) + ', there are ' + loose + ' lines without an order in the loads'; }
        { const want2 = S().frames.filter((f) => f.local && f.day >= LB.ui.today).length, chip = document.querySelector('[data-locals] b'); if ((chip ? +chip.textContent : 0) !== want2) return where + ': the list of the locals says ' + (chip ? chip.textContent : 0) + ', there are ' + want2 + ' not done'; }
        const leftRows = $$('#left .row'); const want = ships().filter(({ o, s }) => o.kind === k && o.sent && LB.showO(o) && LB.showS(o, s));
        // the stock: everything of a day that has passed and still waits stands in the one card on top, and its number is their sum
        { let sw = 0; for (const { o, s } of ships()) if (o.kind === k && o.sent && !o.del && o.day < LB.ui.today && LB.rest(s.id) > 0) { sw += LB.rest(s.id); const r = document.querySelector('#left .row[data-ship="' + s.id + '"]'); if (!r || !r.closest('.stock')) return where + ': ' + s.id + ' waits from a day that has passed and is not in the stock'; }
          const sb = document.querySelector('#left .stock .dayh b'); if ((sb ? +sb.textContent : 0) !== sw) return where + ': the stock says ' + (sb ? sb.textContent : 'nothing') + ', there are ' + sw + ' waiting from days that have passed';
          for (const r of document.querySelectorAll('#left .stock .row')) { const q = ships().find(({ s }) => s.id === r.dataset.ship); if (!q || q.o.day >= LB.ui.today) return where + ': the stock holds a line of a day that has not passed: ' + r.dataset.ship; } }
        for (const { o, s } of ships()) if (o.kind === k && o.sent && !o.del && !LB.showO(o) && LB.rest(s.id) > 0) return where + ': an order that still has something waiting is not on the board: ' + o.id;
        for (const { o, s } of ships()) if (o.del && document.querySelector('#left [data-ship="' + s.id + '"], #left [data-order="' + o.id + '"], .orow[data-send="' + o.id + '"]')) return where + ': an order that was deleted outside is still on the left: ' + o.id; if (leftRows.length !== want.length) return where + ': the left has ' + leftRows.length + ' lines, the state ' + want.length;
        for (const { s } of want) { const rows = leftRows.filter((r) => r.dataset.ship === s.id); if (rows.length !== 1) return where + ': ' + rows.length + ' lines on the left for ' + s.id;
          const r = LB.rest(s.id), row = rows[0], b = row.querySelector('.n b').textContent, sm = row.querySelector('.n small').textContent, g = goneOf(s), exp = r === 0 ? String(s.n - g) : r < 0 ? '−' + (-r) : String(r), part = r === 0 ? (g ? String(s.n) : '') : r !== s.n ? '/' + s.n : '';
          if (b !== exp || sm !== part) return where + ': left line of ' + s.id + ' says «' + b + sm + '», should say «' + exp + part + '»';
          if (row.classList.contains('done') !== (r === 0) || row.classList.contains('over') !== (r < 0)) return where + ': left line of ' + s.id + ' is drawn in the wrong state';
          dom[s.id] = r; }
        const domFrames = $$('#right .frame[data-frame]'), stFrames = fr(k).filter((f) => LB.showF(f));
        for (const f of fr(k)) if (!LB.showF(f) && f.day >= LB.ui.today) return where + ': a load whose day has not passed is not on the board: ' + f.id;
        if (!LB.ui.past && fr(k).some((f) => !LB.showF(f) && f.items.some((it) => it.free)) && !document.querySelector('[data-past] .nt')) return where + ': a load that left still has a line without an order, and the word «Περασμένα» does not carry the «!»'; if (domFrames.length !== stFrames.length) return where + ': ' + domFrames.length + ' loads on the screen, ' + stFrames.length + ' in the state';
        const inFrames = {};
        for (const f of stFrames) { const el = domFrames.filter((x) => x.dataset.frame === f.id); if (el.length !== 1) return where + ': load ' + f.id + ' is on the screen ' + el.length + ' times';
          const rows = $$('.row', el[0]); if (rows.map((r) => r.dataset.ship).join() !== f.items.map((it) => (it.free ? it.key : it.ship)).join()) return where + ': the lines of load ' + f.id + ' are not the ones in the state, or not in their order';
          let sum = 0; for (let i = 0; i < rows.length; i++) { const v = +rows[i].querySelector('.n b').textContent; if (v !== f.items[i].n) return where + ': a line of load ' + f.id + ' says ' + v + ', holds ' + f.items[i].n; sum += v;
            { const h = rows[i].querySelector('.hr'); if (!h || h.textContent !== (f.items[i].h || '')) return where + ': a line of load ' + f.id + ' shows the hour «' + (h ? h.textContent : 'nothing') + '», it has «' + (f.items[i].h || '') + '»'; if (f.items[i].h && LB.hourOf(f.items[i].h) !== f.items[i].h) return where + ': an hour that is not an hour was written: ' + f.items[i].h; }
            { const q = f.items[i].free ? null : ships().find(({ s }) => s.id === f.items[i].ship); if (rows[i].classList.contains('lost') !== !!(q && q.o.del)) return where + ': a line of load ' + f.id + ' is drawn ' + (q && q.o.del ? 'as if its order were still there' : 'as if its order were deleted'); if (q && q.o.del && !rows[i].querySelector('.nt')) return where + ': a line whose order was deleted carries no «!»'; } if (!f.items[i].free) inFrames[f.items[i].ship] = (inFrames[f.items[i].ship] || 0) + v; }
          const tot = parseInt(el[0].querySelector('.tot').textContent, 10); if (tot !== sum) return where + ': load ' + f.id + ' says ' + tot + ' in all, its lines add up to ' + sum;
          if (!!el[0].querySelector('.plate') !== !!f.truck) return where + ': the plate of load ' + f.id + ' is wrong';
          if (!!el[0].querySelector('.loc.on') !== !!f.local) return where + ': load ' + f.id + ' is drawn ' + (f.local ? 'not local, it is' : 'local, it is not');
          let d = el[0]; while (d && !d.classList.contains('rday')) d = d.previousElementSibling; if (!d || d.dataset.day !== f.day) return where + ': load ' + f.id + ' is drawn under the wrong day'; }
        if (LB.ui.past) for (const { s } of want) { if ((inFrames[s.id] || 0) + dom[s.id] + goneOf(s) !== s.n) return where + ': the screen does not add up for ' + s.id + ': ' + (inFrames[s.id] || 0) + ' in loads + ' + dom[s.id] + ' waiting + ' + goneOf(s) + ' not there ≠ ' + s.n; }
        return ''; }
      const same = (x, y) => JSON.stringify(Object.entries(x).sort()) === JSON.stringify(Object.entries(y).sort());
      let err = verify('start');
      for (let step = 1; step <= STEPS && !err; step++) {
        const k = S().kind, w = waiting(k), fs = fr(k), p = rnd() * 100, m0 = LB.mine(), o0 = overs(); let op = '', res, fresh = true;
        const anyItem = () => { const f = one(fs.filter((x) => x.items.length)); if (!f) return null; const it = one(f.items); return { f, it, key: it.free ? it.key : it.ship }; };
        const tgt = () => { if (fs.length && rnd() < 0.65) { const f = one(fs), t = { frame: f.id }; if (rnd() < 0.3) t.at = int(f.items.length + 1); if (rnd() < 0.2) t.fit = true; else if (rnd() < 0.2) t.head = true; return t; } return { day: one(days()) }; };
        if (p < 26 && w.length) { const ids = []; for (let i = 0, n = 1 + int(3); i < n; i++) { const id = one(w); if (!ids.includes(id)) ids.push(id); } const t = tgt(); op = 'put ' + ids + ' → ' + JSON.stringify(t); res = LB.put(ids, t); }
        else if (p < 40 && fs.length) { const x = anyItem(); if (x) { const r = rnd(), t = r < 0.25 ? { left: true, del: rnd() < 0.5 } : r < 0.45 ? { frame: x.f.id, at: int(x.f.items.length + 1) } : tgt(); op = 'move ' + x.key + ' of ' + x.f.id + ' → ' + JSON.stringify(t); res = LB.moveItem(x.f.id, x.key, t); } }
        else if (p < 50 && fs.length) { const x = anyItem(); if (x) { const n = one([1, 2, 5, x.it.n - 1, x.it.n + 1, x.it.n + 40, 0, -2, 2.5]); op = 'qty ' + x.key + ' of ' + x.f.id + ' = ' + n; res = LB.setQty(x.f.id, x.key, n); if ((n < 1 || n !== Math.round(n)) && res !== false) err = 'step ' + step + ': the number ' + n + ' was accepted'; if (res === true && same(m0, LB.mine())) res = 'said'; } }
        else if (p < 54 && fs.length) { const f = one(fs), d = one(days()); op = 'day ' + f.id + ' → ' + d; res = LB.setDay(f.id, d); }
        else if (p < 55.5 && fs.length) { const f = one(fs); op = 'local ' + f.id + ' ' + !f.local; res = LB.setLocal(f.id, !f.local); }
        else if (p < 56.2 && fs.length) { const x = anyItem(); if (x) { const v = one(['8', '830', '14:15', '6-9', '7.30', '', '', 'x', '25', '8:99', '8-9-10']); op = 'hour ' + x.key + ' of ' + x.f.id + ' = «' + v + '»'; res = LB.setHour(x.f.id, x.key, v); if (res === true && LB.hourOf(v) === null) err = 'step ' + step + ': «' + v + '» was written as an hour'; } }
        else if (p < 57 && fs.length) { const f = one(fs); op = 'free line in ' + f.id; res = LB.addFree(f.id, one(['Free ' + step, 'Argos Pack', 'Attiki Market']), 1 + int(9)); }
        else if (p < 57.6) { const d = one(days()); op = 'typed load on ' + d; res = LB.addFreeDay(d, one(['Typed ' + step, 'Argos Pack', 'Patra Market']), 1 + int(30)); }
        else if (p < 58.8) { const free = fs.flatMap((f) => f.items.filter((it) => it.free).map((it) => ({ f, it }))), x = one(free); if (x) { const pool = rnd() < 0.75 ? waiting(k) : rnd() < 0.5 ? waiting(other()) : ships().map(({ s }) => s.id), sid = one(pool); if (sid) { const q = ships().find(({ s }) => s.id === sid), r0 = LB.rest(sid), n0 = x.it.n; op = 'tie ' + x.it.key + ' of ' + x.f.id + ' with ' + sid; res = LB.linkFree(x.f.id, x.it.key, sid);
            if (res === true && (q.o.kind !== x.f.kind || q.o.del || !q.o.sent || r0 <= 0)) err = 'step ' + step + ': a line was tied to an order it must not be tied to'; if (res === true && LB.rest(sid) !== r0 - Math.min(n0, r0)) err = 'step ' + step + ': tying did not take exactly what the order had left'; } } }
        else if (p < 59.4) { const free = fs.flatMap((f) => f.items.filter((it) => it.free).map((it) => ({ f, it }))), x = one(free); if (x) { const ref = one(['77' + (1000 + step), 'NEW-' + step, 'x', '', S().orders[0].full]), n0 = x.it.n, pl = x.it.place; op = 'order «' + ref + '» from ' + x.it.key + ' of ' + x.f.id; const id = LB.orderFromFree(x.f.id, x.it.key, ref);
            if (id) { const o = S().orders.find((o) => o.id === id); if (!o || o.full !== ref || o.ships.length !== 1 || o.ships[0].n !== n0 || o.ships[0].place !== pl || LB.rest(o.ships[0].id) !== 0) err = 'step ' + step + ': the order made from a line is not that line'; else { out.order[id] = 1; out.n[o.ships[0].id] = n0; out.was[o.ships[0].id] = 0; T0['T:' + id] = '1'; } res = true; } else { res = false; if (ref.length < 3 && id !== false) err = 'step ' + step + ': an order with no reference was made'; } } }
        else if (p < 61.5 && w.length) { const id = one(w); op = 'gone ' + id; res = LB.strike(id); }
        else if (p < 64) { const g = ships().filter(({ o, s }) => o.kind === k && s.gone); if (g.length) { const id = one(g).s.id; op = 'ungone ' + id; res = LB.unstrike(id); } }
        else if (p < 67) { const o = one(S().orders.filter((o) => !o.sent)); if (o) { op = 'send ' + o.id; res = LB.send(o.id); } }
        else if (p < 70) { const o = one(S().orders.filter((o) => o.sent)); if (o) { op = 'unsend ' + o.id; res = LB.unsend(o.id); } }
        else if (p < 72) { const ids = waiting(other()).slice(0, 1), f = one(fs); if (ids.length && f) { op = 'mix the other kind into ' + f.id; res = LB.put(ids, { frame: f.id }); if (res !== false) err = 'step ' + step + ': the two kinds were mixed'; } }
        else if (p < 82) { op = 'undo'; fresh = false; LB.undo(); }
        else if (p < 88) { op = 'redo'; fresh = false; LB.redo(); }
        else if (p < 90) { op = 'tab'; fresh = false; S().kind = other(); LB.ui.sel = {}; LB.render(); }
        else if (p < 94) { const x = one(ships().filter(({ o }) => !o.del)), d = one([1, 2, 3, 4, -1, -2, -3, -6]); if (!x) continue; op = 'outside: ' + x.s.id + ' ' + d; fresh = false; const n = Math.max(1, x.s.n + d);
          if (n !== x.s.n) { out.was[x.s.id] = out.was[x.s.id] || x.s.n; out.n[x.s.id] = n; if (n === out.was[x.s.id]) out.was[x.s.id] = 0; } LB.extChange(d, x.s.id); }
        else if (p < 96 && S().frames.length) { const f = one(S().frames); op = 'outside: truck on ' + f.id; fresh = false; const id = LB.extTruck(f.id); if (id) out.truck[id] = 1; }
        else if (p < 97) { op = 'outside: a new order'; fresh = false; const id = LB.extArrive(); if (id) { out.order[id] = 1; S().orders.find((o) => o.id === id).ships.forEach((s) => { out.n[s.id] = s.n; out.was[s.id] = 0; }); } }
        else if (p < 97.3) { const o = one(S().orders.filter((o) => !o.del)); if (o) { op = 'outside: order ' + o.id + ' deleted'; fresh = false; const m = LB.mine(); LB.extDelete(o.id); out.del[o.id] = 1; if (!same(m, LB.mine())) err = 'step ' + step + ': an order deleted outside changed his own work'; } }
        else if (p < 97.6) { op = 'door'; fresh = false; LB.ui.past = !LB.ui.past; LB.render(); }
        else if (p < 98) { op = 'tomorrow'; fresh = false; const d = new Date(LB.ui.today + 'T12:00:00'); d.setDate(d.getDate() + 1); LB.ui.today = d.toISOString().slice(0, 10); LB.render(); }
        else { op = 'fail: the next write fails'; fresh = false; LB.ui.failNext = true; }
        if (!op) continue;
        tally[op.split(/[ :]/)[0]] = (tally[op.split(/[ :]/)[0]] || 0) + 1; log.push(step + ' ' + op + (res === undefined ? '' : ' = ' + res)); if (res === true) acts++;
        if (!err && fresh) { if (res === false && !same(m0, LB.mine())) err = 'step ' + step + ': a refused act changed the board';
          const o1 = overs(); for (const id in o1) if (o1[id] > (o0[id] || 0)) err = 'step ' + step + ': an act of his put more of ' + id + ' into loads than the order has'; }
        if (!err) err = verify('step ' + step);
        if (!err && rnd() < 0.3) { await sleep(0); await sleep(0); err = verify('step ' + step + ', after the writes landed'); }
        if (!err && rnd() < 0.08 && !LB.ui.pending.length && LB.ui.undo.length) { const m = LB.mine(), kind = S().kind; LB.undo(); LB.redo(); if (!same(m, LB.mine())) err = 'step ' + step + ': back and forward did not return to the same board'; S().kind = kind; LB.render(); }
      }
      if (!err) { await sleep(5); await sleep(5); err = verify('end'); }
      if (!err) { const mEnd = LB.mine(); let n = 0; while (LB.ui.undo.length && n < 5000) { LB.undo(); n++; } err = verify('everything taken back');
        if (!err) { const m = LB.mine(); for (const key of Object.keys(m)) { if (key[0] === 'G') err = 'everything taken back: «δεν υπάρχουν» is still on ' + key; else if (key[0] === 'F' && (JSON.parse(m[key])[2].length || !out.truck[key.slice(2)])) err = 'everything taken back: load ' + key + ' still holds something'; else if (key[0] === 'T' && m[key] !== (T0[key] || '0')) err = 'everything taken back: ' + key + ' is not as it started'; } }
        if (!err) { for (let i = 0; i < n; i++) LB.redo(); err = verify('everything forward again'); if (!err && !same(mEnd, LB.mine())) { const m2 = LB.mine(); err = 'everything forward again: not the board he had: ' + [...new Set(Object.keys(mEnd).concat(Object.keys(m2)))].filter((x) => mEnd[x] !== m2[x]).map((x) => x + ' was ' + mEnd[x] + ' is ' + m2[x]).join(' | '); } } }
      return { err, log: log.slice(-14), steps: log.length, acts, tally };
    }, [seed, STEPS]);
    total += r.steps; acts += r.acts; for (const k in r.tally) tally[k] = (tally[k] || 0) + r.tally[k];
    if (r.err || errs.length) failed = { seed, err: r.err || errs[0], log: r.log };
  }
  await browser.close();
  console.log(total + ' random steps over ' + (failed ? failed.seed - FIRST + 1 : SEEDS) + ' runs, ' + acts + ' acts of his accepted, ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s');
  console.log('   ' + Object.keys(tally).sort().map((k) => k + ' ' + tally[k]).join(' · '));
  if (failed) { console.log('\nNO-GO  seed ' + failed.seed + ': ' + failed.err + '\n   last steps:\n   ' + failed.log.join('\n   ')); process.exit(1); }
  console.log('\nGO: nothing lost, nothing changed by itself, the screen always said what the state said');
})().catch((e) => { console.error(e); process.exit(1); });
