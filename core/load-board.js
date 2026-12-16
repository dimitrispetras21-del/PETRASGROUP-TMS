// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// NATIONAL LOAD BOARD — the state and the acts, no DOM (global LoadBoard)
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// Ported from the approved prototype (docs/national-v5/load-board-2026-11-29/prototype.html, owner 30/11), whose
// behaviour the owner signed off on act by act; the build plan is BUILD-PROPOSAL.md in the same folder. The prototype
// kept state, acts and drawing in one closure. Here the state and the acts stand alone so node --test can hold them
// to the prototype's checks without a browser; modules/wn5_loads.js draws them and owns the gestures.
//
// Two layers that never mix (prototype, unchanged): what comes from OUTSIDE (the orders and their numbers, a truck the
// Weekly gives, a new order) and HIS OWN work (the frames and their lines, «δεν υπάρχουν», what is sent to the board).
// Only his own work is in the history. His work is a flat list of facts (mine()); an act is the few facts it changed,
// before → after. Undo applies «before», redo «after», and a write the base refused applies «before» of that act and of
// the later acts that were built on it (back()). Wave 2 sends the same before → after to POST /plan/loads/apply.
//
// The engine never touches the screen or a timer. The caller gives hooks:
//   render()        redraw the board (after an act, a step back or forward, a change from outside)
//   redraw()        redraw when the base said no: what he is typing or carrying must survive it
//   busy()          true while he carries or types: changes from outside wait until he lets go
//   write(p, done)  send act p; call done(true) when written, done(false) when the base refused it
//   status()        the «Γράφεται…» line may need to change (a write finished)
//   was(key)        the ids a load of the base had on this screen: one that comes back after a refused write is known again by them
//   error(err)      an act threw: the act is undone like a refused move, and the error is said (principle 1)
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
(function () {
'use strict';

const DN = ['Κυρ', 'Δευ', 'Τρι', 'Τετ', 'Πεμ', 'Παρ', 'Σαβ'], DNL = ['Κυριακή', 'Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο'];
/* one colour per order, for its spine, its mark and the end of its reference. Twelve, every one dark enough to be read as text on white (4.7:1 or
   more), in an order that keeps orders that follow each other far apart, also for eyes that confuse red with green (measured by
   docs/national-v5/load-board-2026-11-29/palette-check.js); no red and no amber among them: those two mean something on this board. The colour is
   never the only thing that tells orders apart: the end of the reference is always written, in that colour */
const PAL = ['#0B63CE', '#0B8043', '#B3267E', '#27378F', '#1F78B4', '#6B3FD4', '#7A1070', '#1B5E20', '#0A7F8C', '#8A2BA6', '#7A7300', '#4A5568'];

// Days are 'YYYY-MM-DD' strings of the Athens calendar (the caller gives «today»; the engine never reads the clock).
function dObj(iso) { const a = iso.split('-'); return new Date(+a[0], +a[1] - 1, +a[2]); }
function dShort(iso) { const d = dObj(iso); return DN[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1); }
function dLong(iso) { const d = dObj(iso); return DNL[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1); }
function dAdd(iso, k) { const d = dObj(iso); d.setDate(d.getDate() + k); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
function pals(n) { return n + (n === 1 ? ' παλέτα' : ' παλέτες'); }
/* 125 (owner 5/12, E6 / E8): what the international desk changed in a point, said on its line from the notice's data (plan_notices.data), never
   with a code. A notice from before 125 has no data: it says only what kind of change it was */
function num(x) { return x == null || x === '' || isNaN(+x) ? null : +x; }
/* each trip whose share changed (125 data.trucks, coordinator 6/12): «ΚΖΗ-1234 · Πέμ 10/12: 5 → 4». The truck as the sheet names it (plate, a
   partner by its plates, else its name) through PlainRef; a board load with no truck yet is «φορτίο» and its day */
function truckSay(t) { const who = t.plate || t.partner_plates || t.partner || '', pr = typeof PlainRef !== 'undefined' ? PlainRef : null;
  const lab = pr ? pr.trip({ plate: who, day: t.day }) : [who, t.day ? dShort(String(t.day).slice(0, 10)) : ''].filter(Boolean).join(' · ');
  return (who ? lab : 'φορτίο' + (lab ? ' ' + lab : '')) + ': ' + num(t.from) + ' → ' + num(t.to); }
function noteSay(n) { const d = (n && n.data) || {}, k = n && n.kind, a = num(d.from), b = num(d.to), cut = num(d.on_loads) || 0, st = num(d.struck) || 0;
  const tr = Array.isArray(d.trucks) && d.trucks.length ? ': ' + d.trucks.map(truckSay).join('; ') + '.' : null;
  if (k === 'vs_pallets_changed' && a != null && b != null) { const head = 'Τα διεθνή άλλαξαν τις παλέτες από ' + a + ' σε ' + b + '. ';
    // «φορτίο», not «φορτίο σου»: the trip the base names may be a board load or a Weekly truck (on_loads counts both). Since the coordinator's
    // (b) of 6/12 a lower count that changed no load writes no notice; «Κανένα φορτίο δεν άλλαξε» stays for the notices written before it
    if (b < a) return head + (cut > 0 ? (cut === 1 ? 'Μία βγήκε' : cut + ' βγήκαν') + ' από φορτίο' + (tr || '.') : 'Κανένα φορτίο δεν άλλαξε.');
    const one = b - a === 1, up = one ? 'Η μία παραπάνω ' : 'Οι ' + (b - a) + ' παραπάνω ';
    // the base puts more pallets on a truck only when nothing of the point waits (on_loads < 0), and keeps a struck count struck only when it cannot
    // split it (struck > 0)
    if (cut < 0) return head + up + (one ? 'μπήκε' : 'μπήκαν') + ' σε φορτίο' + (tr || '.');
    if (st > 0) return head + up + (one ? 'σημειώθηκε κι αυτή' : 'σημειώθηκαν κι αυτές') + ' «δεν υπάρχουν».';
    return head + up + (one ? 'περιμένει.' : 'περιμένουν.'); }
  return ({ vs_pallets_changed: 'Τα διεθνή άλλαξαν τις παλέτες.', vs_place_changed: 'Τα διεθνή άλλαξαν τον τόπο.', vs_day_moved: 'Τα διεθνή άλλαξαν την ημέρα.',
    vs_day_moved_kept: 'Τα διεθνή άλλαξαν την ημέρα.', vs_changed_after_execution: 'Τα διεθνή άλλαξαν την παραγγελία ενώ είχε ήδη εκτελεστεί.' }[k] || 'Τα διεθνή άλλαξαν την παραγγελία.'); }
/* E8: a point that left the national side has left his loads by itself (125 retire): n pallets out of k loads; `name` is the order in plain words
   (PlainRef). `why` is the base's: 'deleted' (the order or its point was deleted) or anything else (it changed so that it no longer goes through the
   hub: switch off, 0 pallets, moved to another order) - the words never claim a deletion that did not happen */
function leftSay(n, k, name, why) { return (why === 'deleted' ? 'Σβήστηκε στα διεθνή: ' : 'Άλλαξε στα διεθνή και βγήκε από τα εθνικά: ') + (name || 'μια παραγγελία') + '.'
  + (n > 0 ? ' ' + (n === 1 ? 'Μία παλέτα της βγήκε' : pals(n) + ' της βγήκαν') + ' από ' + (k > 1 ? k + ' φορτία' : 'φορτίο') + '.' : ''); }
/* «8», «830», «8:30», «8.30», «8-10»: as he would jot it. Anything else is refused (null), never guessed; '' = no hour */
function hour1(v) { const m = /^(\d{1,2})(?:[:.]?(\d{2}))?$/.exec(v); if (!m) return null; const h = +m[1], mi = m[2] ? +m[2] : 0; if (h > 23 || mi > 59) return null; return (h < 10 ? '0' : '') + h + ':' + (mi < 10 ? '0' : '') + mi; }
function hourOf(v) { v = String(v == null ? '' : v).replace(/\s+/g, ''); if (!v) return ''; const a = v.split(/[-–]/); if (a.length > 2) return null; const x = hour1(a[0]), y = a.length === 2 ? hour1(a[1]) : ''; return x === null || y === null ? null : y ? x + '–' + y : x; }
/* the sheet for the driver and the ramp is written in capitals without accents, as he writes it */
function caps(s) { return String(s).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }

function create(hooks) {
  const H = Object.assign({ render() {}, redraw() {}, busy() { return false; }, write(p, done) { done(true); }, status() {}, was() { return []; }, error() {} }, hooks || {});
  const CAP = H.cap || 33;
  let S = { kind: 'A', orders: [], frames: [], open: true }, ui = null;
  // render flags the engine sets and the drawing reads: a line that has just come into a frame; what was all placed at the last drawing; no motion
  const V = { fresh1: {}, prevDone: {}, quiet: false };
  /* ids never come from the state he can go back to: one counter for the whole session, so a step back can never hand out an id that is taken */
  let SEQ = 1; function nid(p) { return p + (SEQ++); }
  function freshUi(today, arrive) {
    return { moves: 0, undo: [], redo: [], pending: [], ext: [], msg: '', alerts: [], allAlerts: false, ack: {}, locOpen: false, noOpen: false, past: false, kept: {}, stk: {},
      hmem: {}, info: false, note: '', today: today, outOpen: false, arrive: (arrive || []).slice(), sel: {}, cur: null, last: null,
      // 125: the base's unread notices - by point (notes: point db id → [notice]) and the deleted orders that left his loads (left: [{id, text}]).
      // Outside his history like every other fact from outside; `read` = the ids he has marked, kept out until a read no longer has them
      notes: {}, left: [], read: {},
      // 126: a line without an order that the base holds is a point of its own (shipments.unordered). key → its point id, for this opening
      // only and outside his history: a step back that brings the line back after the base deleted the point sends it as a new line
      fdb: {} };
  }
  ui = freshUi('1970-01-01');

  /* an order carries its whole reference; `ref` is the end of it (the last four), the way he writes it on every line of his sheet */
  /* the base's own ids ride along, never shown (wave 2): an order's `db` = its key in the read, a shipment's `db` = its point id. A point the
     dispatcher struck out comes with its count (`gone`), so the board opens exactly as he left it */
  function makeShip(x) { const m = x[4] || {}; return { id: nid('s'), place: x[0], n: x[1], from: x[2] || '', arr: x[3] || '', was: 0, gone: m.gone || 0, db: m.db == null ? null : m.db, tot: m.tot }; }
  function makeOrder(kind, full, day, ships, off, db) { const ref = String(full).slice(-4);
    return { id: nid('o'), kind: kind, full: String(full), ref: ref, day: day, sent: !off, col: S.orders.filter((o) => o.kind === kind).length % PAL.length,
      ships: ships.map(makeShip), db: db || null }; }
  function byDb(db) { for (let i = 0; i < S.orders.length; i++) for (let j = 0; j < S.orders[i].ships.length; j++) if (S.orders[i].ships[j].db === db) return S.orders[i].ships[j]; return null; }
  /* a load of the base: its lines name points by the base's id. A line whose point the read did not bring cannot be drawn: it is said, never
     dropped in silence (principle 1) */
  /* 126: a line of the base with no order behind it (x[3] = {free: place, loc}) is a free line again, under the key it already had on this
     sheet: a fresh read never renames what he is looking at or what his history names */
  function freeKey(db) { for (const k in ui.fdb) if (ui.fdb[k] === db) return k; const k = nid('x'); ui.fdb[k] = db; return k; }
  function frameItems(fr, lost) { const a = []; (fr.items || []).forEach((x) => { const m = x[3];
      if (m && m.free != null) { const it = { free: 1, key: freeKey(x[0]), place: String(m.free), n: x[1] }; if (m.loc != null) it.loc = m.loc; if (x[2]) it.h = x[2]; a.push(it); return; }
      const s = byDb(x[0]); if (!s) { lost.push(x[0]); return; } const it = { ship: s.id, n: x[1] }; if (x[2]) it.h = x[2]; a.push(it); }); return a; }
  function makeFrame(fr, lost) { return { id: nid('f'), kind: fr.kind, day: fr.day, items: frameItems(fr, lost), truck: fr.truck || null, local: !!fr.local, db: fr.key }; }
  function takeNotes(data) { const r = ui.read, notes = {}, sn = data.notes || {}; for (const k in sn) { const a = (sn[k] || []).filter((x) => !r[x.id]); if (a.length) notes[k] = a; }
    ui.notes = notes; ui.left = (data.left || []).filter((x) => !r[x.id]); }
  function notesOf(s) { return (s && s.db != null && ui.notes[s.db]) || []; }
  /* he has seen them: they leave the board now; the caller marks them in the base (POST /plan/notices/:id/read) and calls unread() for any that failed */
  function markRead(ids) { ids.forEach((id) => { ui.read[id] = 1; }); for (const k in ui.notes) { ui.notes[k] = ui.notes[k].filter((x) => !ui.read[x.id]); if (!ui.notes[k].length) delete ui.notes[k]; }
    ui.left = ui.left.filter((x) => !ui.read[x.id]); }
  function unread(ids) { ids.forEach((id) => { delete ui.read[id]; }); }
  function lostSay(lost) { if (lost.length) ui.alerts.push('Ένα φορτίο έχει γραμμή που ο πίνακας δεν βρίσκει (' + lost.length + '). Πες το στον Δημήτρη.'); }
  /* the board as it comes in: { kind, today, orders: [[kind, full reference, day, [[place, pallets, from, arrives, {db, gone}], …], notSent, {key}], …],
     frames: [{ key, kind, day, local, truck: [plate, driver] | null, items: [[point db id, pallets, hour], …] }], arrive } */
  /* 126 (owner 29/11, «θυμάται την τελευταία ώρα ανά τόπο»): the base's last hour per side and place; what he types afterwards replaces it */
  function takeHours(data) { const h = data.hours || {}; for (const k in h) if (h[k]) ui.hmem[k] = h[k]; }
  function load(data) { SEQ = 1; const open = S ? S.open : true, lost = []; ui = freshUi(data.today, data.arrive); S = { kind: data.kind || 'A', orders: [], frames: [], open: open }; takeNotes(data); takeHours(data);
    (data.orders || []).forEach((o) => S.orders.push(makeOrder(o[0], o[1], o[2], o[3], o[4], o[5]))); (data.frames || []).forEach((fr) => S.frames.push(makeFrame(fr, lost)));
    lostSay(lost); V.prevDone = {}; V.fresh1 = {}; H.render(); }

  function find(id) { for (let i = 0; i < S.orders.length; i++) for (let j = 0; j < S.orders[i].ships.length; j++) if (S.orders[i].ships[j].id === id) return { o: S.orders[i], s: S.orders[i].ships[j] }; return null; }
  function order(id) { return S.orders.filter((o) => o.id === id)[0] || null; }
  function placed(id) { let t = 0; S.frames.forEach((f) => { f.items.forEach((it) => { if (it.ship === id) t += it.n; }); }); return t; }
  /* «δεν υπάρχουν» is never more than what the order has left after what is in loads: if the order shrinks under it, it shrinks with it */
  function goneOf(s) { return Math.min(s.gone, Math.max(0, s.n - placed(s.id))); }
  /* what is still to be placed: what the order says, less what is in frames, less what he said does not exist. Below zero only when the order was made
     smaller from outside under loads he had built: the board says so, it never corrects it by itself (owner 29/11, −3/23) */
  function rest(id) { const s = find(id).s; return s.n - placed(id) - goneOf(s); }
  function frame(id) { return S.frames.filter((f) => f.id === id)[0] || null; }
  function keyOf(it) { return it.free ? it.key : it.ship; }
  function item(f, k) { return f.items.filter((x) => keyOf(x) === k)[0] || null; }
  function total(f) { return f.items.reduce((a, it) => a + it.n, 0); }
  /* an empty frame is gone, unless the Weekly already gave it a truck: that never vanishes (rule 6) */
  function prune() { S.frames = S.frames.filter((f) => f.items.length || f.truck); }
  /* what must always hold, whatever happened: no two things share an id, every line of a frame is whole pallets of something real and of its own kind,
     a shipment is in a frame once, and nothing of an order that is not on the board sits in a frame */
  function check() { const bad = [], seen = {};
    function once(id) { if (seen[id]) bad.push(id); seen[id] = 1; }      // two things with one id is the worst there is: a drop would land on the wrong one
    S.orders.forEach((o) => { once(o.id); o.ships.forEach((s) => { once(s.id); if (!(s.n >= 1) || s.gone < 0 || (!o.sent && placed(s.id) > 0)) bad.push(s.id); }); });
    S.frames.forEach((f) => { once(f.id); const in1 = {}; f.items.forEach((it) => { const k = keyOf(it), q = it.free ? null : find(it.ship); if (in1[k]) bad.push(k); in1[k] = 1; if (it.free) once(it.key);
      if (!(it.n >= 1) || it.n !== Math.round(it.n) || (!it.free && (!q || q.o.kind !== f.kind))) bad.push(k); }); }); return bad; }
  /* no act of his may ever put more of a shipment into loads than the order has; only a change from outside can leave it so */
  function overs() { const m = {}; S.orders.forEach((o) => { o.ships.forEach((s) => { const v = placed(s.id) - s.n; if (v > 0) m[s.id] = v; }); }); return m; }
  function worse(o0) { const o1 = overs(); for (const k in o1) if (o1[k] > (o0[k] || 0)) return true; return false; }

  /* his own work as a flat list of facts, and an act as the few facts it changed (before → after) */
  function mine() { const m = {};
    S.frames.forEach((f) => { m['F:' + f.id] = JSON.stringify([f.kind, f.day, f.items, f.local ? 1 : 0]); });
    S.orders.forEach((o) => { m['T:' + o.id] = o.sent ? '1' : '0'; o.ships.forEach((s) => { if (s.gone) m['G:' + s.id] = String(s.gone); }); }); return m; }
  function diff(a, b) { const p = { b: {}, a: {} }; let k; for (k in a) if (a[k] !== b[k]) { p.b[k] = a[k]; p.a[k] = k in b ? b[k] : null; } for (k in b) if (!(k in a)) { p.b[k] = null; p.a[k] = b[k]; } return p; }
  function apply(side) { const went = []; Object.keys(side).forEach((k) => { const v = side[k], id = k.slice(2), t = k.charAt(0);
      if (t === 'F') { let f = frame(id);
        if (v === null) { if (f) { if (f.truck) { f.items = []; f.local = false; } else S.frames.splice(S.frames.indexOf(f), 1); } return; }
        const x = JSON.parse(v); if (!f) { f = { id: id, truck: null }; S.frames.push(f); }
        // a step back or forward (or a write that failed) may take a load that has a truck to another day: it is his own earlier work, so it is not
        // refused (moves after the fact are allowed, owner 15/11); it is said, with the plate
        if (f.truck && f.day && f.day !== x[1]) went.push('Το φορτίο του ' + f.truck[0] + ' πήγε ' + dLong(x[1]) + '.');
        // E8: a line of an order deleted outside never comes back with a step back or forward (the base took it out and would refuse it)
        f.kind = x[0]; f.day = x[1]; f.local = !!x[3]; f.items = x[2].filter((it) => { if (it.free) return true; const q = find(it.ship); return !!q && !q.o.del; }); }
      else if (t === 'G') { const q = find(id); if (q) q.s.gone = v === null ? 0 : +v; }
      else { const o = order(id); if (o) o.sent = v === '1'; } });
    S.frames.sort((a, b) => +a.id.slice(1) - +b.id.slice(1)); prune(); return went; }
  /* what an act touched: its frames, and every shipment in them. Two acts that share none of these do not depend on each other */
  function touch(p) { const t = {}; [p.b, p.a].forEach((side) => { Object.keys(side).forEach((k) => { const v = side[k], c = k.charAt(0); t[k] = 1;
      if (c === 'F' && v) JSON.parse(v)[2].forEach((it) => { t['S:' + keyOf(it)] = 1; });
      else if (c === 'G') t['S:' + k.slice(2)] = 1;
      else if (c === 'T') { const o = order(k.slice(2)); if (o) o.ships.forEach((s) => { t['S:' + s.id] = 1; }); } }); }); return t; }

  /* acts: immediate, checked, and each one can be taken back by itself */
  function say(t, info) { ui.msg = t || ''; ui.info = !!info; }
  function note(t) { ui.note = ui.note ? ui.note + ' ' + t : t; }
  function seenState() { const m = {}; S.orders.forEach((o) => { o.ships.forEach((s) => { if (s.was) m[s.id] = placed(s.id) + '|' + s.gone; }); }); return m; }
  /* `what` names the act in plain words, for the moment the base says no */
  function act(fn, what) { const before = mine(), snap = JSON.stringify(S), o0 = overs(), s0 = seenState(); let r, threw = false;
    // a move that cannot be made leaves everything exactly as it was. The prototype swallowed a throw here; a throw is a bug, not a refusal,
    // so it goes back the same way AND is said (principle 1: what does not happen must be heard)
    try { r = fn(); } catch (err) { r = false; threw = true; H.error(err); }
    if (r !== false) prune();
    if (r === false || check().length || worse(o0)) { S = JSON.parse(snap); ui.note = ''; if (threw) H.render(); return false; }      // a refusal draws nothing new; a throw must be seen at once
    const p = diff(before, mine()); if (!Object.keys(p.a).length) { ui.note = ''; return false; }
    p.l = what || ''; p.k = S.kind; p.t = touch(p);
    keep(p); const s1 = seenState(); for (const sk in s1) if (s1[sk] !== s0[sk]) ui.ack[sk] = find(sk).s.n;      // he has just worked on that shipment as it now is: its «!» has done its job
    ui.undo.push(p); ui.redo = []; ui.moves++; say(ui.note, true); ui.note = ''; write(p); H.render(); return true; }
  /* every act is a write to the base. It is on the screen at once; if the base says no, back() */
  function write(p) { const my = ui; p.t0 = Date.now(); ui.pending.push(p);
    H.write(p, (ok, why) => { if (ui !== my) return; const i = ui.pending.indexOf(p); if (i >= 0) ui.pending.splice(i, 1); if (!ok && !p.dead) { if (p.src) { if (!p.src.dead) stepBack(p, why); } else back(p, why); } H.status(); flushExt(); }); }
  /* the base said no to one act: that act goes back, and with it only the later acts that were built on it (same frame, same shipment). Everything
     else he did in the meantime stays; what he is carrying or typing stays in his hand; and the board names all that went back */
  /* p is marked dead even when he had already taken it back: the base never held it, so a step of it the base refuses (its undo, expecting
     what never came) is not news, and saying «the undo was not written» would name an act that never happened */
  function back(p, why) { const i = ui.undo.indexOf(p), t = {}; let went = [], out = []; p.dead = 1; for (const k in p.t) t[k] = 1;
    function dep(q) { if (!Object.keys(q.t).some((x) => t[x])) return false; for (const x in q.t) t[x] = 1; return true; }
    if (i >= 0) { out = [p]; ui.undo.slice(i + 1).forEach((q) => { if (dep(q)) out.push(q); });
      out.slice().reverse().forEach((q) => { went = went.concat(apply(q.b)); keep(q); q.dead = 1; ui.undo.splice(ui.undo.indexOf(q), 1); }); ui.moves -= out.length; }
    // what he had taken back and could bring forward again: only what was built on the failed act is gone; anything else can still come forward
    const chron = ui.redo.slice().reverse(), at = chron.indexOf(p), drop = []; chron.forEach((q, n) => { if (q === p || (n > at && dep(q))) drop.push(q); });
    ui.redo = ui.redo.filter((q) => drop.indexOf(q) < 0);
    if (!out.length) { H.render(); return; }      // he had already taken that act back himself: nothing on the board goes back, so nothing is said
    const names = out.map((q) => q.l).filter(Boolean);
    // this notice is not replaced by his next move: it stays until he closes it. With a slow line he is already doing the next thing when it comes
    ui.alerts.push('Δεν γράφτηκ' + (names.length > 1 ? 'αν ' + names.length + ' κινήσεις: ' : 'ε: ') + names.join(' · ') + '. ' + (names.length > 1 ? 'Γύρισαν' : 'Γύρισε') + ' όπως ήταν.' + (why ? ' ' + why : '') + (went.length ? ' ' + went.join(' ') : '')); H.redraw(); }
  /* a step back or forward gives him his own earlier work. If an order shrank in the meantime that may be more than it now has: it is not refused, it is said */
  function stepped(o0, went) { const o1 = overs(), names = []; for (const k in o1) if (o1[k] > (o0[k] || 0)) names.push(nameOf(k) + ' (' + o1[k] + ' παραπάνω)');
    say((went || []).concat(names.length ? ['Στο μεταξύ η παραγγελία μίκρυνε: τα φορτία έχουν τώρα περισσότερες από όσες λέει. ' + names.join(' · ') + '.'] : []).join(' '), true); }
  /* a step back or forward is a write of its own (BUILD-PROPOSAL §4: «the undo sends after → before»): the screen moves at once, the base is told
     what changed and what the screen showed before it. Without the write the base would keep the act and the next read would bring it back */
  function undo() { const p = ui.undo.pop(); if (!p) return; const o0 = overs(), went = apply(p.b); keep(p); ui.redo.push(p); S.kind = p.k; ui.moves--; stepped(o0, went); step(p, false); H.render(); }
  function redo() { const p = ui.redo.pop(); if (!p) return; const o0 = overs(), went = apply(p.a); keep(p); ui.undo.push(p); S.kind = p.k; ui.moves++; stepped(o0, went); step(p, true); H.render(); }
  function step(p, fwd) { write({ b: fwd ? p.b : p.a, a: fwd ? p.a : p.b, t: p.t, k: p.k, l: (fwd ? 'ξανά: ' : 'αναίρεση: ') + (p.l || ''), src: p, fwd: fwd }); }
  /* the base said no to a step. While that act is still where the step left it (top of its stack), it simply goes back: the screen shows what the
     base holds and the act returns to the stack it came from. If he has done more since, putting it back would break the history he built on top
     of it: nothing on the screen moves, it is said, and the next read of the base (wn5_loads, after every write) shows what the base kept */
  function stepBack(q, why) { const p = q.src, from = q.fwd ? ui.undo : ui.redo, to = q.fwd ? ui.redo : ui.undo, top = from.length && from[from.length - 1] === p;
    let went = [];
    if (top) { from.pop(); to.push(p); went = apply(q.b); keep(p); ui.moves += q.fwd ? -1 : 1; S.kind = p.k; }
    ui.alerts.push('Δεν γράφτηκε: ' + q.l + '.' + (top ? ' Γύρισε όπως ήταν.' : ' Ο πίνακας ξαναδιαβάζει τη βάση.') + (why ? ' ' + why : '') + (went.length ? ' ' + went.join(' ') : '')); H.redraw(); }
  function nameOf(id) { const q = find(id); return q ? q.s.place + ' -' + q.o.ref : ''; }
  /* into a frame: more of a shipment that is already there adds to its line; otherwise a new line, where he dropped it (or at the end).
     An hour he noted travels with its line; it never replaces one that is already there */
  function addTo(f, id, n, at, h) { let it = item(f, id); V.fresh1[f.id + '|' + id] = 1; if (it) { it.n += n; if (h && !it.h) it.h = h; return false; } it = { ship: id, n: n }; if (h) it.h = h;
    if (at == null || at >= f.items.length) f.items.push(it); else f.items.splice(at, 0, it); return true; }
  /* allowed (some loads are written after the fact, owner 15/11), and said */
  function past(day) { if (day < ui.today) note('Η ' + dLong(day) + ' έχει περάσει: το φορτίο γράφτηκε εκεί.'); }
  /* where a drop lands: an existing frame, or a new one on a day (the day he dropped on, else the day of the order it comes from) */
  function target(t, kind, day0) { if (t.frame) return frame(t.frame); const f = { id: nid('f'), kind: kind, day: t.day || day0, items: [], truck: null, local: false }; S.frames.push(f); past(f.day); return f; }
  /* shipments from the left into a frame: all that is left of each. With `fit` (dropped on the head of a load that cannot take it all): only what
     fits, in the order they stand on the left */
  function put(ids, t) { ids = ids.filter((id) => find(id) && !find(id).o.del && rest(id) > 0); if (!ids.length) return false;
    const q0 = find(ids[0]), sum = ids.reduce((a, id) => a + rest(id), 0), whole = ids.length > 1 && ids.every((id) => find(id).o === q0.o) && q0.o.ships.every((s) => rest(s.id) <= 0 || ids.indexOf(s.id) >= 0);
    const what = ids.length === 1 ? nameOf(ids[0]) : whole ? 'όλο το -' + q0.o.ref : ids.length + ' γραμμές, ' + pals(sum); let full = false;
    const ok = act(() => { const f = target(t, q0.o.kind, q0.o.day); if (!f) return false; S.kind = f.kind;      // what he just did is always on the tab he is looking at
      // on the head of a load: judged NOW, against the board as it is at the drop (an order may have grown while he carried)
      let room = CAP - total(f), at = t.at, took = 0; const fit = !!t.fit || (!!t.head && sum > room);
      ids.forEach((id) => { const r = rest(id); let n = r;
        if (fit) { if (r > room) { if (took || room < 1) return; n = room; } room -= n; }      // whole lines while they fit; a line is cut only when it is the first thing that goes in
        took += n; if (addTo(f, id, n, at) && at != null) at++; });
      if (!took) { full = fit; return false; } ids.forEach((id) => { if (rest(id) <= 0) delete ui.sel[id]; }); }, what);      // what did not go in stays picked
    if (!ok && full) { say('Το φορτίο είναι γεμάτο: δεν μπήκε τίποτα.', true); H.render(); }
    return ok; }
  /* a load that already has a truck changes day: allowed, and said at once */
  function moved(f, day) { if (f && f.truck) note('Το φορτίο του ' + f.truck[0] + ' πήγε ' + dLong(day) + '.'); past(day); }
  /* a line of a frame: to another place among the stops of its own frame, to another frame, to a new one on some day, or back to the left */
  function moveItem(fromId, k, t) { const a0 = frame(fromId), it0 = a0 && item(a0, k); if (!it0) return false; const what = it0.free ? it0.place : nameOf(it0.ship); let full = false;
    const ok = act(() => { const a = frame(fromId), it = item(a, k), i = a.items.indexOf(it); S.kind = a.kind;
      if (t.frame === fromId) { if (t.at == null) return false; const to = t.at > i ? t.at - 1 : t.at; if (to === i) return false; a.items.splice(i, 1); a.items.splice(to, 0, it); return; }      // the order of the stops
      // a line with no order behind it (never had one, or its order was deleted outside) has nowhere to go back to: a drop on the left never loses
      // it; only its own × deletes it
      if (t.left) { if ((it.free || find(it.ship).o.del) && !t.del) return false; a.items.splice(i, 1); return; }
      // the only line of a frame, to another day: the frame itself goes there. Not when the Weekly gave it a truck: then the truck stays on its day
      // and a new load starts there
      if (!t.frame && a.items.length === 1 && !a.truck) { if ((t.day || a.day) === a.day) return false; a.day = t.day; past(t.day); return; }
      let b = t.frame ? frame(t.frame) : null, n = it.n; if (t.frame && !b) return false;
      // on the head of a load, judged at the drop: only what fits moves, the rest stays where it was
      if (b && (t.fit || (t.head && it.n > CAP - total(b)))) { n = Math.min(it.n, CAP - total(b)); if (n < 1) { full = true; return false; } }
      const all = n === it.n; if (all) a.items.splice(i, 1); else it.n -= n;
      if (!b) { b = target(t, a.kind, a.day); if (!b) return false; }
      if (it.free) { const x = all ? it : freeIt(it.place, n, it.loc); if (!all && it.h) x.h = it.h; if (t.at == null || t.at >= b.items.length) b.items.push(x); else b.items.splice(t.at, 0, x); } else addTo(b, it.ship, n, t.at, it.h); },
      what + (t.frame === fromId ? ', σειρά' : t.del ? ', σβήσιμο' : ''));
    if (!ok && full) { say('Το φορτίο είναι γεμάτο: δεν μπήκε τίποτα.', true); H.render(); }
    return ok; }
  /* part of a shipment: the number on a line of a frame is typed; what is left stays on the left, in ink. More than there is = all of it, and it says
     how many that is. A line whose order is gone has nothing to take more from: the board says that, not what the order used to have */
  function setQty(fid, k, n) { const f0 = frame(fid), it0 = f0 && item(f0, k); if (!it0 || !(n >= 1) || n !== Math.round(n)) return false; let msg = '';
    if (!it0.free) { const gone0 = find(it0.ship).o.del, max = it0.n + (gone0 ? 0 : Math.max(0, rest(it0.ship))); if (n > max) { n = max; msg = gone0 ? 'Η παραγγελία του ' + nameOf(it0.ship) + ' σβήστηκε: ο αριθμός της γραμμής μόνο μικραίνει.' : 'Το ' + nameOf(it0.ship) + ' έχει ' + pals(find(it0.ship).s.n) + '.'; } }
    if (n === it0.n) { if (!msg) return false; say(msg, true); H.render(); return true; }
    ui.note = msg; return act(() => { const f = frame(fid), it = f && item(f, k); if (!it) return false; it.n = n; }, (it0.free ? it0.place : nameOf(it0.ship)) + ' → ' + n); }
  function setDay(fid, day) { const f0 = frame(fid); return act(() => { const f = frame(fid); if (!f || f.day === day) return false; f.day = day; moved(f, day); }, f0 ? 'φορτίο ' + dShort(f0.day) + ' → ' + dShort(day) : ''); }
  /* «να πάει σε τοπικό» (owner 30/11): a load is given to the local driver. It is said on the load and in the text for the driver */
  function setLocal(fid, on) { return act(() => { const f = frame(fid); if (!f || !!f.local === !!on) return false; f.local = !!on; }, on ? 'φορτίο σε τοπικό' : 'φορτίο όχι τοπικό'); }
  /* hours (owner 29/11: «ώρες αλλάζουν. Δίνουμε απλά δυνατότητα να σημειώσει ώρες. Όχι δεσμευτικό ή υποχρεωτικό»): a note on a line of a load and
     nothing more. It is never asked for, it stops nothing and no rule reads it (rule 10). The board remembers the last hour he wrote for a place */
  function placeOf(it) { return it.free ? it.place : find(it.ship).s.place; }
  function hkey(f, it) { return f.kind + '|' + placeOf(it).toLowerCase(); }
  function hint(f, it) { return ui.hmem[hkey(f, it)] || ''; }
  function setHour(fid, k, text) { const h = hourOf(text), f0 = frame(fid), it0 = f0 && item(f0, k); if (!it0 || h === null || (it0.h || '') === h) return false;
    return act(() => { const f = frame(fid), it = f && item(f, k); if (!it) return false; if (h) { it.h = h; ui.hmem[hkey(f, it)] = h; } else delete it.h; }, placeOf(it0) + (h ? ', ώρα ' + h : ', χωρίς ώρα')); }
  /* «πρώτα φορτίο, μετά παραγγελία» (owner 29/11): a load opened by typing a place and a number has no order. It says so («!») and it is counted
     («Χωρίς παραγγελία N») for as long as it has none, even after its load has left the board (rule 9). It gets its order from its own «—»: tied to an
     order that waits on the left (the same place first), or made a new order. Tied, it takes as many pallets as the order still has; what is over
     stays a line without an order */
  /* `loc` = the place's id in the catalogue (126: the base makes the point there); the board that types a place it cannot name gives none */
  function freeIt(place, n, loc) { const it = { free: 1, key: nid('x'), place: place, n: n }; if (loc != null) it.loc = loc; return it; }
  function addFreeDay(day, place, n, loc) { return act(() => { const f = target({ day: day }, S.kind, day); if (!f) return false; f.items.push(freeIt(place, n, loc)); }, place + ' ' + n + ', νέο φορτίο ' + dShort(day)); }
  function addFree(fid, place, n, loc) { return act(() => { const f = frame(fid); if (!f) return false; f.items.push(freeIt(place, n, loc)); }, place + ' ' + n); }
  function loose() { const a = []; S.frames.forEach((f) => { f.items.forEach((it) => { if (it.free || find(it.ship).o.del) a.push({ f: f, it: it }); }); }); return a.sort((x, y) => (x.f.day < y.f.day ? -1 : x.f.day > y.f.day ? 1 : 0)); }
  function cands(fid, key) { const f = frame(fid), it = f && item(f, key), a = []; if (!it || !it.free) return a; const pl = it.place.toLowerCase();
    S.orders.forEach((o) => { if (o.kind === f.kind && o.sent && !o.del) o.ships.forEach((s) => { if (rest(s.id) > 0) a.push({ o: o, s: s, same: s.place.toLowerCase() === pl ? 0 : 1 }); }); });
    return a.sort((x, y) => x.same - y.same || (x.o.day < y.o.day ? -1 : x.o.day > y.o.day ? 1 : 0)); }
  function linkFree(fid, key, sid) { const f0 = frame(fid), it0 = f0 && item(f0, key), q0 = find(sid); if (!it0 || !it0.free || !q0 || q0.o.del || !q0.o.sent || q0.o.kind !== f0.kind || !(rest(sid) > 0)) return false;
    return act(() => { const f = frame(fid), it = item(f, key), i = f.items.indexOf(it), m = Math.min(it.n, rest(sid)), ex = item(f, sid); S.kind = f.kind;
      if (m < it.n) { it.n -= m; note('Το -' + q0.o.ref + ' είχε ' + pals(m) + ' να περιμένουν: δέθηκαν αυτές, ' + (it.n === 1 ? 'μία μένει' : it.n + ' μένουν') + ' χωρίς παραγγελία.'); } else f.items.splice(i, 1);
      if (ex) { ex.n += m; if (it.h && !ex.h) ex.h = it.h; } else { const x = { ship: sid, n: m }; if (it.h) x.h = it.h; f.items.splice(i, 0, x); } V.fresh1[f.id + '|' + sid] = 1; delete ui.sel[sid]; }, it0.place + ' → -' + q0.o.ref); }
  /* the order itself is written by the order form, where the client and the money are: for the board it is a fact from outside, so no step back here
     takes it away (a step back unties the line; the order goes on waiting on the left). Until wave 4 the reference stands for that form */
  function orderFromFree(fid, key, ref) { const f0 = frame(fid), it0 = f0 && item(f0, key); ref = String(ref == null ? '' : ref).trim(); if (!it0 || !it0.free || !/^[0-9A-Za-z][0-9A-Za-z\-/]{2,19}$/.test(ref)) return false;
    if (S.orders.some((o) => o.full === ref && !o.del)) { say('Υπάρχει ήδη παραγγελία ' + ref + ': δέσε τη γραμμή με εκείνη.', true); return false; }
    const o = makeOrder(f0.kind, ref, f0.day, [[it0.place, it0.n]]); S.orders.push(o); return linkFree(fid, key, o.ships[0].id) ? o.id : false; }
  /* «αν επιλέξω τοπικό, θα μένει στον πίνακα, και θα εμφανίζεται και στη λίστα με τα τοπικά. από τη λίστα φεύγουν μόνο όσα έχουν γίνει» (owner 30/11) */
  function locals() { return S.frames.filter((f) => f.local && f.day >= ui.today).sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : +a.id.slice(1) - +b.id.slice(1))); }
  /* what is on the board (owner 30/11): a load stays until its day has passed, then it leaves by itself. «Done» is read from the clock, never written
     (rule 7). One quiet door («Περασμένα») brings back everything that left, to be corrected after the fact */
  function asks(f) { return f.items.some((it) => it.free || find(it.ship).o.del || rest(it.ship) < 0); }
  function showF(f) { return f.day >= ui.today || ui.past || ui.kept[f.id] === ui.today; }
  function showO(o) { if (o.del) return false; return o.day >= ui.today || ui.past || ui.kept[o.id] === ui.today || o.ships.some((s) => rest(s.id) > 0); }
  /* «απόθεμα» (owner 30/11): what was sent here for a day that has passed and never went into a load stands in ONE card on top of the left column. A
     line he loads from there keeps its place, faint, until he closes «Περασμένα» or the day ends (ui.stk), so nothing jumps under his hand */
  function stays(s) { return rest(s.id) > 0 || ui.stk[s.id] === ui.today; }
  function inStock(o) { return o.day < ui.today && o.ships.some(stays); }
  function showS(o, s) { return !inStock(o) || ui.past || stays(s) || rest(s.id) < 0 || !!(s.was && ui.ack[s.id] !== s.n) || notesOf(s).length > 0; }
  /* 125: a note from the international desk asks like a change he has not seen, also on a line that is away («Περασμένα» closed) */
  function awayAsks(kind) { if (ui.past) return false; const said = (s) => (s.was && ui.ack[s.id] !== s.n) || notesOf(s).length > 0;
    return S.frames.some((f) => f.kind === kind && !showF(f) && (asks(f) || f.items.some((it) => { if (it.free) return false; const q = find(it.ship); return !!q && notesOf(q.s).length > 0; })))
      || S.orders.some((o) => o.kind === kind && o.sent && !o.del && !showO(o) && o.ships.some(said)); }
  function gone(kind) { const was = ui.past; ui.past = false; const n = S.frames.filter((f) => f.kind === kind && !showF(f)).length + (S.orders.some((o) => o.kind === kind && o.sent && !o.del && !showO(o)) ? 0.5 : 0); ui.past = was; return n; }
  function keep(p) { if (ui.past) return; [p.b, p.a].forEach((side) => { Object.keys(side).forEach((k) => { const id = k.slice(2), c = k.charAt(0); let f, q, o;
      if (c === 'F') { f = frame(id); if (f && f.day < ui.today) ui.kept[f.id] = ui.today; const v = side[k]; if (v) JSON.parse(v)[2].forEach((it) => { q = it.free ? null : find(it.ship); if (q && q.o.day < ui.today) ui.kept[q.o.id] = ui.today; }); }
      else if (c === 'G') { q = find(id); if (q && q.o.day < ui.today) ui.kept[q.o.id] = ui.today; }
      else { o = order(id); if (o && o.day < ui.today) ui.kept[o.id] = ui.today; } }); }); }
  function untouched(o) { return o.ships.every((s) => placed(s.id) === 0 && !s.gone); }
  /* only what he sends is on the board. An order goes back out only while nothing of it is in a frame */
  function send(id) { const o0 = order(id); return act(() => { const o = order(id); if (!o || o.sent || o.del) return false; o.sent = true; }, o0 ? 'το -' + o0.ref + ' στον πίνακα' : ''); }
  function unsend(id) { const o0 = order(id); return act(() => { const o = order(id); if (!o || !o.sent || o.del || !untouched(o)) return false; o.sent = false; }, o0 ? 'το -' + o0.ref + ' εκτός πίνακα' : ''); }
  /* «these do not exist»: what is left of a shipment was never loaded. An explicit act of his; the board never does it by itself. And the way back */
  function strike(id) { return act(() => { const q = find(id), r = q && !q.o.del ? rest(id) : 0; if (!(r > 0)) return false; q.s.gone += r; }, nameOf(id) + ', δεν υπάρχουν'); }
  function unstrike(id) { return act(() => { const q = find(id); if (!q || q.o.del || !q.s.gone) return false; q.s.gone = 0; }, nameOf(id) + ', υπάρχουν'); }
  /* «σωστό το φύλλο»: the load as he writes it himself, ready for the driver and the ramp: DAY, then LOCATION (-reference) pallets, then the total */
  function sheet(fid) { const f = frame(fid); if (!f) return ''; const rows = f.items.map((it) => { const h = it.h ? ' ' + it.h : ''; if (it.free) return caps(it.place) + h + '\t' + it.n; const q = find(it.ship);
      return caps(q.s.place) + ' (-' + q.o.ref + ')' + (q.s.from ? ' ↑ ' + caps(q.s.from) : '') + h + '\t' + it.n; });
    return caps(dLong(f.day)) + '\n' + rows.join('\n') + '\n\t' + total(f) + (f.local ? '\tΤΟΠΙΚΟ' : '') + (f.truck ? '\t' + f.truck[0] : ''); }

  /* what comes from outside. It changes the orders or gives a truck; it never touches his history, so no step back can undo it or move it.
     While he carries something or types, it waits: nothing moves under his hand, and nothing he is typing is written by it */
  function external(fn) { if (H.busy()) { ui.ext.push(fn); return; } fn(); H.render(); }
  function flushExt() { if (!ui || !ui.ext.length || H.busy()) return; ui.ext.splice(0).forEach((fn) => { fn(); }); H.render(); }
  /* an order changes under him: more pallets, or fewer. Nothing is corrected by the board: the line says what waits now (or how many too many are in
     loads) and what it was */
  function extChange(d, id) { let hit = id || null;
    if (!hit) S.frames.forEach((f) => { if (f.kind === S.kind) f.items.forEach((it) => { if (!hit && !it.free && !find(it.ship).s.was && !find(it.ship).o.del) hit = it.ship; }); });
    if (!hit) S.orders.forEach((o) => { if (o.kind === S.kind && o.sent && !o.del) o.ships.forEach((s) => { if (!hit && !s.was) hit = s.id; }); });
    if (hit) external(() => { const q = find(hit); if (!q || q.o.del) return; const n = Math.max(1, q.s.n + d); if (n === q.s.n) return; q.s.was = q.s.was || q.s.n; q.s.n = n; if (q.s.n === q.s.was) q.s.was = 0; });
    return hit; }
  /* an order is deleted outside (the prototype's and the rig's stand-in for what the base does). E8 (owner 5/12, «βγαίνει + ειδοποίηση»; before it
     rule 8 kept the pallets in his loads and asked him): its pallets leave his loads by themselves and the board says so once. The order stays in
     the state, only marked: his history still points at its shipments, so no step back or forward can ever fail on a line it cannot find */
  function extDelete(id) { let hit = id || null;
    if (!hit) S.orders.forEach((o) => { if (!hit && o.kind === S.kind && o.sent && !o.del && o.ships.some((s) => placed(s.id) > 0)) hit = o.id; });
    if (!hit) S.orders.forEach((o) => { if (!hit && o.kind === S.kind && o.sent && !o.del) hit = o.id; });
    if (hit) external(() => { const o = order(hit); let n = 0, k = 0; if (!o || o.del) return; o.del = true; const mineS = {}; o.ships.forEach((s) => { mineS[s.id] = 1; delete ui.sel[s.id]; if (ui.cur === s.id) ui.cur = null; });
      S.frames.forEach((f) => { const was = f.items.length; f.items = f.items.filter((it) => { if (it.free || !mineS[it.ship]) return true; n += it.n; return false; }); if (f.items.length < was) k++; });
      prune(); ui.alerts.push(leftSay(n, k, o.db && o.db.name, 'deleted')); });
    return hit; }
  /* the Weekly gives a truck [plate, driver] to a load that is written (never to one whose write is still on its way) */
  function extTruck(id, truck) { const wait = {}; ui.pending.forEach((p) => { for (const k in p.t) wait[k] = 1; });
    const f = id ? frame(id) : S.frames.filter((x) => x.kind === S.kind && !x.truck && !wait['F:' + x.id])[0]; if (!f || f.truck || wait['F:' + f.id] || !truck) return null; const fid = f.id;
    external(() => { const g = frame(fid); if (g) g.truck = truck; }); return fid; }
  /* a fresh read of the base (every 30″ and after each of his writes, owner 5/12 E11), laid over what he sees. It waits like any change from
     outside (never under his hand), and it never overwrites a fact one of his writes still carries: that write's answer decides it. Matched by
     the base's ids: orders by their key, points by theirs, loads by theirs. An order that left the read was planned elsewhere or deleted: with
     nothing of it in the base's loads (E8: a deleted order's pallets leave them in the base, and its notice says so) it simply goes; only with
     pallets still in a load of the base (a base before 125) does it stay, marked, as a deletion */
  function sync(data) { external(() => { reconcile(data); }); }
  function reconcile(data) { const pend = {}, lost = [], seenO = {}, seenF = {}, inBase = {}; ui.pending.forEach((p) => { for (const k in p.t) pend[k] = 1; });
    if (data.today) ui.today = data.today; takeNotes(data); takeHours(data);
    (data.frames || []).forEach((fr) => { (fr.items || []).forEach((x) => { inBase[x[0]] = 1; }); });
    // what of a point still sits in a load: a load of the base only when the base itself still has the point in one (a base before 125; E8
    // takes the pallets of a point that left out of the loads, and its notice says so), and a load the base does not have at all (never a
    // line left pointing at nothing). placed() alone would count the old copy of a base load that this read replaces below
    const held = (sh) => S.frames.reduce((t, f) => t + (f.db && !inBase[sh.db] ? 0 : f.items.reduce((u, it) => u + (it.ship === sh.id ? it.n : 0), 0)), 0);
    (data.orders || []).forEach((r) => { const key = r[5] && r[5].key; if (key == null) return; seenO[key] = 1; let o = S.orders.filter((x) => x.db && x.db.key === key)[0];
      if (!o) { S.orders.push(makeOrder(r[0], r[1], r[2], r[3], r[4], r[5])); return; }
      o.db = r[5]; o.day = r[2]; o.del = false; if (!pend['T:' + o.id]) o.sent = !r[4];
      const seenS = {}; r[3].forEach((x) => { const m = x[4] || {}; seenS[m.db] = 1; let sh = o.ships.filter((y) => y.db === m.db)[0];
        if (!sh) { o.ships.push(makeShip(x)); return; }
        sh.place = x[0]; sh.from = x[2] || ''; sh.arr = x[3] || '';
        if (pend['S:' + sh.id] || pend['G:' + sh.id]) return;
        // «the order changed» only when the order's own pallets did (tot): pallets the Weekly put on a truck leave the board's count without
        // the order changing, and the board must not say it did. A mark already there (an earlier change he has not seen) stays
        if (x[1] !== sh.n) { if (!(m.tot != null && m.tot === sh.tot)) sh.was = sh.was || sh.n; sh.n = x[1]; if (sh.n === sh.was) sh.was = 0; }
        sh.tot = m.tot;
        sh.gone = m.gone || 0; });
      o.ships = o.ships.filter((sh) => sh.db == null || seenS[sh.db] || held(sh) > 0 || pend['S:' + sh.id]); });
    S.orders = S.orders.filter((o) => { if (!o.db || seenO[o.db.key] || o.del) return true;
      if (pend['T:' + o.id] || o.ships.some((sh) => pend['S:' + sh.id])) return true;
      // (a load of his whose write is still on its way and holds a line of it is in pend 'S:' above - touch() - so that write's answer decides)
      const n = o.ships.reduce((a, sh) => a + held(sh), 0);
      o.ships.forEach((sh) => { delete ui.sel[sh.id]; if (ui.cur === sh.id) ui.cur = null; });
      if (!n) return false;
      o.del = true; ui.alerts.push('Η παραγγελία ' + ((o.db && o.db.name) || o.full) + ' δεν είναι πια στον πίνακα. ' + (n === 1 ? 'Μία παλέτα της μένει' : n + ' παλέτες της μένουν') + ' στα φορτία σου: οι γραμμές της έχουν το «!».'); return true; });
    (data.frames || []).forEach((fr) => { seenF[fr.key] = 1; let f = S.frames.filter((x) => x.db === fr.key)[0];
      // a load that left the screen whole comes back (a refused write, a step back) without its id: the base's load is that one, never a second.
      // While the act that took it off waits for its answer, the load stays off the screen
      if (!f) { const was = H.was(fr.key); if (was.some((id) => pend['F:' + id])) return;
        f = was.map(frame).filter(Boolean)[0]; if (!f) { S.frames.push(makeFrame(fr, lost)); return; } f.db = fr.key; }
      if (pend['F:' + f.id]) return;
      f.kind = fr.kind; f.day = fr.day; f.local = !!fr.local; f.truck = fr.truck || null; f.items = frameItems(fr, lost); });
    S.frames = S.frames.filter((f) => !f.db || seenF[f.db] || pend['F:' + f.id]);
    lostSay(lost); prune(); }
  /* a new order is never on the board by itself: it waits outside until he sends it */
  function extArrive(na) { na = na || ui.arrive.shift(); if (!na) return null; const o = makeOrder(na[0], na[1], na[2], na[3], true); external(() => { S.orders.push(o); }); return o.id; }

  function byDay(a, b) { return a.day < b.day ? -1 : a.day > b.day ? 1 : 0; }
  function shown(kind) { return S.orders.filter((o) => o.kind === kind && o.sent && showO(o)).sort(byDay); }
  /* the lines that still wait, in the order they are on the screen */
  function inkIds() { const a = []; shown(S.kind).forEach((o) => { o.ships.forEach((s) => { if (rest(s.id) > 0) a.push(s.id); }); }); return a; }
  function selIds() { return inkIds().filter((id) => ui.sel[id]); }
  /* the days of the formation: from today to the day after the last order sent here; before today, only the days that already have a load or still
     have something waiting (some loads are written after the fact: the day they belong to must be there to drop on) */
  function dayList(kind) { const a = ui.today, days = {}; let b = null;
    S.orders.forEach((o) => { if (o.kind !== kind || !o.sent || o.del) return; if (!b || o.day > b) b = o.day; if (o.day < a && o.ships.some((s) => rest(s.id) > 0)) days[o.day] = 1; });
    if (!b && !S.frames.some((f) => f.kind === kind)) return []; b = dAdd(b && b > a ? b : a, 1);
    S.frames.forEach((f) => { if (f.kind !== kind || !showF(f)) return; days[f.day] = 1; if (f.day > b) b = f.day; });
    for (let d = a; d <= b; d = dAdd(d, 1)) days[d] = 1; return Object.keys(days).sort(); }
  /* the days a load can be moved to by its calendar: a week back from today, to a week after the last day on the board; never a fixed week */
  function calDays(kind, own) { const m = {}; let last = ui.today, d; dayList(kind).forEach((x) => { m[x] = 1; if (x > last) last = x; }); for (d = dAdd(ui.today, -7); d <= dAdd(last, 7); d = dAdd(d, 1)) m[d] = 1; m[own] = 1; return Object.keys(m).sort(); }
  function waits(kind, day) { let t = 0; S.orders.forEach((o) => { if (o.kind === kind && o.sent && !o.del && (!day || o.day === day)) o.ships.forEach((s) => { t += Math.max(0, rest(s.id)); }); }); return t; }

  return {
    get S() { return S; }, get ui() { return ui; }, V: V, CAP: CAP, PAL: PAL,
    load, sync, byDb, find, order, placed, goneOf, rest, frame, keyOf, item, total, check, overs, mine, nameOf, placeOf, hint, untouched,
    say, put, moveItem, setQty, setDay, setLocal, setHour, addFreeDay, addFree, loose, cands, linkFree, orderFromFree, locals, asks,
    showF, showO, showS, stays, inStock, awayAsks, gone, send, unsend, strike, unstrike, sheet, undo, redo, notesOf, markRead, unread,
    external, flushExt, extChange, extDelete, extTruck, extArrive, shown, inkIds, selIds, dayList, calDays, waits, byDay
  };
}

const LoadBoard = Object.freeze({ create, PAL, dShort, dLong, dAdd, pals, hourOf, caps, noteSay, leftSay });
if (typeof module !== 'undefined') module.exports = LoadBoard; else window.LoadBoard = LoadBoard;
})();
