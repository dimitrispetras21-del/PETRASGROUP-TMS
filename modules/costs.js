// ═══════════════════════════════════════════════════════════════
// COSTS Φ1 — TRIP PnL (owner-only) + manual Round Trip + quick cost add
// Data: Worker /costs/* (JWT) — see docs/COSTS_ARCHITECTURE.md
// ═══════════════════════════════════════════════════════════════

// driver_pay / cash_m: gone since 5/9/2026 — driver money is entered in the
// ledger (Μισθοδοσία Οδηγών) and read back here. Offering them in this
// dropdown again would recreate the second source of truth the ledger removed.
const CT_CATEGORY_LABELS = {
  // fuel/reefer_fuel labels updated 13/9 (owner, fuel-collection-program spec
  // §2.Β point 4: «Καύσιμα φορτηγού» / «Καύσιμα θαλάμου») — one label pair,
  // read by modules/expenses.js and this file's own TRIP PnL modal alike.
  fuel: 'Καύσιμα φορτηγού', reefer_fuel: 'Καύσιμα θαλάμου', tolls: 'Διόδια', dkv: 'DKV κάρτα',
  adblue: 'AdBlue', spedition: 'Spedition',
  accommodation: 'Διαμονή', ferry_train: 'Ferry/Τρένα', fines: 'Πρόστιμα',
  // w11 θέμα 1 (owner 21/9): «Έξοδα αναμόρφωσης» = a CATEGORY (the 19/9 flag
  // proposal was rejected) — an expense without a valid document, which the
  // accountant restates for tax; counts in the trip total like any line.
  restatement: 'Αναμόρφωση',
  partner_rate: 'Κόμιστρο συνεργάτη', fixed_alloc: 'Πάγια (Tier-2)', other: 'Λοιπά'
};

const _ct = { pnl: [], rts: {}, lookups: null, veh: 'ALL', scope: 'ALL', group: 'trip', openRt: null,
  // Φ4 partner pallet gate (docs/PALLETS_ARCHITECTURE.md §4.2): rt_id → gate record from /costs/pallet-gate.
  palletGate: {}, palletGateFailed: false,
  // Εμπλουτισμός διαδρομής (v3 κάρτες): pg order_id → ORDERS record + rec → pg,
  // με τη γέφυρα /pallets/gate — ίδιο μοτίβο με το _plvEnrich του Pallet Ledger.
  orderByPg: null, pgByRec: {}, ordersAll: null, enrichFail: false,
  // Ομαδοποίηση κατά εβδομάδα πλανισμού (round 2, 8/9): weekOpen[key] ρητά
  // ορισμένο μόνο αφού ο χρήστης κλικάρει μια κεφαλίδα — βλ. ctWeekIsOpen για
  // το default (τρέχουσα + προηγούμενη ανοιχτές). weekOrderIdx ξαναγράφεται σε
  // κάθε render από ctGroupedTripsHtml ώστε το toggle να ξέρει τη θέση της
  // εβδομάδας στη ΤΡΕΧΟΥΣΑ λίστα (μετά τα φίλτρα οχήματος/scope).
  weekOpen: {}, weekOrderIdx: {} };

