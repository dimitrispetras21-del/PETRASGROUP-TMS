// ═══════════════════════════════════════════════
// MODULE — INTERNATIONAL ORDERS  v4
// ═══════════════════════════════════════════════
(function() {
'use strict';

const INTL_ORDERS = { data: [], selectedId: null };
let _intlPeriod = '60'; // '60' | '180' | 'all'

// ─── Ref data: delegates to shared form-helpers.js ──
const _loadLocations = fhLoadLocations;
const _searchClients = fhSearchClients;
const _resolveClientName = fhResolveClientName;

function _clientName(f) {
  return fhClientName(f['Client']);
}
function _cleanSummary(s) {
  if (!s) return '—';
  // Airtable formula wraps location names in quotes and joins with /
  // Strip all quotes, clean up slashes, trim
  return escapeHtml(s.replace(/["']+/g,'').replace(/\s*\/\s*/g, ' / ').replace(/\s*\/\s*$/, '').trim() || '—');
}
// Get total pallets from ORDER_STOPS loading stops
function _stopsTotalPallets(orderId) {
  const stops = (window._intlStopsByOrder || {})[orderId];
  if (!stops || !stops.length) return 0;
  return stops.filter(s => s.fields[F.STOP_TYPE] === 'Loading')
    .reduce((sum, s) => sum + (s.fields[F.STOP_PALLETS] || 0), 0);
}

// ─── Alignment pass (παρτίδα 3, Figma w4-orders-interaction-spec 208:724) ──
// Owner 30/8: the layout STAYS; only colour, typography, card, motion.
// Everything below is display-only. DB values (Export/Pending/…) are never
// rewritten: filters, sorting, CSV and writes keep reading the raw field.
const _oiLocMeta = {};   // locId → {name, city, country} for the card's stop lines
// Partial loads speak (DESIGN #7): each secondary fetch that fails adds one
// line above the table saying what is missing and what that does NOT mean.
const _oiLoadWarns = [];
const _OI_WARN_REF   = 'Τα στοιχεία στόλου και συνεργατών δεν φορτώθηκαν — η στήλη ΑΝΑΘΕΣΗ δείχνει «—». Δεν σημαίνει ότι δεν έχει γίνει ανάθεση. Ξαναδοκίμασε με Ανανέωση.';
const _OI_WARN_LOC   = 'Οι τοποθεσίες δεν φορτώθηκαν — λείπει η πόλη/χώρα κάτω από τα ονόματα. Δεν σημαίνει ότι δεν έχουν καταχωρηθεί. Ξαναδοκίμασε με Ανανέωση.';
const _OI_STATUS = {
  'Pending':    { gr: 'Σε αναμονή',   dot: 'pending' },
  'Assigned':   { gr: 'Ανατεθειμένη', dot: 'assigned' },
  'In Transit': { gr: 'Σε μεταφορά',  dot: 'transit' },
  'Delivered':  { gr: 'Παραδόθηκε',   dot: 'delivered' },
  'Invoiced':   { gr: 'Τιμολογήθηκε', dot: 'invoiced' },
  'Cancelled':  { gr: 'Ακυρώθηκε',    dot: 'cancelled' },
};
const _OI_DIR_W  = { Export: 'Εξαγωγή',   Import: 'Εισαγωγή' };
const _OI_REEFER = { 'Continuous': 'Συνεχής', 'Start-Stop': 'Start-Stop', 'No temp': 'Χωρίς ψύξη' };
function _oiDate(d) { return d ? new Date(d).toLocaleDateString('el-GR', { day: 'numeric', month: 'numeric' }) : '—'; }
// Unknown ≠ zero (DESIGN.md #3): null/'' → «—»; a real number, 0 included, prints.
function _oiMoney(v) { return (v === null || v === undefined || v === '') ? '—' : '€ ' + Number(v).toLocaleString('el-GR'); }
function _oiStops(orderId, type) {
  const stops = (window._intlStopsByOrder || {})[orderId];
  if (!stops || !stops.length) return [];
  return stops.filter(s => s.fields[F.STOP_TYPE] === type)
    .sort((a, b) => (a.fields[F.STOP_NUMBER] || 0) - (b.fields[F.STOP_NUMBER] || 0));
}
function _oiLocOf(stop) {
  const arr = stop.fields[F.STOP_LOCATION];
  const id = Array.isArray(arr) ? arr[0] : null;
  const m = id ? _oiLocMeta[id] : null;
  return { id, name: m?.name || (id ? (_fhLocationsMap[id] || id.slice(-6)) : '?'), city: m?.city || '', country: m?.country || '' };
}
function _oiCloseCard() {
  const p = document.getElementById('intlDetail'); if (!p) return;
  // The floating read-only card (Weekly Εθνικών → VS load) is created on
  // demand; removing it leaves the Weekly page with no hidden panel behind.
  // The static panel of the Διεθνείς Παραγγελίες page only hides (as before).
  if (p.classList.contains('oi-ro-float')) p.remove(); else p.classList.add('hidden');
}

// Module-scoped styles, tokens only (DESIGN.md #1) — same pattern as the
// locations card. style.css is the integrator's file, not this unit's.
function _oiEnsureStyles() {
  if (document.getElementById('oiStyles')) return;
  const st = document.createElement('style'); st.id = 'oiStyles'; st.textContent = _oiCss();
  document.head.appendChild(st);
}
function _oiCss() { return `
.oi-num{font-variant-numeric:tabular-nums}
.oi-layout .entity-detail-panel{width:480px;flex-shrink:0;display:flex;flex-direction:column;background:var(--surface-card);border-left:1px solid var(--border);position:relative;z-index:var(--z-raised);box-shadow:var(--shadow-panel);transition:none;overflow-y:auto;overflow-x:hidden}
.oi-layout .entity-detail-panel.hidden{display:none;width:0;border-left:none;box-shadow:none}
.oi-layout .entity-detail-panel:not(.hidden){animation:oi-slide var(--duration-fast) var(--ease-out)}
@keyframes oi-slide{from{transform:translateX(100%)}to{transform:none}}
.oi-card-head{background:var(--surface-dark);color:var(--text-on-dark);padding:16px 24px;flex-shrink:0}
.oi-card-title{display:flex;align-items:flex-start;gap:8px;font-family:'Syne',sans-serif;font-weight:700;font-size:18px;line-height:24px;letter-spacing:1px;text-transform:uppercase}
.oi-card-title span{flex:1;overflow-wrap:anywhere}
.oi-close{background:none;border:0;color:var(--text-dim);font-size:18px;line-height:18px;cursor:pointer;padding:0 4px;font-family:inherit}
.oi-close:hover{color:var(--text-on-dark)}
.oi-card-sub{font-size:12px;color:var(--text-dim);margin-top:4px}
.oi-chips{display:flex;flex-wrap:wrap;gap:4px;margin-top:8px}
.oi-chip{display:inline-block;padding:0 8px;line-height:20px;border-radius:9999px;border:1px solid var(--border-dark);font-size:11px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;color:var(--text-on-dark)}
/* On navy the semantic tokens are too dark to read as text (--warn 2.3:1,
   --danger 2.5:1), so warn borrows its own light background as ink and the
   two red states are filled tiles with light text. No on-dark semantic token
   exists yet — noted for the owner. */
.oi-chip-warn{color:var(--warn-bg);border-color:var(--warn-bg)}
.oi-chip-bad{background:var(--danger);border-color:var(--danger)}
.oi-chip-unassigned{background:var(--unassigned);border-color:var(--unassigned)}
.oi-sect{padding:12px 24px;border-top:1px solid var(--border)}
.oi-sect:first-of-type{border-top:none}
.oi-sect-alt{background:var(--surface-sunken)}
.oi-sect-t{font-family:'Syne',sans-serif;font-weight:700;font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:var(--text-mid);margin-bottom:4px}
.oi-kv{display:flex;justify-content:space-between;align-items:baseline;gap:8px;padding:4px 0;font-size:13px}
.oi-kv .k{color:var(--text-mid);font-size:12px;flex-shrink:0}
.oi-kv .v{font-weight:600;text-align:right;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
.oi-kv .v.miss{font-weight:400;color:var(--text-dim)}
.oi-kv .v.warn{color:var(--warn)}
.oi-stop{display:flex;align-items:baseline;gap:8px;padding:4px 0;font-size:13px}
.oi-stop .d{color:var(--text-mid);font-size:12px;min-width:32px}
.oi-stype{display:inline-block;border:1px solid var(--border);border-radius:6px;padding:0 8px;font-size:11px;line-height:16px;font-weight:700;letter-spacing:.5px;text-transform:uppercase;color:var(--text-mid);white-space:nowrap}
.oi-stop .n{flex:1;font-weight:600;overflow-wrap:anywhere}
.oi-stop .q{font-weight:700;white-space:nowrap}
.oi-note{font-size:12px;color:var(--warn);line-height:1.4}
.oi-text{font-size:12px;color:var(--text-mid);line-height:1.5;white-space:pre-wrap}
.oi-links{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;margin-top:4px}
.oi-link{background:none;border:0;padding:0;font:inherit;font-size:12px;font-weight:500;color:var(--accent-text);cursor:pointer}
.oi-link:hover{text-decoration:underline}
.oi-link-danger{color:var(--danger)}
.oi-sep{color:var(--text-dim)}
.oi-balance{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.oi-balance:empty{display:none}
.oi-bal{display:inline-block;padding:4px 8px;border-radius:6px;font-size:12px;font-weight:500;border:1px solid var(--border)}
.oi-bal-bad{border-color:var(--danger);color:var(--danger)}
.oi-bal-warn{background:var(--warn-bg);border-color:var(--warn-border);color:var(--warn)}
/* Δ6: NOT scoped to .oi-layout — these live in the modal, which is a sibling
   of #content, not a descendant of the list layout. */
.oi-req-msg{color:var(--danger);font-size:11px;line-height:1.3;margin-top:4px}
.oi-req-bad{border-color:var(--danger)}
/* «Κατά CMR» (owner 7/10) shares the label row of «Θερμοκρασία °C». */
.oi-temp-head{display:flex;justify-content:space-between;align-items:center;gap:8px}
.oi-cmr-tick{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--text-mid);cursor:pointer;white-space:nowrap}
.oi-cmr-tick input{width:14px;height:14px;margin:0}
#f_Temp:disabled{background:var(--surface-sunken);color:var(--text-mid);cursor:not-allowed}
/* Scan / duplicate banners in the modal — same three voices as the list strips. */
.oi-banner{padding:8px 12px;border-radius:6px;margin-bottom:8px;font-size:12px;font-weight:600;border:1px solid var(--border);background:var(--surface-sunken);color:var(--text)}
.oi-banner-warn{background:var(--warn-bg);border-color:var(--warn-border);color:var(--warn)}
.oi-banner-bad{border-color:var(--danger);color:var(--danger)}
.oi-banner a{color:inherit;text-decoration:underline;font-weight:700}
.oi-banner small{display:block;font-weight:400;font-size:11px;margin-top:4px}
/* Stock lots (057): the lot box of the form and the locked fields of a piece. */
.oi-locked{background:var(--surface-sunken);color:var(--text-mid);cursor:not-allowed}
div.oi-locked{display:flex;align-items:center;font-size:13px}
.oi-lot{margin:0 0 16px;padding:12px;border:1px solid var(--border);border-radius:8px;background:var(--surface-sunken)}
.oi-lot-ck{display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer}
.oi-lot-ck input{width:15px;height:15px;margin:0}
.oi-lot-ck-off{color:var(--text-dim);cursor:not-allowed}
.oi-lot-wh{max-width:420px}
.oi-lot-hint{font-size:11px;line-height:1.3;color:var(--text-mid);margin-top:4px}
.oi-lot-hint.bad{color:var(--danger)}
.oi-lot-off{margin-top:8px;font-size:12px;line-height:1.4;color:var(--warn)}
.oi-charge-h{font-weight:700}
.oi-charge-h span{font-weight:400;color:var(--text-mid)}
.oi-charge-row{display:flex;align-items:center;gap:8px;margin-top:6px;flex-wrap:wrap}
.oi-charge-row .form-input{width:140px;font-variant-numeric:tabular-nums}
.oi-banner small.oi-charge-bad{color:var(--danger);font-weight:600}
.oi-banner small.oi-charge-ok{color:var(--ok);font-weight:600}
.oi-banner small.oi-charge-dim{color:var(--text-mid);font-weight:400}
.oi-banner small.oi-charge-warn{color:var(--warn);font-weight:600}
.oi-charge-u{font-size:13px;color:var(--text-mid)}
/* ── The new international form (owner 8/11, Figma 2590:7735 Φ1–Φ6): the language of the Weekly «Ανάθεση» form
   (wn5f: 34px controls, DM Sans labels 12px, section heads 10.5px spaced, one summary line on the sunken surface).
   Tokens only (no hex): the wi4 palette of :root. ── */
/* owner 8/11 (round 2): «λίγο μεγαλύτερη, με λίγο μεγαλύτερα τα πεδία» — 24000 kg, -18 °C, 12500 €, 33 παλέτες,
   06:00–14:30 whole at 1280 and 1440 */
.modal.modal--oi2{width:960px;max-width:96vw}
.oi2{display:flex;flex-direction:column;gap:12px;font-size:13px;color:var(--wi4-ink)}
.oi2-sec{display:flex;align-items:center;gap:14px;margin-top:6px;font:600 10.5px 'DM Sans',sans-serif;letter-spacing:1.2px;text-transform:uppercase;color:var(--wi4-grey-3)}
.oi2-sec .oi-lot-ck{font:400 12.5px 'DM Sans',sans-serif;letter-spacing:0;text-transform:none;color:var(--wi4-grey-1)}
.oi2-f{display:flex;flex-direction:column;gap:5px;min-width:0;font-size:12px;color:var(--wi4-grey-1)}
.oi2 .form-input{height:34px;padding:0 10px;box-sizing:border-box;border:1px solid var(--wi4-ctl);border-radius:6px;background:var(--surface-card);font-size:13px;color:var(--wi4-ink)}
.oi2 .form-input:disabled{background:var(--wi4-chip);color:var(--wi4-grey-1)}
.oi2 .oi2-num{text-align:right;font-variant-numeric:tabular-nums}
.oi2-r3{display:grid;grid-template-columns:minmax(0,340px) minmax(0,260px) 160px;gap:12px;align-items:start}
.oi2-cargo{display:grid;grid-template-columns:minmax(120px,1fr) 96px 84px max-content max-content max-content;gap:10px;align-items:start}
.oi2-seg{display:inline-flex;align-items:stretch;height:34px;padding:3px;gap:2px;box-sizing:border-box;border-radius:7px;background:var(--wi4-chip);width:max-content}
.oi2-seg button,.oi2-seg label{display:inline-flex;align-items:center;padding:0 9px;border:none;border-radius:5px;background:none;font:500 12.5px 'DM Sans',sans-serif;color:var(--wi4-grey-1);cursor:pointer}
.oi2-seg label input{position:absolute;opacity:0;pointer-events:none;width:0;height:0}
.oi2-seg button.on,.oi2-seg label.on{background:var(--surface-card);color:var(--wi4-ink);font-weight:600;box-shadow:var(--shadow-sm,0 1px 2px rgba(16,24,40,.08))}
.oi2-seg.locked button,.oi2-seg.locked label{cursor:default;color:var(--wi4-grey-3)}
.oi2-seg.locked button.on,.oi2-seg.locked label.on{color:var(--wi4-grey-1)}
.oi2-seg.oi-req-bad,.oi2-seg[style*="border-color"]{outline:1.5px solid var(--wi4-red)}
.oi2-hint{font-size:11px;line-height:1.3;color:var(--wi4-grey-2)}
.oi2-hint:empty{display:none}
/* the CHEP / Industrial lock note is said in the summary («χωρίς ανταλλαγή (CHEP)»); only a missing answer shows here */
#oi2 #f_PalletExchHint:not([data-err]){display:none}
.oi2 .oi-temp-head{display:flex;align-items:center;gap:8px;justify-content:flex-start}
.oi2 .oi-cmr-tick{font-size:11px;color:var(--wi4-grey-2);gap:4px}
.oi2 .oi-cmr-tick input{width:12px;height:12px}
.oi2-prefill{display:flex;align-items:center;gap:8px}
.oi2-prefill[hidden]{display:none}
.oi2-chip{display:inline-flex;align-items:center;height:22px;padding:0 7px;border:1px solid var(--wi4-ctl);border-radius:4px;background:var(--wi4-chip);font-size:11.5px;color:var(--wi4-grey-1)}
.oi2-link{border:none;background:none;padding:0;font:500 12.5px 'DM Sans',sans-serif;color:var(--accent);cursor:pointer}
.oi2-pts{display:flex;flex-direction:column;gap:8px}
.oi2-rows{display:flex;flex-direction:column;gap:8px}
.oi2-th,.oi2-stop{display:grid;grid-template-columns:minmax(0,1fr) 136px 164px 72px 64px 40px 22px;gap:8px;align-items:center}
#oi2sec_l .oi2-th,#oi2sec_l .oi2-stop{grid-template-columns:minmax(0,1fr) 128px 136px 164px 72px 64px 40px 22px}
.oi2-th{font-size:11px;color:var(--wi4-grey-2)}
.oi2-th .r{text-align:right}
.oi2-c-loc{position:relative;min-width:0}
.oi2-c-loc .oi-loc-msg{position:absolute;left:0;top:100%;white-space:nowrap}
.oi2-c-ex,.oi2-c-vs{display:flex;align-items:center;justify-content:center;gap:4px;visibility:hidden}
.oi2-c-ex input[type=checkbox],.oi2-c-vs input[type=checkbox],.oi2-vshead input{width:15px;height:15px;margin:0;accent-color:var(--accent)}
.oi2.ex-col .oi2-c-ex,.oi2.ex-fix .oi2-c-ex{visibility:visible}
.oi2 .oi2-exn{display:none;width:58px}
.oi2.ex-fix #oi2sec_l .oi2-exn{display:block}
.oi2.ex-fix #oi2sec_l .oi2-c-ex input[type=checkbox]{display:none}
.oi2.ex-fix:not(.ex-col) #oi2sec_u .oi2-c-ex{visibility:hidden}
.oi2-pts.vs-col .oi2-c-vs{visibility:visible}
.oi2-vshead{display:inline-flex;align-items:center;gap:5px;font-size:11px;color:var(--wi4-grey-2);cursor:pointer}
.oi2-hrs{position:relative;min-width:0}
.oi2-hrs-all{width:100%;height:34px;display:flex;align-items:center;justify-content:space-between;gap:6px;padding:0 10px;box-sizing:border-box;border:1px solid var(--wi4-ctl);border-radius:6px;background:var(--surface-card);font:400 12.5px 'DM Sans',sans-serif;color:var(--wi4-grey-2);cursor:pointer}
.oi2-hrs-win{display:none;align-items:center;gap:3px}
.oi2-hrs.open .oi2-hrs-all{display:none}
.oi2-hrs.open .oi2-hrs-win{display:flex}
.oi2 .oi2-hm{flex:1 1 0;min-width:0;padding:0 4px;font-variant-numeric:tabular-nums}
.oi2-dash{font-size:13px;color:var(--wi4-grey-2)}
.oi2-rm{height:34px;padding:0;border:none;background:none;font-size:16px;color:var(--wi4-grey-3);cursor:pointer}
.oi2-add{align-self:flex-start;border:none;background:none;padding:0;font:500 12.5px 'DM Sans',sans-serif;color:var(--accent);cursor:pointer}
.oi2-sum{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:12px 14px;border-radius:8px;background:var(--surface-sunken);font-size:12.5px;color:var(--wi4-grey-1)}
.oi2-sum b{font-weight:700;color:var(--wi4-ink)}
.oi2-sum .warn{color:var(--wi4-amber)}
.oi2-dot{color:var(--wi4-grey-3)}
.oi2-vschip{display:inline-flex;align-items:center;height:22px;padding:0 8px;border:1px solid var(--wi4-info-line);border-radius:4px;font-size:11.5px;color:var(--accent)}
.oi2-notes{display:grid;grid-template-columns:minmax(0,1fr) max-content max-content;gap:12px;align-items:end}
.oi2 textarea.oi2-ta{height:auto;min-height:34px;padding:7px 10px;resize:vertical;line-height:1.4}
.oi2-docs .od-form-head{display:flex;align-items:center;gap:8px;height:34px}
.oi2-docs .od-form-pick{border:none;background:none;padding:0;color:var(--accent);font:500 12.5px 'DM Sans',sans-serif;box-shadow:none}
.oi2-ck{display:inline-flex;align-items:center;gap:6px;height:34px;font-size:12.5px;color:var(--wi4-grey-1);cursor:pointer}
.oi2-ck input{width:14px;height:14px;margin:0}
.oi2 .oi-lot{margin:0}
#modalTitle:has(> .oi2-hpdf),#modalTitle:has(> .oi2-hsub){display:flex;align-items:center;flex:1;min-width:0;margin-right:12px}
#modalTitle .oi2-hsub{margin-left:12px;font:400 12.5px 'DM Sans',sans-serif;color:var(--wi4-grey-2)}
#modalTitle .oi2-hsub.chip{padding:2px 7px;border:1px solid var(--wi4-info-line);border-radius:4px;font-size:11.5px;color:var(--accent)}
#modalTitle .oi2-hpdf{margin-left:auto;height:28px;padding:0 10px;border:1px solid var(--wi4-info-line);border-radius:5px;background:var(--surface-card);font:500 12px 'DM Sans',sans-serif;color:var(--accent);cursor:pointer}
#modalFooter .oi2-dup{margin-right:auto}
#modalFooter .oi2-save{background:var(--surface-dark);border-color:var(--surface-dark);color:var(--surface-card);font-weight:600}
#modalFooter .oi2-save:hover{background:var(--wi4-ink)}
`; }

// ─── Main ───────────────────────────────────────
// Since 28/9/2026 (owner: one «Παραγγελίες» page) the LIST is drawn by
// modules/orders_catalog.js for both types. This module keeps what is really
// international: the data load (orders; names in the background; stops per
// card), the card, the form, the scan and every cascade. The catalog calls
// loadOrdersIntlData(); the card opens in the catalog's own layout.
async function _intlLoad() {
  _oiLoadWarns.length = 0;
    // Date range filter based on period dropdown
    const _intlDateFormula = OrdersList.periodFormula(_intlPeriod);
    // Perf 29/9 (owner «ok για κατάλογο»): the list paints on the orders
    // alone. Names (clients, places, fleet) arrive in the background
    // (INTL_ORDERS.namesReady → the catalog repaints once, showing «…» until
    // then, never «—» or a record id); the stops load when a card opens.
    // Before, the first row waited on the whole reference preload (20 pages of
    // CLIENTS, 12 of LOCATIONS on a cold cache), a second full LOCATIONS read,
    // every order's stops in sequential batches, and the client-name batches.
    const [records] = await Promise.all([
      atGet(TABLES.ORDERS, _intlDateFormula || '', false),
      // Scan round 3: paperclip badge index. Never rejects (core/order-docs.js
      // logs its own warning and returns an empty index) — one request in
      // parallel with ORDERS, so the rows read an already-settled index.
      (typeof OrderDocs !== 'undefined' ? OrderDocs.preloadIndex() : Promise.resolve()),
    ]);
    records.sort((a,b) => (b.fields['Loading DateTime']||'').localeCompare(a.fields['Loading DateTime']||''));
    // Wave 3 (owner 6/9, FEATURES.ORDER_SPLIT): a leg is the parent's own
    // execution detail, not a second customer order — the list shows the
    // parent once (chip «2 σκέλη» in the catalog row), legs stay reachable only via
    // the base ORDERS table. No fields[] restriction on this fetch, so
    // 'Parent Order' is already present when it exists — pure client-side
    // filter, no request-shape change on the off-path.
    INTL_ORDERS.legParents = null;
    let _oiVisible = records;
    if (typeof FEATURES !== 'undefined' && FEATURES.ORDER_SPLIT) {
      const legParents = new Set();
      records.forEach(r => { const p = getLinkedId(r.fields['Parent Order']); if (p) legParents.add(p); });
      INTL_ORDERS.legParents = legParents;
      _oiVisible = records.filter(r => !getLinkedId(r.fields['Parent Order']));
    }
    INTL_ORDERS.data = _oiVisible;
    INTL_ORDERS.selectedId = null;
    // Stops belong to the card now (_oiLoadCardStops): a fresh list forgets
    // the old ones so a reopened card reads them again.
    window._intlStopsByOrder = {};
    window._intlStopsFailed = {};
    INTL_ORDERS.namesReady = _intlLoadNames(records);
  return INTL_ORDERS.data;
}

// The names the rows show: fleet/partners/locations (ΑΝΑΘΕΣΗ, ΦΟΡΤΩΣΗ,
// ΠΑΡΑΔΟΣΗ read the reference preload), the location labels of the form and
// card, and the client names. Resolves to the warnings to show — never rejects:
// a failed part is SAID above the list (what is missing · what it does not mean).
async function _intlLoadNames(records) {
  const warns = [];
  if (typeof preloadReferenceData === 'function') {
    try { await preloadReferenceData(); }
    catch (e) { console.warn('orders_intl: ref data', e); warns.push(_OI_WARN_REF); }
  }
  try { await _loadLocations(); } catch (e) { console.warn('orders_intl: locations', e); warns.push(_OI_WARN_LOC); }
  const clientIds = [...new Set(records.map(r=>(r.fields['Client']||[])[0]).filter(Boolean))];
  try { await fhBatchResolveClients(clientIds); } catch (e) { console.warn('orders_intl: client names', e); }
  return warns;
}

// City/country of every location for the card's stop lines — the same single
// LOCATIONS read the reference preload makes (fhLocationRecords). Once.
async function _oiLoadLocMeta() {
  if (Object.keys(_oiLocMeta).length) return;
  (await fhLocationRecords()).forEach(l => {
    // One list everywhere (owner 5/9): resolve to the Greek name once here
    // so every reader of _oiLocMeta (the card's stop lines) gets it
    // for free, whatever spelling/code the location record still stores.
    const rawCountry = l.fields['Country'] || '';
    _oiLocMeta[l.id] = { name: l.fields['Name'] || '', city: l.fields['City'] || '',
      country: rawCountry && typeof countryName === 'function' ? countryName(rawCountry) : rawCountry };
  });
}

// The card's stops, read when the card opens (perf 29/9 — the list used to
// read every order's stops before its first row). One request: the order
// record already carries its stop ids. Repaints the card if it is still the
// one open; a failure is said IN the card, never shown as «no stops».
async function _oiLoadCardStops(rec) {
  const recId = rec.id;
  const ids = rec.fields['ORDER STOPS'] || [];
  try {
    const [recs] = await Promise.all([
      ids.length ? atGetAll(TABLES.ORDER_STOPS, { filterByFormula: `OR(${ids.map(id => `RECORD_ID()="${id}"`).join(',')})` }, false) : [],
      _oiLoadLocMeta().catch(e => console.warn('orders_intl: location meta', e)),
    ]);
    window._intlStopsByOrder[recId] = recs.filter(sr => getLinkedId(sr.fields[F.STOP_PARENT_ORDER]) === recId);
    delete window._intlStopsFailed[recId];
  } catch (e) {
    console.warn('orders_intl: card stops', e);
    window._intlStopsFailed[recId] = true;
  }
  if (INTL_ORDERS.selectedId !== recId) return;
  const panel = document.getElementById('intlDetail');
  if (!panel || panel.classList.contains('hidden')) return;
  const top = panel.scrollTop;
  panel.innerHTML = _oiCardHtml(rec);
  panel.scrollTop = top;
  // «Εβδομάδα» mounts its «Τιμολόγηση» section in this card on every paint (owner 8/11); no-op elsewhere.
  if (typeof OrdersWeekView !== 'undefined' && OrdersWeekView.cardPainted) OrdersWeekView.cardPainted(panel);
}

// Loader for the catalog: period = '60' | '180' | 'all' (same select as before).
async function loadOrdersIntlData(period) {
  if (period) _intlPeriod = period;
  await _intlLoad();
  _oiEnsureStyles();
  return { records: INTL_ORDERS.data, warns: _oiLoadWarns.slice(), legParents: INTL_ORDERS.legParents, namesReady: INTL_ORDERS.namesReady };
}

// Kept for its callers (form submit, delete, pre-order, scan, retry buttons):
// «redraw the international list» now means «redraw the Orders page» — or open
// it on the international scope when the user is elsewhere (as before: a save
// from another page used to land on this list).
function renderOrdersIntl() {
  if (typeof currentPage !== 'undefined' && currentPage === 'orders' && typeof OrdersHub !== 'undefined') return OrdersHub.refresh();
  return Promise.resolve(navigate('orders_intl'));
}

// After an in-place change to ONE order (pallet sheets): update that
// row on the Orders page and keep the card open — never repaint the old list
// container, which no longer exists (it would throw after the write succeeded).
function _intlRepaintOne(rec) {
  if (typeof OrdersCatalog !== 'undefined' && rec) OrdersCatalog.updateRecord('intl', rec);
}

// Accountant «Διόρθωση» (owner 20/10, core/order-quick-edit.js): one PATCH on
// the order row; the list row and the open card repaint from the saved record.
function intlQuickEdit(recId) {
  const rec = (INTL_ORDERS.data || []).find(r => r.id === recId);
  // Never a dead button: say it, so a missing record is heard, not guessed.
  if (!rec) { console.error('intlQuickEdit: record not loaded', recId); toast('Η παραγγελία δεν φορτώθηκε — άνοιξε ξανά τη λίστα', 'error'); return; }
  OrderQuickEdit.open(TABLES.ORDERS, rec, r => { _intlRepaintOne(r); if (INTL_ORDERS.selectedId === r.id) selectIntlOrder(r.id); });
}

// «Παραγγελίες › Εβδομάδα» opens THIS card in place (owner 2/11/2026: Ειρήνη
// must not leave the week). The card and its actions (Επεξεργασία, Διόρθωση,
// δελτία) look the order up in INTL_ORDERS.data, which only the catalog fills:
// the week's own fresh record goes in there (replacing an older copy), so the
// same card runs, not a second one (principle 3). The next catalog load
// replaces the whole list anyway.
function openIntlCardWith(rec) {
  if (!rec || !rec.id) return;
  if (!Array.isArray(INTL_ORDERS.data)) INTL_ORDERS.data = [];
  const i = INTL_ORDERS.data.findIndex(r => r.id === rec.id);
  if (i >= 0) INTL_ORDERS.data[i] = rec; else INTL_ORDERS.data.push(rec);
  _oiEnsureStyles();
  selectIntlOrder(rec.id);
}

// ─── Detail Panel (card, Figma 204:1395 · pattern w2-location-card 230:821) ──
function selectIntlOrder(recId) {
  INTL_ORDERS.selectedId = recId;
  document.querySelectorAll('#intlTable tbody tr').forEach(tr => tr.classList.remove('selected'));
  const row = document.getElementById('irow_'+recId); if (row) row.classList.add('selected');
  const rec = INTL_ORDERS.data.find(r => r.id === recId); if (!rec) return;
  const panel = document.getElementById('intlDetail');
  // Opening is the one animation of this screen (spec §1). A click on another
  // row while open only swaps content — the class does not change, so the
  // slide does not replay. Closed = display:none AND width 0 (the 482px lesson).
  panel.classList.remove('hidden');
  panel.innerHTML = _oiCardHtml(rec);
  panel.scrollTop = 0;
  // «Εβδομάδα» mounts its «Τιμολόγηση» section in this card on every paint (owner 8/11); no-op elsewhere.
  if (typeof OrdersWeekView !== 'undefined' && OrdersWeekView.cardPainted) OrdersWeekView.cardPainted(panel);
  if (!window._intlStopsByOrder || !window._intlStopsByOrder[recId]) {
    window._intlStopsByOrder = window._intlStopsByOrder || {}; window._intlStopsFailed = window._intlStopsFailed || {};
    _oiLoadCardStops(rec);
  }
}

// The card's «Διαδρομή» as the shared diagram (core/route-diagram.js). A VS order's national leg is known only
// where a v5 board was read: «Παραγγελίες › Εβδομάδα» answers through OrdersWeekView.natLegFor. Elsewhere
// (Κατάλογος, the read-only card) no board is read on purpose, so the section says where the leg lives, in grey —
// not the red «δεν διαβάστηκε», which is kept for a read that was tried and failed (principle 1).
// A shape the diagram refuses (InputError) or a missing script costs the diagram only: said in red, with the
// plain stop list under it, so the card still shows its stops.
function _oiRouteDiagram(rec, stops, listHtml) {
  try {
    const w = typeof OrdersWeekView !== 'undefined' && OrdersWeekView.natLegFor ? OrdersWeekView.natLegFor(rec) : null;
    const nl = w || { leg: null, note: 'εκτελεστής: στο Εβδομαδιαίο Εθνικών' };
    return RouteDiagram.render(RouteDiagramAdapters.facadeOrder(rec, stops || [], {
      today: RouteDiagramAdapters.athensDay(new Date().toISOString()), locMeta: id => OrdersCommon._locMeta(id), natLeg: nl.leg, natLegNote: nl.note }));
  } catch (e) {
    console.error('orders_intl: route diagram', e);
    return `<div class="rd"><div class="rd-note" data-tone="red">Η διαδρομή δεν σχεδιάστηκε.</div></div>${listHtml}`;
  }
}

function _oiCardHtml(rec, opts) {
  const f = rec.fields, recId = rec.id;
  // readOnly (Weekly Εθνικών → VS load, owner 14/9): forced no-edit even for
  // a role with full 'orders' access — only the Weekly Διεθνών edits a VS
  // order, so the floating card here never offers actions.
  const readOnly = !!(opts && opts.readOnly);
  const canEdit = !readOnly && can('orders') === 'full';
  // Δ2 (list, 3/9) applied to the card too (5/9): 'Order Number' never reaches
  // the browser, so the title printed six characters of the row id («QD3VYG»)
  // as if they were an order number. The Reference is the number the team
  // uses; without one the title is the client alone (the card body already
  // says «Reference — δεν έχει καταχωρηθεί»).
  const orderNo = escapeHtml(String(f['Reference'] || '').replace(/["']+/g, '').trim());
  // 'Order No' (7/9/2026): the Worker's new read-only field (Postgres row id)
  // shown next to the Reference — the comment above still stands for the
  // legacy 'Order Number', which remains derived and never reaches the browser.
  const orderNoNum = f['Order No'] ? `#${escapeHtml(String(f['Order No']))}` : '';
  const st = f['Status'] || 'Pending';
  // G-27 (impact map 4/10): a lot is «Delivered» when the WAREHOUSE received
  // it — «Παραδόθηκε» would read as delivered to the client. Same word as the
  // catalog and «Προς τιμολόγηση».
  // Round 1 O5 (critic-2 E2-04): once invoiced, a lot reads «Τιμολογήθηκε» —
  // «Στην αποθήκη» next to «✓ ΤΠΥ» said the goods never left.
  const isLot = typeof OrdersStock !== 'undefined' && OrdersStock.isLot(f);
  const stGr = isLot && OrdersCommon.isInvoiced(f) ? 'Τιμολογήθηκε'
    : isLot && st === 'Delivered' ? 'Στην αποθήκη' : ((_OI_STATUS[st] || {}).gr || st);
  // «Χωρίς ανάθεση» = no own truck AND no partner (owner 2/9). A partner load
  // IS assigned. Shown for every status: 15/89 delivered orders belong to
  // nobody and that gap must stay visible (DECISION_LOG 30/8).
  const pid = (f['Partner']||[])[0], tid = (f['Truck']||[])[0], did = (f['Driver']||[])[0];
  const unassigned = !tid && !pid;
  const pe = !!f['Pallet Exchange'], vs = !!f['Veroia Switch'];
  const chips = [
    `<span class="oi-chip">${escapeHtml(stGr)}</span>`,
    isPreorder(f) ? preorderChipHtml(f) : '',
    isLot ? '<span class="oi-chip">Παρτίδα → αποθήκη</span>' : '',
    pe ? '<span class="oi-chip">Ανταλλαγή παλετών</span>' : '',
    vs ? '<span class="oi-chip">Veroia Switch</span>' : '',
    f['National Groupage'] ? '<span class="oi-chip">Ομαδοποίηση</span>' : '',
    unassigned ? '<span class="oi-chip oi-chip-unassigned">Προς ανάθεση</span>' : '',
    f['High Risk Flag'] ? '<span class="oi-chip oi-chip-bad">Υψηλό ρίσκο</span>' : '',
  ].filter(Boolean).join('');
  const miss = '— δεν έχει καταχωρηθεί';
  const kv = (k, v, cls) => `<div class="oi-kv"><span class="k">${k}</span><span class="v${cls ? ' ' + cls : ''}">${v}</span></div>`;
  const kvm = (k, v, cls) => kv(k, v || miss, v ? (cls || '') : 'miss');
  const temp = escapeHtml(OrdersCommon.tempText(f));
  const reefer = _OI_REEFER[f['Refrigerator Mode']] || f['Refrigerator Mode'] || '';
  const pal = _stopsTotalPallets(recId) || f['Total Pallets'];
  const gw = f['Gross Weight kg'];
  // 0 € is «no price» (owner 13/10): one rule, OrdersCommon.hasPrice, the same
  // as the invoicing gate — a 0 € order must not read «Τιμή 0,00» here while
  // «Προς τιμολόγηση» blocks it for a missing price.
  const hasPrice = OrdersCommon.hasPrice(f);
  let peV = 'Όχι', peCls = '';
  if (pe) {
    const pend = [];
    if (!f['Pallet Sheet 1 Uploaded']) pend.push('Δελτίο 1');
    if (vs && !f['Pallet Sheet 2 Uploaded']) pend.push('Δελτίο 2');
    peV = pend.length ? `Ναι — ${pend.join(' & ')} εκκρεμεί` : 'Ναι — δελτία καταχωρημένα';
    peCls = pend.length ? 'warn' : '';
  }
  const stopRow = (s, label) => {
    const l = _oiLocOf(s);
    const p = s.fields[F.STOP_PALLETS];
    return `<div class="oi-stop"><span class="d oi-num">${_oiDate(s.fields[F.STOP_DATETIME])}</span><span class="oi-stype">${label}</span><span class="n">${escapeHtml([l.name, l.city].filter(Boolean).join(', '))}</span><span class="q oi-num">${p ? escapeHtml(String(p)) + ' παλ.' : '—'}</span></div>`;
  };
  let route = _oiStops(recId, 'Loading').map(s => stopRow(s, 'Φόρτωση')).join('')
            + _oiStops(recId, 'Unloading').map(s => stopRow(s, 'Παράδοση')).join('');
  const stopsKnown = window._intlStopsByOrder && window._intlStopsByOrder[recId];
  // The vertical route diagram (owner 8/11: «μέσα στην κάρτα της κάθε παραγγελίας»), from the stops this card
  // already read (_oiLoadCardStops reads every mapped field: Stop Number, Pallets, Completed At included).
  if (route) route = _oiRouteDiagram(rec, stopsKnown, route);
  if (!route && !readOnly && !stopsKnown) {
    // The card opened before its stops arrived (_oiLoadCardStops repaints),
    // or they failed — said here, not shown as an order without stops.
    route = (window._intlStopsFailed && window._intlStopsFailed[recId])
      ? `<div class="oi-stop"><span class="n">Οι στάσεις δεν φορτώθηκαν — δεν σημαίνει ότι δεν υπάρχουν. Κλείσε και ξαναάνοιξε την καρτέλα.</span></div>`
      : `<div class="oi-stop"><span class="n" style="color:var(--text-mid)">Φόρτωση στάσεων…</span></div>`;
  }
  if (!route) {
    // Pre-normalisation record: no ORDER_STOPS, only the legacy summary strings.
    route = `<div class="oi-stop"><span class="oi-stype">Φόρτωση</span><span class="n">${_cleanSummary(f['Loading Summary'])}</span></div>
             <div class="oi-stop"><span class="oi-stype">Παράδοση</span><span class="n">${_cleanSummary(f['Delivery Summary'])}</span></div>`;
  }
  let assign = '';
  if (pid) {
    const pr = (typeof getRefPartners==='function'?getRefPartners():[]).find(x=>x.id===pid);
    assign = kv('Συνεργάτης', escapeHtml(pr?.fields?.['Company Name'] || '—'))
           + (f['Partner Truck Plates'] ? kv('Πινακίδες', escapeHtml(f['Partner Truck Plates'])) : '');
  } else if (!unassigned) {
    const t = tid ? (typeof getRefTrucks==='function'?getRefTrucks():[]).find(x=>x.id===tid) : null;
    const d = did ? (typeof getRefDrivers==='function'?getRefDrivers():[]).find(x=>x.id===did) : null;
    assign = (t ? kv('Φορτηγό', escapeHtml(t.fields?.['License Plate']||'')) : '')
           + (d ? kv('Οδηγός', escapeHtml(d.fields?.['Full Name']||'')) : '');
  }
  const assignBody = unassigned ? '<div class="oi-note">Προς ανάθεση — η ανάθεση γίνεται στο Εβδομαδιαίο Διεθνών</div>' : assign;
  // Pre-order (owner 22/9): opening the order form on it IS the conversion —
  // the same button, named for what it does; the small form edits day/notes.
  const pre = isPreorder(f);
  const actions = canEdit ? [
    `<button type="button" class="oi-link" data-oi-act="edit" onclick="openIntlEdit('${recId}')">${pre ? 'Μετατροπή σε παραγγελία' : 'Επεξεργασία'}</button>`,
    pre ? `<button type="button" class="oi-link" data-oi-act="pre-edit" onclick="editPreorder('${recId}')">Επεξεργασία pre-order</button>` : '',
    _oiIsPiece(f) ? '' : `<button type="button" class="oi-link" data-oi-act="dup" onclick="duplicateIntlOrder('${recId}')">Διπλασιασμός</button>`,
    _oiCanDelete() ? `<button type="button" class="oi-link oi-link-danger" data-oi-act="delete" title="Διαγραφή με cascade — NL/GL/CL/Ramp/Παλέτες" onclick="deleteIntlOrder('${recId}')">Διαγραφή</button>` : '',
  ].filter(Boolean).join('<span class="oi-sep">·</span>')
    // Accountant (owner 20/10): no full form — the five-field «Διόρθωση».
    : !readOnly && typeof OrderQuickEdit !== 'undefined' && OrderQuickEdit.can()
      ? `<button type="button" class="oi-link" data-oi-act="quick-edit" onclick="intlQuickEdit('${recId}')">Διόρθωση</button>` : '';

  return `
    <div class="oi-card-head">
      <div class="oi-card-title"><span>${orderNo ? orderNo + ' · ' : ''}${_clientName(f)}</span><button type="button" class="oi-close" title="Κλείσιμο (Esc)" onclick="_oiCloseCard()">×</button></div>
      ${readOnly ? '<div class="oi-ro-note">Veroia Switch · μόνο ανάγνωση — επεξεργασία από το Weekly Διεθνών</div>' : ''}
      <div class="oi-card-sub">${escapeHtml(_OI_DIR_W[f['Direction']] || f['Direction'] || '—')} · W${escapeHtml(f['Week Number']||'—')} · ${escapeHtml(f['Brand']||'—')}</div>
      ${f['Reference'] ? `<div class="oi-card-sub">Ref (${escapeHtml(f['Reference'])})${orderNoNum ? ' · ' + orderNoNum : ''}</div>` : (orderNoNum ? `<div class="oi-card-sub">${orderNoNum}</div>` : '')}
      <div class="oi-chips">${chips}</div>
    </div>
    <div class="oi-sect"><div class="oi-sect-t">Στοιχεία</div>
      ${f['Reference'] ? '' : kvm('Reference', '')}
      ${kvm('Εμπόρευμα', f['Goods'] ? escapeHtml(f['Goods']) : '')}
      ${kvm('Θερμοκρασία', [temp, escapeHtml(reefer)].filter(Boolean).join(' · '))}
      ${kvm('Παλέτες', pal ? [escapeHtml(String(pal)), escapeHtml(f['Pallet Type']||'')].filter(Boolean).join(' · ') : '')}
      ${kvm('Μικτό βάρος', gw ? escapeHtml(Number(gw).toLocaleString('el-GR')) + ' kg' : '')}
      ${kv('Ανταλλαγή παλετών', peV, peCls)}
      ${f['Carrier Type'] ? kv('Μεταφορέας', escapeHtml(f['Carrier Type'])) : ''}
      ${_oiIsPiece(f) ? kv('Τιμή', 'στην παρτίδα ' + escapeHtml(OrdersStock.lotNumLabel(f)), 'miss') : kvm('Τιμή', hasPrice ? _oiMoney(f['Price']) : '')}
      ${_oiIsPiece(f)
        // O5 (critic-2 E2-05): a piece is never invoiced on its own — «Όχι»
        // stayed «Όχι» for ever, even after the lot's ΤΠΥ.
        ? kv('Τιμολογήθηκε', 'με την παρτίδα ' + escapeHtml(OrdersStock.lotNumLabel(f)), 'miss')
        : kv('Τιμολογήθηκε', f['Invoiced']
        ? ['Ναι', OrdersCommon.isSelfDelivery(f) ? 'αυτοπαράδοση' : f['Invoice Number'] ? 'ΤΠΥ ' + escapeHtml(f['Invoice Number']) : '', f['Invoice Date'] ? new Date(f['Invoice Date']).toLocaleDateString('el-GR') : ''].filter(Boolean).join(' · ')
        : 'Όχι')}
    </div>
    <div class="oi-sect oi-sect-alt" data-oi-sect="route"><div class="oi-sect-t">Διαδρομή</div>${route}</div>
    ${pe ? `<div class="oi-sect"><div class="oi-sect-t">Δελτία παλετών</div>
      ${kv('Δελτίο 1', f['Pallet Sheet 1 Uploaded'] ? 'καταχωρημένο' : 'εκκρεμεί', f['Pallet Sheet 1 Uploaded'] ? '' : 'warn')}
      ${vs ? kv('Δελτίο 2 (cross-dock)', f['Pallet Sheet 2 Uploaded'] ? 'καταχωρημένο' : 'εκκρεμεί', f['Pallet Sheet 2 Uploaded'] ? '' : 'warn') : ''}
      <div class="oi-links"><button type="button" class="oi-link" onclick="navigate('pallet_ledger')">Ισοζύγιο παλετών →</button></div>
    </div>` : ''}
    <div class="oi-sect"><div class="oi-sect-t">Ανάθεση</div>${assignBody}
      <div class="oi-links"><button type="button" class="oi-link" onclick="navigate('weekly_intl')">άνοιγμα στο Εβδομαδιαίο Διεθνών →</button></div>
    </div>
    ${f['Notes'] ? `<div class="oi-sect oi-sect-alt"><div class="oi-sect-t">Σημειώσεις</div><div class="oi-text">${escapeHtml(f['Notes'])}</div></div>` : ''}
    <div class="oi-sect"><div class="oi-sect-t">Έγγραφα</div><div class="oi-links">${typeof OrderDocs !== 'undefined' ? OrderDocs.sectionHtml(recId, { canEdit }) : ''}</div></div>
    ${actions ? `<div class="oi-sect"><div class="oi-sect-t">Ενέργειες</div><div class="oi-links">${actions}</div></div>` : ''}`;
}

// Weekly Εθνικών → VS load: show the international order WITHOUT actions.
// Only the Weekly Διεθνών edits a VS order (owner 14/9). The Weekly page has
// no #intlDetail, so the card floats (fixed, right) — same markup, same CSS.
async function openIntlReadOnlyCard(recId) {
  let rec = INTL_ORDERS.data.find(r => r.id === recId);
  if (!rec) { try { rec = await atGetOne(TABLES.ORDERS, recId); } catch (e) { return; } } // atGetOne toasts + logs (403/404 heard)
  // The card's helpers assume the Διεθνείς Παραγγελίες page ran first: its
  // <style>, the form-helpers client map, the locations map and the
  // stops-by-order cache. On the Weekly page none of that exists — seen live
  // 14/9: unstyled card, title = id slice («pVxYar»), «Φόρτωση —». Load them
  // here; every failure degrades to what the card showed before, not silence.
  _oiEnsureStyles();
  const clientId = Array.isArray(rec.fields['Client']) ? rec.fields['Client'][0] : null;
  try { await Promise.all([fhLoadLocations(), clientId ? fhBatchResolveClients([clientId]) : null]); }
  catch (e) { console.warn('read-only card refs:', e.message); }
  try {
    window._intlStopsByOrder = window._intlStopsByOrder || {};
    if (!window._intlStopsByOrder[recId]) window._intlStopsByOrder[recId] = await stopsLoad(recId, F.STOP_PARENT_ORDER);
  } catch (e) { console.warn('read-only card stops:', e.message); }
  let panel = document.getElementById('intlDetail');
  if (!panel) {
    panel = document.createElement('div'); panel.id = 'intlDetail'; panel.className = 'entity-detail-panel oi-ro-float hidden'; document.body.appendChild(panel);
    // The router has no navigation hook: a floating card left open would ride
    // over the next page and clash with the Διεθνείς Παραγγελίες panel of the
    // same id (seen live 14/9). The first repaint of #content removes it.
    const main = document.getElementById('content');
    if (main) { const obs = new MutationObserver(() => { obs.disconnect(); panel.remove(); }); obs.observe(main, { childList: true }); }
  }
  panel.innerHTML = _oiCardHtml(rec, { readOnly: true });
  panel.classList.remove('hidden'); panel.scrollTop = 0;
}

// ─── Linked select widgets (delegates to core/form-helpers.js) ──
function _locSelect(id, currentId) { return fhLocSelect(id, currentId, 'fhLocDrop'); }
function _clientSelect(id, currentId, currentLabel) { return fhClientSelect(id, currentId, currentLabel, 'fhClientDrop'); }

// ─── Stop row HTML ───────────────────────────────
// type: 'l'=loading, 'u'=unloading
// stop 1 datetime field: 'Loading DateTime' / 'Delivery DateTime' (main fields)
// stop 2-10: 'Loading DateTime 2-10' / 'Unloading DateTime 1-10'
// stopId: the ORDER STOPS record the row came from ('' for a new row). stopsSave matches by it, so removing a
// middle row never hands its record to the row after it (F5 plan, Task F; the v5 bridge keys on order_stop_id).
// New form (owner 8/11, change 13; Figma 2590:7735 Φ1–Φ6): one column of points per section, one head row
// (σημείο · ημέρα · ώρα · παλέτες · ανταλλαγή · VS). The field ids are the old ones (ls_/lv_ via fhLocSelect,
// pal_, dt_, sid_), so the save, the lot rules and the scan prefill read them as before. New per point:
//   tf_/tt_  the optional window (111 time_from / time_to, owner 8/11 «μη υποχρεωτικό»): empty = all day;
//   ex_      the exchange tick (round 4: «Ναι» in ΦΟΡΤΙΟ ticks every point; ✓ = Pallets Exchanged empty = all,
//            ✗ = 0); exn_ the rare correction number of a loading point (Φ4 β, «διόρθωση…»);
//   vh_      «μέσω Βέροιας» on a national-side point (111 via_hub: the desk's choice per point).
// data-o* hold what the stop had when the form opened: the save sends a new-label value only when it changed, so an
// unchanged order never names a column a Worker or a base without 111 does not know.
//   ref_     a loading point's own reference (owner 15/11): a client order can carry one REF per loading place
//            (e.g. three Berglandmilch plants, three REFs). Empty = the order's Reference (placeholder «= παραγγελία»);
//            the save writes the order's Reference to that stop, as every stop got before.
// extra = { tf, tt, ex, vh, ref } of a stored stop (all optional).
function _stopRow(type, i, locId, palVal, dtVal, stopId, extra) {
  const x = extra || {};
  const esc = v => escapeHtml(v == null ? '' : String(v));
  // ✕ μόνο στα i>1 (owner 12/8): το πρώτο σημείο είναι υποχρεωτικό — αν δεν
  // το θες, αλλάζεις την τιμή του, δεν το σβήνεις. Ο spacer κρατά τη στοίχιση.
  const rm = i > 1
    ? `<button type="button" class="oi2-rm" title="Αφαίρεση στάσης" onclick="_removeStop('${type}',${i})">×</button>`
    : '<span></span>';
  const tf = x.tf ? String(x.tf).slice(0, 5) : '', tt = x.tt ? String(x.tt).slice(0, 5) : '';
  const hasHrs = !!(tf || tt);
  // a stored exchange: null/'' = every pallet (ticked), 0 = none (unticked), 1..n = the correction number
  const exStored = x.ex == null || x.ex === '' ? null : Number(x.ex);
  const exTick = exStored !== 0;
  const exNum = exStored != null && exStored > 0 ? String(exStored) : '';
  const vhStored = x.vh === true ? 'true' : x.vh === false ? 'false' : '';
  return `<div class="oi2-stop" id="stoprow_${type}_${i}" data-oex="${exStored == null ? '' : exStored}" data-ovh="${vhStored}">
    <div class="oi2-c-loc">${_locSelect(type + '_' + i, locId)}</div>
    ${type === 'l' ? `<input class="form-input" type="text" id="ref_l_${i}" value="${esc(x.ref)}" placeholder="= παραγγελία" title="Κενό = το Reference της παραγγελίας" aria-label="Reference σημείου">` : ''}
    <input class="form-input" type="date" id="dt_${type}_${i}" value="${dtVal || ''}" aria-label="Ημέρα">
    <div class="oi2-hrs${hasHrs ? ' open' : ''}" id="hrs_${type}_${i}">
      <button type="button" class="oi2-hrs-all" onclick="_oiHrsOpen('${type}',${i})"><span>όλη η ημέρα</span><span class="oi2-link">ώρες…</span></button>
      <span class="oi2-hrs-win">
        <input class="form-input oi2-hm" ${_OI_HM} id="tf_${type}_${i}" value="${esc(tf)}" data-o="${esc(tf)}" aria-label="Ώρα από">
        <span class="oi2-dash">–</span>
        <input class="form-input oi2-hm" ${_OI_HM} id="tt_${type}_${i}" value="${esc(tt)}" data-o="${esc(tt)}" aria-label="Ώρα έως">
      </span>
    </div>
    <input class="form-input oi2-num" type="number" id="pal_${type}_${i}" value="${palVal || ''}" placeholder="0" min="0" aria-label="Παλέτες">
    <span class="oi2-c-ex"><input type="checkbox" id="ex_${type}_${i}" ${exTick ? 'checked' : ''} onchange="_oiBalanceUpdate()" aria-label="Με ανταλλαγή">${type === 'l'
      ? `<input class="form-input oi2-num oi2-exn" type="number" min="0" id="exn_${type}_${i}" value="${esc(exNum)}" placeholder="όλες" aria-label="Με ανταλλαγή (αριθμός)" oninput="_oiBalanceUpdate()">` : ''}</span>
    <span class="oi2-c-vs"><input type="checkbox" id="vh_${type}_${i}" ${x.vh === false ? '' : 'checked'} onchange="_oiVsSync()" aria-label="Μέσω Βέροιας"></span>
    ${rm}
    <input type="hidden" id="sid_${type}_${i}" value="${esc(stopId)}">
  </div>`;
}
// A typed hour, as the national forms read it (wn5_forms.js _hmNorm): «6:30», «630», «6.30» → «06:30». Text, not
// <input type=time>: a Greek Chrome draws that one with π.μ./μ.μ.; the base keeps 'HH:MM' (111 CHECK).
const _OI_HM = 'type="text" inputmode="numeric" maxlength="5" placeholder="ΩΩ:ΛΛ" autocomplete="off" onblur="this.value=_oiHm(this.value)"';
const _OI_HM_RE = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
function _oiHm(v) {
  const s = String(v == null ? '' : v).trim();
  const m = /^(\d{1,2})[:.]?(\d{2})$/.exec(s);
  if (!m) return s;
  const out = `${m[1].padStart(2, '0')}:${m[2]}`;
  return _OI_HM_RE.test(out) ? out : s;
}
// «ώρες…» (Φ1): the all-day cell opens the two times; an hour is never required.
function _oiHrsOpen(type, i) {
  const c = document.getElementById(`hrs_${type}_${i}`); if (!c) return;
  c.classList.add('open');
  document.getElementById(`tf_${type}_${i}`)?.focus();
}
// Owner 10/12 («μόλις επιλέγω Lidl Fundeni να αναγράφει αμέσως τις ώρες»): picking a place, or changing the point's
// day, fills the point's «Ώρα» with that place's hours ON THAT DAY (core/loc-hours.js, the reader the driver sheet
// prints with). Only into empty fields or ones this filled: an hour someone typed is never overwritten. A closed day
// fills nothing and says so (a warning, never a refusal: the order still saves). The hours are read for the one
// place picked (LOCATIONS «Opening Hours» is not in the places cache), once per place per page: an hours change made
// in Locations reaches the form at the next page load (the driver sheet always reads fresh).
const _oiLocHrs = {};
async function _oiLocHoursFill(type, i) {
  const tf = document.getElementById(`tf_${type}_${i}`), tt = document.getElementById(`tt_${type}_${i}`);
  const cell = document.getElementById(`hrs_${type}_${i}`);
  if (!tf || !tt || !cell) return;
  const mine = tf.dataset.auto === '1' || tt.dataset.auto === '1';
  if (!mine && (tf.value || tt.value)) return;
  const locId = document.getElementById(`lv_${type}_${i}`)?.value || '';
  const day = document.getElementById(`dt_${type}_${i}`)?.value || '';
  const clear = () => {
    if (!mine) return;
    tf.value = ''; tt.value = ''; delete tf.dataset.auto; delete tt.dataset.auto;
    if (cell.dataset.auto === '1') { cell.classList.remove('open'); delete cell.dataset.auto; }
  };
  if (!locId || !day) { clear(); return; }
  if (typeof LocHours === 'undefined') {
    if (!_oiLocHrs._missing) { _oiLocHrs._missing = true; logError(new Error('LocHours not loaded'), 'orders_intl: _oiLocHoursFill'); }
    return;
  }
  // the read's promise is kept, so two points picking the same place at once share one request
  if (!_oiLocHrs[locId]) _oiLocHrs[locId] = atGetOne(TABLES.LOCATIONS, locId)
    .then(r => (r && r.fields && r.fields['Opening Hours']) || '')
    .catch(e => { delete _oiLocHrs[locId]; throw e; });
  let hours;
  try { hours = await _oiLocHrs[locId]; }
  catch (e) { return; } // atGetOne already logged it and told the user; the point keeps «όλη η ημέρα»
  // the place or the day changed while the read was out: that newer change fills it
  if ((document.getElementById(`lv_${type}_${i}`)?.value || '') !== locId || (document.getElementById(`dt_${type}_${i}`)?.value || '') !== day) return;
  if (!mine && (tf.value || tt.value)) return; // typed while the read was out
  const h = LocHours.on(hours, day);
  if (!h || (!h.from && !h.to)) {
    clear();
    if (h && h.closed) toast(`${_fhLocationsMap[locId] || 'Η τοποθεσία'}: κλειστά ${LocHours.dayName(h, 'el')} ${h.date}`, 'warn');
    return;
  }
  tf.value = h.from || ''; tt.value = h.to || '';
  tf.dataset.auto = '1'; tt.dataset.auto = '1';
  if (!cell.classList.contains('open')) { cell.classList.add('open'); cell.dataset.auto = '1'; }
}
// One listener set for every open of the form (the form is redrawn, the document stays): a pick, a day, a typed hour.
document.addEventListener('fh:picked', e => {
  const m = /^(l|u)_(\d+)$/.exec((e.detail && e.detail.id) || '');
  if (m && e.target.closest && e.target.closest('#oi2')) _oiLocHoursFill(m[1], +m[2]);
});
document.addEventListener('change', e => {
  const m = /^dt_(l|u)_(\d+)$/.exec(e.target.id || '');
  if (m && e.target.closest('#oi2')) _oiLocHoursFill(m[1], +m[2]);
});
document.addEventListener('input', e => {
  const m = /^t[ft]_(l|u)_(\d+)$/.exec(e.target.id || '');
  if (!m || !e.target.closest('#oi2')) return;
  // a typed hour is the dispatcher's: both ends stop following the place
  ['tf', 'tt'].forEach(k => { const x = document.getElementById(`${k}_${m[1]}_${m[2]}`); if (x) delete x.dataset.auto; });
  const cell = document.getElementById(`hrs_${m[1]}_${m[2]}`); if (cell) delete cell.dataset.auto;
});
// The national side of the order (where the VS ticks live): an import's deliveries, an export's loadings.
function _oiNatSide() {
  const d = document.getElementById('f_Direction')?.value;
  return d === 'Import' ? 'u' : d === 'Export' ? 'l' : '';
}
// The per-point columns (round 4): «ανταλλαγή» shows with exchange «Ναι» on an order of more than one loading or
// delivery point (Φ2); a one-to-one order is the whole load (Φ1, «όλες με ανταλλαγή · διόρθωση…»). VS shows on
// the national side, never on a lot (OWNER-Q1).
function _oiRows(type) { return [...document.querySelectorAll(`#stops_${type} .oi2-stop`)]; }
function _oiCols() {
  const form = document.getElementById('oi2'); if (!form) return;
  const pe = peRead('f') === true;
  const many = _oiRows('l').length > 1 || _oiRows('u').length > 1;
  form.classList.toggle('ex-col', pe && many);
  form.classList.toggle('ex-fix', pe && form.dataset.exfix === '1');
  const nat = _oiNatSide(), novs = form.classList.contains('novs');
  for (const t of ['l', 'u']) document.getElementById('oi2sec_' + t)?.classList.toggle('vs-col', !novs && nat === t);
  const lbl = document.getElementById('oiVsLbl'), dest = document.getElementById(nat ? 'oi2vsh_' + nat : 'oi2vshHold');
  if (lbl && dest && lbl.parentElement !== dest) dest.appendChild(lbl);
}
// The VS head tick (Φ2): the column's aggregate — all ticked = checked, some = «–», none = off. It IS the order's
// «Veroia Switch» (f_VeroiaSwitch, read by the save and by the lot rule _oiLotVs). A click ticks / unticks all.
function _oiVsSync() {
  const head = document.getElementById('f_VeroiaSwitch'); if (!head) return;
  const t = _oiNatSide();
  const boxes = t ? _oiRows(t).map(r => r.querySelector('.oi2-c-vs input')).filter(Boolean) : [];
  const on = boxes.filter(b => b.checked).length;
  head.checked = on > 0;
  head.indeterminate = on > 0 && on < boxes.length;
  _oiBalanceUpdate();
}
function _oiVsHead() {
  const head = document.getElementById('f_VeroiaSwitch'); if (!head) return;
  const t = _oiNatSide();
  const want = head.checked;
  if (t) _oiRows(t).forEach(r => { const b = r.querySelector('.oi2-c-vs input'); if (b) b.checked = want; });
  _oiVsSync();
}
// Exchange «Ναι» / «Όχι» (round 4): «Ναι» ticks every point, loading and delivery; the dispatcher then unticks the
// loading without exchange and the deliveries where no pallets come back. «Όχι» = nothing per point.
function _oiExAll() {
  const pe = peRead('f') === true;
  // «Όχι» keeps what each point had, so a misclick back to «Ναι» gives the stored choices back instead of ticking all
  for (const t of ['l', 'u']) _oiRows(t).forEach(r => {
    const b = r.querySelector('.oi2-c-ex input[type=checkbox]'); if (!b) return;
    if (!pe) { if (b.dataset.prev === undefined) b.dataset.prev = b.checked ? '1' : '0'; b.checked = false; }
    else { b.checked = b.dataset.prev === undefined ? true : b.dataset.prev === '1'; delete b.dataset.prev; }
  });
  if (!pe) _oiExFix(false);
  _oiCols(); _oiBalanceUpdate();
}
// «διόρθωση…» (Φ4 β, the rare case): one number per loading point; «όλες ξανά» closes it and empties the numbers.
function _oiExFix(open) {
  const form = document.getElementById('oi2'); if (!form) return;
  form.dataset.exfix = open ? '1' : '';
  if (!open) _oiRows('l').forEach(r => { const n = r.querySelector('.oi2-exn'); if (n) n.value = ''; });
  _oiCols(); _oiBalanceUpdate();
}
// The direction, reefer, pallet type and exchange are buttons (Φ1). Each writes the hidden input the save reads
// (f_Direction, f_ReeferMode, f_PalletType) or checks the PE radio (peRead / peSyncPalletType / peMarkMissing keep
// working on name="f_PalletExch").
function _oiSegHtml(id, opts, value, disabled, title) {
  return `<span class="oi2-seg${disabled ? ' locked' : ''}" id="${id}Seg"${title ? ` title="${escapeHtml(title)}"` : ''}>${opts.map(([v, l]) =>
    `<button type="button" data-v="${escapeHtml(v)}" class="${value === v ? 'on' : ''}"${disabled ? ' disabled' : ''} onclick="_oiSegPick('${id}',this)">${l}</button>`).join('')}</span>
    <input type="hidden" id="${id}" value="${escapeHtml(value || '')}"${disabled ? ' disabled' : ''}>`;
}
function _oiSegPick(id, btn) {
  const seg = document.getElementById(id + 'Seg'), inp = document.getElementById(id);
  if (!seg || !inp || btn.disabled) return;
  seg.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === btn));
  inp.value = btn.dataset.v;
  seg.classList.remove('oi-req-bad');
  seg.parentElement?.querySelector('.oi-req-msg')?.remove();
  if (id === 'f_PalletType') { peSyncPalletType('f', inp.value); _oiPeSeg(); _oiExAll(); }
  if (id === 'f_Direction') { _oiCols(); _oiVsSync(); }
  if (id === 'f_ReeferMode') { _oiBalanceUpdate(); if (typeof IntlGroup !== 'undefined') IntlGroup.reeferPicked(inp.value); }
}
// PE as two buttons over the shared radios (core/form-helpers.js): the radios stay the source peRead reads.
function _oiPeHtml(f, isEdit) {
  const v = f['Pallet Exchange'];
  const orig = isEdit && v === true ? 'yes' : isEdit && v === false ? 'no' : '';
  return `<span class="oi2-seg" id="f_PalletExch" data-orig="${orig}">${[['yes', 'Ναι'], ['no', 'Όχι']].map(([val, l]) =>
    `<label class="${orig === val ? 'on' : ''}"><input type="radio" name="f_PalletExch" value="${val}" ${orig === val ? 'checked' : ''} onchange="pePicked('f');_oiPeSeg();_oiExAll()">${l}</label>`).join('')}</span>
    <div id="f_PalletExchHint" class="oi2-hint"></div>`;
}
function _oiPeSeg() {
  const box = document.getElementById('f_PalletExch'); if (!box) return;
  box.querySelectorAll('label').forEach(l => { const r = l.querySelector('input'); l.classList.toggle('on', !!(r && r.checked)); });
  box.classList.toggle('locked', !!box.dataset.locked);
}

// ─── Modal ──────────────────────────────────────
// ─── Δ6 (3/9) · the starred fields that nothing enforced ────────────────────
// The form marks Τιμή, Θερμοκρασία, Λειτουργία ψυκτικού and Τύπο παλέτας with
// «*», but _vErrors only ever checked six OTHER fields — so the star was
// decoration. Measured: 15 of 110 orders carry no price at all.
//
// This does NOT hard-block. Two reasons, both operational: a price is often
// genuinely unknown at entry time (that is WHY 15 rows are empty), and a form
// that refuses to save at 06:00 stops the day's work — the same argument that
// keeps DELETE narrow and everything else wide (owner 23/8). So: first save
// paints the gaps in red, next to the field, and refuses once; pressing
// «Αποθήκευση» again saves exactly what the old code would have saved. Nothing
// about the request body changes. Turning this into a hard block is a one-line
// change and an owner decision, not ours.
const _OI_REQ_SOFT = [
  { id: 'f_Price',      label: 'Τιμή (€)' },
  // «Χωρίς ψύξη» is a legitimate answer that leaves the temperature empty on
  // purpose — demanding a number there would invent data.
  // «Κατά CMR» likewise: the temperature is the one on the CMR, not a number.
  { id: 'f_Temp',       label: 'Θερμοκρασία °C', skip: () => document.getElementById('f_ReeferMode')?.value === 'No temp'
                                                      || !!document.getElementById('f_TempCmr')?.checked },
  { id: 'f_ReeferMode', label: 'Λειτουργία ψυκτικού' },
  { id: 'f_PalletType', label: 'Τύπος παλέτας' },
];
let _oiReqAck = '';   // the exact set of gaps the user has already been shown

function _oiCheckSoftRequired() {
  document.querySelectorAll('#modal .oi-req-msg').forEach(n => n.remove());
  document.querySelectorAll('#modal .oi-req-bad').forEach(n => n.classList.remove('oi-req-bad'));
  const missing = [];
  for (const r of _OI_REQ_SOFT) {
    const el = document.getElementById(r.id);
    if (!el || (r.skip && r.skip())) continue;
    if (String(el.value == null ? '' : el.value).trim() !== '') continue;
    missing.push(r.label);
    // the reefer and the pallet type are buttons over a hidden input (new form): the buttons are marked
    const mark = document.getElementById(r.id + 'Seg') || el;
    mark.classList.add('oi-req-bad');
    const msg = document.createElement('div');
    msg.className = 'oi-req-msg';
    msg.textContent = 'Υποχρεωτικό — δεν συμπληρώθηκε';
    el.insertAdjacentElement('afterend', msg);
  }
  const key = missing.join('|');
  if (!missing.length) { _oiReqAck = ''; return null; }
  if (_oiReqAck === key) return null;   // already shown, already re-submitted
  _oiReqAck = key;
  document.querySelector('#modal .oi-req-bad')?.scrollIntoView({ block: 'center' });
  return missing;
}

// «Κατά CMR» (owner 7/10, Παντελής): ticked, the number field is emptied and
// locked so the form shows exactly what will be saved — no number (the save
// writes 'Temperature °C' = null) — instead of a stale figure that the driver
// paper would no longer print. The typed number is kept on the field while it
// is locked, so an untick right after a mis-tick gives it back.
function _oiTempCmr() {
  const cb = document.getElementById('f_TempCmr'), el = document.getElementById('f_Temp');
  if (!cb || !el) return;
  const lbl = document.getElementById('f_TempLbl');
  if (cb.checked) {
    if (el.value !== '') el.dataset.prev = el.value;
    el.value = '';
    el.disabled = true;
    el.placeholder = 'όπως γράφει το CMR';
    // A red «Υποχρεωτικό» left by an earlier Save no longer applies.
    el.classList.remove('oi-req-bad');
    if (el.nextElementSibling?.classList.contains('oi-req-msg')) el.nextElementSibling.remove();
  } else {
    el.disabled = false;
    el.placeholder = '';
    if (el.value === '' && el.dataset.prev) el.value = el.dataset.prev;
    delete el.dataset.prev;
  }
  if (lbl) lbl.textContent = '°C';
}

// A location typed but never picked from the list has text and no id — the
// stop is built from the id, so saving would drop it. Marked IN the form: the
// confirmAction this replaced drew in this same #modal, replaced the form and
// closed it, so everything typed was lost (live 5/10). The note goes in the
// field's label, not under it: the stop row is a bottom-aligned grid and a
// taller cell would push «Παλέτες»/«Ημερομηνία» out of line.
function _oiMarkUnmatchedLocs() {
  document.querySelectorAll('#modal .oi-loc-msg').forEach(n => n.remove());
  document.querySelectorAll('#modal .oi-loc-bad').forEach(n => n.classList.remove('oi-req-bad', 'oi-loc-bad'));
  const bad = [];
  for (const [t, name] of [['l', 'Φόρτωση'], ['u', 'Παράδοση']]) {
    for (let i = 1; i <= 10; i++) {
      const s = document.getElementById(`ls_${t}_${i}`), v = document.getElementById(`lv_${t}_${i}`);
      const txt = s?.value?.trim();
      if (!txt || v?.value?.trim()) continue;
      bad.push(`${name} ${i} «${txt}»`);
      s.classList.add('oi-req-bad', 'oi-loc-bad');
      const msg = document.createElement('span');
      msg.className = 'oi-req-msg oi-loc-msg';
      msg.textContent = ' — διάλεξε από τη λίστα';
      const lab = s.parentElement?.parentElement?.querySelector('.form-label');
      if (lab) lab.appendChild(msg); else s.parentElement.insertAdjacentElement('afterend', msg);
      // A pick from the list blurs the field (the item answers mousedown):
      // the note goes then, so a corrected field is not left red until Save.
      if (!s._oiLocClr) {
        s._oiLocClr = true;
        s.addEventListener('blur', () => {
          if (!v?.value) return;
          s.classList.remove('oi-req-bad', 'oi-loc-bad');
          s.parentElement?.parentElement?.querySelector('.oi-loc-msg')?.remove();
        });
      }
    }
  }
  const first = document.querySelector('#modal .oi-loc-bad');
  if (first) { first.scrollIntoView({ block: 'center' }); first.focus({ preventScroll: true }); }
  return bad;
}

function openIntlCreate() { _openModal(null, {}); }
function openIntlEdit(recId) {
  const rec = INTL_ORDERS.data.find(r=>r.id===recId);
  if (rec) _openModal(recId, rec.fields);
}

// Feedback dispatcher (19/5): επαναλαμβανόμενες φορτώσεις ίδιου πελάτη
// (LABIDINO Δευ/Τετ/Παρ) → νέα φόρμα προσυμπληρωμένη από υπάρχον order.
// Καθαρίζονται τα ανά-δρομολόγιο πεδία (αναθέσεις, αριθμοί, status).
async function duplicateIntlOrder(recId) {
  let f = INTL_ORDERS.data.find(r=>r.id===recId)?.fields;
  if (!f && window.WINTL) {
    const w = (WINTL.data.exports||[]).find(r=>r.id===recId) || (WINTL.data.imports||[]).find(r=>r.id===recId);
    f = w && w.fields;
  }
  if (!f) { toast('Δεν βρέθηκε η παραγγελία', 'warn'); return; }
  // 057: a copy of a PIECE would be an ordinary import from the warehouse —
  // no «Stock Lot» (the submit builds fields from the form), so it draws
  // pallets the stock never sees, asks for a price and is invoiced a second
  // time next to its lot. A new piece starts where the stock is counted.
  if (_oiIsPiece(f)) { toast('Νέο κομμάτι: από τη λωρίδα ΑΠΟΘΕΜΑ του Weekly Διεθνών (δεξί κλικ στο φορτηγό → «+ Κομμάτι από απόθεμα…»)', 'warn'); return; }
  // The stock labels never travel: a copy of a lot is a new order that becomes
  // a lot only by its own «Παρτίδα» tick.
  const skip = new Set(['Order Number','Week Number','ORDER STOPS','Status','Truck','Trailer','Driver',
    'Partner','Is Partner Trip','Partner Rate','Partner Truck Plates','Matched Import ID',
    'NATIONAL ORDERS','Group ID','Created','Last Modified',
    'Stock Lot','Own Stock Lot','Stock Lot Order No','Stock Lot Source']);
  const copy = {};
  for (const k of Object.keys(f)) if (!skip.has(k)) copy[k] = f[k];
  let stopsPre = null;
  try {
    const st = await stopsLoad(recId, F.STOP_PARENT_ORDER);
    if (st.length) stopsPre = st.map(s => ({ fields: { ...s.fields } }));
  } catch(e) {}
  closeModal();
  await _openModal(null, copy, null, stopsPre);
  // G-13 (impact map 4/10): the stock labels never travel, so the copy of a
  // lot is an ordinary order to the warehouse — invoiced as such at intake if
  // nobody ticks «Παρτίδα». Said once, where the form is open.
  if (typeof OrdersStock !== 'undefined' && OrdersStock.isLot(f)) {
    showErrorToast('Το αντίγραφο ΔΕΝ είναι παρτίδα — τσέκαρε «Παρτίδα» αν πρέπει', 'warn', 10000);
  }
}

async function _openModal(recId, f, _clientLabelOverride, _scanPrefill, _piece, _mount) {
  // The one form for a single load and a groupage (owner 15/11, modules/orders_intl_group.js): every way into the
  // form (new, edit, scan, piece, duplicate, pre-order) goes through the shell, which calls back here with _mount =
  // the element of one order. Without the shell (flag off) the form opens alone, as before.
  if (!_mount && typeof IntlGroup !== 'undefined' && IntlGroup.on()) return IntlGroup.openFrom(recId, f, _clientLabelOverride, _scanPrefill, _piece);
  INTL_ORDERS._createdId = null; // a fresh modal never inherits a previous attempt's order
  INTL_ORDERS._markPending = null; // nor a lot mark that failed in another one
  INTL_ORDERS._whPool = null;      // nor the warehouse list of another form
  // The record this form was opened with (WP-A): the save decides from it
  // whether the order already HAS a Veroia day to keep (VsDates.vsCdOnSave).
  // A copy (T208): the list's record can be updated in place while the form is open; the save must compare with
  // what the form showed, not with that.
  INTL_ORDERS._loadedFields = recId ? (f ? JSON.parse(JSON.stringify(f)) : null) : null;
  // Bug 11/8: από το Weekly η φόρμα άνοιγε ΠΡΙΝ φορτωθούν οι τοποθεσίες
  // (το init της σελίδας Orders δεν έχει τρέξει) → η αναζήτηση έδειχνε κενά.
  try { await fhLoadLocations(); } catch(e) { console.warn('locations preload:', e.message); }
  const isEdit = !!recId;
  // Pre-order (owner 22/9): editing one IS converting it — one door, the
  // normal form with its six required fields; the save clears 'Ops Status'
  // on the same id (submitIntlOrder). Set per opened modal, never inherited.
  INTL_ORDERS._preConvert = (isEdit && isPreorder(f)) ? recId : null;
  INTL_ORDERS._preConvertCountry = !!(INTL_ORDERS._preConvert && f['Destination Country']);
  // Stock lots (057): piece / lot context of THIS modal (never inherited).
  const SK = INTL_ORDERS._stock = await _oiStockCtx(recId, f, _piece);
  const _isPiece = SK.mode === 'pieceNew' || SK.mode === 'pieceEdit';
  if (SK.mode === 'pieceNew') {
    // The lot decides client, direction and the one loading stop (= the
    // warehouse); the scan-prefill path draws that stop like any other.
    const g = SK.lot.fields || {};
    // PR-06: goods / temperature / reefer / pallet type of the lot's source.
    const cargo = await _oiLotCargo(SK);
    f = Object.assign({}, f, cargo || {}, { Client: [g['Client Rec']], Direction: 'Import' });
    _clientLabelOverride = g['Client Name'] || _clientLabelOverride;
    const ld = SK.presets.loadingDate || '', dd = SK.presets.deliveryDate || '';
    _scanPrefill = { loadStops: [{ fields: { [F.STOP_LOCATION]: [g['Warehouse Rec']], [F.STOP_PALLETS]: '', [F.STOP_DATETIME]: ld } }] };
    if (dd) _scanPrefill.unloadStops = [{ fields: { [F.STOP_DATETIME]: dd } }];
  }
  const clientId = Array.isArray(f['Client']) ? f['Client'][0] : '';
  const clientLabel = _clientLabelOverride || (clientId ? (await _resolveClientName(clientId)) : '');

  // ── Try loading ORDER_STOPS (new normalized data) ──
  let _orderStops = [];
  INTL_ORDERS._stopsFail = null;
  if (isEdit) {
    try { _orderStops = await stopsLoad(recId, F.STOP_PARENT_ORDER); }
    catch(e) { INTL_ORDERS._stopsFail = recId; console.warn('stopsLoad:', e); }
  }
  let _loadStops = _orderStops.filter(s => s.fields[F.STOP_TYPE]==='Loading').sort((a,b) => (a.fields[F.STOP_NUMBER]||0)-(b.fields[F.STOP_NUMBER]||0));
  let _unloadStops = _orderStops.filter(s => s.fields[F.STOP_TYPE]==='Unloading').sort((a,b) => (a.fields[F.STOP_NUMBER]||0)-(b.fields[F.STOP_NUMBER]||0));

  // Scan prefill: if creating a new order from a scan, use the scan-derived stops
  // (synthesized into the same shape as ORDER_STOPS records).
  if (!isEdit && _scanPrefill) {
    if (_scanPrefill.loadStops?.length)   _loadStops   = _scanPrefill.loadStops;
    if (_scanPrefill.unloadStops?.length) _unloadStops = _scanPrefill.unloadStops;
  }

  // R1 (round 2 fixes, P1 Σ2-01 / Σ2-02): an EXISTING order is marked only
  // when it already has the lot's shape — judged on the stops just read.
  if (_oiMarkExisting(SK) && SK.section) await _oiMarkShape(SK, f, _unloadStops);

  // Count filled stops from ORDER_STOPS
  let cntL = Math.max(1, _loadStops.length);
  let cntU = Math.max(1, _unloadStops.length);
  window._sCntL = cntL;
  window._sCntU = cntU;

  const buildStopRows = (type) => {
    const isL  = type==='l';
    const stopsOfType = isL ? _loadStops : _unloadStops;

    let html = '';
    if (stopsOfType.length) {
      for (let i = 0; i < stopsOfType.length; i++) {
        const sf = stopsOfType[i].fields;
        const locArr = sf[F.STOP_LOCATION];
        const locId = Array.isArray(locArr) ? locArr[0] : '';
        const dt = sf[F.STOP_DATETIME] ? toLocalDate(sf[F.STOP_DATETIME]) : '';
        // a stop holding the order's own Reference shows empty: it follows the order (a later change of the
        // order's Reference carries to it); only a REF of its own is shown in the cell
        const sRef = sf[F.STOP_REF] && sf[F.STOP_REF] !== f['Reference'] ? sf[F.STOP_REF] : '';
        html += _stopRow(type, i + 1, locId, sf[F.STOP_PALLETS], dt, stopsOfType[i].id,
          { tf: sf[F.STOP_TIME_FROM], tt: sf[F.STOP_TIME_TO], ex: sf[F.STOP_PALLETS_EXCHANGED], vh: sf[F.STOP_VIA_HUB], ref: sRef });
      }
    } else {
      // New order or no stops — single empty row
      html += _stopRow(type, 1, '', '', '');
    }
    return html;
  };

  // Value/label ΧΩΡΙΣΤΑ (παγίδα Φ1): το value είναι ΤΙΜΗ ΒΑΣΗΣ και δεν μεταφράζεται ποτέ.
  // «Κατά CMR» (owner 7/10): absent = a Worker that does not map it yet = a
  // numbered order, as before (the base column is NOT NULL, 065).
  const _cmr = f['Temp Per CMR'] === true;
  const _tempNum = f['Temperature °C'] != null ? String(f['Temperature °C']) : '';
  // 'Euro' removed (coordinator 15/9): an order still holding it shows no button pressed and the save skips the field.
  const _ptype = ['EUR', 'CHEP', 'Industrial'].includes(f['Pallet Type']) ? f['Pallet Type'] : '';
  const _reefer = ['Continuous', 'Start-Stop', 'No temp'].includes(f['Refrigerator Mode']) ? f['Refrigerator Mode'] : '';
  const _price = _isPiece
    ? `<div class="form-input oi-locked" title="Τιμολογείται η παρτίδα — το κομμάτι δεν έχει δική του τιμή">στην παρτίδα ${escapeHtml(_oiPieceLotLabel(SK, f))}</div>`
    // The lot's PRICE locks with the client invoice (DB: 422 lot_invoiced on a price change) — read-only here, so
    // nobody types what the base refuses. Its warehouse charge stays open (OWNER-Q4b). Ordinary orders unchanged.
    : SK.mode === 'lotEdit' && f['Invoiced']
      ? `<input class="form-input oi2-num oi-locked" type="number" id="f_Price" value="${f['Price'] || ''}" readonly title="Τιμολογήθηκε">`
      : `<input class="form-input oi2-num" type="number" id="f_Price" value="${f['Price'] || ''}">`;
  const _pe = _isPiece
    ? `<div class="form-input oi-locked" title="Η ανταλλαγή παλετών μετρά μία φορά, στη φόρτωση της παρτίδας από τον πελάτη">Όχι · στην παρτίδα</div>`
    : _oiPeHtml(f, isEdit);
  const _th = (t) => `<div class="oi2-th"><span>${t === 'u' && SK.wasLot ? 'Αποθήκη' : 'Σημείο'}</span>${t === 'l' ? '<span>Reference</span>' : ''}<span>Ημέρα</span><span>Ώρα</span><span class="r">Παλέτες</span>
      <span class="oi2-c-ex">ανταλλαγή</span><span class="oi2-c-vs" id="oi2vsh_${t}"></span><span></span></div>`;

  // Two things of the body below, said here (not as HTML comments inside the template):
  //   «📎 Εντολή πελάτη» (oi2-docs) = the old «Ανάθεση πελάτη», renamed (owner 8/11): the client order is attached in
  //     the form, not only from the card after the save (dispatcher 7/10, core/order-docs.js);
  //   the VS head tick (oiVsLbl) is moved by _oiCols into the head row of the national side (the deliveries of an
  //     import, the loadings of an export). It is the order «Veroia Switch»; the points under it are the choice per
  //     point (111).
  let body = `
  <div class="oi2" id="oi2">
    <div class="oi2-sec">Πελάτης</div>
    <div class="oi2-f oi2-dirrow">
      <span>Κατεύθυνση</span>
      ${_oiSegHtml('f_Direction', [['Export', 'ΕΞΑΓΩΓΗ'], ['Import', 'ΕΙΣΑΓΩΓΗ']], f['Direction'] || '', _isPiece, _isPiece ? 'Κομμάτι από απόθεμα = εισαγωγή από την αποθήκη' : '')}
    </div>
    <div class="oi2-r3">
      <div class="oi2-f" onfocusout="_oiWhWarn();_oiPrefillCheck()">
        <span>Πελάτης</span>
        ${_clientSelect('client', clientId, clientLabel)}
        <div class="oi2-prefill" id="oiPrefill" hidden></div>
      </div>
      <div class="oi2-f"><span>Reference</span>
        <input class="form-input" type="text" id="f_Reference" value="${escapeHtml(f['Reference'] || '')}" placeholder="π.χ. αριθμός πελάτη"></div>
      <div class="oi2-f"><span>Τιμή € · καθαρή</span>${_price}</div>
    </div>

    <div class="oi2-sec">Φορτίο</div>
    <div class="oi2-cargo">
      <div class="oi2-f"><span>Εμπόρευμα</span>
        <input class="form-input" type="text" id="f_Goods" value="${escapeHtml(f['Goods'] || '')}" placeholder="π.χ. Φρέσκα λαχανικά"></div>
      <div class="oi2-f"><span>Βάρος kg</span>
        <input class="form-input oi2-num" type="number" id="f_GrossWeight" value="${f['Gross Weight kg'] || ''}"></div>
      <div class="oi2-f">
        <!-- «Κατά CMR» (owner 7/10): in the label row — the «Υποχρεωτικό» note of _oiCheckSoftRequired goes right after
             the input and must stay under it. -->
        <span class="oi-temp-head"><span id="f_TempLbl">°C</span>
          <label class="oi-cmr-tick" title="Η θερμοκρασία είναι αυτή που γράφει το CMR — χωρίς αριθμό εδώ">
            <input type="checkbox" id="f_TempCmr" ${_cmr ? 'checked' : ''} onchange="_oiTempCmr()"> CMR</label></span>
        <input class="form-input oi2-num" type="number" id="f_Temp" value="${_cmr ? '' : escapeHtml(_tempNum)}"${_cmr ? ` disabled placeholder="όπως στο CMR" data-prev="${escapeHtml(_tempNum)}"` : ''}>
      </div>
      <div class="oi2-f"><span>Ψυκτικό</span>${_oiSegHtml('f_ReeferMode', [['Continuous', 'Συνεχής'], ['Start-Stop', 'Start-Stop'], ['No temp', 'Χωρίς']], _reefer)}</div>
      <div class="oi2-f"><span>Παλέτα</span>${_oiSegHtml('f_PalletType', [['EUR', 'EUR'], ['CHEP', 'CHEP'], ['Industrial', 'Industrial']], _ptype)}</div>
      <div class="oi2-f"><span>Ανταλλαγή</span>${_pe}</div>
    </div>

    <section class="oi2-pts" id="oi2sec_l">
      <div class="oi2-sec">Φόρτωση</div>
      ${_th('l')}
      <div id="stops_l" class="oi2-rows" oninput="_oiLotPallets();_oiBalanceUpdate();_oiWhWarn()" onfocusout="_oiWhWarn()">${buildStopRows('l')}</div>
      <button type="button" class="oi2-add" id="btn_addL" onclick="_addStop('l')"${cntL >= 10 ? ' style="display:none"' : ''}>+ σημείο φόρτωσης</button>
    </section>

    <section class="oi2-pts" id="oi2sec_u">
      <div class="oi2-sec">Παράδοση ${_oiLotTickHtml(SK)}</div>
      ${_oiLotSectionHtml(SK)}
      ${_th('u')}
      <div id="stops_u" class="oi2-rows" oninput="_oiBalanceUpdate()">${buildStopRows('u')}</div>
      <button type="button" class="oi2-add" id="btn_addU" onclick="_addStop('u')"${cntU >= 10 ? ' style="display:none"' : ''}>+ σημείο παράδοσης</button>
    </section>

    <div id="oiBalance" class="oi2-sum"></div>

    <div class="oi2-notes">
      <div class="oi2-f"><span>Σημειώσεις</span>
        <textarea class="form-input oi2-ta" id="f_Notes" rows="1" placeholder="Ειδικές οδηγίες, απαιτήσεις ρυμούλκας, επαφές…">${escapeHtml(f['Notes'] || '')}</textarea></div>
      ${typeof OrderDocs !== 'undefined' ? `<div class="oi2-docs">${OrderDocs.formFieldHtml({ label: 'Εντολή πελάτη' })}</div>` : ''}
      <label class="oi2-ck"><input type="checkbox" id="f_HighRisk" ${f['High Risk Flag'] ? 'checked' : ''}> υψηλό ρίσκο</label>
    </div>
    <span hidden id="oi2vshHold"><label id="oiVsLbl" class="oi2-vshead" title="Μέσω Βέροιας — κλικ: όλα τα σημεία">
      <input type="checkbox" id="f_VeroiaSwitch" ${f['Veroia Switch'] ? 'checked' : ''} onchange="_oiVsHead()"> VS</label></span>
    <!-- Hidden, not removed (4/10, before the first national dispatcher): ticked on a Veroia Switch order it deleted
         the national leg with its truck and queued it where nobody works, under «συγχρονίστηκε ✓» (0/253 use it).
         The input stays so the save keeps the stored value — removing it would write false and run the «groupage
         OFF» cleanup on every edit. -->
    <label style="display:none"><input type="checkbox" id="f_Groupage" ${f['National Groupage'] ? 'checked' : ''}> National Groupage</label>
  </div>`;

  // G-29: «Παράλειψη →» belongs to the scan queue's own forms — a piece form
  // opened from the Weekly in the middle of a queue would otherwise skip a scan.
  const footer = `
    ${isEdit && SK.mode !== 'pieceEdit' ? `<button class="btn btn-ghost oi2-dup" title="Νέα παραγγελία με ίδια στοιχεία — αλλάζεις μόνο ημερομηνίες (π.χ. LABIDINO Δευ/Τετ/Παρ)" onclick="duplicateIntlOrder('${recId}')">Διπλασιασμός</button>` : ''}
    ${(!isEdit && SK.mode !== 'pieceNew' && window._scanQueue && window._scanQueue.length) ? `<button class="btn btn-ghost" title="Προσπέρασε αυτό το σκαν χωρίς αποθήκευση" onclick="closeModal();_scanQueueNext()">Παράλειψη → (${window._scanQueue.length} ακόμη)</button>` : ''}
    <button class="btn btn-ghost" onclick="closeModal()">Άκυρο</button>
    <button class="btn oi2-save" id="btnSubmit" onclick="submitIntlOrder('${recId || ''}')">Αποθήκευση</button>`;

  // 960px (owner 8/11: a little wider than Figma 878, real values whole): a class, removed when the overlay closes (as the national form's modal--wide), so the next
  // modal of any module opens at its own width. The inline max-width another form left (the scan: 520px) is cleared.
  const _modalEl = document.getElementById('modal');
  _modalEl.style.maxWidth = '';
  _modalEl.classList.add('modal--oi2');
  _oiWatchModalClose();
  _oiEnsureStyles();  // the form opens from the Weekly too, before this page has rendered
  _oiReqAck = '';     // Δ6: each opened form earns its own acknowledgement
  if (INTL_ORDERS._stopsFail === recId && recId) {
    body = `<div class="oi-banner oi-banner-bad" style="margin-bottom:12px">
      ⚠ Οι στάσεις της παραγγελίας ΔΕΝ φορτώθηκαν. Τα σημεία φόρτωσης και παράδοσης παρακάτω είναι κενά επειδή απέτυχε η ανάγνωση — <u>όχι επειδή δεν υπάρχουν</u>.
      Η αποθήκευση είναι κλειδωμένη ώστε να μη σβηστούν. Κλείσε, κάνε Ανανέωση και ξαναδοκίμασε.
    </div>` + body;
  }
  if (INTL_ORDERS._preConvert) body = preorderConvertBand(f) + body;
  body = _oiStockBandHtml(SK, f) + body;
  const _title = SK.mode === 'pieceNew' ? 'Κομμάτι από απόθεμα'
    : SK.mode === 'pieceEdit' ? 'Επεξεργασία κομματιού από απόθεμα'
    : INTL_ORDERS._preConvert ? 'Μετατροπή pre-order σε παραγγελία'
    : isEdit ? (f['Order No'] ? 'Παραγγελία #' + f['Order No'] : 'Επεξεργασία παραγγελίας') : 'Νέα παραγγελία';
  if (_mount) _mount.innerHTML = body; else openModal(_title, body, footer);
  // The head line (Φ1 / Φ2 / Φ6): a grey «where → where · day» on an order, the lot chip on a piece, «Από PDF» on a
  // new order. Children of #modalTitle, so the next openModal (textContent) removes them — nothing leaks into
  // another form.
  const _hdr = _mount ? null : document.getElementById('modalTitle');
  if (_hdr) {
    const sub = SK.mode === 'pieceNew' ? _oiPieceTitle(SK).replace(/^Κομμάτι από απόθεμα · /, '')
      : isEdit ? await _oiRouteLine(_loadStops, _unloadStops) : '';
    if (sub) _hdr.insertAdjacentHTML('beforeend', `<span class="oi2-hsub${SK.mode === 'pieceNew' ? ' chip' : ''}">${escapeHtml(sub)}</span>`);
    if (!isEdit && SK.mode === 'none' && !INTL_ORDERS._preConvert && typeof openIntlScan === 'function') {
      _hdr.insertAdjacentHTML('beforeend', `<button type="button" class="oi2-hpdf" onclick="_oiFromPdf()" title="Η σάρωση της εντολής του πελάτη γεμίζει τα πεδία· τίποτα δεν γράφεται πριν την Αποθήκευση">Από PDF</button>`);
    }
  }
  if (typeof OrderDocs !== 'undefined') OrderDocs.formMount(recId || null, recId ? (f['Order No'] ? '#' + f['Order No'] : (f['Reference'] || '')) : '');
  peSyncPalletType('f', document.getElementById('f_PalletType')?.value || '');
  _oiPeSeg();
  // A pre-order has no ORDER STOPS, so stop 1 opened with an empty date and the
  // day already agreed with the client would have to be typed again.
  if (INTL_ORDERS._preConvert && f['Loading DateTime']) {
    const dl = document.getElementById('dt_l_1');
    if (dl && !dl.value) dl.value = toLocalDate(f['Loading DateTime']);
  }
  // The points of an order WITHOUT VS start unticked; with VS, each point as stored (empty = follows = ticked).
  if (!f['Veroia Switch']) for (const t of ['l', 'u']) _oiRows(t).forEach(r => { const b = r.querySelector('.oi2-c-vs input'); if (b) b.checked = false; });
  // A stored correction number opens «διόρθωση…» as it was left.
  const _oi2 = document.getElementById('oi2');
  if (_oi2 && _oiRows('l').some(r => r.querySelector('.oi2-exn')?.value)) _oi2.dataset.exfix = '1';
  INTL_ORDERS._prefill = { client: clientId || '', from: null, off: isEdit || SK.mode !== 'none' || !!_scanPrefill };
  _oiCols();
  _oiVsSync();
  _oiStockAfterOpen(SK);
  _oiBalanceUpdate();
  // R1: what the form held when it opened — a lot mark of an existing order is
  // sent ALONE, so any other edit must be saved first (see submitIntlOrder).
  INTL_ORDERS._formSnap = _oiMarkExisting(SK) ? _oiFormSnap() : null;
}

let _oiModalObs = null;
function _oiWatchModalClose() {
  if (_oiModalObs) return;
  const overlay = document.getElementById('modalOverlay'), modal = document.getElementById('modal');
  if (!overlay || !modal) return;
  _oiModalObs = new MutationObserver(() => { if (!overlay.classList.contains('open')) modal.classList.remove('modal--oi2'); });
  _oiModalObs.observe(overlay, { attributes: true, attributeFilter: ['class'] });
}

// «Stubenberg → Αθήνα · Τρί 14/10» (Φ2 head): the first loading's and first delivery's city (else name), the
// loading day.
async function _oiRouteLine(loads, unloads) {
  let recs = [];
  try { recs = await fhLocationRecords(); } catch (e) { console.warn('orders intl: route line', e); }
  const city = st => {
    const id = getLinkedId(st && st.fields && st.fields[F.STOP_LOCATION]);
    if (!id) return '';
    const r = recs.find(o => o.id === id);
    return (r && r.fields && (r.fields['City'] || r.fields['Name'])) || '';
  };
  const a = city(loads[0]), b = city(unloads[0]);
  const d = loads[0] && loads[0].fields[F.STOP_DATETIME] ? toLocalDate(loads[0].fields[F.STOP_DATETIME]) : '';
  const day = d ? new Date(d + 'T12:00:00').toLocaleDateString('el-GR', { weekday: 'short', day: 'numeric', month: 'numeric' }).replace(',', '') : '';
  return [a && b ? `${a} → ${b}` : (a || b), day].filter(Boolean).join(' · ');
}

// «Από PDF» (Φ1, θ): the scan that exists, in the head. A form already typed in asks first (the scan opens in this
// same window and would replace it).
function _oiFromPdf() {
  const typed = [...document.querySelectorAll('#modalBody input:not([type=hidden]):not([type=checkbox]):not([type=radio]), #modalBody textarea')]
    .some(e => String(e.value || '').trim() !== '');
  if (typed && !confirm('Η φόρμα έχει ήδη στοιχεία. Να ανοίξει η σάρωση στη θέση της;')) return;
  openIntlScan();
}

// Speed (Φ1): picking the client of a NEW order fills, from that client's last order, the first loading point, °C,
// the reefer and the pallet type — only the ones still empty, with «αναίρεση». Never on an edit, a piece or a scan
// (they bring their own). Runs when the client field is left (its list answers mousedown, so the pick lands first).
async function _oiPrefillCheck() {
  const P = INTL_ORDERS._prefill;
  if (!P || P.off) return;
  const cid = document.getElementById('lv_client')?.value || '';
  if (!cid || cid === P.client) return;
  P.client = cid;
  const box = document.getElementById('oiPrefill');
  let last = null;
  // the last 120 days only: one page for any client, not every order it ever had
  const since = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
  try {
    const recs = await atGetAll(TABLES.ORDERS, {
      filterByFormula: `AND(FIND("${cid}",ARRAYJOIN({Client},","))>0,IS_AFTER({Loading DateTime},'${since}'))`,
      fields: ['Order No', 'Loading DateTime', 'Temperature °C', 'Temp Per CMR', 'Refrigerator Mode', 'Pallet Type', 'Ops Status', 'Parent Order', 'Stock Lot', 'Status'],
      sort: [{ field: 'Loading DateTime', direction: 'desc' }],
    }, false);
    last = (recs || []).find(r => {
      const g = r.fields || {};
      return g['Status'] !== 'Cancelled' && g['Ops Status'] !== 'Provisional' && !getLinkedId(g['Parent Order']) && !getLinkedId(g['Stock Lot']);
    }) || null;
  } catch (e) {
    P.client = '';   // the next time the field is left, it is tried again
    // Said in place, never a blank: the dispatcher types the fields as before.
    if (box && document.getElementById('lv_client')?.value === cid) { box.hidden = false; box.innerHTML = '<span class="oi2-hint">Η τελευταία παραγγελία του πελάτη δεν διαβάστηκε — συμπλήρωσε τα πεδία</span>'; }
    return;
  }
  if (!last || document.getElementById('lv_client')?.value !== cid) return;
  let loc = '';
  try {
    const st = await stopsLoad(last.id, F.STOP_PARENT_ORDER);
    const l1 = st.filter(s => s.fields[F.STOP_TYPE] === 'Loading').sort((a, b) => (a.fields[F.STOP_NUMBER] || 0) - (b.fields[F.STOP_NUMBER] || 0))[0];
    loc = getLinkedId(l1 && l1.fields[F.STOP_LOCATION]) || '';
  } catch (e) { console.warn('orders intl prefill: stops', e); }
  if (document.getElementById('lv_client')?.value !== cid) return;
  const g = last.fields || {}, undo = {};
  const lv = document.getElementById('lv_l_1'), ls = document.getElementById('ls_l_1');
  if (loc && lv && !lv.value && ls && !ls.value.trim() && !ls.readOnly) {
    undo.loc = true; fhPickLinked('l_1', loc, _fhLocationsMap[loc] || '');
  }
  const t = document.getElementById('f_Temp'), cmr = document.getElementById('f_TempCmr');
  if (g['Temp Per CMR'] === true && cmr && !cmr.checked && t && t.value === '') { undo.cmr = true; cmr.checked = true; _oiTempCmr(); }
  else if (g['Temperature °C'] != null && t && !t.disabled && t.value === '') { undo.temp = true; t.value = String(g['Temperature °C']); }
  for (const [id, label] of [['f_ReeferMode', 'Refrigerator Mode'], ['f_PalletType', 'Pallet Type']]) {
    const inp = document.getElementById(id);
    const btn = [...document.querySelectorAll(`#${id}Seg button`)].find(b => b.dataset.v === String(g[label] || ''));
    if (inp && !inp.value && btn) { undo[id] = true; _oiSegPick(id, btn); }
  }
  if (!Object.keys(undo).length) return;
  P.from = undo;
  if (box) {
    box.hidden = false;
    box.innerHTML = `<span class="oi2-chip">από #${escapeHtml(String(g['Order No'] || '—'))}</span><button type="button" class="oi2-link" onclick="_oiPrefillUndo()">αναίρεση</button>`;
  }
  _oiBalanceUpdate();
}
function _oiPrefillUndo() {
  const P = INTL_ORDERS._prefill, u = P && P.from;
  if (!u) return;
  if (u.loc) { const s = document.getElementById('ls_l_1'), v = document.getElementById('lv_l_1'); if (s) s.value = ''; if (v) v.value = ''; }
  if (u.cmr) { const c = document.getElementById('f_TempCmr'); if (c) { c.checked = false; _oiTempCmr(); } }
  if (u.temp) { const t = document.getElementById('f_Temp'); if (t) t.value = ''; }
  for (const id of ['f_ReeferMode', 'f_PalletType']) {
    if (!u[id]) continue;
    const inp = document.getElementById(id); if (inp) inp.value = '';
    document.querySelectorAll(`#${id}Seg button`).forEach(b => b.classList.remove('on'));
    if (id === 'f_PalletType') { peSyncPalletType('f', ''); _oiPeSeg(); _oiExAll(); }
  }
  P.from = null;
  const box = document.getElementById('oiPrefill'); if (box) { box.hidden = true; box.innerHTML = ''; }
  _oiBalanceUpdate();
}

// The one summary line (Φ1–Φ6, Φ4 β2 / γ): pallets loaded → delivered, the exchange, the Veroia day and its pallets,
// the truck fill. Display only — it blocks nothing and writes nothing (owner 31/10: warnings, not refusals).
// The truck fill is against the capacity for the order's Pallet Type (core/load-plan.js, owner 17/11: 33 euro, 26
// industrial), the same number the scan preview checks against.
function _oiBalanceUpdate() {
  const el = document.getElementById('oiBalance'); if (!el) return;
  const rows = t => _oiRows(t).map(r => ({ r, pal: parseFloat(r.querySelector('[id^="pal_"]')?.value) || 0 }));
  const L = rows('l'), U = rows('u');
  const sL = L.reduce((a, x) => a + x.pal, 0), sU = U.reduce((a, x) => a + x.pal, 0);
  const lot = !!document.getElementById('f_StockLot')?.checked;
  const parts = [`<b>${sL} → ${sU} ${lot ? 'αποθήκη' : 'παλέτες'}</b>`];
  if (sL > 0 && sU > 0 && sL !== sU) parts.push(`<span class="warn">${sL > sU ? 'λείπουν' : 'περισσεύουν'} ${Math.abs(sL - sU)} στην παράδοση</span>`);
  const form = document.getElementById('oi2');
  const pe = peRead('f');
  const box = document.getElementById('f_PalletExch');
  if (pe === true && form) {
    const fix = form.classList.contains('ex-fix'), col = form.classList.contains('ex-col');
    if (col || fix) {
      // per point: the correction number of a loading point when «διόρθωση…» is open, else its pallets when ticked
      // (a one-to-one order has no tick column: every pallet)
      const exOf = (list, t) => list.reduce((a, x) => {
        const n = t === 'l' && fix ? x.r.querySelector('.oi2-exn')?.value : '';
        if (n !== '' && n != null) return a + (parseFloat(n) || 0);
        return a + (!col || x.r.querySelector('.oi2-c-ex input[type=checkbox]')?.checked ? x.pal : 0);
      }, 0);
      const eL = exOf(L, 'l'), eU = exOf(U, 'u');
      if (!col) parts.push(`<b>${eL} από ${sL} με ανταλλαγή</b>`);   // Φ4 β: a one-to-one order, the loading's number
      else parts.push(eL === eU
        ? `<span>ανταλλαγή: φόρτωση ${eL} · παράδοση ${eU} ✓</span>`
        : `<span class="warn">ανταλλαγή: φόρτωση ${eL} · παράδοση ${eU}</span>`);
      // Φ2: with a column per point, «διόρθωση…» is not offered (the ticks are the answer); open, it closes here
      if (fix) parts.push(`<button type="button" class="oi2-link" onclick="_oiExFix(false)">όλες ξανά</button>`);
    } else {
      parts.push('<span>όλες με ανταλλαγή</span>', `<button type="button" class="oi2-link" onclick="_oiExFix(true)">διόρθωση…</button>`);
    }
  } else if (pe === false) {
    const pt = document.getElementById('f_PalletType')?.value;
    parts.push(`<span>χωρίς ανταλλαγή${box && box.dataset.locked && pt ? ` (${escapeHtml(pt)})` : ''}</span>`);
  }
  // The Veroia day (WP-A: the order's stored day, else the estimate the save would send) and the pallets that go
  // through it = the points ticked VS (owner 8/11: the cross-dock stop = the sum of the VS points).
  const vs = document.getElementById('f_VeroiaSwitch');
  const nat = _oiNatSide();
  if (vs && vs.checked && nat && !lot) {
    const vsPal = (nat === 'l' ? L : U).filter(x => x.r.querySelector('.oi2-c-vs input')?.checked).reduce((a, x) => a + x.pal, 0);
    const day = _oiVsDay();
    parts.push(`<span class="oi2-vschip">Βέροια${day ? ' ' + escapeHtml(day) : ''} · ${vsPal} παλέτες</span>`);
  }
  const cap = LoadPlan.tally([{ n: sL, type: document.getElementById('f_PalletType')?.value }]).cap;
  if (sL > cap) parts.push(`<span class="warn">γέμισμα φορτηγού ${sL}/${cap}</span>`);
  el.innerHTML = parts.join('<span class="oi2-dot">·</span>');
}
// The day shown in the Veroia chip: the estimate the save would send (Export = loading + 1, Import = delivery − 1,
// VsDates.vsCdOnSave), else the stored cross-dock of an existing VS order — never written from here.
function _oiVsDay() {
  try {
    const dir = document.getElementById('f_Direction')?.value;
    const ld = document.getElementById('dt_l_1')?.value || '', ud = document.getElementById('dt_u_1')?.value || '';
    const lf = INTL_ORDERS._loadedFields;
    const rule = typeof VsDates !== 'undefined' ? VsDates.vsCdOnSave(lf, { vs: true, dir, loading: ld || null, delivery: ud || null }) : null;
    // the Worker returns the day as «VS CD Date» only: one reader (VsDates.cdOf), never the write label
    const stored = typeof VsDates !== 'undefined' ? (VsDates.cdOf(lf) || '') : '';
    const d = rule && rule.send && rule.cd ? rule.cd : stored;
    return d ? new Date(d + 'T12:00:00').toLocaleDateString('el-GR', { weekday: 'short', day: 'numeric', month: 'numeric' }).replace(',', '') : '';
  } catch (e) { return ''; }
}

function _addStop(type) {
  const cntKey = type==='l' ? '_sCntL' : '_sCntU';
  const curr   = window[cntKey]||1;
  if (curr >= 10) return;
  const next = curr + 1;
  window[cntKey] = next;
  const wrap = document.getElementById('stops_'+type);
  const div  = document.createElement('div');
  div.innerHTML = _stopRow(type, next, '', '', '');
  const row = div.firstElementChild;
  wrap.appendChild(row);
  // A new point takes the order's choices: the exchange answer, and VS when the order has it.
  const ex = row.querySelector('.oi2-c-ex input[type=checkbox]'); if (ex) ex.checked = peRead('f') === true;
  const vh = row.querySelector('.oi2-c-vs input'); if (vh) vh.checked = !!document.getElementById('f_VeroiaSwitch')?.checked;
  if (next >= 10) document.getElementById('btn_add'+(type==='l'?'L':'U')).style.display='none';
  _oiCols();
  _oiVsSync();
  if (typeof IntlGroup !== 'undefined') IntlGroup.changed();
}

// Owner 12/8: «αν κατά λάθος προσθέσω ένα έξτρα, δεν υπάρχει επιλογή να το
// ακυρώσω». Ο μετρητής _sCnt ΔΕΝ μειώνεται: οι δείκτες είναι μοναδικοί ανά
// φόρμα, αλλιώς νέο add θα ξαναχρησιμοποιούσε δείκτη σβησμένης γραμμής και
// θα μάζευε ορφανές τιμές. Το submit προσπερνά τα κενά και επαναριθμεί.
function _removeStop(type, i) {
  document.getElementById(`stoprow_${type}_${i}`)?.remove();
  const btn = document.getElementById('btn_add'+(type==='l'?'L':'U'));
  if (btn) btn.style.display = '';
  _oiCols();
  _oiVsSync();
  if (typeof IntlGroup !== 'undefined') IntlGroup.changed();
}

// ═══════════════════════════════════════════════════════════════════════════
// Stock lots (migration 057, owner 3–4/10/2026 — plan stock-lots-v5 §5.4)
// A LOT = an order whose one destination is a warehouse, marked by a STOCK
// LOTS row (second write, after the order save). A PIECE = an ordinary import
// FROM that warehouse, linked by «Stock Lot», with no price and no PE. Every
// rule lives in the base (stock_guard_* + CHECKs) and comes back as a Greek
// 422; what follows only mirrors it so the form does not invite a refusal.
// ═══════════════════════════════════════════════════════════════════════════
// A stock piece? (the card and «Διπλασιασμός» run before any modal context)
function _oiIsPiece(f) { return typeof OrdersStock !== 'undefined' && OrdersStock.isPiece(f); }
// The stock context of one opened modal:
//   mode     'none' | 'pieceNew' (openIntlPieceCreate) | 'pieceEdit' | 'lotEdit'
//   lot      the STOCK LOTS record (null when not read — failed says so)
//   section  show the «Παρτίδα» checkbox (switch on + a role that may mark)
//   wasLot   the order is already a lot · frozen: its intake was Delivered
//   src*     what the base judges when the order is MARKED (G-14 mirror)
//   charge   the owner's «Χρέωση αποθήκης» block (lotEdit, owner only)
async function _oiStockCtx(recId, f, piece) {
  f = f || {};
  const sk = { mode: 'none', recId: recId || null, lot: null, lotRec: null, failed: false, presets: {}, section: false, wasLot: false, frozen: false, ownPallets: 0,
    srcLeg: !!getLinkedId(f['Parent Order']) };
  if (typeof OrdersStock === 'undefined') return sk;
  if (piece && !recId) {
    Object.assign(sk, { mode: 'pieceNew', lot: piece.lot, lotRec: piece.lot.id, presets: piece.presets || {} });
    return sk;
  }
  if (recId && OrdersStock.isPiece(f)) {
    Object.assign(sk, { mode: 'pieceEdit', lotRec: OrdersStock.lotRecOfPiece(f), ownPallets: Number(f['Total Pallets']) || 0 });
  } else if (recId && OrdersStock.isLot(f)) {
    // Screen mirror of lot_frozen: the lot's pallets lock when its intake is
    // Delivered (old.status = 'Delivered' in the guard) — only «Κλείσιμο
    // υπολοίπου» lowers them after that.
    // The warehouse IS the order's destination 1 (never stored twice).
    Object.assign(sk, { mode: 'lotEdit', wasLot: true, lotRec: OrdersStock.lotRecOfLot(f), frozen: f['Status'] === 'Delivered', whRec: getLinkedId(f['Unloading Location 1']) || '' });
  }
  if (sk.lotRec) {
    const res = OrdersStock._rec(sk.lotRec) ? await OrdersStock.loadLots(`RECORD_ID()='${sk.lotRec}'`) : { ok: false };
    if (res.ok && res.lots && res.lots[0]) sk.lot = res.lots[0]; else sk.failed = true;
  }
  // G-10: the «Παρτίδα» box exists only on an ordinary order and on a lot —
  // never on a piece (new or edited): ticked there it would save the piece INTO
  // a warehouse and the mark would be refused (lot_is_piece).
  // OWNER-Q8 answered 4/10 (owner+dispatcher, also after delivery; «never
  // invoiced» lifted by 071a, owner 21/10/2026: invoicing starts at
  // registration) — impact map G-30: the box is on a new order and on any existing
  // ordinary order, Delivered too (goods already sitting in a warehouse are
  // marked after the fact). On an existing order it is ENABLED only when the
  // order already has the lot's shape (R1, _oiMarkShape) — otherwise disabled,
  // its title saying why.
  sk.section = OrdersStock.on() && OrdersStock.canWrite() && (sk.mode === 'lotEdit' || sk.mode === 'none');
  return sk;
}
// R1 (round 2 fixes, P1 Σ2-01 / P2 Σ2-02, R2-2): marking an EXISTING order as
// a lot NEVER changes its execution. The old path unticked Veroia Switch (the
// VS-off cleanup then deleted the executed Veroia leg, its RAMP rows and its RT
// share), deleted delivery stops 2–10 and rewrote the destination and the
// delivery pallets of an order already delivered — with no word on screen.
// Now the box is offered only on the lot's shape: ONE delivery stop abroad,
// which becomes the warehouse as it is (shown read-only), no VS, no leg, no
// group (invoiced or not, since 071a). The save then sends ONLY the mark (POST STOCK LOTS).
// New orders keep the picker and the stop rewrite (nothing executed yet).
function _oiMarkExisting(SK) { return !!SK && SK.mode === 'none' && !!SK.recId; }
// → SK.markWhy ('' = may be marked; else ≤ 8 words for the box's title) and,
// when it may, the warehouse = the one delivery stop, its pallets, the order No.
async function _oiMarkShape(SK, f, unloads) {
  let why = f['Veroia Switch'] ? 'Έχει Veroia Switch — βγάλ\' το πρώτα'
    : getLinkedId(f['Parent Order']) ? 'Σκέλος παραγγελίας'
    : String(f['Group ID'] || '').trim() ? 'Σε ομάδα φορτηγού — βγάλ\' την πρώτα'
    : INTL_ORDERS._stopsFail === SK.recId ? 'Οι στάσεις δεν φορτώθηκαν'
    : unloads.length > 1 ? `Έχει ${unloads.length} παραδόσεις`
    : !unloads.length ? 'Χωρίς παράδοση' : '';
  if (!why) {
    const st = unloads[0].fields || {}, loc = getLinkedId(st[F.STOP_LOCATION]);
    let rec = null;
    try { rec = loc ? (await fhLocationRecords()).find(r => r.id === loc) : null; } catch (e) { console.warn('orders intl: locations', e); }
    const cc = rec && typeof countryCode === 'function' ? countryCode(rec.fields['Country']) : null;
    // Ε2 (owner, locked 4/10): Φ1 = warehouses ABROAD — same rule as the picker.
    why = !rec ? 'Ο προορισμός δεν βρέθηκε' : !cc ? 'Προορισμός χωρίς χώρα' : cc === 'GR' ? 'Αποθήκη στην Ελλάδα: αργότερα' : '';
    Object.assign(SK, { markWh: loc, markWhLabel: _fhLocationsMap[loc] || rec?.fields?.['Name'] || '—',
      markPal: Number(st[F.STOP_PALLETS]) || Number(f['Total Pallets']) || 0 });
  }
  Object.assign(SK, { markWhy: why, markN: f['Order No'] || '', markDelivered: f['Status'] === 'Delivered' });
}
// The form's values (every field but the lot's own) — compared at the save.
function _oiFormSnap() {
  const box = document.getElementById('modalBody');
  if (!box) return '';
  const skip = /^(f_StockLot|f_StockWh|f_StockWhS|f_WhCharge)$/;
  return JSON.stringify([...box.querySelectorAll('input,select,textarea')].filter(e => !skip.test(e.id))
    .map(e => (e.id || e.name) + '=' + (e.type === 'checkbox' || e.type === 'radio' ? e.checked : e.value)));
}
function _oiPieceLotLabel(SK, f) {
  return SK.mode === 'pieceNew' ? OrdersStock.lotLabel(SK.lot) : OrdersStock.lotNumLabel(f);
}
function _oiPieceTitle(SK) {
  const g = (SK.lot && SK.lot.fields) || {};
  return `Κομμάτι από απόθεμα · ${g['Warehouse Name'] || 'αποθήκη'} · διαθέσιμα ${Number(g['Remaining Pallets']) || 0}p`;
}
function _oiStockBandHtml(SK, f) {
  if (!SK) return '';
  // PR-17: filled by _oiWhWarn when loading stop 1 is a partner warehouse.
  const whWarn = '<div id="oiWhWarn" class="oi-banner oi-banner-warn" role="status" style="display:none;margin-bottom:12px"></div>';
  if (SK.mode === 'none') return whWarn;
  const g = (SK.lot && SK.lot.fields) || {}, n = v => Number(v) || 0, e = escapeHtml;
  const warn = '<div id="oiPieceWarn" class="oi-banner oi-banner-warn" role="status" style="display:none;margin-bottom:12px"></div>';
  if (SK.mode === 'lotEdit') {
    if (!SK.lot) return '<div class="oi-banner oi-banner-bad" style="margin-bottom:12px">Η παρτίδα αυτής της παραγγελίας δεν διαβάστηκε — το υπόλοιπο δεν φαίνεται. Οι κανόνες της ισχύουν στη βάση· ξαναδοκίμασε με Ανανέωση.</div>' + _oiChargeHtml(SK) + whWarn;
    return _oiLotBandHtml(SK) + _oiChargeHtml(SK) + whWarn;
  }
  if (SK.mode === 'pieceEdit') {
    const tail = SK.lot ? ` · διαθέσιμα ${n(g['Remaining Pallets'])}p στην αποθήκη` : SK.failed ? ' — η παρτίδα δεν διαβάστηκε· το όριο παλετών το ελέγχει η βάση' : '';
    return `<div class="oi-banner" style="margin-bottom:12px">Κομμάτι της παρτίδας ${e(OrdersStock.lotNumLabel(f))}${e(tail)}</div>` + warn;
  }
  // pieceNew: the lot's cargo could not be read → the fields start empty, and
  // the form says why (PR-06) instead of looking like a lot without goods.
  const cargo = SK.cargoFailed
    ? `<div class="oi-banner oi-banner-warn" id="oiCargoNote" role="status" style="margin-bottom:12px">Τα στοιχεία φορτίου της παρτίδας δεν διαβάστηκαν (${e(SK.cargoFailed)}) — συμπλήρωσε εμπόρευμα, θερμοκρασία, λειτουργία ψυκτικού και τύπο παλέτας.</div>`
    : '';
  return cargo + warn;
}
// The lot band of an existing lot. A closed lot shows its close (round 1 O2)
// and, for owner/dispatcher while not invoiced, «Άνοιγμα ξανά» (O1, critic-1
// C1-04 / critic-2 E2-01) — the way back that used to need SQL.
function _oiLotBandHtml(SK) {
  const g = (SK.lot && SK.lot.fields) || {}, n = v => Number(v) || 0, e = escapeHtml;
  const closed = OrdersStock.closedLine(SK.lot);
  const reopen = closed && OrdersStock.reopenable(SK.lot)
    ? ` <button type="button" class="btn btn-ghost btn-sm" id="oiLotReopen" onclick="_oiLotReopen()">Άνοιγμα ξανά</button>` : '';
  return `<div class="oi-banner" id="oiLotBand" style="margin-bottom:12px">Παρτίδα ${e(OrdersStock.lotLabel(SK.lot))} · υπόλοιπο ${n(g['Remaining Pallets'])}/${n(g['Stock Pallets'])}p · ${n(g['Pieces'])} κομμάτια (${n(g['Pieces Delivered'])} παραδόθηκαν)${closed ? `<small id="oiLotClosed">${e(closed)}${reopen}</small>` : ''}${SK.frozen ? '<small>Οι παλέτες κλείδωσαν με την παραλαβή στην αποθήκη — μείωση μόνο με «Κλείσιμο υπολοίπου».</small>' : ''}</div>`;
}
// The read-back decides (OrdersStock.reopenLot); the band is repainted from
// the lot record the base returned. No confirm: reversible by closing again,
// and a confirmAction would draw over the form being edited.
async function _oiLotReopen() {
  const SK = INTL_ORDERS._stock;
  if (!SK || !SK.lot || !OrdersStock.reopenable(SK.lot)) return;
  const b = document.getElementById('oiLotReopen'); if (b) { b.disabled = true; b.textContent = 'Άνοιγμα…'; }
  const res = await OrdersStock.reopenLot(SK.lot.id);
  if (!res.ok) {
    // D2 (round 1): a refusal of the base is already on screen (core/api.js).
    showErrorToast(res.shown ? 'Η παρτίδα ΔΕΝ άνοιξε — μένει κλειστή' : 'Η παρτίδα ΔΕΝ άνοιξε: ' + res.error, res.shown ? 'warn' : 'error', 10000);
    if (b) { b.disabled = false; b.textContent = 'Άνοιγμα ξανά'; }
    return;
  }
  SK.lot = res.lot;
  const band = document.getElementById('oiLotBand');
  if (band) band.outerHTML = _oiLotBandHtml(SK);
  if (typeof OrdersData !== 'undefined') OrdersData.invalidate();
  toast('Η παρτίδα ' + escapeHtml(OrdersStock.lotLabel(res.lot)) + ' άνοιξε ξανά — περιμένει κομμάτια');
}

// «Χρέωση αποθήκης» (owner 4/10, round 2 #1 — CONTRACT «Front»): charge =
// the partner rate on the lot's source order + this field; net = price −
// charge is what the pieces share. Money = OWNER ONLY (Ε1): never on the
// STOCK LOTS facade (dispatchers read it), served by /costs/stock-lots, which
// the Worker gives to no other role — so the block is built for no other role.
// A SEPARATE write from the order's «Αποθήκευση», which never carries it: the
// block says its own result, and the screen shows only what the base returned
// (the read-back), never the typed value as if it were saved.
// ctFetch, not plFetch: neither retries nor goes through core/api.js (no
// toast of the reason), and plFetch turns the 422 body {error:{type,code,
// message}} into «[object Object]» — ctFetch keeps it on err.data, so the
// base's own sentence (lot_invoiced) can be said, once, here.
// OWNER-Q4b answered 4/10 (warehouse charge open after invoice): no invoiced
// test here — the input stays enabled on an invoiced lot; only the lot's PRICE
// locks with the client invoice.
function _oiChargeOn(SK) {
  return !!SK && SK.mode === 'lotEdit' && OrdersStock._rec(SK.lotRec) && typeof ROLE !== 'undefined' && ROLE === 'owner';
}
// One name per amount (R2, critic-5 S5-01): «Κόμιστρο συνεργάτη», «Χρέωση
// αποθήκης», «Σύνολο χρεώσεων». Each amount once (S5-06): the input IS the
// warehouse charge, so the line names the partner's rate, and the total only
// when both parts exist. A missing charge is neutral until the lot is received
// (R3, S5-03) — the same moment the auditor's S-11 starts counting.
function _oiChargeHtml(SK) {
  if (!_oiChargeOn(SK)) return '';
  const c = SK.charge || { status: 'loading' }, e = escapeHtml, eur = OrdersCommon.eurSym;
  let body;
  if (c.status === 'loading') body = '<small>Φόρτωση…</small>';
  else if (c.status === 'failed') {
    // Never an empty input here: an empty field reads as «no charge».
    body = '<small class="oi-charge-bad" role="alert">Η χρέωση αποθήκης δεν φορτώθηκε — κλείσε και ξανάνοιξε τη φόρμα. Δεν σημαίνει ότι δεν υπάρχει.</small>';
  } else {
    const m = c.lot, n = v => (v == null ? null : Number(v));
    const pc = n(m.partner_cost), wc = n(m.warehouse_charge), tot = n(m.charge_total), price = n(m.price);
    const received = !!(SK.lot && SK.lot.fields && SK.lot.fields['Intake Delivered'] === true);
    const parts = [];
    if (pc != null) parts.push('Κόμιστρο συνεργάτη ' + eur(pc));
    if (pc != null && wc != null) parts.push('Σύνολο χρεώσεων ' + eur(tot));
    body = `<div class="oi-charge-row">
        <input class="form-input" type="number" min="0" step="0.01" id="f_WhCharge" value="${e(wc == null ? '' : String(wc))}" placeholder="—" aria-label="Χρέωση αποθήκης σε €" oninput="_oiChargeDirty()"><span class="oi-charge-u">€</span>
        <button type="button" class="btn btn-ghost btn-sm" id="oiChargeSave" onclick="_oiChargeSave()">Αποθήκευση χρέωσης</button>
      </div>`
      + (parts.length ? `<small id="oiChargeLine">${e(parts.join(' · '))}</small>` : '')
      + (m.allocation_status === 'no_charge' ? `<small class="${received ? 'oi-charge-bad' : 'oi-charge-dim'}" id="oiChargeNone">Χρέωση αποθήκης: — · 0 αν δεν χρεώνει</small>` : '')
      // 'no_partner_rate' (SQL S1): an assignment WITHOUT a rate — never «δικό μας
      // φορτηγό», never «no assignment». Red under the same rule as R3 (received).
      + (m.allocation_status === 'no_partner_rate' ? `<small class="${received ? 'oi-charge-bad' : 'oi-charge-dim'}" id="oiChargeNone">λείπει το κόμιστρο συνεργάτη</small>` : '')
      // Σ2-04 (front half): a charge above the price makes every piece's revenue
      // negative — said where it is typed, not found later as loss-making RTs.
      + (tot != null && price != null && tot > price ? '<small class="oi-charge-warn" id="oiChargeOver">Οι χρεώσεις ξεπερνούν την τιμή</small>' : '');
  }
  const cls = { ok: 'oi-charge-ok', dim: 'oi-charge-dim' };
  const msg = c.msg ? `<small id="oiChargeMsg" class="${cls[c.msg.kind] || 'oi-charge-bad'}" role="status">${e(c.msg.text)}${c.msg.sub ? '<br>' + e(c.msg.sub) : ''}</small>` : '';
  return `<div class="oi-banner oi-charge" id="oiLotCharge" style="margin-bottom:12px"><div class="oi-charge-h">Χρέωση αποθήκης <span>(μόνο owner)</span></div>${body}${msg}</div>`;
}
function _oiChargePaint(SK) {
  const el = document.getElementById('oiLotCharge');
  if (el && INTL_ORDERS._stock === SK) el.outerHTML = _oiChargeHtml(SK);
}
// The base's reason: a STOCK_RULE 422 carries it as an object (err.data), a
// Worker refusal as the plain error string.
function _oiChargeErr(e) {
  const d = e && e.data && e.data.error;
  return d && typeof d === 'object' && d.message ? String(d.message) : OrdersStock._msg(e);
}
// GET /costs/stock-lots?lot=<rec> → { status:'ok', lot } | { status:'failed', error }.
async function _oiChargeRead(lotRec) {
  try {
    if (typeof ctFetch !== 'function') throw new Error('η σελίδα εξόδων δεν φορτώθηκε');
    const r = await ctFetch('/costs/stock-lots?lot=' + encodeURIComponent(lotRec));
    const lot = (r.lots || []).find(x => x.lot_rec === lotRec);
    return lot ? { status: 'ok', lot } : { status: 'failed', error: 'η παρτίδα δεν βρέθηκε στα ποσά' };
  } catch (e) {
    console.error('orders intl: GET /costs/stock-lots', e);
    return { status: 'failed', error: _oiChargeErr(e) };
  }
}
async function _oiChargeLoad(SK) {
  const st = await _oiChargeRead(SK.lotRec);
  // openModal focuses the first field on its next frame: a fast answer would
  // otherwise put the cursor in this money field, not in «Κατεύθυνση».
  if (!document.hidden) await new Promise(r => requestAnimationFrame(() => r()));
  if (INTL_ORDERS._stock !== SK) return;   // another form opened meanwhile
  SK.charge = st;
  _oiChargePaint(SK);
}
// A note under the input that leaves the typed value in place (nothing was sent).
function _oiChargeNote(text, kind) {
  const box = document.getElementById('oiLotCharge');
  if (!box) return;
  const el = document.getElementById('oiChargeMsg') || box.appendChild(document.createElement('small'));
  el.id = 'oiChargeMsg'; el.className = kind === 'dim' ? 'oi-charge-dim' : 'oi-charge-bad'; el.setAttribute('role', 'status');
  el.textContent = text;
}
// Typed but not saved yet. S5-02: a to-do, not an error — neutral, two words;
// gone again when the typed value equals the saved one. The order's
// «Αποθήκευση» saves it first (round 3, see submitIntlOrder).
// The typed charge differs from the saved one (null = nothing to compare).
function _oiChargeChanged() {
  const SK = INTL_ORDERS._stock, inp = document.getElementById('f_WhCharge');
  if (!SK || !SK.charge || SK.charge.status !== 'ok' || !inp) return null;
  // An unparseable entry («75.», «1e», «-») reads as '' on a number input:
  // against an empty saved charge it looked «unchanged» and was dropped on the
  // order's Save without a word (round-3 review P2). It is a change — the
  // save then refuses it with its own line.
  if (inp.validity && inp.validity.badInput) return true;
  const saved = SK.charge.lot.warehouse_charge, raw = inp.value.trim();
  const same = raw === '' ? saved == null : saved != null && Number(raw) === Number(saved);
  return !same;
}
function _oiChargeDirty() {
  const ch = _oiChargeChanged();
  if (ch === null) return;
  if (!ch) document.getElementById('oiChargeMsg')?.remove();
  else _oiChargeNote('μη αποθηκευμένο', 'dim');
}
// → true only when the base now holds the sent value (the order's Save waits on it).
async function _oiChargeSave() {
  const SK = INTL_ORDERS._stock;
  if (!_oiChargeOn(SK) || !SK.charge || SK.charge.status !== 'ok') return false;
  const inp = document.getElementById('f_WhCharge'), b = document.getElementById('oiChargeSave');
  if (!inp || !b) return false;
  const raw = inp.value.trim();
  // An unparseable entry reads as '' on a number input — sent, it would CLEAR the charge.
  if ((inp.validity && inp.validity.badInput) || (raw !== '' && !/^\d+(\.\d{1,2})?$/.test(raw))) {
    _oiChargeNote('Μη έγκυρη χρέωση αποθήκης — ποσό ≥ 0 με έως 2 δεκαδικά, ή κενό. Δεν στάλθηκε τίποτα.');
    return false;
  }
  const v = raw === '' ? null : Number(raw);
  inp.disabled = true; b.disabled = true; b.textContent = 'Αποθήκευση…';
  let lot = null, err = null;
  try {
    const r = await ctFetch('/costs/stock-lots/' + encodeURIComponent(SK.lotRec), { method: 'PATCH', body: { warehouse_charge: v } });
    if (r && r.lot && r.lot.lot_rec === SK.lotRec) lot = r.lot;
    else err = { text: 'η αποθήκευση δεν επέστρεψε την παρτίδα' };
  } catch (e) {
    console.error('orders intl: PATCH /costs/stock-lots', e);
    err = { text: _oiChargeErr(e), status: e && e.status };
  }
  if (INTL_ORDERS._stock !== SK) return false;
  if (lot) {
    SK.charge = { status: 'ok', lot, msg: { kind: 'ok', text: 'Αποθηκεύτηκε' } };
    _oiChargePaint(SK);
    return true;
  }
  // Any answer but a 200 with the lot (integrator 4/10): the screen shows what
  // the BASE holds now — read again — never the typed value. A 5xx or a lost
  // answer may still have written (e.g. «γράφτηκε, αλλά δεν ξαναδιαβάστηκε»):
  // when the base now holds exactly what was sent, it was saved, and that is
  // the one line said. A 4xx is a designed «no»: its reason once + context.
  const st = await _oiChargeRead(SK.lotRec);
  if (INTL_ORDERS._stock !== SK) return false;
  const held = st.status === 'ok' ? (st.lot.warehouse_charge == null ? null : Number(st.lot.warehouse_charge)) : undefined;
  const saved = st.status === 'ok' && !(err.status >= 400 && err.status < 500) && held === v;
  if (saved) {
    st.msg = { kind: 'ok', text: 'Αποθηκεύτηκε (επιβεβαιώθηκε από τη βάση).' };   // S5-11: no code words
  } else {
    st.msg = { kind: 'bad', text: err.text, sub: st.status === 'ok' ? 'Ισχύει ό,τι φαίνεται.' : '' };
  }
  SK.charge = st;
  _oiChargePaint(SK);
  return saved;
}
// Round 1 O6 (critic-5 S5-03): the lot is ONE checkbox in the flags row, next
// to «⚠ Υψηλό ρίσκο» and «Veroia Switch» — the grey box with three nouns sat
// on every new international order for a rare case. The warehouse select
// opens only when ticked (#oiLotBox below).
// R2-8: any location can be the warehouse since Q5 — not «αποθήκη συνεργάτη».
function _oiLotTickHtml(SK) {
  if (!SK || !SK.section) return '';
  const why = SK.markWhy || '';   // R1: disabled on an existing order without the lot's shape
  return `<label class="oi-lot-ck${why ? ' oi-lot-ck-off' : ''}" title="${escapeHtml(why || 'Παρτίδα σε αποθήκη — απόθεμα που βγαίνει σε κομμάτια')}"><input type="checkbox" id="f_StockLot" ${SK.wasLot ? 'checked' : ''}${why ? ' disabled' : ''} onchange="_oiLotToggle()"> σε απόθεμα</label>`;
}
function _oiLotSectionHtml(SK) {
  if (!SK || !SK.section) return '';
  // R1: an existing order's warehouse is its one delivery stop, as it is —
  // shown, never picked, never rewritten.
  if (_oiMarkExisting(SK)) {
    return `<div class="oi-lot" id="oiLotBox" style="display:none">
      <div id="oiLotWh" class="oi-lot-wh">
        <label class="form-label">Αποθήκη</label>
        <div class="form-input oi-locked" id="oiLotWhRo">${escapeHtml(SK.markWhLabel || '—')}</div>
        <input type="hidden" id="f_StockWh" value="${escapeHtml(SK.markWh || '')}">
        <div class="oi-lot-hint" id="oiLotHint">Ο σημερινός προορισμός. Η «Αποθήκευση» στέλνει μόνο τη σήμανση — η παραγγελία δεν αλλάζει.</div>
      </div>
    </div>`;
  }
  return `<div class="oi-lot" id="oiLotBox"${SK.wasLot ? '' : ' style="display:none"'}>
      <div id="oiLotWh" class="oi-lot-wh"${SK.wasLot ? '' : ' style="display:none"'}>
        <label class="form-label" for="f_StockWhS">Αποθήκη *</label>
        <div style="position:relative">
          <input class="form-input" id="f_StockWhS" autocomplete="off" placeholder="Αναζήτηση αποθήκης…"
            oninput="_oiWhTyped(this.value)"
            onfocus="_oiWhDrop(this.value)" onblur="fhHideDrop('f_StockWhD')">
          <input type="hidden" id="f_StockWh" value="">
          <div id="f_StockWhD" class="linked-drop" style="display:none"></div>
        </div>
        <div class="oi-lot-hint" id="oiLotHint"></div>
      </div>
      <div id="oiLotOff" class="oi-lot-off" style="display:none">Με την «Αποθήκευση» η παραγγελία παύει να είναι παρτίδα. Η βάση το αρνείται αν έχουν ήδη βγει κομμάτια ή αν τιμολογήθηκε.</div>
    </div>`;
}

// Lock a linked picker (client / location): read-only and no dropdown. The
// handlers are kept on the element so a lot that is unticked gets them back.
function _oiLockLink(id, title) {
  const s = document.getElementById('ls_' + id);
  if (!s) return;
  if (!s._oiH) s._oiH = { oninput: s.oninput, onfocus: s.onfocus, title: s.title };
  s.readOnly = true; s.oninput = null; s.onfocus = null; s.title = title; s.classList.add('oi-locked');
}
function _oiUnlockLink(id) {
  const s = document.getElementById('ls_' + id);
  if (!s || !s._oiH) return;
  s.readOnly = false; s.oninput = s._oiH.oninput; s.onfocus = s._oiH.onfocus; s.title = s._oiH.title;
  s.classList.remove('oi-locked'); delete s._oiH;
}

function _oiStockAfterOpen(SK) {
  if (!SK) return;
  if (SK.mode === 'pieceNew' || SK.mode === 'pieceEdit') {
    _oiLockLink('client', 'Ο πελάτης του κομματιού είναι ο πελάτης της παρτίδας');
    // The one loading stop is the warehouse. A piece whose stops are empty
    // gets it from the lot; an empty stop is never locked (it could not be
    // filled, and the save requires it).
    const wh = SK.lot && SK.lot.fields['Warehouse Rec'];
    const lv = document.getElementById('lv_l_1'), ls = document.getElementById('ls_l_1');
    if (lv && !lv.value && wh) fhPickLinked('l_1', wh, _fhLocationsMap[wh] || SK.lot.fields['Warehouse Name'] || '');
    else if (ls && lv && lv.value && !ls.value && SK.lot) ls.value = SK.lot.fields['Warehouse Name'] || '';
    if (lv && lv.value) _oiLockLink('l_1', 'Το κομμάτι φορτώνει μόνο από την αποθήκη της παρτίδας');
    document.getElementById('btn_addL')?.remove();
    // Mirror only: the base decides (over_draw, with the live remainder —
    // another dispatcher may have drawn since this form opened).
    const pal = document.getElementById('pal_l_1');
    if (pal && SK.lot) {
      pal.max = String((Number(SK.lot.fields['Remaining Pallets']) || 0) + (SK.mode === 'pieceEdit' ? SK.ownPallets : 0));
      pal.title = 'Διαθέσιμα στην αποθήκη: ' + pal.max;
    }
    const dt = document.getElementById('dt_l_1');
    if (dt) {
      if (SK.mode === 'pieceNew' && SK.presets.lockLoadingDate) { dt.readOnly = true; dt.title = 'Η ημέρα φόρτωσης του φορτηγού'; }
      dt.addEventListener('change', _oiPieceWarn);
    }
    _oiPieceWarn();
  }
  if (SK.frozen) {
    for (let i = 1; i <= 10; i++) {
      const el = document.getElementById('pal_l_' + i);
      if (el) { el.readOnly = true; el.title = 'Οι παλέτες κλείδωσαν με την παραλαβή — μείωση μόνο με Κλείσιμο υπολοίπου'; }
    }
    // A new or removed loading stop changes the pallets just the same.
    document.getElementById('btn_addL')?.remove();
    document.querySelectorAll('#stops_l button[title="Αφαίρεση στάσης"]').forEach(b => b.remove());
  }
  // G-31: the warehouse list is read when it is needed — an existing lot shows
  // its warehouse at once; an ordinary order reads it on the first tick.
  if (SK.section && SK.wasLot) _oiLoadWarehouses((SK.lot && SK.lot.fields['Warehouse Rec']) || SK.whRec || document.getElementById('lv_u_1')?.value || '');
  // OWNER-Q1: an existing lot opens without Veroia Switch.
  if (SK.mode === 'lotEdit') _oiLotVs(true);
  if (_oiChargeOn(SK)) _oiChargeLoad(SK);
  _oiWhWarn();
}

// PR-06 (impact map 4/10): a piece carries the goods of its lot. The driver
// sheet prints °C, reefer mode, goods and pallet type from the PIECE, so a
// piece form that starts empty can send a reefer load out with no temperature
// on paper. One read of the lot's source order (its «Order» link); a failure
// leaves the fields empty and says so on the form (SK.cargoFailed) — never a
// silent blank. Pre-filled only: the dispatcher may change any of them.
async function _oiLotCargo(SK) {
  const src = getLinkedId(SK.lot.fields['Order']);
  if (!src) { SK.cargoFailed = 'η παρτίδα δεν δείχνει σε παραγγελία'; return null; }
  try {
    const rec = await atGetOne(TABLES.ORDERS, src);
    const sf = (rec && rec.fields) || {}, out = {};
    // Absent = empty on the source (facade trap #2), not a failure.
    // 'Temp Per CMR' (owner 7/10): a lot whose temperature is «as on the CMR»
    // hands that on, not an empty number.
    for (const k of ['Goods', 'Temperature °C', 'Temp Per CMR', 'Refrigerator Mode', 'Pallet Type']) if (sf[k] != null && sf[k] !== '') out[k] = sf[k];
    return out;
  } catch (e) {
    SK.cargoFailed = OrdersStock._msg(e);
    return null;
  }
}

// OWNER-Q5 answered 4/10 (any location can be a warehouse) — CONTRACT
// addendum C. The location TYPE no longer decides; the picker searches every
// location (the form's shared location list — no second full read) and puts
// the KNOWN warehouses first: those typed «Partner Warehouse» and those that
// already are the warehouse of an open lot. Not a native select: LOCATIONS
// holds more than 500 rows.
// G-31 (impact map 4/10): the typed list (now used only to RANK, never to
// restrict) is read on first need — the «Παρτίδα» tick — and kept for ten
// minutes. A failure is not cached: the next need asks again. → { recs } or
// { recs: null, error }.
let _oiPwCache = null;
function _oiPartnerWarehouses() {
  if (_oiPwCache && Date.now() - _oiPwCache.at < 600000) return _oiPwCache.p;
  const p = atGetAll(TABLES.LOCATIONS, { filterByFormula: "{Type}='Partner Warehouse'", fields: ['Name'] })
    .then(recs => ({ recs }), e => { console.error('orders intl: warehouses', e); _oiPwCache = null; return { recs: null, error: e }; });
  _oiPwCache = { at: Date.now(), p };
  return p;
}

// The OPEN lots (Complete = 0), read on first need and kept two minutes —
// the PR-17 warning asks on every loading-stop / client change. A failure is
// not cached (the next need asks again) and shows no warning: the warning is
// a hint, the base still refuses a priced order drawn from nothing.
let _oiOpenLotsCache = null;
function _oiOpenLots() {
  if (_oiOpenLotsCache && Date.now() - _oiOpenLotsCache.at < 120000) return _oiOpenLotsCache.p;
  const p = OrdersStock.loadOpen().then(r => { if (!r.ok) _oiOpenLotsCache = null; return r; });
  _oiOpenLotsCache = { at: Date.now(), p };
  return p;
}
// PR-17 / G-15 (impact map 4/10): an ordinary import typed or scanned «from
// the warehouse» is a priced order — invoiced next to its lot, while the
// warehouse stock never sees its pallets. Non-blocking: a warehouse can also
// be an ordinary pickup. Only with the switch on (before go-live the ΑΠΟΘΕΜΑ
// it points to does not exist) and never on a piece form, which loads there
// by definition.
// Round 1 O6 (critic-5 S5-03): only when an OPEN lot of THIS client sits at
// that warehouse — the 20-word bar showed on every ordinary pickup at any
// warehouse. ≤ 12 words. No client chosen yet → nothing to compare, no bar.
async function _oiWhWarn() {
  const el = document.getElementById('oiWhWarn'), SK = INTL_ORDERS._stock;
  if (!el || !SK || SK.mode === 'pieceNew' || SK.mode === 'pieceEdit' || typeof OrdersStock === 'undefined' || !OrdersStock.on()) return;
  const loc = document.getElementById('lv_l_1')?.value || '';
  const cli = document.getElementById('lv_client')?.value || '';
  if (!loc || !cli) { el.style.display = 'none'; return; }
  const res = await _oiOpenLots();
  // The modal closed, or the stop / client changed, while the lots were on their way.
  if (!el.isConnected || (document.getElementById('lv_l_1')?.value || '') !== loc || (document.getElementById('lv_client')?.value || '') !== cli) return;
  const hit = !!(res.ok && res.lots.some(l => l.fields['Client Rec'] === cli && l.fields['Warehouse Rec'] === loc));
  el.textContent = hit ? 'Υπάρχει παρτίδα αυτού του πελάτη εδώ — κομμάτι; από το ΑΠΟΘΕΜΑ' : '';
  el.style.display = hit ? '' : 'none';
}

// OWNER-Q1 answered 4/10 (no VS on a lot) — impact map PR-09/G-23.
// A lot ends in a warehouse abroad; a VS leg would print «deliver to Veroia»
// on the partner sheet and create a national load for goods that never come
// to Greece. Hidden and unticked while «Παρτίδα» is ticked and on a lot edit;
// unticking the lot gives back what was there. Pieces keep VS (a real import
// via Veroia). The submit forces it false too (_vs in submitIntlOrder).
function _oiLotVs(lot) {
  const cb = document.getElementById('f_VeroiaSwitch'), lbl = document.getElementById('oiVsLbl');
  if (!cb || !lbl) return;
  if (lot) {
    if (cb._oiPrev === undefined) cb._oiPrev = cb.checked;
    cb.checked = false; lbl.style.display = 'none';
  } else {
    if (cb._oiPrev !== undefined) { cb.checked = cb._oiPrev; delete cb._oiPrev; }
    lbl.style.display = '';
  }
  // the per-point ticks go with the head (new form): no VS column on a lot
  document.getElementById('oi2')?.classList.toggle('novs', !!lot);
  _oiCols();
  _oiBalanceUpdate();
}

// G-14: the legs of an existing order (no_split counts a PARENT as well as a
// leg). → { ok, n } or { ok:false, error } — a failed read is said, never 0.
async function _oiLegsOf(recId) {
  if (!OrdersStock._rec(recId)) return { ok: false, error: 'μη έγκυρη παραγγελία' };
  try {
    const recs = await atGetAll(TABLES.ORDERS, { filterByFormula: `FIND("${recId}",ARRAYJOIN({Parent Order},","))>0` }, false);
    return { ok: true, n: recs.length };
  } catch (e) { return { ok: false, error: OrdersStock._msg(e) }; }
}

// Non-blocking (contract §5.4): a piece may be planned before the warehouse
// intake is marked, but the dispatcher is told.
function _oiPieceWarn() {
  const SK = INTL_ORDERS._stock, el = document.getElementById('oiPieceWarn');
  if (!el || !SK || !SK.lot) return;
  const g = SK.lot.fields || {};
  const recv = g['Received On'] ? toLocalDate(g['Received On']) : '';
  const ld = document.getElementById('dt_l_1')?.value || '';
  let msg = '';
  // Round 1 O7 (critic-1 C1-10): one sentence, one fact — «δεν παραλήφθηκε …
  // — παραλήφθηκε» read as a contradiction at 06:00. What it means: the
  // loading day is before the warehouse intake.
  const dm = ymd => ymd.slice(8, 10) + '/' + ymd.slice(5, 7);
  if (g['Intake Delivered'] !== true) msg = 'Η παρτίδα δεν έχει παραληφθεί ακόμη στην αποθήκη.';
  else if (recv && ld && ld < recv) msg = `Φόρτωση ${dm(ld)} πριν από την παραλαβή στην αποθήκη (${dm(recv)}) — έλεγξε την ημέρα.`;
  el.textContent = msg;
  el.style.display = msg ? '' : 'none';
}

// Ε2 (owner, locked 4/10) STAYS: the Φ1 screen offers locations ABROAD only.
// A piece out of a Greek warehouse is a NATIONAL move (Φ1 creates only
// international pieces) and a lot into Veroia hits RAMP (impact map C-19). A
// location without a country is left out too — it cannot be shown to be
// abroad. If the owner relaxes Ε2 later, it is the one `cc === 'GR'` test
// below. → { list:[{id,label,known}] } or { list:null, error }; per form.
async function _oiWarehousePool() {
  let recs;
  try { recs = await fhLocationRecords(); }
  catch (e) { console.error('orders intl: locations', e); return { list: null, error: e }; }
  const [typed, lots] = await Promise.all([_oiPartnerWarehouses(), _oiOpenLots()]);
  // Ranking only: a failed read leaves the list whole, just unranked.
  const known = new Set();
  (typed.recs || []).forEach(r => known.add(r.id));
  if (lots && lots.ok) lots.lots.forEach(l => { if (l.fields['Warehouse Rec']) known.add(l.fields['Warehouse Rec']); });
  const list = [];
  for (const r of recs || []) {
    const cc = typeof countryCode === 'function' ? countryCode(r.fields['Country']) : null;
    if (!cc || cc === 'GR') continue;
    list.push({ id: r.id, label: _fhLocationsMap[r.id] || [r.fields['Name'], r.fields['City'], cc].filter(Boolean).join(', '), known: known.has(r.id) });
  }
  list.sort((a, b) => (b.known - a.known) || a.label.localeCompare(b.label));
  return { list };
}
async function _oiLoadWarehouses(currentId) {
  const hid = document.getElementById('f_StockWh'), inp = document.getElementById('f_StockWhS');
  if (!hid || !inp) return;
  hid.dataset.loaded = '1';       // one read per form, however often it is ticked
  // An existing lot keeps its warehouse even when Φ1 would not offer it.
  if (currentId) { hid.value = currentId; inp.value = _fhLocationsMap[currentId] || 'τρέχουσα αποθήκη'; }
  const pool = INTL_ORDERS._whPool = await _oiWarehousePool();
  if (!hid.isConnected) return;   // the modal closed meanwhile
  const hint = document.getElementById('oiLotHint');
  if (hint && !pool.list) { hint.textContent = 'Η λίστα τοποθεσιών δεν φορτώθηκε — κλείσε και ξανάνοιξε τη φόρμα. Δεν σημαίνει ότι δεν υπάρχουν αποθήκες.'; hint.classList.add('bad'); }
  else if (hint && !pool.list.length) hint.textContent = 'Καμία τοποθεσία στο εξωτερικό.';
  if (document.activeElement === inp) _oiWhDrop(inp.value);
  _oiLotApply();
}
// The warehouse search: known warehouses first, then every other location
// abroad — same matching as the stop pickers (_fhNorm: Greek or Latin typing).
// ANY typing clears the chosen id (oninput above; review P3 4/10): only a pick
// (_oiWhPick) sets it, so a retyped, unpicked name is refused at the save
// («Διάλεξε την αποθήκη της παρτίδας») like a never-picked one — it never
// saves the OLD warehouse under a new name.
function _oiWhDrop(q) {
  const d = document.getElementById('f_StockWhD');
  if (!d) return;
  const pool = INTL_ORDERS._whPool;
  if (!pool || !pool.list) {
    d.style.display = 'block';
    d.innerHTML = `<div style="padding:10px 12px;font-size:12px;color:var(--text-dim)">${pool ? 'Η λίστα δεν φορτώθηκε' : 'Φόρτωση…'}</div>`;
    return;
  }
  const nq = _fhNorm(String(q || '').trim());
  const hits = (nq ? pool.list.filter(o => (o._n || (o._n = _fhNorm(o.label))).includes(nq)) : pool.list).slice(0, 25);
  d.style.display = 'block';
  // R2-3: no match is SAID — a drop that just vanished read as a dead field
  // (419 Greek and 90 country-less locations are not offered, Ε2).
  if (!hits.length) { d.innerHTML = '<div id="oiWhNone" style="padding:10px 12px;font-size:12px;color:var(--text-dim)">Καμία τοποθεσία εξωτερικού</div>'; return; }
  // S5-07: no «αποθήκη» pill on the known ones — since Q5 any location can be
  // the warehouse; the order (known first) is enough.
  d.innerHTML = hits.map(o => `<div class="linked-drop-item" data-id="${escapeHtml(o.id)}" onmousedown="_oiWhPick(this.dataset.id)">${escapeHtml(o.label)}</div>`).join('');
}
// R2-7: typing drops the chosen warehouse (only a pick sets it) — and on a new
// order the destination stop that was filled from it goes too, so the form
// never shows a stop pointing at a warehouse that is no longer chosen.
function _oiWhTyped(q) {
  const hid = document.getElementById('f_StockWh');
  const isNew = !(INTL_ORDERS._stock && INTL_ORDERS._stock.recId);
  if (isNew && hid && hid.value && document.getElementById('lv_u_1')?.value === hid.value) {
    _oiUnlockLink('u_1');
    fhPickLinked('u_1', '', '');
    _oiLockLink('u_1', 'Ο προορισμός της παρτίδας είναι η αποθήκη — αλλάζει από την επιλογή «Αποθήκη»');
  }
  if (hid) hid.value = '';
  _oiWhDrop(q);
}
function _oiWhPick(id) {
  const hid = document.getElementById('f_StockWh'), inp = document.getElementById('f_StockWhS'), d = document.getElementById('f_StockWhD');
  const o = INTL_ORDERS._whPool && INTL_ORDERS._whPool.list && INTL_ORDERS._whPool.list.find(x => x.id === id);
  if (!hid || !inp || !o) return;
  hid.value = o.id; inp.value = o.label;
  if (d) d.style.display = 'none';
  _oiLotApply();
}

function _oiLotToggle() {
  const on = !!document.getElementById('f_StockLot')?.checked;
  // R1: on an existing order the tick only shows the warehouse — VS, stops and
  // pallets stay exactly as they are.
  if (_oiMarkExisting(INTL_ORDERS._stock)) {
    const w = document.getElementById('oiLotBox'); if (w) w.style.display = on ? '' : 'none';
    return;
  }
  const wasLot = !!(INTL_ORDERS._stock && INTL_ORDERS._stock.wasLot);
  const wrap = document.getElementById('oiLotBox'); if (wrap) wrap.style.display = on || wasLot ? '' : 'none';
  const box = document.getElementById('oiLotWh'); if (box) box.style.display = on ? '' : 'none';
  const off = document.getElementById('oiLotOff');
  if (off) off.style.display = !on && wasLot ? '' : 'none';
  _oiLotVs(on);
  const sel = document.getElementById('f_StockWh');
  if (on && sel && !sel.dataset.loaded) _oiLoadWarehouses('');   // G-31: first tick reads the list
  if (on) _oiLotApply(); else _oiLotRelease();
}
// One destination = the warehouse (lot_multi_dest in the base); its pallets =
// everything loaded. Nothing is touched until a warehouse is chosen, so an
// accidental tick loses no stop.
function _oiLotApply() {
  if (!document.getElementById('f_StockLot')?.checked || _oiMarkExisting(INTL_ORDERS._stock)) return;   // R1
  const sel = document.getElementById('f_StockWh');
  const wh = sel ? sel.value : '';
  if (!wh) return;
  for (let i = 2; i <= 10; i++) document.getElementById('stoprow_u_' + i)?.remove();
  const add = document.getElementById('btn_addU'); if (add) add.style.display = 'none';
  _oiUnlockLink('u_1');
  fhPickLinked('u_1', wh, _fhLocationsMap[wh] || document.getElementById('f_StockWhS')?.value || '');
  _oiLockLink('u_1', 'Ο προορισμός της παρτίδας είναι η αποθήκη — αλλάζει από την επιλογή «Αποθήκη»');
  const pu = document.getElementById('pal_u_1'); if (pu) { pu.readOnly = true; pu.title = 'Όσες φορτώθηκαν'; pu.classList.add('oi-locked'); }
  _oiLotPallets();
  _oiBalanceUpdate();
}
function _oiLotRelease() {
  _oiUnlockLink('u_1');
  const add = document.getElementById('btn_addU'); if (add) add.style.display = '';
  const pu = document.getElementById('pal_u_1'); if (pu) { pu.readOnly = false; pu.title = ''; pu.classList.remove('oi-locked'); }
  _oiBalanceUpdate();
}
function _oiLotPallets() {
  if (!document.getElementById('f_StockLot')?.checked || !document.getElementById('f_StockWh')?.value || _oiMarkExisting(INTL_ORDERS._stock)) return;   // R1
  const pu = document.getElementById('pal_u_1'); if (!pu) return;
  const sum = Array.from({ length: 10 }, (_, i) => parseFloat(document.getElementById(`pal_l_${i + 1}`)?.value) || 0).reduce((a, b) => a + b, 0);
  pu.value = sum ? String(sum) : '';
}

// Second write of a lot (the STOCK LOTS row needs the saved order). On a
// refusal the order IS saved: red message, modal kept open, and the next
// «Αποθήκευση» retries only the mark (submitIntlOrder → _markPending).
async function _oiMarkLot(orderId, ctx) {
  const res = await OrdersStock.markLot(orderId);
  if (res.ok) {
    INTL_ORDERS._markPending = null; INTL_ORDERS._markPendingCtx = null;
    // R1: a Delivered order marked after the fact — the Ημερήσιο intake click
    // (which writes the warehouse pallet movement) already happened, so no
    // movement exists for this lot: said once, with what to type.
    if (ctx && ctx.palletNote) showErrorToast(ctx.palletNote, 'warn', 12000);
    return true;
  }
  INTL_ORDERS._markPending = orderId; INTL_ORDERS._markPendingCtx = ctx;
  const formOpen = !!document.getElementById('f_StockLot');
  // «Ξανά» re-sends ONLY the mark, never the form's edits: a refusal fixed in
  // the form (e.g. 0 pallets) needs the order saved again first — say how.
  // The DB's own reason is already on screen when res.shown (round-1 K3, D2):
  // this line says only what happened and what to do, not the reason twice.
  // No «(ο λόγος παραπάνω)»: the toasts stack upwards, so the reason sat BELOW.
  showErrorToast((ctx && ctx.markOnly ? 'ΔΕΝ έγινε παρτίδα — η παραγγελία δεν άλλαξε' : 'Η παραγγελία αποθηκεύτηκε, αλλά ΔΕΝ έγινε παρτίδα') + (res.shown ? '' : ': ' + res.error)
    + (formOpen ? ' — «Ξανά» ξαναστέλνει μόνο τη σήμανση· αν πρέπει να αλλάξεις κάτι στη φόρμα: Άκυρο → άνοιξε ξανά την παραγγελία.'
                : ' — άνοιξε την παραγγελία, τσέκαρε «Παρτίδα» και πάτησε Αποθήκευση.'), 'error', 12000);
  const b = document.getElementById('btnSubmit');
  if (b) { b.textContent = 'Ξανά: σήμανση παρτίδας'; b.disabled = false; }
  return false;
}

// New piece from a lot (Weekly «+ Κομμάτι από απόθεμα…», the shelf panel).
// lot = STOCK LOTS record; presets = {groupId?, truck?, trailer?, driver?,
// status?, loadingDate?, deliveryDate?, lockLoadingDate?, context?}. The
// payload is the normal form + OrdersStock.pieceFields — never a price.
async function openIntlPieceCreate(lot, presets) {
  if (!lot || !lot.id || !lot.fields || typeof OrdersStock === 'undefined') { toast('Η παρτίδα δεν βρέθηκε — ανανέωσε τη σελίδα', 'warn'); return; }
  return _openModal(null, {}, null, null, { lot, presets: presets || {} });
}

// ─── Submit ─────────────────────────────────────

// ═══════════════════════════════════════════════════════
// Veroia Switch → sync directly to NAT_LOADS (v2)
// Called after every ORDERS create/update
// VS ON  → create/update NAT_LOADS (Source Type='VS')
// VS OFF → delete NAT_LOADS (VS) + GL + CL + RAMP cascade
// ═══════════════════════════════════════════════════════

// Date helpers for VS date calculations
function _vsToLocalDate(raw) {
  if (!raw) return null;
  const d = new Date(raw);
  const y = d.getFullYear(), m = String(d.getMonth()+1).padStart(2,'0'), day = String(d.getDate()).padStart(2,'0');
  return `${y}-${m}-${day}`;
}

// Semaphore: prevent concurrent VS syncs on the same order
const _syncingOrders = new Set();

// ONE argument (WP-A, plan §3.4): the sync reads the order ITSELF. Every
// caller used to pass its own copy of the fields, and the Weekly International
// assignment asked for a list without the cross-dock — a NULL column is simply
// absent from a facade answer, so «empty cross-dock» and «not asked for» look
// the same and the national load was rewritten to the ±1 estimate on every
// truck change. With the read in here no caller can starve it again;
// tests/vs-sync-callers.test.js fails the build on a second argument.
// After day L (F5 Ε2): read what the base made of the order's VS side, and say it. Nothing is written here.
// {v5:true, text} is the stage the form shows; a VS without a bridge throws (✗). A non-VS (or Cancelled) order
// is not read: this runs on every international save and status change, an order without stops is not in the
// rec → id map, and a bridge the base failed to withdraw is the auditor's B-95, not a failed stage here.
async function _vsAfterCutover(orderId, vsOn) {
  if (!vsOn) return { v5: true, text: 'Όχι VS — χωρίς εθνικό σκέλος ✓' };
  const st = (await PlanConfig.vsState([orderId])).get(orderId);
  if (st === 'missing') throw new Error('VS chain: δεν δημιουργήθηκε εθνικό σκέλος (ημέρα κόμβου; ημέρα πριν από τη μετάβαση;) — έλεγξε την ημέρα Βέροιας');
  return { v5: true, text: `VS chain: η βάση έφτιαξε την εθνική πλευρά (${st.n_pieces} κομμάτια) ✓` };
}

async function _syncVeroiaSwitch(orderId) {
  if (_syncingOrders.has(orderId)) {
    if (typeof showErrorToast === 'function') showErrorToast('Sync already in progress for this order', 'warn');
    else console.warn('VS sync already in progress for', orderId);
    return;
  }
  _syncingOrders.add(orderId);

  // Track created records for rollback on failure
  const _createdIds = []; // { table, id }

  // Suppress undo tracking for internal cascade operations
  if (typeof _atSuppressUndo !== 'undefined') _atSuppressUndo = true;

  try {
  // The only read of the order (all fields). A failed read throws (atGetOne
  // toasts and logs it): the national load was not updated, and every caller
  // hears it — the form and the assignment in their catch, the «VS chain»
  // stage of syncOrderDownstream as a failed stage.
  const _orderRec = await atGetOne(TABLES.ORDERS, orderId);
  const fields = _orderRec && _orderRec.fields;
  if (!fields) throw new Error(`VS sync: order ${orderId} was read without fields — the national load was not updated`);
  const veroiaSwitch = fields[F.VEROIA_SWITCH];
  const direction    = fields['Direction'];
  const isIntl       = fields['Type'] === 'International';

  _tmsLog('_syncVeroiaSwitch called:', {orderId, veroiaSwitch, direction, isIntl});
  if (!isIntl) { _tmsLog('SKIP: not intl'); return; }

  // F5 Ε2 (plan 2026-10-28, Task F): from 074 the BASE keeps the VS national side — its bridge trigger makes
  // one shipment per national-side stop and withdraws it when VS goes off or the order is Cancelled (Q-5).
  // The old chain below (NATIONAL LOADS, legacy NATIONAL ORDERS, groupage) then neither writes, deletes nor
  // reads: a new NL is 422 plan:legacy_frozen, and deleting a historical one would erase history. fresh: a
  // 'before' read at 14:00 must not write an NL after 074 ran at 15:30. 'unknown' writes nothing and fails
  // the stage loudly — never the old chain on a guess (principle 1).
  const _pc = typeof PlanConfig !== 'undefined' ? await PlanConfig.load({ fresh: true }) : { state: 'unknown', err: null };
  if (_pc.state === 'unknown') {
    const e = new Error('Δεν διαβάστηκε αν έγινε η μετάβαση εθνικών (v5) — το εθνικό σκέλος ΔΕΝ συγχρονίστηκε· ξαναδοκίμασε την αποθήκευση');
    e.cause = _pc.err;
    throw e;
  }
  if (_pc.state === 'after') return await _vsAfterCutover(orderId, !!veroiaSwitch && fields['Status'] !== 'Cancelled');

  const _lid = v => (v && typeof v === 'object' && v.id) ? v.id : (typeof v === 'string' ? v : null);

  // ── Find existing NAT_LOADS for this ORDERS record (identified by Source Record) ──
  const existingNL = await atGetAll(TABLES.NAT_LOADS, {
    filterByFormula: `{Source Record}="${orderId}"`,
    fields: ['Name','Direction'],
  }, false);
  _tmsLog('existing VS NAT_LOADS:', existingNL.length);

  // ── Legacy NAT_ORDERS cleanup (v1.0 migration) — field may not exist, catch silently ──
  let legacyNO = [];
  try {
    legacyNO = await atGetAll(TABLES.NAT_ORDERS, {
      filterByFormula: `FIND("${orderId}",ARRAYJOIN({Linked Order},","))>0`,
      fields: ['Linked Order'],
    }, false);
  } catch(e) { _tmsLog('Legacy NAT_ORDERS lookup skipped (field not found):', e?.message||e); }

  // ══════════════════════════════════════════════
  // VS OFF → FULL CLEANUP
  // ══════════════════════════════════════════════
  if (!veroiaSwitch) {
    _tmsLog('VS OFF → cleanup');

    // 1. Delete NAT_LOADS linked to this order
    for (const nl of existingNL) {
      try { await atDelete(TABLES.NAT_LOADS, nl.id); }
      catch(e) { console.warn('NL VS delete:', e); }
    }

    // 2. Delete GL + NAT_ORDER + CL + NL created by _syncGrpFromIntl
    // _deleteGrpForIntl handles the full cascade correctly (finds NAT_ORDER via JS filter)
    try { await _deleteGrpForIntl(orderId); }
    catch(e) { console.warn('GRP cleanup on VS OFF:', e); showErrorToast('Οι γραμμές groupage δεν ελευθερώθηκαν — δεν σβήστηκε τίποτα. Έλεγξε το Weekly National.', 'warn', 9000); }

    // 3. Delete RAMP records linked to the INTL ORDER
    try {
      const intlRamps = await atGetAll(TABLES.RAMP, {
        filterByFormula: `FIND("${orderId}",ARRAYJOIN({Order},","))>0`,
        fields: ['Plan Date']
      }, false);
      for (const rp of intlRamps) await atDelete(TABLES.RAMP, rp.id);
    } catch(e) { console.warn('RAMP intl cleanup:', e); }

    // 4. Reset flag on parent order
    await atPatch(TABLES.ORDERS, orderId, {'National Order Created': false});
    invalidateCache(TABLES.NAT_ORDERS);
    invalidateCache(TABLES.GL_LINES);
    invalidateCache(TABLES.NAT_LOADS);
    return;
  }

  const ngroupage = !!fields['National Groupage'];

  // ══════════════════════════════════════════════
  // VS ON + GRP ON → GL lines only, no Direct NL
  // NAT_LOADS will be created by Pick Ups (Groupage type)
  // ══════════════════════════════════════════════
  if (ngroupage) {
    // If GRP was previously OFF, a Direct NL may exist — delete it
    for (const nl of existingNL) {
      try { await atDelete(TABLES.NAT_LOADS, nl.id); }
      catch(e) { console.warn('NL Direct cleanup (switched to GRP ON):', e); }
    }
    // Sync GL lines anchored to auto-created NAT_ORDER
    try {
      await _syncGrpFromIntl(orderId, fields);
      // Flag only set on SUCCESS: _syncGroupageLines now rethrows on failure
      // (it used to swallow, so this line ran even when GL sync had failed).
      await atPatch(TABLES.ORDERS, orderId, {'National Order Created': true});
    }
    catch(e) {
      // Surface to the user (was gated-log only, invisible in prod) and mark
      // the parent NOT created so the state is truthful and prompts a re-save.
      // Retry is safe: _syncGroupageLines adopts existing GLs by location
      // (existMap), so a partial create heals on the next save.
      if (typeof reportError === 'function') reportError('Ο συγχρονισμός groupage απέτυχε, αποθήκευσε ξανά την παραγγελία', e, 'warn');
      logError(e, 'intl GRP sync (VS+GRP)');
      try { await atPatch(TABLES.ORDERS, orderId, {'National Order Created': false}); }
      catch(e2) { logError(e2, 'intl GRP sync: reset National Order Created'); }
    }
    invalidateCache(TABLES.NAT_LOADS);
    return; // finally block still runs (_syncingOrders.delete)
  }

  // ══════════════════════════════════════════════
  // VS ON + GRP OFF → Create/Update Direct NAT_LOADS
  // ══════════════════════════════════════════════
  _tmsLog('VS ON → sync NAT_LOADS (Direct)');

  // Clean up legacy NAT_ORDERS if any exist (migration path)
  for (const no of legacyNO) {
    try {
      // Delete NL records linked to this NO
      const nlsNO = await atGetAll(TABLES.NAT_LOADS, {filterByFormula:`{Source Record}="${no.id}"`,fields:['Name']},false);
      for (const nl of nlsNO) await atDelete(TABLES.NAT_LOADS, nl.id);
      // Delete the NO itself
      await atDelete(TABLES.NAT_ORDERS, no.id);
      _tmsLog('Cleaned up legacy NO:', no.id);
    } catch(e) { console.warn('Legacy NO cleanup:', e); }
  }

  // Build location arrays from ORDER_STOPS (sole source of truth)
  const pickupLocs = [];
  const delivLocs  = [];

  const _vsStops = await stopsLoad(orderId, F.STOP_PARENT_ORDER);
  // C13 fix: guard against null/empty stops — VS sync would create NAT_LOADS
  // with empty location arrays, producing unusable records downstream.
  if (!Array.isArray(_vsStops) || _vsStops.length === 0) {
    if (typeof toast === 'function') toast('Ο συγχρονισμός VS παραλείφθηκε — δεν βρέθηκαν στάσεις για την παραγγελία', 'error');
    if (typeof logError === 'function') logError(new Error(`VS sync: no stops for order ${orderId}`), 'orders_intl._syncVSDirect');
    return;
  }
  // The international drops in ITS order (Stop Number) — the day check below
  // ("do the stops agree with the order?") reads the first of these.
  const _unlIntl = _vsStops.filter(s => s.fields[F.STOP_TYPE] === 'Unloading')
    .sort((a,b) => (a.fields[F.STOP_NUMBER]||0) - (b.fields[F.STOP_NUMBER]||0));
  // The national load's drops in the NATIONAL dispatcher's order, matched by
  // place (plan §2.4, VsDates.vsNatDropOrder). The sync used to rewrite them
  // by position in the international order, silently undoing every drag on
  // the Weekly National (_wnSaveSegOrder). Read only when it can matter: an
  // existing import load with two drops or more (one drop has one order; an
  // export's only drop is Veroia). A failed read THROWS — falling back to the
  // international order would undo the drag without a word (principle 1).
  let _unl = _unlIntl;
  if (direction !== 'Export' && existingNL.length && _unlIntl.length > 1) {
    const _natStops = await atGetAll(TABLES.ORDER_STOPS, {
      filterByFormula: `FIND("${existingNL[0].id}",ARRAYJOIN({${F.STOP_PARENT_NL}},","))>0`,
      fields: [F.STOP_TYPE, F.STOP_NUMBER, F.STOP_LOCATION],
    }, false);
    const _natLocs = _natStops.filter(s => s.fields[F.STOP_TYPE] === 'Unloading')
      .sort((a,b) => (a.fields[F.STOP_NUMBER]||0) - (b.fields[F.STOP_NUMBER]||0))
      .map(s => _lid((s.fields[F.STOP_LOCATION]||[])[0]));
    _unl = VsDates.vsNatDropOrder(_unlIntl.map(s => _lid((s.fields[F.STOP_LOCATION]||[])[0])), _natLocs)
      .map(i => _unlIntl[i]);
  }
  if (direction === 'Export') {
    // ΑΝΟΔΟΣ: supplier(s) → Veroia
    _vsStops.filter(s => s.fields[F.STOP_TYPE] === 'Loading')
      .sort((a,b) => (a.fields[F.STOP_NUMBER]||0) - (b.fields[F.STOP_NUMBER]||0))
      .forEach(s => { const loc = (s.fields[F.STOP_LOCATION]||[])[0]; if (loc) pickupLocs.push(loc); });
    delivLocs.push(F.VEROIA_LOC);
  } else {
    // ΚΑΘΟΔΟΣ: Veroia → client(s)
    pickupLocs.push(F.VEROIA_LOC);
    _unl.forEach(s => { const loc = (s.fields[F.STOP_LOCATION]||[])[0]; if (loc) delivLocs.push(loc); });
  }

  // National leg dates — ONE rule (core/vs-dates.js, owner 11/10 21:10: one
  // Veroia day per VS load, `cross_dock_date`, read with cdOf because the
  // Worker answers it only as «VS CD Date»). The cross-dock is taken as it is;
  // ±1 only when it is empty. Until WP-A a cross-dock on/after the delivery
  // (import) or on/before the loading (export) was silently replaced by the
  // estimate: the International board showed one Veroia day and the National
  // another, with no word (7 of 63 on 11/10). Such a day is now asked about
  // where it is set (vsHubBad), never rewritten here.
  const _nd = VsDates.vsNatDates(direction, fields['Loading DateTime'], fields['Delivery DateTime'], VsDates.cdOf(fields));
  const natLoadDt = _nd.natLoad, natDelDt = _nd.natDel;

  // Resolve client name for the Name field
  let clientName = '';
  try {
    const cArr = fields['Client'];
    const cId = Array.isArray(cArr) ? _lid(cArr[0]) : null;
    if (cId) clientName = _fhClientsMap[cId] || (await _resolveClientName(cId)) || '';
  } catch(e) { logError(e, 'orders_intl resolve client name for VS'); }

  // Build NAT_LOADS fields
  const nlDirection = direction === 'Export' ? F.CL_ANODOS : F.CL_KATHODOS;
  const nlFields = {
    'Name':              `${clientName || 'VS Order'} — ${natLoadDt || ''}`,
    'Direction':         nlDirection,
    'Source Type':       'Direct',
    'Source Record':     orderId,
    'Source Orders':     orderId,
    'Client':            clientName,
    'Goods':             fields['Goods'] || '',
    'Temperature C':     fields['Temperature °C'] ?? null,
    'Total Pallets':     _vsStops.filter(s => s.fields[F.STOP_TYPE] === 'Loading')
                           .reduce((sum, s) => sum + (s.fields[F.STOP_PALLETS] || 0), 0)
                           || fields['Total Pallets'] || 0,
    'Pallet Exchange':   !!fields['Pallet Exchange'],
    'Reference':         fields['Reference'] || '',
    'Loading DateTime':  natLoadDt ? natLoadDt + 'T12:00:00.000Z' : null,
    'Delivery DateTime': natDelDt ? natDelDt + 'T12:00:00.000Z' : null,
    'Status':            'Pending',
  };

  // Pickup locations 1-N
  pickupLocs.forEach((id, i) => {
    nlFields['Pickup Location '+(i+1)] = [id];
  });
  // Delivery locations 1-N
  delivLocs.forEach((id, i) => {
    nlFields['Delivery Location '+(i+1)] = [id];
  });

  // Duplicate prevention: update if exists, create if not.
  // A failed write of the national load THROWS (WP-A, independent review
  // 11/10). It used to be a toast only: the «VS chain» stage was reported
  // «ok» and the form then said «Το εθνικό φορτίο συγχρονίστηκε ✓» over a load
  // whose dates and Pallet Exchange did not move. atPatch/atCreate already
  // throw on a refused write; an answer that carries `.error` is the same.
  let nlId = null;
  if (existingNL.length > 0) {
    // Don't overwrite Status if it was changed by dispatcher
    delete nlFields['Status'];
    const upd = await atPatch(TABLES.NAT_LOADS, existingNL[0].id, nlFields);
    if (upd?.error) throw new Error('VS sync: the national load was not updated — ' + (upd.error.message || upd.error.type || JSON.stringify(upd.error)));
    nlId = existingNL[0].id;
    _tmsLog('NAT_LOADS updated:', nlId);
  } else {
    const cre = await atCreate(TABLES.NAT_LOADS, nlFields);
    if (cre?.error) throw new Error('VS sync: the national load was not created — ' + (cre.error.message || cre.error.type || JSON.stringify(cre.error)));
    nlId = cre.id;
    _createdIds.push({ table: TABLES.NAT_LOADS, id: cre.id });
    await atPatch(TABLES.ORDERS, orderId, {'National Order Created': true});
    _tmsLog('NAT_LOADS created:', nlId);
  }

  // Write ORDER_STOPS for the NAT_LOADS record (national leg stops)
  let _stopsErr = null;
  if (nlId) {
    const _nlStops = [];
    const _totalPal = _vsStops.filter(s => s.fields[F.STOP_TYPE] === 'Loading')
      .reduce((sum, s) => sum + (s.fields[F.STOP_PALLETS] || 0), 0);
    const _loadDtISO = natLoadDt ? natLoadDt + 'T12:00:00.000Z' : null;
    const _delDtISO  = natDelDt  ? natDelDt  + 'T12:00:00.000Z' : null;
    const _clientId = Array.isArray(fields['Client']) ? (_lid(fields['Client'][0])) : null;
    const _goods = fields['Goods'] || null;
    const _temp  = fields['Temperature °C'] ?? null;
    const _ref   = fields['Reference'] || null;

    pickupLocs.forEach((locId, i) => {
      // Distribute pallets from INTL stops if available, else equal split
      let pals = _totalPal;
      if (direction === 'Export' && _vsStops.length) {
        const loadStop = _vsStops.filter(s => s.fields[F.STOP_TYPE] === 'Loading')[i];
        if (loadStop) pals = loadStop.fields[F.STOP_PALLETS] || 0;
      }
      _nlStops.push({ stopNumber: i+1, stopType: 'Loading', locationId: locId,
        pallets: pals, dateTime: _loadDtISO, clientId: _clientId, goods: _goods, temp: _temp, ref: _ref });
    });
    // 9/9: a multi-drop import keeps each drop's own day on the national leg
    // (ΑΒ 14/9, Αντζουλάτος 15/9…) — but only while the stops agree with the
    // order (first drop = the order's delivery day). After a board/Daily Ops
    // date change the stops can lag the order (migration 028 makes them follow);
    // until then every drop takes the order's day rather than a stale one.
    // The check reads the INTERNATIONAL first drop; each national drop then
    // takes pallets and day from the international stop of the SAME place
    // (_unl is in the national order, plan §2.4).
    const _stopsAgree = direction === 'Import' && _unlIntl.length
      && _vsToLocalDate(_unlIntl[0].fields[F.STOP_DATETIME] || '') === natDelDt;
    delivLocs.forEach((locId, i) => {
      let pals = _totalPal, dt = _delDtISO;
      if (direction === 'Import' && _vsStops.length) {
        const unloadStop = _unl[i];
        if (unloadStop) pals = unloadStop.fields[F.STOP_PALLETS] || 0;
        if (_stopsAgree && unloadStop && unloadStop.fields[F.STOP_DATETIME])
          dt = _vsToLocalDate(unloadStop.fields[F.STOP_DATETIME]) + 'T12:00:00.000Z';
      }
      _nlStops.push({ stopNumber: i+1, stopType: 'Unloading', locationId: locId,
        pallets: pals, dateTime: dt, clientId: _clientId, goods: _goods, temp: _temp, ref: _ref });
    });
    if (_nlStops.length) {
      // Was console.warn only: the load's line moved while its Veroia stop —
      // what the Ramp reads — stayed on the old day, and nobody heard. Now
      // the sync FAILS (thrown after the cleanup below, so nothing else of
      // this run changes). The load itself IS written (dates, Pallet
      // Exchange): it is kept, never rolled back — a retry patches it and
      // rewrites the stops; deleting it would lose a correct load.
      try { await stopsSave(nlId, _nlStops, F.STOP_PARENT_NL); }
      catch(e) { _stopsErr = e; }
    }
  }

  // GRP OFF → delete any auto-created NAT_ORDER + its GL + CL + NL
  try { await _deleteGrpForIntl(orderId); }
  catch(e) { console.warn('GL cleanup (grp OFF):', e); showErrorToast('Οι γραμμές groupage δεν ελευθερώθηκαν — δεν σβήστηκε τίποτα. Έλεγξε το Weekly National.', 'warn', 9000); }

  invalidateCache(TABLES.NAT_LOADS);

  if (_stopsErr) {
    _createdIds.length = 0;   // the load stays (see above): nothing to roll back
    throw new Error('VS sync: the national load\'s stops were not written (its Veroia stop and the Ramp stay on the old day) — ' + ((_stopsErr && _stopsErr.message) || _stopsErr));
  }

  } catch (err) {
    // Rollback: delete all records created during this sync.
    // Track orphaned records so user is informed if cleanup partially fails.
    const rollbackFailed = [];
    // Nothing created = nothing rolled back (a failed PATCH of an existing
    // load, a failed stops write): the toast must not claim a rollback.
    const _rolled = _createdIds.length > 0;
    for (const item of _createdIds.reverse()) {
      try {
        await atDelete(item.table, item.id);
      } catch(e) {
        rollbackFailed.push({ table: item.table, id: item.id, err: e && e.message });
        console.error('[orders_intl] Rollback delete failed:', item.table, item.id, e && e.message);
      }
    }
    if (rollbackFailed.length && typeof logError === 'function') {
      logError(new Error(`VS rollback left ${rollbackFailed.length} orphan record(s): ${JSON.stringify(rollbackFailed)}`), 'vs_rollback_orphan');
    }
    const msg = rollbackFailed.length
      ? `VS sync failed; rollback left ${rollbackFailed.length} orphan(s) — check Error Log`
      : _rolled ? 'VS sync failed and was rolled back' : 'VS sync failed';
    if (typeof showErrorToast === 'function') showErrorToast(msg, 'error');
    else console.error(msg, err);
    throw err;
  } finally {
    _syncingOrders.delete(orderId);
    if (typeof _atSuppressUndo !== 'undefined') _atSuppressUndo = false;
  }
}

// ═══════════════════════════════════════════════════════════════
// _syncGrpFromIntl — sync GL lines for intl GRP orders
// Sets Linked International Order directly — no phantom NAT_ORDER
// ═══════════════════════════════════════════════════════════════
async function _syncGrpFromIntl(orderId, fields) {
  // noId=null signals intl side: GL lines get Linked International Order = [orderId]
  await _syncGroupageLines(orderId, null, fields, null);
  invalidateCache(TABLES.GL_LINES);
}

// ═══════════════════════════════════════════════════════════════
// _deleteGrpForIntl — cleanup when intl GRP is turned OFF
// Finds GL lines via Linked International Order (JS filter); unassigns them and
// deletes a CL + NL only when no other order's line is left on it
// ═══════════════════════════════════════════════════════════════
async function _deleteGrpForIntl(orderId) {
  // Fetch all GL lines — filter in JS by Linked International Order
  // (ARRAYJOIN on linked fields returns display names not IDs, so JS filter required)
  const allGLs = await atGetAll(TABLES.GL_LINES, {
    fields: ['Status', 'Linked International Order', 'Linked Consolidated Load']
  }, false);
  const gls = allGLs.filter(r => {
    const links = r.fields['Linked International Order'] || [];
    return links.some(l => (l?.id || l) === orderId);
  });
  // Assigned lines are left alone here (unchanged behaviour). An Unassigned
  // line still carries its old CL FK (nothing clears it), and that truck may
  // now carry other customers — so the truck goes only if it would be empty
  // (audit A4, 3/10; the one shared check lives in core/order-sync.js).
  const toRelease = gls.filter(gl => gl.fields.Status !== 'Assigned');
  try { await releaseGroupageTrucks(toRelease, '_deleteGrpForIntl ' + orderId); }
  catch(e) {
    logError(e, '_deleteGrpForIntl: release trucks — nothing deleted');
    if (typeof showErrorToast === 'function') showErrorToast('Το φορτηγό groupage δεν ελέγχθηκε — δεν σβήστηκε τίποτα. Έλεγξε το Weekly National.', 'warn', 9000);
  }
  for (const gl of toRelease) {
    // Business rule: GL records are NEVER deleted — set to Unassigned instead.
    try { await atPatch(TABLES.GL_LINES, gl.id, { Status: 'Unassigned' }); }
    catch(e) { if (typeof logError === 'function') logError(e, '_deleteGrpForIntl: GL→Unassigned'); }
  }
  invalidateCache(TABLES.GL_LINES);
  invalidateCache(TABLES.CONS_LOADS);  // C6: missing cache invalidation
  invalidateCache(TABLES.NAT_LOADS);   // C6: missing cache invalidation
  invalidateCache(TABLES.NAT_ORDERS);
}

// ═══════════════════════════════════════════════════════════════
// _syncGroupageLines — 1 GL record per loading stop
// ═══════════════════════════════════════════════════════════════
async function _syncGroupageLines(orderId, noId, orderFields, natFields) {
  try {
    const isGrp = !!orderFields['National Groupage'];
    const dir   = orderFields['Direction']||'';
    const ref   = orderFields['Reference']||'';
    const goods = orderFields['Goods']||'';
    const temp  = orderFields['Temperature °C']??null;
    const loadDt= (orderFields['Loading DateTime']||'').slice(0,10)||null;
    const delDt = (orderFields['Delivery DateTime']||'').slice(0,10)||null;
    const direction = dir==='Export'?F.DIR_SN:F.DIR_NS;
    const _lid = v => (v&&typeof v==='object'&&v.id)?v.id:(typeof v==='string'?v:null);

    // noId === null → called from intl order: GL lines get Linked International Order
    // noId === <NAT_ORDERS id> → called from natl side: GL lines get Linked National Order
    const isIntlSide = (noId === null);

    // Get existing GL lines
    let existing;
    if (isIntlSide) {
      // Fetch ALL intl-linked GL lines, then JS-filter for this orderId
      // Cannot use ARRAYJOIN filter (returns display names not IDs, not record IDs)
      // Must NOT filter by Reference — Reference can change on order edit → causes duplicates
      const allIntlGLs = await atGetAll(TABLES.GL_LINES, {
        filterByFormula: `COUNTA({Linked International Order})>0`,
        fields: ['Loading Location','Status','Pallets','Linked International Order'],
      }, false);
      existing = allIntlGLs.filter(r => {
        const links = r.fields['Linked International Order'] || [];
        return links.some(l => (l?.id || l) === orderId);
      });
    } else {
      existing = await atGetAll(TABLES.GL_LINES, {
        filterByFormula: `FIND("${noId}",ARRAYJOIN({Linked National Order},","))>0`,
        fields: ['Loading Location','Status','Pallets'],
      }, false);
    }

    // National Groupage OFF → mark unassigned GL lines as 'Unassigned' (NEVER delete).
    // Business rule: GL records are NEVER deleted — only Status flipped.
    // Previous code incorrectly deleted, losing historical pallet/temp data.
    if (!isGrp) {
      for (const r of existing) {
        if (r.fields.Status !== 'Assigned') {
          try { await atPatch(TABLES.GL_LINES, r.id, { Status: 'Unassigned' }); }
          catch(e) { if (typeof logError === 'function') logError(e, 'GL patch Unassigned'); }
        }
      }
      invalidateCache(TABLES.GL_LINES);
      return;
    }

    // Build target stops from ORDER_STOPS (sole source of truth)
    const nf = natFields || {};
    const targets = [];
    // Try NAT_ORDERS Pickup Locations first (natl side)
    for (let i=1; i<=10; i++) {
      const puArr = nf[`Pickup Location ${i}`];
      const pal   = nf[`Loading Pallets ${i}`] || nf['Pallets'];
      if (!puArr?.length) break;
      const locId = _lid(puArr[0]);
      if (locId) targets.push({locId, pal: parseInt(pal)||0});
    }
    // Fallback: read from ORDER_STOPS (INTL side — flat fields no longer written)
    let _glStops = null;
    if (!targets.length && isIntlSide) {
      try {
        _glStops = await stopsLoad(orderId, F.STOP_PARENT_ORDER);
        const loadStops = _glStops.filter(s => s.fields[F.STOP_TYPE] === 'Loading')
          .sort((a,b) => (a.fields[F.STOP_NUMBER]||0) - (b.fields[F.STOP_NUMBER]||0));
        loadStops.forEach(s => {
          const loc = (s.fields[F.STOP_LOCATION]||[])[0];
          if (loc) targets.push({locId: loc, pal: s.fields[F.STOP_PALLETS]||0});
        });
      } catch(e) { console.warn('GL sync: ORDER_STOPS load failed', e); }
    }
    if (!targets.length) return;

    // Delivery location from ORDER_STOPS (for Import) or Veroia (for Export)
    let delLoc = F.VEROIA_LOC; // default for Export
    if (dir === 'Import') {
      if (isIntlSide) {
        try {
          if (!_glStops) _glStops = await stopsLoad(orderId, F.STOP_PARENT_ORDER);
          const unloadStops = _glStops.filter(s => s.fields[F.STOP_TYPE] === 'Unloading')
            .sort((a,b) => (a.fields[F.STOP_NUMBER]||0) - (b.fields[F.STOP_NUMBER]||0));
          if (unloadStops.length) delLoc = (unloadStops[0].fields[F.STOP_LOCATION]||[])[0] || F.VEROIA_LOC;
        } catch(e) { /* keep default */ }
      } else {
        const delLocArr = nf['Delivery Location 1'];
        if (delLocArr?.length) delLoc = _lid(delLocArr[0]) || F.VEROIA_LOC;
      }
    }

    // locId → existing GL record id
    const existMap = {};
    existing.forEach(r => {
      const loc = (r.fields['Loading Location']||[])[0];
      if (loc) existMap[loc] = {id: r.id, status: r.fields.Status||'Unassigned'};
    });

    const keptIds = new Set();
    for (let i=0; i<targets.length; i++) {
      const {locId, pal} = targets[i];
      const glFields = {
        'Name':             `Stop ${i+1} (${ref||'—'})`,
        'Reference':        ref,
        'Pallets':          pal,
        'Direction':        direction,
        'Goods':            goods,
        'Loading Location': [locId],
      };
      // Set the appropriate link field based on order type
      if (isIntlSide) glFields['Linked International Order'] = [orderId];
      else glFields['Linked National Order'] = [noId];
      if (loadDt)    glFields['Loading Date']    = loadDt;
      if (delDt)     glFields['Delivery Date']   = delDt;
      if (temp!=null) glFields['Temperature C']  = temp;
      if (delLoc)    glFields['Delivery Location'] = [delLoc];

      if (existMap[locId]) {
        // Preserve Status if already Assigned
        if (existMap[locId].status !== 'Assigned') glFields['Status'] = 'Unassigned';
        await atPatch(TABLES.GL_LINES, existMap[locId].id, glFields);
        keptIds.add(existMap[locId].id);
      } else {
        glFields['Status'] = 'Unassigned';
        const res = await atCreate(TABLES.GL_LINES, glFields);
        if (res?.id) keptIds.add(res.id);
      }
    }

    // Removed stops (location no longer in order) → mark Unassigned (NEVER delete)
    for (const r of existing) {
      if (!keptIds.has(r.id) && r.fields.Status !== 'Assigned') {
        await atPatch(TABLES.GL_LINES, r.id, {Status:'Unassigned', Pallets:0});
      }
    }
  } catch(e) {
    // Rethrow so the caller can act on the failure. This catch used to swallow
    // (log + toast, no rethrow), which meant the GRP-ON path in _syncVeroiaSwitch
    // could not tell success from failure and set 'National Order Created': true
    // on the parent order even when GL sync had failed, planner then shows a
    // "synced" order with missing/partial GL lines. User messaging is now owned
    // by the caller (single live call site: _syncGrpFromIntl).
    // NOTE: deliberately NO delete-based rollback here. GL records are NEVER
    // deleted (see CLAUDE.md sync-chain rules), and a partial create is benign:
    // leftover GLs sit at Status='Unassigned' and the next save adopts them via
    // existMap (idempotent retry).
    console.error('_syncGroupageLines:', e);
    if (typeof logError === 'function') logError(e, '_syncGroupageLines');
    throw e;
  }
}


// G (optional, from the one form's shell, modules/orders_intl_group.js — owner 15/11):
//   dryRun    run every check of the save and stop before the first write (a groupage checks all its orders before
//             it writes any, so a refusal on order 3 cannot leave orders 1–2 saved and 3–5 missing)
//   dupAsked  the duplicate-reference questions were already answered in the dry run (asked once, not twice)
//   stopPos   (t, i) → { num, seq }: the point's number inside its order and, in a groupage, its place in the load
//             (113 «Load Seq»), both from the side panel's drag
//   gid       the Group ID every order of the groupage carries while it is written (the shell writes the full one,
//             with the order list the old Weekly reads, once all are saved)
//   inherit   the load's truck / partner / match for an order joining a load that already has one (owner 15/11, 5)
//   noFinish  the shell closes and repaints once, after the last order
// The outcome is left on INTL_ORDERS._lastSave ({ ok, id }) for the shell; a plain call works exactly as before.
// ── T208 (ValueDriven 30/11/2026): an edit sends only what changed, with `_expect` ──────────────────────────────
// The form used to send every field back, so a field another user changed while it was open (a price, a date, a
// stop's pallets) was silently put back to the old value, and two edits of one field were last-write-wins (owner's
// goal 1, WhatsApp 30/11/2026). Same rule as the entity forms (#350): compare with what the form SHOWED when it
// opened (INTL_ORDERS._loadedFields), send only the labels that differ, and `_expect` = what it showed for them, so
// the Worker answers 409 with nothing written when the row no longer holds it (worker/src/index.js «_expect», §g.2).
// Same comparator as the Worker (WI4.sameValue, shared vectors).
//   - 'Veroia Switch' always goes, checked: plan_bridge_on_order fires on an UPDATE that names veroia_switch (no
//     WHEN), so every save still re-runs the Veroia chain as before (CLAUDE.md, sync chain); a VS someone else
//     changed meanwhile is a 409, never put back.
//   - The stops are still written whole after this PATCH (stopsSave), so the order's header labels the stops feed
//     (the two dates, and the place and pallets of every stop row in use) are checked even when unchanged: a change
//     someone else made there meanwhile is a 409 here, before stopsSave could write the old stops back over it
//     (code review 30/11). Still last-write-wins: what lives on the stops alone, e.g. the day of a point that is not
//     the earliest, or the hours.
//   - 'Cross-dock Date' is read back as 'VS CD Date' (one column, two labels): compared and checked against that.
//   - At most 12 labels are checked (EXPECT_MAX_LABELS), in this order: the Veroia Switch, what changed, the stop
//     labels (the dates, then point by point, loading and delivery side by side); past 12 the rest are written
//     unchecked, and the stop labels cut are returned in `cut` so the caller logs them.
// Returns { send, expect, unchecked, cut }: `send` is what to PATCH, `expect` null when nothing is checked.
const OI_EXPECT_READ_LABEL = Object.freeze({ 'Cross-dock Date': 'VS CD Date' });
const OI_EXPECT_ANCHOR = 'Veroia Switch';
function oiStopGuardLabels(fields, seen) {
  const out = ['Loading DateTime', 'Delivery DateTime'];
  const used = (k) => { const a = fields[k], b = seen[k]; return (Array.isArray(a) ? a.length : a != null && a !== '') || (Array.isArray(b) ? b.length : b != null && b !== ''); };
  // point by point, both sides: a long loading side must not leave the delivery side unchecked at the cap
  for (let i = 1; i <= 10; i++) {
    for (const side of ['Loading', 'Unloading']) {
      if (!used(`${side} Location ${i}`) && !used(`${side} Pallets ${i}`)) continue;
      out.push(`${side} Pallets ${i}`, `${side} Location ${i}`);
    }
  }
  return out.filter((k) => Object.prototype.hasOwnProperty.call(fields, k) || Object.prototype.hasOwnProperty.call(seen, k));
}
function oiPatchPlan(fields, seen, sameValue) {
  if (!seen || typeof sameValue !== 'function') return { send: fields, expect: null, unchecked: !!seen, cut: [] };
  const readLabel = (k) => OI_EXPECT_READ_LABEL[k] || k;
  const before = (k) => { const v = seen[readLabel(k)]; return v === undefined ? null : v; };
  const send = {};
  const changed = [];
  for (const k of Object.keys(fields)) {
    if (sameValue(fields[k], before(k), readLabel(k))) continue;
    send[k] = fields[k];
    changed.push(k);
  }
  // the anchor first whether it changed or not: past the cap it would go out unchecked (code review round 2)
  const labels = changed.filter((k) => k !== OI_EXPECT_ANCHOR);
  if (Object.prototype.hasOwnProperty.call(fields, OI_EXPECT_ANCHOR)) {
    send[OI_EXPECT_ANCHOR] = fields[OI_EXPECT_ANCHOR];
    labels.unshift(OI_EXPECT_ANCHOR);
  }
  const guards = oiStopGuardLabels(fields, seen).filter((k) => !labels.includes(k));
  labels.push(...guards);
  const expect = {};
  for (const k of labels.slice(0, 12)) expect[k] = before(k);
  return { send, expect: labels.length ? expect : null, unchecked: false, cut: labels.slice(12) };
}
// The 409's fields in the form's words; a link answers with a record id, so it is named, never shown.
const OI_FIELD_GR = Object.freeze({
  Goods: 'Εμπόρευμα', Price: 'Τιμή', Reference: 'Reference', Notes: 'Σημειώσεις', Client: 'Πελάτης',
  Direction: 'Κατεύθυνση', 'Pallet Type': 'Τύπος παλέτας', 'Refrigerator Mode': 'Ψυγείο', 'Temperature °C': 'Θερμοκρασία',
  'Temp Per CMR': 'Κατά CMR', 'Gross Weight kg': 'Μικτό βάρος', 'Pallet Exchange': 'Αλλαγή παλετών',
  'High Risk Flag': 'Υψηλό ρίσκο', 'Veroia Switch': 'Veroia Switch', 'National Groupage': 'Εθνικό groupage',
  'Loading DateTime': 'Φόρτωση', 'Delivery DateTime': 'Εκφόρτωση', 'Cross-dock Date': 'Ημέρα Βέροιας', 'VS CD Date': 'Ημέρα Βέροιας',
  'Group ID': 'Groupage', Truck: 'Φορτηγό', Trailer: 'Ρυμούλκα', Driver: 'Οδηγός', Partner: 'Συνεργάτης',
});
function oiConflictText(res) {
  const name = (l) => {
    const m = /^(Loading|Unloading) (Location|Pallets) (\d+)$/.exec(l);
    if (m) return (m[1] === 'Loading' ? 'Φόρτωση ' : 'Εκφόρτωση ') + m[3] + (m[2] === 'Pallets' ? ' παλέτες' : '');
    return OI_FIELD_GR[l] || l;
  };
  return ((res && res.fields) || []).map((l) => {
    const v = ((res && res.current) || {})[l];
    if (Array.isArray(v) || /^rec[A-Za-z0-9]{6,}$/.test(String(v))) return name(l);
    if (typeof v === 'boolean') return `${name(l)}: ${v ? 'ναι' : 'όχι'}`;
    return `${name(l)}: ${v == null || v === '' ? 'κενό' : '«' + v + '»'}`;
  }).join(', ');
}

async function submitIntlOrder(recId, G) {
  G = G || null;
  INTL_ORDERS._lastSave = null;
  const btn = document.getElementById('btnSubmit');
  if (btn) { btn.textContent = 'Αποθήκευση…'; btn.disabled = true; }
  // 14/9: the ORDER row is written before its stops. When the stops failed, the
  // modal stayed open with recId=null and every retry created ANOTHER order
  // (335/336/337/338 in 3 minutes, dispatcher 14/9). The id of the order this
  // modal already created is remembered until the modal closes.
  if (!recId && INTL_ORDERS._createdId) recId = INTL_ORDERS._createdId;
  let _written = false;   // the ORDERS write itself went through (D2 context below)
  // The lot was unmarked (its own write, before the order save): a save that
  // fails after it must not read «δεν αποθηκεύτηκε τίποτα» — the lot is gone.
  let _unmarked = false;

  // Round 3 (critic-5 S5R3-01): the owner typed a «Χρέωση αποθήκης» and pressed
  // the ORDER's «Αποθήκευση» — the typed amount was dropped without a word when
  // the modal closed. It is saved first, with its own result line; if that
  // fails the order is NOT saved, so the line stays on screen to be read.
  // The re-read after a refusal repaints the field with the base's value, so
  // «still changed?» would read false — the save's own answer decides.
  if (!(G && G.dryRun) && _oiChargeChanged() && !(await _oiChargeSave())) {
    if (btn) { btn.textContent = 'Αποθήκευση'; btn.disabled = false; }
    // The reason is in the band at the top; Save is a sticky footer (review P3).
    document.getElementById('oiLotCharge')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    return;
  }

  try {
    // 057: the order was saved but its lot mark was refused — this press
    // retries ONLY the mark; saving the order again would re-run every cascade.
    // Unticked meanwhile → no mark: this press is an ordinary save again.
    if (INTL_ORDERS._markPending && !document.getElementById('f_StockLot')?.checked) INTL_ORDERS._markPending = null;
    if (recId && INTL_ORDERS._markPending === recId && !(G && G.dryRun)) {
      const _ctx = INTL_ORDERS._markPendingCtx || { recId, savedOrderId: recId, fields: {}, wasPre: false };
      if (!(await _oiMarkLot(recId, _ctx))) return;
      await _oiFinishSave(_ctx);
      return;
    }

    // Οι στάσεις δεν φορτώθηκαν: αποθήκευση θα έγραφε κενά τα «Loading/Delivery
    // Location N» και θα έσβηνε τις υπαρκτές στάσεις. Σταματάμε ΠΡΙΝ το write.
    if (recId && INTL_ORDERS._stopsFail === recId) {
      toast('Οι στάσεις δεν φορτώθηκαν — η αποθήκευση θα τις έσβηνε. Κάνε Ανανέωση και ξαναδοκίμασε.', 'warn');
      const _b = document.getElementById('btnSubmit');
      if (_b) { _b.textContent = 'Αποθήκευση'; _b.disabled = false; }
      return;
    }

    let fields = {};
    const _SK = INTL_ORDERS._stock || { mode: 'none' };
    // Kept on the form's stock state, not only here: a second Save after a
    // refused one no longer unmarks (wasLot=false), yet the lot is still gone.
    if (_SK.unmarked) _unmarked = true;
    const _lotBox = document.getElementById('f_StockLot');
    const _lotWanted = !!(_lotBox && _lotBox.checked);

    // R1 (round 2 fixes, P1 Σ2-01): an EXISTING order becomes a lot by ONE
    // write, the STOCK LOTS mark — no ORDERS PATCH, no stop save, no VS sync.
    // Those cascades re-run on every order save; with the tick they used to
    // untick VS (deleting the executed Veroia leg) and rewrite the stops. Other
    // edits of the form are saved first, by an ordinary save without the tick.
    // Inside a groupage a lot is refused by the base today (057 lot_grouped); the owner said yes to it (15/11, 2), which
    // needs a base change first. Said before anything is written, never a half-saved groupage.
    if (G && G.gid != null && _lotWanted) {
      showErrorToast('«Σε απόθεμα» μέσα σε groupage δεν γίνεται ακόμη (θέλει αλλαγή στη βάση) — δεν αποθηκεύτηκε τίποτα', 'warn', 10000);
      if (btn) { btn.textContent = 'Αποθήκευση'; btn.disabled = false; }
      return;
    }
    if (recId && _lotWanted && _oiMarkExisting(_SK) && !(G && G.dryRun)) {
      const _stop = msg => { showErrorToast(msg, 'warn', 10000); if (btn) { btn.textContent = 'Αποθήκευση'; btn.disabled = false; } };
      if (_SK.markWhy) return _stop('Δεν γίνεται παρτίδα: ' + _SK.markWhy + ' — δεν αποθηκεύτηκε τίποτα');
      if (_oiFormSnap() !== INTL_ORDERS._formSnap) return _stop('Πρώτα αποθήκευσε τις άλλες αλλαγές χωρίς «Παρτίδα», μετά τσέκαρε «Παρτίδα» — δεν αποθηκεύτηκε τίποτα');
      const _legs = await _oiLegsOf(recId);   // no_split also refuses the PARENT of legs
      if (!_legs.ok) return _stop('Ο έλεγχος σκελών δεν έγινε (' + _legs.error + ') — δεν αποθηκεύτηκε τίποτα· ξαναδοκίμασε');
      if (_legs.n) return _stop('Παραγγελία με σκέλη δεν γίνεται παρτίδα — δεν αποθηκεύτηκε τίποτα');
      const _ctx = { recId, savedOrderId: recId, fields: {}, wasPre: false, madeLot: true, markOnly: true, done: 'Η παραγγελία έγινε παρτίδα ✓',
        palletNote: _SK.markDelivered ? `Παλέτες αποθήκης: καταχώρησε χειροκίνητα στο Ισοζύγιο (#${_SK.markN || '—'}, ${_SK.markPal}p)` : '' };
      if (!(await _oiMarkLot(recId, _ctx))) return;
      await _oiFinishSave(_ctx);
      return;
    }

    // Validate: no unmatched location text (text input filled but hidden recId
    // empty) — marked inside the form, never in a dialog over it (see helper).
    // Not «nothing was saved»: this same press may already have saved the
    // owner's «Χρέωση αποθήκης» (_oiChargeSave above), or an earlier press
    // unmarked the lot — only the ORDER is not saved here.
    const unmatchedLocs = _oiMarkUnmatchedLocs();
    if (unmatchedLocs.length) {
      showErrorToast('Τοποθεσία που δεν επιλέχθηκε από τη λίστα: ' + unmatchedLocs.join(', ') + ' — διάλεξε από τη λίστα. '
        + (_unmarked ? _OI_UNMARKED_NOT_SAVED : 'Η παραγγελία δεν αποθηκεύτηκε.'), 'warn', 9000);
      if (btn) { btn.textContent = 'Αποθήκευση'; btn.disabled = false; }
      throw new Error('validation');
    }

    // Strings
    const sv = id => document.getElementById(id)?.value?.trim()||'';
    // Brand/Type σταθερά (owner 11/8) — μόνο σε δημιουργία, τα edit δεν πειράζονται
    if (!recId) { fields['Brand'] = 'Petras Group'; fields['Type'] = 'International'; }
    if (sv('f_Direction')) fields['Direction']         = sv('f_Direction');
    if (sv('f_Goods'))     fields['Goods']             = sv('f_Goods');
    if (sv('f_Notes'))     fields['Notes']             = sv('f_Notes');
    if (sv('f_PalletType'))fields['Pallet Type']       = sv('f_PalletType');
    if (sv('f_ReeferMode'))fields['Refrigerator Mode'] = sv('f_ReeferMode');
    if (sv('f_Reference')) fields['Reference']         = sv('f_Reference');

    // Numbers
    const nv = id => { const v=document.getElementById(id)?.value; return v!==''&&v!=null?parseFloat(v):null; };
    const price = nv('f_Price');     if (price!=null)  fields['Price']          = price;
    // «Κατά CMR» (owner 7/10): sent on every save, true or false, and read
    // back after the write (below). Ticked = no number: the field is empty on
    // screen, so the base holds none either — a stale figure would otherwise
    // keep travelling to the national leg and the stops.
    const _tempCmr = !!document.getElementById('f_TempCmr')?.checked;
    fields['Temp Per CMR'] = _tempCmr;
    const temp  = _tempCmr ? null : nv('f_Temp');
    if (_tempCmr) fields['Temperature °C'] = null; else if (temp!=null) fields['Temperature °C'] = temp;
    const gw    = nv('f_GrossWeight');if (gw!=null)    fields['Gross Weight kg']= gw;

    // Checkboxes
    const ck = id => !!document.getElementById(id)?.checked;
    // PE is ΝΑΙ/ΟΧΙ, not a checkbox (owner 27/9, see core/form-helpers.js):
    // null = unanswered → blocks a new order below; on an edit it is left out
    // of the PATCH so a legacy NULL is not turned into a «No» nobody chose.
    const _pe = peRead('f');
    if (_pe !== null) fields['Pallet Exchange'] = _pe;
    fields['High Risk Flag']  = ck('f_HighRisk');
    // OWNER-Q1 answered 4/10 (no VS on a lot): never a VS leg on a lot (see _oiLotVs) — forced
    // here too, so a stale checkbox cannot add the cross-dock stop below.
    const _vs = ck('f_VeroiaSwitch') && !_lotWanted;
    fields['Veroia Switch']  = _vs;
    fields['National Groupage'] = ck('f_Groupage');

    // Client
    const clientId = document.getElementById('lv_client')?.value;
    if (clientId) fields['Client'] = [clientId];

    // ── Collect stops from form (ORDER_STOPS is the sole write target) ──
    // Order-level fields inherited by every stop
    const _stopRef   = sv('f_Reference');
    const _stopGoods = sv('f_Goods');
    const _stopTemp  = sv('f_Temp');

    // Όλα τα 1..10 ελέγχονται και επαναριθμούνται (owner 12/8): η αφαίρεση
    // ενδιάμεσης γραμμής (✕) αφήνει κενό δείκτη — ένα break εδώ θα ΕΧΑΝΕ
    // σιωπηλά όλα τα σημεία μετά το κενό.
    // The new form's per-point values (111, owner 8/11). Each is sent only when it differs from what the stop held
    // when the form opened (data-o / data-oex / data-ovh), and a NEW stop sends only a value it has (never a null):
    // an order whose points did not change never names a column that a Worker or a base without 111 lacks.
    //   hours        'HH:MM' or null (all day) — never required;
    //   exchange     null = every pallet (ticked, or a one-to-one order), 0 = none (unticked), n = the correction
    //                number of a loading point (Φ4 β); an order without exchange holds nothing per point (null);
    //   «μέσω Βέροιας»  on the national side of a VS order: false = direct (unticked), null = follows the VS
    //                (ticked: 111's NULL already means «through Veroia», so true is never needed); anywhere else null.
    const _nat = _oiNatSide();
    const _oiForm = document.getElementById('oi2');
    const _exCol = !!_oiForm?.classList.contains('ex-col'), _exFix = !!_oiForm?.classList.contains('ex-fix');
    const _exBad = [];
    const _stopExtras = (t, i, sid, pallets) => {
      const row = document.getElementById(`stoprow_${t}_${i}`), out = {};
      if (!row) return out;
      const put = (k, v, o) => { if (sid ? v !== o : v != null) out[k] = v; };
      const hm = id => {
        const v = _oiHm(document.getElementById(id)?.value || '');
        if (v && !_OI_HM_RE.test(v)) _exBad.push(`Ώρα «${v}» στη ${t === 'l' ? 'φόρτωση' : 'παράδοση'} ${i}: σε μορφή ΩΩ:ΛΛ (π.χ. 07:00)`);
        return v || null;
      };
      const oh = id => document.getElementById(id)?.dataset.o || null;
      put('timeFrom', hm(`tf_${t}_${i}`), oh(`tf_${t}_${i}`));
      put('timeTo', hm(`tt_${t}_${i}`), oh(`tt_${t}_${i}`));
      let ex = null;
      if (_pe === true) {
        const n = t === 'l' && _exFix ? (document.getElementById(`exn_${t}_${i}`)?.value || '') : '';
        if (n !== '') {
          ex = Number(n);
          // Φ4 β: «Έως 30, όσες της στάσης» — a whole number 0..pallets, else the base would count every pallet
          if (!Number.isInteger(ex) || ex < 0 || ex > pallets) _exBad.push(`Με ανταλλαγή στη φόρτωση ${i}: έως ${pallets}, όσες της στάσης`);
        } else if (_exCol && !document.getElementById(`ex_${t}_${i}`)?.checked) ex = 0;
      }
      put('palletsExchanged', ex, row.dataset.oex === '' ? null : Number(row.dataset.oex));
      const vsPoint = _vs && t === _nat;
      const ticked = vsPoint && !!document.getElementById(`vh_${t}_${i}`)?.checked;
      put('viaHub', vsPoint && !ticked ? false : null, row.dataset.ovh === 'false' ? false : row.dataset.ovh === 'true' ? true : null);
      // the Cross-dock stop below counts the ticked points; not a stop field (_stopObjToFields never copies it)
      out._vsPoint = ticked;
      return out;
    };
    const _formStops = [];
    let _seqL = 0;
    for (let i = 1; i <= 10; i++) {
      const locId = document.getElementById('lv_l_'+i)?.value;
      const pal   = document.getElementById('pal_l_'+i)?.value;
      const dt    = document.getElementById('dt_l_'+i)?.value;
      const sid   = document.getElementById('sid_l_'+i)?.value || null;
      const ownRef = (document.getElementById('ref_l_'+i)?.value || '').trim();
      // a stored point left with no REF at all (its own erased, the order has none) is cleared, never left holding
      // the old one: _stopObjToFields drops an empty ref, so it is named through refClear (the base gets null)
      const lRef = ownRef || _stopRef || null;
      if (locId) _formStops.push({ _row: i, recordId: sid, stopNumber: ++_seqL, stopType: 'Loading', locationId: locId, pallets: parseFloat(pal) || 0, dateTime: dt || null, clientId: clientId || null, ref: lRef, ...(sid && !lRef ? { refClear: null } : {}), goods: _stopGoods || null, temp: _stopTemp ? parseFloat(_stopTemp) : null, ..._stopExtras('l', i, sid, parseFloat(pal) || 0) });
    }
    let _seqU = 0;
    for (let i = 1; i <= 10; i++) {
      const locId = document.getElementById('lv_u_'+i)?.value;
      const pal   = document.getElementById('pal_u_'+i)?.value;
      const dt    = document.getElementById('dt_u_'+i)?.value;
      const sid   = document.getElementById('sid_u_'+i)?.value || null;
      if (locId) _formStops.push({ _row: i, recordId: sid, stopNumber: ++_seqU, stopType: 'Unloading', locationId: locId, pallets: parseFloat(pal) || 0, dateTime: dt || null, clientId: clientId || null, ref: _stopRef || null, goods: _stopGoods || null, temp: _stopTemp ? parseFloat(_stopTemp) : null, ..._stopExtras('u', i, sid, parseFloat(pal) || 0) });
    }

    // The side panel's order (owner 15/11): the point's number inside its order follows the drag, and in a groupage
    // its place in the whole load goes to «Load Seq» (113). The stop keeps its record (stopsSave matches by id), so a
    // reorder only renumbers — pallet movements and the national shipment stay tied to the same stop.
    if (G && typeof G.stopPos === 'function') {
      for (const s of _formStops) {
        const p = G.stopPos(s.stopType === 'Loading' ? 'l' : 'u', s._row);
        if (!p) continue;
        if (p.num) s.stopNumber = p.num;
        if (p.seq !== undefined) s.loadSeq = p.seq;   // a number in a groupage; null clears a place left from one
      }
      const _tk = s => (s.stopType === 'Loading' ? 0 : 1);
      _formStops.sort((a, b) => _tk(a) - _tk(b) || a.stopNumber - b.stopNumber);
    }

    // Auto-create Cross-dock stop for Veroia Switch orders
    if (_vs) {
      // its pallets = the points that go through Veroia (owner 8/11: VS per point; before 111 every loading point)
      const _cdPal = _formStops.filter(s => s._vsPoint).reduce((sum, s) => sum + (s.pallets || 0), 0);
      // The Veroia day (WP-A, VsDates.vsCdOnSave): the estimate (Export =
      // Loading +1, Import = Delivery −1) only on a new order, VS just on, an
      // empty cross-dock or a direction change. An existing VS order with a
      // cross-dock does NOT send it: the form used to send the estimate on
      // EVERY save, erasing a day set on the boards, and in the same write
      // trigger 028 moved it a second time (the 7 «double moved» cross-docks,
      // plan §3.2). If the delivery/loading moved, the base moves the
      // cross-dock by the same Δ, once (069_hub_day_once). The Cross-dock stop
      // then goes without DateTime (_stopObjToFields leaves an empty one out),
      // so stopsSave keeps the day the base gave it.
      // A groupage member (G.gid) reads the earliest point, the day its own «Loading/Delivery DateTime» get below, so
      // «export = loading + 1» holds between the two fields after a drag (16/11). A single load reads its first point,
      // as before the side panel.
      const _gEarly = t => { const d = G && G.gid != null ? LoadGroup.earliest(_formStops.filter(s => s.stopType === t).map(s => s.dateTime)) : null; return d ? { dateTime: d } : null; };
      const _ld = _gEarly('Loading') || _formStops.find(s => s.stopType === 'Loading' && s.dateTime);
      const _ud = _gEarly('Unloading') || _formStops.find(s => s.stopType === 'Unloading' && s.dateTime);
      const _cdRule = VsDates.vsCdOnSave(recId ? INTL_ORDERS._loadedFields : null,
        { vs: true, dir: fields['Direction'], loading: _ld && _ld.dateTime, delivery: _ud && _ud.dateTime });
      const _cdDt = _cdRule.send && _cdRule.cd ? _cdRule.cd + 'T12:00:00.000Z' : null;
      // The order's column is a date: the plain day, so a second press after this form's own write compares equal
      // with what the row now holds (the noon value read as another day by the `_expect` check, code review 30/11).
      // The stop keeps its noon datetime.
      if (_cdRule.send) fields['Cross-dock Date'] = _cdRule.cd || null;
      _formStops.push({ stopNumber: 1, stopType: 'Cross-dock', locationId: F.VEROIA_LOC, pallets: _cdPal, dateTime: _cdDt, clientId: clientId || null, ref: _stopRef || null, goods: _stopGoods || null, temp: _stopTemp ? parseFloat(_stopTemp) : null });
    } else {
      fields['Cross-dock Date'] = null;
    }

    // Derive order-level summary fields from stops (needed for filters, sorting, weekly views)
    const _firstLoad = _formStops.find(s => s.stopType === 'Loading');
    const _firstUnload = _formStops.find(s => s.stopType === 'Unloading');
    // The order's day = the EARLIEST day of its points (16/11): after a drag in the side panel point #1 can be a later
    // day, and the week board, the lists and the «delivery before loading» check below read these two fields.
    // The Veroia day above reads the same in a groupage; a single load keeps its first point (_ld/_ud).
    const _earliestDt = t => LoadGroup.earliest(_formStops.filter(s => s.stopType === t).map(s => s.dateTime));
    const _ldEarly = _earliestDt('Loading'), _udEarly = _earliestDt('Unloading');
    if (_ldEarly) fields['Loading DateTime'] = _ldEarly;
    if (_udEarly) fields['Delivery DateTime'] = _udEarly;
    // Total Pallets is a computed field in Airtable — do not write to it

    // Write flat Location fields so Airtable formulas (Loading Summary, Order Number) work
    const _loadStops = _formStops.filter(s => s.stopType === 'Loading').sort((a,b) => a.stopNumber - b.stopNumber);
    const _unloadStops = _formStops.filter(s => s.stopType === 'Unloading').sort((a,b) => a.stopNumber - b.stopNumber);
    for (let i = 0; i < 10; i++) {
      const ls = _loadStops[i];
      // Άδειασμα linked θέσης = ΚΕΝΟΣ ΠΙΝΑΚΑΣ, όχι null — ο Worker μεταφράζει
      // το [] σε NULL (ίδιο pattern με natl). Με null το PATCH έσκαγε 422 όταν
      // αφαιρούνταν stop από υπάρχουσα παραγγελία (owner 12/8, «εμφανίστηκε error»).
      fields[`Loading Location ${i+1}`]   = ls?.locationId ? [ls.locationId] : [];
      fields[`Loading Pallets ${i+1}`]    = ls?.pallets || null;
      const us = _unloadStops[i];
      fields[`Unloading Location ${i+1}`] = us?.locationId ? [us.locationId] : [];
      fields[`Unloading Pallets ${i+1}`]  = us?.pallets || null;
    }

    if (G && G.gid != null) fields['Group ID'] = G.gid;
    if (G && G.inherit) Object.assign(fields, G.inherit);

    // Validate required fields
    const _vErrors = [];
    if (!fields['Direction'])            _vErrors.push('Λείπει η κατεύθυνση (εξαγωγή ή εισαγωγή)');
    if (!clientId)                       _vErrors.push('Λείπει ο πελάτης');
    if (!_firstLoad?.locationId)         _vErrors.push('Λείπει ο τόπος φόρτωσης');
    if (!_firstUnload?.locationId)       _vErrors.push('Λείπει ο τόπος παράδοσης');
    if (!fields['Loading DateTime'])     _vErrors.push('Λείπει η ημέρα φόρτωσης');
    if (!fields['Delivery DateTime'])    _vErrors.push('Λείπει η ημέρα παράδοσης');
    // A piece never asks PE (Ε5: counted once, at the lot's loading) — pieceFields sends false.
    if (_pe === null && !recId && _SK.mode !== 'pieceNew') _vErrors.push(peMarkMissing('f'));
    if (_lotWanted) {
      const _wh = document.getElementById('f_StockWh')?.value || '';
      if (!_wh) _vErrors.push('Διάλεξε την αποθήκη της παρτίδας');
      else if (_unloadStops.length !== 1 || _unloadStops[0].locationId !== _wh) _vErrors.push('Η παρτίδα έχει έναν προορισμό: την αποθήκη');
      // G-14 (impact map 4/10): the mark is the SECOND write — a refusal there
      // leaves an ordinary order to the warehouse, invoiced at full price on
      // intake with no stock behind it. So the base's mark refusals are
      // mirrored here, before anything is saved (057 stock_guard_lots:
      // lot_empty, no_split; the base still decides — 071a lifted lot_invoiced).
      if (!_SK.wasLot) {
        const _lotPals = _loadStops.reduce((a, st) => a + (st.pallets || 0), 0);
        if (_lotPals <= 0) _vErrors.push('Παρτίδα χωρίς παλέτες — συμπλήρωσε τις παλέτες φόρτωσης');
        if (_SK.srcLeg) _vErrors.push('Σκέλος παραγγελίας δεν γίνεται παρτίδα');
      }
    }
    // (no_split for the PARENT of legs: an existing order is marked only by
    // the R1 path above, which reads its legs first.)

    // Date cross-validation
    if (fields['Loading DateTime'] && fields['Delivery DateTime']) {
      if (new Date(fields['Delivery DateTime']) < new Date(fields['Loading DateTime'])) {
        _vErrors.push('Η ημέρα παράδοσης είναι πριν από την ημέρα φόρτωσης');
      }
    }
    // Crash-test fix: reject negative pallet counts on any stop
    for (let i = 1; i <= 10; i++) {
      const lPal = parseFloat(document.getElementById('pal_l_'+i)?.value);
      const uPal = parseFloat(document.getElementById('pal_u_'+i)?.value);
      if (Number.isFinite(lPal) && lPal < 0) { _vErrors.push(`Φόρτωση ${i}: οι παλέτες δεν μπορεί να είναι αρνητικές`); break; }
      if (Number.isFinite(uPal) && uPal < 0) { _vErrors.push(`Παράδοση ${i}: οι παλέτες δεν μπορεί να είναι αρνητικές`); break; }
    }

    _vErrors.push(..._exBad);
    if (_vErrors.length) {
      // In a groupage the order that stops the save is named first (owner 15/11: «δεν αποθηκεύτηκε» with no word of which
      // order — a stock piece opened with its delivery still empty). The words are the dispatcher's, never a code.
      const _who = G && G.label ? G.label + ': ' : '';
      showErrorToast(_who + _vErrors.join(' · ') + (_who ? ' — δεν αποθηκεύτηκε τίποτα' : ''), 'warn', 10000);
      throw new Error('validation');
    }

    // Δ6: the starred-but-unenforced fields. Warns once, in place; a second
    // press of the same button saves. Nothing here touches `fields`.
    const _softMissing = _oiCheckSoftRequired();
    if (_softMissing) {
      showErrorToast(
        `Λείπουν υποχρεωτικά: ${_softMissing.join(', ')}. Πάτησε ξανά «Αποθήκευση» για να καταχωρηθεί χωρίς αυτά.`,
        'warn', 9000);
      throw new Error('validation');
    }

    // ── Pallets mismatch warning (non-blocking) ──
    const _loadPals = Array.from({length:10}, (_,i)=>parseFloat(document.getElementById('pal_l_'+(i+1))?.value)||0).reduce((a,b)=>a+b,0);
    const _unloadPals = Array.from({length:10}, (_,i)=>parseFloat(document.getElementById('pal_u_'+(i+1))?.value)||0).reduce((a,b)=>a+b,0);
    if (_loadPals > 0 && _unloadPals > 0 && _loadPals !== _unloadPals) {
      toast(`⚠️ Loading pallets (${_loadPals}) ≠ Unloading pallets (${_unloadPals})`, 'warn', 5000);
    }

    // ── Pre-save check: auto-restore CL if GL lines are Assigned ───
    // Not after day L (F5): the GL/CL/NL are history then, and releasing a truck would delete a historical CL
    // and NL; the VS side of the order is the base's bridge (_syncVeroiaSwitch → _vsAfterCutover).
    if (!(G && G.dryRun) && recId && fields['National Groupage'] && fields['Veroia Switch']
        && !(typeof PlanConfig !== 'undefined' && (await PlanConfig.load({ fresh: true })).state === 'after')) {
      try {
        // Find GL lines linked to this intl order via Linked International Order (JS filter)
        const allGLs = await atGetAll(TABLES.GL_LINES, {
          fields: ['Status', 'Linked International Order', 'Linked Consolidated Load']
        }, false);
        const assignedGLs = allGLs.filter(r => {
          const links = r.fields['Linked International Order'] || [];
          return links.some(l => (l?.id||l) === recId) && r.fields.Status === 'Assigned';
        });
        if (assignedGLs.length > 0) {
            // Native confirm on purpose (same trap as the unmark below):
            // confirmAction draws in this same #modal — a Cancel left the
            // user with the form gone and every edit lost (5/10).
            const ok = confirm(
              `Groupage φορτίο\n\n` +
              `Η παραγγελία αυτή έχει ήδη ενταχθεί σε groupage φορτίο.\n\n` +
              `Αν αποθηκεύσεις αλλαγές, η παραγγελία θα βγει από το φορτίο\n` +
              `ώστε να ξαναμπεί με τα νέα δεδομένα. Το φορτηγό μένει\n` +
              `αν έχει κι άλλους πελάτες.\n\n` +
              `Θέλεις να συνεχίσεις;`
            );
            if (!ok) { btn.textContent = 'Αποθήκευση'; btn.disabled = false; return; }

            // Release this order's lines; the truck (CL + NL) goes only if no
            // other order's line is left on it — this ran on EVERY save of an
            // assigned order and dissolved everyone's truck (audit A4 review, 3/10).
            toast('Αυτόματη επαναφορά ενοποιημένων φορτίων…', 'info');
            await releaseGroupageTrucks(assignedGLs, 'intl pre-save restore ' + recId);
            for (const gl of assignedGLs) {
              await atPatch(TABLES.GL_LINES, gl.id, { 'Status': 'Unassigned' });
            }
            invalidateCache(TABLES.CONS_LOADS);
            invalidateCache(TABLES.NAT_LOADS);
            invalidateCache(TABLES.GL_LINES);
            toast('Η παραγγελία βγήκε από το φορτίο — συνεχίζει η αποθήκευση...', 'info');
          }
      } catch(e) { console.warn('Pre-save CL restore:', e); showErrorToast('Ο έλεγχος του φορτίου groupage απέτυχε — δεν σβήστηκε τίποτα. Έλεγξε το Weekly National.', 'warn', 9000); }
    }
    // ────────────────────────────────────────────────────────────

    // Duplicate guard — only on CREATE (not edit) AND only if Reference is set.
    // Asks the user to confirm before saving a duplicate.
    if (!(G && G.dupAsked) && !recId && fields['Reference'] && typeof findDuplicateOrders === 'function') {
      const dupes = await findDuplicateOrders(fields['Reference'], TABLES.ORDERS);
      if (dupes.length) {
        const list = dupes.map(d => {
          const f = d.fields;
          return `• ${f['Order Number'] || d.id.slice(-6)} — ${(f['Loading DateTime']||'').substring(0,10) || 'no date'}`;
        }).join('\n');
        // Native confirm: a confirmAction here replaced the form, so «Ακύρωση»
        // (fix the Reference) left nothing to fix — everything typed was lost.
        const ok = confirm(
          `Πιθανό duplicate\n\n` +
          `Υπάρχουν ${dupes.length} παραγγελίες με Reference "${fields['Reference']}":\n\n` +
          `${list}\n\n` +
          `Συνέχεια αποθήκευσης ως νέα παραγγελία;`
        );
        if (!ok) {
          if (btn) { btn.textContent = 'Αποθήκευση'; btn.disabled = false; }
          return;
        }
      }
    }

    // Φύλακας #5 (owner 10/8): νέο order με Reference που υπάρχει ήδη →
    // soft confirm, όχι σιωπηλό διπλό. Μόνο σε δημιουργία, όχι σε edit.
    if (!(G && G.dupAsked) && !recId && fields['Reference']) {
      try {
        const esc = String(fields['Reference']).replace(/'/g, "\\'");
        const dups = await atGetAll(TABLES.ORDERS, { filterByFormula: `{Reference}='${esc}'` }, false);
        if (dups && dups.length) {
          // Native confirm, as above: the form must survive a Cancel.
          const ok2 = confirm(
            `Πιθανό διπλό\n\n` +
            `Υπάρχει ήδη order με Reference «${fields['Reference']}» (${(() => { const d = String(dups[0].fields?.['Loading DateTime'] || '').slice(0, 10); return d ? 'φορτώνει ' + d.split('-').reverse().join('/') : 'χωρίς ημερομηνία φόρτωσης'; })()}). Σίγουρα να δημιουργηθεί δεύτερο;`);
          if (!ok2) { if (btn) { btn.textContent = 'Αποθήκευση'; btn.disabled = false; } return; }
        }
      } catch (e) {}
    }
    // Πρώτη κατάσταση του λεξιλογίου (DESIGN.md ΜΕΡΟΣ Ε) στη δημιουργία ΜΟΝΟ:
    // στην επεξεργασία το Status ανήκει στο popover ανάθεσης, δεν το ξαναγράφει
    // η φόρμα.
    if (G && G.dryRun) {
      INTL_ORDERS._lastSave = { ok: true, dry: true };
      if (btn) { btn.textContent = 'Αποθήκευση'; btn.disabled = false; }
      return;
    }
    if (!recId && !fields['Status']) fields['Status'] = 'Pending';
    // Pre-order conversion: the six required fields passed above, so the row
    // stops being provisional here — same id, no new order. The country goes
    // too: the delivery location now carries its own (DRAFT 052 CHECK ties
    // dest_country to 'Provisional'). Sent only when the row has one, so a
    // conversion never names a column the base may not have yet.
    const _wasPre = !!recId && INTL_ORDERS._preConvert === recId;
    if (_wasPre) {
      fields['Ops Status'] = null;
      if (INTL_ORDERS._preConvertCountry) fields['Destination Country'] = null;
    }

    // 057: a new piece = the form + the lot's locks (never Price, never PE).
    if (_SK.mode === 'pieceNew') fields = OrdersStock.pieceFields(_SK.lot, _SK.presets, fields);
    // A piece joining a groupage that already has a vehicle keeps the load's status (pieceFields sets «Pending»
    // unless its presets say otherwise; the truck it inherited stays).
    if (_SK.mode === 'pieceNew' && G && G.inherit && G.inherit['Status']) fields['Status'] = G.inherit['Status'];
    // Unticked on a lot: the lot goes BEFORE the order save — while it is a
    // lot the base refuses a destination that is not a warehouse. Native
    // confirm on purpose: confirmAction draws in this same #modal and would
    // wipe the form being saved.
    if (_SK.wasLot && _lotBox && !_lotWanted) {
      if (!confirm('Η παραγγελία θα πάψει να είναι παρτίδα σε αποθήκη. Συνέχεια;')) {
        if (btn) { btn.textContent = 'Αποθήκευση'; btn.disabled = false; }
        return;
      }
      const _un = await OrdersStock.unmarkLot(_SK.lotRec);
      if (!_un.ok) {
        // D2 (round 1): the base's reason is already on screen when shown.
        showErrorToast('Η παραγγελία ΠΑΡΑΜΕΝΕΙ παρτίδα — δεν αποθηκεύτηκε τίποτα' + (_un.shown ? '' : ': ' + _un.error), _un.shown ? 'warn' : 'error', 12000);
        if (btn) { btn.textContent = 'Αποθήκευση'; btn.disabled = false; }
        return;
      }
      _SK.wasLot = false;   // a retry of this save must not unmark twice
      _SK.unmarked = _unmarked = true;
    }

    // T208: an edit sends only what changed since the form opened, with `_expect` (oiPatchPlan); `fields` stays
    // whole for every step after this write. A new order, or a retry of one this form created, goes whole.
    let result;
    if (recId) {
      const plan = oiPatchPlan(fields, INTL_ORDERS._loadedFields, typeof WI4 !== 'undefined' && WI4 ? WI4.sameValue : null);
      if (plan.unchecked && typeof logError === 'function') logError(new Error('WI4.sameValue missing: order edit sent whole, no _expect'), 'submitIntlOrder ' + recId);
      // past 12 labels the rest go unchecked: said in the error log, not to the user (the save itself is fine)
      if (plan.cut.length && typeof logError === 'function') logError(new Error('_expect cap: unchecked ' + plan.cut.join(', ')), 'submitIntlOrder ' + recId);
      try {
        result = await atSafePatch(TABLES.ORDERS, recId, plan.send, plan.expect ? { expect: plan.expect } : undefined);
      } catch (e) {
        // A label the Worker cannot check is a 400 that would block every save of this order: the same changed
        // fields go out once more without the check, and the label is logged so it can be fixed (never in silence).
        if (!plan.expect || !/_expect/.test(String(e && e.message))) throw e;
        if (typeof logError === 'function') logError(e, 'submitIntlOrder _expect refused, sent without it ' + recId);
        result = await atSafePatch(TABLES.ORDERS, recId, plan.send);
      }
    } else {
      result = await atCreate(TABLES.ORDERS, fields);
    }
    if (result?.conflict) {
      // Nothing was written. The form stays open with what the user typed; what is there now is said per field.
      if (btn) { btn.textContent = 'Αποθήκευση'; btn.disabled = false; }
      // The page's records are not the cache: reopening without Ανανέωση shows the same old values (T218: Orders
      // and the Weekly do not redraw by themselves), so the message says to refresh first.
      const now = oiConflictText(result);
      // the same three authors as the boards (WI4.describeConflict): a trigger, me in another tab, a named user
      let me = '';
      try { me = (typeof user !== 'undefined' && user && user.username) || ''; } catch (_) { me = ''; }
      // no audit row names an author (by null): the Worker's contract is to say so, never to guess a colleague
      const who = result.by === 'auto' ? 'μια αυτόματη ενημέρωση άλλαξε την παραγγελία'
        : me && result.by === me ? 'την άλλαξες εσύ (άλλη καρτέλα ή πριν την ανανέωση)'
        : result.by == null || result.by === '' ? 'η παραγγελία άλλαξε'
        : (result.by !== 'user' ? result.by : 'άλλος χρήστης') + ' άλλαξε την παραγγελία';
      const tail = (now ? ' (τώρα ' + now + ')' : '') + ' · κλείσε τη φόρμα, κάνε Ανανέωση και ξανακάνε την αλλαγή';
      if (_unmarked) showErrorToast('Η παρτίδα καταργήθηκε, η παραγγελία ΔΕΝ αποθηκεύτηκε: ' + who + tail, 'warn', 15000);
      else showErrorToast('Η παραγγελία δεν αποθηκεύτηκε: ' + who + ' από τότε που άνοιξες τη φόρμα' + tail, 'warn', 15000);
      invalidateCache(TABLES.ORDERS);
      INTL_ORDERS._lastSave = { ok: false, conflict: true };
      return;
    }
    _written = true;

    if (result?.error) throw new Error(result.error.message || JSON.stringify(result.error));
    // G-32 (impact map 4/10): a new piece is a piece only if its link landed.
    // A Worker without the «Stock Lot» label answers 200 and drops it (facade
    // trap #1) — the order would be an ordinary priced import from the
    // warehouse. The row the Worker returned decides (αρχή 2), loudly.
    const _pieceLost = _SK.mode === 'pieceNew' && !result?._offline && getLinkedId(result?.fields?.['Stock Lot']) !== _SK.lotRec;
    if (_pieceLost) {
      showErrorToast('Η παραγγελία αποθηκεύτηκε ΧΩΡΙΣ σύνδεση με την παρτίδα — ΔΕΝ είναι κομμάτι και δεν μπήκε στο φορτηγό. Ενημέρωσε τον διαχειριστή πριν τη χρησιμοποιήσεις.', 'error', 15000);
      if (typeof logError === 'function') logError(new Error('piece saved without its Stock Lot link (lot ' + _SK.lotRec + ')'), 'submitIntlOrder piece ' + (recId || result?.id));
    }
    // 065 (owner 7/10): «Temp Per CMR» is a new label — a Worker that does not
    // map it yet answers 200 and drops it (facade trap #1). The row it returned
    // decides (αρχή 2), loudly. Ticked and dropped is the bad case: the number
    // was cleared on purpose, so the order now carries NO temperature at all.
    const _cmrBack = (result?.fields || {})['Temp Per CMR'];
    if (!result?._offline && _cmrBack !== fields['Temp Per CMR']) {
      const _cmrLost = fields['Temp Per CMR'] === true;
      showErrorToast(_cmrLost
        ? 'Η παραγγελία αποθηκεύτηκε ΧΩΡΙΣ «Κατά CMR» και ΧΩΡΙΣ θερμοκρασία — ο server δεν κράτησε την επιλογή. Άνοιξέ την, γράψε θερμοκρασία σε °C και ενημέρωσε τον διαχειριστή.'
        : 'Ο server δεν επιστρέφει το «Κατά CMR» — η παραγγελία αποθηκεύτηκε, αλλά ενημέρωσε τον διαχειριστή.',
        _cmrLost ? 'error' : 'warn', 15000);
      if (typeof logError === 'function') logError(new Error('Temp Per CMR not read back: sent ' + fields['Temp Per CMR'] + ', got ' + _cmrBack), 'submitIntlOrder temp per CMR ' + (recId || result?.id));
    }
    // Αρχή 2: the row the Worker returned decides, not the toast below.
    if (_wasPre && !result?._offline && result?.fields?.['Ops Status']) {
      showErrorToast('Η παραγγελία αποθηκεύτηκε αλλά ΕΜΕΙΝΕ pre-order (η σήμανση δεν καθάρισε). Ενημέρωσε τον διαχειριστή.', 'error', 12000);
      if (typeof logError === 'function') logError(new Error('Ops Status not cleared'), 'preorder convert ' + recId);
    }
    if (!recId && result?.id) INTL_ORDERS._createdId = result.id;

    invalidateCache(TABLES.ORDERS);

    // Scan round 3: the review UI stashes the scanned file on window._scanPendingDoc
    // when it opened THIS form; only fires on the create path (order_documents
    // needs a real order id). Fire-and-forget — a failed upload never blocks the
    // save flow above, it shows its own persistent warning (core/order-docs.js).
    if (!recId && result?.id && typeof OrderDocs !== 'undefined' && window._scanPendingDoc) {
      OrderDocs.handleOrderSaved(result.id);
    }
    // Dispatcher 7/10: the client's assignment picked in THIS form goes up now
    // that the order has an id — before the stops, so a later failing step
    // cannot keep it from the order that exists. Not awaited here (the stops
    // and the VS sync must not wait on a 15MB upload); _oiFinishSave waits.
    if (!recId && result?.id && typeof OrderDocs !== 'undefined') {
      OrderDocs.formOrderCreated(result.id, !!result._offline, result.fields?.['Order No'] ? '#' + result.fields['Order No'] : (fields['Reference'] || ''));
    }

    // ── Active learning: persist scan correction (Phase 3) ──
    // If this submission was prefilled from a scan, save the user-corrected
    // values as a few-shot example for future scans of the same doc type.
    try {
      if (window._scanResult && typeof scanSaveCorrection === 'function') {
        const r = window._scanResult;
        const corrected = {
          client_name: fields['Client'] ? '(matched)' : (r.data?.client_name || ''),
          client_id: (fields['Client']||[])[0] || null,
          goods: fields['Goods'] || '',
          pallets: fields['Total Pallets'] ?? r.data?.pallets ?? null,
          temperature_c: fields['Temperature °C'] ?? null,
          direction: fields['Direction'] || '',
          loading_stops: (r.data?.loading_stops || []).map(s => ({
            location_name: s.location_name || s._locLabel || '',
            location_id: s._locId || s.location_id || null,
            city: s.city, country: s.country, date: s.date, pallets: s.pallets, ref: s.ref || s.reference || null,
          })),
          delivery_stops: (r.data?.delivery_stops || []).map(s => ({
            location_name: s.location_name || s._locLabel || '',
            location_id: s._locId || s.location_id || null,
            city: s.city, country: s.country, date: s.date, pallets: s.pallets,
          })),
        };
        scanSaveCorrection(
          r.data?._docType || 'UNKNOWN',
          window._scanUploadedFile?.name || '',
          r.data,
          corrected,
          (fields['Client']||[])[0] || null
        );
        delete window._scanResult;  // one-shot
      }
    } catch (e) { console.warn('[scan] save correction skipped:', e.message); }

    // Sync Veroia Switch → NAT_LOADS (direct, no intermediate NAT_ORDERS)
    const savedOrderId = recId || result.id;

    // ── Save ORDER_STOPS (primary write for stop data) ──
    if (_formStops.length) {
      await stopsSave(savedOrderId, _formStops, F.STOP_PARENT_ORDER);
      // 111 hours: a Worker without the labels answers 200 and drops them (facade trap 1). When this save sent an hour,
      // the stops are read back and a lost one is said (principle 2: the table, not the toast).
      const _hrsSent = _formStops.filter(s => s.timeFrom || s.timeTo);
      if (_hrsSent.length && !result?._offline) {
        try {
          const back = await stopsLoad(savedOrderId, F.STOP_PARENT_ORDER);
          const lost = _hrsSent.filter(s => !back.some(b => b.fields[F.STOP_TYPE] === s.stopType && Number(b.fields[F.STOP_NUMBER]) === s.stopNumber
            && String(b.fields[F.STOP_TIME_FROM] || '').slice(0, 5) === String(s.timeFrom || '') && String(b.fields[F.STOP_TIME_TO] || '').slice(0, 5) === String(s.timeTo || '')));
          if (lost.length) {
            showErrorToast('Η παραγγελία αποθηκεύτηκε, αλλά οι ώρες ' + lost.length + ' σημείων ΔΕΝ κρατήθηκαν από τον διακομιστή — ενημέρωσε τον διαχειριστή (111)', 'error', 15000);
            if (typeof logError === 'function') logError(new Error('stop hours not read back (' + lost.length + ')'), 'submitIntlOrder hours ' + savedOrderId);
          }
        } catch (e) { console.warn('orders intl: hours read-back', e); }
      }
    }

    // Παλέτες Φ2: εκκρεμείς LOADING ανά στάση (idempotent, μη-μπλοκάρον)
    if (typeof plOnOrderSaved === 'function') await plOnOrderSaved(savedOrderId, 'intl');
    if (typeof rtOnOrderSaved === 'function') await rtOnOrderSaved(savedOrderId);

    try {
      toast('Συγχρονισμός εθνικού φορτίου VS…', 'info');
      // The sync reads the saved order itself (WP-A): same one GET as before,
      // now in one place for every caller.
      const _vsr = await _syncVeroiaSwitch(savedOrderId);
      // Central sync — RAMP trigger + PL cleanup (if PE=OFF) + cache invalidation
      if (typeof syncOrderDownstream === 'function') {
        syncOrderDownstream(savedOrderId, { source: 'intl', skipVS: true, skipGRP: true })
          .catch(e => console.warn('[intl save sync]', e));
      }
      toast(_vsr && _vsr.v5 ? _vsr.text : 'Το εθνικό φορτίο συγχρονίστηκε ✓');
    } catch(e) {
      console.error('VS sync error:', e);
      // One app_errors line (reportError is a toast only): a national load
      // that did not follow its order must be findable after the toast is gone.
      if (typeof logError === 'function') logError(e, 'orders_intl form: VS sync');
      reportError('Ο συγχρονισμός εθνικού φορτίου απέτυχε', e, 'warn');
    }

    // madeLot: G-26 (a new lot is never auto-matched to an export's empty
    // import box). No «χωρίς συνεργάτη» note after the mark any more (owner
    // 4/10, round 2 #1): a lot on our own truck IS allocated once its
    // «Χρέωση αποθήκης» is entered; a missing charge is said in the owner's
    // band and by the auditor (S-11), not to the dispatcher who marks it.
    const _finish = { recId: recId || null, savedOrderId, fields, wasPre: _wasPre, madeLot: _lotWanted && !_SK.wasLot };
    // 057: mark the lot (second write). A refusal keeps the modal open.
    if (_lotWanted && !_SK.wasLot) {
      if (!(await _oiMarkLot(savedOrderId, _finish))) return;
    }
    // 057: the Weekly joins the new piece to its truck (Group ID, match). The
    // piece is saved whatever happens there — a failure is said, not undone.
    if (_SK.mode === 'pieceNew' && !_pieceLost && typeof window._wiOnPieceSaved === 'function') {
      try { await window._wiOnPieceSaved(savedOrderId, fields, _SK.presets.context); }
      catch (e) { reportError('Το κομμάτι αποθηκεύτηκε, αλλά η ένταξή του στο φορτηγό δεν ολοκληρώθηκε — δες το Weekly', e); }
    }
    INTL_ORDERS._lastSave = { ok: true, id: savedOrderId, fields };
    if (G && G.noFinish) return;
    await _oiFinishSave(_finish);

  } catch(e) {
    // 'validation' is the sentinel thrown after a blocking validation alert (line ~1259);
    // that path already messaged the user, so don't double-report.
    // D2 (round 1, critic-1 C1-06 / critic-5 S5-06): a 4xx refusal (over_draw,
    // a Worker validation, a 403) is already on screen from core/api.js — a
    // generic red «Σφάλμα αποθήκευσης» under it read as a system fault. Only
    // the context: what was (not) written; the reason stays the api's.
    if (e && e._noRetry && e.message !== 'validation') {
      showErrorToast(_written ? 'Η παραγγελία αποθηκεύτηκε, αλλά ένα επόμενο βήμα δεν έγινε — ξαναδοκίμασε την Αποθήκευση'
        : _unmarked ? _OI_UNMARKED_NOT_SAVED
        : 'Δεν αποθηκεύτηκε τίποτα — η φόρμα μένει ανοιχτή', 'warn', 8000);
    } else if (!e || e.message !== 'validation') {
      // finding 10 (25/11): a thrown null / undefined made this line throw in turn — no message, button stuck
      reportError('Σφάλμα αποθήκευσης παραγγελίας', e || new Error('save failed without an error'));
      if (_unmarked && !_written) showErrorToast(_OI_UNMARKED_NOT_SAVED, 'warn', 12000);
    }
    if (btn) { btn.textContent = 'Αποθήκευση'; btn.disabled = false; }
  }
}

const _OI_UNMARKED_NOT_SAVED = 'Η παρτίδα καταργήθηκε, η παραγγελία ΔΕΝ αποθηκεύτηκε — ξαναπάτα Αποθήκευση';

// The end of a successful save — moved out of submitIntlOrder unchanged so
// the «retry only the lot mark» path (057) ends exactly the same way.
async function _oiFinishSave(ctx) {
  const recId = ctx.recId, savedOrderId = ctx.savedOrderId, fields = ctx.fields || {}, _wasPre = !!ctx.wasPre;
  // Weekly International: εισαγωγή που ξεκίνησε από κενό κουτί ταιριάζεται
  // αμέσως με το export που την άνοιξε (owner 3/9). Πριν το closeModal, ώστε
  // το repaint από κάτω να δει ήδη γραμμένο το ταίριασμα.
  if (!recId && typeof window._wiConsumePendingMatch === 'function') {
    // G-26 (impact map 4/10): a lot goes INTO a warehouse on its own carrier —
    // it is never the matched import of our export's truck. The pending box is
    // dropped (not kept for the next import saved within 30 minutes).
    if (ctx.madeLot) window._wiPendingMatch = null;
    else {
      try { await window._wiConsumePendingMatch(savedOrderId, fields); }
      catch (e) { console.warn('[wi pending match]', e); }
    }
  }

  // Dispatcher 7/10: the save's last word waits for the assignment uploads of
  // this form (the modal stays on «Αποθήκευση…» meanwhile). A file that did
  // not go up already has its persistent banner; here it only must not be
  // followed by a green «done» as if everything landed (principle 1). Same
  // toast slot on purpose: it also replaces the green VS-sync line above.
  const _docs = typeof OrderDocs !== 'undefined' ? await OrderDocs.formSettled() : null;

  document.getElementById('modal').style.maxWidth = '';
  closeModal();
  INTL_ORDERS._createdId = null;
  if (_docs && _docs.failed) {
    toast((recId ? 'Η παραγγελία αποθηκεύτηκε' : 'Η παραγγελία δημιουργήθηκε') + ' — η ανάθεση πελάτη ΔΕΝ ανέβηκε· επισύναψέ την ξανά από την παραγγελία', 'warn');
  } else {
    toast((ctx.done || (_wasPre ? 'Το pre-order έγινε παραγγελία ✓' : recId ? 'Order updated ✓' : 'Order created ✓')) + (_docs && _docs.uploaded ? ' · ανάθεση ✓' : ''));
  }
  // Weekly v3: το modal ανοίγει και από το Weekly International — το repaint
  // πρέπει να σεβαστεί τη σελίδα που είναι ανοιχτή, όχι να τη hijack-άρει.
  if (typeof currentPage!=='undefined' && currentPage==='weekly_intl' && typeof renderWeeklyIntl==='function') { renderWeeklyIntl(); }
  else if (typeof currentPage!=='undefined' && currentPage==='weekly_natl' && typeof renderWeeklyNatl==='function') { renderWeeklyNatl(); }
  // Daily Ops opens this form for a pre-order conversion (27/9).
  else if (typeof currentPage!=='undefined' && currentPage==='daily_ops' && typeof renderDailyOps==='function') { renderDailyOps(); }
  else await renderOrdersIntl();
  // Batch scan: Save → αμέσως η επόμενη φόρμα της ουράς
  if (window._scanQueue && (window._scanQueue.length || window._scanQueueTotal > 1)) { setTimeout(() => _scanQueueNext(), 250); }
}

// ─── Pallet Sheet Upload ───────────────
// SW-2: this module used to carry a SECOND openPalletUpload/closePalletUpload
// pair (an iframe overlay to the petras-assign standalone). Both were dead:
// modules/pallet_upload.js loads later in app.html and its top-level function
// declarations rebind the globals, so the in-app modal always won. The pair
// survived only through script order — reordering app.html would have swapped
// implementations silently. Removed 2026-08-07 (verified live: the button on a
// real order opens the in-app modal, zero errors).
// 7/9/2026: the order card no longer offers «Δελτίο παλετών →» at all. The
// OCR modal writes to the dead pallet_ledger_* tables (0 rows ever) and the
// «Pallet Sheet N Uploaded» flags it sets are 0/138 in production; the
// invoicing gate reads pl_v_order_gate (confirmed LOADING movements in the
// Ισοζύγιο). One door for sheets — the one that counts. The card keeps the
// «Ισοζύγιο παλετών →» link. pallet_upload.js stays loaded until the OCR is
// re-pointed at pl_movements (TMS map, critical finding).

// ═══════════════════════════════════════════════
// SCAN ORDER — AI Pre-fill
// ═══════════════════════════════════════════════

function openIntlScan() {
  // Reset (bug 10/8): τα _scanFiles κρατούσαν τα αρχεία της ΠΡΟΗΓΟΥΜΕΝΗΣ
  // χρήσης — το κουμπί «σκάναρε» τα παλιά ή τίποτα. Κάθε άνοιγμα = καθαρό.
  window._scanFiles = []; window._scanUploadedFile = null;
  window._scanQueue = []; window._scanQueueTotal = 0; window._scanQueueDone = 0;
  if (typeof scanSyncTrainingFromServer === 'function') scanSyncTrainingFromServer();
  document.getElementById('modal').style.maxWidth = '520px';
  openModal('New Order from Scan', `
    <div style="text-align:center;padding:4px 0 20px">
      <div style="font-size:12px;color:var(--text-dim);margin-top:4px">
        Upload image or PDF — AI εξάγει τα στοιχεία και προσυμπληρώνει τη φόρμα
      </div>
    </div>

    <div id="scanDrop"
      style="border:2px dashed var(--border-dark);border-radius:6px;padding:32px 16px;
             text-align:center;cursor:pointer;background:var(--surface-page);transition:border-color 0.15s"
      onclick="document.getElementById('scanFile').click()"
      ondragover="event.preventDefault();document.getElementById('scanDrop').style.borderColor='var(--accent)'"
      ondragleave="document.getElementById('scanDrop').style.borderColor='var(--border-dark)'"
      ondrop="_scanDrop(event)">
      <div style="font-size:30px;margin-bottom:8px;opacity:0.35">📎</div>
      <div style="font-size:13px;font-weight:500;color:var(--text-mid)">Σύρε αρχεία εδώ ή κάνε κλικ για μεταφόρτωση</div>
      <!-- T103: the hint lists Word exactly when the input below accepts it (scan v2). Kelesmitos turned
           customers' Word orders into PDF by hand because this line said only JPG · PNG · PDF. -->
      <div style="font-size:12px;color:var(--text-mid);margin-top:4px">JPG · PNG · PDF${typeof scanEngineV2On === 'function' && scanEngineV2On() ? ' · Word' : ''} — έως 10MB · έως 10 αρχεία μαζί (π.χ. 10 παραγγελίες Lidl)</div>
      <button type="button" class="btn btn-ghost btn-sm" style="margin-top:12px"
        onclick="event.stopPropagation();document.getElementById('scanCamera').click()">
        📷 &nbsp;Λήψη με κάμερα
      </button>
    </div>
    <input type="file" id="scanFile" accept="image/*,application/pdf${typeof scanEngineV2On === 'function' && scanEngineV2On() ? ',.doc,application/msword,.docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document' : ''}" multiple style="display:none"
      onchange="_scanHandleFiles(this.files)">
    <input type="file" id="scanCamera" accept="image/*" capture="environment" style="display:none"
      onchange="_scanHandleFile(this.files[0])">

    <div id="scanStatus" style="display:none;margin-top:16px"></div>`,

  `<button class="btn btn-ghost" onclick="closeModal()">Άκυρο</button>
   <button class="btn btn-success" id="btnScanGo" onclick="_scanExtract()" disabled>
     🤖 &nbsp;Εξαγωγή στοιχείων & συμπλήρωση φόρμας
   </button>`);
}

function _scanDrop(e) {
  e.preventDefault();
  document.getElementById('scanDrop').style.borderColor = 'var(--border-dark)';
  _scanHandleFiles(e.dataTransfer.files);
}

async function _scanHandleFile(file) {
  if (!file) return;

  // Pre-flight validation
  const MAX_SIZE = 10 * 1024 * 1024;  // 10MB
  if (file.size > MAX_SIZE) {
    toast(`Το αρχείο είναι πολύ μεγάλο (${(file.size/1024/1024).toFixed(1)}MB) — όριο 10MB`, 'error');
    return;
  }
  // Engine v2 (scan round 2/4) also reads Word .doc / .docx — DPS sends those.
  const v2 = typeof scanEngineV2On === 'function' && scanEngineV2On();
  const okType = v2 ? scanV2Accepts(file) : (file.type.startsWith('image/') || file.type === 'application/pdf');
  if (!okType) {
    toast(v2 ? 'Δεκτά μόνο JPG / PNG / PDF / Word (.doc, .docx)' : 'Δεκτά μόνο JPG / PNG / PDF', 'error');
    return;
  }

  window._scanUploadedFile = file;
  window._scanFiles = [...(window._scanFiles||[]), file].slice(0, 10);
  const btn = document.getElementById('btnScanGo');
  if (btn) btn.disabled = false;

  const drop = document.getElementById('scanDrop');
  if (drop) drop.innerHTML = `
    <div style="font-size:24px;margin-bottom:8px">✅</div>
    <div style="font-size:13px;font-weight:500;color:var(--ok)">${escapeHtml(file.name)}</div>
    <div style="font-size:12px;color:var(--text-mid);margin-top:4px">${(file.size/1024).toFixed(0)} KB — κλικ για αλλαγή</div>`;

  // Show preview — image inline, PDF first page via pdf.js
  const st = document.getElementById('scanStatus');
  if (!st) return;
  st.style.display = 'block';
  st.innerHTML = `<div class="scan-preview-doc"><span style="color:var(--text-mid);font-size:12px">Φόρτωση προεπισκόπησης…</span></div>`;
  try {
    if (file.type.startsWith('image/')) {
      const url = URL.createObjectURL(file);
      st.innerHTML = `<div class="scan-preview-doc"><img src="${url}" alt="preview"></div>`;
    } else if (file.type === 'application/pdf' && typeof scanRenderPDFPreview === 'function') {
      const dataUrl = await scanRenderPDFPreview(file);
      st.innerHTML = dataUrl
        ? `<div class="scan-preview-doc"><img src="${dataUrl}" alt="PDF page 1"></div>`
        : `<div class="scan-preview-info">📄 PDF · ${escapeHtml(file.name)}<span class="scan-preview-meta">preview unavailable</span></div>`;
    } else {
      st.innerHTML = `<div class="scan-preview-info">📄 ${escapeHtml(file.name)}</div>`;  // .doc/.docx (v2): no preview
    }
  } catch(e) {
    console.warn('[scan] preview failed:', e.message);
    st.innerHTML = `<div class="scan-preview-info">📄 ${escapeHtml(file.name)}</div>`;
  }
}

async function _scanExtractCore(file) {
  if (!file) return null;
  const st  = document.getElementById('scanStatus');
  const btn = document.getElementById('btnScanGo');
  const setStatus = (icon, text, kind = 'info') => {
    if (!st) return;
    const bg = kind === 'error' ? 'var(--surface-card)' : 'var(--surface-sunken)';
    const color = kind === 'error' ? 'var(--danger)' : 'var(--text-mid)';
    const border = kind === 'error' ? 'var(--danger)' : 'var(--border)';
    st.innerHTML = `<div style="display:flex;align-items:center;gap:8px;padding:12px;background:${bg};border-radius:6px;border:1px solid ${border};font-size:13px;color:${color}">${icon}${text}</div>`;
  };
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner" style="width:14px;height:14px;display:inline-block"></span> &nbsp;Ανάλυση…'; }
  setStatus('<span class="spinner" style="width:16px;height:16px;flex-shrink:0"></span>', 'Προετοιμασία αρχείου…');

  try {
    // Engine v2 behind a per-browser switch until the owner approves it
    // (core/scan-engine-v2.js): one structured-output call, text layer first,
    // matching in code over all clients/locations.
    if (typeof scanEngineV2On === 'function' && scanEngineV2On()) {
      setStatus('<span class="spinner" style="width:16px;height:16px;flex-shrink:0"></span>', 'AI αναλύει το έγγραφο (v2)…');
      return await scanV2Extract(file);
    }
    // 1. Preprocess (auto-rotate + resize for images, pass-through for PDF)
    const pre = await scanPreprocessFile(file);
    if (pre.wasPreprocessed) {
      // Fires on every scan; route through the gated logger so it stays out of
      // the production console (visible only when TMS_DEBUG is on). The other
      // console.log calls in the codebase are low-frequency lifecycle logs or
      // the gated logger itself, so this is the only per-operation offender.
      _tmsLog('[scan] preprocessed: original=' + (file.size/1024).toFixed(0) + 'KB → ' + (pre.blob.size/1024).toFixed(0) + 'KB');
    }

    // 2. Document type detection (Haiku, fast + cheap)
    setStatus('<span class="spinner" style="width:16px;height:16px;flex-shrink:0"></span>', 'Αναγνώριση τύπου εγγράφου…');
    const docType = await scanDetectDocType(pre.base64, pre.mediaType);

    // 3. Tiered model selection: Opus για complex docs, Sonnet για simple
    const model = scanModelForType(docType);
    const modelLabel = scanModelLabel(model);

    // 4. Extraction with type-specialised prompt + few-shot examples + tool use
    setStatus('<span class="spinner" style="width:16px;height:16px;flex-shrink:0"></span>',
      `AI αναλύει ${docType.toLowerCase().replace('_',' ')} με ${modelLabel}…`);
    const cb = pre.mediaType === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: pre.mediaType, data: pre.base64 } }
      : { type: 'image',    source: { type: 'base64', media_type: pre.mediaType, data: pre.base64 } };

    // Build system prompt with type-specialised rules + reference data injection (Phase 2.3)
    const refData = scanGetReferenceData(50, 80);
    const refBlock = scanBuildReferenceBlock(refData);
    const sysPrompt = _intlBuildSystemPrompt(docType) + refBlock + `

You have access to two tools:
- search_clients(query)        → look up canonical client name + id
- search_locations(query, city, country) → look up canonical location name + id

USE THESE TOOLS for every client and every loading/delivery stop.
Set client_id and location_id fields in the JSON output when tools return a confident match (>0.85).`;

    const messages = [];

    // Template memory (#2, owner 10/8): μάντεψε τον αποστολέα από το όνομα
    // αρχείου (π.χ. «lidl_order_4711.pdf») — τα διορθωμένα παραδείγματα του
    // ΙΔΙΟΥ πελάτη μπαίνουν πρώτα στο few-shot (το store το υποστήριζε ήδη).
    let hintClientId = null;
    try {
      const fn = (file.name || '').toLowerCase();
      const cl = (typeof getRefClients === 'function' ? getRefClients() : []) || [];
      const hit = cl.find(c => {
        const n = (c.fields?.['Company Name'] || '').toLowerCase();
        return n.split(/[^a-zα-ωά-ώ0-9]+/i).filter(w => w.length >= 4).some(w => fn.includes(w));
      });
      if (hit) hintClientId = hit.id;
    } catch (e) {}
    const examples = scanGetTrainingExamples(docType, 3, hintClientId);
    examples.forEach(ex => {
      messages.push({ role: 'user', content: [{ type: 'text', text: 'Extract:' }] });
      messages.push({ role: 'assistant', content: [{ type: 'text', text: JSON.stringify(ex.corrected) }] });
    });

    // Actual document — explicit JSON-only instruction prevents conversational preamble
    messages.push({ role: 'user', content: [cb, { type: 'text', text:
      'Extract all order data from this document. Use search_clients and search_locations tools to find canonical refs.\n\n' +
      'CRITICAL: When you have all the data, your FINAL message must contain ONLY the JSON object.\n' +
      '- No "Here\'s the data" or "Now I have..." preamble\n' +
      '- No markdown code fences\n' +
      '- No commentary after the JSON\n' +
      '- Start with `{` and end with `}` — nothing else.'
    }] });

    // Tool-use extraction loop (Phase 4) — falls back to plain call on errors
    let data;
    try {
      data = await scanExtractWithTools({
        model,
        max_tokens: SCAN_MAX_TOKENS,
        system: sysPrompt,
        messages,
        // Progress callback — surfaces tool-call activity to the UI so the
        // wait feels purposeful instead of silent.
        onProgress: (stage, detail) => {
          if (stage === 'tools') {
            setStatus('<span class="spinner" style="width:16px;height:16px;flex-shrink:0"></span>', detail);
          }
        },
      });
    } catch (toolErr) {
      console.warn('[scan] tool-use loop failed, falling back to plain extraction:', toolErr.message);
      data = await scanCallAnthropic({
        model,
        max_tokens: SCAN_MAX_TOKENS,
        system: sysPrompt,
        messages,
      });
    }

    // Extract JSON robustly — handles tool-use preamble like "Now I have..."
    const raw = data.content.find(c => c.type === 'text')?.text || '{}';
    const parsed = (typeof scanExtractJSON === 'function')
      ? scanExtractJSON(raw)
      : JSON.parse(raw.replace(/```json|```/g, '').trim());
    parsed._docType = docType;  // remember for save-correction later
    parsed._model = model;      // which model handled this scan
    parsed._modelLabel = modelLabel;

    // Ποιοτική πύλη (owner 10/8): «κάναμε πιο γρήγορο και χάλασε η ακρίβεια» —
    // το tiering έστελνε σύνθετα έγγραφα σε Sonnet όταν ο ταξινομητής έπεφτε
    // έξω. Αν λείπουν βασικά πεδία και ΔΕΝ έτρεξε ήδη Opus: μία αυτόματη
    // επανάληψη με το κορυφαίο μοντέλο, κρατάμε το καλύτερο αποτέλεσμα.
    if (model !== SCAN_MODEL_OPUS && _scanWeak(parsed)) {
      setStatus('<span class="spinner" style="width:16px;height:16px;flex-shrink:0"></span>',
        'Χαμηλή πληρότητα από το γρήγορο μοντέλο — επανάληψη με Opus (high accuracy)…');
      try {
        let d2;
        try {
          d2 = await scanExtractWithTools({ model: SCAN_MODEL_OPUS, max_tokens: SCAN_MAX_TOKENS,
            system: sysPrompt, messages,
            onProgress: (st2, det) => { if (st2 === 'tools') setStatus('<span class="spinner" style="width:16px;height:16px;flex-shrink:0"></span>', det); } });
        } catch (e2) {
          d2 = await scanCallAnthropic({ model: SCAN_MODEL_OPUS, max_tokens: SCAN_MAX_TOKENS, system: sysPrompt, messages });
        }
        const raw2 = d2.content.find(c => c.type === 'text')?.text || '{}';
        const p2 = (typeof scanExtractJSON === 'function')
          ? scanExtractJSON(raw2)
          : JSON.parse(raw2.replace(/```json|```/g, '').trim());
        if (_scanScore(p2) > _scanScore(parsed)) {
          p2._docType = docType; p2._model = SCAN_MODEL_OPUS;
          p2._modelLabel = 'Opus (auto-escalated)'; p2._escalated = true;
          return p2;
        }
      } catch (e3) { console.warn('[scan] escalation failed:', e3.message); }
    }
    return parsed;

  } catch (e) {
    setStatus('❌ ', e.message || 'Extraction failed', 'error');
    if (btn) { btn.disabled = false; btn.innerHTML = '🤖 &nbsp;Extract & Fill Form'; }
    if (typeof logError === 'function') logError(e, 'intl_scan_extract');
    return null;
  }
}

// Πληρότητα εξαγωγής: πελάτης, φόρτωση, παράδοση, φορτίο — 0..4.
function _scanScore(d) {
  if (!d) return 0; let sc = 0;
  if (d.client_id || d.client_name) sc++;
  if ((d.loading_stops && d.loading_stops.length) || d.loading_city || d.loading_date) sc++;
  if ((d.delivery_stops && d.delivery_stops.length) || (d.unloading_stops && d.unloading_stops.length) || d.delivery_city || d.delivery_date) sc++;
  if (d.pallets || d.goods || d.reference) sc++;
  return sc;
}
function _scanWeak(d) { return _scanScore(d) < 3; }

// ═══ BATCH SCAN (owner 10/8): «η Lidl στέλνει 10 orders» — πολλαπλά αρχεία,
// διαδοχικό σκανάρισμα, μετά φόρμα-φόρμα: Save → ανοίγει το επόμενο. ═══
function _scanHandleFiles(fileList) {
  const files = [...(fileList || [])].filter(f => {
    if (f.size > 10*1024*1024) { toast(`${f.name}: >10MB — παραλείπεται`, 'warn'); return false; }
    const ok = (typeof scanEngineV2On === 'function' && scanEngineV2On())
      ? scanV2Accepts(f)
      : (f.type.startsWith('image/') || f.type === 'application/pdf');
    if (!ok) toast(`${f.name}: μη υποστηριζόμενος τύπος`, 'warn');
    return ok;
  }).slice(0, 10);
  if (!files.length) return;
  // Bug 10/8: «πρόσθετα 1-1 και το αντικαθιστούσε» — τώρα ΣΩΡΕΥΟΝΤΑΙ
  const prev = window._scanFiles || [];
  const seen = new Set(prev.map(f => f.name + ':' + f.size));
  const merged = [...prev, ...files.filter(f => !seen.has(f.name + ':' + f.size))].slice(0, 10);
  window._scanFiles = merged;
  window._scanUploadedFile = merged[0]; // συμβατότητα με single ροή
  const fi = document.getElementById('scanFile'); if (fi) fi.value = ''; // ξαναδιάλεξε και ίδιο αρχείο
  const btn = document.getElementById('btnScanGo');
  if (btn) { btn.disabled = false;
    btn.innerHTML = merged.length > 1 ? `🤖 &nbsp;Σκανάρισμα ${merged.length} αρχείων` : '🤖 &nbsp;Extract & Fill Form'; }
  const drop = document.getElementById('scanDrop');
  if (drop) drop.innerHTML = `<div style="font-size:26px;margin-bottom:6px">📄${files.length>1?'📄':''}</div>
    <div style="font-size:13px;font-weight:600">${merged.length===1?merged[0].name:merged.length+' αρχεία επιλεγμένα'}</div>
    <div style="font-size:11px;color:var(--text-dim);margin-top:3px">${merged.map(f=>f.name).slice(0,4).join(' · ')}${merged.length>4?' · …':''}</div>`;
}

async function _scanExtract() {
  const files = (window._scanFiles && window._scanFiles.length)
    ? window._scanFiles
    : (window._scanUploadedFile ? [window._scanUploadedFile] : []);
  if (!files.length) return;
  if (files.length === 1) {
    const parsed = await _scanExtractCore(files[0]);
    // Carried through _scanResult/_scanQueue to _scanOpen (round 3): the
    // side-by-side review needs the ORIGINAL file, not just the AI's reading
    // of it — nothing upstream of this point keeps a reference otherwise.
    if (parsed) parsed._scanFile = files[0];
    if (parsed) await _scanPreview(parsed);
    return;
  }
  // BATCH: σειριακό σκανάρισμα — το _scanPreview κάνει το matching και
  // αφήνει το αποτέλεσμα στο window._scanResult, το μαζεύουμε στην ουρά.
  window._scanQueue = []; window._scanQueueTotal = files.length; window._scanQueueDone = 0;
  const st = document.getElementById('scanStatus');
  for (let i = 0; i < files.length; i++) {
    if (st) { st.style.display='block';
      st.insertAdjacentHTML('afterbegin', `<div style="font-size:12px;font-weight:700;color: var(--accent-text);margin-bottom:6px">Αρχείο ${i+1}/${files.length}: ${files[i].name}</div>`); }
    try {
      window._scanResult = null;
      const parsed = await _scanExtractCore(files[i]);
      if (parsed) parsed._scanFile = files[i];   // see single-file branch above
      if (parsed) { await _scanPreview(parsed);
        if (window._scanResult) window._scanQueue.push({ ...window._scanResult, _fileName: files[i].name }); }
    } catch(e) { console.warn('[batch scan]', files[i].name, e.message); }
  }
  const n = window._scanQueue.length;
  if (!n) { toast('Κανένα αρχείο δεν σκαναρίστηκε επιτυχώς', 'error'); return; }
  if (st) st.insertAdjacentHTML('afterbegin',
    `<div class="oi-banner">
      ✓ Έτοιμα ${n}/${files.length} — οι φόρμες θα ανοίξουν μία-μία· Αποθήκευση → επόμενη.
      <button class="btn btn-success btn-sm" style="margin-left:8px" onclick="_scanQueueNext()">Άνοιγμα 1ης φόρμας →</button>
    </div>`);
  const btn = document.getElementById('btnScanGo'); if (btn) btn.style.display='none';
}

async function _scanQueueNext() {
  const q = window._scanQueue || [];
  if (!q.length) {
    if (window._scanQueueTotal > 1) toast(`Ολοκληρώθηκαν και τα ${window._scanQueueDone}/${window._scanQueueTotal} σκαν ✓`, 'success');
    window._scanQueueTotal = 0; window._scanQueueDone = 0;
    return;
  }
  const item = q.shift();
  window._scanQueueDone = (window._scanQueueDone || 0) + 1;
  // Το save-correction (submitIntlOrder) διαβάζει window._scanResult — μετά το
  // batch loop αυτό κρατούσε το ΤΕΛΕΥΤΑΙΟ αρχείο, οπότε οι διορθώσεις της
  // φόρμας i ζευγάρωναν με τα raw δεδομένα του αρχείου Ν και δηλητηρίαζαν το
  // κοινό training store (owner 12/8). Δείχνει πάντα το ΤΡΕΧΟΝ item.
  window._scanResult = { matched: item.matched, data: item.data };
  await _scanOpen(item.matched, item.data);
  setTimeout(() => {
    const t = document.getElementById('modalTitle');
    if (t && window._scanQueueTotal > 1)
      t.textContent += ` — Σκαν ${window._scanQueueDone}/${window._scanQueueTotal}${item._fileName ? ' · ' + item._fileName : ''}`;
  }, 80);
}

// ─── System prompt builder — adapts to document type ──────────────
function _intlBuildSystemPrompt(docType) {
  const baseSchema = `You are a logistics document parser for Petras Group (Greek transport company, EU operations).
Return ONLY valid JSON — no markdown, no explanation.

Output schema:
{
  "client_name": "company that issued the order",
  "client_id":   "Airtable rec id from search_clients tool, or null",
  "reference":   "transport / order / reference number (e.g. '6100080385', 'PO-3813', 'ZTM-001'). Look for: 'Transport number:', 'Order #:', 'Reference:', 'PO:', 'Reference No.', 'Auftragsnr.', 'Αρ. Παραγγελίας'. Return the numeric or alphanumeric value only (no labels). null if not found.",
  "goods": "comma-separated product descriptions (deduplicated)",
  "gross_weight_kg": number or null,
  "pallets": total pallet count across all loading stops,
  "temperature_c": number or null,
  "direction": "Export | Import",
  "price_eur": number or null,
  "confidence": "HIGH | MEDIUM | LOW",
  "field_confidence": {
    "client_name": 0.0-1.0,
    "reference": 0.0-1.0,
    "pallets": 0.0-1.0,
    "loading_stops": 0.0-1.0,
    "delivery_stops": 0.0-1.0,
    "dates": 0.0-1.0
  },
  "notes": "special instructions, trailer requirements",
  "loading_stops": [{
    "location_name": "supplier/warehouse name",
    "location_id":   "Airtable rec id from search_locations tool, or null",
    "city": "city in Latin script",
    "city_gr": "city in Greek if Greek",
    "country": "country",
    "date": "YYYY-MM-DD",
    "pallets": number,
    "ref": "this loading place's own reference if printed next to it (e.g. 'REF : 2184'), as printed, else null"
  }],
  "delivery_stops": [{
    "location_name": "consignee name",
    "location_id":   "Airtable rec id from search_locations tool, or null",
    "city": "city in Latin",
    "city_gr": "Greek if applicable",
    "country": "country",
    "date": "YYYY-MM-DD",
    "pallets": null
  }]
}

GLOBAL RULES:
- direction: if ALL loading addresses are in Greece → Export. If loading abroad → Import.
- Greek cities common: Ασπρόπυργος, Θεσσαλονίκη, Ναύπακτος, Ναύπλιο, Αγρίνιο, Βέλο, Κατερίνη, Πάτρα, Ηράκλειο
- field_confidence: 1.0 = read clearly, 0.7 = readable but ambiguous, 0.4 = barely legible
- Sum stop pallets must equal total pallets — if mismatch, lower confidence`;

  const typeSpecific = {
    CARRIER_ORDER: `\n\nDOCUMENT TYPE: Carrier Order (e.g. OGL Food Trade, Fruitservice GmbH).
- Each numbered table row group = one stop
- "Supplier" column = location_name for loading stops
- PAL column = sum per supplier group → loading_stop.pallets
- Unloading rows (↓ marker) = delivery_stops
- client_name = company name at top of document`,

    CMR: `\n\nDOCUMENT TYPE: CMR Waybill (international standard).
- Field 1 (Sender) = first loading_stop
- Field 2 (Consignee) = first delivery_stop
- Field 3 (Place of Delivery) = delivery city
- Field 4 (Place of Taking) = loading city
- Field 5 (Document attached) often references PO numbers
- Field 11 (Statistical Number) often = goods code
- Field 22 = sender signature, Field 23 = carrier, Field 24 = consignee
- Multiple senders/consignees may be listed`,

    DELIVERY_NOTE: `\n\nDOCUMENT TYPE: Greek Δελτίο Αποστολής.
- "Αποστολέας" = sender (loading_stop)
- "Παραλήπτης" = consignee (delivery_stop)
- "Είδος" / "Περιγραφή" = goods
- "Τεμάχια" or "Παλέτες" = pallets
- direction is most likely Export (Greek-issued)`,

    UNKNOWN: `\n\nDOCUMENT TYPE: Unknown — extract best-effort. Set confidence: LOW.`,
  };

  return baseSchema + (typeSpecific[docType] || typeSpecific.UNKNOWN);
}

async function _scanPreview(data) {
  const st  = document.getElementById('scanStatus');
  const btn = document.getElementById('btnScanGo');
  if (btn) { btn.disabled=false; btn.innerHTML='🤖 &nbsp;Extract & Fill Form'; }

  // Try to match client — prefer AI-supplied client_id (from tool use), then fuzzy fallback
  let clientId = '', clientLabel = '';
  if (data.client_id && typeof getRefClients === 'function') {
    const rec = (getRefClients() || []).find(c => c.id === data.client_id);
    if (rec) { clientId = rec.id; clientLabel = rec.fields?.['Company Name'] || ''; }
  }
  // v2 already matched over ALL clients in code; its "no match" means "not
  // sure" — a weaker fuzzy guess on top would prefill a wrong client silently.
  if (!clientId && data.client_name && data._engine !== 'v2') {
    // Fuzzy fallback (handles model not using tool, or unknown names)
    if (typeof scanFuzzyMatch === 'function' && typeof getRefClients === 'function') {
      const list = (getRefClients() || []).map(c => ({ id: c.id, label: c.fields?.['Company Name'] || '' })).filter(c => c.label);
      const best = scanFuzzyMatch(data.client_name, list, { threshold: 0.6, limit: 1 })[0];
      if (best) { clientId = best.id; clientLabel = best.label; }
    } else {
      const r = await _searchClients(data.client_name);
      if (r.length) { clientId = r[0].id; clientLabel = r[0].label; }
    }
  }

  // Match loading stops — prefer AI-supplied location_id, then fuzzy fallback
  const loadStops = (data.loading_stops||[]);
  if (!loadStops.length && data.loading_city) loadStops.push({location_name:'',city:data.loading_city,country:data.loading_country||'',date:data.loading_date,pallets:data.pallets});
  const _locMatch = s => {
    if (s.location_id) {
      const direct = _fhLocationsArr.find(l => l.id === s.location_id);
      if (direct) return direct;
    }
    if (data._engine === 'v2') return null;  // same reason as the client above
    // Try fuzzy first if available
    if (typeof scanFuzzyMatch === 'function') {
      const composite = [s.location_name, s.city_gr, s.city, s.country].filter(Boolean).join(' ');
      const best = scanFuzzyMatch(composite, _fhLocationsArr, { threshold: 0.55, limit: 1 })[0];
      if (best) return _fhLocationsArr.find(l => l.id === best.id);
    }
    const nm = (s.location_name||'').toLowerCase();
    const ct = (s.city||'').toLowerCase();
    const cg = (s.city_gr||'').toLowerCase();
    // Try: full name, first word of name, Greek city, Latin city
    return _fhLocationsArr.find(l=>nm && l.label.toLowerCase().includes(nm))
        || _fhLocationsArr.find(l=>nm && l.label.toLowerCase().includes(nm.split(/[\s-]+/)[0]))
        || _fhLocationsArr.find(l=>cg && l.label.toLowerCase().includes(cg))
        || _fhLocationsArr.find(l=>ct && l.label.toLowerCase().includes(ct));
  };
  for (const s of loadStops) {
    const m = _locMatch(s);
    s._locId = m?m.id:''; s._locLabel = m?m.label:(s.location_name||s.city_gr||s.city||'');
  }
  // Match delivery stops
  const delStops = (data.delivery_stops||[]);
  if (!delStops.length && data.delivery_city) delStops.push({location_name:'',city:data.delivery_city,city_gr:'',country:data.delivery_country||'',date:data.delivery_date,pallets:null});
  for (const s of delStops) {
    const m = _locMatch(s);
    s._locId = m?m.id:''; s._locLabel = m?m.label:(s.location_name||s.city_gr||s.city||'');
  }
  const loadLocId = loadStops[0]?._locId||'';
  const loadLocLabel = loadStops[0]?._locLabel||'';
  const delLocId = delStops[0]?._locId||'';
  const delLocLabel = delStops[0]?._locLabel||'';

  const conf = data.confidence||'LOW';
  const confC = conf==='HIGH'?'var(--ok)':conf==='MEDIUM'?'var(--warn)':'var(--danger)';

  const row = (label, val, matched) => val ? `
    <div class="detail-field">
      <span class="detail-field-label">${label}</span>
      <span class="detail-field-value" style="display:flex;align-items:center;gap:6px">
        ${val}
        <span style="font-size:11px;font-weight:600;color:${matched?'var(--ok)':'var(--warn)'};letter-spacing:0.5px">
          ${matched?'✓':'⚠'}
        </span>
      </span>
    </div>` : '';

  st.style.display='block';
  st.innerHTML = `
    <div style="background:var(--surface-sunken);border:1px solid var(--border);border-radius:6px;padding:12px;margin-bottom:4px">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;gap:8px;flex-wrap:wrap">
        <span class="detail-section-title" style="margin:0">AI Extraction
          ${data._docType && data._docType !== 'UNKNOWN' ? `<span class="scan-doc-type-badge">${data._docType.replace('_',' ')}</span>` : ''}
        </span>
        <span style="display:flex;align-items:center;gap:8px">
          ${data._modelLabel ? `<span style="font-size:11px;color:var(--text-mid)">${escapeHtml(data._modelLabel)}</span>` : ''}
          <span style="font-size:11px;font-weight:600;letter-spacing:1px;color:${confC}">${conf}</span>
        </span>
      </div>
      ${row('Client',   escapeHtml(clientLabel||data.client_name), !!clientId)}
      ${data.reference ? row('Reference', escapeHtml(String(data.reference)), true) : ''}
      ${/* s.country is whatever spelling the AI extracted from the document; countryName()
            returns it unchanged when unrecognised (K3), so this only ever improves the
            fallback line and never masks a real extraction miss. */''}
      ${loadStops.map((s,i)=>_scanStopRow('L'+i, row('Loading '+(loadStops.length>1?i+1:''), escapeHtml(s._locLabel||s.city+(s.country?', '+(typeof countryName==='function'?countryName(s.country):s.country):'')), !!s._locId), s)).join('')}
      ${delStops.map((s,i)=>_scanStopRow('D'+i, row('Delivery '+(delStops.length>1?i+1:''), escapeHtml(s._locLabel||s.city+(s.country?', '+(typeof countryName==='function'?countryName(s.country):s.country):'')), !!s._locId), s)).join('')}
      ${row('Load Date',  escapeHtml(data.loading_date),  true)}
      ${row('Del Date',   escapeHtml(data.delivery_date),  true)}
      ${row('Goods',      escapeHtml(data.goods),          true)}
      ${row('Weight',     data.gross_weight_kg?escapeHtml(data.gross_weight_kg)+' kg':null, true)}
      ${row('Pallets',    data.pallets?escapeHtml(String(data.pallets)):null, true)}
      ${row('Temp',       data.temperature_c!=null?escapeHtml(data.temperature_c)+' °C':null, true)}
      ${row('Direction',  escapeHtml(data.direction), true)}
      ${data.notes?`<div style="margin-top:8px;font-size:11px;color:var(--text-dim);font-style:italic">ℹ ${escapeHtml(data.notes)}</div>`:''}
    </div>
    <div style="font-size:11px;color:var(--text-dim);text-align:center;padding-top:4px">
      ⚠ = δεν βρέθηκε match · αποθήκευση ως νέα τοποθεσία, ή επιλογή στη φόρμα
    </div>`;

  // Store result globally — avoids JSON encoding issues in onclick
  // Λογικοί έλεγχοι (#5): ημερομηνίες/παλέτες/θερμοκρασία πριν το preview.
  try {
    const warns = [];
    const _ld = data.loading_date ? new Date(data.loading_date) : null;
    const _dd = data.delivery_date ? new Date(data.delivery_date) : null;
    if (_ld && _dd && !isNaN(_ld) && !isNaN(_dd) && _dd < _ld) warns.push('Η παράδοση είναι ΠΡΙΝ τη φόρτωση — έλεγξε τις ημερομηνίες');
    // the capacity for the scanned pallet type (only v2 reads it; none = euro), as the form counts (core/load-plan.js)
    const palCap = LoadPlan.tally([{ n: data.pallets, type: data.pallet_type }]).cap;
    if (data.pallets && data.pallets > palCap) warns.push(`Παλέτες ${data.pallets} > ${palCap} (χωρητικότητα φορτηγού)`);
    if (data.temperature_c != null && (data.temperature_c < -30 || data.temperature_c > 30)) warns.push(`Θερμοκρασία ${data.temperature_c}°C εκτός λογικού εύρους`);
    // v2 stop dates live on the stops (the top-level dates above are v1-only).
    if (data._engine === 'v2') {
      const lds = (data.loading_stops || []).map(s => s.date).filter(Boolean).sort();
      const dds = (data.delivery_stops || []).map(s => s.date).filter(Boolean).sort();
      if (lds.length && dds.length && dds[0] < lds[lds.length - 1]) warns.push('Η παράδοση είναι ΠΡΙΝ τη φόρτωση — έλεγξε τις ημερομηνίες');
      (data._v2?.warnings || []).forEach(w => warns.push(escapeHtml(w)));
    }
    if (warns.length && st) st.insertAdjacentHTML('afterbegin', warns.map(w =>
      `<div class="oi-banner oi-banner-warn">⚠ ${w}</div>`).join(''));
  } catch (e) {}
  // Φύλακας διπλοεγγραφών (#5, owner 10/8): ίδιο Reference ήδη στο σύστημα;
  try {
    if (data.reference) {
      const esc = String(data.reference).replace(/'/g, "\\'");
      const dups = await atGetAll(TABLES.ORDERS, { filterByFormula: `{Reference}='${esc}'` }, false);
      if (dups && dups.length) {
        data._dupRef = dups[0].id;
        if (st) st.insertAdjacentHTML('afterbegin',
          `<div class="oi-banner oi-banner-bad">⚠ Υπάρχει ήδη παραγγελία με Reference «${escapeHtml(String(data.reference))}» — πιθανό διπλό, έλεγξε πριν την αποθήκευση.</div>`);
        toast(`⚠ Το Reference «${data.reference}» υπάρχει ήδη — πιθανό διπλό`, 'warn');
      }
    }
  } catch (e) {}
  window._scanResult = { matched: {clientId,clientLabel,loadLocId,loadLocLabel,delLocId,delLocLabel,loadStops,delStops}, data };

  // Update footer
  document.getElementById('modalFooter').innerHTML = `
    <button class="btn btn-ghost" onclick="closeModal()">Άκυρο</button>
    <button class="btn btn-ghost" onclick="openIntlScan()">↩ Νέα σάρωση</button>
    <button class="btn btn-success" onclick="_scanOpenStored()">Άνοιγμα φόρμας →</button>`;

  // Duplicate detection — fire-and-forget. If we find an existing order with
  // the same Reference, prepend a warning banner with link to open it.
  if (data.reference && typeof findDuplicateOrders === 'function') {
    findDuplicateOrders(data.reference, TABLES.ORDERS).then(dupes => {
      if (!dupes.length) return;
      const dupListHtml = dupes.map(d => {
        const f = d.fields;
        const loadDate = (f['Loading DateTime']||'').substring(0,10);
        // Δ2: 'Order Number' never reaches the browser; the Reference is the
        // number the team knows the order by.
        const orderNo = f['Reference'] || '—';
        return `<li style="margin:4px 0">
          <a href="#" onclick="event.preventDefault();closeModal();OrdersHub.openOrder('intl','${d.id}')">Παραγγελία ${escapeHtml(String(orderNo))}</a>
          <span style="font-size:11px"> · ${loadDate||'χωρίς ημερομηνία'} · ${escapeHtml(_clientName(f)||'—')}</span>
        </li>`;
      }).join('');
      st.insertAdjacentHTML('afterbegin', `
        <div class="oi-banner oi-banner-warn">
          <div style="font-size:13px">⚠ Πιθανό διπλό</div>
          <small>Βρέθηκε ήδη παραγγελία με Reference <strong>${escapeHtml(String(data.reference))}</strong>:</small>
          <ul style="margin:4px 0 0 16px;padding:0;font-size:12px;font-weight:400">${dupListHtml}</ul>
        </div>`);
    });
  }
}

// A stop row of the scan preview; an unmatched stop gets the inline
// «νέα τοποθεσία» control (T44, modules/locations.js locScanNewHTML). On save
// the stop is linked (its _locId is what _scanOpen puts on the order's stop)
// and its row turns ✓ with the new label.
function _scanStopRow(key, rowHtml, s) {
  if (!rowHtml) return '';
  if (s._locId || typeof locScanNewHTML !== 'function') return rowHtml;
  // Unique per render: a slow save from the previous scan must repaint its own row, not this one.
  const wrap = 'scanStop_' + key + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  return `<div id="${wrap}">${rowHtml}</div>` + locScanNewHTML('i' + key, s, (item) => {
    s._locId = item.id; s._locLabel = item.label;
    const v = document.querySelector('#' + wrap + ' .detail-field-value');
    if (v) v.innerHTML = `${escapeHtml(item.label)} <span style="font-size:11px;font-weight:600;color:var(--ok);letter-spacing:0.5px">✓</span>`;
  });
}

async function _scanOpenStored() {
  const r = window._scanResult;
  if (r) await _scanOpen(r.matched, r.data);
}

// What a scan puts into the form: the order's fields, the client's label and the points. Shared by the scan of one
// order (_scanOpen) and by «Από αρχείο» inside a groupage (modules/orders_intl_group.js), so both fill a form alike.
function _scanFormArgs(matched, data) {
  const f = {};
  if (matched.clientId) f['Client'] = [matched.clientId];
  if (data.reference)   f['Reference'] = String(data.reference);
  if (data.goods)       f['Goods']  = data.goods;
  if (data.notes)       f['Notes']  = String(data.notes);
  if (data.gross_weight_kg) f['Gross Weight kg'] = data.gross_weight_kg;
  if (data.temperature_c!=null) { f['Temperature °C'] = data.temperature_c; f['Refrigerator Mode'] = 'Continuous'; }
  if (data.direction)   f['Direction'] = data.direction;
  if (data.price_eur)   f['Price'] = data.price_eur;
  if (data.pallet_type) f['Pallet Type'] = data.pallet_type;   // only v2 extracts it (EUR/CHEP/Industrial)
  // Default Type for international orders (if AI didn't say otherwise)
  if (!f['Type']) f['Type'] = 'International';

  // Build synthetic stops in ORDER_STOPS shape so the form's stop renderer
  // picks them up via the new _scanPrefill path in _openModal.
  const ls = matched.loadStops || [];
  const ds = matched.delStops || [];
  // One REF per loading place (owner 15/11, a DPS confirmation: three Berglandmilch plants, three REFs). v2 reads
  // each stop's «ref»; before, it was dropped here and only one number reached the order. With two or more
  // different REFs the order's Reference lists them all (the card, the list search and the duplicate check read
  // the order's), unless the document printed an order number of its own; each stop keeps its own in its cell.
  const stopRef = s => String((s && (s.ref || s.reference)) || '').trim();
  const lRefs = [...new Set(ls.map(stopRef).filter(Boolean))];
  if (lRefs.length > 1 && (!f['Reference'] || lRefs.includes(f['Reference']))) f['Reference'] = lRefs.join(', ');
  else if (!f['Reference'] && lRefs.length === 1) f['Reference'] = lRefs[0];
  // The new form's hours (111, owner 8/11): scan v2 reads each stop's «time» («08:00», «08:00-12:00», «0700-1100»).
  // Two times = from–to; one = an appointment, from and to the same («08:00» → 08:00–08:00, owner 9/11: a lone time on
  // an order is a slot), «to» alone when the word says a deadline («bis», «until», «έως», «latest», «by»), «from» alone
  // when the word says so («ab», «from», «από», «nach»: the text is explicit, never an appointment);
  // anything else stays out (the slot is still in the notes the scan writes). The field holds only the time.
  const hrs = s => {
    const txt = String((s && s.time) || '');
    const m = (txt.match(/\b\d{1,2}[:.]?\d{2}\b/g) || []).map(_oiHm).filter(v => _OI_HM_RE.test(v));
    const until = m.length === 1 && /\b(bis|until|till|by|latest|sp[aä]testens|before)\b|έως|μέχρι|<|≤/i.test(txt);
    const from = m.length === 1 && !until && /\b(ab|from|after|nach|since|frühestens)\b|από|>|≥/i.test(txt);
    return { [F.STOP_TIME_FROM]: until ? null : (m[0] || null), [F.STOP_TIME_TO]: until ? m[0] : from ? null : (m[1] || m[0] || null) };
  };
  const loadStops = ls.map((s, i) => ({
    fields: Object.assign({
      [F.STOP_NUMBER]:   i + 1,
      [F.STOP_TYPE]:     'Loading',
      [F.STOP_LOCATION]: s._locId ? [s._locId] : null,
      [F.STOP_PALLETS]:  s.pallets != null ? s.pallets : 0,
      [F.STOP_DATETIME]: s.date || data.loading_date || '',
      [F.STOP_REF]:      stopRef(s) || null,
    }, hrs(s)),
  }));
  const unloadStops = ds.map((s, i) => {
    // For deliveries, sum up loading pallets if no per-stop pallets specified
    const totalLoadingPallets = ls.reduce((sum, x) => sum + (x.pallets || 0), 0) || data.pallets || 0;
    return {
      fields: Object.assign({
        [F.STOP_NUMBER]:   i + 1,
        [F.STOP_TYPE]:     'Unloading',
        [F.STOP_LOCATION]: s._locId ? [s._locId] : null,
        [F.STOP_PALLETS]:  s.pallets != null ? s.pallets : (ds.length === 1 ? totalLoadingPallets : 0),
        [F.STOP_DATETIME]: s.date || data.delivery_date || '',
      }, hrs(s)),
    };
  });

  // Date fallbacks for legacy form fields (in case scan returned no stops)
  if (!ls.length && data.loading_date)  f['Loading DateTime']  = data.loading_date;
  if (!ds.length && data.delivery_date) f['Delivery DateTime'] = data.delivery_date;

  // Register matched locations + client in maps so autocomplete shows the label
  [...ls, ...ds].forEach(s => { if (s._locId && s._locLabel) _fhLocationsMap[s._locId] = s._locLabel; });
  if (matched.clientId && matched.clientLabel) _fhClientsMap[matched.clientId] = matched.clientLabel;
  return { f, label: matched.clientLabel, prefill: { loadStops, unloadStops } };
}

async function _scanOpen(matched, data) {
  const a = _scanFormArgs(matched, data);
  closeModal();
  // Pass scan-derived stops via 4th arg so _openModal can render them
  await _openModal(null, a.f, a.label, a.prefill);

  // Owner 28/9: the side-by-side review UI (round 3) is gone — the scan opens
  // the plain form, same as before round 3. Only the ORIGINAL file survives,
  // so it can still be uploaded after save (core/order-docs.js,
  // handleOrderSaved). Cleared in closeModal() if the form is closed/
  // cancelled without saving, so a stale scan's file never attaches to a
  // later, unrelated (e.g. hand-typed) order.
  if (data._scanFile) window._scanPendingDoc = { file: data._scanFile, source: 'scan' };
}

// Owner 28/9: orders have ONLY «Διαγραφή» — the soft «Ακύρωση» (Status
// 'Cancelled') was removed here, in orders_natl and on the pre-order. A
// cancelled row stayed on Weekly/Daily as a live order (order 394), and the
// team deleted anyway (24 deleted vs 1 cancelled). Legacy 'Cancelled' rows
// still render with their label (_OI_STATUS). docs/DECISION_LOG.md 28/9.
// ═══════════════════════════════════════════════════════════════
// DELETE — hard cascade. Removes the ORDER record + ALL linked
// downstream records (NL, GL, CL, RAMP, PALLET_LEDGER, ORDER_STOPS).
// The only way an order leaves (owner 28/9 — no more «Ακύρωση»).
// opts.rerender: the page to repaint afterwards (the pre-order delete on
// Weekly/Daily passes its own); default = the orders list.
// ═══════════════════════════════════════════════════════════════
// Round 1 O9 (critic-1 C1-07): a piece or a lot says what it is before it
// goes — the generic warning (NAT_LOADS, RAMP, «ΔΕΝ ΑΝΑΙΡΕΙΤΑΙ») scared the
// dispatcher off a 4-pallet loose piece and named none of what happens: its
// pallets go back to the lot. The record comes from what is on screen (the
// list, the Weekly, its shelf), else one read; unknown → the generic text.
async function _oiDeleteConfirmText(recId) {
  let f = (INTL_ORDERS.data || []).find(r => r.id === recId)?.fields;
  const W = window.WINTL && WINTL.data;
  if (!f && W) f = [...(W.exports || []), ...(W.imports || []), ...((W.stock && W.stock.loose) || [])].find(r => r && r.id === recId)?.fields;
  if (!f && typeof OrdersStock !== 'undefined' && OrdersStock._rec(recId)) {
    try { f = (await atGetOne(TABLES.ORDERS, recId))?.fields; } catch (e) { f = null; }
  }
  // The order in words (owner 8/11, core/plain-ref.js): until then the generic
  // question named no order at all, the piece / lot question named «#1229».
  const words = (f && typeof PlainRef !== 'undefined' && PlainRef.orderOf(f)) || '';
  const generic = '🛑 ΔΙΑΓΡΑΦΗ ' + (words ? 'της παραγγελίας ' + words : 'International Order') + ';\n\nΑυτό θα σβήσει ΚΑΙ:\n• Τα linked NAT_LOADS\n• GROUPAGE LINES + CONS_LOADS\n• RAMP records\n• PALLET LEDGER entries\n• ORDER_STOPS\n\nΗ ΕΝΕΡΓΕΙΑ ΔΕΝ ΑΝΑΙΡΕΙΤΑΙ.\n\nΕίσαι σίγουρος;';
  if (!f || typeof OrdersStock === 'undefined') return generic;
  const num = words || 'χωρίς στοιχεία';
  const pal = Number(f['Total Pallets']) || 0;
  if (OrdersStock.isPiece(f)) return `Διαγραφή κομματιού ${num} — οι ${pal}p γυρίζουν στην παρτίδα από την οποία βγήκε.\n\nΣυνέχεια;`;
  if (OrdersStock.isLot(f)) return `Διαγραφή παρτίδας ${num} (${pal}p) — το απόθεμα φεύγει μαζί της. Η βάση την αρνείται αν έχουν βγει κομμάτια ή αν τιμολογήθηκε.\n\nΣυνέχεια;`;
  return generic;
}
// Owner, dispatcher and accountant delete an international order (owner 4/12/2026, ops T162): the Worker refuses every other
// role (ORDER_DELETE_ROLES in worker/src/index.js), so the front hides the button and stops here before the confirm.
// Same list as _NATL_DELETE_ROLES; tests/order-delete-roles.test.mjs keeps the three equal.
const _INTL_DELETE_ROLES = ['owner', 'dispatcher', 'accountant'];
function _oiCanDelete() { return _INTL_DELETE_ROLES.includes(typeof ROLE !== 'undefined' ? ROLE : ''); }
async function deleteIntlOrder(recId, opts) {
  if (!_oiCanDelete()) { toast('Παραγγελία σβήνουν μόνο owner, dispatcher και accountant', 'warn'); return; }
  if (!confirm(await _oiDeleteConfirmText(recId))) return;

  try {
    toast('Διαγραφή παραγγελίας...', 'info');
    let _delFail = 0;

    // 0. The ORDER itself goes FIRST (13/9 dispatcher audit, same as
    // deleteNatlOrder; since 4/12 owner and dispatcher delete any order, T162): a dispatcher could then delete only split legs, so the old
    // order-last flow removed every child (loads, stops, ramp, PA) and then got
    // 403 on the order — a live «zombie» with nothing under it. A refused delete
    // now stops here, before anything is touched, and says why. The child
    // lookups below still resolve the legacy id (resolveLegacyToIds does not
    // filter deleted rows), so the cascade is unchanged.
    try {
      // F5 Ε19: a delete with consequences (428) is shown and confirmed first (core/api.js atWithDeleteConfirm)
      await atWithDeleteConfirm((tok) => (typeof atSoftDelete === 'function'
        ? atSoftDelete(TABLES.ORDERS, recId, { confirmToken: tok }) : atDelete(TABLES.ORDERS, recId, { confirmToken: tok })));
    } catch(e) {
      const m = String(e && e.message || e);
      // DL-03 + AU-07 (impact map 4/10): a refusal the Worker DESIGNED — a 422
      // such as STOCK_RULE «Το κομμάτι είναι σε φορτηγό — …» — is the reason
      // the user needs, and _atRetry has already logged it once ('_atRetry
      // 422'). The generic text hid it and the second logError doubled every
      // refusal in app_errors. core/api.js throws such answers (400/403/422)
      // with _noRetry and the Worker's own message — it does not carry
      // error.type — so _noRetry is the marker: shown as is, logged once.
      const designed = !!(e && e._noRetry);
      // _atRetry has ALREADY put the Worker's Greek answer on screen (a rule's
      // «no», e._rule, or another 4xx): repeating it as a second toast was the
      // same sentence twice (round-1 K1). Only the 403 gets its own pointer;
      // a designed refusal gets only the context (round 1b, D2): what did
      // not happen — the reason is the line above it.
      if (/403|forbidden|δικαίωμα/i.test(m)) toast('Χωρίς δικαίωμα διαγραφής παραγγελίας — ζήτα από τον owner', 'danger');
      else if (designed) toast('Η διαγραφή δεν έγινε — δεν άλλαξε τίποτα', 'warn');
      else toast('Η διαγραφή απέτυχε — δεν άλλαξε τίποτα', 'danger');
      if (!designed && typeof logError === 'function') logError(e, 'deleteIntlOrder (order first) ' + recId);
      return;
    }

    // 1. Delete NAT_LOADS (Direct VS) linked to this ORDER
    try {
      // No fields[] constraint — atDelete only needs IDs which Airtable always returns.
      // Specifying a field name that may not exist (Name) caused 422 errors on cascade.
      const nls = await atGetAll(TABLES.NAT_LOADS, {
        filterByFormula: `{Source Record}="${recId}"`,
      }, false);
      for (const nl of nls) {
        try { await atDelete(TABLES.NAT_LOADS, nl.id); } catch(e) { _delFail++; console.warn('NL delete:', e); }
      }
      if (nls.length) _tmsLog(`Deleted ${nls.length} NAT_LOADS for ORDER ${recId}`);
    } catch(e) { _delFail++; console.warn('NL cleanup error:', e); }

    // 2. Delete GL lines + linked CL + CL-linked NL (cascade through groupage)
    try {
      const gls = await atGetAll(TABLES.GL_LINES, {
        filterByFormula: `FIND("${recId}",ARRAYJOIN({Linked International Order},","))>0`,
        fields: ['Status']
      }, false);
      for (const gl of gls) {
        try {
          const cls = await atGetAll(TABLES.CONS_LOADS, {
            filterByFormula: `FIND("${gl.id}",ARRAYJOIN({Groupage Lines},","))>0`,
          }, false);
          for (const cl of cls) {
            // 13/9: a groupage truck (CL + its national load) is shared by N
            // orders — it survives while any line NOT belonging to this order
            // is still Assigned on it (same guard as deleteNatlOrder).
            let others = [];
            try { others = await clOtherAssignedLines(cl.id, gls.map(x => x.id)); } // core/order-sync.js — the one copy (A4)
            catch(e) { _delFail++; console.warn('CL share check:', e); continue; }
            if (others.length) continue;
            try {
              const nlsFromCL = await atGetAll(TABLES.NAT_LOADS, {
                filterByFormula: `FIND("${cl.id}",ARRAYJOIN({Source Consolidated Load},","))>0` /* 13/9: groupage loads link via the CL FK, never Source Record */,
              }, false);
              for (const nl of nlsFromCL) { try { await atDelete(TABLES.NAT_LOADS, nl.id); } catch(e) { _delFail++; } }
            } catch(e) { _delFail++; console.warn('NL-CL cleanup:', e); }
            try { await atDelete(TABLES.CONS_LOADS, cl.id); } catch(e) { _delFail++; console.warn('CL delete:', e); }
          }
        } catch(e) { _delFail++; console.warn('CL cleanup:', e); }
        try { await atSafePatch(TABLES.GL_LINES, gl.id, { Status: 'Unassigned' }); } catch(e) { _delFail++; console.warn('GL unassign:', e); } // never-delete rule (13/9): the DB refuses DELETE anyway
      }
      if (gls.length) _tmsLog(`Deleted ${gls.length} GL + linked CL/NL for ORDER ${recId}`);
    } catch(e) { _delFail++; console.warn('GL cleanup error:', e); }

    // 3. Delete RAMP records linked to this ORDER
    try {
      const ramps = await atGetAll(TABLES.RAMP, {
        filterByFormula: `FIND("${recId}",ARRAYJOIN({Order},","))>0`,
      }, false);
      for (const r of ramps) {
        try { await atDelete(TABLES.RAMP, r.id); } catch(e) { _delFail++; console.warn('Ramp delete:', e); }
      }
      if (ramps.length) _tmsLog(`Deleted ${ramps.length} RAMP records for ORDER ${recId}`);
    } catch(e) { _delFail++; console.warn('Ramp cleanup:', e); }

    // Παλέτες Φ2: pending φεύγουν, confirmed μένουν (ιστορικό)
    if (typeof rtOnOrderDeleted === 'function') await rtOnOrderDeleted(recId);
    if (typeof plOnOrderDeleted === 'function') await plOnOrderDeleted(recId, 'intl');

    // 5. ORDER_STOPS: the database removes them in the SAME transaction as the
    // order — every ORDERS DELETE goes through delete_order_cascade (Worker
    // handleOrderCascadeDelete); measured 29/9: order 400's 3 stops carry the
    // order's own deleted_at. The front used to reload the stops here via
    // stopsLoad → atGetOne(the order it had just deleted) → «Record not found»
    // toast + app_errors after a SUCCESSFUL delete (owner 08:59, Παντελής 09:41).

    // 5b. Delete PARTNER_ASSIGN records linked to this ORDER
    try {
      const pas = await atGetAll(TABLES.PARTNER_ASSIGN, {
        filterByFormula: `FIND("${recId}",ARRAYJOIN({${F.PA_ORDER}},","))>0`,
      }, false);
      for (const pa of pas) {
        try { await atDelete(TABLES.PARTNER_ASSIGN, pa.id); } catch(e) { _delFail++; console.warn('PA delete:', e); }
      }
      if (pas.length) _tmsLog(`Deleted ${pas.length} PARTNER_ASSIGN for ORDER ${recId}`);
    } catch(e) { _delFail++; console.warn('PA cleanup:', e); }

    // 6. (the ORDER itself was soft-deleted in step 0)
    invalidateCache(TABLES.ORDERS);
    invalidateCache(TABLES.NAT_LOADS);
    invalidateCache(TABLES.GL_LINES);
    invalidateCache(TABLES.CONS_LOADS);
    invalidateCache(TABLES.RAMP);

    toast(_delFail ? `Order deleted (${_delFail} linked records failed — δες error log)` : 'Order deleted', _delFail ? 'warn' : 'success');
    if (_delFail && typeof logError === 'function') logError(new Error(`Cascade delete: ${_delFail} sub-deletes failed`), 'deleteIntlOrder ' + recId);
    document.getElementById('intlDetail')?.classList.add('hidden');
    await ((opts && opts.rerender) || renderOrdersIntl)();
  } catch(e) {
    // Clean user message; raw error to the persistent log, not the toast.
    reportError('Η διαγραφή απέτυχε — δοκιμάστε ξανά');
    if (typeof logError === 'function') logError(e, 'deleteIntlOrder ' + recId);
  }
}

// ═══════════════════════════════════════════════════════════════
// CLEANUP ORPHAN GROUPAGE LINES — finds GL records whose linked
// parent order no longer exists, plus their linked CL + NL +
// PALLET LEDGER + RAMP records, and deletes the lot.
//
// Use this when you've manually deleted orders in Airtable (bypassing
// the TMS cascade) and now see ghost lines in National Pick Ups.
//
// Run from console: cleanupOrphanGL()
// ═══════════════════════════════════════════════════════════════
async function cleanupOrphanGL() {
  toast('Σαρώνω τα GROUPAGE LINES…', 'info');
  let allGL, allIntl, allNatl;
  try {
    [allGL, allIntl, allNatl] = await Promise.all([
      atGetAll(TABLES.GL_LINES, {}, false),
      atGetAll(TABLES.ORDERS, { fields: ['Direction'] }, false),
      atGetAll(TABLES.NAT_ORDERS, { fields: ['Direction'] }, false),
    ]);
  } catch(e) {
    reportError('Η σάρωση GROUPAGE LINES απέτυχε', e);
    return;
  }

  const validIds = new Set([...allIntl.map(r => r.id), ...allNatl.map(r => r.id)]);

  // Find GL records whose every parent link points to a non-existent order
  const orphans = allGL.filter(gl => {
    const intlLinks = gl.fields['Linked International Order'] || [];
    const natlLinks = gl.fields['Linked National Order'] || [];
    const allLinks = [...intlLinks, ...natlLinks];
    if (!allLinks.length) return true;  // GL with no parent at all → orphan
    return !allLinks.some(id => validIds.has(id));  // none of the parents exist
  });

  if (!orphans.length) {
    toast('Δεν βρέθηκαν orphans — όλα καθαρά', 'success');
    return;
  }

  const ok = confirm(
    `Βρέθηκαν ${orphans.length} orphan GROUPAGE LINES (parent order δεν υπάρχει).\n\n` +
    `Θα διαγραφούν αυτά + τα linked CONS_LOADS + NAT_LOADS που εξαρτώνται.\n\n` +
    `Συνέχεια;`
  );
  if (!ok) return;

  let _delFail = 0;

  for (const gl of orphans) {
    try {
      // Cascade through groupage: GL → CL → NL
      try {
        const cls = await atGetAll(TABLES.CONS_LOADS, {
          filterByFormula: `FIND("${gl.id}",ARRAYJOIN({Groupage Lines},","))>0`,
        }, false);
        for (const cl of cls) {
          try {
            const nlsFromCL = await atGetAll(TABLES.NAT_LOADS, {
              filterByFormula: `FIND("${cl.id}",ARRAYJOIN({Source Consolidated Load},","))>0` /* 13/9: groupage loads link via the CL FK, never Source Record */,
            }, false);
            for (const nl of nlsFromCL) {
              try { await atDelete(TABLES.NAT_LOADS, nl.id); } catch(e) { _delFail++; }
            }
          } catch(e) { _delFail++; }
          try { await atDelete(TABLES.CONS_LOADS, cl.id); } catch(e) { _delFail++; }
        }
      } catch(e) { _delFail++; }
      // Delete the GL itself
      try { await atSafePatch(TABLES.GL_LINES, gl.id, { Status: 'Unassigned' }); } catch(e) { _delFail++; console.warn('orphan GL unassign:', e); }
    } catch(e) { _delFail++; }
  }

  invalidateCache(TABLES.GL_LINES);
  invalidateCache(TABLES.CONS_LOADS);
  invalidateCache(TABLES.NAT_LOADS);

  const msg = _delFail
    ? `Καθαρίστηκαν ${orphans.length - _delFail} orphans (${_delFail} failed — δες error log)`
    : `Καθαρίστηκαν ${orphans.length} orphan GROUPAGE LINES + linked records`;
  toast(msg, _delFail ? 'warn' : 'success');
  if (_delFail && typeof logError === 'function') {
    logError(new Error(`cleanupOrphanGL: ${_delFail} sub-deletes failed`), 'cleanupOrphanGL');
  }
}

// ═══════════════════════════════════════════════════════════════
// CLEANUP ORPHANS (full sweep) — finds + deletes records whose
// parent order/load no longer exists. Covers:
//   • GROUPAGE_LINES + linked CONS_LOADS + NAT_LOADS
//   • PARTNER_ASSIGN
//   • RAMP records
//   • NAT_LOADS (Direct VS) with no Source Record
//
// Run from console: cleanupOrphans()
// ═══════════════════════════════════════════════════════════════
async function cleanupOrphans() {
  toast('Σαρώνω ολόκληρη τη βάση…', 'info');
  let allGL, allPA, allRamp, allDirNL, allIntl, allNatl, allNL;
  try {
    [allGL, allPA, allRamp, allNL, allIntl, allNatl] = await Promise.all([
      atGetAll(TABLES.GL_LINES, {}, false),
      atGetAll(TABLES.PARTNER_ASSIGN, {}, false),
      atGetAll(TABLES.RAMP, {}, false),
      atGetAll(TABLES.NAT_LOADS, {}, false),
      atGetAll(TABLES.ORDERS, { fields: ['Direction'] }, false),
      atGetAll(TABLES.NAT_ORDERS, { fields: ['Direction'] }, false),
    ]);
  } catch(e) {
    reportError('Η σάρωση απέτυχε', e);
    return;
  }

  const validOrderIds = new Set([...allIntl.map(r => r.id), ...allNatl.map(r => r.id)]);
  const validNLIds = new Set(allNL.map(r => r.id));

  // Orphan GL: no parent order link OR all linked orders have been deleted
  const orphGL = allGL.filter(gl => {
    const links = [...(gl.fields['Linked International Order'] || []), ...(gl.fields['Linked National Order'] || [])];
    if (!links.length) return true;
    return !links.some(id => validOrderIds.has(id));
  });

  // Orphan PA: linked Order field set but record gone (skip if linked via Nat Load with valid NL)
  const orphPA = allPA.filter(pa => {
    const orderLinks = pa.fields[F.PA_ORDER] || [];
    const nlLinks = pa.fields[F.PA_NAT_LOAD] || [];
    if (!orderLinks.length && !nlLinks.length) return true;
    const orderOk = orderLinks.some(id => validOrderIds.has(id));
    const nlOk = nlLinks.some(id => validNLIds.has(id));
    return !orderOk && !nlOk;
  });

  // Orphan RAMP: linked Order or National Order set but record gone
  const orphRamp = allRamp.filter(r => {
    const ordLinks = [...(r.fields['Order'] || []), ...(r.fields['National Order'] || [])];
    if (!ordLinks.length) return false;  // standalone manual ramp entries are valid, not orphans
    return !ordLinks.some(id => validOrderIds.has(id));
  });

  // Orphan NAT_LOADS (Direct VS) — Source Record points to deleted ORDER
  const orphDirNL = allNL.filter(nl => {
    const src = nl.fields['Source Record'];
    if (!src) return false;  // groupage NLs don't have Source Record, skip
    return !validOrderIds.has(src);
  });

  const total = orphGL.length + orphPA.length + orphRamp.length + orphDirNL.length;
  if (!total) {
    toast('Δεν βρέθηκαν orphans — όλα καθαρά', 'success');
    return;
  }

  const breakdown =
    `• ${orphGL.length} GROUPAGE LINES (+ linked CL/NL)\n` +
    `• ${orphPA.length} PARTNER ASSIGNMENTS\n` +
    `• ${orphRamp.length} RAMP records\n` +
    `• ${orphDirNL.length} NAT_LOADS (Direct VS)`;

  if (!confirm(`Βρέθηκαν ${total} orphan records:\n\n${breakdown}\n\nΣυνέχεια διαγραφής;`)) return;

  let _delFail = 0;

  // Delete GL chain
  for (const gl of orphGL) {
    try {
      const cls = await atGetAll(TABLES.CONS_LOADS, {
        filterByFormula: `FIND("${gl.id}",ARRAYJOIN({Groupage Lines},","))>0`,
      }, false);
      for (const cl of cls) {
        const clNLs = await atGetAll(TABLES.NAT_LOADS, { filterByFormula: `FIND("${cl.id}",ARRAYJOIN({Source Consolidated Load},","))>0` /* 13/9: groupage loads link via the CL FK, never Source Record */ }, false);
        for (const nl of clNLs) { try { await atDelete(TABLES.NAT_LOADS, nl.id); } catch(e) { _delFail++; } }
        try { await atDelete(TABLES.CONS_LOADS, cl.id); } catch(e) { _delFail++; }
      }
      try { await atSafePatch(TABLES.GL_LINES, gl.id, { Status: 'Unassigned' }); } catch(e) { _delFail++; }
    } catch(e) { _delFail++; }
  }

  // Delete PAs
  for (const pa of orphPA) {
    try { await atDelete(TABLES.PARTNER_ASSIGN, pa.id); } catch(e) { _delFail++; }
  }

  // Delete RAMP
  for (const r of orphRamp) {
    try { await atDelete(TABLES.RAMP, r.id); } catch(e) { _delFail++; }
  }

  // Delete Direct VS NLs
  for (const nl of orphDirNL) {
    try { await atDelete(TABLES.NAT_LOADS, nl.id); } catch(e) { _delFail++; }
  }

  invalidateCache(TABLES.GL_LINES);
  invalidateCache(TABLES.CONS_LOADS);
  invalidateCache(TABLES.NAT_LOADS);
  invalidateCache(TABLES.PARTNER_ASSIGN);
  invalidateCache(TABLES.RAMP);

  const msg = _delFail
    ? `Καθαρίστηκαν ${total - _delFail} orphans (${_delFail} failed)`
    : `Καθαρίστηκαν ${total} orphan records επιτυχώς`;
  toast(msg, _delFail ? 'warn' : 'success');
  if (_delFail && typeof logError === 'function') {
    logError(new Error(`cleanupOrphans: ${_delFail} sub-deletes failed`), 'cleanupOrphans');
  }
}

// Expose functions used from onclick/onchange/oninput/onblur handlers
// SW-6: the in-app pallet modal (modules/pallet_upload.js) saves sheet flags
// on the order, but the detail panel kept showing stale data — the dead
// iframe-close that used to refresh never ran. Single public hook: refetch
// one order into the store and repaint. Called by closePalletUpload().
async function _intlRefreshOrder(orderId) {
  try {
    const fresh = await atGetOne(TABLES.ORDERS, orderId);
    if (fresh && fresh.fields) {
      const idx = INTL_ORDERS.data.findIndex(r => r.id === orderId);
      if (idx >= 0) INTL_ORDERS.data[idx] = fresh;
      _intlRepaintOne(fresh);
    }
    invalidateCache(TABLES.ORDERS);
    if (INTL_ORDERS.selectedId === orderId) selectIntlOrder(orderId);
  } catch (e) { logError(e, 'orders_intl refresh after pallet save'); }
}
window._intlRefreshOrder = _intlRefreshOrder;

window.deleteIntlOrder = deleteIntlOrder;
window.cleanupOrphanGL = cleanupOrphanGL;
window.cleanupOrphans = cleanupOrphans;
window.renderOrdersIntl = renderOrdersIntl;
window.loadOrdersIntlData = loadOrdersIntlData;
window.openIntlScan = openIntlScan;
window.openIntlCreate = openIntlCreate;
window.openIntlEdit = openIntlEdit;
// Weekly v3: άνοιγμα φόρμας με fields από τον καλούντα (το weekly έχει δικά του records)
window.openIntlEditWith = (recId, fields) => _openModal(recId, fields||{});
window.openIntlPieceCreate = openIntlPieceCreate;
window._oiLotToggle = _oiLotToggle;
window._oiLotApply = _oiLotApply;
window._oiLotPallets = _oiLotPallets;
window._oiWhWarn = _oiWhWarn;   // PR-17: inline handlers of the loading stops
window._oiTempCmr = _oiTempCmr; // «Κατά CMR» tick (owner 7/10): inline onchange
// The new form (owner 8/11): its inline handlers
window._oiHrsOpen = _oiHrsOpen;
window._oiVsSync = _oiVsSync;
window._oiVsHead = _oiVsHead;
window._oiExAll = _oiExAll;
window._oiExFix = _oiExFix;
window._oiSegPick = _oiSegPick;
window._oiPeSeg = _oiPeSeg;
window._oiPrefillCheck = _oiPrefillCheck;
window._oiPrefillUndo = _oiPrefillUndo;
window._oiFromPdf = _oiFromPdf;
window._oiHm = _oiHm;
window._oiLotReopen = _oiLotReopen;   // O1: «Άνοιγμα ξανά» in the lot band
window._oiChargeSave = _oiChargeSave;     // round 2 #1: the owner's «Χρέωση αποθήκης»
window._oiChargeDirty = _oiChargeDirty;
window._oiWhDrop = _oiWhDrop;             // addendum C: the warehouse search field
window._oiWhPick = _oiWhPick;
window._oiWhTyped = _oiWhTyped;
window.duplicateIntlOrder = duplicateIntlOrder;
window.selectIntlOrder = selectIntlOrder;
window.openIntlCardWith = openIntlCardWith;   // «Εβδομάδα» opens the card in place (2/11)
window.intlQuickEdit = intlQuickEdit;
window._oiCloseCard = _oiCloseCard;
window.openIntlReadOnlyCard = openIntlReadOnlyCard;
// The TMS panel's CSS (the order card shell), shared: the pallets page draws its panels in this same shell (owner 8/11)
window._oiEnsureStyles = _oiEnsureStyles;
window._oiBalanceUpdate = _oiBalanceUpdate;
window.submitIntlOrder = submitIntlOrder;
window._addStop = _addStop;
window._removeStop = _removeStop;
window._scanExtract = _scanExtract;
window._scanOpenStored = _scanOpenStored;
window._scanHandleFiles = _scanHandleFiles;
window._scanQueueNext = _scanQueueNext;
window._scanDrop = _scanDrop;
window._scanHandleFile = _scanHandleFile;
// Form dropdown handlers now in core/form-helpers.js (fhLocDrop, fhClientDrop, etc.)
// Legacy aliases for backward compat with any inline HTML that still uses old names
window._locDrop = fhLocDrop;
window._clientDrop = fhClientDrop;
window._hideDrop = fhHideDrop;
window._showDrop = fhShowDrop;
window._pickLinked = fhPickLinked;
// 9/9 (owner: «άλλαξα ημερομηνία σε Veroia Switch, το Weekly National δεν
// ενημερώθηκε»): core/order-sync.js runs the VS chain through the GLOBAL
// `_syncVeroiaSwitch`, but this function lived only inside this IIFE — so the
// chain's `typeof !== 'function'` guard returned silently on EVERY date change
// from the Weekly board / Daily Ops (proof: Worker log 12:53, PATCH orders/318
// followed by no NAT_LOADS request at all). Only the order form, which calls
// it directly, ever synced.
window._syncVeroiaSwitch = _syncVeroiaSwitch;
// The one form's shell (modules/orders_intl_group.js, owner 15/11) mounts this form once per order of a groupage.
// This module is an IIFE: the shell reaches only what is named here — the form's own state (INTL_ORDERS, the
// soft-required acknowledgement) and the steps it reuses — never the module's other internals.
window._OI = {
  open: _openModal,
  st: () => INTL_ORDERS,
  getAck: () => _oiReqAck,
  setAck: (v) => { _oiReqAck = v || ''; },
  cols: () => { _oiCols(); _oiVsSync(); _oiBalanceUpdate(); },
  scanExtract: _scanExtractCore,
  scanPreview: _scanPreview,
  scanArgs: _scanFormArgs,
  fromPdf: _oiFromPdf,
};
})();
