// ═══════════════════════════════════════════════════════════════════════
// WEEKLY INTERNATIONAL — v12
// ─────────────────────────────────────────────────────────────────────
// ORDERS-only. No TRIPS.
//
// Fields read from ORDERS:
//   Direction, Type, "Week Number", Loading DateTime, Delivery DateTime,
//   Loading Summary, Delivery Summary, Total Pallets, Veroia Switch,
//   Truck[], Trailer[], Driver[], Partner[], Is Partner Trip,
//   Partner Truck Plates, Matched Import ID
//
// Fields written on assignment save:
//   Truck, Trailer, Driver, Partner, Is Partner Trip, Partner Truck Plates
//
// Fields written on import drop (auto-save, independent):
//   Matched Import ID  (stores import order record ID as text)
//
// LOCAL_MOVES — local RELAYS only (migration 060, owner 4/10): «Παράδοση/
// Φόρτωση με τοπικό οδηγό» on an order, read and written through core/relay.js
// (Relay.*), never from this file directly. Labels: Parent Order, Move Kind,
// Driver, Truck, Trailer, From/To Location, Time From (+ Date, Status read —
// the base derives them). Since 060 a plain local move can no longer carry a
// Parent Order (CHECK local_moves_kind_parent), so the old «Τοπική κίνηση
// (Βέροια)» of this board is gone; plain local moves live in weekly_natl.js.
// ═══════════════════════════════════════════════════════════════════════
(function() {
'use strict';

// PARTNER ASSIGNMENTS table (tblUhgqnmiam5MGNK)
// PA table/fields now live in config.js (TABLES.PARTNER_ASSIGN + F.PA_*)
// PA writes delegated to core/pa-helpers.js

const WINTL = {
  week:      _wiCurrentWeek(),
  // The week-year WINTL.week counts in (C26, 15/11): without it the board read
  // «W53» of whatever year today was, so after New Year a page left open showed
  // December of the NEW year, and ±1 could not cross 53 → 2.
  year:      TmsWeek.yearOf(new Date()),
  shelf:     [], // kept for compat, not used for display
  data:      { exports:[], imports:[], trucks:[], trailers:[], drivers:[], partners:[] },
  rows:      [],
  ui:        { openRow:null, openGroup:null },
  filter:    '',
  filterStatus: '',
  quick:     '',   // pre-order counter filter: ''|'pre' (quick-filter chips removed owner 3/10)
  _seq:      0,
};

// Search / status select / pre-order counter — all by hiding rows, no rebuild.
function _wiApplyFilter() {
  // Same search rule as v4 (fhSearchNorm, core/form-helpers.js, Pantelis 21/10).
  const q = fhSearchNorm(WINTL.filter || '');
  const fs = WINTL.filterStatus || '';
  const qk = WINTL.quick || '';
  document.querySelectorAll('#wi-rows [data-row-id]').forEach(el => {
    const row = WINTL.rows.find(r => String(r.id) === el.dataset.rowId);
    if (!row) { el.style.display = ''; return; }
    let show = true;
    if (q) {
      const blob = fhSearchBlob([
        row.truckLabel, row.driverLabel, row.partnerLabel,
        ...(row.orderIds || []).map(oid => {
          const o = WINTL.data.exports.find(r=>r.id===oid) || WINTL.data.imports.find(r=>r.id===oid);
          if (!o) return '';
          const f = o.fields;
          // 'Reference' — there is no 'Order Number' field (CLAUDE.md name traps)
          return [f['Loading Summary'], f['Delivery Summary'], f['Reference']].filter(Boolean).join(' ');
        })
      ]);
      if (!blob.includes(q)) show = false;
    }
    if (show && fs) {
      if (fs === 'pending' && row.saved) show = false;
      else if (fs === 'assigned' && !row.saved) show = false;
      // A lot and a piece without a truck are not «imports waiting for a
      // truck» (stock plan §6.7): the shelf counts the loose pieces instead.
      else if (fs === 'unmatched' && (row.type !== 'import' || row.matchedTo || _wiStockSkip(row))) show = false;
    }
    if (show && qk) show = _wi2QuickMatch(row, qk);
    el.style.display = show ? '' : 'none';
  });
  document.querySelectorAll('.pre-count').forEach(c => c.classList.toggle('on', (c.dataset.q || '') === qk));
  // Rows hidden at paint time were skipped by the stops fit pass (no layout);
  // re-run it now that some may be visible again, or they would show every
  // stop plus «+N» and get cut mid-name by the line's ellipsis.
  _wi2FitStops();
  _wi2FitSegs();
}
// The pre-order counter's filter — the one survivor of the v2 band's quick
// filters (the chip row went 3/10, owner: «λίγο περιττό»; DECISION_LOG). The
// rows still waiting for their points; a matched import (row.importId) counts
// too: an assigned import pre-order lives inside its truck's export row
// (owner 28/9, order 394).
function _wi2QuickMatch(row, qk) {
  if ((row.legOf||row.crossLeg) || qk !== 'pre') return true;
  return [...(row.orderIds || [row.orderId]), row.importId].filter(Boolean).some(id => isPreorder((WINTL.data.exports.find(r => r.id === id) || WINTL.data.imports.find(r => r.id === id))?.fields));
}
function _wi2Quick(qk) { WINTL.quick = (WINTL.quick === qk) ? '' : qk; _wiApplyFilter(); }


/* ── CSS moved to assets/style.css ── */
/* ── UTILS ─────────────────────────────────────────────────────────── */
// Owner (10/8, feedback dispatcher): η εβδομάδα προβολής ξεκινά ΣΑΒΒΑΤΟ και
// κλείνει Παρασκευή (εξοικείωση από το Excel). Display-level μόνο: κρατάμε
// την αρίθμηση WEEKNUM, μετατοπίζουμε το όριο μία μέρα νωρίτερα — μια
// ημερομηνία ανήκει στη νέα εβδομάδα Ν αν η (ημερομηνία+1μέρα) ανήκε στην
// παλιά (Κυριακή-start). Τα αποθηκευμένα δεδομένα/VS dates δεν αλλάζουν.
// Found 28/9/2026: the old formula counted the time of day, so ceil() pushed
// every Friday after ~01:00 into the NEXT week — on Fridays this board opened
// next week as «current» and Friday rows were treated as another week. The
// week now comes from core/tms-week.js (calendar dates, time ignored), the
// same definition the national board uses, so the two cannot drift apart.
// (_wiWeekNumOf, the old formula's only other user, is gone with it.)
function _wiCurrentWeek(){ return TmsWeek.current(); }
// Week start για εβδομάδα w — ΣΑΒΒΑΤΟ
function _wiWeekStart(w){ return TmsWeek.start(w, WINTL.year); }
function _wiWeekRange(w){ return TmsWeek.rangeLabel(w, WINTL.year); }
// A tab or a step may hold W54 / W0 for a moment (w counted in WINTL.year):
// the number shown is the real one, and «today» is found by its days, never by
// its number alone (W2 of 2027 is 54 counted in 2026).
function _wiWeekLabel(w){ return TmsWeek.norm(w, WINTL.year).week; }
function _wiTodayIdx(){ return TmsWeek.indexIn(new Date(), WINTL.year); }
// Every week change (tabs, ‹ ›, ← →, a queue item) only sets a plain number;
// the render turns it into the real week + year here, once, so every
// comparison with TmsWeek.numOf(<date>) below keeps meaning what it did.
function _wiNormWeek(){ const n=TmsWeek.norm(WINTL.week, WINTL.year); WINTL.week=n.week; WINTL.year=n.year; }
const _WI_WD=['Κυρ','Δευ','Τρί','Τετ','Πέμ','Παρ','Σάβ'];
function _wiFmt(s){
  if(!s) return '—';
  try{const iso=toLocalDate(s);const p=iso.split('-');const d=new Date(iso+'T12:00:00');
    return`${_WI_WD[d.getDay()]} ${p[2]}/${p[1]}`;}catch{return s;}
}
function _wiClean(s){return escapeHtml((s||'').replace(/^['"\s/]+/,'').replace(/['"\s/]+$/,'').trim());}
// ΩΜΗ εκδοχή για ό,τι περνάει σε _wk3LocHTML/_wk3MoreStops — εκείνα κάνουν το
// escape στο render· διπλό escape εμφάνιζε «&quot;» σε ονόματα με εισαγωγικά.
function _wiRaw(s){return (s||'').replace(/^['"\s/]+/,'').replace(/['"\s/]+$/,'').trim();}
function _wiFv(v){return Array.isArray(v)?v[0]||'':v||'';}
// Κ6: a shortened company name always shows that it was shortened. Menus and
// dialogs used bare .slice(0,n) — the reader could not tell «KOLIOS» from
// «KOLIOS GmbH Fleischwaren» cut at the same letter.
function _wiCut(s,n){ s=String(s||''); return s.length>n?s.slice(0,n-1)+'…':s; }

// Batch fetch ORDER_STOPS and inject Loading/Delivery Summary into records missing them
async function _wiInjectStopSummaries(allOrders) {
  // Item 3 fallback (owner 7/9, fix pass): _wiRowHTML/_wiImpRowHTML resolve a
  // missing Loading/Delivery Summary from the flat 'Loading/Unloading Location
  // 1' link via _fhLocationsMap. That map must be loaded even when THIS batch
  // has no ORDER STOPS at all (the early-return below skipped it before) —
  // otherwise the fallback silently resolves to nothing and the row still
  // shows «—» although the order's flat location column is filled in.
  try { await fhLoadLocations(); } catch(e) { console.warn('Weekly INTL: fhLoadLocations failed', e); }
  const allStopIds = allOrders.flatMap(r => r.fields['ORDER STOPS'] || []);
  // Item 4 (owner 7/9, fix pass): this used to `return` right here when NOT
  // ONE order in the whole batch had any ORDER STOPS — skipping the flat-
  // column fallback loop below for everyone, not just the orders that
  // genuinely have stops elsewhere. The stop fetch below still only runs
  // when there is something to fetch; the per-order fallback loop always
  // runs now.
  const stopsByOrder = {};
  try {
    for (let b = 0; b < allStopIds.length; b += 90) {
      const batch = allStopIds.slice(b, b + 90);
      const f = `OR(${batch.map(id => `RECORD_ID()="${id}"`).join(',')})`;
      const recs = await atGetAll(TABLES.ORDER_STOPS, { filterByFormula: f }, false);
      recs.forEach(sr => {
        const pid = Array.isArray(sr.fields[F.STOP_PARENT_ORDER]) ? sr.fields[F.STOP_PARENT_ORDER][0] : null;
        if (pid) { if (!stopsByOrder[pid]) stopsByOrder[pid] = []; stopsByOrder[pid].push(sr); }
      });
    }
  } catch(e) { console.warn('Weekly INTL: ORDER_STOPS summary inject failed', e); }
  try {
    const _resolveName = (stopType, orderId) => {
      const stops = stopsByOrder[orderId];
      if (!stops) return null;
      const filtered = stops.filter(s => s.fields[F.STOP_TYPE] === stopType)
        .sort((a,b) => (a.fields[F.STOP_NUMBER]||0) - (b.fields[F.STOP_NUMBER]||0));
      if (!filtered.length) return null;
      return filtered.map(s => {
        const locId = Array.isArray(s.fields[F.STOP_LOCATION]) ? s.fields[F.STOP_LOCATION][0] : null;
        return locId ? (_fhLocationsMap[locId] || locId.slice(-6)) : '?';
      }).join(', ');
    };
    allOrders.forEach(r => {
      // Ακριβή ονόματα σημείων ως arrays — το route τα χρησιμοποιεί ΧΩΡΙΣ
      // parsing του summary string (bug: «η πόλη αντί για τον τίτλο» στα 2α σημεία)
      const stops=stopsByOrder[r.id];
      if(stops){
        const namesOf=t=>stops.filter(s=>s.fields[F.STOP_TYPE]===t)
          .sort((a,b)=>(a.fields[F.STOP_NUMBER]||0)-(b.fields[F.STOP_NUMBER]||0))
          .map(s=>{const lid=Array.isArray(s.fields[F.STOP_LOCATION])?s.fields[F.STOP_LOCATION][0]:null;
            // p: the stop's own pallets, so a groupage row on v4 can show them per stop (item 23, 14/10).
            // c: the Ημερήσιο's per-stop stamp (_opsMarkStop), so v4 fades the ONE point done (owner 21/10).
            return {n:lid?(_fhLocationsMap[lid]||''):'', dt:s.fields[F.STOP_DATETIME]||'', p:s.fields[F.STOP_PALLETS], c:s.fields['Completed At']||''};})
          .filter(x=>x.n);
        const L=namesOf('Loading'), D=namesOf('Unloading');
        if(L.length) r.fields._stopsL=L;
        if(D.length) r.fields._stopsD=D;
      }
      // Item 4 (owner 7/9, fix pass): no ORDER STOPS at all for this side (no
      // stops on the order, or none of that type) — fall back to every
      // filled flat 'Loading/Unloading Location N' column, via _wiFlatLocPts
      // (an array, not a string — see its own comment for why joining
      // resolved labels into one string and re-parsing them is unsafe).
      if(!r.fields._stopsL || !r.fields._stopsL.length){
        const fb=_wiFlatLocPts(r.fields,'Loading'); if(fb.length) r.fields._stopsL=fb;
      }
      if(!r.fields._stopsD || !r.fields._stopsD.length){
        const fb=_wiFlatLocPts(r.fields,'Unloading'); if(fb.length) r.fields._stopsD=fb;
      }
      if (!r.fields['Loading Summary']) {
        const ls = _resolveName('Loading', r.id);
        if (ls) r.fields['Loading Summary'] = ls;
      }
      if (!r.fields['Delivery Summary']) {
        const ds = _resolveName('Unloading', r.id);
        if (ds) r.fields['Delivery Summary'] = ds;
      }
    });
  } catch(e) { console.warn('Weekly INTL: ORDER_STOPS summary inject failed', e); }
}

// v2 board (Figma w4-weekly-intl-board-v2 319:873, popover 189:745), scoped
// under .wk3.wi2 so the shared wk3-* rules weekly_natl still uses stay
// untouched. DESIGN.md tokens only (wave 5, 5/9): surfaces/text/border/
// semantic — no hex, no shadow on cards (depth = borders), radii 6/9999,
// spacing 4·8·12·16·24·32, sizes 11·12·13·14·18 (the urgent gap box is the
// one deliberate exception: owner 4/9, it stays byte-identical).
const _WI2_CSS=`
.wk3.wi2{--fL:200px;--fR:200px}
.wk3.wi2.fl-off{--fL:18px}.wk3.wi2.fr-off{--fR:18px}
/* ΑΥΤΟΜΑΤΟ ΜΑΖΕΜΑ ΤΩΝ ΕΘΝΙΚΩΝ ΣΤΗΛΩΝ (owner 3/9). Οι έξι στήλες θέλουν
   ~1200px· σε παράθυρο 1440 μένουν ~1100, οπότε ή ξεχειλίζουν (παραγωγή:
   70px στα 1440, 144px στα 1366) ή στριμώχνονται τόσο που κόβονται τα
   ονόματα. Οι δύο στήλες «προς/από Βέροια» είναι οι λιγότερο κρίσιμες και
   έχουν ήδη χειροκίνητο διακόπτη — εδώ γίνεται αυτόματος. Πάνω από 1500
   επανέρχονται πλήρεις. Τα ◂ ▸ εξακολουθούν να δουλεύουν χειροκίνητα. */
@media (max-width:1800px){.wk3.wi2{--fL:18px;--fR:18px}}
/* 14/9: an explicit «open» (localStorage 1 → fl-on/fr-on) wins over the <1800px collapse — the media rule
   above forced 18px on every laptop, so the ΠΡΟΣ/ΑΠΟ ΒΕΡΟΙΑ headers toggled the class and nothing moved. */
.wk3.wi2.fl-on{--fL:200px}.wk3.wi2.fr-on{--fR:200px}
/* 27/9: the auto-collapse above only shrank the column to 18px — its cards
   stayed and were cut to an unreadable «31/…». An 18px column cannot carry a
   date, so behave like the manual collapse (style.css .fl-off/.fr-off: cards
   hidden) and leave a dot where a national leg exists; ◂ ▸ opens the column
   with the full date. An explicit fl-on/fr-on keeps the cards. */
@media (max-width:1800px){
.wk3.wi2:not(.fl-on) .wk3-feed.l>*,.wk3.wi2:not(.fr-on) .wk3-feed.r>*{display:none}
.wk3.wi2:not(.fl-on) .wk3-feed.l:has(.wi2-card)::after,.wk3.wi2:not(.fr-on) .wk3-feed.r:has(.wi2-card)::after{content:'';width:6px;height:6px;border-radius:var(--radius-full);background:var(--accent);align-self:center}
}
/* Μαζεμένη στήλη = μαζεμένη κεφαλίδα. Το κείμενο «ΠΡΟΣ/ΑΠΟ ΒΕΡΟΙΑ» είναι
   γυμνός κόμβος δίπλα στο βελάκι, οπότε ξεχείλιζε από τα 18px. font-size:0
   στο κελί και κανονικό στο βελάκι: το κείμενο φεύγει, το ◂ ▸ μένει και η
   στήλη παραμένει πατήσιμη. Ίδιο και για τον χειροκίνητο διακόπτη, που το
   είχε ΚΑΙ ΑΥΤΟΣ — απλώς δεν το έβλεπε κανείς. */
@media (max-width:1800px){.wk3.wi2 .wk3-cols .c.fc{font-size:0;overflow:hidden;padding:0;text-align:center}.wk3.wi2 .wk3-cols .c.fc .fc-ch{font-size:11px}}
.wk3.wi2.fl-off .wk3-cols .c.fc:first-child,.wk3.wi2.fr-off .wk3-cols .c.fc:last-child{font-size:0;overflow:hidden}
.wk3.wi2.fl-off .wk3-cols .c.fc:first-child .fc-ch,.wk3.wi2.fr-off .wk3-cols .c.fc:last-child .fc-ch{font-size:11px}
/* ΣΤΟΙΧΙΣΗ (owner 3/9, πάνω στα πραγματικά δεδομένα): κάθε .wk3-row είναι
   ΔΙΚΟ ΤΟΥ πλέγμα, και το minmax(260px,…) έβαζε ελάχιστο που εξαρτάται από
   το περιεχόμενο — άρα κάθε γραμμή υπολόγιζε ΔΙΚΑ ΤΗΣ πλάτη. Οι γραμμές με
   «ΚΕΝΟ ΓΥΡΙΣΜΑ» (κουτί flex:1) έβγαζαν τις στήλες ~170px αριστερότερα από
   τις κανονικές, στον ίδιο πίνακα. minmax(0,…) αφαιρεί το κατώφλι
   περιεχομένου: τα κλάσματα γίνονται καθαρά αναλογικά και κάθε γραμμή —
   και η κεφαλίδα — βγάζει ταυτόσημες στήλες. */
/* ΑΝΑΘΕΣΗ 192px (owner 28/9 βράδυ, μετά από μέτρηση). Σε 54 κάρτες ανάθεσης
   4 εβδομάδων (W33-W36, καταγραφή 28/8): πλήρεις 48% @176 · 89% @192-216 ·
   91% @220 · 100% @224. Ο owner διάλεξε 192: δέχεται το ~11% που κόβεται με
   «…» (κυρίως «Hart Logistics sp. z o. o. sp. k.») — το πλήρες κείμενο είναι
   στο title της κάρτας. */
.wk3.wi2 .wk3-cols,.wk3.wi2 .wk3-row{grid-template-columns:36px var(--fL) minmax(0,1.1fr) 192px minmax(0,0.9fr) var(--fR)}
.wi2-mast{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(max-content,1fr);align-items:center;gap:16px;margin-bottom:8px;position:relative;z-index:40;container-type:inline-size}
.wi2-title{font-family:'Syne',sans-serif;font-weight:700;font-size:16px;color:var(--text);display:flex;align-items:center;gap:8px;white-space:nowrap;min-width:0}
.wi2-tt{overflow:hidden;min-width:0}
.wi2-legend-btn{font:700 11px 'DM Sans',sans-serif;color:var(--text-mid);border:1px solid var(--border);border-radius:var(--radius-full);width:20px;height:20px;padding:0;background:none;cursor:pointer;flex:none}
.wi2-legend-btn:hover{background:var(--surface-sunken)}
.wi2-tabs{display:flex;gap:2px;background:var(--surface-sunken);border-radius:var(--radius);padding:2px}
.wi2-tabs .wk3-step,.wi2-tabs .wk3-tab{border:none;background:none;cursor:pointer;font:500 12px 'DM Sans',sans-serif;color:var(--text-mid);padding:6px 8px;border-radius:var(--radius);line-height:1.3}
.wi2-tabs .wk3-step{padding:6px;font-weight:700;color:var(--text-dim)}
.wi2-tabs .wk3-tab:hover{background:var(--surface-card)}
.wi2-tabs .wk3-tab.on{background:var(--surface-dark);color:var(--text-on-dark);font-weight:700}
.wi2-acts{display:flex;gap:8px;align-items:center;justify-self:end}
/* ΜΙΑ ΣΕΙΡΑ ΚΕΦΑΛΙΔΑΣ (owner 3/10: «μπαρ εβδομάδας κεντρικά και κουμπιά
   δεξιά»). Όταν δεν χωράει, μαζεύει με σειρά: πρώτα ο τίτλος (το topbar
   γράφει ήδη «Εβδομαδιαίο Διεθνών» — το «?» μένει), μετά οι δύο ακριανές
   εβδομάδες (τα ‹ › « » μένουν). Όρια μετρημένα στο rig 3/10: φυσικό πλάτος
   όλων 1255px, χωρίς τίτλο 957px· +15-50px περιθώριο. Ποτέ αναδίπλωση: η
   αριστερή στήλη είναι minmax(0,…) και ο τίτλος (όχι όνομα εταιρείας —
   DESIGN #6 δεν αφορά) απλώς στενεύει αν ένα μηχάνημα αποδώσει τη
   γραμματοσειρά λίγο πλατύτερη από το rig, αντί να πέσει πάνω στις εβδομάδες. */
@container (max-width:1270px){.wi2-title .wi2-tt{display:none}}
@container (max-width:1010px){.wi2-tabs .wk3-tab.far{display:none}}
.wi2-btn{font:500 12px 'DM Sans',sans-serif;color:var(--text-mid);background:var(--surface-card);border:1px solid var(--border);border-radius:var(--radius);padding:8px 12px;cursor:pointer;white-space:nowrap;line-height:1.3}
.wi2-btn:hover{background:var(--surface-sunken);color:var(--text)}
.wi2-lg{background:var(--surface-card);border:1px solid var(--border);border-radius:var(--radius);padding:12px 16px;margin-bottom:12px;font-size:11px;color:var(--text-mid);display:flex;flex-wrap:wrap;gap:8px 24px}
.wi2-lg b{color:var(--text)}
.wi2-lg[hidden]{display:none}
.wk3.wi2 .wk3-sub{margin-bottom:8px;gap:8px}
.wk3.wi2 .wk3-sub .entity-search-wrap{flex:0 1 260px;min-width:200px}
.wi2-week{margin-left:auto;font:500 12px 'DM Sans',sans-serif;color:var(--text-dim);white-space:nowrap;font-variant-numeric:tabular-nums}
/* ΚΑΤΩ ΑΚΡΗ (owner 3/10: «κάτω χάνουμε πάλι αρκετό»). Πριν: max-height
   calc(100vh - 340px), νούμερο που υπέθετε κεφαλίδα ~4 σειρών — με τη νέα
   κεφαλίδα θα άφηνε ~160px κενό κάτω. Τώρα η σελίδα είναι στήλη flex στο
   ύψος του .content και το φύλλο παίρνει ό,τι μένει: ανοιχτό υπόμνημα,
   πανό τοπικών ή στενό παράθυρο απλώς το μικραίνουν, χωρίς δεύτερο
   νούμερο να συντηρείται. Το .content χάνει τα 148px κάτω (D-8) μόνο εδώ:
   τη θέση τους παίρνει το padding ΜΕΣΑ στο φύλλο, μετά το υποσέλιδο
   (.wi2-foot ζει μέσα στο φύλλο), ώστε στο τέλος της
   κύλισης η τελευταία γραμμή να βγαίνει πάνω από το FAB της συνομιλίας
   (Δ1: 76px = 24 + 52· φύλλο ως 8px από κάτω + υποσέλιδο ~18px →
   χρειάζονται ≥54px). Όσο δεν κυλάει, το padding είναι αόρατο κάτω από το
   υποσέλιδο. */
.content:has(>.wk3.wi2){padding-top:16px;padding-bottom:8px}
.wk3.wi2{display:flex;flex-direction:column;width:100%;height:100%}
.wk3.wi2>*{flex:0 0 auto}
.wk3.wi2>.wk3-wrap{flex:0 1 auto;min-height:200px;display:flex;flex-direction:column}
.wk3.wi2 .wk3-sheet{background:transparent;border:none;box-shadow:none;border-radius:0;flex:0 1 auto;min-height:0;max-height:none;padding-bottom:calc(var(--fab-clear) - 32px)}
/* Χαρτί (Cmd+P της σελίδας — το κουμπί «Εκτύπωση» ανοίγει δικό του φύλλο):
   χωρίς ύψος οθόνης, το φύλλο τυπώνεται ολόκληρο αντί να κόβεται. */
@media print{.wk3.wi2,.wk3.wi2>.wk3-wrap{display:block;height:auto}.wk3.wi2 .wk3-sheet{overflow:visible;padding-bottom:0}}
.wk3.wi2 .wk3-cols{background:var(--surface-card);border:1px solid var(--border);border-radius:var(--radius);margin-bottom:4px;min-height:24px}
.wk3.wi2 .wk3-cols .c{font:700 11px 'Syne',sans-serif;letter-spacing:1.2px;color:var(--text-mid);padding:0 8px;height:24px;gap:4px}
.wk3.wi2 .wk3-cols .c.fc{color:var(--text-dim)}
.wk3.wi2 .wk3-cols .c .fc-ch{font-size:11px}
.wk3.wi2 .wk3-cols .n{background:none;color:inherit;font:700 11px 'Syne',sans-serif;letter-spacing:1.2px;min-width:0;height:auto;padding:0;font-variant-numeric:tabular-nums}
.wi2-day{background:var(--surface-page);border:1px solid var(--border);border-radius:var(--radius);padding:2px 8px 4px;margin-bottom:4px}
.wi2-day.today{border-color:var(--accent)}
.wk3.wi2 .wk3-dayh{position:sticky;top:28px;z-index:20;background:var(--surface-page);border:none;padding:2px 4px 0;gap:12px;align-items:baseline;box-shadow:none}
.wk3.wi2 .wk3-dayh .d{font:700 16px 'Syne',sans-serif;letter-spacing:0;color:var(--text);font-variant-numeric:tabular-nums}
.wk3.wi2 .wk3-dayh.today .d{color:var(--text)}
.wk3.wi2 .wk3-dayh .now{font:700 11px 'DM Sans',sans-serif;letter-spacing:1px;color:var(--surface-card);background:var(--accent);border:none;border-radius:var(--radius-full);padding:0 8px;line-height:16px}
.wi2-none{font-size:11px;color:var(--text-mid);font-style:italic}
/* Κενή μέρα = ΜΙΑ λεπτή γραμμή (owner 3/10), όπως η .wn4-dayq του εθνικού:
   ορατή (Δ2 — η κενή μέρα είναι πληροφορία), αλλά όχι κουτί 46px. */
.wi2-day.wi2-day0{padding:0 8px;margin-bottom:2px}
.wk3.wi2 .wi2-day0 .wk3-dayh{position:static;padding:2px 4px;gap:8px}
.wk3.wi2 .wi2-day0 .wk3-dayh .d{font-size:12px;color:var(--text-mid)}
/* ΠΥΚΝΟΤΗΤΑ (owner 27/9, «dense»): περισσότερες γραμμές ανά οθόνη — οι
   οθόνες των dispatchers είναι φαρδιές, όχι ψηλές. Γραμμή 44→29px: γραμμή 1px
   + κάρτα 1px + 1px padding πάνω/κάτω, περιεχόμενο 23px = όνομα 12px
   (11px γράμματα + 1px ώστε οι ουρές ρ φ χ ψ να μην κόβονται από το
   overflow:hidden) + σειρά μεταδεδομένων 11px (10px γράμματα). ΔΥΟ σειρές
   παραμένουν (owner): η μία σειρά θα έκοβε πόλη/ημερομηνία/παλέτες.
   «Στριμωγμένο» (owner 27/9 βράδυ και 28/9, στη ζωντανή): με 12/11px το
   πλακίδιο ημερομηνίας ακουμπούσε το περίγραμμα της κάρτας (μετρήθηκε −1px)·
   τα γράμματα μίκρυναν σε 11/10px και τα πλακίδια της 2ης σειράς σε 9.5px.
   Κατώτατο 9.5px (owner 28/9), και στην κλιμάκωση ονόματος της _wi2Balance.
   Κάθε padding εδώ είναι μετρημένο. */
/* ΓΚΡΙ ΗΜΕΡΑ, ΛΕΥΚΑ ΠΛΑΚΙΔΙΑ (owner 28/9: «γκρι το φόντο σε κάθε ημέρα ώστε
   μόνο τα πλακίδια να είναι λευκά»). Το γκρι είναι το ΙΔΙΟ token με τη
   μαζεμένη στήλη εθνικού σκέλους (.fl-off/.fr-off → --surface-page, #F4F6F9),
   όπως ζήτησε — όχι νέο χρώμα. Η γραμμή γίνεται διάφανη και χωρίς περίγραμμα,
   ώστε να μην μπαίνει λευκό/γκρι κουτί γύρω από τις κάρτες· τα περιγράμματα
   κατάστασης (ΠΡΟΣ ΑΝΑΘΕΣΗ / ΚΕΝΟ / επείγον) και η απόχρωση «παραδόθηκε»
   μένουν. Κείμενο πάνω στο γκρι (αριθμός γραμμής, «Καμία κίνηση») σε
   --text-mid: το --text-dim έδινε ~2.4:1, το --text-mid ~7.2:1. */
.wk3.wi2 .wk3-row{min-height:26px;margin-top:2px;border:1px solid transparent;border-radius:var(--radius);background:transparent;align-items:center}
.wk3.wi2 .wk3-row.alt{background:transparent}
.wk3.wi2 .wk3-row:hover{background:var(--surface-sunken)}
/* ACCENT WITHOUT SHIFT (owner 28/9, «στοίχιση»): a 3px left border moved every
   cell of the row 2px right of the others — the accent is an inset shadow now,
   the border stays 1px like every row. */
.wk3.wi2 .wk3-row.wi2-un{border-color:var(--unassigned);box-shadow:inset 2px 0 0 var(--unassigned)}
.wk3.wi2 .wk3-row.wi2-gap{border-color:var(--warn);box-shadow:inset 2px 0 0 var(--warn)}
/* ΣΥΓΚΡΟΥΣΗ ΟΝΟΜΑΤΟΣ (owner 3/9, από screenshot της οθόνης του): η μπάντα
   «ΚΕΝΑ ΓΥΡΙΣΜΑΤΑ» και οι επείγουσες ΓΡΑΜΜΕΣ είχαν την ίδια κλάση
   .wi2-urg. Ο κανόνας της μπάντας ορίζει display:flex και γράφεται μετά
   το style.css, οπότε νικούσε το display:grid της γραμμής: ΜΟΝΟ αυτές οι
   γραμμές έπαυαν να είναι πλέγμα και στοιβάζονταν αριστερά, με έξτρα
   padding και φόντο κάρτας. Η γραμμή πήρε δικό της όνομα (η μπάντα
   έφυγε 3/10 — το σήμα της είναι πια .wk-sig). */
.wk3.wi2 .wk3-row.wi2-rowurg{border-color:var(--danger-strong);box-shadow:inset 2px 0 0 var(--danger-strong)}
.wk3.wi2 .wk3-row.wk3-done{background:var(--success-bg)}
/* Legrow (σκέλος ρότας / τοπική παράδοση-φόρτωση) πάνω στη γκρι ημέρα (28/9): το φόντο
   του ήταν ήδη --surface-page και το περίγραμμα ερχόταν από τη γραμμή — με
   διάφανη γραμμή θα εξαφανιζόταν. Δικό του διακεκομμένο περίγραμμα. */
.wk3.wi2 .wk3-legrow{background:transparent;border-style:dashed;border-color:var(--border-mid);min-height:24px}
/* Διαχωριστικό ανάμεσα στα δύο σκέλη σπασμένης παραγγελίας (style.css
   .wi2-splitframe .wk3-row) — το έκρυβε η διάφανη γραμμή. */
.wk3.wi2 .wi2-splitframe .wk3-row{border-bottom:1px dashed var(--border-mid)}
/* «2 ×2» wraps in the 36px number column; with normal line-height + 4px gap
   the two lines were 31px and pushed a grouped row to 33px (28/9). */
.wk3.wi2 .wk3-num{border-right:none;font-size:11px;line-height:12px;color:var(--text-mid);justify-content:flex-start;padding-left:8px;gap:1px 4px;flex-wrap:wrap;font-variant-numeric:tabular-nums}
.wk3.wi2 .wk3-num.imp{color:var(--accent-text);font-weight:700}
.wk3.wi2 .wk3-num .wi-sync{display:inline;margin:0;font-size:11px}
.wk3.wi2 .wk3-grpb{font-size:11px;line-height:11px;padding:0 4px;border-radius:var(--radius-full)}
.wk3.wi2 .wk3-leg{display:grid;grid-template-columns:minmax(0,var(--sL,1fr)) auto minmax(0,var(--sR,1fr));padding:0 4px;align-items:center;gap:4px;min-height:24px}
.wk3.wi2 .wk3-leg.gap,.wk3.wi2 .wk3-leg.void{background:transparent;justify-content:stretch}
.wk3.wi2 .wk3-leg.bgap,.wk3.wi2 .wk3-leg.grp{background:transparent}
/* ΚΑΡΤΑ ΔΥΟ ΣΕΙΡΩΝ (owner 4/9): το όνομα παίρνει ΟΛΟ το πλάτος σε δική του
   σειρά· ημερομηνία, πόλη, σήματα και παλέτες στη δεύτερη. Πριν, το πλακίδιο
   ημερομηνίας και οι παλέτες έτρωγαν ~110px από το όνομα στην ίδια σειρά. */
.wi2-card{flex:1 1 0;min-width:0;display:flex;flex-direction:column;justify-content:center;gap:0;min-height:23px;padding:1px 6px;background:var(--surface-card);border:1px solid var(--border);border-radius:var(--radius);box-sizing:border-box;transition:border-color var(--duration-fast) var(--ease-out),background var(--duration-fast) var(--ease-out),box-shadow var(--duration-fast) var(--ease-out),transform var(--duration-fast) var(--ease-out)}
.wk3-leg:hover>.wi2-card{border-color:var(--text-dim);transform:translateY(-1px);box-shadow:var(--shadow-lift)}
@media (prefers-reduced-motion:reduce){.wi2-card{transition:none}.wk3-leg:hover>.wi2-card{transform:none}}
.wk3.wi2 .wk3-pill,.wk3.wi2 .wi2-gapbox,.wk3.wi2 .wi2-void,.wk3.wi2 .wi2-date,.wk3.wi2 .wi2-carrier{transition:box-shadow var(--duration-fast) var(--ease-out),transform var(--duration-fast) var(--ease-out),border-color var(--duration-fast) var(--ease-out),background var(--duration-fast) var(--ease-out)}
.wk3.wi2 .wk3-pill:hover,.wk3.wi2 .wi2-gapbox:hover,.wk3.wi2 .wi2-date:hover,.wk3.wi2 .wi2-carrier:hover{transform:translateY(-1px);box-shadow:var(--shadow-lift)}.wk3.wi2 .wk3-feed .wi2-card{flex:0 0 auto;flex-direction:row;flex-wrap:nowrap;align-items:center;gap:6px;min-height:22px;padding:1px 6px}
.wk3.wi2 .wk3-feed .wi2-card>.wi2-name{flex:1 1 auto;width:auto;min-width:0;order:2}
.wk3.wi2 .wk3-feed .wi2-card>.wi2-meta{flex:0 0 auto;order:1}
.wk3.wi2 .wk3-feed .wi2-card .wi2-cb{flex-direction:row;align-items:baseline;gap:6px;min-width:0}
.wk3.wi2 .wk3-feed .wi2-card .wi2-sub{display:none}
.wk3.wi2 .wk3-feed .wi2-card .wi2-name{font-size:12px;line-height:18px}
.wk3.wi2 .wk3-feed .wi2-date.wk3-ld{min-width:0;padding:0 5px;font-size:10.5px;line-height:18px}
.wk3.wi2 .wi2-carrier{font:600 11px 'DM Sans',sans-serif;line-height:12px;padding:0 6px;border-radius:9999px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%;box-sizing:border-box;cursor:default}
.wk3.wi2 .wi2-carrier.own{background:var(--navy-mid);color:var(--text-on-dark)}
.wk3.wi2 .wi2-carrier.par{background:var(--chip-partner);color:var(--text-on-dark)}
.wk3.wi2 .wi2-carrier.un{background:transparent;border:1px dashed var(--unassigned);color:var(--unassigned)}
.wk3.wi2 .wk3-sheet:fullscreen,.wk3.wi2 .wk3-sheet:-webkit-full-screen{background:var(--bg);padding:12px;overflow:auto;width:100%;height:100%}
@media (prefers-reduced-motion:reduce){.wk3.wi2 .wk3-pill,.wk3.wi2 .wi2-gapbox,.wk3.wi2 .wi2-void,.wk3.wi2 .wi2-date,.wk3.wi2 .wi2-carrier{transition:none}.wk3.wi2 .wk3-pill:hover,.wk3.wi2 .wi2-gapbox:hover,.wk3.wi2 .wi2-date:hover,.wk3.wi2 .wi2-carrier:hover{transform:none}}
.wi2-card.ok{background:var(--success-bg);border-color:var(--ok)}
.wi2-card.late{background:var(--danger-bg);border-color:var(--danger)}
.wi2-meta{display:flex;align-items:center;gap:8px;min-width:0;height:16px}
/* Leg cards only (27/9 density) — the single-line feed cards keep their own 18px rhythm. */
.wk3.wi2 .wk3-leg .wi2-meta{height:11px;gap:6px;font-size:10px}
/* Line-2 chips are SHORTER than their 11px line (owner 27/9: the date chip
   touched the card border) — centred by the meta flex, so air stays above and
   below the chip and the row height does not move. */
.wk3.wi2 .wk3-leg .wi2-date{line-height:9.5px;padding:0 4px}
.wk3.wi2 .wk3-leg .wi2-date.estd{line-height:7.5px}
.wk3.wi2 .wk3-leg .wi-badge,.wk3.wi2 .wk3-leg .wi-cross,.wk3.wi2 .wk3-leg .wi-exec,.wk3.wi2 .wk3-leg .wk3-vsb{font-size:9.5px;line-height:9.5px;padding:0 3px}
.wk3.wi2 .wk3-leg .wi2-pal,.wk3.wi2 .wk3-leg .wi2-sub{font-size:10px}
/* Marks that ride on a line (✓ after the date / the name, «! καθυστέρηση»)
   carry their own font size and a raised ✓ (style.css vertical-align:2px):
   each grew its line box by 1-2px, which pushed the chip back onto the card
   border and the row to 30px. line-height:0 = drawn, but not measured. */
.wk3.wi2 .wk3-leg .wi2-date.wk3-ld.done::after{font-size:9.5px;line-height:0}
.wk3.wi2 .wk3-leg .wi2-name .wk3-okc,.wk3.wi2 .wk3-leg .wi2-name .wi2-late{line-height:0}
.wi2-right{margin-left:auto;display:inline-flex;align-items:center;gap:4px;flex-shrink:0}
.wi2-right>*{flex-shrink:0}
.wi2-date{flex-shrink:0;font:700 11px 'DM Sans',sans-serif;color:var(--accent-text);background:var(--accent-light);border-radius:var(--radius);padding:0 8px;line-height:16px;cursor:pointer;font-variant-numeric:tabular-nums;margin:0}
/* ΣΤΟΙΧΙΣΗ (owner 3/9): το πλακίδιο έπαιρνε πλάτος από το περιεχόμενο —
   μετρήθηκαν 26,6px («1/9») έως 44px («28/8» με ✓) — και το όνομα του
   πελάτη ξεκινούσε σε έξι διαφορετικά x μέσα στην ίδια στήλη (560..577).
   min-width αντί για width: τα κοντά πλακίδια γεμίζουν ως το κοινό όριο,
   ένα μελλοντικό πιο μακρύ σπρώχνει αντί να κοπεί. */
.wk3.wi2 .wi2-date.wk3-ld{width:auto;min-width:70px;box-sizing:border-box;text-align:left;margin:0;font-size:9.5px}
.wk3.wi2 .wi2-date.wk3-ld.done::after{font-size:11px}
/* style.css pins these two with !important and hex; same weight, token value */
.wk3.wi2 .wk3-ld.done{color:var(--ok) !important}
.wk3.wi2 .wk3-ld.late{color:var(--warn) !important}
.wi2-date.estd{font-style:italic;border:1px dashed var(--accent-text);background:transparent;line-height:14px}
/* ΚΛΙΜΑΚΩΣΗ ΟΝΟΜΑΤΟΣ (owner 4/9· 11px από 28/9): μία σειρά. Αν δεν χωρά, η
   _wi2Balance κατεβάζει ΜΟΝΟ αυτό το όνομα ως 10px· αν ούτε έτσι, .clamp
   (δύο σειρές με ορατό «…» + title). Το ellipsis εδώ είναι δίχτυ, όχι
   σχέδιο: ποτέ σιωπηλή κοπή (Κ6), ακόμη και πριν προλάβει η μέτρηση. */
.wi2-name{font-size:11px;line-height:12px;font-weight:600;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wi2-name>*{margin-right:4px}
.wi2-name.clamp{white-space:normal;overflow-wrap:break-word;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;line-height:1.1}
.wk3.wi2.wi2-measure .wi2-name,.wk3.wi2.wi2-measure .wi2-sub{white-space:nowrap;display:block;overflow:visible}
.wi2-sub{font-size:11px;color:var(--text-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.wi2-nw{white-space:nowrap}
.wi2-ref{font-size:11px;color:var(--text-dim);white-space:nowrap}
.wi2-pal{font-size:12px;font-weight:500;color:var(--text);white-space:nowrap;font-variant-numeric:tabular-nums}
.wi2-pal.hi{color:var(--warn);font-weight:700}.wi2-pal.over{color:var(--danger);font-weight:700}.wi2-pal.na{color:var(--text-dim);cursor:help}
.wi2-flags{display:inline-flex;gap:4px;align-items:center}
.wi2-flags:empty{display:none}
.wk3.wi2 .wi-badge{font-size:11px;padding:0 4px;border-radius:var(--radius);line-height:16px;letter-spacing:.5px;margin:0}
.wk3.wi2 .wi-cross,.wk3.wi2 .wi-exec{font-size:11px;line-height:16px;padding:0 4px;margin:0;border-radius:var(--radius)}
.wk3.wi2 .wk3-vsb{font-size:11px;padding:0 4px;border-radius:var(--radius)}
.wk3.wi2 .wk3-okc{font-size:11px}
.wk3.wi2 .wk3-stopn{width:12px;height:12px;font-size:11px;line-height:12px}
.wk3.wi2 .wk3-gmn{width:16px;height:16px;font-size:11px;line-height:16px}
.wi2-arrow{color:var(--text-dim);font-size:12px;flex-shrink:0}
.wi2-late{font-size:11px;font-weight:700;color:var(--danger);white-space:nowrap}
.wi2-gapbox{flex:1;min-height:24px;display:flex;align-items:center;gap:8px;padding:0 8px;border:1px solid var(--warn);border-radius:var(--radius);font:700 10px 'Syne',sans-serif;letter-spacing:.8px;color:var(--warn);cursor:pointer;box-sizing:border-box;background:var(--surface-card)}
.wi2-gapbox.urg{border-color:var(--danger-strong);color:var(--danger-strong)}
.wi2-gapbox small{font:500 11px 'DM Sans',sans-serif;letter-spacing:0}
.wi2-void{flex:1;min-height:24px;border-radius:var(--radius);background:var(--surface-card)}
.wk3.wi2 .wk3-leg>.wi2-gapbox,.wk3.wi2 .wk3-leg>.wi2-void{grid-column:1/-1}
.wi2-void.navy{background:var(--surface-dark)}
.wi2-dash{width:100%;text-align:center;color:var(--text-dim);font-size:12px;cursor:help}
.wk3.wi2 .wk3-feed{background:transparent;padding:0 4px;display:flex;flex-direction:column;justify-content:center;align-items:stretch;gap:1px;height:auto;min-height:24px;white-space:normal;align-self:stretch;font-size:11px}
.wk3.wi2 .wk3-feed.bgap{background:transparent !important}
.wk3.wi2.fl-off .wk3-feed.l,.wk3.wi2.fr-off .wk3-feed.r{background:var(--surface-page)}
.wk3.wi2 .wk3-assign{display:grid;grid-template-columns:20px minmax(0,1fr) 20px;padding:0 4px;gap:4px;align-items:center}
.wk3.wi2 .wk3-assign>.wk3-prt.l{grid-column:1}
.wk3.wi2 .wk3-assign>.wk3-prt.r{grid-column:3}
.wk3.wi2 .wk3-assign>:not(.wk3-prt){grid-column:2;min-width:0}
/* ΑΝΑΘΕΣΗ — χρώμα ΚΑΙ λέξη (DESIGN ΜΕΡΟΣ Ε, owner 4/9): «ΙΔ.» / «ΣΥΝ.» /
   «ΠΡΟΣ ΑΝΑΘΕΣΗ». Δύο σειρές με ορατό «…» και title — όχι αναδίπλωση, γιατί
   μια τρίτη σειρά σπάει το ύψος γραμμής των 29px (27/9). */
.wk3.wi2 .wk3-pill{height:auto;min-height:24px;flex-direction:column;align-items:flex-start;justify-content:center;gap:0;padding:0 6px;font-size:12px;line-height:12px;border-radius:var(--radius);white-space:nowrap;overflow:hidden;box-sizing:border-box;transform:none;box-shadow:none}
.wk3.wi2 .wk3-row:hover .wk3-pill{transform:none;box-shadow:none}
/* ΚΙΝΗΣΗ ΚΑΙ ΣΤΗΝ ΑΝΑΘΕΣΗ (owner 28/9: «δεν έχει και motion»). Ο «κίνηση
   παντού» (5/9) έδωσε .wk3-pill:hover lift, αλλά ο κανόνας ακριβώς από πάνω
   (να μη σηκώνεται το pill όταν περνάς οπουδήποτε στη γραμμή) έχει μεγαλύτερη
   ειδικότητα και νικούσε ΚΑΙ όταν ο δείκτης ήταν πάνω στο ίδιο το pill — η
   κίνηση δεν έτρεξε ποτέ. Ίδια γλώσσα με τις κάρτες των σκελών
   (.wk3-leg:hover>.wi2-card): hover στο κελί ⇒ lift 1px + shadow-lift, ίδια
   διάρκεια/easing (το transition υπάρχει ήδη στο .wk3-pill). */
.wk3.wi2 .wk3-row .wk3-assign:hover .wk3-pill{transform:translateY(-1px);box-shadow:var(--shadow-lift)}
@media (prefers-reduced-motion:reduce){.wk3.wi2 .wk3-row .wk3-assign:hover .wk3-pill{transform:none}}
.wk3.wi2 .wk3-pill .t,.wk3.wi2 .wk3-pill small{display:block;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.wk3.wi2 .wk3-pill small{font-size:10px;line-height:11px;color:var(--text-on-dark);font-variant-numeric:tabular-nums}
.wk3.wi2 .wk3-pill .t{font-size:11px;line-height:12px;font-weight:700;font-variant-numeric:tabular-nums}
.wk3.wi2 .wk3-pill.un{color:var(--unassigned);align-items:center;font-weight:700;letter-spacing:.5px;background:var(--surface-card)}
.wk3.wi2 .wk3-pill.unimp{align-items:center;font-size:12px}
.wk3.wi2 .wk3-pill.unimp small{color:var(--text-dim);font-weight:500}
.wk3.wi2 .wk3-prt{border:1px solid var(--border);border-radius:var(--radius);padding:1px 3px;font-size:12px;background:var(--surface-card)}
.wk3.wi2 .wk3-stopline{padding-left:0;font-size:11px;line-height:1.15}
/* height = the name line (12px): the 12px ①② circles and the «+N» button
   made the box 13px and every multi-stop/grouped row 30px instead of 29. */
.wk3.wi2 .wi2-stops{display:inline-flex;align-items:center;max-width:100%;vertical-align:top;white-space:nowrap;height:12px}
.wk3.wi2 .wi2-s1{min-width:0;overflow:hidden;text-overflow:ellipsis}
.wk3.wi2 .wi2-sx{flex:none;margin-left:6px}
.wk3.wi2 .wi2-sx.diff .wk3-stopn{background:var(--warn)}
.wk3.wi2 .wi2-dsep{margin:0 4px;color:var(--text-dim)}
.wk3.wi2 .wi2-dday{font:700 11px 'DM Sans',sans-serif;line-height:12px;padding:0 4px;border-radius:var(--radius);background:var(--warn-bg);color:var(--warn);font-variant-numeric:tabular-nums}
.wk3.wi2 .wi2-sx.off,.wk3.wi2 .wi2-more.off{display:none}
.wk3.wi2 .wi2-stops.fit{max-width:none}
.wk3.wi2 .wi2-stops.fit .wi2-s1{flex:none;overflow:visible}
/* The column split (--sL) is measured on the 1st stop + «+N» only. */
.wk3.wi2.wi2-measure .wi2-stops{max-width:none}
.wk3.wi2.wi2-measure .wi2-s1{overflow:visible}
.wk3.wi2.wi2-measure .wi2-sx{display:none}
.wk3.wi2.wi2-measure .wi2-more{display:inline-block}
.wk3.wi2 .wi2-more{flex:none;margin-left:4px;font:700 11px 'DM Sans',sans-serif;line-height:12px;padding:0 5px;border:none;border-radius:var(--radius-full);background:var(--accent-light);color:var(--accent-text);cursor:pointer;font-variant-numeric:tabular-nums}
.wk3.wi2 .wi2-more:hover{background:var(--accent);color:var(--surface-card)}
.wk3.wi2 .wi2-more.diff{background:var(--warn-bg);color:var(--warn)}
.wk3.wi2 .wk3-xfold.open{padding-top:2px}
.wk3.wi2 .wk3-stopline .wk3-sln{white-space:normal;overflow:visible}
.wk3.wi2 .wk3-sld{font-size:11px}
.wk3.wi2 .wk3-lcol .wk3-stopline.dl{padding-left:0}
.wk3.wi2 .wk3-gm{font-size:11px}
.wi2-legnote{font-size:11px;color:var(--text-mid);white-space:nowrap}
.wi2-unlink{font:500 11px 'DM Sans',sans-serif;color:var(--text-dim);background:none;border:none;cursor:pointer}
.wi2-unlink:hover{color:var(--danger)}
.wk3.wi2 .wk3-empty .big{font-size:18px}
.wi2-foot{padding:2px 4px 0}
.wi2-foot .sync{font-size:11px;color:var(--text-mid);font-variant-numeric:tabular-nums}
.wi2-foot .sync .err{color:var(--danger);font-weight:700}
/* Owner 6/9: the assignment-popover shell (#wi-popover/#wn-popover, all
   .wi-pop-* classes, .wi-sdo-sub, .wi-lane-*) moved OUT of this .wk3.wi2
   scope into assets/style.css as bare classes — Weekly National reuses the
   exact same markup classes, and a style that only existed inside this
   module's own injected <style> tag never reached natl on a direct visit
   to that page (no shared DOM, no shared CSS). One popover look, not a
   second copy (principle 3) — see assets/style.css "ASSIGNMENT POPOVER". */
.wi2-pop-note{font-size:11px;color:var(--text-dim);padding-bottom:8px}
.wi2-pop-warn{display:none;gap:8px;align-items:center;background:var(--warn-bg);border:1px solid var(--warn-border);border-radius:var(--radius);padding:8px 12px;margin:8px 16px 0;font-size:11px;font-weight:500;color:var(--warn)}
.wi2-pop-warn.on{display:flex}
.wi2-pop-sec{padding:12px 16px 0}
.wi2-piz{border:1px dashed var(--border-dark);border-radius:var(--radius);padding:8px 12px;text-align:center;font-size:11px;color:var(--text-dim);margin:8px 16px 0}
.wi2-piz.dh{border-color:var(--accent);background:var(--accent-light)}
.wi2-ichip{display:flex;align-items:center;gap:12px;text-align:left;color:var(--text);font-size:11px;font-weight:600}
.wi2-ichip small{font-weight:400;color:var(--text-dim);font-size:11px;font-variant-numeric:tabular-nums}
.wi2-ichip .wk3-unm{margin-left:auto}
/* .wi2-pop-sync / .wi2-spin moved to assets/style.css — natl's footer reuses
   them verbatim (owner 6/9 twin), and this <style> tag never reaches natl on
   a direct page load (see "ASSIGNMENT POPOVER" comment there). */
.wi-sdo-sub.free{color:var(--ok)}
.wi2-sd-note{padding:4px 12px;font-size:11px;color:var(--text-dim);background:var(--surface-sunken)}
.wk3.wi2 .wi-ctx-h{font-size:11px}
/* ΣΤΕΝΑ ΠΛΑΤΗ: ΤΕΣΣΕΡΙΣ στήλες επίτηδες — το assets/style.css:2790 κάνει
   display:none τις δύο .wk3-feed κάτω από 1360px, άρα μένουν τέσσερα
   ΟΡΑΤΑ κελιά. Δοκίμασα έξι στήλες με τα feeds στα 18px και ήταν ΛΑΘΟΣ:
   τα κρυμμένα κελιά δεν πιάνουν στήλη, οπότε η εξαγωγή έπεφτε στα 18px.
   minmax(0,…) όπως και στο πλήρες πλάτος, για να μην εξαρτώνται τα πλάτη
   από το περιεχόμενο της κάθε γραμμής. */
@media (max-width:1360px){.wk3.wi2 .wk3-cols,.wk3.wi2 .wk3-row{grid-template-columns:36px minmax(0,1.1fr) 192px minmax(0,0.9fr)}
/* 27/9: the style.css:2948 hide never won — «.wk3.wi2 .wk3-feed{display:flex}»
   above out-ranks its bare «.wk3-feed{display:none}», so both feed cells
   still took grid slots in the 4-column grid: every row wrapped to ~94px
   and the export card was squeezed. Same hide, stated at this scope. */
.wk3.wi2 .wk3-feed,.wk3.wi2 .wk3-cols .c.fc{display:none}}
/* Local relay (060, owner 4/10): «⤷ ΠΑΡΑΔΟΣΗ/ΦΟΡΤΩΣΗ ΤΟΠ.» under the order a
   local driver serves. Sub-row reuses .wk3-legrow's look (dashed, page
   background) but spans the whole width — it has no export/import side. */
.wk3.wi2 .wi-rly-row{grid-template-columns:36px 1fr;cursor:pointer}
.wk3.wi2 .wi-rly-body{grid-column:2/-1;padding:0 4px;font-size:12px;color:var(--text-mid);display:flex;align-items:center;gap:4px;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.wk3.wi2 .wi-rly-tag{font-weight:800;letter-spacing:.3px;color:var(--accent-text)}
.wk3.wi2 .wi-rly-need{color:var(--unassigned);font-weight:700}
.wk3.wi2 .wi-rly-done{color:var(--success);font-weight:700}
.wk3.wi2 .wi-rly-warn{color:var(--danger);font-weight:700}
.wk3.wi2 .wi-rly-row.err{border-color:var(--danger);border-style:solid}
.wk3.wi2 .wi-rly-row.err .wk3-num{color:var(--danger)}
/* A group's line (one driver, one day, N relays) and its members on click:
   the members sit indented under it, so the eye reads them as its detail. */
.wk3.wi2 .wi-rly-grp .wi-rly-car{margin-left:6px;color:var(--text-dim);font-size:10px}
.wk3.wi2 .wi-rly-row.wi-rly-mem .wi-rly-body{padding-left:18px}
.wk3.wi2 .wi-rly-fail{display:flex;align-items:center;gap:12px;padding:8px 16px;margin-bottom:8px;border:1px solid var(--warn-border);background:var(--warn-bg);border-radius:var(--radius);color:var(--warn);font-size:12px}
/* «⇄ τοπ.» on the assignment card: words, not only a glyph — «⇄» alone is the
   split hand-over marker (.wi2-handover) on the same board. */
.wk3.wi2 .wk3-pill .wi-rly-b{display:inline-block;margin-right:4px;padding:0 3px;border-radius:3px;background:rgba(255,255,255,.22);font-weight:800;letter-spacing:.2px}
.wk3.wi2 .wk3-pill.un .wi-rly-b,.wk3.wi2 .wk3-pill.unimp .wi-rly-b{background:var(--accent-light);color:var(--accent-text)}
/* The badge AFTER the plate/driver (_wiPillSub): the name may be cut with «…», the badge never. */
.wk3.wi2 .wk3-pill small.wi-rly-sm{display:flex;align-items:center;gap:4px}
.wk3.wi2 .wk3-pill small.wi-rly-sm .wi-rly-n{min-width:0;overflow:hidden;text-overflow:ellipsis}
.wk3.wi2 .wk3-pill small.wi-rly-sm .wi-rly-b{flex:none;margin-right:0}
/* A piece's relay in the stock panels (lot, loose pieces). */
.wi-stk-piece .wi-rly-b{display:inline-block;padding:0 3px;border-radius:3px;background:var(--accent-light);color:var(--accent-text);font-weight:800;letter-spacing:.2px}
.wi-rly-hint{font-size:11px;line-height:1.4;color:var(--text-mid);background:var(--surface-sunken);border-radius:var(--radius);padding:6px 8px;margin:6px 0 2px}
`;

// Owner audit fix: renderWeeklyIntl only ever blocked can('planning')==='none'
// (line ~470) — but PERMS (config.js) gives accountant/management/warehouse
// 'view', not 'none', so any of those roles could still open every
// right-click menu, the assignment popover and the split/rota/group panels
// and either hit a 403 or write through a PATCH right the role happens to
// have elsewhere. 'view' means read-only FOR THIS BOARD: no context menus, no
// popover writes, no drag/drop, no «+ Νέα παραγγελία» — gated here once and
// called from every one of those entry points instead of sprinkling checks.
function _wiBlockReadOnly(){
  if(can('planning')==='full') return false;
  toast('Μόνο ανάγνωση για τον ρόλο σου','warn');
  return true;
}

/* ── LOAD ASSETS ───────────────────────────────────────────────────── */
async function _wiLoadAssets(){
  await preloadReferenceData();
  WINTL.data.trucks   = getRefTrucks().filter(r=>r.fields['Active']).map(r=>({id:r.id,label:r.fields['License Plate']||r.id}));
  WINTL.data.trailers = getRefTrailers().map(r=>({id:r.id,label:r.fields['License Plate']||r.id}));
  WINTL.data.drivers  = getRefDrivers().filter(r=>r.fields['Active']).map(r=>({id:r.id,label:r.fields['Full Name']||r.id}));
  WINTL.data.partners = getRefPartners().map(r=>({id:r.id,label:r.fields['Company Name']||r.id}));
  // Assign-picker warnings (items 3, 4): work orders read in the background,
  // only for roles that can open the assign popover.
  if(typeof preloadOpenWorkOrders==='function' && (typeof can!=='function' || can('planning')==='full')) preloadOpenWorkOrders();
}

/* ── MAIN ENTRY ────────────────────────────────────────────────────── */
let _wiLoadId = 0;
// Σφάλμα ≠ κενό (DESIGN Κ7, πρότυπο dashboard): τι δεν φόρτωσε · τι ΔΕΝ
// σημαίνει · τι να κάνεις. One card for a load that failed and for a load that
// never answered (the watchdog in renderWeeklyIntl). `why` is already escaped.
function _wiLoadErrorHTML(why){
  return `
      <div class="empty-state" role="alert" style="display:block;text-align:center;padding:48px 24px">
        <p style="font-size:14px;font-weight:700;color:var(--text);margin:0 0 8px">Το εβδομαδιαίο διεθνών δεν φορτώθηκε</p>
        <p style="color:var(--danger);font-size:13px;margin:0 0 4px">${why} — ORDERS / ORDER_STOPS, εβδομάδα ${WINTL.week}.</p>
        <p style="color:var(--text-mid);font-size:13px;margin:0">Αυτό ΔΕΝ σημαίνει ότι δεν υπάρχουν παραγγελίες αυτή την εβδομάδα.</p>
        <button class="btn btn-ghost" onclick="renderWeeklyIntl()" style="margin-top:12px">Ξαναδοκίμασε</button>
      </div>`;
}
const WI_LOAD_WATCHDOG_MS=25000;
async function renderWeeklyIntl(){
  _wiNormWeek();
  WINTL._seq = 0;
  const loadId = ++_wiLoadId;
  if(can('planning')==='none'){document.getElementById('content').innerHTML=showAccessDenied();return;}
  document.getElementById('content').innerHTML=`
    <div data-wi-spin="${loadId}" style="display:flex;align-items:center;justify-content:center;
                gap:10px;height:160px;color:var(--text-dim);font-size:13px">
      <div class="spinner"></div> Φόρτωση εβδομάδας ${WINTL.week}…
    </div>`;
  // Watchdog (8/10, Παντελής: the Weekly sat on «Φόρτωση εβδομάδας 41…» until
  // a page reload — «συνήθες πρόβλημα»). A read that never answers left the
  // spinner up for ever and nothing in app_errors. After 25 s THIS load's
  // spinner (only it — another page or a newer load owns #content otherwise)
  // becomes the error card with its «Ξαναδοκίμασε», and ONE line is logged; a
  // load that still answers later paints the board over it (the truth won).
  let stallLogged=false;
  setTimeout(()=>{
    if(loadId!==_wiLoadId||!document.querySelector(`#content [data-wi-spin="${loadId}"]`)) return;
    stallLogged=true;
    document.getElementById('content').innerHTML=_wiLoadErrorHTML(`Καμία απάντηση εδώ και ${WI_LOAD_WATCHDOG_MS/1000} δευτερόλεπτα`);
    if(typeof logError==='function') logError(new Error(`week ${WINTL.week}: no answer after ${WI_LOAD_WATCHDOG_MS/1000} s`),'weekly intl: week load stalled');
  },WI_LOAD_WATCHDOG_MS);
  // Paperclip index (Scan round 3) — OFF the blocking reads since 8/10: it
  // used to sit in the Promise.all below, and its bare fetch has no timeout,
  // so one stalled index read held the whole week behind the spinner. Same
  // posture as the national carriers below: the board paints without it and
  // repaints once when it lands with a paperclip to show. Never rejects.
  let boardBuilt = false;
  if(typeof OrderDocs!=='undefined'){
    OrderDocs.preloadIndex().then(()=>{
      if(loadId!==_wiLoadId||!boardBuilt) return;   // not painted yet: the first paint reads it
      if([...WINTL.data.exports,...WINTL.data.imports].some(r=>OrderDocs.hasDocs(r.id))) _wiPaint();
    }).catch(e=>console.warn('[weekly intl] order docs index:',e&&e.message));
  }
  try{
    // Exports: filtered by Airtable Week Number (delivery-based)
    // Imports: filtered by Loading DateTime range (loading-based)
    const ws=_wiWeekStart(WINTL.week);
    const we=new Date(ws); we.setDate(ws.getDate()+6);
    const wsFmt=toLocalDate(ws), weFmt=toLocalDate(we);
    WINTL._range={ws:wsFmt,we:weFmt};
    // ±8 days around the week: WI4.readWindow, the window «Εβδομάδα» reads the same
    // orders through to number them as this board does (owner 2/11).
    const win=WI4.readWindow(ws,toLocalDate);
    // Cross-week (feedback dispatcher 19/5): φόρτωσε imports ±1 εβδομάδα ώστε
    // export της W να ταιριάζει με import της W±1 — τα γειτονικά αδιάθετα
    // εμφανίζονται σε δική τους ενότητα στο τέλος, ΔΕΝ μετράνε στο tally.
    // C6 (15/11): an import moved here with «Μεταφορά εβδομάδας» (Plan Week
    // Start = a Saturday in the window) is read whatever its loading day, the
    // same clause «Παραγγελίες › Εβδομάδα» reads (ordersFormula). Moved twice,
    // it used to sit outside every board's read while the toast said
    // «Θα εμφανίζεται στην W…».
    const impFilter=`AND({Type}='International',{Direction}='Import',OR(AND(IS_AFTER({Loading DateTime},'${win.from}'),IS_BEFORE({Loading DateTime},'${win.to}')),AND(IS_AFTER({Plan Week Start},'${win.from}'),IS_BEFORE({Plan Week Start},'${win.to}'))))`;

    let [,expOrders,impOrders] = await Promise.all([
      preloadReferenceData(),
      // Σαβ–Παρ (display): date-range αντί {Week Number} — υπερσύνολο με OR
      // στα δύο dates, ακριβές κόψιμο client-side ώστε να μη χαθεί καμία
      // εγγραφή χωρίς Delivery DateTime.
      // B2 (owner 6/9): widened to ±8 days (was ±1) to match the import query
      // below — an export whose Plan Week Start would place it in THIS week
      // needs to be fetched even if its real date sits in an adjacent week.
      // Exports don't get a UI action to write Plan Week Start in Wave 1
      // (only _wiImpShift does, on imports), so this is defensive plumbing —
      // widening the DATE window is safe pre-deploy; filtering by
      // {Plan Week Start} in the formula itself would 422 (unmapped field,
      // CLAUDE.md facade trap) until the Worker ships it.
      atGetAll(TABLES.ORDERS,  {filterByFormula:`AND({Type}='International',{Direction}='Export',OR(AND(IS_AFTER({Delivery DateTime},'${win.from}'),IS_BEFORE({Delivery DateTime},'${win.to}')),AND(IS_AFTER({Loading DateTime},'${win.from}'),IS_BEFORE({Loading DateTime},'${win.to}'))))`},false),
      atGetAll(TABLES.ORDERS,  {filterByFormula:impFilter},false),
    ]);
    if (loadId !== _wiLoadId) return;
    WINTL.data.trucks   = getRefTrucks().filter(r=>r.fields['Active']).map(r=>({id:r.id,label:r.fields['License Plate']||r.id}));
    WINTL.data.trailers = getRefTrailers().map(r=>({id:r.id,label:r.fields['License Plate']||r.id}));
    WINTL.data.drivers  = getRefDrivers().filter(r=>r.fields['Active']).map(r=>({id:r.id,label:r.fields['Full Name']||r.id}));
    WINTL.data.partners = getRefPartners().map(r=>({id:r.id,label:r.fields['Company Name']||r.id}));
    // Assign-picker warnings (items 3, 4): the board's own load path (v4 too)
    // starts the work-order read; only for roles that can open the popover.
    if(typeof preloadOpenWorkOrders==='function' && (typeof can!=='function' || can('planning')==='full')) preloadOpenWorkOrders();

    // Local relays (060) keyed by the orders just fetched — exact by Parent
    // Order, not a {Date} window: an import's relay sits on its DELIVERY day,
    // which can fall outside this week's loading window. Started here so it
    // overlaps the ORDER_STOPS read below; never rejects (a failure becomes a
    // banner). Off the critical path like NATIONAL LOADS above (5/9): the
    // board paints first with the relay items closed («φορτώνουν…»).
    const relayP = _wiRelayFetch([...expOrders, ...impOrders]);
    // ── Inject Loading/Delivery Summary from ORDER_STOPS for new orders ──
    await _wiInjectStopSummaries([...expOrders, ...impOrders]);
    // National carrier for VS legs (owner 4/9): NATIONAL LOADS keyed by Source
    // Order. The NL table has a `links` block, so FIND/ARRAYJOIN is translated
    // (CLAUDE.md). Non-blocking on purpose: a failed read leaves every tile as
    // «ΠΡΟΣ ΑΝΑΘΕΣΗ» plus a console note — never a broken board (αρχή 1 + 7).
    // Deferred on purpose (5/9): the board paints from ORDERS alone and the tiles
    // fill in when NATIONAL LOADS answers. A slow or dead read must never hold the
    // whole Weekly hostage — the kanban critic timed out on the blocking version.
    // `nlMap` identity is the re-render guard: a new week assigns a new map.
    // nlState (v4, TECH_DESIGN §a.4/§d.2a): an empty nlBySrc means BOTH «not
    // read yet / read failed» and «no carrier». v4 must tell them apart (facade
    // trap 2: unread ≠ «σκέλος χωρίς μεταφορέα»), so the state rides next to
    // the map. v1 never reads it, and the extra paints below run only while v4
    // is active: an extra v1 paint would close an open popover.
    // natBySrc (F5 Ε1/Ε20): the ONE map the tiles read — {carrier, done, src:'nl'|'v5'} per VS order. Day L
    // is the base's word (PlanConfig), never a date here: 'before' reads NATIONAL LOADS only, exactly as before
    // 074; otherwise /plan/vs-state first and NATIONAL LOADS only for the orders the base answers «missing»
    // (no bridge: hub day < L). A failure of either read → nlState 'err' («απέτυχε»), never «χωρίς εθνικό».
    const nlMap = {};
    const natMap = {};
    WINTL.data.nlBySrc = nlMap;
    WINTL.data.natBySrc = natMap;
    WINTL.data.vsNotes = {};   // 092: the national desk's notices of THIS week's VS (_wiVsNotes), never the last week's
    WINTL.data.nlState = 'loading';
    (async () => {
      let vsIds = ([...expOrders, ...impOrders]).filter(r => r.fields && r.fields['Veroia Switch']).map(r => r.id);
      if (!vsIds.length) { WINTL.data.nlState = 'ok'; return; }
      const pc = typeof PlanConfig !== 'undefined' ? await PlanConfig.load() : { state: 'unknown' };
      if (WINTL.data.nlBySrc !== nlMap) return;
      if (pc.state !== 'before') {
        let v5;
        try { v5 = await PlanConfig.vsState(vsIds); }
        catch (e) {
          // planFetch logged its own failures (a PlanError of a /plan route); the gate's and the map's are logged here
          if (typeof logError === 'function' && !(typeof PlanError === 'function' && e instanceof PlanError && !/^vs_/.test(e.code || ''))) logError(e, 'weekly intl: /plan/vs-state');
          if (WINTL.data.nlBySrc === nlMap) { WINTL.data.nlState = 'err'; if(_wiV2Active()) WIV2._lateLanded(); }
          return;
        }
        if (WINTL.data.nlBySrc !== nlMap) return;
        v5.forEach((v, oid) => { if (v !== 'missing') natMap[oid] = _wiNatFromV5(v); });
        _wiVsNotes(natMap);
        vsIds = vsIds.filter(id => v5.get(id) === 'missing');
        if (!vsIds.length) { WINTL.data.nlState = 'ok'; if(_wiV2Active()) WIV2._lateLanded(); else _wiPaint(); return; }
      }
      const parts = vsIds.map(id => `FIND("${id}",ARRAYJOIN({Source Order},","))>0`);
      const f = parts.length === 1 ? parts[0] : `OR(${parts.join(',')})`;
      const nl = await safeFetch(() => atGetAll(TABLES.NAT_LOADS, { filterByFormula: f,
        // Status: v4 fades a VS row whole only once its national leg is Delivered (owner 21/10).
        fields: ['Source Order','Truck','Driver','Partner','Partner Truck Plates','Is Partner Trip','Status'] }, false),
        'weekly intl: national carriers', []);
      if (WINTL.data.nlBySrc !== nlMap) return;
      // v4 repaints through WIV2._lateLanded: at once, or — when a popover,
      // panel or menu is open — once it closes (a full paint replaces
      // #content and closed the popover a dispatcher was typing in, review
      // 11/10). v1 keeps today's paint, only with carriers to show.
      if (didFail(nl)) { WINTL.data.nlState = 'err'; if(_wiV2Active()) WIV2._lateLanded(); return; }
      nl.forEach(r => { const src = (r.fields['Source Order'] || [])[0]; if (src) { nlMap[src] = r; natMap[src] = _wiNatFromNl(r); } });
      WINTL.data.nlState = 'ok';
      if(_wiV2Active()) WIV2._lateLanded();
      else if (Object.keys(natMap).length) _wiPaint();
    })().catch(e => {
      console.warn('[weekly intl] national carriers:', e);
      // A throw after the read must not leave v4 on «φορτώνει» for ever.
      if (WINTL.data.nlBySrc === nlMap && WINTL.data.nlState === 'loading') { WINTL.data.nlState = 'err'; if(_wiV2Active()) WIV2._lateLanded(); }
    });

    // Ακριβές όριο εβδομάδας (Σαβ–Παρ) στην effective ημερομηνία (Delivery ή Loading).
    // B2 (owner 6/9): an explicit Plan Week Start overrides the date range in
    // EITHER direction — belongs here if it names THIS week's Saturday, is
    // excluded if it names another week, even when the natural date would say
    // otherwise. No export gets this field written in Wave 1 (see fetch
    // comment above), so today this is a no-op for every row.
    // The cut and its order are WI4.weekExports (core/wi4-logic.js): one source with
    // «Παραγγελίες › Εβδομάδα», which numbers its rows as this board does (owner 2/11).
    // The window's exports dated in another week (owner 8/11/2026): a rota leg among them is named
    // «συνέχεια» under its parent here (WI4.boardRows opt.away), while it stands in its own week.
    WINTL.data.away = expOrders;
    expOrders = WI4.weekExports(expOrders, wsFmt, weFmt, toLocalDate);
    WINTL.data.exports = expOrders;
    WINTL.data.imports = impOrders;
    WINTL._loadedAt = new Date(); // footer «Ενημερώθηκε HH:MM»

    // Contract #6/#7 (DESIGN.md Α7): relays that did not load are an ERROR
    // banner, not a silently empty set of sub-rows. Until they answer, the
    // state is 'loading' and every relay item is shown closed. The week check
    // comes first: a slow read of the previous week must not overwrite the
    // relays of the week on screen, and a stale load must not reset them to
    // 'loading' either.
    if (loadId !== _wiLoadId) return;
    const syncErr = WINTL.relay?.syncErr || {};
    WINTL.relay = { state: 'loading', byOrder: {}, err: '', syncErr };
    relayP.then(res => {
      if (loadId !== _wiLoadId) return;
      WINTL.relay = Object.assign(res, { syncErr });
      // Before this week's rows exist, their own first paint draws the
      // relays; after it, repaint only with something to draw or to say
      // (menus read the state when they open). v4 counts a source still
      // loading («≥N … φορτώνει…»), so an empty answer must reach it too —
      // through its deferred repaint (review 11/10: the header stayed on
      // «φορτώνει…» for ever when the relays answered last, and empty).
      if (boardBuilt && _wiV2Active()) WIV2._lateLanded();
      else if (boardBuilt && (res.state === 'err' || Object.keys(res.byOrder).length)) _wiPaint();
    }).catch(e => console.warn('[weekly intl] local relays paint:', e));
    // Location names for the relay sub-row («από CROSS-DOCK») and its panel —
    // loaded once, shared with orders_intl/natl (fhLoadLocations is idempotent).
    // _wiInjectStopSummaries above only loads it when an order has stops, so
    // an all-new week with zero ORDER STOPS would otherwise leave it empty.
    await fhLoadLocations();

    if (loadId !== _wiLoadId) return;
    _wiStockPrime();
    _wiBuildRows();
    _wiPaint();
    boardBuilt = true;
    // Stock shelf (stock plan §6.1): after the first paint and never blocking
    // it — same posture as the national-carriers read above.
    _wiStockLoad();
    // Self-heal (owner 12/8): ανάθεση σε συνεργάτη που γράφτηκε ΜΕΤΑ το γέμισμα
    // της 30' cache των άλλων χρηστών ⇒ άγνωστο id ⇒ έδειχνε «—». Μία ανανέωση
    // PARTNERS χωρίς cache και repaint — μόνο όταν όντως λείπει κάποιο id.
    if (WINTL.rows.some(r=>r.partnerId&&!WINTL.data.partners.find(p=>p.id===r.partnerId)) && !WINTL._pRefreshed){
      WINTL._pRefreshed = true;
      atGetAll(TABLES.PARTNERS,{fields:['Company Name']},false).then(ps=>{
        if(!ps?.length) return;
        WINTL.data.partners = ps.map(r=>({id:r.id,label:r.fields['Company Name']||r.id}));
        _wiPaint();
      }).catch(e=>console.warn('[wi] partners refresh:',e.message));
    }
  }catch(err){
    if (loadId !== _wiLoadId) return;
    // Το ωμό «Failed to fetch» του browser δεν λέει τίποτα σε dispatcher στις
    // 05:30 — μεταφράζεται σε αιτία που καταλαβαίνει.
    const why=/failed to fetch|networkerror|load failed/i.test(err.message||'')
      ?'Χωρίς απάντηση από τον διακομιστή — έλεγξε τη σύνδεση'
      :escapeHtml(err.message||'σφάλμα');
    document.getElementById('content').innerHTML=_wiLoadErrorHTML(why);
    // The card alone left no trace (8/10): logged once per load — not again
    // when the watchdog already said this load had no answer.
    if(!stallLogged&&typeof logError==='function') logError(err instanceof Error?err:new Error(String(err)),'weekly intl: week load failed');
  }
}

/* ── BUILD ROWS ────────────────────────────────────────────────────── */
function _wiBuildRows(){
  const {exports,imports}=WINTL.data;
  // The rows' STRUCTURE — one per export / import, Group ID groups collapsed
  // into their lead (Π1 Wave 3, A1 6/9), the Matched Import ID pairs, rota legs
  // (owner 10/8), split legs (FEATURES.ORDER_SPLIT, owner 6/9), Plan Week Start
  // (B2, owner 6/9) — is WI4.boardRows (core/wi4-logic.js), moved there without
  // a change: «Παραγγελίες › Εβδομάδα» builds the same rows from its own read and
  // numbers them as this board does (owner 2/11/2026, «Α: μία κοινή πηγή»).
  // Here only the labels of each row are added.
  const built=WI4.boardRows(exports,imports,{
    ws:WINTL._range?WINTL._range.ws:null, we:WINTL._range?WINTL._range.we:null, dayOf:toLocalDate,
    split:typeof FEATURES!=='undefined'&&!!FEATURES.ORDER_SPLIT, away:WINTL.data.away||[],
  });
  const impById={};
  imports.forEach(r=>impById[r.id]=r);
  const expById={};
  exports.forEach(r=>expById[r.id]=r);
  const label=(list,id)=>list.find(x=>x.id===id)?.label||'';
  for(const r of built.rows){
    const f=(r.type==='export'?expById[r.orderId]:impById[r.orderId]).fields;
    const truckId  =(f['Truck']  ||[])[0]||'';
    const trailerId=(f['Trailer']||[])[0]||'';
    const driverId =(f['Driver'] ||[])[0]||'';
    const partnerId=(f['Partner']||[])[0]||'';
    Object.assign(r,{
      truckId, trailerId, driverId, partnerId,
      truckLabel:  label(WINTL.data.trucks,truckId),
      trailerLabel:label(WINTL.data.trailers,trailerId),
      driverLabel: label(WINTL.data.drivers,driverId),
      partnerLabel:label(WINTL.data.partners,partnerId),
      partnerPlates:f['Partner Truck Plates']||'',
      // the load's one fee (decision 4, 16/11): the first member in the load's order that carries one
      partnerRate:  (()=>{ const x=(r.type==='export'?expById:impById)[_wiRateMemberId(r)];
        return x&&x.fields['Partner Rate']?String(x.fields['Partner Rate']):''; })(),
      // Read back from the matched import (owner 22/10, order 585): the save
      // writes it there, but the row started empty, so the field showed blank
      // after every reload and the next save demanded it again.
      partnerRateImp:r.type==='export'&&r.importId&&impById[r.importId]?.fields?.['Partner Rate']?String(impById[r.importId].fields['Partner Rate']):'',
      saved:!!(truckId||partnerId),
    });
    // Cross-week (feedback dispatcher 19/5): an import of W±1 is «γειτονικό»,
    // its own section at the end, out of the tally (adj from WI4.boardRows).
    // adj follows WI4.rowDt (the earliest loading, owner 3/11): its week label must too.
    if(r.type==='import') r.adjW=r.adj?_wiWeekOf(WI4.rowDt(f,'import',toLocalDate)):null;
  }
  WINTL.rows=built.rows;
  WINTL._seq=built.created;
  WINTL._legs=built.legs;
  WINTL._splitLegs=built.splitLegs;
}

/* ── PAINT ─────────────────────────────────────────────────────────── */

/* ── WEEK SIDEBAR (INTL) ──────────────────────────────── */
// WI-7: the strip listed 21 weeks (−8..+12) and scrolled horizontally, so the
// current week was rarely where you looked. Now ±3 around the selected week,
// with explicit ‹ › steps and a «Σήμερα» reset — the three moves anyone
// actually makes. See docs/design/DEEP_AUDIT_2026-08-04/weekly_intl.md WI-7.
// BUILD v3 Φάση Α: sheet tabs — το νοητικό μοντέλο του WEEKLY PLAN xlsx
// (καρτέλες φύλλων), εγκεκριμένο πρωτότυπο v3.1. Ίδια λογική week±.
/* Νέα παραγγελία ΧΩΡΙΣ έξοδο από το εβδομαδιαίο (owner 10/08).
   Μετά το κλείσιμο της φόρμας ξαναζωγραφίζουμε: αλλιώς η νέα παραγγελία δεν
   εμφανίζεται και ο χρήστης νομίζει ότι χάθηκε. Ο observer πιάνει και τους δύο
   τρόπους απόκρυψης (style ή class) — αν δεν πυροδοτηθεί, το χειρότερο είναι
   να μην ανανεωθεί, όπως θα γινόταν και χωρίς αυτόν. */
function _wiNewOrder() {
  if(_wiBlockReadOnly()) return;
  openIntlCreate();
  _wiRerenderOnClose();
}
// Scan straight from the board (owner 29/9: «δεν υπάρχουν στο weekly» — the
// boards never had one). Same gate and same repaint as «+ Νέα παραγγελία»;
// the form the scan fills is the same openIntlCreate form (and a batch opens
// one per file), whose save already repaints this page.
function _wiScan() {
  if(_wiBlockReadOnly()) return;
  openIntlScan();
  _wiRerenderOnClose();
}
function _wiRerenderOnClose() {
  const ov = document.getElementById('modalOverlay');
  if (!ov) return;
  const visible = () => ov.style.display !== 'none' && !ov.hidden;
  const obs = new MutationObserver(() => {
    if (!visible()) { obs.disconnect(); renderWeeklyIntl(); }
  });
  obs.observe(ov, { attributes: true, attributeFilter: ['style', 'class', 'hidden'] });
}

// Pre-order (owner 22/9): same role gate as «+ Νέα παραγγελία»; the small
// form repaints the board itself after saving (preorder.js _preRepaint).
function _wiPreorder() { if(_wiBlockReadOnly()) return; openPreorder(); }

function _wk3Tabs(currentWeek) {
  const today = _wiTodayIdx();
  const step = d => `<button type="button" class="wk3-step" onclick="WINTL.week=${currentWeek+d};renderWeeklyIntl()" title="${d<0?'Προηγούμενη':'Επόμενη'} εβδομάδα">${d<0?'‹':'›'}</button>`;
  const jump = d => `<button type="button" class="wk3-step" onclick="WINTL.week=${currentWeek+d};renderWeeklyIntl()" title="${d<0?'−4 εβδομάδες':'+4 εβδομάδες'}">${d<0?'«':'»'}</button>`;
  let html = jump(-4)+step(-1);
  for (let w = currentWeek - 3; w <= currentWeek + 3; w++) {
    const wS=_wiWeekStart(w), wE=new Date(wS); wE.setDate(wS.getDate()+6);
    const fmt=d=>String(d.getDate()).padStart(2,'0')+'/'+String(d.getMonth()+1);
    // «far» = the two outermost weeks, first to fold when the one-row header
    // runs out of width (_WI2_CSS @container, owner 3/10).
    html += `<button type="button" class="wk3-tab${w===currentWeek?' on':''}${Math.abs(w-currentWeek)===3?' far':''}" onclick="WINTL.week=${w};renderWeeklyIntl()" title="${fmt(wS)}–${fmt(wE)}">W${_wiWeekLabel(w)}${w===today?' (Τρέχουσα)':''}</button>`;
  }
  html += step(1)+jump(4);
  if (currentWeek !== today)
    html += `<button type="button" class="wk3-tab" style="color: var(--accent-text)" onclick="WINTL.week=${today};renderWeeklyIntl()">Σήμερα</button>`;
  return html;
}
// «Τα κενά» (owner): own γύροι χωρίς φορτίο επιστροφής → δείξε τα αδιάθετα
// imports που μπορούν να τα γεμίσουν (highlight + scroll).
function _wk3Gaps(){
  // A lot import row is not filler for a gap: it goes to its warehouse with a
  // partner, never with our truck's return load (impact map 4/10 B-19). Loose
  // pieces are not drawn at all while the shelf is on (_wiShelved).
  const imps=[...document.querySelectorAll('[id^="wi-imp-"]')].filter(el=>{ const r=_wiRecOf(el.id.slice(7)); return !(r&&_wiIsLot(r.fields)); });
  imps.forEach(r=>{r.style.transition='background .3s';r.style.background='var(--accent-light)';setTimeout(()=>{r.style.background='';},1800);});
  if(imps[0]) imps[0].scrollIntoView({behavior:'smooth',block:'center'});
}
// «ΚΕΝΟ EXPORT» (own truck, no southbound load) promises the first export
// still waiting for a vehicle. Until 10/10 it jumped to the first IMPORT
// without a vehicle, which cannot fill an empty southbound leg. A split
// parent has no row of its own (its legs are drawn in a frame,
// _wiSplitFrameHTML), so it is skipped. _ccJump returns silently on a missing
// id, so a row that is not drawn or that the filter hides is said here, and so
// is nothing left to assign — never a click that does nothing.
// Every candidate is walked, not just the first (reviewer P3, 10/10): a hidden
// or undrawn first export used to stop the jump while a later one was on
// screen. With none visible, «the filter hides them» is said only when at
// least one is drawn — clearing the filter would show it; otherwise no filter
// is to blame and the toast must not send the user to clear one.
function _wiPendingExps(){
  return WINTL.rows.filter(r=>r.type==='export'&&!(r.legOf||r.crossLeg)&&!r.hasSplitLegs&&!r.saved);
}
function _wiJumpFirstPendingExp(){
  const cands=_wiPendingExps();
  if(!cands.length){ toast('Καμία εξαγωγή προς ανάθεση αυτή την εβδομάδα','info'); return; }
  const els=cands.map(r=>document.getElementById('wi-row-'+r.id));
  const i=els.findIndex(el=>el&&el.style.display!=='none');
  if(i<0){
    toast(els.some(Boolean)
      ?'Οι εξαγωγές προς ανάθεση κρύβονται από το φίλτρο ή την αναζήτηση'
      :'Οι εξαγωγές προς ανάθεση δεν εμφανίζονται σε αυτόν τον πίνακα','info');
    return;
  }
  if(typeof _ccJump==='function') _ccJump('wi-row-'+cands[i].id);
}

// The import rows «ΕΙΣΑΓΩΓΗ · N» counts — ONE list for the board's header and
// the week's paper (critic-4 C4-07: the paper counted data.imports, i.e. every
// lot, loose piece and GI member, so one week had two import counts). Loose
// pieces are counted by the shelf, not here (_wiShelved, B-19).
function _wiBoardImpRows(){
  return WINTL.rows.filter(r=>r.type==='import'&&!r.adj&&!(r.legOf||r.crossLeg)&&!_wiShelved(r));
}
// The counters and side effects at the top of every paint, extracted so the v4
// renderer reports the SAME metrics and reads the SAME busy map (TECH_DESIGN
// §a.5, principle 3: one computation, two renderers). Order kept: metrics
// first, then WINTL._busy — the identity rig compares both.
function _wiPaintMetrics(){
  const {rows,week}=WINTL;
  const expRows=rows.filter(r=>r.type==='export'&&!(r.legOf||r.crossLeg));
  const impRows=_wiBoardImpRows();
  const expN=expRows.length, impN=impRows.length;
  const assigned=expRows.filter(r=>r.saved).length;
  const pending=expRows.filter(r=>!r.saved).length;
  // Lots and pieces without a truck never wait for a match (stock plan §6.7):
  // out of the matched/unmatched counters.
  const impPlan=impRows.filter(r=>!_wiStockSkip(r));
  const matched=impPlan.filter(r=>r.matchedTo).length;
  const unmatched=impPlan.filter(r=>!r.matchedTo).length;
  const total=expRows.length+impPlan.length;
  const pct=total?Math.round((assigned+matched)/total*100):0;

  // Report what this planner shows. weekNumber is the week the user is looking
  // at; weekNumberDefault is what _wiCurrentWeek() calls "today" — TmsWeek, the
  // one week definition of the whole app since 3/10/2026 (owner «Α»). Reporting
  // both lets the audit catch the next 31-vs-32 before a person does.
  const metrics={
    weekNumber: week,
    weekNumberDefault: _wiCurrentWeek(),
    exports: expN,
    imports: impN,
    assigned,
    pending,
    matched,
    unmatched,
    completionPct: pct,
  };
  if (typeof reportPageMetrics === 'function') reportPageMetrics('weekly_intl', metrics);
  // Busy map per paint — the popover availability lines and the free-fleet
  // tile both read it; from rows already in memory, zero fetches.
  WINTL._busy=_wk3Busy();
  return {expRows,impRows,impPlan,expN,impN,assigned,pending,matched,unmatched,total,pct,metrics};
}
function _wiPaint(){
  if(_wiV2Active()&&WIV2.paint()!==false) return;
  const {rows,week,data}=WINTL;
  const {expRows,impRows,expN,impN}=_wiPaintMetrics();

  const _ico = (n, s) => (typeof icon === 'function') ? icon(n, s || 14) : '';
  const today=(typeof localToday==='function')?localToday():toLocalDate(new Date());
  const _fOf=r=>(data.exports.find(x=>x.id===(r.orderIds?.[0]))||data.imports.find(x=>x.id===r.orderId))?.fields||{};
  // «Τα κενά» (owner): own round trips that will return empty — no import.
  // A partner row is never a gap (owner 9/8), so the denominator is own rows.
  const ownRows=expRows.filter(r=>r.saved&&!r.partnerId);
  const gapRows=ownRows.filter(r=>!r.importId);
  const urgN=gapRows.filter(r=>_wi2Urgent(_fOf(r),today)).length;
  const gaps=gapRows.length;
  // Pre-order counter (owner 27/9): every order on the sheet, group members
  // included — a pre-order folded into a group is still one to complete.
  const preFields=[...expRows,...impRows].flatMap(r=>(r.orderIds||[r.orderId]).map(id=>(data.exports.find(x=>x.id===id)||data.imports.find(x=>x.id===id))?.fields||{}));
  // «ΕΛΕΥΘΕΡΑ ΣΗΜΕΡΑ» και ο δείκτης φάσης αφαιρέθηκαν 3/9 (owner: λιγότερος
  // θόρυβος, περισσότερες εγγραφές). Έφυγαν ΚΑΙ οι υπολογισμοί τους, όχι μόνο
  // η εμφάνιση: ένας υπολογισμός που δεν διαβάζει κανείς είναι νεκρός κώδικας.
  // Η διαθεσιμότητα στόλου δεν χάθηκε — ζει στο popover ανάθεσης, εκεί που
  // χρειάζεται όταν διαλέγεις φορτηγό.
  const cur=_wiCurrentWeek();
  // Δ2 (DESIGN): φίλτρο με μηδέν = ανενεργό. Το ενεργό μένει πατήσιμο ακόμη
  // και στο μηδέν, αλλιώς δεν ξε-επιλέγεται όταν αδειάσει η κατηγορία.
  document.getElementById('content').innerHTML=`
    <div class="wk3 wi2 ${_wiQuietOn()?'wi-quiet':''}${localStorage.getItem('tms_wk3_fl')==='0'?' fl-off':''}${localStorage.getItem('tms_wk3_fr')==='0'?' fr-off':''}${localStorage.getItem('tms_wk3_fl')==='1'?' fl-on':''}${localStorage.getItem('tms_wk3_fr')==='1'?' fr-on':''}${_wiShelfHas(WINTL.data.stock)?' has-shelf':''}">
    <style>${_WI2_CSS}</style>
    <!-- ΔΥΟ ΣΕΙΡΕΣ ΠΑΝΩ ΑΠΟ ΤΟ ΦΥΛΛΟ (owner 3/10, από screenshot της οθόνης
         του: «πολύ ανεκμετάλλευτος χώρος… λίγο περιττό το ΓΡΗΓΟΡΑ ΦΙΛΤΡΑ»).
         1: τίτλος · εβδομάδες στο κέντρο · ενέργειες δεξιά. Εκτύπωση/CSV/
            Ανανέωση/Πλήρης οθόνη (προβολή & έξοδος) στο «⋯»· ορατές μένουν οι
            ενέργειες δημιουργίας (Pre-order, Σάρωση, Νέα) — ίδια σειρά.
         2: φίλτρα + σήματα (κενά γυρίσματα, προσωρινές) + εβδομάδα δεξιά.
         Τα γρήγορα φίλτρα έφυγαν μαζί με τον κώδικά τους (DECISION_LOG 3/10):
         «Χωρίς ανάθεση» ζει στο Κατάσταση, τα κενά γυρίσματα στο σήμα τους·
         τα φίλτρα/μετρητές Ιδιόκτητα · Συνεργάτες · Ταιριασμένες δεν
         υπάρχουν πια (απόφαση owner, καταγεγραμμένη εκεί). -->
    <div class="wi2-mast">
      <div class="wi2-title"><span class="wi2-tt">Πίνακας Σχεδιασμού Αποστολών</span><button class="wi2-legend-btn" onclick="_wi2Legend()" title="Υπόμνημα χρωμάτων και σημάτων" aria-label="Υπόμνημα">?</button></div>
      <nav class="wi2-tabs" aria-label="Εβδομάδες">${_wk3Tabs(week)}</nav>
      <div class="wi2-acts">
        <div class="wk-more">
          <button type="button" class="wi2-btn wk-more-t" onclick="wkMoreToggle(event)" aria-haspopup="true" aria-expanded="false" title="Εκτύπωση · CSV · Ανανέωση · Πλήρης οθόνη">⋯</button>
          <div class="wk-more-m" role="menu" hidden>
            <button type="button" role="menuitem" onclick="_wiPrintWeek()" title="Εκτύπωση εβδομάδας">Εκτύπωση</button>
            <button type="button" role="menuitem" onclick="_wiExportCSV()" title="Εξαγωγή CSV">CSV</button>
            <button type="button" role="menuitem" onclick="renderWeeklyIntl()" title="Ανανέωση">Ανανέωση</button>
            <button type="button" role="menuitem" id="wi-fs" onclick="_wiFullscreen()" title="Πλήρης οθόνη — μόνο ο πίνακας· Esc για έξοδο">Πλήρης οθόνη</button>
          </div>
        </div>${typeof WIV2!=='undefined'?WIV2.switchHTML():''}
        <button class="wi2-btn pre-btn" onclick="_wiPreorder()" title="Φορτίο που ανακοινώθηκε — λεπτομέρειες αργότερα">Pre-order</button>
        ${OrdersCommon.scanButton('_wiScan()', 'Σάρωση διεθνούς', 'Νέα διεθνής παραγγελία από σάρωση εγγράφου — χωρίς έξοδο από το εβδομαδιαίο')}
        ${OrdersCommon.newOrderButton('_wiNewOrder()', '+ Νέα παραγγελία', 'Νέα διεθνής παραγγελία — χωρίς έξοδο από το εβδομαδιαίο')}
      </div>
    </div>
    ${_wi2LegendHTML()}
    <div class="wk3-sub">
      <div class="entity-search-wrap">
        ${_ico('search')}
        <input id="wi-search" class="entity-search-input" type="text" placeholder="Αναζήτηση πελάτη / φορτηγού / οδηγού / τοποθεσίας…" oninput="WINTL.filter=this.value.toLowerCase().trim();_wiApplyFilter()" value="${WINTL.filter||''}">
      </div>
      <select class="svc-filter" onchange="WINTL.filterStatus=this.value;_wiApplyFilter()">
        <option value="">Κατάσταση: Όλες</option>
        <option value="pending" ${WINTL.filterStatus==='pending'?'selected':''}>Χωρίς ανάθεση</option>
        <option value="assigned" ${WINTL.filterStatus==='assigned'?'selected':''}>Ανατεθειμένα</option>
        <option value="unmatched" ${WINTL.filterStatus==='unmatched'?'selected':''}>Εισαγωγές χωρίς ταίριασμα</option>
      </select>
      ${WINTL.filter||WINTL.filterStatus||WINTL.quick?`<button class="btn btn-ghost btn-sm" onclick="WINTL.filter='';WINTL.filterStatus='';WINTL.quick='';document.getElementById('wi-search').value='';_wiApplyFilter()">${_ico('x', 12)} Καθαρισμός</button>`:''}
      <button class="wi2-btn" onclick="_wiToggleDetails()" title="Πρόσθετες ενδείξεις γραμμής (όρια εβδομάδας, εκτέλεση)">Λεπτομέρειες${_wiQuietOn()?'':' ✓'}</button>
      <!-- ΘΟΡΥΒΟΣ ΚΑΤΩ, ΓΡΑΜΜΕΣ ΠΑΝΩ (owner 3/9: «θέλω απλά το badge με το 8 και
           το ΚΕΝΑ ΓΥΡΙΣΜΑΤΑ 8 επείγοντα»· 3/10: σήμα στη σειρά των φίλτρων,
           όχι κουτί). Κλικ = οι αταίριαστες εισαγωγές που μπορούν να γεμίσουν
           τα κενά (_wk3Gaps). Μηδέν = γκρι, ορατό: το «κανένα κενό» είναι
           πληροφορία. -->
      <button type="button" class="wk-sig${gaps?' warn':''}" onclick="_wk3Gaps()" title="Ιδιόκτητοι γύροι χωρίς φορτίο επιστροφής — κλικ: οι αταίριαστες εισαγωγές">ΚΕΝΑ ΓΥΡΙΣΜΑΤΑ <b>${gaps}</b>${urgN?` · ${urgN} ${urgN===1?'ΕΠΕΙΓΟΝ':'ΕΠΕΙΓΟΝΤΑ'}`:''}</button>
      ${preorderCounterHtml(preFields,"_wi2Quick('pre');preorderJump('#wi-rows .pre-leg')",WINTL.quick==='pre')}
      <span id="wi-crossweek-in"></span>
      <span class="wi2-week">Εβδομάδα ${week} · ${_wiWeekRange(week)} · Σαβ–Παρ</span>
    </div>
    ${WINTL.relay?.state==='err' ? `<div class="wi-rly-fail" role="alert">Οι τοπικές παραδόσεις/φορτώσεις δεν φορτώθηκαν <small>— δεν σημαίνει ότι δεν υπάρχουν (${escapeHtml(WINTL.relay.err||'σφάλμα ανάγνωσης')}). Οι παραγγελίες δεν επηρεάζονται· το «…με τοπικό οδηγό» μένει κλειστό ώσπου να φορτωθούν.</small><button class="wi2-btn" onclick="_wiRelayReload()">↻ Ξαναδοκίμασε</button></div>` : ''}
    <div class="wk3-wrap">
      <main class="wk3-sheet">${_wiShelfHTML()}
        <div class="wk3-cols">
          <div class="c"></div>
          <div class="c fc" style="cursor:pointer" title="Εθνικό σκέλος προς Βέροια — κλικ: άνοιγμα/κλείσιμο στήλης" onclick="_wk3FeedTog('fl')"><span class="fc-ch">◂</span> ΠΡΟΣ ΒΕΡΟΙΑ</div>
          <div class="c cm" title="Δεξί κλικ σε γραμμή: ομαδοποίηση groupage (βάση: το πρώτο-παραδιδόμενο)">ΕΞΑΓΩΓΗ <span class="n">· ${expN}</span></div>
          <div class="c cm">ΑΝΑΘΕΣΗ</div>
          <div class="c cm" title="Σύρε εισαγωγή σε εξαγωγή για ταίριασμα">ΕΙΣΑΓΩΓΗ <span class="n">· ${impN}</span></div>
          <div class="c fc" style="cursor:pointer" title="Εθνική διανομή από Βέροια — κλικ: άνοιγμα/κλείσιμο στήλης" onclick="_wk3FeedTog('fr')">ΑΠΟ ΒΕΡΟΙΑ <span class="fc-ch">▸</span></div>
        </div>
        <div id="wi-rows">
          ${rows.length?_wiAllRowsHTML():`
            <div class="wk3-empty">
              <div class="big">Άδειο φύλλο — W${week}</div>
              <p>Καμία διεθνής παραγγελία ακόμη. Οι νέες εμφανίζονται εδώ μόλις καταχωρηθούν.</p>
            </div>`}
        </div>
        <!-- Υποσέλιδο ΜΕΣΑ στο φύλλο, αμέσως μετά την τελευταία μέρα (owner
             3/10): μικρό, χωρίς κουτί. Αριστερά — τη δεξιά γωνία την έχει το
             FAB της συνομιλίας. -->
        <div class="wi2-foot"><span id="wi2-sync" class="sync"></span></div>
      </main>
    </div>
    <div id="wi-ctx"></div>
    <div id="wi-popover"></div>
    <div id="wi-panel" class="wi-panel"></div>
    </div><!-- /block wrapper -->
  `;
  window._wiDragging=null;
  // Re-apply ⚠ from the session log (T3: a failed write stays visible after a
  // repaint) and fill the footer sync line.
  Object.entries(WINTL._syncLog||{}).forEach(([oid,s])=>{
    if(s.state!=='err') return;
    const r=WINTL.rows.find(x=>(x.orderIds?.[0]||x.orderId)===oid);
    const el=r&&document.getElementById('wi-sync-'+r.id);
    if(el){ el.className='wi-sync wi-sync--err'; el.textContent='⚠'; el.title=s.msg; }
  });
  _wi2FootSync();
  if(WINTL.filter||WINTL.filterStatus||WINTL.quick) _wiApplyFilter();
  requestAnimationFrame(_wi2Balance);

  // T4 (Wave 2), the blind half: exports PLANNED in W+1 that LOAD inside this
  // week — invisible here because exports filter by delivery week (PREMORTEM
  // T4: «η φόρτωση χάνεται τη στιγμή που συμβαίνει»). Current week only, one
  // filtered fetch; failure just leaves the chip empty.
  if (week === _wiCurrentWeek()) {
    _wiCrossWeekIncoming(week)
    .then(({recs,ok}) => {
      const el=document.getElementById('wi-crossweek-in');
      if(!el||!ok||!recs.length) return;
      const names=recs.slice(0,3).map(r=>_wiClean(_fhLocationsMap[getLinkedId(r.fields['Loading Location 1'])]||'')).filter(Boolean).join(' · ');
      el.outerHTML=`<span class="entity-count-chip" style="background:var(--accent-light);color: var(--accent-text);border-color:transparent" title="Πλάνο W${_wiWeekLabel(week+1)} με φόρτωση ΜΕΣΑ σε αυτή την εβδομάδα — δες τη W${_wiWeekLabel(week+1)} για ανάθεση. ${names}">↦ ${recs.length} φορτών${recs.length>1?'ουν':'ει'} τώρα · πλάνο W${_wiWeekLabel(week+1)}</span>`;
    }).catch(e => console.warn('cross-week incoming:', e));
  }
}
// T4 read, extracted (TECH_DESIGN §a.5): exports PLANNED in week+1 that LOAD
// inside `week`. `ok` is the point of the extraction: the v1 chip stays silent
// on a failed read (as before), but the v4 queue must say «W+1 unknown»
// instead of counting zero (unknown ≠ empty, §d.2a). safeFetch never rejects.
function _wiCrossWeekIncoming(week){
  const ws2=_wiWeekStart(week), we2=new Date(ws2); we2.setDate(ws2.getDate()+6);
  const f2=`AND({Type}='International',{Direction}='Export',{Week Number}=${_wiWeekLabel(week+1)},IS_AFTER({Loading DateTime},'${toLocalDate(new Date(ws2.getTime()-86400000))}'),IS_BEFORE({Loading DateTime},'${toLocalDate(new Date(we2.getTime()+86400000))}'))`;
  // «Loading Summary» is an Airtable formula the Worker never had (ORDERS map:
  // «DERIVED fields intentionally absent»), so the facade dropped it silently
  // and the chip's tooltip listed no names for 95 loads in a week (audit 6/9).
  // The first loading location is a real link column; resolve it like :153.
  return safeFetch(() => atGetAll(TABLES.ORDERS,{filterByFormula:f2,fields:['Loading Location 1','Loading DateTime']},false), 'weekly intl: cross-week incoming', [])
    .then(recs => didFail(recs)?{recs:[],ok:false}:{recs,ok:true});
}



/* ── ALL ROWS ──────────────────────────────────────────────────────── */
function _wiAllRowsHTML(){
  const expRows=WINTL.rows.filter(r=>r.type==='export'&&!r.legOf&&!r.splitLegOf);
  // A loose piece is not a board row while the shelf is its home (_wiShelved, B-19).
  const impRows=WINTL.rows.filter(r=>r.type==='import'&&!r.legOf&&!r.adj&&!r.splitLegOf&&!_wiShelved(r));
  const today=(typeof localToday==='function')?localToday():toLocalDate(new Date());
  const _f=r=>(WINTL.data.exports.find(x=>x.id===(r.orderIds?.[0]))||WINTL.data.imports.find(x=>x.id===r.orderId))?.fields||{};

  // Day groups keyed by raw date: exports by DELIVERY day, imports by LOADING
  // day (the two dates that decide what the day «runs»). The seven days of
  // the Σαβ–Παρ window (owner 10/8) are seeded first: an empty day renders
  // «Καμία κίνηση» — information, not absence (contract §6).
  const groups={};
  if(WINTL._range){ let d=WINTL._range.ws; for(let i=0;i<7;i++){ groups[d]={rawDate:d,exps:[],imps:[]}; d=_wk3AddDays(d,1); } }
  // B2 (owner 6/9): a row moved into this week via Plan Week Start whose REAL
  // day still falls outside Σαβ–Παρ goes into `extraGroups`, rendered in its
  // own section AFTER Friday (below) instead of a normal day slot — the
  // dispatcher needs to see the true loading/delivery day, not just "this
  // week" (owner: «θα πρέπει να προστεθεί και άλλη ημέρα εβδομάδας»).
  const extraGroups={};
  // Split frame day (7/9): the SAME rule as every other export — the day the
  // customer's delivery happens (the parent's Delivery DateTime = leg 2's
  // delivery). The fix-pass implementer had moved the frame to leg 1's loading
  // day, which put split orders days apart from their siblings and read as a
  // changed sort («άλλαξε η ταξινόμηση»); the hand-over date stays visible on
  // the leg-1 row inside the frame, so nothing is lost by keeping one rule.
  const _expBucketDate=row=>toLocalDate(_f(row)['Delivery DateTime']||_f(row)['Loading DateTime']||'');
  expRows.forEach(row=>{
    const raw=_expBucketDate(row);
    const bucket=row.outOfWindow?extraGroups:groups;
    (bucket[raw]=bucket[raw]||{rawDate:raw,exps:[],imps:[]}).exps.push(row);
  });
  impRows.forEach(row=>{
    const raw=toLocalDate(_f(row)['Loading DateTime']||'');
    const bucket=row.outOfWindow?extraGroups:groups;
    (bucket[raw]=bucket[raw]||{rawDate:raw,exps:[],imps:[]}).imps.push(row);
  });
  const sorted=Object.values(groups).sort((a,b)=>(a.rawDate||'~').localeCompare(b.rawDate||'~'));
  const extraSorted=Object.values(extraGroups).sort((a,b)=>(a.rawDate||'~').localeCompare(b.rawDate||'~'));

  WINTL._rowNo={}; // orderId → visible row number («4», «I2») for the footer sync line
  let html='',idx=0,impIdx=0;
  sorted.forEach(grp=>{
    const isToday=grp.rawDate===today;
    let wd='';
    // uppercase Greek drops the tonos (ΔΕΥΤΕΡΑ, not ΔΕΥΤΈΡΑ)
    try{ if(grp.rawDate) wd=new Date(grp.rawDate+'T12:00:00').toLocaleDateString('el-GR',{weekday:'long'}).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g,''); }catch{}
    const dm=grp.rawDate?`${+grp.rawDate.slice(8,10)}/${+grp.rawDate.slice(5,7)}`:'';
    const showImps=grp.imps.filter(r=>!r.matchedTo); // matched imports live inside their export row
    // Day counters (frame 368:966): what the day owes, in words
    const gExp=grp.exps.length;
    const empty=!gExp&&!showImps.length;
    // Empty day = ONE slim line, the label on the day header itself (owner 3/10)
    html+=`<section class="wi2-day${isToday?' today':''}${empty?' wi2-day0':''}" data-day="${grp.rawDate}">
      <div class="wk3-dayh${isToday?' today':''}"><span class="d">${wd||'ΧΩΡΙΣ ΗΜΕΡΟΜΗΝΙΑ'}${dm?' '+dm:''}</span>${isToday?'<span class="now">ΣΗΜΕΡΑ</span>':''}${empty?'<span class="wi2-none">Καμία κίνηση</span>':''}</div>`;
    if(empty){ html+=`</section>`; return; }

    // Owner (9/8): ταξινόμηση ανά πελάτη και μετά Veroia Switch
    const _cKey=(f)=>String(f?.['Client Name']||f?.['Client Summary']||'').toUpperCase();
    grp.exps.sort((a,b)=>{ const fa=_f(a),fb=_f(b);
      return _cKey(fa).localeCompare(_cKey(fb),'el')
        ||((fa['Veroia Switch']?1:0)-(fb['Veroia Switch']?1:0))
        ||String(fa['Delivery DateTime']||'').localeCompare(String(fb['Delivery DateTime']||'')); });
    showImps.sort((a,b)=>{ const fa=_f(a),fb=_f(b);
      return _cKey(fa).localeCompare(_cKey(fb),'el')
        ||((fa['Veroia Switch']?1:0)-(fb['Veroia Switch']?1:0))
        ||String(fa['Loading DateTime']||'').localeCompare(String(fb['Loading DateTime']||'')); });
    // Export rows (+ σκέλη ρότας του export ΚΑΙ της ταιριασμένης εισαγωγής του)
    // hasSplitLegs → ONE framed block (header + 2 leg rows), no parent row
    // (item 4): the parent no longer executes, so it does not claim a row.
    grp.exps.forEach(row=>{
      WINTL._rowNo[row.orderIds[0]]=String(idx+1);
      if(row.hasSplitLegs){ html+=_wiSplitFrameHTML(row); idx++; }
      else{
        html+=_wiRowHTML(row,idx++);
        _wiLegPidsOfRow(row).forEach(pid=>{ (WINTL._legs?.[pid]||[]).forEach(lr=>{ html+=_wiLegRowHTML(lr); }); });
      }
      // Local relays (060) after the route legs: every order the row carries
      // (group members, the matched import, a split's legs) can have its own.
      html+=_wiRelayRowsHTML(_wiRelayIdsOfRow(row));
    });
    // Unmatched imports numbered I1… (Β.3-4) so «γραμμή I3» means something on
    // the phone between two dispatchers.
    showImps.forEach(row=>{
      ++impIdx; WINTL._rowNo[row.orderId]='I'+impIdx;
      if(row.hasSplitLegs){ html+=_wiSplitFrameHTML(row); }
      else{
        html+=_wiImpRowHTML(row,impIdx);
        _wiLegPidsOfRow(row).forEach(pid=>{ (WINTL._legs?.[pid]||[]).forEach(lr=>{ html+=_wiLegRowHTML(lr); }); });
      }
      html+=_wiRelayRowsHTML(_wiRelayIdsOfRow(row));
    });
    html+='</section>';
  });
  // (Owner 10/8: η ενότητα «ΓΕΙΤΟΝΙΚΕΣ ΕΒΔΟΜΑΔΕΣ» αφαιρέθηκε — τη θέση της
  // πήρε το δεξί κλικ → Μεταφορά εβδομάδας. Τα W±1 imports παραμένουν στη
  // μνήμη για matched previews και για τον χάρτη διαθεσιμότητας.)

  // B2: extra day sections, appended after Friday — same day-header markup,
  // labelled with the REAL day plus the week it actually belongs to (owner
  // example: «ΣΑΒΒΑΤΟ 12/09 · W37»), so «μεταφέρθηκε» never gets confused with
  // one of the seven real days of this week.
  extraSorted.forEach(grp=>{
    let wd='';
    try{ if(grp.rawDate) wd=new Date(grp.rawDate+'T12:00:00').toLocaleDateString('el-GR',{weekday:'long'}).toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g,''); }catch{}
    const dm=grp.rawDate?`${+grp.rawDate.slice(8,10)}/${+grp.rawDate.slice(5,7)}`:'';
    const realWeek=grp.rawDate?_wiWeekOf(grp.rawDate+'T12:00:00'):null;
    const showImps=grp.imps.filter(r=>!r.matchedTo);
    if(!grp.exps.length&&!showImps.length) return;
    grp.exps.sort((a,b)=>String(_f(a)['Delivery DateTime']||'').localeCompare(String(_f(b)['Delivery DateTime']||'')));
    showImps.sort((a,b)=>String(_f(a)['Loading DateTime']||'').localeCompare(String(_f(b)['Loading DateTime']||'')));
    html+=`<section class="wi2-day wi2-day--extra" data-day="${grp.rawDate}">
      <div class="wk3-dayh"><span class="d">${wd||'ΧΩΡΙΣ ΗΜΕΡΟΜΗΝΙΑ'}${dm?' '+dm:''}</span><span class="wi-cross" title="Μεταφέρθηκε σε αυτή την προβολή (Μεταφορά εβδομάδας) — η πραγματική ημέρα φόρτωσης/παράδοσης είναι εκτός Σαβ–Παρ αυτής της εβδομάδας">μεταφέρθηκε${realWeek!=null?' · W'+realWeek:''}</span></div>`;
    grp.exps.forEach(row=>{
      WINTL._rowNo[row.orderIds[0]]=String(idx+1);
      if(row.hasSplitLegs){ html+=_wiSplitFrameHTML(row); idx++; }
      else{
        html+=_wiRowHTML(row,idx++);
        _wiLegPidsOfRow(row).forEach(pid=>{ (WINTL._legs?.[pid]||[]).forEach(lr=>{ html+=_wiLegRowHTML(lr); }); });
      }
      // Local relays (060) after the route legs: every order the row carries
      // (group members, the matched import, a split's legs) can have its own.
      html+=_wiRelayRowsHTML(_wiRelayIdsOfRow(row));
    });
    showImps.forEach(row=>{
      ++impIdx; WINTL._rowNo[row.orderId]='I'+impIdx;
      if(row.hasSplitLegs){ html+=_wiSplitFrameHTML(row); }
      else{
        html+=_wiImpRowHTML(row,impIdx);
        _wiLegPidsOfRow(row).forEach(pid=>{ (WINTL._legs?.[pid]||[]).forEach(lr=>{ html+=_wiLegRowHTML(lr); }); });
      }
      html+=_wiRelayRowsHTML(_wiRelayIdsOfRow(row));
    });
    html+='</section>';
  });
  return html;
}


/* ── IMPORT ROW ──────────────────────────────────────────────────── */
function _wiImpRowHTML(row,impNo){
  const {data}=WINTL;
  const imp=data.imports.find(r=>r.id===row.orderId);
  if(!imp) return '';
  const f=imp.fields;
  const isPre=row.orderIds.length<=1&&isPreorder(f);
  const fromStr=_wiRaw(f['Loading Summary']||_wiFlatLocName(f['Loading Location 1'])||_wiClientName(f)||'—');
  const toStr  =_wiRaw(f['Delivery Summary']||_wiFlatLocName(f['Unloading Location 1'])||_wiClientName(f)||'—');
  const stR=_wk3StFlags(f);
  const impVS2=!!f['Veroia Switch'];

  const impTruck   =row.truckLabel   ||data.trucks.find(t=>t.id===row.truckId)?.label||'';
  const impTrailer =row.trailerLabel ||data.trailers.find(t=>t.id===row.trailerId)?.label||'';
  // «—» και όχι «Συνεργάτης» για partner που λείπει από την cache (owner 4/9:
  // η γενική λέξη δεν είναι επωνυμία)· το πρόθεμα ΣΥΝ. λέει ήδη το είδος.
  const impPartner =row.partnerLabel ||data.partners.find(p=>p.id===row.partnerId)?.label||(row.partnerId?'—':'');
  const plates=[impTruck,impTrailer].filter(Boolean).join(' / ');
  const rb=_wiRelayBadge(_wiRelayIdsOfRow(row));
  let impPill;
  if(row.saved){
    if(impPartner){
      impPill=`<div class="wk3-pill par" title="Συνεργάτης: ${escapeHtml(impPartner)}${row.partnerPlates?' · '+escapeHtml(row.partnerPlates):''}${row.driverLabel?' · '+escapeHtml(row.driverLabel):''} — κλικ: αλλαγή"><span class="t">${escapeHtml(impPartner)}</span>${_wiPillSub(escapeHtml([row.partnerPlates,row.driverLabel].filter(Boolean).join(' · ')),rb)}</div>`;
    } else {
      impPill=`<div class="wk3-pill own" title="Ιδιόκτητο: ${escapeHtml(plates)}${row.driverLabel?' · '+escapeHtml(row.driverLabel):''} — κλικ: αλλαγή"><span class="t">${escapeHtml(plates||'—')}</span>${_wiPillSub(escapeHtml(row.driverLabel||''),rb)}</div>`;
    }
  } else {
    // Β.3-3: import-without-vehicle is NOT the same red as export-without-
    // assignment — dashed border (non-color signal) + explicit prefix.
    // Pre-order import (owner 28/9): the one-line «ΠΡΟΣ ΑΝΑΘΕΣΗ» of every other
    // unassigned card — the two-line import variant made this row 1px taller
    // than its neighbours (measured 26 vs 24px, rig 28/9).
    impPill=isPre
      ? `<div class="wk3-pill un" title="Pre-order εισαγωγής χωρίς όχημα — κλικ για ανάθεση"><span class="t">ΠΡΟΣ ΑΝΑΘΕΣΗ</span></div>`
      : `<div class="wk3-pill unimp" title="Εισαγωγή χωρίς δικό όχημα — κλικ για ανάθεση"><span class="t">ΠΡΟΣ ΑΝΑΘΕΣΗ</span>${_wiPillSub('εισαγωγή · χωρίς όχημα',rb)}</div>`;
  }

  // Left (export) cell: own vehicle with no export = empty southbound leg.
  let leftInner, leftCls='';
  if(row.saved&&!impPartner){ leftCls=' gap'; leftInner=`<div class="wi2-gapbox" title="Ιδιόκτητο όχημα χωρίς εξαγωγή — κενό σκέλος καθόδου. Κλικ: πρώτη εξαγωγή προς ανάθεση" onclick="event.stopPropagation();_wiJumpFirstPendingExp()">ΚΕΝΟ EXPORT</div>`; }
  else if(row.saved&&impPartner){ leftCls=' bgap'; leftInner=`<div class="wi2-void navy" title="Ανατεθειμένο σε συνεργάτη — δεν αναμένεται δικό μας σκέλος εξαγωγής"></div>`; }
  else leftInner=`<div class="wi2-void"></div>`;

  // Groupage tiles (owner 8/9, FEATURES.GROUP_TILES): a GI import group
  // already collapses into ONE row (_wiBuildRows «A1», row.orderIds sorted
  // by Loading DateTime as the build-time fallback) but this renderer used
  // to show only the LEAD member's own cards — every other member was
  // invisible except for the «G» badge. Segments below show every member,
  // ordered by _wiGrpOrder (item 1, owner 8/9): GI- suffix when the group has
  // been reordered by drag, else Loading DateTime — same rule the standalone
  // export GRP pill already uses, just with the import fallback field.
  const segOn=_wiSegOn()&&row.orderIds.length>1;
  const members=segOn?_wiGrpOrder(row.orderIds.map(id=>data.imports.find(r=>r.id===id)).filter(Boolean),'Loading DateTime'):null;

  const lo=_wi2Loc(fromStr,'Φόρτωση',f._stopsL);
  const lIso=f['Loading DateTime']||'';
  let loadCard=segOn
    ? _wiSegPillWrap(row.id,members,'load',true,true)
    : _wi2Card({cls:stR.loaded?'ok':'', date:_wi2Date(imp.id,'Loading DateTime',lIso,lIso?_wk3D(_wiFmt(lIso)):'—',stR.loaded?' done':'','Ημ. φόρτωσης'+(stR.loaded?' — φορτώθηκε ✓':'')), name:lo.name, sub:lo.sub, extra:_wk3MoreStops(fromStr,f._stopsL,'load')});
  const right=`<span class="wi2-flags">${_wiBadges(f,imp.id,row.orderIds&&row.orderIds.length>1?row.orderIds.map(id=>data.imports.find(r=>r.id===id)||id):null)}</span>${_wi2Pal(f)}${f['Reference']?`<span class="wi2-ref" title="Κωδικός αναφοράς">${escapeHtml(String(f['Reference']))}</span>`:''}`;
  let delCard;
  if(segOn){
    delCard=_wiSegPillWrap(row.id,members,'del',true,true,_wiSegTotalsHTML(members));
  } else if(impVS2){ const v=_wk3VsCd(f,'imp');
    delCard=_wi2Card({cls:stR.late?'late':stR.delivered?'ok':'', date:_wi2Date(imp.id,'VS CD Date',v.iso,v.iso?_wk3D(_wiFmt(v.iso+'T12:00:00')):'—',(stR.delivered?' done':'')+(stR.late?' late':'')+(v.est?' estd':''),v.est?'Εκτίμηση άφιξης CD (Delivery−1) — κλικ για πραγματική':'Ημ. άφιξης στο Cross-Dock'), name:'<span class="wi2-nw">Cross-Dock <span class="wk3-vsb">VS</span></span>', sub:'Βέροια, GR', right});
  } else {
    const de=_wi2Loc(toStr,'Παράδοση',f._stopsD); const dIso=f['Delivery DateTime']||'';
    delCard=_wi2Card({cls:stR.late?'late':stR.delivered?'ok':'', date:_wi2Date(imp.id,'Delivery DateTime',dIso,dIso?_wk3D(_wiFmt(dIso)):'—',(stR.delivered?' done':'')+(stR.late?' late':''),'Ημ. παράδοσης'+(stR.delivered?' — παραδόθηκε ✓':'')+(stR.late?' — ΚΑΘΥΣΤΕΡΗΣΕ':'')), name:de.name+(stR.late?'<span class="wi2-late" title="Καθυστέρησε (Delivery Performance)">! καθυστέρηση</span>':''), sub:de.sub, extra:_wk3MoreStops(toStr,f._stopsD,'del'), right});
  }
  if(isPre) loadCard=_wiPreLeg(imp);
  // Right feed: VS import → national distribution from Veroia (final destination)
  const feedR=impVS2?(()=>{ const de=_wi2Loc(toStr,'Παράδοση',f._stopsD); const dIso=f['Delivery DateTime']||'';
    return _wi2Card({date:_wi2Date(imp.id,'Delivery DateTime',dIso,dIso?_wk3D(_wiFmt(dIso)):'—','','Εθνικό σκέλος: ημ. τελικής διανομής'), name:de.name, sub:de.sub, extra:_wk3MoreStops(toStr,f._stopsD,'del')}); })()
    :`<span class="wi2-dash" title="Χωρίς εθνικό σκέλος — δεν είναι Veroia Switch">—</span>`;

  return `<div id="wi-imp-${imp.id}" data-row-id="${row.id}"
    class="wk3-row impr${!row.saved?' wi2-un':''}${stR.delivered&&!stR.late?' wk3-done':''}"
    draggable="true"
    oncontextmenu="_wiImpCtx(event,${row.id})"
    ondragstart="event.stopPropagation();_wiImpDragStart(event,'${imp.id}')"
    ondragend="_wiImpDragEnd()">
    <div class="wk3-num imp" style="cursor:grab" title="${escapeHtml(_wiOrdTxt(imp))} — σύρε πάνω σε εξαγωγή για ταίριασμα${impNo?' · I'+impNo:''}">${isPre?'P':'I'+(impNo||'')}${f['Group ID']?`<span class="wk3-grpb" title="Groupage εισαγωγών: ${escapeHtml(_wiCliTxt(row.orderIds.map(id=>data.imports.find(r=>r.id===id)).filter(Boolean)))} · ${escapeHtml(String(f['Group ID']).split('|')[0])}">${segOn?'×'+members.length:'G'}</span>`:''}<span class="wi-sync" id="wi-sync-${row.id}"></span></div>
    <div class="wk3-feed l" title="Χωρίς εθνικό σκέλος"><span class="wi2-dash">—</span></div>
    <div class="wk3-leg void${leftCls}">${leftInner}</div>
    ${row.hasSplitLegs
      ? `<div class="wk3-assign wi2-splitparent" title="Σπασμένο σε 2 σκέλη — η εκτέλεση ζει στα σκέλη από κάτω"><span class="wi2-splitchip">2 σκέλη</span></div>`
      : `<div class="wk3-assign" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}" role="button" tabindex="0" onclick="event.stopPropagation();_wiOpenImpPopover(event,'${imp.id}',${row.id})">
      ${impPill}
      ${row.orderIds.length>1
        // C4-06 (critic-4, round 1): an import-only truck's group ⎙I gets the
        // share menu the matched export row's group ⎙I has — the packet that
        // carries the warehouse pickup. One query builder for both.
        ? `<button class="wk3-prt r" title="Εκτύπωση ομάδας (import) — ${row.orderIds.length} έγγραφα σε ένα πακέτο" data-shq="${_wiImpGroupPrintQuery(row)}" data-shtitle="Εντολές εισαγωγής (ομάδα) — W${WINTL.week}" onclick="event.stopPropagation();_wiPrintImpGroup(${row.id})">⎙<sup>I</sup></button>`
        : `<button class="wk3-prt r" title="Εκτύπωση εντολής (import) — δεξί κλικ: κοινή χρήση" data-shq="${printSheetQuery(imp.id,'import',!!row.partnerId)}" data-shtitle="Εντολή εισαγωγής — W${WINTL.week}" onclick="event.stopPropagation();_wiPrintImp('${imp.id}',${row.partnerId?'true':'false'})">⎙<sup>I</sup></button>`}
    </div>`}
    <div class="wk3-leg imp" style="cursor:pointer" title="Κλικ: άνοιγμα φόρμας παραγγελίας — σύρε για ταίριασμα" onclick="event.stopPropagation();_wk3Edit('${imp.id}')">${isPre?loadCard:`${loadCard}<span class="wi2-arrow">→</span>${delCard}`}</div>
    <div class="wk3-feed r" title="${impVS2?'Εθνική διανομή από Βέροια — τελικός προορισμός. Ο μεταφορέας συμπληρώνεται στο Weekly National.':'Χωρίς εθνικό σκέλος'}">${feedR}${(typeof impVS2!=="undefined"?impVS2:(imp&&impVS))?_wi2Carrier(imp.id):''}</div>
  </div>`;
}

// Γραμμή σκέλους ρότας: «⤷ φόρτωση → παράδοση», κλικ = φόρμα, «⨯ αποσύνδεση».
// Assignment δεν έχει — κληρονομεί του γονέα.
function _wiLegRowHTML(legRow){
  const o=WINTL.data.exports.find(x=>x.id===(legRow.orderIds?.[0]||legRow.orderId))||WINTL.data.imports.find(x=>x.id===(legRow.orderIds?.[0]||legRow.orderId));
  if(!o) return '';
  const f=o.fields||{};
  const ld=_wiFmt(f['Loading DateTime']), dd=_wiFmt(f['Delivery DateTime']);
  const dir=(f['Direction']==='Import')?'import':'export';
  const lo=_wi2Loc(f['Loading Summary']||f['Client Name']||'—','Φόρτωση',f._stopsL);
  const de=_wi2Loc(f['Delivery Summary']||'—','Παράδοση',f._stopsD);
  const cards=isPreorder(f)?_wiPreLeg(o):`${_wi2Card({date:`<span class="wi2-date">${ld!=='—'?_wk3D(ld):'—'}</span>`,name:lo.name,sub:lo.sub})}<span class="wi2-arrow">→</span>${_wi2Card({date:dd!=='—'?`<span class="wi2-date">${_wk3D(dd)}</span>`:'',name:de.name,sub:de.sub,right:`<span class="wi2-legnote">σκέλος ρότας · ίδιο φορτηγό</span>${f['Reference']?`<span class="wi2-ref">${escapeHtml(String(f['Reference']))}</span>`:''}${_wi2Pal(f)}<button class="wk3-prt" title="Εκτύπωση σκέλους — δεξί κλικ: κοινή χρήση" data-shq="${printSheetQuery(o.id,dir,!!(f['Partner']||[]).length)}" data-shtitle="Εντολή — W${WINTL.week}" onclick="event.stopPropagation();printOrderSheet('${o.id}','${dir}',${(f['Partner']||[]).length?'true':'false'})">⎙</button>`})}`;
  // Σωστή στήλη ανά κατεύθυνση (owner 12/8): σκέλος εξαγωγής στη στήλη
  // διαδρομής (3/4), σκέλος εισαγωγής στη στήλη εισαγωγών (5/6).
  const legCell=`<div class="wk3-leg" style="grid-column:${dir==='import'?'5/6':'3/4'};cursor:pointer" onclick="event.stopPropagation();_wk3Edit('${o.id}')">${cards}</div>`;
  const unlink=`<div class="wk3-assign"><button class="wi2-unlink" title="Ακύρωση προώθησης — αποσύνδεση σκέλους από τη ρότα" onclick="_wiRotUnlink(event,'${o.id}')">⨯ αποσύνδεση</button></div>`;
  return `<div class="wk3-row wk3-legrow" data-row-id="${legRow.id}" title="Σκέλος ρότας (άλλος πελάτης) — κλικ: φόρμα · δεξί κλικ: μενού"
      oncontextmenu="_wiLegCtx(event,'${o.id}')">
    <div class="wk3-num" style="color: var(--accent-text);font-weight:800">⤷</div>
    <div class="wk3-feed l"></div>
    ${dir==='import'?`<div class="wk3-leg" style="grid-column:3/4"></div>${unlink}${legCell}`:`${legCell}${unlink}<div class="wk3-leg imp"></div>`}
    <div class="wk3-feed r"></div>
  </div>`;
}
// Σκέλος σπασίματος (owner 6/9, FEATURES.ORDER_SPLIT): unlike a Ρότα leg
// (inherits the parent's vehicle, no assignment of its own), a split leg is a
// full order with its OWN assign pill / print / import-matching — exactly what
// _wiRowHTML/_wiImpRowHTML already render for any row. Reusing them (rather
// than a second hand-written card-builder) is deliberate: two renderers for
// "an order's cards" would drift apart the first time one of them changes
// (αρχή 3 — «δύο πηγές αλήθειας σημαίνει καμία»). Only the leading number
// cell is swapped for a «⤷N» leg marker so the row reads as nested under its
// parent instead of claiming its own place in the day's count.
function _wiSplitLegRowHTML(legRow){
  const inner = legRow.type==='import'
    ? _wiImpRowHTML(legRow, '')
    : _wiRowHTML(legRow, -1);
  if(!inner) return '';
  const label=legRow.splitLegNo?`⤷${legRow.splitLegNo}`:'⤷';
  // Hand-over marker (item 4, owner 7/9): by construction (_wiDoSplit) leg 1's
  // delivery point and leg 2's loading point are the SAME location — every
  // split has exactly one hand-over, so both legs always carry it (no lookup
  // needed to decide whether to show it). Lives next to the leg number rather
  // than glued to one specific location card: the inner HTML from
  // _wiRowHTML/_wiImpRowHTML is reused as-is (see comment above) and does not
  // expose a safe anchor for "the from/to card that is the hand-over" without
  // a second, drift-prone renderer.
  const handover=`<span class="wi2-handover" title="⇄ παράδοση-παραλαβή — σημείο εναλλαγής μεταξύ των δύο σκελών">⇄</span>`;
  return inner
    .replace('class="wk3-row', 'class="wk3-row wk3-splitleg')
    .replace(/<div class="wk3-num[^>]*>[\s\S]*?<\/div>/, `<div class="wk3-num" title="Σκέλος ${legRow.splitLegNo||'?'}/2 του σπασίματος">${label}${handover}</div>`);
}
// Item 4 (owner 7/9, fix pass): the whole split renders as ONE framed block —
// a header strip standing in for the parent (which no longer executes and so
// no longer gets its own row) plus the two leg rows nested directly under it.
// Positioned on the customer's delivery day like every export (see
// _expBucketDate in _wiAllRowsHTML, owner rule 7/9).
function _wiSplitFrameHTML(row){
  const pid=row.orderIds?.[0]||row.orderId;
  const o=(row.type==='import'?WINTL.data.imports:WINTL.data.exports).find(x=>x.id===pid);
  if(!o) return '';
  const f=o.fields||{};
  const legs=(WINTL._splitLegs?.[pid]||[]).slice().sort((a,b)=>(a.splitLegNo||0)-(b.splitLegNo||0));
  // Item 3 (owner 7/9, fix pass): _wiClientName (not 'Client Name'/'Client
  // Summary' — neither is a real ORDERS field, see its own comment above) is
  // the only source that actually resolves a name here. Raw (not _wiClean,
  // which escapes) to match fromName/toName's own convention below — escaped
  // exactly once, at the header's render line.
  const client=_wiRaw(_wiClientName(f)||'—');
  const fromName=_wiRaw(f['Loading Summary']||_wiFlatLocName(f['Loading Location 1'])||client||'—').split(',')[0];
  const toName=_wiRaw(f['Delivery Summary']||_wiFlatLocName(f['Unloading Location 1'])||'—').split(',')[0];
  const pals=_wiParentPalletsTotal(f);
  const ref=f['Reference']?' · '+escapeHtml(String(f['Reference'])):'';
  // Owner 7/9 finding: the parent's own info never gets fixed after a split
  // because nothing opens ITS form any more (legs open their own). Header
  // click reuses _wk3Edit — the same openIntlEditWith the orders list's own
  // «Επεξεργασία» calls — on the parent id, so mistakes made before the split
  // (wrong goods/pallets/client) stay fixable without a rejoin round-trip.
  const header=`<div class="wi2-splitframe-hd" data-row-id="${row.id}" onclick="event.stopPropagation();_wk3Edit('${pid}')" oncontextmenu="_wiSplitHeaderCtx(event,${row.id})" title="Σπασμένο σε 2 σκέλη — κλικ: αρχική παραγγελία · δεξί κλικ: ένωση/εκτύπωση όλων">
    <span class="wi2-splitframe-tag">ΣΠΑΣΜΕΝΟ</span>
    <span class="wi2-splitframe-txt">2 σκέλη · ${escapeHtml(client)} · ${escapeHtml(fromName)} → ${escapeHtml(toName)} · ${pals||0} p${ref}</span>
  </div>`;
  return `<div class="wi2-splitframe">${header}${legs.map(lr=>_wiSplitLegRowHTML(lr)).join('')}</div>`;
}
// Header-strip menu: only what still concerns the PARENT. Ανάθεση/Ομαδοποίηση/
// Σπάσιμο-ξανά do not belong here — the parent itself never executes after a
// split (design doc: "ο γονέας κρατά πελάτη/τιμή/ταίριασμα... η εκτέλεση ζει
// στα σκέλη"), so those actions have nothing to act on.
function _wiSplitHeaderCtx(e,rowId){
  e.preventDefault();e.stopPropagation();
  if(_wiBlockReadOnly()) return;
  const row=WINTL.rows.find(r=>r.id===rowId);if(!row) return;
  const html=_wiSplitHeaderCtxItems(row);
  const ctx=document.getElementById('wi-ctx');
  ctx.innerHTML=html;
  ctx._returnFocus=e.currentTarget;
  Object.assign(ctx.style,{display:'block',
    left:`${Math.min(e.clientX,window.innerWidth-220)}px`,
    top:`${Math.min(e.clientY,window.innerHeight-260)}px`});
  requestAnimationFrame(()=>{ const f=ctx.querySelector('.wi-ctx-i:not([disabled])'); if(f) f.focus(); });
  setTimeout(()=>document.addEventListener('click',_wiCtxClose,{once:true}),10);
}
// Item half of _wiSplitHeaderCtx (§a.5): the same HTML for the v4 menu.
function _wiSplitHeaderCtxItems(row){
  const pid=row.orderIds?.[0]||row.orderId;
  const legs=WINTL._splitLegs?.[pid]||[];
  const _ordOf5=lr=>WINTL.data.exports.find(x=>x.id===(lr.orderIds?.[0]||lr.orderId))||WINTL.data.imports.find(x=>x.id===(lr.orderIds?.[0]||lr.orderId));
  const blocking=legs.find(lr=>['In Transit','Delivered'].includes(_ordOf5(lr)?.fields?.['Status']));
  // Item 5 (owner 7/9, fix pass): rejoin now DELETEs both legs (see
  // _wiRejoinLegs) — the Worker only grants DELETE on orders to owner
  // (dispatcher/management get GET+POST+PATCH, no DELETE, worker/src/index.js
  // PERMISSIONS). Disabled here rather than left to fail on click, same as
  // the in-transit block above.
  // Owner 7/9: dispatchers rejoin too — the Worker allows DELETE on a LEG only
  // (SCOPED_DELETE in worker/src/index.js), never on a customer order.
  const notOwner=typeof ROLE!=='undefined'&&!['owner','dispatcher'].includes(ROLE);
  let html='';
  html+=blocking
    ?_wiCtxBtnDisabled(`Ένωση ξανά — μπλοκαρισμένη (σκέλος ${blocking.splitLegNo||'?'} ${_ordOf5(blocking)?.fields?.['Status']})`,'Δεν γίνεται ένωση — σκέλος ήδη σε εκτέλεση/παραδόθηκε')
    :notOwner
    ?_wiCtxBtnDisabled('Ένωση ξανά','Μόνο owner/dispatcher — η ένωση αφαιρεί τα σκέλη')
    :_wiCtxBtn('Ένωση ξανά',`_wiRejoinLegs(${row.id})`);
  html+=_wiCtxBtn('Εκτύπωση όλων',`_wiPrintSplitAll(${row.id})`);
  // Owner 7/9: "if we want to move the split point, what do we do?" — the
  // hand-over is the SAME location on leg 1's delivery and leg 2's loading
  // (migration 020's own invariant), so moving it is a header-level action,
  // not something either leg's own menu can offer without touching the other.
  html+=_wiCtxBtn('Αλλαγή σημείου παράδοσης-παραλαβής…',`_wiPanelHandover(${row.id})`);
  // «Τα ταιριάσματα του γονέα» (owner brief): the split does not touch a
  // matched import — same _wiRemoveImport the un-split row's menu offers.
  if(row.importId) html+=_wiCtxBtn('Αφαίρεση ταιριάσματος',`_wiUnmatchRow(${row.id})`);
  return html;
}
function _wiPrintSplitAll(rowId){
  const row=WINTL.rows.find(r=>r.id===rowId); if(!row) return;
  const pid=row.orderIds?.[0]||row.orderId;
  const legs=(WINTL._splitLegs?.[pid]||[]).slice().sort((a,b)=>(a.splitLegNo||0)-(b.splitLegNo||0));
  if(!legs.length){ toast('Δεν βρέθηκαν σκέλη','warn'); return; }
  legs.forEach(lr=>{
    const o=WINTL.data.exports.find(x=>x.id===(lr.orderIds?.[0]||lr.orderId))||WINTL.data.imports.find(x=>x.id===(lr.orderIds?.[0]||lr.orderId));
    if(!o) return;
    const dir=(o.fields['Direction']==='Import')?'import':'export';
    printOrderSheet(o.id,dir,!!(o.fields['Partner']||[]).length);
  });
}
// YYYY-MM-DDTHH:mm in the browser's own timezone, for prefilling a
// datetime-local input — no existing helper does this (toLocalDate in
// core/utils.js truncates to a bare date, which would silently drop the
// hand-over's time-of-day every time this panel opens).
function _wiToDtLocal(iso){
  if(!iso) return '';
  const d=new Date(iso); if(isNaN(d.getTime())) return '';
  const p=n=>String(n).padStart(2,'0');
  return `${d.getFullYear()}-${p(d.getMonth()+1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
function _wiHandoverLegs(pid){
  const legs=(WINTL._splitLegs?.[pid]||[]).slice().sort((a,b)=>(a.splitLegNo||0)-(b.splitLegNo||0));
  const leg1=legs.find(l=>l.splitLegNo===1), leg2=legs.find(l=>l.splitLegNo===2);
  const _of=lr=>lr&&(WINTL.data.exports.find(x=>x.id===(lr.orderIds?.[0]||lr.orderId))||WINTL.data.imports.find(x=>x.id===(lr.orderIds?.[0]||lr.orderId)));
  return {leg1o:_of(leg1),leg2o:_of(leg2)};
}
// Owner 7/9 finding #2: "if we want to move the split point, what do we do?"
// The hand-over is ONE location/time, shared by leg 1's delivery and leg 2's
// loading by construction (_wiDoSplit; migration 020's own invariant) — a
// header-level action, because either leg's own menu could only ever touch
// its own half and leave the two disagreeing.
async function _wiPanelHandover(rowId){
  const row=WINTL.rows.find(r=>r.id===rowId); if(!row) return;
  const pid=row.orderIds?.[0]||row.orderId;
  const {leg1o,leg2o}=_wiHandoverLegs(pid);
  if(!leg1o||!leg2o){ toast('Δεν βρέθηκαν και τα δύο σκέλη','warn'); return; }
  await fhLoadLocations();
  const curLocId=getLinkedId(leg1o.fields['Unloading Location 1'])||'';
  const curDt=_wiToDtLocal(leg1o.fields['Delivery DateTime']);
  const body=`
    <div class="wi-pf" style="width:100%">
      <span class="wi-plbl">Νέο σημείο παράδοσης-παραλαβής *</span>
      ${fhLocSelect('wiHoLoc',curLocId)}
    </div>
    <div class="wi-pf" style="width:100%;margin-top:10px">
      <span class="wi-plbl">Νέα ημερομηνία/ώρα εκεί *</span>
      <input type="datetime-local" class="form-input" id="wiHoDt" value="${curDt}">
    </div>`;
  const footer=`<button class="btn btn-ghost" onclick="_wiPanelClose()">Άκυρο</button>
    <button class="btn btn-primary" id="wiHoGo" onclick="_wiDoHandoverChange(${rowId})">Αλλαγή</button>`;
  _wiPanelOpen(_wiAnchorFor(rowId),'Αλλαγή σημείου παράδοσης-παραλαβής',_wiPanelCtxLine(row),body,footer);
}
// Four writes (2 ORDERS + 2 ORDER STOPS), each checked against a fresh read
// before the next starts — same discipline as _wiDoSplit above, and for the
// same reason: migration 020's triggers keep the two legs in sync going
// forward, but CLAUDE.md says not to trust that alone ("may not be run yet"),
// so this screen writes BOTH sides itself rather than PATCHing leg 1 and
// hoping a trigger fixes leg 2.
async function _wiDoHandoverChange(rowId){
  const row=WINTL.rows.find(r=>r.id===rowId); if(!row) return;
  const pid=row.orderIds?.[0]||row.orderId;
  const newLocId=document.getElementById('lv_wiHoLoc')?.value;
  const dtLocal=document.getElementById('wiHoDt')?.value;
  if(!newLocId||!dtLocal){ toast('Σημείο και ημερομηνία είναι υποχρεωτικά','warn'); return; }
  const newIso=new Date(dtLocal).toISOString();
  const {leg1o,leg2o}=_wiHandoverLegs(pid);
  if(!leg1o||!leg2o){ toast('Δεν βρέθηκαν και τα δύο σκέλη','warn'); return; }
  // Time compared by value, not string equality (the facade may round-trip a
  // different ISO rendering of the same instant) — but the LOCATION id is
  // compared exactly, because a silently-dropped link field (facade trap #1)
  // would otherwise still read back some other truthy id and look fine.
  const sameInstant=(a,b)=>{ try{ return new Date(a).getTime()===new Date(b).getTime(); }catch(_){ return false; } };
  const t1=_wiOrdTxt(leg1o), t2=_wiOrdTxt(leg2o);

  _wiPanelSetBusy(true);
  let leg1res=null;
  try{
    leg1res=await atPatch(TABLES.ORDERS,leg1o.id,{'Unloading Location 1':[newLocId],'Delivery DateTime':newIso});
    if(getLinkedId(leg1res.fields?.['Unloading Location 1'])!==newLocId||!sameInstant(leg1res.fields?.['Delivery DateTime'],newIso))
      throw new Error('Η ανάγνωση πίσω δεν επιβεβαίωσε τη νέα τοποθεσία/ώρα');
  }catch(e){
    _wiPanelSetBusy(false);
    reportError('Η αλλαγή σημείου ΔΕΝ έγινε — το σκέλος 1 ('+t1+') δεν γράφτηκε, τίποτα άλλο δεν αγγίχτηκε',e);
    return;
  }
  let leg2res=null;
  try{
    leg2res=await atPatch(TABLES.ORDERS,leg2o.id,{'Loading Location 1':[newLocId],'Loading DateTime':newIso});
    if(getLinkedId(leg2res.fields?.['Loading Location 1'])!==newLocId||!sameInstant(leg2res.fields?.['Loading DateTime'],newIso))
      throw new Error('Η ανάγνωση πίσω δεν επιβεβαίωσε τη νέα τοποθεσία/ώρα');
  }catch(e){
    _wiPanelSetBusy(false);
    reportError('Το σκέλος 1 ('+t1+') γράφτηκε με τη νέα τοποθεσία/ώρα αλλά το σκέλος 2 ('+t2+') ΔΕΝ γράφτηκε — τα δύο σκέλη ΔΕΝ συμφωνούν πια, διόρθωσε χειροκίνητα',e);
    return;
  }

  // ORDER STOPS: stopsSave replaces the WHOLE stop set for an order, so every
  // untouched stop (leg 1's Loading side — which may be 2+ points since item
  // 1 of this pass — / leg 2's Unloading side) must be re-sent as-is or
  // stops-helpers.js reads it as "no longer in the form" and deletes it
  // (stopsSave toDelete logic). Re-sending only stop #1 of each type, as this
  // used to do, silently dropped leg 1's 2nd+ loading / leg 2's 2nd+ delivery
  // — read ALL current stops first so nothing but the hand-over is touched.
  try{
    const s1=await stopsLoad(leg1o.id,F.STOP_PARENT_ORDER);
    const loads1=s1.filter(s=>s.fields[F.STOP_TYPE]==='Loading')
      .sort((a,b)=>(a.fields[F.STOP_NUMBER]||0)-(b.fields[F.STOP_NUMBER]||0));
    const unload1=s1.find(s=>s.fields[F.STOP_TYPE]==='Unloading'&&s.fields[F.STOP_NUMBER]===1);
    const keepLoads1=loads1.length
      ?loads1.map(s=>({stopNumber:s.fields[F.STOP_NUMBER],stopType:'Loading',locationId:getLinkedId(s.fields[F.STOP_LOCATION]),dateTime:s.fields[F.STOP_DATETIME],pallets:s.fields[F.STOP_PALLETS]}))
      :[{stopNumber:1,stopType:'Loading',locationId:getLinkedId(leg1o.fields['Loading Location 1']),dateTime:leg1o.fields['Loading DateTime']}];
    await stopsSave(leg1o.id,[
      ...keepLoads1,
      {stopNumber:1,stopType:'Unloading',locationId:newLocId,dateTime:newIso,pallets:unload1?.fields?.[F.STOP_PALLETS]},
    ],F.STOP_PARENT_ORDER);
    const back1=await stopsLoad(leg1o.id,F.STOP_PARENT_ORDER);
    const back1Loads=back1.filter(s=>s.fields[F.STOP_TYPE]==='Loading');
    if(back1Loads.length!==keepLoads1.length||!back1.some(s=>s.fields[F.STOP_TYPE]==='Unloading'&&getLinkedId(s.fields[F.STOP_LOCATION])===newLocId))
      throw new Error('Οι στάσεις του σκέλους 1 (φόρτωση×'+keepLoads1.length+' + η νέα παράδοση) δεν επιβεβαιώθηκαν στην ανάγνωση');
  }catch(e){
    _wiPanelSetBusy(false);
    reportError('Τα δύο σκέλη έχουν πια τη νέα τοποθεσία/ώρα στο ORDERS αλλά οι ΣΤΑΣΕΙΣ του σκέλους 1 ('+t1+') ΔΕΝ επιβεβαιώθηκαν — έλεγξε χειροκίνητα',e);
    return;
  }
  try{
    const s2=await stopsLoad(leg2o.id,F.STOP_PARENT_ORDER);
    const unloads2=s2.filter(s=>s.fields[F.STOP_TYPE]==='Unloading')
      .sort((a,b)=>(a.fields[F.STOP_NUMBER]||0)-(b.fields[F.STOP_NUMBER]||0));
    const load2=s2.find(s=>s.fields[F.STOP_TYPE]==='Loading'&&s.fields[F.STOP_NUMBER]===1);
    const keepUnloads2=unloads2.length
      ?unloads2.map(s=>({stopNumber:s.fields[F.STOP_NUMBER],stopType:'Unloading',locationId:getLinkedId(s.fields[F.STOP_LOCATION]),dateTime:s.fields[F.STOP_DATETIME],pallets:s.fields[F.STOP_PALLETS]}))
      :[{stopNumber:1,stopType:'Unloading',locationId:getLinkedId(leg2o.fields['Unloading Location 1']),dateTime:leg2o.fields['Delivery DateTime']}];
    await stopsSave(leg2o.id,[
      {stopNumber:1,stopType:'Loading',locationId:newLocId,dateTime:newIso,pallets:load2?.fields?.[F.STOP_PALLETS]},
      ...keepUnloads2,
    ],F.STOP_PARENT_ORDER);
    const back2=await stopsLoad(leg2o.id,F.STOP_PARENT_ORDER);
    const back2Unloads=back2.filter(s=>s.fields[F.STOP_TYPE]==='Unloading');
    if(back2Unloads.length!==keepUnloads2.length||!back2.some(s=>s.fields[F.STOP_TYPE]==='Loading'&&getLinkedId(s.fields[F.STOP_LOCATION])===newLocId))
      throw new Error('Οι στάσεις του σκέλους 2 (η νέα φόρτωση + παράδοση×'+keepUnloads2.length+') δεν επιβεβαιώθηκαν στην ανάγνωση');
  }catch(e){
    _wiPanelSetBusy(false);
    reportError('Το σκέλος 1 ('+t1+') ολοκληρώθηκε πλήρως αλλά οι ΣΤΑΣΕΙΣ του σκέλους 2 ('+t2+') ΔΕΝ επιβεβαιώθηκαν — έλεγξε χειροκίνητα',e);
    return;
  }

  _wiPanelSetBusy(false);
  _wiPanelClose();
  const hoName=_fhLocationsMap[newLocId]||'';
  toast(escapeHtml('Σημείο παράδοσης-παραλαβής άλλαξε ✓ — '+_wiOrdTxt(_wiRecOf(pid))+(hoName?' · νέο σημείο: '+hoName:'')));
  await renderWeeklyIntl();
}

/* ── ROW HTML ──────────────────────────────────────────────────────── */
// orderId (scan round 3, optional): lets a paperclip badge join the flags
// when core/order-docs.js is loaded and that order has a stored document.
// Rendered through OrderDocs.badge (own markup/class/stopPropagation) so
// Weekly's drag&drop and right-click handlers on the card stay untouched.
// docIds (C6, 14/10): the orders the paperclip covers; a groupage passes all its
// members, a single order covers itself and, as a split leg, its parent.
function _wiBadges(f,orderId,docIds){
  const b=[];
  if(f['High Risk Flag'])   b.push('<span class="wi-badge wi-b-risk" title="Υψηλό ρίσκο">!</span>');
  if(f['Pallet Exchange'])  b.push('<span class="wi-badge wi-b-pe">PE</span>');
  if(f['National Groupage'])b.push('<span class="wi-badge wi-b-grpg">GRP</span>');
  const veroia=f['Veroia Switch'];
  if(veroia)                b.push('<span class="wi-badge wi-b-veroia">Veroia</span>');
  if((orderId||docIds) && typeof OrderDocs!=='undefined') b.push(OrderDocs.badgeAny(docIds||OrderDocs.docIdsOf(orderId,f),{size:11}));
  // Stock plan §6.7: «ΑΠ» on a piece, «→ ΑΠΟΘΗΚΗ» on a lot — read from the
  // order itself, so a piece is named wherever its card is drawn.
  b.push(_wiApBadge(f,orderId), _wiLotBadge(f));

  return b.join('');
}

/* ── QUIET VIEW + DRIVERS PANEL (owner, 8/8 βράδυ) ─────────────────── */
// «Ήσυχη προβολή» default: the per-row chips of Waves 1-2 read as clutter next
// to the team's sparse Excel — they now hide behind a «Λεπτομέρειες» toggle.
// Silent nets stay always-on: sync ⚠ on failure, phase badge, ΣΗΜΕΡΑ, popover
// history, group print. Shared key with weekly_natl (twin behaviour).
function _wiQuietOn(){ return localStorage.getItem('tms_weekly_details')!=='1'; }
function _wiToggleDetails(){ localStorage.setItem('tms_weekly_details', _wiQuietOn()?'1':'0'); renderWeeklyIntl(); }
// Excel sidebar «οδηγός → μέρα επιστροφής» (cols 33-36 of WEEKLY PLAN),
// computed from this week's assignments — no new data entry.
/* ── BUILD v3 Φάση Β — διαθεσιμότητα κατά τον κανόνα ημερών του owner:
   «επιστροφή ημέρα Χ → αναχώρηση Χ+2» (⚡Χ+1 = κατ' εξαίρεση μειωμένη,
   ΠΟΤΕ default). Όλα από τα ήδη φορτωμένα rows — μηδέν νέα fetches. ── */
function _wk3Busy(){
  const byDriver={}, byTruck={};
  WINTL.rows.forEach(r=>{
    const exp=WINTL.data.exports.find(x=>x.id===r.orderIds?.[0]);
    const imp=r.importId?WINTL.data.imports.find(x=>x.id===r.importId):(r.type==='import'?WINTL.data.imports.find(x=>x.id===r.orderId):null);
    const legF=(imp&&imp.fields)||(exp&&exp.fields); if(!legF) return;
    const end=toLocalDate(legF['Delivery DateTime']||legF['Loading DateTime']||''); if(!end) return;
    const place=_wiClean(legF['Delivery Summary']||'').split(',')[0].slice(0,16);
    const upd=(map,id)=>{ if(!id) return; const c=map[id]; if(!c||end>c.end) map[id]={end,place}; };
    upd(byDriver,r.driverId); upd(byTruck,r.truckId);
  });
  return {byDriver,byTruck};
}
// Owner (9/8): στο grid μόνο ΤΙΤΛΟΣ τοποθεσίας + κωδικός χώρας (DE/AT/HU/GR),
// όχι πόλη. Σύμβαση Summary: «Τίτλος[, νομική μορφή], CC, Πόλη…» → κόβουμε
// στο πρώτο διγράμματο-κεφαλαίο token (ή γνωστό όνομα χώρας).
const _WK3CC={'GREECE':'GR','ΕΛΛΑΔΑ':'GR','GERMANY':'DE','DEUTSCHLAND':'DE','AUSTRIA':'AT','OSTERREICH':'AT','HUNGARY':'HU','FRANCE':'FR','ITALY':'IT','ITALIA':'IT','NETHERLANDS':'NL','HOLLAND':'NL','CZECH REPUBLIC':'CZ','CZECHIA':'CZ','POLAND':'PL','SLOVAKIA':'SK','SLOVENIA':'SI','SPAIN':'ES','BELGIUM':'BE','ROMANIA':'RO','BULGARIA':'BG','CROATIA':'HR','SERBIA':'RS','SWITZERLAND':'CH','DENMARK':'DK','SWEDEN':'SE','UNITED KINGDOM':'GB'};
// Πολλαπλά σημεία (owner 9/8): το Summary μπορεί να έχει 2+ τοποθεσίες
// «Τίτλος, CC, Πόλη, Τίτλος2, CC2, Πόλη2…» — σπάμε σε τμήματα: κάθε τμήμα
// κλείνει στο CC και το αμέσως επόμενο token (πόλη) πετιέται.
function _wk3Locs(str){
  // ΩΜΟ trim (όχι _wiClean/escape): οι καταναλωτές κάνουν escapeHtml στο render —
  // το διπλό escape εμφάνιζε «&quot;» σε τίτλους με εισαγωγικά (W34 #12).
  const s=_wiRaw(str||''); if(!s||s==='—') return [];
  const parts=s.split(',').map(t=>t.trim()).filter(Boolean);
  const segs=[]; let cur=[];
  for(const p of parts){
    const up=p.toUpperCase();
    const cc=/^[A-Z]{2}$/.test(p)?p:(_WK3CC[up]||null);
    if(cc&&cur.length){ segs.push(cur[0]+', '+cc); cur=[]; }
    else if(!cc) cur.push(p);
  }
  // Ουρά χωρίς χώρα: σε single-location είναι ο τίτλος· αν υπάρχουν ήδη
  // τμήματα είναι σκόρπια πόλη — πετιέται.
  if(cur.length&&!segs.length) segs.push(cur[0]);
  return segs;
}
function _wk3Loc(str){ const L=_wk3Locs(str); return L.length?L[0]:_wiRaw(str||''); }
// Route κείμενο: 1ο σημείο + διακριτικό ×N με αριθμημένη λίστα στο tooltip
// Πολλαπλά σημεία (owner 10/8): «όλες οι πληροφορίες να αναγράφονται» — το
// 1ο σημείο μένει στη γραμμή, τα υπόλοιπα ΔΙΠΛΩΝΟΥΝ από κάτω με τη δική
// τους ημερομηνία (τονισμένη όταν διαφέρει από του 1ου).
function _wk3Arr(str,arr){
  let L;
  if(Array.isArray(arr)&&arr.length)
    L=arr.map(x=>typeof x==='string'?{n:_wk3Loc(x),dt:''}:{n:_wk3Loc(x.n),dt:x.dt||''});
  else L=_wk3Locs(str).map(n=>({n,dt:''}));
  // Σωστή χρονολογική σειρά σημείων (owner 10/8) — stable sort κατά ημερομηνία
  return L.map((x,i)=>({...x,_i:i}))
    .sort((a,b)=>(String(a.dt||'').localeCompare(String(b.dt||'')))||(a._i-b._i));
}
// Stops on another day than the 1st keep their own (highlighted) date in the
// tooltip and the unfolded list.
function _wk3SideCalc(str,arr){
  const L=_wk3Arr(str,arr);
  const d0=L.length&&L[0].dt?toLocalDate(L[0].dt):'';
  const diff=L.filter(x=>{ const dd=x.dt?toLocalDate(x.dt):''; return dd&&d0&&dd!==d0; });
  return {L,diff};
}
// ΠΟΛΛΑΠΛΑ ΣΗΜΕΙΑ (owner 27/9, επιλογή α + «αν χωράνε, γιατί +2;»). Πριν,
// 2-3 σημεία ίδιας μέρας γράφονταν ΟΛΑ στη σειρά του ονόματος ΚΑΙ μετρούσαν
// στην _wi2Balance, που μοιράζει ΕΝΑ πλάτος σε όλη τη στήλη από την πιο
// απαιτητική κάρτα: μία παραγγελία 3 σημείων έσπρωχνε το --sL 0.49→0.65,
// μετακινούσε το βέλος 66px σε ΚΑΘΕ γραμμή, μεγάλωνε τη γραμμή 42→58px και
// έκοβε το 3ο όνομα. Τώρα:
//  · το --sL μετριέται ΜΟΝΟ με το 1ο σημείο + «+N» (.wi2-measure κρύβει τα
//    υπόλοιπα) — πολλά σημεία δεν φαρδαίνουν ποτέ τη στήλη της εβδομάδας·
//  · μετά τη διάταξη, η _wi2FitStops δείχνει όσα ΟΛΟΚΛΗΡΑ σημεία χωρούν στο
//    πλάτος που μένει και μαζεύει τα υπόλοιπα στο «+N» — ποτέ μισό όνομα·
//  · hover = αριθμημένη λίστα με ημερομηνίες· κλικ στο «+N» = ξεδιπλώνει τη
//    λίστα (.wk3-xfold της _wk3MoreStops) μέσα στην ίδια κάρτα.
function _wk3StopsTip(L,diff){
  return escapeHtml(L.map((x,i)=>`${i+1}. ${x.n}${diff.includes(x)&&x.dt?' — '+_wk3D(_wiFmt(x.dt)):''}`).join('\n'));
}
function _wk3LocHTML(str,label,arr,title){
  const kind=label==='Φόρτωση'?'load':'del';
  const {L,diff}=_wk3SideCalc(str,arr);
  if(!L.length) return (_wiClean(str||'—'));
  if(L.length===1) return escapeHtml(L[0].n);
  const tip=_wk3StopsTip(L,diff);
  const dayNote=diff.length?' — '+diff.length+' σε άλλη ημέρα':'';
  const circ=i=>`<span class="wk3-stopn${kind==='load'?' ln':''}">${i+1}</span>`;
  const rest=L.slice(1).map((x,k)=>{
    const d=diff.includes(x);
    // Other-day stop (owner 27/9): its date is shown INLINE as an orange chip —
    // no hover needed, no extra row. data-wd feeds «+N · Τετ» when it folds.
    const dd=d&&x.dt?_wk3D(_wiFmt(x.dt)):'';
    return `<span class="wi2-sx${d?' diff':''}"${dd?` data-wd="${escapeHtml(dd.split(' ')[0])}"`:''}>${circ(k+1)}${escapeHtml(x.n)}${dd?`<span class="wi2-dsep">·</span><span class="wi2-dday" title="Άλλη ημέρα από το 1ο σημείο">${escapeHtml(dd)}</span>`:''}</span>`;
  }).join('');
  return `<span class="wi2-stops" title="${L.length} σημεία${dayNote}&#10;${tip}"><span class="wi2-s1">${circ(0)}${escapeHtml(title||L[0].n)}</span>${rest}`+
    `<button type="button" class="wi2-more" data-n="${L.length-1}" title="Κλικ: όλα τα σημεία${dayNote}&#10;${tip}" onclick="event.stopPropagation();const f=this.closest('.wi2-card')&&this.closest('.wi2-card').querySelector('.wk3-xfold');if(f)f.classList.toggle('open')">+${L.length-1}</button></span>`;
}
// After layout (end of _wi2Balance: every render + debounced resize): show as
// many WHOLE extra stops as fit in the width the name line actually has, fold
// the rest into «+N». Only multi-stop cards are touched, at most one reflow
// per hidden stop — cheap on a week of ~30 rows.
function _wi2FitStops(){
  document.querySelectorAll('#wi-rows .wi2-stops').forEach(box=>{
    const line=box.parentElement; if(!line||!line.offsetParent) return;
    const xs=[...box.querySelectorAll(':scope>.wi2-sx')], chip=box.querySelector(':scope>.wi2-more');
    if(!chip) return;
    // .fit = natural widths (1st name not allowed to shrink into «…»), so the
    // test is «does it fit whole», not «does it fit once squeezed».
    // Room left on the name line after its other inline marks (✓, «! καθυστέρηση»).
    // Margins read, not assumed: .wi2-name>* adds 4px right, .wk3-okc 3px left.
    const mx=c=>{ const cs=getComputedStyle(c); return (parseFloat(cs.marginLeft)||0)+(parseFloat(cs.marginRight)||0); };
    const others=[...line.children].filter(c=>c!==box).reduce((a,c)=>a+c.getBoundingClientRect().width+mx(c),0);
    // Box alone on the line: its trailing margin is clipped empty space, no
    // room needed. Marks after it: every margin counts — the line's own
    // ellipsis measures them and would cut the ✓.
    const avail=Math.floor(others?line.clientWidth-mx(box)-others:line.clientWidth-(parseFloat(getComputedStyle(box).marginLeft)||0)), w=()=>box.getBoundingClientRect().width;
    box.style.maxWidth='';        // a cap from an earlier layout would beat .fit (inline wins)
    box.classList.add('fit');
    xs.forEach(x=>x.classList.remove('off')); chip.classList.add('off');
    let hidden=0;
    if(w()>avail){
      chip.classList.remove('off');
      for(let i=xs.length-1;i>=0&&w()>avail;i--){ xs[i].classList.add('off'); hidden++; }
    }
    box.classList.remove('fit');
    // The ✓ / «! καθυστέρηση» after the box share the name line: cap the box
    // at the room left, so the 1st name ellipsizes instead of the mark being
    // clipped off the card edge (seen 28/9 on a grouped row: «+1 .»).
    box.style.maxWidth=Math.max(0,avail)+'px';
    // Folded other-day stops still show their day on the chip (owner 27/9):
    // stops are in date order, so the first hidden one is the earliest.
    const hd=xs.find(x=>x.classList.contains('off')&&x.dataset.wd);
    chip.textContent='+'+hidden+(hd?' · '+hd.dataset.wd:'');
    chip.classList.toggle('diff',!!hd);
  });
}
// The folded full list behind «+N»: every stop, in order, with its date when
// it falls on another day than the 1st. Hidden until the chip is clicked, so
// the row keeps its two-line height (owner 27/9).
function _wk3MoreStops(str,arr,kind){
  const {L,diff}=_wk3SideCalc(str,arr);
  if(L.length<2) return '';
  const arrow=kind==='del'?'<span class="wk3-sep" style="margin:0 2px 0 0">→</span>':'';
  const circ=i=>`<span class="wk3-stopn${kind==='load'?' ln':''}">${i+1}</span>`;
  return `<div class="wk3-xfold">${L.map((st,i)=>{
    const dtxt=diff.includes(st)&&st.dt?_wk3D(_wiFmt(st.dt)):'';
    return `<div class="wk3-stopline${kind==='del'?' dl':''}">${arrow}${circ(i)}${dtxt?`<b class="wk3-sld diff" title="Διαφορετική ημέρα από το 1ο σημείο">${dtxt}</b>`:''}<span class="wk3-sln">${escapeHtml(st.n)}</span></div>`;
  }).join('')}</div>`;
}
function _wk3Edit(orderId){
  if(!orderId) return;
  // …or one of the window's other-week exports (a rota leg's «συνέχεια» / its parent, owner 8/11/2026):
  // a click on them must open them, never do nothing.
  const rec=WINTL.data.exports.find(r=>r.id===orderId)||WINTL.data.imports.find(r=>r.id===orderId)||(WINTL.data.away||[]).find(r=>r.id===orderId);
  if(rec&&typeof openIntlEditWith==='function') openIntlEditWith(orderId, rec.fields);
}
// Πρόοδος φορτίου (demo εγκεκριμένο 10/8, χωρίς τελείες): πράσινη ημ/νία ✓
// όταν το βήμα ολοκληρωθεί, πορτοκαλί «!» όταν καθυστέρησε.
// Υβριδική ημερομηνία VS (owner 10/8): πραγματική = 'VS CD Date', αλλιώς
// εκτίμηση Loading+1 (export) / Delivery−1 (import), εμφανώς «≈».
function _wk3VsCd(f,dir){
  const real=f?.['VS CD Date'];
  if(real) return {iso:String(real).slice(0,10),est:false};
  const base=dir==='imp'?f?.['Delivery DateTime']:f?.['Loading DateTime'];
  if(!base) return {iso:'',est:true};
  try{ return {iso:toLocalDate(new Date(new Date(base).getTime()+(dir==='imp'?-1:1)*86400000)),est:true}; }
  catch(e){ return {iso:'',est:true}; }
}
// Όλες οι ημερομηνίες του Weekly κλικαμπλ (owner 10/8): κλικ → calendar →
// PATCH στο order. Datetime πεδία κρατούν την ώρα τους· το VS CD Date είναι
// σκέτη ημερομηνία.
function _wk3PickDate(ev,orderId,field,curIso){
  ev.stopPropagation(); ev.preventDefault();
  if(!orderId) return;
  const inp=document.createElement('input'); inp.type='date';
  inp.value=String(curIso||'').slice(0,10);
  Object.assign(inp.style,{position:'fixed',left:Math.min(ev.clientX,window.innerWidth-180)+'px',top:(ev.clientY+8)+'px',zIndex:9999,opacity:0.01,width:'2px',height:'2px'});
  document.body.appendChild(inp);
  let doneFlag=false;
  inp.onchange=async ()=>{
    if(doneFlag) return; doneFlag=true;
    const nd=inp.value; inp.remove(); if(!nd) return;
    try{
      const w=await _wiDateWrite(orderId,field,curIso,nd);
      // Only reachable while v4 sends _expect: never a ✓ for a write that did not happen.
      if(w.conflict){ toast('Η εγγραφή άλλαξε από άλλον χρήστη — ανανέωση…','warn'); renderWeeklyIntl(); return; }
      toast('Ημερομηνία ενημερώθηκε ✓');
      renderWeeklyIntl();
    }catch(e){ reportError('Η αλλαγή ημερομηνίας απέτυχε',e); }
  };
  inp.onblur=()=>setTimeout(()=>{ if(!doneFlag) inp.remove(); },300);
  inp.focus();
  try{ inp.showPicker(); }catch(e){}
}
// The date write itself, extracted from _wk3PickDate (TECH_DESIGN §a.5) so the
// v4 date panel calls the SAME write instead of a copy (principle 3). It does
// not toast or repaint: each caller says the outcome its own way. Throws on a
// write error, like the inline code did. `hhmm` (v4 only) sets the time of a
// DateTime field; without it the old time of day is kept. A 409 conflict is
// RETURNED (v4 only — without _expect no request can conflict) and nothing
// downstream runs, because nothing was written.
async function _wiDateWrite(orderId,field,curIso,ymd,hhmm,seen){
  let val=ymd;
  if(field!=='VS CD Date') val=hhmm?new Date(ymd+'T'+hhmm+':00').toISOString():_wk3IsoOnDay(curIso,ymd);
  // `seen` (the v4 date panel only) is the value the user SAW: captured from
  // WINTL.data at open, or conflict.current on «Γράψε τη δική μου». It
  // replaces what _wiExpectOpt read. Any other caller keeps _wiExpectOpt's
  // server value: the v1 chip passes the DISPLAYED day as curIso, which for an
  // empty VS CD Date is the Loading+1 / Delivery−1 estimate — as _expect that
  // would 409 against the NULL in the table on every change (review 11/10).
  // undefined opt when v4 is off: today's request, byte for byte.
  const opt=_wiExpectOpt(orderId,[field]);
  if(opt&&seen!==undefined) opt.expect={[field]:seen||null};
  const res=await atSafePatch(TABLES.ORDERS,orderId,{[field]:val},opt);
  if(res?.conflict) return {ok:false,conflict:res};
  if(res?.error) throw new Error(res.error.message||res.error.type);
  // v4 only: offline, atPatch QUEUES the change and echoes the body back. That
  // is not a write — no downstream sync and no ✓ for a change that exists
  // only in this browser (principle 2). v1 keeps today's path unchanged.
  if(res?._offline&&_wiV2Active()) return {ok:false,offline:true};
  // Same downstream sync as Daily Ops «Αλλαγή ημέρας» (daily_ops.js
  // _opsChangeDay): a date change on a Veroia Switch order must recompute
  // its national load (and ramp/RT). Until 7/9 this path patched the order
  // and stopped — owner: Λάβδας VS import moved to 9/9 on Weekly Intl, the
  // load stayed on 6/9→7/9 on Weekly National. Fire-and-forget, like there.
  invalidateCache(TABLES.ORDERS);
  if (typeof syncOrderDownstream === 'function') {
    // v4 (review 11/10): the date panel promises «Αλλάζει και τις στάσεις και
    // τη Βέροια» — so it WAITS for the chain and gets its {ok, failed}: a
    // stage that failed (the national load, the ramp) is said instead of a ✓
    // over a load that did not move. syncOrderDownstream never rejects; a
    // throw is still caught. v1 keeps today's fire-and-forget.
    if(_wiV2Active()){
      let downstream=null;
      try{ downstream=await syncOrderDownstream(orderId, { source: 'intl', changedFields: [field], skipPA: true }); }
      catch(e){ downstream={ok:false,failed:['sync']}; if (typeof logError === 'function') logError(e, 'weekly intl: date sync'); }
      return {ok:true,rec:res,downstream};
    }
    syncOrderDownstream(orderId, { source: 'intl', changedFields: [field], skipPA: true })
      .catch(e => { if (typeof logError === 'function') logError(e, 'weekly intl: date sync'); });
  }
  return {ok:true,rec:res};
}
function _wk3StFlags(f){
  const st=f?.['Status']||'';
  return { loaded:['In Transit','Delivered','Invoiced'].includes(st),
           delivered:['Delivered','Invoiced'].includes(st),
           late:f?.['Delivery Performance']==='Delayed' };
}
// One day-change rule for every Weekly date write (the date chip above and the
// stock join's new loading day): the new DAY with the old time of day, so a
// 06:00 loading stays 06:00; no time yet → 08:00 local.
function _wk3IsoOnDay(curIso,ymd){
  const o=curIso?new Date(curIso):new Date(ymd+'T08:00:00');
  const [y,m,d]=ymd.split('-');
  o.setFullYear(+y,+m-1,+d);
  return o.toISOString();
}
function _wk3D(s){return String(s);}   // zero-padding kept on purpose: equal-width chips
function _wk3AddDays(iso,days){ const d=new Date(iso+'T12:00:00'); d.setDate(d.getDate()+days); return toLocalDate(d); }

/* ── v2 cell cards (board 319:873) ─────────────────────────────────── */
// Summary convention «Τίτλος[, νομική μορφή], CC, Πόλη…» → title / city / CC.
// The v2 card has two lines, so the city the one-line grid dropped (owner 9/8)
// gets the second line — as the frame draws it («KOLIOS GmbH» / «Aichach, DE»).
function _wi2Split(str){
  const parts=_wiRaw(str||'').split(',').map(t=>t.trim()).filter(Boolean);
  let cc='',city='',title=parts[0]||'';
  // ΔΥΟ ΠΑΡΑΓΩΓΟΙ, ΔΥΟ ΣΕΙΡΕΣ (owner 3/9 — «χάνεται η πόλη»):
  //  · το Summary της βάσης γράφει «Τίτλος, CC, Πόλη»
  //  · η ετικέτα του core/form-helpers.js:22 γράφει «Όνομα, Πόλη, Χώρα»
  // Ο παλιός κώδικας κοίταζε ΜΟΝΟ μετά τον κωδικό χώρας, οπότε στη δεύτερη
  // σειρά η πόλη πεταγόταν σιωπηλά: η φόρτωση έδειχνε σκέτο «GR» ενώ η
  // παράδοση έδειχνε «Πόλη, CC».
  // ΑΥΣΤΗΡΩΣ ΠΡΟΣΘΕΤΙΚΟ: η παλιά διαδρομή μένει byte-ίδια· κοιτάμε πριν τον
  // κωδικό ΜΟΝΟ αν η παλιά δεν βρήκε πόλη. Μετρήθηκε 3/9: χωρίς αυτό, μία
  // γραμμή παράδοσης έχανε το «Slovenia» που έδειχνε πριν.
  for(let i=1;i<parts.length;i++){
    const c=/^[A-Z]{2}$/.test(parts[i])?parts[i]:(_WK3CC[parts[i].toUpperCase()]||null);
    if(c){
      cc=c;
      if(parts[i+1]&&!/^[A-Z]{2}$/.test(parts[i+1])) city=parts[i+1];
      else if(i>1&&parts[i-1]&&!/^[A-Z]{2}$/.test(parts[i-1])) city=parts[i-1];
      break;
    }
  }
  return {title,city,cc};
}
// Item 3 (owner 7/9, fix pass): resolve a flat 'Loading/Unloading Location N'
// link to its name via the shared locations map. Used ONLY as a fallback when
// Loading/Delivery Summary is empty (no ORDER STOPS yet, e.g. a split leg
// before this pass started copying stops, or any other order that never got
// one) — never «—» when the flat column actually names a location. Label
// format ("Name, City, Country") is one of the two _wi2Split already parses.
function _wiFlatLocName(linkVal){
  const id=getLinkedId(linkVal);
  return id?(_fhLocationsMap[id]||''):'';
}
// Item 4 (owner 7/9, fix pass): _wiFlatLocName only ever resolved location 1,
// so a row with no ORDER STOPS yet but 2+ filled flat 'Loading/Unloading
// Location N' columns rendered as if it had one point. Returns the SAME
// {n,dt} array shape _wiInjectStopSummaries already builds from real ORDER
// STOPS (f._stopsL/f._stopsD) — NOT a joined string fed back through
// _wk3Locs's comma/country-code parser. That parser needs a recognisable
// country token to know where one location's fields end and the next
// begin, and two things break it here: a location's own 'Name' can already
// contain a comma (measured: "EuroWest, NL"), and _fhLocationsMap's country
// half comes from countryName() in Greek ("Τσεχία", "Πολωνία") while
// _WK3CC's dictionary is mostly English — so 2+ real locations either
// collapsed into one or got mis-split on the wrong token. An array needs no
// parsing, so neither trap applies.
function _wiFlatLocPts(f,prefix){
  const pts=[];
  for(let i=1;i<=10;i++){
    const n=_wiFlatLocName(f[`${prefix} Location ${i}`]);
    if(n) pts.push({n,dt:''});
  }
  return pts;
}
// Item 3 (owner 7/9, fix pass): the split header showed «—» for the client on
// every real parent because 'Client Name'/'Client Summary' are not real
// ORDERS fields — the Worker's link map (worker/src/index.js ~1221) only ever
// returns the raw Client id array on read, never a resolved name. Same
// lookup this file's own CSV export already resolves client labels through
// (getClientName, ~line 4356) via getRefClients() — raw (unescaped) here to
// match this file's own convention of building raw and escaping once at the
// render site (see fromName/toName in _wiSplitFrameHTML).
// The rule lives once, in core/data-helpers.js (Relay.orderName uses it too).
function _wiClientName(f){ return orderClientName(f); }
// Name line + sub line for one end of a leg. Multi-stop shows the 1st stop
// exactly like a single stop (title, then city on line 2) plus the «+N» chip
// — same width need, same two lines (owner 27/9, see _wk3LocHTML).
function _wi2Loc(str,label,arr){
  const L=_wk3Arr(str,arr);
  if(L.length>1){
    const src=(Array.isArray(arr)&&arr.length)?arr[L[0]._i]:null;
    const f=_wi2Split(src?(typeof src==='string'?src:src.n):L[0].n);
    return {name:_wk3LocHTML(str,label,arr,f.title),sub:escapeHtml([f.city,f.cc].filter(Boolean).join(', '))};
  }
  const raw=(Array.isArray(arr)&&arr.length)?(typeof arr[0]==='string'?arr[0]:arr[0].n):str;
  const s=_wi2Split(raw);
  return {name:escapeHtml(s.title||'—'),sub:escapeHtml([s.city,s.cc].filter(Boolean).join(', '))};
}
// Δύο σειρές (owner 4/9): όνομα μόνο του σε όλο το πλάτος· από κάτω
// ημερομηνία · πόλη · σήματα/παλέτες. Το «extra» (πολλαπλά σημεία, μέλη
// ομάδας) διπλώνει κάτω από τη δεύτερη σειρά, όπως και πριν.
function _wi2Card(o){
  const meta=(o.date||'')+(o.sub?`<span class="wi2-sub" title="${o.sub}">${o.sub}</span>`:'')+(o.right?`<span class="wi2-right">${o.right}</span>`:'');
  return `<div class="wi2-card${o.cls?' '+o.cls:''}"${o.title?` title="${o.title}"`:''}><div class="wi2-name">${o.name}</div>${meta?`<div class="wi2-meta">${meta}</div>`:''}${o.extra||''}</div>`;
}
// Το μοίρασμα φόρτωσης↔παράδοσης ακολουθεί το περιεχόμενο (owner 3/9).
// Ένας λόγος για ΟΛΗ τη στήλη, όχι ανά γραμμή: αλλιώς το βέλος χοροπηδά και
// χάνεται η κάθετη στοίχιση που ζητήθηκε στο ίδιο μήνυμα. Κριτήριο = η πιο
// απαιτητική κάρτα κάθε πλευράς, γιατί όλες μοιράζονται την ίδια γεωμετρία:
// αν μία δεν χωράει, η στήλη είναι στενή. Όρια 35-65% ώστε μια ακραία
// ονομασία να μη μηδενίζει την απέναντι πλευρά.
function _wi2Balance(){
  const sheet=document.querySelector('.wk3.wi2'); if(!sheet) return;
  const names=[...document.querySelectorAll('#wi-rows .wi2-name')];
  // Reset last pass first: a name that shrank for a narrow column must be
  // measured again at 12px after a resize widened it.
  names.forEach(e=>{ e.classList.remove('clamp'); e.style.fontSize=''; });
  document.querySelectorAll('#wi-rows .wi2-stops .off').forEach(e=>e.classList.remove('off'));
  document.querySelectorAll('#wi-rows .wi2-stops').forEach(b=>{ b.style.maxWidth=''; });
  // Chip back to its rendered «+N» so the --sL measurement below never depends
  // on the previous fit pass (which may have written «+1 · Δευ»).
  document.querySelectorAll('#wi-rows .wi2-more[data-n]').forEach(c=>{ c.textContent='+'+c.dataset.n; c.classList.remove('diff'); });
  const legs=[...document.querySelectorAll('#wi-rows .wk3-leg')].filter(l=>l.offsetParent&&l.children.length>=3);
  if(legs.length){
    sheet.classList.add('wi2-measure');            // nowrap: διαβάζουμε το φυσικό πλάτος
    const need=c=>{
      const n=c.querySelector(':scope>.wi2-name'); let t=n?n.scrollWidth:0;
      const m=c.querySelector(':scope>.wi2-meta');
      if(m){ let w=0; [...m.children].forEach(e=>{ w+=e.offsetWidth+8; }); t=Math.max(t,w); }
      return t+16;
    };
    let L=0,R=0;
    legs.forEach(l=>{ L=Math.max(L,need(l.children[0])); R=Math.max(R,need(l.children[2])); });
    sheet.classList.remove('wi2-measure');
    if(L+R){
      const r=Math.min(.65,Math.max(.35,L/(L+R)));
      sheet.style.setProperty('--sL',r.toFixed(3)+'fr');
      sheet.style.setProperty('--sR',(1-r).toFixed(3)+'fr');
    }
  }
  // ΚΛΙΜΑΚΩΣΗ ΑΝΑ ΟΝΟΜΑ (owner 4/9· βάση 11px από 28/9): 11 → 10.5 → 10
  // (κατώτατο 9.5px, owner 28/9), μετρημένο με scrollWidth ΜΟΝΟ για το
  // όνομα που δεν χωρά. Αν ούτε στα 10px
  // χωρά: δύο σειρές με ορατό «…» και το πλήρες κείμενο σε title — τίποτα
  // δεν κόβεται σιωπηλά (Κ6). Οι μαζεμένες εθνικές στήλες (18px) εξαιρούνται:
  // εκεί δεν χωρά τίποτα και η μέτρηση θα «μίκραινε» κάθε όνομα άσκοπα.
  let cut=0;
  const fits=e=>e.scrollWidth<=e.clientWidth+1;
  names.forEach(e=>{
    if(e.clientWidth<40||e.querySelector('.wi2-stops')) return;   // multi-stop: _wi2FitStops below
    if(!fits(e)){
      for(const px of [10.5,10]){ e.style.fontSize=px+'px'; if(fits(e)) break; }
      // National-leg (feed) cards are single-line: a 2-line clamp there grew
      // the whole row (measured 57px on 27/9) — they keep the visible «…» +
      // the full name in the title instead.
      if(!fits(e)){ if(!e.closest('.wk3-feed,.wk3-seg')) e.classList.add('clamp'); e.title=e.innerText.trim(); cut++; return; }
    }
    if(e.title) e.removeAttribute('title');
  });
  WINTL._clamped=cut;
  _wi2FitStops();
  _wi2FitSegs();
  _wiShelfFit();   // stock strip: same paint + resize moments as the fits above
}
let _wi2BalTimer=null;
window.addEventListener('resize',()=>{ clearTimeout(_wi2BalTimer); _wi2BalTimer=setTimeout(_wi2Balance,150); });
// Carrier tile for a national leg (owner 4/9): what Weekly National assigned.
// Same vocabulary as the assignment pill — navy own (plates · driver), green
// partner (name · plates), dashed «ΠΡΟΣ ΑΝΑΘΕΣΗ» when nothing is assigned yet.
// Full text lives in title; the tile truncates honestly.
function _wi2Carrier(oid){
  const n=WINTL.data.natBySrc&&WINTL.data.natBySrc[oid]; const c=n&&n.carrier;
  const un=`<div class="wi2-carrier un" title="Εθνικό σκέλος χωρίς μεταφορέα — ανατίθεται στο Weekly National">ΠΡΟΣ ΑΝΑΘΕΣΗ</div>`;
  if(!c) return un;
  if(c.kind==='par') return `<div class="wi2-carrier par" title="Εθνικός μεταφορέας — συνεργάτης: ${escapeHtml(c.text)}">${escapeHtml(c.text)}</div>`;
  return `<div class="wi2-carrier own" title="Εθνικός μεταφορέας — ιδιόκτητο: ${escapeHtml(c.text)}">${escapeHtml(c.text)}</div>`;
}
// One entry of WINTL.data.natBySrc from a NATIONAL LOADS row (before day L, or a VS without a bridge): partner
// first, then truck — the reading the v1 tile and v4 _carrierOf both had. Delivered/Invoiced = the leg is done.
// carrier is a getter: the labels resolve when the tile is drawn, so the partners self-heal (a refresh of
// PARTNERS + repaint, renderWeeklyIntl) still turns a «—» into the name — as when the tiles read the NL row.
function _wiNatFromNl(nl){
  const f=nl.fields||{}; const pid=(f['Partner']||[])[0], tid=(f['Truck']||[])[0], did=(f['Driver']||[])[0];
  return {
    get carrier(){
      const d=WINTL.data;
      if(pid||f['Is Partner Trip']) return {kind:'par', text:[(d.partners.find(x=>x.id===pid)||{}).label||'—', f['Partner Truck Plates']||''].filter(Boolean).join(' · ')};
      if(tid) return {kind:'own', text:[(d.trucks.find(x=>x.id===tid)||{}).label||'—', did?((d.drivers.find(x=>x.id===did)||{}).label||''):''].filter(Boolean).join(' · ')};
      return null;
    },
    done:['Delivered','Invoiced'].includes(f['Status']), src:'nl'};
}
// One entry from /plan/vs-state (a VS with a v5 bridge). The base names each carrier (072 plan_vs_state: kind
// owned / partner / none, text plates · driver or the partner). 'none' = a trip without a vehicle = not
// assigned. Several cycles → one tile, texts joined. Done = all_executed, never a Status (F5 plan, Task F).
// 092 (F45, owner 1/11 option a): what the national desk changed in a VS (its Veroia day, its pallets) reaches this
// board as an unread notice to the international desk (GET /plan/notices?desk=intl); the order's national cell shows ✎
// until someone presses «Σημείωσα». Read beside the carriers, never holding the board; a failed read keeps the board
// as it is (planFetch logged it). WINTL.data.vsNotes: rec id → [notice], only for the VS of the loaded week.
function _wiVsNotes(natMap){
  const notes = {};
  WINTL.data.vsNotes = notes;
  const byPg = {};
  Object.keys(natMap).forEach(rec => { const pg = natMap[rec] && natMap[rec].pg; if (pg) byPg[pg] = rec; });
  if (!Object.keys(byPg).length || typeof planFetch !== 'function') return;
  planFetch('GET', '/plan/notices?desk=intl').then(d => {
    if (WINTL.data.vsNotes !== notes) return;
    for (const n of (d && d.unread) || []) {
      const rec = byPg[n.order_id];
      if (rec) (notes[rec] = notes[rec] || []).push(n);
    }
    if (Object.keys(notes).length && _wiV2Active()) WIV2._lateLanded();
  }).catch(e => {
    // the board stays as it is, without ✎; the failure is logged once (principle 1): planFetch logs a PlanError that is
    // not a designed answer itself, so a designed one (a 403 / 409) and a fault of this code are logged here
    const pe = typeof PlanError === 'function' && e instanceof PlanError;
    const designed = pe && typeof PlanApi !== 'undefined' && PlanApi.isDesigned(e);
    if ((!pe || designed) && !(e && e._sessionGone) && typeof logError === 'function') logError(e, 'weekly intl: /plan/notices (✎)');
  });
}
function _wiNatFromV5(v){
  const cs=(v.carriers||[]).filter(c=>c&&(c.kind==='owned'||c.kind==='partner'));
  const carrier=cs.length?{kind:cs[0].kind==='partner'?'par':'own', text:cs.map(c=>c.text||'—').join(' + ')}:null;
  return {carrier, done:v.all_executed===true, src:'v5', pg:v.order_pg_id||null};
}
// Clickable date chip → calendar → PATCH (existing _wk3PickDate, all dates stay editable — owner 10/8)
function _wi2Date(oid,field,iso,txt,cls,title){
  return `<span class="wi2-date wk3-ld${cls||''}" title="${title||''} — κλικ για αλλαγή" onclick="_wk3PickDate(event,'${oid}','${field}','${iso||''}')">${txt||'—'}</span>`;
}
// Contract §8: unknown ≠ 0. A Total Pallets the facade never returned (NULL
// disappears from fields) renders «—», never «0p». Fill colour x/cap, cap =
// the truck's capacity for the pallet types (core/load-plan.js, owner 17/11:
// 33 euro, 26 industrial): normal · orange from cap−3 · red over cap.
function _wi2PalCls(n,cap){ return n>cap?' over':n>=cap-3?' hi':''; }
function _wi2PalTip(n,cap){ return n>cap?`Πάνω από τη χωρητικότητα (${cap})`:n>=cap-3?`Κοντά στη χωρητικότητα (${cap})`:'Παλέτες'; }
function _wi2Pal(f){
  if(!f||!('Total Pallets' in f)||f['Total Pallets']===''||f['Total Pallets']==null)
    return `<span class="wi2-pal na" title="Οι παλέτες δεν έχουν καταγραφεί">—</span>`;
  const n=+f['Total Pallets'], cap=_wiPalCap([{fields:f}]);
  return `<span class="wi2-pal${_wi2PalCls(n,cap)}" title="${_wi2PalTip(n,cap)} · ${n}/${cap}">${n} p</span>`;
}
// Group: partial sums are declared («2 στάσεις χωρίς παλέτες»), not hidden.
function _wi2PalGroup(exps){
  const known=exps.filter(e=>('Total Pallets' in e.fields)&&e.fields['Total Pallets']!==''&&e.fields['Total Pallets']!=null);
  const miss=exps.length-known.length;
  if(!known.length) return `<span class="wi2-pal na" title="Οι παλέτες δεν έχουν καταγραφεί σε κανένα μέλος">—</span>`;
  const n=known.reduce((s,e)=>s+(+e.fields['Total Pallets']),0), cap=_wiPalCap(known);
  return `<span class="wi2-pal${_wi2PalCls(n,cap)}" title="Σύνολο ομάδας · ${n}/${cap}${miss?` · ${miss} ${miss===1?'στάση':'στάσεις'} χωρίς παλέτες`:''}">${n} p${miss?'<span class="na">+?</span>':''}</span>`;
}
// «ΕΠΕΙΓΟΝ» gap (frame: «2 με παράδοση εντός 48h»): own round trip without
// import whose delivery falls within two days — or already passed.
function _wi2Urgent(f,today){
  const d=toLocalDate(f?.['Delivery DateTime']||''); if(!d) return false;
  return d<=_wk3AddDays(today,2);
}
function _wi2When(f,today){
  const d=toLocalDate(f?.['Delivery DateTime']||'');
  if(d===today) return 'σήμερα';
  if(d===_wk3AddDays(today,1)) return 'αύριο';
  if(d<today) return 'πέρασε ('+_wk3D(_wiFmt(d+'T12:00:00'))+')';
  return 'σε 2 ημέρες';
}
function _wi2Legend(){ const el=document.getElementById('wi2-legend'); if(el) el.hidden=!el.hidden; }
function _wi2LegendHTML(){
  return `<div id="wi2-legend" class="wi2-lg" hidden>
    <span><b>Ανάθεση:</b> navy = δικός στόλος (πινακίδες · οδηγός) · πράσινο = συνεργάτης (επωνυμία · πινακίδες) · κόκκινο διακεκομμένο «ΠΡΟΣ ΑΝΑΘΕΣΗ» = εκκρεμεί ανάθεση · γκρι διακεκομμένο «ΠΡΟΣ ΑΝΑΘΕΣΗ · εισαγωγή» = εισαγωγή χωρίς δικό όχημα</span>
    <span><b>Εισαγωγή:</b> ΚΕΝΟ ΓΥΡΙΣΜΑ = δικός γύρος χωρίς φορτίο επιστροφής (κόκκινο = επείγον, παράδοση εντός 48h) · navy κελί = συνεργάτης, δεν αναμένεται σκέλος · ανοιχτό κελί = σύρε εισαγωγή εδώ</span>
    <span><b>Σήματα:</b> VS = Veroia Switch · PE = ανταλλαγή παλετών · ! = υψηλό ρίσκο / καθυστέρηση · ①② = σειρά στάσεων · ↤/↦ = φόρτωση σε άλλη εβδομάδα · ⚠ φόρτωση χωρίς ανάθεση (μόνο τρέχουσα)</span>
    <span><b>Sync:</b> ⟳ γράφεται · ✓ γράφτηκε · ⚠ ΔΕΝ γράφτηκε (μένει ορατό)</span>
    <span><b>Παλέτες:</b> — = δεν καταγράφηκαν · πορτοκαλί = 3 ή λιγότερες ελεύθερες · κόκκινο = πάνω από τη χωρητικότητα (${LoadPlan.capacity({})} EUR, ${LoadPlan.capacity({ind:Infinity})} βιομηχανικές, λιγότερες σε μείξη)</span>
    <span><b>Σκέλη Βέροιας:</b> — = δεν υπάρχει εθνικό σκέλος · κάρτα = Veroia Switch (ο μεταφορέας συμπληρώνεται στο Weekly National)</span>
    <span><b>Οδηγοί:</b> επιστροφή Χ → επόμενη αναχώρηση Χ+2 (⚡Χ+1 μόνο κατ' εξαίρεση)</span>${_wiStockOn()?`
    <span><b>Απόθεμα:</b> ΑΠ = κομμάτι από απόθεμα · → ΑΠΟΘΗΚΗ = παρτίδα · λωρίδα ΑΠΟΘΕΜΑ = υπόλοιπο/σύνολο παλέτες ανά αποθήκη (πορτοκαλί &gt;21η ή «κλείσιμο;» · κόκκινο = κομμάτια κινούνται χωρίς παραλαβή στην αποθήκη)</span>`:''}
  </div>`;
}
// Footer sync tally: «Ενημερώθηκε 07:42 · 20/21 γραμμές γραμμένες · 1 δεν
// γράφτηκε (γραμμή 4)» — from the per-order session log kept by _wiSync.
function _wi2FootSync(){
  const el=document.getElementById('wi2-sync'); if(!el) return;
  const at=WINTL._loadedAt?WINTL._loadedAt.toLocaleTimeString('el-GR',{hour:'2-digit',minute:'2-digit',hour12:false}):'—';
  const log=WINTL._syncLog||{};
  const all=Object.entries(log);
  const ok=all.filter(([,s])=>s.state==='ok').length;
  const pend=all.filter(([,s])=>s.state==='pend').length;
  const errs=all.filter(([,s])=>s.state==='err');
  let t=`Ενημερώθηκε ${at}`;
  if(all.length){
    t+=` · ${ok}/${all.length} γραμμές γραμμένες`;
    if(pend) t+=` · ${pend} γράφεται…`;
    if(errs.length){
      const nos=errs.map(([oid])=>WINTL._rowNo?.[oid]).filter(Boolean);
      t+=` · <span class="err">${errs.length} δεν ${errs.length===1?'γράφτηκε':'γράφτηκαν'}${nos.length?` (γραμμή ${nos.join(', ')})`:''}</span>`;
    }
  }
  el.innerHTML=t;
}


/* ── WAVE 2 HELPERS (T3/T4/T5/T1 — PREMORTEM) ─────────────────────── */
// T5: execution flags, CURRENT week only. A load whose time passed with no
// assignment (or stuck on Assigned) turns visible in the morning — the
// partner no-show stops hiding until the afternoon.
function _wiExecChip(f, saved){
  if(WINTL.week!==_wiCurrentWeek()||!f) return '';
  const ld=f['Loading DateTime']; if(!ld) return '';
  if(new Date(ld)>new Date()) return '';
  const st=f['Status']||'';
  if(!saved) return '<span class="wi-exec wi-exec--late" title="Η ώρα φόρτωσης πέρασε χωρίς ανάθεση">⚠ φόρτωση χωρίς ανάθεση</span>';
  if(st==='Assigned') return '<span class="wi-exec wi-exec--stale" title="Η ώρα φόρτωσης πέρασε και η κατάσταση μένει Assigned — έλεγξε αν ξεκίνησε">⏱ πέρασε η φόρτωση · χωρίς εξέλιξη</span>';
  return '';
}
// T4: exports live in their DELIVERY week — flag the ones loading in another
// week, because in that week's view this line does NOT exist.
function _wiWeekOf(dt){ return TmsWeek.numOf(dt); }
function _wiCrossChip(f){
  const lw=_wiWeekOf(f?.['Loading DateTime']);
  if(lw==null||lw===WINTL.week) return '';
  return `<span class="wi-cross" title="Η φόρτωση πέφτει στη W${lw} — στην προβολή της W${lw} αυτή η γραμμή δεν εμφανίζεται (φίλτρο ανά εβδομάδα ΠΑΡΑΔΟΣΗΣ)">↤ φορτώνει W${lw}</span>`;
}
// v4 seam (TECH_DESIGN §a.4): every hook in this file is one statement behind
// this test, so with v4 inactive (flag 'off', not opted in, sticky _broken,
// another page) each hook falls through to today's code path unchanged.
function _wiV2Active(){
  return typeof WIV2!=='undefined'&&WIV2.active();
}
// The opts of the FIRST PATCH of a decision write (§g.4): {expect} with the
// values the row was painted from, so the Worker can answer 409 when someone
// else changed them meanwhile. Read from WINTL.data (the server read), never
// from the optimistic row.* fields, and never from a second snapshot
// (principle 3). undefined = today's request, byte for byte: v4 inactive, the
// record not on this board (a group member of another week), or no label of
// `fields` is checked (WI4.buildExpect decides which labels are).
function _wiExpectOpt(orderId,fields){
  if(!_wiV2Active()||typeof WI4==='undefined') return undefined;
  // The ±1-week imports (rows flagged `adj`) are already in data.imports:
  // there is no separate data.adj list.
  const d=WINTL.data;
  const rec=(d.exports||[]).find(r=>r.id===orderId)||(d.imports||[]).find(r=>r.id===orderId);
  if(!rec) return undefined;
  const expect=WI4.buildExpect(fields,rec);
  // quiet: v4 says a failed write on the row itself (the line under it and
  // the title-bar counter), so core/api.js holds back its generic toasts for
  // this request — one failed save was four stacked messages (review 11/10).
  return expect?{expect,quiet:true}:undefined;
}
// The FOLLOW-UP PATCHes of one v4 action (group members, the matched import,
// the GI siblings, the joiners) are quiet like its first: one failed save
// stays ONE message, the line under the row — a 500 on the 2nd member of a
// group still stacked «Σφάλμα server» toasts on each retry (review 11/10).
// undefined while v4 is inactive: today's request, byte for byte.
function _wiQuietOpt(){
  return _wiV2Active()?{quiet:true}:undefined;
}
// What the ✓ of a v4 assignment or match may claim about «το άλλαξε άλλος»
// (§g.3): the check ran only when _expect was SENT (a record not on this
// board sends none) and the Worker answered true; 'skipped' = it could not
// run this time. Unknown = closed (principle 5). '' while v4 is inactive:
// today's words, byte for byte.
function _wiExpectNote(sent,checked){
  if(!_wiV2Active()) return '';
  if(!sent) return ' · χωρίς έλεγχο «το άλλαξε άλλος» σε αυτή την αποθήκευση';
  if(checked==='skipped') return ' · ο έλεγχος «το άλλαξε άλλος» δεν έγινε σε αυτή την αποθήκευση';
  if(checked!==true&&window.TMS_EXPECT_LIVE!==true) return ' · χωρίς έλεγχο «το άλλαξε άλλος» (δεν είναι ενεργός ακόμη)';
  return '';
}
// After a CONFIRMED write, the WINTL.data record takes what the server now
// holds for the labels written — the same rule as _wiCancelGroupMember's own
// copy. Without it a match (or an unmatch) leaves the board's copy of OUR
// write stale, and the next decision write sends that stale value as
// _expect: the Worker answers 409 and the dialog blames «another user» for the
// dispatcher's own match a moment earlier (review 11/10, P1). `rec` is the
// server's record (PATCH answer or read-back); a label it omits is NULL there
// (facade trap 2). A no-op while v4 is inactive: v1 never sends _expect, and
// its state stays byte-identical.
function _wiDataSet(orderId,fields,rec){
  if(!_wiV2Active()||!rec||rec._offline||!rec.fields) return;
  const d=WINTL.data;
  const r=(d.exports||[]).find(x=>x.id===orderId)||(d.imports||[]).find(x=>x.id===orderId);
  if(!r||!r.fields) return;
  Object.keys(fields||{}).forEach(k=>{
    const v=rec.fields[k];
    if(v===undefined||v===null||v===''||(Array.isArray(v)&&!v.length)) delete r.fields[k]; else r.fields[k]=v;
  });
}
// T3: per-row sync state — what you see has (or has not) reached the server.
// Logged per ORDER id (row ids are renumbered on every rebuild) so the footer
// can count written/failed rows and a repaint re-applies the ⚠: a failed write
// must never disappear behind a refresh («μένει ορατό», contract §7).
function _wiSync(id, state, msg, oid0){
  const rowId=parseInt(String(id).replace('wi-sync-',''),10);
  // v4 (review 11/10, P1): a write passes the ORDER it wrote, captured when it
  // started (oid0). Row ids are a per-build sequence, and a re-read between
  // the start and the answer (a week tab, «Ανανέωση», another row's date
  // save) renumbers them: the row-id lookup put «Δεν αποθηκεύτηκε» under
  // another load while the real one stayed on ⟳ for the session. The slot is
  // found again by order id. v1 keeps today's lookup (identity, §b).
  const v4=!!oid0&&_wiV2Active();
  const row=v4?null:WINTL.rows.find(r=>r.id===rowId);
  const oid=v4?oid0:(row?(row.orderIds?.[0]||row.orderId):null);
  if(oid){
    WINTL._syncLog=WINTL._syncLog||{};
    if(state) WINTL._syncLog[oid]={state,msg:msg||'',at:Date.now()}; else delete WINTL._syncLog[oid];
    _wi2FootSync();
  }
  if(_wiV2Active()) WIV2.onSync(oid,state,msg);
  const slotRow=v4?WIV2.rowIdOf(oid0):null;
  const el=v4?(slotRow==null?null:document.getElementById('wi-sync-'+slotRow)):document.getElementById(id); if(!el) return;
  el.className='wi-sync'+(state?' wi-sync--'+state:'');
  el.textContent=state==='pend'?'⟳':state==='ok'?'✓':state==='err'?'⚠':'';
  el.title=msg||'';
  if(state==='ok') setTimeout(()=>{ if(el.textContent==='✓'){el.textContent='';el.className='wi-sync';} },4000);
}
// T1: same-day double-booking guard. Reuse across DIFFERENT days is normal
// fleet work (W21 had legit ×2) — only a same-day clash asks for a confirm.
function _wiSameDayConflict(row){
  const myO=WINTL.data.exports.find(x=>x.id===row.orderIds?.[0])||WINTL.data.imports.find(x=>x.id===row.orderId);
  const myD=toLocalDate(myO?.fields['Loading DateTime']||''); if(!myD) return null;
  for(const r of WINTL.rows){ if(r.id===row.id) continue;
    if(!r.truckId&&!r.driverId) continue;
    const o=WINTL.data.exports.find(x=>x.id===r.orderIds?.[0])||WINTL.data.imports.find(x=>x.id===r.orderId);
    if(toLocalDate(o?.fields['Loading DateTime']||'')!==myD) continue;
    if(row.truckId&&r.truckId===row.truckId) return `Το φορτηγό ${row.truckLabel||''} έχει ήδη φόρτωση την ίδια μέρα (${myD.slice(5)}).`;
    if(row.driverId&&r.driverId===row.driverId) return `Ο οδηγός ${row.driverLabel||''} έχει ήδη φόρτωση την ίδια μέρα (${myD.slice(5)}).`;
  }
  return null;
}

// GRP/GI σειρά (owner 12/8, επέκταση 8/9 για groupage εισαγωγών — item 1): ζει
// ΜΕΣΑ στο Group ID ως «GRP-xxx|recA,recB» (εξαγωγή) ή «GI-xxx|recA,recB»
// (εισαγωγή) ώστε να μη χρειαστεί νέα στήλη/worker deploy — το collapse
// δουλεύει με απλή ισότητα του string, άρα το κοινό suffix δεν το σπάει.
// Χωρίς suffix, η σειρά πέφτει στο `fallbackField` (Delivery DateTime για
// εξαγωγές — σειρά παράδοσης· Loading DateTime για εισαγωγές, που δεν έχουν
// «σειρά παράδοσης», μόνο παραλαβής) και μετά στο ίδιο το id, ώστε ισοπαλία
// ημερομηνίας να μην κρέμεται από τη σειρά άφιξης του API.
function _wiGrpOrder(exps,fallbackField){
  if(exps.length<2) return exps;
  const ff=fallbackField||'Delivery DateTime';
  // the list of the member that has one (16/11): a member left with the base only by a stopped save has none
  const seq=LoadGroup.orderList(exps);
  if(seq.length){
    const pos=id=>{const k=seq.indexOf(id);return k<0?99:k;};
    return [...exps].sort((a,b)=>pos(a.id)-pos(b.id));
  }
  return [...exps].sort((a,b)=>
    String(a.fields[ff]||'').localeCompare(String(b.fields[ff]||''))
    ||String(a.id).localeCompare(String(b.id)));
}

/* ── GROUP TILES (owner 8/9/2026, FEATURES.GROUP_TILES) ───────────────────
   Ένα πλακάτ, διαγώνια τμήματα ανά παραγγελία — spec
   docs/design/2026-09-08-groupage-tiles.md. Νέο render path μόνο πίσω από
   τη σημαία· _wiRowHTML/_wiImpRowHTML διακλαδίζονται ΠΡΙΝ φτάσουν εδώ, άρα
   με τη σημαία κλειστή αυτός ο κώδικας ποτέ δεν εκτελείται (byte-for-byte
   ίδιο board). Χρώμα τμήματος = ΤΑ ΥΠΑΡΧΟΝΤΑ .ok/.late (ίδιο με το μονό
   πλακάτ, _wi2Card) — ποτέ χρώμα ανά παραγγελία (owner 8/9). Νέο CSS στο
   assets/style.css (.wk3-seg*), όχι εδώ — ο ratchet weekly_intl μετράει
   μόνο αυτό το αρχείο. */
function _wiSegOn(){ return typeof FEATURES!=='undefined' && !!FEATURES.GROUP_TILES; }

function _wiSegCls(f,kind){
  const st=_wk3StFlags(f);
  return kind==='load' ? (st.loaded?'ok':'') : (st.late?'late':st.delivered?'ok':'');
}
// Ημερομηνία τμήματος — ίδια λογική VS με το μονό πλακάτ (_wi2Card): εξαγωγή
// φορτώνει από Cross-Dock όταν έχει Veroia Switch, εισαγωγή παραδίδει εκεί.
function _wiSegDateHTML(o,kind,isImportSide){
  const f=o.fields||{};
  const vs=kind==='load' ? (!isImportSide&&!!f['Veroia Switch']) : (isImportSide&&!!f['Veroia Switch']);
  const cls=_wiSegCls(f,kind);
  if(vs){
    const v=_wk3VsCd(f,kind==='load'?'exp':'imp');
    return _wi2Date(o.id,'VS CD Date',v.iso,v.iso?_wk3D(_wiFmt(v.iso+'T12:00:00')):'—',(cls?' '+cls:'')+(v.est?' estd':''),
      v.est?'Εκτίμηση CD — κλικ για πραγματική ημερομηνία':'Ημ. Cross-Dock');
  }
  const field=kind==='load'?'Loading DateTime':'Delivery DateTime';
  const iso=f[field]||'';
  return _wi2Date(o.id,field,iso,iso?_wk3D(_wiFmt(iso)):'—',cls,'Ημ. '+(kind==='load'?'φόρτωσης':'παράδοσης'));
}
// The place text of an order's loading/delivery — the board's chain: the
// stops' Summary when the board injected one (_wiInjectStopSummaries), else the
// first location, else the client. «Loading/Delivery Summary» is not a facade
// field (the Worker map has no DERIVED fields), so whoever reads it alone
// prints blanks (K11: the week paper's export column did).
function _wiPlaceStr(f,kind){
  return kind==='load'
    ?(f['Loading Summary']||_wiFlatLocName(f['Loading Location 1'])||_wiClientName(f)||'—')
    :(f['Delivery Summary']||_wiFlatLocName(f['Unloading Location 1'])||_wiClientName(f)||'—');
}
// Τόπος/υπότιτλος τμήματος — ίδια λογική με το μονό πλακάτ.
function _wiSegPlace(o,kind,isImportSide){
  const f=o.fields||{};
  const vs=kind==='load' ? (!isImportSide&&!!f['Veroia Switch']) : (isImportSide&&!!f['Veroia Switch']);
  if(vs) return {name:'<span class="wi2-nw">Cross-Dock <span class="wk3-vsb">VS</span></span>',sub:'Βέροια, GR'};
  return _wi2Loc(_wiRaw(_wiPlaceStr(f,kind)),kind==='load'?'Φόρτωση':'Παράδοση',kind==='load'?f._stopsL:f._stopsD);
}
// Tooltip hover (item 2, owner 8/9): πελάτης, αναφορά, παλέτες, ημέρα/ώρα.
function _wiSegTipHTML(o,kind){
  const f=o.fields||{};
  const client=_wiClean(f['Client Name']||f['Client Summary']||'—');
  const ref=f['Reference']?escapeHtml(String(f['Reference'])):'';
  const pal=_wi2Pal(f).replace(/<[^>]*>/g,'').trim();
  const iso=kind==='load'?(f['Loading DateTime']||''):(f['Delivery DateTime']||'');
  const time=/T(\d{2}:\d{2})/.exec(iso||'')?.[1]||'';
  const when=iso?`${_wk3D(_wiFmt(iso))}${time?' · '+time:''}`:'—';
  return `<div class="wk3-segtip"><b>${client}</b>${ref?`<span>Ref ${ref}</span>`:''}<span>${when}</span><span>${pal}</span></div>`;
}
// Ένα τμήμα του πλακάτ: κλικ = η φόρμα από ΑΥΤΗ την παραγγελία (item 2) —
// stopPropagation, αλλιώς θα έφτανε και στο onclick της .wk3-leg. Δεξί κλικ = μενού παραγγελίας
// (_wiSegCtx, item 3) — ίδιο stopPropagation ώστε δεξί κλικ ΕΚΤΟΣ τμήματος
// να συνεχίσει να φτάνει στο μενού ομάδας (_wiCtx/_wiImpCtx, ανέγγιχτα).
// dropTarget: an import may be dropped on the tile (see _wiSegDrop). The tile
// itself is no longer dragged (owner 15/11: the order is set in the form).
function _wiSegHTML(o,kind,isImportSide,idx,total,rowId,dropTarget){
  const pos=idx===0?'first':(idx===total-1?'last':'mid');
  const cls=_wiSegCls(o.fields,kind);
  const compact=total>=3;
  const pl=_wiSegPlace(o,kind,isImportSide);
  const dateHTML=_wiSegDateHTML(o,kind,isImportSide);
  const pals=_wi2Pal(o.fields);
  // «ΑΠ» leads the name (stock plan §6.7): the one place a tile never cuts.
  const ap=_wiApBadge(o.fields,o.id);
  const body=compact
    ?`<div class="wk3-segtop">${dateHTML}${pals}</div><div class="wi2-name">${ap}${pl.name}</div>`
    :`<div class="wi2-name">${ap}${pl.name}</div><div class="wi2-meta">${dateHTML}<span class="wi2-sub">${pl.sub||''}</span></div>`;
  const drag=dropTarget?`ondragover="event.preventDefault();event.stopPropagation()"
    ondrop="event.stopPropagation();_wiSegDrop(event,${rowId},'${o.id}')"`:'';
  return `<div class="wk3-seg${cls?' '+cls:''}" data-pos="${pos}" data-order-id="${o.id}" ${drag}
    onclick="event.stopPropagation();_wk3Edit('${o.id}')"
    oncontextmenu="event.stopPropagation();_wiSegCtx(event,${rowId},'${o.id}',${isImportSide?'true':'false'})">
    ${body}${_wiSegTipHTML(o,kind)}
  </div>`;
}
// Σύνολα δεξιά από το πλακάτ παράδοσης (spec: «NN p» πάνω από «N στάσεις» ή
// «k/N παραδόθηκαν» μόλις παραδοθεί έστω μία στάση) — ΔΥΟ σειρές σε σταθερό
// κουτί (owner review 8/9 v2: πριν ήταν μία inline γραμμή που μοιραζόταν το
// ίδιο πλάτος με το ίδιο το πλακάτ παράδοσης και το στρίμωχνε· τώρα ζει σε
// δικό του κουτί — βλ. assets/style.css .wk3-segtotals). 28/9: σύντομο κείμενο.
function _wiSegTotalsHTML(list){
  const n=list.length;
  const delivered=list.filter(o=>_wk3StFlags(o.fields).delivered).length;
  // Short on the board (28/9: the long «2/2 παραδόθηκαν» ate a tile's width
  // on the common grid); the full words stay in the title.
  const stopsTxt=delivered>0?`${delivered}/${n} ✓`:`${n} στ.`;
  const stopsTitle=delivered>0?`${delivered}/${n} παραδόθηκαν`:`${n} στάσεις`;
  return `<div class="wk3-segtotals"><span class="wk3-segstops" title="${stopsTitle}">${stopsTxt}</span>${_wi2PalGroup(list)}</div>`;
}
// «+N» (owner 28/9): the row keeps ONE line of tiles on the common grid —
// _wi2FitSegs hides the tiles that do not fit and counts them here; a click
// opens the whole group in place (all tiles, all their actions), again to close.
function _wiSegPillWrap(rowId,list,kind,isImportSide,dropTarget,totalsHTML){
  const segs=list.map((o,idx)=>_wiSegHTML(o,kind,isImportSide,idx,list.length,rowId,dropTarget)).join('');
  const more=`<div class="wk3-seg wk3-segmore off" data-pos="last" role="button" tabindex="0" title="Όλα τα μέλη της ομάδας" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}" onclick="event.stopPropagation();_wi2SegToggle(this)" oncontextmenu="event.preventDefault();event.stopPropagation()"></div>`;
  // Keyed by the member set (sorted ids), not rowId: row ids are rebuilt per
  // week, and a reorder keeps the same members.
  const open=!!(WINTL.ui.segOpen&&WINTL.ui.segOpen.has(list.map(o=>o.id).sort().join(',')+':'+kind));
  return `<div class="wk3-segwrap${open?' open':''}"><div class="wk3-segpill" data-row-id="${rowId}" data-kind="${kind}">${segs}${more}</div>${totalsHTML||''}</div>`;
}
// The open state lives in WINTL.ui, not only on the DOM: a reorder inside an
// opened group repaints the row — without this it snapped back to «+N» right
// after the action it was opened for. Removing a member changes the member
// set (the key), so the smaller group comes back collapsed — intended: it is
// a different group now.
function _wi2SegToggle(el){
  const w=el.closest('.wk3-segwrap'), p=w&&w.querySelector('.wk3-segpill'); if(!p) return;
  const ids=[...p.querySelectorAll('.wk3-seg[data-order-id]')].map(x=>x.dataset.orderId).sort().join(',');
  const k=ids+':'+p.dataset.kind, set=WINTL.ui.segOpen=WINTL.ui.segOpen||new Set();
  if(w.classList.toggle('open')) set.add(k); else set.delete(k);
  _wi2FitSegs();
}
// One line of tiles per group card: a tile narrower than ~90px shows nothing
// readable, so the tiles that do not fit collapse into «+N» (the diagonal
// seams overlap 12px, counted). Open = every tile, wrapped, «−» to close.
function _wi2FitSegs(){
  const MIN=90, SEAM=12, MORE=44;
  document.querySelectorAll('#wi-rows .wk3-segpill').forEach(p=>{
    if(!p.offsetParent) return;
    const segs=[...p.querySelectorAll(':scope>.wk3-seg:not(.wk3-segmore)')], more=p.querySelector(':scope>.wk3-segmore');
    if(!more) return;
    segs.forEach(x=>x.classList.remove('off'));
    const open=p.closest('.wk3-segwrap').classList.contains('open');
    // k tiles, plus the «+N» tile when some are hidden (it overlaps one seam).
    const fit=(k,withMore)=>(p.clientWidth-(withMore?MORE-SEAM:0)+SEAM*(k-1))/k>=MIN;
    let show=segs.length;
    if(!open&&!fit(show,false)){ show=segs.length-1; while(show>1&&!fit(show,true)) show--; }
    const hidden=segs.length-show;
    segs.forEach((x,i)=>x.classList.toggle('off',i>=show));
    more.classList.toggle('off',!open&&!hidden);
    more.textContent=open?'−':'+'+hidden;
    more.title=open?'Κλείσιμο ομάδας':`${hidden} ακόμη μέλη — κλικ: όλη η ομάδα`;
    // Tile names never wrap (owner 28/9): the cut one carries its full text.
    segs.forEach(x=>{ const n=x.querySelector('.wi2-name'); if(n) n.title=n.scrollWidth>n.clientWidth+1?n.innerText.trim():''; });
  });
}

function _wiRowHTML(row,i){
  const {data,ui}=WINTL;
  const exps   =_wiGrpOrder(row.orderIds.map(id=>data.exports.find(r=>r.id===id)).filter(Boolean));
  const imp    =row.importId?data.imports.find(r=>r.id===row.importId):null;
  const isGroup=exps.length>1;
  const primary=exps[0];
  const pf=primary?.fields||{};
  const pid=primary?.id||'';
  const today=(typeof localToday==='function')?localToday():toLocalDate(new Date());
  const hasPartner=!!(row.partnerId||row.partnerLabel);

  // Pre-order (owner 22/9, Figma 709:1097): no points yet — own dashed cards below.
  const isPre=!isGroup&&isPreorder(pf);
  const fromStr=primary?_wiRaw(pf['Loading Summary']||_wiFlatLocName(pf['Loading Location 1'])||_wiClientName(pf)||'—'):'—';
  const toStr  =primary?_wiRaw(pf['Delivery Summary']||_wiFlatLocName(pf['Unloading Location 1'])||_wiClientName(pf)||'—'):'—';
  // GRP (owner 12/8): η γραμμή δείχνει ΕΝΑ σημείο ανά ΜΕΛΟΣ (①=1ο μέλος κ.ο.κ.),
  // όχι το comma-parsing του summary του πρώτου — αυτό εμφάνιζε την πόλη του
  // San Lucar ως ψεύτικο «② προορισμό». Συνθετικά arrays {n,dt} ώστε τα ①②,
  // η συντομογραφία 3+ και το ίδια-μέρα-δίπλα να δουλέψουν με την υπάρχουσα λογική.
  // Fallback ΧΩΡΙΣ escapeHtml — το _wk3LocHTML κάνει το δικό του escape.
  const _gm1=(e,key,sumKey)=>({ n:(e.fields[key]?.[0]?.n)||String(e.fields[sumKey]||e.fields['Client Name']||'—').split(',').slice(0,2).join(',').replace(/^['"\s/]+/,'').replace(/['"\s/]+$/,'').trim(),
    dt:e.fields[sumKey==='Loading Summary'?'Loading DateTime':'Delivery DateTime'] });
  const gL=isGroup?exps.map(e=>_gm1(e,'_stopsL','Loading Summary')):null;
  const gD=isGroup?exps.map(e=>_gm1(e,'_stopsD','Delivery Summary')):null;
  const gLs=gL?gL.map(x=>x.n).join(', '):'';
  const gDs=gD?gD.map(x=>x.n).join(', '):'';
  const refs=isGroup?exps.map(e=>e.fields['Reference']).filter(Boolean).join(' · '):(pf['Reference']||'');

  // Assignment pill — v2: two lines (driver / plates · company / plates). The
  // text never goes away (contract §5: colour-blind users read the text).
  const truck  =row.truckLabel  ||data.trucks.find(t=>t.id===row.truckId)?.label||'';
  const trailer=row.trailerLabel||data.trailers.find(t=>t.id===row.trailerId)?.label||'';
  const driver =row.driverLabel ||data.drivers.find(d=>d.id===row.driverId)?.label||'';
  // Fallback «Συνεργάτης» (owner 12/8): νέος partner που δεν είναι ακόμη στην
  // 30' cache των άλλων χρηστών εμφανιζόταν ως navy «—» αντί για πράσινο pill.
  // «—» αντί για «Συνεργάτης» όταν ο partner λείπει από την cache: η γενική
  // λέξη δεν είναι επωνυμία (owner 4/9)· το πρόθεμα ΣΥΝ. λέει ήδη το είδος.
  const partner=row.partnerLabel||data.partners.find(p=>p.id===row.partnerId)?.label||(row.partnerId?'—':'');
  const plates=[truck,trailer].filter(Boolean).join(' / ');
  const rb=_wiRelayBadge(_wiRelayIdsOfRow(row));
  let pill;
  // Χρώμα ΚΑΙ λέξη (DESIGN ΜΕΡΟΣ Ε, owner 4/9): «ΙΔ.» + πινακίδα + οδηγός,
  // «ΣΥΝ.» + επωνυμία. Το πλήρες κείμενο ζει στο title — το πλακίδιο κόβει
  // με ορατό «…», ποτέ σιωπηλά.
  if(row.saved){
    if(partner){
      pill=`<div class="wk3-pill par" title="Συνεργάτης: ${escapeHtml(partner)}${row.partnerPlates?' · '+escapeHtml(row.partnerPlates):''}${driver?' · '+escapeHtml(driver):''} — κλικ: αλλαγή ανάθεσης"><span class="t">${escapeHtml(partner)}</span>${_wiPillSub(escapeHtml([row.partnerPlates,driver].filter(Boolean).join(' · ')),rb)}</div>`;
    } else {
      pill=`<div class="wk3-pill own" title="Ιδιόκτητο: ${escapeHtml(plates)}${driver?' · '+escapeHtml(driver):''} — κλικ: αλλαγή ανάθεσης"><span class="t">${escapeHtml(plates||'—')}</span>${_wiPillSub(escapeHtml(driver||''),rb)}</div>`;
    }
  } else {
    // «ΠΡΟΣ ΑΝΑΘΕΣΗ», όχι κενό (owner 4/9 αντικαθιστά το «χρώμα, όχι λόγια»
    // του 12/8): εκκρεμότητα με όνομα, που ζητά κλικ — και διαβάζεται χωρίς
    // το κόκκινο.
    pill=`<div class="wk3-pill un" title="Προς ανάθεση — κλικ για ανάθεση"><span class="t">ΠΡΟΣ ΑΝΑΘΕΣΗ</span>${rb?`<small>${rb}</small>`:''}</div>`;
  }

  const stF=_wk3StFlags(pf);
  const stI=_wk3StFlags(imp?.fields);
  const vsExp=!!pf['Veroia Switch'];
  const impVS=!!imp?.fields['Veroia Switch'];
  const loadIso=pf['Loading DateTime']||'';

  // Groupage tiles (owner 8/9, FEATURES.GROUP_TILES): a segmented single
  // pill replaces the plain loading/delivery cards ONLY for a grouped export
  // row with the flag on — one segment per member, drag-reorderable (spec
  // docs/design/2026-09-08-groupage-tiles.md). Flag off or a lone order:
  // exactly the pre-existing _wi2Card path below, untouched.
  const segOn=_wiSegOn()&&isGroup;

  // Export: loading card → delivery card. VS export loads from the Cross-Dock
  // (hybrid date: real 'VS CD Date' or estimate Loading+1, shown «≈»-styled).
  let loadCard;
  if(segOn){
    loadCard=_wiSegPillWrap(row.id,exps,'load',false,true);
  } else if(vsExp){ const v=_wk3VsCd(pf,'exp');
    loadCard=_wi2Card({cls:stF.loaded?'ok':'', date:_wi2Date(pid,'VS CD Date',v.iso,v.iso?_wk3D(_wiFmt(v.iso+'T12:00:00')):'—',(stF.loaded?' done':'')+(v.est?' estd':''),v.est?'Εκτίμηση (Loading+1) — κλικ για πραγματική ημερομηνία CD':'Ημ. φόρτωσης από Cross-Dock'), name:'<span class="wi2-nw">Cross-Dock <span class="wk3-vsb">VS</span></span>', sub:'Βέροια, GR'});
  } else {
    const lo=_wi2Loc(isGroup?gLs:fromStr,'Φόρτωση',isGroup?gL:pf._stopsL);
    loadCard=_wi2Card({cls:stF.loaded?'ok':'', date:_wi2Date(pid,'Loading DateTime',loadIso,loadIso?_wk3D(_wiFmt(loadIso)):'—',stF.loaded?' done':'','Ημερομηνία φόρτωσης'+(stF.loaded?' — φορτώθηκε ✓':'')), name:lo.name, sub:lo.sub, extra:_wk3MoreStops(isGroup?gLs:fromStr,isGroup?gL:pf._stopsL,'load')});
  }
  const de=_wi2Loc(isGroup?gDs:toStr,'Παράδοση',isGroup?gD:pf._stopsD);
  const members=(isGroup&&ui.openGroup===row.id)?exps.map((m,k)=>{const mf=m.fields;
    const ml=mf['Loading DateTime']?`<b class="wk3-ld">${_wk3D(_wiFmt(mf['Loading DateTime']))}</b> `:'';
    const md=mf['Delivery DateTime']?`<b class="wk3-ld">${_wk3D(_wiFmt(mf['Delivery DateTime']))}</b> `:'';
    return `<div class="wk3-stopline wk3-gm" title="Κλικ: φόρμα παραγγελίας" onclick="event.stopPropagation();_wk3Edit('${m.id}')"><span class="wk3-gmn">${k+1}</span><span class="wk3-gmc">${ml}${(_wiClean(mf['Loading Summary']||mf['Client Name']||'—'))}</span><span class="wk3-sep">→</span><span class="wk3-gmc">${md}${(_wiClean(mf['Delivery Summary']||'—'))}</span><span class="wk3-gmp">${_wi2Pal(mf)}</span></div>`;}).join(''):'';
  let delCard;
  if(segOn){
    delCard=_wiSegPillWrap(row.id,exps,'del',false,true,_wiSegTotalsHTML(exps));
  } else {
    delCard=_wi2Card({cls:stF.late?'late':stF.delivered?'ok':'',
      name:de.name+(stF.late?'<span class="wi2-late" title="Καθυστέρησε (Delivery Performance = Delayed)">! καθυστέρηση</span>':stF.delivered?'<span class="wk3-okc" title="Παραδόθηκε">✓</span>':''),
      sub:de.sub, extra:_wk3MoreStops(isGroup?gDs:toStr,isGroup?gD:pf._stopsD,'del')+members,
      right:`${refs?`<span class="wi2-ref" title="Κωδικός αναφοράς">${escapeHtml(String(refs))}</span>`:''}${_wiCrossChip(pf)}${_wiExecChip(pf,row.saved)}<span class="wi2-flags">${isGroup?(typeof OrderDocs!=='undefined'?OrderDocs.badgeAny(exps,{size:11}):''):_wiBadges(pf,pid)}</span>${isGroup?_wi2PalGroup(exps):_wi2Pal(pf)}`});
  }

  if(isPre) loadCard=_wiPreLeg(primary);

  // Import side: matched preview · «ΚΕΝΟ ΓΥΡΙΣΜΑ» (own, no import) · navy
  // (partner — nothing expected back, owner 9/8) · open drop target.
  // gap = ΔΕΝ έχει δηλωθεί import (row.importId) — όχι «δεν βρέθηκε το record
  // στη φετινή εβδομάδα» (matched import άλλης εβδομάδας ≠ κενό γυρισμού)
  const gapCell=row.saved&&!hasPartner&&!row.importId;
  const parCell=row.saved&&hasPartner&&!row.importId;
  const urg=gapCell&&_wi2Urgent(pf,today);
  // Matched GI- group (owner 8/9 defect item 4, orders 307+308): a GI- import
  // group already renders as segmented pills on its OWN unmatched row
  // (_wiImpRowHTML, via impById's A1 collapse in _wiBuildRows — the row's
  // orderIds carries every live member). Once matched, this export row used
  // to fold that same group down to `imp` alone (row.importId, the group's
  // lead) — every other member vanished from view though it still travels
  // with this export. impGroupRow is that SAME import row object (found by
  // its orderId, not re-derived) so its orderIds is the authoritative member
  // list — gated behind _wiSegOn() so a flag-off board never does this lookup
  // (byte parity with the pre-existing single-card path below).
  // Found by MEMBER, not only by the row's lead id (stock plan §6.5 defence):
  // the export's 'Matched Import ID' names one member, and a piece joining the
  // group must never make the board lose the pairing if the lead it sorted
  // first differs from the member the export points at.
  const impGroupRow=(_wiSegOn()&&row.importId)?WINTL.rows.find(r=>r.type==='import'&&(r.orderId===row.importId||(r.orderIds||[]).includes(row.importId))):null;
  // Item 1 (owner 8/9): ordered by _wiGrpOrder (GI- suffix, else Loading
  // DateTime) — NOT impGroupRow.orderIds' raw insertion order — so a drag
  // reorder done from EITHER this pill or the standalone GI- row (they write
  // the same Group ID suffix) shows up here identically on the next render.
  const impMembers=(impGroupRow&&impGroupRow.orderIds&&impGroupRow.orderIds.length>1)
    ?_wiGrpOrder(impGroupRow.orderIds.map(id=>data.imports.find(r=>r.id===id)).filter(Boolean),'Loading DateTime'):null;
  let impInner;
  if(impMembers&&impMembers.length>1){
    // Reuse the SAME segment renderer the standalone GI- row uses, with
    // impGroupRow.id (NOT this export row's id) as the segment rowId — click/
    // right-click/assign-panel/drag-drop (_wiSegCtx, _wiCancelGroupMember,
    // _wiSegDrop) resolve the row by that id, so passing this row's id would
    // silently scope group actions (Ανάθεση…, Ακύρωση groupage, reorder) at
    // the WRONG row. «×» unmatch is the one control the standalone row
    // doesn't need (nothing to unmatch there) — kept here, wired to the same
    // _wiUnmatchRow(row.id) the classic single card below reaches via
    // _wiUnmatch. Appended INSIDE the totals block (.wk3-segwrap is a flex
    // row, CLAUDE.md file allowlist for this fix has no assets/style.css)
    // rather than as a sibling of gLoad/gDel — .wk3-leg is a fixed 3-column
    // grid (load/arrow/del) and a 4th sibling would overflow that grid
    // instead of sitting in
    // the delivery column where the classic card's own «×» lived.
    // Item 3 (owner 9/9): a small grip drags the WHOLE matched group onto a
    // DIFFERENT export — a separate draggable element (the segment tiles above
    // are not dragged) and from the standalone-row drag it mimics
    // (_wiImpDragStart/_wiDropOnRow/_wiSaveImportMatch — same functions; the
    // `true` 3rd arg lifts the "already matched" guard that exists for every
    // OTHER caller, since a matched import never renders its own row —
    // _wiBuildRows/_wiImpRowHTML's `showImps` filter — so nothing else could
    // legitimately hit that branch anyway). Passed through the SAME
    // totalsHTML slot _wiSegPillWrap already exposes (see gDel's
    // totals+unmBtn just below) rather than a new sibling of gLoad/gDel —
    // that slot is the one place already proven not to overflow this cell.
    const grip=`<span draggable="true" title="Σύρε ολόκληρη την ομάδα σε άλλη εξαγωγή"
      style="cursor:grab;padding:0 4px;font-weight:800;letter-spacing:1px;color:var(--text-mid);user-select:none"
      onclick="event.stopPropagation()"
      ondragstart="event.stopPropagation();_wiImpDragStart(event,'${impGroupRow.orderId}',true)"
      ondragend="_wiImpDragEnd()">⋮⋮</span>`;
    const gLoad=_wiSegPillWrap(impGroupRow.id,impMembers,'load',true,true,grip);
    const unmBtn=`<button class="wk3-unm" title="Αφαίρεση ταιριάσματος (όλη η ομάδα)" onclick="event.stopPropagation();_wiUnmatchRow(${row.id})">×</button>`;
    const gDel=_wiSegPillWrap(impGroupRow.id,impMembers,'del',true,true,_wiSegTotalsHTML(impMembers)+unmBtn);
    impInner=`${gLoad}<span class="wi2-arrow">→</span>${gDel}`;
  } else if(imp){
    const f2=imp.fields;
    const il=_wi2Loc(f2['Loading Summary']||_wiFlatLocName(f2['Loading Location 1'])||_wiClientName(f2)||'—','Φόρτωση',f2._stopsL);
    const ilIso=f2['Loading DateTime']||'';
    const iload=_wi2Card({cls:stI.loaded?'ok':'', date:_wi2Date(imp.id,'Loading DateTime',ilIso,ilIso?_wk3D(_wiFmt(ilIso)):'—',stI.loaded?' done':'','Ημ. φόρτωσης εισαγωγής'+(stI.loaded?' — φορτώθηκε ✓':'')), name:il.name, sub:il.sub, extra:_wk3MoreStops(f2['Loading Summary']||'',f2._stopsL,'load')});
    // ΙΔΙΑ ΘΕΣΗ ΜΕ ΤΗΝ ΕΞΑΓΩΓΗ (owner 3/9): οι παλέτες και τα σήματα έμπαιναν
    // εδώ στη ΔΕΥΤΕΡΗ ΣΕΙΡΑ, κάτω από το όνομα, ενώ στην εξαγωγή μπαίνουν στη
    // δεξιά θυρίδα — δύο ιδιώματα για το ίδιο πράγμα στην ίδια γραμμή. Και
    // επειδή μοιράζονταν τη σειρά με την πόλη, η πόλη στριμωχνόταν πίσω από
    // «PE · 33 p». Τώρα: δεξιά οι παλέτες, η δεύτερη σειρά μένει της πόλης.
    const iright=`<span class="wi2-flags">${_wiBadges(f2,imp.id)}</span>${_wi2Pal(f2)}<button class="wk3-unm" title="Αφαίρεση ταιριάσματος" onclick="event.stopPropagation();_wiUnmatch('${imp.id}')">×</button>`;
    let idel;
    if(impVS){ const v=_wk3VsCd(f2,'imp');
      // Matched preview is the narrow column: «Cross-Dock VS» on one line, no city (the badge says it)
      idel=_wi2Card({cls:stI.late?'late':stI.delivered?'ok':'', date:_wi2Date(imp.id,'VS CD Date',v.iso,v.iso?_wk3D(_wiFmt(v.iso+'T12:00:00')):'—',(stI.delivered?' done':'')+(stI.late?' late':'')+(v.est?' estd':''),v.est?'Εκτίμηση άφιξης CD (Delivery−1) — κλικ για πραγματική':'Ημ. άφιξης στο Cross-Dock'), name:'<span class="wi2-nw">Cross-Dock <span class="wk3-vsb">VS</span></span>', sub:'', title:'Cross-Dock Βέροια', right:iright});
    } else {
      const id2=_wi2Loc(f2['Delivery Summary']||_wiFlatLocName(f2['Unloading Location 1'])||_wiClientName(f2)||'—','Παράδοση',f2._stopsD); const idIso=f2['Delivery DateTime']||'';
      idel=_wi2Card({cls:stI.late?'late':stI.delivered?'ok':'', date:_wi2Date(imp.id,'Delivery DateTime',idIso,idIso?_wk3D(_wiFmt(idIso)):'—',(stI.delivered?' done':'')+(stI.late?' late':''),'Ημ. παράδοσης εισαγωγής'+(stI.delivered?' — παραδόθηκε ✓':'')+(stI.late?' — ΚΑΘΥΣΤΕΡΗΣΕ':'')), name:id2.name+(stI.late?'<span class="wi2-late">! καθυστέρηση</span>':''), sub:id2.sub, extra:_wk3MoreStops(f2['Delivery Summary']||'',f2._stopsD,'del'), right:iright});
    }
    impInner=isPreorder(f2)
      ? _wiPreLeg(imp,`<button class="wk3-unm" title="Αφαίρεση ταιριάσματος" onclick="event.stopPropagation();_wiUnmatch('${imp.id}')">×</button>`)
      : `${iload}<span class="wi2-arrow">→</span>${idel}`;
  } else if(gapCell){
    impInner=`<div class="wi2-gapbox${urg?' urg':''}" title="Κενό γυρισμού — ιδιόκτητος γύρος χωρίς φορτίο επιστροφής${urg?` · ΕΠΕΙΓΟΝ: παράδοση ${_wi2When(pf,today)}, χωρίς εισαγωγή`:''}. Κλικ: νέα παραγγελία εισαγωγής (ή σύρε υπάρχουσα εισαγωγή εδώ)">ΚΕΝΟ IMPORT${urg?`<small>ΕΠΕΙΓΟΝ</small>`:''}<span class="wi2-gapstk" data-row="${row.id}">${_wiStockGapLink(row)}</span></div>`;
  } else if(parCell){
    impInner=`<div class="wi2-void navy" title="Ανατεθειμένο σε συνεργάτη — δεν αναμένεται δικό μας σκέλος επιστροφής"></div>`;
  } else {
    impInner=`<div class="wi2-void" title="Σύρε εισαγωγή εδώ για ταίριασμα"></div>`;
  }

  // Feeds (owner 9/8): the national legs show the PLACE from now on; the
  // carrier is filled later from Weekly National. Non-VS = «—» (no leg).
  const feedL=vsExp?(()=>{ const lo=_wi2Loc(fromStr,'Φόρτωση',pf._stopsL);
    return _wi2Card({date:_wi2Date(pid,'Loading DateTime',loadIso,loadIso?_wk3D(_wiFmt(loadIso)):'—','','Εθνικό σκέλος: ημ. φόρτωσης από αρχικό πελάτη'), name:lo.name, sub:lo.sub, extra:_wk3MoreStops(fromStr,pf._stopsL,'load')}); })()
    :`<span class="wi2-dash" title="Χωρίς εθνικό σκέλος — δεν είναι Veroia Switch">—</span>`;
  const feedR=(imp&&impVS)?(()=>{ const f2=imp.fields; const de2=_wi2Loc(f2['Delivery Summary']||'—','Παράδοση',f2._stopsD); const dIso=f2['Delivery DateTime']||'';
    return _wi2Card({date:_wi2Date(imp.id,'Delivery DateTime',dIso,dIso?_wk3D(_wiFmt(dIso)):'—','','Εθνικό σκέλος: ημ. τελικής διανομής'), name:de2.name, sub:de2.sub, extra:_wk3MoreStops(f2['Delivery Summary']||'',f2._stopsD,'del')}); })()
    :`<span class="wi2-dash" title="Χωρίς εθνικό σκέλος">—</span>`;

  // ⎙I of a truck whose return load is an import GROUP prints the whole group
  // (impact map 4/10 PR-01, P1): it printed only the member the export names,
  // so a piece joined to the group (its warehouse pickup) never reached the
  // driver's paper. Found by any member and not gated on the tiles switch —
  // what is printed must not depend on how the board draws it.
  const impPrintRow=row.importId?_wiImpGroupRowOf(row.importId):null;
  const impPrintN=impPrintRow?(impPrintRow.orderIds||[]).length:0;
  const rowCls=['wk3-row',!row.saved?'wi2-un':'',urg?'wi2-rowurg':gapCell?'wi2-gap':'',stF.delivered&&!stF.late?'wk3-done':''].filter(Boolean).join(' ');
  return `
  <div id="wi-row-${row.id}" data-row-id="${row.id}" class="${rowCls}">
    <div class="wk3-num">${isPre?'P':i+1}${isGroup?`<button class="wk3-grpb" title="Groupage ×${exps.length} — κλικ: μέλη ομάδας (βάση: το πρώτο-παραδιδόμενο)" onclick="event.stopPropagation();_wiToggleGroup(${row.id})">×${exps.length}</button>`:''}<span class="wi-sync" id="wi-sync-${row.id}"></span></div>
    <div class="wk3-feed l" title="${vsExp?'Εθνικό σκέλος προς Βέροια — φόρτωση από τον αρχικό πελάτη. Ο μεταφορέας συμπληρώνεται στο Weekly National.':'Χωρίς εθνικό σκέλος — δεν είναι Veroia Switch'}">${feedL}${vsExp?_wi2Carrier(pid):''}</div>
    <div class="wk3-leg${isGroup?' grp':''}" style="cursor:pointer" title="${isGroup?'Κλικ: το groupage στη φόρμα · δεξί κλικ: μενού':'Κλικ: άνοιγμα φόρμας παραγγελίας · δεξί κλικ: μενού'}" oncontextmenu="_wiCtx(event,${row.id})" onclick="event.stopPropagation();${isGroup?`_wiGroupOpen(${row.id})`:`_wk3Edit('${pid}')`}">${isPre?loadCard:`${loadCard}<span class="wi2-arrow">→</span>${delCard}`}</div>
    ${row.hasSplitLegs
      // Wave 3: the parent no longer executes — no assign popover, no print
      // (nothing to hand a driver for a row that is not itself moving). The
      // chip is the ONLY signal here (DESIGN K2: colour never carries meaning
      // alone) — it also names it, unlike a bare icon.
      ? `<div class="wk3-assign wi2-splitparent" title="Σπασμένο σε 2 σκέλη — η εκτέλεση ζει στα σκέλη από κάτω"><span class="wi2-splitchip">2 σκέλη</span></div>`
      : `<div class="wk3-assign" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();this.click()}" role="button" tabindex="0" onclick="event.stopPropagation();_wiOpenPopover(event,${row.id})">
      ${isGroup
        ?`<button class="wk3-prt l" title="Εκτύπωση ομάδας — ${exps.length} έγγραφα σε ένα πακέτο" onclick="event.stopPropagation();_wiPrintGroup(${row.id})">⎙</button>`
        :`<button class="wk3-prt l" title="Εκτύπωση εντολής (export) — δεξί κλικ: κοινή χρήση" data-shq="${printSheetQuery(row.orderIds[0],'export',!!(row.partnerId||row.partnerLabel))}" data-shtitle="Εντολή εξαγωγής — W${WINTL.week}" onclick="event.stopPropagation();_wiPrint(${row.id},'export')">⎙</button>`}
      ${pill}
      ${impPrintN>1
        ?`<button class="wk3-prt r" title="Εκτύπωση ομάδας (import) — ${impPrintN} έγγραφα" data-shq="${_wiImpGroupPrintQuery(impPrintRow)}" data-shtitle="Εντολές εισαγωγής (ομάδα) — W${WINTL.week}" onclick="event.stopPropagation();_wiPrintImpGroup(${impPrintRow.id})">⎙<sup>I</sup></button>`
        :row.importId?`<button class="wk3-prt r" title="Εκτύπωση εντολής (import) — δεξί κλικ: κοινή χρήση" data-shq="${printSheetQuery(row.importId,'import',!!(row.partnerId||row.partnerLabel))}" data-shtitle="Εντολή εισαγωγής — W${WINTL.week}" onclick="event.stopPropagation();_wiPrint(${row.id},'import')">⎙<sup>I</sup></button>`:''}
    </div>`}
    <div class="wk3-leg imp${gapCell?' gap':''}${parCell?' bgap':''}" id="wi-ci-${row.id}"
         ${imp?`style="cursor:pointer" title="Κλικ: φόρμα εισαγωγής · δεξί κλικ: μενού εισαγωγής (ρότα, εκτύπωση)" oncontextmenu="_wiMatchedImpCtx(event,${row.id})"`:''}
         onclick="event.stopPropagation();${imp?`_wk3Edit('${row.importId}')`:parCell?``:`_wiNewImport(${row.id})`}"
         ondragover="event.preventDefault();document.getElementById('wi-ci-${row.id}').classList.add('dh')"
         ondragleave="document.getElementById('wi-ci-${row.id}').classList.remove('dh')"
         ondrop="event.stopPropagation();_wiDropOnRow(event,${row.id})">${impInner}</div>
    <div class="wk3-feed r" title="${(imp&&impVS)?'Εθνική διανομή από Βέροια — τελικός προορισμός. Ο μεταφορέας συμπληρώνεται στο Weekly National.':'Χωρίς εθνικό σκέλος'}">${feedR}${(typeof impVS2!=="undefined"?impVS2:(imp&&impVS))?_wi2Carrier(imp.id):''}</div>
  </div>`;
}

/* ── PANEL HTML ────────────────────────────────────────────────────── */

/* ── DROPDOWN ──────────────────────────────────────────────────────── */

// Global click handler for dropdown options
document.addEventListener('click',e=>{
  const o=e.target.closest('.wi-sdo');
  if(o){
    const l=o.closest('.wi-sdl');if(!l) return;
    _wiSdP(l.id.replace('wsd-l-',''),o.dataset.id,o.dataset.lbl||o.textContent.trim());
    e.stopPropagation();return;
  }
  if(!e.target.closest('.wi-sd'))
    document.querySelectorAll('.wi-sdl').forEach(el=>el.style.display='none');
});

function _wiSdO(uid){
  document.querySelectorAll('.wi-sdl').forEach(el=>{
    if(el.id!=='wsd-l-'+uid) el.style.display='none';
  });
  const inp=document.querySelector(`#wsd-${uid} .wi-sdi`);
  const lst=document.getElementById('wsd-l-'+uid);
  if(!inp||!lst) return;
  const r=inp.getBoundingClientRect();
  // Popover lists carry an availability line per option (frame 189:769) —
  // they need room to read it; the row-panel lists keep the input width.
  const wide=uid.includes('_p_');
  const w=Math.min(wide?Math.max(r.width,440):Math.max(r.width,190), window.innerWidth-r.left-12);
  Object.assign(lst.style,{
    display:'block',
    left:`${r.left}px`,
    top:`${r.bottom+2}px`,
    width:`${w}px`,
  });
  lst.querySelectorAll('.wi-sdo').forEach(el=>el.style.display='');
}
function _wiSdF(uid,q){
  const lst=document.getElementById('wsd-l-'+uid);
  if(!lst||lst.style.display==='none') _wiSdO(uid);
  // T33: truck and trailer fields (tk_, tl_; Weekly Διεθνών and Εθνικών) match like
  // every other plate picker: Greek look-alike letters, spaces and dashes ignored
  // (_fhPlateNorm, core/form-helpers.js). Drivers and partners keep the plain match.
  const px=uid.split('_')[0];
  const norm=(px==='tk'||px==='tl')&&typeof _fhPlateNorm==='function'?_fhPlateNorm:(s=>String(s).toLowerCase());
  const ql=norm(q);
  // C1.1 (15/11): emptying a popover box removes that pick — the hidden id used
  // to stay, so a trailer or a driver could not be taken off by emptying it.
  if(uid.includes('_p_')&&!String(q).trim()){ const v=document.getElementById('wsd-v-'+uid); if(v) v.value=''; }
  lst.querySelectorAll('.wi-sdo').forEach(el=>{
    el.style.display=norm(el.dataset.lbl||el.textContent).includes(ql)?'':'none';
  });
}
function _wiSdP(uid,recId,label){
  const v=document.getElementById('wsd-v-'+uid);if(v) v.value=recId;
  const i=document.querySelector(`#wsd-${uid} .wi-sdi`);if(i) i.value=label;
  const l=document.getElementById('wsd-l-'+uid);if(l) l.style.display='none';
  const parts=uid.split('_'),px=parts[0],rowId=parseInt(parts[parts.length-1]);
  const fm={tk:'truckId',   tl:'trailerId',   dr:'driverId',   pt:'partnerId'};
  const lm={tk:'truckLabel',tl:'trailerLabel',dr:'driverLabel',pt:'partnerLabel'};
  // The assignment popover (uid «tk_p_7»): a pick stays IN the popover until
  // «Αποθήκευση» (C1.2, 15/11). It used to write the row at once, so closing
  // with ✕ left the board showing a truck the table never got, and a match
  // dropped afterwards copied that unsaved truck onto the import.
  // Own fleet and partner are two sides of one choice (the save sends the
  // other side empty): a pick on one side empties the other (C1.1), else a
  // truck picked on a partner row was saved as the partner again.
  if(uid.includes('_p_')&&!isNaN(rowId)){
    const clear=px==='pt'?['tk','tl','dr']:['pt'];
    if(fm[px]) clear.forEach(c=>{
      const u=`${c}_p_${rowId}`;
      const hv=document.getElementById('wsd-v-'+u); if(hv) hv.value='';
      const hi=document.querySelector(`#wsd-${u} .wi-sdi`); if(hi) hi.value='';
    });
    if(px==='tk'||px==='dr'||px==='pt') _wi2PopWarn(rowId);
    return;
  }
  if(fm[px]&&!isNaN(rowId)){
    _wiField(rowId,fm[px],recId);
    _wiField(rowId,lm[px],label);
    if(px==='tk'||px==='dr') _wi2PopWarn(rowId);
  }
}
// The popover's current picks (hidden id + shown label) over the saved row:
// the same-day warning and the save read the popover, never a half-edited row.
function _wiPopPicks(rowId){
  const out={};
  [['tk','truckId','truckLabel'],['tl','trailerId','trailerLabel'],['dr','driverId','driverLabel'],['pt','partnerId','partnerLabel']].forEach(([p,f,l])=>{
    const uid=`${p}_p_${rowId}`;
    const hv=document.getElementById(`wsd-v-${uid}`);
    if(!hv) return;   // no such box on screen: the row's value stands
    out[f]=hv.value||null;
    out[l]=hv.value?(document.querySelector(`#wsd-${uid} .wi-sdi`)?.value||''):'';
  });
  return out;
}
// Inline same-day warning (frame 189:811): shown the moment a truck/driver is
// picked — the save still asks for the T1 confirm; this only removes the surprise.
function _wi2PopWarn(rowId){
  const row0=WINTL.rows.find(r=>r.id===rowId);
  const el=document.getElementById('wi2-pop-warn-'+rowId); if(!row0||!el) return;
  const row={...row0,..._wiPopPicks(rowId)};
  const c=(!row.partnerId&&(row.truckId||row.driverId))?_wiSameDayConflict(row):null;
  el.classList.toggle('on',!!c);
  el.querySelector('span').textContent=c?c+' — η αποθήκευση θα ζητήσει επιβεβαίωση.':'';
}

/* ── STATE ─────────────────────────────────────────────────────────── */
function _wiField(rowId,field,val){
  const row=WINTL.rows.find(r=>r.id===rowId);
  if(row) row[field]=val;
}
function _wiRepaintRow(rowId){
  if(_wiV2Active()) return WIV2.repaintRow(rowId);
  const el=document.getElementById('wi-row-'+rowId);
  const row=WINTL.rows.find(r=>r.id===rowId);
  if(!el||!row){_wiPaint();return;}
  // Keep the visible row number (assigned per day in _wiAllRowsHTML), not the
  // position in WINTL.rows.
  const no=parseInt(WINTL._rowNo?.[row.orderIds[0]],10);
  el.outerHTML=_wiRowHTML(row,isNaN(no)?0:no-1);
  requestAnimationFrame(_wi2Balance); // the fresh row's names need their fit pass too
}

/* ── DRAG & DROP ───────────────────────────────────────────────────── */
window._wiDragging=null;
// The dragged import travels IN the drag itself (8/10, rig S9). Before, only
// window._wiDragging carried it, and that was cleared on a successful drop
// alone: a drop on a group tile or an import row left it set, and a later
// TILE drag onto an empty import cell silently matched that stale import —
// and copied the truck onto it. A drop whose data has no import id is not an
// import drag (a tile reorder, a file, text) and is ignored. _wiDragging stays
// for the edge auto-scroll below, cleared on every dragend.
const WI_DND_IMP='application/x-wi-import';
function _wiDragImpId(e){ try{ return (e&&e.dataTransfer&&e.dataTransfer.getData(WI_DND_IMP))||''; }catch(_){ return ''; } }
function _wiImpDragEnd(){
  window._wiDragging=null;
  if(window._wiDragEl){ try{ window._wiDragEl.style.opacity=''; }catch(_){} window._wiDragEl=null; }
  document.querySelectorAll('.wk3-leg.imp.dh,.wi2-piz.dh').forEach(el=>el.classList.remove('dh'));
}

// Drag from import ROWS (new — replaces shelf drag). Item 3 (owner 9/9): the
// optional `allowMatched` lets the whole-group grip inside a MATCHED export
// row's import pill (_wiRowHTML's gLoad) start this same drag on an
// already-matched lead. The guard below still applies to every other caller
// — a standalone import row never renders once matched (_wiBuildRows/
// _wiImpRowHTML's `showImps` filter drops it), so nothing else could
// legitimately hit the matched branch — but the grip's entire purpose is
// moving an already-matched group to a different export.
function _wiImpDragStart(e,impId,allowMatched){
  if(_wiBlockReadOnly()){ e.preventDefault(); return; }
  // Block drag if import is already matched to an export
  const imp=WINTL.rows.find(r=>r.type==='import'&&r.orderId===impId);
  if(imp&&_wiLotHeld(imp)){
    e.preventDefault();
    toast('Η παρτίδα πάει στην αποθήκη — δεν ταιριάζεται','warn');
    return;
  }
  if(imp&&imp.matchedTo&&!allowMatched){
    e.preventDefault();
    toast('Αφαίρεσε πρώτα το ταίριασμα της εισαγωγής','warn');
    return;
  }
  window._wiDragging=impId;
  try{ e.dataTransfer.setData(WI_DND_IMP,impId); }catch(_){}
  e.dataTransfer.effectAllowed='move';
  // Faded while dragged, restored on dragend (_wiImpDragEnd). The old reset ran
  // in a setTimeout that read e.currentTarget — null once the event is over —
  // so the row stayed faded until a repaint; unseen while every refusal
  // reloaded the week, a dimmed «ghost» row once refusals stopped reloading (8/10).
  const el=e.currentTarget; if(el&&el.style){ el.style.opacity='0.5'; window._wiDragEl=el; }
}

// Legacy compat (shelf chips no longer exist but keep for safety)
function _wiDragStart(e,impId){
  window._wiDragging=impId;
  try{ e.dataTransfer.setData(WI_DND_IMP,impId); }catch(_){}
  e.dataTransfer.effectAllowed='move';
}

// Unmatch an import
async function _wiUnmatch(impId){
  // Find export row that has this import
  const expRow=WINTL.rows.find(r=>r.type==='export'&&r.importId===impId);
  if(!expRow) return;
  await _wiUnmatchRow(expRow.id);
}
// Every USER unmatch («×», «Αφαίρεση ταιριάσματος») comes here (impact map 4/10
// B-07). _wiRemoveImport keeps each member's Group ID, so a PIECE in the load
// stayed glued to its group with no truck: not joinable, not deletable,
// counted «χωρίς ταίριασμα». A piece now leaves the group
// too and returns to stock — said in the confirm, before any write. The rest
// is _wiRemoveImport unchanged (leg first, vehicle second), and the group that
// stays is left as «Ακύρωση groupage» leaves it (_wiSyncGroupResidue: a lone
// survivor is not a group). The whole-group drag onto another export
// (_wiSaveImportMatch) calls _wiRemoveImport directly: there the piece rides
// on with its group.
async function _wiUnmatchRow(rowId){
  const row=WINTL.rows.find(r=>r.id===rowId);
  const pcs=(row&&row.importId)?_wiPieceIn([row.importId]).filter(id=>!WI_EXECUTING.includes(_wiRecOf(id)?.fields?.['Status'])):[];
  if(!pcs.length) return _wiRemoveImport(rowId);
  const one=pcs.length===1;
  const lbl=pcs.map(id=>{ const f=_wiRecOf(id).fields; return `${OrdersStock.lotNumLabel(f)} (${+(f['Total Pallets']||0)}p)`; }).join(', ');
  if(!(await confirmAction(`Αφαίρεση ταιριάσματος — η εισαγωγή φεύγει από το φορτηγό.\n\n${one?'Το κομμάτι της παρτίδας':'Τα κομμάτια των παρτίδων'} ${lbl} ${one?'βγαίνει':'βγαίνουν'} και από την ομάδα και ${one?'επιστρέφει':'επιστρέφουν'} στο απόθεμα — χωρίς φορτηγό, με όλα τα στοιχεία.`,
    {title:'Αφαίρεση ταιριάσματος',confirmLabel:'Αφαίρεση'}))) return;
  const grp=_wiImpGroupRowOf(row.importId), expOid=row.orderIds[0], impId=row.importId;
  try{
    if((await _wiRemoveImport(rowId))===null) return;   // T195: refused before any write, the pieces stay as they are
    let exp=null; try{ exp=await atGetOne(TABLES.ORDERS,expOid); }catch(e){ exp=null; }
    if(exp&&String(exp.fields?.['Matched Import ID']||'')===impId) return;   // the unmatch failed: its own ⚠ says so
    const left=[], kept=[];
    for(const pid of pcs){
      let f=null; try{ f=(await atGetOne(TABLES.ORDERS,pid))?.fields||null; }catch(e){ f=null; }
      if(!f){ kept.push(pid+': δεν διαβάστηκε'); continue; }
      // Still on a vehicle = _wiRemoveImport kept it (moving, or its leg could
      // not leave): it stays with its group — never a piece on a truck with no group.
      if(getLinkedId(f['Truck'])||getLinkedId(f['Partner'])){ kept.push(pid+': κρατά όχημα'); continue; }
      if(!String(f['Group ID']||'').trim()){ left.push(pid); continue; }
      try{
        const res=await atSafePatch(TABLES.ORDERS,pid,{'Group ID':null});   // null, never '' (see _wiGroupPatch)
        if(res?.error) throw new Error(res.error.message||res.error.type);
        if(String(res?.fields?.['Group ID']||'')) throw new Error('δεν επιβεβαιώθηκε στην ανάγνωση');
        const c=_wiRecOf(pid); if(c) c.fields['Group ID']=null;
        left.push(pid);
      }catch(e){ kept.push(pid+': '+((e&&e.message)||e)); }
    }
    if(left.length) await _wiClearSeqOf(left);   // no group = no place in a load (16/11)
    if(grp&&left.length){
      grp.orderIds=(grp.orderIds||[grp.orderId]).filter(id=>!left.includes(id));
      if(left.includes(grp.orderId)) grp.orderId=grp.orderIds[0];
      if(grp.orderIds.length&&!(await _wiSyncGroupResidue(grp)))
        reportError('Τα κομμάτια επέστρεψαν στο απόθεμα αλλά η ομάδα που έμεινε ΔΕΝ ενημερώθηκε πλήρως στη βάση — έλεγξε χειροκίνητα',null);
    }
    if(kept.length) reportError('Το ταίριασμα αφαιρέθηκε αλλά κομμάτι ΔΕΝ επέστρεψε στο απόθεμα — έλεγξε χειροκίνητα: '+_wiErrList(kept),kept);
  }finally{ _wiNoUndo(); }   // B-13: one unmatch, not one revertible PATCH
  _wiStockLoad();
  await renderWeeklyIntl();
}

// Κενό κουτί εισαγωγής → νέα παραγγελία εισαγωγής, ήδη δεμένη με το export που
// την άνοιξε (owner 3/9). Δεν γράφεται τίποτα εδώ: κρατάμε ΠΟΙΟ export περιμένει
// και το ταίριασμα εκτελείται μόνο αν η φόρμα όντως δημιουργήσει εγγραφή.
function _wiNewImport(rowId){
  const row=WINTL.rows.find(r=>r.id===rowId);
  if(!row) return;
  if(row.importId){ toast('Η γραμμή έχει ήδη ταιριασμένη εισαγωγή','warn'); return; }
  if(typeof openIntlEditWith!=='function'){ toast('Η φόρμα παραγγελίας δεν είναι διαθέσιμη','warn'); return; }
  window._wiPendingMatch={rowId,at:Date.now()};
  openIntlEditWith(null,{Type:'International',Direction:'Import'});
}

// Καλείται από το orders_intl ΜΟΝΟ μετά από επιτυχή δημιουργία. Τρεις φύλακες,
// γιατί η φόρμα μπορεί να ακυρωθεί και να δημιουργηθεί άσχετη παραγγελία μετά:
// σωστή κατεύθυνση, ίδια σελίδα, και το export να μην έχει προλάβει να ταιριάξει.
async function _wiConsumePendingMatch(newId,fields){
  const p=window._wiPendingMatch; window._wiPendingMatch=null;
  if(!p||!newId) return;
  if((fields||{})['Direction']!=='Import') return;
  if(typeof currentPage!=='undefined'&&currentPage!=='weekly_intl') return;
  if(Date.now()-p.at>30*60*1000) return;
  const row=WINTL.rows.find(r=>r.id===p.rowId);
  if(!row||row.importId) return;
  await _wiSaveImportMatch(p.rowId,newId);
}

// Fullscreen on #content only (owner 4/9): the browser hides sidebar/topbar for
// us, Esc exits natively. No layout of our own to maintain.
function _wiFullscreen(){
  // v4 keeps its week tabs and «Προβολή ▾» (with «Έξοδος») in the app's top
  // bar, outside #content: full screen takes .main, bar included (11/10).
  const el=document.querySelector('.wk3.wi2 .wk3-sheet')||(_wiV2Active()&&document.querySelector('.main'))||document.getElementById('content')||document.documentElement;
  if(document.fullscreenElement){ document.exitFullscreen?.(); return; }
  (el.requestFullscreen||el.webkitRequestFullscreen)?.call(el);
}
document.addEventListener('fullscreenchange',()=>{
  const b=document.getElementById('wi-fs'); if(b) b.textContent=document.fullscreenElement?'Έξοδος':'Πλήρης οθόνη';
  document.body.classList.toggle('wi-fs',!!document.fullscreenElement);
});

// Print import
function _wiPrintImp(impId, hasPartner){
  printOrderSheet(impId, 'import', !!hasPartner);
}

// Drop on compact row import cell → auto-save
async function _wiDropOnRow(e,rowId){
  e.preventDefault();
  document.getElementById('wi-ci-'+rowId)?.classList.remove('dh');
  await _wiDropImport(e,rowId);
}

// Drop on panel drop zone → auto-save
async function _wiDropOnPanel(e,rowId){
  e.preventDefault();
  document.getElementById('wi-piz-'+rowId)?.classList.remove('dh');
  await _wiDropImport(e,rowId);
}

// One decision for every drop of an import on a truck (its import cell, a
// group tile in it, the assign popover's drop zone). An empty cell is a MATCH
// (_wiSaveImportMatch, unchanged); a cell that already holds a load is a JOIN
// (_wiImpJoin) — before 8/10 that hit the export's lock: a refusal and a
// full-week reload, and no other way existed to add a 2nd/3rd import to a
// truck's load (Παντελής 8/10). An import row as the target (a tile of a free
// import group) joins that load. The id is read FIRST: the drag's data is
// readable only while the drop event is being dispatched.
async function _wiDropImport(e,rowId){
  const impId=_wiDragImpId(e);
  window._wiDragging=null;
  if(!impId) return;
  let row=WINTL.rows.find(r=>r.id===rowId); if(!row) return;
  if(row.type==='import'&&row.matchedTo){
    // A matched group's tile: the load is the export's (its row is the pair's).
    row=WINTL.rows.find(r=>r.type==='export'&&r.importId&&(row.orderIds||[row.orderId]).includes(r.importId))||row;
  }
  if(row.type==='export'&&!row.importId) return _wiSaveImportMatch(row.id,impId);
  const loadOid=row.type==='export'?row.importId:row.orderId;
  return _wiImpJoin(loadOid,row.type==='export'?row.orderIds[0]:null,impId);
}

// GI- group resolution (owner 8/9 defect: GI-MTRB928Y, orders 307+308 — a
// match/rematch/unmatch left one live member cleared while the other was
// assigned, audit_log 14:10:21–31 UTC). A GI- import group collapses to ONE
// row/ONE draggable id in _wiBuildRows (the lead, sorted by Loading
// DateTime) — matching or clearing by that single id only ever touched the
// lead; a sibling kept its old assignment while the board showed the whole
// group as matched/cleared. Resolves from the SERVER by Group ID (not
// WINTL.rows) so a sibling outside this week's loaded range is still
// reached — same pattern _wiSaveFromPopover's GI- propagation already uses
// below. Returns members SORTED by Loading DateTime (members[0] === lead); a
// non-GI order, or a lookup failure, degrades to a single-member group of
// itself — a failure here must never silently widen OR silently narrow who
// gets written.
// Execution beats planning (dispatcher 9/9, order 308): 17 s after Daily Ops
// stamped both loading stops and set In Transit, an unmatch on this board
// pushed the GI- group's members back to Pending with no vehicle — the loaded
// order reappeared as «εκκρεμής φόρτωση» with both legs ticked. The board
// writes the PLAN (vehicle + Pending/Assigned); In Transit / Delivered is a
// fact from the field and no row change may rewrite it. Always asks the
// database, never WINTL's cache — the cache is exactly what was stale in the
// 17-second case. A failed read counts as planning (old behaviour) and is
// logged, so a transient error never silently blocks an unmatch.
// GI- member order (dispatcher 9/9, 307/308): the board and every group
// lookup used to sort members by Loading DateTime ALONE, so two members
// loading the same day came back in fetch order — a different "lead" on every
// render. The export's Matched Import ID names one member; when the lead
// flipped to the other one the group rendered as a standalone row with its own
// vehicle while the export still showed it matched («έμεινε μόνο του με
// ανάθεση»). Order is the Group ID suffix (stop order, written by the segment
// drag), then Loading DateTime, then id — never fetch order.
// The rule itself is WI4.giSortRecs (core/wi4-logic.js): WI4.boardRows picks an
// import group's lead with it too (owner 2/11, one source with «Εβδομάδα»).
function _wiGiSortRecs(recs){
  return WI4.giSortRecs(recs);
}
const WI_EXECUTING=['In Transit','Delivered'];
// null = the read failed (status unknown) — callers must not act on it as if
// it were a real status; _wiExecutingLive treats it as planning (unchanged).
async function _wiStatusLive(oid){
  try{ const r=await atGetOne(TABLES.ORDERS,oid); return String(r?.fields?.['Status']||''); }
  catch(e){ if(typeof logError==='function') logError(e,'_wiStatusLive: status read failed — treated as planning'); return null; }
}
async function _wiExecutingLive(oid){
  return WI_EXECUTING.includes(await _wiStatusLive(oid));
}
// «Η ανάθεση δεν κλειδώνει ποτέ» (owner 4/10/2026, also for International):
// WI_EXECUTING is no longer a refusal anywhere in the assignment paths below
// (_wiSaveFromPopover, _wiClear, _wiCancelGroupMember) — it only decides
// whether the ONE confirm of the action has to say what happens downstream.
// Why that text is true: DB trigger rt_sync_from_order copies an order's
// vehicle onto its round trip (closed ones too) and every sibling leg, and
// dl_sync_from_rt moves the payroll line to the new driver, or soft-deletes it
// (needs_review when amounts exist) for a partner/no vehicle. One live read per
// order → {id, st, f}; st null = the read failed, treated as planning exactly
// like _wiStatusLive (never as executing).
async function _wiLiveOrders(ids){
  const out=[];
  for(const id of ids){
    try{ const r=await atGetOne(TABLES.ORDERS,id); out.push({id,st:String(r?.fields?.['Status']||''),f:r?.fields||{}}); }
    catch(e){ if(typeof logError==='function') logError(e,'_wiLiveOrders: status read failed — treated as planning'); out.push({id,st:null,f:{}}); }
  }
  return out;
}
// A partner fee on any of these records: the save or the clear is about to remove it, and says so.
const WI_FEE_GONE=' · το κόμιστρο του συνεργάτη σβήστηκε';
const WI_FEE_KEPT=' · το κόμιστρο του συνεργάτη έμεινε, έλεγξέ το';
function _wiHadFee(recs){ return recs.some(r=>Number(r?.fields?.['Partner Rate'])>0); }
// One message for the three actions, so the warning cannot drift between them
// (αρχή 3). `what` = the action in one line; the list names every executing
// order the action touches (ONE confirm per user action, not per order).
// `closedOk` (review 4/10, M1): the «ακόμη και σε κλειστό δρομολόγιο» promise
// is only made where the action really goes through on a closed trip — the
// save (no leg leaves) and a clear whose trips are cleared whole (legs stay).
// Where a leg has to leave a trip that keeps other orders, the Worker refuses
// it on a closed/complete trip (409, canRemoveLeg), so the text says that.
function _wiExecConfirmText(execs,what,closedOk){
  const lines=execs.map(x=>{
    const dir=x.f['Direction']==='Import'?'εισαγωγή':'εξαγωγή';
    return '• '+_wiOrdTxt({id:x.id,fields:x.f})+' ('+dir+') — '+(x.st==='Delivered'?'παραδόθηκε':'σε μεταφορά');
  });
  return what+'\n\n'+lines.join('\n')
    +(closedOk
      ?'\n\nΤι γίνεται: μεταφέρεται/σβήνει δρομολόγιο + μισθοδοσία, ακόμη και σε κλειστό δρομολόγιο.'
      :'\n\nΤι γίνεται: μεταφέρεται/σβήνει δρομολόγιο + μισθοδοσία. Αφαίρεση παραγγελίας από ΚΛΕΙΣΤΟ δρομολόγιο που έχει κι άλλες παραγγελίες δεν επιτρέπεται — σταματά χωρίς αλλαγές.')
    +'\nΗ κατάσταση (Status) αυτών των παραγγελιών δεν αλλάζει.';
}
// Assignment saves keep the vehicle change (a corrected truck) but never the
// Status regression to Assigned for an executing order.
async function _wiPlanPatch(oid,fields){
  if(!('Status' in fields)) return fields;
  if(!(await _wiExecutingLive(oid))) return fields;
  const {Status,...rest}=fields; return rest;
}
// A board row's orders in the order of their load: the Group ID list, else the day (_wiGiSortRecs for an import load,
// _wiGrpOrder for an export one). Ids the board does not hold stay at the end, as they came.
function _wiLoadOrderIds(type,ids){
  const cache=type==='import'?WINTL.data.imports:WINTL.data.exports;
  const recs=(ids||[]).map(id=>cache.find(r=>r.id===id)).filter(Boolean);
  const ord=(type==='import'?_wiGiSortRecs(recs):_wiGrpOrder(recs)).map(r=>r.id);
  return ord.concat((ids||[]).filter(id=>!ord.includes(id)));
}
// One partner fee per truck (owner 15/11, decision 4): the fee and its partner row go on ONE member of a load, the
// first in its order. On every member, ct_v_rt_costs (one partner row per order) counted the truck's fee once per
// order. The others get the partner without a fee, as the order form does for a new member.
// The member that already holds a fee keeps it (code review 16/11): a reorder must not move the fee to a second
// member while the first keeps its own. The row shows that same member's fee (_wiBuildRows).
function _wiRateMemberId(row){
  if((row.orderIds||[]).length<2) return (row.orderIds||[])[0];
  const cache=row.type==='import'?WINTL.data.imports:WINTL.data.exports;
  const ids=_wiLoadOrderIds(row.type,row.orderIds);
  // a cancelled member is not on the truck: never the one that carries its fee
  const live=ids.filter(id=>cache.find(r=>r.id===id)?.fields?.['Status']!=='Cancelled');
  return live.find(id=>cache.find(r=>r.id===id)?.fields?.['Partner Rate'])||live[0]||ids[0]||row.orderIds[0];
}
async function _wiGiGroup(impId, knownRec, withCancelled){
  let gid='';
  try{
    const rec = knownRec || await atGetOne(TABLES.ORDERS, impId);
    gid = rec?.fields?.['Group ID'] || '';
  }catch(e){ gid=''; }
  if(gid.indexOf('GI-')!==0) return { lead: impId, members: [impId] };
  try{
    // by the BASE of the Group ID (core/load-group.js, 16/11): a groupage save that stopped half-way leaves some
    // members with the base only, and they are the same load
    const sibs = await LoadGroup.readMembers(gid, true, !!withCancelled);
    if(!sibs.length) return { lead: impId, members: [impId] };
    const sorted=_wiGiSortRecs(sibs);
    return { lead: sorted[0].id, members: sorted.map(s=>s.id) };
  }catch(e){
    if (typeof logError === 'function') logError(e, '_wiGiGroup: sibling lookup failed (single-member fallback)');
    return { lead: impId, members: [impId] };
  }
}

// Auto-save import match directly to ORDERS record
async function _wiSaveImportMatch(rowId,impId){
  if(_wiBlockReadOnly()) return; // defense in depth — dragstart already blocks for a view-only role
  const row=WINTL.rows.find(r=>r.id===rowId);if(!row) return;
  const oid0=(row.orderIds&&row.orderIds[0])||row.orderId;   // the slot's order, at the start (P1, _wiSync)
  // The one funnel of every match (drag, panel drop, new import, stock join):
  // a lot travels to its warehouse, never with a truck's return load — on
  // either side of the pair (stock plan §6.7).
  const impRow0=WINTL.rows.find(r=>r.type==='import'&&(r.orderIds||[r.orderId]).includes(impId));
  if(_wiLotHeld(row)||(impRow0&&_wiLotHeld(impRow0))){ _wiRefuse('Η παρτίδα πάει στην αποθήκη — δεν ταιριάζεται','match refused'); return; }

  // Lock check: verify import is still unmatched on server
  let importRec=null;
  try {
    importRec = await atGetOne(TABLES.ORDERS, impId);
    const existingMatch = importRec.fields?.['Matched Export ID'] || importRec.fields?.['Matched Import ID'];
    if (existingMatch) {
      // 8/10 (RC1): reload ONLY when the board did not know — a reload of a
      // board that already shows the conflict changes nothing on screen but
      // puts the week behind the spinner. Logged either way (αρχή 1).
      const shown=!!(impRow0&&impRow0.matchedTo);
      _wiRefuse(shown?'Η εισαγωγή είναι ήδη ταιριασμένη — πρώτα «Αφαίρεση ταιριάσματος»':'Η εισαγωγή ταιριάστηκε στο μεταξύ από άλλον χρήστη — ανανέωση…', shown?'match refused':'match race');
      if(!shown) await renderWeeklyIntl();
      return;
    }
  } catch(e) {
    // Best-effort lock check: if it fails we deliberately proceed (the real
    // conflict guard is the optimistic-lock on save). Track it so a pattern of
    // lock-check failures is visible, but do NOT block the match.
    if (typeof logError === 'function') logError(e, '_wiSaveImportMatch: import lock check (proceeding)');
    else console.warn('Import lock check failed, proceeding:', e.message);
  }

  // GI- group resolution (owner 8/9 defect item 1): impId is always the
  // group's lead already (the one draggable id _wiImpRowHTML exposes for a
  // collapsed row), but resolved from the server rather than trusted blindly
  // — a lookup failure degrades to matching/inheriting onto impId alone,
  // never silently onto a wider or narrower set than the server confirms.
  const giGroup = await _wiGiGroup(impId, importRec);
  const matchImpId = giGroup.lead;
  // T195 (27/11): the import-side lock check above reads a field the Worker does not serve («Matched Export ID»;
  // an import holds no pointer to its export), so a second export could match an import that already rode with
  // another (#700 and #759 both on #770, 19/11; #620 and #621 on #598, 30/10). The exports are asked instead.
  // Exports of this row (a groupage row) and of the row the grip moves the import FROM are the board's own.
  {
    const own=new Set([...(row.orderIds||[row.orderId])]);
    const ids=[...new Set([impId,...(giGroup.members||[])])];
    // by membership: an export's pointer may name any member of the group, not only the lead the grip drags
    const fromRow=WINTL.rows.find(r=>r.type==='export'&&r.id!==rowId&&r.importId&&ids.includes(r.importId));
    if(fromRow) (fromRow.orderIds||[fromRow.orderId]).forEach(id=>own.add(id));
    let pts=null;
    try{ pts=await atGetAll(TABLES.ORDERS,{filterByFormula:ids.length>1?`OR(${ids.map(id=>`{Matched Import ID}='${id}'`).join(',')})`:`{Matched Import ID}='${ids[0]}'`,fields:['Matched Import ID','Order No']},false); }catch(e){ pts=null; }
    if(!pts){ _wiRefuse('Δεν διαβάστηκε αν η εισαγωγή είναι ήδη ταιριασμένη — δεν άλλαξε τίποτα· δοκίμασε ξανά','match refused'); return; }
    const foreign=pts.filter(p=>!own.has(p.id));
    if(foreign.length){
      _wiRefuse('Η εισαγωγή είναι ήδη ταιριασμένη με άλλη εξαγωγή (#'+foreign.map(p=>p.fields?.['Order No']||p.id).join(', #')+') — πρώτα «Αφαίρεση ταιριάσματος» εκεί','match race');
      // reload only when the board does not show that export with this import (RC1 8/10: no spinner for nothing)
      const shown=WINTL.rows.some(r=>r.type==='export'&&r.importId&&ids.includes(r.importId)&&(r.orderIds||[r.orderId]).some(id=>foreign.some(p=>p.id===id)));
      if(!shown) await renderWeeklyIntl();
      return;
    }
  }
  // Φ1: a piece never rides a partner (WI_PIECE_OWN_ONLY, B-05) — a loose
  // piece or a group holding one dropped on a partner export, before any write.
  if(row.partnerId&&(_wiPieceIn([impId,...giGroup.members]).length||(importRec&&_wiIsPiece(importRec.fields)))){
    _wiRefuse(WI_PIECE_OWN_ONLY,'match refused'); return;
  }

  // Lock check: verify export doesn't already have a matched import on server
  let expMatchRead;   // the export's match as this read saw it (undefined = not read)
  let sameGiGroup = false;   // the server's match names this same GI group (read below)
  try {
    const exportRec = await atGetOne(TABLES.ORDERS, row.orderIds[0]);
    const existingExpMatch = exportRec.fields?.['Matched Import ID'];
    expMatchRead = existingExpMatch || null;
    // A link to an import that no longer exists (deleted) is not a match.
    // Migration 023 releases such links in the base; this is the screen's own
    // guard for a stale read (owner 7/9: «έχει ήδη ταιριασμένη εισαγωγή» on a
    // ghost blocked every new import for that export). Unknown = keep blocking.
    let ghostMatch = false;
    // Re-match within the SAME GI- group (owner 8/9 defect item 2): the
    // group's lead can differ across reloads (fetch-order tie on identical
    // Loading DateTime), so the id an export already points at and the id a
    // fresh drag now carries can legitimately both name the SAME group. That
    // must be a no-op re-confirmation, not a foreign-hijack block — blocking
    // it forces the dispatcher through an explicit unmatch+rematch, which is
    // exactly the two-step sequence that stripped a live sibling's assignment
    // on 8/9 (GI-MTRB928Y/307+308, audit_log 14:10:21–31 UTC).
    if (existingExpMatch && existingExpMatch !== matchImpId) {
      try {
        const existingImpRec = await atGetOne(TABLES.ORDERS, existingExpMatch);
        ghostMatch = !existingImpRec;
        if (existingImpRec) {
          const oldGid = existingImpRec.fields?.['Group ID'] || '';
          sameGiGroup = !!oldGid && oldGid.indexOf('GI-') === 0 && LoadGroup.sameLoad(oldGid, importRec?.fields?.['Group ID']);
        }
      } catch (_) { ghostMatch = false; }
    }
    if (existingExpMatch && existingExpMatch !== matchImpId && !ghostMatch && !sameGiGroup) {
      // 8/10 (RC1, Παντελής): this refusal reloaded the whole week behind
      // «Φόρτωση εβδομάδας N…» even when the board showed the export's load —
      // and a stalled read then held that spinner for ever. A drop on a cell
      // that shows a load is a JOIN now (_wiDropImport) and never gets here;
      // what still does is a real race (the server has a match the board does
      // not show), the one case a reload fixes.
      const load=row.importId?_wiImpGroupRowOf(row.importId):null;
      const shown=!!load&&(load.orderIds||[load.orderId]).includes(existingExpMatch);
      _wiRefuse(shown
        ? `Η εξαγωγή έχει ήδη ${_wiJoinLoadLbl(row,_wiLoadRecs(load))} — σύρε την εισαγωγή πάνω στο φορτίο για ένταξη`
        : 'Η εξαγωγή ταιριάστηκε στο μεταξύ με άλλη εισαγωγή (άλλος χρήστης) — ανανέωση…', shown?'match refused':'match race');
      if(!shown) await renderWeeklyIntl();
      return;
    }
  } catch(e) {
    // Same best-effort policy as the import lock check above: track, don't block.
    if (typeof logError === 'function') logError(e, '_wiSaveImportMatch: export lock check (proceeding)');
    else console.warn('Export lock check failed, proceeding:', e.message);
  }

  // Item 3 (owner 9/9): the whole-group grip lets a GI group already matched
  // to a DIFFERENT export be dragged straight onto this one. Without an
  // explicit unmatch there, that OLD export's own 'Matched Import ID' would
  // keep pointing at a group that now carries someone else's vehicle — the
  // in-memory-only "Clear previous match" below never wrote that to Postgres.
  // Reuses _wiRemoveImport exactly as the × button does (DB clear + GI-group
  // assignment cleanup + RT leg detach) before this function's own writes
  // begin. Not reachable from the ordinary drag — an already-matched import
  // never renders its own row to drag FROM — only from the new grip.
  // by membership (review 27/11): the old export's pointer may name a member that is not the group's lead
  const oldExpRow=WINTL.rows.find(r=>r.type==='export'&&r.id!==rowId&&r.importId&&[matchImpId,...(giGroup.members||[])].includes(r.importId));
  // v4 (§g.4): the first export PATCH below carries _expect, so it CAN answer
  // 409 — and on the grip path that answer would come after the old export's
  // unmatch was already written, leaving the group matched to nothing. The
  // lock check above has just read this export: a match that is not the one
  // the board painted from is the conflict, said now, before any write.
  if(oldExpRow&&_wiV2Active()&&expMatchRead!==undefined&&typeof WI4!=='undefined'){
    const seen=_wiExpectOpt(row.orderIds[0],['Matched Import ID']);
    if(seen&&!WI4.sameValue(seen.expect['Matched Import ID'],expMatchRead,'Matched Import ID'))
      return WIV2.conflict({conflict:true,fields:['Matched Import ID'],by:null,at:null,current:{'Matched Import ID':expMatchRead}},
        {slot:'wi-sync-'+rowId,slotOid:oid0,orderId:row.orderIds[0],kind:'match',mine:{'Matched Import ID':matchImpId}});
  }
  // The lock read above FAILED (expMatchRead undefined, the catch let it
  // proceed): unknown blocks here, or the old export's unmatch is written
  // first and the _expect PATCH may still 409 — the group matched to nothing
  // (review 11/10). v4 only; v1 keeps today's best-effort path.
  if(oldExpRow&&_wiV2Active()&&expMatchRead===undefined){ _wiRefuse('Δεν διαβάστηκε η εξαγωγή — δοκίμασε ξανά','match refused'); return; }
  if(oldExpRow&&!(await _wiRemoveImport(oldExpRow.id,{keepOwn:true}))){
    // The old match did not fully come off (a member is still on the old trip):
    // writing this export's vehicle onto it now would copy it onto the old
    // trip and its export. _wiRemoveImport already said why, in Greek.
    toast('Το νέο ταίριασμα ΔΕΝ έγινε — το παλιό δεν αφαιρέθηκε πλήρως','warn');
    return;
  }

  // An import on a live trip of its OWN (its own truck since 033, or a solo
  // trip «Καθαρισμός ανάθεσης» left behind) leaves it BEFORE the export's
  // vehicle is written below (code review high of #332, 24/11). Written as it
  // was, rt_sync_from_order copied the export's truck onto the import's old
  // trip and rtOnOrderSaved, finding a live leg, never attached the import to
  // the export's trip: one pair on two live trips (GI-MUV7FNKE / B-77 class,
  // Worker 409). Same rule and same function as the join (_wiImpJoin) and the
  // rota (_wiRotAdd): first the leg, then the vehicle; refused = nothing written.
  // Only when the export has a vehicle: a match before the assignment (owner
  // 8/11 #10) moves no trip, the import keeps its own. Here, after the grip's
  // unmatch: an inherited vehicle has left with its leg by then (keepOwn), and
  // what is still on a trip is the import's own.
  // Not when the server already names this group on this export (the 8/9
  // re-confirmation, sameGiGroup): the group then rides the export's trip,
  // which _wiOwnRtFree would refuse as «with other orders» (review high 24/11).
  let ownFreedNote='', ownFreed=false;
  const sameMatch=expMatchRead===matchImpId||sameGiGroup;
  if((row.truckId||row.partnerId)&&!sameMatch){
    // A member off this week's board is read, so the message can name it.
    const mRecs=[];
    for(const id of giGroup.members){
      let r=_wiRecOf(id)||(id===impId&&importRec)||null;
      if(!r){ try{ r=await atGetOne(TABLES.ORDERS,id); }catch(_){ r=null; } }
      mRecs.push(r||{id,fields:{}});
    }
    const own=await _wiOwnRtFree(mRecs);
    if(!own.ok){
      // The grip has already taken the group off its old export: say so, and
      // reload so the board shows the group matched to nothing.
      const tail=own.wrote?' · έλεγξε την εισαγωγή':(oldExpRow?' · το παλιό ταίριασμα αφαιρέθηκε, η εισαγωγή κρατά το δικό της όχημα':' · δεν γράφτηκε τίποτα');
      // What to do next (coordinator 24/11): a payroll line on the import's
      // own trip is usually the empty line of its own driver — «Καθαρισμός
      // ανάθεσης» on the import takes the driver off and the DB drops that
      // empty line (011 dl_sync_from_rt); a line with amounts stays for the owner.
      // Owner only: a dispatcher's retry is refused again on the cost read
      // (403, COSTS_PERMS) — for them the message already says «ζήτα από τον owner».
      const isOwner=typeof ROLE!=='undefined'&&ROLE==='owner';
      const next=isOwner&&/μισθοδοσίας/.test(own.msg)&&!own.wrote?' · πρώτα «Καθαρισμός ανάθεσης» στην εισαγωγή και ξανά το ταίριασμα, ή ζήτα από τον owner':'';
      _wiRefuse(`${own.msg} · το ταίριασμα ΔΕΝ έγινε${tail}${next}`,'match refused');
      if(own.wrote||oldExpRow) await renderWeeklyIntl();
      return;
    }
    ownFreedNote=own.freed.map(x=>' · '+x).join('');
    ownFreed=own.freed.length>0;
  }
  // The import left its own trip but the match did not land (409, error,
  // queued offline): it still has its own vehicle and now rides no trip
  // (review high 24/11). Said every time, never in silence. Its own trip comes
  // back from that vehicle (rtOnOrderSaved, as any save does) ONLY when no
  // member of the match landed or was queued: a matched import given a trip
  // of its own again is the two-trip pair this step exists to prevent; such a
  // one stays trip-less until the export's next save attaches it (N1).
  let mTouched=false;   // a 'Matched Import ID' PATCH landed or was queued
  const ownBack=()=>{
    if(!ownFreed) return;
    const back=!mTouched&&typeof rtOnOrderSaved==='function';
    if(back) for(const id of giGroup.members) rtOnOrderSaved(id).catch(e=>console.warn('[wi match] own trip back:',e&&e.message));
    toast(escapeHtml((back?'Το ταίριασμα δεν έγινε · η εισαγωγή κρατά το δικό της όχημα και ξαναπαίρνει δικό της δρομολόγιο'
      :'Το ταίριασμα δεν ολοκληρώθηκε · η εισαγωγή είναι χωρίς δρομολόγιο ώσπου να αποθηκευτεί ξανά η εξαγωγή')+ownFreedNote),'warn');
  };

  // Optimistic UI update
  const oldImp=row.importId;
  row.importId=matchImpId;

  // Clear previous match on any other export row
  WINTL.rows.forEach(r=>{
    if(r.type==='export'&&r.id!==rowId&&r.importId===matchImpId) r.importId=null;
  });

  // Update import row matchedTo
  WINTL.rows.forEach(r=>{
    if(r.type==='import'){
      if(r.orderId===matchImpId) r.matchedTo=row.orderId;
      else if(r.matchedTo===row.orderId&&oldImp&&r.orderId!==oldImp) r.matchedTo=null;
    }
  });

  _wiPaint();

  // T3 (Wave 2): the optimistic paint above shows «matched» BEFORE the server
  // write. The sync slot tells the truth per row: ⟳ writing → ✓ saved / ⚠
  // failed (kept visible — this was PREMORTEM T3: UI said matched, DB didn't).
  _wiSync('wi-sync-'+rowId,'pend','Αποθήκευση ταιριάσματος…',oid0);
  let matchFailed=false, matchOffline=false, mExpSent=false, mExpChecked;

  // Save to ALL export orders in group
  for(const orderId of row.orderIds){
    try{
      // _expect on the FIRST export PATCH only (§g.4): a 409 there writes nothing.
      const opt=orderId===row.orderIds[0]?_wiExpectOpt(orderId,['Matched Import ID']):undefined;
      const res=await atSafePatch(TABLES.ORDERS,orderId,{'Matched Import ID':matchImpId},opt||_wiQuietOpt());
      if(res?.conflict){ ownBack(); if(_wiV2Active()) return WIV2.conflict(res,{slot:'wi-sync-'+rowId,slotOid:oid0,orderId,kind:'match',mine:{'Matched Import ID':matchImpId}}); _wiRefuse('Η εγγραφή άλλαξε από άλλον χρήστη — ανανέωση…','match race'); await renderWeeklyIntl(); return; }
      if(res?.error) throw new Error(res.error.message||res.error.type);
      // v4: offline, atPatch QUEUED it and echoed the body — not a write. Every
      // member is still queued (the loop goes on); no downstream sync for a
      // change that exists only in this browser (principle 2).
      if(res?._offline&&_wiV2Active()){ matchOffline=true; mTouched=true; continue; }
      if(opt){ mExpSent=true; mExpChecked=res?._expectChecked; }
      mTouched=true;
      _wiDataSet(orderId,{'Matched Import ID':matchImpId},res);
      // Central sync — matching link can affect downstream planning
      if (typeof syncOrderDownstream === 'function') {
        syncOrderDownstream(orderId, { source: 'intl', changedFields: ['Matched Import ID'], skipPA: true, skipVS: true, skipGRP: true, skipPL: true })
          .catch(e => console.warn('[wi match sync]', e));
      }
    }catch(err){
      matchFailed=true;
      console.error('Import match save failed:',err.message);
      // v4 says it under the row (+ the title-bar counter): no stacked toast —
      // unless the board was re-read meanwhile and the row moved: then the
      // toast is the one message that surely reaches the user (P1, 11/10).
      if(!_wiV2Active()||WIV2.rowIdOf(oid0)!==rowId) toast('Το ταίριασμα δεν γράφτηκε: '+err.message.slice(0,50),'warn');
      if(typeof logError==='function') logError(err,'weekly intl: match save failed');
    }
  }
  if(matchOffline&&!matchFailed){
    // v4 only (matchOffline is set only then): queued is not written — no ✓,
    // no inherited vehicle, no RT link for a match the base does not hold yet.
    _wiSync('wi-sync-'+rowId,'err','Χωρίς σύνδεση — το ταίριασμα μπήκε σε αναμονή, δεν είναι ακόμη στη βάση',oid0);
    ownBack();
    return;
  }
  _wiSync('wi-sync-'+rowId, matchFailed?'err':'ok',
    matchFailed?'Το ταίριασμα ΔΕΝ γράφτηκε στη βάση — ξαναπροσπάθησε ή κάνε Ανανέωση'+ownFreedNote:'Αποθηκεύτηκε'+_wiExpectNote(mExpSent,mExpChecked)+ownFreedNote,oid0);
  if(matchFailed) ownBack();

  // Ταίριασμα σε ΗΔΗ ανατεθειμένο export (owner 13/8): το import αναλαμβάνεται
  // από το ίδιο όχημα — κληρονομεί την ανάθεση στη βάση. Το κόμιστρο import
  // (partner) μπαίνει αργότερα από το popover, δεν εφευρίσκεται εδώ.
  //
  // GI- group fix (owner 8/9 defect item 1, GI-MTRB928Y/307+308): «η ομάδα
  // εισαγωγών ταιριάζει ως σύνολο» — before this fix the inherited
  // assignment only ever reached `impId` (the single id this function was
  // called with); a live sibling in the SAME group kept its old Truck/
  // Driver/Status while the export's own match pointed at the whole group.
  // Every member of giGroup now gets the SAME fields, read back individually
  // — the same defense _wiSaveFromPopover's GI- propagation already uses.
  if(!matchFailed && (row.truckId||row.partnerId)){
    const inh=_wiInhOf(row);   // one builder with the join (_wiImpJoin)
    const giErrors=[]; let feeGone=false;
    for(const memberId of giGroup.members){
      try{
        // Through _wiPlanPatch (13/9 audit): a sibling already In Transit keeps
        // its Status — this raw patch regressed it to Assigned (design 8/9:
        // execution beats planning); the vehicle correction still lands.
        const pp=await _wiPlanPatch(memberId,inh);
        // a member of another week is not on this board: read for the message only
        const own=_wiRecOf(memberId);
        const hadFee=!row.partnerId&&_wiHadFee(own?[own]:(await _wiLiveOrders([memberId])).map(x=>({fields:x.f})));
        const ri=await atSafePatch(TABLES.ORDERS,memberId,pp,_wiQuietOpt());
        if(ri?.error) throw new Error(ri.error.message||ri.error.type);
        const fresh=await atGetOne(TABLES.ORDERS,memberId);
        const wrote=row.partnerId?getLinkedId(fresh?.fields?.['Partner'])===row.partnerId
          :getLinkedId(fresh?.fields?.['Truck'])===row.truckId;
        if(!wrote) throw new Error('η ανάγνωση πίσω δεν έδειξε την ανάθεση');
        if(hadFee) feeGone=true;
        _wiDataSet(memberId,pp,fresh);
      }catch(err){ giErrors.push(memberId+': '+(err&&err.message||err)); }
    }
    // as _wiBuildRows reads it: the row keeps living without a rebuild, and the popover offers this as the import's fee
    row.partnerRateImp=row.partnerId&&_wiHadFee([_wiRecOf(matchImpId)])?String(_wiRecOf(matchImpId).fields['Partner Rate']):'';
    if(feeGone) toast('Η εισαγωγή πήρε το φορτηγό της εξαγωγής'+WI_FEE_GONE);
    if(giErrors.length){
      const msg='Το ταίριασμα γράφτηκε αλλά η ανάθεση ΔΕΝ έφτασε σε όλα τα μέλη του groupage εισαγωγών — έλεγξε χειροκίνητα: '+_wiErrList(giErrors);
      reportError(msg,giErrors);
      if(typeof logError==='function') logError(new Error(msg),'weekly intl: match vehicle inherit failed');
    }
  }

  // P&L feed (5/9, N2): a match writes 'Matched Import ID' through
  // syncOrderDownstream with skipPL:true (core/rt-feed.js says why — matching
  // alone isn't a P&L trigger), so rtOnOrderSaved never ran for a match on its
  // own. Call it directly: with N1 (worker/src/rt-rules.mjs) it attaches the
  // import's leg to the export's existing RT instead of leaving it single-leg
  // (measured 5/9: 9 of 46 matched pairs stuck that way). Non-blocking.
  // Only with a vehicle on the export (owner 8/11 #10, match before the
  // assignment): without one there is no trip to attach to — the base makes
  // none either (033) — and rtOnOrderSaved would read the export as «lost its
  // vehicle» and cancel the IMPORT's waiting trip it gathers (rt-feed !exec
  // branch; rt-sync v6 PLAN: a waiting trip is never cancelled). The later
  // assignment (_wiSaveFromPopover) writes both orders and runs it then.
  if(!matchFailed && (row.truckId||row.partnerId) && typeof rtOnOrderSaved === 'function'){
    for(const orderId of row.orderIds){
      rtOnOrderSaved(orderId).catch(e => console.warn('[wi match] rt sync:', e && e.message));
    }
  }
}

// Did the export group pass anything on to its matched import (owner 8/11
// #10)? true = a member has a vehicle (it was inherited), or a member's trip
// holds a leg of the import (a cleared trip keeps its legs, _wiClear).
// false = no member has a vehicle and none rides with the import: the
// import's vehicle and trip are its own. Every member read live (the board
// row may be stale). Any failed read → true, the full path, whose own reads
// (_wiRtLeave) refuse and say so rather than clear on a guess.
// Since 24/11 only the whole-group MOVE asks this (_wiRemoveImport keepOwn):
// owner «να το κρατά» — a group dragged to another export keeps its own truck;
// a user unmatch («×») always clears.
async function _wiExpPassedOn(expIds,impIds){
  const pgs=(impIds||[]).map(id=>Number(_wiRecOf(id)?.fields?.['Order No']));
  for(const oid of expIds||[]){
    const at=await _wiRtOf(oid);
    if(!at.ok||!at.f) return true;
    if(getLinkedId(at.f['Truck'])||getLinkedId(at.f['Partner'])) return true;
    if(at.rt){
      const legs=new Set((at.rt.ct_rt_legs||[]).map(l=>Number(l.order_id)));
      if(pgs.some(pg=>!pg||legs.has(pg))) return true;   // an import with no number read = not sure
    }
  }
  return false;
}
// Returns true only when the unmatch fully landed (match cleared AND every
// cleared member left its round trip) — a re-match must not write a new
// vehicle onto a member that still sits on the old trip (review 4/10, P3-3).
async function _wiRemoveImport(rowId,opts){
  const row=WINTL.rows.find(r=>r.id===rowId);
  if(!row){ toast('Η γραμμή δεν βρέθηκε','warn'); return false; }
  if(!row.importId){ toast('Δεν υπάρχει ταιριασμένη εισαγωγή','warn'); return false; }
  const impId=row.importId;
  const oid0=(row.orderIds&&row.orderIds[0])||row.orderId;   // the slot's order, at the start (P1, _wiSync)
  // T195 (ValueDriven 27/11/2026): the exports are read LIVE before anything changes. A board drawn before someone
  // else re-matched still named the old import (#759 → #770 on 20/11, 2½ h old): the unmatch wrote an export
  // pointer that was already empty and then cleared an import that by then travelled with export #750, off its
  // round trip. Nothing is written unless an export of this row still points at this import (or its group).
  if(row._wiUnmatching) return null;   // a second «×» while the first one reads the server
  row._wiUnmatching=true;
  let live;
  try{ live=await _wiUnmatchLiveCheck(row.orderIds||[row.orderId],impId); }finally{ row._wiUnmatching=false; }
  if(!live.ok){
    _wiRefuse(live.msg,'unmatch race');
    if(live.stale&&typeof renderWeeklyIntl==='function') await renderWeeklyIntl();
    return null;   // null = refused before any write (callers stop); false = written in part
  }
  row.importId=null;
  row.partnerRateImp='';   // the row is not rebuilt here: kept, the popover offered it as the next import's fee

  // Update import row UI. The match may name ANY member of an import group (A1): the
  // group's row, not only a row whose own id it is — else the group kept a stale
  // matchedTo and was drawn nowhere until the re-read (review 8/11/2026).
  const impRow=_wiImpGroupRowOf(impId);
  if(impRow) impRow.matchedTo=null;

  _wiPaint();
  _wiSync('wi-sync-'+rowId,'pend','Αφαίρεση ταιριάσματος…',oid0); // T3

  // Clear from ORDERS (patch export order)
  let ok=true;
  for(const orderId of row.orderIds){
    try{
      const res=await atSafePatch(TABLES.ORDERS,orderId,{'Matched Import ID':''});
      if(res?.error){ ok=false; throw new Error(res.error.message||res.error.type); }
      _wiDataSet(orderId,{'Matched Import ID':''},res);
      if (typeof syncOrderDownstream === 'function') {
        syncOrderDownstream(orderId, { source: 'intl', changedFields: ['Matched Import ID'], skipPA: true, skipVS: true, skipGRP: true, skipPL: true })
          .catch(e => console.warn('[wi unmatch sync]', e));
      }
    }catch(err){
      toast('Σφάλμα: '+err.message.slice(0,60),'warn');
      ok=false;
    }
  }
  _wiSync('wi-sync-'+rowId, ok?'ok':'err',
    ok?'Αφαιρέθηκε':'Η αφαίρεση ΔΕΝ γράφτηκε στη βάση — κάνε Ανανέωση',oid0); // T3
  if(ok){
    // Ξεταίριασμα = το import δεν ταξιδεύει πια με αυτό το όχημα (owner 13/8):
    // καθαρίζεται η ανάθεσή του, κληρονομημένη ή δική του (owner 24/11).
    //
    // GI- group fix (owner 8/9 defect item 3, GI-MTRB928Y/307+308): «η ομάδα
    // εισαγωγών ταιριάζει ως σύνολο» ισχύει και στο ξεταίριασμα — clearing
    // only `impId` left a live sibling of the SAME group still assigned to a
    // vehicle it no longer travels with (the board showed the group as
    // unmatched/unassigned while Postgres still had one member Assigned).
    // The group ties or breaks TOGETHER: every live member gets cleared,
    // never a subset — read back is skipped here (same as the pre-existing
    // single-id clear) since this is a best-effort cleanup, not the
    // authoritative match write above.
    //
    // A user unmatch clears always, whoever gave the import its vehicle (owner
    // 24/11, «πάντα»): the assignment stays on the export only. The whole-group
    // MOVE to another export (opts.keepOwn, _wiSaveImportMatch) keeps the
    // import's OWN vehicle and trip when the old export passed nothing on
    // (owner 24/11, «να το κρατά»; the 8/11 #10 rule, now for the move only).
    // A member already In Transit / Delivered keeps both (below), and a leg
    // that cannot leave its trip keeps the vehicle (_wiRtLeave).
    const giAll = await _wiGiGroup(impId);
    const ownImp = !!(opts&&opts.keepOwn) && !(row.truckId||row.partnerId) && !(await _wiExpPassedOn(row.orderIds, giAll.members));
    const giGroup = ownImp ? { members: [] } : giAll;
    const clearErrors=[], keptExecuting=[], off=[]; let feeGone=false;
    const liveImp=await _wiLiveOrders(giGroup.members);
    // One member holds the fee of the WHOLE import load (_wiRateMemberId): while any member stays with the partner
    // (executing, unread, or its leg could not leave) the fee stays where it is.
    let feeStays=liveImp.some(x=>x.st===null||WI_EXECUTING.includes(x.st));
    for(const m of liveImp){
      try{
        // asked again right before its own leg: a member set to In Transit while the ones before it left keeps both
        if(WI_EXECUTING.includes(m.st)||await _wiExecutingLive(m.id)){ feeStays=true; keptExecuting.push(m.id); continue; }
        // Leg OFF its round trip (the export's, or the import's own) FIRST, vehicle second — whatever
        // decides above that this member is cleared (see _wiRtLeave: the other
        // order wiped the export's truck and the driver's payroll line, 30/9).
        // A failed leg removal leaves this member's assignment untouched.
        const leave=await _wiRtLeave(m.id,{exportPgs:live.pgs});
        if(!leave.ok){ feeStays=true; clearErrors.push(m.id+': '+leave.msg+' — η ανάθεσή του ΔΕΝ καθαρίστηκε'); continue; }
        off.push(m);
      }catch(err){ feeStays=true; clearErrors.push(m.id+': '+(err&&err.message||err)); }
    }
    for(const m of off){
      try{
        const clr={
          'Truck':[],'Trailer':[],'Driver':[],'Partner':[],
          'Is Partner Trip':false,'Partner Truck Plates':'','Status':'Pending',
          ...(feeStays?{}:{'Partner Rate':null}),   // else the import's next partner inherits it
        };
        const rc=await atSafePatch(TABLES.ORDERS,m.id,clr);
        if(rc?.error) throw new Error(rc.error.message||rc.error.type);
        if(!feeStays&&_wiHadFee([{fields:m.f}])) feeGone=true;
        _wiDataSet(m.id,clr,rc);
      }catch(err){ clearErrors.push(m.id+': '+(err&&err.message||err)); }
    }
    if(clearErrors.length) reportError('Το ταίριασμα αφαιρέθηκε αλλά η ανάθεση ΔΕΝ καθαρίστηκε σε όλα τα μέλη του groupage εισαγωγών — έλεγξε χειροκίνητα: '+_wiErrList(clearErrors),clearErrors);
    if(keptExecuting.length) toast(keptExecuting.length+(keptExecuting.length===1?' παραγγελία είναι ήδη σε μεταφορά/παραδόθηκε — κρατά':' παραγγελίες είναι ήδη σε μεταφορά/παραδόθηκαν — κρατούν')+' όχημα και κατάσταση','warn');
    // Invalidate cache so next load is fresh
    if(typeof atClearCache==='function') atClearCache(TABLES.ORDERS);
    toast('Το ταίριασμα αφαιρέθηκε ✓'+(feeGone?WI_FEE_GONE:feeStays&&_wiHadFee(liveImp.map(x=>({fields:x.f})))?WI_FEE_KEPT:''));
    // P&L feed (5/9, N2): each cleared member's leg already left the export's
    // round trip in the loop above (_wiRtLeave), before its vehicle — the
    // former trailing rtOnImportUnmatched pass ran AFTER the clear, which is
    // the order that wiped the export's truck (30/9). An executing member
    // keeps its leg, as before.
    return clearErrors.length===0;
  }
  return false;
}

// T195: does an export of this row still point at this import (or a member of its group), read live? Also returns
// the exports' order numbers, so _wiRtLeave can tell this row's round trip from another export's. A failed read
// refuses: an unmatch that cannot see the server writes nothing.
async function _wiUnmatchLiveCheck(orderIds,impId){
  let members=[impId];
  try{ members=(await _wiGiGroup(impId,null,true)).members||[impId]; }catch(e){ members=[impId]; }   // cancelled members too
  const pgs=[]; let points=false;
  for(const id of (orderIds||[]).filter(Boolean)){
    let rec=null;
    try{ rec=await atGetOne(TABLES.ORDERS,id); }catch(e){ rec=null; }
    // a deleted export answers 404 here: the board reloads, so a retry does not fail the same way for ever
    if(!rec) return {ok:false,stale:true,msg:'Η εξαγωγή δεν διαβάστηκε — δεν άλλαξε τίποτα· ανανέωση…'};
    const f=rec.fields||{};
    if(Number(f['Order No'])) pgs.push(Number(f['Order No']));
    if(members.includes(String(f['Matched Import ID']||''))) points=true;
  }
  if(!points) return {ok:false,stale:true,msg:'Το ταίριασμα άλλαξε από άλλον χρήστη στο μεταξύ — δεν άλλαξε τίποτα· ανανέωση…'};
  return {ok:true,pgs};
}

/* ── SAVE ASSIGNMENT ───────────────────────────────────────────────── */
/* ── POPOVER ─────────────────────────────────────────────────── */
/* ── POPOVER (frame w4-assign-popover 189:745) ───────────────────────── */
function _wiOpenPopover(e,rowId){
  e.stopPropagation();
  if(_wiBlockReadOnly()) return; // also covers _wiOpenImpPopover, which delegates here
  const row=WINTL.rows.find(r=>r.id===rowId);if(!row) return;
  const {trucks,trailers,drivers,partners}=WINTL.data;
  const o=WINTL.data.exports.find(r=>r.id===row.orderIds[0])||WINTL.data.imports.find(r=>r.id===row.orderId);
  const f=o?.fields||{};
  const subT=`${f['Loading DateTime']?_wk3D(_wiFmt(f['Loading DateTime']))+' ':''}${_wiClean(f['Loading Summary']||f['Client Name']||'—')} → ${f['Delivery DateTime']?_wk3D(_wiFmt(f['Delivery DateTime']))+' ':''}${_wiClean(f['Delivery Summary']||'—')} · ${('Total Pallets' in f)?f['Total Pallets']+'p':'— p'}`;
  const loadD=toLocalDate(f['Loading DateTime']||'');

  // Π2 (Wave 2): weekly load per truck/driver, from rows ALREADY in memory —
  // zero new fetches. The dropdown answers «πού είναι ήδη πιασμένο» inline,
  // which today lives in phones/Excel/memory (00 §3, gap G1).
  const _busy={};
  WINTL.rows.forEach(r=>{
    if(r.id===rowId) return;
    const ro=WINTL.data.exports.find(x=>x.id===r.orderIds?.[0])||WINTL.data.imports.find(x=>x.id===r.orderId);
    if(!ro) return;
    const dt=ro.fields['Loading DateTime'];
    const entry={d:dt?toLocalDate(dt):'', end:toLocalDate(ro.fields['Delivery DateTime']||dt||''), dest:_wiClean(ro.fields['Delivery Summary']||ro.fields['Loading Summary']||'')};
    if(r.truckId){(_busy[r.truckId]=_busy[r.truckId]||[]).push(entry);}
    if(r.driverId){(_busy[r.driverId]=_busy[r.driverId]||[]).push(entry);}
  });
  const wd=iso=>{try{return new Date(iso+'T12:00:00').toLocaleDateString('el-GR',{weekday:'short'});}catch{return '';}};
  const dm=iso=>iso?_wk3D(_wiFmt(iso+'T12:00:00')):'';
  // Availability line per option: free → return + next departure (drivers by
  // the owner's X+2 rule, 561/2006); busy → count + legs of this week.
  const avail=(px,id)=>{
    const b=_busy[id];
    if(!b||!b.length) return {free:true,txt:'✓ ελεύθερο — χωρίς ανάθεση αυτή την εβδομάδα'};
    const end=b.map(x=>x.end).filter(Boolean).sort().pop()||'';
    const next=end?(px==='dr'?_wk3AddDays(end,2):_wk3AddDays(end,1)):'';
    if(loadD&&next&&next<=loadD) return {free:true,txt:`✓ ελεύθερο — επιστρέφει ${wd(end)} ${dm(end)}, διαθέσιμο για φόρτωση ${dm(next)}${px==='dr'?' (Χ+2)':''}`};
    return {free:false,txt:`δεσμ. ${b.length}× αυτή την εβδομάδα · ${b.slice(0,2).map(x=>`${wd(x.d)} → ${escapeHtml(x.dest.split(',')[0])}`).join(' · ')}`};
  };
  const mkDrop=(px,arr,selId,ph,note)=>{
    const uid=`${px}_p_${rowId}`;
    const sel=arr.find(x=>x.id===selId)?.label||'';
    const showAv=(px==='tk'||px==='dr');
    const opts=arr.map(x=>{
      const l=(x.label||'').replace(/"/g,'&quot;');
      const a=showAv?avail(px,x.id):null;
      const s=a?`<div class="wi-sdo-sub${a.free?' free':''}">${a.txt}</div>`:'';
      // Items 3, 4 (13/10): open work order, document expired or due in 14 days. Warning only.
      const vw=(px==='tk'||px==='tl')&&typeof vehicleWarnings==='function'?vehicleWarnings(px==='tl'?'trailer':'truck',x.id):[];
      const w=vw.length?`<div class="wi-sdo-sub wi-sdo-warn">${escapeHtml(vw.join(' · '))}</div>`:'';
      return `<div class="wi-sdo${a&&!a.free?' wi-sdo--busy':''}" data-id="${x.id}" data-lbl="${l}">${l}${s}${w}</div>`;
    }).join('');
    return `<div class="wi-sd" id="wsd-${uid}">
      <input type="text" class="wi-pop-inp wi-sdi" placeholder="${ph}" value="${sel.replace(/"/g,'&quot;')}"
             oninput="_wiSdF('${uid}',this.value)" onfocus="_wiSdO('${uid}')" autocomplete="off"/>
      <input type="hidden" id="wsd-v-${uid}" value="${selId||''}"/>
      <div id="wsd-l-${uid}" class="wi-sdl">${opts}${note?`<div class="wi2-sd-note">${note}</div>`:''}</div>
    </div>`;
  };
  const imp=row.importId?WINTL.data.imports.find(r=>r.id===row.importId):null;

  // .wi-rly-hint below (measured 4/10: 6 driver swaps on orders since 1/9,
  // one on the same truck): swapping the driver HERE moves the whole round
  // trip and its payroll to the new driver; the hint names the right door.
  // Only on an order that already has a driver — that is where the swap
  // happens; a first assignment has nothing to move. Owner Q3 4/10: no
  // availability work for relays, so the availability lines above do not
  // know about them.
  const pop=document.getElementById('wi-popover');
  pop.innerHTML=`
    <div class="wi-pop-header">
      <div class="wi-pop-title">Ανάθεση</div>
      <div class="wi-pop-subtitle">${subT}</div>
      <button class="wi-pop-close" onclick="_wiClosePopover()" title="Κλείσιμο">✕</button>
    </div>
    <div class="wi-pop-body">
      <div class="wi-pop-section-lbl">ΔΙΚΟΣ ΣΤΟΛΟΣ</div>
      <div class="wi-pop-row">
        <div class="wi-pop-field"><span class="wi-pop-lbl">Φορτηγό</span>${mkDrop('tk',trucks,row.truckId,'Πινακίδα…')}</div>
        <div class="wi-pop-field"><span class="wi-pop-lbl">Ρυμούλκα</span>${mkDrop('tl',trailers,row.trailerId,'Πινακίδα…')}</div>
        <div class="wi-pop-field"><span class="wi-pop-lbl">Οδηγός</span>${mkDrop('dr',drivers,row.driverId,'Όνομα…','Οδηγοί: ο κανόνας 561/2006 τηρείται — επιστροφή Χ → επόμενη αναχώρηση Χ+2 (⚡Χ+1 μόνο κατ΄ εξαίρεση)')}</div>
      </div>
      ${row.driverId?'<div class="wi-rly-hint">Για τοπική παράδοση/φόρτωση: δεξί κλικ στη γραμμή → «…με τοπικό οδηγό». Η αλλαγή οδηγού εδώ μεταφέρει ΟΛΟ το δρομολόγιο και τη μισθοδοσία.</div>':''}
      <div class="wi-pop-section-lbl">ΣΥΝΕΡΓΑΤΗΣ</div>
      <div class="wi-pop-row">
        <div class="wi-pop-field" style="flex:2"><span class="wi-pop-lbl">Εταιρεία</span>${mkDrop('pt',partners,row.partnerId,'Εταιρεία…')}</div>
        <div class="wi-pop-field" style="flex:0 0 150px"><span class="wi-pop-lbl">Πινακίδες</span><input class="wi-pop-inp" type="text" placeholder="π.χ. ΙΑΒ 1099" id="wi-pop-pp-${rowId}" value="${escapeHtml(row.partnerPlates||'')}"/></div>
        <div class="wi-pop-field" style="flex:0 0 130px"><span class="wi-pop-lbl">Κόμιστρο εξαγωγής €</span><input class="wi-pop-inp" type="number" step="0.01" placeholder="0.00" id="wi-pop-rate-exp-${rowId}" value="${row.partnerRate||''}"/></div>
      </div>
      <div class="wi-pop-row" style="align-items:center">
        <div class="wi-pop-field" style="flex:0 0 150px${row.importId?'':';opacity:.45'}"><span class="wi-pop-lbl">Κόμιστρο εισαγωγής €</span><input class="wi-pop-inp" type="number" step="0.01" placeholder="${row.importId?'0.00':'—'}" id="wi-pop-rate-imp-${rowId}" value="${row.importId?(row.partnerRateImp||''):''}" ${row.importId?'':'disabled'}/></div>
        <span class="wi2-pop-note">${row.importId?'κόμιστρο του σκέλους εισαγωγής (συνεργάτης)':'ενεργό μόνο με ταιριασμένη εισαγωγή'}</span>
      </div>
    </div>
    <div id="wi-lane-${rowId}" class="wi-lane-hist"></div>
    <div id="wi2-pop-warn-${rowId}" class="wi2-pop-warn"><b>⚠</b><span></span></div>
    ${row.type==='export'?`<div class="wi-pop-section-lbl wi2-pop-sec">ΤΑΙΡΙΑΣΜΕΝΗ ΕΙΣΑΓΩΓΗ</div>
    <div id="wi-piz-${rowId}" class="wi2-piz"
         ondragover="event.preventDefault();this.classList.add('dh')" ondragleave="this.classList.remove('dh')"
         ondrop="event.stopPropagation();_wiDropOnPanel(event,${rowId})">${imp
      ?`<div class="wi2-ichip"><span>${_wiClean(imp.fields['Loading Summary']||'—')} → ${_wiClean(imp.fields['Delivery Summary']||'—')}</span><small>${_wiFmt(imp.fields['Loading DateTime'])} → ${_wiFmt(imp.fields['Delivery DateTime'])} · ${('Total Pallets' in imp.fields)?imp.fields['Total Pallets']+' p':'— p'}</small><button class="wk3-unm" title="Αφαίρεση ταιριάσματος" onclick="event.stopPropagation();_wiClosePopover();_wiUnmatchRow(${rowId})">×</button></div>`
      :'σύρε εισαγωγή εδώ — ή άφησε κενό: θα μετρηθεί στα «κενά» του tally'}</div>`:''}
    <div class="wi-pop-footer">
      <span class="wi2-pop-sync">sync: ⟳ γράφεται → ✓ γράφτηκε / ⚠ ΔΕΝ γράφτηκε (μένει ορατό)</span>
      ${row.saved?`<button class="wi-pop-cancel" onclick="event.stopPropagation();_wiClear(${rowId}).then(()=>_wiClosePopover())">Καθαρισμός</button>`:''}
      <button class="wi-pop-save" id="wi-pop-btn-${rowId}"
              onclick="event.stopPropagation();_wiSaveFromPopover(${rowId})">
        <div id="wi-pop-spin-${rowId}" class="wi2-spin" style="display:none"></div>
        ${row.saved?'Ενημέρωση ανάθεσης':'Αποθήκευση ανάθεσης'}
      </button>
    </div>`;

  const rect=e.currentTarget.getBoundingClientRect();
  const popW=600, popH=380;
  let left=rect.left-10;
  let top=rect.bottom+6;
  if(left+popW>window.innerWidth-12) left=window.innerWidth-popW-12;
  if(top+popH>window.innerHeight-12) top=rect.top-popH-6;
  if(top<10) top=10;
  Object.assign(pop.style,{display:'block',left:`${Math.max(10,left)}px`,top:`${top}px`});
  pop.dataset.rowId=String(rowId);
  setTimeout(()=>document.addEventListener('click',_wiPopoverOutside,{capture:true}),10);
  _wi2PopWarn(rowId);
  _wiFillLaneHist(rowId,row); // Π3 (Wave 3) — async, hides itself when no data
}

// Π3 (Wave 3): last 3 recorded rates on the SAME lane, under the rate field —
// the live negotiation tool (00 §Β8). Lane = country→country from the
// free-text summaries: deliberately coarse (04 risk: city-level is fragile).
function _wiLaneOf(f){
  // Greek summaries often have no comma (plain supplier name) — the GR side is
  // implicit. Lane = GR + the FOREIGN end's country (last comma token).
  const cc=s=>{const p=String(s||'').split(','); if(p.length<2) return null;
    const t=p.pop().trim().slice(0,16).toUpperCase(); return t||null;};
  const dir=f?.['Direction'];
  const far=dir==='Import'?cc(f?.['Loading Summary']):cc(f?.['Delivery Summary']);
  if(!far) return null;
  return dir==='Import'?far+' → GR':'GR → '+far;
}
async function _wiFillLaneHist(rowId,row){
  const o=WINTL.data.exports.find(x=>x.id===row.orderIds?.[0])||WINTL.data.imports.find(x=>x.id===row.orderId);
  const lane=_wiLaneOf(o?.fields);
  if(!lane||!document.getElementById('wi-lane-'+rowId)) return;
  try{
    if(!WINTL._laneAll){ // one fetch per session, then in-memory
      // Facade quirks, both measured live: numeric `>` in formulas → 422, and
      // DERIVED fields (Loading/Delivery Summary) come back EMPTY when named
      // in fields[] — so filter by checkbox and fetch FULL records (25 rows).
      WINTL._laneAll=(await atGetAll(TABLES.ORDERS,{filterByFormula:`{Is Partner Trip}=1`},false))
        .filter(r=>typeof r.fields['Partner Rate']==='number'&&r.fields['Partner Rate']>0);
      // Post-Supabase, summaries never arrive from the Worker — the main view
      // builds them from ORDER_STOPS; do the same for the history set (once).
      await _wiInjectStopSummaries(WINTL._laneAll);
    }
    const dir=o?.fields['Direction'];
    const hits=WINTL._laneAll
      .filter(r=>r.fields['Direction']===dir&&_wiLaneOf(r.fields)===lane&&!row.orderIds.includes(r.id))
      .sort((a,b)=>(b.fields['Week Number']||0)-(a.fields['Week Number']||0)).slice(0,3);
    const el=document.getElementById('wi-lane-'+rowId);
    if(!el||!hits.length) return;
    el.innerHTML='<span class="wi-lane-title">Ιστορικό γραμμής '+escapeHtml(lane)+' — '+hits.length+' τελευταία κόμιστρα:</span>'+hits.map(r=>{
      const pid=(r.fields['Partner']||[])[0];
      const pn=WINTL.data.partners.find(p=>p.id===pid)?.label||'—';
      return `<span class="wi-lane-item">W${r.fields['Week Number']||'—'} · ${(r.fields['Partner Rate']||0).toLocaleString('el-GR')}€ · ${escapeHtml(_wiCut(pn,18))}</span>`;
    }).join('');
  }catch(e){ console.warn('lane hist:',e); }
}

function _wiPopoverOutside(e){
  const pop=document.getElementById('wi-popover');
  if(pop&&!pop.contains(e.target)&&!e.target.closest('.wi-ca')){
    _wiClosePopover();
  }
}
function _wiClosePopover(){
  const pop=document.getElementById('wi-popover');
  // Emptied, not only hidden (review 22/12): the save reads the boxes of its row wherever they are, and an empty box is
  // a choice (C1.1), so a closed window would wipe the vehicle a drag (_wiAsgDrop) has just put on the same row.
  if(pop){ pop.style.display='none'; pop.innerHTML=''; }
  document.removeEventListener('click',_wiPopoverOutside,{capture:true});
}

// The save copies the popover's picks into the row, then checks them (fee,
// piece on a partner, same-day and executed-order confirms). A refusal or a
// «Άκυρο» there writes nothing, so the row goes back to what the table holds
// (C1.2, 15/11): before, it kept the picks and drew an assignment never saved.
async function _wiSaveFromPopover(rowId){
  const row=WINTL.rows.find(r=>r.id===rowId);
  const keys=['truckId','truckLabel','trailerId','trailerLabel','driverId','driverLabel','partnerId','partnerLabel','partnerPlates','partnerRate','partnerRateImp'];
  const prev=row?Object.fromEntries(keys.map(k=>[k,row[k]])):null;
  const st={writing:false};
  try{ return await _wiSaveFromPopoverRun(rowId,st); }
  finally{ if(row&&!st.writing) Object.assign(row,prev); }
}
async function _wiSaveFromPopoverRun(rowId,st){
  if(_wiBlockReadOnly()) return; // defense in depth — the popover itself no longer opens for a view-only role
  const row=WINTL.rows.find(r=>r.id===rowId);
  if(!row){return;}
  const oid0=(row.orderIds&&row.orderIds[0])||row.orderId;   // the slot's order, at the start (P1, _wiSync)
  const syncPop=(p,f,l)=>{
    const uid=`${p}_p_${rowId}`;
    const val=document.getElementById(`wsd-v-${uid}`)?.value||'';
    const lbl=document.querySelector(`#wsd-${uid} .wi-sdi`)?.value||'';
    _tmsLog('syncPop',uid,'val=',val,'lbl=',lbl);
    // An empty box is a choice too (C1.1): only a box that is not on screen
    // leaves the row's value as it is.
    if(!document.getElementById(`wsd-v-${uid}`)) return;
    row[f]=val||null; row[l]=val?lbl:'';
  };
  syncPop('tk','truckId','truckLabel');
  syncPop('tl','trailerId','trailerLabel');
  syncPop('dr','driverId','driverLabel');
  syncPop('pt','partnerId','partnerLabel');

  const ppEl=document.getElementById(`wi-pop-pp-${rowId}`);
  if(ppEl) row.partnerPlates=ppEl.value;
  const rateExpEl=document.getElementById(`wi-pop-rate-exp-${rowId}`);
  if(rateExpEl) row.partnerRate=rateExpEl.value;
  const rateImpEl=document.getElementById(`wi-pop-rate-imp-${rowId}`);
  if(rateImpEl) row.partnerRateImp=rateImpEl.value;
  const isPartner=!!row.partnerId;
  // Φ1: no piece on a partner (WI_PIECE_OWN_ONLY, B-05) — this row's own
  // orders, the export's import load, and (below, before any write) the GI
  // siblings the propagation would reach from the server.
  if(isPartner&&_wiPieceIn([...row.orderIds,row.importId]).length){ toast(WI_PIECE_OWN_ONLY,'warn'); return; }
  if(!isPartner&&!row.truckId){toast('Επίλεξε φορτηγό ή συνεργάτη','warn');return;}
  if(isPartner&&!row.partnerRate){toast('Το κόμιστρο εξαγωγής είναι υποχρεωτικό για συνεργάτη','warn');return;}
  if(isPartner&&row.importId&&!row.partnerRateImp){toast('Το κόμιστρο εισαγωγής είναι υποχρεωτικό για συνεργάτη','warn');return;}
  // T1 (Wave 2): same-day double-booking → soft confirm, never a hard block —
  // the dispatcher may know better (split day, relay), but not silently.
  if(!isPartner){
    const conflict=_wiSameDayConflict(row);
    if(conflict && !(await confirmAction(conflict+'\n\nΣυνέχεια με την ανάθεση;',{title:'Πιθανή διπλή δέσμευση',confirmLabel:'Συνέχεια'}))) return;
  }
  // The GI propagation below reaches siblings this board may not hold (another
  // week): read them now, before any write, and refuse a partner on a piece.
  // An unreadable group refuses too — «unknown» must not put a piece on a
  // partner truck.
  if(isPartner){
    const a0=row.type==='import'?WINTL.data.imports.find(x=>row.orderIds.includes(x.id)):(row.importId?WINTL.data.imports.find(x=>x.id===row.importId):null);
    const g0=String(a0?.fields?.['Group ID']||'');
    if(g0.indexOf('GI-')===0){
      let sibs=null;
      try{ sibs=await LoadGroup.readMembers(g0,false); }catch(e){ sibs=null; }   // by base (16/11)
      if(!Array.isArray(sibs)){ toast('Η ομάδα εισαγωγών δεν διαβάστηκε — η ανάθεση σε συνεργάτη δεν έγινε','warn'); return; }
      if(sibs.some(x=>_wiIsPiece(x.fields))){ toast(WI_PIECE_OWN_ONLY,'warn'); return; }
    }
  }
  // «Η ανάθεση δεν κλειδώνει ποτέ» (owner 4/10/2026): re-assigning an order
  // that is already In Transit/Delivered is allowed — ONE confirm, before any
  // write, naming every executing order this save touches (the row's own
  // orders, its matched import and the import's GI- group members, i.e. the
  // same set the writes below reach). Cancel = nothing written.
  // No RT leg leaves first here, on purpose: the save writes the SAME new
  // vehicle on every leg of the row's round trip (export group + matched
  // import + GI members — the set rtLegsForOrder builds), so the trip moving
  // as a whole to the new truck/driver is the intended result, and the
  // payroll line following the new driver is what the confirm announces.
  // Rotation legs (Rotation ID) follow too — by definition they ride the
  // same truck. Status is never regressed: _wiPlanPatch strips it below.
  {
    const touch=[...row.orderIds];
    if(row.importId && !touch.includes(row.importId)) touch.push(row.importId);
    const anchor=row.type==='import'
      ? WINTL.data.imports.find(x=>row.orderIds.includes(x.id))
      : (row.importId ? WINTL.data.imports.find(x=>x.id===row.importId) : null);
    if(anchor && String(anchor.fields?.['Group ID']||'').indexOf('GI-')===0){
      (await _wiGiGroup(anchor.id,anchor)).members.forEach(id=>{ if(!touch.includes(id)) touch.push(id); });
    }
    const execs=(await _wiLiveOrders(touch)).filter(x=>WI_EXECUTING.includes(x.st));
    if(execs.length && !(await confirmAction(
      _wiExecConfirmText(execs,'Αλλαγή ανάθεσης σε παραγγελία που έχει ήδη εκτελεστεί. Το νέο όχημα γράφεται σε όλο το δρομολόγιο (RT) — όλα τα σκέλη του δρομολογίου ακολουθούν, και όσα δεν φαίνονται εδώ.',true),
      {title:'Αλλαγή ανάθεσης σε εκτελεσμένη',confirmLabel:'Αλλαγή ανάθεσης'}))) return;
  }
  const btn=document.getElementById(`wi-pop-btn-${rowId}`);
  const spin=document.getElementById(`wi-pop-spin-${rowId}`);
  if(btn){btn.disabled=true;if(spin)spin.style.display='block';}
  st.writing=true;   // from here the row says what is being written (T3 line)
  _wiSync('wi-sync-'+rowId,'pend','Αποθήκευση ανάθεσης…',oid0); // T3
  // Stamp Assigned At only on first assignment (preserve for accurate assignment-speed metric)
  const isFirstAssignment = !row.saved;
  const assignedAtStamp = isFirstAssignment ? { 'Assigned At': new Date().toISOString() } : {};
  // Own truck = no partner fee, on every order this save writes (owner 11/12 + 22/12, orders 159, 926, 929: the old
  // fee stayed behind the switch).
  const fields=isPartner
    ?{'Partner':[row.partnerId],'Is Partner Trip':true,
      'Partner Truck Plates':row.partnerPlates||'','Status':'Assigned',
      'Truck':[],'Trailer':[],'Driver':[], ...assignedAtStamp}
    :{'Truck':[row.truckId],'Trailer':row.trailerId?[row.trailerId]:[],'Driver':row.driverId?[row.driverId]:[],'Is Partner Trip':false,'Status':'Assigned','Partner':[],'Partner Truck Plates':'','Partner Rate':null, ...assignedAtStamp};
  // Save to export orders (with export rate)
  const expFields={...fields};
  if(isPartner) expFields['Partner Rate']=row.partnerRate?parseFloat(row.partnerRate):null;

  // Save to import order (with import rate) if matched
  const impFields={...fields};
  if(isPartner) impFields['Partner Rate']=row.partnerRateImp?parseFloat(row.partnerRateImp):null;

  const errors=[];
  // v4 only (each is set only then): the change was QUEUED offline, and what
  // the ✓ may claim about the conflict check (§g.3) — sent, and answered.
  let asgOffline=false, expSent=false, expChecked;
  const asgIds=[...row.orderIds].concat(row.importId&&!row.orderIds.includes(row.importId)?[row.importId]:[]);
  let feeGone=!isPartner&&_wiHadFee(asgIds.map(_wiRecOf));   // read before the writes, for the toast
  const rateId=_wiRateMemberId(row);
  for(const orderId of row.orderIds){
    try{
      // _expect on the primary order's PATCH only (§g.4): group members and the
      // matched import follow without it, and a 409 here writes nothing.
      // The fee only on the load's first member (_wiRateMemberId); a fee another member still holds from before
      // 16/11 is left as it is (no data is changed here — counted for the owner).
      const pp=await _wiPlanPatch(orderId,orderId===rateId?expFields:{...fields});
      const opt=orderId===row.orderIds[0]?_wiExpectOpt(orderId,['Truck','Trailer','Driver','Partner','Partner Truck Plates','Is Partner Trip']):undefined;
      const res=await atSafePatch(TABLES.ORDERS,orderId,pp,opt||_wiQuietOpt());
      // A 409 answers before anything is written (only the first order carries
      // _expect): the row goes back to what the table holds (C1.2).
      if(res?.conflict){ if(orderId===row.orderIds[0]) st.writing=false; if(_wiV2Active()) return WIV2.conflict(res,{slot:'wi-sync-'+rowId,slotOid:oid0,orderId,kind:'assign',mine:expFields}); toast('Η εγγραφή άλλαξε από άλλον χρήστη — ανανέωση…','warn'); await renderWeeklyIntl(); return; }
      if(res?.error) throw new Error(res.error.message||res.error.type||JSON.stringify(res.error));
      if(res?._offline&&_wiV2Active()){ asgOffline=true; continue; }
      if(opt){ expSent=true; expChecked=res?._expectChecked; }
      if (typeof plOnIntlPartnerAssigned === 'function') plOnIntlPartnerAssigned(orderId);
    }catch(err){errors.push(err.message);}
  }
  if(row.importId && !row.orderIds.includes(row.importId)){
    try{
      const res=await atSafePatch(TABLES.ORDERS,row.importId,await _wiPlanPatch(row.importId,impFields),_wiQuietOpt());
      if(res?.conflict){ if(_wiV2Active()) return WIV2.conflict(res,{slot:'wi-sync-'+rowId,slotOid:oid0,orderId:row.importId,kind:'assign',mine:impFields}); toast('Η εγγραφή άλλαξε από άλλον χρήστη — ανανέωση…','warn'); await renderWeeklyIntl(); return; }
      if(res?.error) throw new Error(res.error.message||res.error.type||JSON.stringify(res.error));
      // Το σκέλος εισαγωγής είναι ΑΚΡΙΒΩΣ η περίπτωση PARTNER_DROPOFF (ο partner
      // μάς φέρνει φορτίο): χωρίς αυτό το κάλεσμα καταγραφόταν μόνο η μισή ροή.
      if(res?._offline&&_wiV2Active()) asgOffline=true;
      else if (typeof plOnIntlPartnerAssigned === 'function') plOnIntlPartnerAssigned(row.importId);
    }catch(err){errors.push(err.message);}
  }
  // v4: what was attempted, so the line under the row can say from the TABLE —
  // once re-read — what landed: «έμεινε όπως ήταν» only when nothing did
  // (review 11/10: the words came from the screen's assumption).
  const attempt=()=>({ids:asgIds,truck:isPartner?'':(row.truckId||''),partner:isPartner?(row.partnerId||''):'',failed:errors.length,offline:asgOffline});
  if(errors.length){
    if(errors.length>=asgIds.length) st.writing=false;   // nothing landed: the row shows the table again (C1.2)
    if(btn){btn.disabled=false;if(spin)spin.style.display='none';}
    _wiSync('wi-sync-'+rowId,'err',_wiV2Active()?`Η ανάθεση ΔΕΝ γράφτηκε σε ${errors.length} από ${asgIds.length}`:'Η ανάθεση ΔΕΝ γράφτηκε στη βάση — ξαναπροσπάθησε',oid0); // T3: stays visible
    // v4 says it on the row (the line under it + the title-bar counter): no
    // second, stacked toast — the full list goes to app_errors instead. If the
    // board was re-read meanwhile and the row moved, the toast is the one
    // message that surely reaches the user (P1, 11/10).
    if(_wiV2Active()){
      WIV2._noteAttempt(oid0,attempt());
      if(WIV2.rowIdOf(oid0)===rowId){ if(typeof logError==='function') logError(new Error(errors.join(' · ')),'weekly intl: assign save failed'); return; }
    }
    // Full error list goes to the gated log; user sees a short message only.
    reportError('Σφάλμα αποθήκευσης αντιστοίχισης — δοκιμάστε ξανά', errors);
    return;
  }
  if(asgOffline){
    // v4 only (asgOffline is set only then): atPatch QUEUED the change — not
    // a write. No ✓, no group propagation, no partner assignment, no RT and
    // no VS sync for an assignment the base does not hold yet (principle 2).
    if(btn){btn.disabled=false;if(spin)spin.style.display='none';}
    _wiClosePopover();
    _wiSync('wi-sync-'+rowId,'err','Χωρίς σύνδεση — η ανάθεση μπήκε σε αναμονή, δεν είναι ακόμη στη βάση',oid0);
    WIV2._noteAttempt(oid0,attempt());
    return;
  }
  // Owner audit fix: import groupage (Group ID prefix 'GI-') has
  // no propagation path of its own — unlike the export row.orderIds loop
  // above, a saved import row's OTHER Group ID members never got this
  // assignment written to THEIR OWN record, so the screen showed the group as
  // assigned (via the lead's fields) while a sibling stayed unassigned in
  // Postgres. Query by Group ID rather than trusting row.orderIds, so a row
  // that hasn't (yet) collapsed the whole group still reaches every member.
  // 8/9 (live defect, orders 307/308): the SAME gap exists on an EXPORT row
  // whose matched import belongs to a GI- group — the loop above writes the
  // lead import only (row.importId), so the export's truck reached one member
  // and the other stayed «ΠΡΟΣ ΑΝΑΘΕΣΗ». Resolve the group from whichever
  // import this save touches: the saved import row, or the export's match.
  const giAnchor=row.type==='import'
    ? WINTL.data.imports.find(x=>row.orderIds.includes(x.id))
    : (row.importId ? WINTL.data.imports.find(x=>x.id===row.importId) : null);
  if(giAnchor){
    const savedImp=giAnchor;
    const gid=savedImp?.fields?.['Group ID']||'';
    const written=row.type==='import' ? row.orderIds : [row.importId];
    // Stale/empty guard (owner 8/9 defect item 4): the validation at the top
    // of this function already refuses to reach here with BOTH Truck and
    // Partner empty (toast + early return), so `fields` is never actually
    // empty today — checked again here defensively because a GI- sibling
    // must NEVER receive an emptied Truck+Partner from an assignment-save
    // path. An explicit clear has its own action («Καθαρισμός ανάθεσης»,
    // _wiClear) and its own write — this guard is about a row that reaches
    // here stale, not about blocking that button.
    const hasAssignment=!!((fields['Truck']||[]).length||(fields['Partner']||[]).length);
    if(gid.indexOf('GI-')===0 && hasAssignment){
      const groupFields={
        'Truck':fields['Truck'],'Trailer':fields['Trailer'],'Driver':fields['Driver'],
        'Partner':fields['Partner'],'Is Partner Trip':fields['Is Partner Trip'],
        'Partner Truck Plates':fields['Partner Truck Plates'],'Status':fields['Status'],
        ...(isPartner?{}:{'Partner Rate':null}),   // a partner's fee stays on the load's one member (decision 4, 16/11)
      };
      try{
        const siblings=await LoadGroup.readMembers(gid,true);   // by base (16/11)
        const sibErrors=[];
        for(const sib of siblings){
          if(written.includes(sib.id)) continue; // already written above
          try{
            const res=await atSafePatch(TABLES.ORDERS,sib.id,await _wiPlanPatch(sib.id,groupFields),_wiQuietOpt());
            if(res?.error) throw new Error(res.error.message||res.error.type);
            const fresh=await atGetOne(TABLES.ORDERS,sib.id);
            const wrote=isPartner?getLinkedId(fresh?.fields?.['Partner'])===row.partnerId
              :getLinkedId(fresh?.fields?.['Truck'])===row.truckId;
            if(!wrote) throw new Error('η ανάγνωση πίσω δεν έδειξε την ανάθεση');
            if(!isPartner&&_wiHadFee([sib])) feeGone=true;
          }catch(e){ sibErrors.push(sib.id+': '+(e&&e.message||e)); }
        }
        if(sibErrors.length) reportError('Η ανάθεση γράφτηκε αλλά ΔΕΝ έφτασε σε όλα τα μέλη του groupage εισαγωγών — έλεγξε χειροκίνητα: '+_wiErrList(sibErrors,siblings),sibErrors);
      }catch(e){ console.warn('[wi popover] GI- group propagate:',e&&e.message); }
    }
  }
  _wiClosePopover();

  // P&L feed (5/9, N2): assigning Truck/Driver here is exactly what turns an
  // order "executing" for rt-feed.js (Status Assigned + a vehicle) — but this
  // popover save never called it, so an RT for this trip was only ever created
  // on the NEXT unrelated order-form save. The block above (row.importId &&
  // !row.orderIds.includes(...)) already inherits Truck/Trailer/Driver onto a
  // matched import unconditionally, so rtOnOrderSaved for the export alone is
  // enough — it resolves the match itself via 'Matched Import ID'.
  if(typeof rtOnOrderSaved === 'function'){
    for(const orderId of row.orderIds){
      rtOnOrderSaved(orderId).catch(e => console.warn('[wi popover] rt sync:', e && e.message));
    }
  }

  // PARTNER ASSIGNMENT sync (both export + import rows)
  if(isPartner){
    try{ await _wiCreatePartnerAssignments(row); }
    catch(e){ console.warn('PA upsert error:',e.message); }
  } else {
    // Partner removed → delete PA records
    const allOids=[...row.orderIds];
    if(row.importId && !allOids.includes(row.importId)) allOids.push(row.importId);
    try{ await _wiDeletePartnerAssignments(allOids); }
    catch(e){ console.warn('PA delete error:',e.message); }
  }

  _wiSync('wi-sync-'+rowId,'ok','Η ανάθεση γράφτηκε',oid0); // T3
  // v4 sent _expect: a Worker that did not confirm the check (or one not yet
  // asked) is said with the ✓, never assumed (§g.3, principle 5 — unknown =
  // closed). v1 sends no _expect and keeps today's words.
  toast((row.saved?'Ενημερώθηκε ✓':'Αποθηκεύτηκε ✓')+(feeGone?WI_FEE_GONE:'')+_wiExpectNote(expSent,expChecked));

  // Sync Veroia Switch → NAT_LOADS. The sync reads the order itself (WP-A):
  // this list used to ask for the order WITHOUT the cross-dock, so every truck
  // change rewrote the national load to the ±1 estimate — an assignment must
  // never move the Veroia day. Same one GET per order, now inside the sync.
  try {
    for (const oid of row.orderIds) {
      if (typeof _syncVeroiaSwitch === 'function')
        await _syncVeroiaSwitch(oid);
    }
  } catch(e) {
    // The order save already succeeded; only the downstream VS→NAT_LOADS sync
    // failed. This used to be swallowed to console, so national planning data
    // could silently drift from assignment data with no signal. Tell the user
    // (their save stuck, but national needs a retry) and log it. We do NOT roll
    // back the save here.
    reportError('Η αποθήκευση έγινε, αλλά ο συγχρονισμός με National απέτυχε — άνοιξε ξανά και αποθήκευσε', e);
    if (typeof logError === 'function') logError(e, '_wiSaveFromPopover: VS→NAT_LOADS sync (post-save)');
  }

  await renderWeeklyIntl();
  // true = the assignment is in the base. Every other way out (refused, cancelled, failed, queued offline) gives
  // undefined: the dragged assignment (_wiAsgDrop) writes its second load only after this.
  return true;
}

async function _wiCreatePartnerAssignments(row){
  // Build list of all orders (export + import) with their rates
  const assignments = [];

  // one partner row per load, on the member that carries the fee (_wiRateMemberId, decision 4)
  assignments.push({ orderId: _wiRateMemberId(row), rate: row.partnerRate });
  if(row.importId && !row.orderIds.includes(row.importId)){
    assignments.push({ orderId: row.importId, rate: row.partnerRateImp });
  }

  for(const asgn of assignments){
    try {
      await paUpsert({
        parentType: 'order',
        parentId:   asgn.orderId,
        partnerId:  row.partnerId,
        rate:       asgn.rate,
        status:     'Assigned',
      });
    } catch(err) {
      console.error('PA upsert failed:', asgn.orderId, err.message);
    }
  }
}

async function _wiDeletePartnerAssignments(orderIds){
  for(const oid of orderIds){
    try { await paDelete({ parentType: 'order', parentId: oid }); }
    catch(err) { console.warn('PA delete failed:', oid, err.message); }
  }
}

/* ── DRAG THE ASSIGNMENT ONTO ANOTHER LOAD (owner 8/12/2026) ──────────────
   The box in the middle of a row (truck · driver, or partner) is dragged onto
   another load's box. Owner's answers 8/12: onto a load that has an assignment
   the two EXCHANGE them; onto one without, the assignment moves and the source
   is left «ΠΡΟΣ ΑΝΑΘΕΣΗ»; a partner that lands on a load asks its fee again,
   the old fee offered (the fee is the load's, agreed per load).
   No write path of its own (principle 3): each side is written by the
   popover's save (_wiSaveFromPopover) or by «Καθαρισμός» (_wiClear), so the
   RT, the GI- group, the partner rows and the VS sync follow exactly as when
   the dispatcher does it by hand. Each order keeps its own round trip
   (rt-feed finds an RT by its legs, never by truck): an exchange moves the
   vehicles between the two trips, a move empties the source's trip.
   The target is written first; if it is refused, cancelled or fails nothing
   else is written and the source keeps its assignment. If the target lands
   and the source does not, the toast says so in words — the board then shows
   the same vehicle on both, which is the truth of the base. */
const WI_ASG_KEYS=['truckId','truckLabel','trailerId','trailerLabel','driverId','driverLabel','partnerId','partnerLabel','partnerPlates','partnerRate','partnerRateImp'];
function _wiAsgOf(row){ const a={}; WI_ASG_KEYS.forEach(k=>{ a[k]=row&&row[k]!=null?row[k]:''; }); return a; }
function _wiAsgSet(row,a){ WI_ASG_KEYS.forEach(k=>{ row[k]=a&&a[k]!=null?a[k]:''; }); }
function _wiAsgTxt(a){
  const lbl=(list,id,l)=>l||((WINTL.data[list]||[]).find(x=>x.id===id)||{}).label||'';
  if(a.partnerId) return [lbl('partners',a.partnerId,a.partnerLabel)||'συνεργάτης',a.partnerPlates].filter(Boolean).join(' · ');
  return [[lbl('trucks',a.truckId,a.truckLabel),lbl('trailers',a.trailerId,a.trailerLabel)].filter(Boolean).join(' · '),lbl('drivers',a.driverId,a.driverLabel)].filter(Boolean).join(' · ')||'όχημα';
}
function _wiAsgLoadTxt(row){
  const oid=(row.orderIds&&row.orderIds[0])||row.orderId;
  const rec=WINTL.data.exports.find(x=>x.id===oid)||WINTL.data.imports.find(x=>x.id===oid);
  const n=(row.orderIds||[]).length;
  return _wiOrdTxt(rec,'φορτίο')+(n>1?` (+${n-1})`:'');
}
// The fees a partner needs on a row: its own leg, and an export's matched import (as the popover asks them).
function _wiAsgFees(row,a,key){
  if(!a||!a.partnerId) return [];
  const f=[{k:key+'R',lbl:row.type==='import'?'Κόμιστρο εισαγωγής €':'Κόμιστρο εξαγωγής €',v:a.partnerRate||''}];
  if(row.type!=='import'&&row.importId) f.push({k:key+'I',lbl:'Κόμιστρο εισαγωγής €',v:a.partnerRateImp||''});
  return f;
}
// One dialog: what each load gets, and the fee of every partner that lands. Resolves the fees, or null (cancel).
function _wiAsgDialog(lines,groups,okLabel){
  return new Promise(resolve=>{
    let done=false;
    const overlay=document.getElementById('modalOverlay');
    const fin=v=>{ if(done) return; done=true; mo.disconnect(); closeModal(); resolve(v); };
    const mo=new MutationObserver(()=>{ if(!overlay.classList.contains('open')) fin(null); });
    let body=`<div style="font-size:14px;line-height:1.7">${lines.map(l=>`<div>${escapeHtml(l)}</div>`).join('')}</div>`;
    groups.forEach(g=>{
      body+=`<div style="margin-top:14px;font-size:13px;font-weight:600">${escapeHtml(g.title)}</div><div style="display:flex;gap:10px;margin-top:6px">`
        +g.fees.map(x=>`<label style="display:flex;flex-direction:column;gap:3px;font-size:12px;color:var(--text-mid)">${escapeHtml(x.lbl)}<input class="wi-pop-inp" type="number" step="0.01" min="0" data-fee="${x.k}" value="${escapeHtml(String(x.v))}" style="width:130px"></label>`).join('')+'</div>';
    });
    openModal('Ανάθεση σε άλλο φορτίο','<div id="_wiAsgBox">'+body+'<div id="_wiAsgErr" style="margin-top:10px;font-size:12px;color:var(--danger,#B91C1C)"></div></div>',
      `<button class="btn btn-ghost" id="_wiAsgNo">Ακύρωση</button><button class="btn btn-primary" id="_wiAsgOk">${escapeHtml(okLabel)}</button>`);
    mo.observe(overlay,{attributes:true,attributeFilter:['class']});
    document.getElementById('_wiAsgNo').onclick=()=>fin(null);
    const ok=document.getElementById('_wiAsgOk');
    ok.onclick=()=>{
      // The popover's rule (_wiSaveFromPopover): a fee must be written; 0 is a fee.
      const out={}; let miss=false;
      document.querySelectorAll('#modalBody [data-fee]').forEach(el=>{ const v=String(el.value||'').trim(); if(v===''||!(parseFloat(v)>=0)) miss=true; out[el.dataset.fee]=v; });
      if(miss){ document.getElementById('_wiAsgErr').textContent='Γράψε το κόμιστρο του συνεργάτη (υποχρεωτικό, όπως στην ανάθεση).'; return; }
      fin(out);
    };
    // Enter answers the action, as confirmAction does (openModal focuses the first control: «Ακύρωση» without fees).
    // On this dialog's own box, never on #modalBody: every modal reuses that one, and a listener left there would
    // swallow Enter in every later form (code review 8/12, round 2). The fee-less case is the focused OK button.
    document.getElementById('_wiAsgBox').addEventListener('keydown',ev=>{ if(ev.key==='Enter'){ ev.preventDefault(); ok.click(); } });
    requestAnimationFrame(()=>{ if(!document.querySelector('#modalBody [data-fee]')) ok.focus(); });
  });
}
// One drag at a time: the board repaints only when a save ends, so a second drop would read rows the first one has
// already set in memory and interleave its writes (code review 8/12).
let _wiAsgBusy=false;
async function _wiAsgDrop(srcOid,dstOid){
  if(_wiBlockReadOnly()) return;
  if(!srcOid||!dstOid||srcOid===dstOid) return;
  if(_wiAsgBusy){ toast('Η προηγούμενη μετακίνηση ανάθεσης γράφεται ακόμη — περίμενε να τελειώσει','warn'); return; }
  _wiAsgBusy=true;
  try{ await _wiAsgDropRun(srcOid,dstOid); }
  finally{ _wiAsgBusy=false; }
}
async function _wiAsgDropRun(srcOid,dstOid){
  const rowOf=oid=>{ const id=WIV2.rowIdOf(oid); return id==null?null:(WINTL.rows.find(r=>r.id===id)||null); };
  const src=rowOf(srcOid), dst=rowOf(dstOid);
  if(!src||!dst){ toast('Το φορτίο άλλαξε στο μεταξύ — ξαναδοκίμασε','warn'); return; }
  if(src.id===dst.id) return;
  if(!src.saved){ toast('Το φορτίο που έσυρες δεν έχει ανάθεση','warn'); return; }
  if(src.hasSplitLegs||dst.hasSplitLegs){ toast('Φορτίο σε 2 σκέλη: η ανάθεση αλλάζει στα σκέλη του, με κλικ','warn'); return; }
  const A=_wiAsgOf(src), B=dst.saved?_wiAsgOf(dst):null;
  const srcTxt=_wiAsgLoadTxt(src), dstTxt=_wiAsgLoadTxt(dst);
  // An exchange inside ONE round trip cannot hold: rt_sync_from_order copies each new vehicle onto the whole trip,
  // so the second write would leave both loads with the same one. Unknown trip = refused (principle 5).
  if(B){
    const [ra,rb]=[await _wiRtOf(srcOid),await _wiRtOf(dstOid)];
    if(!ra.ok||!rb.ok){ toast(escapeHtml('Η ανταλλαγή δεν έγινε — '+(!ra.ok?ra.msg:rb.msg)),'warn'); return; }
    if(ra.rt&&rb.rt&&ra.rt.id===rb.rt.id){ toast(escapeHtml(`Η ανταλλαγή δεν γίνεται: ${srcTxt} και ${dstTxt} είναι στο ίδιο δρομολόγιο, με το ίδιο όχημα`),'warn'); return; }
  }
  const lines=[`${dstTxt}: παίρνει ${_wiAsgTxt(A)}`, B?`${srcTxt}: παίρνει ${_wiAsgTxt(B)}`:`${srcTxt}: μένει ΠΡΟΣ ΑΝΑΘΕΣΗ`];
  const groups=[];
  const dstFees=_wiAsgFees(dst,A,'d'), srcFees=_wiAsgFees(src,B,'s');
  if(dstFees.length) groups.push({title:`${_wiAsgTxt(A)} στο ${dstTxt}`,fees:dstFees});
  if(srcFees.length) groups.push({title:`${_wiAsgTxt(B)} στο ${srcTxt}`,fees:srcFees});
  const fees=await _wiAsgDialog(lines,groups,B?'Ανταλλαγή':'Μετακίνηση');
  if(!fees) return;
  _wiClosePopover();
  // The source is set to what it will hold BEFORE the target's save: its same-day check (_wiSameDayConflict reads
  // WINTL.rows) must not count the vehicle that is leaving it. Restored if the target is not written.
  const srcPrev=_wiAsgOf(src), dstPrev=_wiAsgOf(dst);
  _wiAsgSet(src,B||{});
  _wiAsgSet(dst,{...A,partnerRate:A.partnerId?fees.dR:'',partnerRateImp:A.partnerId?(fees.dI||''):''});
  if((await _wiSaveFromPopover(dst.id))!==true){
    _wiAsgSet(src,srcPrev); _wiAsgSet(dst,dstPrev);
    // Refused, cancelled, failed, conflicting or queued offline: the target's own slot says which. The source was
    // not touched — said here, because a queued target lands later and would then share the vehicle with it.
    toast(escapeHtml(`${srcTxt}: η ανάθεση δεν άλλαξε — αν ${dstTxt} γραφτεί αργότερα, διόρθωσε με κλικ`),'warn');
    return;
  }
  // The save re-read the week: the source is found again by its order.
  const src2=rowOf(srcOid);
  let ok2=false;
  if(src2){
    if(B){ _wiAsgSet(src2,{...B,partnerRate:B.partnerId?fees.sR:'',partnerRateImp:B.partnerId?(fees.sI||''):''}); ok2=(await _wiSaveFromPopover(src2.id))===true; }
    else ok2=(await _wiClear(src2.id,{asked:true}))===true;
  }
  if(!ok2){
    const msg=`${dstTxt} πήρε ${_wiAsgTxt(A)}, αλλά ${srcTxt} ΔΕΝ άλλαξε και έχει ακόμη την ίδια ανάθεση — διόρθωσέ το με κλικ στο πλαίσιό του`;
    toast(escapeHtml(msg),'warn');
    if(typeof logError==='function') logError(new Error('asg drop: second load not written'),'weekly intl: assignment drag');
  }
}


// «Καθαρισμός ανάθεσης» (rewritten 4/10/2026 — owner «Η ανάθεση δεν κλειδώνει
// ποτέ», + stock-lots finding B-08 «Καθαρισμός ανάθεσης δεν καθαρίζει τα μέλη
// της ομάδας»).
// WHO is cleared: every member of the row's groups, not only the visible ids.
// Before, `row.orderIds + row.importId` reached the exports and the import
// LEAD only — the other GI- members kept Truck/Driver/'Assigned' while the
// toast said «καθαρίστηκε ✓» and their RT kept crediting the wrong trip (13
// live GI groups on 4/10, all of 2 members). Same discovery as _wiRemoveImport
// (_wiGiGroup) for the import side, a Group ID read for the export group.
// The GROUP ITSELF stays: Group ID / Matched Import ID are not written here —
// the orders still travel together, only without a vehicle, and the next
// assignment of the row reaches all of them again. Breaking a group is
// «Διάλυση»/«Ακύρωση groupage», a different action.
// EXECUTING orders (In Transit/Delivered) are cleared too, after ONE confirm
// that names them; their Status is never touched (only Assigned → Pending, as
// since 28/9 / B-43). Cancel = nothing written.
// RT LEG FIRST, decided per round trip (P1 RT-1193, 30/9): rt_sync_from_order
// copies a cleared (NULL) vehicle onto the whole RT and every sibling leg, and
// dl_sync_from_rt then drops the payroll. So:
//   • an RT whose legs are ALL being cleared here keeps its legs — nobody
//     else is on it, the RT losing its vehicle (and the payroll line going /
//     being flagged) is exactly the clear, and it works on a closed RT too
//     (the Worker refuses leg DELETE on closed/complete RTs, 409);
//   • an RT that also carries an order NOT being cleared (a rotation leg,
//     a leg of another row) gets each cleared order's leg DELETEd FIRST, so
//     the vehicle clear below cannot reach the others. Any DELETE failure —
//     or an RT lookup that fails — stops the whole clear before a single
//     vehicle is written. All trips are looked up BEFORE the confirm, and a
//     trip of this kind that is closed/complete refuses the whole clear up
//     front (review 4/10, M2): the Worker would 409 its leg DELETE, and
//     finding that out after another trip's legs already left would strand
//     those orders off their trip with their vehicle still on.
//     Lookup and leave go through the shared helpers
//     _wiRtOf / _wiRtLeave (fix/unmatch-leg-first) — one leg-first rule, one
//     place; this function only adds the per-RT decision.
async function _wiClear(rowId,opt){
  const row=WINTL.rows.find(r=>r.id===rowId);if(!row) return;
  const oid0=(row.orderIds&&row.orderIds[0])||row.orderId;   // the slot's order, at the start (P1, _wiSync)
  const allOrderIds=[...row.orderIds];
  const add=id=>{ if(id&&!allOrderIds.includes(id)) allOrderIds.push(id); };
  add(row.importId);
  const impSide=new Set(row.type==='export'&&row.importId?[row.importId]:[]);   // the matched import's load: its own fee
  try{
    // Export group: every live member sharing the lead's Group ID (the board
    // may show only this week's members). Import side: the GI- group of the
    // import row itself, or of the export's matched import.
    const expGid=row.type==='export'
      ? String(WINTL.data.exports.find(x=>x.id===row.orderIds[0])?.fields?.['Group ID']||'') : '';
    if(expGid){
      const sibs=await LoadGroup.readMembers(expGid,false,true);   // by base (16/11); a cancelled member is cleared too
      sibs.forEach(s=>add(s.id));
    }
    const giFrom=row.type==='import'?row.orderId:row.importId;
    if(giFrom) (await _wiGiGroup(giFrom,undefined,true)).members.forEach(id=>{ add(id); if(row.type==='export') impSide.add(id); });   // a cancelled member is cleared too
  }catch(e){ reportError('Δεν διαβάστηκαν τα μέλη της ομάδας — ο καθαρισμός ΔΕΝ έγινε',e); return; }

  // RT legs first (see the header): find each order's live RT (_wiRtOf —
  // a failed or uncertain lookup stops everything), then decide per RT
  // whether anyone outside this clear rides on it. Reads only, before the
  // confirm, so a refusal costs nothing.
  const byRt={}; const clearedPg=new Set();
  for(const oid of allOrderIds){
    const at=await _wiRtOf(oid);
    if(!at.ok){ toast('Ο καθαρισμός ΔΕΝ έγινε — '+at.msg,'warn'); return; }
    clearedPg.add(at.pg);
    if(at.rt) (byRt[at.rt.id]=byRt[at.rt.id]||{rt:at.rt,oids:[]}).oids.push(oid);
  }
  const mixed=Object.values(byRt).filter(({rt})=>(rt.ct_rt_legs||[]).some(l=>l.nat_load_id!=null||!clearedPg.has(Number(l.order_id))));
  const closedMixed=mixed.filter(({rt})=>rt.status==='closed'||rt.status==='complete');
  if(closedMixed.length){
    const names=[]; for(const x of closedMixed) names.push('το '+(await _wiRtTxt(x.rt)));
    toast(escapeHtml('Ο καθαρισμός ΔΕΝ έγινε — '+PlainRef.list(names,9)+(names.length>1?' είναι κλειστά και έχουν':' είναι κλειστό και έχει')+' κι άλλες παραγγελίες· αφαίρεση από κλειστό δρομολόγιο δεν επιτρέπεται — ζήτα από τον owner'),'warn');
    return;
  }

  const live=await _wiLiveOrders(allOrderIds);
  const execs=live.filter(x=>WI_EXECUTING.includes(x.st));
  // closedOk=true: after the refusal above, every closed trip left here is
  // cleared whole (its legs stay), so the clear really works on it.
  const ask=execs.length
    ? _wiExecConfirmText(execs,'Καθαρισμός ανάθεσης ('+allOrderIds.length+(allOrderIds.length===1?' παραγγελία':' παραγγελίες')+') — περιλαμβάνει παραγγελία που έχει ήδη εκτελεστεί. Αφαιρείται το όχημα.',true)
    : (allOrderIds.length>1?'Καθαρισμός ανάθεσης; Αδειάζουν '+allOrderIds.length+' παραγγελίες (όλα τα μέλη της ομάδας).':'Καθαρισμός ανάθεσης;');
  // opt.asked: the dragged assignment (_wiAsgDrop) already said «μένει ΠΡΟΣ ΑΝΑΘΕΣΗ» in its one dialog. An executing
  // order is still asked here: that dialog could not name it.
  if(!(opt&&opt.asked&&!execs.length)&&!(await confirmAction(ask,{title:execs.length?'Καθαρισμός σε εκτελεσμένη':'Επιβεβαίωση',confirmLabel:'Καθαρισμός'}))) return;
  _wiSync('wi-sync-'+rowId,'pend','Καθαρισμός ανάθεσης…',oid0);

  for(const {rt,oids} of mixed){
    for(const oid of oids){
      const leave=await _wiRtLeave(oid);
      if(!leave.ok){
        _wiSync('wi-sync-'+rowId,'err','Ο καθαρισμός ΔΕΝ έγινε',oid0);
        toast(escapeHtml('Ο καθαρισμός σταμάτησε (το '+(await _wiRtTxt(rt))+' έχει κι άλλα σκέλη) — '+leave.msg),'warn');
        return;
      }
    }
  }

  // One member holds the fee of its WHOLE load (_wiRateMemberId), the export and the matched import apart. It goes only
  // when every member of that load is planned: an executing one may still be owed, as its PARTNER ASSIGNMENT row (below),
  // and an unknown status counts the same.
  const feeStays=id=>live.some(x=>impSide.has(x.id)===impSide.has(id)&&(x.st===null||WI_EXECUTING.includes(x.st)));
  const errors=[];
  for(const {id:orderId,st} of live){
    try{
      // No vehicle = nothing assigned (28/9, order 387 / auditor B-43): only
      // 'Assigned' goes back to Pending. In Transit/Delivered keep their
      // Status (owner 4/10), and an unknown status (read failed, st===null)
      // is left as it is rather than guessed.
      const clearPatch={
        'Truck':[],'Trailer':[],'Driver':[],'Partner':[],
        'Is Partner Trip':false,'Partner Truck Plates':'',
      };
      if(st==='Assigned') clearPatch['Status']='Pending';
      if(!feeStays(orderId)) clearPatch['Partner Rate']=null;
      const res=await atSafePatch(TABLES.ORDERS,orderId,clearPatch);
      if(res?.error) throw new Error(res.error.message||res.error.type);
      // Χωρίς ανάθεση δεν υπάρχει ανταλλαγή: ο feeder σβήνει την εκκρεμή κίνηση
      // partner (τις οριστικές δεν τις αγγίζει — είναι ιστορικό).
      if (typeof plOnIntlPartnerAssigned === 'function') plOnIntlPartnerAssigned(orderId);
    }catch(err){ errors.push(err.message); }
  }
  if(errors.length){ _wiSync('wi-sync-'+rowId,'err','Ο καθαρισμός ΔΕΝ γράφτηκε στη βάση',oid0); toast('Ο καθαρισμός απέτυχε: '+errors[0].slice(0,50),'warn');return;}

  // PARTNER ASSIGNMENT rows of EXECUTING orders stay (review 4/10, M3): a
  // partner trip that already ran is a payable (its rate reaches the RT P&L as
  // ct_v_rt_costs.partner_planned) — history is never deleted (owner 23/8).
  // Only the planning ones go, as before the never-locks change.
  const execIds=execs.map(x=>x.id);
  try{ await _wiDeletePartnerAssignments(allOrderIds.filter(id=>!execIds.includes(id))); }
  catch(e){ console.warn('PA delete error:',e.message); }

  _wiSync('wi-sync-'+rowId,'ok','Η ανάθεση καθαρίστηκε',oid0);
  const feeOf=stays=>_wiHadFee(live.filter(x=>feeStays(x.id)===stays).map(x=>({fields:x.f})));
  toast((allOrderIds.length>1?'Η ανάθεση καθαρίστηκε σε '+allOrderIds.length+' παραγγελίες ✓':'Η ανάθεση καθαρίστηκε ✓')+(feeOf(false)?WI_FEE_GONE:'')+(feeOf(true)?WI_FEE_KEPT:''));
  WINTL.ui.openRow=null;
  await renderWeeklyIntl();
  return true;
}

/* ── CONTEXT MENU ──────────────────────────────────────────────────── */
// Owner (10/8) listed ONLY combinations ≤33 pallets; superseded 9/10 by the
// rule below — 33 is asked, never hidden or refused.
// The records of a row: their pallets AND their pallet types decide the
// capacity (_wiPalCap), so the stock panel counts records, not a sum.
function _wiRowRecs(row){
  if(!row) return [];
  if(row.type==='import'){
    // D1 (stock plan §6.7): a GI group row carries every member in orderIds —
    // the lead alone under-counted the group against the capacity.
    return (row.orderIds||[row.orderId]).map(oid=>WINTL.data.imports.find(r=>r.id===oid)).filter(Boolean);
  }
  return (row.orderIds||[]).map(oid=>WINTL.data.exports.find(r=>r.id===oid)).filter(Boolean);
}
/* ── 33 PALLETS: A WARNING, NEVER A BLOCK (owner 9/10/2026) ───────────────
   «Το φορτίο είχε 35 παλ. Ο οδηγός απλά έσπασε με τα χέρια τις 2 παλ και
   χώρεσαν. Άρα θέλουμε να δίνεται η δυνατότητα να υπερτερούν τις 33.» A hard
   33 refused Παντελής's real 35-pallet import groupage: what fits depends on
   the trailer and on how the load is built, which the board cannot know.
   Before this the cap lived in nine places of this file (only the stock
   panel treated it as a warning) — every groupage/join path now uses THESE
   and no 33 of its own (αρχή 3): a candidate is never hidden or disabled for
   capacity, the running sum turns red past 33, the action asks ONCE with the
   numbers before anything is written, the success toast says the total.
   Cancel writes nothing. The other refusals (Cancelled, rota leg, lot, piece,
   split, assignment, read-only) are untouched — they are facts, not a guess.
   Since 17/11 the capacity is no fixed 33: it follows the orders' Pallet Type
   (core/load-plan.js — 33 euro, 26 industrial, fewer for a mix), so every
   rule here takes the load's RECORDS, never a bare number. */
function _wiPalCap(recs){ return LoadPlan.tally((recs||[]).map(r=>({n:r&&r.fields&&r.fields['Total Pallets'],type:r&&r.fields&&r.fields['Pallet Type']}))).cap; }
function _wiPalOver(recs){ return _wiRecsPals(recs)>_wiPalCap(recs); }
function _wiRecsPals(recs){ return (recs||[]).reduce((s,r)=>s+(+((r&&r.fields&&r.fields['Total Pallets'])||0)),0); }
// The success toast's tail: '' within the capacity, « (35 π. — πάνω από 33)» past it.
function _wiPalNote(recs){ return _wiPalOver(recs)?` (${_wiRecsPals(recs)} π. — πάνω από ${_wiPalCap(recs)})`:''; }
// The one question, asked by the action the user started (panel button or
// drop), never once per order it writes. base = the load's records, adds =
// one record list per picked candidate. true = within 33 (nothing asked);
// 'over' = past 33 and the dispatcher said «Να μπει» (passed on as palOk);
// false = cancelled: the caller writes nothing. A cancel is the dispatcher's
// choice, not a failure — nothing goes to app_errors.
async function _wiPalConfirm(base,adds){
  const all=[].concat(base||[],...adds), parts=[_wiRecsPals(base),...adds.map(_wiRecsPals)], t=parts.reduce((s,n)=>s+n,0);
  if(!_wiPalOver(all)) return true;
  const cap=_wiPalCap(all);
  return (await confirmAction(`Σύνολο ${parts.join(' + ')} = ${t} παλέτες — πάνω από ${cap}. Να μπει;\n\n${_wiJoinPalText(base,[].concat(...adds))}`,
    {title:`Πάνω από ${cap} παλέτες`,confirmLabel:'Να μπει'}))?'over':false;
}
/* ── FLAT MENU + SMALL ANCHORED PANEL (owner 7/9) ─────────────────────────
   Redesign: the right-click menus used to mix ACTIONS with inline CANDIDATE
   LISTS (a header line + N buttons stuffed into the menu itself — «Ομαδοποίηση»,
   «⤷ Σκέλος προώθησης», «Μεταφορά εβδομάδας» all worked this way). Owner
   7/9: right-click shows ONE flat list of actions; picking one that needs
   more input opens a single small panel next to the row (#wi-panel) instead
   of growing the menu. The panel reuses the assign popover's positioning/
   escape/outside-click plumbing (_wiOpenPopover/_wiPopoverOutside) so the two
   anchored surfaces in this screen behave identically to the user. Every
   handler underneath (_wiRotAdd, _wiDoSplit, _wiImpShift…) is
   unchanged — only how the user reaches it moved. */
function _wiCtxBtn(label,fnStr,danger){
  return `<button class="wi-ctx-i${danger?' d':''}" onclick="${fnStr};_wiCtxClose()">${label}</button>`;
}
function _wiCtxBtnDisabled(label,title){
  return `<button class="wi-ctx-i dis" disabled title="${escapeHtml(title||'')}">${label}</button>`;
}
function _wiCtxClose(){
  const el=document.getElementById('wi-ctx');
  if(!el) return;
  const wasOpen=el.style.display==='block';
  el.style.display='none';
  const rf=el._returnFocus; el._returnFocus=null;
  // Escape/outside-click AND a normal action click both funnel through here —
  // for an action that opens the panel next, the panel's own focus (set on
  // its own next frame) simply wins a moment later. Harmless either way.
  // tabindex="-1": see the identical note in _wiPanelClose below — a plain
  // row <div> has none, and .focus() is a silent no-op without it.
  if(wasOpen&&rf){ try{ if(!rf.hasAttribute('tabindex')) rf.setAttribute('tabindex','-1'); rf.focus(); }catch(_){} }
}
// ↑↓ moves focus among enabled items, Enter activates the focused <button>
// natively, Escape closes. One listener for the module (checks display
// itself) rather than add/remove per open — the menu opens/closes often.
function _wiCtxKeydown(e){
  const ctx=document.getElementById('wi-ctx');
  if(!ctx||ctx.style.display!=='block') return;
  if(e.key==='Escape'){ e.preventDefault(); _wiCtxClose(); return; }
  if(e.key!=='ArrowDown'&&e.key!=='ArrowUp') return;
  const items=[...ctx.querySelectorAll('.wi-ctx-i:not([disabled])')];
  if(!items.length) return;
  e.preventDefault();
  const i=items.indexOf(document.activeElement);
  const next=e.key==='ArrowDown'?(i+1+items.length)%items.length:(i-1+items.length)%items.length;
  items[next].focus();
}
document.addEventListener('keydown',_wiCtxKeydown);

// Row DOM lookup shared by every panel opener — every row wrapper (export,
// import, rotation-leg) carries data-row-id (see _wiRowHTML/_wiImpRowHTML/
// _wiLegRowHTML), so one selector anchors all of them without threading the
// clicked element through each menu handler.
function _wiAnchorFor(rowId){ return document.querySelector(`[data-row-id="${rowId}"]`); }
function _wiAnchorForOrder(orderId){
  const row=WINTL.rows.find(r=>(r.orderIds&&r.orderIds.includes(orderId))||r.orderId===orderId);
  return row?_wiAnchorFor(row.id):null;
}
// «Route · dates» caption shown under the panel title (owner 7/9 brief) —
// the row's own first leg, not the full multi-stop breakdown the board
// itself shows; the panel only needs to remind, not re-render, the row.
function _wiPanelCtxLine(row){
  const isImp=row.type==='import';
  const o=isImp?WINTL.data.imports.find(r=>r.id===row.orderId)
    :WINTL.data.exports.find(r=>r.id===row.orderIds?.[0]);
  if(!o) return '';
  const f=o.fields||{};
  const ld=f['Loading DateTime']?_wk3D(_wiFmt(f['Loading DateTime'])):'—';
  const dd=f['Delivery DateTime']?_wk3D(_wiFmt(f['Delivery DateTime'])):'—';
  // The board's place chain (_wiPlaceStr): «Loading/Delivery Summary» alone
  // is not a facade field and read «—» on most rows (critic-5 S5-08, K11).
  return `${ld} ${_wiClean(_wiPlaceStr(f,'load'))} → ${dd} ${_wiClean(_wiPlaceStr(f,'del'))}`;
}

function _wiPanelOpen(anchorEl,title,ctxLine,bodyHtml,footerHtml){
  const panel=document.getElementById('wi-panel');
  if(!panel) return;
  panel._returnFocus=anchorEl||document.activeElement;
  panel.innerHTML=`
    <div class="wi-panel-hd">
      <div class="wi-panel-title">${title}</div>
      <button class="wi-panel-x" onclick="_wiPanelClose()" title="Κλείσιμο" aria-label="Κλείσιμο">✕</button>
    </div>
    ${ctxLine?`<div class="wi-panel-ctx">${ctxLine}</div>`:''}
    <div class="wi-panel-body">${bodyHtml}</div>
    ${footerHtml?`<div class="wi-panel-ft">${footerHtml}</div>`:''}`;
  const rect=(anchorEl&&anchorEl.getBoundingClientRect)?anchorEl.getBoundingClientRect():null;
  const w=360;
  let left=rect?rect.left:(window.innerWidth-w)/2;
  if(left+w>window.innerWidth-12) left=window.innerWidth-w-12;
  if(left<10) left=10;
  let top=rect?rect.bottom+6:(window.innerHeight-300)/2;
  Object.assign(panel.style,{width:w+'px',left:`${left}px`,top:`${Math.max(10,top)}px`,display:'block'});
  document.addEventListener('keydown',_wiPanelKeydown);
  setTimeout(()=>document.addEventListener('click',_wiPanelOutside,{capture:true}),10);
  requestAnimationFrame(()=>{
    // Flip above the anchor if the panel (now laid out) would overflow the
    // bottom — its height varies per action, so this can only run after render.
    const h=panel.offsetHeight;
    if(rect&&top+h>window.innerHeight-12) panel.style.top=`${Math.max(10,rect.top-h-6)}px`;
    const f=panel.querySelector('input,select,textarea,button,[tabindex]:not([tabindex="-1"])');
    if(f) f.focus();
  });
}
function _wiPanelClose(){
  const panel=document.getElementById('wi-panel');
  if(!panel||panel.style.display!=='block') return;
  panel.style.display='none';
  panel.innerHTML='';
  document.removeEventListener('click',_wiPanelOutside,{capture:true});
  document.removeEventListener('keydown',_wiPanelKeydown);
  const rf=panel._returnFocus; panel._returnFocus=null;
  // The anchor is usually a plain row <div> (see _wiAnchorFor) with no
  // tabindex — .focus() on it is a silent no-op in every browser without
  // one. tabindex="-1" makes it script-focusable without adding it to Tab
  // order or leaving a hover/click focus ring behind (owner brief: focus
  // must actually return to the row, not just visually appear to).
  if(rf){ try{ if(!rf.hasAttribute('tabindex')) rf.setAttribute('tabindex','-1'); rf.focus(); }catch(_){} }
}
function _wiPanelOutside(e){
  const panel=document.getElementById('wi-panel');
  if(panel&&panel.style.display==='block'&&!panel.contains(e.target)) _wiPanelClose();
}
function _wiPanelKeydown(e){
  if(e.key==='Escape'){ e.preventDefault(); e.stopPropagation(); _wiPanelClose(); }
}
// Modal's busy-disable (modalSetBusy) equivalent for the panel footer — used
// by _wiDoSplit, which used to run inside a modal.
function _wiPanelSetBusy(busy){
  const ft=document.querySelector('#wi-panel .wi-panel-ft');
  if(!ft) return;
  ft.querySelectorAll('button').forEach(b=>{
    if(busy){ if(!b.disabled){ b.disabled=true; b.dataset.busyLock='1'; } }
    else if(b.dataset.busyLock){ b.disabled=false; delete b.dataset.busyLock; }
  });
}

// Ρότα: search + radio-select over the SAME candidate list _wiCtx/_wiImpCtx
// used to dump straight into the menu (_wiRotCands, unchanged) — confirm
// hands off to the existing _wiRotAdd, unchanged.
// Ρότα, αντίστροφη κατεύθυνση (owner 22/9, ζωντανά: ο Παντελής έκανε δεξί κλικ
// στη MyDay 367 και ήθελε να την προσαρτήσει ΑΥΤΗ μετά τη Stryama 364 — το
// πάνελ έψαχνε μόνο το ΕΠΟΜΕΝΟ φορτίο μετά τη δική της παράδοση). Υποψήφιοι
// ΓΟΝΕΙΣ = γραμμές του ίδιου Weekly με ανάθεση (φορτηγό ή συνεργάτης), χωρίς
// Rotation ID, με παράδοση ≤ φόρτωση αυτού + 1 ημέρα (ίδιο lag με _wiRotCands,
// αντίστροφα), κατά παράδοση desc. Ταιριασμένες εισαγωγές μετρούν (έχουν γραμμή
// στο WINTL.rows κι ας ζωγραφίζονται μέσα στην εξαγωγή) — εκεί ελευθερώνεται
// το φορτηγό. Επιστρέφει [{rowId,lbl}]· stats.parentsCut = πόσοι κόπηκαν από
// την ημερομηνία.
function _wiRotParents(row,stats){
  const oid=row.type==='import'?row.orderId:row.orderIds?.[0];
  const o=WINTL.data.exports.find(x=>x.id===oid)||WINTL.data.imports.find(x=>x.id===oid);
  if(!o) return [];
  const myLoad=String(o.fields['Loading DateTime']||'');
  const maxDeliv=myLoad?toLocalDate(new Date(new Date(myLoad).getTime()+86400000)):'';
  if(stats){ stats.maxDeliv=maxDeliv; stats.parentsCut=0; }
  const excludeIds=new Set([...(row.orderIds||[]),oid,row.importId,row.matchedTo].filter(Boolean));
  const out=[];
  for(const r of WINTL.rows){
    if(r.id===row.id||(r.legOf||r.crossLeg)||r.adj) continue;
    if(!(r.truckId||r.partnerId)) continue;
    const pOid=r.type==='import'?r.orderId:r.orderIds?.[0];
    if(!pOid||excludeIds.has(pOid)) continue;
    const po=WINTL.data.exports.find(x=>x.id===pOid)||WINTL.data.imports.find(x=>x.id===pOid);
    if(!po||po.fields['Rotation ID']) continue;
    const pDeliv=String(po.fields['Delivery DateTime']||po.fields['Loading DateTime']||'');
    if(!pDeliv||pDeliv>maxDeliv){ if(stats) stats.parentsCut++; continue; }
    const who=[r.truckLabel||r.partnerLabel,r.driverLabel].filter(Boolean).join(' · ');
    out.push({rowId:r.id,pDeliv,lbl:`${who||'—'} · παράδοση ${_wk3D(_wiFmt(pDeliv))} ${_wk3Loc(po.fields['Delivery Summary']||'—')}`});
  }
  out.sort((a,b)=>b.pDeliv.localeCompare(a.pDeliv));
  return out;
}
function _wiPanelRota(rowId){
  const row=WINTL.rows.find(r=>r.id===rowId); if(!row) return;
  const stats={};
  const cands=_wiRotCands(row,stats);
  const parents=_wiRotParents(row,stats);
  // The panel says what it left out and why — a dispatcher who KNOWS a load
  // exists must not read «none» (Παντελής 22/9, αρχή 1).
  const why=[stats.beforeDate?`${stats.beforeDate} που φορτώνουν πριν τις ${stats.minLoad?_wk3D(_wiFmt(stats.minLoad)):'—'}`:'',
             stats.inRota?`${stats.inRota} ήδη σε άλλη ρότα`:''].filter(Boolean).join(' · ');
  const note=why?`<div class="wi-panel-note dim" style="margin-top:6px">Εκτός λίστας: ${why}</div>`:'';
  // One radio group, two directions: «leg:<oid>» = that load follows THIS
  // row· «par:<rowId>» = THIS row follows that parent (_wiRotAdd reversed).
  // Live 22/9: 12 candidates, the list's 220px showed the first 7 and the
  // scrollbar is invisible on macOS until you scroll — the dispatcher read
  // «MyDay is not offered». The count in the caption and a taller list make
  // the hidden rest a stated fact, not a surprise (αρχή 1).
  const legs=cands.length
    ? `<div class="wi-panel-note" style="margin-bottom:4px;font-weight:600">${cands.length} υποψήφια φορτία${cands.length>8?' — κύλισε ή αναζήτησε':''}</div>
       <input class="form-input" id="wiRotaSearch" placeholder="Αναζήτηση…" oninput="_wiPanelRotaFilter(this.value)" style="margin-bottom:8px">
       <div class="wi-panel-list" id="wiRotaList" style="max-height:min(320px,45vh)">${cands.map((c,i)=>`
        <label class="wi-panel-opt" data-txt="${escapeHtml(c.lbl.toLowerCase())}">
          <input type="radio" name="wiRotaPick" value="leg:${c.oid}" ${i===0?'checked':''}>
          <span>${c.lbl}</span>
        </label>`).join('')}</div>${note}`
    : `<div class="wi-panel-empty">Κανένα διαθέσιμο φορτίο${why?` — εκτός λίστας: ${why}`:' από την προηγούμενη της παράδοσης και μετά'}</div>`;
  const parNote=stats.parentsCut?`<div class="wi-panel-note dim" style="margin-top:6px">Εκτός λίστας: ${stats.parentsCut} με παράδοση μετά τις ${stats.maxDeliv?_wk3D(_wiFmt(stats.maxDeliv)):'—'}</div>`:'';
  const pars=`<div class="wi-panel-note" style="margin-top:12px;font-weight:600">Ή: προσάρτηση αυτού ως σκέλος ΜΕΤΑ από…${parents.length?` (${parents.length})`:''}</div>`+(parents.length
    ? `<div class="wi-panel-list" id="wiRotaParents" style="max-height:min(240px,30vh)">${parents.map(p=>`
        <label class="wi-panel-opt" data-txt="${escapeHtml(p.lbl.toLowerCase())}">
          <input type="radio" name="wiRotaPick" value="par:${p.rowId}" ${!cands.length?'checked':''}>
          <span>${p.lbl}</span>
        </label>`).join('')}</div>${parNote}`
    : `<div class="wi-panel-empty">Καμία ανατεθειμένη γραμμή με παράδοση ως ${stats.maxDeliv?_wk3D(_wiFmt(stats.maxDeliv)):'—'}${parNote}</div>`);
  const body=legs+pars;
  const footer=(cands.length||parents.length)
    ? `<button class="btn btn-ghost" onclick="_wiPanelClose()">Άκυρο</button>
       <button class="btn btn-primary" onclick="_wiPanelRotaGo(${rowId})">Σύνδεση</button>`
    : `<button class="btn btn-ghost" onclick="_wiPanelClose()">Κλείσιμο</button>`;
  // A matched import has no row element (it renders inside the export row):
  // anchor the panel on the pair's row instead of falling to screen centre.
  const anchor=_wiAnchorFor(rowId)||(row.matchedTo?_wiAnchorForOrder(row.matchedTo):null);
  _wiPanelOpen(anchor,'⤷ Σκέλος προώθησης (ρότα)',_wiPanelCtxLine(row),body,footer);
}
function _wiPanelRotaFilter(q){
  q=(q||'').toLowerCase();
  document.querySelectorAll('#wiRotaList .wi-panel-opt').forEach(el=>{
    el.style.display=(el.dataset.txt||'').includes(q)?'':'none';
  });
}
function _wiPanelRotaGo(rowId){
  const sel=document.querySelector('input[name="wiRotaPick"]:checked');
  if(!sel){ toast('Επίλεξε ένα φορτίο','warn'); return; }
  const [dir,val]=[sel.value.slice(0,4),sel.value.slice(4)];
  _wiPanelClose();
  if(dir==='par:'){
    const row=WINTL.rows.find(r=>r.id===rowId); if(!row) return;
    const thisOid=row.type==='import'?row.orderId:row.orderIds?.[0];
    _wiRotAdd(parseInt(val,10),thisOid);   // reversed: the chosen parent, THIS as its leg
  } else {
    _wiRotAdd(rowId,val);
  }
}

// Ανάθεση: the menu item just opens the EXISTING assign popover (own
// positioning/escape already built, owner brief — left untouched) anchored
// to the row instead of the click point that opened the context menu.
function _wiPanelAssign(rowId,isImp,impId){
  const anchorEl=_wiAnchorFor(rowId)||document.body;
  const fakeEvent={currentTarget:anchorEl,stopPropagation(){}};
  if(isImp) _wiOpenImpPopover(fakeEvent,impId,rowId);
  else _wiOpenPopover(fakeEvent,rowId);
}
// Εκτύπωση: same group/single, export/import branching the per-row ⎙ icons
// already used — just reachable from the menu too now.
function _wiMenuPrint(rowId,isImp){
  const row=WINTL.rows.find(r=>r.id===rowId); if(!row) return;
  if(isImp){
    if(row.orderIds.length>1) _wiPrintImpGroup(rowId);
    else _wiPrintImp(row.orderId,!!row.partnerId);
  }else{
    if(row.orderIds.length>1) _wiPrintGroup(rowId);
    else _wiPrint(rowId,'export');
  }
}

// The item-building half of _wiCtx (TECH_DESIGN §a.5): the same HTML, now
// callable by the v4 per-load menu, which gathers items instead of copying
// them (principle 3). `row.id` stands where `rowId` stood — the same value.
// The plates of a row as clients and the border want them (item 16, 13/10).
function _wiPlatesOf(row){
  if(!row||!row.saved||typeof platesText!=='function') return '';
  const D=WINTL.data;
  const partner=row.partnerLabel||D.partners.find(p=>p.id===row.partnerId)?.label||'';
  return partner?platesText('','',row.partnerPlates)
    :platesText(row.truckLabel||D.trucks.find(t=>t.id===row.truckId)?.label||'',row.trailerLabel||D.trailers.find(t=>t.id===row.trailerId)?.label||'');
}
function _wiCopyPlates(rowId){ copyPlates(_wiPlatesOf(WINTL.rows.find(r=>r.id===rowId))); }
// A groupage is built and ordered only in the international form (owner 15/11, decision 3 of
// docs/design/redesign-2026-11/groupage-from-the-form.md: the board's windows «Groupage εξαγωγών…»,
// «Groupage εισαγωγών…» and the order card «go»). They wrote the order of the members (the Group ID
// list) but never the place of each point (113 «Load Seq»), so the board and the form would have kept
// two orders that disagree (αρχή 3). The board keeps one door into the form instead:
//   - a groupage: «Άνοιγμα στη φόρμα» — the form opens the whole load from any member (IntlGroup.openFrom);
//   - a single load: «Κάν' το groupage» — the same form, already switched to «Groupage», this order first
//     (owner 15/11, decision 4: «Η πρώτη παραγγελία που θα είναι συμπληρωμένη θα είναι η αρχική»).
// A groupage's item names the ROW, not an order: the v4 menu files an item that names an order under
// that member's submenu, and this one belongs to the whole load. isImp only tells the v4 menu the
// section of a single load's item (WI4.menuSection, SIDE_ARG_FNS).
function _wiGroupFormItem(row,isImp){
  if(!row) return '';
  const isGroup=(row.orderIds||[]).length>1;
  // A lot (warehouse batch) is never part of a load until the DB rule changes (decision 2, owner 15/11).
  if(!isGroup&&_wiLotHeld(row)) return '';
  const label=isGroup?'Άνοιγμα στη φόρμα':'Κάν\' το groupage';
  if(typeof IntlGroup==='undefined'||!IntlGroup.on()) return _wiCtxBtnDisabled(label,'Η φόρμα groupage είναι κλειστή');
  const oid=isImp?row.orderId:row.orderIds[0];
  return _wiCtxBtn(label,isGroup?`_wiGroupOpen(${row.id})`:`_wiGroupForm('${oid}',${isImp?'true':'false'},true)`);
}
async function _wiGroupForm(oid,isImp,makeGroup){
  // Also the window's other-week orders, as _wk3Edit (a rota leg's «συνέχεια», owner 8/11).
  const rec=_wiRecOf(oid)||(WINTL.data.away||[]).find(r=>r.id===oid);
  if(!rec||typeof openIntlEditWith!=='function'){ reportError('Η φόρμα παραγγελίας δεν άνοιξε — ανανέωσε τη σελίδα',null,'warn'); return; }
  await openIntlEditWith(oid,rec.fields);
  // The form opens a single load as «Απλό φορτίο»; the switch is the form's own (a pre-order is refused
  // there with its own words, decision 13).
  if(makeGroup&&typeof IntlGroup!=='undefined'&&typeof IntlGroup.setMode==='function') IntlGroup.setMode('group');
}
// The click on a group row (v1 board, and v4 through WI_INTERNAL.groupOpen) opens the groupage in the form.
function _wiGroupOpen(rowId){
  const row=WINTL.rows.find(r=>r.id===rowId); if(!row) return;
  _wiGroupForm(row.orderIds[0],row.type==='import',false);
}
function _wiCtxItems(row){
  const isGroup=row.orderIds.length>1;
  let html='';
  html+=_wiCtxBtn('Ανάθεση…',`_wiPanelAssign(${row.id},false)`);
  html+=_wiCtxBtn('Εκτύπωση…',`_wiMenuPrint(${row.id},false)`);
  // Item 16 (13/10): copy the plates; v4 gathers this item into its per-load menu.
  if(_wiPlatesOf(row)) html+=_wiCtxBtn('Αντιγραφή πινακίδων',`_wiCopyPlates(${row.id})`);
  // Owner 7/9: a leg's own menu keeps every normal action AND gains a way
  // back to the parent's form — the parent no longer has a row of its own
  // to click on, but its info (goods/pallets/client) still needs fixing.
  if(row.splitLegOf) html+=_wiCtxBtn('Αρχική παραγγελία…',`_wk3Edit('${row.splitLegOf}')`);
  if(row.importId) html+=_wiCtxBtn('Αφαίρεση ταιριάσματος',`_wiUnmatchRow(${row.id})`);
  // Item 4 (owner 7/9): a split leg is not an order of its own — it never becomes a groupage.
  if(isGroup||!row.splitLegOf) html+=_wiGroupFormItem(row,false);
  html+=_wiStockCtxItem(row);
  html+=_wiCtxBtn('⤷ Σκέλος προώθησης (ρότα)…',`_wiPanelRota(${row.id})`);
  html+=_wiSplitCtxItems(row,row.id,_wiCtxBtn);
  // Local relay (060): one item per order this row carries — the export(s)
  // and, on a matched pair, the import (group) too, each named explicitly.
  html+=_wiRelayItems([...(row.orderIds||[]),...(row.importId?_wiImpIdsOf(row.importId):[])]);
  const destr=[];
  // Owner brief (7/9): grouped visually with the other destructive item below
  // — «Διάλυση groupage» never wrote different data, it just wasn't styled
  // as danger before (no third `true` arg to the old inline btn()).
  if(isGroup) destr.push(_wiCtxBtn('Διάλυση groupage',`_wiSplit(${row.id})`,true));
  if(row.saved) destr.push(_wiCtxBtn('Καθαρισμός ανάθεσης',`_wiClear(${row.id})`,true));
  if(destr.length) html+='<div class="wi-ctx-sep"></div>'+destr.join('');
  return html;
}
async function _wiCtx(e,rowId){
  e.preventDefault();e.stopPropagation();
  if(_wiBlockReadOnly()) return;
  const row=WINTL.rows.find(r=>r.id===rowId);if(!row) return;
  if(_wiStockOn()&&document.fullscreenElement) e=await _wiLeaveFs(e);   // no await otherwise: currentTarget must survive
  if(_wiPreCtx(e,row,false)) return;
  if(_wiLotCtx(e,row,false)) return;
  const html=_wiCtxItems(row);
  const ctx=document.getElementById('wi-ctx');
  ctx.innerHTML=html;
  ctx._returnFocus=e.currentTarget;
  Object.assign(ctx.style,{display:'block',
    left:`${Math.min(e.clientX,window.innerWidth-220)}px`,
    top:`${Math.min(e.clientY,window.innerHeight-260)}px`});
  requestAnimationFrame(()=>{ const f=ctx.querySelector('.wi-ctx-i:not([disabled])'); if(f) f.focus(); });
  setTimeout(()=>document.addEventListener('click',_wiCtxClose,{once:true}),10);
}

// Pre-order leg (owner 28/9 «να σουλουπωθεί»): a normal row with placeholders
// — the SAME two half-cards and arrow as any order, so the column keeps its
// rhythm. Left: small «PRE» chip + client / loading date chip (same date chip,
// same click-to-change). Right: the unknown FOREIGN end — «→ Ιταλία (IT)» for
// an export, «από Ολλανδία (NL)» for an import — / notes (ellipsis, full in
// the title). Only the two cards are dashed; the dash + chip colour carry the
// urgency (owner 27/9: grey ≥4 days, amber 2–3, red ≤1 / past / no date).
// Never the load→delivery pair of a normal order: with no points both ends
// fell back to the client (twice), a «—» date and «0 p» (order 394).
function _wiPreLeg(rec,extra){
  const f=rec.fields||{}, lvl=preorderLevel(f), tip=escapeHtml(preorderTip(f));
  const iso=f['Loading DateTime']||'';
  const left=_wi2Card({cls:'pre-card pre-'+lvl, title:tip,
    date:_wi2Date(rec.id,'Loading DateTime',iso,iso?_wk3D(_wiFmt(iso)):'χωρίς ημ.','','Ημ. φόρτωσης pre-order'),
    name:`<span class="pre-chip pre-${lvl}">PRE</span>${escapeHtml(_wiClientName(f)||'—')}`});
  const right=_wi2Card({cls:'pre-card pre-'+lvl, title:tip,
    name:escapeHtml(preorderCountryText(f)||'—'),
    sub:escapeHtml(String(f['Notes']||'').trim()), right:extra||''});
  // data-oid on the left card: the counter's jump target and the rig's handle.
  return left.replace('<div class="wi2-card','<div data-oid="'+escapeHtml(String(rec.id))+'" class="wi2-card pre-leg')+'<span class="wi2-arrow">→</span>'+right;
}

// Pre-order menu (Figma 709:1097): header, conversion (blue), the small form,
// delete (red — owner 28/9: orders have no «Ακύρωση», only «Διαγραφή»). Nothing else: groupage, rota, split, local relay (060 refuses it on a pre-order), week shift and
// print all need points a pre-order does not have yet. Assignment stays on the
// row's own ΑΝΑΘΕΣΗ cell (owner 27/9: no blocking of assignment).
// Returns false for anything that is not a lone pre-order (normal menu).
// Item half of _wiPreCtx (§a.5). '' = not a lone pre-order (the caller shows
// the normal menu), so the empty string carries the old `return false`.
function _wiPreCtxItems(row){
  if((row.orderIds||[]).length>1) return '';
  const oid=row.orderIds?.[0]||row.orderId;
  const rec=WINTL.data.exports.find(r=>r.id===oid)||WINTL.data.imports.find(r=>r.id===oid);
  if(!rec||!isPreorder(rec.fields)) return '';
  let html=`<div class="wi-ctx-h">${escapeHtml('PRE-ORDER · '+(_wiClientName(rec.fields)||'—'))}</div>`;
  html+=_wiCtxBtn('Μετατροπή σε παραγγελία…',`_wk3Edit('${oid}')`).replace('class="wi-ctx-i','class="wi-ctx-i pre-go');
  html+=_wiCtxBtn('Επεξεργασία pre-order',`editPreorder('${oid}')`);
  html+='<div class="wi-ctx-sep"></div>';
  html+=_wiCtxBtn('Διαγραφή pre-order',`deletePreorder('${oid}')`,true);
  return html;
}
function _wiPreCtx(e,row,isImp){
  const html=_wiPreCtxItems(row);
  if(!html) return false;
  const ctx=document.getElementById('wi-ctx');
  ctx.innerHTML=html;
  ctx._returnFocus=e.currentTarget;
  Object.assign(ctx.style,{display:'block',
    left:`${Math.min(e.clientX,window.innerWidth-240)}px`,
    top:`${Math.min(e.clientY,window.innerHeight-180)}px`});
  requestAnimationFrame(()=>{ const f=ctx.querySelector('.wi-ctx-i:not([disabled])'); if(f) f.focus(); });
  setTimeout(()=>document.addEventListener('click',_wiCtxClose,{once:true}),10);
  return true;
}

// Σπάσιμο σκέλους (owner 6/9, FEATURES.ORDER_SPLIT): shared by _wiCtx (export
// rows) and _wiImpCtx (import rows) — one row can offer «Σπάσιμο σκέλους»
// (not a group, not itself a leg, not already split) OR «Ένωση ξανά» (already
// split), never both. Off (no FEATURES) or a group/leg row → no entry at all,
// exactly like before this feature existed.
function _wiSplitCtxItems(row,rowId,btn){
  if(typeof FEATURES==='undefined'||!FEATURES.ORDER_SPLIT) return '';
  if(row.orderIds&&row.orderIds.length>1) return ''; // groupage: not offered
  if((row.legOf||row.crossLeg)||row.splitLegOf) return ''; // a leg is never split/rejoined itself
  // No leading separator (owner 7/9): the flat menu draws ONE separator, right
  // before the destructive group at the bottom — this item sits inline with
  // the rest, in the canonical order the redesign brief gives.
  let html='';
  if(row.hasSplitLegs){
    const legs=WINTL._splitLegs?.[row.orderIds?.[0]||row.orderId]||[];
    const _ordOf2=lr=>WINTL.data.exports.find(x=>x.id===(lr.orderIds?.[0]||lr.orderId))||WINTL.data.imports.find(x=>x.id===(lr.orderIds?.[0]||lr.orderId));
    const blocking=legs.find(lr=>['In Transit','Delivered'].includes(_ordOf2(lr)?.fields?.['Status']));
    if(blocking) html+=btn(`Ένωση ξανά — μπλοκαρισμένη (σκέλος ${blocking.splitLegNo||'?'} ${_ordOf2(blocking)?.fields?.['Status']})`,`toast('Δεν γίνεται ένωση — σκέλος ήδη σε εκτέλεση/παραδόθηκε','warn')`);
    else html+=btn('Ένωση ξανά',`_wiRejoinLegs(${rowId})`);
  } else {
    // Never offered on a piece or a lot (impact map 4/10 B-28/G-22): the base
    // refuses both (no_split, CHECK parent_order_id is null) at the leg-1 POST
    // — an item that can only end in a refusal is a lie on the menu.
    const rec=_wiRecOf(row.orderIds?.[0]||row.orderId);
    if(rec&&(_wiIsPiece(rec.fields)||_wiIsLot(rec.fields))) return '';
    html+=btn('Σπάσιμο σκέλους…',`_wiPanelSplit(${rowId})`);
  }
  return html;
}

// Same fields the old modal opened (fhLocSelect/datetime/mode + own-partner
// sub-selects) — now in the small panel. _wiSplitModeChange below still
// toggles #wiSplitOwn/#wiSplitPartner by id, unaffected by the container.
async function _wiPanelSplit(rowId){
  const row=WINTL.rows.find(r=>r.id===rowId); if(!row) return;
  const parentOid=row.orderIds?.[0]||row.orderId;
  const parentRec=(row.type==='export'?WINTL.data.exports:WINTL.data.imports).find(o=>o.id===parentOid);
  if(!parentRec){ toast('Δεν βρέθηκε η παραγγελία','warn'); return; }
  await fhLoadLocations();
  const opt=arr=>arr.map(x=>`<option value="${x.id}">${escapeHtml(x.label)}</option>`).join('');
  // 060: a relay stays on the order it was written for. After the split the
  // parent is no longer delivered/loaded itself (060 refuses a new relay on
  // it, B-65 reports the old one), so the dispatcher moves it to the leg.
  const rel=Object.values(WINTL.relay?.byOrder?.[parentOid]||{})[0];
  const relWarn=rel?`<div class="wi-panel-warn" style="margin-bottom:10px">Η παραγγελία έχει ${rel.fields['Move Kind']==='relay_delivery'?'τοπική παράδοση':'τοπική φόρτωση'} — μετά το σπάσιμο διάγραψέ την και δήλωσέ την ξανά στο σκέλος που την αφορά.</div>`:'';
  const body=`${relWarn}
    <div class="wi-pf" style="width:100%">
      <span class="wi-plbl">Σημείο παράδοσης-παραλαβής *</span>
      ${fhLocSelect('wiSplitLoc','')}
    </div>
    <div class="wi-pf" style="width:100%;margin-top:10px">
      <span class="wi-plbl">Ημερομηνία/ώρα παράδοσης εκεί *</span>
      <input type="datetime-local" class="form-input" id="wiSplitDt">
    </div>
    <div class="wi-pf" style="width:100%;margin-top:10px">
      <span class="wi-plbl">Ποιος εκτελεί το σκέλος 2 (κενό = ΠΡΟΣ ΑΝΑΘΕΣΗ)</span>
      <select class="form-input" id="wiSplitMode" onchange="_wiSplitModeChange()">
        <option value="">ΠΡΟΣ ΑΝΑΘΕΣΗ</option>
        <option value="own">Δικό μας</option>
        <option value="partner">Συνεργάτης</option>
      </select>
    </div>
    <div id="wiSplitOwn" style="display:none;margin-top:8px">
      <select class="form-input" id="wiSplitTruck" data-fh-search style="margin-bottom:6px;width:100%"><option value="">Φορτηγό…</option>${opt(WINTL.data.trucks)}</select>
      <select class="form-input" id="wiSplitTrailer" data-fh-search style="margin-bottom:6px;width:100%"><option value="">Ρυμούλκα…</option>${opt(WINTL.data.trailers)}</select>
      <select class="form-input" id="wiSplitDriver" style="width:100%"><option value="">Οδηγός…</option>${opt(WINTL.data.drivers)}</select>
    </div>
    <div id="wiSplitPartner" style="display:none;margin-top:8px">
      <select class="form-input" id="wiSplitPartnerSel" style="width:100%;margin-bottom:6px"><option value="">Συνεργάτης…</option>${opt(WINTL.data.partners)}</select>
      <input type="number" class="form-input" id="wiSplitPartnerRate" placeholder="Κόμιστρο συνεργάτη (€) — προαιρετικό" style="width:100%">
    </div>`;
  const footer=`<button class="btn btn-ghost" onclick="_wiPanelClose()">Άκυρο</button>
    <button class="btn btn-primary" id="wiSplitGo" onclick="_wiDoSplit(${rowId})">Σπάσιμο</button>`;
  _wiPanelOpen(_wiAnchorFor(rowId),'Σπάσιμο σκέλους',_wiPanelCtxLine(row),body,footer);
  // T33: type to find the plate; _wiDoSplit still reads the two selects.
  fhSelectSearch(document.getElementById('wiSplitTruck'));
  fhSelectSearch(document.getElementById('wiSplitTrailer'));
}
function _wiSplitModeChange(){
  const m=document.getElementById('wiSplitMode')?.value;
  const own=document.getElementById('wiSplitOwn'), par=document.getElementById('wiSplitPartner');
  if(own) own.style.display=m==='own'?'block':'none';
  if(par) par.style.display=m==='partner'?'block':'none';
}

// Το «Σπάσιμο σκέλους» — τέσσερα βήματα, ΚΑΘΕ ένα ελεγμένο με ανάγνωση πίσω
// (αρχή 2: η απόδειξη είναι ο πίνακας) πριν συνεχίσει στο επόμενο. Καμία
// αποτυχία δεν προχωρά σιωπηλά — το toast λέει ΑΚΡΙΒΩΣ τι γράφτηκε και τι όχι,
// με τα ids, ώστε μια μισοτελειωμένη προσπάθεια να διορθωθεί χειροκίνητα αντί
// να μείνει κρυφή ασυνέπεια στη βάση (owner 6/9, design doc §«Η κίνηση»).
// Sum the parent's flat "Loading Pallets N" fields (owner 7/9): the ONLY
// source of a written pallet count — 'Total Pallets' is a read-only view
// column (worker computed{} block, not fields{}), so writing it on a leg is
// a silent no-op that used to look like it worked (facade trap #1).
function _wiParentPalletsTotal(pf){
  let t=0;
  for(let i=1;i<=10;i++){ const v=parseFloat(pf['Loading Pallets '+i]); if(!isNaN(v)) t+=v; }
  return t;
}
// Item 1 (owner 7/9, fix pass): a parent with 2+ loadings/deliveries used to
// lose every point past the first — _wiDoSplit only ever read 'Loading/
// Unloading Location 1'. The real source of truth is ORDER STOPS (stopsLoad):
// that's what orders_intl.js's own form writes for every point past #1 (the
// flat 'Loading/Unloading Location N' columns are ALSO written for fidelity,
// but the per-point DateTime N columns are not — orders_intl.js:1885-1905
// only ever writes stop 1's date to the two main fields). So stops are tried
// first; the flat columns are a fallback for older data that predates stops.
function _wiOrderPoints(pf,stops,type){
  const fromStops=(stops||[]).filter(s=>s.fields[F.STOP_TYPE]===type)
    .sort((a,b)=>(a.fields[F.STOP_NUMBER]||0)-(b.fields[F.STOP_NUMBER]||0));
  if(fromStops.length){
    return fromStops.map(s=>({
      locId:getLinkedId(s.fields[F.STOP_LOCATION]),
      dateTime:s.fields[F.STOP_DATETIME]||'',
      pallets:s.fields[F.STOP_PALLETS],
    }));
  }
  const pts=[];
  for(let i=1;i<=10;i++){
    const locId=getLinkedId(pf[`${type} Location ${i}`]);
    if(!locId) continue;
    const dtField=type==='Loading'
      ?(i===1?'Loading DateTime':`Loading DateTime ${i}`)
      :(i===1?'Delivery DateTime':`Unloading DateTime ${i}`);
    pts.push({locId,dateTime:pf[dtField]||'',pallets:pf[`${type} Pallets ${i}`]});
  }
  return pts;
}
// Create every ORDER STOPS row a leg needs (all its Loading points, all its
// Unloading points) and read them back — a stop write goes through the same
// silent-drop facade as ORDERS (CLAUDE.md trap #1), so "the POST returned
// 200" proves nothing.
async function _wiCreateLegStops(legId,loadPts,unloadPts){
  const stopsArr=[
    ...loadPts.map((p,i)=>({stopNumber:i+1,stopType:'Loading',locationId:p.locId,dateTime:p.dateTime,pallets:p.pallets})),
    ...unloadPts.map((p,i)=>({stopNumber:i+1,stopType:'Unloading',locationId:p.locId,dateTime:p.dateTime,pallets:p.pallets})),
  ];
  await stopsSave(legId,stopsArr,F.STOP_PARENT_ORDER);
  const back=await stopsLoad(legId,F.STOP_PARENT_ORDER);
  const _verify=(pts,type)=>{
    const backPts=back.filter(s=>s.fields[F.STOP_TYPE]===type);
    if(backPts.length!==pts.length) return false;
    return pts.every((p,i)=>!p.locId||backPts.some(s=>s.fields[F.STOP_NUMBER]===i+1&&getLinkedId(s.fields[F.STOP_LOCATION])===p.locId));
  };
  const okLoad=_verify(loadPts,'Loading'), okUnload=_verify(unloadPts,'Unloading');
  if(!okLoad||!okUnload){
    throw new Error('ORDER STOPS δεν επιβεβαιώθηκαν στην ανάγνωση'+(okLoad?'':' — Loading λείπει/λάθος')+(okUnload?'':' — Unloading λείπει/λάθος'));
  }
  return back;
}

async function _wiDoSplit(rowId){
  const row=WINTL.rows.find(r=>r.id===rowId); if(!row) return;
  const locId=document.getElementById('lv_wiSplitLoc')?.value;
  const dtLocal=document.getElementById('wiSplitDt')?.value;
  if(!locId||!dtLocal){ toast('Σημείο και ημερομηνία παράδοσης-παραλαβής είναι υποχρεωτικά','warn'); return; }
  const handOverIso=new Date(dtLocal).toISOString();
  const mode=document.getElementById('wiSplitMode')?.value||'';
  const execTruck=document.getElementById('wiSplitTruck')?.value||'';
  const execTrailer=document.getElementById('wiSplitTrailer')?.value||'';
  const execDriver=document.getElementById('wiSplitDriver')?.value||'';
  const execPartner=document.getElementById('wiSplitPartnerSel')?.value||'';
  const execPartnerRate=document.getElementById('wiSplitPartnerRate')?.value||'';
  if(mode==='partner'&&!execPartner){ toast('Επίλεξε συνεργάτη ή άφησε ΠΡΟΣ ΑΝΑΘΕΣΗ','warn'); return; }

  const parentOid=row.orderIds?.[0]||row.orderId;
  const parentRec=(row.type==='export'?WINTL.data.exports:WINTL.data.imports).find(o=>o.id===parentOid);
  if(!parentRec){ toast('Δεν βρέθηκε η παραγγελία','warn'); return; }
  const pf=parentRec.fields;
  const totalPallets=_wiParentPalletsTotal(pf);
  // Item 1 (owner 7/9, fix pass): a parent with e.g. 2 loadings + 2 deliveries
  // used to lose everything past point 1 — leg 1 now carries the FULL loading
  // side, leg 2 the FULL unloading side (see _wiOrderPoints above).
  const parentStops=await stopsLoad(parentOid,F.STOP_PARENT_ORDER).catch(()=>[]);
  const loadPts=_wiOrderPoints(pf,parentStops,'Loading');
  const unloadPts=_wiOrderPoints(pf,parentStops,'Unloading');

  _wiPanelSetBusy(true);
  // Dropped from the old list: 'Total Pallets' (read-only view column, see
  // _wiParentPalletsTotal above). Added: 'Pallet Exchange', 'Refrigerator
  // Mode' — both are real ORDERS columns (worker/src/index.js ~1121/1151)
  // that the split silently left off a leg before this pass. 'Temp Per CMR'
  // (owner 7/10): a leg of a «κατά CMR» order would otherwise print with no
  // temperature at all.
  const common={};
  ['Type','Direction','Client','Reference','Pallet Type','Pallet Exchange','Refrigerator Mode','Goods','Temperature °C','Temp Per CMR','Veroia Switch']
    .forEach(k=>{ if(pf[k]!==undefined&&pf[k]!==null&&pf[k]!=='') common[k]=pf[k]; });

  const parentAssigned=!!(getLinkedId(pf['Truck'])||getLinkedId(pf['Partner']));
  const leg1Fields={...common,
    'Unloading Location 1':[locId], 'Delivery DateTime':handOverIso, 'Unloading Pallets 1':totalPallets,
    'Parent Order':[parentOid], 'Leg No':1,
    'Truck':pf['Truck']||[], 'Trailer':pf['Trailer']||[], 'Driver':pf['Driver']||[],
    'Partner':pf['Partner']||[], 'Is Partner Trip':!!pf['Is Partner Trip'],
    'Partner Truck Plates':pf['Partner Truck Plates']||'',
    'Status':parentAssigned?(pf['Status']||'Assigned'):'Pending',
  };
  loadPts.forEach((p,i)=>{
    const n=i+1;
    leg1Fields[`Loading Location ${n}`]=p.locId?[p.locId]:[];
    leg1Fields[n===1?'Loading DateTime':`Loading DateTime ${n}`]=p.dateTime||null;
    if(p.pallets!=null&&p.pallets!=='') leg1Fields[`Loading Pallets ${n}`]=p.pallets;
  });
  const leg2Assign=mode==='own'
    ?{'Truck':execTruck?[execTruck]:[],'Trailer':execTrailer?[execTrailer]:[],'Driver':execDriver?[execDriver]:[],'Partner':[],'Is Partner Trip':false}
    :mode==='partner'
    ?{'Truck':[],'Trailer':[],'Driver':[],'Partner':[execPartner],'Is Partner Trip':true,
       ...(execPartnerRate!==''?{'Partner Rate':parseFloat(execPartnerRate)}:{})}
    :{'Truck':[],'Trailer':[],'Driver':[],'Partner':[],'Is Partner Trip':false};
  const leg2Assigned=mode==='own'?!!execTruck:mode==='partner';
  const leg2Fields={...common,
    'Loading Location 1':[locId], 'Loading DateTime':handOverIso, 'Loading Pallets 1':totalPallets,
    'Parent Order':[parentOid], 'Leg No':2, ...leg2Assign,
    'Status':leg2Assigned?'Assigned':'Pending',
  };
  unloadPts.forEach((p,i)=>{
    const n=i+1;
    leg2Fields[`Unloading Location ${n}`]=p.locId?[p.locId]:[];
    leg2Fields[n===1?'Delivery DateTime':`Unloading DateTime ${n}`]=p.dateTime||null;
    if(p.pallets!=null&&p.pallets!=='') leg2Fields[`Unloading Pallets ${n}`]=p.pallets;
  });
  Object.keys(leg2Fields).forEach(k=>{ if(leg2Fields[k]===undefined) delete leg2Fields[k]; });
  const pTxt=_wiOrdTxt(parentRec), l1Txt=_wiOrdTxt({fields:leg1Fields}), l2Txt=_wiOrdTxt({fields:leg2Fields}), hoName=_fhLocationsMap[locId]||'';

  // The parent's leg must be able to leave its round trip later (see below):
  // a closed/complete trip refuses that (409), so stop here, before anything
  // is created — not after two legs exist (review 4/10, P2-1).
  const preRt=await _wiRtOf(parentOid);
  if(!preRt.ok){ _wiPanelSetBusy(false); toast('Το σπάσιμο δεν ξεκίνησε — '+preRt.msg,'warn'); return; }
  if(preRt.rt&&(preRt.rt.status==='closed'||preRt.rt.status==='complete')){
    _wiPanelSetBusy(false); toast(escapeHtml('Το '+(await _wiRtTxt(preRt.rt))+' είναι κλειστό — το σπάσιμο δεν ξεκίνησε· ζήτα από τον owner'),'warn'); return;
  }
  let leg1=null, leg2=null;
  try{
    leg1=await atCreate(TABLES.ORDERS,leg1Fields);
    if(leg1?.error) throw new Error(leg1.error.message||leg1.error.type);
    // Facade trap #1 (CLAUDE.md): an unmapped field is a SILENT 200 — read the
    // response back and refuse to continue on a leg the base can't identify.
    if(!getLinkedId(leg1.fields?.['Parent Order'])||leg1.fields?.['Leg No']!==1)
      throw new Error('Ο Worker δεν επέστρεψε Parent Order/Leg No στο σκέλος 1 — ελέγξτε τον χάρτη πριν ξαναδοκιμάσετε');
  }catch(e){
    _wiPanelSetBusy(false);
    reportError('Το σπάσιμο ΔΕΝ έγινε — αποτυχία στο σκέλος 1, τίποτα δεν γράφτηκε στον γονέα ('+pTxt+')',e);
    return;
  }
  try{
    await _wiCreateLegStops(leg1.id,loadPts,[{locId,dateTime:handOverIso,pallets:totalPallets}]);
  }catch(e){
    _wiPanelSetBusy(false);
    reportError('Το σκέλος 1 ('+l1Txt+') δημιουργήθηκε αλλά οι ΣΤΑΣΕΙΣ του ΔΕΝ γράφτηκαν — ο γονέας ΔΕΝ αδειάστηκε, το σκέλος 2 ΔΕΝ δημιουργήθηκε. Σβήσε χειροκίνητα το σκέλος 1 ή ξαναδοκίμασε.',e);
    return;
  }
  try{
    leg2=await atCreate(TABLES.ORDERS,leg2Fields);
    if(leg2?.error) throw new Error(leg2.error.message||leg2.error.type);
    if(!getLinkedId(leg2.fields?.['Parent Order'])||leg2.fields?.['Leg No']!==2)
      throw new Error('Ο Worker δεν επέστρεψε Parent Order/Leg No στο σκέλος 2');
  }catch(e){
    _wiPanelSetBusy(false);
    reportError('Το σκέλος 1 ('+l1Txt+') δημιουργήθηκε με τις στάσεις του αλλά το σκέλος 2 ('+l2Txt+') ΑΠΕΤΥΧΕ — ο γονέας ΔΕΝ αδειάστηκε ακόμη. Σβήσε χειροκίνητα το σκέλος 1 ή ξαναδοκίμασε.',e);
    return;
  }
  try{
    await _wiCreateLegStops(leg2.id,[{locId,dateTime:handOverIso,pallets:totalPallets}],unloadPts);
  }catch(e){
    _wiPanelSetBusy(false);
    reportError('Τα δύο σκέλη δημιουργήθηκαν ('+l1Txt+' και '+l2Txt+') αλλά οι ΣΤΑΣΕΙΣ του σκέλους 2 ΔΕΝ γράφτηκαν — ο γονέας ΔΕΝ αδειάστηκε ακόμη. Έλεγξε/σβήσε χειροκίνητα.',e);
    return;
  }
  // The parent's leg leaves its round trip BEFORE its vehicle is cleared
  // (_wiRtLeave): the clear below would otherwise copy «no truck» onto the
  // parent's trip and every order on it (the matched import, a group's other
  // members) and delete the driver's payroll line. Failure → parent untouched.
  const leaveParent=await _wiRtLeave(parentOid);
  if(!leaveParent.ok){
    // Repaint so the board shows the two legs and offers «Ένωση ξανά»: an
    // unchanged panel invited a second «Σπάσιμο» = a second pair of legs.
    _wiPanelSetBusy(false); _wiPanelClose();
    reportError('Τα δύο σκέλη δημιουργήθηκαν αλλά ο γονέας ΔΕΝ βγήκε από τον γύρο του ('+leaveParent.msg+') — δεν αδειάστηκε, για να μη χάσει το φορτηγό ο γύρος. Πάτα «Ένωση ξανά» στη γραμμή (σβήνει τα δύο σκέλη, ο γονέας μένει ως είχε) και ξαναδοκίμασε όταν λυθεί.',null);
    await renderWeeklyIntl();
    return;
  }
  try{
    const patchRes=await atPatch(TABLES.ORDERS,parentOid,{'Truck':[],'Trailer':[],'Driver':[],'Partner':[],'Is Partner Trip':false,'Partner Truck Plates':''});
    if(patchRes?.error) throw new Error(patchRes.error.message||patchRes.error.type);
  }catch(e){
    _wiPanelSetBusy(false);
    reportError('Τα δύο σκέλη δημιουργήθηκαν με τις στάσεις τους ('+l1Txt+' και '+l2Txt+') αλλά ο γονέας ΔΕΝ αδειάστηκε — άδειασε χειροκίνητα την ανάθεσή του ('+pTxt+')',e);
    return;
  }

  // RT (design doc: «ο γύρος του γονέα παίρνει το σκέλος 1»): the parent's own
  // leg already left its round trip above, before its vehicle was cleared; now
  // rtOnOrderSaved re-derives leg 1's trip from its (inherited) truck —
  // best-effort, never blocks the split (rt-feed's _rtSafe toasts on failure).
  try{
    if(typeof rtOnOrderSaved==='function'){
      await rtOnOrderSaved(leg1.id).catch(e=>console.warn('[wi split] rt leg1:',e&&e.message));
      if(mode==='own'&&execTruck) await rtOnOrderSaved(leg2.id).catch(e=>console.warn('[wi split] rt leg2:',e&&e.message));
    }
  }catch(e){ console.warn('[wi split] rt sync:',e&&e.message); }

  // Partner rate (owner 7/9): PA row carries the agreed rate — same helper
  // weekly_intl already uses for every other partner assignment (pa-helpers,
  // single write path). 'Partner Rate' on the leg itself is a second, denormalised
  // copy the ORDERS map already has a column for — kept in sync with the PA rate
  // at write time only (no live sync between the two after this).
  if(mode==='partner'&&typeof paUpsert==='function'){
    try{ await paUpsert({parentType:'order',parentId:leg2.id,partnerId:execPartner,rate:execPartnerRate!==''?parseFloat(execPartnerRate):null,status:'Assigned'}); }
    catch(e){ console.warn('[wi split] PA upsert:',e&&e.message); }
  }

  _wiPanelSetBusy(false);
  _wiPanelClose();
  toast(escapeHtml('Σπάσιμο ✓ — '+pTxt+' σε δύο σκέλη'+(hoName?' · σημείο αλλαγής: '+hoName:'')));
  await renderWeeklyIntl();
}

// «Ένωση ξανά» — μόνο όσο ΚΑΝΕΝΑ σκέλος δεν είναι In Transit/Delivered (design
// doc). Item 5 (owner 7/9, fix pass): the legs are now soft-DELETEd, not set
// to Status='Cancelled'. Cancelled kept them alive for migration 018's
// parent-status-from-legs trigger to average — "both legs Cancelled" silently
// turned the PARENT Cancelled too, the opposite of what a rejoin means. The
// Worker's DELETE on orders is a soft-delete (writes deleted_at, an audit row
// is kept — CLAUDE.md never-delete pattern, same shape as GROUPAGE LINES'
// own Status flip, just enforced by the DB column instead of a status value)
// and is for owner, dispatcher and accountant (T162, 4/12/2026: ORDER_DELETE_ROLES
// in the Worker). The rejoin itself stays owner + dispatcher (owner 7/9):
// _wiSplitHeaderCtx disables the menu item for other roles; this is the second
// guard for any other caller.
async function _wiRejoinLegs(rowId){
  const row=WINTL.rows.find(r=>r.id===rowId); if(!row) return;
  if(typeof ROLE!=='undefined'&&!['owner','dispatcher'].includes(ROLE)){ toast('Μόνο owner/dispatcher κάνουν ένωση ξανά — η ένωση αφαιρεί τα σκέλη','warn'); return; }
  const parentOid=row.orderIds?.[0]||row.orderId;
  const _ordOf3=lr=>WINTL.data.exports.find(x=>x.id===(lr.orderIds?.[0]||lr.orderId))||WINTL.data.imports.find(x=>x.id===(lr.orderIds?.[0]||lr.orderId));
  const legs=(WINTL._splitLegs?.[parentOid]||[]).slice().sort((a,b)=>(a.splitLegNo||0)-(b.splitLegNo||0));
  const pTxt=_wiOrdTxt(_wiRecOf(parentOid));
  if(!legs.length){ toast('Δεν βρέθηκαν σκέλη','warn'); return; }
  if(legs.some(lr=>['In Transit','Delivered'].includes(_ordOf3(lr)?.fields?.['Status']))){
    toast('Δεν γίνεται ένωση — κάποιο σκέλος είναι ήδη σε εκτέλεση ή παραδόθηκε','warn'); return;
  }
  if(!(await confirmAction('Ένωση των δύο σκελών ξανά στη γονική παραγγελία; Τα σκέλη ΔΙΑΓΡΑΦΟΝΤΑΙ (με ίχνος audit — όχι Cancelled) και η ανάθεση του σκέλους 1 επιστρέφει στον γονέα.',{title:'Ένωση ξανά',confirmLabel:'Ένωση'}))) return;

  // Order matters (7/9, seen in production on order 271): migration 018
  // re-derives the parent's status on EVERY leg change, including the
  // soft-delete of ONE leg while the other still exists — so restoring the
  // parent first and deleting the legs afterwards let the last surviving leg
  // overwrite the restored status (a Cancelled leftover made the parent
  // Cancelled again). Legs leave first; the parent is written LAST, when no
  // leg remains to derive anything from.
  const leg1=legs.find(lr=>lr.splitLegNo===1)||legs[0];
  const leg1o=_ordOf3(leg1);
  const restoreFields={
    'Truck':leg1o?.fields?.['Truck']||[], 'Trailer':leg1o?.fields?.['Trailer']||[], 'Driver':leg1o?.fields?.['Driver']||[],
    'Partner':leg1o?.fields?.['Partner']||[], 'Is Partner Trip':!!leg1o?.fields?.['Is Partner Trip'],
    'Partner Truck Plates':leg1o?.fields?.['Partner Truck Plates']||'',
    // The split left the parent's fee on it. Leg 1 on no partner = it goes; leg 1 with a fee of its own (another
    // partner, or corrected there) = that one; else, or leg 1 not read = the parent's stays.
    ...(leg1o&&!getLinkedId(leg1o.fields?.['Partner'])?{'Partner Rate':null}
      :_wiHadFee([leg1o])?{'Partner Rate':leg1o.fields['Partner Rate']}:{}),
    'Status':(getLinkedId(leg1o?.fields?.['Truck'])||getLinkedId(leg1o?.fields?.['Partner']))?'Assigned':'Pending',
  };

  // (a) each leg leaves its round trip BEFORE it is deleted — the round trip
  // itself is never deleted (financial history), same rule as _wiRotUnlink.
  try{
    for(const lr of legs){
      const oid=lr.orderIds?.[0]||lr.orderId;
      const mate=await rtFindForOrder(oid).catch(()=>({pg:null,rt:null}));
      if(mate.rt&&mate.pg!=null) await _wiRtLegDelete(mate.rt.id,mate.pg).catch(e=>console.warn('[wi rejoin] rt leg delete:',e&&e.message));
    }
  }catch(e){ console.warn('[wi rejoin] rt sync:',e&&e.message); }

  // (b) soft-delete the legs (Worker DELETE = deleted_at + audit row).
  const errors=[];
  for(const lr of legs){
    const oid=lr.orderIds?.[0]||lr.orderId;
    try{ await atWithDeleteConfirm(tok=>atDelete(TABLES.ORDERS,oid,{confirmToken:tok})); }   // F5 Ε19: a 428 is confirmed, never a silent fail
    catch(e){ errors.push(oid+': '+(e&&e.message||e)); }
  }
  if(errors.length){
    reportError('Κάποιο σκέλος ΔΕΝ διαγράφηκε — η ανάθεση ΔΕΝ επέστρεψε στον γονέα ('+pTxt+'), έλεγξε χειροκίνητα: '+_wiErrList(errors),errors);
    invalidateCache(TABLES.ORDERS); await renderWeeklyIntl(); return;
  }

  // (c) restore the parent's OWN assignment from leg 1's — last, see above.
  let feeGone=false;
  try{
    const patchRes=await atPatch(TABLES.ORDERS,parentOid,restoreFields);
    if(patchRes?.error) throw new Error(patchRes.error.message||patchRes.error.type);
    if((patchRes?.fields?.['Status']||'')!==restoreFields['Status'])
      throw new Error('η ανάγνωση πίσω έδειξε κατάσταση «'+(patchRes?.fields?.['Status']||'—')+'» αντί για «'+restoreFields['Status']+'»');
    feeGone=restoreFields['Partner Rate']===null&&_wiHadFee([_wiRecOf(parentOid)]);
  }catch(e){ reportError('Τα σκέλη αφαιρέθηκαν, αλλά η ανάθεση ΔΕΝ επέστρεψε σωστά στον γονέα ('+pTxt+') — άνοιξε την παραγγελία και έλεγξε ανάθεση/κατάσταση',e); }

  // (d) re-derive the parent's own round trip from its restored vehicle.
  if(typeof rtOnOrderSaved==='function') await rtOnOrderSaved(parentOid).catch(e=>console.warn('[wi rejoin] rt parent:',e&&e.message));
  invalidateCache(TABLES.ORDERS);

  toast(errors.length?'Ένωση με σφάλματα — δες το μήνυμα':'Ένωση ξανά ✓'+(feeGone?WI_FEE_GONE:''));
  await renderWeeklyIntl();
}

// Ρότα: υποψήφια σκέλη για γονέα-order — διεθνή, χωρίς δική τους ρότα, όχι
// μέλος του ίδιου group, όχι η ταιριασμένη εισαγωγή/εξαγωγή του γονέα, φόρτωση
// από την ΠΑΡΑΔΟΣΗ του γονέα και μετά (owner 6/9: το επόμενο σκέλος ξεκινά
// όταν ο γονέας έχει ήδη παραδώσει — η παλιά σύγκριση με τη ΔΙΚΗ ΤΟΥ φόρτωση
// άφηνε μέσα υποψήφια που φορτώνουν ΠΡΙΝ ο γονέας καν παραδώσει). Επιστρέφει
// [{oid,lbl}], ταξινομημένα κατά ημερομηνία φόρτωσης.
// Παντελής 22/9 (MyDay 367 απέναντι στη 366): η «παράδοση» του γονέα είναι το
// πεδίο που μένει πίσω (owner 14/9 — statuses/ημερομηνίες διορθώνονται εκ των
// υστέρων), οπότε ένα φορτίο που φορτώνει την ΠΡΟΗΓΟΥΜΕΝΗ της παράδοσης είναι
// ρεαλιστικό σκέλος: κατώφλι = παράδοση − 1 ημέρα. Το παλιό `slice(0,6)` ήταν
// για το inline μενού — το πάνελ έχει αναζήτηση, και έκοβε σιωπηλά (η 367 ήταν
// 6η/6 για γονέα 364). `stats` (προαιρετικό) γεμίζει με το ΓΙΑΤΙ αποκλείστηκε
// ό,τι αποκλείστηκε, ώστε το πάνελ να το πει (αρχή 1) αντί για «κανένα».
function _wiRotCands(parentRow,stats){
  const pOid=parentRow.type==='import'?parentRow.orderId:parentRow.orderIds?.[0];
  const po=WINTL.data.exports.find(x=>x.id===pOid)||WINTL.data.imports.find(x=>x.id===pOid);
  if(!po) return [];
  const pDeliv=String(po.fields['Delivery DateTime']||po.fields['Loading DateTime']||'');
  const minLoad=pDeliv?toLocalDate(new Date(new Date(pDeliv).getTime()-86400000)):'';
  if(stats){ stats.minLoad=minLoad; stats.beforeDate=0; stats.inRota=0; }
  const excludeIds=new Set([...(parentRow.orderIds||[]),pOid,parentRow.importId,parentRow.matchedTo].filter(Boolean));
  const cands=[];
  for(const r of WINTL.rows){
    if(r.id===parentRow.id||(r.legOf||r.crossLeg)||r.adj) continue;
    const oid=r.type==='import'?r.orderId:r.orderIds?.[0];
    if(!oid||excludeIds.has(oid)) continue;
    const o=WINTL.data.exports.find(x=>x.id===oid)||WINTL.data.imports.find(x=>x.id===oid);
    if(!o) continue;
    if(o.fields['Rotation ID']){ if(stats) stats.inRota++; continue; }
    const oLoad=String(o.fields['Loading DateTime']||'');
    if(oLoad<minLoad){ if(stats) stats.beforeDate++; continue; }
    cands.push({oid,oLoad,f:o.fields});
  }
  cands.sort((a,b)=>a.oLoad.localeCompare(b.oLoad));
  return cands.map(c=>({
    oid:c.oid,
    // full label: the menu wraps, a cut hides the destination
    lbl:`${_wk3D(_wiFmt(c.f['Loading DateTime']))} · ${_wk3Loc(c.f['Loading Summary']||'—')} → ${_wk3Loc(c.f['Delivery Summary']||'—')}`,
  }));
}
// C2 (owner 6/9, used by _wiRotUnlink below): raw fetch instead of plFetch
// (core/pallet-feed.js is out of scope for this task) — the caller needs the
// actual HTTP status to tell 403 (no permission) from 409 (round trip closed)
// apart; plFetch's thrown Error only carries a message string.
async function _wiRtLegDelete(rtId, pgOrderId){
  const jwt=localStorage.getItem('tms_jwt');
  const res=await fetch(PROXY_URL+'/costs/rt/'+rtId+'/legs?order_id='+pgOrderId,{
    method:'DELETE',
    headers:{'Content-Type':'application/json', ...(jwt?{Authorization:'Bearer '+jwt}:{}), ...(typeof tmsReqHeaders === 'function' ? tmsReqHeaders(typeof tmsNewAction === 'function' ? tmsNewAction() + '-1' : null) : {})},   // Level A id
  });
  if (typeof tmsNoteResponse === 'function') tmsNoteResponse(res);
  const data=await res.json().catch(()=>({}));
  return {ok:res.ok, status:res.status, error:data.error};
}
// Where is this order's round-trip leg? Read from the source, never guessed:
// the order's pg id is its «Order No» (migration 019: order_no = orders.id), and
// the trip is searched in a date window around the order (overlap=1, up to 500
// trips). The older lookup (rtFindForOrder) read the bare /costs/rt list — the
// newest 200 trips only — and mapped rec→pg through pl_v_order_gate, which needs
// a live Loading stop; either gap answered «no trip» and the vehicle clear went
// on to wipe the trip (review 4/10, P2-2). Any read failure → {ok:false}. A trip
// that is cancelled is ignored, as everywhere (rt_sync_from_order ignores it too).
// The trip's range covers its legs' dates (rt_recompute), so an overlap window
// on the order's own dates finds it; with ONE date only (no delivery yet — 2
// orders on 4/10) the trip may end weeks before, so the window opens 60 days
// back (≤ ~22 trips/week → far below the Worker's 500 cap). No date at all,
// or a full 500-row answer (possibly cut), is «not sure» → {ok:false}.
async function _wiRtOf(orderId){
  if(typeof plFetch!=='function'||typeof atGetOne!=='function') return {ok:false,msg:'η αναζήτηση γύρου δεν είναι διαθέσιμη'};
  let rec;
  try{ rec=await atGetOne(TABLES.ORDERS,orderId); }
  catch(e){ return {ok:false,msg:'η παραγγελία δεν διαβάστηκε ('+((e&&e.message)||e)+')'}; }
  const f=(rec&&rec.fields)||{}, pg=Number(f['Order No']);
  if(!pg) return {ok:false,msg:'ο αριθμός της παραγγελίας δεν διαβάστηκε'};
  const ds=['Loading DateTime','Delivery DateTime','Actual Delivery Date'].map(k=>String(f[k]||'').slice(0,10)).filter(Boolean).sort();
  const shift=(d,n)=>{ const x=new Date(d+'T12:00:00Z'); x.setUTCDate(x.getUTCDate()+n); return x.toISOString().slice(0,10); };
  if(!ds.length) return {ok:false,msg:'η παραγγελία δεν έχει ημερομηνίες — ο γύρος της δεν βρίσκεται με βεβαιότητα'};
  const q='?overlap=1&from='+shift(ds[0],ds.length>1?-7:-60)+'&to='+shift(ds[ds.length-1],7);
  let r;
  try{ r=await plFetch('/costs/rt'+q); }
  catch(e){ return {ok:false,msg:'ο γύρος δεν διαβάστηκε ('+((e&&e.message)||e)+')'}; }
  if(((r&&r.records)||[]).length>=500) return {ok:false,msg:'πολλοί γύροι στο διάστημα — η αναζήτηση δεν είναι βέβαιη'};
  const rt=((r&&r.records)||[]).find(t=>t.status!=='cancelled'&&(t.ct_rt_legs||[]).some(l=>Number(l.order_id)===pg))||null;
  return {ok:true,pg,rt,f};   // f: the order as read here (_wiExpPassedOn decides on it)
}
// Take one order's leg OFF its round trip, BEFORE anything clears that order's
// vehicle (live 30/9, RT-1193). The live trigger rt_sync_from_order copies an
// order's truck/driver onto its round trip AND onto every other order of that
// trip: an order that loses its vehicle while its leg is still on the trip
// wipes the truck off the export (even a Delivered one), and dl_sync_from_rt
// then deletes the driver's payroll line («έμεινε χωρίς οδηγό μας» — three
// times in three minutes on 30/9). So every caller that clears a vehicle asks
// here first and clears NOTHING unless this says ok (lookup: _wiRtOf).
async function _wiRtLeave(orderId,opts){
  const at=await _wiRtOf(orderId);
  if(!at.ok) return at;
  if(!at.rt) return {ok:true};
  // T195 (27/11): an unmatch passes the order numbers of ITS exports. A leg on a round trip that carries another
  // export stays where it is: on 20/11 the unmatch of #700 took #770 off #759's trip (09:51 UTC), and the one of
  // #759 took it off #750's (12:28 UTC).
  if(opts&&Array.isArray(opts.exportPgs)){
    // Only a trip that holds NONE of this row's exports and does hold another export is someone else's: a rota leg,
    // a relay or an export-group member off this week's board rides the row's own trip (review 27/11).
    const legs=at.rt.ct_rt_legs||[], isExp=l=>String(l.direction||'').toUpperCase()==='EXPORT';
    const mine=legs.some(l=>isExp(l)&&opts.exportPgs.includes(Number(l.order_id)));
    const other=mine?[]:legs.filter(l=>isExp(l)&&Number(l.order_id)!==at.pg);
    if(other.length) return {ok:false,status:'other',msg:'είναι στο '+(await _wiRtTxt(at.rt))+' άλλης εξαγωγής (#'+other.map(l=>l.order_id).join(', #')+')'};
  }
  const del=await _wiRtLegDelete(at.rt.id,at.pg).catch(err=>({ok:false,status:0,error:err&&err.message}));
  if(del.ok) return {ok:true};
  return {ok:false,status:del.status,msg:del.status===409?'το '+(await _wiRtTxt(at.rt))+' είναι κλειστό — ζήτα από τον owner'
    :del.status===403?'χωρίς δικαίωμα αφαίρεσης σκέλους γύρου'
    :('το σκέλος δεν αφαιρέθηκε από τον γύρο: '+(del.error||('HTTP '+del.status)))};
}
// ── An order that is about to ride on another trip leaves its OWN first ──
// (coordinator 9/10). Since 033 every assigned order gets its own round trip
// at assignment, and «Καθαρισμός ανάθεσης» keeps the legs of a trip it clears
// whole (_wiClear: nobody else rides on it) — so a cleared order sits ALONE on
// a live trip with no vehicle. Joined to a truck's import load (_wiImpJoin)
// or hung under a rota parent (_wiRotAdd) like that, the group ended on TWO
// live trips: rt_create_from_order (033) stops early because a live leg
// exists, and the Worker answers 409 on every later sync (the 7/10
// GI-MUV7FNKE class: banner, B-77 red). Both paths ask here BEFORE their
// first write, with the orders they just read from the server:
//   (a) no live trip → ok, nothing done;
//   (b) a trip that holds only orders of this move, is open, and has no
//       payroll line and no cost line → each leg leaves FIRST through
//       _wiRtLeave (the one leg-first path); the DB then cancels the empty
//       trip and drops its empty payroll line (013 rt_recompute → 011
//       dl_sync_from_rt) — what the coordinator did by hand for #449 on 7/10,
//       «first the RT leg, then the vehicle». A re-read must then find each
//       order on no live trip before the caller writes anything;
//   (c) anything else → refused, nothing written, the trip named and why.
// Every check is decided on a reading, never on its absence (αρχή 5): any
// read that fails refuses. Payroll: /costs/rt carries the trip's live ledger
// line (ledger_entry) but not all its amounts, so ANY live line refuses — on
// a trip whose orders carry no driver it is one with amounts anyway, since
// dl_sync_from_rt dropped the empty one when the driver left. Cost lines:
// only GET /costs/lines can tell, and a dispatcher may not read it
// (COSTS_PERMS) — that 403 refuses as well: cancelling a trip that might
// hold costs would leave them on a cancelled trip, out of every P&L.
// → {ok:true, freed:[«η ΦΑΓΕ, … βγήκε από το άδειο δρομολόγιο …»]} | {ok:false, msg, wrote}
// (wrote = a leg already left: the caller says so instead of «nothing written»).
async function _wiOwnRtFree(recs){
  const ref=r=>_wiOrdTxt(r);   // never .map(_wiOrdTxt): the index would land in fb
  const byRt={}, pgs=new Set();
  for(const r of recs){
    const at=await _wiRtOf(r.id);
    if(!at.ok) return {ok:false,wrote:false,msg:`Ο γύρος της παραγγελίας ${ref(r)} δεν διαβάστηκε (${at.msg})`};
    pgs.add(at.pg);
    if(at.rt) (byRt[at.rt.id]=byRt[at.rt.id]||{rt:at.rt,rs:[]}).rs.push(r);
  }
  const trips=Object.values(byRt);
  // All trips are judged before the first leg leaves: a refusal on the second
  // trip must not find the first one already cancelled.
  for(const {rt,rs} of trips){
    const code=await _wiRtTxt(rt);
    const on=`${rs.length>1?'Οι':'Η'} ${PlainRef.list(rs.map(ref))} είναι ακόμη στο ${code}`;
    const no=msg=>({ok:false,wrote:false,msg});
    if((rt.ct_rt_legs||[]).some(l=>l.nat_load_id!=null||!pgs.has(Number(l.order_id))))
      return no(`${on} μαζί με άλλες παραγγελίες — δεν βγαίνει αυτόματα· ζήτα από τον owner`);
    if(rt.status==='closed'||rt.status==='complete') return no(`${on}, που είναι κλειστό — ζήτα από τον owner`);
    if(rt.ledger_entry===undefined) return no(`Η μισθοδοσία για το ${code} δεν διαβάστηκε`);
    if(rt.ledger_entry) return no(`${on}, που έχει γραμμή μισθοδοσίας — ζήτα από τον owner να το ακυρώσει`);
    let lines;
    try{ lines=await plFetch('/costs/lines?rt_id='+rt.id+'&limit=1'); }
    catch(e){
      const why=String((e&&e.message)||e);
      if(/forbidden|HTTP 403/i.test(why)) return no(`${on} και ο ρόλος σου δεν βλέπει αν έχει έξοδα — ζήτα από τον owner να το ακυρώσει`);
      return no(`Τα έξοδα για το ${code} δεν διαβάστηκαν (${why})`);
    }
    if(((lines&&lines.records)||[]).length||(lines&&lines.next_offset!=null))
      return no(`${on}, που έχει έξοδα — ζήτα από τον owner να το ακυρώσει`);
  }
  const freed=[], left=[];
  for(const {rt,rs} of trips){
    const code=await _wiRtTxt(rt);
    for(const r of rs){
      const leave=await _wiRtLeave(r.id);
      if(!leave.ok) return {ok:false,wrote:left.length>0,msg:`${left.length?left.join(' · ')+' · ':''}Η ${ref(r)} ΔΕΝ βγήκε από το ${code} (${leave.msg})`};
      left.push(`η ${ref(r)} βγήκε από το ${code}`);
    }
    // The proof is the trip list read again, not the DELETE's 200.
    for(const r of rs){
      const at=await _wiRtOf(r.id);
      if(!at.ok) return {ok:false,wrote:true,msg:`Η ${ref(r)} βγήκε από το ${code}, αλλά ο έλεγχος δεν διαβάστηκε (${at.msg})`};
      // Same truck and day = the same words: then «άλλο» says it is another trip (review 8/11).
      if(at.rt){ const t2=await _wiRtTxt(at.rt); return {ok:false,wrote:true,msg:`Η ${ref(r)} βγήκε από το ${code}, αλλά φαίνεται ακόμη ${at.rt.id===rt.id?'σε αυτό':t2===code?'σε άλλο '+t2:'στο '+t2}`}; }
    }
    freed.push(`${rs.length>1?'οι':'η'} ${PlainRef.list(rs.map(ref))} ${rs.length>1?'βγήκαν':'βγήκε'} από το άδειο ${code}`);
  }
  return {ok:true,freed};
}
// A rota leg arrives BARE (coordinator 9/10, reviewer 7/10 on main). A rota
// leg has no assignment of its own: it rides on the parent's round trip and
// gets the parent's vehicle from it (rt_sync_to_orders, 013). A leg that still
// carried its own broke both ways:
//   • parent unassigned → rtOnOrderSaved(parent) saw «not executing», found
//     the LEG's round trip through the new Rotation ID and cancelled it while
//     the leg still had its truck — and the dispatcher got «✓»;
//   • parent assigned (same truck or another) → the leg's own trip (created
//     at its assignment since 033) plus the parent's = one rota on two live
//     trips: Worker 409 on every later sync, banner, owner merge (the 7/10
//     GI-MUV7FNKE class); a leg with a vehicle but no trip would instead have
//     had its truck silently overwritten by the parent's.
// No case is safe, so ONE rule whatever the parent — the import join's rule
// (_wiAssignLbl/_wiAssignedText): the joining side carries no assignment.
// A vehicle-less leg still on a live trip of its own (what «Καθαρισμός
// ανάθεσης» leaves behind on a trip it clears whole: _wiClear keeps those
// legs) leaves that trip first when it is an empty shell, or is refused
// (_wiOwnRtFree, shared with the import join) — joined as it is, it would be
// the same two-trip rota. After «Καθαρισμός ανάθεσης» the next try frees the
// empty trip on its own ONLY for a role that can read /costs/lines and DELETE
// a leg (today: owner). A dispatcher gets 403 on the cost read and is refused
// with «ζήτα από τον owner» — safe, but the advice does not finish the job for
// them until the Worker refuses the last-leg DELETE itself (review P2, 9/10).
// Read from the server, not the board: a stale board would let an assigned
// leg through. {msg:''} = the leg may join (freed: what left its own trip);
// otherwise msg = the refusal. A read that fails refuses as well — nothing
// is written on a guess.
async function _wiRotLegBare(legOid){
  let rec=null;
  try{ rec=await atGetOne(TABLES.ORDERS,legOid); }catch(e){ rec=null; }
  if(!rec||!rec.fields) return {msg:'Η παραγγελία του σκέλους δεν διαβάστηκε — η ρότα ΔΕΝ γράφτηκε'};
  const what=_wiAssignLbl(rec.fields);
  if(what) return {msg:`Η ${_wiOrdTxt(rec)} έχει ήδη δική της ανάθεση (${what}) — πρώτα «Καθαρισμός ανάθεσης» σε αυτήν, μετά βάλ' τη ρότα`};
  const free=await _wiOwnRtFree([rec]);
  if(!free.ok) return {msg:free.msg+' · η ρότα ΔΕΝ γράφτηκε'};
  return {msg:'',freed:free.freed};
}
async function _wiRotAdd(parentRowId, legOid){
  const pr=WINTL.rows.find(r=>r.id===parentRowId); if(!pr) return;
  const pOid=pr.type==='import'?pr.orderId:pr.orderIds?.[0];
  try{
    // Before any write (see _wiRotLegBare): said on screen and once in app_errors.
    const bare=await _wiRotLegBare(legOid);
    if(bare.msg){ _wiRefuse(bare.msg,'rota leg refused'); return; }
    // What left its own empty trip on the way in — said with the «✓» (αρχή 1).
    const freedNote=(bare.freed||[]).map(x=>' · '+x).join('');
    const res=await atSafePatch(TABLES.ORDERS,legOid,{'Rotation ID':pOid});
    if(res?.error) throw new Error(res.error.message||res.error.type);
    // C1 (owner 6/9): feed the PARENT — with A2's rtLegsForOrder, the leg's
    // Rotation ID now makes it part of the parent's round trip, so if the
    // parent already has (or is getting) one, the Worker attaches this leg
    // and migration 013's rt_sync_legs trigger copies truck/trailer/driver
    // onto it on its own. Only the fallback path below still copies by hand.
    let attached=null, parentRt=null, wasClosed=false;
    // Το status ΠΡΙΝ το attach: η 046 ξανανοίγει τον γύρο μέσα στη βάση, οπότε
    // μετά το attach δεν φαίνεται πια ότι ήταν κλειστός — και ο χρήστης πρέπει
    // να το μάθει (αρχή 1: αλλαγή σε κλεισμένο βιβλίο δεν γίνεται σιωπηλά).
    if(typeof rtFindForOrder==='function'){
      const pre=(await rtFindForOrder(pOid).catch(()=>({rt:null}))).rt;
      wasClosed=!!pre&&(pre.status==='closed'||pre.status==='complete');
    }
    if(typeof rtOnOrderSaved==='function'){
      await rtOnOrderSaved(pOid).catch(e=>console.warn('[wi rota add] rt sync:',e&&e.message));
    }
    // 7/10 (GI-MUV7FNKE on RT-1217 + RT-1220): when the Worker refused that
    // sync because the group already sits on two round trips, THAT is why the
    // leg cannot go in — the revert below says so instead of a vague «δεν
    // μπήκε», which left the dispatcher retrying for hours (rt-feed rtSplitFor).
    const split=typeof rtSplitFor==='function'?rtSplitFor(pOid):null;
    // 9/10: rt-feed refused to cancel a trip a leg of which still carries a
    // vehicle (rtHeldFor) — the leg changed between the check above and the
    // sync. The rota cannot stand on a trip nobody settled: reverted below.
    const held=typeof rtHeldFor==='function'?rtHeldFor(pOid):null;
    if(typeof rtFindForOrder==='function'){
      attached=(await rtFindForOrder(legOid).catch(()=>({rt:null}))).rt;
      parentRt=(await rtFindForOrder(pOid).catch(()=>({rt:null}))).rt;
    }
    // P3 (ελεγκτής 22/9): rtOnOrderSaved never throws — _rtSafe swallows every
    // failure — so the «✓» below used to show even when the leg never reached
    // the RT (a rota in ORDERS with no leg in the trip: the same orphan shape
    // _wiRotUnlink guards against). Signal = the parent HAS a round trip and
    // the leg is NOT on it: revert the Rotation ID we just wrote and say why,
    // never a green toast.
    // 22/9 (owner, migration 046): ΕΦΥΓΕ το ειδικό σκέλος «ο γύρος είναι
    // κλειστός → αναίρεση + ξανάνοιγμα από Μισθοδοσία». Δεν ισχύει πια: ο
    // κλειστός γύρος δέχεται το σκέλος και ξανανοίγει μόνος του στη βάση.
    // Μένει ΜΟΝΟ ο φρουρός ορφανής ρότας: ο γονέας ΕΧΕΙ γύρο και το σκέλος
    // ΔΕΝ μπήκε σε αυτόν — τότε η ρότα στα ORDERS θα έδειχνε σύνδεση που δεν
    // υπάρχει στο δρομολόγιο, οπότε αναιρείται και λέγεται (ποτέ πράσινο ✓).
    // A split also reverts when the lookup found no round trip for the parent
    // (e.g. no live loading stop for /pallets/gate): the split itself proves
    // the group HAS live round trips, and falling through would hand-copy the
    // vehicle below — the DB trigger rt_create_from_order would then open a
    // THIRD round trip for the leg, the very defect of 7/10.
    const revert=async why=>{
      const undo=await atSafePatch(TABLES.ORDERS,legOid,{'Rotation ID':''});
      if(undo?.error){
        reportError('Η ρότα γράφτηκε, αλλά το σκέλος ΔΕΝ μπήκε στο δρομολόγιο και η αναίρεση απέτυχε — άνοιξε την παραγγελία: '+why,new Error(undo.error.message||undo.error.type));
      } else {
        // escapeHtml: toast() writes innerHTML and held.message carries order references
        toast(escapeHtml(why+' · η ρότα ΔΕΝ γράφτηκε'+freedNote),'warn');
      }
      renderWeeklyIntl();
    };
    if(held){ await revert(held.message); return; }
    if((parentRt||split)&&!attached){
      await revert(split?split.message:`Το σκέλος δεν μπήκε στο ${await _wiRtTxt(parentRt)}`);
      return;
    }
    // Review P2 (7/10): a leg that already had its OWN round trip is found
    // «attached» while the group now sits on two — the rota stays (the owner
    // merges), but a green ✓ over a split would say the opposite.
    if(split){ toast(escapeHtml(split.message+freedNote),'warn'); renderWeeklyIntl(); return; }
    // Fallback: the parent has no round trip yet (unassigned) — nothing could
    // attach, so copy the vehicle by hand as before or the leg sits without
    // one until somebody happens to re-save the parent.
    if(!attached && (pr.truckId||pr.trailerId||pr.driverId)){
      const fallback={};
      if(pr.truckId)   fallback['Truck']=[pr.truckId];
      if(pr.trailerId) fallback['Trailer']=[pr.trailerId];
      if(pr.driverId)  fallback['Driver']=[pr.driverId];
      const res2=await atSafePatch(TABLES.ORDERS,legOid,fallback);
      if(res2?.error) console.warn('[wi rota add] fallback vehicle copy failed:',res2.error.message||res2.error.type);
    }
    toast((wasClosed&&attached
      ?`⤷ Σκέλος προσαρτήθηκε — το ${escapeHtml(await _wiRtTxt(attached))} ξανάνοιξε ✓`
      :'⤷ Σκέλος συνδέθηκε στη ρότα ✓')+escapeHtml(freedNote));
    renderWeeklyIntl();
  }catch(e){ reportError('Η σύνδεση σκέλους απέτυχε',e); }
}
// skipConfirm (owner 7/9): the leg row's ⨯ button and the flat menu's own
// panel confirm both end up here — the button keeps the confirmAction modal,
// the menu's «Ακύρωση προώθησης» confirms inside its own small panel instead
// (_wiPanelConfirmUnlink) and skips straight to the write. One write, two
// front doors.
async function _wiRotUnlink(e,legOid,skipConfirm){
  if(e){ e.preventDefault(); e.stopPropagation(); }
  if(!skipConfirm){
    const ok=await confirmAction('Αποσύνδεση του σκέλους από τη ρότα; (Η ανάθεση οχήματος μένει ως έχει.)',
      {title:'Ρότα',confirmLabel:'Αποσύνδεση'});
    if(!ok) return;
  }
  try{
    // Owner audit fix: the RT leg leaves FIRST — a failed DELETE (409 closed
    // round trip, 403 no right) must never leave the order with an EMPTY
    // Rotation ID while it still counts as a leg of that RT (live orphan:
    // order 162 stuck on closed RT-1007, produced by clearing Rotation ID
    // before even trying the leg removal). If the leg can't be removed, the
    // rotation link stays untouched and the user is told why.
    if(typeof rtFindForOrder==='function'){
      const {pg,rt}=await rtFindForOrder(legOid).catch(()=>({pg:null,rt:null}));
      if(rt&&pg!=null){
        const del=await _wiRtLegDelete(rt.id,pg).catch(err=>({ok:false,status:0,error:err&&err.message}));
        if(!del.ok){
          const msg=del.status===409?'Ο γύρος είναι κλειστός — η ρότα μένει· ζήτα από τον owner'
            :del.status===403?'Χωρίς δικαίωμα αφαίρεσης σκέλους γύρου'
            :('Το σκέλος δεν αφαιρέθηκε από το round trip: '+(del.error||('HTTP '+del.status)));
          toast(msg,'warn');
          return;
        }
      }
    }
    const res=await atSafePatch(TABLES.ORDERS,legOid,{'Rotation ID':''});
    if(res?.error) throw new Error(res.error.message||res.error.type);
    toast('Σκέλος αποσυνδέθηκε ✓');
    renderWeeklyIntl();
  }catch(err){ reportError('Η αποσύνδεση απέτυχε',err); }
}

// Flat 2-item menu for the rotation-leg row (owner 7/9 — right-click used to
// fire the unlink directly, no menu at all). Left-click keeps opening the
// order form (_wk3Edit); the inline «⨯ αποσύνδεση» button is untouched.
// No «…με τοπικό οδηγό» here: rota legs get no relay item in Φ1 (coordinator
// 4/10, DECISION_LOG 2026-10-04). A relay that exists on a leg is still drawn
// under its row and edited from that sub-row.
// Item half of _wiLegCtx (§a.5): the same HTML for the v4 menu.
function _wiLegCtxItems(legOid){
  let html='';
  html+=_wiCtxBtn('Επεξεργασία…',`_wk3Edit('${legOid}')`);
  // Print / WhatsApp for the leg itself (owner 28/10: a rota leg could not be
  // printed or shared from the v4 board). A leg is a row of its own, so the
  // load rows' _wiMenuPrint prints it unchanged (single order, its direction).
  const legRow=WINTL.rows.find(r=>(r.legOf||r.crossLeg)&&(r.orderIds||[r.orderId]).includes(legOid));
  if(legRow) html+=_wiCtxBtn('Εκτύπωση…',`_wiMenuPrint(${legRow.id},${legRow.type==='import'?'true':'false'})`);
  html+='<div class="wi-ctx-sep"></div>';
  html+=_wiCtxBtn('Ακύρωση προώθησης',`_wiPanelConfirmUnlink('${legOid}')`,true);
  return html;
}
function _wiLegCtx(e,legOid){
  // A right-click on the leg's ⎙ is its share menu (shareMenuDelegate on the
  // document): this row-level handler stopped it before it got there (28/10).
  if(e.target&&e.target.closest&&e.target.closest('.wk3-prt[data-shq]')) return;
  e.preventDefault(); e.stopPropagation();
  if(_wiBlockReadOnly()) return;
  if(_wiPreCtx(e,{orderIds:[legOid]},false)) return;
  const ctx=document.getElementById('wi-ctx');
  const html=_wiLegCtxItems(legOid);
  ctx.innerHTML=html;
  ctx._returnFocus=e.currentTarget;
  Object.assign(ctx.style,{display:'block',
    left:`${Math.min(e.clientX,window.innerWidth-220)}px`,
    top:`${Math.min(e.clientY,window.innerHeight-120)}px`});
  requestAnimationFrame(()=>{ const f=ctx.querySelector('.wi-ctx-i:not([disabled])'); if(f) f.focus(); });
  setTimeout(()=>document.addEventListener('click',_wiCtxClose,{once:true}),10);
}
function _wiPanelConfirmUnlink(legOid){
  const body=`<div class="wi-panel-warn">Αποσύνδεση του σκέλους από τη ρότα; Η ανάθεση οχήματος μένει ως έχει.</div>`;
  const footer=`<button class="btn btn-ghost" onclick="_wiPanelClose()">Άκυρο</button>
    <button class="btn btn-danger" onclick="_wiPanelClose();_wiRotUnlink(null,'${legOid}',true)">Αποσύνδεση</button>`;
  _wiPanelOpen(_wiAnchorForOrder(legOid),'Ρότα','',body,footer);
}

/* ── LOCAL RELAY (migration 060, owner 4/10) ──────────────────────────
   «Παράδοση/Φόρτωση με τοπικό οδηγό»: a local driver delivers an import (or
   loads an export) around Veroia; the international stays on the order, its
   round trip and its value. Data, rules and the panel live in core/relay.js
   (one source with Daily Ops); this block only places them on the board.
   Replaces the Wave 2 «Τοπική κίνηση (Βέροια)» of 6/9 (0 rows ever written):
   since 060 a plain local move cannot carry a Parent Order, so that form
   would now be refused by the base. ─────────────────────────────────── */

// Never rejects: {state:'ok'|'err', byOrder, err}. A failed read is a banner
// and a closed menu item, never an empty, confident board (αρχή 1).
async function _wiRelayFetch(orders){
  if(typeof Relay==='undefined') return {state:'err',byOrder:{},err:'core/relay.js δεν φορτώθηκε'};
  try{
    const recs=await Relay.loadForOrders((orders||[]).map(r=>r.id));
    return {state:'ok',byOrder:Relay.index(recs),err:''};
  }catch(e){
    if(typeof logError==='function') logError(e,'weekly intl: local relays');
    return {state:'err',byOrder:{},err:(e&&e.message)||'σφάλμα ανάγνωσης'};
  }
}
// After a save/delete: re-read the relays (not the whole week) and repaint.
// → the new relay state, or null when the week changed meanwhile.
async function _wiRelayReload(){
  const loadId=_wiLoadId;
  const res=await _wiRelayFetch([...WINTL.data.exports,...WINTL.data.imports]);
  if(loadId!==_wiLoadId) return null;   // that load paints its own
  WINTL.relay=Object.assign(res,{syncErr:WINTL.relay?.syncErr||{}});
  _wiPaint();
  return WINTL.relay;
}
function _wiRelayOrder(oid){
  return WINTL.data.exports.find(r=>r.id===oid)||WINTL.data.imports.find(r=>r.id===oid)||null;
}
// A matched import may be a GI group whose members all travel with the export;
// the export may point at ANY member (see _wiBuildRows A1).
function _wiImpIdsOf(importId){
  const r=WINTL.rows.find(x=>x.type==='import'&&(x.orderIds||[]).includes(importId));
  return r&&r.orderIds&&r.orderIds.length?r.orderIds:[importId];
}
// Every order whose rota legs (Rotation ID) render under this row: the row's
// own orders AND every member of its matched import group. Live 7/10: rota
// #467 hung off #449, a NON-first member of import group GI-MUV7FNKE matched
// to export #438 — the board looked only at the export and the ONE matched
// import id, so the leg was hidden from its own day (legOf) and drawn under
// no row at all: the dispatcher saw «accepted» and then nothing.
function _wiLegPidsOfRow(row){
  const ids=[];
  const add=id=>{ if(id&&!ids.includes(id)) ids.push(id); };
  (row.orderIds||[]).forEach(add); add(row.orderId);
  if(row.importId) _wiImpIdsOf(row.importId).forEach(add);
  return ids;
}
// Every order a board row carries, i.e. every order whose relay belongs under
// it: group members, the matched import (group), rota legs, a split's legs.
function _wiRelayIdsOfRow(row){
  const ids=[];
  const add=id=>{ if(id&&!ids.includes(id)) ids.push(id); };
  (row.orderIds||[]).forEach(add); add(row.orderId);
  if(row.importId) _wiImpIdsOf(row.importId).forEach(add);
  [...ids].forEach(pid=>(WINTL._legs?.[pid]||[]).forEach(lr=>{ (lr.orderIds||[]).forEach(add); add(lr.orderId); }));
  if(row.hasSplitLegs) (WINTL._splitLegs?.[row.orderIds?.[0]||row.orderId]||[]).forEach(lr=>_wiRelayIdsOfRow(lr).forEach(add));
  return ids;
}
// The relay sub-rows of one board row (coordinator screenshot review 5/10:
// the old line repeated the order above it). One line per relay — driver ·
// day · time, then only what differs from the order (Relay.diffParts); the
// rest is in the tooltip. The order's name only where the row carries more
// than one order of that kind (groupage, GI group, split legs): elsewhere
// the row above IS the order. On such a row the relays of ONE driver on ONE
// day collapse into «ΦΟΡΤΩΣΗ ΤΟΠ. ×3 · Local A · 05:00–06:00», per member on
// click; different drivers stay separate lines.
function _wiRelayRowsHTML(ids){
  if(typeof Relay==='undefined'||!WINTL.relay?.byOrder) return '';
  const list=[], nKind={};
  ids.forEach(oid=>{
    const o=_wiRelayOrder(oid), k=o&&Relay.kindFor(o.fields);
    if(k) nKind[k]=(nKind[k]||0)+1;
    Relay.KINDS.forEach(kk=>{ const r=WINTL.relay.byOrder[oid]?.[kk]; if(r) list.push({rec:r,oid,o,s:Relay.summary(r,o)}); });
  });
  const groups=[], byKey={};
  list.forEach(x=>{ const key=[x.s.kind,x.s.driverId||'',x.s.day].join('|');
    if(!byKey[key]) groups.push(byKey[key]={key,items:[]});
    byKey[key].items.push(x); });
  let html='';
  groups.forEach(g=>{
    if(g.items.length===1){ const x=g.items[0]; html+=_wiRelayRowHTML(x,nKind[x.s.kind]>1,false); return; }
    const gk=g.key+'|'+ids[0];
    (WINTL._rlyGrps=WINTL._rlyGrps||{})[gk]=g.items.map(x=>({id:x.rec.id,oid:x.oid,name:x.o?Relay.orderName(x.o.fields):''}));
    // A member whose save did not verify keeps the group open: its ⚠ is never folded away.
    const open=g.items.some(x=>WINTL.relay?.syncErr?.[x.rec.id])||!!WINTL._rlyOpen?.has(gk);
    html+=_wiRelayGroupRowHTML(g.items,gk,open);
    if(open) g.items.forEach(x=>{ html+=_wiRelayRowHTML(x,true,true); });
  });
  return html;
}
// The whole relay in words: what the line leaves out lives here. Raw text.
function _wiRelayTip(x){
  const {o,s}=x, ref=o?Relay.orderName(o.fields):'';
  return [`${s.kind==='relay_delivery'?'Τοπική παράδοση':'Τοπική φόρτωση'}${ref?' · '+ref:''}`,
    `${s.driverName||'ΠΡΟΣ ΑΝΑΘΕΣΗ'} · ${Relay.fmtDay(s.day)}${s.time?' '+s.time:''}`,
    [Relay.vehicleText(s),s.point?s.pointDir+' '+s.point:''].filter(Boolean).join(' · '),
    'Ο διεθνής μένει στην παραγγελία και στο δρομολόγιο.'].join('\n');
}
// «⤷ ΠΑΡΑΔΟΣΗ ΤΟΠ. · Local A · Δευ 05/10 07:00» (+ «άλλο φορτηγό LOC-1 · ρυμ.
// TRL-L» only when they differ). named: the row carries several orders of this
// kind. member: drawn under its group's line.
function _wiRelayRowHTML(x,named,member){
  const {rec,oid,o,s}=x;
  const bad=WINTL.relay?.syncErr?.[rec.id];
  // Reference, else client + order number (Relay.orderName): most imports have no Reference.
  const ref=named&&o?Relay.orderName(o.fields):'';
  const isDel=s.kind==='relay_delivery';
  const parts=[
    `<span class="wi-rly-tag">${s.tag}</span>`,
    s.driverName?escapeHtml(s.driverName):'<span class="wi-rly-need">ΠΡΟΣ ΑΝΑΘΕΣΗ</span>',
    escapeHtml(Relay.fmtDay(s.day)+(s.time?' '+s.time:'')),
    ...Relay.diffParts(s).map(t=>escapeHtml(t)),
    ref?`<span class="wi2-ref">${escapeHtml(ref)}</span>`:'',
    s.done?`<span class="wi-rly-done">✓ ${isDel?'παραδόθηκε':'φορτώθηκε'}</span>`:'',
    s.dayMismatch?'<span class="wi-rly-warn">⚠ μέρα ≠ παραγγελίας</span>':'',
  ].filter(Boolean).join(' · ');
  // A save whose read-back failed stays ⚠ across repaints until fixed (αρχή 1).
  const tip=bad
    ?`⚠ Δεν επιβεβαιώθηκαν στην ανάγνωση: ${bad.join(', ')} — κλικ: διόρθωση\n${_wiRelayTip(x)}`
    :`${_wiRelayTip(x)}\nΚλικ: αλλαγή · δεξί κλικ: μενού`;
  return `<div class="wk3-row wk3-legrow wi-rly-row${member?' wi-rly-mem':''}${bad?' err':''}" data-rly-id="${rec.id}" data-rly-oid="${oid}" title="${escapeHtml(tip)}"
      oncontextmenu="_wiRelayCtx(event,'${rec.id}','${oid}')"
      onclick="event.stopPropagation();_wiRelayOpen('${oid}','${rec.id}')">
    <div class="wk3-num" style="color:var(--accent-text);font-weight:800">⤷<span class="wi-sync">${bad?'⚠':''}</span></div>
    <div class="wi-rly-body">${parts}</div>
  </div>`;
}
// «⤷ ΦΟΡΤΩΣΗ ΤΟΠ. ×3 · Local A · Σάβ 03/10 05:00–06:00 ▸» — what differs from
// the orders said once, and only when every member says the same.
function _wiRelayGroupRowHTML(items,gk,open){
  const s0=items[0].s, isDel=s0.kind==='relay_delivery';
  const times=items.map(x=>x.s.time).filter(Boolean).sort();
  const hm=times.length?(times[0]===times[times.length-1]?times[0]:times[0]+'–'+times[times.length-1]):'';
  const d0=Relay.diffParts(s0).join(' · ');
  const diff=items.every(x=>Relay.diffParts(x.s).join(' · ')===d0)?d0:'';
  const parts=[
    `<span class="wi-rly-tag">${s0.tag} ×${items.length}</span>`,
    s0.driverName?escapeHtml(s0.driverName):'<span class="wi-rly-need">ΠΡΟΣ ΑΝΑΘΕΣΗ</span>',
    escapeHtml(Relay.fmtDay(s0.day)+(hm?' '+hm:'')),
    diff?escapeHtml(diff):'',
    items.every(x=>x.s.done)?`<span class="wi-rly-done">✓ ${isDel?'παραδόθηκαν':'φορτώθηκαν'}</span>`:'',
    items.some(x=>x.s.dayMismatch)?'<span class="wi-rly-warn">⚠ μέρα ≠ παραγγελίας</span>':'',
  ].filter(Boolean).join(' · ');
  const tip=[`${isDel?'Τοπικές παραδόσεις':'Τοπικές φορτώσεις'} ×${items.length} — ${s0.driverName||'ΠΡΟΣ ΑΝΑΘΕΣΗ'} · ${Relay.fmtDay(s0.day)}`,
    ...items.map(x=>`• ${(x.o&&Relay.orderName(x.o.fields))||'—'}${x.s.time?' '+x.s.time:''} · ${[Relay.vehicleText(x.s),x.s.point?x.s.pointDir+' '+x.s.point:''].filter(Boolean).join(' · ')}`),
    'Ο διεθνής μένει στην παραγγελία και στο δρομολόγιο.',
    open?'Κλικ: σύμπτυξη':'Κλικ: ανά παραγγελία · δεξί κλικ: μενού'].join('\n');
  return `<div class="wk3-row wk3-legrow wi-rly-row wi-rly-grp" data-rly-grp="${escapeHtml(gk)}" title="${escapeHtml(tip)}" aria-expanded="${open}"
      oncontextmenu="_wiRelayGrpCtx(event,this.dataset.rlyGrp)"
      onclick="event.stopPropagation();_wiRelayGrpToggle(this.dataset.rlyGrp)">
    <div class="wk3-num" style="color:var(--accent-text);font-weight:800">⤷</div>
    <div class="wi-rly-body">${parts}<span class="wi-rly-car" aria-hidden="true">${open?'▾':'▸'}</span></div>
  </div>`;
}
// Open/closed is the viewer's (WINTL._rlyOpen, kept across repaints); no write.
function _wiRelayGrpToggle(gk){
  const st=WINTL._rlyOpen=WINTL._rlyOpen||new Set();
  if(st.has(gk)) st.delete(gk); else st.add(gk);
  _wiPaint();
}
// The group line's menu: open/close, then «Αλλαγή — <order>…» per member.
// Each item goes through _wiRelayOpen, which keeps the read-only gate.
function _wiRelayGrpCtx(e,gk){
  e.preventDefault(); e.stopPropagation();
  const mem=WINTL._rlyGrps?.[gk]||[];
  const ctx=document.getElementById('wi-ctx');
  let html=_wiCtxBtn(WINTL._rlyOpen?.has(gk)?'Σύμπτυξη':`Ανά παραγγελία (${mem.length})`,`_wiRelayGrpToggle('${gk}')`);
  html+='<div class="wi-ctx-sep"></div>';
  mem.forEach(m=>{ html+=_wiCtxBtn(`Αλλαγή — ${escapeHtml(m.name||'—')}…`,`_wiRelayOpen('${m.oid}','${m.id}')`); });
  ctx.innerHTML=html;
  ctx._returnFocus=e.currentTarget;
  Object.assign(ctx.style,{display:'block',
    left:`${Math.min(e.clientX,window.innerWidth-220)}px`,
    top:`${Math.min(e.clientY,window.innerHeight-100-28*mem.length)}px`});
  requestAnimationFrame(()=>{ const f=ctx.querySelector('.wi-ctx-i:not([disabled])'); if(f) f.focus(); });
  setTimeout(()=>document.addEventListener('click',_wiCtxClose,{once:true}),10);
}
// «Intl 1 ⇄ τοπ.»: the badge goes AFTER the international's plate/driver. In
// front of the name it read as if he were the local (review round 3, 5/10);
// payroll says it the same way — the international's RT line, then «⇄ τοπ.».
// `text` is already escaped HTML.
function _wiPillSub(text,rb){
  if(!rb) return `<small>${text||'&nbsp;'}</small>`;
  return `<small class="wi-rly-sm">${text?`<span class="wi-rly-n">${text}</span>`:''}${rb}</small>`;
}
// OWNER-Q4 answered 4/10 («οχι»): the international's trip value is never
// reduced automatically when a local does the delivery/loading — this badge
// (and the payroll's «⇄ τοπ.») is the whole signal; accounting decides.
function _wiRelayBadge(ids){
  if(typeof Relay==='undefined'||!WINTL.relay?.byOrder) return '';
  const lines=[];
  ids.forEach(oid=>Relay.KINDS.forEach(k=>{
    const r=WINTL.relay.byOrder[oid]?.[k]; if(!r) return;
    const o=_wiRelayOrder(oid), s=Relay.summary(r,o), ref=o?Relay.orderName(o.fields):'';
    lines.push(`${k==='relay_delivery'?'Τοπική παράδοση':'Τοπική φόρτωση'}${ref?' '+ref:''}: ${s.driverName||'ΠΡΟΣ ΑΝΑΘΕΣΗ'} · ${Relay.fmtDay(s.day)}${s.time?' '+s.time:''}`);
  }));
  if(!lines.length) return '';
  return `<b class="wi-rly-b" title="${escapeHtml(lines.join('\n')+'\nΟ διεθνής μένει στην παραγγελία, στο δρομολόγιο και στην αξία του.')}">⇄ τοπ.</b>`;
}
// Menu items for these orders. Named («— εισαγωγή I2») whenever the menu could
// mean more than one order: a matched pair, a group, a segment.
// Hidden where the base refuses a relay (VS, cancelled, pre-order, split
// parent — the leg's own row offers it); disabled while the relays load, when
// they did not load, on an order without a date, and on a partner-run order
// (Φ1: own fleet only; an existing relay there stays editable).
// Rota legs get no item in Φ1 (_wiLegCtx; DECISION_LOG 2026-10-04).
function _wiRelayItems(oids,opts){
  if(typeof Relay==='undefined') return '';
  const uniq=[...new Set((oids||[]).filter(Boolean))];
  const named=!!(opts&&opts.explicit)||uniq.length>1;
  let html='';
  uniq.forEach(oid=>{
    const o=_wiRelayOrder(oid); if(!o) return;
    const why=Relay.blockReason(o,{isSplitParent:!!WINTL._splitLegs?.[oid]});
    if(Relay.isHiddenReason(why)) return;
    const kind=Relay.kindFor(o.fields), isDel=kind==='relay_delivery';
    const has=!!WINTL.relay?.byOrder?.[oid]?.[kind];
    const ref=Relay.orderName(o.fields);
    const suffix=named?` — ${isDel?'εισαγωγή':'εξαγωγή'}${ref?' '+escapeHtml(ref):''}`:'';
    const label=(has?(isDel?'Τοπική παράδοση: αλλαγή':'Τοπική φόρτωση: αλλαγή'):Relay.menuLabel(kind))+suffix+'…';
    if(WINTL.relay?.state==='loading') html+=_wiCtxBtnDisabled(label,'Οι τοπικές παραδόσεις/φορτώσεις φορτώνουν ακόμη — ξαναδοκίμασε σε λίγο');
    else if(WINTL.relay?.state!=='ok') html+=_wiCtxBtnDisabled(label,'Οι τοπικές παραδόσεις/φορτώσεις δεν φορτώθηκαν — ↻ Ξαναδοκίμασε στη λωρίδα πάνω από τον πίνακα');
    else if(why==='partner'&&!has) html+=_wiCtxBtnDisabled(label,'Την παραγγελία την εκτελεί συνεργάτης — τοπικός οδηγός μόνο σε παραγγελίες του δικού μας στόλου (Φ1)');
    else if(why==='no_date') html+=_wiCtxBtnDisabled(label,`Η παραγγελία δεν έχει ημερομηνία ${isDel?'παράδοσης':'φόρτωσης'} — η τοπική παίρνει τη μέρα της`);
    else html+=_wiCtxBtn(label,`_wiRelayOpen('${oid}')`);
  });
  return html;
}
// The relay record itself, by id — never re-derived from the order's
// direction, which may have changed after the relay was written (B-65).
function _wiRelayById(oid,relayId){
  return Object.values(WINTL.relay?.byOrder?.[oid]||{}).find(r=>r.id===relayId)||null;
}
// relayId given (sub-row, its menu) = edit THAT relay; none (order menus) =
// the order's relay of its kind, or a new one.
function _wiRelayOpen(oid,relayId){
  if(_wiBlockReadOnly()) return;
  if(typeof Relay==='undefined'){ toast('Το core/relay.js δεν φορτώθηκε — ανανέωσε τη σελίδα','error'); return; }
  const o=_wiRelayOrder(oid);
  if(!o){ toast('Η παραγγελία δεν βρέθηκε στη μνήμη — ξαναφόρτωσε την εβδομάδα','warn'); return; }
  const byId=relayId?_wiRelayById(oid,relayId):null;
  if(relayId&&!byId){ toast('Η τοπική δεν είναι πια στη μνήμη — ↻ ξαναφόρτωσε την εβδομάδα','warn'); return; }
  const kind=byId?byId.fields['Move Kind']:Relay.kindFor(o.fields);
  const existing=byId||WINTL.relay?.byOrder?.[oid]?.[kind]||null;
  if(!existing&&WINTL.relay?.state!=='ok'){ toast('Οι τοπικές δεν φορτώθηκαν — δεν ξέρουμε αν υπάρχει ήδη μία','warn'); return; }
  const anchor=(existing&&document.querySelector(`[data-rly-id="${existing.id}"]`))||_wiAnchorForOrder(oid);
  Relay.openPanel({order:o,kind,existing,
    // close only if the panel still shows THIS form (#rly_submit) — a slow save
    // must not shut a rota/split panel the user opened meanwhile.
    host:{open:(t,c,b,f)=>_wiPanelOpen(anchor,t,c,b,f),close:()=>{ if(document.getElementById('rly_submit')) _wiPanelClose(); }},
    onDone:_wiRelayDone}).catch(e=>reportError('Το πάνελ τοπικής δεν άνοιξε',e));
}
async function _wiRelayDone(res){
  const se=(WINTL.relay=WINTL.relay||{state:'err',byOrder:{}}).syncErr=WINTL.relay.syncErr||{};
  if(res.ok) delete se[res.id]; else se[res.id]=res.problems;
  toast(res.ok
    ?(res.created?'Η τοπική καταχωρήθηκε ✓':'Η τοπική ενημερώθηκε ✓')
    :`Η τοπική γράφτηκε, αλλά ΔΕΝ επιβεβαιώθηκαν: ${res.problems.join(', ')} — δες το ⚠ στη γραμμή`,
    res.ok?'success':'error');
  await _wiRelayReload();
}
// Flat 2-item menu, same shape as the rota leg's: edit = a left-click; delete
// is confirmed inside a small panel and sits last, danger-styled.
// Item half of _wiRelayCtx (§a.5): the same HTML for the v4 menu.
function _wiRelayCtxItems(relayId,oid){
  let html='';
  html+=_wiCtxBtn('Αλλαγή…',`_wiRelayOpen('${oid}','${relayId}')`);
  html+='<div class="wi-ctx-sep"></div>';
  html+=_wiCtxBtn('Διαγραφή τοπικής',`_wiRelayConfirmDel('${relayId}','${oid}')`,true);
  return html;
}
function _wiRelayCtx(e,relayId,oid){
  e.preventDefault(); e.stopPropagation();
  if(_wiBlockReadOnly()) return;
  const ctx=document.getElementById('wi-ctx');
  const html=_wiRelayCtxItems(relayId,oid);
  ctx.innerHTML=html;
  ctx._returnFocus=e.currentTarget;
  Object.assign(ctx.style,{display:'block',
    left:`${Math.min(e.clientX,window.innerWidth-220)}px`,
    top:`${Math.min(e.clientY,window.innerHeight-100)}px`});
  requestAnimationFrame(()=>{ const f=ctx.querySelector('.wi-ctx-i:not([disabled])'); if(f) f.focus(); });
  setTimeout(()=>document.addEventListener('click',_wiCtxClose,{once:true}),10);
}
function _wiRelayConfirmDel(relayId,oid){
  const o=_wiRelayOrder(oid);
  const r=_wiRelayById(oid,relayId);
  const s=r?Relay.summary(r,o):null;
  const what=s?`${s.kind==='relay_delivery'?'τοπικής παράδοσης':'τοπικής φόρτωσης'} (${s.driverName||'ΠΡΟΣ ΑΝΑΘΕΣΗ'} · ${Relay.fmtDay(s.day)})`:'τοπικής';
  const body=`<div class="wi-panel-warn">Διαγραφή της ${escapeHtml(what)}; Η παραγγελία και ο διεθνής δεν αλλάζουν.</div>`;
  const footer=`<button class="btn btn-ghost" onclick="_wiPanelClose()">Άκυρο</button>
    <button class="btn btn-danger" onclick="_wiPanelClose();_wiRelayDel('${relayId}','${oid}')">Διαγραφή</button>`;
  // A member folded into its group line has no element of its own: anchor on the order.
  _wiPanelOpen(document.querySelector(`[data-rly-id="${relayId}"]`)||_wiAnchorForOrder(oid),'Διαγραφή τοπικής','',body,footer);
}
// The DELETE, then the relays re-read once: the re-read is the proof, and a
// failed re-read is said apart from a failed delete.
async function _wiRelayDel(relayId,oid){
  if(_wiBlockReadOnly()) return;
  try{ await Relay.remove(relayId); }
  catch(e){
    console.error('_wiRelayDel:',e);
    toast('Η διαγραφή απέτυχε: '+((e&&e.message)||''),'error');
    await _wiRelayReload();
    return;
  }
  if(WINTL.relay?.syncErr) delete WINTL.relay.syncErr[relayId];
  const res=await _wiRelayReload();
  if(!res) return;   // the week changed meanwhile
  if(res.state!=='ok') toast('Η τοπική διαγράφηκε, αλλά η επανανάγνωση απέτυχε — ↻ Ξαναδοκίμασε στη λωρίδα πάνω από τον πίνακα','warn');
  else if(_wiRelayById(oid,relayId)) toast('Η διαγραφή στάλθηκε, αλλά η τοπική ΥΠΑΡΧΕΙ ακόμη στην ανάγνωση — έλεγξέ την','error');
  else toast('Η τοπική διαγράφηκε ✓','success');
}

// Owner (10/8): δεξί κλικ σε ΕΙΣΑΓΩΓΗ → Groupage με άλλη εισαγωγή + Μεταφορά
// σε προηγούμενη/επόμενη εβδομάδα (μετακινεί τις ημερομηνίες ±7 ημέρες).
// Παντελής 22/9 (live in the owner's Chrome, W39): right-clicking the matched
// import's cards («Kaufland Stryama», inside the export row) opened NOTHING —
// the cards had no oncontextmenu, only the export row's own menu around them.
// The rota starts where the truck becomes free, i.e. at the IMPORT's delivery,
// so the dispatcher looked exactly there and found no door. Every import has a
// row in WINTL.rows (_wiBuildRows builds it, _wiImpRowHTML just never renders a
// matched one), so the standalone import menu can serve the matched card too.
function _wiMatchedImpCtx(e,exportRowId){
  const exp=WINTL.rows.find(r=>r.id===exportRowId); if(!exp||!exp.importId) return;
  // By ANY member (impact map 4/10 PR-02): the export may point at a member
  // that is not the group's lead (a drag reorder, or a piece joined) — found by
  // the lead id only, the menu said «δεν βρέθηκε» on a group the board draws.
  const impRow=_wiImpGroupRowOf(exp.importId);
  if(!impRow){ e.preventDefault();e.stopPropagation(); toast('Η ταιριασμένη εισαγωγή δεν βρέθηκε στις γραμμές της εβδομάδας — άνοιξέ την από τη φόρμα','warn'); return; }
  _wiImpCtx(e,impRow.id,exportRowId);
}
// `matchedExportRowId` = opened from the cards inside an export row: the
// pair's assignment (via the export row) plus the items that act on the import
// ALONE (print, rota, local relay). Grouping, week shift and split belong to
// the pair's row — offering them here would write on the import while the
// board shows the pair as one unit (αρχή 3).
// Item half of _wiImpCtx (§a.5): both branches, the same HTML, for the v4 menu.
// `row.id` stands where `rowId` stood — the same value.
function _wiImpCtxItems(row,matchedExportRowId){
  if(matchedExportRowId){
    let html='';
    // Assignment is the PAIR's (one truck moves export+import) — open the
    // export row's assign panel, exactly what the row's own menu opens.
    html+=_wiCtxBtn('Ανάθεση…',`_wiPanelAssign(${matchedExportRowId},false)`);
    // A 2nd/3rd import into THIS truck's load (Παντελής 8/10): in the form now, «Υπάρχουσα» on the
    // import's groupage (owner 15/11, decision 5: it takes the load's truck at once).
    html+=_wiGroupFormItem(row,true);
    html+=_wiCtxBtn('Εκτύπωση…',`_wiMenuPrint(${row.id},true)`);
    html+=_wiCtxBtn('⤷ Σκέλος προώθησης (ρότα)…',`_wiPanelRota(${row.id})`);
    // Explicit «— εισαγωγή …»: opened from the pair's row, so the words must
    // say the local driver serves the IMPORT, not the export beside it.
    html+=_wiRelayItems(row.orderIds,{explicit:true});
    // The truck's row is the EXPORT's: a new piece rides with the pair.
    html+=_wiStockCtxItem(WINTL.rows.find(r=>r.id===matchedExportRowId));
    html+=_wiStockReturnLoneItem(row,matchedExportRowId);
    return html;
  }
  let html='';
  html+=_wiCtxBtn('Ανάθεση…',`_wiPanelAssign(${row.id},true,'${row.orderId}')`);
  html+=_wiCtxBtn('Εκτύπωση…',`_wiMenuPrint(${row.id},true)`);
  // Owner 7/9: same reasoning as the export leg's menu above — reach the
  // parent's form from here too, since imports can be a split leg as well.
  if(row.splitLegOf) html+=_wiCtxBtn('Αρχική παραγγελία…',`_wk3Edit('${row.splitLegOf}')`);
  // Item 4 (owner 7/9): same rule as the export menu — a split leg never becomes a groupage.
  if(row.orderIds.length>1||!row.splitLegOf) html+=_wiGroupFormItem(row,true);
  // An import row with our own truck and no export («ΚΕΝΟ EXPORT») is a
  // truck too: the piece joins its import group (Case A).
  html+=_wiStockCtxItem(row);
  html+=_wiCtxBtn('⤷ Σκέλος προώθησης (ρότα)…',`_wiPanelRota(${row.id})`);
  html+=_wiSplitCtxItems(row,row.id,_wiCtxBtn);
  // Local relay (060): «Παράδοση με τοπικό οδηγό…» per import of this row.
  html+=_wiRelayItems(row.orderIds);
  html+=_wiCtxBtn('Μεταφορά εβδομάδας…',`_wiPanelWeekShift(${row.id})`);
  return html;
}
async function _wiImpCtx(e,rowId,matchedExportRowId){
  e.preventDefault();e.stopPropagation();
  if(_wiBlockReadOnly()) return;
  const row=WINTL.rows.find(r=>r.id===rowId);if(!row) return;
  if(_wiStockOn()&&document.fullscreenElement) e=await _wiLeaveFs(e);   // no await otherwise: currentTarget must survive
  // A pre-order gets its own menu wherever it sits — own row or a truck's row.
  if(_wiPreCtx(e,row,true)) return;
  if(!matchedExportRowId&&_wiLotCtx(e,row,true)) return;
  const html=_wiImpCtxItems(row,matchedExportRowId);
  const ctx=document.getElementById('wi-ctx');
  ctx.innerHTML=html;
  ctx._returnFocus=e.currentTarget;
  Object.assign(ctx.style,{display:'block',
    left:`${Math.min(e.clientX,window.innerWidth-220)}px`,
    top:`${Math.min(e.clientY,window.innerHeight-220)}px`});
  requestAnimationFrame(()=>{ const f=ctx.querySelector('.wi-ctx-i:not([disabled])'); if(f) f.focus(); });
  setTimeout(()=>document.addEventListener('click',_wiCtxClose,{once:true}),10);
}
// Two big choices, real loading day shown (owner 7/9 brief) — the panel IS
// the confirmation now, so _wiImpShift below no longer asks separately.
function _wiPanelWeekShift(rowId){
  const row=WINTL.rows.find(r=>r.id===rowId); if(!row) return;
  const imp=WINTL.data.imports.find(r=>r.id===row.orderId); if(!imp) return;
  const natWeek=_wiWeekOf(imp.fields['Loading DateTime']);
  const wPrev=_wiWeekLabel(WINTL.week-1), wNext=_wiWeekLabel(WINTL.week+1);
  const loadTxt=imp.fields['Loading DateTime']?_wk3D(_wiFmt(imp.fields['Loading DateTime'])):'—';
  const body=`
    <div class="wi-panel-note">Πραγματική ημ. φόρτωσης: <b>${loadTxt}</b>${natWeek?` (φυσική εβδομάδα W${natWeek})`:''}</div>
    <div class="wi-panel-choices">
      <button class="btn btn-outline" onclick="_wiPanelClose();_wiImpShift(${rowId},-7)">← W${wPrev}</button>
      <button class="btn btn-outline" onclick="_wiPanelClose();_wiImpShift(${rowId},7)">W${wNext} →</button>
    </div>
    <div class="wi-panel-note dim">Οι ημερομηνίες δεν αλλάζουν — αλλάζει μόνο η εβδομάδα που εμφανίζεται.</div>`;
  const footer=`<button class="btn btn-ghost" onclick="_wiPanelClose()">Άκυρο</button>`;
  _wiPanelOpen(_wiAnchorFor(rowId),'Μεταφορά εβδομάδας',_wiPanelCtxLine(row),body,footer);
}
// B1 (owner 6/9): «δεν θέλω να αλλάζουν οι ημερομηνίες» — this used to PATCH
// Loading/Delivery DateTime ±7, which lied about when the truck actually
// loads. It now writes ONLY `Plan Week Start` (Worker label pending deploy,
// added to the map today — CLAUDE.md facade trap #1: an unmapped label is a
// SILENT no-op with 200 OK) and reads the record back to catch exactly that.
// Moving back to the row's own natural week clears the field (null) instead
// of writing a value equal to it, so "by date" stays the true default.
// Owner 7/9: the confirmAction dialog moved OUT of here — _wiPanelWeekShift's
// small panel is the confirmation now (two explicit choices, not a yes/no).
async function _wiImpShift(rowId,days){
  const row=WINTL.rows.find(r=>r.id===rowId);if(!row) return;
  const oid0=(row.orderIds&&row.orderIds[0])||row.orderId;   // the slot's order, at the start (P1, _wiSync)
  const imp=WINTL.data.imports.find(r=>r.id===row.orderId);if(!imp) return;
  const w=WINTL.week+(days>0?1:-1);
  // The whole load moves (16/11): every member of the row's import load, the board's own and any the server has in
  // another week — written on the row's order alone, the others stayed behind as a second row.
  let members;
  try{ members=imp.fields['Group ID']?await LoadGroup.readMembers(imp.fields['Group ID'],false):[imp]; }
  catch(e){ _wiSync('wi-sync-'+rowId,'err','Τα μέλη του φορτίου δεν διαβάστηκαν — η μεταφορά δεν έγινε',oid0); reportError('Τα μέλη του φορτίου δεν διαβάστηκαν — η μεταφορά δεν έγινε',e); return; }
  // a cancelled member is not on the truck: it stays where it is
  const recOf=id=>members.find(r=>r.id===id)||WINTL.data.imports.find(r=>r.id===id);
  const ids=[...new Set([...row.orderIds,...members.map(r=>r.id)])].filter(id=>(recOf(id)?.fields||{})['Status']!=='Cancelled');
  // cleared only when the target is EVERY member's own week (the board files an import by its own loading, before the
  // collapse): then each one shows there by its dates. Any other week is written on every member, which keeps the
  // load together — never a ✓ for a week the load would not show in.
  // By the Saturday, not the number: across New Year w is 54 while the import's own week is W2 (C26).
  const targetSat=toLocalDate(_wiWeekStart(w));
  const clearing=ids.every(id=>TmsWeek.startOfDate(recOf(id)?.fields?.['Loading DateTime'])===targetSat);
  const targetPws=clearing?null:targetSat;
  _wiSync('wi-sync-'+rowId,'pend','Μεταφορά εβδομάδας…',oid0);
  try{
    const bad=[];
    for(const id of ids){
      try{
        const res=await atPatch(TABLES.ORDERS,id,{'Plan Week Start':targetPws});
        if(res?.error) throw new Error(res.error.message||res.error.type);
        // Read-back (αρχή 2 — «η απόδειξη είναι ο πίνακας»): the week each member holds now.
        const fresh=await atGetOne(TABLES.ORDERS,id);
        const got=fresh&&fresh.fields?(fresh.fields['Plan Week Start']||null):undefined;
        if(got===undefined||(targetPws==null?got!=null:String(got).slice(0,10)!==targetPws)) throw new Error('δεν επιβεβαιώθηκε στην ανάγνωση');
      }catch(e){ bad.push(_wiOrdTxt(recOf(id)||{id,fields:{}})+': '+(e&&e.message||e)); }
    }
    if(bad.length){
      if(ids.length>1) _wiNoUndo();   // B-13: an undo of the members that moved would split the load further
      _wiSync('wi-sync-'+rowId,'err',`Η μεταφορά ΔΕΝ γράφτηκε σε ${bad.length} από ${ids.length} παραγγελίες του φορτίου`,oid0);
      reportError('Η μεταφορά εβδομάδας δεν γράφτηκε σε όλο το φορτίο — '+bad.join(' · '),bad);
      renderWeeklyIntl();
      return;
    }
    if(ids.length>1) _wiNoUndo();   // B-13: one move of the load, not one revertible PATCH per member (one order keeps its undo)
    _wiSync('wi-sync-'+rowId,'ok','Η μεταφορά αποθηκεύτηκε',oid0);
    toast(`Θα εμφανίζεται στην W${_wiWeekLabel(w)} ✓`);
    renderWeeklyIntl();
  }catch(e){ _wiSync('wi-sync-'+rowId,'err','Η μεταφορά ΔΕΝ γράφτηκε στη βάση',oid0); reportError('Η μεταφορά απέτυχε',e); }
}
/* ── ONE JOIN: an import into a truck's import load (Παντελής 8/10/2026) ──
   «πάμε να ενώσουμε δεύτερη εισαγωγή σε ένα φορτίο που έχει ήδη άλλα, οι
   παλέτες είναι ok δεν υπερβαίνουν τις 33 και εμφανίζει σφάλμα». There was no
   way at all: a drop on a matched cell hit the export's lock (refusal + a
   full-week reload behind the spinner), the import menu hid matched loads, a
   drop on a group tile was swallowed. One path now, for: a drop anywhere on a
   truck's import cell (tiles included) or on a free group's tile
   (_wiDropImport). The board's join windows went 15/11 (the form builds a
   groupage now); the drop stays. */

// A refusal on the match/join paths: on screen AND in app_errors, once. The
// toasts never reach logError (core/utils.js) — the dispatcher's «συνήθες
// πρόβλημα» had left no trace at all (8/10). showErrorToast, not toast(): it
// sets textContent (the message carries order references; toast() writes
// innerHTML) and stays 8 s — a sum against 33 takes longer than 3 s to read.
function _wiRefuse(msg,ctx){
  if(typeof logError==='function') logError(new Error(msg),'weekly intl: '+ctx);
  if(typeof showErrorToast==='function') showErrorToast(msg,'warn',8000);
  else toast(escapeHtml(msg),'warn');
}
// The import load's records in the board's order (_wiGrpOrder: suffix, then
// Loading DateTime) — every message lists them in this order.
function _wiLoadRecs(row){
  return _wiGrpOrder(((row&&row.orderIds)||[row&&row.orderId]).map(id=>_wiRecOf(id)).filter(Boolean),'Loading DateTime');
}
// «ΦΑΓΕ, Lidl = 24 π. + Alfa = 10 π. = 34 > 33» — a groupage sum as arithmetic
// the dispatcher can read: under a candidate past 33 and in the one question
// (_wiPalConfirm). Since 9/10 it informs, it never refuses.
function _wiJoinPalText(load,add){
  const a=_wiRecsPals(load), b=_wiRecsPals(add), t=a+b, all=[].concat(load||[],add||[]);
  return `${_wiCliTxt(load)} = ${a} π. + ${_wiCliTxt(add)} = ${b} π. = ${t} ${_wiPalOver(all)?'>':'≤'} ${_wiPalCap(all)}`;
}
// What an order is already assigned to, in the dispatcher's words ('' =
// nothing): truck, partner, trailer or driver. The JOINING side of a join
// must carry none of them — not even the load's own truck (coordinator 9/10,
// review P1). Since 033 an import that gets a vehicle gets its OWN round trip
// at that moment; joined later, rt_create_from_order stops early (it already
// has a live leg) and rt_link_split (037) merges only «export-only +
// import-only», never into a trip that already has export AND imports. The
// result was two live RTs for one load, a Worker 409 on every later sync, the
// banner and B-77 (the 7/10 GI-MUV7FNKE class). «Καθαρισμός ανάθεσης» first
// (vehicle off; a solo trip keeps its leg — _wiClear), then the join takes
// that leftover empty trip off (_wiOwnRtFree) and adds it to the load's trip —
// for the owner only today: a dispatcher's cost read is 403, so _wiOwnRtFree
// refuses for them (review P2, 9/10).
function _wiAssignLbl(f){
  const id=k=>getLinkedId(f&&f[k])||'';
  const name=(list,x)=>(((WINTL.data&&WINTL.data[list])||[]).find(o=>o.id===x)||{}).label||'';
  const t=id('Truck'), p=id('Partner'), tr=id('Trailer'), d=id('Driver');
  if(t) return ('φορτηγό '+name('trucks',t)).trim();
  if(p) return ('συνεργάτης '+name('partners',p)).trim();
  if(tr) return ('ρυμούλκα '+name('trailers',tr)).trim();
  if(d) return ('οδηγός '+name('drivers',d)).trim();
  return '';
}
// Owner 8/11, messages without codes (core/plain-ref.js): what a person reads
// names an order by client + route and a trip by vehicle + day — never by
// Reference, RT code, record id or Group ID. The board passes its own
// location map (fhLoadLocations). fb: the text when nothing is known.
function _wiOrdTxt(r,fb){ return PlainRef.orderOf(r,{day:false,loc:id=>_fhLocationsMap[id]||''})||(fb!=null?fb:'παραγγελία χωρίς στοιχεία'); }
// «ΦΑΓΕ, Lidl» — a load's members by client (one load: the route would repeat).
// The same client twice is counted («ΦΑΓΕ ×2, Lidl»): «ΦΑΓΕ, ΦΑΓΕ» said nothing (review 8/11).
function _wiCliTxt(recs){ const n=new Map(); (recs||[]).forEach(r=>{ const c=String(orderClientName(r&&r.fields)||'').trim()||'χωρίς πελάτη'; n.set(c,(n.get(c)||0)+1); }); return [...n].map(([c,k])=>k>1?c+' ×'+k:c).join(', '); }
// «δρομολόγιο ΚΖΗ-1234 · Σαρίδης Γ. · Δευ 2/11», or just «δρομολόγιο» — the
// caller puts the article. Lookups cached by rt-feed; a failed read = fewer words.
async function _wiRtTxt(rt){ let lk=null; try{ lk=await _rtLookups(); }catch(_){ lk=null; } const n=PlainRef.tripOf(rt,lk); return n?'δρομολόγιο '+n:'δρομολόγιο'; }
// An error list of «recAbC: why» lines, for the message: each id said as its
// order. The list itself (reportError detail → app_errors) keeps the ids.
function _wiErrList(list,recs){ return (list||[]).map(x=>String(x).replace(/^(rec[A-Za-z0-9]+): /,(m,id)=>_wiOrdTxt((recs||[]).find(r=>r&&r.id===id)||_wiRecOf(id))+': ')).join(' · '); }
// The P1 refusal, one text for every path (drop, menus).
function _wiAssignedText(r){
  return `Η ${_wiOrdTxt(r)} έχει ήδη ανάθεση (${_wiAssignLbl(r.fields)}) — πρώτα «Καθαρισμός ανάθεσης» σε αυτήν, μετά πρόσθεσέ τη στο φορτίο`;
}
// The assignment an import inherits from the truck row it rides with (owner
// 13/8: «το import αναλαμβάνεται από το ίδιο όχημα»). One builder for the
// match (_wiSaveImportMatch) and the join (_wiImpJoin), so they cannot drift
// (αρχή 3). {} = the row has no vehicle yet. The partner's import rate is set
// later from the popover, never invented here.
function _wiInhOf(row){
  if(!row) return {};
  if(row.partnerId) return { 'Partner':[row.partnerId],'Is Partner Trip':true,
    'Partner Truck Plates':row.partnerPlates||'',
    'Status':'Assigned','Truck':[],'Trailer':[],'Driver':[] };
  if(row.truckId) return { 'Truck':[row.truckId],'Trailer':row.trailerId?[row.trailerId]:[],
    'Driver':row.driverId?[row.driverId]:[],
    'Is Partner Trip':false,'Status':'Assigned','Partner':[],'Partner Truck Plates':'','Partner Rate':null };
  return {};
}
function _wiVehOfF(f){ return {truck:getLinkedId(f&&f['Truck'])||'',partner:getLinkedId(f&&f['Partner'])||''}; }
function _wiVehLbl(v){
  if(v.partner) return (WINTL.data.partners.find(p=>p.id===v.partner)||{}).label||'συνεργάτης';
  if(v.truck) return (WINTL.data.trucks.find(t=>t.id===v.truck)||{}).label||'φορτηγό';
  return '';
}
// «ΚΖΗ-1234 · Σαρίδης Γ.» (a partner by name) — the load's vehicle, '' = none.
function _wiJoinVeh(vehRow){
  if(!vehRow) return '';
  if(vehRow.partnerId) return String(vehRow.partnerLabel||_wiVehLbl({partner:vehRow.partnerId})||'');
  const plate=vehRow.truckLabel||_wiVehLbl({truck:vehRow.truckId});
  const drv=vehRow.driverLabel||(((WINTL.data&&WINTL.data.drivers)||[]).find(d=>d.id===vehRow.driverId)||{}).label||'';
  return plate?PlainRef.trip({plate,driver:drv}):'';
}
// «φορτίο ΚΖΗ-1234 · Σαρίδης Γ. (ΦΑΓΕ, Lidl · 24 π.)» — how every message names a load.
function _wiJoinLoadLbl(vehRow,recs){
  const pals=recs.reduce((s,r)=>s+(+((r&&r.fields&&r.fields['Total Pallets'])||0)),0);
  return `φορτίο ${_wiJoinVeh(vehRow)||'χωρίς όχημα'} (${_wiCliTxt(recs)} · ${pals} π.)`;
}
function _wiJoinWho(recs){
  const t=PlainRef.list(recs.map(r=>_wiOrdTxt(r)));
  return recs.length>1?`Οι εισαγωγές ${t}`:`Η εισαγωγή ${t}`;
}
// What the board alone can refuse ('' = nothing), in the words the dispatcher
// reads. ONE place for every path — drop, card/tile/import menus
// (αρχή 3: a rule kept on one path only was the review's P3-5).
// Today's rules, truthful texts: a Cancelled order is never revived (the
// join's Status 'Assigned' would bring it back, with a truck and an RT leg);
// a rota leg or a split order is not grouped (as their menus); a lot goes to
// its warehouse; a piece joins only through «+ Κομμάτι», and never becomes
// the lead of a new group (B-09); an import on another truck's load leaves it
// first; the joining side carries no assignment (_wiAssignLbl). 33 pallets is
// NOT here since 9/10 (owner: a 35-pallet load really went) — it is asked by
// the action (_wiPalConfirm), never refused.
function _wiJoinCheck(loadRow,xRow,vehRow){
  const lr=_wiLoadRecs(loadRow), xr=_wiLoadRecs(xRow), many=xr.length>1;
  const who=_wiJoinWho(xr), into=_wiJoinLoadLbl(vehRow,lr);
  const lIds=loadRow.orderIds||[loadRow.orderId], xIds=xRow.orderIds||[xRow.orderId];
  const xc=xr.find(r=>r.fields&&r.fields['Status']==='Cancelled');
  if(xc) return `Η ${_wiOrdTxt(xc)} είναι ακυρωμένη — ακυρωμένη παραγγελία δεν μπαίνει σε φορτίο`;
  const lc=lr.find(r=>r.fields&&r.fields['Status']==='Cancelled');
  if(lc) return `Το ${into} έχει ακυρωμένη παραγγελία (${_wiOrdTxt(lc)}) — δεν δέχεται εισαγωγή`;
  if((xRow.legOf||xRow.crossLeg)) return `${who} είναι σκέλος προώθησης (ρότα) — δεν μπαίνει σε groupage`;
  if((loadRow.legOf||loadRow.crossLeg)) return `Το ${into} είναι σκέλος προώθησης (ρότα) — δεν δέχεται groupage`;
  if(_wiLotHeld(xRow)) return `${who} είναι παρτίδα — πάει στην αποθήκη, δεν μπαίνει σε φορτίο φορτηγού`;
  if(_wiLotHeld(loadRow)) return `Το ${into} είναι παρτίδα για την αποθήκη — δεν δέχεται άλλη εισαγωγή`;
  if(_wiPieceIn(xIds).length) return many
    ? `${who} περιέχουν κομμάτι αποθέματος — το κομμάτι μπαίνει σε φορτηγό μόνο με «+ Κομμάτι από απόθεμα…»`
    : `${who} είναι κομμάτι αποθέματος — μπαίνει σε φορτηγό μόνο με «+ Κομμάτι από απόθεμα…»`;
  if(lIds.length===1&&_wiPieceIn(lIds).length) return `Το ${into} είναι ένα κομμάτι αποθέματος μόνο του — δεν γίνεται επικεφαλής ομάδας`;
  if(xRow.matchedTo){
    const er=WINTL.rows.find(r=>r.type==='export'&&(r.orderIds||[]).includes(xRow.matchedTo));
    const et=_wiOrdTxt(_wiRecOf(xRow.matchedTo),'');
    const v=er?(er.truckLabel||er.partnerLabel||''):'';
    return `${who} είναι ήδη στο φορτίο της εξαγωγής${et?' '+et:''}${v?' ('+v+')':''} — πρώτα «Αφαίρεση ταιριάσματος» εκεί`;
  }
  if(xRow.splitLegOf||xRow.hasSplitLegs) return `${who} ${xRow.splitLegOf?'είναι σκέλος σπασμένης παραγγελίας':'είναι σπασμένη σε σκέλη'} — δεν μπαίνει σε groupage`;
  if(loadRow.splitLegOf||loadRow.hasSplitLegs) return `Το ${into} είναι σπασμένη παραγγελία — δεν δέχεται groupage`;
  const xa=xr.find(r=>_wiAssignLbl(r.fields));
  if(xa) return _wiAssignedText(xa);
  return '';
}
// The load's Group ID text when every member holds the same one; else its BASE (no «|»), so the caller takes the
// path of a load with no order pinned and writes ONE text on every member (_wiRewriteGroupSuffix, read back). A form
// save that stopped half-way leaves some members with the base only (16/11): the database's round-trip triggers
// still compare the exact text, so a join must repair it, never copy one of the two texts to the newcomer.
function _wiAgreedGid(recs,gid0){
  const texts=new Set((recs||[]).map(r=>String((r.fields||{})['Group ID']||'').trim()));
  return texts.size===1?[...texts][0]:LoadGroup.base(gid0);
}
// The members of the import load that carries `seedId`, as the SERVER has
// them now: {recs (_wiGiSortRecs order), gid0} or {err, hard}. Not
// _wiGiGroup: its lookup failure degrades to «the seed alone», and a join
// computed on a narrowed group would SPLIT it (rows collapse by Group ID
// string equality) — here any failed read stops before a write.
async function _wiJoinReadLoad(seedId){
  let seed=null;
  try{ seed=await atGetOne(TABLES.ORDERS,seedId); }catch(e){ seed=null; }
  if(!seed||!seed.fields) return {err:'δεν διαβάστηκε'};
  const gid0=String(seed.fields['Group ID']||'').trim();
  if(!gid0) return {recs:[seed],gid0:''};
  if(gid0.indexOf('GI-')!==0) return {err:'έχει ομάδα σε άγνωστη μορφή',hard:true};
  let sibs=null;
  // by base (16/11); cancelled members too, so the join's own «ακυρώθηκε στο μεταξύ» still sees them
  try{ sibs=await LoadGroup.readMembers(gid0,false,true); }catch(e){ sibs=null; }
  if(!Array.isArray(sibs)||!sibs.length) return {err:'— η ομάδα του δεν διαβάστηκε'};
  return {recs:_wiGiSortRecs(sibs),gid0:_wiAgreedGid(sibs,gid0)};
}
// The joiner's points go LAST in the load's order (owner 15/11, «οκ»): its loadings after the load's highest loading
// place, its deliveries after the highest delivery place (113 «Load Seq», the form's own label). Each side only when
// every point of the load already has a place and no two share one (IntlGroup._seqUsable, the form's rule): else no
// place is written and the form shows the old order with its «!». A place the server did not keep is said
// (principle 2). Cross-dock stops have no place, as in the form. `loadRecs` = the load before the join, `joinRecs` =
// the orders that joined, in their order. Never throws: the join itself is already done and read back.
async function _wiJoinLoadSeq(loadRecs,joinRecs){
  const usable=typeof IntlGroup!=='undefined'&&typeof IntlGroup._seqUsable==='function'?IntlGroup._seqUsable:null;
  if(!usable||!joinRecs.length) return;
  // stopsLoad answers [] when its read fails: an order always has points, so an empty list is a failed read here —
  // counted without that member, the joiner could take a place it already holds.
  const stopsOf=async recs=>{ const out=[]; for(const r of recs){ const st=await stopsLoad(r.id,F.STOP_PARENT_ORDER); if(!st.length) throw new Error('no stops read for '+r.id); out.push(...st.map(x=>({st:x,oid:r.id}))); } return out; };
  let have, mine;
  try{ have=await stopsOf(loadRecs); mine=await stopsOf(joinRecs); }
  catch(e){
    showErrorToast('Η εισαγωγή μπήκε στο φορτίο, αλλά τα σημεία της δεν διαβάστηκαν — η θέση της στη σειρά δεν γράφτηκε· άνοιξε το groupage στη φόρμα','warn',12000);
    if(typeof logError==='function') logError(e,'weekly intl: join load seq read');
    return;
  }
  const rank=id=>joinRecs.findIndex(r=>r.id===id);
  const lost=[];
  for(const type of ['Loading','Unloading']){
    const vals=have.filter(x=>x.st.fields[F.STOP_TYPE]===type).map(x=>x.st.fields[F.STOP_LOAD_SEQ]);
    if(!usable(vals)) continue;
    let next=Math.max(...vals.map(Number));
    // A joiner that is a groupage with usable places keeps its own order; else member order, then stop number.
    const add=mine.filter(x=>x.st.fields[F.STOP_TYPE]===type);
    const own=usable(add.map(x=>x.st.fields[F.STOP_LOAD_SEQ]));
    add.sort(own?(a,b)=>Number(a.st.fields[F.STOP_LOAD_SEQ])-Number(b.st.fields[F.STOP_LOAD_SEQ])
      :(a,b)=>rank(a.oid)-rank(b.oid)||(Number(a.st.fields[F.STOP_NUMBER])||0)-(Number(b.st.fields[F.STOP_NUMBER])||0));
    for(const x of add){
      const want=++next;
      try{
        const res=await atPatch(TABLES.ORDER_STOPS,x.st.id,{[F.STOP_LOAD_SEQ]:want},_wiQuietOpt());
        if(res&&res.error) throw new Error(res.error.message||res.error.type);
        const back=await atGetOne(TABLES.ORDER_STOPS,x.st.id);
        if(Number((back&&back.fields||{})[F.STOP_LOAD_SEQ])!==want) throw new Error('δεν κρατήθηκε στην ανάγνωση');
      }catch(e){ lost.push(x.oid+': '+((e&&e.message)||e)); }
    }
  }
  if(lost.length){
    showErrorToast(`Η εισαγωγή μπήκε στο φορτίο, αλλά η θέση ${lost.length===1?'ενός σημείου':lost.length+' σημείων'} της στη σειρά ΔΕΝ γράφτηκε — άνοιξε το groupage στη φόρμα και πάτα Αποθήκευση`,'warn',15000);
    if(typeof logError==='function') logError(new Error('join load seq not kept: '+lost.join(' | ')),'weekly intl: join load seq');
  }
}
// Add the import row that carries `xOid` (lone or a group: every member) to
// the import load that carries `loadOid`; `expOid` = the export whose truck
// carries that load (null for a load of an import row of its own).
// Writes, in order — joining only ADDS, nothing is cleared, so «leg first,
// vehicle second» has nothing to take off: (1) the load's Group ID where no
// order is pinned yet (a lone import: its lead lock, B-04 order — the round-
// trip trigger reaches the export's trip from a joiner only through the
// lead's Group ID); (2) per member of the import ONE patch with that exact
// Group ID and the load's vehicle (_wiPlanPatch: never the Status of one
// already moving), read back. The joiner takes the load's string as it is, so
// the load's members need no write and it sorts after them (no position = 99,
// the rule pieces follow). The round trip follows from the export
// (rtOnOrderSaved; since 066 the DB compares the BASE group id).
// Every refusal and failure is said once on screen and once in app_errors.
// The week reloads only when the server shows what the board does not (a
// race); otherwise the board is rebuilt from its own read-back data, with no
// «Φόρτωση εβδομάδας» spinner. true = the import is in the load (read back).
// Past 33 (owner 9/10) the join asks once (_wiPalConfirm) unless the caller
// already asked for its whole action — palOk = the dispatcher said «Να μπει».
async function _wiImpJoin(loadOid,expOid,xOid,palOk){
  if(_wiBlockReadOnly()) return false;
  const expRow=expOid?WINTL.rows.find(r=>r.type==='export'&&(r.orderIds||[]).includes(expOid)):null;
  const loadRow=_wiImpGroupRowOf(loadOid), xRow=_wiImpGroupRowOf(xOid);
  if(!loadRow||!xRow||(expOid&&!expRow)){
    _wiRefuse('Η γραμμή του φορτίου ή της εισαγωγής δεν βρέθηκε στην εβδομάδα — ανανέωση…','import join race');
    await renderWeeklyIntl(); return false;
  }
  const loadIds=[...(loadRow.orderIds||[loadRow.orderId])], xIds=[...(xRow.orderIds||[xRow.orderId])];
  // The pair's assignment is the export's (one truck moves export + import).
  const vehRow=expRow||loadRow;
  const xr0=_wiLoadRecs(xRow), who=_wiJoinWho(xr0), many=xr0.length>1;
  if(xIds.some(id=>loadIds.includes(id))){ toast(escapeHtml(`${who} είναι ήδη σε αυτό το φορτίο`),'info'); return false; }
  const why=_wiJoinCheck(loadRow,xRow,vehRow);
  if(why){ _wiRefuse(why,'import join refused'); return false; }
  // After every refusal (a refused join never asks), before any read or
  // write: «Άκυρο» leaves nothing behind, not even a spinner.
  const lr0=_wiLoadRecs(loadRow), pal=palOk?'over':await _wiPalConfirm(lr0,[xr0]);
  if(!pal) return false;
  const into=_wiJoinLoadLbl(vehRow,lr0);
  const slot='wi-sync-'+vehRow.id;
  // v4 keys the slot by ORDER (_wiSync, P1 review 11/10): the reads below can
  // outlive a re-read that renumbers the rows.
  const oid0=(vehRow.orderIds&&vehRow.orderIds[0])||vehRow.orderId;
  let wrote=false;
  const refuse=msg=>{ _wiSync(slot,null,undefined,oid0); _wiRefuse(msg,'import join refused'); return false; };
  const race=async msg=>{ _wiSync(slot,null,undefined,oid0); _wiRefuse(msg,'import join race'); await renderWeeklyIntl(); return false; };
  const stop=(msg,err)=>{
    _wiSync(slot,'err',msg,oid0); reportError(msg,err);
    if(typeof logError==='function') logError(err instanceof Error?err:new Error(msg),'weekly intl: import join failed');
    return false;
  };
  _wiSync(slot,'pend','Ένταξη εισαγωγής στο φορτίο…',oid0);
  try{
    // 1. The export still carries THIS load, on the vehicle the board shows.
    const lv={truck:vehRow.truckId||'',partner:vehRow.partnerId||''};
    let named=null, srvV=null;
    if(expRow){
      let er=null; try{ er=await atGetOne(TABLES.ORDERS,expRow.orderIds[0]); }catch(e){ er=null; }
      if(!er||!er.fields) return stop('Η εξαγωγή δεν διαβάστηκε — δεν γράφτηκε τίποτα');
      named=String(er.fields['Matched Import ID']||'');
      if(!loadIds.includes(named)) return await race('Η εξαγωγή άλλαξε φορτίο στο μεταξύ (άλλος χρήστης) — ανανέωση…');
      srvV=_wiVehOfF(er.fields);
    }
    // 2. The load and the import, as the server has them now.
    const L=await _wiJoinReadLoad(loadIds[0]);
    if(L.err) return L.hard?refuse(`Το ${into} ${L.err} — δεν γράφτηκε τίποτα`):stop(`Το ${into} ${L.err} — δεν γράφτηκε τίποτα`);
    const X=await _wiJoinReadLoad(xIds[0]);
    if(X.err) return X.hard?refuse(`${who} ${X.err} — δεν γράφτηκε τίποτα`):stop(`${who} ${X.err} — δεν γράφτηκε τίποτα`);
    if(!srvV) srvV=_wiVehOfF(L.recs[0].fields);
    const same=(a,b)=>a.length===b.length&&a.every(id=>b.includes(id));
    for(const [srv,loc,lbl] of [[L.recs.map(r=>r.id),loadIds,'Το '+into],[X.recs.map(r=>r.id),xIds,who]]){
      if(same(srv,loc)) continue;
      // A member outside this week's loaded window is not a race: a reload
      // would show the same, so it is said and nothing is written.
      const o=srv.filter(id=>!_wiRecOf(id)).length;
      if(o) return refuse(`${lbl}: ${o} ${o>1?'μέλη':'μέλος'} της ομάδας εκτός αυτής της προβολής — άνοιξε την εβδομάδα τους· δεν γράφτηκε τίποτα`);
      return await race('Το φορτίο ή η εισαγωγή άλλαξε στο μεταξύ (άλλος χρήστης) — ανανέωση…');
    }
    if(srvV.truck!==lv.truck||srvV.partner!==lv.partner) return await race(`Το όχημα του φορτίου άλλαξε στο μεταξύ (άλλος χρήστης) — ανανέωση…`);
    for(const id of xIds){
      let m=null; try{ m=await atGetAll(TABLES.ORDERS,{filterByFormula:`{Matched Import ID}='${id}'`,fields:['Matched Import ID','Reference','Delivery DateTime','Loading DateTime','Client','Loading Location 1','Unloading Location 1']},false); }catch(e){ m=null; }
      if(!Array.isArray(m)) return stop('Ο έλεγχος ταιριάσματος της εισαγωγής δεν διαβάστηκε — δεν γράφτηκε τίποτα');
      if(!m.length) continue;
      // An export the board never loaded (another week) is not a race: a
      // reload cannot show it, so every drop used to repeat «ταιριάστηκε στο
      // μεταξύ… ανανέωση» for ever (review P3-3). Said with its reference and
      // week (the board's delivery-based rule), nothing written, no reload.
      const off=m.find(r=>!_wiRecOf(r.id));
      if(off){
        const ef=off.fields||{}, w=_wiWeekOf(ef['Delivery DateTime']||ef['Loading DateTime']);
        const xm=X.recs.find(r=>r.id===id), et=_wiOrdTxt(off,'');
        const wk=w?`W${w}`:'άλλης εβδομάδας';
        return refuse(`Η ${_wiOrdTxt(xm)} είναι ήδη στο φορτίο της εξαγωγής${et?' '+et:''} της ${wk} (εκτός αυτής της προβολής) — πρώτα «Αφαίρεση ταιριάσματος» εκεί· δεν γράφτηκε τίποτα`);
      }
      return await race(`${who} ταιριάστηκε στο μεταξύ με εξαγωγή (άλλος χρήστης) — ανανέωση…`);
    }
    // The same rules on the server's numbers, statuses and assignments: a
    // difference from the board is a race — the reload shows what the
    // refusal used, and the next try is refused by _wiJoinCheck in its words.
    if([...L.recs,...X.recs].some(r=>r.fields['Status']==='Cancelled')) return await race('Μια παραγγελία του φορτίου ή της εισαγωγής ακυρώθηκε στο μεταξύ (άλλος χρήστης) — ανανέωση…');
    // 33 is no refusal; a sum past it that nobody was asked about is a race:
    // the reload shows the server's pallets and the next try asks with them.
    if(_wiPalOver([...L.recs,...X.recs])&&pal!=='over') return await race(`Οι παλέτες άλλαξαν στο μεταξύ (άλλος χρήστης): ${_wiJoinPalText(L.recs,X.recs)} — ανανέωση, ξαναδοκίμασε…`);
    if(X.recs.some(r=>_wiAssignLbl(r.fields))) return await race(`${who} πήρε ανάθεση στο μεταξύ (άλλος χρήστης) — ανανέωση…`);
    // 2b. A joiner still on a live trip of its own (cleared with «Καθαρισμός
    // ανάθεσης», which keeps a solo trip's leg) leaves it first, or the join
    // is refused here — joined as it was, the load ended on two live trips
    // (_wiOwnRtFree). Like the refusals of step 2, it needs the server's
    // trips, so it may come after the 33 question.
    const own=await _wiOwnRtFree(X.recs);
    if(!own.ok) return own.wrote?stop(`${own.msg} · η ένταξη στο ${into} δεν έγινε`):refuse(`${own.msg} · δεν γράφτηκε τίποτα`);
    const freedNote=own.freed.map(x=>' · '+x).join('');
    if(own.freed.length) wrote=true;

    // 3. The load's Group ID, pinned before anyone joins.
    let gid=L.gid0, lockLead=null;
    if(!gid.includes('|')){
      wrote=true;
      if(!gid){
        lockLead=L.recs[0].id;
        gid='GI-'+Date.now().toString(36).toUpperCase()+'|'+lockLead;
        const w=await _wiStockLockSure(lockLead,gid);
        if(w) return stop(`Η ομάδα του ${into} ΔΕΝ γράφτηκε (${w}) — η ένταξη δεν έγινε${freedNote||', δεν γράφτηκε τίποτα'}`);
      }else{
        // A group with no order pinned: pinned now, the export's member
        // first, so a joiner loading earlier can never become the lead —
        // lookups that still key on the lead (_wiGiGroup) would lose the pair.
        const recs=[...L.recs]; const k=named?recs.findIndex(r=>r.id===named):-1;
        if(k>0) recs.unshift(recs.splice(k,1)[0]);
        if(!(await _wiRewriteGroupSuffix(recs,true))) return stop(`Η σειρά του ${into} ΔΕΝ γράφτηκε σε όλα τα μέλη — η ένταξη δεν έγινε· έλεγξε το φορτίο${freedNote}`);
        gid=String(recs[0].fields['Group ID']||'');
        recs.forEach(r=>{ const c=WINTL.data.imports.find(x=>x.id===r.id); if(c) c.fields['Group ID']=r.fields['Group ID']; });
      }
    }
    // 4. Every member of the import: the load's exact Group ID + vehicle.
    const inh=_wiInhOf(vehRow), errs=[], landed=[];
    wrote=true;
    for(const r of X.recs){
      try{
        const patch=await _wiPlanPatch(r.id,Object.assign({'Group ID':gid},inh));
        const res=await atSafePatch(TABLES.ORDERS,r.id,patch,_wiQuietOpt());
        if(res&&res.conflict) throw new Error('η εγγραφή άλλαξε από άλλον χρήστη');
        if(res&&res.error) throw new Error(res.error.message||res.error.type);
        const fresh=await atGetOne(TABLES.ORDERS,r.id);
        const ff=(fresh&&fresh.fields)||{};
        if(String(ff['Group ID']||'')!==gid) throw new Error('η ομάδα δεν φάνηκε στην ανάγνωση');
        if(lv.truck&&!lv.partner&&getLinkedId(ff['Truck'])!==lv.truck) throw new Error('το φορτηγό δεν φάνηκε στην ανάγνωση');
        if(lv.partner&&getLinkedId(ff['Partner'])!==lv.partner) throw new Error('ο συνεργάτης δεν φάνηκε στην ανάγνωση');
        // The board's copy takes the server's word (the rebuild below reads it).
        const c=WINTL.data.imports.find(x=>x.id===r.id);
        if(c) Object.keys(patch).forEach(k=>{ c.fields[k]=(k in ff)?ff[k]:(Array.isArray(patch[k])?[]:null); });
        landed.push(r.id);
      }catch(e){ errs.push(r.id+': '+((e&&e.message)||e)); }
    }
    if(errs.length){
      const back=(!landed.length&&lockLead)?_wiLockUndoNote(await _wiStockLockUndo(lockLead,gid)):'';
      stop(`Η ένταξη στο ${into} ΔΕΝ ολοκληρώθηκε — ${_wiErrList(errs,X.recs)}${landed.length?' · έλεγξε το φορτίο':''}${back}${freedNote}`,errs);
      await renderWeeklyIntl();   // what landed and what did not: the server's word
      return false;
    }
    // 5. Its points last in the load's order (113), before the board says ✓.
    await _wiJoinLoadSeq(L.recs,X.recs);
    _wiSync(slot,null,undefined,oid0);
    invalidateCache(TABLES.ORDERS);
    if(typeof rtOnOrderSaved==='function') rtOnOrderSaved(expRow?expRow.orderIds[0]:L.recs[0].id).catch(e=>console.warn('[wi join] rt sync:',e&&e.message));
    // Rebuilt from the board's own, read-back data — no fetch: the
    // «Φόρτωση εβδομάδας» spinner is for loading a week, not for one import
    // joining a truck (and a stalled reload used to hold it for ever).
    _wiStockPrime(); _wiBuildRows(); _wiPaint();
    const nr=expRow?WINTL.rows.find(r=>r.type==='export'&&(r.orderIds||[]).includes(expRow.orderIds[0])):_wiImpGroupRowOf(loadIds[0]);
    const nl=_wiImpGroupRowOf(loadIds[0]), nrecs=nl?_wiLoadRecs(nl):[];
    if(nr) _wiSync('wi-sync-'+nr.id,'ok',`${who} στο φορτίο ✓`);
    // «Η εισαγωγή ΦΑΓΕ, Verona → Βέροια μπήκε στο ΚΖΗ-1234 · Σαρίδης Γ., μαζί με Lidl · 24 π. ✓» (owner 8/11)
    const others=nrecs.filter(r=>!xIds.includes(r.id));
    toast(escapeHtml(`${who} ${many?'μπήκαν':'μπήκε'} στο ${_wiJoinVeh(nr||vehRow)||'φορτίο χωρίς όχημα'}${others.length?', μαζί με '+_wiCliTxt(others):''} · ${_wiRecsPals(nrecs)} π. ✓${_wiPalNote(nrecs)}${freedNote}`));
    return true;
  }finally{ if(wrote) _wiNoUndo(); }   // B-13: one join, not one revertible PATCH
}

// No group = no place in a load (113 «Load Seq», 16/11): a place left on the points would be read as the order of the
// next load the order joins (LoadGroup.seqUsable). Every path that takes an order out of its group calls this after
// its own write landed. Read back; → the orders whose places stayed, in words ([] = all clear). Never throws: the
// leave itself already happened.
async function _wiClearSeqOf(ids){
  const bad=[];
  for(const oid of ids||[]){
    try{ const c=await stopsClearLoadSeq(oid); if(c.lost) bad.push(_wiOrdTxt(_wiRecOf(oid)||{id:oid,fields:{}})+': '+c.lost+(c.lost===1?' σημείο':' σημεία')); }
    catch(e){ bad.push(_wiOrdTxt(_wiRecOf(oid)||{id:oid,fields:{}})+': δεν διαβάστηκε'); }
  }
  if(bad.length) reportError('Η σειρά φόρτωσης δεν σβήστηκε σε όλες τις παραγγελίες που βγήκαν από groupage — '+bad.join(' · '),bad);
  return bad;
}
/* ── GROUPAGE ──────────────────────────────────────────────────────── */
// Π1 (Wave 3, owner choice Α): the group persists via a shared text
// `Group ID` on ORDERS (same pattern as NAT_LOADS `Groupage ID`), rebuilt in
// _wiBuildRows — «με την ανανέωση η σελίδα χαλάει» (00 §2) ends here.
// UI-level grouping of ORDERS only: GL/CL and the never-delete rule untouched.
//
// "No group" is written as null, NEVER '' (owner go 4/10). The facade copies
// the value verbatim (fieldsToColumns: row[column]=value, no blank→NULL), so
// '' lands in orders.group_id as ''. The round-trip triggers rt_link_split /
// rt_create_from_order walk `cur.group_id is not null and n.group_id =
// cur.group_id` — '' is not null, so every order cleared to '' counts as ONE
// group and their RT legs get merged. The browser (rt-feed.js `if (gid)`)
// already treats '' as no group, which is why this stayed invisible on
// screen. Reads stay truthy-checks, so null (absent in the facade response)
// and a legacy '' display the same. A DB guard (057, blank→NULL) is drafted
// separately; this keeps new '' from being written meanwhile.
async function _wiGroupPatch(orderIds, gid, rowId){
  gid=gid||null; // a dissolve must never send '' (see above)
  _wiSync('wi-sync-'+rowId,'pend', gid?'Αποθήκευση ομάδας…':'Διάλυση ομάδας…',orderIds[0]);
  let failed=false;
  for(const oid of orderIds){
    try{
      const res=await atSafePatch(TABLES.ORDERS,oid,{'Group ID':gid});
      if(res?.error) throw new Error(res.error.message||res.error.type);
    }catch(err){ failed=true; console.warn('Group ID save:',err.message); }
  }
  _wiSync('wi-sync-'+rowId, failed?'err':'ok',
    failed?'Η ομάδα ΔΕΝ αποθηκεύτηκε στη βάση (λείπει το πεδίο Group ID στον Worker/DB;) — θα χαθεί στην ανανέωση':'Η ομάδα αποθηκεύτηκε',orderIds[0]);
  if(failed) toast('Η ομάδα δεν αποθηκεύτηκε στη βάση — θα ισχύει μόνο μέχρι την ανανέωση','warn');
  return !failed;
}
// Item 6 (owner 7/9, fix pass): clear one dissolved member's OWN assignment
// and pull it out of the group's round trip. Before this, dissolve only ever
// cleared Group ID — every other member kept the group's Truck/Trailer/
// Driver/Partner in Postgres and stayed a leg of the group's round trip, so
// the screen painted «ΠΡΟΣ ΑΝΑΘΕΣΗ» (client-side row state only) while the
// truck was still sitting on the order in the database — a refresh («με την
// ανανέωση η σελίδα χαλάει», 00 §2) brought it straight back. Same shape as
// _wiRotUnlink: the round trip itself is never deleted (financial history).
async function _wiDissolveClearMember(oid){
  if(await _wiExecutingLive(oid)) return 'kept'; // execution beats planning — see _wiExecutingLive
  // Leg off the group's round trip FIRST (see _wiRtLeave): clearing the
  // vehicle while the leg is still on would wipe the truck off the member
  // the group keeps. A failed removal stops here — the caller reports it.
  const leave=await _wiRtLeave(oid);
  if(!leave.ok) throw new Error(leave.msg+' — η ανάθεση ΔΕΝ αδειάστηκε');
  const res=await atSafePatch(TABLES.ORDERS,oid,{'Truck':[],'Trailer':[],'Driver':[],'Partner':[],'Is Partner Trip':false,'Status':'Pending'});
  if(res?.error) throw new Error(res.error.message||res.error.type);
  if(getLinkedId(res.fields?.['Truck'])||getLinkedId(res.fields?.['Partner']))
    throw new Error('Η ανάθεση δεν αδειάστηκε στην ανάγνωση');
}
async function _wiSplit(rowId){
  const row=WINTL.rows.find(r=>r.id===rowId);if(!row||row.orderIds.length<=1) return;
  const allIds=[...row.orderIds];
  // the member that keeps the truck is the one that holds the load's fee (_wiRateMemberId, 16/11), so the fee stays
  // with the truck still running; with no fee on the load, the row's lead as before
  const rm=_wiRateMemberId(row), rmRec=(row.type==='import'?WINTL.data.imports:WINTL.data.exports).find(r=>r.id===rm);
  const keep=rmRec&&rmRec.fields['Partner Rate']?rm:row.orderIds[0];
  const [first,...rest]=[keep,...row.orderIds.filter(id=>id!==keep)];row.orderIds=[first];row.orderId=first;
  rest.forEach(expId=>{
    const exp=WINTL.data.exports.find(r=>r.id===expId);
    WINTL.rows.push({
      id:++WINTL._seq, orderId:expId, orderIds:[expId], importId:null,
      truckId:'',trailerId:'',driverId:'',partnerId:'',
      truckLabel:'',trailerLabel:'',driverLabel:'',partnerLabel:'',
      partnerPlates:'',saved:false,
    });
  });
  _wiPaint();toast('Η ομάδα διαλύθηκε');
  const gidOk=await _wiGroupPatch(allIds, null, row.id); // clear Group ID on all members — null, not '' (see _wiGroupPatch)
  // Owner audit fix: _wiGroupPatch already reports+toasts a partial failure,
  // but the old code went on to clear members' assignments regardless — if
  // the Group ID clear didn't actually land in the DB, a refresh re-collapses
  // the group (its rows still share a Group ID) while the members' own
  // Truck/Trailer/Driver were already stripped, i.e. the group's vehicle
  // vanishes from under it. Stop here instead of touching any member.
  if(!gidOk){
    reportError('Η ομάδα ΔΕΝ διαλύθηκε στη βάση (Group ID δεν καθαρίστηκε) — καμία ανάθεση δεν αδειάστηκε',null);
    await renderWeeklyIntl();
    return;
  }
  await _wiClearSeqOf(allIds);   // no group = no place in a load (16/11)
  // Keep the FIRST member as it is (design doc: the first member keeps the
  // group's own assignment/round trip) — only the members split OUT get their
  // own assignment/RT cleared in the database.
  const errors=[], kept=[];
  for(const oid of rest){
    try{ if((await _wiDissolveClearMember(oid))==='kept') kept.push(oid); }
    catch(e){ errors.push(oid+': '+e.message); }
  }
  if(errors.length) reportError('Η ομάδα διαλύθηκε αλλά κάποιο μέλος ΔΕΝ αδειάστηκε από ανάθεση/ρότα — έλεγξε χειροκίνητα: '+_wiErrList(errors),errors);
  if(kept.length) toast(kept.length+(kept.length===1?' μέλος είναι ήδη σε μεταφορά/παραδόθηκε — κρατά':' μέλη είναι ήδη σε μεταφορά/παραδόθηκαν — κρατούν')+' όχημα, κατάσταση και γύρο','warn');
}

/* ── GROUP TILES — μενού τμήματος, ακύρωση μέλους ─────────────────────────
   (owner 8/9/2026, FEATURES.GROUP_TILES). The tiles are no longer dragged to reorder (owner 15/11):
   that drag wrote only the Group ID list, never the place of each point (113 «Load Seq») — the order
   of a groupage is set in the form. A tile stays a drop target for an IMPORT. */
// An import dropped on a group tile joins that load (8/10): one inside a truck's import cell (wi-ci-),
// or one of an import row's own group. An EXPORT group's tile sits in the export column — a drop there
// wrote a MATCH on that export and copied its truck (review P3-2), while the export card next to it is
// no drop target at all. Ignored there: no write. `orderId` stays in the signature (WI_INTERNAL.segDrop).
async function _wiSegDrop(e,rowId,orderId){
  e.preventDefault();
  document.querySelectorAll('.wk3-leg.imp.dh').forEach(el=>el.classList.remove('dh'));
  const cell=e.currentTarget&&e.currentTarget.closest?e.currentTarget.closest('[id^="wi-ci-"]'):null;
  if(cell) return _wiDropImport(e,parseInt(cell.id.slice(6),10));
  const own=WINTL.rows.find(r=>r.id===rowId);
  if(own&&own.type==='import') return _wiDropImport(e,rowId);
  window._wiDragging=null;
}
// Item 3 (owner 8/9): a segment's own menu — the order-level actions from
// _wiCtx/_wiImpCtx (assignment stays the GROUP's — one truck moves the whole
// pill), minus the two group-shaping items that make no sense from inside an
// existing group (Διάλυση/Καθαρισμός — those
// stay on the row's own menu, reached by right-clicking OUTSIDE a segment,
// _wiCtx/_wiImpCtx unchanged), plus «Ακύρωση groupage» for THIS order alone.
// Item half of _wiSegCtx (§a.5): the same HTML for the v4 member submenus.
// '' when the group row is gone (the opener returned without a menu).
function _wiSegCtxItems(rowId,orderId,isImp){
  const row=WINTL.rows.find(r=>r.id===rowId); if(!row) return '';
  let html='';
  html+=_wiCtxBtn('Ανάθεση…',isImp?`_wiPanelAssign(${rowId},true,'${row.orderId}')`:`_wiPanelAssign(${rowId},false)`);
  html+=_wiCtxBtn('Εκτύπωση…',`_wiMenuPrint(${rowId},${isImp?'true':'false'})`);
  if(row.splitLegOf) html+=_wiCtxBtn('Αρχική παραγγελία…',`_wk3Edit('${row.splitLegOf}')`);
  html+=_wiCtxBtn('⤷ Σκέλος προώθησης (ρότα)…',`_wiPanelRota(${rowId})`);
  html+=_wiRelayItems([orderId],{explicit:true});
  html+='<div class="wi-ctx-sep"></div>';
  // A piece leaves its truck as «Επιστροφή στο απόθεμα» (stock plan §6.6) —
  // the same _wiCancelGroupMember write, never a delete; the piece keeps all
  // its data and waits on the shelf for another truck.
  const seg=_wiRecOf(orderId);
  if(_wiStockOn()&&OrdersStock.canWrite()&&seg&&_wiIsPiece(seg.fields)){
    html+=WI_EXECUTING.includes(seg.fields['Status'])
      ? _wiCtxBtnDisabled('Επιστροφή στο απόθεμα','σε κίνηση — δεν επιστρέφει')
      : _wiCtxBtn('Επιστροφή στο απόθεμα',`_wiStockReturn(${rowId},'${orderId}',${isImp?'true':'false'})`,true);
  }
  else html+=_wiCtxBtn('Ακύρωση groupage',`_wiCancelGroupMember(${rowId},'${orderId}',${isImp?'true':'false'})`,true);
  return html;
}
async function _wiSegCtx(e,rowId,orderId,isImportSide){
  e.preventDefault(); e.stopPropagation();
  if(_wiBlockReadOnly()) return;
  const row=WINTL.rows.find(r=>r.id===rowId); if(!row) return;
  if(_wiStockOn()&&document.fullscreenElement) e=await _wiLeaveFs(e);   // no await otherwise: currentTarget must survive
  const html=_wiSegCtxItems(rowId,orderId,isImportSide);
  const ctx=document.getElementById('wi-ctx');
  ctx.innerHTML=html;
  ctx._returnFocus=e.currentTarget;
  Object.assign(ctx.style,{display:'block',
    left:`${Math.min(e.clientX,window.innerWidth-220)}px`,
    top:`${Math.min(e.clientY,window.innerHeight-260)}px`});
  requestAnimationFrame(()=>{ const f=ctx.querySelector('.wi-ctx-i:not([disabled])'); if(f) f.focus(); });
  setTimeout(()=>document.addEventListener('click',_wiCtxClose,{once:true}),10);
}
// Item 2 (owner 9/9), "no residue": after a member leaves, the SURVIVORS'
// Group ID suffix must list only who is actually still there — same shape
// the form writes (base prefix + '|' +
// ordered ids, PATCH each member, read back), but silent (no reorder toast,
// no repaint) since it always runs INSIDE a bigger operation that reports
// its own outcome. Returns whether every PATCH verified.
async function _wiRewriteGroupSuffix(recs,isImp){
  if(recs.length<2) return true;
  const base=String(recs.find(e=>e.fields['Group ID'])?.fields['Group ID']||'').split('|')[0]
    ||((isImp?'GI-':'GRP-')+String(recs[0].id).slice(-8));
  // K10 (round 1): a stock PIECE is never written into the suffix — it is
  // the last member by having no position (pos 99 in _wiGiSortRecs,
  // _wiGrpOrder and rt-feed's _rtLegSeq), the rule of the join (§6.5). The
  // residue of a member leaving pinned it in the middle. Every member still
  // carries the SAME string (the round-trip triggers compare it whole; the board joins by base since 16/11). Only pieces
  // left = the lead keeps the suffix, so it is never empty.
  const pinned=recs.filter(r=>!_wiIsPiece(r.fields));
  const gid=base+'|'+(pinned.length?pinned:recs.slice(0,1)).map(r=>r.id).join(',');
  let ok=true;
  for(const e of recs){
    try{
      const res=await atSafePatch(TABLES.ORDERS,e.id,{'Group ID':gid});
      if(res?.error) throw new Error(res.error.message||res.error.type);
      if(String(res.fields?.['Group ID']||'')!==gid) throw new Error('Δεν επιβεβαιώθηκε στην ανάγνωση');
      e.fields['Group ID']=gid;
    }catch(err){ ok=false; console.warn('[wi group residue] suffix rewrite:',err.message); }
  }
  return ok;
}
// Item 2 (owner 9/9): `row.orderIds` here is already the POST-removal list
// (caller filters it first). A single survivor is not a group (spec) — its
// Group ID clears outright rather than keeping a one-name suffix; its
// Matched Import ID is left untouched (a matched GI lone survivor stays
// matched — only its OWN row identity, not the match, is a groupage concern).
async function _wiSyncGroupResidue(row){
  const isImp=row.type==='import';
  const cache=isImp?WINTL.data.imports:WINTL.data.exports;
  if(row.orderIds.length===1){
    const oid=row.orderIds[0];
    try{
      // null, never '': two lone survivors cleared to '' would be ONE group
      // to the round-trip triggers (see _wiGroupPatch).
      const res=await atSafePatch(TABLES.ORDERS,oid,{'Group ID':null});
      if(res?.error) throw new Error(res.error.message||res.error.type);
      if(String(res.fields?.['Group ID']||'')) throw new Error('Δεν καθαρίστηκε στην ανάγνωση');
      const rec=cache.find(r=>r.id===oid); if(rec) rec.fields['Group ID']=null;
      await _wiClearSeqOf([oid]);   // no group = no place in a load (16/11); a place that stayed is said there
      return true;
    }catch(err){ console.warn('[wi group residue] lone survivor clear:',err.message); return false; }
  }
  if(row.orderIds.length<2) return true;
  const fallbackField=isImp?'Loading DateTime':'Delivery DateTime';
  const recs=_wiGrpOrder(row.orderIds.map(id=>cache.find(r=>r.id===id)).filter(Boolean),fallbackField);
  return await _wiRewriteGroupSuffix(recs,isImp);
}
// Item 1 (owner 9/9): remove ONE order from its group AND its assignment —
// before this fix only Group ID was cleared and the order kept the group's
// Truck/Trailer/Driver/Partner in Postgres while the screen painted it «προς
// ανάθεση» (client-only state), the same live-orphan shape
// _wiDissolveClearMember/_wiRemoveImport already fixed for the other two ways
// an order stops sharing a truck. The RT leg leaves FIRST, same order as
// _wiRotUnlink: a failed DELETE (403/409) must never leave the fields cleared
// while the order still counts as a leg of that round trip.
// `ask` (optional): the confirm's and the success toast's words for a caller
// that names the same write differently — «Επιστροφή στο απόθεμα» for a stock
// piece (critic-1 C1-12: it confirmed with the words of another action). The
// write itself is identical for every caller.
async function _wiCancelGroupMember(rowId,orderId,isImportSide,ask){
  const row=WINTL.rows.find(r=>r.id===rowId); if(!row||!row.orderIds||row.orderIds.length<2) return;
  // «Η ανάθεση δεν κλειδώνει ποτέ» (owner 4/10/2026): a member already In
  // Transit/Delivered used to leave the group «on paper only» (kept truck and
  // RT leg). Now it leaves like any other member — RT leg out first, then the
  // vehicle — after ONE confirm that says so; only its Status is kept (never
  // written back to Pending). The leg still leaves first, executing or not:
  // the other members stay on the group's RT, and clearing this vehicle while
  // its leg is there would wipe theirs too (rt_sync_from_order, RT-1193).
  const live=(await _wiLiveOrders([orderId]))[0];
  const executing=WI_EXECUTING.includes(live.st);
  const ok=await confirmAction(executing
    // closedOk=false: the other members stay on the trip, so on a closed one
    // the leg DELETE is refused (409) and nothing is written — the text says so.
    ? _wiExecConfirmText([live],'Αφαίρεση από το groupage παραγγελίας που έχει ήδη εκτελεστεί. Η παραγγελία φεύγει ΧΩΡΙΣ ανάθεση και βγαίνει από το δρομολόγιο της ομάδας.',false)
    : ((ask&&ask.text)||'Αφαίρεση αυτής της παραγγελίας από το groupage; Η παραγγελία φεύγει ΧΩΡΙΣ ανάθεση.'),
    {title:(ask&&ask.title)||'Ακύρωση groupage', confirmLabel:(ask&&ask.label)||'Αφαίρεση'});
  if(!ok) return;
  const toPending=live.st==='Assigned';
  try{
    {
      // Leg first, vehicle second (_wiRtLeave), executing or not (owner 4/10:
      // an executing member no longer stays «on paper only») — and a failed
      // lookup stops too: it used to read as «no round trip» and clear the
      // vehicle anyway.
      const leave=await _wiRtLeave(orderId);
      if(!leave.ok){ toast('Η αφαίρεση σταμάτησε — '+leave.msg,'warn'); return; }
    }
    // 'Group ID': null, never '' — orders that left a group as '' would be
    // ONE group to the round-trip triggers (see _wiGroupPatch).
    // Status: only 'Assigned' goes back to Pending, the _wiClear rule (review
    // 4/10): In Transit/Delivered keep theirs (owner 4/10), and an unknown
    // status (read failed, st===null) or a Cancelled one is never overwritten.
    const leavePatch={
      'Group ID':null,'Truck':[],'Trailer':[],'Driver':[],'Partner':[],
      'Is Partner Trip':false,'Partner Truck Plates':'',
      ...(toPending?{'Status':'Pending'}:{}),
    };
    const res=await atSafePatch(TABLES.ORDERS,orderId,leavePatch);
    if(res?.error) throw new Error(res.error.message||res.error.type);
    if(String(res.fields?.['Group ID']||'')||getLinkedId(res.fields?.['Truck'])||getLinkedId(res.fields?.['Partner']))
      throw new Error('Η αφαίρεση δεν επιβεβαιώθηκε στην ανάγνωση');
  }catch(e){ reportError('Η αφαίρεση από το groupage απέτυχε',e); return; }
  await _wiClearSeqOf([orderId]);   // no group = no place in a load (16/11)
  const cache=isImportSide?WINTL.data.imports:WINTL.data.exports;
  const rec=cache.find(r=>r.id===orderId);
  if(rec) Object.assign(rec.fields,{'Group ID':null,'Truck':[],'Trailer':[],'Driver':[],'Partner':[],'Is Partner Trip':false,'Partner Truck Plates':'',...(toPending?{'Status':'Pending'}:{})});
  row.orderIds=row.orderIds.filter(id=>id!==orderId);
  // Item 2 (owner 9/9): the departing order may have BEEN row.orderId — the
  // "lead" every matched export's pointer (row.importId/Matched Import ID)
  // and every renderer that resolves an import row by orderId trusts. Leaving
  // it stale would collide with the fresh standalone row pushed for the same
  // id below (two rows, one orderId) and, for a matched GI group, would make
  // the export's pointer name an id no live row claims. Promote the new
  // first-by-order survivor before anything downstream reads row.orderId.
  const wasLead=row.orderId===orderId;
  // The export may point at ANY member, not only the lead: a reorder
  // in the form rewrites the suffix and leaves Matched Import ID where
  // it was, and the pill is found by any member (impGroupRow). Whoever the
  // pointer names, if that member leaves, the pointer follows the group's
  // lead — else the export stays matched to the order that just left the
  // truck while the members that keep the truck show as unmatched.
  const expRow=isImportSide?WINTL.rows.find(r=>r.type==='export'&&r.importId===orderId):null;
  if(wasLead){
    const fallbackField=isImportSide?'Loading DateTime':'Delivery DateTime';
    const remaining=_wiGrpOrder(row.orderIds.map(id=>cache.find(r=>r.id===id)).filter(Boolean),fallbackField);
    row.orderId=remaining[0]?.id||row.orderIds[0];
  }
  if(expRow){
    // The matched export's own DB pointer must follow the new lead — every
    // member of the export's group carries the same 'Matched Import ID'
    // (see _wiSaveImportMatch), so every one of them is rewritten.
    const newLead=row.orderId;
    try{
      for(const eOid of expRow.orderIds){
        const r2=await atSafePatch(TABLES.ORDERS,eOid,{'Matched Import ID':newLead});
        if(r2?.error) throw new Error(r2.error.message||r2.error.type);
        // the board's own copy too: _wiStockLooseFree reads it before the next fetch
        const ex=WINTL.data.exports.find(r=>r.id===eOid); if(ex) ex.fields['Matched Import ID']=newLead;
      }
      expRow.importId=newLead;
    }catch(e){ reportError('Ο νέος επικεφαλής της ομάδας εισαγωγών δεν ενημερώθηκε στην ταιριασμένη εξαγωγή — έλεγξε χειροκίνητα',e); }
  }
  const residueOk=await _wiSyncGroupResidue(row);
  if(!residueOk) reportError('Η παραγγελία αφαιρέθηκε αλλά η σειρά της ομάδας ΔΕΝ ενημερώθηκε πλήρως στη βάση — έλεγξε χειροκίνητα',null);
  WINTL.rows.push({
    id:++WINTL._seq, type:row.type, orderId, orderIds:[orderId], importId:null,
    truckId:'', trailerId:'', driverId:'', partnerId:'',
    truckLabel:'', trailerLabel:'', driverLabel:'', partnerLabel:'',
    partnerPlates:'', partnerRate:'', partnerRateImp:'',
    saved:false,
  });
  toast((ask&&ask.done)||'Αφαιρέθηκε από το groupage — χωρίς ανάθεση ✓');
  _wiPaint();
}

// Π1: one paper packet for the whole group (print.html ?orderIds=…).
function _wiPrintGroup(rowId){
  const row=WINTL.rows.find(r=>r.id===rowId); if(!row||row.orderIds.length<2) return;
  const base='https://dimitrispetras21-del.github.io/PETRASGROUP-TMS/print.html';
  const sheet=row.partnerId?'partner':'driver';
  // Item 6 (owner 8/9, spec groupage-tiles): row.orderIds is insertion order
  // (whatever order the group was built in), NOT the
  // dispatcher's chosen stop order — the paper was printing the wrong route.
  // _wiGrpOrder is the SAME function the board already
  // trusts for that order (Group ID suffix, falls back to delivery date).
  const ordered=_wiGrpOrder(row.orderIds.map(id=>WINTL.data.exports.find(r=>r.id===id)).filter(Boolean)).map(e=>e.id);
  window.open(`${base}?orderIds=${(ordered.length?ordered:row.orderIds).join(',')}&leg=export&sheet=${sheet}`,'_blank');
}
// A1 (owner 6/9): same packet for a grouped IMPORT row — print.html's `leg`
// param applies to every id in `orderIds` alike, so this only differs from
// _wiPrintGroup above in leg=import. Item 1 (owner 8/9): ordered via
// _wiGrpOrder (GI- suffix, else Loading DateTime) same as the render path —
// row.orderIds is insertion order, not necessarily the dispatcher's stop
// order once a GI- group has been drag-reordered (see _wiPrintGroup above).
function _wiPrintImpGroup(rowId){
  const row=WINTL.rows.find(r=>r.id===rowId); if(!row||row.orderIds.length<2) return;
  const base='https://dimitrispetras21-del.github.io/PETRASGROUP-TMS/print.html';
  window.open(`${base}?${_wiImpGroupPrintQuery(row)}`,'_blank');
}
// The packet's query — ONE producer for the print button and its share menu
// (data-shq → /print/pdf, which takes orderIds too), so paper, PDF and text
// list the same members in the same order.
function _wiImpGroupPrintQuery(row){
  const ordered=_wiGrpOrder(row.orderIds.map(id=>WINTL.data.imports.find(r=>r.id===id)).filter(Boolean),'Loading DateTime').map(e=>e.id);
  return `orderIds=${(ordered.length?ordered:row.orderIds).join(',')}&leg=import&sheet=${row.partnerId?'partner':'driver'}`;
}

/* ── NAVIGATION ────────────────────────────────────────────────────── */
function _wiPrint(rowId, leg){
  const row=WINTL.rows.find(r=>r.id===rowId);if(!row) return;
  const orderId = leg==='export' ? row.orderIds[0] : (row.importId||row.orderIds[0]);
  // Β.3-6: ρητή επιλογή εντύπου όταν υπάρχει συνεργάτης (helper στο utils)
  printOrderSheet(orderId, leg, !!(row.partnerId||row.partnerLabel));
}

function _wiToggleGroup(rowId){
  WINTL.ui.openGroup = WINTL.ui.openGroup===rowId ? null : rowId;
  _wiRepaintRow(rowId);
}

function _wiOpenImpPopover(e, impId, rowId){
  // Import row uses same popover — row IS the import row, orderId = import order
  const row=WINTL.rows.find(r=>r.id===rowId);
  if(!row){console.error('Import row not found:',rowId);return;}
  _wiOpenPopover(e, rowId);
}


function _wiPrintWeek(){
  const rows=WINTL.rows.filter(r=>r.type==='export');
  const data=WINTL.data;
  // Χαρτί: το φύλλο ανοίγει σε ΔΙΚΟ του παράθυρο χωρίς style.css (core/utils
  // _printWeekShell), άρα κανένα var(--token) δεν θα έλυνε εκεί. Αντί για hex
  // (DESIGN Κ1): καθόλου χρώμα — περιγράμματα currentColor, έντονη κεφαλίδα.
  // Καμία κοπή επωνυμίας (Κ6): το χαρτί αναδιπλώνει. Άγνωστες παλέτες = «—» (Κ3).
  const td='padding:4px 6px;border:1px solid';
  const pals=f=>('Total Pallets' in f&&f['Total Pallets']!==''&&f['Total Pallets']!=null)?f['Total Pallets']:'—';
  let html=`<h2 style="font-family:'Syne',sans-serif;margin-bottom:12px">Εβδομαδιαίο Διεθνών — W${WINTL.week}</h2>
    <p style="font-size:12px;margin-bottom:16px">${rows.length} εξαγωγές · ${_wiBoardImpRows().length} εισαγωγές · Εκτύπωση ${new Date().toLocaleString('el-GR')} — αντικαθιστά κάθε προηγούμενη έκδοση</p>
    <table style="width:100%;border-collapse:collapse;font-size:11px">
      <thead><tr style="font-weight:700">
        <th style="${td};text-align:left">#</th>
        <th style="${td};text-align:left">Διαδρομή</th>
        <th style="${td};text-align:left">Ημερομηνίες</th>
        <th style="${td};text-align:center">Παλ.</th>
        <th style="${td};text-align:left">Ανάθεση</th>
        <th style="${td};text-align:left">Εισαγωγή</th>
      </tr></thead><tbody>`;
  rows.forEach((row,i)=>{
    const exps=row.orderIds.map(id=>data.exports.find(r=>r.id===id)).filter(Boolean);
    const primary=exps[0];if(!primary)return;
    const f=primary.fields;
    // Every member of the truck's import group, in the board's order (impact
    // map 4/10 PR-10): only the member the export names was printed, so a
    // piece joined to the group was missing from the week's paper. «ΑΠ» marks
    // a piece; «→ ΑΠΟΘΗΚΗ» a lot (it goes to the warehouse, not the client).
    const grpRow=row.importId?_wiImpGroupRowOf(row.importId):null;
    const impRecs=(grpRow&&(grpRow.orderIds||[]).length>1)
      ?_wiGrpOrder(grpRow.orderIds.map(id=>data.imports.find(r=>r.id===id)).filter(Boolean),'Loading DateTime')
      :(row.importId?[data.imports.find(r=>r.id===row.importId)].filter(Boolean):[]);
    const impCell=impRecs.length?impRecs.map(m=>{ const mf=m.fields;
      return (_wiIsPiece(mf)?'ΑΠ ':'')+escapeHtml(_wiRaw(_wiPlaceStr(mf,'load')))+' → '+escapeHtml(_wiRaw(_wiPlaceStr(mf,'del')))+(_wiIsLot(mf)?' · → ΑΠΟΘΗΚΗ':''); }).join('<br>'):'—';
    // Λεξιλόγιο ΜΕΡΟΣ Ε: «ΣΥΝ.» + επωνυμία · «ΙΔ.» + πινακίδα + οδηγός · «ΠΡΟΣ ΑΝΑΘΕΣΗ»
    const partner=row.partnerLabel||(row.partnerId?'—':'');
    const plates=[row.truckLabel,row.trailerLabel].filter(Boolean).join(' / ');
    const assign=partner?`ΣΥΝ. ${partner}${row.partnerPlates?' · '+row.partnerPlates:''}`
      :(plates?`ΙΔ. ${plates}${row.driverLabel?' · '+row.driverLabel:''}`:'ΠΡΟΣ ΑΝΑΘΕΣΗ');
    html+=`<tr>
      <td style="${td}">${i+1}</td>
      <td style="${td}">${escapeHtml(_wiRaw(_wiPlaceStr(f,'load')))} → ${escapeHtml(_wiRaw(_wiPlaceStr(f,'del')))}${_wiIsLot(f)?' · → ΑΠΟΘΗΚΗ':''}</td>
      <td style="${td};font-variant-numeric:tabular-nums">${toLocalDate(f['Loading DateTime'])} → ${toLocalDate(f['Delivery DateTime'])}</td>
      <td style="${td};text-align:center;font-variant-numeric:tabular-nums">${pals(f)}</td>
      <td style="${td}">${escapeHtml(assign)}</td>
      <td style="${td}">${impCell}</td>
    </tr>`;
  });
  html+='</tbody></table>';
  // WI-11: shared shell (core/utils) — one print chrome for both weekly pages.
  _printWeekShell(`Εβδομάδα ${WINTL.week} — Petras TMS`, html);
}

/* ── ΑΠΟΘΕΜΑ ΣΕ ΑΠΟΘΗΚΗ — Φ1 (owner 3–4/10/2026, .claude/plans/stock-lots-v5 §6) ──
   A LOT is one international order delivered into a partner warehouse; its
   PIECES are ordinary import orders that leave the warehouse on our trucks as
   GI groupage members (the existing Group ID mechanism, no second one). This
   screen only MIRRORS the rules: over-draw, money, invoicing, relink and
   delete are refused by the database (migration 057 guards) and reach here as
   the Worker's Greek 422 toast. Everything goes through OrdersStock
   (core/orders-common.js) — the one client of the STOCK LOTS facade.
   Gates: every ENTRY (shelf, menu items, panels) needs _wiStockOn(), so with
   FEATURES.STOCK_LOTS off the board is today's. The data-based exclusions
   (_wiStockSkip/_wiLotHeld: no matching, no grouping, out of the counters)
   need only OrdersStock to be loaded — a piece that exists must stay out of
   them even while the switch is rolled back.
   No money anywhere on this screen (dispatchers never see P&L, owner 23/8). */
function _wiStockOn(){ return typeof OrdersStock!=='undefined' && OrdersStock.on(); }
function _wiIsPiece(f){ return typeof OrdersStock!=='undefined' && !!f && OrdersStock.isPiece(f); }
function _wiIsLot(f){ return typeof OrdersStock!=='undefined' && !!f && OrdersStock.isLot(f); }
function _wiRecOf(id){ return WINTL.data.exports.find(r=>r.id===id)||WINTL.data.imports.find(r=>r.id===id)||null; }
// A lot goes to the warehouse ALONE, whoever carries it: never matched,
// grouped, merged or given a rota leg, and only the lot menu (_wiLotCtx).
// Round 1 (critic-3 Σ-05): this used to stop at «no truck of ours», so a lot
// on our own truck (allowed: an ordinary lot, owner 4/10) got the full menu — and the
// DB refuses its group/match (057 lot_grouped), after _wiGroupPatch had
// already written the OTHER export into a one-member group.
function _wiLotHeld(row){
  if(!row||(row.orderIds||[]).length>1) return false;
  const rec=_wiRecOf(row.orderIds?.[0]||row.orderId);
  return !!rec&&_wiIsLot(rec.fields);
}
// Import rows that never wait for a match: every lot, and a piece that sits in
// the warehouse (no truck, no partner, no export pointing at it). D1 (round 1):
// a Group ID is planning, not a vehicle — a truckless piece with a stale group
// is loose like any other (critic-3 Σ-03/Σ-04, critic-5 S5-11).
function _wiStockSkip(row){
  if(!row||row.type!=='import'||(row.orderIds||[]).length>1) return false;
  const rec=WINTL.data.imports.find(r=>r.id===row.orderId), f=rec&&rec.fields;
  if(!f) return false;
  if(_wiIsLot(f)) return true;
  return _wiIsPiece(f)&&!row.truckId&&!row.partnerId&&!row.matchedTo;
}
// D1 (round 1, ONE definition): a piece is «on a truck» when it has a Truck or
// a Partner — nothing else. OrdersStock.isLoose drops its Group ID test in the
// same round (core builder); the fields go in WITHOUT the Group ID so this
// line gives the D1 answer before and after that change lands. Once
// orders-common.js has it, the override is a no-op — never a second rule.
function _wiLoose(f){
  return typeof OrdersStock!=='undefined'&&!!f&&OrdersStock.isLoose(Object.assign({},f,{'Group ID':null}));
}
// The import row that carries `oid` — found by ANY member, never only by the
// row's lead: an export's Matched Import ID names one member, and the lead a
// group sorts first may be another (impact map 4/10 PR-01/PR-02).
function _wiImpGroupRowOf(oid){
  return oid?WINTL.rows.find(r=>r.type==='import'&&(r.orderId===oid||(r.orderIds||[]).includes(oid)))||null:null;
}
// Φ1 «a piece rides only our own trucks» (plan §3) on EVERY path that can put
// one on a partner, not only «+ Κομμάτι» (impact map 4/10 B-05: the popover,
// its GI propagation, drag/drop and the auto-match, removed 10/10, all could,
// and the DB accepts it — the piece then carried a partner cost, or a Partner
// with no assignment row). One predicate, one message.
const WI_PIECE_OWN_ONLY='Κομμάτι αποθέματος μόνο σε δικό μας φορτηγό';
// The pieces in the import load of `ids`: each id plus every member of its GI
// group row on this board.
function _wiPieceIn(ids){
  const all=new Set();
  (ids||[]).filter(Boolean).forEach(id=>{ all.add(id); const g=_wiImpGroupRowOf(id); if(g) (g.orderIds||[g.orderId]).forEach(x=>all.add(x)); });
  return [...all].filter(id=>{ const r=_wiRecOf(id); return !!r&&_wiIsPiece(r.fields); });
}
// Loose pieces live on the shelf (plan §3, impact map 4/10 B-19). A piece
// waiting in the warehouse (OrdersStock.isLoose) is not a board row while the
// shelf is on screen: its row sat on the day of the truck it last left, lit up
// under «ΚΕΝΑ ΓΥΡΙΣΜΑΤΑ», counted in «ΕΙΣΑΓΩΓΗ · N» and could be dragged or
// assigned (a partner too) past every check of «+ Κομμάτι». The shelf's «N
// κομμάτια χωρίς φορτηγό» is its one home. No shelf (switch off, warehouse
// role) = no home, so the row stays — else the piece would vanish unannounced.
// A piece an export still points at keeps its place in that export's row.
// The row test is WI4.shelvedRow (core/wi4-logic.js): «Εβδομάδα» leaves the same
// rows out of its numbers (owner 2/11). Asked only while the shelf is shown.
function _wiShelved(row){
  if(!WINTL.data.stock) return false;
  return WI4.shelvedRow(row,r=>(WINTL.data.imports.find(x=>x.id===r.orderId)||{}).fields,_wiLoose);
}
// The top-bar Undo reverts ONE cached PATCH (core/api.js atPatch → _undoSet).
// After a stock action — several writes that only make sense together (lock +
// join, leg off + vehicle off + group off) — it rebuilt half a group on a truck
// outside its round trip and toasted «Reverted» (impact map 4/10 B-13). So
// every stock action ends with clearUndo(). Not atSuppressUndo: that flag is
// ONE boolean (a nested wrapper lowers it early), stays raised across the
// user's confirm dialogs, cannot reach the piece form's own create
// (orders_intl.js), and would leave the PREVIOUS, unrelated undo armed.
function _wiNoUndo(){ if(typeof clearUndo==='function') clearUndo(); }

// «ΑΠ» (piece) / «→ ΑΠΟΘΗΚΗ» (lot) badges. The piece's tooltip names its lot
// from the shelf data when loaded, else from the order's own number.
function _wiApTip(f){
  const lotRec=OrdersStock.lotRecOfPiece(f);
  const st=WINTL.data.stock;
  const lot=(st&&st.lots||[]).find(l=>l.id===lotRec);
  const p=+(f['Total Pallets']||0);
  if(lot){ const lf=lot.fields||{}; return `Κομμάτι ${p}/${+(lf['Stock Pallets']||0)}p · παρτίδα ${OrdersStock.lotLabel(lot)} · ${lf['Warehouse Name']||'—'}`; }
  return `Κομμάτι ${p}p · παρτίδα ${OrdersStock.lotNumLabel(f)}`;
}
function _wiApBadge(f,oid){
  if(!_wiIsPiece(f)) return '';
  return `<span class="wi-badge wi-b-ap"${oid?` data-oid="${escapeHtml(String(oid))}"`:''} title="${escapeHtml(_wiApTip(f))}">ΑΠ</span>`;
}
// The warehouse's name lives in the title, not the badge: the card right
// beside it already shows that name as its destination, and on the narrow
// import cell the long upper-case repeat was cut mid-word (DESIGN #6). No
// pallets either (critic-5 S5-02): the card's own pallet cell shows them, and
// the badge's upper case turned «33p» into «33P» next to it.
function _wiLotBadge(f){
  if(!_wiIsLot(f)) return '';
  const wh=_wi2Split(_wiFlatLocName(f['Unloading Location 1'])).title||'—';
  return `<span class="wi-badge wi-b-lot" title="Παρτίδα → αποθήκη ${escapeHtml(wh)}: παραδίδεται στην αποθήκη, όχι στον πελάτη — τα κομμάτια φεύγουν από εκεί με δικά μας φορτηγά">→ ΑΠΟΘΗΚΗ</span>`;
}
function _wiStockTipsRefresh(){
  document.querySelectorAll('#wi-rows .wi-b-ap[data-oid]').forEach(el=>{ const r=_wiRecOf(el.dataset.oid); if(r) el.title=_wiApTip(r.fields); });
}

/* Shelf data (§6.1). WINTL.data.stock: null = no shelf (switch off, or the
   warehouse role, which has no STOCK LOTS right and would see a permanent red
   strip) · {status:'loading'|'failed'|'ok', lots, loose}. A re-render keeps the
   last good shelf on screen while it re-reads (no 28px jump after every save);
   a failure is never painted as «no stock». */
function _wiStockPrime(){
  if(!_wiStockOn()||ROLE==='warehouse'){ WINTL.data.stock=null; return; }
  const st=WINTL.data.stock;
  if(!st||st.status!=='ok') WINTL.data.stock={status:'loading'};
}
function _wiStockLoad(){
  if(!_wiStockOn()||ROLE==='warehouse'){ WINTL.data.stock=null; _wiShelfPaint(); return; }
  const tok={}; WINTL._stockTok=tok;   // identity guard: only the newest read may paint
  if(!WINTL.data.stock||WINTL.data.stock.status==='failed'){ WINTL.data.stock={status:'loading'}; _wiShelfPaint(); }
  const fail=err=>{
    WINTL.data.stock={status:'failed',error:String((err&&err.message)||err||'').slice(0,160)};
    if(typeof logError==='function') logError(err instanceof Error?err:new Error(String(err||'stock read failed')),'weekly intl: stock shelf');
    _wiShelfPaint();
  };
  Promise.all([OrdersStock.loadOpen(),OrdersStock.loadLoosePieces()]).then(([a,b])=>{
    if(WINTL._stockTok!==tok) return;
    if(!a||!a.ok) return fail(a&&a.error||'STOCK LOTS');
    if(!b||!b.ok) return fail(b&&b.error||'ORDERS (κομμάτια χωρίς φορτηγό)');
    WINTL.data.stock={status:'ok',lots:a.lots||[],loose:b.pieces||[]};
    _wiShelfPaint();
  }).catch(e=>{ if(WINTL._stockTok===tok) fail(e); });
}
function _wiShelfHas(st){ return !!st&&(st.status!=='ok'||(st.lots||[]).length>0||(st.loose||[]).length>0); }
function _wiShelfHTML(){
  const st=WINTL.data.stock;
  if(!st) return '';
  return `<div id="wi-shelf" class="wi-shelf" role="region" aria-label="Απόθεμα σε αποθήκες">${_wiShelfInner(st)}</div>`;
}
// Most urgent first: pieces moving without intake, then «close?», then aging.
const _WI_SHELF_RANK={nointake:0,close:1,aging:2,ok:3};
// The Weekly's state of one lot = OrdersStock.chip(), except the red flag.
// D3 (round 1): «pieces move while the intake is not marked» has ONE
// definition — the DB's stock_v_lots.pieces_moving (pieces In Transit or
// Delivered with a loading day before today, the S-06 threshold), served as
// «Pieces Moving». A piece merely ASSIGNED before the intake is normal
// planning, not a problem (critic-1 C1-01: the old «pieces > loose» rule lit
// red the moment a piece got a truck, so the dispatcher learned to ignore
// red). Until the Worker serves the label it is ABSENT (facade trap 2) → no
// red, never a guess from the cache.
function _wiLotState(l,today){
  const c=OrdersStock.chip(l,today)||{key:'ok'};
  const g=(l&&l.fields)||{};
  const moving=g['Intake Delivered']!==true?(+(g['Pieces Moving']||0)||0):0;
  const key=moving>0?'nointake':(c.key==='nointake'?'ok':c.key);
  return Object.assign({},c,{key,moving});
}
// The lots in the order the strip and the list show them.
function _wiShelfLots(st){
  const today=localToday();
  return (st.lots||[]).map(l=>({l,c:_wiLotState(l,today)}))
    .sort((a,b)=>(_WI_SHELF_RANK[a.c.key]??3)-(_WI_SHELF_RANK[b.c.key]??3));
}
// One word per flag: only a PROBLEM gets one (critic-1 C1-03, critic-5 S5-01).
// «σε κίνηση χωρίς παραλαβή», not «κομμάτια κινούνται χωρίς παραλαβή»: with
// real warehouse/client names the longer flag pushed the red chip — the one
// that matters — past the strip's edge at 1440 (rig shelf_top_right); the
// panel and the title say the whole sentence, with the count.
const _WI_SHELF_FLAG={nointake:'σε κίνηση χωρίς παραλαβή',close:'κλείσιμο;',aging:'>21 ημ.'};
// A loose piece whose promised delivery day is behind us: it went back to
// stock (a truck broke down…) and keeps the dates we gave the client — the one
// late order no other screen lists (critic-1 C1-02).
function _wiLooseLate(p,today){
  const d=toLocalDate((p&&p.fields&&p.fields['Delivery DateTime'])||'');
  return !!d&&d<(today||localToday());
}
// opt.unit: the pallet letter of the chips. Today's board writes «p»; the v4
// board writes «π» like every other pallet figure on it (rules «παλέτες
// πάντα 33π»). Without opt the strip is byte-identical to today's.
// opt.flagWords (v4, Figma 1115:2749): «· 2 προς έλεγχο» instead of «· 2 ⚠».
// opt.lateSpan (v4, Figma 1115:2777): «· 1 εκπρόθεσμο» in its own span, so
// only the late part is red and the count of waiting pieces stays neutral.
// opt.flagText (v4, Figma 1115:2763): the chips' flag words by key, the same
// map as that board's queue («να κλείσει;»); a key it lacks says ours.
function _wiShelfInner(st,opt){
  if(st.status==='loading') return `<div class="wi-shelf-in"><span class="wi-shelf-lbl">ΑΠΟΘΕΜΑ…</span></div>`;
  if(st.status==='failed') return `<div class="wi-shelf-in"><button type="button" class="wi-shelf-fail" onclick="_wiStockLoad()" title="Οι παρτίδες δεν διαβάστηκαν${st.error?' ('+escapeHtml(st.error)+')':''} — αυτό ΔΕΝ σημαίνει ότι δεν υπάρχει απόθεμα. Κλικ: ξαναδοκίμασε">ΑΠΟΘΕΜΑ — δεν φορτώθηκε ↻</button></div>`;
  if(!_wiShelfHas(st)) return '';
  const lots=_wiShelfLots(st);
  const nFlag=lots.filter(x=>x.c.key!=='ok').length;
  // The count IS the list it opens (_wiStockLooseOpen): one source. The
  // lots' «Pieces Without Truck» counted a piece in a truckless group as «on a
  // truck», so the button said 0 while its list showed the piece.
  const loose=st.loose||[], nLoose=loose.length;
  const today=localToday(), nLate=loose.filter(p=>_wiLooseLate(p,today)).length;
  // The label opens EVERY open lot (_wiStockLotsOpen): the chips scroll
  // sideways, so a lot that does not fit is still one click away and the
  // «· K ⚠» says how many need a look (critic-1 C1-03). The loose-pieces
  // button only when there are some: «0 κομμάτια» was noise (S5-01).
  const lbl=`<button type="button" class="wi-shelf-lbl" onclick="_wiStockLotsOpen(this)" title="Όλες οι ανοιχτές παρτίδες — κλικ: η λίστα">ΑΠΟΘΕΜΑ · ${lots.length}${nFlag?` <span class="wi-shelf-k">· ${nFlag} ${opt&&opt.flagWords?'προς έλεγχο':'⚠'}</span>`:''}</button>`;
  const lateTxt=nLate?`· ${nLate} ${nLate===1?'εκπρόθεσμο':'εκπρόθεσμα'}`:'';
  const late=!nLate?'':opt&&opt.lateSpan?` <span class="wi-shelf-late">${lateTxt}</span>`:` ${lateTxt}`;
  const looseBtn=nLoose?`<button type="button" class="wi-shelf-loose${nLate?' late':''}" onclick="_wiStockLooseOpen(this)" title="Κομμάτια που περιμένουν φορτηγό${nLate?' — '+nLate+' με παράδοση που πέρασε':''} — κλικ: η λίστα">${nLoose} ${nLoose===1?'κομμάτι':'κομμάτια'} χωρίς φορτηγό${late}</button>`:'';
  return `<div class="wi-shelf-in">${lbl}<div class="wi-shelf-list" onscroll="_wiShelfFit()" onwheel="_wiShelfWheel(event,this)">${lots.map(x=>_wiShelfChip(x.l,x.c,opt&&opt.unit,opt&&opt.flagText&&opt.flagText[x.c.key])).join('')}</div>${looseBtn}</div>`;
}
// «▣ Αποθήκη · Πελάτης 18/24p» and a flag only for a problem (critic-1 C1-03,
// critic-5 S5-01): no bar (it repeated 18/24), no days unless they ARE the
// problem, no country code — the full story is in the title and the panel.
// About half the old width, so 2–3 chips fit at 1440.
// The lot's own reference (walkthrough item 30, T61): the order reference the
// lot came in on, «Ref 4500403460», the same words the driver's sheet and the
// WhatsApp text of a piece already print. Empty when the lot has none. One
// builder for the chip, the open-lots list, the lot panel and «+ Κομμάτι».
function _wiLotRef(f){
  const r=f&&f['Reference']!=null?String(f['Reference']).trim():'';
  return r?'Ref '+r:'';
}
function _wiShelfChip(l,c,unit,flagText){
  const f=l.fields||{};
  const u=unit==='π'?'π':'p';
  const cc=(typeof countryCode==='function'&&countryCode(f['Warehouse Country']))||'';
  const rem=+(f['Remaining Pallets']||0), stock=+(f['Stock Pallets']||0);
  const flag=flagText||_WI_SHELF_FLAG[c.key]||'';
  const ref=_wiLotRef(f);
  const tip=[`Παρτίδα ${OrdersStock.lotLabel(l)}`,`${f['Warehouse Name']||'—'}${cc?' ('+cc+')':''}`,f['Client Name']||'—',ref,
    `υπόλοιπο ${rem}/${stock}${u}`,`${+(f['Pieces']||0)} κομμάτια, ${+(f['Pieces Delivered']||0)} παραδόθηκαν`,
    f['Received On']?`παραλαβή ${_wiFmt(f['Received On'])}${c.days!=null?' ('+c.days+' ημ.)':''}`:'παραλαβή αναμένεται'].join(' · ')+' — κλικ: κομμάτια';
  return `<button type="button" class="wi-shelf-chip ${escapeHtml(c.key)}" data-lot="${escapeHtml(l.id)}" onclick="_wiStockLotOpen(this,'${escapeHtml(l.id)}')" title="${escapeHtml(tip)}"><span aria-hidden="true">▣</span><b>${escapeHtml(f['Warehouse Name']||'—')}</b><span class="sep">·</span>${escapeHtml(f['Client Name']||'—')}${ref?`<span class="sep">·</span>${escapeHtml(ref)}`:''}<b class="n">${rem}/${stock}${u}</b>${flag?`<span class="fl">${flag}</span>`:''}</button>`;
}
// «ΑΠΟΘΕΜΑ · N» → every open lot, one line each, in the strip's order. A line
// opens that lot's panel, anchored on the strip label (the clicked line lives
// in the panel being replaced — it would anchor on a detached element).
async function _wiStockLotsOpen(anchor){
  if(!_wiStockOn()) return;
  if(document.fullscreenElement){ try{ await document.exitFullscreen(); }catch(_){} }
  const st=WINTL.data.stock; if(!st||st.status!=='ok') return;
  const lots=_wiShelfLots(st), nFlag=lots.filter(x=>x.c.key!=='ok').length;
  const body=lots.length
    ? `<div class="wi-panel-list wi-stk-list">${lots.map(({l,c})=>{ const f=l.fields||{};
        const fl=_WI_SHELF_FLAG[c.key];
        return `<button type="button" class="wi-panel-opt wi-stk-opt" data-lot="${escapeHtml(l.id)}" onclick="_wiStockLotOpen(document.querySelector('#wi-shelf .wi-shelf-lbl'),'${escapeHtml(l.id)}')"><span>${escapeHtml(OrdersStock.lotLabel(l))} · ${escapeHtml(f['Warehouse Name']||'—')} · ${escapeHtml(f['Client Name']||'—')}${_wiLotRef(f)?' · '+escapeHtml(_wiLotRef(f)):''} · <b>${+(f['Remaining Pallets']||0)}/${+(f['Stock Pallets']||0)}p</b>${fl?` · <span class="${c.key==='nointake'?'wi-stk-bad':'wi-stk-warn'}">${fl}</span>`:''}</span></button>`; }).join('')}</div>`
    : `<div class="wi-panel-empty">Καμία ανοιχτή παρτίδα</div>`;
  _wiPanelOpen(anchor,'Ανοιχτές παρτίδες',`${lots.length} σε αποθήκες${nFlag?` · ${nFlag} θέλ${nFlag===1?'ει':'ουν'} προσοχή`:''}`,body,'');
}
// The chips scroll sideways with no scrollbar (28px leave no room for one):
// the mouse wheel scrolls them too, and a fade on each edge says «more»
// while any chip is out of view on that side — never a silent cut (DESIGN Κ6;
// the right-aligned strip of 4/10 scrolls far more often, so the left needs it).
function _wiShelfFit(){
  const l=document.querySelector('#wi-shelf .wi-shelf-list'); if(!l) return;
  l.classList.toggle('ovf',l.scrollLeft+l.clientWidth<l.scrollWidth-1);
  l.classList.toggle('ovl',l.scrollLeft>1);
}
function _wiShelfWheel(e,el){
  if(el.scrollWidth<=el.clientWidth||Math.abs(e.deltaY)<=Math.abs(e.deltaX)) return;
  el.scrollLeft+=e.deltaY; e.preventDefault();
}
// Repaint the strip ALONE (the rows are untouched): the read finishes after
// the board's first paint.
function _wiShelfPaint(){
  if(_wiV2Active()) return WIV2.shelfPaint();
  const host=document.querySelector('#content .wk3.wi2'); if(!host) return;
  const st=WINTL.data.stock;
  let box=document.getElementById('wi-shelf');
  if(!st){ if(box) box.remove(); host.classList.remove('has-shelf'); return; }
  if(!box){
    const sheet=host.querySelector('main.wk3-sheet'); if(!sheet) return;
    box=document.createElement('div'); box.id='wi-shelf'; box.className='wi-shelf';
    box.setAttribute('role','region'); box.setAttribute('aria-label','Απόθεμα σε αποθήκες');
    sheet.prepend(box);
  }
  box.innerHTML=_wiShelfInner(st);
  host.classList.toggle('has-shelf',_wiShelfHas(st));
  _wiStockTipsRefresh();
  _wiStockGapLinksRefresh();
  requestAnimationFrame(_wiShelfFit);
}

// Π7.3: in fullscreen the sheet is the only thing painted — #wi-ctx, #wi-panel
// and every modal live outside it and would open invisibly. The stock entries
// (chip, row, import and segment menus) leave fullscreen first; the menu is
// then anchored on the clicked element, whose click point belonged to the
// fullscreen layout. Callers await it ONLY in fullscreen with the switch on:
// any await defers the handler past the event dispatch, where currentTarget
// (the menu's focus-return anchor) is already null — so a board with the
// switch off runs its menus exactly as before.
async function _wiLeaveFs(e){
  if(!_wiStockOn()||!document.fullscreenElement) return e;
  const t=e&&e.currentTarget;
  try{ await document.exitFullscreen(); }catch(_){}
  const r=t&&t.getBoundingClientRect?t.getBoundingClientRect():null;
  return {currentTarget:t,target:e&&e.target,
    clientX:r?Math.round(r.left+Math.min(24,r.width/2)):e.clientX,
    clientY:r?Math.round(r.top+Math.min(16,r.height/2)):e.clientY,
    preventDefault(){},stopPropagation(){}};
}
function _wiCtxShow(e,html,h){
  const ctx=document.getElementById('wi-ctx'); if(!ctx) return;
  ctx.innerHTML=html;
  ctx._returnFocus=e.currentTarget;
  Object.assign(ctx.style,{display:'block',
    left:`${Math.min(e.clientX,window.innerWidth-240)}px`,
    top:`${Math.min(e.clientY,window.innerHeight-(h||200))}px`});
  requestAnimationFrame(()=>{ const f=ctx.querySelector('.wi-ctx-i:not([disabled])'); if(f) f.focus(); });
  setTimeout(()=>document.addEventListener('click',_wiCtxClose,{once:true}),10);
}
// A lot's row (§6.7): only what a lot needs while it travels to the warehouse.
function _wiLotCtx(e,row,isImp){
  const html=_wiLotCtxItems(row,isImp);
  if(!html) return false;
  _wiCtxShow(e,html,180);
  return true;
}
// Item half of _wiLotCtx (§a.5). '' = not a held lot (normal menu instead).
function _wiLotCtxItems(row,isImp){
  if(!_wiLotHeld(row)) return '';
  const rec=_wiRecOf(row.orderIds?.[0]||row.orderId);
  let html=`<div class="wi-ctx-h">${escapeHtml('ΠΑΡΤΙΔΑ → ΑΠΟΘΗΚΗ · '+(_wiClientName(rec.fields)||'—'))}</div>`;
  // A lot's «Ανάθεση…» offers own trucks too (impact map B-15): owner 4/10 —
  // a lot carried by our own truck follows the same warehouse-charge rule.
  html+=_wiCtxBtn('Ανάθεση…',isImp?`_wiPanelAssign(${row.id},true,'${rec.id}')`:`_wiPanelAssign(${row.id},false)`);
  html+=_wiCtxBtn('Εκτύπωση…',`_wiMenuPrint(${row.id},${isImp?'true':'false'})`);
  html+=_wiCtxBtn('Άνοιγμα',`_wk3Edit('${rec.id}')`);
  if(_wiStockOn()) html+=_wiCtxBtn('Απόθεμα…',`_wiStockLotOfRow(${row.id})`);
  return html;
}
function _wiStockLotOfRow(rowId){
  const row=WINTL.rows.find(r=>r.id===rowId); if(!row) return;
  const rec=_wiRecOf(row.orderIds?.[0]||row.orderId);
  const lotRec=rec&&OrdersStock.lotRecOfLot(rec.fields);
  if(!lotRec){ toast('Η παρτίδα δεν βρέθηκε στην παραγγελία','warn'); return; }
  _wiStockLotOpen(_wiAnchorFor(rowId),lotRec);
}

// Chip click → the lot's panel (§6.3): header, ONE note for a problem, the
// pieces, and the buttons the role may use (management: none · accountant:
// close only · owner/dispatcher: all). Round 1 (critic-5 S5-07, critic-1
// C1-04/C1-09): every fact once — the flag is said by the note, so the context
// line drops «παραλαβή…»; no zero lines («Κομμάτια · 0», «Κανένα κομμάτι»);
// «Κλείσιμο υπολοίπου…» is the primary button ONLY when the lot asks for it
// (writing every pallet off was the main action of every fresh lot), and
// «Άνοιγμα παρτίδας» leads to the lot order (the order form has no Status:
// the intake is marked only in the Ημερήσιο — round 3, critic-1 F1).
async function _wiStockLotOpen(anchor,lotRec){
  if(!_wiStockOn()) return;
  if(document.fullscreenElement){ try{ await document.exitFullscreen(); }catch(_){} }
  let lot=(WINTL.data.stock&&WINTL.data.stock.lots||[]).find(l=>l.id===lotRec);
  if(!lot){
    const r=await OrdersStock.loadLots(`RECORD_ID()='${lotRec}'`);
    if(!r||!r.ok||!(r.lots||[]).length){ reportError('Η παρτίδα δεν διαβάστηκε — δοκίμασε ξανά',r&&r.error,'warn'); return; }
    lot=r.lots[0];
  }
  const f=lot.fields||{}, c=_wiLotState(lot,localToday());
  const cc=(typeof countryCode==='function'&&countryCode(f['Warehouse Country']))||'';
  const rem=+(f['Remaining Pallets']||0), stock=+(f['Stock Pallets']||0), nPieces=+(f['Pieces']||0);
  WINTL._stkLot=lot;
  const title=`${escapeHtml(OrdersStock.lotLabel(lot))} · ${escapeHtml(f['Warehouse Name']||'—')}${cc?' '+cc:''}`;
  const recv=f['Received On']?`παραλαβή ${_wiFmt(f['Received On'])}`:'παραλαβή αναμένεται';
  const open=getLinkedId(f['Order'])?` · <button type="button" class="wi-stk-link" onclick="_wiStockOpenLotOrder()" title="Η παραγγελία της παρτίδας">Άνοιγμα παρτίδας</button>`:'';
  const ctxLine=`${escapeHtml(f['Client Name']||'—')}${_wiLotRef(f)?' · '+escapeHtml(_wiLotRef(f)):''} · υπόλοιπο <b>${rem}/${stock}p</b>${c.key==='nointake'?'':' · '+recv}${open}`;
  const flag=c.key==='nointake'?`<div class="wi-panel-note wi-stk-bad">${c.moving} ${c.moving===1?'κομμάτι κινείται':'κομμάτια κινούνται'}, αλλά η παραλαβή στην αποθήκη δεν σημειώθηκε — Ημερήσιο, «Παραλαβή αποθήκης».</div>`
    :c.key==='close'?`<div class="wi-panel-note wi-stk-warn">Όλα τα κομμάτια παραδόθηκαν — η παρτίδα τιμολογείται μετά το «Κλείσιμο υπολοίπου».</div>`
    :c.key==='aging'?`<div class="wi-panel-note wi-stk-warn">Στην αποθήκη ${c.days} ημ. (πάνω από 21).</div>`:'';
  const notes=f['Source Notes']?`<div class="wi-panel-note">Σημειώσεις: ${escapeHtml(String(f['Source Notes']))}</div>`:'';
  // The pieces' header and list come from the READ below, not from the lot's
  // counters: a lot with none shows nothing (no «Κομμάτια · 0»).
  const body=`${flag}${notes}<div id="wi-stk-ph"></div>
    <div class="wi-panel-list wi-stk-list" id="wi-stk-pieces">${nPieces?'<div class="wi-panel-empty">Φόρτωση κομματιών…</div>':''}</div>
    <div class="wi-panel-note wi-stk-bad" id="wi-stk-lot-rly" hidden></div>`;
  const nudge=c.key==='close';
  const btns=[];
  if(OrdersStock.canWrite()){
    btns.push(f['Ops Status']?`<button class="btn btn-outline" disabled title="Η παρτίδα είναι pre-order — δεν βγαίνουν κομμάτια ακόμη">+ Κομμάτι</button>`
      :rem>0?`<button class="btn ${nudge?'btn-outline':'btn-primary'}" onclick="_wiStockNewLoose()" title="Νέο κομμάτι χωρίς φορτηγό — για φορτηγό: δεξί κλικ στη γραμμή του">+ Κομμάτι</button>`
      :`<button class="btn btn-outline" disabled title="Δεν μένουν παλέτες στην αποθήκη">+ Κομμάτι</button>`);
  }
  // closable(), not the chip: a received lot with NO piece drawn (collected by
  // the client, damaged whole) must still be closable — else never invoiced.
  // Offered, but primary only when the chip asks for it (C1-04, S5-07).
  if(OrdersStock.canClose()&&OrdersStock.closable(lot)) btns.push(`<button class="btn ${nudge?'btn-primary':'btn-ghost'}" onclick="_wiStockClose()">Κλείσιμο υπολοίπου…</button>`);
  _wiPanelOpen(anchor,title,ctxLine,body,btns.join(''));
  const tok={}; WINTL._stkPiecesTok=tok;
  let r=null; try{ r=await OrdersStock.loadPieces(lot.id); }catch(e){ r={ok:false,error:e}; }
  if(WINTL._stkPiecesTok!==tok) return;
  const box=document.getElementById('wi-stk-pieces'), ph=document.getElementById('wi-stk-ph'); if(!box) return;
  if(!r||!r.ok){ box.innerHTML=`<div class="wi-panel-empty wi-stk-bad">Τα κομμάτια δεν φορτώθηκαν — δεν σημαίνει ότι δεν υπάρχουν</div>`; return; }
  WINTL._stkPieces=r.pieces||[];
  const n=WINTL._stkPieces.length, done=WINTL._stkPieces.filter(p=>(p.fields||{})['Status']==='Delivered').length;
  if(ph) ph.outerHTML=n?`<div class="wi-panel-note wi-stk-h">Κομμάτια · ${n}${done?` (${done} ${done===1?'παραδόθηκε':'παραδόθηκαν'})`:''}</div>`:'';
  box.innerHTML=WINTL._stkPieces.map(p=>_wiStockPieceLine(p,false)).join('');
  if(!n){ box.style.display='none'; return; }
  // A lot's pieces sit on trucks in ANY week, the board's relays cover only
  // this one: without this read a piece of another week with a relay showed no
  // «⇄ τοπ.» and looked relay-less (review P3 #3, relay release). Same read and
  // merge as the loose-piece list (_wiStockLooseOpen); a failed read is said
  // in the panel, never painted as «no relay».
  if(typeof Relay==='undefined') return;
  const pieces=WINTL._stkPieces;
  let idx=null;
  try{ idx=Relay.index(await Relay.loadForOrders(pieces.map(p=>p.id))); }catch(e){ if(typeof logError==='function') logError(e,'weekly intl: lot pieces relays'); }
  if(WINTL._stkPiecesTok!==tok||WINTL._stkPieces!==pieces) return;
  const list=document.getElementById('wi-stk-pieces'), note=document.getElementById('wi-stk-lot-rly'); if(!list) return;
  const m=Object.assign({},WINTL._stkRelays||{});
  // A failed read also drops what an EARLIER read left for these pieces: kept,
  // a stale «⇄ τοπ.» sat right next to the «not loaded» note (review P3).
  pieces.forEach(p=>{ if(idx&&idx[p.id]) m[p.id]=idx[p.id]; else delete m[p.id]; });   // a relay deleted since the last read leaves too
  WINTL._stkRelays=m;
  list.innerHTML=pieces.map(p=>_wiStockPieceLine(p,false)).join('');
  if(!idx&&note){ note.hidden=false; note.textContent='Οι τοπικές παραδόσεις των κομματιών δεν φορτώθηκαν — δεν σημαίνει ότι δεν υπάρχουν.'; }
}
// The lot's order usually sits in ANOTHER week (it went to the warehouse days
// ago), so it is read by id — _wk3Edit only knows this week's rows and would
// open nothing, silently.
async function _wiStockOpenLotOrder(){
  const id=getLinkedId(WINTL._stkLot&&WINTL._stkLot.fields&&WINTL._stkLot.fields['Order']);
  if(!id){ toast('Η παραγγελία της παρτίδας δεν βρέθηκε','warn'); return; }
  _wiPanelClose();
  if(typeof openIntlEditWith!=='function'){ reportError('Η φόρμα παραγγελίας δεν είναι διαθέσιμη — ανανέωσε τη σελίδα',null,'warn'); return; }
  const here=_wiRecOf(id);
  const rec=here||await _wiReadOrder(id);
  if(!rec||!rec.fields){ reportError('Η παραγγελία της παρτίδας δεν διαβάστηκε — δοκίμασε ξανά',null,'warn'); return; }
  openIntlEditWith(id,rec.fields);
}
// One piece line. «Διαγραφή» only for a piece with no truck and no movement —
// and the base still decides (piece_on_truck / piece_executed). D1 (round 1):
// a Group ID is not a truck — a truckless piece left in a group reads
// «χωρίς φορτηγό» like every other screen and the DB say (critic-5 S5-11).
// A piece with no truck that is still a member of a groupage (entered in the order form) shows both in that groupage's
// row and on the shelf (16/11). Said with a «!» on the shelf; joining it from here takes it out of that groupage, and
// _wiStockJoin asks first.
function _wiInGrpSign(f){
  if(!String((f||{})['Group ID']||'').trim()||getLinkedId(f['Truck'])||getLinkedId(f['Partner'])) return '';
  const t='σε groupage — αν μπει σε φορτηγό από εδώ, βγαίνει από το groupage του';
  return ` <span title="${escapeHtml(t)}" aria-label="${escapeHtml(t)}" style="display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:50%;border:1.5px solid #C2410C;color:#C2410C;font-size:10px;font-weight:800;cursor:help;vertical-align:middle">!</span>`;
}
function _wiStockPieceLine(p,withLot){
  const f=p.fields||{};
  const tr=getLinkedId(f['Truck']), pa=getLinkedId(f['Partner']);
  const who=tr?(WINTL.data.trucks.find(t=>t.id===tr)?.label||'φορτηγό')
    :pa?('ΣΥΝ. '+(WINTL.data.partners.find(x=>x.id===pa)?.label||'—'))
    :'χωρίς φορτηγό';
  const dest=(typeof OrdersCommon!=='undefined'&&OrdersCommon.placeOf(p,'del').name)||_wiFlatLocName(f['Unloading Location 1'])||'—';
  const st=f['Status']||'Pending';
  // A piece an export carries as its import (Case B) is on that truck even
  // with no vehicle of its own yet — no [Διαγραφή] (impact map 4/10 DL-06).
  const loose=!tr&&!pa&&!WI_EXECUTING.includes(st)&&!WINTL.rows.some(r=>r.type==='export'&&r.importId===p.id);
  const ld=f['Loading DateTime']?_wk3D(_wiFmt(f['Loading DateTime'])):'';
  // C1-02: a waiting piece whose promised delivery passed says so in red.
  const late=!tr&&!pa&&st!=='Delivered'&&_wiLooseLate(p);
  const dd=late?_wk3D(_wiFmt(f['Delivery DateTime'])):'';
  const head=withLot?`${escapeHtml(OrdersStock.lotNumLabel(f))} · ${escapeHtml(_wiClientName(f)||'—')} · `:'';
  const del=(loose&&OrdersStock.canWrite())?`<button type="button" class="wi2-unlink" onclick="event.stopPropagation();_wiStockDelPiece('${p.id}')" title="Διαγραφή κομματιού (μόνο χωρίς φορτηγό)">Διαγραφή</button>`:'';
  return `<div class="wi-panel-opt wi-stk-piece" role="button" tabindex="0" onclick="_wiStockOpenPiece('${p.id}')" onkeydown="if(event.key==='Enter'){event.preventDefault();this.click()}" title="Κλικ: φόρμα κομματιού"><span>${head}${escapeHtml(who)}${_wiInGrpSign(f)}${_wiStockPieceRelay(p.id,!tr&&!pa)} · ${escapeHtml(dest)} · ${escapeHtml(OrdersStock.statusWord(st))} · <b>${+(f['Total Pallets']||0)}p</b>${ld?` · φόρτωση ${ld}`:''}${late?` · <span class="wi-stk-bad">παράδοση ${dd} — εκπρόθεσμο</span>`:''}${f['Reference']?` · <span class="wi-stk-ref">${escapeHtml(String(f['Reference']))}</span>`:''}</span>${del}</div>`;
}
// «⇄ τοπ.» on a piece that carries a relay (_wiRelayStockNote): from the
// week's relays, or from the read the loose-piece list and the lot panel make
// for pieces of other weeks (WINTL._stkRelays). The «no truck» advice only on
// a truckless piece: a lot panel also lists pieces already on a truck.
function _wiStockPieceRelay(oid,noTruck){
  if(typeof Relay==='undefined') return '';
  // A piece of this week: the board's relays (re-read after every relay save);
  // any other: the panel's own read.
  const inWeek=!!_wiRelayOrder(oid)&&WINTL.relay?.state==='ok';
  const r=Object.values((inWeek?WINTL.relay.byOrder?.[oid]:WINTL._stkRelays?.[oid])||{})[0];
  if(!r) return '';
  const s=Relay.summary(r,_wiRelayOrder(oid)||(WINTL._stkPieces||[]).find(x=>x.id===oid));
  const tip=`${s.kind==='relay_delivery'?'Τοπική παράδοση':'Τοπική φόρτωση'}: ${s.driverName||'ΠΡΟΣ ΑΝΑΘΕΣΗ'} · ${Relay.fmtDay(s.day)}${s.time?' '+s.time:''}${noTruck?' — δηλωμένη στο κομμάτι, χωρίς φορτηγό: διάγραψέ την ή άλλαξέ την όταν μπει σε φορτηγό.':''}`;
  return ` <b class="wi-rly-b" title="${escapeHtml(tip)}">⇄ τοπ.</b>`;
}
function _wiStockOpenPiece(id){
  const p=(WINTL._stkPieces||[]).find(x=>x.id===id); if(!p) return;
  _wiPanelClose();
  if(typeof openIntlEditWith==='function') openIntlEditWith(id,p.fields);
}
async function _wiStockDelPiece(id){
  _wiPanelClose();
  if(typeof deleteIntlOrder!=='function'){ toast('Η διαγραφή δεν είναι διαθέσιμη','warn'); return; }
  await deleteIntlOrder(id,{rerender:renderWeeklyIntl});
}
function _wiStockClose(){
  const lot=WINTL._stkLot; if(!lot) return;
  _wiPanelClose();
  OrdersStock.openCloseModal(lot,()=>renderWeeklyIntl());
}
// A piece made from the panel has no truck — it waits on the shelf; the form
// gets no context, so _wiOnPieceSaved does nothing for it.
function _wiStockNewLoose(){
  const lot=WINTL._stkLot; if(!lot) return;
  _wiPanelClose();
  _wiStockOpenForm(lot,{});
}
async function _wiStockLooseOpen(anchor){
  if(!_wiStockOn()) return;
  if(document.fullscreenElement){ try{ await document.exitFullscreen(); }catch(_){} }
  const st=WINTL.data.stock; if(!st||st.status!=='ok') return;
  WINTL._stkPieces=st.loose||[];
  const body=WINTL._stkPieces.length
    ? `<div class="wi-panel-list wi-stk-list" id="wi-stk-loose">${WINTL._stkPieces.map(p=>_wiStockPieceLine(p,true)).join('')}</div>
       <div class="wi-panel-note wi-stk-bad" id="wi-stk-loose-rly" hidden></div>
       <div class="wi-panel-note dim">Σε φορτηγό: δεξί κλικ στη γραμμή του φορτηγού → «+ Κομμάτι από απόθεμα…».</div>`
    : `<div class="wi-panel-empty">Κανένα κομμάτι χωρίς φορτηγό</div>`;
  _wiPanelOpen(anchor,'Κομμάτια χωρίς φορτηγό',`${WINTL._stkPieces.length} σε όλες τις εβδομάδες`,body,'');
  // Loose pieces span every week, the board's relays only this one: their
  // relays are read here (one request per 50), then the list is repainted.
  if(!WINTL._stkPieces.length||typeof Relay==='undefined') return;
  const pieces=WINTL._stkPieces, tok={}; WINTL._stkRelTok=tok;
  let idx=null;
  try{ idx=Relay.index(await Relay.loadForOrders(pieces.map(p=>p.id))); }catch(e){ if(typeof logError==='function') logError(e,'weekly intl: loose pieces relays'); }
  if(WINTL._stkRelTok!==tok||WINTL._stkPieces!==pieces) return;
  const box=document.getElementById('wi-stk-loose'), note=document.getElementById('wi-stk-loose-rly'); if(!box) return;
  if(!idx){ if(note){ note.hidden=false; note.textContent='Οι τοπικές παραδόσεις των κομματιών δεν φορτώθηκαν — δεν σημαίνει ότι δεν υπάρχουν.'; } return; }
  const m=Object.assign({},WINTL._stkRelays||{});
  pieces.forEach(p=>{ if(idx[p.id]) m[p.id]=idx[p.id]; else delete m[p.id]; });   // a relay deleted since the last read leaves too
  WINTL._stkRelays=m;
  box.innerHTML=pieces.map(p=>_wiStockPieceLine(p,true)).join('');
}

// C1-05 (critic-1, round 1): an empty return trip is filled from its «ΚΕΝΟ
// IMPORT» box — a click there opened a plain new import, and a warehouse
// pickup typed that way is invoiced twice (the form only warns). With an open
// lot that has pallets left, the box also offers the stock panel; a board
// without stock looks exactly as before. Same gates as the menu item
// (_wiStockCtxItem). Filled again by _wiShelfPaint: the shelf is read after
// the board's first paint.
function _wiStockGapLink(row){
  if(!_wiStockOn()||!OrdersStock.canWrite()||!row||!row.truckId||row.partnerId||row.splitLegOf||row.hasSplitLegs||(row.legOf||row.crossLeg)) return '';
  const st=WINTL.data.stock;
  if(!st||st.status!=='ok'||!(st.lots||[]).some(l=>+(l.fields?.['Remaining Pallets']||0)>0&&!l.fields?.['Ops Status'])) return '';
  return `<button type="button" class="wi2-gapstk-b" onclick="event.stopPropagation();_wiStockPanel(${row.id})" title="Κομμάτι από παρτίδα σε αποθήκη, σε αυτό το φορτηγό">ή κομμάτι από ΑΠΟΘΕΜΑ</button>`;
}
function _wiStockGapLinksRefresh(){
  document.querySelectorAll('#wi-rows .wi2-gapstk[data-row]').forEach(el=>{ el.innerHTML=_wiStockGapLink(WINTL.rows.find(r=>r.id===+el.dataset.row)); });
}

// «+ Κομμάτι από απόθεμα…» (§6.4). Φ1: our own trucks only — no entry at all
// on a partner row; on a row with no truck yet it shows, disabled, why.
function _wiStockCtxItem(row){
  if(!_wiStockOn()||!OrdersStock.canWrite()||!row) return '';
  if(row.partnerId||row.splitLegOf||row.hasSplitLegs||(row.legOf||row.crossLeg)) return '';
  // A lot's row, or a piece still waiting in the warehouse, is not a truck.
  const lead=_wiRecOf(row.orderIds?.[0]||row.orderId);
  if(lead&&(_wiIsLot(lead.fields)||(_wiIsPiece(lead.fields)&&!row.truckId))) return '';
  const lbl='+ Κομμάτι από απόθεμα…';
  const st=WINTL.data.stock;
  if(!st||st.status!=='ok') return _wiCtxBtnDisabled(lbl,st&&st.status==='failed'?'Το απόθεμα δεν φορτώθηκε — ↻ στη λωρίδα ΑΠΟΘΕΜΑ':'Το απόθεμα φορτώνει…');
  if(!st.lots.some(l=>+(l.fields?.['Remaining Pallets']||0)>0)&&!_wiStockLooseFree().length) return '';
  if(!row.truckId) return _wiCtxBtnDisabled(lbl,'Πρώτα ανάθεση σε δικό μας φορτηγό');
  // Case A (the truck already has an import) once that import moved (impact
  // map 4/10 B-22): a new member in Assigned would join a load already In
  // Transit or back home, and reopen its round trip. Cache test here; the
  // join re-checks the server's lead before any write (_wiStockLockLead).
  // Case B (no import yet) stays open: a piece on a Delivered export is real.
  const seed=row.type==='export'?row.importId:row.orderId;
  if(seed){
    const g=_wiImpGroupRowOf(seed), lead=_wiRecOf(g?g.orderId:seed);
    if(lead&&WI_EXECUTING.includes(lead.fields['Status'])) return _wiCtxBtnDisabled(lbl,'σε κίνηση — όχι νέο κομμάτι');
  }
  return _wiCtxBtn(lbl,`_wiStockPanel(${row.id})`);
}
// Lone matched piece (no Group ID): «Επιστροφή» = unmatch + empty vehicle.
// Never offered on a matched GROUP — that would unmatch the whole group; a
// piece inside a group returns from its own «ΑΠ» tile (_wiSegCtx).
function _wiStockReturnLoneItem(impRow,expRowId){
  if(!_wiStockOn()||!OrdersStock.canWrite()||!impRow||(impRow.orderIds||[]).length>1) return '';
  const rec=_wiRecOf(impRow.orderId); if(!rec||!_wiIsPiece(rec.fields)) return '';
  return '<div class="wi-ctx-sep"></div>'+(WI_EXECUTING.includes(rec.fields['Status'])
    ? _wiCtxBtnDisabled('Επιστροφή στο απόθεμα','σε κίνηση — δεν επιστρέφει')
    : _wiCtxBtn('Επιστροφή στο απόθεμα',`_wiStockReturnLone(${expRowId})`,true));
}
// Pieces that can still join a truck: not moving, and not the matched import
// of any export this board knows (re-checked on the server before any write,
// _wiStockLooseCheck). D1 (round 1): a stale Group ID does NOT keep a
// truckless piece off a truck — the join overwrites it (critic-3 Σ-04: the
// piece of a deleted lead was otherwise stuck for ever). A matched piece
// stays out: joining it would leave its export pointing at a piece that rides
// another truck.
function _wiStockLooseFree(){
  const st=WINTL.data.stock; if(!st||st.status!=='ok') return [];
  return (st.loose||[]).filter(p=>{
    const f=p.fields||{};
    if(WI_EXECUTING.includes(f['Status'])) return false;
    return !WINTL.data.exports.some(e=>e.fields['Matched Import ID']===p.id);
  });
}
// The records of EVERY import on the truck's row — the matched import and
// all GI members. null = the import is not loaded in this view (unknown).
function _wiImpRecs(row){
  if(!row) return null;
  if(row.type==='import') return _wiRowRecs(row);
  if(!row.importId) return [];
  const g=WINTL.rows.find(r=>r.type==='import'&&(r.orderId===row.importId||(r.orderIds||[]).includes(row.importId)));
  return g?_wiRowRecs(g):null;
}
function _wiStockPanel(rowId){
  const row=WINTL.rows.find(r=>r.id===rowId); if(!row) return;
  const st=WINTL.data.stock;
  if(!st||st.status!=='ok'){ toast('Το απόθεμα δεν φορτώθηκε — ↻ στη λωρίδα ΑΠΟΘΕΜΑ','warn'); return; }
  const IR=_wiImpRecs(row), X=IR==null?null:_wiRecsPals(IR), cap=IR==null?null:_wiPalCap(IR), free=X==null?null:cap-X;
  const lots=st.lots.filter(l=>+(l.fields?.['Remaining Pallets']||0)>0);
  const loose=_wiStockLooseFree();
  WINTL._stkPick={rowId,lots,loose};
  // The capacity is a warning, never a block (_wiPalCap — the same rule as every
  // groupage path since 9/10): the real limit depends on the trailer —
  // said in one word, «ενδεικτικά», not an arithmetic sentence and a
  // disclaimer (critic-5 S5-08). The sum stays in the title.
  const space=X==null
    ? `Ελεύθερα: <b>άγνωστα</b> — η εισαγωγή του φορτηγού δεν είναι σε αυτή την προβολή`
    : `<span title="${cap} − ${X} = ${free}p · το όριο εξαρτάται από τη ρυμούλκα">Ελεύθερα <b class="${free<0?'wi-stk-bad':''}">${free}p</b> (ενδεικτικά)</span>`;
  const over=n=>(free!=null&&n>free)?` · <span class="wi-stk-warn">πάνω από τα ελεύθερα ${Math.max(free,0)}p</span>`:'';
  const looseHtml=loose.length
    ? `<div class="wi-panel-list">${loose.map((p,i)=>{ const f=p.fields||{}, n=+(f['Total Pallets']||0);
        const ld=f['Loading DateTime']?_wk3D(_wiFmt(f['Loading DateTime'])):'χωρίς ημέρα';
        return `<button type="button" class="wi-panel-opt wi-stk-opt" onclick="_wiStockPick('piece',${i})"><span>${escapeHtml(OrdersStock.lotNumLabel(f))} · ${escapeHtml(_wiClientName(f)||'—')}${_wiInGrpSign(f)} · <b>${n}p</b> · φόρτωση ${ld}${over(n)}</span></button>`; }).join('')}</div>`
    : '';
  const lotHtml=lots.length
    ? `<div class="wi-panel-list">${lots.map((l,i)=>{ const f=l.fields||{};
        const cc=(typeof countryCode==='function'&&countryCode(f['Warehouse Country']))||'';
        const lbl=`${escapeHtml(OrdersStock.lotLabel(l))} · ${escapeHtml(f['Warehouse Name']||'—')}${cc?' '+cc:''} · ${escapeHtml(f['Client Name']||'—')}${_wiLotRef(f)?' · '+escapeHtml(_wiLotRef(f)):''} · υπόλοιπο <b>${+(f['Remaining Pallets']||0)}p</b>${f['Intake Delivered']?'':' · <span class="wi-stk-warn">παραλαβή δεν σημειώθηκε</span>'}`;
        return f['Ops Status']
          ? `<button type="button" class="wi-panel-opt wi-stk-opt" disabled title="Η παρτίδα είναι pre-order — δεν βγαίνουν κομμάτια ακόμη"><span>${lbl}</span></button>`
          : `<button type="button" class="wi-panel-opt wi-stk-opt" onclick="_wiStockPick('lot',${i})"><span>${lbl}</span></button>`; }).join('')}</div>`
    : '';
  // Empty sections are left out, not announced («Κανένα»).
  const body=`<div class="wi-panel-note">${space}</div>
    ${looseHtml?`<div class="wi-panel-note wi-stk-h">Κομμάτια χωρίς φορτηγό</div>${looseHtml}`:''}
    ${lotHtml?`<div class="wi-panel-note wi-stk-h">Νέο κομμάτι από</div>${lotHtml}`:''}`;
  _wiPanelOpen(_wiAnchorFor(rowId),'+ Κομμάτι από απόθεμα',`${escapeHtml(row.truckLabel||'—')} · ${_wiPanelCtxLine(row)}`,body,
    `<button class="btn btn-ghost" onclick="_wiPanelClose()">Άκυρο</button>`);
}
function _wiStockPick(kind,i){
  const p=WINTL._stkPick; if(!p) return;
  const item=kind==='lot'?p.lots[i]:p.loose[i]; if(!item) return;
  _wiPanelClose();
  _wiStockJoin(p.rowId,kind==='lot'?{lot:item}:{piece:item});
}

// Join a piece to a truck (§6.5).
//   Case A — the row already carries an import (lone or GI group): the piece
//     becomes the LAST member of that group. The group's order is pinned first
//     (a suffix of the existing members — the piece is never written into it,
//     so pos 99 keeps it last in _wiGiSortRecs, _wiGrpOrder and rt-feed's
//     _rtLegSeq, and the lead never changes); then ONE patch carrying that
//     exact Group ID and the lead's vehicle — a new piece is first created
//     bare by the form and joined after a fresh read of the lead (Σ-01).
//   Case B — export without an import: the piece becomes its import through
//     the ordinary match (_wiSaveImportMatch, unchanged).
// Any failed step stops the next one and leaves a red ⚠ on the row.
async function _wiStockJoin(rowId,pick){
  if(_wiBlockReadOnly()||!_wiStockOn()||!OrdersStock.canWrite()) return;
  const row=WINTL.rows.find(r=>r.id===rowId); if(!row) return;
  if(row.partnerId||!row.truckId){ toast(WI_PIECE_OWN_ONLY,'warn'); return; }
  // A «new import» left pending by a cancelled form (_wiNewImport) would
  // otherwise be consumed by the piece's create and match it to THAT row.
  window._wiPendingMatch=null;
  const seedId=row.type==='export'?row.importId:row.orderId;
  if(pick.piece){
    const rec=await _wiStockLooseCheck(pick.piece.id); if(!rec) return;
    const pf=rec.fields||{};
    // Never silently (16/11): the join writes this truck's group (or none) over the groupage the piece was put in.
    // (only when it is ANOTHER load than this truck's: a piece already in this load does not leave anything)
    const tgtGid=seedId?(_wiRecOf(seedId)?.fields?.['Group ID']||''):'';
    if(String(pf['Group ID']||'').trim()&&!LoadGroup.sameLoad(pf['Group ID'],tgtGid)
      &&!confirm('Το κομμάτι είναι σε groupage χωρίς φορτηγό. Αν μπει σε αυτό το φορτηγό, βγαίνει από εκείνο το groupage. Συνέχεια;')) return;
    const dayIso=seedId?(_wiRecOf(seedId)?.fields?.['Loading DateTime']||''):(_wiRecOf(row.orderIds[0])?.fields?.['Delivery DateTime']||'');
    const day=toLocalDate(dayIso||'');
    if(!day){ toast(seedId?'Η εισαγωγή του φορτηγού δεν έχει ημέρα φόρτωσης':'Η εξαγωγή δεν έχει ημέρα παράδοσης','warn'); return; }
    const q=toLocalDate(pf['Loading DateTime']||'')!==day?`Νέα ημέρα φόρτωσης ${_wk3D(_wiFmt(day+'T12:00:00'))};`:`Φόρτωση ${_wk3D(_wiFmt(day+'T12:00:00'))} — ίδια ημέρα.`;
    const ok=await confirmAction(`${q}\n\nΤο κομμάτι (${+(pf['Total Pallets']||0)}p) μπαίνει στο φορτηγό ${row.truckLabel||'—'}${seedId?', μετά την υπάρχουσα εισαγωγή':''}.`,
      {title:'+ Κομμάτι από απόθεμα',confirmLabel:'Ναι'});
    if(!ok) return;
    pick={piece:rec};
  }
  // B-13: no half-revert of the join from the top-bar Undo (_wiNoUndo). A new
  // piece's own writes happen later, after the form — _wiOnPieceSaved clears
  // again there.
  try{
    if(seedId) return await _wiStockJoinA(row,seedId,pick);
    return await _wiStockJoinB(row,pick);
  }finally{ _wiNoUndo(); }
}
// The piece must still be free on the SERVER (another dispatcher, another
// tab): a piece, no truck or partner (D1 — a group alone is not a truck),
// not moving, not matched by any export. A failed check refuses — joining
// twice would put one piece on two trucks.
async function _wiStockLooseCheck(id){
  let rec=null, matched=null;
  try{ rec=await atGetOne(TABLES.ORDERS,id); }catch(e){ rec=null; }
  try{ matched=await atGetAll(TABLES.ORDERS,{filterByFormula:`{Matched Import ID}='${id}'`,fields:['Matched Import ID']},false); }catch(e){ matched=null; }
  const f=rec&&rec.fields, why=[];
  if(!f) why.push('δεν διαβάστηκε');
  else{
    if(!_wiIsPiece(f)) why.push('δεν είναι κομμάτι παρτίδας');
    if(getLinkedId(f['Truck'])||getLinkedId(f['Partner'])) why.push('έχει ήδη φορτηγό');
    // D1: no «ήδη σε ομάδα» — a truckless piece's Group ID is overwritten by
    // the join (Case A) or cleared before it (Case B, _wiStockJoinB).
    if(WI_EXECUTING.includes(f['Status'])) why.push('είναι σε κίνηση ή παραδόθηκε');
  }
  if(!Array.isArray(matched)) why.push('ο έλεγχος ταιριάσματος δεν διαβάστηκε');
  else if(matched.length) why.push('είναι ήδη ταιριασμένο με εξαγωγή');
  if(why.length){ toast('Το κομμάτι δεν μπαίνει σε φορτηγό: '+why.join(' · '),'warn'); _wiStockLoad(); return null; }
  return rec;
}
// Case A, steps 1–2: read the truck's import group from the SERVER and pin
// its order. Not _wiGiGroup: its sibling-lookup failure degrades to «the seed
// alone», and a suffix written on the seed alone would SPLIT the group (rows
// collapse by Group ID string equality) — here any failed read stops.
// Lone import → «GI-<base36 now>|<lead>» returned as `lockLead`, NOT written
// (see below) · group without «|» → «GI-xxx|<members>» on every member
// (_wiRewriteGroupSuffix, read back) with the member the export points at
// first · group with «|» → untouched.
async function _wiStockLockLead(row,seedId){
  const oid0=(row.orderIds&&row.orderIds[0])||row.orderId;   // v4 slot by ORDER (_wiSync)
  const stop=(msg,err)=>{
    _wiSync('wi-sync-'+row.id,'err',msg,oid0); reportError(msg,err);
    if(typeof logError==='function') logError(err instanceof Error?err:new Error(msg),'weekly intl: stock join lock');
    return null;
  };
  _wiSync('wi-sync-'+row.id,'pend','Σειρά ομάδας εισαγωγών…',oid0);
  let seed=null;
  try{ seed=await atGetOne(TABLES.ORDERS,seedId); }catch(e){ seed=null; }
  if(!seed||!seed.fields) return stop('Η εισαγωγή του φορτηγού δεν διαβάστηκε — δεν γράφτηκε τίποτα');
  let gid0=String(seed.fields['Group ID']||'').trim();
  let recs=[seed];
  if(gid0){
    if(gid0.indexOf('GI-')!==0) return stop('Η εισαγωγή του φορτηγού έχει ομάδα σε άγνωστη μορφή — δεν γράφτηκε τίποτα');
    let sibs=null;
    try{ sibs=await LoadGroup.readMembers(gid0,false); }catch(e){ sibs=null; }   // by base (16/11)
    if(!Array.isArray(sibs)||!sibs.length) return stop('Η ομάδα εισαγωγών του φορτηγού δεν διαβάστηκε — δεν γράφτηκε τίποτα');
    recs=sibs;
    gid0=_wiAgreedGid(sibs,gid0);
  }
  recs=_wiGiSortRecs(recs);
  if(!gid0.includes('|')){
    const named=row.type==='export'?row.importId:null;
    const k=named?recs.findIndex(r=>r.id===named):-1;
    if(k>0) recs.unshift(recs.splice(k,1)[0]);
  }
  // B-22: the lead as the SERVER has it now (read above), before any write —
  // the menu's cache test can be minutes old.
  if(WI_EXECUTING.includes(recs[0].fields?.['Status'])){
    _wiSync('wi-sync-'+row.id,null,undefined,oid0);
    toast('Η εισαγωγή του φορτηγού είναι σε κίνηση — όχι νέο κομμάτι· δεν γράφτηκε τίποτα','warn');
    return null;
  }
  // Σ-07c / Σ-01 (critic-3, round 1): the piece takes the LEAD's vehicle, as
  // the server has it. A lead with no truck gave a piece with a Group ID and
  // no vehicle — and a green «μπήκε στο φορτηγό»; a lead on another truck than
  // the row shows would put the piece on a truck nobody chose. Both refused
  // here, before any write.
  const why=_wiStockLeadBad(recs[0],row.truckId);
  if(why){
    _wiSync('wi-sync-'+row.id,null,undefined,oid0);
    toast(why+' — δεν γράφτηκε τίποτα','warn');
    return null;
  }
  if(!gid0.includes('|')){
    if(recs.length===1){
      // B-04 (impact map 4/10): the lone lead's «GI-…|lead» is NOT written
      // here. Written before the form opened, a cancelled form or a refused
      // POST left the lead — often a lone matched PIECE (Case B) — alone in a
      // group for ever: not joinable («ήδη σε ομάδα»), not deletable
      // (piece_on_truck), no tile to return it from, so its lot never closed.
      // The caller writes it once the piece exists (_wiStockLockWrite), and
      // only THEN puts the piece on the truck: the round-trip trigger
      // rt_create_from_order reaches the export's trip only through the
      // lead's Group ID — a piece carrying a truck and a Group ID that no
      // other order has yet opens a second round trip of its own
      // (pg_get_functiondef, read 4/10).
      _wiSync('wi-sync-'+row.id,null,undefined,oid0);
      return {leadId:recs[0].id,groupId:'GI-'+Date.now().toString(36).toUpperCase()+'|'+recs[0].id,lead:recs[0],lockLead:true};
    }
    if(!(await _wiRewriteGroupSuffix(recs,true))){
      return stop('Η σειρά της ομάδας εισαγωγών ΔΕΝ γράφτηκε σε όλα τα μέλη — δεν δημιουργήθηκε κομμάτι· έλεγξε την ομάδα');
    }
    recs.forEach(r=>{ const c=WINTL.data.imports.find(x=>x.id===r.id); if(c) c.fields['Group ID']=r.fields['Group ID']; });
  }
  _wiSync('wi-sync-'+row.id,null,undefined,oid0);
  const lead=recs[0];
  return {leadId:lead.id,groupId:String(lead.fields['Group ID']||''),lead};
}
// Why the truck's import lead cannot take a piece NOW ('' = it can): no
// truck, another truck than the one expected, or already moving.
function _wiStockLeadBad(lead,truck){
  const lf=(lead&&lead.fields)||{}, t=getLinkedId(lf['Truck'])||'';
  if(!t) return 'Η εισαγωγή του φορτηγού δεν έχει φορτηγό στη βάση — πρώτα ανάθεση';
  if(truck&&t!==truck) return 'Το φορτηγό της εισαγωγής άλλαξε στο μεταξύ';
  if(WI_EXECUTING.includes(lf['Status'])) return 'Η εισαγωγή του φορτηγού είναι σε κίνηση — όχι νέο κομμάτι';
  return '';
}
const _wiReadOrder=async id=>{ try{ return await atGetOne(TABLES.ORDERS,id); }catch(e){ return null; } };
// D2 (round 1): a DB refusal (4xx) is already on screen ONCE, from core/api.js
// _atRetry. A caller adds only the CONTEXT — what did and did not happen —
// never the same sentence again (critic-1 C1-06, critic-5 S5-06).
const _wiShown=e=>!!(e&&(e._rule||e._noRetry));
// The deferred lone-lead lock (B-04), written only once the piece exists.
// '' = written and read back; otherwise why not, in Greek.
async function _wiStockLockWrite(leadId,gid){
  let res=null;
  try{ res=await atSafePatch(TABLES.ORDERS,leadId,{'Group ID':gid}); }
  catch(e){ return _wiShown(e)?'η βάση το αρνήθηκε':String((e&&e.message)||e); }
  if(!res) return 'καμία απάντηση';
  if(res.conflict) return 'η εισαγωγή άλλαξε από άλλον χρήστη';
  if(res.error) return String(res.error.message||res.error.type||'σφάλμα');
  if(String(res.fields?.['Group ID']||'')!==gid) return 'δεν επιβεβαιώθηκε στην ανάγνωση';
  const c=WINTL.data.imports.find(x=>x.id===leadId); if(c) c.fields['Group ID']=gid;
  return '';
}
// Σ-07b (critic-3, round 1): a lock whose ANSWER was lost may have landed —
// the lead then sat in a one-member group nobody took back. The server is
// read and what it SAYS decides: landed = go on; not landed = why; unreadable
// = say that too.
async function _wiStockLockSure(leadId,gid){
  const why=await _wiStockLockWrite(leadId,gid);
  if(!why) return '';
  const r=await _wiReadOrder(leadId);
  if(r&&String(r.fields?.['Group ID']||'')===gid){
    const c=WINTL.data.imports.find(x=>x.id===leadId); if(c) c.fields['Group ID']=gid;
    return '';
  }
  return r?why:why+' — και η εισαγωγή δεν διαβάστηκε: έλεγξέ την';
}
// A lock whose piece then did NOT get on the truck is taken back, so the lead
// ends as it was (B-04) — only while the lead is still alone in that group (a
// piece that joined meanwhile keeps it). null, never '' (see _wiGroupPatch).
async function _wiStockLockUndo(leadId,gid){
  try{
    const sibs=await LoadGroup.readMembers(gid,false);   // by base (16/11): anyone in that load keeps the lock
    if(!Array.isArray(sibs)||sibs.some(x=>x.id!==leadId)) return false;
    const res=await atSafePatch(TABLES.ORDERS,leadId,{'Group ID':null});
    if(!res||res.error||res.conflict||String(res.fields?.['Group ID']||'')) return false;
    const c=WINTL.data.imports.find(x=>x.id===leadId); if(c) c.fields['Group ID']=null;
    return true;
  }catch(e){ return false; }
}
const _wiLockUndoNote=back=>back?' — η εισαγωγή του φορτηγού έμεινε όπως ήταν':' — ΠΡΟΣΟΧΗ: η εισαγωγή του φορτηγού κράτησε τη νέα ομάδα· έλεγξέ την';
// The ONE join write of a piece already in the base: Group ID + the lead's
// vehicle (B-04 order: after the lead's lock). Σ-07a (critic-3, round 1): when
// the write fails, the piece is READ — a lost answer of a write that landed is
// a piece ON the truck, never «ΧΩΡΙΣ φορτηγό».
//   {ok:true} on the truck (read back) · {ok:false,found:'…'|null,err} not
//   (found = what the read shows; null = the read failed too).
async function _wiStockJoinWrite(pieceId,patch,ctx){
  let err=null, res=null;
  try{
    res=await atSafePatch(TABLES.ORDERS,pieceId,patch);
    if(res?.conflict) err=new Error('η εγγραφή άλλαξε από άλλον χρήστη');
    else if(res?.error) err=new Error(res.error.message||res.error.type);
  }catch(e){ err=e; }
  const r=await _wiReadOrder(pieceId);
  const bad=r?_wiStockVerify(r,ctx):null;
  if(bad==='') return {ok:true,lost:!!err};
  return {ok:false,found:bad,err:err||new Error(bad||'η ανάγνωση πίσω απέτυχε'),conflict:!!res?.conflict};
}
async function _wiStockJoinA(row,seedId,pick){
  const lock=await _wiStockLockLead(row,seedId);
  if(!lock) return;
  const lf=lock.lead.fields||{};
  const truck=getLinkedId(lf['Truck'])||'', trailer=getLinkedId(lf['Trailer'])||'', driver=getLinkedId(lf['Driver'])||'';
  const loadIso=lf['Loading DateTime']||'', delIso=lf['Delivery DateTime']||'';
  const ctx={rowId:row.id,kind:'A',leadId:lock.leadId,expOid:row.type==='export'?row.orderIds[0]:null,
    groupId:lock.groupId,truck,trailer,driver,lockLead:!!lock.lockLead,at:Date.now()};
  if(pick.lot){
    ctx.lotRec=pick.lot.id;
    // Σ-01 (critic-3, round 1): the form creates the piece WITHOUT group and
    // vehicle — for a lone lead (B-04) AND a group. The vehicle read when the
    // form opened can be minutes old by the save (06:00, four dispatchers): a
    // new driver of the lead was written back over the whole round trip and
    // its payroll line, a new truck opened a phantom round trip. A
    // re-read right before the POST would need a hook in the form
    // (orders_intl.js); instead the POST carries no vehicle and
    // _wiOnPieceSaved joins it with ONE patch whose vehicle comes from a
    // fresh read of the lead — or leaves it on the shelf and says why. A
    // cancelled form or a refused POST therefore writes nothing at all.
    _wiStockOpenForm(pick.lot,{loadingDate:loadIso||undefined,deliveryDate:delIso||undefined,lockLoadingDate:!!loadIso,context:ctx});
    return;
  }
  const pc=pick.piece, pf=pc.fields||{};
  ctx.lotRec=OrdersStock.lotRecOfPiece(pf);
  ctx.prevGid=String(pf['Group ID']||'').trim();   // the groupage it leaves, if any (its places go, _wiStockApply)
  const day=toLocalDate(loadIso||''), dday=toLocalDate(delIso||'');
  const oid0=(row.orderIds&&row.orderIds[0])||row.orderId;   // v4 slot by ORDER (_wiSync)
  if(!day){ _wiSync('wi-sync-'+row.id,'err','Η εισαγωγή του φορτηγού δεν έχει ημέρα φόρτωσης — το κομμάτι δεν μπήκε',oid0); return; }
  // D1: 'Group ID' overwrites whatever group a truckless piece still carried.
  let patch={'Group ID':lock.groupId,'Truck':[truck],'Trailer':trailer?[trailer]:[],'Driver':driver?[driver]:[],
    'Loading DateTime':_wk3IsoOnDay(pf['Loading DateTime'],day),'Status':'Assigned'};
  if(dday) patch['Delivery DateTime']=_wk3IsoOnDay(pf['Delivery DateTime'],dday);
  patch=await _wiPlanPatch(pc.id,patch);
  // Lone lead (B-04): lock it first (the trigger walks piece → lead's Group ID
  // → export's round trip); a refused join below takes the lock back.
  if(lock.lockLead){
    const why=await _wiStockLockSure(lock.leadId,lock.groupId);
    if(why){
      const msg='Η σειρά της εισαγωγής ΔΕΝ γράφτηκε ('+why+') — το κομμάτι δεν μπήκε, δεν γράφτηκε τίποτα';
      _wiSync('wi-sync-'+row.id,'err',msg,oid0); reportError(msg,null); return;
    }
  }
  await _wiStockApply(row,pc.id,patch,ctx);
}
async function _wiStockJoinB(row,pick){
  const ef=_wiRecOf(row.orderIds[0])?.fields||{};
  const day=toLocalDate(ef['Delivery DateTime']||'');
  const ctx={rowId:row.id,kind:'B',expOid:row.orderIds[0],at:Date.now()};
  if(pick.lot){
    ctx.lotRec=pick.lot.id;
    // The export's delivery day is only a starting value — editable in the form.
    _wiStockOpenForm(pick.lot,{loadingDate:day||undefined,context:ctx});
    return;
  }
  const pc=pick.piece, pf=pc.fields||{};
  const cur=toLocalDate(pf['Loading DateTime']||'');
  // D1 (round 1): a truckless piece may still carry the Group ID of a group
  // it left (a deleted lead, Σ-04). The match (_wiSaveImportMatch) copies the
  // vehicle to the WHOLE GI group of the import, so that stale group would
  // drag its other members onto this truck — it is cleared first (null,
  // never '': see _wiGroupPatch).
  const staleGid=String(pf['Group ID']||'').trim();
  if(cur!==day||staleGid){
    // New loading day: the date chip's rule (_wk3IsoOnDay) and its downstream
    // sync. The delivery moves by the same days, so it never lands before
    // the loading.
    const patch={};
    if(cur!==day){
      patch['Loading DateTime']=_wk3IsoOnDay(pf['Loading DateTime'],day);
      const dcur=toLocalDate(pf['Delivery DateTime']||'');
      if(dcur&&cur){
        const delta=Math.round((new Date(day+'T12:00:00')-new Date(cur+'T12:00:00'))/864e5);
        patch['Delivery DateTime']=_wk3IsoOnDay(pf['Delivery DateTime'],_wk3AddDays(dcur,delta));
      }
    }
    if(staleGid) patch['Group ID']=null;
    const oid0=row.orderIds[0];   // v4 slot by ORDER (_wiSync)
    _wiSync('wi-sync-'+row.id,'pend',cur!==day?'Νέα ημέρα φόρτωσης κομματιού…':'Το κομμάτι βγαίνει από την παλιά ομάδα…',oid0);
    try{
      const res=await atSafePatch(TABLES.ORDERS,pc.id,patch);
      if(res?.conflict){ _wiSync('wi-sync-'+row.id,null,undefined,oid0); toast('Η εγγραφή άλλαξε από άλλον χρήστη — ανανέωση…','warn'); await renderWeeklyIntl(); return; }
      if(res?.error) throw new Error(res.error.message||res.error.type);
      const fresh=await atGetOne(TABLES.ORDERS,pc.id);
      if(toLocalDate(fresh?.fields?.['Loading DateTime']||'')!==day) throw new Error('η ανάγνωση πίσω δεν δείχνει τη νέα ημέρα');
      if(String(fresh?.fields?.['Group ID']||'').trim()) throw new Error('η ανάγνωση πίσω δείχνει ακόμη την παλιά ομάδα');
      if(staleGid) await _wiClearSeqOf([pc.id]);   // no group = no place in a load (16/11)
    }catch(e){
      // D2: a DB refusal is already on screen (core/api.js) — here only what
      // did not happen.
      const shown=!!(e&&(e._rule||e._noRetry));
      const msg='Το κομμάτι ΔΕΝ ταιριάστηκε — '+(cur!==day?'η ημέρα φόρτωσης δεν άλλαξε':'η παλιά ομάδα δεν καθαρίστηκε')+(shown?'':': '+String(e&&e.message||e));
      _wiSync('wi-sync-'+row.id,'err',shown?msg+' ('+String(e&&e.message||e)+')':msg,oid0); reportError(msg,e); return;
    }
    invalidateCache(TABLES.ORDERS);
    if(typeof syncOrderDownstream==='function') syncOrderDownstream(pc.id,{source:'intl',changedFields:Object.keys(patch),skipPA:true})
      .catch(e=>{ if(typeof logError==='function') logError(e,'weekly intl: stock piece date sync'); });
  }
  await _wiSaveImportMatch(row.id,pc.id);
  await renderWeeklyIntl();
}
// Server truth after a join: the piece points at its lot and, in Case A,
// carries the group's EXACT Group ID and the lead's truck. Returns what is
// wrong ('' = all right). Σ-07c (round 1): a Case A join without a truck is
// never «all right» — it was the green toast of a piece with no vehicle.
function _wiStockVerify(rec,ctx){
  const f=rec&&rec.fields; if(!f) return 'η ανάγνωση πίσω δεν επέστρεψε την παραγγελία';
  const miss=[];
  if(ctx.lotRec&&getLinkedId(f['Stock Lot'])!==ctx.lotRec) miss.push('δεν δείχνει στην παρτίδα');
  if(ctx.kind==='A'){
    if(String(f['Group ID']||'')!==ctx.groupId) miss.push('η ομάδα (Group ID) δεν γράφτηκε');
    if(!ctx.truck||getLinkedId(f['Truck'])!==ctx.truck) miss.push('το φορτηγό δεν γράφτηκε');
  }
  return miss.join(' · ');
}
async function _wiStockApply(row,pieceId,patch,ctx){
  const oid0=(row.orderIds&&row.orderIds[0])||row.orderId;   // v4 slot by ORDER (_wiSync)
  _wiSync('wi-sync-'+row.id,'pend','Ένταξη κομματιού στο φορτηγό…',oid0);
  const w=await _wiStockJoinWrite(pieceId,patch,ctx);
  if(!w.ok){
    // A lock written for this join only (lone lead, B-04) does not outlive it
    // — _wiStockLockUndo keeps it when the piece did land (it reads the group).
    const undo=ctx.lockLead?_wiLockUndoNote(await _wiStockLockUndo(ctx.leadId,ctx.groupId)):'';
    if(w.conflict&&w.found!==null){ _wiSync('wi-sync-'+row.id,null,undefined,oid0); toast('Η εγγραφή άλλαξε από άλλον χρήστη — ανανέωση…'+undo,'warn'); await renderWeeklyIntl(); return; }
    const e=w.err, shown=_wiShown(e), why=String((e&&e.message)||e);
    const msg=(w.found===null
      ?'Η ένταξη του κομματιού ΔΕΝ επιβεβαιώθηκε (η ανάγνωση απέτυχε) — έλεγξε τη λωρίδα ΑΠΟΘΕΜΑ και το φορτηγό'
      :'Το κομμάτι ΔΕΝ μπήκε στο φορτηγό — έμεινε στο απόθεμα')+(shown?'':': '+why)+undo;
    // The row's ⚠ keeps the reason for later (a tooltip, not a second toast).
    _wiSync('wi-sync-'+row.id,'err',shown?msg+' · '+why:msg,oid0); reportError(msg,e);
    // A designed refusal is already logged by _atRetry ('_atRetry 422 rule').
    if(!shown&&typeof logError==='function') logError(e instanceof Error?e:new Error(msg),'weekly intl: stock join');
    return;
  }
  _wiSync('wi-sync-'+row.id,'ok','Το κομμάτι μπήκε στο φορτηγό',oid0);
  // a piece that was in ANOTHER groupage left it: its places there go (16/11); the load it joins has none for it,
  // so its order falls back to the old rule with its «!» in the form — never an old place read as a new one
  if(ctx.prevGid&&!LoadGroup.sameLoad(ctx.prevGid,ctx.groupId)) await _wiClearSeqOf([pieceId]);
  invalidateCache(TABLES.ORDERS);
  if(typeof syncOrderDownstream==='function') syncOrderDownstream(pieceId,{source:'intl'})
    .catch(e=>{ if(typeof logError==='function') logError(e,'weekly intl: stock piece sync'); });
  if(typeof rtOnOrderSaved==='function') rtOnOrderSaved(ctx.leadId).catch(e=>console.warn('[wi stock] rt sync:',e&&e.message));
  toast('Το κομμάτι μπήκε στο φορτηγό ✓'+(w.lost?' (η απάντηση χάθηκε — επιβεβαιώθηκε στην ανάγνωση)':''));
  await renderWeeklyIntl();
}
function _wiStockOpenForm(lot,presets){
  if(typeof openIntlPieceCreate!=='function'){ reportError('Η φόρμα κομματιού δεν είναι διαθέσιμη — ανανέωσε τη σελίδα',null,'warn'); return; }
  window._wiPendingMatch=null;
  openIntlPieceCreate(lot,presets);
}
// Called by the piece form (orders_intl.js) ONLY after a successful create,
// before it closes and repaints this board. The truck's row is found by ORDER
// id (row ids are renumbered on every render). No time limit, unlike
// _wiConsumePendingMatch's 30 minutes: ctx travels inside THIS form's presets,
// so no other create can pick it up, and every step below re-checks the board
// or the server. Every way out that leaves the piece off its truck is SAID
// (principle 1): the form toasts «Order created ✓» right after, and a piece
// that silently stayed on the shelf is the lie that toast would tell.
window._wiOnPieceSaved=async function(newId,fields,ctx){
  if(!ctx||!ctx.kind||!newId) return;   // a piece without a truck (shelf «+ Κομμάτι»)
  // B-13: the form's create (an Undo = delete) and the writes below are one
  // join — the top-bar Undo must not take back half of it.
  try{ await _wiOnPieceSavedRun(newId,ctx); }finally{ _wiNoUndo(); }
};
async function _wiOnPieceSavedRun(newId,ctx){
  // noLog: a designed DB refusal is already logged by _atRetry under its own
  // prefix — a second line here would count it as an app error (AU-07).
  const loud=(msg,noLog)=>{
    if(typeof showErrorToast==='function') showErrorToast(msg,'error',12000); else reportError(msg,null);
    if(!noLog&&typeof logError==='function') logError(new Error(msg),'weekly intl: stock piece join');
  };
  const onBoard=typeof currentPage==='undefined'||currentPage==='weekly_intl';
  const row=!onBoard?null:ctx.expOid
    ? WINTL.rows.find(r=>r.type==='export'&&(r.orderIds||[]).includes(ctx.expOid))
    : WINTL.rows.find(r=>r.type==='import'&&(r.orderIds||[r.orderId]).includes(ctx.leadId));
  if(ctx.kind==='B'){
    // Case B joins HERE (its POST carried no truck): no board, no row or a
    // row that meanwhile got another import = the piece waits on the shelf.
    const why=!onBoard?'η σελίδα άλλαξε πριν την ένταξη':!row?'η γραμμή του φορτηγού δεν βρέθηκε'
      :row.importId?'η εξαγωγή απέκτησε στο μεταξύ άλλη εισαγωγή':'';
    if(why){ loud(`Το κομμάτι αποθηκεύτηκε ΧΩΡΙΣ φορτηγό (${why}) — μένει στη λωρίδα ΑΠΟΘΕΜΑ· Weekly Διεθνών → δεξί κλικ στο φορτηγό → «+ Κομμάτι από απόθεμα…»`); return; }
    await _wiSaveImportMatch(row.id,newId);
    return;
  }
  const shelfMsg=why=>`Το κομμάτι αποθηκεύτηκε ΧΩΡΙΣ φορτηγό (${why}) — μένει στη λωρίδα ΑΠΟΘΕΜΑ· Weekly Διεθνών → δεξί κλικ στο φορτηγό → «+ Κομμάτι από απόθεμα…»`;
  // v4 slot by ORDER (_wiSync): the form closes and repaints while this runs.
  const oid0=row?((row.orderIds&&row.orderIds[0])||row.orderId):null;
  const fail=(msg,noLog)=>{ if(row) _wiSync('wi-sync-'+row.id,'err',msg,oid0); loud(msg,noLog); };
  // Case A (lone lead AND group, Σ-01): the POST carried neither group nor
  // vehicle. The lead is read NOW, right before the join writes; the vehicle
  // comes from this read. Another truck, a lead that started moving or whose
  // group changed while the form was open = no join: the piece waits on the
  // shelf and the message says why.
  const lead=await _wiReadOrder(ctx.leadId);
  if(!lead||!lead.fields) return fail(shelfMsg('η εισαγωγή του φορτηγού δεν διαβάστηκε'));
  const lf=lead.fields, gNow=String(lf['Group ID']||'').trim();
  const changed=_wiStockLeadBad(lead,ctx.truck)
    ||(ctx.lockLead?(gNow?'Η εισαγωγή του φορτηγού μπήκε στο μεταξύ σε άλλη ομάδα':''):(gNow!==ctx.groupId?'Η ομάδα εισαγωγών του φορτηγού άλλαξε στο μεταξύ':''));
  if(changed) return fail(shelfMsg(changed.charAt(0).toLowerCase()+changed.slice(1)));
  const tr=getLinkedId(lf['Trailer'])||'', dr=getLinkedId(lf['Driver'])||'';
  const veh={'Group ID':ctx.groupId,'Truck':[ctx.truck],'Trailer':tr?[tr]:[],'Driver':dr?[dr]:[],'Status':'Assigned'};
  // Lone lead (B-04): lock it first, then put the piece on the truck — in
  // that order (_wiStockLockLead says why). Either step failing leaves the
  // piece on the shelf, the lead as it was, and says so.
  if(ctx.lockLead){
    const why=await _wiStockLockSure(ctx.leadId,ctx.groupId);
    if(why) return fail(shelfMsg('η σειρά της εισαγωγής του φορτηγού δεν γράφτηκε: '+why));
  }
  // A.5: the ONE join patch, read back (Σ-07a: a lost answer is decided by the
  // read, not assumed); A.6: the lead's round trip.
  const w=await _wiStockJoinWrite(newId,veh,ctx);
  if(!w.ok){
    const undo=ctx.lockLead?_wiLockUndoNote(await _wiStockLockUndo(ctx.leadId,ctx.groupId)):'';
    const e=w.err, shown=_wiShown(e), why=shown?'η βάση αρνήθηκε την ένταξη':String((e&&e.message)||e);
    return fail((w.found===null
      ?'Το κομμάτι αποθηκεύτηκε, αλλά η ένταξή του στο φορτηγό ΔΕΝ επιβεβαιώθηκε (η ανάγνωση απέτυχε) — έλεγξε τη λωρίδα ΑΠΟΘΕΜΑ και το φορτηγό'
      :shelfMsg(why))+undo,shown&&!!e._rule);
  }
  if(row) _wiSync('wi-sync-'+row.id,'ok','Το κομμάτι μπήκε στο φορτηγό'+(w.lost?' (η απάντηση χάθηκε — επιβεβαιώθηκε στην ανάγνωση)':''),oid0);
  if(typeof rtOnOrderSaved==='function') rtOnOrderSaved(ctx.leadId).catch(e=>console.warn('[wi stock] rt sync:',e&&e.message));
}

// 060 × stock (review round 3, 5/10): a relay is bound to its ORDER, and a
// piece that goes back to stock is still that order — so its local delivery
// stays, now on a piece with no truck («ίδιο» tractor = nobody's). The confirm
// says so before the click, the way the split panel does for a split parent;
// nothing is deleted on the dispatcher's behalf (the piece may go on another
// truck the same day), and the loose-piece line keeps «⇄ τοπ.». Plain text
// (confirmAction escapes). Relays that did not load are said, never «none».
function _wiRelayStockNote(oid){
  if(typeof Relay==='undefined') return '';
  if(WINTL.relay?.state!=='ok') return '\n\nΟι τοπικές παραδόσεις δεν φορτώθηκαν — έλεγξε αν το κομμάτι έχει τοπική πριν το επιστρέψεις.';
  const rel=Object.values(WINTL.relay.byOrder?.[oid]||{})[0];
  if(!rel) return '';
  const s=Relay.summary(rel,_wiRelayOrder(oid));
  return `\n\nΤο κομμάτι έχει ${s.kind==='relay_delivery'?'τοπική παράδοση':'τοπική φόρτωση'} (${s.driverName||'ΠΡΟΣ ΑΝΑΘΕΣΗ'} · ${Relay.fmtDay(s.day)}) — μένει δηλωμένη, χωρίς φορτηγό. Διάγραψέ την ή άλλαξέ την όταν το κομμάτι μπει ξανά σε φορτηγό.`;
}
// «Επιστροφή στο απόθεμα» (§6.6) — never a delete. Execution beats planning:
// a piece already In Transit/Delivered does not go back (re-read live first).
async function _wiStockReturn(rowId,orderId,isImportSide){
  if(!_wiStockOn()||!OrdersStock.canWrite()) return;
  if(await _wiExecutingLive(orderId)){ toast('Το κομμάτι είναι σε κίνηση — δεν επιστρέφει στο απόθεμα','warn'); return; }
  try{
    await _wiCancelGroupMember(rowId,orderId,isImportSide,
      {text:'Επιστροφή στο απόθεμα — το κομμάτι μένει χωρίς φορτηγό, με όλα του τα στοιχεία.'+_wiRelayStockNote(orderId),title:'Επιστροφή στο απόθεμα',label:'Επιστροφή',done:'Επέστρεψε στο απόθεμα ✓'});
  }finally{ _wiNoUndo(); }   // B-13: leg off + group off + vehicle off are one return
  _wiStockLoad();
}
async function _wiStockReturnLone(expRowId){
  if(!_wiStockOn()||!OrdersStock.canWrite()) return;
  const row=WINTL.rows.find(r=>r.id===expRowId); if(!row||!row.importId) return;
  const pid=row.importId, expOid=row.orderIds[0];
  if(await _wiExecutingLive(pid)){ toast('Το κομμάτι είναι σε κίνηση — δεν επιστρέφει στο απόθεμα','warn'); return; }
  if(!(await confirmAction('Επιστροφή στο απόθεμα — το κομμάτι μένει χωρίς φορτηγό, με όλα του τα στοιχεία.'+_wiRelayStockNote(pid),
    {title:'Επιστροφή στο απόθεμα',confirmLabel:'Επιστροφή'}))) return;
  let back=false;
  try{ back=await _wiStockReturnLoneRun(pid,expOid,expRowId); }
  finally{ _wiNoUndo(); }   // B-13: unmatch + leg off + vehicle off + group off are one return
  if(back) toast('Επέστρεψε στο απόθεμα ✓');   // C1-12: only when the read-back says so
  _wiStockLoad();
  await renderWeeklyIntl();
}
async function _wiStockReturnLoneRun(pid,expOid,expRowId){
  // Leg off the round trip first, vehicle second — _wiRemoveImport keeps that
  // order (_wiRtLeave) and keeps the vehicle of a member whose leg could not
  // leave (impact map 4/10 D-06; the rig proves the request order, D-23).
  if((await _wiRemoveImport(expRowId))===null) return false;   // T195: refused before any write
  // _wiRemoveImport empties the vehicle of the unmatched member; the board
  // does not take that on faith (αρχή 2) — both orders are read back.
  let exp=null,pc=null;
  try{ exp=await atGetOne(TABLES.ORDERS,expOid); pc=await atGetOne(TABLES.ORDERS,pid); }catch(e){}
  if(!exp||!pc){ reportError('Η επιστροφή δεν επιβεβαιώθηκε στην ανάγνωση — έλεγξε την παραγγελία',null); return false; }
  if(String(exp.fields?.['Matched Import ID']||'')===pid) return false; // the unmatch failed: its own ⚠ already says so
  const pf=pc.fields||{};
  const veh=f=>getLinkedId(f['Truck'])||getLinkedId(f['Trailer'])||getLinkedId(f['Driver']);
  // B-04: a one-member «GI-…|piece» (left by a lock written before a form
  // that was then cancelled) goes too — else the piece is never joinable
  // again. null, never '' (see _wiGroupPatch).
  const hasVeh=!!veh(pf), hasGid=!!String(pf['Group ID']||'').trim();
  if(!hasVeh&&!hasGid) return true;
  try{
    // A vehicle still on means _wiRemoveImport KEPT it (the piece started
    // moving, or its leg could not leave the round trip): cleared here only
    // after the leg is off — never the vehicle first (RT-1193, 30/9).
    if(hasVeh){
      if(await _wiExecutingLive(pid)) throw new Error('το κομμάτι ξεκίνησε στο μεταξύ — κρατά όχημα και γύρο');
      const leave=await _wiRtLeave(pid,{exportPgs:[Number(exp.fields?.['Order No'])].filter(Boolean)});   // T195
      if(!leave.ok) throw new Error(leave.msg+' — κρατά όχημα');
    }
    const patch=hasVeh?{'Truck':[],'Trailer':[],'Driver':[],'Status':'Pending'}:{};
    if(hasGid) patch['Group ID']=null;
    const res=await atSafePatch(TABLES.ORDERS,pid,patch);
    if(res?.error) throw new Error(res.error.message||res.error.type);
    const again=await atGetOne(TABLES.ORDERS,pid);
    if(veh(again?.fields||{})||String(again?.fields?.['Group ID']||'').trim()) throw new Error('η ανάγνωση πίσω δείχνει ακόμη όχημα ή ομάδα');
    if(hasGid) await _wiClearSeqOf([pid]);   // no group = no place in a load (16/11)
  }catch(e){
    // D2: a DB refusal's own sentence is already on screen — only the context here.
    reportError('Το ταίριασμα αφαιρέθηκε αλλά το κομμάτι ΔΕΝ επέστρεψε πλήρως στο απόθεμα'+(_wiShown(e)?'':': '+String((e&&e.message)||e))+' — έλεγξε χειροκίνητα',e);
    return false;
  }
  return true;
}

// Expose functions used from onclick/oninput/onfocus handlers
window.renderWeeklyIntl = renderWeeklyIntl;
window.WINTL = WINTL;
window._wiPrintWeek = _wiPrintWeek;
window._wiToggleGroup = _wiToggleGroup;
window._wiOpenPopover = _wiOpenPopover;
window._wiOpenImpPopover = _wiOpenImpPopover;
window._wiClosePopover = _wiClosePopover;
window._wiSaveFromPopover = _wiSaveFromPopover;
window._wiClear = _wiClear;
window._wiFullscreen = _wiFullscreen;
window._wiNewImport = _wiNewImport;
window._wiConsumePendingMatch = _wiConsumePendingMatch;
window._wiRemoveImport = _wiRemoveImport;
window._wiUnmatch = _wiUnmatch;
window._wiUnmatchRow = _wiUnmatchRow;
window._wiPrint = _wiPrint;
window._wiPrintImp = _wiPrintImp;

// Διόρθωση 1 (owner 25/8): το μενού κοινής χρήσης ΣΤΟ εικονίδιο της γραμμής —
// ένα βήμα, όχι μέσω preview. Delegated στο document: ο πίνακας ξαναχτίζεται
// σε κάθε αλλαγή εβδομάδας και per-element listeners θα χάνονταν σιωπηλά.
// Δεξί κλικ + long-press (ΟΧΙ διπλό: θα καθυστερούσε την εκτύπωση όλων κατά
// ~250ms αναμονής δεύτερου κλικ). Αριστερό κλικ: preview, ανέγγιχτο.
if (typeof shareMenuDelegate === 'function') {
  shareMenuDelegate(document, '.wk3-prt[data-shq]', (el) => {
    const q = el.dataset.shq;
    return {
      title: el.dataset.shtitle || 'PETRAS GROUP — Εντολή',
      fileName: el.dataset.shtitle,
      // Το περιεχόμενο έρχεται από το /print/pdf — ο ΙΔΙΟΣ παραγωγός με το
      // preview (αρχή 3): PDF ως έχει, κείμενο με &format=text (_waArr).
      pdfUrl: () => PROXY_URL + '/print/pdf?' + q,
      getText: async () => {
        const r = await fetch(PROXY_URL + '/print/pdf?' + q + '&format=text',
          { headers: { Authorization: 'Bearer ' + localStorage.getItem('tms_jwt'), ...(typeof tmsReqHeaders === 'function' ? tmsReqHeaders(typeof tmsNewAction === 'function' ? tmsNewAction() + '-1' : null) : {}) } });   // Level A id
        if (typeof tmsNoteResponse === 'function') tmsNoteResponse(r);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return await r.text();
      },
      onPrint: () => window.open('https://dimitrispetras21-del.github.io/PETRASGROUP-TMS/print.html?' + q, '_blank')
    };
  });
}
window._wiCtxClose = _wiCtxClose;
window._wiField = _wiField;
window._wiSdO = _wiSdO;
window._wiSdF = _wiSdF;
window._wiSdP = _wiSdP;
window._wiRepaintRow = _wiRepaintRow;
window._wiImpDragStart = _wiImpDragStart;
window._wiDragStart = _wiDragStart;
window._wiDropOnRow = _wiDropOnRow;
window._wiDropOnPanel = _wiDropOnPanel;
window._wiCtx = _wiCtx;
window._wiSplit = _wiSplit;
window._wiPrintGroup = _wiPrintGroup;
window._wiPrintImpGroup = _wiPrintImpGroup;
window._wiToggleDetails = _wiToggleDetails;
// Νέα παραγγελία από το εβδομαδιαίο — inline onclick, module σε IIFE
window._wiNewOrder = _wiNewOrder;
window._wiScan = _wiScan;
window._wiPreorder = _wiPreorder;
window._wiExportCSV = _wiExportCSV;
window._wiApplyFilter = _wiApplyFilter;
window._wk3Gaps = _wk3Gaps;
window._wiJumpFirstPendingExp = _wiJumpFirstPendingExp;
window._wi2Quick = _wi2Quick;
window._wi2Legend = _wi2Legend;
window._wi2PopWarn = _wi2PopWarn;
// Feedback dispatcher (19/5): drag import προς μέρα εκτός οθόνης απαιτούσε
// zoom-out — τώρα το φύλλο κυλάει μόνο του όταν το drag πλησιάζει τις άκρες.
document.addEventListener('dragover',function(e){
  if(!window._wiDragging) return;
  const sh=document.querySelector('.wk3-sheet'); if(!sh) return;
  const r=sh.getBoundingClientRect();
  if(e.clientY<r.top+70) sh.scrollTop-=16;
  else if(e.clientY>r.bottom-70) sh.scrollTop+=16;
});
window._wk3Edit = _wk3Edit;
window._wiImpCtx = _wiImpCtx;
window._wiMatchedImpCtx = _wiMatchedImpCtx;
window._wiRotAdd = _wiRotAdd;
window._wiRotUnlink = _wiRotUnlink;
window._wiPanelSplit = _wiPanelSplit;
window._wiSplitModeChange = _wiSplitModeChange;
window._wiDoSplit = _wiDoSplit;
window._wiRejoinLegs = _wiRejoinLegs;
window._wiSplitHeaderCtx = _wiSplitHeaderCtx;
window._wiPrintSplitAll = _wiPrintSplitAll;
window._wiPanelHandover = _wiPanelHandover;
window._wiDoHandoverChange = _wiDoHandoverChange;
// Flat menu + small anchored panel (owner 7/9 redesign)
window._wiPanelOpen = _wiPanelOpen;
window._wiPanelClose = _wiPanelClose;
window._wiAnchorFor = _wiAnchorFor;
window._wiPanelRota = _wiPanelRota;
window._wiPanelRotaFilter = _wiPanelRotaFilter;
window._wiPanelRotaGo = _wiPanelRotaGo;
window._wiPanelAssign = _wiPanelAssign;
window._wiMenuPrint = _wiMenuPrint;
// Item 16 (13/10): the row menu's «Αντιγραφή πινακίδων» (inline onclick).
window._wiCopyPlates = _wiCopyPlates;
window._wiPanelWeekShift = _wiPanelWeekShift;
window._wiLegCtx = _wiLegCtx;
window._wiPanelConfirmUnlink = _wiPanelConfirmUnlink;
window._wiRelayConfirmDel = _wiRelayConfirmDel;
window._wk3PickDate = _wk3PickDate;
// Αναδιπλούμενα εθνικά πάνελ (owner 10/8) — ανεξάρτητα, με μνήμη ανά χρήστη
function _wk3FeedTog(side){
  const k='tms_wk3_'+side, off=localStorage.getItem(k)!=='0';
  localStorage.setItem(k, off?'0':'1');
  const el=document.querySelector('.wk3');
  if(el){ el.classList.toggle(side==='fl'?'fl-off':'fr-off', off); el.classList.toggle(side==='fl'?'fl-on':'fr-on', !off); }
  if(_wiV2Active()) WIV2.feedTog(side);
}
window._wk3FeedTog = _wk3FeedTog;
window._wiImpShift = _wiImpShift;
window._wiImpJoin = _wiImpJoin;
window._wiImpDragEnd = _wiImpDragEnd;
window._wiRelayOpen = _wiRelayOpen;
window._wiRelayCtx = _wiRelayCtx;
window._wiRelayGrpToggle = _wiRelayGrpToggle; window._wiRelayGrpCtx = _wiRelayGrpCtx;
window._wiRelayDel = _wiRelayDel;
window._wiRelayReload = _wiRelayReload;
window._wiSegCtx = _wiSegCtx;
window._wi2SegToggle = _wi2SegToggle;   // «+N» tile (inline onclick)
window._wiCancelGroupMember = _wiCancelGroupMember;
window._wiSegDrop = _wiSegDrop;
window._wiGroupForm = _wiGroupForm;
window._wiGroupOpen = _wiGroupOpen;
// Stock lots Φ1 (inline handlers of the shelf, panels and menus)
window._wiStockLoad = _wiStockLoad;
window._wiShelfFit = _wiShelfFit;
window._wiShelfWheel = _wiShelfWheel;
window._wiStockLotOpen = _wiStockLotOpen;
window._wiStockLotsOpen = _wiStockLotsOpen;
window._wiStockOpenLotOrder = _wiStockOpenLotOrder;
window._wiStockLooseOpen = _wiStockLooseOpen;
window._wiStockLotOfRow = _wiStockLotOfRow;
window._wiStockOpenPiece = _wiStockOpenPiece;
window._wiStockDelPiece = _wiStockDelPiece;
window._wiStockClose = _wiStockClose;
window._wiStockNewLoose = _wiStockNewLoose;
window._wiStockPanel = _wiStockPanel;
window._wiStockPick = _wiStockPick;
window._wiStockReturn = _wiStockReturn;
window._wiStockReturnLone = _wiStockReturnLone;

function _wiExportCSV() {
  const allOrders = [...WINTL.data.exports, ...WINTL.data.imports];
  if (!allOrders.length) { toast('Δεν υπάρχουν δεδομένα για εξαγωγή', 'error'); return; }
  // «Απόθεμα» (impact map 4/10 B-25/PR-11): the lot carries 33p into the
  // warehouse and its pieces carry the SAME pallets out (5+15+13) — two real
  // movements, but a column sum in Excel counted 66 for 33 with nothing to
  // tell them apart. «Παρτίδα #N» / «Κομμάτι #N» share N (order_no = id, the
  // number a piece's «Stock Lot Order No» carries), so the sheet can filter.
  const rows = [['Order No','Direction','Client','Loading','Delivery','Load Date','Del Date','Pallets','Truck','Trailer','Driver','Partner','Status','Απόθεμα']];
  allOrders.forEach(r => { const f = r.fields;
    const stock = _wiIsLot(f) ? 'Παρτίδα ' + OrdersCommon.numLabel(r) : _wiIsPiece(f) ? 'Κομμάτι ' + OrdersStock.lotNumLabel(f) : '';
    const trk = WINTL.data.trucks.find(t => t.id === ((f['Truck']||[])[0]))?.label || '';
    const trl = WINTL.data.trailers.find(t => t.id === ((f['Trailer']||[])[0]))?.label || '';
    const drv = WINTL.data.drivers.find(d => d.id === ((f['Driver']||[])[0]))?.label || '';
    const prt = WINTL.data.partners.find(p => p.id === ((f['Partner']||[])[0]))?.label || '';
    const assigned = !!(trk || prt);
    // 'Order No', not 'Order Number': no such label on the facade (CLAUDE.md
    // name trap) — the first column was blank on every row.
    rows.push([f['Order No']||'', f['Direction']||'',
      typeof getClientName==='function' ? getClientName((f['Client']||[])[0]) : '',
      f['Loading Summary']||'', f['Delivery Summary']||'',
      f['Loading DateTime']||'', f['Delivery DateTime']||'', ('Total Pallets' in f)?f['Total Pallets']:'',
      trk, trl, drv, prt, assigned?'Assigned':'Unassigned', stock,
    ]); });
  const csv = rows.map(r => r.map(c => `"${String(csvSafeCell(c)).replace(/"/g,'""')}"`).join(',')).join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `weekly_intl_W${WINTL.week}_${localToday()}.csv`; a.click(); URL.revokeObjectURL(a.href);
  toast('Το CSV εξήχθη ✓');
}

// ── v4 seam: the ONE list of what the v4 board may call (TECH_DESIGN §a.6) ──
// v4 (modules/weekly_intl_v2.js, modules/wi4_actions.js) reaches this module
// only through this object, never through window._wi* directly, so there is
// one place to keep in sync (principle 3). Every entry is a DIRECT reference:
// tests/wi4-contract.test.js reads each identifier's arity against the frozen
// stub (tests/wi4-contract.stub.js); a wrapper would hide a signature change.
// Frozen: v4 cannot replace an old function under the old board.
window.WI_INTERNAL = Object.freeze({
  // State and data
  WINTL, renderWeeklyIntl, buildRows: _wiBuildRows, boardImpRows: _wiBoardImpRows,
  pendingExps: _wiPendingExps, jumpFirstPendingExp: _wiJumpFirstPendingExp, gaps: _wk3Gaps,
  paintMetrics: _wiPaintMetrics, crossWeekIncoming: _wiCrossWeekIncoming,
  moreStops: _wk3MoreStops, css: _WI2_CSS,
  // Reading helpers (logic, no v1 markup)
  currentWeek: _wiCurrentWeek, weekStart: _wiWeekStart, weekRange: _wiWeekRange,
  weekLabel: _wiWeekLabel, todayIdx: _wiTodayIdx,
  fmt: _wiFmt, raw: _wiRaw, clean: _wiClean, stFlags: _wk3StFlags, vsCd: _wk3VsCd,
  arr: _wk3Arr, locs: _wk3Locs, split: _wi2Split, flatLocName: _wiFlatLocName,
  placeStr: _wiPlaceStr, clientName: _wiClientName, grpOrder: _wiGrpOrder,
  giSortRecs: _wiGiSortRecs, sameDayConflict: _wiSameDayConflict, busy: _wk3Busy,
  weekOf: _wiWeekOf, relayIdsOfRow: _wiRelayIdsOfRow, legPidsOfRow: _wiLegPidsOfRow,
  impIdsOf: _wiImpIdsOf, relayById: _wiRelayById, relayTip: _wiRelayTip,
  relayOrder: _wiRelayOrder, impGroupRowOf: _wiImpGroupRowOf, recOf: _wiRecOf,
  isPiece: _wiIsPiece, isLot: _wiIsLot, lotHeld: _wiLotHeld, stockOn: _wiStockOn,
  stockSkip: _wiStockSkip, shelved: _wiShelved, loose: _wiLoose, pieceIn: _wiPieceIn,
  lotState: _wiLotState, shelfLots: _wiShelfLots, looseLate: _wiLooseLate,
  shelfHas: _wiShelfHas, apBadge: _wiApBadge, lotBadge: _wiLotBadge, apTip: _wiApTip,
  stockGapLink: _wiStockGapLink,
  // Assignment and dates
  openPopover: _wiOpenPopover, openImpPopover: _wiOpenImpPopover,
  closePopover: _wiClosePopover, saveFromPopover: _wiSaveFromPopover, clear: _wiClear, asgDrop: _wiAsgDrop,
  dateWrite: _wiDateWrite, pickDate: _wk3PickDate,
  // Drag and drop
  dropOnRow: _wiDropOnRow, dropImport: _wiDropImport, impDragStart: _wiImpDragStart,
  impDragEnd: _wiImpDragEnd, dragImpId: _wiDragImpId, segDrop: _wiSegDrop,
  // Matching and groups
  saveImportMatch: _wiSaveImportMatch, unmatch: _wiUnmatch, unmatchRow: _wiUnmatchRow,
  newImport: _wiNewImport, impJoin: _wiImpJoin, cancelGroupMember: _wiCancelGroupMember,
  toggleGroup: _wiToggleGroup, groupOpen: _wiGroupOpen, rotUnlink: _wiRotUnlink,
  // Order form
  edit: _wk3Edit,
  // Print and export
  print: _wiPrint, printImp: _wiPrintImp, printGroup: _wiPrintGroup,
  printImpGroup: _wiPrintImpGroup, menuPrint: _wiMenuPrint, printWeek: _wiPrintWeek,
  exportCSV: _wiExportCSV, fullscreen: _wiFullscreen,
  // Relays
  relayOpen: _wiRelayOpen, relayGrpToggle: _wiRelayGrpToggle, relayReload: _wiRelayReload,
  // Stock
  stockLoad: _wiStockLoad, stockPrime: _wiStockPrime, stockLotsOpen: _wiStockLotsOpen,
  stockLotOpen: _wiStockLotOpen, stockLooseOpen: _wiStockLooseOpen,
  stockOpenPiece: _wiStockOpenPiece, shelfInner: _wiShelfInner, shelfFit: _wiShelfFit,
  shelfWheel: _wiShelfWheel,
  // Creation
  newOrder: _wiNewOrder, scan: _wiScan, preorder: _wiPreorder,
  // Menus (blockReadOnly: the gate that exists today, called where the old
  // openers call it and nowhere else — no new role gates)
  ctxClose: _wiCtxClose, ctxShow: _wiCtxShow, leaveFs: _wiLeaveFs, anchorFor: _wiAnchorFor,
  blockReadOnly: _wiBlockReadOnly,
  // Menu item builders (§a.5)
  ctxItems: _wiCtxItems, impCtxItems: _wiImpCtxItems, segCtxItems: _wiSegCtxItems,
  preCtxItems: _wiPreCtxItems, lotCtxItems: _wiLotCtxItems, legCtxItems: _wiLegCtxItems,
  relayCtxItems: _wiRelayCtxItems, splitHeaderCtxItems: _wiSplitHeaderCtxItems,
  // Sync state
  sync: _wiSync, expectOpt: _wiExpectOpt
});

})();