async function ctFetch(path, opts = {}) {
  const jwt = localStorage.getItem('tms_jwt');
  const _rq = (typeof tmsNewAction === 'function' ? tmsNewAction() : null);   // Level A: one id per action
  // Same rule as the facade (core/api.js _atRetry, 5/10 storm): once a 401 has
  // ended the session, no /costs request is sent and none is logged.
  const _write = (opts.method || 'GET') !== 'GET';   // F36: the login window's «πάτα ξανά Αποθήκευση»
  if (typeof tmsSessionGone === 'function' && tmsSessionGone()) throw tmsSessionRefuse(_rq, _write);
  let res;
  try {
    res = await fetch(PROXY_URL + path, {
      method: opts.method || 'GET',
      headers: { 'Content-Type': 'application/json', ...(jwt ? { Authorization: 'Bearer ' + jwt } : {}), ...(typeof tmsReqHeaders === 'function' ? tmsReqHeaders(_rq ? _rq + '-1' : null) : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined
    });
  } catch (e) {
    // "Failed to fetch" is the browser's wording for a dead network; to the
    // owner it reads as a code bug. Translated once, here, so every caller's
    // error card and alert says what actually happened.
    throw new Error('δεν υπήρξε απάντηση από τον διακομιστή (δίκτυο ή διακομιστής εκτός)');
  }
  if (typeof tmsNoteResponse === 'function') tmsNoteResponse(res);
  // Every Worker 401 outside /auth/login means «no valid token» (worker/src:
  // `if (!caller) return jsonError("Unauthorized", 401)`): the session is over
  // for /costs exactly as for the facade.
  if (res.status === 401 && typeof tmsSessionExpired === 'function') throw tmsSessionExpired('costs ' + String(path).split('?')[0], _rq, _write);
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // Status + body travel with the error so a caller can say more than the
    // one-line reason (the DKV import's 409 carries who/when — spec §5).
    const err = new Error((data && data.error) || ('HTTP ' + res.status));
    err.status = res.status;
    err.data = data;
    err._req = _rq;                            // Level A: the id reaches /app-errors if a caller logs it
    throw err;
  }
  // 200 με μη-JSON σώμα (edge error page, λάθος proxy) ΔΕΝ είναι «κενή βάση» —
  // χωρίς αυτό, το onboarding «δεν έχει γραφτεί τίποτα» θα έκρυβε το σφάλμα.
  if (data === null) throw new Error('Μη αναγνώσιμη απάντηση διακομιστή');
  return data;
}
// Ζημιές πάντα σε παρένθεση, παντού — κάρτα, ανάπτυγμα, ομαδοποιήσεις. Το
// σκέτο ctEur δίνει «€-620» (μείον ΜΕΤΑ το €) που διαβάζεται σαν τυπογραφικό.
const ctEurP = n => (Number(n) < 0 ? '(' + ctEur(-n).replace('€', '') + ' €)' : ctEur(n));
const ctEur = n => '€' + Math.round(Number(n) || 0).toLocaleString('el-GR');
const ctEsc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

// Το rec-id δεν υπάρχει στη βάση: το κατασκευάζει ο Worker για να μοιάζει με το
// Airtable API. Ο χρήστης δεν μπορεί να το αναζητήσει, να το γράψει, ούτε να το
// δει σε κανένα χαρτί — ήταν οδηγία «φτιάξε RT για αυτό» χωρίς τρόπο να βρεθεί.
// Μετρήθηκε 28/8: 2 από 4 εκτελεσμένες παραγγελίες ΔΕΝ έχουν Reference, άρα η
// εφεδρεία δεν ήταν σπάνια περίπτωση — ήταν η μισή οθόνη. Πέφτουμε σε πελάτη +
// ημερομηνία, που υπάρχουν και τα δύο και αναζητούνται στο Weekly.
function ctOrderLabel(r) {
  const f = r.fields || {};
  const ref = String(f['Reference'] || '').trim();
  if (ref && ref !== '-') return ctEsc(ref);
  const who = typeof fhClientName === 'function' ? (fhClientName(f['Client']) || '') : '';
  const day = String(f['Loading DateTime'] || '').slice(0, 10).split('-').reverse().join('/');
  return ctEsc([who, day].filter(Boolean).join(' · ') || 'χωρίς κωδικό');
}


// Πλανιστική εβδομάδα Σάββατο→Παρασκευή — η ΙΔΙΑ σύμβαση με το
// modules/weekly_intl.js (_wiWeekStart/_wiCurrentWeek, owner 10/8): ο αριθμός
// εβδομάδας είναι το παλιό WEEKNUM Κυριακής-αρχής υπολογισμένο πάνω στην
// Κυριακή αμέσως μετά το Σάββατο-αρχή — έτσι το ίδιο ημερολογιακό Σάββατο
// παίρνει τον ΙΔΙΟ αριθμό εβδομάδας στο Weekly International. Αναπαράγεται
// εδώ αντί να καλεί το _wiWeekNumOf/_wiWeekStart απευθείας: εκείνα είναι
// ιδιωτικά helpers (πρόθεμα _wi) του modules/weekly_intl.js, όχι δημόσιο API —
// ένα module κόστους δεν πρέπει να εξαρτάται από την εσωτερική υλοποίηση ενός
// άσχετου module. Ζει εδώ (όχι στο modules/expenses.js) γιατί το costs.js
// φορτώνει ΠΡΩΤΟ (app.html) και τα δύο module χρειάζονται την ίδια εβδομάδα
// (αρχή 3: δύο πηγές αλήθειας σημαίνει καμία) — modules/expenses.js την
// ξαναχρησιμοποιεί, ακριβώς όπως ήδη κάνει με το CT_CATEGORY_LABELS.
const CT_MONTHS = ['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μαι', 'Ιουν', 'Ιουλ', 'Αυγ', 'Σεπ', 'Οκτ', 'Νοε', 'Δεκ'];
function ctWeekOf(dateStr) {
  if (!dateStr) return null;
  const d = new Date(String(dateStr).slice(0, 10) + 'T12:00:00'); // noon: no DST-edge day shift
  if (isNaN(d.getTime())) return null;
  const dow = d.getDay(); // 0=Κυρ..6=Σαβ
  const diffToSat = (dow + 1) % 7; // Σαβ:6→0, Κυρ:0→1, Δευ:1→2 … Παρ:5→6
  const start = new Date(d); start.setDate(d.getDate() - diffToSat);
  const end = new Date(start); end.setDate(start.getDate() + 6);
  const sunAfterStart = new Date(start); sunAfterStart.setDate(start.getDate() + 1);
  const y = sunAfterStart.getFullYear(), jan1 = new Date(y, 0, 1);
  const week = Math.ceil(((sunAfterStart - jan1) / 86400000 + jan1.getDay() + 1) / 7);
  const iso = dt => dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
  const sD = start.getDate(), sM = CT_MONTHS[start.getMonth()], eD = end.getDate(), eM = CT_MONTHS[end.getMonth()];
  const range = sM === eM ? `${sD}–${eD} ${sM}` : `${sD} ${sM} – ${eD} ${eM}`;
  return { start: iso(start), end: iso(end), week, label: `Εβδ. ${week} · ${range}` };
}

function ctTruckName(id) { const t = (_ct.lookups?.trucks || []).find(x => x.id === id); return t ? t.license_plate : (id ? '#' + id : '—'); }
function ctDriverName(id) { const d = (_ct.lookups?.drivers || []).find(x => x.id === id); return d ? d.full_name : ''; }
function ctPartnerName(id) { const p = (_ct.lookups?.partners || []).find(x => x.id === id); return p ? p.company_name : (id ? '#' + id : '—'); }

// MarginBadge (Figma 7:85): πράσινο σήμα ΜΟΝΟ σε πραγματικό θετικό margin —
// αρνητικό μένει γυμνό κόκκινο κείμενο (το πράσινο κουτί γύρω από ζημιά θα
// έλεγε «όλα καλά»), άγνωστο μένει παύλα.
function ctPill(m) {
  if (m == null) return '<span class="ct-mgn dim">—</span>';
  if (m < 0) return `<span class="ct-mgn neg ct-mono">−${Math.abs(Number(m)).toFixed(1)}%</span>`;
  // 0% δεν είναι κέρδος — ουδέτερο, όχι πράσινο (υπάρχει live: RT-1005,
  // κόμιστρο partner = έσοδο, break-even).
  if (Number(m) === 0) return '<span class="ct-mgn ct-mono">0.0%</span>';
  return `<span class="ct-mbadge ct-mono">${Number(m).toFixed(1)}%</span>`;
}
// Ταυτότητα οχήματος στην κεφαλίδα (Figma 7:6): σκέτο κείμενο δίπλα στον
// κωδικό, όχι chip — η διάκριση OWNED/PARTNER γίνεται με τη λέξη.
// Vocabulary is the owner's (DESIGN.md ΜΕΡΟΣ Ε, 4/9): «ΣΥΝ.» + company name
// for a partner, «ΙΔ.» + plate + driver for own fleet — never the generic
// word «Partner», which names a category, not the company the dispatcher calls.
// The type (Εθνικό/Διεθνές/Μικτό) is its own field next to the dates since
// 4/10 (ctKind), so the old « · ΕΘΝΙΚΟ» suffix left the vehicle chip.
function ctChip(t) {
  if (t.trip_type === 'PARTNER') return `<span class="plate">ΣΥΝ. ${ctEsc(ctPartnerName(t.partner_id))}</span>`;
  const drv = ctDriverName(t.driver_id);
  return `<span class="plate">ΙΔ. ${ctEsc(ctTruckName(t.truck_id))}${drv ? ' · ' + ctEsc(drv) : ''}</span>`;
}

// ── Τύπος δρομολογίου (owner 4/10/2026: «καθε RT εθνικων δημιουργει πλεον PnL
// ... θελω σε ξεχωριστο πεδιο-εθνικων/διεθνων») ─────────────────────────────
// Migration 034 gives national loads their own RTs (scope 'NATL') OR attaches a
// Veroia Switch national leg to the international RT of the same truck, and
// appends revenue_intl / revenue_natl to ct_v_rt_pnl (revenue = intl + natl).
// An international RT that carries such a leg earns on both sides; calling it
// «Διεθνές» would put national revenue in the international subtotal, calling
// it «Εθνικό» the reverse. So it is its own type, «Μικτό», and its revenue is
// shown split in two columns. Its COSTS are NOT split: fuel, tolls, driver and
// wear belong to one physical trip and any allocation key would be invented —
// the whole RT counts once, in the «Μικτά» row.
// Rule: an RT carrying ANY revenue of the kind other than its scope → MIX;
// otherwise its own scope. Not «both shares > 0»: the 034 view moves the VS
// transfer (x_export 850 / x_import 650) from the order to the national leg
// even while the order's price is still empty (the owner fills prices later),
// so an unpriced VS RT reads revenue_intl = −850, revenue_natl = +850 — and a
// price of exactly 850 reads revenue_intl = 0. Both are mixed trips (review
// 2d169480); «> 0 && > 0» filed them under «Διεθνή» with −€850 international.
const CT_KIND_LABEL = { INTL: 'Διεθνές', NATL: 'Εθνικό', MIX: 'Μικτό' };
const CT_KIND_PLURAL = { INTL: 'Διεθνή', NATL: 'Εθνικά', MIX: 'Μικτά' };
// A row without the two columns (Worker/view older than 034) is NOT a row with
// zero national revenue — the split is unknown and the page says so.
function ctHasSplit(t) { return t.revenue_intl != null && t.revenue_natl != null; }
function ctKind(t) {
  const own = t.scope === 'NATL' ? 'NATL' : 'INTL';
  if (ctHasSplit(t)) {
    const other = own === 'NATL' ? Number(t.revenue_intl) : Number(t.revenue_natl);
    if (other !== 0) return 'MIX';
  }
  // F1/F4: an international cycle whose national order has no revenue yet (no price, or no share) carries a
  // national part all the same: revenue_natl 0 there is «missing», not «none»
  if (own === 'INTL' && ctRevMissing(t)) return 'MIX';
  return own;
}
// Λεξιλόγιο κατάστασης (owner review 24/8) — δύο ανεξάρτητα σήματα: η ΕΚΤΕΛΕΣΗ
// εδώ, τα ΚΟΣΤΗ στο pill «κόστη ελλιπή». Ο feeder γεννά RT μόνο όταν η μεταφορά
// όντως εκτελείται, άρα planned + legs = «Σε εξέλιξη», όχι «Σχεδιασμένο» (αυτό
// μένει για χειροκίνητα RT χωρίς δεμένα φορτία). closed ≠ complete (κλειδωμένο
// 24/8: το κλεισμένο δέχεται κόστη) — το «Ολοκληρώθηκε» μιλά για τη μεταφορά
// (πνεύμα Delivered του ενιαίου λεξιλογίου), το «Οριστικό» για τα λογιστικά.
function ctStatusBadge(t) {
  const legs = ((_ct.rts[t.id] || {}).ct_rt_legs || []).length;
  const [lbl, cls] =
    t.status === 'cancelled' ? ['Άκυρο', 'ct-b-canc'] :
    t.status === 'complete' ? ['Οριστικό', 'ct-b-final'] :
    t.status === 'closed' ? ['Ολοκληρώθηκε', 'ct-b-done'] :
    (legs || t.status === 'in_progress') ? ['Σε εξέλιξη', 'ct-b-run'] :
    ['Σχεδιασμένο', 'ct-b-pend'];
  return `<span class="ct-badge ${cls}">${lbl}</span>`;
}

// ── page ─────────────────────────────────────────────────────────
async function renderTripPnl() {
  const c = document.getElementById('content');
  if (typeof ROLE !== 'undefined' && ROLE !== 'owner') {
    c.innerHTML = `<div class="page-header"><div><div class="page-title">TRIP PnL</div></div></div>
      <div style="background:var(--surface-card);border:1px solid var(--border);border-radius:6px;padding:32px;text-align:center;color:var(--text-mid)">
      Η κερδοφορία ανά δρομολόγιο είναι ορατή μόνο στον ιδιοκτήτη.</div>`;
    return;
  }
  c.innerHTML = ctStyles() + `
    <div class="page-header">
      <div style="font-size:14px">
        <div class="page-title">TRIP PnL <span class="ct-rolechip">Μόνο ιδιοκτήτης</span></div>
        <div class="page-sub">Κερδοφορία ανά δρομολόγιο (RT) · έσοδα αυτόματα από τα φορτία · κόστη καθαρό + ΦΠΑ χωριστά</div>
      </div>
      <div style="display:flex;gap:8px;align-items:center;font-size:14px">
        <button class="ct-btn ct-navy" onclick="ctOpenSettings()">Ρυθμίσεις</button>
        <button class="ct-btn ct-primary" onclick="ctOpenRtModal()">+ Νέο δρομολόγιο (RT)</button>
      </div>
    </div>
    <div id="ctLede"></div>
    <div class="ct-toolbar" id="ctToolbar2">
      <div class="ct-seg" id="ctScopeSeg">
        <button data-s="ALL" class="active" onclick="ctSetScope('ALL')">Όλα</button>
        <button data-s="INTL" onclick="ctSetScope('INTL')">Διεθνή</button>
        <button data-s="NATL" onclick="ctSetScope('NATL')">Εθνικά</button>
        <button data-s="MIX" onclick="ctSetScope('MIX')">Μικτά</button>
      </div>
      <span class="ct-vr"></span>
      <select id="ctVehSel" data-fh-search onchange="ctSetVeh(this.value)"><option value="ALL">Όλος ο στόλος</option></select>
      <select id="ctGroup" onchange="_ct.group=this.value;ctRenderList()">
        <option value="trip">Δρομολόγια</option>
        <option value="truck">Ανά φορτηγό / συνεργάτη</option>
        <option value="driver">Ανά Οδηγό</option>
        <option value="week">Ανά Εβδομάδα</option>
      </select>
      <span class="ct-vr"></span>
      <span class="ct-sorthint" id="ctSortHint">Ταξινόμηση: Έσοδα ↓</span>
      <span style="flex:1"></span>
      <button class="ct-btn" onclick="ctReload()">Ανανέωση</button>
    </div>
    <div id="ctRecon"></div>
    <div id="ctList"></div>
    <div class="ct-overlay" id="ctOverlay" onclick="ctCloseAll()"></div>
    <div class="ct-panel" id="ctPanel"></div>
    <div class="ct-modal" id="ctModal"></div>`;
  await ctReload();
}

// Per-RT re-read for a capped /costs/lines batch (see ctReload). Six at a
// time — 128 RTs on 4/10/2026. Any failed read makes cost completeness
// UNKNOWN for the page (linesFailed: its own banner, no margins), never
// «χωρίς κόστος»: the batch result is kept and nothing is guessed from it.
async function ctLinesPerRt() {
  const ids = (_ct.pnl || []).map(t => t.id);
  const byRt = {}; let failed = false, capped = false;
  for (let i = 0; i < ids.length; i += 6) {
    await Promise.all(ids.slice(i, i + 6).map(id =>
      ctFetch('/costs/lines?rt_id=' + encodeURIComponent(id)).then(r => {
        const recs = r.records || [];
        if (recs.length >= 300) capped = true;
        if (recs.length) byRt[id] = recs;
      }, e => { console.warn('[costs] lines rt ' + id + ' failed', e.message); failed = true; })));
  }
  // linesCapped off on failure: the «όριο 300 → ίσως ψευδώς χωρίς κόστη»
  // banner would contradict the cards, which say «άγνωστη», not «χωρίς κόστη».
  if (failed) { _ct.linesFailed = true; _ct.linesCapped = false; return; }
  _ct.linesByRt = byRt; _ct.linesCapped = capped;
}

// Page size 999, not 1000: the Worker asks PostgREST for limit+1 rows to
// know whether another page exists, and PostgREST cuts every answer at 1000
// (db-max-rows). A 1000 page never got its probe row and answered
// next_offset null with lines left — silent truncation at 1000 (reviewer
// NO_GO on 0142e44d). 999 reads correctly from that Worker too, so the
// order of the two deploys does not matter.
const CT_LINES_PAGE = 999;

// Paging Worker (deploy/worker-local-relay, 4/10/2026): its answer
// ALWAYS carries next_offset — the next page's offset, or null on the last.
// Pages are followed to null. A failed page, a page WITHOUT next_offset (the
// Worker rolled back mid-read) or an offset that does not move forward makes
// completeness UNKNOWN (linesFailed), never «χωρίς κόστος» from a partial
// read. So does a FULL page (≥ CT_LINES_PAGE records) that says «last»:
// that is exactly what a Worker whose probe row was cut returns, and it
// cannot be told apart from «exactly 999 left». The price is a rare false
// «άγνωστη πληρότητα» when the lines left are exactly a full page — loud,
// gone with the next line or reload — instead of a silent cut.
// A line seen twice (a row inserted between two calls shifts the window by
// one) is kept once, or its RT's card would list it twice. A line DELETED
// between two calls can be skipped for that read (offset paging is no
// snapshot); nothing detects it, the next reload reads correctly.
async function ctLinesPaged(first) {
  const seen = new Set(), byRt = {};
  const add = recs => (recs || []).forEach(l => {
    if (seen.has(l.id)) return;
    seen.add(l.id);
    if (l.rt_id) (byRt[l.rt_id] = byRt[l.rt_id] || []).push(l);
  });
  const fullLast = r => r.next_offset === null && (r.records || []).length >= CT_LINES_PAGE;
  add(first.records);
  let next = first.next_offset, pages = 1, failed = fullLast(first);
  while (!failed && next !== null) {
    // 50 pages × 999 lines, far above the base (805 on 4/10/2026): reaching
    // it means a Worker that never says «last page», not a big base.
    if (!Number.isInteger(next) || ++pages > 50) { failed = true; break; }
    const r = await ctFetch('/costs/lines?limit=' + CT_LINES_PAGE + '&offset=' + next)
      .catch(e => { console.warn('[costs] lines page ' + next + ' failed', e.message); return null; });
    if (!r || !('next_offset' in r) || (r.next_offset !== null && !(r.next_offset > next))) { failed = true; break; }
    add(r.records);
    if (fullLast(r)) { failed = true; break; }
    next = r.next_offset;
  }
  _ct.linesByRt = byRt;
  if (failed) _ct.linesFailed = true;
}

async function ctReload() {
  const list = document.getElementById('ctList');
  if (list) list.innerHTML = '<div class="ct-empty">Φόρτωση…</div>';
  // Reset ΟΛΩΝ των σημαιών αποτυχίας ανά φόρτωση — μια παλιά αποτυχία δεν
  // πρέπει να στοιχειώνει την επόμενη επιτυχία (εύρημα review 24/8).
  _ct.palletGateFailed = false; _ct.linesFailed = false;
  _ct.linesCapped = false; _ct.rtsCapped = false; _ct.pnlCut = null;
  _ct.loadFailed = false; _ct.loadError = ''; _ct.pnlStoredAt = null;
  try {
    // Φ4: pallet-gate failure must NOT take down the whole PnL page — a
    // missing auxiliary "is the sheet in?" signal is far less bad than the
    // owner losing the entire PnL list because one extra endpoint 404'd
    // (the gate views were only just added — 007_pallets_gates.sql — and may
    // not be live in every environment yet). .catch() isolates it from the
    // Promise.all so /costs/pnl and /costs/rt still load normally.
    const [pnl, rts, lookups, palletGate, lines] = await Promise.all([
      ctFetch('/costs/pnl'), ctFetch('/costs/rt'), _ct.lookups ? Promise.resolve({ cached: true }) : ctFetch('/costs/lookups'),
      ctFetch('/costs/pallet-gate').catch(e => { console.warn('[costs] pallet-gate failed', e.message); _ct.palletGateFailed = true; return { records: [] }; }),
      // Μία κλήση για ΟΛΕΣ τις γραμμές κόστους — τροφοδοτεί το cost-complete
      // και τη «σκάλα» χωρίς N+1 αιτήματα ανά δρομολόγιο. ?limit=999
      // (CT_LINES_PAGE — γιατί όχι 1000, εκεί): ο Worker με σελιδοποίηση δίνει
      // ως 999 + next_offset (→ ctLinesPaged)· ο παλιός αγνοεί την παράμετρο
      // και δίνει 300 χωρίς next_offset (→ ctLinesPerRt).
      // Αποτυχία εδώ = η πληρότητα κοστών γίνεται ΑΓΝΩΣΤΗ, όχι «μηδέν» —
      // η σημαία τη μετατρέπει σε ορατό μήνυμα αντί για ψευδή «κόστη ελλιπή».
      ctFetch('/costs/lines?limit=' + CT_LINES_PAGE).catch(e => { console.warn('[costs] lines failed', e.message); _ct.linesFailed = true; return { records: [] }; })
    ]);
    _ct.pnl = pnl.records || [];
    _ct.pnlCut = ctPnlCut(pnl);
    // T259: the list may come from the stored copy (refreshed every 5 minutes); «live» and a Worker before T259 leave it null
    _ct.pnlStoredAt = pnl.source === 'stored' && pnl.stored_at ? pnl.stored_at : null;
    // An empty list the count says is not empty is a failed read, never the «waiting for the first RT» onboarding.
    if (!_ct.pnl.length && _ct.pnlCut) throw new Error(`το P&L ήρθε κενό ενώ υπάρχουν ${_ct.pnlCut.total} δρομολόγια`);
    _ct.splitMissing = _ct.pnl.some(t => !ctHasSplit(t));
    _ct.rts = {}; (rts.records || []).forEach(r => { _ct.rts[r.id] = r; });
    if (!lookups.cached) _ct.lookups = lookups;
    _ct.palletGate = {}; (palletGate.records || []).forEach(g => { _ct.palletGate[g.rt_id] = g; });
    _ct.linesByRt = {}; (lines.records || []).forEach(l => { if (l.rt_id) (_ct.linesByRt[l.rt_id] = _ct.linesByRt[l.rt_id] || []).push(l); });
    // Ανίχνευση σιωπηλού κοψίματος του Worker (review 24/8): 300 γραμμές /
    // 200 rts είναι τα server-side όρια — αν τα πιάσαμε, παλαιότερα RT θα
    // εμφανίζονταν ψευδώς «χωρίς κόστη»/«χωρίς σκέλη». Λέγεται φωναχτά.
    // The live /costs/rt reads up to 999 and says «truncated» (code review 9/11: «>= 200» showed «only the 200 newest»
    // on every load past 200 RTs, and missed a real cut); the 200 test stays only for a Worker that does not say it.
    _ct.rtsCapped = rts.truncated === undefined ? (rts.records || []).length >= 200 : rts.truncated === true;
    // Feature-detected, not assumed: the paging Worker deploys only after
    // 057+060, and a rollback brings the old one back — the page must read
    // correctly from either, whichever is live at the moment it loads.
    if ('next_offset' in lines) {
      await ctLinesPaged(lines);
    } else {
      _ct.linesCapped = (lines.records || []).length >= 300;
      // The old Worker stops at 300 lines (newest first) with no offset.
      // Measured 4/10/2026: 641 lines carry an rt_id, so 26 of the 128 RTs
      // read «χωρίς κόστος» in front of the owner while their costs were in
      // the base (principle 2). A full batch is therefore re-read per RT with
      // ?rt_id= (the drill-down panel's call, already live) — complete by RT
      // instead of cut by date.
      if (_ct.linesCapped) await ctLinesPerRt();
    }
    // Η διαδρομή με ονόματα είναι ρητό αίτημα owner (24/8) — ο εμπλουτισμός
    // τρέχει ΠΡΙΝ το render ώστε οι κάρτες να βγουν κατευθείαν πλήρεις· αν
    // αποτύχει, οι κάρτες βγαίνουν με ποσά + ορατή σημείωση, ποτέ κενές.
    await ctEnrich();
    await ctStockLoad();
    ctRenderSummary(); ctRenderVehBar(); ctRenderList();
    ctRecon();
  } catch (e) {
    // Ορατό σφάλμα με επανάληψη — ποτέ κενή/μισή σελίδα (αρχή 1). Η σημαία
    // σφραγίζει το σφάλμα: ένα κλικ σε φίλτρο ΔΕΝ το αντικαθιστά με το
    // onboarding «δεν έχει γραφτεί τίποτα» (ψεύτικο κενό — review 24/8).
    _ct.loadFailed = true; _ct.loadError = e.message;
    // One /app-errors row per failed load (principle 1): until 3/12 a failed load reached only the Worker's own log,
    // so how often owners met it was unknown (ops T233/T234: 0 rows ever from #costs). logError writes an error
    // object once and skips a request refused because the session had already ended.
    if (typeof logError === 'function') logError(e, 'costs load');
    if (list) list.innerHTML = ctErrorCard();
    const ld = document.getElementById('ctLede'); if (ld) ld.innerHTML = '';
    const rc = document.getElementById('ctRecon'); if (rc) rc.innerHTML = '';
    const tb = document.getElementById('ctToolbar2'); if (tb) tb.style.display = 'none';
  }
}
// The P&L reads every RT (owner 8/11: no cap, «θέλω να έχω πρόσβαση σε όλα»): the Worker pages the view to the exact
// count and answers truncated + total. «truncated» is a failed read, not a limit: the RTs it missed are missing from
// the totals too, so the note sits on the banner. The old Worker stops at 300 RTs and does not say it, so 300 without
// «truncated» is read as cut: drop that branch once every answer carries «truncated» (and no rollback is near).
function ctPnlCut(res) {
  const n = (res.records || []).length;
  if (res.truncated === undefined) return n >= 300 ? { n, total: null } : null;
  return res.truncated ? { n, total: res.total } : null;
}
function ctPnlCutNote(cut) {
  if (!cut) return '';
  // The old Worker's cut (no total) is a fixed limit a reload cannot clear: say that, not «try again».
  const txt = cut.total != null
    ? `Η ανάγνωση δεν ολοκληρώθηκε: φορτώθηκαν ${cut.n} από ${cut.total} δρομολόγια. Τα υπόλοιπα λείπουν από τη λίστα ΚΑΙ από τα σύνολα (έσοδα, κόστη, καθαρό). Δοκίμασε «Ανανέωση».`
    // «ίσως»: 300 is also what exactly 300 RTs look like, the old Worker cannot tell them apart
    : `Φορτώθηκαν μόνο ${cut.n} δρομολόγια: ο Worker που τρέχει κόβει στα 300, οπότε ίσως λείπουν δρομολόγια από τη λίστα ΚΑΙ από τα σύνολα (έσοδα, κόστη, καθαρό).`;
  return `<div class="ct-note ct-nwarn" id="ctPnlCut">${icon('warning', 13)} ${txt}</div>`;
}
// T259 (ValueDriven 14/12/2026): the list reads a copy of ct_v_rt_pnl that pg_cron refreshes every 5 minutes, so right
// after a save the P&L figures can trail the cost lines by up to 5 minutes. The page says when they were computed and
// says it again after each save, instead of letting old figures read as new. Empty when the list was read live.
function ctPnlTime() {
  return _ct.pnlStoredAt ? new Date(_ct.pnlStoredAt).toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : '';
}
function ctPnlAgeNote() {
  const t = ctPnlTime();
  return t ? `<div class="ct-note" id="ctPnlAge">Τα ποσά P&L υπολογίστηκαν στις ${t} και ανανεώνονται κάθε 5 λεπτά.</div>` : '';
}
function ctErrorCard() {
  return `<div class="ct-empty ct-fail">Τα /costs/* δεν απάντησαν: <b>${ctEsc(_ct.loadError)}</b><br>
    <span style="font-size:12px">Τα νούμερα ΔΕΝ είναι μηδέν — απλώς δεν φορτώθηκαν.</span><br>
    <button class="ct-btn" style="margin-top:12px" onclick="ctReload()">Δοκίμασε ξανά</button></div>`;
}

// ── Εμπλουτισμός διαδρομής (v3): pg id → πλήρες ORDERS record ─────────────
// Ίδια γέφυρα με το _plvEnrich του Pallet Ledger: όλα τα recs της (cached)
// λίστας ORDERS → /pallets/gate σε παρτίδες των 250 → χάρτης pg↔rec. Τα
// ονόματα πελατών λύνονται σε παρτίδες (fhBatchResolveClients), ΟΧΙ Ν+1.
async function ctEnrich() {
  _ct.orderByPg = null; _ct.pgByRec = {}; _ct.ordersAll = null; _ct.enrichFail = false;
  try {
    // Χωρίς αυτό, σε σκληρό reload οι κάρτες ζωγραφίζονται ΠΡΙΝ γεμίσει το
    // cache τοποθεσιών και κάθε προορισμός βγαίνει «—» (race, μετρήθηκε 24/8).
    // Το preloadReferenceData είναι deduped — αν έχει ήδη τρέξει, είναι no-op.
    if (typeof preloadReferenceData === 'function') await preloadReferenceData();
    const orders = await atGetAll(TABLES.ORDERS, {}, true);
    const byRec = {}; orders.forEach(o => { byRec[o.id] = o; });
    const recs = Object.keys(byRec);
    const m = {};
    for (let i = 0; i < recs.length; i += 250) {
      const g = await ctFetch('/pallets/gate?order_recs=' + recs.slice(i, i + 250).join(','));
      (g.records || []).forEach(r => {
        if (byRec[r.order_rec]) { m[r.order_id] = byRec[r.order_rec]; _ct.pgByRec[r.order_rec] = r.order_id; }
      });
    }
    _ct.orderByPg = m; _ct.ordersAll = orders;
    // Μόνο οι πελάτες των legs — λίγοι· χωρίς αυτό το fhClientName δείχνει
    // ουρά rec id αντί για όνομα (το «#1314» πρόβλημα της λίστας πελατών).
    const clientIds = new Set();
    Object.values(_ct.rts).forEach(rt => (rt.ct_rt_legs || []).forEach(l => {
      const o = l.order_id != null && m[l.order_id];
      const c = o && Array.isArray(o.fields['Client']) ? o.fields['Client'][0] : null;
      if (c) clientIds.add(c);
    }));
    if (clientIds.size && typeof fhBatchResolveClients === 'function') await fhBatchResolveClients([...clientIds]);
  } catch (e) {
    console.warn('[costs] enrich failed:', e && e.message);
    _ct.orderByPg = {}; _ct.enrichFail = true;
  }
}

// ── Stock lots Φ1 (057, Ε1; impact map 4/10 E-15 / D-11 / D-12) ────────────
// After 057 the RT revenue (ct_v_rt_revenue) is NOT the order prices for a
// stock lot: the lot's leg earns the warehouse partner's rate (its partner RT
// → margin 0) and each piece's leg earns its pallet share of the lot's net.
// The card's «οι τιμές των σκελών αθροίζουν …» check summed order Prices, so
// every lot RT read «ανεξήγητη διαφορά €(net)» and a piece leg printed «—»
// while its RT revenue held the allocation. The amounts come from
// GET /costs/stock-lots (owner only, like this page) — the DB's own numbers,
// nothing recomputed here. Read only when a card carries a lot or a piece
// (never before 057 + the stock Worker: the labels do not exist then, so no
// request is made and the page is today's). A failed read is said per leg
// and the sum check is skipped — unknown is not «ανεξήγητη διαφορά».
// The leg orders come from ctEnrich's ORDERS read, which has no fields[] —
// 'Own Stock Lot' / 'Stock Lot' / 'Stock Lot Order No' are in it.
async function ctStockLoad() {
  _ct.stock = null; _ct.stockFailed = false;
  if (!_ct.orderByPg) return;
  const isStock = o => o && (OrdersStock.isLot(o.fields) || OrdersStock.isPiece(o.fields));
  const any = Object.values(_ct.rts).some(rt => (rt.ct_rt_legs || []).some(l => l.order_id != null && isStock(_ct.orderByPg[l.order_id])));
  if (!any) return;
  try {
    const r = await ctFetch('/costs/stock-lots');
    const lots = {}, pieces = {};
    (r.lots || []).forEach(m => { lots[m.lot_rec] = m; });
    (r.pieces || []).forEach(p => { pieces[p.piece_rec] = p; });
    _ct.stock = { lots, pieces };
  } catch (e) {
    console.warn('[costs] stock-lots failed', e && e.message);
    _ct.stockFailed = true;
  }
}
// The leg's revenue under 057, mirroring ct_v_rt_revenue: { amount (shown),
// sum (what goes into the card's legs check), note, unread }; null for an
// ordinary order. allocation_status ≠ 'ok' (no price / no charge at all) =
// the DB's fallback: the whole price stays on the lot's leg, pieces earn 0.
function ctStockLeg(o) {
  const f = o.fields;
  const isLot = OrdersStock.isLot(f);
  if (!isLot && !OrdersStock.isPiece(f)) return null;
  const num = isLot ? (f['Order No'] ? '#' + f['Order No'] : '—') : OrdersStock.lotNumLabel(f);
  const unread = { amount: null, sum: 0, unread: true, note: `παρτίδα ${num} — ο επιμερισμός δεν διαβάστηκε` };
  if (_ct.stockFailed || !_ct.stock) return unread;
  // 'no_charge' (round 2 #1, owner 4/10) replaced 'no_intake_cost': neither a
  // partner rate nor a «Χρέωση αποθήκης» on the lot. 'no_partner_rate' (round
  // 3, SQL S1): an assignment WITHOUT a rate, not «no assignment».
  const why = { no_price: 'χωρίς τιμή', no_charge: 'χωρίς χρέωση αποθήκης', no_partner_rate: 'λείπει το κόμιστρο συνεργάτη', no_pallets: 'χωρίς παλέτες' };
  if (isLot) {
    const m = _ct.stock.lots[OrdersStock.lotRecOfLot(f)];
    if (!m) return unread;
    if (m.allocation_status !== 'ok') {
      // 0 € = no price (owner 13/10): shown as «—» like a missing one, via the
      // one shared rule, so this card never disagrees with the orders pages.
      const p = OrdersCommon.hasPrice(f) ? Number(f['Price']) : null;
      return { amount: p, sum: p || 0, note: `παρτίδα ${num} — χωρίς επιμερισμό (${why[m.allocation_status] || m.allocation_status}): όλο το έσοδο εδώ` };
    }
    // Left out of the legs sum (the lot's price is not this RT's revenue).
    // Round 1 O11 (critic-5 S5-10): ≤ 6 words in the amounts line, the why
    // in the tooltip. Round 2 #1 (owner 4/10): the RT that carried the lot
    // INTO the warehouse earns partner_cost (stock_v_rt_amounts =
    // coalesce(partner_cost, 0)). Its name is now «κόμιστρο συνεργάτη», the
    // word every partner RT uses: «κόστος αποθήκης» would collide with the
    // separate «Χρέωση αποθήκης» that the owner enters on the lot.
    // Our own truck (no assignment → partner_cost NULL) earns 0 — an owner
    // decision («μόνο τα κομμάτια»), not a gap: the warehouse charge and the
    // net are carried by the pieces' RTs. partner_cost is NULL too when a
    // partner carried it but no rate was entered (review P3 4/10): the
    // wording follows the order's own Partner, never claims «δικό μας»
    // for a partner trip. The amount is 0 either way (the DB's coalesce).
    // Critic-5 S5-05: ≤ 6 words like the partner line — «δικό μας φορτηγό»
    // is already the card's header, the reason is in the title.
    if (m.partner_cost == null) {
      const own = !f['Is Partner Trip'] && !getLinkedId(f['Partner']);
      return { amount: 0, sum: 0, note: `παρτίδα ${num} · ${own ? 'μόνο τα κομμάτια' : 'χωρίς κόμιστρο'}`,
        title: own ? 'Το σκέλος που πήγε την παρτίδα στην αποθήκη με δικό μας φορτηγό δεν έχει έσοδο· το καθαρό της παρτίδας μοιράζεται στα κομμάτια'
          : 'Συνεργάτης χωρίς καταχωρημένο κόμιστρο: το σκέλος μετρά 0 μέχρι να μπει η ανάθεση· το καθαρό της παρτίδας μοιράζεται στα κομμάτια' };
    }
    return { amount: Number(m.partner_cost), sum: 0, note: `παρτίδα ${num} · κόμιστρο συνεργάτη`,
      title: 'Το έσοδο του σκέλους της παρτίδας = το κόμιστρο του συνεργάτη· το καθαρό της παρτίδας μοιράζεται στα κομμάτια' };
  }
  const a = _ct.stock.pieces[o.id];
  if (!a) return unread;
  if (a.amount == null) return { amount: null, sum: 0, note: `από παρτίδα ${num} — χωρίς επιμερισμό: έσοδο 0` };
  return { amount: Number(a.amount), sum: Number(a.amount), note: `από παρτίδα ${num}` };
}

// ── Cost-complete v1: έχει η γραμμή έστω μία καταχωρημένη γραμμή κόστους; ──
// Χωρίς αυτό, δρομολόγιο με έσοδα και 0 κόστη θα έδειχνε «περιθώριο 100%» —
// χειρότερο κι από το €0: το 100% μοιάζει με είδηση (εύρημα 24/8, αρχή 1).
function ctCostInfo(t) {
  const n = (_ct.linesByRt && _ct.linesByRt[t.id] ? _ct.linesByRt[t.id].length : 0);
  return { n, complete: n > 0 };
}
// F1/F4 (owner 28/10, 080): a v5 cycle that carries a national order whose price is not written yet (or whose share
// cannot be told: several shipments with unknown pallets) has a revenue that LACKS that order —
// ct_v_rt_pnl.v5_revenue_missing. Its revenue is a floor, never complete: like a missing cost, net and margin are «—».
// The key is absent before 080 (the view had no such column): then nothing can be missing.
function ctRevMissing(t) { return t.v5_revenue_missing === true; }
// Two causes, one flag: no price, or a price that cannot be shared (pallets unknown) — the words name both
const CT_REV_MISSING = 'εθνικό έσοδο που λείπει';
const CT_REV_MISSING_WHY = 'εθνική παραγγελία χωρίς τιμή, ή με άγνωστες παλέτες ώστε να μη μοιράζεται η τιμή της';
const CT_REV_MISSING_FIX = 'Γράψε την τιμή ή τις παλέτες από το Εβδομαδιαίο Εθνικών (Καρτέλα παραγγελίας → Επεξεργασία).';
function ctVehOk(t) {
  return _ct.veh === 'ALL' || (_ct.veh === 'PARTNERS' ? t.trip_type === 'PARTNER' : t.truck_id === _ct.veh);
}
// _ct.scope holds the TYPE filter (ALL/INTL/NATL/MIX, ctKind) since 4/10 — a
// mixed RT is neither «Διεθνή» nor «Εθνικά», so filtering on raw scope would
// have listed it under «Διεθνή» while the subtotals put it under «Μικτά».
function ctVisible() {
  return _ct.pnl.filter(t => (_ct.scope === 'ALL' || ctKind(t) === _ct.scope) && ctVehOk(t));
}

// Subtotals per type (owner 4/10). Same rules as the StakeBanner below, so the
// two blocks never disagree: revenue sums every RT; costs sum every RT and say
// how many have costs entered; net and margin only when EVERY RT of the row has
// costs (an unwritten cost as €0 would read as profit — DESIGN.md rule 3).
// Base = vehicle filter only, so all three types stay visible whatever type
// filter is active; the «Σύνολο» row is what «Όλα» shows in the banner.
function ctKindTotals(list) {
  const s = k => list.reduce((a, t) => a + Number(t[k] || 0), 0);
  const n = list.length, rev = s('revenue'), gross = s('cost_gross');
  const withCosts = list.filter(t => ctCostInfo(t).complete).length;
  const revMissing = list.filter(ctRevMissing).length;
  const complete = !_ct.linesFailed && n > 0 && withCosts === n && revMissing === 0;
  return { n, rev, ri: s('revenue_intl'), rn: s('revenue_natl'), gross, withCosts, revMissing, complete,
    p: rev - gross, mg: rev ? (rev - gross) / rev * 100 : null };
}
function ctKindTableHtml() {
  const base = _ct.pnl.filter(ctVehOk);
  const split = !_ct.splitMissing;
  const row = (label, k, tot) => {
    const d = '<span style="color:var(--text-dim)">—</span>';
    const e = (v, ok) => ok ? ctEur(v) : d;
    const has = tot.n > 0;
    // the «n/n» scope says how many have COSTS; a revenue that lacks an order says so beside the revenue
    const costQ = has && tot.withCosts < tot.n && !_ct.linesFailed ? ` <span class="ct-eqq">${tot.withCosts}/${tot.n}</span>` : '';
    return `<tr data-kind="${k}"${k === 'TOTAL' ? ' class="ct-ktot"' : ''}><td>${label}</td>
      <td class="ct-num ct-mono" data-c="n">${tot.n}</td>
      <td class="ct-num ct-mono" data-c="ri">${e(tot.ri, has && split)}</td>
      <td class="ct-num ct-mono" data-c="rn">${e(tot.rn, has && split)}</td>
      <td class="ct-num ct-mono" data-c="rev">${e(tot.rev, has)}${tot.revMissing ? ` <span class="ct-eqq" title="${tot.revMissing} δρομολόγια: ${CT_REV_MISSING_WHY}">+ ${tot.revMissing} ${CT_REV_MISSING}</span>` : ''}</td>
      <td class="ct-num ct-mono" data-c="cost">${e(tot.gross, has)}${costQ}</td>
      <td class="ct-num ct-mono" data-c="net"${tot.complete && tot.p < 0 ? ' style="color:var(--danger)"' : ''}>${tot.complete ? ctEurP(tot.p) : d}</td>
      <td class="ct-num ct-mono" data-c="mg">${tot.complete && tot.mg != null ? tot.mg.toFixed(1) + '%' : d}</td></tr>`;
  };
  const body = ['INTL', 'NATL', 'MIX'].map(k => row(CT_KIND_PLURAL[k], k, ctKindTotals(base.filter(t => ctKind(t) === k)))).join('');
  const note = split
    ? 'Μικτό = διεθνές δρομολόγιο που κουβαλά και εθνικό σκέλος (Veroia Switch): τα έσοδά του χωρίζονται στις δύο στήλες, τα κόστη του ΔΕΝ μοιράζονται — μετρά ολόκληρο στη γραμμή «Μικτά». Καθαρό και περιθώριο μόνο όταν όλα τα δρομολόγια της γραμμής έχουν κόστη.'
    : 'Ο διαχωρισμός εσόδων διεθνή/εθνικά δεν ήρθε από τον διακομιστή (στήλες revenue_intl / revenue_natl) — ο τύπος κρίνεται μόνο από το πεδίο του δρομολογίου και κανένα δρομολόγιο δεν φαίνεται ως Μικτό.';
  return `<table class="ct-tbl ct-ktbl" id="ctKindTbl"><thead><tr><th>Τύπος</th><th class="ct-num">Δρομολόγια</th>
    <th class="ct-num">Έσοδα διεθνή</th><th class="ct-num">Έσοδα εθνικά</th><th class="ct-num">Έσοδα</th>
    <th class="ct-num">Κόστη</th><th class="ct-num">Καθαρό</th><th class="ct-num">Περιθώριο</th></tr></thead>
    <tbody>${body}</tbody><tfoot>${row('Σύνολο', 'TOTAL', ctKindTotals(base))}</tfoot></table>
    <div class="ct-knote${split ? '' : ' ct-nwarn ct-note'}" id="ctKindNote">${note}</div>`;
}

// StakeBanner (Figma 6:31, owner 28/8 — αντικατέστησε το navy lede + το
// 5-στηλο KPI strip): ΕΝΑ λευκό μπλοκ που λέει το διακύβευμα («N από M χωρίς
// κόστος» + «€X έσοδα σε αναμονή») και ΜΙΑ εξίσωση ΕΣΟΔΑ − ΚΟΣΤΗ = ΚΑΘΑΡΟ.
// Το ΚΑΘΑΡΟ υπακούει στην πύλη cost-complete: όσο λείπουν κόστη είναι παύλα —
// το άγραφο κόστος ως €0 θα διαβαζόταν σαν καθαρό κέρδος (DESIGN.md κανόνας 3).
function ctRenderSummary() {
  const lede = document.getElementById('ctLede');
  const tb = document.getElementById('ctToolbar2');
  // Κενή βάση: η κενή κατάσταση (στο ctRenderList) είναι ΟΛΗ η σελίδα —
  // καμία κάρτα, κανένα «€0» που μοιάζει με μέτρηση.
  if (!_ct.pnl.length) { lede.innerHTML = ''; if (tb) tb.style.display = 'none'; return; }
  if (tb) tb.style.display = '';
  const V = ctVisible();
  const rev = V.reduce((a, t) => a + Number(t.revenue || 0), 0);
  const gross = V.reduce((a, t) => a + Number(t.cost_gross || 0), 0);
  const net = V.reduce((a, t) => a + Number(t.cost_net || 0), 0);
  const incomplete = V.filter(t => !ctCostInfo(t).complete);
  const losses = V.filter(t => ctCostInfo(t).complete && Number(t.profit_worst) < 0);
  const revMiss = V.filter(ctRevMissing);
  // Έσοδα «σε αναμονή» = των δρομολογίων χωρίς κόστη: αυτό είναι το διακύβευμα,
  // όχι διακόσμηση — όσο μένουν ακοστολόγητα, το καθαρό τους είναι άγνωστο.
  const pendingRev = incomplete.reduce((a, t) => a + Number(t.revenue || 0), 0);
  // Τα ΚΟΣΤΗ αθροίζουν μόνο όσα δρομολόγια έχουν καταχωρημένα κόστη, ενώ τα
  // ΕΣΟΔΑ αθροίζουν όλα. Χωρίς το εύρος δίπλα στο ποσό, «€65.024 − €900» καλεί
  // το μάτι να αφαιρέσει και να διαβάσει κέρδος €64.124 που δεν υπάρχει.
  const withCosts = V.length - incomplete.length;
  const costScope = V.length > 0 && incomplete.length === 0 ? '' :
    `<span class="ct-eqq">${withCosts}/${V.length}</span>`;
  let title, stake = '', netVal, foot;
  if (_ct.linesFailed) {
    title = 'Οι γραμμές κόστους δεν φόρτωσαν — άγνωστη πληρότητα';
    netVal = '<b class="nv dim">—</b>';
    foot = 'Τα ΚΟΣΤΗ είναι τα καταχωρημένα στη βάση· αν είναι πλήρη δεν είναι γνωστό όσο οι γραμμές δεν φορτώνουν. Δοκίμασε «Ανανέωση».';
  } else if (incomplete.length || !V.length) {
    title = `${incomplete.length} από ${V.length} δρομολόγια χωρίς καταχωρημένο κόστος`;
    stake = `<span class="stake ct-mono">${ctEur(pendingRev)} έσοδα σε αναμονή</span>`
      + (revMiss.length ? ` <span class="stake">· ${revMiss.length} με ${CT_REV_MISSING}</span>` : '');
    netVal = '<b class="nv dim">—</b>';
    foot = 'Το περιθώριο κέρδους δεν υπολογίζεται μέχρι να καταχωρηθούν τα κόστη. Τα δρομολόγια ταξινομούνται κατά έσοδα φθίνοντα.';
  } else if (revMiss.length) {
    title = `${revMiss.length} από ${V.length} δρομολόγια με ${CT_REV_MISSING}`;
    stake = `<span class="stake">τα έσοδα είναι ελάχιστο, όχι σύνολο</span>`;
    netVal = '<b class="nv dim">—</b>';
    foot = `Μια ${CT_REV_MISSING_WHY} δεν δίνει ακόμη έσοδο: το καθαρό δεν υπολογίζεται μέχρι να γραφτούν. ${CT_REV_MISSING_FIX}`;
  } else {
    const p = rev - gross;
    title = losses.length
      ? `${V.length} δρομολόγια με πλήρη κόστη — ${losses.length} ζημιογόν${losses.length === 1 ? 'ο' : 'α'}`
      : 'Όλα τα δρομολόγια με καταχωρημένα κόστη';
    // Πράσινο ΜΟΝΟ σε πραγματικό θετικό καθαρό — ποτέ σε παύλα ή μηδέν.
    netVal = `<b class="nv ct-mono${p < 0 ? ' neg' : p > 0 ? ' pos' : ''}">${ctEurP(p)}</b>`;
    foot = `Περιθώριο ${rev ? (p / rev * 100).toFixed(1) + '%' : '—'} με ΦΠΑ · ${rev ? ((rev - net) / rev * 100).toFixed(1) + '%' : '—'} χωρίς. Τα δρομολόγια ταξινομούνται κατά έσοδα φθίνοντα.`;
  }
  lede.innerHTML = ctPnlCutNote(_ct.pnlCut) + ctPnlAgeNote() + `<div class="ct-stake">
    <div class="ct-stop"><span class="t">${title}</span>${stake}</div>
    <div class="ct-eq">
      <span class="ct-eqi"><span class="l">Έσοδα</span><b class="nv ct-mono">${ctEur(rev)}</b></span>
      <span class="op">−</span>
      <span class="ct-eqi"><span class="l">Κόστη</span><b class="nv ct-mono">${ctEur(gross)}</b>${costScope}</span>
      <span class="op">=</span>
      <span class="ct-eqi"><span class="l">Καθαρό</span>${netVal}</span>
    </div>
    <div class="ct-sfoot">${foot}</div></div>` + ctKindTableHtml();
}

// Τα φίλτρα οχήματος έγιναν dropdown (owner review 24/8, σημείο 3): «τρεις
// σειρές χειριστηρίων για δύο γραμμές δεδομένων» — τώρα μία σειρά.
function ctRenderVehBar() {
  const sel = document.getElementById('ctVehSel'); if (!sel) return;
  const trucks = [...new Set(_ct.pnl.filter(t => t.truck_id).map(t => t.truck_id))];
  sel.innerHTML = '<option value="ALL">Όλος ο στόλος</option>' +
    trucks.map(id => `<option value="${id}">${ctEsc(ctTruckName(id))}</option>`).join('') +
    '<option value="PARTNERS">Συνεργάτες</option>';
  sel.value = String(_ct.veh);
  // T33: type to find the truck; «Όλος ο στόλος» and «Συνεργάτες» stay listed.
  // Once per select: later refills reach the box through its observer.
  fhSelectSearch(sel, { keep: { ALL: '', PARTNERS: '' } });
  // A quick filter with zero trips behind it is disabled, not merely empty
  // (DESIGN.md Δ2): a clickable «Εθνικά» that opens an empty list reads as a
  // bug. The active one stays enabled so the user can always see where they are.
  document.querySelectorAll('#ctScopeSeg button').forEach(b => {
    const sc = b.dataset.s;
    const n = sc === 'ALL' ? _ct.pnl.length : _ct.pnl.filter(t => ctKind(t) === sc).length;
    b.disabled = n === 0 && _ct.scope !== sc;
    b.title = n === 0 ? 'Καμία εγγραφή' : '';
  });
}
function ctSetVeh(v) { _ct.veh = (v === 'ALL' || v === 'PARTNERS') ? v : Number(v); ctRenderSummary(); ctRenderVehBar(); ctRenderList(); }
function ctSetScope(s) {
  _ct.scope = s;
  document.querySelectorAll('#ctScopeSeg button').forEach(b => b.classList.toggle('active', b.dataset.s === s));
  ctRenderSummary(); ctRenderList();
}

// Φ4: banner (real gate: N partner trips waiting on a sheet) + a quieter
// note (gate endpoint unreachable — never a lock, just missing info) shown
// above whichever list layout is active.
function ctPalletGateNotice(V) {
  const gatedCount = V.filter(t => t.trip_type === 'PARTNER' && _ct.palletGate[t.id] && _ct.palletGate[t.id].sheets_ok === false).length;
  const banner = gatedCount
    ? `<div class="ct-note ct-nwarn" style="font-weight:600">${icon('warning', 13)} Δελτίο παλετών: ${gatedCount} ${gatedCount === 1 ? 'διαδρομή συνεργάτη το περιμένει' : 'διαδρομές συνεργάτη το περιμένουν'}</div>`
    : '';
  const failNote = _ct.palletGateFailed
    ? `<div class="ct-note" style="margin-bottom:8px">Ο έλεγχος δελτίων παλετών δεν φόρτωσε — τα PnL εμφανίζονται κανονικά, χωρίς αυτόν τον έλεγχο.</div>`
    : '';
  return banner + failNote;
}

function ctRenderList() {
  const V = ctVisible(), el = document.getElementById('ctList');
  // Σφραγισμένο σφάλμα φόρτωσης: όσο ισχύει, κάθε re-render δείχνει το
  // σφάλμα — όχι το onboarding κενό που θα διαβαζόταν ως «άδεια βάση».
  if (_ct.loadFailed) { el.innerHTML = ctErrorCard(); return; }
  if (!_ct.pnl.length) {
    // Η οθόνη που θα βλέπει ο owner μέχρι τον feeder: λέει ΤΙ είναι, ΓΙΑΤΙ
    // είναι κενή και ΤΙ θα τη γεμίσει — κανένα ψεύτικο μηδενικό (αρχή 1).
    el.innerHTML = `<div style="background:var(--surface-card);border:1px solid var(--border);border-radius:6px;padding:32px 24px;text-align:center">
      <div style="font-family:'Syne',sans-serif;font-weight:700;font-size:18px">Το P&L είναι συνδεδεμένο — περιμένει το πρώτο δρομολόγιο</div>
      <div style="color:var(--text-mid);font-size:13px;max-width:56ch;margin:8px auto 0">Κανένα νούμερο εδώ δεν είναι μηδέν· απλώς δεν έχει γραφτεί ακόμη τίποτα.
        Μια γραμμή Weekly = ένα δρομολόγιο (RT) = ένα P&L. Η γραμμή κλείνει με την παράδοση της εισαγωγής — για Veroia Switch, με την άφιξη στη Βέροια.</div>
      <div style="text-align:left;max-width:46ch;margin:16px auto 0;font-size:13px">
        <div style="font-size:11px;letter-spacing:.05em;text-transform:uppercase;color:var(--text-mid);margin-bottom:4px">Τι θα τη γεμίσει</div>
        <div style="padding:4px 0">1&nbsp;&nbsp;Δημιουργία δρομολογίου — χειροκίνητα τώρα («+ Νέο δρομολόγιο (RT)»), αυτόματα από το Weekly στο επόμενο βήμα</div>
        <div style="padding:4px 0">2&nbsp;&nbsp;Καταχώρηση κοστών — DADI/DKV με σάρωση, τρίτα πρατήρια χειροκίνητα</div>
        <div style="padding:4px 0">3&nbsp;&nbsp;Με το κλείσιμο, η γραμμή κατατάσσεται στα κερδοφόρα ή στα ζημιογόνα</div>
      </div>
      <button class="ct-btn ct-primary" style="margin-top:16px" onclick="ctOpenRtModal()">+ Νέο δρομολόγιο (RT) — ξεκίνα τον πιλότο</button>
    </div>`;
    return;
  }
  if (!V.length) {
    el.innerHTML = `<div class="ct-empty">Κανένα δρομολόγιο με αυτά τα φίλτρα.<br>
      <span style="font-size:12px">Δοκίμασε «Όλος ο στόλος» / «Όλα».</span></div>`;
    return;
  }
  // Ορατές προειδοποιήσεις αξιοπιστίας (review 24/8) — πριν από κάθε λίστα,
  // και στις ομαδοποιήσεις: αφορούν τα ίδια νούμερα.
  const w = icon('warning', 13);
  const warnNotes =
    (_ct.linesFailed ? `<div class="ct-note ct-nwarn">${w} Οι γραμμές κόστους ΔΕΝ φόρτωσαν — η πληρότητα κοστών είναι <b>άγνωστη</b>, όχι μηδενική. Ό,τι δείχνει «κόστη;» παρακάτω μπορεί να έχει κανονικά κόστη. <button class="ct-btn" style="height:24px;padding:0 8px" onclick="ctReload()">Ανανέωση</button></div>` : '') +
    (_ct.linesCapped ? `<div class="ct-note ct-nwarn">${w} Οι γραμμές κόστους έφτασαν το όριο των 300 του Worker — κάποια δρομολόγια ίσως δείχνουν ψευδώς «χωρίς κόστη». Χρειάζεται σελιδοποίηση στο /costs (ουρά Worker).</div>` : '') +
    (_ct.rtsCapped ? `<div class="ct-note ct-nwarn">${w} Φορτώθηκαν μόνο τα ${Object.keys(_ct.rts).length} νεότερα δρομολόγια (όριο Worker) — παλαιότερες κάρτες ίσως εμφανίζονται χωρίς σκέλη.</div>` : '');
  const notice = warnNotes + ctPalletGateNotice(V);
  // Η ένδειξη ταξινόμησης ισχύει μόνο για τη λίστα καρτών — οι ομαδοποιήσεις
  // ταξινομούνται κατά margin και η ένδειξη «Έσοδα ↓» εκεί θα ήταν ψέμα.
  const sh = document.getElementById('ctSortHint');
  if (sh) sh.style.display = _ct.group === 'trip' ? '' : 'none';
  if (_ct.group === 'trip') {
    // Μία λίστα, κατά έσοδα φθίνοντα (Figma 6:47, owner 28/8 — αντικατέστησε
    // τη «γραμμή του νερού» της 24/8): το «τι θέλει προσοχή» το λέει πλέον το
    // StakeBanner με το «N από M χωρίς κόστος», όχι η σειρά της λίστας.
    const sorted = [...V].sort((a, b) => Number(b.revenue || 0) - Number(a.revenue || 0));
    // Αποτυχία εμπλουτισμού = ορατή σημείωση, όχι σιωπηλά γυμνές κάρτες.
    const enrichNote = _ct.enrichFail
      ? `<div class="ct-note ct-nwarn">${icon('warning', 13)} Τα στοιχεία διαδρομής (πελάτες/προορισμοί) δεν φόρτωσαν — οι κάρτες δείχνουν μόνο ποσά. Δοκίμασε «Ανανέωση».</div>` : '';
    el.innerHTML = notice + enrichNote + ctGroupedTripsHtml(sorted) +
      `<div style="font-size:12px;color:var(--text-mid);margin-top:8px">κλικ σε κάρτα για το πλήρες ανάπτυγμα · οι ζημιές σε παρένθεση</div>`;
    return;
  }
  // Same ΙΔ./ΣΥΝ. prefix as the cards, so a group row says whose truck it is.
  const keyFn = _ct.group === 'truck' ? t => (t.trip_type === 'PARTNER' ? 'ΣΥΝ. ' + ctPartnerName(t.partner_id) : 'ΙΔ. ' + ctTruckName(t.truck_id))
    : _ct.group === 'driver' ? t => ctDriverName(t.driver_id) || ctPartnerName(t.partner_id)
    : t => { const d = new Date(t.date_start); const w = Math.ceil(((d - new Date(d.getFullYear(), 0, 1)) / 864e5 + new Date(d.getFullYear(), 0, 1).getDay() + 1) / 7); return 'Εβδ. ' + w; };
  const m = {};
  let skipped = 0;
  V.forEach(t => {
    // Στα αθροίσματα ομάδων μπαίνουν ΜΟΝΟ γραμμές με καταχωρημένα κόστη —
    // αλλιώς η ομάδα θα έδειχνε ψεύτικο περιθώριο. Οι υπόλοιπες μετριούνται ρητά.
    // With linesFailed the completeness of EVERY RT is unknown (review
    // fix/pnl-lines-cap): all RTs count, and net/margin are «—» below — not
    // margins of a partial set beside «ελλιπή κόστη ΔΕΝ μετρούν».
    // F1/F4: a revenue that lacks an order's price is not a margin either
    if (!_ct.linesFailed && (!ctCostInfo(t).complete || ctRevMissing(t))) { skipped++; return; }
    const k = keyFn(t); (m[k] = m[k] || { n: 0, rev: 0, gross: 0, net: 0 }); m[k].n++; m[k].rev += Number(t.revenue || 0); m[k].gross += Number(t.cost_gross || 0); m[k].net += Number(t.cost_net || 0); });
  const unk = _ct.linesFailed;
  const rows = Object.entries(m).map(([k, v]) => ({ k, ...v, p: unk ? null : v.rev - v.gross, mg: !unk && v.rev ? (v.rev - v.gross) / v.rev * 100 : null, mx: !unk && v.rev ? (v.rev - v.net) / v.rev * 100 : null }))
    .sort((a, b) => (a.mg ?? 999) - (b.mg ?? 999)).map(r => `
    <tr><td style="font-weight:600">${ctEsc(r.k)}</td><td class="ct-num ct-mono">${r.n}</td>
    <td class="ct-num ct-mono">${ctEur(r.rev)}</td><td class="ct-num ct-mono">${ctEur(r.gross)}</td>
    <td class="ct-num ct-mono" style="font-weight:700;${r.p < 0 ? 'color:var(--danger)' : ''}">${r.p == null ? '—' : ctEurP(r.p)}</td>
    <td style="text-align:center">${ctPill(r.mg != null ? Math.round(r.mg * 10) / 10 : null)}</td>
    <td class="ct-num ct-mono" style="color:var(--text-dim)">${r.mx != null ? r.mx.toFixed(1) + '%' : '—'}</td></tr>`).join('');
  const h = _ct.group === 'truck' ? 'Φορτηγό / Συνεργάτης' : _ct.group === 'driver' ? 'Οδηγός' : 'Εβδομάδα';
  el.innerHTML = notice +
    (skipped ? `<div class="ct-note ct-nwarn">${icon('warning', 13)} ${skipped} ${skipped === 1 ? 'δρομολόγιο' : 'δρομολόγια'} με ελλιπή κόστη ή ${CT_REV_MISSING} ΔΕΝ μετρούν στα παρακάτω αθροίσματα.</div>` : '') +
    `<table class="ct-tbl"><thead><tr><th>${h}</th><th class="ct-num">Δρομολόγια</th><th class="ct-num">Έσοδα</th>
    <th class="ct-num">Κόστη</th><th class="ct-num">Καθαρό</th><th style="text-align:center">Περιθώριο (με ΦΠΑ)</th><th class="ct-num">χωρίς ΦΠΑ</th></tr></thead><tbody>${rows}</tbody></table>`;
}

// ── Κάρτα δρομολογίου (Figma component 7:86 TripCard, owner 28/8) ─────────
// Ένα σκέλος = μία γραμμή: badge κατεύθυνσης · διαδρομή · ημερομηνία · ποσό
// σε σταθερή στήλη 70px δεξιά (πλάτος = στοίχιση, tabular-nums).
function ctLegLine(l) {
  // Since 034 (4/10) a national leg CARRIES revenue (revenue_natl: the VS share
  // the order gave up, or a national order's price) — the old «όχι έσοδο
  // πελάτη» line would contradict the Έσοδα shown under it. The view sums per
  // RT, so no per-leg amount exists to print here.
  if (l.nat_load_id) {
    return `<div class="ct-leg"><span class="dchip imp">ΕΘΝΙΚΟ</span>
      <span class="rt" style="color:var(--text-mid)">εθνικό φορτίο #${l.nat_load_id} — το έσοδό του μετρά στα «Έσοδα εθνικά»</span></div>`;
  }
  const imp = String(l.direction || '').toUpperCase().includes('IMP');
  const o = _ct.orderByPg && _ct.orderByPg[l.order_id];
  // ΕΙΣΑΓΩΓΗ/ΕΞΑΓΩΓΗ on screen (DESIGN.md ΜΕΡΟΣ Ε); the DB keeps Import/Export.
  const chip = `<span class="dchip ${imp ? 'imp' : 'exp'}">${imp ? 'ΕΙΣΑΓΩΓΗ' : 'ΕΞΑΓΩΓΗ'}</span>`;
  if (!o) return `<div class="ct-leg">${chip}<span class="rt">φορτίο #${l.order_id} <span style="color:var(--text-mid)">(στοιχεία διαδρομής μη διαθέσιμα)</span></span></div>`;
  const f = o.fields;
  const from = imp ? orderLoadName(f, 26) : fhClientName(f['Client']);
  const to = orderDelName(f, 26) || '—';
  const cc = orderLocCountry(f, 'del');
  const date = imp ? (f['Delivery DateTime'] || f['Loading DateTime']) : f['Loading DateTime'];
  const stk = ctStockLeg(o);   // stock lot / piece: the DB's revenue for this leg, not the order Price
  // 0 € = no price (owner 13/10, OrdersCommon.hasPrice): a «0,00» leg would read
  // as a priced free trip. A stock leg's 0 is the DB's credit, not a price — kept.
  const amt = stk ? stk.amount : (OrdersCommon.hasPrice(f) ? Number(f['Price']) : null);
  const price = amt != null ? ctEur(amt) : '<span style="color:var(--text-dim);font-weight:400">—</span>';
  const stkNote = stk ? ` <span style="color:var(--text-mid);font-size:12px"${stk.title ? ` title="${ctEsc(stk.title)}"` : ''}>· ${ctEsc(stk.note)}</span>` : '';
  return `<div class="ct-leg">${chip}
    <span class="rt">${imp ? ctEsc(from) : from} <span class="arr">→</span> ${ctEsc(to)}${cc && !imp ? ' (' + cc + ')' : ''}${stkNote}</span>
    <span class="ldate ct-mono">${fmtDate(date)}</span>
    <span class="lamt ct-mono">${price}</span></div>`;
}

// Εξίσωση κάρτας (Figma 7:84/7:85): ΕΣΟΔΑ − ΚΟΣΤΗ = ΚΑΘΑΡΟ σε μία γραμμή.
// Στα costs-missing ΚΟΣΤΗ/ΚΑΘΑΡΟ είναι παύλες + κουμπί καταχώρησης — η παύλα
// είναι σχεδιαστική απόφαση, όχι παράλειψη: άγραφο κόστος ως €0 θα διαβαζόταν
// ως καθαρό κέρδος (DESIGN.md κανόνας 3). Πράσινο ΜΟΝΟ σε πραγματικό καθαρό.
function ctCardNums(t, ci) {
  const dash = '<b class="nv dim">—</b>';
  let costs = dash, net = dash, badge = '', right = '', note = '';
  if (_ct.linesFailed) {
    // Η πληρότητα είναι ΑΓΝΩΣΤΗ — ούτε margin ούτε ψευδές «χωρίς κόστη».
    note = `<span class="ct-eqnote">οι γραμμές κόστους δεν φόρτωσαν — πληρότητα άγνωστη</span>`;
  } else if (!ci.complete) {
    right = `<button class="ct-btn ct-accbtn" onclick="event.stopPropagation();ctOpenEntry(${t.id})">+ Καταχώρηση κοστών</button>`;
  } else if (ctRevMissing(t)) {
    // costs are in, the revenue is not: the costs show, net and margin stay «—»
    costs = `<b class="nv ct-mono">${ctEur(t.cost_gross)}</b>`;
  } else {
    const p = Number(t.profit_worst);
    costs = `<b class="nv ct-mono">${ctEur(t.cost_gross)}</b>`;
    net = `<b class="nv nnet ct-mono${p < 0 ? ' neg' : p > 0 ? ' pos' : ''}">${ctEurP(p)}</b>`;
    badge = ctPill(t.margin_worst_pct);
  }
  return `<div class="ct-eqrow">
    <div class="ct-eq ct-eqsm">
      <span class="ct-eqi"><span class="l">Έσοδα</span><b class="nv ct-mono">${ctEur(t.revenue)}</b>${ctRevMissing(t) ? `<span class="ct-eqq ct-revmiss" title="${CT_REV_MISSING_WHY}">+ ${CT_REV_MISSING}</span>` : ''}${ctKind(t) === 'MIX' ? `<span class="ct-eqq ct-split">διεθνή ${ctEur(t.revenue_intl)} · εθνικά ${ctEur(t.revenue_natl)}</span>` : ''}</span>
      <span class="op">−</span>
      <span class="ct-eqi"><span class="l">Κόστη</span>${costs}</span>
      <span class="op">=</span>
      <span class="ct-eqi"><span class="l">Καθαρό</span>${net}</span>
      ${badge}${note}
    </div>${right}</div>`;
}

function ctCardHtml(t) {
  const ci = ctCostInfo(t);
  const gate = _ct.palletGate[t.id];
  const gated = t.trip_type === 'PARTNER' && gate && gate.sheets_ok === false;
  const legs = (_ct.rts[t.id] || {}).ct_rt_legs || [];
  const lines = (_ct.linesByRt && _ct.linesByRt[t.id]) || [];
  // Ρητή γραμμή επιστροφής όταν ΔΕΝ υπάρχει import (αίτημα owner 24/8) —
  // μόνο σε ιδιόκτητα: του συνεργάτη η επιστροφή δεν είναι δικό μας κόστος.
  const hasReturn = legs.some(l => String(l.direction || '').toUpperCase().includes('IMP') || l.nat_load_id);
  let returnLine = '';
  if (t.trip_type === 'OWNED') {
    if (!legs.length) {
      // Χειροκίνητο RT χωρίς δεμένα φορτία: ΔΕΝ ξέρουμε αν γύρισε άδειο —
      // το «γύρισε άδειο» εδώ θα ήταν ψέμα. Λέμε αυτό που ισχύει.
      returnLine = `<div class="ct-leg" style="color:var(--text-mid)">κανένα δεμένο φορτίο — η σύνδεση με φορτία έρχεται από τους σχεδιαστές Weekly (Φ2)</div>`;
    } else if (!hasReturn) {
      returnLine = (t.status === 'closed' || t.status === 'complete')
        ? `<div class="ct-leg ct-noret">επιστροφή: <b>καμία — γύρισε άδειο</b></div>`
        : `<div class="ct-leg" style="color:var(--text-mid)">επιστροφή: εκκρεμεί — δεν έχει δεθεί εισαγωγή ακόμη</div>`;
    }
  }
  // Το 🔒 των παλετών είναι ΔΙΚΗ ΤΟΥ γραμμή (owner 24/8, σημείο 6) — δεν
  // κρύβει πια το margin: προειδοποιεί ότι οι χαμένες παλέτες λείπουν από
  // τα νούμερα, χωρίς να τυφλώνει τον μόνο που τα χρειάζεται.
  const lockLine = gated
    ? `<div class="ct-locknote">${icon('warning', 13)} Δελτίο παλετών: λείπει σε ${gate.legs_needing_sheet - gate.legs_with_sheet} από ${gate.legs_needing_sheet} σκέλη — οι χαμένες παλέτες είναι κόστος που δεν φαίνεται ακόμη εδώ</div>` : '';
  // O11 (critic-5 S5-10): one name for one amount — since round 2 #1 the lot
  // leg names the partner's rate «κόμιστρο συνεργάτη» too (ctStockLeg).
  const partnerNote = t.trip_type === 'PARTNER'
    ? `<div class="ct-leg" style="color:var(--text-mid);font-size:12px">κόμιστρο συνεργάτη — καύσιμα/διόδια/οδηγός είναι δικά του κόστη, όχι ελλιπή δικά μας</div>` : '';
  // Τα σκέλη δείχνουν τιμές παραγγελιών· το έσοδο trip αφαιρεί το εσωτερικό
  // VS κόμιστρο (view ct_v_rt_revenue). Χωρίς αυτή τη γραμμή, «2.700+3.100
  // αλλά έσοδα 5.150» διαβάζεται ως λάθος. Η διαφορά ΥΠΟΛΟΓΙΖΕΤΑΙ, δεν
  // αντιγράφεται η σταθερά (αρχή 3) — και αν δεν εξηγείται από VS, το λέμε.
  let vsNote = '';
  if (_ct.orderByPg) {
    // Stock lot / piece legs add what the DB credits them (ctStockLeg), not
    // the order Price; an unread allocation makes the check unknown → skipped.
    let stockUnread = false;
    const legsSum = legs.reduce((a, l) => {
      const o = l.order_id != null && _ct.orderByPg[l.order_id];
      const stk = o && ctStockLeg(o);
      if (stk) { if (stk.unread) stockUnread = true; return a + stk.sum; }
      return a + (o && o.fields['Price'] != null && o.fields['Price'] !== '' ? Number(o.fields['Price']) : 0);
    }, 0);
    const diff = Math.round(legsSum - Number(t.revenue || 0));
    if (diff > 0 && !stockUnread) {
      const hasVs = legs.some(l => { const o = l.order_id != null && _ct.orderByPg[l.order_id]; return o && o.fields['Veroia Switch']; });
      vsNote = hasVs
        ? `<div class="ct-leg" style="color:var(--text-mid);font-size:12px">Veroia Switch: −${ctEur(diff)} εσωτερική μεταφορά (δεν είναι έσοδο πελάτη), άρα έσοδο trip ${ctEur(t.revenue)}</div>`
        : `<div class="ct-leg" style="color:var(--warn);font-size:12px">${icon('warning', 12)} οι τιμές των σκελών αθροίζουν ${ctEur(legsSum)} αλλά το έσοδο trip είναι ${ctEur(t.revenue)} — ανεξήγητη διαφορά ${ctEur(diff)}</div>`;
    }
  }
  const why = ci.complete && !ctRevMissing(t) && Number(t.profit_worst) < 0 ? `<div class="ct-dwhy">${icon('warning', 12)} ${ctWhyText(t, lines)}</div>` : '';
  return `<div class="ct-card" id="ctCard${t.id}" onclick="ctOpenPanel(${t.id})">
    <div class="ct-chead">
      <div class="ct-chl">
        <span class="code">${ctEsc(t.code)}</span>
        ${ctChip(t)}
        <span class="ct-vr12"></span>
        <span class="dates ct-mono">${fmtDate(t.date_start)}${t.date_end ? ' → ' + fmtDate(t.date_end) : ''}</span>
        <span class="ct-vr12"></span>
        <span class="ct-kind">${CT_KIND_LABEL[ctKind(t)]}</span>
      </div>
      ${ctStatusBadge(t)}
    </div>
    <div class="ct-div"></div>
    <div class="ct-clegs">${legs.map(ctLegLine).join('')}${returnLine}${vsNote}${partnerNote}</div>
    <div class="ct-div"></div>
    ${ctCardNums(t, ci)}
    ${lockLine}
    ${why}
  </div>`;
}


// ── Ομαδοποίηση κατά εβδομάδα (round 2, 8/9, owner 7/9 night decision) ────
// Sticky κεφαλίδα ανά εβδομάδα πλανισμού (ctWeekOf), νεότερη πρώτη, με σύνολα
// από ΤΑ ΙΔΙΑ πεδία που ήδη δείχνει η κάρτα (t.revenue/t.cost_gross) — όχι μια
// δεύτερη πηγή υπολογισμού περιθωρίου (αρχή 3). Ένα δρομολόγιο χωρίς
// date_start δεν πρέπει να συμβαίνει (η βάση το θέλει NOT NULL) αλλά δεν
// κρασάρει τη σελίδα αν συμβεί — μπαίνει σε ΜΙΑ ορατή ομάδα «Χωρίς ημερομηνία».
function ctWeekTotals(trips) {
  const rev = trips.reduce((a, t) => a + Number(t.revenue || 0), 0);
  const cost = trips.reduce((a, t) => a + Number(t.cost_gross || 0), 0);
  const net = rev - cost;
  // F1/F4: a week with a revenue that lacks an order's price has no net or margin yet (its revenue is a floor)
  const revMissing = trips.filter(ctRevMissing).length;
  return { rev, cost, net: revMissing ? null : net, margin: !revMissing && rev ? (net / rev * 100) : null, revMissing };
}
// Default: η τρέχουσα + η προηγούμενη εβδομάδα (idx 0,1 στη νεότερη-πρώτη
// σειρά) ανοιχτές, οι παλαιότερες κλειστές — ΕΚΤΟΣ αν ο χρήστης το άλλαξε
// ρητά (weekOpen κρατά μόνο τις ρητές επιλογές, όχι το default).
function ctWeekIsOpen(key, idx) {
  return Object.prototype.hasOwnProperty.call(_ct.weekOpen, key) ? _ct.weekOpen[key] : idx < 2;
}
function ctToggleWeek(key) {
  const idx = _ct.weekOrderIdx[key] || 0;
  _ct.weekOpen[key] = !ctWeekIsOpen(key, idx);
  ctRenderList();
}
function ctGroupedTripsHtml(sorted) {
  const groups = {}, order = [];
  sorted.forEach(t => {
    const w = ctWeekOf(t.date_start);
    const key = w ? w.start : 'χωρίς-ημερομηνία';
    if (!groups[key]) { groups[key] = { info: w, trips: [] }; order.push(key); }
    groups[key].trips.push(t);
  });
  order.sort((a, b) => b.localeCompare(a)); // Σάββατο ISO ως string — νεότερη πρώτη
  _ct.weekOrderIdx = {};
  return order.map((key, idx) => {
    _ct.weekOrderIdx[key] = idx;
    const g = groups[key];
    const open = ctWeekIsOpen(key, idx);
    const tot = ctWeekTotals(g.trips);
    const label = g.info ? g.info.label : 'Χωρίς ημερομηνία';
    return `<div class="ct-wk">
      <div class="ct-wkhead" onclick="ctToggleWeek('${key}')">
        <span class="ct-wktoggle">${open ? '▾' : '▸'}</span>
        <span class="ct-wklabel">${ctEsc(label)}</span>
        <span class="ct-wkn">${g.trips.length} ${g.trips.length === 1 ? 'δρομολόγιο' : 'δρομολόγια'}</span>
        ${g.info ? `<button class="ct-btn ct-wkprint" onclick="event.stopPropagation();ctPrintWeek('${g.info.start}','${g.info.end}')">Εκτύπωση</button>` : ''}
        <span class="ct-wksum">
          <span class="ct-wksumi"><span class="l">Έσοδα</span><b class="ct-mono">${ctEur(tot.rev)}</b>${tot.revMissing ? `<span class="ct-eqq" title="${CT_REV_MISSING_WHY}">+ ${tot.revMissing} ${CT_REV_MISSING}</span>` : ''}</span>
          <span class="ct-wksumi"><span class="l">Κόστη</span><b class="ct-mono">${ctEur(tot.cost)}</b></span>
          <span class="ct-wksumi"><span class="l">Καθαρό</span><b class="ct-mono${tot.net != null && tot.net < 0 ? ' neg' : tot.net > 0 ? ' pos' : ''}">${tot.net == null ? '—' : ctEurP(tot.net)}</b></span>
          <span class="ct-wksumi"><span class="l">Περιθώριο</span><b class="ct-mono">${tot.margin != null ? tot.margin.toFixed(1) + '%' : '—'}</b></span>
        </span>
      </div>
      ${open ? `<div class="ct-wkbody">${g.trips.map(ctCardHtml).join('')}</div>` : ''}
    </div>`;
  }).join('');
}

// ── Μετρητής συμφωνίας (εγκεκριμένος 24/8): «αν ο feeder σταματήσει, ποιος
// θα το πει;» — η ίδια η σελίδα, στην επόμενη φόρτωση. Συγκρίνει εκτελεσμένες
// διεθνείς παραγγελίες με ανάθεση ↔ σκέλη RT και ονομάζει όσες λείπουν.
function ctRecon() {
  const el = document.getElementById('ctRecon');
  if (!el) return;
  // v3: ξαναχρησιμοποιεί τη γέφυρα του ctEnrich — μία φόρτωση ORDERS + gate
  // τροφοδοτεί ΚΑΙ τις κάρτες ΚΑΙ τον μετρητή, όχι δύο (αρχή 3).
  if (_ct.enrichFail || !_ct.ordersAll) {
    el.innerHTML = '<div class="ct-note" style="margin-bottom:8px">Ο μετρητής συμφωνίας δεν έτρεξε — η γέφυρα παραγγελιών δεν φόρτωσε. Τα RT εμφανίζονται κανονικά.</div>';
    return;
  }
  const expected = _ct.ordersAll.filter(r => {
    const f = r.fields;
    // Κλειδωμένο (owner 24/8): ιστορικό ΧΩΡΙΣ backfill — ο μετρητής κοιτά
    // μόνο ό,τι φορτώθηκε από την ενεργοποίηση του feeder και μετά.
    // Owner audit 13/9: the Direction!=='Import' exclusion hid most of the
    // problem — 7 of 11 orphan orders found by a read-only diagnosis were
    // Imports, invisible in this counter. Imports are counted now too.
    return (f['Loading DateTime'] || '') >= '2026-08-24' &&
      (f['Status'] === 'Delivered' || f['Status'] === 'In Transit') &&
      (getLinkedId(f['Truck']) || (f['Is Partner Trip'] && getLinkedId(f['Partner'])));
  });
  const legIds = new Set();
  Object.values(_ct.rts).forEach(rt => (rt.ct_rt_legs || []).forEach(l => legIds.add(l.order_id)));
  const missing = expected.filter(r => _ct.pgByRec[r.id] != null && !legIds.has(_ct.pgByRec[r.id]));
  // Εκτός γέφυρας = η pl_v_order_gate δεν τις ξέρει (π.χ. χωρίς Loading stop):
  // ο μετρητής ΔΕΝ μπορεί να τις ελέγξει και το λέει — αλλιώς η σιωπή του θα
  // διαβαζόταν «όλα καλά» ακριβώς για τις πιο προβληματικές (review 24/8).
  const unbridged = expected.filter(r => _ct.pgByRec[r.id] == null);
  let html = missing.length ? `<div class="ct-note ct-nwarn">
    ${icon('warning', 13)} <b>${missing.length} εκτελεσμέν${missing.length === 1 ? 'η παραγγελία' : 'ες παραγγελίες'} χωρίς δρομολόγιο (RT)</b> — ο αυτόματος τροφοδότης δεν τις έπιασε.
    Άνοιξε & ξανασώσε τη γραμμή στο Weekly, ή φτιάξε RT χειροκίνητα:
    ${missing.slice(0, 5).map(r => ctOrderLabel(r)).join(' · ')}${missing.length > 5 ? ' · +' + (missing.length - 5) : ''}</div>` : '';
  if (unbridged.length) html += `<div class="ct-note ct-nwarn">${icon('warning', 13)} ${unbridged.length} εκτελεσμέν${unbridged.length === 1 ? 'η παραγγελία είναι' : 'ες παραγγελίες είναι'} εκτός γέφυρας (χωρίς Loading stop) — ο μετρητής δεν μπορεί να ελέγξει αν έχουν RT:
    ${unbridged.slice(0, 5).map(r => ctOrderLabel(r)).join(' · ')}${unbridged.length > 5 ? ' · +' + (unbridged.length - 5) : ''}</div>`;
  el.innerHTML = html;
}

// ── drill-down ───────────────────────────────────────────────────
async function ctOpenPanel(id) {
  const t = _ct.pnl.find(x => x.id === id);
  // T259: a trip written in the last 5 minutes is not in the stored copy yet; said, so it is not created twice
  if (!t) { if (_ct.pnlStoredAt && typeof toast === 'function') toast('Το δρομολόγιο γράφτηκε. Θα φανεί στη λίστα P&L μέσα σε 5 λεπτά.', 'info'); return; }
  _ct.openRt = id;
  const rt = _ct.rts[id] || {};
  const panel = document.getElementById('ctPanel');
  document.getElementById('ctOverlay').classList.add('open');
  panel.classList.add('open');
  panel.innerHTML = '<div class="ct-phead"><h2>' + ctEsc(t.code) + '</h2></div><div class="ct-empty">Φόρτωση κοστών…</div>';
  let lines = [], linesFetchFailed = false;
  try { lines = (await ctFetch('/costs/lines?rt_id=' + id)).records || []; } catch (e) { linesFetchFailed = true; }
  const linesNet = lines.reduce((a, l) => a + Number(l.net || 0), 0);
  // cost_net carries the ledger money since migration 011 (dl_trip_value +
  // dl_expenses are summed into it) — without subtracting dlNet here, the
  // driver's Έξοδα Μ would render as fabricated «Φθορά».
  // 118 (T10, 4/12/2026): the part of «Έξοδα Μ» that a CASH cost line already counts is in cost_net once, under the
  // lines (dl_cash_overlap; 0 or missing before 118)
  const dlOverlap = Number(t.dl_cash_overlap || 0);
  const dlNet = Number(t.dl_trip_value || 0) + Number(t.dl_expenses || 0) - dlOverlap;
  // Σε αποτυχία fetch η «φθορά» ΔΕΝ υπολογίζεται: αλλιώς όλο το cost_net θα
  // εμφανιζόταν ως ψεύτικη γραμμή «Φθορά (auto)» (εύρημα review 24/8).
  const wear = linesFetchFailed ? 0 : Math.max(0, Number(t.cost_net || 0) - linesNet - dlNet);
  // Η πληρότητα στο ανάπτυγμα κρίνεται από τα per-rt δεδομένα που ΜΟΛΙΣ
  // φορτώθηκαν — όχι από το κομμένο-στα-300 bulk της λίστας, που μπορεί να
  // αντιφάσκει με την ενότητα «Γραμμές (N)» δύο σημεία πιο κάτω.
  const complete = linesFetchFailed ? ctCostInfo(t).complete : lines.length > 0;
  const cats = {};
  lines.forEach(l => { const k = l.category; (cats[k] = cats[k] || { net: 0, vat: 0 }); cats[k].net += Number(l.net || 0); cats[k].vat += Number(l.vat || 0); });
  const maxV = Math.max(1, ...Object.values(cats).map(c => c.net + c.vat), wear, dlNet);
  let costRows = Object.entries(cats).map(([k, v]) => `
    <div class="ct-crow"><span class="ct-cl">${CT_CATEGORY_LABELS[k] || k}</span>
    <span class="ct-bar"><i style="width:${Math.round((v.net + v.vat) / maxV * 100)}%"></i></span>
    <span class="ct-cv ct-mono">${ctEur(v.net + v.vat)}</span>
    <span class="ct-cvat ct-mono">${v.vat ? 'ΦΠΑ ' + ctEur(v.vat) : '—'}</span></div>`).join('');
  if (wear > 0.5) costRows += `<div class="ct-crow"><span class="ct-cl">Φθορά <span class="ct-badge ct-b-pend" style="font-size:11px">αυτόματο</span></span>
    <span class="ct-bar"><i style="width:${Math.round(wear / maxV * 100)}%;background:var(--text-dim)"></i></span>
    <span class="ct-cv ct-mono">${ctEur(wear)}</span><span class="ct-cvat ct-mono">€/km × km</span></div>`;
  // Driver pay + Έξοδα Μ come from the ledger, not from cost lines. Pending or
  // missing is said in words — never shown as 0 (DESIGN.md #3).
  if (t.trip_type === 'OWNED') {
    const state = t.driver_pay_missing ? 'χωρίς γραμμή καρτέλας — άνοιξε τη Μισθοδοσία'
      : t.driver_pay_pending ? 'εκκρεμεί αξία στην καρτέλα' : '';
    costRows += `<div class="ct-crow"><span class="ct-cl">Οδηγός <span class="ct-badge ct-b-pend" style="font-size:11px">από καρτέλα</span></span>
      <span class="ct-bar"><i style="width:${Math.round(dlNet / maxV * 100)}%"></i></span>
      <span class="ct-cv ct-mono">${state ? '<span style="color:var(--warn)">' + state + '</span>' : ctEur(dlNet)}</span>
      <span class="ct-cvat ct-mono">${t.dl_expenses != null ? 'Έξοδα Μ ' + ctEur(t.dl_expenses) + (dlOverlap > 0 ? ' · ' + ctEur(dlOverlap) + ' στα μετρητά' : '') : '—'}</span></div>`;
  }
  if (linesFetchFailed) costRows = `<div class="ct-note ct-nwarn">${icon('warning', 13)} Οι γραμμές κόστους δεν φόρτωσαν — η ανάλυση ανά κατηγορία δεν είναι διαθέσιμη. Τα σύνολα από κάτω έρχονται από τη βάση.</div>`;
  else if (!costRows) costRows = '<div style="font-size:12px;color:var(--text-mid)">Καμία γραμμή κόστους ακόμα — πρόσθεσε την πρώτη από το κουμπί πιο πάνω.</div>';
  if (t.trip_type === 'PARTNER') costRows += `<div class="ct-lrow"><span style="font-style:italic;color:var(--text-mid)">Καύσιμα/διόδια/οδηγός δεν καταγράφονται εδώ — είναι κόστη του συνεργάτη, όχι ελλιπή δικά μας. Το δικό μας κόστος είναι το κόμιστρο.</span><span></span></div>`;
  // The pallet-sheet warning lives in the body as a standard attention block,
  // not inside the dark header: --warn has no readable contrast on
  // --surface-dark and the token set has no «warn on dark» colour.
  const pg = _ct.palletGate[t.id];
  const gateNote = (t.trip_type === 'PARTNER' && pg && pg.sheets_ok === false)
    ? `<div class="ct-psec"><div class="ct-note ct-nwarn" style="margin:0">${icon('warning', 13)} Δελτίο παλετών: λείπει σε ${pg.legs_needing_sheet - pg.legs_with_sheet} από ${pg.legs_needing_sheet} σκέλη — το PnL είναι ελλιπές</div></div>` : '';
  // On the dark primary card a loss is said with the word («ζημιά») and the
  // parentheses, not with a red that would not pass contrast on navy.
  const worstNeg = Number(t.profit_worst) < 0;
  panel.innerHTML = `
    <div class="ct-phead"><button class="ct-close" onclick="ctCloseAll()">&times;</button>
      <h2>${ctEsc(t.code)} · ${CT_KIND_LABEL[ctKind(t)]}</h2>
      <div class="ct-pmeta">${t.trip_type === 'PARTNER' ? 'ΣΥΝ. ' + ctEsc(ctPartnerName(t.partner_id)) : 'ΙΔ. ' + ctEsc(ctTruckName(t.truck_id)) + (ctDriverName(t.driver_id) ? ' · ' + ctEsc(ctDriverName(t.driver_id)) : '')}
       · ${fmtDate(t.date_start)}${t.date_end ? ' → ' + fmtDate(t.date_end) : ''} · ${t.total_km ? t.total_km.toLocaleString('el-GR') + ' km' : 'χωρίς km'}</div>
      ${t.status === 'planned' || t.status === 'in_progress' ? `<button class="ct-btn" style="margin-top:12px" onclick="ctCloseRt(${t.id})">Κλείσιμο δρομολογίου — χειροκίνητο</button>` : ''}</div>
    ${gateNote}
    ${_ct.pnlStoredAt ? `<div class="ct-psec"><div class="ct-note" style="margin:0">Τα σύνολα υπολογίστηκαν στις ${ctPnlTime()}. Οι γραμμές κόστους παρακάτω είναι οι τρέχουσες: μια νέα γραμμή μετρά στα σύνολα μέσα σε 5 λεπτά.</div></div>` : ''}
    ${ctRevMissing(t) ? `<div class="ct-psec"><div class="ct-note ct-nwarn" style="margin:0">${icon('warning', 13)} Έσοδα ελλιπή — ${CT_REV_MISSING_WHY}: το έσοδό της δεν μετρά ακόμη στα ${ctEur(t.revenue)}. ${CT_REV_MISSING_FIX}</div></div>` : ''}
    ${!complete ? `<div class="ct-psec"><div class="ct-note ct-nwarn" style="margin:0">
      <div style="font-weight:700;font-size:13px">Κόστη ελλιπή — καμία γραμμή κόστους ακόμη</div>
      <div style="font-size:12px;margin-top:4px">Το καθαρό/περιθώριο δεν υπολογίζεται — το άγραφο κόστος θα διαβαζόταν σαν καθαρό κέρδος που δεν υπάρχει. Καταχώρησε τα κόστη ακριβώς από κάτω.</div>
    </div></div>` : ctRevMissing(t) ? '' : `<div class="ct-psec"><div class="ct-duo">
      <div class="ct-m ct-mprimary"><div class="l">Καθαρό — με ΦΠΑ (χειρότερη περίπτωση)</div><div class="v ct-mono">${ctEurP(t.profit_worst)}</div><div class="s">${worstNeg ? 'ζημιά · ' : ''}περιθώριο ${t.margin_worst_pct != null ? Number(t.margin_worst_pct).toFixed(1) + '%' : '—'}</div></div>
      <div class="ct-m"><div class="l">Καθαρό — χωρίς ΦΠΑ</div><div class="v ct-mono"${Number(t.profit_ex_vat) < 0 ? ' style="color:var(--danger)"' : ''}>${ctEurP(t.profit_ex_vat)}</div><div class="s">περιθώριο ${t.margin_ex_vat_pct != null ? Number(t.margin_ex_vat_pct).toFixed(1) + '%' : '—'} · ΦΠΑ ${ctEur(t.cost_vat)}</div></div>
    </div>${ctWhyLine(t, lines)}</div>`}
    <div class="ct-psec">
      <button class="ct-btn ct-primary" onclick="ctOpenEntry(${t.id})">Καταχώρηση κόστους</button>
      <button class="ct-btn" onclick="ctPrintTrip(${t.id})">Εκτύπωση αποτελέσματος</button>
      <div style="font-size:11px;color:var(--text-mid);margin-top:8px">${t.status === 'closed' || t.status === 'complete' ? 'Το δρομολόγιο έχει ολοκληρωθεί — δέχεται κανονικά κόστη: τα τιμολόγια έρχονται και εβδομάδες μετά.' : 'ΦΠΑ 24% = καθαρό × 0,24 · 0 για reverse charge εξωτερικού.'}</div></div>
    <div class="ct-psec"><h3>Έσοδα (αυτόματα από τα σκέλη)</h3>
      ${(rt.ct_rt_legs || []).map(l => l.nat_load_id
        ? `<div class="ct-lrow"><span>Εθνικό σκέλος · εθνικό φορτίο #${l.nat_load_id}</span><span></span></div>`
        : `<div class="ct-lrow"><span>${String(l.direction || '').toUpperCase().includes('IMP') ? 'Εισαγωγή' : 'Εξαγωγή'} · διεθνές φορτίο #${l.order_id}</span><span></span></div>`).join('')}
      ${ctKind(t) === 'MIX' ? `<div class="ct-totrow ct-mini"><span>Έσοδα διεθνή</span><span class="ct-mono">${ctEur(t.revenue_intl)}</span></div>
      <div class="ct-totrow ct-mini"><span>Έσοδα εθνικά</span><span class="ct-mono">${ctEur(t.revenue_natl)}</span></div>` : ''}
      <div class="ct-totrow"><span>${(rt.ct_rt_legs || []).length || 0} συνδεδεμένα φορτία ${!(rt.ct_rt_legs || []).length ? '· <span style="color:var(--warn)">σύνδεση από τους σχεδιαστές στο επόμενο βήμα</span>' : ''}</span><span class="ct-mono">${ctEur(t.revenue)}</span></div></div>
    <div class="ct-psec"><h3>Κόστη ανά κατηγορία</h3>${costRows}
      <div class="ct-totrow ct-mini"><span>Καθαρό κόστος (+φθορά)</span><span class="ct-mono">${ctEur(t.cost_net)}</span></div>
      <div class="ct-totrow ct-mini"><span>ΦΠΑ</span><span class="ct-mono">${ctEur(t.cost_vat)}</span></div>
      <div class="ct-totrow"><span>Σύνολο κόστους</span><span class="ct-mono">${ctEur(t.cost_gross)}</span></div></div>
    ${lines.length ? `<div class="ct-psec"><h3>Γραμμές (${lines.length})</h3>${lines.map(l => `
      <div class="ct-lrow"><span>${CT_CATEGORY_LABELS[l.category] || l.category}${l.note ? ' · <span style="color:var(--text-mid)">' + ctEsc(l.note) + '</span>' : ''}</span>
      <span class="ct-mono">${ctEur(l.net)}${Number(l.vat) ? ' <span style="color:var(--text-mid)">+' + ctEur(l.vat) + ' ΦΠΑ</span>' : ''}</span></div>`).join('')}</div>` : ''}`;
}

// The two P&L papers (owner 3/11/2026, approved frames Α1 / Β): their own page,
// print_payroll.html's pattern — NOT /print/pdf (it keys its cache on the query
// alone, without the role, and this paper is owner only). The page reads
// GET /costs/pnl-paper itself; nothing is computed here.
function ctPrintTrip(rtId) { window.open('print_pnl.html?rt=' + encodeURIComponent(rtId), '_blank'); }
// The week = Saturday → Friday by the trip's first day (ctWeekOf), as the week headers
function ctPrintWeek(from, to) { window.open('print_pnl.html?from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to), '_blank'); }

// Καταχώρηση κόστους — ΜΙΑ φόρμα, δύο πόρτες (round 2, owner 7/9 night): πριν
// υπήρχαν ΤΡΙΑ σημεία με το ίδιο σχήμα εδώ (ctPostCostLine/ctQuickAdd του
// ανάπτυγματος + ctOpenCostModal/ctModalSaveCost της κάρτας) — αρχή 3, δύο
// πηγές αλήθειας σημαίνει καμία, και εδώ ήταν τρεις. Το modules/expenses.js
// (φορτώνει ΜΕΤΑ, app.html) εκθέτει τώρα exOpenEntryModal() με τους ίδιους
// κανόνες πεδίων/σφαλμάτων με τη γρήγορη καταχώρηση της οθόνης «Έξοδα
// Δρομολογίων» — το κουμπί εδώ απλώς την ανοίγει. Φυλάγεται με typeof-check
// γιατί η κλήση γίνεται σε click, όχι σε φόρτωση σελίδας: αν κάποιος
// αναδιατάξει τα <script> του app.html το σφάλμα πρέπει να ακούγεται, όχι να
// σκάει σιωπηλά ένα «exOpenEntryModal is not a function» στην κονσόλα.
function ctOpenEntry(rtId) {
  if (typeof exOpenEntryModal !== 'function') {
    alert('Η φόρμα καταχώρησης δεν φόρτωσε (modules/expenses.js) — δοκίμασε ανανέωση σελίδας.');
    return;
  }
  const t = _ct.pnl.find(x => x.id === rtId);
  exOpenEntryModal({ rtId, rt: t, onSaved: () => { ctReload(); if (_ct.openRt === rtId) ctOpenPanel(rtId); } });
}

// Το κουμπί ΜΕΝΕΙ, αλλά δεν είναι πια «τελευταία λέξη» (owner 22/9, migration 046): το status του γύρου
// είναι παράγωγο των σκελών και η βάση το επιβάλλει (rt_status_guard). Γύρος με σκέλος που δεν είναι
// Delivered/Cancelled ΔΕΝ κλείνει από εδώ — η βάση αρνείται και λέει γιατί. Κρατιέται επειδή υπάρχει
// πραγματική χρήση: ο γύρος που ΠΛΗΡΟΙ τον κανόνα αλλά δεν έχει ακόμη πυροδοτηθεί κάποιο γεγονός
// (π.χ. διόρθωση με SQL) κλείνει τώρα αντί να περιμένει. Δεν αφαιρέθηκε γιατί η αφαίρεση θα άφηνε τον
// owner χωρίς καμία χειροκίνητη διέξοδο, ενώ ο κίνδυνος που είχε (κλείσιμο με ανοιχτό σκέλος) έκλεισε
// στη βάση — εκεί που τον πιάνει από ΚΑΘΕ διαδρομή, όχι μόνο από αυτό το κουμπί (αρχή 4).
async function ctCloseRt(id) {
  if (!confirm('Κλείσιμο δρομολογίου;\n\nΚλείνει μόνο αν ΟΛΑ τα σκέλη είναι Delivered ή Cancelled — αλλιώς η βάση το αρνείται. Κανονικά κλείνει μόνο του με την παράδοση· αυτό είναι χειροκίνητο fallback.')) return;
  try { await ctFetch('/costs/rt/' + id, { method: 'PATCH', body: { status: 'closed' } }); await ctReload(); ctOpenPanel(id); }
  catch (e) { alert('Σφάλμα: ' + e.message); }
}

// Η εξήγηση «γιατί» μιας ζημιάς, όπου βγαίνει από τα δεδομένα (demo §2):
// χωρίς import = γύρισε άδειο· πρόστιμα ονομαστικά· αλλιώς το ποσό υπέρβασης.
// Κείμενο χωριστά από το περιτύλιγμα: το ίδιο «γιατί» ζει και στη λίστα
// (κάρτα) και στο ανάπτυγμα (ctWhyLine).
function ctWhyText(t, lines) {
  const legs = (_ct.rts[t.id] || {}).ct_rt_legs || [];
  // Το VS εθνικό σκέλος ΕΙΝΑΙ επιστροφή — χωρίς το nat_load_id εδώ, η κάρτα
  // θα έδειχνε σκέλος VS και από κάτω «γύρισε άδειο» (αντίφαση, review 24/8).
  const hasImport = legs.some(l => String(l.direction || '').toUpperCase().includes('IMP') || l.nat_load_id);
  const fines = (lines || []).filter(l => l.category === 'fines').reduce((a, l) => a + Number(l.net || 0) + Number(l.vat || 0), 0);
  if (legs.length && !hasImport) return `Χωρίς δεμένο import — γύρισε άδειο. Ένα return φορτίο ≥ ${ctEur(-t.profit_worst)} το γύριζε κερδοφόρο.`;
  if (fines > 0) return `Πρόστιμα ${ctEur(fines)} — χωρίς αυτά το αποτέλεσμα θα ήταν ${ctEur(Number(t.profit_worst) + fines)}.`;
  return `Τα κόστη ξεπερνούν τα έσοδα κατά ${ctEur(-t.profit_worst)}.`;
}
function ctWhyLine(t, lines) {
  // F1/F4: a «loss» against a revenue that lacks an order's price is not a loss yet
  if (!(Number(t.profit_worst) < 0) || ctRevMissing(t)) return '';
  return `<div class="ct-dwhy" style="display:block;margin-top:12px">${icon('warning', 12)} ${ctWhyText(t, lines)}</div>`;
}

// ── manual RT modal ──────────────────────────────────────────────
function ctOpenRtModal() {
  const lk = _ct.lookups || { trucks: [], trailers: [], drivers: [], partners: [] };
  const opt = (rows, label, none) => `<option value="">${none || '—'}</option>` + rows.filter(r => r.active !== false).map(r => `<option value="${r.id}">${ctEsc(r[label])}</option>`).join('');
  const today = new Date().toISOString().slice(0, 10);
  document.getElementById('ctOverlay').classList.add('open');
  const m = document.getElementById('ctModal');
  m.classList.add('open');
  m.innerHTML = `
    <div class="ct-mhead">Νέο δρομολόγιο (RT) — κέντρο κόστους <button class="ct-close" onclick="ctCloseAll()">&times;</button></div>
    <div class="ct-mbody">
      <div class="ct-fgrid">
        <label>Πεδίο<select id="ctFscope"><option value="INTL">Διεθνές</option><option value="NATL">Εθνικό</option></select></label>
        <label>Τύπος<select id="ctFtype" onchange="document.getElementById('ctFpartnerWrap').style.display=this.value==='PARTNER'?'':'none'"><option value="OWNED">Ιδιόκτητο</option><option value="PARTNER">Συνεργάτης</option></select></label>
        <label>Φορτηγό<select id="ctFtruck" data-fh-search>${opt(lk.trucks, 'license_plate')}</select></label>
        <label>Τρέιλερ<select id="ctFtrailer" data-fh-search>${opt(lk.trailers, 'license_plate')}</select></label>
        <label>Οδηγός<select id="ctFdriver">${opt(lk.drivers, 'full_name')}</select></label>
        <label id="ctFpartnerWrap" style="display:none">Συνεργάτης<select id="ctFpartner">${opt(lk.partners, 'company_name')}</select></label>
        <label>Έναρξη<input type="date" id="ctFstart" value="${today}"></label>
        <label>Λήξη (αν είναι γνωστή)<input type="date" id="ctFend"></label>
        <label>Σύνολο km (χειροκίνητα)<input type="number" id="ctFkm" placeholder="π.χ. 4980"></label>
        <label style="grid-column:1/-1">Σημείωση<input type="text" id="ctFnotes" placeholder="π.χ. GR→DE VS export"></label>
      </div>
      <div class="ct-note">Κανονικά τα δρομολόγια δημιουργούνται αυτόματα από τα Weekly (Φ2) — αυτό είναι το χειροκίνητο δίχτυ ασφαλείας. Η σύνδεση με φορτία/έσοδα γίνεται στη Φ2· τα κόστη μπορούν να καταχωρούνται από τώρα.</div>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px">
        <button class="ct-btn" onclick="ctCloseAll()">Άκυρο</button>
        <button class="ct-btn ct-primary" onclick="ctCreateRt()">Δημιουργία</button>
      </div>
    </div>`;
  fhSelectSearch(document.getElementById('ctFtruck')); // T33: type to find the plate
  fhSelectSearch(document.getElementById('ctFtrailer'));
}

async function ctCreateRt() {
  const v = id => document.getElementById(id).value;
  const type = v('ctFtype');
  const body = {
    scope: v('ctFscope'), trip_type: type, source: 'manual',
    truck_id: v('ctFtruck') ? Number(v('ctFtruck')) : null,
    trailer_id: v('ctFtrailer') ? Number(v('ctFtrailer')) : null,
    driver_id: v('ctFdriver') ? Number(v('ctFdriver')) : null,
    partner_id: v('ctFpartner') ? Number(v('ctFpartner')) : null,
    date_start: v('ctFstart'), date_end: v('ctFend') || null,
    total_km: v('ctFkm') ? Number(v('ctFkm')) : null
  };
  if (type === 'OWNED' && !body.truck_id) { alert('Το ιδιόκτητο θέλει φορτηγό'); return; }
  if (type === 'PARTNER' && !body.partner_id) { alert('Το δρομολόγιο συνεργάτη θέλει συνεργάτη'); return; }
  try {
    const res = await ctFetch('/costs/rt', { method: 'POST', body });
    ctCloseAll(); await ctReload();
    if (res.record) ctOpenPanel(res.record.id);
  } catch (e) { alert('Σφάλμα: ' + e.message); }
}

// ── settings ─────────────────────────────────────────────────────
async function ctOpenSettings() {
  document.getElementById('ctOverlay').classList.add('open');
  const m = document.getElementById('ctModal');
  m.classList.add('open');
  m.innerHTML = '<div class="ct-mhead">Ρυθμίσεις COSTS <button class="ct-close" onclick="ctCloseAll()">&times;</button></div><div class="ct-mbody ct-empty">Φόρτωση…</div>';
  // full_truck_pallets (057, owner Q3 4/10): F of a VS piece's share
  // round(X × min(pallets, F) / F, 2) — computed in ct_v_rt_revenue only.
  // S5-10: the label names the setting (≤ 4 words), not its formula.
  const labels = { x_export: 'Χ — μεταφορά VS (εξαγωγή)', x_import: 'Χ — μεταφορά VS (εισαγωγή)', pallet_eur: 'Αξία παλέτας EUR', vat_default: 'Προεπιλογή ΦΠΑ', wear_fallback_eur_km: 'Φθορά €/km (εφεδρική τιμή)', full_truck_pallets: 'Παλέτες γεμάτου φορτηγού' };
  try {
    const s = await ctFetch('/costs/settings');
    m.querySelector('.ct-mbody').innerHTML = (s.records || []).map(r => `
      <div class="ct-srow"><span>${labels[r.key] || r.key}</span>
      <input type="number" step="0.001" id="ctS_${r.key}" value="${r.value}">
      <button class="ct-btn" onclick="ctSaveSetting('${r.key}')">Αποθήκευση</button></div>`).join('') +
      (_ct.pnlStoredAt
        ? '<div class="ct-note">Μόνο ιδιοκτήτης. Οι αλλαγές μετρούν σε ΟΛΟΥΣ τους υπολογισμούς PnL. Η λίστα τις δείχνει μέσα σε 5 λεπτά, η εκτύπωση αμέσως.</div>'
        : '<div class="ct-note">Μόνο ιδιοκτήτης. Οι αλλαγές επηρεάζουν ΟΛΟΥΣ τους υπολογισμούς PnL άμεσα (τα views διαβάζουν live).</div>');
  } catch (e) { m.querySelector('.ct-mbody').innerHTML = 'Σφάλμα: ' + ctEsc(e.message); }
}
async function ctSaveSetting(key) {
  try {
    await ctFetch('/costs/settings', { method: 'PATCH', body: { key, value: parseFloat(document.getElementById('ctS_' + key).value) } });
    await ctReload(); alert(_ct.pnlStoredAt ? 'Αποθηκεύτηκε. Τα PnL θα ενημερωθούν μέσα σε 5 λεπτά.' : 'Αποθηκεύτηκε — τα PnL ενημερώθηκαν.');
  } catch (e) { alert('Σφάλμα: ' + e.message); }
}

function ctCloseAll() {
  document.getElementById('ctOverlay')?.classList.remove('open');
  document.getElementById('ctPanel')?.classList.remove('open');
  document.getElementById('ctModal')?.classList.remove('open');
}

// ── scoped styles (TMS tokens) ───────────────────────────────────
function ctStyles() { return `<style>
/* Tokens only (DESIGN.md #1): every colour below is a :root variable of
   assets/style.css — the module owns no colour of its own. Six sizes,
   4/8/12/16/24/32 spacing, 6px / 9999px radii (DESIGN.md Γ, Δ). */
