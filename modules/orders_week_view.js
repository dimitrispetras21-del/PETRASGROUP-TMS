// ═══════════════════════════════════════════════════════════════════════════
// VIEW — «Εβδομάδα» of the one «Παραγγελίες» page (modules/orders_hub.js)
//
// Owner 28/9/2026: «να βλέπω συγκεντρωτικά 1 φορά την εβδομάδα πολύ γρήγορα πόσα
// χρήματα έπιασε κάθε RT, συνολικοί τζίροι και αν έχουν όλα τιμολογηθεί».
// v4 (owner 13/10, Figma 1514:8013 — 1518:8013 at 1440, 1518:9099 at 1920,
// states sheet 1519:8013 §01–§12; DECISION_LOG «Παραγγελίες › Εβδομάδα v4»):
// one row = one RT in the mirrored form of Weekly v4
//   RT | ΕΞΑΓΩΓΗ διαδρομή · πελάτης · ΤΠΥ · ποσό ‖ ΑΝΑΘΕΣΗ · Σ RT ‖ ΕΙΣΑΓΩΓΗ (mirror)
// nationals in their own section in the same form (ΚΑΘΟΔΟΣ ‖ ΑΝΑΘΕΣΗ ‖ ΑΝΟΔΟΣ),
// and the money only once, in «Κατάσταση εβδομάδας» (an accounting statement,
// no hero number on top).
//
// Locked rules:
// - The week follows the WEEKLY: OrdersCommon.weekStartOf (export by delivery,
//   import and national by loading, Saturday–Friday). «Προς τιμολόγηση» buckets
//   with the same function and prints, per week, «Προς κοπή» (readySum) and
//   «Τιμολογημένες» (invSum): for one week those equal this view's «προς κοπή»
//   and «Τιμολογημένα» — except (a) national orders of Type «Veroia Switch»,
//   which this view excludes and that one does not (0 such rows, 13/10), and
//   (b) up to ~60 s while OrdersData's cached set lags a save. Since B0 (owner
//   21/10/2026: every order is invoiced from its registration) both hold every
//   non-cancelled order, so there is no «σε εξέλιξη» state any more: an order
//   on the road with a price is «προς κοπή» here and there alike.
// - An RT belongs to the week of its EXPORT leg's order (import-only RT → that
//   import's week). A leg whose order sits in ANOTHER week is shown grey with
//   «εβδ. d/m» and is NOT summed here: it is summed in its own week, where the RT
//   appears as a «guest» row. Every order is counted in exactly one week and in
//   exactly one row — Σ rows = the week's turnover.
// - Turnover = customer prices («Price»), NET, never VAT (owner 13/10). NO costs
//   and NO margins: the accountant sees this view, /costs/pnl is never called.
// - 0 € = no price (OrdersCommon.hasPrice, owner 13/10 (α)): «—», never 0,00,
//   never summed; the Σ that leaves one out carries «†».
// - Old national orders of Type «Veroia Switch» are shown but never invoiced
//   here (the international order carries the price — VS is never a national
//   sale): isVsNational() keeps them out of every total and count.
// - Invoicing words come from OrdersData.stateOf through totals()/rtInvoicing()
//   only — the next invoicing decision changes those, not the cells.
//
// Data: ORDERS + NATIONAL ORDERS over a window that covers the whole week strip
// (one request per table, bucketed client-side), /costs/rt?overlap=1 for the
// RTs (accountant has GET on rt — Worker COSTS_PERMS), OrdersData's invoicing
// set for the pallet-slip gate, and NATIONAL LOADS of the week's national
// orders + their «Matched Load» partners for the ΚΑΘΟΔΟΣ ↔ ΑΝΟΔΟΣ pair (owner
// 13/10: Matched Load, as Weekly National pairs — national RTs only exist from
// 5/10 and 034 builds them from matched_load anyway).
// RT legs point at the Postgres order id. The live ORDERS map exposes it twice,
// read-only: «Order ID» (computed → id) and «Order No» (the view's order_no
// alias, migration 019 — the Worker's own note says a label mapped to «id»
// once came back null, 7/9). pgIdOf reads «Order ID» and falls back to
// «Order No», so either one arriving is enough.
// Every failed read is a visible strip (§10), never an empty table or a 0.
// ═══════════════════════════════════════════════════════════════════════════
const OrdersWeekView = (() => {
  'use strict';

  const OC = () => OrdersCommon;   // resolved at call time (node tests set the global)
  const DAY_UP = ['ΚΥΡΙΑΚΗ', 'ΔΕΥΤΕΡΑ', 'ΤΡΙΤΗ', 'ΤΕΤΑΡΤΗ', 'ΠΕΜΠΤΗ', 'ΠΑΡΑΣΚΕΥΗ', 'ΣΑΒΒΑΤΟ'];
  const DAY_FULL = ['Κυριακή', 'Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο'];
  const DOW_SHORT = ['Κυρ', 'Δευ', 'Τρί', 'Τετ', 'Πέμ', 'Παρ', 'Σάβ'];
  const MONTHS_GEN = ['Ιανουαρίου', 'Φεβρουαρίου', 'Μαρτίου', 'Απριλίου', 'Μαΐου', 'Ιουνίου', 'Ιουλίου', 'Αυγούστου', 'Σεπτεμβρίου', 'Οκτωβρίου', 'Νοεμβρίου', 'Δεκεμβρίου'];
  const STRIP_BACK = 3, STRIP_FWD = 1;   // Figma: three weeks back, one ahead
  // §06: who unblocks — the verdict under the assignment and the summary line.
  // The price is the ONE block OrdersData.stateOf returns: the pallet slip has
  // not blocked since 20/10, a lot's pieces not since B0 (21/10).
  const REASON = { price: 'τιμή → owner/λογιστήριο' };
  const REASON_TPY = { price: 'τιμή' };

  // ══ Pure logic (node-tested in tests/orders-week-view.test.js) ═════════════

  const isSplitLeg = rec => {
    const p = (rec.fields || {})['Parent Order'];
    return Array.isArray(p) ? p.length > 0 : !!p;
  };
  // A stock piece (057) has no price: its lot carries the price and the one
  // invoice. This view reads its OWN ORDERS window (not OrdersData's set, where
  // pieces never enter), so it drops them itself — counted as an order they
  // would print «χωρίς τιμή» and lower every total. Its RT still shows the leg,
  // marked «στην παρτίδα #n». Data-based (not behind FEATURES.STOCK_LOTS).
  const isPiece = rec => typeof OrdersStock !== 'undefined' && OrdersStock.isPiece(rec.fields || {});
  // Decision 3 (owner 13/10): an old national order of Type «Veroia Switch» is a
  // leg of an international sale, never an invoice of its own. THE one test —
  // every total, count and cell asks this, so the rule cannot drift (0 such rows
  // measured 13/10; kept because nothing in the base forbids a new one).
  const isVsNational = rec => rec._type === 'natl' && (rec.fields || {})['Type'] === 'Veroia Switch';
  // Postgres id of an ORDERS record, as a string key (RT legs carry it as a number).
  function pgIdOf(rec) {
    const f = rec.fields || {};
    const v = f['Order ID'] != null && f['Order ID'] !== '' ? f['Order ID'] : f['Order No'];
    return v == null || v === '' ? null : String(v);
  }
  // The date the order would have WITHOUT a «Plan Week Start» move — through
  // OrdersCommon.weekDateOf itself, so the direction rule stays in one place.
  function naturalDateOf(rec) {
    const f = rec.fields || {};
    if (!f['Plan Week Start']) return OC().weekDateOf(rec);
    return OC().weekDateOf(Object.assign({}, rec, { fields: Object.assign({}, f, { 'Plan Week Start': null }) }));
  }
  // The day a row sits on (owner 3/11/2026, «και στην Εβδομάδα»): the Weekly's own rule, WI4.rowDt,
  // an international order's EARLIEST delivery (export) / loading (import) stop, from the week's stop
  // dates (load → stopDates). The WEEK stays OrdersCommon.weekDateOf's, the one «Προς τιμολόγηση»
  // totals by: an earliest stop in the week before keeps the order's own day here (the Weekly then
  // shows it a week earlier, the only place the two differ). Without stops: weekDateOf, as before.
  function rowDayOf(rec, stopDates) {
    const O = OC(), base = O.weekDateOf(rec), f = rec.fields || {};
    const e = stopDates && stopDates.get(rec.id);
    if (!e || !base || rec._type === 'natl' || f['Plan Week Start'] || typeof WI4 === 'undefined') return base;
    const dir = f['Direction'] === 'Import' ? 'import' : 'export';
    const d = O.ymd(WI4.rowDt(Object.assign({}, f, { _stopsL: e.L, _stopsD: e.D }), dir, typeof toLocalDate === 'function' ? toLocalDate : undefined));
    return d && O.weekStartOfYmd(d) === O.weekStartOfYmd(base) ? d : base;
  }
  // §09: moved by hand into this week (the import shift writes Plan Week Start).
  const isMovedInto = (rec, week) => !!(rec && (rec.fields || {})['Plan Week Start'])
    && OC().weekStartOfYmd(naturalDateOf(rec)) !== week;

  // The ORDERS window of the strip. Same windows as the Weekly boards: exports
  // by delivery OR loading (the exact cut is client-side, so an export without a
  // delivery date is never lost), imports by loading — plus any order whose
  // «Plan Week Start» falls in the window: an order moved INTO a week (§09) can
  // have dates far from it and would otherwise never be read.
  function ordersFormula(from, to) {
    const inRange = lbl => `IS_AFTER({${lbl}},'${from}'),IS_BEFORE({${lbl}},'${to}')`;
    return `AND({Type}='International',OR(AND({Direction}='Export',${inRange('Delivery DateTime')}),AND({Direction}='Export',${inRange('Loading DateTime')}),AND({Direction}='Import',${inRange('Loading DateTime')}),AND(${inRange('Plan Week Start')})))`;
  }

  // Five Saturdays: the selected week in the 4th slot, like the Figma strip.
  function stripWeeks(sel) {
    const out = [];
    for (let k = -STRIP_BACK; k <= STRIP_FWD; k++) out.push(OC().addDays(sel, 7 * k));
    return out;
  }

  // Money of a set of orders. `stateOf(rec)` → OrdersData.stateOf shape.
  // Reconciles by construction: sum (priced) = invSum + openSum.
  function totals(recs, stateOf) {
    const t = { n: 0, sum: 0, unpriced: 0, unpricedRecs: [], invN: 0, invSum: 0, openN: 0, openSum: 0,
      readyN: 0, readySum: 0, readyNoSheets: 0,
      blockedN: 0, blocked: { price: 0 }, blockedSum: { price: 0 }, oldest: null };
    for (const r of recs) {
      if (isVsNational(r)) continue;
      t.n++;
      const f = r.fields || {};
      const has = OC().hasPrice(f);
      const p = has ? OC().price(f) : 0;
      if (has) t.sum += p; else { t.unpriced++; t.unpricedRecs.push(r); }
      const s = stateOf(r);
      if (s.key === 'invoiced') { t.invN++; t.invSum += p; continue; }
      t.openN++; t.openSum += p;
      // readyNoSheets: «προς κοπή» with a pallet slip missing (stateOf's noSheets,
      // never a block since 20/10) — counted here so the printed count line
      // (owner 3/11) is this function's, never a second count.
      if (s.key === 'ready') { t.readyN++; t.readySum += p; if (s.noSheets) t.readyNoSheets++; }
      else if (s.key === 'blocked') {
        t.blockedN++;
        t.blocked[s.reason] = (t.blocked[s.reason] || 0) + 1;
        t.blockedSum[s.reason] = (t.blockedSum[s.reason] || 0) + p;
      }
      if (s.key === 'ready' || s.key === 'blocked') {
        // The same age as «Προς τιμολόγηση»: OrdersData.ageOf (only a delivered
        // order has one, B0 review #2) — carried by the page's state function,
        // asked directly by a bare one, so the two can never disagree.
        const d = stateOf.ageOf ? stateOf.ageOf(r) : OrdersData.ageOf(null, r);
        if (d != null && (t.oldest == null || d > t.oldest)) t.oldest = d;
      }
    }
    return t;
  }

  // The footnote marks of one row's Σ: «*» a priced order of the row that is
  // counted in another week, «†» an order of the row with no price. One rule for
  // the screen's Σ RT and the printed Σ δρομολογίου.
  function rowMarks(row) {
    const O = OC();
    let s = false, g = false;
    for (const l of row.legs || []) if (l.rec && !l.inWeek && !l.piece && !l.parentMissing && !l.cancelled && O.hasPrice(l.rec.fields)) s = true;
    for (const r of row.counted || []) if (!isVsNational(r) && !O.hasPrice(r.fields)) g = true;
    return { s, g };
  }

  // The same marks for a national pair (pairNationals row): its two sides.
  function natMarks(r) {
    const O = OC();
    return { s: [r.kat, r.ano].some(s => s && s.kind === 'order' && !s.inWeek && O.hasPrice(s.rec.fields)),
      g: (r.counted || []).some(x => !isVsNational(x) && !O.hasPrice(x.fields)) };
  }
  // The turnover a row's Σ shows (only the sum: the state is not needed) — the
  // screen's Σ RT and the printed Σ δρομολογίου read this one function.
  const rowSum = recs => totals(recs, () => ({})).sum;

  // % vs the previous week — only when the previous week had a turnover
  // (a +∞% or a «−100%» on an empty week is noise, not news).
  function pctVsPrev(cur, prev) {
    if (!(prev > 0)) return null;
    return Math.round((cur - prev) / prev * 100);
  }

  // One invoicing verdict per RT (or national pair), from the orders it counts
  // this week. Priority = §06: 1 a block (the price — the one block since B0)
  // · 2 all invoiced · 3 k ≥ 1 of n · 4 k = 0 → «προς κοπή». The old rank «k = 0
  // and something not delivered → σε εξέλιξη» (13/10) is gone with B0 (owner
  // 21/10/2026): an order is invoiced from its registration, so an RT whose
  // import is still on the road is already the accountant's to cut.
  function rtInvoicing(recs, stateOf) {
    recs = recs.filter(r => !isVsNational(r));
    if (!recs.length) return { kind: 'none' };
    const st = recs.map(stateOf);
    const reasons = [...new Set(st.filter(s => s.key === 'blocked').map(s => s.reason))];
    if (reasons.length) return { kind: 'blocked', reasons };
    const inv = st.filter(s => s.key === 'invoiced').length;
    if (inv === recs.length) {
      const nums = new Set(recs.map(r => String((r.fields || {})['Invoice Number'] || '').trim()));
      return nums.size === 1 && !nums.has('') ? { kind: 'one', rec: recs[0] } : { kind: 'all' };
    }
    if (inv > 0) {
      let open = 0;
      recs.forEach((r, i) => { if (st[i].key !== 'invoiced' && OC().hasPrice(r.fields)) open += OC().price(r.fields); });
      return { kind: 'partial', k: inv, n: recs.length, open };
    }
    return { kind: 'ready' };
  }
  // The line under the assignment (§06 column 2). Counts ORDERS — «1 από 2
  // παραγγ.», never «1/2», which reads as a date (owner 13/10). Ranks 2, 4, 5 are
  // hidden for one order: its own ΤΠΥ cell already says the same.
  function verdictText(v, n) {
    switch (v.kind) {
      case 'blocked': return REASON[v.reasons[0]] || v.reasons[0];
      case 'one': case 'all': return n > 1 ? 'τιμολογημένο' : '';
      case 'partial': return `${v.k} από ${v.n} παραγγ.` + (v.open > 0 ? ' · ατιμολόγητα ' + OC().eur(v.open) : '');
      case 'ready': return n > 1 ? 'προς κοπή' : '';
      default: return '';
    }
  }
  // §06 column 1: the ΤΠΥ cell of ONE order. cls: ok (green ✓) · bad (red dot)
  // · dim (grey) · '' (ink — «προς κοπή» is the accountant's queue).
  function tpyOf(rec, state) {
    if (isVsNational(rec)) return { cls: 'dim', text: 'δεν τιμολογείται', title: 'Παλιά εθνική τύπου Veroia Switch — την τιμή τη φέρει η διεθνής παραγγελία' };
    switch (state.key) {
      case 'invoiced': {
        // «Αυτοπαράδοση» (101, owner 2/11): invoiced, and there is no ΤΠΥ to show
        if (OC().isSelfDelivery(rec.fields)) return { cls: 'ok', text: '✓ αυτοπαράδοση', title: 'Αυτοπαράδοση — δικό μας φορτίο, χωρίς τιμολόγιο ERP' };
        const nr = String((rec.fields || {})['Invoice Number'] || '').trim();
        return nr ? { cls: 'ok', text: '✓ ' + nr, title: 'Τιμολογήθηκε · ΤΠΥ ' + nr }
          : { cls: 'dim', text: 'τιμολογήθηκε', title: 'Τιμολογήθηκε πριν γίνει υποχρεωτικός ο αριθμός ΤΠΥ' };
      }
      case 'cancelled': return { cls: 'dim', text: '— ακυρ.', title: 'Ακυρωμένη' };
      case 'ready': return { cls: '', text: 'προς κοπή', title: 'Έχει τιμή, χωρίς ΤΠΥ — τιμολογείται από την καταχώρηση' };
      default: return { cls: 'bad', text: REASON_TPY[state.reason] || state.reason, title: REASON[state.reason] || '' };   // 'blocked'
    }
  }
  // «εβδ. 26/9»: the Saturday of the week where an amount is counted.
  const weekMark = w => w ? 'εβδ. ' + OC().dm(w) : '';

  // The week's model. intl/natl = every fetched, non-cancelled record of the
  // window (tagged _type); rts = /costs/rt records, or null when that read failed.
  // `cancelled` = cancelled international orders of the window (never counted):
  // an RT leg or a split parent that points at one says «ακυρωμένη» instead of
  // the false «εκτός εύρους» / «αρχική εκτός ανάγνωσης».
  function buildWeek({ week, intl, natl, rts, cancelled, stopDates }) {
    const O = OC();
    const dayOf = r => rowDayOf(r, stopDates);
    const wk = r => O.weekStartOf(r);
    const weekIntl = intl.filter(r => !isSplitLeg(r) && !isPiece(r) && wk(r) === week);
    const weekNatl = natl.filter(r => wk(r) === week);

    // pg id → record. A split leg resolves to its parent when the parent was
    // fetched: the parent carries price and invoicing (FEATURES.ORDER_SPLIT).
    // ownOf keeps the leg itself: its own date decides the RT's week (the
    // truck carries the leg; the parent is counted in the parent's week).
    const dead = new Map((cancelled || []).map(r => [r.id, r]));
    const byRec = new Map(intl.map(r => [r.id, r]));
    const byPg = new Map(), ownOf = new Map(), deadPg = new Map();
    for (const r of cancelled || []) { const pg = pgIdOf(r); if (pg) deadPg.set(pg, r); }
    for (const r of intl) {
      const pg = pgIdOf(r); if (!pg) continue;
      let target = r;
      if (isSplitLeg(r)) {
        const p = r.fields['Parent Order']; const pid = Array.isArray(p) ? p[0] : p;
        if (byRec.has(pid)) target = byRec.get(pid);
        else if (dead.has(pid)) { deadPg.set(pg, dead.get(pid)); continue; }
      }
      byPg.set(pg, target); ownOf.set(pg, r);
    }

    const rows = [];
    const claimed = new Map();   // rec id → RT code that counts it
    if (rts) {
      const list = rts.filter(rt => rt.status !== 'cancelled')
        .slice().sort((a, b) => String(a.date_start || '').localeCompare(String(b.date_start || '')) || (a.id - b.id));
      for (const rt of list) {
        const all = (rt.ct_rt_legs || []).slice().sort((a, b) => (a.seq || 0) - (b.seq || 0));
        // National legs (nat_load_id — VS or a national load on the same truck)
        // carry no customer price here: the international or national order
        // does. They only tell that the return is not empty (§03).
        const natLegs = all.filter(l => l.nat_load_id && l.order_id == null)
          .map(l => ({ dir: /ANOD/i.test(String(l.direction || '')) ? 'up' : 'down' }));
        const legs = all.filter(l => !l.nat_load_id && l.order_id != null)
          .map(l => {
            const pg = String(l.order_id);
            const dir = String(l.direction || '').toUpperCase().includes('IMP') ? 'import' : 'export';
            if (!byPg.has(pg) && deadPg.has(pg)) {
              const rec = deadPg.get(pg);
              return { dir, orderId: l.order_id, rec, week: wk(rec), inWeek: false, counted: false, dupOf: null, piece: false, parentMissing: false, cancelled: true };
            }
            const rec = byPg.get(pg) || null;
            const w = rec ? wk(rec) : null;
            // Parent of a split leg not read (parentsFailed): the leg itself has
            // no price — never counted as «χωρίς τιμή», said as what it is.
            const parentMissing = !!rec && isSplitLeg(rec);
            return { dir, orderId: l.order_id, rec, own: ownOf.get(pg) || rec, week: w, inWeek: !!rec && w === week, counted: false, dupOf: null,
              piece: !!rec && isPiece(rec), parentMissing, cancelled: false };
          });
        if (!legs.length) continue;
        const live = l => l.rec && !l.cancelled;
        const home = legs.find(l => l.dir === 'export' && live(l)) || legs.find(live);
        if (!home) continue;                        // none of its live orders is in the window
        const homeWeek = wk(home.own);
        const inWeek = legs.filter(l => l.inWeek && !l.piece && !l.parentMissing);
        if (homeWeek !== week && !inWeek.length) continue;
        const code = rt.code || ('RT-' + rt.id);
        for (const l of inWeek) {
          // A split parent reached through two legs (or two RTs) is counted once.
          if (claimed.has(l.rec.id)) { l.dupOf = claimed.get(l.rec.id); continue; }
          claimed.set(l.rec.id, code); l.counted = true;
        }
        const guest = homeWeek !== week;
        const anchorLeg = guest ? (inWeek.find(l => l.dir === 'export') || inWeek[0]) : home;
        const anchor = guest ? anchorLeg.rec : home.rec;
        const moved = isMovedInto(anchor, week);
        const day = moved ? naturalDateOf(anchor) : dayOf(guest ? anchor : home.own);
        // The order that places the row inside its day (rowOrder): of the RT's
        // legs in the direction that gives it its day (export, else import),
        // on that day, the one the Weekly's rule puts FIRST — an RT with three
        // exports is three Weekly rows, and the RT stands where its first one does.
        const sortExp = anchorLeg.dir === 'export', sortField = sortExp ? 'Delivery DateTime' : 'Loading DateTime';
        const sortRec = legs.filter(l => l.dir === anchorLeg.dir && live(l) && dayOf(l.own || l.rec) === day)
          .map(l => l.own || l.rec)
          .reduce((m, r) => (m && WI4.dayRowOrder(m.fields, r.fields, sortField) <= 0 ? m : r), null) || (guest ? anchor : home.own);
        rows.push({
          kind: 'rt', rt, code, guest, homeWeek, legs, natLegs, moved, sortRec, sortExp,
          exp: legs.filter(l => l.dir === 'export'), imp: legs.filter(l => l.dir === 'import'),
          // A guest row opens the order it counts HERE, not the other week's export.
          day, vehicleRec: home.rec, openRec: anchor,
          counted: legs.filter(l => l.counted).map(l => l.rec),
          single: legs.length === 1,
        });
      }
    }
    // Never dropped silently: an international order of the week that no RT
    // counts is listed on its own (or, when the RT read failed, every order is).
    const noRt = weekIntl.filter(r => !claimed.has(r.id)).map(r => {
      const dir = (r.fields || {})['Direction'] === 'Import' ? 'import' : 'export';
      const leg = { dir, orderId: pgIdOf(r), rec: r, week, inWeek: true, counted: true, dupOf: null, piece: false, parentMissing: false };
      return { kind: 'order', rec: r, legs: [leg], natLegs: [], exp: dir === 'export' ? [leg] : [], imp: dir === 'import' ? [leg] : [],
        day: dayOf(r), vehicleRec: r, openRec: r, counted: [r], moved: false, sortRec: r, sortExp: dir === 'export' };
    });
    return { week, weekIntl, weekNatl, rows, noRt, rtFailed: !rts };
  }

  // The Weekly International's number of every order of the week (owner
  // 2/11/2026: «το 1 να αντιστοιχεί στο 1 του weekly»): WI4.weekNumbers
  // (core/wi4-logic.js) — the board's own rules on this page's read, the ONE
  // source the pallets weekly view reads too. Not a second count.
  // The board number of one leg (an order line of this page): the leg's own
  // order, else the order it counts (a split leg's parent). null = on no
  // numbered row of this week's board (another week's leg, a shelved piece).
  function legNumber(l, nums) {
    const own = l.own && nums.get(l.own.id);
    if (own != null) return own;
    const rec = l.rec && nums.get(l.rec.id);
    return rec != null ? rec : null;
  }
  // A row's board numbers, ascending: the Weekly draws one line per number, so
  // a round trip with two exports and an import may stand on three of them.
  function rowNumbers(row, nums) {
    return [...new Set((row.legs || []).map(l => legNumber(l, nums)).filter(n => n != null))].sort((a, b) => a - b);
  }

  // Inside a day, the Weekly International's order (owner 2/11/2026: Ειρήνη
  // compares the two lists row by row). First its NUMBER (WI4.weekNumbers, the
  // board's own count) — then the board's rule for what has none, WI4.dayRowOrder:
  // exports before import-only rows, Veroia Switch last, then delivery /
  // loading time (no client sort, owner 2/11). A guest row (home in another week, counted here)
  // stays last in its day, as since 13/10. The RT code only keeps equal rows stable.
  function rowOrder(a, b) {
    const ea = !!a.sortExp, eb = !!b.sortExp;
    const na = a.nos && a.nos.length ? a.nos[0] : Infinity, nb = b.nos && b.nos.length ? b.nos[0] : Infinity;
    return (a.guest ? 1 : 0) - (b.guest ? 1 : 0)
      || (na === nb ? 0 : na < nb ? -1 : 1)
      || (ea === eb ? 0 : ea ? -1 : 1)
      || WI4.dayRowOrder((a.sortRec || {}).fields, (b.sortRec || {}).fields, ea ? 'Delivery DateTime' : 'Loading DateTime')
      || String(a.code || '').localeCompare(String(b.code || ''), 'el', { numeric: true });
  }
  // «ΧΩΡΙΣ RT» and «ΜΕΤΑΦΕΡΘΗΚΕ» are one list over the week: by day, then the same rule.
  const byDayThenRow = (a, b) => String(a.day || '').localeCompare(String(b.day || '')) || rowOrder(a, b);

  // §01/§11: day sections Saturday → Friday, ALWAYS seven (an empty day says
  // «καμία κίνηση» — owner 13/10, for this page), then «ΜΕΤΑΦΕΡΘΗΚΕ» (§09).
  // `other` = a row whose day is outside the week (no date): never dropped.
  function daySections(week, rows) {
    const O = OC();
    const days = []; for (let i = 0; i < 7; i++) days.push(O.addDays(week, i));
    const by = new Map(days.map(d => [d, []]));
    const moved = [], other = [];
    for (const r of rows) {
      if (r.moved) moved.push(r);
      else if (by.has(r.day)) by.get(r.day).push(r);
      else other.push(r);
    }
    return {
      days: days.map(d => ({ day: d, rows: by.get(d).sort(rowOrder) })),
      moved: moved.sort(byDayThenRow),
      other,
    };
  }

  // Groups for «Ανά όχημα»: by vehicle key, each sorted by Weekly day.
  function groupRows(rows, mode, keyOf) {
    const m = new Map();
    for (const r of rows) {
      const k = mode === 'vehicle' ? keyOf(r) : (r.day || '');
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r);
    }
    const byDay = (a, b) => String(a.day || '').localeCompare(String(b.day || ''));
    return [...m.entries()].map(([key, list]) => ({ key, rows: list.sort(byDay) }))
      .sort((a, b) => String(a.key).localeCompare(String(b.key), 'el'));
  }

  // The strip cell's word, from the week's totals. Never «ανοιχτά» (for an
  // accountant that means invoiced and unpaid).
  function weekStatus(t) {
    if (!t.n) return { kind: 'empty', text: 'χωρίς παραγγελίες' };
    if (!t.openN) return { kind: 'all', text: 'όλα τιμολογημένα' };
    if (t.readyN) return { kind: 'ready', n: t.readyN, text: t.readyN + ' προς κοπή' };
    return { kind: 'blocked', n: t.blockedN, text: t.blockedN + ' μπλοκ' };   // open = ready or blocked (B0)
  }

  // National ΚΑΘΟΔΟΣ ↔ ΑΝΟΔΟΣ pairs (decision 2, owner 13/10): national order →
  // its NATIONAL LOAD (Source National Order) → «Matched Load» (read on either
  // side: Weekly National writes both, a one-sided pair still pairs) → the other
  // load → its national order. A Veroia-Switch partner load is only text — its
  // price is on the international order (§08). Pure: in → rows.
  //   natl: national orders of the window · loads: NATIONAL LOADS read (null =
  //   the read failed) · intl: international orders of the window (VS number).
  // Row: { day, kat, ano, assign, counted } — a side is
  //   { kind:'order', rec, inWeek, week } | { kind:'vs', dir, intlRec }
  //   | { kind:'grp', dir } | { kind:'unread', dir } | null (no such side).
  function pairNationals({ week, natl, loads, intl }) {
    const O = OC();
    const wk = r => O.weekStartOf(r);
    const link = v => (Array.isArray(v) ? v[0] : v) || null;
    const isUp = r => String((r.fields || {})['Direction'] || '') === 'South→North';
    const failed = loads == null;
    const byId = new Map((natl || []).map(r => [r.id, r]));
    const intlById = new Map((intl || []).map(r => [r.id, r]));
    const loadById = new Map(), loadOfOrder = new Map(), pairOf = new Map();
    for (const l of loads || []) {
      loadById.set(l.id, l);
      const so = link(l.fields['Source National Order']);
      if (so && !loadOfOrder.has(so)) loadOfOrder.set(so, l);
    }
    // Two-sided matches first, one-sided only between loads still free: a stale
    // «Matched Load» left on a third load (lB → lA while lA ↔ lC) must not steal
    // lA depending on which order happens to be read first.
    const mOf = l => l.fields['Matched Load'] || null;
    for (const l of loads || []) {
      const m = mOf(l), o = m ? loadById.get(m) : null;
      if (o && mOf(o) === l.id && !pairOf.has(l.id) && !pairOf.has(m)) { pairOf.set(l.id, m); pairOf.set(m, l.id); }
    }
    for (const l of loads || []) {
      const m = mOf(l);
      if (!m || pairOf.has(l.id) || pairOf.has(m)) continue;
      pairOf.set(l.id, m); pairOf.set(m, l.id);
    }
    const weekRecs = (natl || []).filter(r => wk(r) === week)
      .sort((a, b) => String(O.weekDateOf(a)).localeCompare(String(O.weekDateOf(b))) || String(a.id).localeCompare(String(b.id)));
    const used = new Set(), rows = [];
    for (const r of weekRecs) {
      if (used.has(r.id)) continue;
      used.add(r.id);
      const own = { kind: 'order', rec: r, inWeek: true, week };
      // F5 Ε3: a v5 order (natV5Attach) has no load and no Direction. Its pair
      // is its cycle, drawn on the v5 board — here one row of its own, on the
      // side its first cycle carries it (else the hub's side: to Veroia =
      // ΑΝΟΔΟΣ), the vehicle from the cycle. Never «εκτός φορτίου».
      if (r._v5 && typeof r._v5 === 'object') {
        const c0 = (r._v5.carriers || [])[0];
        const up = (c0 ? c0.side : r._v5.hub_side) === 'ANODOS';
        rows.push({ kind: 'natl', day: O.weekDateOf(r), kat: up ? null : own, ano: up ? own : null,
          assign: { kind: 'v5', state: r._v5 }, loadsFailed: false, openRec: r, counted: [r] });
        continue;
      }
      const load = loadOfOrder.get(r.id) || null;
      let other = null;
      const pid = load ? pairOf.get(load.id) : null;
      if (pid) {
        const pl = loadById.get(pid);
        const dir = r => (String((r.fields || {})['Direction'] || '') === 'South→North' ? 'up' : 'down');
        if (!pl) other = { kind: 'unread', dir: isUp(r) ? 'down' : 'up' };
        else if (pl.fields['Source Type'] === 'Direct' || link(pl.fields['Source Order'])) {
          other = { kind: 'vs', dir: dir(pl), intlRec: intlById.get(link(pl.fields['Source Order'])) || null };
        } else if (pl.fields['Source Type'] === 'Groupage') other = { kind: 'grp', dir: dir(pl) };
        else {
          const po = byId.get(link(pl.fields['Source National Order']));
          if (po && !used.has(po.id)) { used.add(po.id); other = { kind: 'order', rec: po, inWeek: wk(po) === week, week: wk(po) }; }
          // Already on another row (should not happen with the pairing above —
          // said as what it is, never as «εκτός εύρους»).
          else if (po) other = { kind: 'claimed', dir: dir(pl), rec: po };
          else other = { kind: 'unread', dir: dir(pl) };
        }
      }
      const ownUp = isUp(r);
      const kat = ownUp ? other : own, ano = ownUp ? own : other;
      const katRec = kat && kat.kind === 'order' ? kat.rec : null;
      const aLoad = (katRec && loadOfOrder.get(katRec.id)) || load;
      const anchor = kat && kat.kind === 'order' && kat.inWeek ? kat.rec : r;
      let assign;
      if (failed) assign = { kind: 'failed' };
      else if (aLoad) assign = { kind: 'load', load: aLoad };
      // The v5 read failed and this order has no load: it may be v5 — unknown, never «εκτός».
      else if (anchor._v5 === 'err' && !(anchor.fields || {})['National Groupage']) assign = { kind: 'failed' };
      else if ((anchor.fields || {})['National Groupage']) assign = { kind: 'grp' };
      else assign = { kind: 'out' };
      rows.push({
        kind: 'natl', day: O.weekDateOf(anchor), kat, ano, assign, loadsFailed: failed, openRec: anchor,
        counted: [kat, ano].filter(s => s && s.kind === 'order' && s.inWeek).map(s => s.rec),
      });
    }
    const keyed = rows.map(r => [natOrderKey(r), r]);   // one key per row, not per comparison
    return keyed.sort((a, b) => WN5L.rowOrder(a[0], b[0])).map(x => x[1]);
  }
  // The Weekly National v5's row order (owner 2/11/2026) through ITS rule,
  // WN5L.rowOrder: by day; inside a day the rows WITH a vehicle first (the
  // board's cycles), by time, then the ones waiting for a vehicle. The board's
  // row is a truck (cycle), this list's is an order, and /plan/nat-state names
  // a cycle by its RT code only, not its Veroia time: the time here is the
  // order's loading, and the RT code / vehicle id keeps one truck's orders
  // together. The day stays this page's own (OrdersCommon.weekDateOf).
  function natOrderKey(r) {
    const first = v => (Array.isArray(v) ? v[0] : v) || '';
    let veh = '';
    if (r.assign.kind === 'v5') {
      const c = (r.assign.state.carriers || []).find(x => x.kind !== 'none');
      if (c) veh = String(c.code || c.truck || c.partner || '?');
    }
    else if (r.assign.kind === 'load') { const f = r.assign.load.fields || {}; veh = first(f['Partner']) || first(f['Truck']) || first(f['Driver']); }
    const f = (r.openRec && r.openRec.fields) || {};
    return { dayKey: r.day, kind: veh ? 'cycle' : 'waiting', sortAt: f['Loading DateTime'] || '', key: veh + '|' + ((r.openRec && r.openRec.id) || '') };
  }

  // The Weekly National v5's numbers on this page's national rows (owner 8/11/2026, after the internationals: «ο
  // αριθμός του φορτηγού από το board v5, «—» για όσα περιμένουν όχημα»). The number is the board's own
  // (WN5L.boardNumbers on WN5.modelOf of the week's board), found through the order's carrier: /plan/nat-state names
  // a cycle by its RT code, the board by rt_id and code. A split at Veroia (two trucks) has two numbers. Never a
  // guess: no line on this week's board is «—» with the reason. Each carrier on the board is also a driver sheet the
  // ΑΝΑΘΕΣΗ opens (r.sheets). Pure: rows (pairNationals) and nb →
  //   nb = null (no v5 board: before L) | 'failed' (not read) | { nums: Map rt_id → n, byCode: Map code → cycle,
  //   carried: Set rt_id, away: Map rt_id → { n, w } | { failed, w } (a continuation's number on its own week's board) }.
  // Sets on each row: nos (this week's numbers ascending | 'failed'), away (['12 · W44'], continuations), noWhy (the
  // reason of «—», or what an away number means), sheets [{ rtId, side, code }].
  function numberNationals(rows, nb) {
    for (const r of rows) {
      r.nos = []; r.noWhy = null; r.sheets = []; r.away = [];
      if (r.assign.kind !== 'v5') { r.noWhy = 'Χωρίς αριθμό: εθνική του παλιού μοντέλου — δεν είναι γραμμή του Εβδομαδιαίου Εθνικών v5'; continue; }
      if (nb === 'failed' || !nb) { r.nos = 'failed'; continue; }
      const cs = (r.assign.state.carriers || []).filter(c => c.kind !== 'none');
      if (!cs.length) { r.noWhy = 'Χωρίς αριθμό: περιμένει όχημα'; continue; }
      let carried = false, awayFailed = null;
      const seen = new Set();
      for (const c of cs) {
        const cy = c.code ? nb.byCode.get(c.code) : null;
        if (!cy) continue;
        const k = cy.rt_id + '|' + c.side;
        if (!seen.has(k)) { seen.add(k); r.sheets.push({ rtId: cy.rt_id, side: c.side, code: c.code }); }
        const n = nb.nums.get(cy.rt_id);
        if (n != null) { r.nos.push(n); continue; }
        if (!nb.carried.has(cy.rt_id)) continue;
        // a truck of another week (earlier or later, WN5L away): the number of its own week's board, with that week
        // (owner 8/11/2026: «12 · W44», «15 · W45»)
        const a = nb.away && nb.away.get(cy.rt_id);
        if (a && !a.failed) { const t = a.n + (a.w ? ' · W' + a.w : ''); if (!r.away.includes(t)) r.away.push(t); }
        else if (a && a.failed) awayFailed = a.w;
        else carried = true;
      }
      r.nos = [...new Set(r.nos)].sort((a, b) => a - b);
      if (!r.nos.length && r.away.length) r.noWhy = 'Το φορτηγό είναι γραμμή άλλης εβδομάδας: ο αριθμός του στο Εβδομαδιαίο Εθνικών εκείνης';
      else if (!r.nos.length) r.noWhy = awayFailed != null ? `Χωρίς αριθμό εδώ: το φορτηγό είναι γραμμή της W${awayFailed} και το Εβδομαδιαίο εκείνης δεν διαβάστηκε`
        : carried ? 'Χωρίς αριθμό εδώ: το φορτηγό είναι γραμμή άλλης εβδομάδας — ο αριθμός του είναι στο Εβδομαδιαίο εκείνης'
        : 'Χωρίς αριθμό: το φορτηγό δεν είναι γραμμή του Εβδομαδιαίου Εθνικών αυτής της εβδομάδας';
    }
    return rows;
  }
  // The number text of a national row (screen and print): this week's numbers, else the continuations' «12 · W44».
  // null = «—» (noWhy says why) · 'failed'.
  function natNoText(r) {
    if (r.nos === 'failed') return 'failed';
    const parts = [...(r.nos && r.nos.length ? [r.nos.join(' · ')] : []), ...(r.away || [])];
    return parts.length ? parts.join(', ') : null;
  }
  // Inside a day, the numbered rows first by their number — the board's own order of its trucks — then the rest in
  // the order they had (WN5L.rowOrder through natOrderKey): the two lists are compared row by row, as the
  // internationals (rowOrder above). Stable: equal keys keep their order.
  function natNumberOrder(rows) {
    const first = r => (Array.isArray(r.nos) && r.nos.length ? r.nos[0] : Infinity);
    return rows.map((r, i) => [r, i]).sort((a, b) => String(a[0].day || '').localeCompare(String(b[0].day || ''))
      || (first(a[0]) === first(b[0]) ? 0 : first(a[0]) < first(b[0]) ? -1 : 1) || a[1] - b[1]).map(x => x[0]);
  }
  // Once per load (the board is the load's; a repaint after a save reuses it).
  function _natBoardOnce(d) { if (!('_natNb' in d)) d._natNb = _natBoard(d); return d._natNb; }
  // The board's numbers for numberNationals, from the week's v5 board read by load(). null before L.
  function _natBoard(d) {
    if (d.v5BoardFailed) return 'failed';
    if (!d.v5Board) return null;
    try {
      if (typeof WN5 === 'undefined' || typeof WN5.modelOf !== 'function') throw new Error('WN5.modelOf missing (modules/weekly_natl_v5.js)');
      const vm = WN5.modelOf(d.v5Board);
      const carried = new Set(), carriedWeek = new Map();
      // a truck of another week (WN5L away: its week is the board's own rule, WN5L.weekOf)
      for (const day of vm.days) for (const r of day.rows) if (r.away) { carried.add(r.rtId); carriedWeek.set(r.rtId, r.away.week); }
      // its number on its own week's board (owner 8/11: «12 · W44»); away: rt_id → { n, w } | { failed, w }
      const away = new Map(), ev = d.v5Away || { boards: [], failed: [] };
      const wNo = w => (typeof TmsWeek !== 'undefined' ? TmsWeek.numOf(new Date(w + 'T12:00:00')) : null);
      const models = new Map();
      for (const { week, board } of ev.boards) {
        // another week's board that cannot be drawn costs only its rows' numbers, never this week's
        try { models.set(week, WN5.modelOf(board)); }
        catch (e) { if (typeof logError === 'function') logError(e, 'orders week: away board numbers'); ev.failed.push(week); }
      }
      // WN5L.awayNumbers: the rule the board's own «15 · W45» reads (one source)
      for (const [rt, a] of WN5L.awayNumbers(vm, models)) away.set(rt, { n: a.n, w: wNo(a.week) });
      for (const rt of carried) if (!away.has(rt) && ev.failed.includes(carriedWeek.get(rt))) away.set(rt, { failed: true, w: wNo(carriedWeek.get(rt)) });
      return { nums: WN5L.boardNumbers(vm), byCode: new Map((d.v5Board.cycles || []).filter(c => c.code).map(c => [c.code, c])), carried, away };
    } catch (e) {
      console.error('orders week: Weekly National numbers', e);
      if (typeof logError === 'function') logError(e, 'orders week: Weekly National numbers');
      return 'failed';
    }
  }

  // §12 #06 truncation, word-safe: the route is cut first and only after the
  // destination's FIRST word — «Rotterdam NL → Amsterdam…», never «→ A…».
  // head never shrinks, tail takes the ellipsis.
  function routeSplit(from, to) {
    const t = String(to || '').trim();
    const i = t.indexOf(' ');
    const first = i < 0 ? t : t.slice(0, i);
    return { head: String(from || '—') + ' → ' + (first || '—'), tail: i < 0 ? '' : t.slice(i) };
  }
  // «Kraków PL» — the country only outside Greece (§12 #06).
  function placeText(meta) {
    if (!meta) return '';
    const word = meta.city || meta.name || '';
    const cc = meta.cc && meta.cc !== 'GR' ? meta.cc : '';
    return [word, cc].filter(Boolean).join(' ');
  }

  const dayLabel = ymd => {
    if (!ymd) return 'ΧΩΡΙΣ ΗΜΕΡΟΜΗΝΙΑ';
    const d = new Date(ymd + 'T12:00:00');
    return DAY_UP[d.getDay()] + ' ' + OC().dm(ymd);
  };
  const dayFull = ymd => { const d = new Date(ymd + 'T12:00:00'); return DAY_FULL[d.getDay()] + ' ' + OC().dm(ymd); };
  // «Πέμ 8/10» — the Weekly v4 format (WI4.dayLabel), with its own fallback.
  const dayShort = ymd => {
    if (!ymd) return '';
    if (typeof WI4 !== 'undefined' && WI4.dayLabel) return WI4.dayLabel(ymd);
    const d = new Date(ymd + 'T12:00:00');
    return DOW_SHORT[d.getDay()] + ' ' + OC().dm(ymd);
  };
  // «3 – 9 Οκτωβρίου» · «26 Σεπτεμβρίου – 2 Οκτωβρίου» (page subtitle).
  function weekTitle(w) {
    const e = OC().addDays(w, 6);
    const d1 = +w.slice(8, 10), m1 = +w.slice(5, 7), d2 = +e.slice(8, 10), m2 = +e.slice(5, 7);
    return m1 === m2 ? `${d1} – ${d2} ${MONTHS_GEN[m2 - 1]}` : `${d1} ${MONTHS_GEN[m1 - 1]} – ${d2} ${MONTHS_GEN[m2 - 1]}`;
  }

  // ══ Browser side ═══════════════════════════════════════════════════════════

  const S = { week: null, mode: 'day', ctx: null, model: null, force: false };
  const esc = s => escapeHtml(String(s == null ? '' : s));
  const clientRaw = f => { const id = Array.isArray(f['Client']) ? f['Client'][0] : null; return id ? ((typeof _fhClientsMap !== 'undefined' && _fhClientsMap[id]) || '') : ''; };

  function defaultWeek() {
    // The last COMPLETE week: the weekly review is done on a closed week (Figma
    // opens on 19–25/9 while 26/9 – 2/10 is «σε εξέλιξη»).
    return OC().addDays(TmsWeek.startOfDate(OC().today()), -7);
  }

  // §07 — plate in DM Mono ink, driver or partner grey; nothing coloured: no
  // assignment state blocks invoicing. Works on an ORDER or a NATIONAL LOAD
  // (same four labels on both).
  function vehicleOf(rec) {
    if (!rec) return { key: '~', kind: 'none', plate: '', who: '', text: 'Προς ανάθεση' };
    const f = rec.fields || {};
    const first = v => (Array.isArray(v) ? v[0] : v) || '';
    const pid = first(f['Partner']), tid = first(f['Truck']), did = first(f['Driver']);
    if (pid) {
      const p = getRefPartners().find(x => x.id === pid);
      // A partner missing from the cached list still IS a partner.
      const name = (p && p.fields['Company Name']) || 'συνεργάτης';
      const plates = String(f['Partner Truck Plates'] || '').trim();
      return { key: 'p:' + name, kind: 'partner', plate: plates, who: name, text: [plates, name].filter(Boolean).join(' · ') };
    }
    if (tid || did) {
      const t = tid ? getRefTrucks().find(x => x.id === tid) : null;
      const d = did ? getRefDrivers().find(x => x.id === did) : null;
      // «truck · trailer», driver under it: the one way the app writes an own-fleet assignment (Nick 16/10, Q73,
      // OrdersCommon.assignOf). The owner 27/11: «Καλό είναι να φαίνεται και ο θάλαμος». The group key stays the
      // truck, so a trailer swap does not split a truck's rows.
      const rid = first(f['Trailer']);
      const tr = rid ? getRefTrailers().find(x => x.id === rid) : null;
      const truck = (t && t.fields['License Plate']) || '—';
      const plate = [truck, tr && tr.fields['License Plate']].filter(Boolean).join(' · ');
      const who = String((d && d.fields['Full Name']) || '').trim();
      return { key: 't:' + truck, kind: 'own', plate, who, text: [plate, who].filter(Boolean).join(' · ') };
    }
    const st = f['Status'];
    // A delivered/invoiced order with no vehicle written is history, not work.
    if (st === 'Delivered' || st === 'Invoiced') return { key: '~', kind: 'none', plate: '', who: '', text: '—' };
    return { key: '~', kind: 'none', plate: '', who: '', text: 'Προς ανάθεση' };
  }

  // The vehicle of a v5 national order: its first cycle's (GET /plan/nat-state,
  // names resolved by the base), «+N» when a split at Veroia puts it on more.
  function vehicleOfV5(st) {
    const cs = (st && st.carriers) || [];
    const c = cs.find(x => x.kind !== 'none');
    if (!c) return st && st.executed ? { key: '~', kind: 'none', plate: '', who: '', text: '—' } : { key: '~', kind: 'none', plate: '', who: '', text: 'Προς ανάθεση' };
    const more = cs.length > 1 ? ' +' + (cs.length - 1) : '';
    if (c.kind === 'partner') {
      const name = (c.partner || 'συνεργάτης') + more;
      return { key: 'p:' + name, kind: 'partner', plate: '', who: name, text: name };
    }
    const truck = c.truck || '—', who = String(c.driver || '').trim() + more;
    const plate = [truck, c.trailer].filter(Boolean).join(' · ');   // as vehicleOf (owner 27/11: the trailer too)
    return { key: 't:' + truck, kind: 'own', plate, who, text: [plate, who].filter(Boolean).join(' · ') };
  }

  // Ends of an order as the frame draws them: first loading and first delivery,
  // «+N» for the other points of that end («Edessa → Kraków PL +1»); `last` =
  // the final delivery, where an empty truck turns back («Κενό γύρισμα»).
  function endsOf(rec) {
    const O = OC(), f = rec.fields || {}, natl = rec._type === 'natl';
    const ids = (base) => O._linkIds(f, base);
    const L = ids(natl ? 'Pickup Location' : 'Loading Location'), D = ids(natl ? 'Delivery Location' : 'Unloading Location');
    const name = id => placeText(id ? O._locMeta(id) : null);
    return { from: name(L[0]), to: name(D[0]), last: name(D[D.length - 1]), nFrom: Math.max(0, L.length - 1), nTo: Math.max(0, D.length - 1),
      load: O.ymd(f['Loading DateTime']), del: O.ymd(f['Delivery DateTime']) };
  }

  async function load(week, scope, force) {
    const O = OC();
    const strip = stripWeeks(week);
    const from = O.addDays(strip[0], -8), to = O.addDays(O.addDays(strip[strip.length - 1], 6), 8);
    const within = (lbl) => `AND(IS_AFTER({${lbl}},'${from}'),IS_BEFORE({${lbl}},'${to}'))`;
    const intlF = ordersFormula(from, to);
    const natlF = `OR(${within('Loading DateTime')},${within('Delivery DateTime')})`;
    const ok = r => ({ ok: true, r }), fail = tag => e => { console.error('orders week: ' + tag, e); return { ok: false, r: null, e }; };
    const wantIntl = scope !== 'natl', wantNatl = scope !== 'intl';
    const [refRes, intlRes, natlRes, rtRes, setRes] = await Promise.all([
      // Vehicles, drivers, partners: without them ΑΝΑΘΕΣΗ would print «—» or a
      // bare «συνεργάτης» with nothing saying why — a strip says it (§10).
      typeof preloadReferenceData === 'function' ? preloadReferenceData().then(ok, fail('reference data')) : Promise.resolve(ok(null)),
      // A failed ORDERS read throws: the hub then says «η ανάγνωση απέτυχε»
      // instead of painting a week of zeros.
      wantIntl ? atGetAll(TABLES.ORDERS, { filterByFormula: intlF }, false) : Promise.resolve([]),
      wantNatl ? atGetAll(TABLES.NAT_ORDERS, { filterByFormula: natlF }, false).then(ok, fail('national')) : Promise.resolve(ok([])),
      wantIntl
        ? (typeof ctFetch === 'function'
          // Only the SELECTED week's rows use RTs (the strip sums orders), and the
          // Worker caps overlap=1 at 500 newest-first — a wider window would push
          // the oldest RTs out silently and their orders into «ΧΩΡΙΣ RT».
          ? ctFetch(`/costs/rt?overlap=1&from=${O.addDays(week, -14)}&to=${O.addDays(week, 20)}`).then(ok, fail('/costs/rt'))
          : Promise.resolve({ ok: false, r: null }))
        : Promise.resolve(ok({ records: [] })),
      OrdersData.loadInvoicingSet(!!force).then(ok, fail('invoicing set')),
    ]);
    const live = r => r.fields && r.fields['Status'] !== 'Cancelled';
    const intl = (intlRes || []).filter(live);
    const cancelled = (intlRes || []).filter(r => r.fields && !live(r));
    // A split leg carries no price — its parent does. When the leg's dates are
    // in the window but the parent's are not, the parent is read by id, or the
    // RT would show a priced order as «χωρίς τιμή» (code review 28/9).
    let parentsFailed = false;
    const have = new Set(intl.map(r => r.id));
    const missing = [...new Set(intl.filter(isSplitLeg).map(r => { const p = r.fields['Parent Order']; return Array.isArray(p) ? p[0] : p; }))]
      .filter(id => id && !have.has(id));
    for (let i = 0; i < missing.length; i += 20) {
      const f = `OR(${missing.slice(i, i + 20).map(id => `RECORD_ID()="${id}"`).join(',')})`;
      try {
        (await atGetAll(TABLES.ORDERS, { filterByFormula: f }, false)).forEach(r => {
          if (have.has(r.id)) return;
          have.add(r.id);
          (live(r) ? intl : cancelled).push(r);
        });
      } catch (e) { console.error('orders week: split parents', e); parentsFailed = true; }
    }
    intl.forEach(r => { r._type = 'intl'; });
    cancelled.forEach(r => { r._type = 'intl'; });
    // The Weekly files a load under its EARLIEST delivery / loading stop (WI4.rowDt, owner 3/11/2026),
    // so its numbers need the stops' dates of this week's orders (the board's own ±8-day window), in
    // the shape the Weekly builds them ([{dt}]), and like it only stops with a place (weekly_intl.js
    // _wiInjectStopSummaries keeps a stop by its location). A failed read is said: the numbers then follow stop 1.
    const stopDates = new Map();
    let stopsFailed = false;
    if (wantIntl && typeof WI4 !== 'undefined') {
      const win = WI4.readWindow(new Date(week + 'T00:00:00'), toLocalDate);
      const near = r => ['Loading DateTime', 'Delivery DateTime'].some(k => { const v = String(r.fields[k] || '').slice(0, 10); return v && v >= win.from && v <= win.to; });
      const ids = [...intl, ...cancelled].filter(near).flatMap(r => r.fields['ORDER STOPS'] || []);
      try {
        const batches = [];
        for (let i = 0; i < ids.length; i += 90) {
          const f = `OR(${ids.slice(i, i + 90).map(id => `RECORD_ID()="${id}"`).join(',')})`;
          batches.push(atGetAll(TABLES.ORDER_STOPS, { filterByFormula: f, fields: [F.STOP_PARENT_ORDER, F.STOP_TYPE, F.STOP_DATETIME, F.STOP_LOCATION] }, false));
        }
        (await Promise.all(batches)).flat().forEach(sr => {
          const p = sr.fields[F.STOP_PARENT_ORDER], pid = Array.isArray(p) ? p[0] : p;
          const t = sr.fields[F.STOP_TYPE], dt = sr.fields[F.STOP_DATETIME], loc = sr.fields[F.STOP_LOCATION];
          if (!pid || !dt || !(Array.isArray(loc) ? loc[0] : loc) || (t !== 'Loading' && t !== 'Unloading')) return;
          const e = stopDates.get(pid) || { L: [], D: [] };
          e[t === 'Loading' ? 'L' : 'D'].push({ dt });
          stopDates.set(pid, e);
        });
      } catch (e) { console.error('orders week: stop dates', e); stopsFailed = true; }
    }
    const natl = (natlRes.r || []).filter(live); natl.forEach(r => { r._type = 'natl'; });
    // Without the invoicing set the slip gate is unknown → the per-order sheet
    // flags decide (OrdersData.sheetsOk fallback) and a strip says so.
    const set = setRes.ok ? setRes.r : { gate: {}, gateFailed: true, intl: [], natl: [] };
    // F5 Ε3/Ε5: the v5 state of the window's national orders, beside their loads (before L: no request).
    const [loadsRes, v5Res, boardRes] = await Promise.all([
      natlRes.ok && wantNatl ? _natLoads(natl.filter(r => O.weekStartOf(r) === week)) : Promise.resolve({ ok: true, loads: [] }),
      natlRes.ok && wantNatl ? OrdersCommon.natV5Attach(natl) : Promise.resolve({ failed: false }),
      natlRes.ok && wantNatl ? _v5Board(week) : Promise.resolve({ ok: true, board: null }),
    ]);
    const away = boardRes.board ? await _v5Away(boardRes.board) : { boards: [], failed: [] };
    return {
      week, strip, intl, cancelled, natl, natlFailed: !natlRes.ok, rts: rtRes.ok ? (rtRes.r.records || []) : null,
      rtCapped: rtRes.ok && (rtRes.r.records || []).length >= 500,
      set, setFailed: !setRes.ok, gateFailed: !!set.gateFailed, parentsFailed, refFailed: !refRes.ok, stopDates, stopsFailed,
      natLoads: loadsRes.ok ? loadsRes.loads : null, v5Failed: v5Res.failed,
      v5Board: boardRes.board, v5BoardFailed: !boardRes.ok, v5Away: away,
    };
  }

  // The Weekly National v5 board of the week (GET /plan/board, the board's own read), for the numbers of the national
  // rows and their assignment documents (owner 8/11). Before L there is no v5 board: no request. The catalogue
  // (PlanIds) is loaded beside it: its hub is the board's own model option, and the driver sheet needs it.
  // → { ok, board } — board null = no v5 board (before L / route not deployed); ok false = the read failed.
  async function _v5Board(week) {
    try {
      if (await OrdersCommon._planState() === 'before') return { ok: true, board: null };
      const [b] = await Promise.all([
        planFetch('GET', '/plan/board?week=' + week, { designed: ['no_route'] }),
        typeof PlanIds !== 'undefined' ? PlanIds.load().catch(() => null) : null,
      ]);
      if (!b || typeof b !== 'object' || b.week !== week) throw new Error('board: answer for week ' + String(b && b.week) + ', not ' + week);
      return { ok: true, board: b };
    } catch (e) {
      if (e && e.code === 'no_route') return { ok: true, board: null };
      // planFetch logs its own errors and a lost session once (core/api.js); only a fault of this reader is logged here
      if (!(e && (e.name === 'PlanError' || e._sessionGone)) && typeof logError === 'function') logError(e, 'orders week: v5 board');
      return { ok: false, board: null };
    }
  }

  // The boards of the other weeks where this week's away trucks belong (owner 8/11/2026: «12 · W44», «15 · W45»): a
  // truck whose day is in another week (earlier or later) is numbered on THAT week's board. One read per such week
  // (usually one), only when the week has such trucks. → { boards: [{ week, board }], failed: [week] }.
  async function _v5Away(board) {
    const out = { boards: [], failed: [] };
    let weeks;
    try {
      weeks = WN5L.awayWeeks(WN5.modelOf(board));
    } catch (e) { return out; }   // the week's own numbers say «failed» through _natBoard: no second report
    for (const w of weeks) {
      try {
        const b = await planFetch('GET', '/plan/board?week=' + w);
        if (!b || typeof b !== 'object' || b.week !== w) throw new Error('board: answer for week ' + String(b && b.week) + ', not ' + w);
        out.boards.push({ week: w, board: b });
      } catch (e) {
        if (!(e && (e.name === 'PlanError' || e._sessionGone)) && typeof logError === 'function') logError(e, 'orders week: away v5 board');
        out.failed.push(w);
      }
    }
    return out;
  }

  // NATIONAL LOADS of the week's national orders + the loads paired with them
  // (by id, and any load whose «Matched Load» names ours — a pair written on one
  // side only still pairs). Labels verified on the live Worker map (13/10).
  // Status: vehicleOf reads it (a delivered load without a vehicle is «—»,
  // not «Προς ανάθεση»).
  const NL_FIELDS = ['Source National Order', 'Source Order', 'Source Type', 'Matched Load', 'Direction',
    'Truck', 'Trailer', 'Driver', 'Partner', 'Partner Truck Plates', 'Status'];
  async function _natLoads(weekNatl) {
    const isRec = id => typeof id === 'string' && /^rec[A-Za-z0-9]{1,32}$/.test(id);
    try {
      // The orders' own loads through the ONE shared query (principle 3).
      const loads = [...(await OrdersCommon.natLoadsFor(weekNatl, NL_FIELDS)).values()];
      const have = new Set(loads.map(l => l.id));
      const terms = [];
      loads.forEach(l => {
        const m = l.fields['Matched Load'];
        if (isRec(m) && !have.has(m)) terms.push(`RECORD_ID()='${m}'`);
        terms.push(`{Matched Load}='${l.id}'`);
      });
      for (const part of OrdersList.chunk([...new Set(terms)], 40)) {
        (await atGetAll(TABLES.NAT_LOADS, { filterByFormula: `OR(${part.join(',')})`, fields: NL_FIELDS }, false))
          .forEach(l => { if (!have.has(l.id)) { have.add(l.id); loads.push(l); } });
      }
      return { ok: true, loads };
    } catch (e) {
      console.error('orders week: national loads', e);
      return { ok: false, loads: null };
    }
  }

  async function render(ctx) {
    // A ‹ › click can land after the user moved to another view: never paint
    // (or hang handlers) on a frame that is no longer ours.
    if (!ctx.isCurrent()) return;
    // A new frame (another view and back, another week) never brings back an editor left open on the old one.
    if (S.ctx !== ctx || !S.data || S.data.week !== S.week) S.ed = null;
    S.ctx = ctx;
    if (!(typeof can === 'function' && can('costs') !== 'none')) { ctx.body.innerHTML = ''; return; }
    OC().ensureStyles();
    if (!S.week) S.week = defaultWeek();
    ctx.setSub(weekTitle(S.week));
    ctx.setActions(`<button type="button" class="btn btn-ghost btn-sm" data-owv="csv">CSV</button><button type="button" class="btn btn-ghost btn-sm" data-owv="print">${icon('printer', 14)} Εκτύπωση</button>`);
    // Nationals have no RT: the grouping toggle means nothing on their own.
    if (ctx.scope !== 'natl') _paintModeToggle(ctx);
    const actions = document.getElementById('ohActions');
    if (actions) actions.onclick = e => { const b = e.target.closest('[data-owv]'); if (!b) return; if (b.dataset.owv === 'print') _print(); else _csv(); };

    const force = S.force; S.force = false;
    // Until this week is painted the paper has nothing true to print (never last week's).
    S.print = null;
    const data = await load(S.week, ctx.scope, force);
    if (!ctx.isCurrent()) return;
    const ids = new Set();
    const addC = r => { const c = Array.isArray(r.fields['Client']) ? r.fields['Client'][0] : null; if (c) ids.add(c); };
    const weekSet = new Set(stripWeeks(S.week));
    [...data.intl, ...data.natl].filter(r => weekSet.has(OC().weekStartOf(r))).forEach(addC);
    data.clientsFailed = false;
    if (ids.size && typeof fhBatchResolveClients === 'function') {
      try { await fhBatchResolveClients([...ids]); }
      catch (e) { console.warn('orders week: clients', e); data.clientsFailed = true; }
      if (!ctx.isCurrent()) return;
    }
    S.data = data;
    S.rtRoute = new Map();   // the RT routes of the cards (_rtLoad): read once per load of the week
    _paint(ctx);
    OC().whenDocs(() => { if (ctx.isCurrent()) _paint(ctx); });
  }

  function _paintModeToggle(ctx) {
    ctx.setTabsExtra(`<div class="oh-seg" role="group" aria-label="Ομαδοποίηση">
      <button type="button" class="oh-seg-b${S.mode === 'day' ? ' on' : ''}" aria-pressed="${S.mode === 'day'}" data-owvmode="day">Ανά ημέρα</button>
      <button type="button" class="oh-seg-b${S.mode === 'vehicle' ? ' on' : ''}" aria-pressed="${S.mode === 'vehicle'}" data-owvmode="vehicle">Ανά όχημα</button></div>`);
    const ex = document.getElementById('ohTabsExtra');
    if (ex) ex.onclick = e => {
      const b = e.target.closest('[data-owvmode]'); if (!b || b.dataset.owvmode === S.mode) return;
      S.mode = b.dataset.owvmode; _paintModeToggle(ctx); if (S.data) _paint(ctx);
    };
  }

  function _stateFn(set) {
    const memo = new Map();
    const fn = rec => {
      if (!memo.has(rec)) memo.set(rec, OrdersData.stateOf(set, rec));
      return memo.get(rec);
    };
    // «παλαιότερη εκκρεμής» with the same age rule as «Προς τιμολόγηση» (E-05).
    fn.ageOf = rec => OrdersData.ageOf(set, rec);
    return fn;
  }

  // §10 — one white strip per failed read: what did not load · what that
  // means for the numbers · retry. Red dot = the totals may be incomplete.
  // The failed reads as data — the screen draws them as strips (_fails), the
  // printed week refuses to print while any is there (owner 3/11, state Δ3:
  // never a paper with half numbers). One list, so the two never disagree.
  function _failList(d, m, scope) {
    const out = [];
    const add = (head, body, link) => out.push({ head, body, link });
    if (scope !== 'natl' && d.rtCapped) add('Τα δρομολόγια έφτασαν το όριο ανάγνωσης (500).', 'Κάποια παλαιότερα μπορεί να λείπουν — οι παραγγελίες τους φαίνονται στο «ΧΩΡΙΣ RT», με σωστά ποσά.');
    if (scope !== 'natl' && m.rtFailed) add('Δεν διαβάστηκαν τα δρομολόγια (RT).', 'Κάθε διεθνής φαίνεται στο «ΧΩΡΙΣ RT» με το ποσό της· τα σύνολα μένουν σωστά.');
    if (scope !== 'intl' && d.natlFailed) add('Δεν διαβάστηκαν οι εθνικές.', 'Η ενότητα Εθνικές γράφει «—», όχι 0· ο τζίρος δείχνει μόνο τα διεθνή, με σήμανση «χωρίς εθνικά».');
    if (scope !== 'intl' && !d.natlFailed && d.v5Failed) add('Δεν διαβάστηκε η κατάσταση των εθνικών v5.', 'Η ανάθεση εθνικών χωρίς φορτίο γράφει «—», όχι «εκτός φορτίου»· το «παραδόθηκε» τους ακολουθεί την ημερομηνία παράδοσης.');
    // no board (failed, or a Worker without /plan/board) while the week has v5 nationals: said here, never only in a tooltip
    if (scope !== 'intl' && !d.natlFailed && (d.v5BoardFailed || (!d.v5Board && d.natl.some(r => r._v5 && typeof r._v5 === 'object')))) add('Δεν διαβάστηκε το Εβδομαδιαίο Εθνικών.', 'Οι εθνικές v5 γράφουν «—» στον αριθμό και το έγγραφο ανάθεσής τους δεν ανοίγει από εδώ.');
    if (scope !== 'intl' && !d.natlFailed && d.natLoads == null) add('Δεν διαβάστηκαν τα φορτία εθνικών.', 'Η ανάθεση εθνικών γράφει «—», όχι «εκτός φορτίου»· το ζευγάρι κάθοδος–άνοδος δεν σχεδιάζεται.');
    if (d.setFailed || d.gateFailed) add('Δεν απάντησε ο έλεγχος δελτίων.', 'Ισχύουν οι σημάνσεις δελτίων της ίδιας της παραγγελίας.');
    if (scope !== 'natl' && d.stopsFailed) add('Δεν διαβάστηκαν οι ημερομηνίες των στάσεων.', 'Η αρίθμηση ακολουθεί την 1η στάση· σε φορτία με στάσεις σε πολλές ημέρες μπορεί να διαφέρει από το Weekly.');
    if (scope !== 'natl' && d.parentsFailed) add('Δεν διαβάστηκαν οι αρχικές των σπασμένων.', 'Τα σκέλη τους γράφουν «αρχική εκτός ανάγνωσης» και δεν αθροίζονται.');
    if (d.set && d.set.stockFailed) add('Δεν διαβάστηκαν οι παρτίδες.', 'Τα κομμάτια δεν αθροίζονται· η παρτίδα φαίνεται μπλοκαρισμένη χωρίς έλεγχο.');
    if (d.refFailed) add('Δεν διαβάστηκαν οχήματα, οδηγοί και συνεργάτες.', 'Η ΑΝΑΘΕΣΗ μπορεί να γράφει «—» ή σκέτο «συνεργάτης»· τα ποσά δεν επηρεάζονται.');
    if (d.clientsFailed) add('Δεν διαβάστηκαν τα ονόματα πελατών.', 'Η στήλη ΠΕΛΑΤΗΣ γράφει «—» όπου λείπει όνομα· τα ποσά δεν επηρεάζονται.');
    return out;
  }
  function _fails(d, m, scope, undatedN) {
    const out = _failList(d, m, scope);
    const html = out.map(x => `<div class="ow4-fail" role="alert"><span class="ow4-dot"></span><b>${esc(x.head)}</b> <span>${esc(x.body)}</span><button type="button" class="ow4-link" data-owvretry="1">Ξαναδοκιμή</button></div>`);
    if (undatedN) {
      // Grey dot: a fact, not a failure — such an order belongs to no week.
      html.push(`<div class="ow4-fail ow4-info"><span class="ow4-dot"></span><b>${undatedN} ${undatedN === 1 ? 'παραγγελία' : 'παραγγελίες'} χωρίς ημερομηνία δεν ${undatedN === 1 ? 'ανήκει' : 'ανήκουν'} σε εβδομάδα.</b> <span>Τη${undatedN === 1 ? '' : 'ς'} βρίσκεις στην «Προς τιμολόγηση» → όλες οι ατιμολόγητες.</span><button type="button" class="ow4-link" data-owvgo="invoicing">Προς τιμολόγηση →</button></div>`);
    }
    return html.join('');
  }

  function _paint(ctx) {
    const O = OC(), d = S.data, scope = ctx.scope;
    const stateOf = _stateFn(d.set);
    const m = buildWeek({ week: S.week, intl: d.intl, natl: d.natl, rts: d.rts, cancelled: d.cancelled, stopDates: d.stopDates });
    // The board's numbers (null = they could not be worked out: every row says «—», never a guess).
    const nums = scope !== 'natl' ? _numbers(d) : null;
    S.rowsAll = [...m.rows, ...m.noRt];
    for (const [i, r] of S.rowsAll.entries()) {
      r.nos = nums ? rowNumbers(r, nums) : [];
      r.docI = i;
      // Each order line shows the number of the Weekly line that draws it (owner 2/11: compared line by line).
      for (const l of r.legs) l.no = nums ? legNumber(l, nums) : 'failed';
    }
    const natRows = scope !== 'intl' && !d.natlFailed
      ? natNumberOrder(numberNationals(pairNationals({ week: S.week, natl: d.natl, loads: d.natLoads, intl: d.intl }), _natBoardOnce(d))) : [];
    natRows.forEach((r, i) => { r.docI = i; });
    S.model = m; S.natRows = natRows;
    const inScope = r => scope === 'all' || r._type === scope;
    const showI = scope !== 'natl', showN = scope !== 'intl';
    const tI = totals(showI ? m.weekIntl : [], stateOf);
    const tN = totals(showN && !d.natlFailed ? m.weekNatl : [], stateOf);
    const tAll = totals([...(showI ? m.weekIntl : []), ...(showN ? m.weekNatl : [])], stateOf);

    // ── week strip ──
    const today = O.today();
    const recsOfWeek = w => [...d.intl.filter(r => !isSplitLeg(r) && !isPiece(r)), ...d.natl].filter(r => inScope(r) && O.weekStartOf(r) === w);
    const prevT = totals(recsOfWeek(O.addDays(S.week, -7)), stateOf);
    const strip = d.strip.map(w => {
      const t = totals(recsOfWeek(w), stateOf), st = weekStatus(t);
      return `<button type="button" class="ow4-wk${w === S.week ? ' on' : ''}" data-owvweek="${w}" aria-pressed="${w === S.week}">
        <span class="ow4-wk-r">${esc(O.weekLabel(w))}</span>
        <span class="ow4-wk-v">${esc([t.n ? (t.sum > 0 ? O.eurSym(t.sum) : '—') : '', st.text, showN && d.natlFailed ? 'χωρίς εθνικά' : ''].filter(Boolean).join(' · '))}</span></button>`;
    }).join('');

    // An order with no date is in no week — said, never lost (§10, grey).
    let undated = 0;
    if (!d.setFailed) for (const r of OrdersData.all(d.set)) if (inScope(r) && !O.weekDateOf(r) && stateOf(r).key !== 'invoiced' && !isVsNational(r)) undated++;

    // ── summary line (owner α: the invoicing words as the code computes them) ──
    const natGap = showN && d.natlFailed ? ' · χωρίς εθνικά' : '';
    const pp = [];
    if (tAll.readyN) pp.push(`<span>${tAll.readyN} προς κοπή <span class="ow4-num">${O.eur(tAll.readySum)}</span></span>`);
    if (tAll.blocked.price) pp.push(`<span><span class="ow4-dot"></span>${esc(tAll.blocked.price + ' χωρίς τιμή → owner')}</span>`);
    // §11: an empty week has nothing to chase — no line at all.
    const sumLine = !tAll.n ? '' : `<div class="ow4-sum">
      <span class="ow4-sum-h">Ατιμολόγητες ${tAll.openN}${tAll.openSum > 0 ? ` · <span class="ow4-num">${O.eurSym(tAll.openSum)}</span>` : ''}${esc(natGap)}</span>
      ${pp.join('')}
      <span class="ow4-sum-r">${tAll.oldest != null ? `<span class="ow4-g">παλαιότερη εκκρεμής ${tAll.oldest} ${tAll.oldest === 1 ? 'ημέρα' : 'ημέρες'}</span>` : ''}
        <button type="button" class="ow4-link" data-owvgo="invoicing">Προς τιμολόγηση →</button></span></div>`;

    // ── footnote marks ──
    const star = [], dag = [];
    const markOf = rowMarks;

    // ── international board ──
    let intlHtml = '';
    if (showI) {
      const body = [];
      const rowsAll = m.rtFailed ? [] : m.rows;
      for (const r of rowsAll) for (const l of r.legs) if (l.rec && !l.inWeek && !l.piece && !l.parentMissing && !l.cancelled && O.hasPrice(l.rec.fields)) star.push({ who: r.code, amt: O.price(l.rec.fields), w: l.week, sec: 'Διεθνή' });
      const rowH = r => _rtRowHtml(r, stateOf, markOf(r), m.rtFailed);
      if (m.rtFailed) {
        // §10: without RTs every order stands alone, so the days would all lie
        // «καμία κίνηση» — only the ΧΩΡΙΣ RT list is drawn.
        body.push(_secHead('ΧΩΡΙΣ RT', m.noRt.length + ' παραγγ.'));
        m.noRt.slice().sort(byDayThenRow).forEach(r => body.push(rowH(r)));
      } else if (S.mode === 'vehicle') {
        for (const g of groupRows(m.rows, 'vehicle', r => vehicleOf(r.vehicleRec).key)) {
          // A partner groups by company (its plates differ per trip), so the head
          // names the company only — never the first trip's plates for all.
          const gv = vehicleOf(g.rows[0].vehicleRec);
          body.push(_secHead(gv.kind === 'partner' ? gv.who : gv.text, g.rows.length + ' RT'));
          g.rows.forEach(r => body.push(rowH(r)));
        }
      } else {
        const sec = daySections(S.week, m.rows);
        for (const dd of sec.days) {
          if (!dd.rows.length) { body.push(`<div class="ow4-day ow4-day-0">${esc(dayFull(dd.day))} · καμία κίνηση</div>`); continue; }
          body.push(`<div class="ow4-day">${esc(dayLabel(dd.day))}</div>`);
          dd.rows.forEach(r => body.push(rowH(r)));
        }
        if (sec.moved.length) { body.push('<div class="ow4-day">ΜΕΤΑΦΕΡΘΗΚΕ ΣΕ ΑΥΤΗ ΤΗΝ ΕΒΔΟΜΑΔΑ</div>'); sec.moved.forEach(r => body.push(rowH(r))); }
        if (sec.other.length) { body.push('<div class="ow4-day">ΧΩΡΙΣ ΗΜΕΡΟΜΗΝΙΑ</div>'); sec.other.forEach(r => body.push(rowH(r))); }
      }
      if (!m.rtFailed && m.noRt.length) {
        body.push('<div class="ow4-day">ΧΩΡΙΣ RT</div>');
        m.noRt.slice().sort(byDayThenRow).forEach(r => body.push(rowH(r)));
      }
      const nExp = m.weekIntl.filter(r => r.fields['Direction'] !== 'Import').length, nImp = m.weekIntl.length - nExp;
      const home = m.rows.filter(r => !r.guest).length;
      const guestW = [...new Set(m.rows.filter(r => r.guest).map(r => O.dm(r.homeWeek)))];
      const guestN = m.rows.length - home;
      const meta = [`${m.weekIntl.length} ${m.weekIntl.length === 1 ? 'παραγγελία' : 'παραγγελίες'}`,
        m.rtFailed ? 'δρομολόγια —' : `${home} ${home === 1 ? 'δρομολόγιο' : 'δρομολόγια'}${guestN ? ` + ${guestN} από ${guestW.join(', ')}` : ''}`].join(' · ');
      intlHtml = `<section class="ow4-sec"><h3 class="ow4-h">Διεθνείς <span>${esc(meta)}</span></h3>
        <div class="ow4-card">${_headHtml('intl', nExp, nImp)}${body.join('')}</div></section>`;
    }

    // ── national board (§08) ──
    let natlHtml = '';
    if (showN) {
      let inner;
      if (d.natlFailed) inner = '<div class="ow4-day ow4-day-0">Οι εθνικές δεν διαβάστηκαν — «—», όχι μηδέν.</div>';
      else if (!natRows.length) inner = '<div class="ow4-day ow4-day-0">Καμία εθνική παραγγελία αυτή την εβδομάδα.</div>';
      else {
        for (const r of natRows) for (const s of [r.kat, r.ano]) if (s && s.kind === 'order' && !s.inWeek && O.hasPrice(s.rec.fields) && !isVsNational(s.rec)) star.push({ who: O.numLabel(s.rec), amt: O.price(s.rec.fields), w: s.week, sec: 'Εθνικά' });
        inner = natRows.map(r => _natRowHtml(r, stateOf)).join('');
      }
      const nKat = m.weekNatl.filter(r => r.fields['Direction'] !== 'South→North').length, nAno = m.weekNatl.length - nKat;
      const meta = d.natlFailed ? '—' : `${m.weekNatl.length} ${m.weekNatl.length === 1 ? 'παραγγελία' : 'παραγγελίες'}`;
      natlHtml = `<section class="ow4-sec"><h3 class="ow4-h">Εθνικές <span>${esc(meta)}</span></h3>
        <div class="ow4-card">${_headHtml('natl', d.natlFailed ? null : nKat, d.natlFailed ? null : nAno)}${inner}</div></section>`;
    }

    // ── Κατάσταση εβδομάδας ──
    for (const r of tAll.unpricedRecs) dag.push(r);
    const pct = O.addDays(S.week, 6) < today && !(showN && d.natlFailed) ? pctVsPrev(tAll.sum, prevT.sum) : null;
    const sub = [`${dayShort(S.week)} – ${dayShort(O.addDays(S.week, 6))}`,
      pct == null ? '' : `τζίρος ${pct >= 0 ? '+' : '−'}${Math.abs(pct)}% σε σχέση με ${O.weekLabel(O.addDays(S.week, -7))}`,
      tAll.n ? `τιμολογημένες ${tAll.invN} από ${tAll.n}` : '',
      'καθαρά ποσά, χωρίς ΦΠΑ'].filter(Boolean).join(' · ');
    const starIn = sec => star.some(x => x.sec === sec);
    const dagIn = type => tAll.unpricedRecs.some(r => r._type === type);
    const marks = (s, g) => (s || g) ? `<sup class="ow4-mk">${s ? '*' : ''}${g ? '†' : ''}</sup>` : '';
    const money = (t, failed) => failed || !t.n ? ['—', '—', '—'] : [O.eur(t.sum), O.eur(t.invSum), O.eur(t.openSum)];
    const stRows = [];
    if (showI) { const v = money(tI, false); stRows.push(`<tr><th>Διεθνή</th><td>${v[0]}${tI.n ? marks(starIn('Διεθνή'), dagIn('intl')) : ''}</td><td>${v[1]}</td><td>${v[2]}</td></tr>`); }
    if (showN) { const v = money(tN, d.natlFailed); stRows.push(`<tr><th>Εθνικά</th><td>${v[0]}${tN.n && !d.natlFailed ? marks(starIn('Εθνικά'), dagIn('natl')) : ''}</td><td>${v[1]}</td><td>${v[2]}</td></tr>`); }
    const vt = money(tAll, false);
    const stHtml = `<section class="ow4-state"><h3 class="ow4-h">Κατάσταση εβδομάδας <span>${esc(sub)}</span></h3>
      <table class="ow4-st"><colgroup><col class="ow4-st-c0"><col class="ow4-st-c1"><col><col></colgroup><thead><tr><th></th><th>ΤΖΙΡΟΣ €</th><th>ΤΙΜΟΛΟΓΗΜΕΝΑ €</th><th>ΑΤΙΜΟΛΟΓΗΤΑ €</th></tr></thead>
      <tbody>${stRows.join('')}</tbody>
      <tfoot><tr><th>Σύνολο εβδομάδας${esc(natGap)}</th><td>${vt[0]}${tAll.n ? marks(star.length > 0, tAll.unpriced > 0) : ''}</td><td>${vt[1]}</td><td>${vt[2]}</td></tr></tfoot></table>
      ${tAll.n || (showN && d.natlFailed) ? '' : '<p class="ow4-note">Καμία παραγγελία με ημερομηνία σε αυτή την εβδομάδα.</p>'}
      ${_footnotes(star, dag)}</section>`;

    // What the printed week draws (owner 3/11, printDoc): THIS paint's model,
    // numbers, totals and marks — the paper never reads or counts again.
    S.print = { week: S.week, m, natRows, tI, tN, tAll, star: star.slice(), dag: dag.slice(), stateOf,
      fails: _failList(d, m, scope), numsOk: !!nums, showI, showN, stopDates: d.stopDates };

    // A card open before this repaint (the clips arriving, «Ανά ημέρα/όχημα»)
    // opens again on the fresh record — a repaint never closes it under her.
    const wasOpen = _openCardNow();
    _edKeep();
    ctx.body.innerHTML = `<div class="ow4">
      ${_fails(d, m, scope, undated)}
      <div class="ow4-strip"><button type="button" class="ow4-arr" data-owvshift="-1" aria-label="Προηγούμενη εβδομάδα">‹</button>${strip}<button type="button" class="ow4-arr" data-owvshift="1" aria-label="Επόμενη εβδομάδα">›</button></div>
      ${sumLine}${intlHtml}${natlHtml}${stHtml}</div>${CARDS_HTML}${DOCS_HTML}`;
    ctx.body.onclick = _onClick;
    // What she types is kept as she types: the card repaints its whole panel when its stops arrive.
    ctx.body.oninput = e => { if (e.target.closest && e.target.closest('#owvEd')) { _edKeep(); _edHint(); } };
    // ΑΝΑΘΕΣΗ, ΤΠΥ and ΠΟΣΟ are buttons for the keyboard too (role=button, tabindex 0); Enter in the editor saves
    ctx.body.onkeydown = e => {
      if (!e.target.closest) return;
      if (e.key === 'Enter' && e.target.closest('#owvEd')) { if (e.target.matches('input:not([type=checkbox])')) { e.preventDefault(); _edSave(); } return; }
      if (e.key !== 'Enter' && e.key !== ' ') return;
      const c = e.target.closest('[data-owved]');
      if (c) { e.preventDefault(); return _edOpen(c); }
      const d = e.target.closest('[data-owvdoc]');
      if (d) { e.preventDefault(); _installDocsEsc(); _openDocs(Number(d.dataset.owvdoc)); }
      const nd = e.target.closest('[data-owvnatdoc]');
      if (nd) { e.preventDefault(); _installDocsEsc(); _openNatDocs(Number(nd.dataset.owvnatdoc)); }
    };
    if (wasOpen) {
      // A repaint, not an opening: no slide-in (oi-slide), and she stays where she had scrolled.
      const p = document.getElementById(wasOpen.type === 'intl' ? 'intlDetail' : 'natlDetail');
      if (p) p.style.animation = 'none';
      _openCard(wasOpen.type, wasOpen.id, true, wasOpen.rt);
      if (p) p.scrollTop = wasOpen.top;
    }
    _fitAll(ctx.body);
    _watchFit(ctx.body);
    _edMount();
  }

  // ── Fitting (§12 #06 / #09; owner rule: never less than one whole word) ──
  // Each order line is fitted on its own, after paint and on every width
  // change: the route takes what the client does not need (the route is cut
  // first), but never less than «from → first word of the destination» (+N
  // boxes whole); the client never less than its first word + «…». Rows keep
  // the shared column split when everything fits, so the columns line up. When
  // even the floors do not fit (open sidebar on a narrow screen) the card
  // scrolls sideways instead of cutting a word. CSS alone cannot do this: the
  // floors are per row, the tracks are per row grid.
  let _cv = null;
  const _fontOf = el => { const cs = getComputedStyle(el); return `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; };
  const _tw = (font, txt) => { if (!_cv) _cv = document.createElement('canvas').getContext('2d'); _cv.font = font; return _cv.measureText(txt).width; };
  // As many whole words of `full` as fit in `avail` px, «…» when some are left.
  function _fitWords(el, full, avail) {
    const font = _fontOf(el), words = String(full || '').split(' ').filter(Boolean), ell = _tw(font, '…');
    if (_tw(font, words.join(' ')) <= avail) { el.textContent = words.join(' '); return false; }
    let acc = '';
    for (const w of words) { const c = acc ? acc + ' ' + w : w; if (_tw(font, c) + ell <= avail) acc = c; else break; }
    el.textContent = acc ? acc + '…' : (ell <= avail ? '…' : '');
    return true;
  }
  // ONE route width per side of a card (owner 2/11/2026, «δεν υπάρχει καλή
  // ευθυγράμμιση»): the header, every row and every sub-row share it, so each
  // column starts on the same x down the card. It is the widest route that still
  // leaves every client whole (never above the shared split's share unless a
  // route needs it), and never below the widest whole-word floor («from → first
  // word of the destination»): a longer route then cuts its tail by whole words,
  // a longer client cuts with «…» and its title. When even the floors do not fit,
  // the card scrolls sideways (_fitCard) — a word is never cut.
  function _fitSide(card, side) {
    const all = [...card.querySelectorAll(`.ow4-row .ow4-${side} .ow4-sub:not(.ow4-none)`)];
    const subs = all.filter(sub => !sub.closest('.ow4-hd'));
    if (!subs.length) return 0;
    const s0 = subs[0], cs = getComputedStyle(s0), kids = s0.children;
    const gap = parseFloat(cs.columnGap) || 0;
    const inner = s0.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const fixed = side === 'l' ? kids[2].offsetWidth + kids[3].offsetWidth : kids[0].offsetWidth + kids[1].offsetWidth;
    const A = inner - fixed - 3 * gap;                       // route + client + their gap
    const R = Math.floor((A - gap) * (side === 'l' ? 1 / 2.1 : 0.9 / 2.05));   // the shared split
    const first = t => String(t || '').trim().split(/\s+/)[0] || '';
    const rows = [];
    let fullMax = 0, floorMax = 0, cMax = 0, cFloorMax = 0;
    for (const sub of subs) {
      const route = sub.querySelector('.ow4-route'), cl1 = sub.querySelector('.ow4-cl1'), cl2 = sub.querySelector('.ow4-cl2');
      if (!route || !cl1) continue;
      const tailEl = route.querySelector('.ow4-rt'), tail = route.dataset.tail || '';
      // measured on the whole tail: a previous fit may have cut it
      if (tail) tailEl.textContent = tail;
      let fixedR = 0;
      for (const ch of route.children) if (ch !== tailEl) fixedR += ch.getBoundingClientRect().width + (parseFloat(getComputedStyle(ch).marginLeft) || 0);
      const tcs = getComputedStyle(tailEl), tf = _fontOf(tailEl), mL = parseFloat(tcs.marginLeft) || 0;
      const full = Math.ceil(fixedR + (tail ? mL + _tw(tf, tail) : 0)) + 1;
      const floor = Math.ceil(fixedR + (tail ? mL + _tw(tf, '…') : 0)) + 1;
      const cf = _fontOf(cl1), c = Math.ceil(_tw(cf, cl1.textContent)) + 1;
      const cFloor = Math.ceil(Math.max(_tw(cf, first(cl1.textContent) + '…'), cl2 ? _tw(_fontOf(cl2), first(cl2.textContent) + '…') : 0)) + 1;
      rows.push({ route, tailEl, tail, fixedR, mL, floor, c });
      fullMax = Math.max(fullMax, full); floorMax = Math.max(floorMax, floor);
      cMax = Math.max(cMax, c); cFloorMax = Math.max(cFloorMax, cFloor);
    }
    if (!rows.length) return 0;
    const w = Math.floor(Math.max(floorMax, Math.min(Math.max(R, fullMax), A - gap - cMax, Math.max(R, A - gap - cFloorMax))));
    for (const sub of all) sub.style.setProperty('--ow4-rw', w + 'px');
    for (const r of rows) {
      const cut = r.tail ? _fitWords(r.tailEl, r.tail, w - r.fixedR - r.mL - 1) : false;
      // For the reader and the critics' rig: was the route shortened? 'floor' =
      // the route is down to its whole-word floor and the client is still cut:
      // rule (a) outranks (b), nothing more can give.
      r.route.dataset.cut = cut ? 'tail' : (A - gap - w < r.c && w <= r.floor ? 'floor' : '');
    }
    return Math.max(0, w + gap + cFloorMax - A);
  }
  function _fitCard(card) {
    card.classList.remove('ow4-scroll');
    card.style.removeProperty('--ow4-minw');
    card.style.removeProperty('--ow4-gap');
    const fit = () => Math.max(_fitSide(card, 'l'), _fitSide(card, 'r'));
    // §12 #09: 20px gaps at 1440, down to 12px only when a whole word needs it.
    if (fit() <= 0) return;
    card.style.setProperty('--ow4-gap', '12px');
    for (let pass = 0; pass < 3; pass++) {
      const need = fit();
      if (need <= 0) return;
      card.classList.add('ow4-scroll');
      const cur = parseFloat(card.style.getPropertyValue('--ow4-minw')) || card.clientWidth;
      // Once it scrolls anyway, scroll to the 1440 frame's width (1240) at
      // least, so the clients get their room too — not just the floors.
      card.style.setProperty('--ow4-minw', Math.ceil(Math.max(cur + 2 * need + 4, pass === 0 ? 1240 : 0)) + 'px');
    }
  }
  // The verdict line keeps the Σ on its own line: whole words, «…», title.
  function _fitVerdicts(root) {
    root.querySelectorAll('.ow4-vd').forEach(el => {
      el.textContent = el.dataset.full || '';
      if (el.scrollWidth > el.clientWidth + 1) _fitWords(el, el.dataset.full, el.clientWidth - 1);
    });
  }
  // «Κατάσταση εβδομάδας»: ΤΖΙΡΟΣ ends where Σ RT ends (design), the other two
  // share the rest. Only when the board does not scroll sideways.
  function _alignState(root) {
    const st = root.querySelector('.ow4-st'), c0 = root.querySelector('.ow4-st-c0'), c1 = root.querySelector('.ow4-st-c1');
    const card = root.querySelector('.ow4-card'), sig = card && card.querySelector('.ow4-hd .ow4-asg');
    if (!st || !c0 || !c1) return;
    if (!sig || card.classList.contains('ow4-scroll')) { c0.style.width = ''; c1.style.width = ''; return; }
    const td = st.querySelector('tbody td, tfoot td');
    const pad = td ? parseFloat(getComputedStyle(td).paddingRight) || 0 : 0;
    const sigR = sig.getBoundingClientRect().right - (parseFloat(getComputedStyle(sig).paddingRight) || 0);
    const left = st.getBoundingClientRect().left, W1 = 170;
    c1.style.width = W1 + 'px';
    c0.style.width = Math.max(120, Math.round(sigR + pad - left - W1)) + 'px';
  }
  function _fitAll(root) {
    if (!root || typeof document === 'undefined') return;
    root.querySelectorAll('.ow4-card').forEach(_fitCard);
    _fitVerdicts(root);
    _alignState(root);
  }
  // Re-fit on every width change of the board — a sidebar toggle changes it
  // without a window resize — and once the web fonts have arrived (metrics
  // measured on the fallback font are 2–3px off).
  function _watchFit(root) {
    if (S.ro) S.ro.disconnect();
    const run = () => { if (S.ctx && S.ctx.isCurrent()) _fitAll(S.ctx.body); };
    if (typeof ResizeObserver !== 'undefined') {
      let raf = 0, lastW = -1;
      S.ro = new ResizeObserver(ents => {
        const w = Math.round(ents[0].contentRect.width);
        if (w === lastW) return;
        lastW = w; cancelAnimationFrame(raf); raf = requestAnimationFrame(run);
      });
      const el = root.querySelector('.ow4');
      if (el) S.ro.observe(el);
    }
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(run);
  }

  function _footnotes(star, dag) {
    const O = OC(), out = [];
    const cap = (list, n) => list.length > n ? list.slice(0, n).join(' · ') + ` · και ${list.length - n} ακόμη` : list.join(' · ');
    if (star.length) {
      const secs = [...new Set(star.map(x => x.sec))].map(s => 'στα ' + s).join(', ');
      out.push(`<p>* Στα Σ με «*», ${esc(secs)} και στο Σύνολο: χωρίς τα γκρι ποσά, που μετρούν σε άλλη εβδομάδα — ${esc(cap(star.map(x => `${x.who} ${O.eur(x.amt)} ${weekMark(x.w)}`), 12))}.</p>`);
    }
    if (dag.length) {
      const secs = [...new Set(dag.map(r => r._type === 'natl' ? 'στα Εθνικά' : 'στα Διεθνή'))].join(', ');
      const what = dag.length === 1 ? 'την 1 παραγγελία χωρίς τιμή' : `τις ${dag.length} παραγγελίες χωρίς τιμή`;
      out.push(`<p>† Στα Σ με «†», ${esc(secs)} και στο Σύνολο: χωρίς ${what} — ${esc(cap(dag.map(r => O.numLabel(r) + (r._type === 'natl' ? ' (εθνική)' : ' (διεθνής)')), 12))}.</p>`);
    }
    return out.length ? `<div class="ow4-foot">${out.join('')}</div>` : '';
  }

  // Two-line sticky column header (§01). `kind` intl | natl.
  function _headHtml(kind, nL, nR) {
    const intl = kind === 'intl';
    const cnt = n => n == null ? '' : ` <span>${n}</span>`;
    return `<div class="ow4-row ow4-hd${intl ? '' : ' ow4-nat'}">
      <div class="ow4-c-rt"><i></i><b>${intl ? 'RT' : 'ΗΜΕΡΑ'}</b></div>
      <div class="ow4-side ow4-l"><i>${intl ? 'ΕΞΑΓΩΓΗ' : 'ΚΑΘΟΔΟΣ'}${cnt(nL)}</i><div class="ow4-sub"><b>ΔΙΑΔΡΟΜΗ</b><b>ΠΕΛΑΤΗΣ</b><b>ΤΠΥ</b><b class="ow4-n">ΠΟΣΟ €</b></div></div>
      <div class="ow4-asg"><i>ΑΝΑΘΕΣΗ</i><div class="ow4-asg-h"><b>ΟΧΗΜΑ</b><b class="ow4-n">${intl ? 'Σ RT €' : 'Σ €'}</b></div></div>
      <div class="ow4-side ow4-r"><i>${intl ? 'ΕΙΣΑΓΩΓΗ' : 'ΑΝΟΔΟΣ'}${cnt(nR)}</i><div class="ow4-sub"><b class="ow4-n">ΠΟΣΟ €</b><b>ΤΠΥ</b><b>ΠΕΛΑΤΗΣ</b><b>ΔΙΑΔΡΟΜΗ</b></div></div></div>`;
  }
  const _secHead = (label, meta) => `<div class="ow4-day">${esc(label)} <span>${esc(meta)}</span></div>`;

  // One order inside a side (§01/§02): route · client · ΤΠΥ · amount (mirrored
  // on the import side). `l` = a leg { rec, inWeek, week, piece, dupOf, … }.
  function _legCells(l, side, stateOf, natlAnchorDay) {
    const O = OC();
    const cells = { route: '', client: '', tpy: '', amt: '' };
    if (!l.rec) {
      cells.amt = `<span class="ow4-d" title="Η παραγγελία δεν είναι στο εύρος που διαβάστηκε">#${esc(l.orderId)} εκτός εύρους</span>`;
    } else {
      const f = l.rec.fields || {}, e = endsOf(l.rec);
      const split = routeSplit(e.from || '—', e.to || '—');
      const nBox = n => n > 0 ? `<span class="ow4-pn">+${n}</span>` : '';
      const fromHtml = esc(e.from || '—') + nBox(e.nFrom);
      const headRest = esc(split.head.slice((e.from || '—').length));
      const full = `${e.from || '—'}${e.nFrom ? ' +' + e.nFrom : ''} → ${e.to || '—'}${e.nTo ? ' +' + e.nTo : ''}`;
      // The national ΚΑΘΟΔΟΣ that sets the row's day shows only «→ delivery».
      const dates = natlAnchorDay ? `<span class="ow4-ar">→</span> ${esc(dayShort(e.del))}`
        : `${esc(dayShort(e.load) || '—')} <span class="ow4-ar">→</span> ${esc(dayShort(e.del) || '—')}`;
      // data-tail: the words after the destination's first one — _fitRow shows
      // as many WHOLE words of it as fit, never a partial word or code.
      cells.route = `<div class="ow4-l1 ow4-route" title="${esc(full)}" data-tail="${esc(split.tail.trim())}">${l.no === undefined ? '' : _noHtml(l.no, l.noWhy, l.natNo)}<span class="ow4-rh">${fromHtml}${headRest.replace('→', '<span class="ow4-ar">→</span>')}</span><span class="ow4-rt">${esc(split.tail.trim())}</span>${nBox(e.nTo)}</div><div class="ow4-l2 ow4-ell">${dates}</div>`;
      const cl = clientRaw(f) || '—';
      const refs = [O.numLabel(l.rec), f['Reference'], f['Veroia Switch'] ? 'VS' : ''].filter(Boolean).join(' · ');
      cells.client = `<div class="ow4-l1 ow4-ell ow4-cl1" title="${esc(cl)}">${esc(cl)}</div><div class="ow4-l2 ow4-ell ow4-cl2" title="${esc(refs)}">${O.docClip(l.rec, l.rec && l.rec._type)}${esc(refs)}</div>`;
      const has = O.hasPrice(f), st = stateOf(l.rec), tp = tpyOf(l.rec, st);
      cells.tpy = `<span class="ow4-tpy${tp.cls ? ' ' + tp.cls : ''}" title="${esc(tp.title)}">${tp.cls === 'bad' ? '<span class="ow4-dot"></span>' : ''}${esc(tp.text)}</span>`;
      if (l.cancelled) cells.amt = '<span class="ow4-d" title="Ακυρωμένη — δεν αθροίζεται">ακυρωμένη</span>';
      else if (l.piece) cells.amt = `<span class="ow4-d" title="Τιμολογείται η παρτίδα">στην παρτίδα ${esc(OrdersStock.lotNumLabel(f))}</span>`;
      else if (l.parentMissing) cells.amt = '<span class="ow4-d" title="Η αρχική παραγγελία του σκέλους δεν διαβάστηκε">αρχική εκτός ανάγνωσης</span>';
      else if (l.dupOf) cells.amt = `<span class="ow4-d" title="Σκέλος σπασμένης — μετρά μία φορά">στο ${esc(l.dupOf)}</span>`;
      else if (isVsNational(l.rec)) cells.amt = `<span class="ow4-d">${has ? O.eur(O.price(f)) : '—'}</span>`;
      else if (!l.inWeek) cells.amt = `<span class="ow4-off-amt">${has ? O.eur(O.price(f)) : '—'}</span><span class="ow4-l2">${esc(weekMark(l.week))}</span>`;
      else cells.amt = has ? O.eur(O.price(f)) : '<span class="ow4-d" title="Χωρίς τιμή — δεν αθροίζεται">—</span>';
    }
    const off = l.rec && (!l.inWeek || l.piece || l.dupOf || l.parentMissing || l.cancelled) ? ' ow4-off' : '';
    const open = l.rec ? ` data-owvopen="${l.rec._type === 'natl' ? 'natl' : 'intl'}:${esc(l.rec.id)}"` : '';
    // ΤΠΥ / ΠΟΣΟ open the invoicing editor under this line (_edOpen) for whoever may invoice
    const ed = _editable(l), edAttr = (m, t) => (ed ? ` data-owved="${m}" role="button" tabindex="0" title="${t}"` : '');
    const c = [`<div class="ow4-c">${cells.route}</div>`, `<div class="ow4-c">${cells.client}</div>`,
      `<div class="ow4-c${ed ? ' ow4-edc' : ''}"${edAttr('tpy', 'ΤΠΥ · αυτοπαράδοση')}>${cells.tpy}</div>`,
      `<div class="ow4-c ow4-n${ed ? ' ow4-edc' : ''}"${edAttr('amt', 'Τιμή')}>${cells.amt}</div>`];
    return `<div class="ow4-sub trip-part${off}"${open}>${(side === 'l' ? c : c.reverse()).join('')}</div>`;
  }
  const _emptySide = text => `<div class="ow4-sub trip-part ow4-none"><div class="ow4-c">${text}</div></div>`;

  function _assignHtml(v, verdict, sumHtml, extra, docI, docAttr) {
    let top;
    if (v.kind === 'own' || (v.kind === 'partner' && v.plate)) top = `<span class="ow4-plate">${esc(v.plate)}</span> <span class="ow4-who ow4-ell" title="${esc(v.who)}">${esc(v.who)}</span>`;
    else if (v.kind === 'partner') top = `<span class="ow4-who ow4-ell" title="${esc(v.who)}">${esc(v.who)}</span>`;
    else top = `<span class="${v.text === '—' ? 'ow4-d' : 'ow4-asg-pa'}">${esc(v.text)}</span>`;
    // A click on ΑΝΑΘΕΣΗ shows the load's assignment document (_openDocs); the order card stays on the order.
    // docAttr: owvdoc (an international row, print.html) | owvnatdoc (a v5 national row, the driver sheet)
    const doc = docI != null ? ` data-${docAttr || 'owvdoc'}="${docI}" role="button" tabindex="0" title="Έγγραφο ανάθεσης"` : '';
    return `<div class="ow4-asg${doc ? ' ow4-asg-doc' : ''}"${doc}><div class="ow4-l1 ow4-veh">${extra || top}</div>
      <div class="ow4-asg-b"><span class="ow4-vd" title="${esc(verdict)}" data-full="${esc(verdict)}">${esc(verdict)}</span><span class="ow4-sig">${sumHtml}</span></div></div>`;
  }
  function _sumHtml(recs, mk) {
    // Only the turnover (sum, unpriced) is read here: the state is not needed.
    const O = OC(), sum = rowSum(recs);
    const marks = mk && (mk.s || mk.g) ? `<sup class="ow4-mk">${mk.s ? '*' : ''}${mk.g ? '†' : ''}</sup>` : '';
    return (sum > 0 ? O.eur(sum) : '—') + marks;
  }

  function _rtRowHtml(r, stateOf, mk, rtFailed) {
    const O = OC();
    const v = vehicleOf(r.vehicleRec);
    const verdict = rtInvoicing(r.counted, stateOf);
    const n = r.counted.filter(x => !isVsNational(x)).length;
    // RTs not read: whether the other side exists is unknown — «—», never «Χωρίς».
    const unknown = _emptySide('<span class="ow4-d" title="Τα δρομολόγια δεν διαβάστηκαν">—</span>');
    const exp = r.exp.length ? r.exp.map(l => _legCells(l, 'l', stateOf)).join('') : rtFailed ? unknown : _emptySide('<span class="ow4-g">Χωρίς εξαγωγή</span>');
    let imp;
    if (r.imp.length) imp = r.imp.map(l => _legCells(l, 'r', stateOf)).join('');
    else if (rtFailed) imp = unknown;
    else if (r.natLegs && r.natLegs.length) {
      // §03: a national load on the way back is a return, not an empty truck;
      // its price counts with the nationals (or the VS international order).
      imp = _emptySide(`<span class="ow4-g">${r.natLegs.some(x => x.dir === 'up') ? 'Άνοδος εθνικών' : 'Κάθοδος εθνικών'}</span>`);
    } else if (r.kind === 'rt' && v.kind === 'own' && r.exp.length) {
      // Weekly v4's words: own truck, export, nothing back = «Κενό γύρισμα».
      const last = r.exp[r.exp.length - 1].rec;
      const e = last ? endsOf(last) : null;
      const detail = e ? [e.del ? 'από ' + dayShort(e.del) : '', e.last].filter(Boolean).join(' · ') : '';
      imp = _emptySide(`<span class="ow4-g">Κενό γύρισμα</span>${detail ? ` <span class="ow4-d">· ${esc(detail)}</span>` : ''}`);
    } else imp = _emptySide('<span class="ow4-g">Χωρίς εισαγωγή</span>');
    const isRt = r.kind === 'rt';
    const tag = !isRt ? (rtFailed ? '' : 'χωρίς RT') : r.guest ? 'από ' + O.dm(r.homeWeek) : r.moved ? 'μεταφορά' : v.kind === 'partner' ? 'συνεργάτης'
      : r.exp.length > 1 || r.imp.length > 1 ? 'groupage' : '';
    const blk = verdict.kind === 'blocked';   // the price: the one block since B0
    // trip-row / trip-part: the heavier rule between two round trips (assets/style.css, owner 3/11)
    // data-owvrt: the card opened from this row shows the whole RT's route under the order's (_rtMountCard)
    return `<div class="ow4-row trip-row${blk ? ' ow4-blk' : ''}" data-owvopen="intl:${esc(r.openRec.id)}"${isRt ? ` data-owvrt="${esc(r.code)}"` : ''}>
      <div class="ow4-c-rt"><div class="ow4-l1">${isRt ? esc(r.code) : '<span class="ow4-d">—</span>'}</div>${tag ? `<div class="ow4-l2">${esc(tag)}</div>` : ''}</div>
      <div class="ow4-side ow4-l">${exp}</div>
      ${_assignHtml(v, verdictText(verdict, n), _sumHtml(r.counted, mk), '', _rowDocs(r).length ? r.docI : null)}
      <div class="ow4-side ow4-r">${imp}</div></div>`;
  }

  function _natRowHtml(r, stateOf) {
    const O = OC();
    const side = (s, which) => {
      const up = which === 'r';
      if (!s) return _emptySide(r.loadsFailed ? '<span class="ow4-d">—</span>' : `<span class="ow4-g">${up ? 'Χωρίς άνοδο' : 'Χωρίς κάθοδο'}</span>`);
      const word = s.dir === 'up' ? 'Άνοδος' : 'Κάθοδος';
      if (s.kind === 'vs') return _emptySide(`<span class="ow4-g" title="Την τιμή τη φέρει η διεθνής παραγγελία — δεν αθροίζεται εδώ">${word} VS${s.intlRec ? ' · ' + esc(O.numLabel(s.intlRec)) : ''}</span>`);
      if (s.kind === 'grp') return _emptySide(`<span class="ow4-g">${word} · μέσω ομαδοποίησης</span>`);
      if (s.kind === 'claimed') return _emptySide(`<span class="ow4-g">${word} · ${esc(O.numLabel(s.rec))} σε άλλη γραμμή</span>`);
      if (s.kind === 'unread') return _emptySide(`<span class="ow4-d" title="Το ζευγάρι υπάρχει αλλά η παραγγελία του δεν διαβάστηκε">${word} · εκτός εύρους</span>`);
      // the row's number on its order lines, as the internationals' (numberNationals: the Weekly National's)
      const no = natNoText(r);
      const leg = { rec: s.rec, inWeek: s.inWeek, week: s.week, piece: false, dupOf: null, parentMissing: false, no, noWhy: r.noWhy, natNo: true };
      return _legCells(leg, which, stateOf, which === 'l' && s.inWeek);
    };
    let v, extra = '';
    if (r.assign.kind === 'load') v = vehicleOf(r.assign.load);
    else if (r.assign.kind === 'v5') v = vehicleOfV5(r.assign.state);
    else {
      v = { kind: 'none', plate: '', who: '', text: '' };
      extra = r.assign.kind === 'grp' ? '<span class="ow4-asg-none">μέσω ομαδοποίησης</span>'
        : r.assign.kind === 'out' ? '<span class="ow4-asg-none" title="Εθνική που δεν μπήκε σε φορτίο">εκτός φορτίου</span>'
        : `<span class="ow4-d" title="${r.openRec && r.openRec._v5 === 'err' ? 'Η κατάσταση των εθνικών v5 δεν διαβάστηκε' : 'Τα φορτία εθνικών δεν διαβάστηκαν'}">—</span>`;
    }
    const verdict = rtInvoicing(r.counted, stateOf);
    const n = r.counted.filter(x => !isVsNational(x)).length;
    const mk = natMarks(r);
    const blk = verdict.kind === 'blocked';   // the price: the one block since B0
    return `<div class="ow4-row trip-row ow4-nat${blk ? ' ow4-blk' : ''}" data-owvopen="natl:${esc(r.openRec.id)}">
      <div class="ow4-c-rt"><div class="ow4-l1">${esc(dayShort(r.day) || '—')}</div>${v.kind === 'partner' ? '<div class="ow4-l2">συνεργάτης</div>' : ''}</div>
      <div class="ow4-side ow4-l">${side(r.kat, 'l')}</div>
      ${_assignHtml(v, verdictText(verdict, n), _sumHtml(r.counted, mk), extra, r.sheets && r.sheets.length ? r.docI : null, 'owvnatdoc')}
      <div class="ow4-side ow4-r">${side(r.ano, 'r')}</div></div>`;
  }

  function _onClick(e) {
    if (e.target.closest('#owvEd')) { const a = e.target.closest('[data-owvedact]'); if (a) _edAct(a); return; }
    const edc = e.target.closest('[data-owved]');
    if (edc) return _edOpen(edc);
    // The card's «Τιμολόγηση» lives as long as its card (× / Esc / another order), never closed by a click elsewhere.
    if (S.ed && !S.ed.busy && S.ed.where !== 'card') _edClose();
    const shift = e.target.closest('[data-owvshift]');
    if (shift) { S.week = OC().addDays(S.week, 7 * Number(shift.dataset.owvshift)); return _rerender(); }
    const wk = e.target.closest('[data-owvweek]');
    // Re-read, not repaint: the loaded window is centred on the old week, so the
    // new week's «previous week» (for the %) may sit outside it.
    if (wk) { if (wk.dataset.owvweek !== S.week) { S.week = wk.dataset.owvweek; _rerender(); } return; }
    if (e.target.closest('[data-owvretry]')) { S.force = true; return _rerender(); }
    const go = e.target.closest('[data-owvgo]');
    if (go) return OrdersHub.setView(go.dataset.owvgo);
    if (e.target.closest('[data-owvdocs="close"]')) return _closeDocs();
    const doc = e.target.closest('[data-owvdoc]');
    if (doc) { _installDocsEsc(); return _openDocs(Number(doc.dataset.owvdoc)); }
    const natDoc = e.target.closest('[data-owvnatdoc]');
    if (natDoc) { _installDocsEsc(); return _openNatDocs(Number(natDoc.dataset.owvnatdoc)); }
    const prt = e.target.closest('[data-owvdocprint]');
    if (prt) { const f = prt.closest('.owv-doc') && prt.closest('.owv-doc').querySelector('iframe'); if (f && f.contentWindow) f.contentWindow.print(); return; }
    const open = e.target.closest('[data-owvopen]');
    if (open) {
      const [type, id] = open.dataset.owvopen.split(':');
      const rtEl = open.closest('[data-owvrt]');
      _openCard(type, id, false, rtEl ? rtEl.dataset.owvrt : null);
    }
  }

  // ── Invoicing from the week (owner 3/11/2026, Eirini's main table: «να μπορεί να συμπληρώνει ΤΠΥ και
  // αυτοπαράδοση και διόρθωση τιμής … μέσω από την εβδομάδα», «να μην αλλάζει πολλές σελίδες»).
  // A click on an order's ΤΠΥ or ΠΟΣΟ opens a small editor under that line; Enter saves, Esc closes. Every
  // rule and every write is «Προς τιμολόγηση»'s (InvoiceOps, modules/orders_invoice_ops.js): who may write,
  // the fields, the date and duplicate-ΤΠΥ checks, «Αυτοπαράδοση», the locked price of an invoiced order,
  // the proof in the record the Worker returns; the row object is that view's own (annotate). A refusal
  // stays in the editor, under the line; a success IS the line, repainted from the record the Worker returned.
  const IO = () => (typeof InvoiceOps !== 'undefined' ? InvoiceOps : null);
  const ED_SET_FAILED = 'Η λίστα τιμολόγησης δεν φόρτωσε, οπότε ο έλεγχος διπλού ΤΠΥ δεν γίνεται — ο ΤΠΥ δεν γράφεται από εδώ. Ξαναδοκίμασε.';
  // An order line that carries its own invoicing: not a split leg (its parent does), a stock piece (its lot),
  // a cancelled or unread one, or an old VS national (the international order carries the price).
  function _editable(l) {
    return !!(l.rec && !l.cancelled && !l.piece && !l.parentMissing && !l.dupOf && !isSplitLeg(l.rec) && !isVsNational(l.rec)
      && IO() && IO().canWrite() && typeof OrdersInvoicingView !== 'undefined');
  }
  const _edSel = (type, id) => `.ow4-sub[data-owvopen="${type}:${id}"]`;
  function _edRec(e) { const d = S.data; return (d && e ? (e.type === 'natl' ? d.natl : d.intl).find(r => r.id === e.id) : null) || null; }
  function _clientName(id) {
    const r = (typeof getRefClients === 'function' ? getRefClients() : []).find(x => x.id === id);
    if (r && r.fields['Company Name']) return String(r.fields['Company Name']);
    return typeof _fhClientsMap !== 'undefined' && _fhClientsMap[id] ? String(_fhClientsMap[id]) : '';
  }
  // «Προς τιμολόγηση»'s row object (state, number, client) of the week's own record.
  function _edItem(rec) {
    const one = Object.assign({}, S.data.set, { intl: rec._type === 'intl' ? [rec] : [], natl: rec._type === 'natl' ? [rec] : [] });
    return OrdersInvoicingView.pure.annotate(one, _clientName)[0];
  }
  // The whole invoicing set, for the duplicate-ΤΠΥ check (as «Προς τιμολόγηση» checks it): once per editor.
  function _edItems() {
    const e = S.ed;
    if (!e.items) e.items = OrdersInvoicingView.pure.annotate(S.data.set, _clientName);
    return e.items;
  }
  // The week's record and the set's copy of it carry what the Worker answered (null = the column emptied).
  function _edApply(rec, fields) {
    const set = S.data.set, list = set && (rec._type === 'natl' ? set.natl : set.intl);
    const twin = list ? list.find(r => r.id === rec.id) : null;
    for (const r of twin && twin !== rec ? [rec, twin] : [rec]) {
      for (const [k, v] of Object.entries(fields)) { if (v === null) delete r.fields[k]; else r.fields[k] = v; }
    }
  }

  function _edHtml() {
    const e = S.ed, rec = _edRec(e);
    if (!rec) return '';
    const O = OC(), io = IO(), it = _edItem(rec), f = it.f, dr = e.draft || {}, today = O.today();
    const dis = e.busy ? ' disabled' : '';
    const val = (k, dflt) => esc(dr[k] != null ? dr[k] : dflt);
    const who = [it.num, it.client !== '—' ? it.client : ''].filter(Boolean).join(' · ');
    // In the card the order is already the card's title, and the card's × / Esc close both: no «who», no ×.
    // The cells choose ΤΠΥ or ΠΟΣΟ by where she clicked; the card has one place, so it offers both — except
    // before the price, when only the price can be written (owner 21/10: the price, then the ΤΠΥ).
    const modeSw = () => {
      if (it.state === 'blocked') return '';
      const cur = e.mode === 'amt' ? 'amt' : 'tpy';
      const b = (m, t) => `<button type="button" class="owv-ed-tab" data-owvedact="mode:${m}" aria-pressed="${cur === m}"${dis}>${t}</button>`;
      return `<span class="owv-ed-sw" role="group" aria-label="Τι διορθώνεις">${b('tpy', 'Τιμολόγιο')}${b('amt', 'Τιμή')}</span>`;
    };
    const head = t => e.where === 'card' ? `<div class="owv-ed-h"><b>${esc(t)}</b>${modeSw()}</div>`
      : `<div class="owv-ed-h"><b>${esc(t)}</b><span title="${esc(who)}">${esc(who)}</span><button type="button" class="owv-ed-x" data-owvedact="close" title="Κλείσιμο (Esc)" aria-label="Κλείσιμο">×</button></div>`;
    const err = e.err ? `<div class="owv-ed-err" role="alert">${esc(e.err)}</div>` : '';
    const save = t => `<button type="button" class="owv-ed-save" data-owvedact="save"${dis}>${e.busy ? 'Αποθήκευση…' : esc(t)} <kbd>Enter</kbd></button>`;
    const undo = `<button type="button" class="owv-ed-undo" data-owvedact="undo"${dis}>Αναίρεση τιμολόγησης</button>`;
    const selfBox = io.selfAllowed(it) ? `<label class="owv-ed-self"><input type="checkbox" data-owvedact="self"${dis}><b>Αυτοπαράδοση</b><span class="owv-ed-m">· δικό μας φορτίο, χωρίς ΤΠΥ</span></label>` : '';
    const tpyRow = (num, d, label) => `<div class="owv-ed-r"><label>Αριθμός (ΤΠΥ)<input class="owv-ed-in" data-owvedin="num" autocomplete="off" value="${val('num', num)}"${dis}></label>`
      + `<label>Ημερομηνία<input class="owv-ed-in" data-owvedin="date" type="date" max="${today}" value="${val('date', d)}"${dis}></label>${save(label)}</div>`;
    if (e.mode === 'amt' || it.state === 'blocked') {
      const what = O.isSelfDelivery(f) ? 'αυτοπαράδοση' : 'ΤΠΥ ' + (f['Invoice Number'] || '—');
      if (io.priceLocked(f)) {
        return head('Τιμή') + `<div class="owv-ed-m">${esc(io.priceLockText(f))} (${esc(what)}).</div>${err}<div class="owv-ed-foot">${undo}</div>`;
      }
      const blocked = it.state === 'blocked', inv = it.state === 'invoiced';
      const last = blocked && typeof OrdersNoPrice !== 'undefined' && OrdersNoPrice.lastPriceHint ? OrdersNoPrice.lastPriceHint(rec, OrdersData.all(S.data.set)) : null;
      const hint = blocked ? (last ? 'τελευταία τιμή ίδιας διαδρομής ' + O.eurSym(last.price) : 'πρώτη φορά αυτή η διαδρομή') + ' · Enter → μετά ο ΤΠΥ'
        : inv ? `Τιμολογημένη (${what})${O.isSelfDelivery(f) ? '' : ' · το τιμολόγιο στο ERP δεν αλλάζει από εδώ'} · Enter ρωτά πριν γράψει` : 'Enter αποθηκεύει';
      return head(blocked ? 'Χωρίς τιμή · πρώτα η τιμή' : inv ? 'Τιμή τιμολογημένης' : 'Τιμή')
        + `<div class="owv-ed-r"><label>Τιμή €<input class="owv-ed-in" data-owvedin="price" inputmode="decimal" autocomplete="off" value="${val('price', O.hasPrice(f) ? O.eur(O.price(f)) : '')}" placeholder="${last ? esc(O.eur(last.price)) : 'π.χ. 1.250,00'}"${dis}></label>${save(blocked ? 'Καταχώριση τιμής' : 'Διόρθωση τιμής')}</div>`
        + `<div class="owv-ed-hint owv-ed-m">${esc(hint)}</div>${blocked ? selfBox : ''}${err}`;
    }
    if (it.state === 'ready') {
      if (S.data.setFailed) return head('Τιμολόγιο ERP') + `<div class="owv-ed-m">${esc(ED_SET_FAILED)}</div>${selfBox}${err}`;
      return head('Τιμολόγιο ERP') + tpyRow('', today, 'Καταχώριση') + '<div class="owv-ed-hint" id="owvEdHint"></div>' + selfBox + err;
    }
    if (it.state === 'invoiced' && O.isSelfDelivery(f)) {
      return head('Αυτοπαράδοση') + `<div class="owv-ed-m">Χωρίς τιμολόγιο ERP — δικό μας φορτίο · ${esc(f['Invoice Date'] ? O.dm(f['Invoice Date']) : '—')}</div>${err}<div class="owv-ed-foot">${undo}</div>`;
    }
    if (it.state === 'invoiced') {
      return head('Τιμολόγιο ERP · διόρθωση') + tpyRow(f['Invoice Number'] || '', O.ymd(f['Invoice Date']) || today, 'Διόρθωση ΤΠΥ') + err
        + `<div class="owv-ed-foot">${undo}<span class="owv-ed-m">το τιμολόγιο στο ERP δεν ακυρώνεται από εδώ</span></div>`;
    }
    return '';
  }

  // Live lines under a new ΤΠΥ — no repaint, so the caret stays where it is.
  function _edHint() {
    const e = S.ed, box = document.getElementById('owvEd'), hint = document.getElementById('owvEdHint');
    const rec = _edRec(e);
    if (!box || !hint || !rec) return;
    const io = IO(), it = _edItem(rec), n = _edVal('num').trim(), dEl = box.querySelector('[data-owvedin="date"]');
    const dc = io.dateCheck(dEl ? dEl.value : '', OC().today());
    const dup = io.dupCheck(_edItems(), n, it);
    if (dEl) dEl.classList.toggle('bad', !!dc.error);
    hint.innerHTML = io.tpyHints(n, dc, dup).map(h => `<span class="owv-ed-${h.kind}">${esc(h.text)}</span>`).join('<br>');
  }
  function _edVal(k) { const i = document.querySelector(`#owvEd [data-owvedin="${k}"]`); return i ? i.value : ''; }
  // On screen = mounted and not inside a closed card (× / Esc only hide the card): a refusal said in a hidden
  // box would be silence.
  function _edShown() { const b = document.getElementById('owvEd'); return !!(b && !b.closest('.hidden')); }
  // The box goes with its card section when it lives in the card (an empty «Τιμολόγηση» is never left behind).
  function _edBoxOut() { const b = document.getElementById('owvEd'); if (b) (b.closest('.owv-card-inv') || b).remove(); }
  // What is typed survives a repaint (the clips arriving, a refusal) — she never retypes.
  function _edKeep() {
    const e = S.ed, box = document.getElementById('owvEd');
    if (!e || !box) return;
    const dr = {};
    box.querySelectorAll('[data-owvedin]').forEach(i => { dr[i.dataset.owvedin] = i.value; });
    if (Object.keys(dr).length) e.draft = dr;
  }
  function _edFocus() {
    const b = document.getElementById('owvEd');
    const i = b && (b.querySelector('input.owv-ed-in:not([disabled])') || b.querySelector('button:not([disabled]):not(.owv-ed-x)'));
    if (!i) return;
    i.focus();
    if (i.select && i.type !== 'date') i.select();
  }
  function _edRender() {
    const box = document.getElementById('owvEd');
    if (!box) return;
    box.innerHTML = _edHtml();
    _edHint();
  }
  function _edMount() {
    const e = S.ed, body = S.ctx && S.ctx.body;
    if (e && e.where === 'card') {
      // A repaint reopens the card (and cardPainted mounts it); a card closed meanwhile takes its section along.
      const c = _openCardNow();
      if (!c || c.type !== e.type || c.id !== e.id) _edClose();
      else if (!document.getElementById('owvEd')) _edMountCard(document.getElementById(e.type === 'intl' ? 'intlDetail' : 'natlDetail'));
      return;
    }
    _edBoxOut();
    if (!e || !body) return;
    const subs = [...body.querySelectorAll(_edSel(e.type, e.id))];
    const sub = subs[e.k] || subs[0];
    if (!sub || !sub.querySelector('[data-owved]') || !_edRec(e)) { S.ed = null; return; }
    sub.classList.add('ow4-ed-on');
    sub.insertAdjacentHTML('afterend', `<div class="owv-ed" id="owvEd" role="group" aria-label="Τιμολόγηση παραγγελίας">${_edHtml()}</div>`);
    _edHint();
    if (!e.busy) _edFocus();
  }
  function _edOpen(cell) {
    if (S.ed && S.ed.busy) return;
    const sub = cell.closest('.ow4-sub');
    if (!sub || !sub.dataset.owvopen || !S.ctx) return;
    const [type, id] = sub.dataset.owvopen.split(':');
    const k = [...S.ctx.body.querySelectorAll(_edSel(type, id))].indexOf(sub);
    const mode = cell.dataset.owved;
    if (S.ed && S.ed.type === type && S.ed.id === id && S.ed.k === k && S.ed.mode === mode) return _edFocus();
    // one thing open at a time: the documents and the order card give way to the editor
    _edClose();
    _closeDocs();
    if (typeof _oiCloseCard === 'function') _oiCloseCard();
    if (typeof closeNatlDetail === 'function') closeNatlDetail();
    _installEdEsc();
    S.ed = { type, id, k, mode, draft: null, err: '', busy: false, items: null };
    _edMount();
  }
  function _edClose() {
    if (!S.ed) return false;
    S.ed = null;
    _edBoxOut();
    document.querySelectorAll('.ow4-ed-on').forEach(x => x.classList.remove('ow4-ed-on'));
    return true;
  }
  function _edErr(msg) { _edKeep(); S.ed.err = msg; _edRender(); _edFocus(); }
  // A confirm dialog owns Esc while it is open (core/ui.js confirmAction).
  const _modalOpen = () => { const o = document.getElementById('modalOverlay'); return !!(o && o.classList.contains('open')); };
  let _edEscOn = false;
  function _installEdEsc() {
    if (_edEscOn) return; _edEscOn = true;
    document.addEventListener('keydown', ev => {
      // In the card, Esc is the card's own (it closes the card, and the section with it).
      if (ev.key !== 'Escape' || !S.ed || S.ed.where === 'card' || !document.getElementById('owvEd') || _modalOpen()) return;
      ev.preventDefault(); ev.stopImmediatePropagation();
      if (!S.ed.busy) _edClose();
    }, true);
  }

  // One write. A refusal (the Worker / 043 / 101 / 057 text, a 403) or a record that does not say what was sent
  // stays in the editor; if the editor is gone by then, a red toast says it — never silence.
  async function _edWrite(rec, fn) {
    const e = S.ed;
    e.busy = true; e.err = ''; _edRender();
    let fields;
    try { fields = await fn(); }
    catch (err) {
      const msg = 'Δεν γράφτηκε: ' + ((err && err.message) || 'άγνωστο σφάλμα');
      OrdersData.invalidate();
      if (S.ed === e && _edShown()) { e.busy = false; e.err = msg; _edRender(); _edFocus(); return null; }
      // The editor is gone (another view, another week): said here, and it never comes back disabled.
      if (S.ed === e) S.ed = null;
      if (typeof toast === 'function') toast(msg, 'error');
      return null;
    }
    _edApply(rec, fields);
    OrdersData.invalidate();
    if (typeof OrdersHub !== 'undefined' && OrdersHub.refreshBadges) OrdersHub.refreshBadges();
    if (S.ed === e) { e.busy = false; e.draft = null; e.items = null; e.err = ''; }
    return fields;
  }
  // After a write: the line repaints from the record (the editor stays open in `next` mode, or closes).
  // The old box goes first: what was typed in it is written, never carried into the next form.
  function _edDone(next) {
    if (S.ed && next) { S.ed.mode = next; S.ed.focus = true; _edBoxOut(); } else _edClose();
    if (S.ctx && S.ctx.isCurrent()) _paint(S.ctx);
  }

  async function _edSave() {
    const e = S.ed;
    if (!e || e.busy) return;
    const rec = _edRec(e);
    if (!rec) return _edClose();
    _edKeep();
    const io = IO(), it = _edItem(rec), dr = e.draft || {};
    if ('price' in dr) return _edPrice(rec, it, dr.price);
    if (!('num' in dr)) return;
    const num = String(dr.num || '').trim(), d = dr.date || '';
    if (!num) return _edErr('Συμπλήρωσε τον αριθμό ΤΠΥ του ERP');
    const dc = io.dateCheck(d, OC().today());
    if (dc.error) return _edErr('Ημερομηνία ' + dc.error);
    if (S.data.setFailed) return _edErr(ED_SET_FAILED);
    if (it.state === 'ready') {
      const dup = io.dupCheck(_edItems(), num, it);
      if (dup.other.length && !(await io.confirmDup(dup.other[0], num))) return _edFocus();
      if (await _edWrite(rec, () => io.writeInvoice(it, num, d))) _edDone(null);
      return;
    }
    if (it.state !== 'invoiced' || OrdersCommon.isSelfDelivery(it.f)) return;
    // «Διόρθωση ΤΠΥ»: nothing changed = nothing written
    if (num === String(it.f['Invoice Number'] || '') && d === OC().ymd(it.f['Invoice Date'])) return _edClose();
    if (!(await io.confirmEdit(it, num))) return _edFocus();
    const dup = io.dupCheck(_edItems(), num, it);
    if (dup.other.length && !(await io.confirmDup(dup.other[0], num, true))) return _edFocus();
    if (await _edWrite(rec, () => io.writeTpy(it, num, d))) _edDone(null);
  }
  async function _edPrice(rec, it, raw) {
    const io = IO();
    if (io.priceLocked(it.f)) return;
    const n = typeof OrdersNoPrice !== 'undefined' ? OrdersNoPrice.parsePrice(raw) : null;
    if (n === null) return _edErr('Γράψε ποσό μεγαλύτερο του 0 — π.χ. 950 ή 1.250,00');
    if (OrdersCommon.hasPrice(it.f) && Math.abs(OrdersCommon.price(it.f) - n) < 0.005) return _edClose();
    const wasBlocked = it.state === 'blocked';
    // Owner 3/11/2026: an invoiced order's price changes — asked before, never after.
    if (it.state === 'invoiced' && !(await io.confirmPrice(it, n))) return _edFocus();
    const fields = await _edWrite(rec, async () => ({ 'Price': await io.writePrice(it, n) }));
    if (!fields) return;
    if (wasBlocked && typeof OrdersNoPrice !== 'undefined' && OrdersNoPrice.noteFilled) OrdersNoPrice.noteFilled(it.type, it.id, fields['Price']);
    // Owner 21/10/2026: the price, then the ΤΠΥ — its box opens in the same place.
    _edDone(wasBlocked && _edItem(rec).state === 'ready' ? 'tpy' : null);
  }
  async function _edSelf(box) {
    const e = S.ed, rec = _edRec(e), io = IO();
    if (!rec || !e || e.busy || !box.checked) { box.checked = false; return; }
    const it = _edItem(rec);
    if (!io.selfAllowed(it)) { box.checked = false; return; }
    if (await _edWrite(rec, () => io.writeSelf(it, OC().today()))) _edDone(null);
  }
  async function _edUndo() {
    const e = S.ed, rec = _edRec(e);
    if (!rec || !e || e.busy) return;
    const io = IO(), it = _edItem(rec), self = OrdersCommon.isSelfDelivery(rec.fields);
    if (it.state !== 'invoiced') return;
    if (!(await io.confirmUndo(it, self))) return _edFocus();
    // Undone, the editor stays where she was: the ΤΠΥ box again, or the price (now open).
    if (await _edWrite(rec, () => io.writeUndo(it, self))) _edDone(e.mode);
  }
  function _edAct(a) {
    const act = a.dataset.owvedact;
    if (act === 'close') { if (!S.ed || !S.ed.busy) _edClose(); return; }
    if (act === 'save') return _edSave();
    if (act === 'undo') return _edUndo();
    if (act === 'self') return _edSelf(a);
    if (act.startsWith('mode:') && S.ed && !S.ed.busy) {
      // Another form: what was typed in this one is not carried over (as after a write, _edDone).
      Object.assign(S.ed, { mode: act.slice(5), draft: null, err: '' });
      _edRender(); _edFocus();
    }
  }

  // ── «Τιμολόγηση» in the order card (owner 8/11/2026, change 12: «ΠΑΝΕΛ σε εβδομαδιαία Παραγγελιών … να
  // σημειώνεται ΤΠΥ, τιμή και αυτοπαράδοση»; asked with pictures: «Και στο πλαϊνό πάνελ», the cells stay).
  // The SAME editor as the cells — S.ed with where:'card', _edHtml, _edSave / _edPrice / _edSelf / _edUndo,
  // InvoiceOps — mounted as a section of the card instead of under a line: no second form, no second rule.
  // Offered exactly where the week's line offers its ΤΠΥ / ΠΟΣΟ cells (data-owved, _editable): same roles, same
  // orders. The card repaints itself (its stops arrive, «Διόρθωση», the week's repaint) and each repaint calls
  // cardPainted (orders_intl.js / orders_natl.js), so the section is never lost under her.
  function _edMountCard(panel) {
    const e = S.ed;
    if (!panel || !e) return;
    _edBoxOut();
    const intl = panel.id === 'intlDetail';
    const anchor = panel.querySelector(intl ? '.oi-sect' : '.on-sec');   // after «Στοιχεία» (Τιμή · Τιμολογήθηκε)
    if (!anchor || !_edRec(e)) { _edClose(); return; }
    anchor.insertAdjacentHTML('afterend', `<div class="${intl ? 'oi-sect' : 'on-sec'} owv-card-inv"><div class="${intl ? 'oi-sect-t' : 'on-sec-title'}">Τιμολόγηση</div>`
      + `<div class="owv-ed owv-ed-card" id="owvEd" role="group" aria-label="Τιμολόγηση παραγγελίας">${_edHtml()}</div></div>`);
    _edHint();
    // Opening a card to read it never moves the caret into a box; after the price, the ΤΠΥ box takes it (21/10).
    if (e.focus && !e.busy) { e.focus = false; _edFocus(); }
  }
  function cardPainted(panel) {
    const ctx = S.ctx, c = S.card;
    if (!panel || !panel.closest('.owv-cards') || !ctx || !ctx.isCurrent() || !c) return;
    if ((panel.id === 'natlDetail' ? 'natl' : 'intl') !== c.type) return;
    if (c.type === 'intl') _routePlace(panel);
    const e = S.ed;
    if (e && e.busy && !(e.where === 'card' && e.type === c.type && e.id === c.id)) return;   // a line's write in flight
    if (!ctx.body.querySelector(`${_edSel(c.type, c.id)} [data-owved]`)) { if (e && e.where === 'card' && !e.busy) _edClose(); return; }
    if (!(e && e.where === 'card' && e.type === c.type && e.id === c.id)) {
      _edClose();   // a line's editor gives way: one thing open at a time
      S.ed = { type: c.type, id: c.id, k: 0, mode: null, where: 'card', draft: null, err: '', busy: false, items: null };
    }
    _edMountCard(panel);
  }

  // The order card of «Κατάλογος», opened HERE (owner 2/11/2026: «να μη φεύγει
  // από την εβδομάδα»): the two modules' own cards (selectIntlOrder /
  // selectNatlOrder via openIntlCardWith / openNatlCardWith), in panels with
  // the catalog's ids that float over the board's right side — the board keeps
  // its own scroll and sticky header. Every action in the card is the
  // catalog's code; a save repaints this page (OrdersHub.refresh), as there.
  const CARDS_HTML = `<div class="owv-cards oi-layout on-v2"><div class="entity-detail-panel owv-card hidden" id="intlDetail"></div><div class="entity-detail-panel owv-card hidden" id="natlDetail"></div></div>`;
  // Which card this page opened (S.card): INTL_ORDERS / NATL_ORDERS live
  // inside their modules' closures, never globals, so the page keeps its own.
  // Still open = its panel is on screen and not hidden (× and Esc only hide it).
  function _openCardNow() {
    const c = S.card; if (!c) return null;
    const p = document.getElementById(c.type === 'intl' ? 'intlDetail' : 'natlDetail');
    if (!p || p.classList.contains('hidden') || !p.closest('.owv-cards')) return null;
    return { type: c.type, id: c.id, rt: c.rt || null, top: p.scrollTop };
  }
  function _openCard(type, id, quiet, rt) {
    const d = S.data; if (!d) return;
    const rec = type === 'natl' ? d.natl.find(r => r.id === id) : [...d.intl, ...(d.cancelled || [])].find(r => r.id === id);
    if (!rec || (type === 'natl' ? typeof openNatlCardWith !== 'function' : typeof openIntlCardWith !== 'function')) {
      // Never a dead click: an order this page did not read (or a card module
      // that did not load) opens in «Κατάλογος», as before 2/11.
      if (quiet) return;
      console.warn('orders week: card not available here, opening the catalog', type, id);
      return OrdersHub.openOrder(type, id);
    }
    if (typeof OrdersCatalog !== 'undefined' && OrdersCatalog.installEsc) OrdersCatalog.installEsc();
    // A click opens a card afresh: a section left from a card closed earlier (its refusal, its draft) never comes
    // back as if it were current. A repaint (quiet), or a click on the line of the card already open, keeps it.
    const shown = _openCardNow();
    if (!quiet && S.ed && S.ed.where === 'card' && !S.ed.busy && !(shown && shown.type === type && shown.id === id)) _edClose();
    // the route column's × lasts for the card it closed: a click opens the next card with its column (a repaint keeps it)
    if (!quiet) S.colOff = false;
    S.card = { type, id, rt: rt || null };
    if (type === 'intl') {
      if (typeof closeNatlDetail === 'function') closeNatlDetail();
      openIntlCardWith(rec);
      return;
    }
    if (typeof _oiCloseCard === 'function') _oiCloseCard();
    // Its national load as this page read it (by Source National Order). An
    // order of this week has its load read; another week's order is here only
    // as a pair partner, read with its load — anything else is unknown, said
    // as «Άγνωστη», never as «εκτός Εβδομαδιαίου».
    const link = v => (Array.isArray(v) ? v[0] : v) || null;
    const loads = d.natLoads;
    const load = loads ? loads.find(l => link(l.fields['Source National Order']) === rec.id) || null : null;
    const known = loads != null && (!!load || OC().weekStartOf(rec) === S.week);
    openNatlCardWith(rec, { load, loadsFailed: !known });
  }

  // ── The route diagram in the card (owner 8/11/2026: «μέσα στην κάρτα της κάθε παραγγελίας ξεχωριστά και στο RT
  // όταν είναι στο εβδομάδα»; core/route-diagram.js, the one component of the three week screens).
  // The order's own «Διαδρομή» is the card's (orders_intl.js _oiRouteDiagram); this page adds two things only it has:
  //  · natLegFor: a VS order's national leg from the v5 boards this load already holds (the week's board and the
  //    away weeks' boards, _v5Away). No board (before L, scope «Διεθνή», a failed read) = null, and the diagram
  //    says «εκτελεστής: δεν διαβάστηκε», never «χωρίς ανάθεση» (principle 1). No new read for it.
  //  · «Δρομολόγιο RT-…»: a section under «Διαδρομή» when the card was opened from an RT row of two or more orders
  //    (one order: its own diagram IS the RT's). Its stops are read once per RT per load (S.rtRoute): load()'s
  //    stop read carries only the four date fields, and only for the window's orders.
  function _weekBoards(d) {
    return [d && d.v5Board, ...((d && d.v5Away && d.v5Away.boards) || []).map(x => x.board)].filter(Boolean);
  }
  // → null when the card is not this page's (the caller then says where the leg lives); else { leg, note }:
  // leg found; or the week's board read and the leg on none of the boards (before day L it lives in national_loads)
  // = a grey note; or the board not read = leg null, no note → the diagram's red «δεν διαβάστηκε».
  function _natLegOf(d, rec) {
    const boards = _weekBoards(d);
    const leg = boards.length ? RouteDiagramAdapters.natLegFromBoard(boards, pgIdOf(rec)) : null;
    if (leg) return { leg, note: null };
    // an away week's board that failed may hold the leg: then no note, the red «δεν διαβάστηκε» stays
    const allRead = !!d.v5Board && !d.v5BoardFailed && !((d.v5Away && d.v5Away.failed) || []).length;
    return { leg: null, note: allRead ? 'εκτελεστής: εκτός Εβδομαδιαίου v5' : null };
  }
  function natLegFor(rec) {
    const ctx = S.ctx, d = S.data, c = S.card;
    if (!rec || !ctx || !ctx.isCurrent() || !d || !c || c.type !== 'intl' || c.id !== rec.id) return null;
    const p = document.getElementById('intlDetail');
    if (!p || !p.closest('.owv-cards') || typeof RouteDiagramAdapters === 'undefined') return null;
    return _natLegOf(d, rec);
  }
  const RT_STOP_FIELDS = () => [F.STOP_PARENT_ORDER, F.STOP_NUMBER, F.STOP_TYPE, F.STOP_LOCATION, F.STOP_DATETIME, F.STOP_PALLETS, 'Completed At', F.STOP_LOAD_SEQ];
  // The orders the RT's truck carries, in RT order (/costs/rt legs[].seq): a split leg as itself (its own stops),
  // never a cancelled order; one record once.
  function _rtRecs(r) {
    const seen = new Set();
    return r.legs.filter(l => l.rec && !l.cancelled).map(l => l.own || l.rec).filter(x => !seen.has(x.id) && seen.add(x.id));
  }
  async function _rtLoad(code, recs) {
    const cache = S.rtRoute;
    cache.set(code, { loading: true });
    let st;
    try {
      const ids = [...new Set(recs.flatMap(x => x.fields['ORDER STOPS'] || []))];
      const batches = [];
      for (let i = 0; i < ids.length; i += 90) {
        batches.push(atGetAll(TABLES.ORDER_STOPS, { filterByFormula: `OR(${ids.slice(i, i + 90).map(id => `RECORD_ID()="${id}"`).join(',')})`, fields: RT_STOP_FIELDS() }, false));
      }
      const by = new Map();
      (await Promise.all(batches)).flat().forEach(sr => {
        const p = sr.fields[F.STOP_PARENT_ORDER], pid = Array.isArray(p) ? p[0] : p;
        if (!by.has(pid)) by.set(pid, []);
        by.get(pid).push(sr);
      });
      st = { by };
    } catch (e) { console.error('orders week: RT route', e); st = { err: true }; }
    if (cache !== S.rtRoute) return;   // another week or a reload started meanwhile
    cache.set(code, st);
    const c = _openCardNow();
    if (c && c.type === 'intl' && c.rt === code) _routePlace(document.getElementById('intlDetail'));
  }
  const _rtMsg = (txt, red) => `<div class="rd">${red ? '<div class="rd-note" data-tone="red">' : '<div class="rd-empty">'}${esc(txt)}</div></div>`;
  function _rtRouteHtml(r) {
    const recs = _rtRecs(r);
    if (!S.rtRoute) S.rtRoute = new Map();
    const st = S.rtRoute.get(r.code);
    if (!st) { _rtLoad(r.code, recs); return _rtMsg('Φόρτωση διαδρομής…'); }
    if (st.loading) return _rtMsg('Φόρτωση διαδρομής…');
    if (st.err) return _rtMsg('Η διαδρομή του δρομολογίου δεν διαβάστηκε.', true);
    // an order of the RT outside this page's read is not drawn: said, never a shorter route that looks whole
    const unread = r.legs.filter(l => !l.rec).length;
    let html;
    try {
      const A = RouteDiagramAdapters;
      // a groupage's orders in the order of their load (113 «Load Seq», 16/11), as the driver sheet prints them;
      // without usable places the RT's own order stays (LoadGroup.orderByLoad)
      const items = LoadGroup.orderByLoad(recs.map(x => { const nl = x.fields['Veroia Switch'] ? _natLegOf(S.data, x) : { leg: null, note: null };
        return { rec: x, stops: st.by.get(x.id) || [], ctx: { natLeg: nl.leg, natLegNote: nl.note } }; }));
      html = RouteDiagram.render(A.facadeRt(items, { today: A.athensDay(new Date().toISOString()), locMeta: id => OC()._locMeta(id) }));
    } catch (e) { console.error('orders week: RT route diagram', e); html = _rtMsg('Η διαδρομή του δρομολογίου δεν σχεδιάστηκε.', true); }
    return html + (unread ? _rtMsg(`${unread === 1 ? '1 παραγγελία' : unread + ' παραγγελίες'} του δρομολογίου εκτός ανάγνωσης: δεν σχεδιάζ${unread === 1 ? 'εται' : 'ονται'}.`, true) : '');
  }
  function _rtMountCard(panel) {
    if (!panel) return;
    const old = panel.querySelector('.owv-card-rt');
    if (old) old.remove();
    const c = S.card;
    const r = c && c.type === 'intl' && c.rt ? (S.rowsAll || []).find(x => x.kind === 'rt' && x.code === c.rt) : null;
    if (!r || r.legs.length < 2) return;
    const anchor = panel.querySelector('[data-oi-sect="route"]');
    if (!anchor) return;
    anchor.insertAdjacentHTML('afterend', `<div class="oi-sect owv-card-rt"><div class="oi-sect-t">Δρομολόγιο ${esc(r.code)}</div>${_rtRouteHtml(r)}</div>`);
  }
  // The diagram in its own column (owner 8/11/2026, on the mock over the live app: «Ναι, φτιάξτο»), at the right edge
  // with the card next to it (core/route-diagram-column.js, shared with «Παλέτες › Εβδομάδα»). The column holds the
  // whole RT when the card was opened from an RT of two or more orders, else the order's own «Διαδρομή» — and the
  // card then shows neither, so the route is never drawn twice. Below 1600px, or after the column's own ×, the card
  // keeps both sections as before (_rtMountCard). The card draws its own «Διαδρομή» (orders_intl.js, shared with
  // «Κατάλογος»): here it is only hidden and copied, so «Κατάλογος» and the card's code stay as they are.
  // No new read: the card's stops (_oiLoadCardStops) and the RT's (S.rtRoute) — a failure is said in the column.
  function _routePlace(panel) {
    const RC = typeof RouteDiagramColumn !== 'undefined' ? RouteDiagramColumn : null;
    const box = panel && panel.closest('.owv-cards');
    if (!panel || !box) return;
    const sect = panel.querySelector('[data-oi-sect="route"]');
    if (RC) RC.onWideChange('orders-week', () => { const c = _openCardNow(); if (c && c.type === 'intl') _routePlace(document.getElementById('intlDetail')); });
    if (!RC || !sect || S.colOff || !RC.wide()) {
      if (RC) RC.close(box);
      if (sect) sect.style.display = '';
      return _rtMountCard(panel);
    }
    const old = panel.querySelector('.owv-card-rt');
    if (old) old.remove();
    const c = S.card, d = S.data;
    const r = c && c.type === 'intl' && c.rt ? (S.rowsAll || []).find(x => x.kind === 'rt' && x.code === c.rt) : null;
    const rt = r && r.legs.length >= 2 ? r : null;
    const rec = c && d ? [...d.intl, ...(d.cancelled || [])].find(x => x.id === c.id) : null;
    let body, stops;
    if (rt) {
      body = _rtRouteHtml(rt);
      const st = S.rtRoute && S.rtRoute.get(rt.code);
      stops = st && st.by ? _rtRecs(rt).flatMap(x => st.by.get(x.id) || []) : [];
    } else {
      const cp = sect.cloneNode(true);
      const t = cp.querySelector('.oi-sect-t');
      if (t) t.remove();
      body = cp.innerHTML;
      stops = (rec && window._intlStopsByOrder && window._intlStopsByOrder[rec.id]) || [];
    }
    // the head: the RT row's vehicle (the one the week shows), else the order's own fields
    const v = vehicleOf(r ? r.vehicleRec : rec);
    sect.style.display = 'none';
    RC.open(box, { anchor: panel, z: 1200, body, sub: RC.sub(v.kind === 'none' ? [] : [v.plate, v.who], stops),
      onClose: () => { S.colOff = true; _routePlace(panel); } });
  }

  // The board's numbers of this read; an error is said on the row («—» with why), never a 0.
  // The board of a week of load(): its rows and numbers (WI4.weekBoard), for this page and for the pallets weekly
  // view (PalletsWeek), which reads the same load and must number and print exactly as here — one source.
  function boardOf(d, week) {
    // the board's rows of this week (WI4.weekBoard): its numbers, and the line whose document ΑΝΑΘΕΣΗ shows
    // the stops' dates ride on copies (WI4.rowDt reads _stopsL / _stopsD): the records the cards open stay as read
    const withStops = r => { const e = d.stopDates && d.stopDates.get(r.id); return e ? Object.assign({}, r, { fields: Object.assign({}, r.fields, e.L.length ? { _stopsL: e.L } : {}, e.D.length ? { _stopsD: e.D } : {}) }) : r; };
    return WI4.weekBoard({ recs: [...d.intl, ...(d.cancelled || [])].map(withStops), wsDate: new Date(week + 'T00:00:00'), dayOf: toLocalDate,
      split: typeof FEATURES !== 'undefined' && !!FEATURES.ORDER_SPLIT,
      // The board shows its stock shelf when stock is on (this page is never the warehouse's)
      shelf: typeof OrdersStock !== 'undefined' && OrdersStock.on(),
      isLoose: f => window.WI_INTERNAL.loose(f) });
  }
  function _numbers(d) {
    S.board = null;
    try {
      S.board = boardOf(d, S.week);
      return WI4.numberOf(S.board.built, S.board.no);
    } catch (e) {
      console.error('orders week: Weekly numbers', e);
      S.board = null;
      return null;
    }
  }

  // ── ΑΝΑΘΕΣΗ → the assignment document (owner 2/11/2026: «μόνο το έγγραφο της
  // ανάθεσης να δω»). The SAME paper the Weekly International prints for that
  // load — print.html, the one renderer (driver or partner sheet, a group's
  // packet) — shown read-only over the week; nothing here saves. Which paper:
  // the board's own rule of its assignment cell (weekly_intl_v2.js, the ⎙
  // beside the pill): an export prints itself, a group as a packet in its stop
  // order (WI_INTERNAL.grpOrder = _wiGrpOrder); an import-only row prints
  // itself; a matched import prints itself with the EXPORT row's sheet, or its
  // import group's packet with that group's sheet. Partner sheet when the row
  // has a partner (owner 9/8). Export first, then import. Old / v5 nationals:
  // not here yet (their sheet needs the v5 board: a later step).
  function _rowDocs(r) { return rowDocsOf(S.board, r); }
  function rowDocsOf(b, r) {
    if (!b || typeof printSheetQuery !== 'function' || !window.WI_INTERNAL) return [];
    const rows = b.built.rows;
    const rowOf = id => (id && rows.find(x => (x.orderIds || []).includes(id))) || null;
    const recs = ids => ids.map(id => b.byId.get(id)).filter(Boolean);
    const partnerOf = row => { const p = ((b.byId.get(row.orderIds[0]) || {}).fields || {})['Partner']; return !!(Array.isArray(p) ? p[0] : p); };
    const seen = new Set(), out = [];
    let elsewhere = 0;   // legs on another week's board: their paper is there, said in the overlay
    for (const l of r.legs || []) {
      const br = rowOf(l.own && l.own.id) || rowOf(l.rec && l.rec.id);
      if (br && !seen.has(br)) { seen.add(br); out.push(br); }
      else if (!br && l.rec) elsewhere++;
    }
    out.sort((a, c) => (a.type === 'export' ? 0 : 1) - (c.type === 'export' ? 0 : 1));
    const docs = out.map(br => {
      const imp = br.type === 'import', leg = imp ? 'import' : 'export';
      const group = br.orderIds.length > 1;
      const exp = imp ? rows.find(x => x.type === 'export' && x.importId && br.orderIds.includes(x.importId)) : null;
      const hasP = imp && !group && exp ? partnerOf(exp) : partnerOf(br);
      const ids = group ? WI_INTERNAL.grpOrder(recs(br.orderIds), imp ? 'Loading DateTime' : undefined).map(e => e.id) : [br.orderIds[0]];
      const query = group ? `orderIds=${(ids.length ? ids : br.orderIds).join(',')}&leg=${leg}&sheet=${hasP ? 'partner' : 'driver'}`
        : printSheetQuery(br.orderIds[0], leg, hasP);
      const what = (imp ? 'Εισαγωγή' : 'Εξαγωγή') + (group ? ` · ομάδα ${br.orderIds.length}` : '');
      return { query, title: `${what} — ${hasP ? 'Φύλλο Συνεργάτη' : 'Φύλλο Οδηγού'}` };
    });
    docs.elsewhere = elsewhere;
    return docs;
  }
  const DOCS_HTML = '<div class="owv-docs hidden" id="owvDocs" role="dialog" aria-modal="false" aria-label="Έγγραφα ανάθεσης"></div>';
  function _openDocs(i) {
    const r = (S.rowsAll || [])[i], box = document.getElementById('owvDocs');
    if (!r || !box) return;
    const docs = _rowDocs(r);
    if (!docs.length) return;
    // one panel on the right at a time: the order card gives way to the documents
    if (S.ed && S.ed.busy) return;
    _edClose();
    if (typeof _oiCloseCard === 'function') _oiCloseCard();
    if (typeof closeNatlDetail === 'function') closeNatlDetail();
    box.innerHTML = docsInner(r, docs);
    box.classList.remove('hidden');
  }
  // The overlay's content (this page and the pallets weekly view): one way to show the assignment papers.
  function docsInner(r, docs) {
    const away = docs.elsewhere ? `<div class="owv-doc-t">${docs.elsewhere} ${docs.elsewhere === 1 ? 'σκέλος είναι' : 'σκέλη είναι'} σε άλλη εβδομάδα — το έγγραφό ${docs.elsewhere === 1 ? 'του' : 'τους'} είναι στο Εβδομαδιαίο εκείνης της εβδομάδας</div>` : '';
    // print.html alone in each frame (never a second app): noprint=1 keeps its own print dialog for its
    // «Print / PDF» button, so the paper is read here and printed from its own bar.
    return `<div class="owv-docs-h"><b>Έγγραφα ανάθεσης</b><span>${esc(r.code || OC().numLabel(r.rec || {}))}</span>
      <button type="button" class="owv-docs-x" data-owvdocs="close" title="Κλείσιμο (Esc)" aria-label="Κλείσιμο">×</button></div>
      <div class="owv-docs-b">${away}${docs.map(d => `<section class="owv-doc"><div class="owv-doc-t">${esc(d.title)}</div>
        <iframe class="owv-doc-f" title="${esc(d.title)}" src="print.html?${esc(d.query)}&noprint=1"></iframe></section>`).join('')}</div>`;
  }
  // ΑΝΑΘΕΣΗ of a v5 national row (owner 8/11/2026): the driver sheet the Weekly National prints for that truck and
  // side (WN5Sheet.sheetDoc: the board's ⎙ lines and html), one frame per carrier (a split at Veroia = two), from the
  // week's board this page read — the Weekly National is never run. Read-only; the frame prints itself from its
  // «Εκτύπωση». A sheet that cannot be built says why (WN5Sheet's toast) and its frame says «δεν βγήκε».
  let _natDocsSeq = 0;
  async function _openNatDocs(i) {
    const r = (S.natRows || [])[i], box = document.getElementById('owvDocs');
    if (!r || !box || !r.sheets || !r.sheets.length || !S.data || !S.data.v5Board) return;
    if (S.ed && S.ed.busy) return;
    _edClose();
    if (typeof _oiCloseCard === 'function') _oiCloseCard();
    if (typeof closeNatlDetail === 'function') closeNatlDetail();
    const seq = ++_natDocsSeq, board = S.data.v5Board;
    const word = sd => (sd === 'ANODOS' ? 'Άνοδος' : 'Κάθοδος');
    const head = `<div class="owv-docs-h"><b>Έγγραφα ανάθεσης</b><span>${esc(r.sheets.map(x => x.code).filter((c, k, a) => a.indexOf(c) === k).join(' · '))}</span>
      <button type="button" class="owv-docs-x" data-owvdocs="close" title="Κλείσιμο (Esc)" aria-label="Κλείσιμο">×</button></div>`;
    box.innerHTML = head + '<div class="owv-docs-b"><div class="owv-doc-t">…</div></div>';
    box.classList.remove('hidden');
    const docs = await Promise.all(r.sheets.map(x => (typeof WN5Sheet !== 'undefined' && typeof WN5Sheet.sheetDoc === 'function'
      ? WN5Sheet.sheetDoc(x.rtId, x.side, board) : Promise.resolve(null))));
    if (seq !== _natDocsSeq || box.classList.contains('hidden')) return;   // closed, or another row opened meanwhile
    box.innerHTML = head + `<div class="owv-docs-b">${r.sheets.map((x, k) => {
      const dd = docs[k], t = `${word(x.side)} — Φύλλο Οδηγού · ${x.code}`;
      if (!dd) return `<section class="owv-doc"><div class="owv-doc-t">${esc(t)} · δεν βγήκε</div></section>`;
      return `<section class="owv-doc"><div class="owv-doc-t">${esc(t)} · <button type="button" class="wi4-link" data-owvdocprint="1">Εκτύπωση</button></div>
        <iframe class="owv-doc-f" title="${esc(t)}" srcdoc="${esc(dd.html)}"></iframe></section>`;
    }).join('')}</div>`;
  }
  function _closeDocs() {
    const box = document.getElementById('owvDocs');
    if (box && !box.classList.contains('hidden')) { box.classList.add('hidden'); box.innerHTML = ''; return true; }
    return false;
  }
  // Esc closes the documents first (one listener for the page's life, as the cards' Esc).
  let _docsEsc = false;
  function _installDocsEsc() {
    if (_docsEsc) return; _docsEsc = true;
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && _closeDocs()) e.stopImmediatePropagation(); }, true);
  }
  // undefined = no number box · 'failed' · null = no line there (why: the reason) · n
  // natl: the number is the Weekly National v5's (numberNationals), else the Weekly International's
  function _noHtml(no, why, natl) {
    const board = natl ? 'Εθνικών' : 'Διεθνών';
    if (no === 'failed') return `<span class="ow4-no ow4-d" title="Η αρίθμηση του Εβδομαδιαίου ${board} δεν υπολογίστηκε">—</span>`;
    if (no == null) return `<span class="ow4-no ow4-d" title="${esc(why || `Χωρίς αριθμό: δεν είναι γραμμή του Εβδομαδιαίου ${board} αυτής της εβδομάδας`)}">—</span>`;
    return `<span class="ow4-no" title="${esc(why || `Αριθμός γραμμής στο Εβδομαδιαίο ${board}`)}">${esc(no)}</span>`;
  }

  // A card opened here saved ONE order in place («Διόρθωση», pallet sheets —
  // OrdersCatalog.updateRecord hands it over): the week repaints from that
  // record at once (price, ΤΠΥ, Σ), the card stays open. No re-read: the
  // record is the one the card saved.
  function recordChanged(type, rec) {
    const ctx = S.ctx, d = S.data;
    if (!rec || !d || !ctx || !ctx.isCurrent()) return;
    const list = type === 'natl' ? d.natl : d.intl;
    const i = list.findIndex(r => r.id === rec.id);
    if (i < 0) return;
    if (list[i] !== rec) { rec._type = list[i]._type; if (list[i]._v5 !== undefined && rec._v5 === undefined) rec._v5 = list[i]._v5; list[i] = rec; }
    _paint(ctx);
  }

  // New strip window → new read; the header (tabs, scope) stays.
  function _rerender() {
    const ctx = S.ctx; if (!ctx || !ctx.isCurrent()) return;
    ctx.body.innerHTML = typeof showLoading === 'function' ? showLoading('Φόρτωση εβδομάδας…') : '';
    render(ctx).catch(err => {
      if (!ctx.isCurrent()) return;
      ctx.body.innerHTML = typeof showError === 'function'
        ? showError('Η εβδομάδα δεν φορτώθηκε. Δεν σημαίνει ότι λείπουν δεδομένα — η ανάγνωση απέτυχε. Ξαναδοκίμασε.')
        : 'Σφάλμα φόρτωσης';
      if (typeof logError === 'function') logError(err, 'orders week');
    });
  }

  // CSV: one line per order shown, NET amounts (owner 13/10), with «Μετρά εδώ»
  // (§04): a grey leg of another week is listed but counted in its own week.
  // ══ «Εβδομάδα τιμολόγησης» on paper (owner 3/11/2026, Figma 2543:7735) ═════
  // A4 portrait, one block per round trip with its Σ, one line per order under
  // it. It draws S.print — the rows, Weekly numbers, sums, invoicing words and
  // statement the screen has just painted — and computes nothing of its own.
  // Rejected by the owner (3/11): the landscape copy of the screen's mirrored
  // rows, and a bare order list with no trips («να φαίνεται το κάθε round trip»).

  // The international rows in the screen's «Ανά ημέρα» order (daySections, then
  // «μεταφέρθηκε», no date, «χωρίς δρομολόγιο») — the Weekly's order, whatever
  // grouping the screen shows at the moment.
  function printSequence(week, m) {
    if (m.rtFailed) return m.noRt.slice().sort(byDayThenRow);
    const sec = daySections(week, m.rows);
    return [...sec.days.flatMap(x => x.rows), ...sec.moved, ...sec.other, ...m.noRt.slice().sort(byDayThenRow)];
  }

  // → { ok, html, refused[] }. ok false = a read failed: nothing is printed
  // (state Δ3 — never a paper with half numbers), refused names what failed.
  function printDoc(P, meta) {
    const O = OC();
    meta = meta || {};
    const yr = String(P.week).slice(0, 4);
    const top = `<header class="owvp-hd"><div><b class="owvp-brand">PETRAS GROUP</b><span>Λογιστήριο · Παραγγελίες › Εβδομάδα</span></div>`
      + `<div class="owvp-tag"><b>Εσωτερικό έγγραφο</b><span>${esc(meta.printed || '')}</span></div></header>`
      + `<h1 class="owvp-t">Εβδομάδα τιμολόγησης <span>${esc(dayShort(P.week))} – ${esc(dayShort(O.addDays(P.week, 6)))}/${esc(yr)} · καθαρά ποσά, χωρίς ΦΠΑ</span></h1>`;
    if (P.fails && P.fails.length) return { ok: false, refused: P.fails.map(x => x.head), html: '' };

    const star = [];
    // The invoice cell: number · date, «αυτοπαράδοση», or the stateOf word (B0:
    // a missing pallet slip never blocks — «προς κοπή · χωρίς δελτίο», as the CSV).
    const invCell = rec => {
      if (isVsNational(rec)) return { cls: 'g', text: 'δεν τιμολογείται', done: true };
      const st = P.stateOf(rec), f = rec.fields || {};
      if (st.key === 'invoiced') {
        if (O.isSelfDelivery(f)) return { cls: 'g', text: 'αυτοπαράδοση', done: true };
        const nr = String(f['Invoice Number'] || '').trim();
        return { cls: 'g', text: nr ? nr + (f['Invoice Date'] ? ' · ' + O.dm(f['Invoice Date']) : '') : 'τιμολογήθηκε', done: true };
      }
      if (st.key === 'ready') return { cls: '', text: st.noSheets ? 'προς κοπή · χωρίς δελτίο' : 'προς κοπή' };
      const tp = tpyOf(rec, st);
      return { cls: tp.cls === 'bad' ? 'bad' : 'g', text: tp.text, done: st.key === 'cancelled' };
    };
    // The amount, with the screen's rules (_legCells): what is not counted here is grey and says why.
    const amtOf = l => {
      const f = l.rec.fields || {}, has = O.hasPrice(f), p = has ? O.eur(O.price(f)) : '—';
      if (l.cancelled) return { t: 'ακυρωμένη', off: true };
      if (l.piece) return { t: 'στην παρτίδα ' + OrdersStock.lotNumLabel(f), off: true };
      if (l.parentMissing) return { t: 'αρχική εκτός ανάγνωσης', off: true };
      if (l.dupOf) return { t: 'μετρά σε άλλη γραμμή', off: true };
      if (isVsNational(l.rec)) return { t: p, off: true };
      if (!l.inWeek) { if (has) star.push([clientRaw(f), O.numLabel(l.rec), p, `(${weekMark(l.week)})`].filter(Boolean).join(' ')); return { t: p, off: true, wk: weekMark(l.week) }; }
      return { t: p, dag: !has };
    };
    const order = l => {
      if (!l.rec) return `<tr class="owvp-o off"><td></td><td colspan="5">#${esc(l.orderId)} εκτός εύρους</td><td colspan="4"></td></tr>`;
      const f = l.rec.fields || {}, e = endsOf(l.rec), a = amtOf(l), iv = invCell(l.rec);
      const route = `${e.from || '—'}${e.nFrom ? ' +' + e.nFrom : ''} → ${e.to || '—'}${e.nTo ? ' +' + e.nTo : ''}`;
      const day = a.wk || dayShort(rowDayOf(l.own || l.rec, P.stopDates)) || '—';
      // ☐ only where the accountant still has to act: an order counted here, not invoiced
      const box = a.off || iv.done ? '' : '☐';
      return `<tr class="owvp-o${a.off ? ' off' : ''}"><td></td><td class="nw">${esc(day)}</td><td class="g nw">${esc(O.numLabel(l.rec))}</td>`
        + `<td>${esc(clientRaw(f) || '—')}</td><td>${esc(route)}</td>`
        + `<td class="${iv.cls}">${iv.cls === 'bad' ? '<i class="owvp-dot">•</i> ' : ''}${esc(iv.text)}</td>`
        + `<td class="n nw">${esc(a.t)}</td><td class="mk">${a.dag ? '†' : ''}</td><td></td><td class="n box">${box}</td></tr>`;
    };
    const note = (text) => `<tr class="owvp-o off"><td></td><td colspan="9">${esc(text)}</td></tr>`;
    const sumText = (recs, mk) => { const s = rowSum(recs); return (s > 0 ? O.eur(s) : '—') + (mk.s ? ' *' : '') + (mk.g ? ' †' : ''); };
    // The Weekly numbers (a groupage has several: «4 · 5 · 6 · 14») span the day column too, never wrapped.
    const trip = (no, who, tag, sum) => `<tr class="owvp-trip"><td colspan="2" class="nw">${esc(no)}</td><td colspan="6">${esc(who)}${tag ? ` <span class="g">· ${esc(tag)}</span>` : ''}</td><td class="n nw">${esc(sum)}</td><td></td></tr>`;
    const whoOf = v => v.kind === 'own' ? [v.plate, v.who].filter(Boolean).join(' · ')
      : v.kind === 'partner' ? [v.plate, v.who].filter(Boolean).join(' · ') + ' (συνεργάτης)' : v.text;
    const secHead = (label, n) => `<tr class="owvp-sec"><td colspan="10">${esc(label)} · ${n}</td></tr>`;
    const secSum = (label, t, s, g) => `<tr class="owvp-sub"><td></td><td colspan="7">${esc(label)}</td><td class="n nw">${t.n ? esc(O.eur(t.sum) + (s ? ' *' : '') + (g ? ' †' : '')) : '—'}</td><td></td></tr>`;

    const body = [];
    if (P.showI) {
      const rows = printSequence(P.week, P.m);
      body.push(secHead('ΔΙΕΘΝΗ ΔΡΟΜΟΛΟΓΙΑ', rows.length));
      for (const r of rows) {
        const no = P.numsOk ? (r.nos && r.nos.length ? r.nos.join(' · ') : '—') : '—';
        const tag = r.kind !== 'rt' ? 'χωρίς δρομολόγιο' : r.guest ? 'από ' + weekMark(r.homeWeek) : r.moved ? 'μεταφέρθηκε εδώ' : '';
        body.push(trip(no, whoOf(vehicleOf(r.vehicleRec)), tag, sumText(r.counted, rowMarks(r))));
        for (const l of [...r.exp, ...r.imp]) body.push(order(l));
      }
      body.push(secSum('Σύνολο διεθνών', P.tI, P.star.some(x => x.sec === 'Διεθνή'), P.tAll.unpricedRecs.some(r => r._type === 'intl')));
    }
    if (P.showN) {
      body.push(secHead('ΕΘΝΙΚΑ ΔΡΟΜΟΛΟΓΙΑ', P.natRows.length));
      for (const r of P.natRows) {
        let who;
        if (r.assign.kind === 'load') who = whoOf(vehicleOf(r.assign.load));
        else if (r.assign.kind === 'v5') who = whoOf(vehicleOfV5(r.assign.state));
        else who = r.assign.kind === 'grp' ? 'μέσω ομαδοποίησης' : r.assign.kind === 'out' ? 'εκτός φορτίου' : '—';
        const nt = natNoText(r), no = nt && nt !== 'failed' ? nt + ' · ' : '';
        body.push(trip(no + (dayShort(r.day) || '—'), who, '', sumText(r.counted, natMarks(r))));
        for (const s of [r.kat, r.ano]) {
          if (!s) continue;
          const word = s.dir === 'up' ? 'Άνοδος' : 'Κάθοδος';
          if (s.kind === 'order') body.push(order({ rec: s.rec, inWeek: s.inWeek, week: s.week }));
          else if (s.kind === 'vs') body.push(note(`${word} VS${s.intlRec ? ' · ' + O.numLabel(s.intlRec) : ''} — την τιμή τη φέρει η διεθνής`));
          else if (s.kind === 'grp') body.push(note(`${word} · μέσω ομαδοποίησης`));
          else if (s.kind === 'claimed') body.push(note(`${word} · ${O.numLabel(s.rec)} σε άλλη γραμμή`));
          else if (s.kind === 'unread') body.push(note(`${word} · εκτός εύρους`));
        }
      }
      body.push(secSum('Σύνολο εθνικών', P.tN, P.star.some(x => x.sec === 'Εθνικά'), P.tAll.unpricedRecs.some(r => r._type === 'natl')));
    }
    const table = `<table class="owvp-tb"><colgroup><col class="c-no"><col class="c-day"><col class="c-ord"><col class="c-cl"><col class="c-rt"><col class="c-inv"><col class="c-amt"><col class="c-mk"><col class="c-sum"><col class="c-box"></colgroup>`
      + `<thead><tr><th>Α/Α</th><th>ΗΜΕΡΑ</th><th>ΠΑΡ.</th><th>ΠΕΛΑΤΗΣ</th><th>ΔΙΑΔΡΟΜΗ</th><th>ΤΙΜΟΛΟΓΙΟ</th><th class="n">ΚΑΘΑΡΟ €</th><th></th><th class="n">Σ ΔΡΟΜ. €</th><th class="n">☐</th></tr></thead>`
      + `<tbody>${body.join('')}</tbody></table>`;

    // «Κατάσταση εβδομάδας»: the screen's three totals, the same marks.
    const t = P.tAll, mk = (s, g) => (s ? '*' : '') + (g ? '†' : '');
    const money = x => x.n ? [O.eur(x.sum), O.eur(x.invSum), O.eur(x.openSum)] : ['—', '—', '—'];
    const stRow = (label, x, marks, cls) => { const v = money(x); return `<tr${cls ? ` class="${cls}"` : ''}><th>${esc(label)}</th><td class="n">${v[0]}</td><td class="mk">${x.n ? marks : ''}</td><td class="n">${v[1]}</td><td class="n">${v[2]}</td></tr>`; };
    const stRows = [];
    if (P.showI) stRows.push(stRow('Διεθνείς', P.tI, mk(P.star.some(x => x.sec === 'Διεθνή'), t.unpricedRecs.some(r => r._type === 'intl'))));
    if (P.showN) stRows.push(stRow('Εθνικές', P.tN, mk(P.star.some(x => x.sec === 'Εθνικά'), t.unpricedRecs.some(r => r._type === 'natl'))));
    stRows.push(stRow('Σύνολο εβδομάδας', t, mk(P.star.length > 0, t.unpriced > 0), 'tot'));
    const other = t.n - t.invN - t.readyN - t.blockedN;
    const count = !t.n ? 'Καμία παραγγελία με ημερομηνία σε αυτή την εβδομάδα.'
      : `Παραγγελίες: ${t.invN} τιμολογημένες + ${t.readyN} προς κοπή`
        + (t.readyNoSheets ? ` (${t.readyNoSheets === 1 ? 'η 1' : 'οι ' + t.readyNoSheets} χωρίς δελτίο παλετών)` : '')
        + ` + ${t.blockedN} χωρίς τιμή${other > 0 ? ` + ${other} άλλες` : ''} = ${t.n}`;
    const state = `<table class="owvp-st"><thead><tr><th>ΚΑΤΑΣΤΑΣΗ ΕΒΔΟΜΑΔΑΣ</th><th class="n">ΤΖΙΡΟΣ €</th><th></th><th class="n">ΤΙΜΟΛΟΓΗΜΕΝΑ €</th><th class="n">ΑΤΙΜΟΛΟΓΗΤΑ €</th></tr></thead><tbody>${stRows.join('')}</tbody></table>`
      + `<p class="owvp-count">${esc(count)}</p>`;
    const foot = [];
    if (star.length) foot.push(`* Γκρι = παραγγελία του δρομολογίου σε άλλη εβδομάδα· μετρά στη δική της: ${star.join(' · ')}.`);
    if (P.dag.length) foot.push(`† Χωρίς τιμή, δεν μπαίνει στα σύνολα: ${P.dag.map(r => `${clientRaw(r.fields || {}) || '—'} ${O.numLabel(r)}`).join(' · ')}. Χωρίς τιμή = «—», ποτέ 0,00.`);
    foot.push('Α/Α = ο αριθμός της γραμμής στο Weekly. Καθαρό = η τιμή της παραγγελίας στο σύστημα· το ποσό του τιμολογίου ελέγχεται στο ERP. ☐ για τον έλεγχο με το στυλό.');
    if (!P.numsOk && P.showI) foot.unshift('Η αρίθμηση του Weekly δεν διαβάστηκε· οι γραμμές χωρίς αριθμό.');
    const html = `<div class="owvp">${top}${table}${state}<div class="owvp-foot">${foot.map(x => `<p>${esc(x)}</p>`).join('')}</div>`
      + `<footer class="owvp-ft">Παραγγελίες › Εβδομάδα · εβδομάδα ${esc(O.dm(P.week))} – ${esc(O.dm(O.addDays(P.week, 6)))}/${esc(yr)}</footer></div>`;
    return { ok: true, refused: [], html };
  }

  // «Εκτύπωση»: the paper above in a print-only layer (#owvPrint, assets/style.css
  // body.owv-printing), then the browser's own print / PDF — nothing is fetched.
  function _print() {
    const P = S.print;
    if (!P) { toast('Η εβδομάδα δεν έχει φορτώσει ακόμη — δοκίμασε ξανά σε λίγο', 'error'); return; }
    const now = new Date(), pad = x => String(x).padStart(2, '0');
    const who = (typeof user !== 'undefined' && user && (user.name || user.username)) || '';
    const printed = `Εκτυπώθηκε ${pad(now.getDate())}/${pad(now.getMonth() + 1)}/${now.getFullYear()} ${pad(now.getHours())}:${pad(now.getMinutes())}${who ? ' · ' + who : ''}`;
    const doc = printDoc(P, { printed });
    if (!doc.ok) { toast('Η εκτύπωση δεν βγήκε: ' + doc.refused.join(' ') + ' Ξαναδοκίμασε.', 'error'); return; }
    let el = document.getElementById('owvPrint');
    if (!el) { el = document.createElement('div'); el.id = 'owvPrint'; document.body.appendChild(el); }
    el.innerHTML = doc.html;
    const done = () => { document.body.classList.remove('owv-printing'); el.innerHTML = ''; window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    document.body.classList.add('owv-printing');
    window.print();
  }

  function _csv() {
    const m = S.model; if (!m) return;
    const O = OC(), scope = S.ctx ? S.ctx.scope : 'all';
    const stateOf = _stateFn(S.data.set);
    const stLabel = r => { if (isVsNational(r)) return 'δεν τιμολογείται'; const s = stateOf(r); return s.key === 'invoiced' ? (O.isSelfDelivery(r.fields) ? 'αυτοπαράδοση' : 'τιμολογήθηκε') : s.key === 'blocked' ? 'μπλοκαρισμένη: ' + (REASON[s.reason] || s.reason) : s.key === 'ready' ? (s.noSheets ? 'προς κοπή · λείπει δελτίο' : 'προς κοπή') : 'ακυρωμένη'; };
    const line = (rt, r, vrec, counts) => {
      const f = r.fields, v = vehicleOf(vrec), e = endsOf(r);
      return [O.weekLabel(m.week), O.ymd(rowDayOf(r, S.data && S.data.stopDates)), rt, r._type === 'natl' ? (f['Direction'] === 'South→North' ? 'Άνοδος' : 'Κάθοδος') : (f['Direction'] === 'Import' ? 'Εισαγωγή' : 'Εξαγωγή'),
        O.numLabel(r), f['Reference'] || '', clientRaw(f), `${e.from} → ${e.to}`, v.plate || v.text, v.who,
        O.hasPrice(f) ? String(O.price(f)).replace('.', ',') : '', counts ? 'ναι' : 'όχι', stLabel(r), String(f['Invoice Number'] || '')];
    };
    const rows = [['Εβδομάδα', 'Ημέρα Weekly', 'RT', 'Τύπος', 'Αρ.', 'Reference', 'Πελάτης', 'Διαδρομή', 'Όχημα', 'Οδηγός / συνεργάτης', 'Ποσό € (καθαρό)', 'Μετρά εδώ', 'Τιμολόγηση', 'ΤΠΥ']];
    if (scope !== 'natl') {
      m.rows.forEach(r => r.legs.forEach(l => { if (l.rec) rows.push(line(r.code, l.rec, r.vehicleRec, l.counted)); }));
      m.noRt.forEach(r => rows.push(line('', r.rec, r.rec, true)));
    }
    if (scope !== 'intl') (S.natRows || []).forEach(r => [r.kat, r.ano].forEach(s => {
      if (s && s.kind === 'order') rows.push(line('', s.rec, r.assign.kind === 'load' ? r.assign.load : null, s.inWeek && !isVsNational(s.rec)));
    }));
    if (rows.length === 1) { toast('Καμία παραγγελία για εξαγωγή αυτή την εβδομάδα', 'error'); return; }
    OrdersList.csvDownload(rows, `orders_week_${m.week}.csv`);
  }

  if (typeof OrdersHub !== 'undefined') {
    OrdersHub.register('week', {
      label: 'Εβδομάδα', order: 3,
      // Owner, accountant, management — never the dispatcher: «Client Revenue»
      // is hidden from dispatchers by an owner decision (23/8).
      visible: () => typeof can === 'function' && can('costs') !== 'none',
      render,
    });
  }

  return { render, recordChanged, cardPainted, natLegFor, buildWeek, rowNumbers, legNumber, totals, rowMarks, natMarks, rowSum, printSequence, printDoc, rtInvoicing, verdictText, tpyOf, pctVsPrev, stripWeeks, groupRows, daySections,
    weekStatus, pairNationals, numberNationals, natNumberOrder, natNoText, routeSplit, ordersFormula, placeText, isVsNational, naturalDateOf, pgIdOf, dayLabel, weekTitle,
    // the pallets weekly view (modules/pallets_week.js) reads the same week through these, never a copy
    load, boardOf, rowDocsOf, docsInner, endsOf, vehicleOf, dayShort, dayFull, clientRaw, isSplitLeg };
})();

if (typeof window !== 'undefined') window.OrdersWeekView = OrdersWeekView;
if (typeof module !== 'undefined' && module.exports) module.exports = OrdersWeekView;