#ctLede,#ctList,#ctRecon,.ct-stake,.ct-toolbar,.ct-toolbar span,.ct-card,.ct-eq,.ct-panel,.ct-modal{font-size:14px}
.ct-rolechip{display:inline-flex;align-items:center;font-size:11px;font-weight:700;padding:2px 8px;border-radius:9999px;background:var(--warn-bg);color:var(--warn);vertical-align:middle}
/* StakeBanner (Figma 6:31): το διακύβευμα + η εξίσωση, σε ΕΝΑ λευκό μπλοκ */
.ct-stake{background:var(--surface-card);border:1px solid var(--border);border-radius:6px;padding:16px 24px;margin-bottom:12px;display:flex;flex-direction:column;gap:12px}
.ct-stop{display:flex;align-items:baseline;justify-content:space-between;gap:16px;flex-wrap:wrap}
.ct-stop .t{font-family:'Syne',sans-serif;font-weight:700;font-size:18px;color:var(--text)}
/* Pending revenue is an attention figure (costs still owed) → --warn. Not
   accent: accent is the one primary action of the page, nothing else. */
.ct-stop .stake{font-size:14px;font-weight:700;color:var(--warn)}
.ct-eq{display:flex;align-items:baseline;gap:24px;background:var(--surface-sunken);border-radius:6px;padding:12px 16px;flex-wrap:wrap}
.ct-eqi{display:inline-flex;align-items:baseline;gap:8px}
.ct-eqi .l{font-size:12px;text-transform:uppercase;letter-spacing:.02em;color:var(--text-mid)}
.ct-eqi .nv{font-size:18px;font-weight:700;color:var(--text)}
.ct-eqq{font-size:11px;font-weight:600;color:var(--text-mid)}
.ct-eqi .nv.dim{color:var(--text-dim)}
.ct-eqi .nv.pos{color:var(--ok)}.ct-eqi .nv.neg{color:var(--danger)}
.ct-eq .op{font-size:18px;color:var(--text-dim)}
.ct-sfoot{font-size:13px;color:var(--text-mid)}
/* FilterRow (Figma 6:48): μία λευκή μπάρα — tabs, dropdowns, ταξινόμηση */
.ct-toolbar{display:flex;align-items:center;gap:16px;margin-bottom:16px;flex-wrap:wrap;background:var(--surface-card);border:1px solid var(--border);border-radius:6px;padding:8px 12px}
.ct-toolbar select{font-family:inherit;font-size:13px;padding:4px 8px;border:1px solid var(--border);border-radius:6px;background:var(--surface-card);color:var(--text)}
.ct-vr{width:1px;height:16px;background:var(--border)}
.ct-sorthint{font-size:13px;font-weight:500;color:var(--text-mid)}
.ct-seg{display:flex;gap:4px}
.ct-seg button{background:none;border:none;font-family:inherit;font-size:13px;font-weight:400;color:var(--text-mid);padding:4px 12px;border-radius:6px;cursor:pointer}
.ct-seg button.active{background:var(--surface-sunken);color:var(--text);font-weight:600}
.ct-seg button:disabled{color:var(--text-dim);cursor:not-allowed}
.ct-btn{display:inline-flex;align-items:center;gap:8px;padding:0 12px;height:32px;border-radius:6px;font-family:inherit;font-size:13px;font-weight:500;cursor:pointer;border:1px solid var(--border);background:var(--surface-card);color:var(--text)}
.ct-btn:hover{border-color:var(--text-dim)}
.ct-btn.ct-primary{background:var(--accent);color:var(--surface-card);border-color:var(--accent);font-weight:600}
.ct-btn.ct-primary:hover{background:var(--accent-hover);border-color:var(--accent-hover)}
/* Per-card «+ Καταχώρηση κοστών» is not THE primary action (accent ≤ 2 per
   screen, DESIGN.md Β) — a bold outline says «do this» without the blue. */
.ct-btn.ct-accbtn{font-weight:600;border-color:var(--text-mid)}
.ct-btn.ct-navy{font-weight:600}
.ct-tbl{width:100%;background:var(--surface-card);border:1px solid var(--border);border-radius:6px;border-collapse:separate;border-spacing:0;overflow:hidden}
.ct-tbl th{font-size:11px;text-transform:uppercase;letter-spacing:.5px;color:var(--text-mid);text-align:left;padding:8px 12px;border-bottom:1px solid var(--border);background:var(--surface-sunken)}
.ct-tbl td{padding:8px 12px;border-bottom:1px solid var(--border);font-size:13px}
.ct-tbl tbody tr{cursor:pointer}.ct-tbl tbody tr:hover{background:var(--surface-sunken)}.ct-tbl tr:last-child td{border-bottom:none}
.ct-num{text-align:right}.ct-mono{font-variant-numeric:tabular-nums}
.ct-mgn{font-size:12px;font-weight:600;color:var(--text)}
.ct-mgn.neg{color:var(--danger)}.ct-mgn.dim{color:var(--text-dim)}
/* Positive-margin badge: outline in --ok. The token set has no tinted green
   fill, and inventing one would be a 19th colour. */
.ct-mbadge{display:inline-block;padding:2px 8px;border-radius:9999px;font-size:12px;font-weight:600;border:1px solid var(--ok);color:var(--ok);background:var(--surface-card)}
/* StatusChip (Figma 7:41): χρώμα ΚΑΙ λέξη — πράσινο μόνο το ολοκληρωμένο */
.ct-badge{display:inline-block;padding:2px 8px;border-radius:9999px;font-size:12px;font-weight:600;white-space:nowrap;background:var(--surface-sunken);color:var(--text-mid);border:1px solid transparent}
.ct-b-run{color:var(--text)}
.ct-b-done,.ct-b-final{background:var(--surface-card);border-color:var(--ok);color:var(--ok)}
.ct-b-canc{color:var(--text-dim)}
.ct-empty{background:var(--surface-card);border:1px dashed var(--border);border-radius:6px;padding:32px;text-align:center;color:var(--text-mid);font-size:14px}
/* Failure ≠ empty (DESIGN.md #7): the error card is amber, the empty card grey dashed */
.ct-empty.ct-fail{border:1px solid var(--warn-border);background:var(--warn-bg);color:var(--warn)}
/* TripCard (Figma 7:86): δοχείο, ζώνες με gap 12 και 1px διαχωριστικά. Depth
   by border, not shadow (DESIGN.md Δ) — the card does not float. */
.ct-card{background:var(--surface-card);border:1px solid var(--border);border-radius:6px;padding:16px;margin-bottom:12px;cursor:pointer;display:flex;flex-direction:column;gap:12px;transition:border-color .15s}
.ct-card:hover{border-color:var(--text-dim)}
.ct-div{height:1px;background:var(--border)}
.ct-chead{display:flex;align-items:center;justify-content:space-between;gap:12px}
.ct-chl{display:flex;align-items:center;gap:12px;flex-wrap:wrap}
.ct-chl .code{font-weight:700;font-size:14px;color:var(--text)}
.ct-chl .plate{font-size:12px;color:var(--text-mid)}
.ct-vr12{width:1px;height:12px;background:var(--border)}
.ct-chl .dates{font-size:13px;color:var(--text-mid)}
.ct-clegs{display:flex;flex-direction:column;gap:8px}
.ct-leg{display:flex;align-items:baseline;gap:12px;font-size:13px}
.ct-leg .rt{flex:1;font-weight:500;color:var(--text);min-width:0}
.ct-leg .arr{color:var(--text-dim)}
.ct-leg .ldate{font-size:13px;color:var(--text-mid);white-space:nowrap}
/* 72px σταθερή στήλη ποσών (Figma): χωρίς αυτήν τα ποσά δεν στοιχίζονται */
.ct-leg .lamt{width:72px;text-align:right;font-weight:700;color:var(--text);white-space:nowrap}
.ct-leg.ct-noret{color:var(--warn);display:block}
/* Direction chip: the word carries the meaning (DESIGN.md #2) — dark = export,
   sunken = import; no tinted blue exists in the token set. */
.dchip{display:inline-block;font-size:11px;font-weight:700;letter-spacing:.02em;padding:2px 8px;border-radius:9999px;flex-shrink:0}
.dchip.exp{background:var(--surface-dark);color:var(--text-on-dark)}
.dchip.imp{background:var(--surface-sunken);color:var(--text)}
/* Εξίσωση κάρτας: ίδια γραμματική με το StakeBanner, μικρότερη κλίμακα */
.ct-eqrow{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
.ct-eqsm{background:none;padding:0;gap:16px}
.ct-eqsm .l{font-size:12px}
.ct-eqsm .nv{font-size:14px;font-weight:600}
.ct-eqsm .nv.nnet{font-weight:700}
.ct-eqsm .op{font-size:14px}
.ct-eqsm .nv.pos{color:var(--ok)}.ct-eqsm .nv.neg{color:var(--danger)}
.ct-eqnote{font-size:12px;color:var(--warn)}
.ct-locknote,.ct-dwhy{font-size:12px;color:var(--warn);background:var(--warn-bg);border:1px solid var(--warn-border);border-radius:6px;padding:4px 8px}
.ct-dwhy{display:inline-block;align-self:flex-start}
.ct-dwhy svg,.ct-locknote svg,.ct-nwarn svg{vertical-align:-2px;margin-right:2px}
/* Scrim: no token exists for the overlay tint — same rgba the app's own overlays use */
.ct-overlay{position:fixed;inset:0;background:rgba(11,25,41,.45);opacity:0;pointer-events:none;transition:.15s;z-index:var(--z-overlay,9000)}
.ct-overlay.open{opacity:1;pointer-events:auto}
/* Panel and modal float above the page → shadow allowed (DESIGN.md Δ) */
.ct-panel{position:fixed;top:0;right:-540px;width:540px;max-width:96vw;height:100vh;background:var(--surface-card);box-shadow:var(--shadow-md);transition:right .15s;z-index:calc(var(--z-overlay,9000) + 1);overflow-y:auto}
.ct-panel.open{right:0}
.ct-phead{background:var(--surface-dark);color:var(--text-on-dark);padding:16px 24px}
.ct-phead h2{font-family:'Syne',sans-serif;font-size:18px;margin:0 0 4px}
.ct-pmeta{font-size:12px;color:var(--text-dim)}
.ct-close{float:right;background:none;border:none;color:var(--text-dim);font-size:18px;cursor:pointer}
.ct-psec{padding:16px 24px;border-bottom:1px solid var(--border)}
.ct-psec h3{font-size:11px;text-transform:uppercase;letter-spacing:.6px;color:var(--text-mid);margin:0 0 8px}
.ct-duo{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.ct-m{border:1px solid var(--border);border-radius:6px;padding:12px}
.ct-mprimary{background:var(--surface-dark);border-color:var(--surface-dark);color:var(--text-on-dark)}
.ct-m .l{font-size:11px;color:var(--text-mid);text-transform:uppercase;letter-spacing:.5px}
.ct-mprimary .l,.ct-mprimary .s{color:var(--text-dim)}
/* KPI value in DM Sans, not Syne — Syne never on numbers (DESIGN.md Γ) */
.ct-m .v{font-size:18px;font-weight:700;margin-top:4px}
.ct-m .s{font-size:11px;color:var(--text-mid);margin-top:2px}
.ct-crow{display:flex;align-items:center;gap:8px;margin-bottom:8px;font-size:13px}
.ct-cl{width:128px}.ct-bar{flex:1;height:8px;background:var(--surface-sunken);border-radius:9999px;overflow:hidden}
.ct-bar i{display:block;height:100%;background:var(--text-mid);border-radius:9999px}
.ct-cv{width:72px;text-align:right;font-weight:500}.ct-cvat{width:88px;text-align:right;font-size:11px;color:var(--text-mid)}
.ct-totrow{display:flex;justify-content:space-between;font-weight:700;font-size:13px;padding-top:8px;border-top:1px dashed var(--border)}
.ct-totrow.ct-mini{font-weight:500;color:var(--text-mid);border-top:none;padding-top:2px}
.ct-lrow{display:flex;justify-content:space-between;font-size:12px;padding:4px 0;border-bottom:1px dashed var(--border)}
/* WeekGroup (round 2, 8/9): ίδια γλώσσα με το StakeBanner (κεφαλαία ετικέτα +
   Syne bold στα νούμερα δεν μπαίνει εδώ — DESIGN.md Γ: Syne μόνο σε τίτλους,
   ποτέ σε νούμερα), sticky ώστε η κεφαλίδα να μένει ορατή ενώ κυλά η λίστα. */
.ct-wk{margin-bottom:4px}
.ct-wkhead{position:sticky;top:0;z-index:var(--z-sticky,2);display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:var(--surface-sunken);border:1px solid var(--border);border-radius:6px;padding:8px 12px;margin-bottom:8px;cursor:pointer}
.ct-wktoggle{color:var(--text-mid);font-size:11px;width:10px;text-align:center;flex:none}
.ct-wklabel{font-weight:700;font-size:13px;color:var(--text)}
.ct-wkn{font-size:12px;color:var(--text-mid)}
.ct-wksum{display:flex;gap:16px;flex-wrap:wrap;margin-left:auto}
.ct-wksumi{display:inline-flex;align-items:baseline;gap:4px;font-size:12px}
.ct-wksumi .l{color:var(--text-mid)}
.ct-wksumi b{font-weight:700;color:var(--text)}
.ct-wksumi b.neg{color:var(--danger)}.ct-wksumi b.pos{color:var(--ok)}
.ct-wkbody{padding-left:2px}
/* Type subtotals (owner 4/10): a plain accounting table — words and numbers,
   no pills; rows are not links, so no pointer/hover. */
.ct-ktbl{margin-bottom:4px}
.ct-ktbl tbody tr{cursor:default}.ct-ktbl tbody tr:hover{background:none}
.ct-ktbl tfoot td{padding:8px 12px;font-size:13px;font-weight:700;border-top:1px solid var(--border);background:var(--surface-sunken)}
.ct-knote{font-size:12px;color:var(--text-mid);margin:0 0 12px}
.ct-chl .ct-kind{font-size:12px;color:var(--text-mid)}
.ct-split{margin-left:4px;font-weight:500}
.ct-modal{position:fixed;top:50%;left:50%;width:600px;max-width:94vw;max-height:90vh;overflow-y:auto;background:var(--surface-card);border-radius:6px;box-shadow:var(--shadow-md);z-index:calc(var(--z-overlay,9000) + 2);transform:translate(-50%,-46%) scale(.97);opacity:0;pointer-events:none;transition:all .15s}
.ct-modal.open{transform:translate(-50%,-50%) scale(1);opacity:1;pointer-events:auto}
.ct-wkprint{height:24px;font-size:12px;padding:0 10px;margin-left:4px}
.ct-mhead{background:var(--surface-dark);color:var(--text-on-dark);padding:12px 24px;font-family:'Syne',sans-serif;font-weight:700;font-size:18px}
.ct-mbody{padding:16px 24px}
.ct-fgrid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.ct-fgrid label{display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.4px;color:var(--text-mid)}
.ct-fgrid input,.ct-fgrid select{font-family:inherit;font-size:13px;padding:8px 12px;border:1px solid var(--border);border-radius:6px}
.ct-note{font-size:12px;color:var(--text-mid);background:var(--surface-sunken);border-radius:6px;padding:8px 12px;margin-top:12px}
.ct-note.ct-nwarn{color:var(--warn);background:var(--warn-bg);border:1px solid var(--warn-border);margin:0 0 8px}
.ct-srow{display:grid;grid-template-columns:1fr 128px auto;gap:8px;align-items:center;padding:8px 0;border-bottom:1px dashed var(--border);font-size:13px}
.ct-srow input{font-family:inherit;font-size:13px;padding:8px 12px;border:1px solid var(--border);border-radius:6px;text-align:right}
@media(max-width:768px){.ct-fgrid{grid-template-columns:1fr}.ct-duo{grid-template-columns:1fr}.ct-leg{flex-wrap:wrap}.ct-leg .lamt{width:auto}.ct-eq{gap:12px;padding:12px}.ct-wksum{gap:10px}}
</style>`; }
