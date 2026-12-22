// ═══════════════════════════════════════════════════════════════
// MAINTENANCE MODULE — Κέντρο Συντήρησης · Εντολές · Λήξεις ·
// Ιστορικό Service · Ιστορικό Φορτηγών/Ρυμουλκών
// Redesign wave 2 (Figma KO7l2AfucR3HJEDIg1Yptr, frames w2-maint-*).
// ═══════════════════════════════════════════════════════════════

'use strict';

/* ── SHARED STATE ────────────────────────────────────────────── */
const MAINT = {
  trucks: [], trailers: [], workshops: [], history: [],
  _loaded: false,
};

// TRUCK_EXPIRY_FIELDS / TRAILER_EXPIRY_FIELDS come from core/constants.js.

/**
 * Ποια έγγραφα ισχύουν πραγματικά για ΑΥΤΟ το όχημα.
 *
 * Το FRC είναι πιστοποιητικό ψυκτικού θαλάμου (ATP): οι κουρτίνες δεν το
 * εκδίδουν ποτέ, οπότε το κενό πεδίο ΔΕΝ είναι έλλειψη. Μέχρι 6-8-2026 η σελίδα
 * μετρούσε 7 κουρτίνες ως «λείπει έγγραφο» χωρίς λόγο.
 *
 * Το FRC (ATP) απαιτείται για **διεθνείς** μεταφορές ευπαθών. Ένα ψυγείο που
 * κάνει μόνο εθνικές/τοπικές παραδόσεις δεν το χρειάζεται — και ο τύπος του
 * οχήματος ΔΕΝ το εκφράζει αυτό. Γι' αυτό υπάρχει ρητή σήμανση στα Notes:
 * γράφοντας `NO-FRC` σε μια ρυμούλκα, παύει να ζητείται FRC γι' αυτήν.
 * Ο owner το ρυθμίζει μόνος του από το UI, χωρίς deploy.
 * (owner 6-8-2026: P41754 και P55494 είναι εθνικών/τοπικών παραδόσεων)
 *
 * ⚠️ Δεν αρκεί σκέτο `type === 'Reefer'`: το P55494 ήταν καταχωρημένο ως
 * «Ρυμούλκα» ενώ είχε FRC — ένα φίλτρο μόνο βάσει τύπου θα έκρυβε πραγματικό
 * συναγερμό σε άλλο όχημα. Γι' αυτό: αν υπάρχει ημερομηνία, παρακολουθείται.
 *
 * TODO: το σωστό μακροπρόθεσμα είναι πεδίο `requires_frc` (ή «εθνικές/διεθνείς»)
 * στον πίνακα trailers, ώστε να μη στηριζόμαστε σε σήμανση μέσα σε ελεύθερο κείμενο.
 */
function _expiryFieldsFor(f, fields) {
  return fields.filter(ef => {
    if (ef.field !== 'FRC Expiry') return true;
    if (/\bNO-FRC\b/i.test(String(f['Notes'] || ''))) return false;
    if (f[ef.field]) return true;
    return String(f['Trailer Type'] || '').trim().toLowerCase() === 'reefer';
  });
}

const MAINT_HISTORY_FIELDS = [
  'Vehicle Plate','Vehicle Type','Date','Type','Description',
  'Workshop','Cost','Odometer km','Parts','Next Service Date',
  'Next Service km','Invoice Number','Notes','Status',
  // Truck/Trailer are the real link to the vehicle; Vehicle Plate stays as a
  // denormalized column for display and search only. Renaming a plate no longer
  // orphans its history (supersedes the HANDOFF.md dual-update rule).
  'Truck','Trailer',
  // Needs Review σημαδεύει τις 91 εγγραφές του import με προβληματικό δεδομένο στην
  // πηγή (ημερομηνία εκτός εύρους, χλμ βγαλμένα από κείμενο, γραμμή χωρίς κόστος).
  'Needs Review',
];

// Maintenance categories — derived from 1,152 real service events (2024-2026).
// Owner-approved 2026-08-05, see docs/data-cleanup/MAINT-HISTORY-ANALYSIS-2026-08-05.md §6.1.
// Values are stable keys stored in maint_history.type; labels are display-only.
// Ordered by cost share, with the two catch-alls last.
const MAINT_TYPES = [
  ['Service',    'Προγραμματισμένο σέρβις'],
  ['Tyres',      'Ελαστικά'],
  ['Brakes',     'Φρένα & ανάρτηση'],
  ['Reefer',     'Ψύξη (θάλαμος)'],
  ['Engine',     'Κινητήρας & μετάδοση'],
  ['Electrical', 'Ηλεκτρικά & φωτισμός'],
  ['Body',       'Αμάξωμα & υπερκατασκευή'],
  ['Inspection', 'Έλεγχοι & συμμόρφωση'],
  ['Accident',   'Ζημιά / ατύχημα'],
  ['Other',      'Λοιπά'],
];
const MAINT_TYPE_LABEL = Object.fromEntries(MAINT_TYPES);

// Display-only vocabularies. Stored values stay English (facade contract);
// the screen speaks Greek (DESIGN.md ΜΕΡΟΣ Ε).
const MAINT_STATUS_LABEL = { Completed: 'Ολοκληρώθηκε', Done: 'Ολοκληρώθηκε', Scheduled: 'Προγραμματισμένο', 'In Progress': 'Σε εξέλιξη' };
const MREQ_STATUS_LABEL  = { Pending: 'Εκκρεμεί', 'In Progress': 'Σε εξέλιξη', Done: 'Ολοκληρώθηκε' };
const EXPIRY_DOC_GR      = { KTEO: 'KTEO', KEK: 'KEK', FRC: 'FRC', Insurance: 'Ασφάλεια' };
const _mntTypeGr = t => t === 'Truck' ? 'Φορτηγό' : t === 'Trailer' ? 'Ρυμούλκα' : '';

/* ── CSS ─────────────────────────────────────────────────────── */
// Tokens only, and only the DESIGN.md ΜΕΡΟΣ Β set (4/9/2026): the old aliases
// (--silver-light, --bg-card, --navy-mid, --success, --warning, --bg-row-alt,
// --border-row) still resolve, but every alias is a second name for the same
// colour — and the reconciliation table lives in one place, not in this file.
// Spacing is the six-step scale (4/8/12/16/24/32), corners are 6px or full,
// nothing readable is below 11px (ΜΕΡΟΣ Γ/Δ). Numbers are DM Sans + tabular.
(function(){
  if (document.getElementById('maint-css')) return;
  const s = document.createElement('style'); s.id = 'maint-css';
  s.textContent = `
/* header row */
.mnt-head { display:flex; align-items:center; gap:var(--space-3); flex-wrap:wrap; min-height:40px; padding:var(--space-1) 0; }
.mnt-title { font-family:'Syne',sans-serif; font-weight:700; font-size:var(--text-lg); color:var(--text); white-space:nowrap; }
.mnt-sub { font-size:var(--text-sm); color:var(--text-dim); }
.mnt-spacer { flex:1; min-width:var(--space-2); }
.mnt-pill { display:inline-flex; align-items:center; gap:var(--space-1); padding:var(--space-1) var(--space-3); border:1px solid var(--border); border-radius:var(--radius-full);
  font:inherit; font-size:var(--text-sm); color:var(--text-mid); background:var(--surface-card); cursor:pointer; white-space:nowrap; }
.mnt-pill b { font-weight:700; color:var(--text); font-variant-numeric:tabular-nums; }
.mnt-pill.is-danger b { color:var(--danger); }
.mnt-pill.is-warning b { color:var(--warn); }
.mnt-pill.is-dim b { color:var(--text-dim); }
.mnt-pill.is-ok b { color:var(--ok); }
.mnt-pill:hover:not(:disabled):not(.active) { background:var(--surface-sunken); }
/* Selected = dark fill, like the locations chip. The accent used to mark the
   active pill AND the active KPI AND the primary button on the same screen;
   ΜΕΡΟΣ Β keeps it for the one primary action only. */
.mnt-pill.active { border-color:var(--surface-dark); background:var(--surface-dark); color:var(--text-on-dark); }
.mnt-pill.active b { color:var(--text-on-dark); }
/* Δ2: a quick filter that would show nothing is disabled, not hidden — the
   reader still sees the category exists and that it is empty. */
.mnt-pill:disabled { color:var(--text-dim); background:var(--surface-page); cursor:default; }
.mnt-pill:disabled b { color:var(--text-dim); }
.mnt-pill.static { cursor:default; }
.mnt-search { height:34px; width:230px; padding:0 var(--space-3); border:1px solid var(--border); border-radius:var(--radius);
  font-family:'DM Sans',sans-serif; font-size:var(--text-sm); color:var(--text); background:var(--surface-card); outline:none; }
.mnt-search::placeholder { color:var(--text-dim); }
.mnt-search:focus, .mnt-select:focus { border-color:var(--border-focus); box-shadow:var(--shadow-focus); }
.mnt-select { height:34px; padding:0 var(--space-2); border:1px solid var(--border); border-radius:var(--radius);
  font-family:'DM Sans',sans-serif; font-size:var(--text-sm); color:var(--text); background:var(--surface-card); outline:none; cursor:pointer; max-width:190px; }
.mnt-select.wide { min-width:240px; }
/* KPI cards */
.mnt-kpis { display:flex; gap:var(--space-3); margin-bottom:var(--space-1); }
.mnt-kpi { flex:1; min-width:0; border:1px solid var(--border); border-radius:var(--radius); padding:var(--space-2) var(--space-4); background:var(--surface-card);
  display:flex; flex-direction:column; gap:var(--space-1); text-align:left; font-family:inherit; font-size:var(--text-body); color:var(--text); }
button.mnt-kpi { cursor:pointer; }
button.mnt-kpi:hover { background:var(--surface-sunken); }
.mnt-kpi.active { border-color:var(--surface-dark); box-shadow:inset 0 0 0 1px var(--surface-dark); }
.mnt-kpi-l { font-size:var(--text-xs); font-weight:700; color:var(--text-dim); letter-spacing:.3px; text-transform:uppercase; white-space:nowrap; }
.mnt-kpi-v { font-family:'DM Sans',sans-serif; font-weight:700; font-size:var(--num-md); color:var(--text); line-height:1.15; display:flex; align-items:baseline; gap:var(--space-2); font-variant-numeric:tabular-nums; }
.mnt-kpi-v.ok { color:var(--ok); }
.mnt-kpi-v.bad { color:var(--danger); }
.mnt-kpi-v.warn { color:var(--warn); }
.mnt-kpi-v small { font-size:var(--text-xs); font-weight:500; }
.mnt-kpi-s { font-size:var(--text-xs); color:var(--text-dim); }
.mnt-bar { height:4px; background:var(--surface-sunken); border-radius:var(--radius-full); overflow:hidden; width:100%; }
.mnt-bar > i { display:block; height:100%; background:var(--surface-dark); border-radius:var(--radius-full); }
.mnt-bar > i.ok { background:var(--ok); }
.mnt-bar > i.warn { background:var(--warn); }
.mnt-bar > i.bad { background:var(--danger); }
.mnt-bar.thick { height:8px; }
/* cards */
.mnt-grid2 { display:grid; grid-template-columns:1fr 1fr; gap:var(--space-4); margin-bottom:var(--space-4); }
.mnt-card { border:1px solid var(--border); border-radius:var(--radius); padding:var(--space-3) var(--space-4); background:var(--surface-card);
  display:flex; flex-direction:column; gap:var(--space-2); min-width:0; }
.mnt-card-t { font-size:var(--text-xs); font-weight:700; color:var(--text-dim); text-transform:uppercase; letter-spacing:.3px; }
.mnt-card-lead { font-size:var(--text-body); font-weight:500; color:var(--text); }
.mnt-row { display:flex; align-items:center; gap:var(--space-2); min-height:30px; font-size:var(--text-sm); color:var(--text); font-variant-numeric:tabular-nums; }
.mnt-row.click { cursor:pointer; border-radius:var(--radius); margin:0 calc(-1 * var(--space-2)); padding:0 var(--space-2); }
.mnt-row.click:hover { background:var(--surface-sunken); }
.mnt-row .w110 { width:110px; flex-shrink:0; font-weight:700; font-size:var(--text-body); }
.mnt-row .w80 { width:80px; flex-shrink:0; color:var(--text-dim); }
.mnt-row .w50 { width:50px; flex-shrink:0; color:var(--text-dim); }
.mnt-row .w100 { width:100px; flex-shrink:0; font-weight:700; }
.mnt-row .grow { flex:1; min-width:0; }
.mnt-row .amt { font-weight:500; white-space:nowrap; }
.mnt-note { font-size:var(--text-xs); color:var(--text-dim); }
.mnt-bars { display:flex; gap:var(--space-4); align-items:flex-end; height:186px; }
.mnt-bar-col { flex:1; min-width:0; display:flex; flex-direction:column; align-items:center; justify-content:flex-end; gap:var(--space-1); height:100%; }
.mnt-bar-col > i { width:100%; background:var(--surface-dark); border-radius:var(--radius); display:block; }
.mnt-bar-col > i.peak { background:var(--warn); }
.mnt-bar-col > span { font-size:var(--text-xs); color:var(--text-dim); white-space:nowrap; font-variant-numeric:tabular-nums; }
.mnt-bar-col > span.v { font-weight:500; }
/* tables */
.mnt-table { width:100%; border-collapse:collapse; background:var(--surface-card); }
/* Fixed layout is what makes text-overflow work inside a table cell: with auto
   layout a nowrap cell just widens the column and nothing ever clips. */
.mnt-table.mnt-fixed { table-layout:fixed; }
.mnt-table th { height:34px; padding:0 var(--space-4); background:var(--surface-sunken); color:var(--text-mid); font-size:var(--text-body); font-weight:600; text-align:left; white-space:nowrap; }
.mnt-table th.r, .mnt-table td.r { text-align:right; }
.mnt-table td { height:40px; padding:0 var(--space-4); border-bottom:1px solid var(--border); font-size:var(--text-body); color:var(--text); vertical-align:middle; font-variant-numeric:tabular-nums; }
.mnt-table tbody tr.click { cursor:pointer; }
.mnt-table tbody tr.click:hover td { background:var(--surface-sunken); }
.mnt-table tbody tr.sos td { background:var(--danger-bg); }
.mnt-main { font-weight:700; color:var(--text); }
.mnt-dim { color:var(--text-dim); font-size:var(--text-xs); }
.mnt-mid { color:var(--text-mid); }
.mnt-cell2 { display:flex; flex-direction:column; line-height:1.3; min-width:0; }
/* Κ6 fallback: one line, ellipsis, full text in the title. Used for free text
   (work description, parts) and as the last resort under a two-row name cell. */
.mnt-clip { display:block; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.mnt-num { font-variant-numeric:tabular-nums; }
.mnt-bad { color:var(--danger); font-weight:500; }
.mnt-warn { color:var(--warn); font-weight:500; }
.mnt-ok { color:var(--ok); font-weight:700; }
/* Expiry scale (_dueText band): each band louder than the one before (yellow, orange, red,
   solid red when expired) so a lone badge reads on its own; text ≥ 5.8:1; printed as shown. */
.mnt-due { display:inline-block; padding:1px 6px; border-radius:4px; font-weight:600; line-height:1.4; white-space:nowrap; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
.mnt-due-g { background:#DCFCE7; color:#166534; }
.mnt-due-y { background:#FEF9C3; color:#854D0E; }
.mnt-due-o { background:#FDBA74; color:#431407; }
.mnt-due-r { background:#F87171; color:#450A0A; }
.mnt-due-x { background:#B91C1C; color:#FFFFFF; }
.mnt-cell-edit { cursor:pointer; }
.mnt-cell-edit:hover { text-decoration:underline dotted; }
.mnt-section { display:flex; align-items:center; gap:var(--space-2); height:26px; }
.mnt-section b { font-family:'Syne',sans-serif; font-weight:700; font-size:var(--text-body); color:var(--text); }
.mnt-band { display:flex; align-items:center; gap:var(--space-2); height:40px; padding:0 var(--space-4); background:var(--surface-sunken); font-size:var(--text-sm); color:var(--text-dim); cursor:pointer; list-style:none; }
.mnt-band::-webkit-details-marker { display:none; }
.mnt-band b { color:var(--text-mid); }
.mnt-link { color:var(--accent-text); cursor:pointer; background:none; border:0; font:inherit; font-size:var(--text-xs); padding:0; white-space:nowrap; }
.mnt-link:hover { text-decoration:underline; }
.mnt-inline-input { font-family:'DM Sans',sans-serif; font-size:var(--text-sm); padding:var(--space-1) var(--space-2); border:2px solid var(--border-focus); border-radius:var(--radius); background:var(--surface-card); color:var(--text); outline:none; }
.mnt-foot { font-size:var(--text-xs); color:var(--text-dim); padding:var(--space-2) var(--space-4); }
/* failure ≠ empty (DESIGN.md #7): --danger is the one colour that means error */
.mnt-err { max-width:560px; margin:var(--space-8) auto 0; padding:var(--space-4); border:1px solid var(--danger); border-radius:var(--radius); background:var(--surface-card);
  color:var(--text); font-size:var(--text-body); display:flex; flex-direction:column; gap:var(--space-2); }
.mnt-err b { font-family:'Syne',sans-serif; font-size:var(--text-base); color:var(--danger); }
/* record drawer (w2-maint-service-record-card 196:754) */
.mnt-drawer-bg { position:fixed; inset:0; background:var(--surface-dark); opacity:.45; z-index:var(--z-overlay); }
.mnt-drawer { position:fixed; top:0; right:0; bottom:0; width:480px; max-width:95vw; background:var(--surface-card); box-shadow:var(--shadow-panel);
  z-index:calc(var(--z-overlay) + 100); overflow-y:auto; animation:mnt-in var(--duration-fast) var(--ease-out); display:flex; flex-direction:column; }
@keyframes mnt-in { from { transform:translateX(24px); opacity:0; } to { transform:none; opacity:1; } }
.mnt-drawer-head { background:var(--surface-dark); padding:var(--space-4) var(--space-6); display:flex; flex-direction:column; gap:var(--space-2); }
.mnt-drawer-plate { font-family:'DM Sans',sans-serif; font-weight:700; font-size:var(--text-lg); color:var(--text-on-dark); font-variant-numeric:tabular-nums; }
.mnt-drawer-head .mnt-dim { color:var(--panel-dim); font-size:var(--text-sm); }
.mnt-drawer-x { margin-left:auto; background:none; border:0; color:var(--panel-dim); font-size:var(--text-base); cursor:pointer; }
.mnt-drawer .ecard-sec-body { color:var(--text); font-size:var(--text-body); word-break:break-word; }
.mnt-drawer-foot { margin-top:auto; padding:var(--space-3) var(--space-6); border-top:1px solid var(--border); display:flex; gap:var(--space-2); justify-content:flex-end; }
/* modal form (w2-maint-service-form / w2-maint-request-form) */
.mf-overlay { position:fixed; inset:0; z-index:calc(var(--z-overlay) + 100); display:flex; align-items:flex-start; justify-content:center; padding-top:var(--space-8); overflow-y:auto; }
.mf-overlay::before { content:''; position:fixed; inset:0; background:var(--surface-dark); opacity:.45; }
.mf-modal { position:relative; background:var(--surface-card); border-radius:var(--radius); width:720px; max-width:95vw; box-shadow:var(--shadow-lg); margin-bottom:var(--space-8); }
.mf-head { padding:var(--space-4) var(--space-6) var(--space-3); display:flex; align-items:center; gap:var(--space-2); font-family:'Syne',sans-serif; font-size:var(--text-lg); font-weight:700; color:var(--text); }
.mf-head .mnt-drawer-x { color:var(--text-dim); }
.mf-body { padding:0 var(--space-6) var(--space-2); display:flex; flex-direction:column; gap:var(--space-3); }
.mf-row { display:flex; gap:var(--space-3); }
.mf-row > .form-field { flex:1; min-width:0; }
.mf-foot { padding:var(--space-3) var(--space-6) var(--space-4); display:flex; align-items:center; gap:var(--space-2); justify-content:flex-end; }
.mf-warn { font-size:var(--text-xs); color:var(--warn); margin-right:auto; }
.mf-scan { display:flex; align-items:center; gap:var(--space-2); }
`;
  document.head.appendChild(s);
})();

/* ── LOAD SHARED DATA ────────────────────────────────────────── */
async function _maintLoad(forceHistory = false) {
  if (!MAINT._loaded) {
    const [trucks, trailers, ws] = await Promise.all([
      atGetAll(TABLES.TRUCKS, { fields: ['License Plate','Brand','Model','Year','Active','Country',
        'KTEO Expiry','Insurance Expiry','Tachograph Expiry','KEK Expiry',
        'Insurance Partner','Next Maintenance Date'] }, true),
      // NOTE (3/9/2026): 'Notes' (NO-FRC marker read by _expiryFieldsFor) and the
      // workshop 'Phone' are NOT requested here on purpose. The critics replay a
      // recorded HAR by exact URL; adding a field changes the URL, every fetch
      // aborts, and all six screens fall to their error state. Both additions
      // wait for a HAR re-record by the integrator — see the delivery notes.
      // ADR Expiry / Pallet Capacity / ATP Expiry removed 6/9 (owner audit):
      // none of the three is a real column — requesting them changed nothing
      // but the URL these critics replay against.
      // 'Country' ADDED 7/9 (owner: split fleet/documents by registration
      // country) despite the same URL-break risk above — the grouping needs
      // it and every truck/trailer already carries a value. The recorded HAR
      // for this page is now stale; it needs a re-record before the critics
      // trust this screen again.
      atGetAll(TABLES.TRAILERS, { fields: ['License Plate','Brand','Model','Year','Trailer Type','Active','Country',
        // 'Next Maintenance Date' removed 13/9 (Cursor audit): trucks-only column
        // (017), the TRAILERS map has no such label — every request logged it as
        // unknown and silently dropped it.
        'KTEO Expiry','Insurance Expiry','FRC Expiry'] }, true),
      atGetAll(TABLES.WORKSHOPS, { fields: ['Name','City','Specialty','Active'] }, true),
    ]);
    MAINT.trucks = trucks;
    MAINT.trailers = trailers;
    MAINT.workshops = ws;
    MAINT._loaded = true;
  }
  if (forceHistory || !MAINT.history.length) {
    // TODO(audit): intentionally loads FULL history, not date-filtered. The module
    // needs every record for correctness: last-service-per-vehicle (recentSvc),
    // next-service-due, and the full records view. A date cutoff would hide a
    // vehicle whose last service predates the window and break those calcs. When
    // this table grows large, the right fix is pagination or a last-N-per-vehicle
    // query, NOT a date filter. (The ceo_dashboard MAINT_HISTORY load IS date-filtered,
    // because there it only feeds period cost aggregates.)
    MAINT.history = await atGetAll(TABLES.MAINT_HISTORY, { fields: MAINT_HISTORY_FIELDS }, false);
  }
}

/* ── HELPERS ──────────────────────────────────────────────────── */
function _daysUntil(dateStr) {
  if (!dateStr) return null;
  // C8 fix: use date-only comparison to avoid timezone off-by-one errors.
  // Previous `Math.ceil((d - new Date()) / 864e5)` mixed a midnight-UTC date
  // with a local `now`, causing expiry dates near midnight to report wrong.
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return null;
  const dDate = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const now = new Date();
  const nDate = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((dDate - nDate) / 864e5);
}
// dd/mm/yy — with 852-day-old expiries the year is the difference between
// "renew this month" and "illegal since 2024" (DEEP_AUDIT maint_expiry ME-3).
function _fmtDMY(d, full) {
  if (!d) return '—';
  const p = toLocalDate(d).split('-');
  if (p.length !== 3) return '—';
  return `${p[2]}/${p[1]}/${full ? p[0] : p[0].slice(2)}`;
}
function _fmtDM(d) { const s = _fmtDMY(d); return s === '—' ? s : s.slice(0, 5); }
// Unknown ≠ zero: null/undefined/NaN render as a dash, never €0 (DESIGN.md #3).
function _fmtCost(v) {
  if (v === null || v === undefined || v === '') return '—';
  const n = Number(v);
  return Number.isFinite(n) ? '€' + Math.round(n).toLocaleString('el-GR') : '—';
}
function _fmtK(n) {
  if (n >= 1000) return '€' + (n / 1000).toFixed(1).replace('.', ',').replace(',0', '') + 'k';
  return '€' + Math.round(n);
}
// Sum with an explicit "missing" count, so a total never quietly absorbs
// records that have no cost (they are counted separately: «N χωρίς κόστος»).
function _sumCost(recs) {
  let sum = 0, n = 0, missing = 0;
  for (const r of recs) {
    const c = r.fields['Cost'];
    if (c === null || c === undefined || c === '' || !Number.isFinite(Number(c))) { missing++; continue; }
    sum += Number(c); n++;
  }
  return { sum, n, missing };
}
function _relDays(dateStr) {
  const d = _daysUntil(dateStr);
  if (d === null) return '';
  const ago = -d;
  if (ago === 0) return 'σήμερα';
  if (ago === 1) return 'χθες';
  if (ago < 0) return `σε ${-ago} ημ.`;
  if (ago < 60) return `πριν ${ago} ημ.`;
  if (ago < 365) return `πριν ${Math.round(ago / 30)} μήνες`;
  return `πριν ${(ago / 365).toFixed(1).replace('.', ',')} χρ.`;
}
// Expiry wording, one place: expired → danger, inside the document's warning
// window (30 days; 60 for a Bulgarian ΚΤΕΟ, _expiryWarnDays) → warning, else dim.
// band: the background scale the users know from their Excel (walkthrough
// 13/10, item 8: «ξεκινάει από πράσινο … κόκκινο, μέχρι να λήξει»), drawn as a
// pill by the Λήξεις cells and the worst-6 card. Thresholds are our proposal
// until his sheet's are known: over 60 green, 31-60 light green, 15-30 orange,
// 0-14 red, expired dark red. The words stay, so colour never carries it alone.
// Warning window per document (walkthrough item 12, T41, Nick 16/10): a
// Bulgarian vehicle's ΚΤΕΟ is done in Bulgaria, so the trip there is planned
// earlier: 60 days; every other document and every Greek vehicle stays at 30.
// Country is trucks/trailers.country (his 7/9 rule: CB tractors, CB/E trailers).
// Λήξεις εγγράφων and Επισκόπηση Στόλου only; the dashboard, the bell, the fleet
// lists and the assign pickers keep their own 30 (follow-up).
const EXPIRY_WARN_DAYS = { BG: { KTEO: 60 } };
function _expiryWarnDays(country, label) {
  const by = EXPIRY_WARN_DAYS[String(country || '').trim().toUpperCase()];
  return (by && by[label]) || 30;
}
function _dueText(days, warn = 30) {
  if (days === null) return { cls: 'mnt-dim', band: '', text: '—' };
  if (days < 0) return { cls: 'mnt-bad', band: 'mnt-due mnt-due-x', text: `ληγμένο ${-days} ημ.` };
  // Thodoris's bands (call 15/10): red from 10 days, orange from 20, yellow from 30
  // (or the document's own warning, e.g. 60 for a Bulgarian ΚΤΕΟ), green before.
  const band = 'mnt-due ' + (days <= 10 ? 'mnt-due-r' : days <= 20 ? 'mnt-due-o' : days <= Math.max(30, warn) ? 'mnt-due-y' : 'mnt-due-g');
  if (days <= warn) return { cls: 'mnt-warn', band, text: `σε ${days} ημ.` };
  return { cls: 'mnt-dim', band, text: `σε ${days} ημ.` };
}
function _pctOf(n, d) { return d ? Math.round(n / d * 100) : null; }
function _wsRec(wsArr) {
  if (!wsArr || !MAINT.workshops || !MAINT.workshops.length) return null;
  let id;
  if (Array.isArray(wsArr)) { if (!wsArr.length) return null; id = typeof wsArr[0] === 'string' ? wsArr[0] : wsArr[0]?.id; }
  else if (typeof wsArr === 'string') id = wsArr;
  else if (typeof wsArr === 'object') id = wsArr.id;
  if (!id) return null;
  return MAINT.workshops.find(w => w.id === id) || null;
}
function _wsName(wsArr) {
  // Input can be: null, undefined, string 'recXXX', [string], [{id}], empty array.
  const ws = _wsRec(wsArr);
  return ws ? (ws.fields['Name'] || '—') : '—';
}
// Workshop cell: name on top, qualifier below (DESIGN.md ΜΕΡΟΣ Ζ.1). A trailing
// parenthesis in the name («ΣΟΥΛΗΣ (ΓΕΩΡΓΙΑΔΗΣ ΓΙΩΡΓΟΣ)») IS the qualifier; else
// the city. A wrapped workshop name is what pushed rows to 65px (35 rows > 44px
// on 3/9), so both lines clip, with the full name kept in the title.
function _wsCell(wsArr) {
  const ws = _wsRec(wsArr);
  if (!ws) return '<span class="mnt-dim">—</span>';
  const name = String(ws.fields['Name'] || '—');
  const m = /^(.*\S)\s*\(([^()]+)\)\s*$/.exec(name);
  const main = m ? m[1] : name;
  const sub = m ? m[2] : (ws.fields['City'] || '');
  return `<div class="mnt-cell2"><span class="mnt-mid mnt-clip" title="${escapeHtml(name)}">${escapeHtml(main)}</span>${sub ? `<span class="mnt-dim mnt-clip">${escapeHtml(sub)}</span>` : ''}</div>`;
}
// Failure ≠ empty (DESIGN.md #7): what did not load, what that does NOT mean,
// and one retry. Never the raw e.message («Failed to fetch») on screen.
function _mntErrorHtml(what, notMeaning, retry) {
  return `<div class="mnt-err" role="alert"><b>Δεν φορτώθηκε — ${what}</b>
    <span>Αυτό δεν σημαίνει ότι ${notMeaning}. Έλεγξε τη σύνδεση και ξαναδοκίμασε.</span>
    <span><button type="button" class="btn btn-primary btn-sm" onclick="${retry}">Ξαναδοκίμασε</button></span></div>`;
}
// Vehicle type by plate — MAINT_REQ rows rarely carry 'Vehicle Type' (0/1 today).
function _mntVehicleType(plate, explicit) {
  if (explicit === 'Truck' || explicit === 'Trailer') return explicit;
  const p = String(plate || '').trim().toUpperCase();
  if (!p) return '';
  if (MAINT.trucks.some(v => String(v.fields['License Plate'] || '').toUpperCase() === p)) return 'Truck';
  if (MAINT.trailers.some(v => String(v.fields['License Plate'] || '').toUpperCase() === p)) return 'Trailer';
  return '';
}
function _mntVehicleRec(plate, vType) {
  const list = vType === 'Trailer' ? MAINT.trailers : vType === 'Truck' ? MAINT.trucks : [...MAINT.trucks, ...MAINT.trailers];
  return list.find(v => v.fields['License Plate'] === plate) || null;
}
const _mi = (n, s) => (typeof icon === 'function') ? icon(n, s || 14) : '';
// Body-level hosts for the record drawer and the modal forms, so every screen
// (lists, histories, dashboard) opens the same card/form without owning a slot.
function _mntHost(id) {
  let h = document.getElementById(id);
  if (!h) { h = document.createElement('div'); h.id = id; document.body.appendChild(h); }
  return h;
}
function _mntCloseDrawer() { const h = document.getElementById('mnt-drawer-host'); if (h) h.innerHTML = ''; }
function _mntCloseModal()  { const h = document.getElementById('mnt-modal-host');  if (h) h.innerHTML = ''; }
function _mntRefreshBtn(onclick) {
  return `<button type="button" class="btn btn-ghost btn-sm btn-icon" title="Ανανέωση δεδομένων" aria-label="Ανανέωση" onclick="${onclick}">${_mi('refresh')}</button>`;
}

// Flat list of all expiry rows (used by Dashboard)
function _expiryBuildRows() {
  const rows = [];
  const addVehicles = (vehicles, fields, vType) => {
    for (const v of vehicles) {
      const f = v.fields;
      if (!f['Active']) continue;
      for (const ef of _expiryFieldsFor(f, fields)) {
        const d = f[ef.field] || null;
        rows.push({ plate: f['License Plate']||'?', vType, docType: ef.label, date: d, days: _daysUntil(d), brand: f['Brand']||'', country: f['Country']||'' });
      }
    }
  };
  addVehicles(MAINT.trucks, TRUCK_EXPIRY_FIELDS, 'Truck');
  addVehicles(MAINT.trailers, TRAILER_EXPIRY_FIELDS, 'Trailer');
  rows.sort((a, b) => {
    if (a.days === null && b.days === null) return 0;
    if (a.days === null) return 1;
    if (b.days === null) return -1;
    return a.days - b.days;
  });
  return rows;
}

// Build per-vehicle rows with all expiry fields as columns
function _expiryVehicleRows(vehicles, expiryFields, vType) {
  return vehicles
    .filter(v => v.fields['Active'])
    .map(v => {
      const f = v.fields;
      const docs = _expiryFieldsFor(f, expiryFields).map(ef => {
        const d = f[ef.field] || null;
        return { label: ef.label, field: ef.field, date: d, days: _daysUntil(d) };
      });
      const worst = docs.reduce((min, d) => {
        if (d.days === null) return min;
        return (min === null || d.days < min) ? d.days : min;
      }, null);
      // soon: some document inside its own warning window (30, or 60 for a BG ΚΤΕΟ).
      const soon = docs.some(d => d.days !== null && d.days >= 0 && d.days <= _expiryWarnDays(f['Country'], d.label));
      return { id: v.id, plate: f['License Plate']||'?', brand: f['Brand']||'', model: f['Model']||'', insurer: f['Insurance Partner']||'',
        trailerType: f['Trailer Type']||'', country: f['Country']||'', docs, worst, soon, vType };
    })
    .sort((a, b) => {
      if (a.worst === null && b.worst === null) return 0;
      if (a.worst === null) return 1;
      if (b.worst === null) return -1;
      return a.worst - b.worst;
    });
}

// ═════════════════════════════════════════════════════════════════
// PAGE: ΛΗΞΕΙΣ ΕΓΓΡΑΦΩΝ (w2-maint-expiry-overview 191:745)
// ═════════════════════════════════════════════════════════════════
async function renderExpiryAlerts() {
  document.getElementById('content').innerHTML = showLoading('Φόρτωση εγγράφων στόλου…');
  try {
    await _maintLoad();
    // «ΑΝΑΝΕΩΘΗΚΕ» reads the explicit renewal actions («✓ Ανανεώθηκε» writes a
    // Done MAINT_REQ «<doc> — Renewal»). A failure here is shown, not swallowed.
    MREQ._expiryLoadFailed = false;
    try { await _mreqLoad(); } catch (e) { MREQ._expiryLoadFailed = true; if (typeof logError === 'function') logError(e, 'maint expiry: renewals load'); }
    _expiryPaint();
  } catch(e) {
    document.getElementById('content').innerHTML = _mntErrorHtml('τα έγγραφα του στόλου', 'είναι όλα σε ισχύ', 'renderExpiryAlerts()');
    console.error(e);
  }
}

// Inline date editor (click on a document cell)
async function _expInlineEdit(e, recId, fieldName, vType) {
  e.stopPropagation();
  const td = e.currentTarget;
  if (td.querySelector('input[type="date"]')) return;
  const currentVal = (vType === 'Truck'
    ? MAINT.trucks.find(v=>v.id===recId)
    : MAINT.trailers.find(v=>v.id===recId)
  )?.fields[fieldName] || '';
  const inp = document.createElement('input');
  inp.type = 'date';
  inp.className = 'mnt-inline-input';
  inp.value = currentVal ? toLocalDate(currentVal) : '';
  inp.style.width = '140px';
  td.innerHTML = '';
  td.appendChild(inp);
  // Month spelled out: the native control follows the browser language (see dateReadout).
  const readout = document.createElement('div');
  readout.className = 'mnt-dim';
  readout.style.fontSize = 'var(--text-xs)';
  readout.textContent = dateReadout(inp.value);
  td.appendChild(readout);
  inp.addEventListener('input', () => { readout.textContent = dateReadout(inp.value); });
  inp.focus();

  const orig = inp.value;
  let saving = false;
  const save = async () => {
    if (saving) return;
    saving = true;
    const newVal = inp.value || null;
    td.innerHTML = '<span class="mnt-dim">Αποθήκευση…</span>';
    try {
      const tableId = vType === 'Truck' ? TABLES.TRUCKS : TABLES.TRAILERS;
      await atSafePatch(tableId, recId, { [fieldName]: newVal });
      const rec = (vType === 'Truck' ? MAINT.trucks : MAINT.trailers).find(v=>v.id===recId);
      if (rec) rec.fields[fieldName] = newVal;
      _expiryPaint();
    } catch(err) {
      showErrorToast('Η αποθήκευση απέτυχε — η ημερομηνία δεν άλλαξε. Ξαναδοκίμασε.');
      if (typeof logError === 'function') logError(err, 'maint expiry: inline date');
      _expiryPaint();
    }
  };
  // Save ONCE, on Enter or on leaving the cell — not on 'change'. A native date
  // input fires 'change' after every complete segment edit, so typing a date
  // wrote each intermediate value (P47331, 25/9: five PATCHes in a minute,
  // 09-01→09-02→09-26→08-26→2027-08-26); stopping half-way left a wrong date.
  // A half-typed date (badInput) is a cancel, never a silent clear.
  const commit = () => {
    if (!td.contains(inp)) return;
    if (inp.validity.badInput || inp.value === orig) { _expiryPaint(); return; }
    save();
  };
  inp.addEventListener('blur', commit);
  inp.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
    else if (ev.key === 'Escape') { inp.removeEventListener('blur', commit); _expiryPaint(); }
  });
}

// Inline text editor for the insurer (trucks only — trailers have no column)
async function _expInsurerEdit(e, recId, vType) {
  e.stopPropagation();
  const td = e.currentTarget;
  if (td.querySelector('input[type="text"]')) return;
  const rec = (vType === 'Truck' ? MAINT.trucks : MAINT.trailers).find(v=>v.id===recId);
  const currentVal = rec?.fields['Insurance Partner'] || '';
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.className = 'mnt-inline-input';
  inp.value = currentVal;
  inp.placeholder = 'Ασφαλιστής…';
  inp.style.width = '150px';
  td.innerHTML = '';
  td.appendChild(inp);
  inp.focus();
  inp.select();
  const save = async () => {
    const newVal = inp.value.trim() || null;
    td.innerHTML = '<span class="mnt-dim">Αποθήκευση…</span>';
    try {
      const tableId = vType === 'Truck' ? TABLES.TRUCKS : TABLES.TRAILERS;
      await atSafePatch(tableId, recId, { 'Insurance Partner': newVal });
      if (rec) rec.fields['Insurance Partner'] = newVal;
      _expiryPaint();
    } catch(err) {
      showErrorToast('Η αποθήκευση απέτυχε — ο ασφαλιστής δεν άλλαξε. Ξαναδοκίμασε.');
      if (typeof logError === 'function') logError(err, 'maint expiry: insurer');
      _expiryPaint();
    }
  };
  inp.addEventListener('blur', save);
  inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter') inp.blur(); if (ev.key === 'Escape') _expiryPaint(); });
}

let _expiryTab = 'all'; // 'all', 'expired', 'expiring30', 'valid'
// Document type to narrow by ('KTEO'|'KEK'|'FRC'|'Insurance'|''), so the
// Maintenance Dashboard KPIs can land on the exact rows they counted instead
// of dumping the reader on an unfiltered list of 64 vehicles.
// See docs/design/DEEP_AUDIT_2026-08-04/maint_dash.md MD-2 / Π2.
let _expiryDocType = '';
let _expirySearch = '';
/**
 * Open Expiry Alerts pre-filtered. Called from the Maintenance Dashboard.
 * @param {string} tab - 'all'|'expired'|'expiring30'|'valid'
 * @param {string} [docType] - 'KTEO'|'KEK'|'FRC'|'Insurance'
 * @param {string} [plate] - lands the search on one vehicle («άνοιγμα →»)
 */
function _expiryGoto(tab, docType, plate) {
  _expiryTab = tab || 'all';
  _expiryDocType = docType || '';
  _expirySearch = plate ? String(plate).toLowerCase() : '';
  navigate('maint_expiry');
}

function _expiryFilterRows(rows) {
  let out = rows;
  if (_expiryTab === 'expired') out = out.filter(r => r.worst !== null && r.worst < 0);
  if (_expiryTab === 'expiring30') out = out.filter(r => r.worst !== null && r.worst >= 0 && r.soon);
  if (_expiryTab === 'valid') out = out.filter(r => r.worst === null || (r.worst >= 0 && !r.soon));
  // Keeps only vehicles whose THAT document is expired — matches what the KPI counted.
  if (_expiryDocType) out = out.filter(r => r.docs.some(d => d.label === _expiryDocType && d.days !== null && d.days < 0));
  if (_expirySearch) { const q = _expirySearch; out = out.filter(r => r.plate.toLowerCase().includes(q) || r.brand.toLowerCase().includes(q) || r.model.toLowerCase().includes(q) || (r.insurer||'').toLowerCase().includes(q)); }
  return out;
}

// Renewal actions per plate: the Done MAINT_REQ rows that «✓ Ανανεώθηκε»
// creates («KTEO — Renewal»). Inline date edits leave no such trace (only the
// audit_log, which is not a source of truth — DECISION_LOG 2/9).
function _expiryRenewals() {
  const byPlate = {};
  for (const r of MREQ.data) {
    const f = r.fields;
    const m = /^(KTEO|KEK|FRC|Insurance)\s+—\s+Renewal$/i.exec(String(f['Description'] || '').trim());
    if (!m || f['Status'] !== 'Done' || !f['Date Reported']) continue;
    const plate = String(f['Vehicle Plate'] || '').toUpperCase();
    const ago = -(_daysUntil(f['Date Reported']) ?? 0);
    const cur = byPlate[plate];
    if (!cur || ago < cur.ago) byPlate[plate] = { doc: m[1], ago, date: f['Date Reported'] };
  }
  return byPlate;
}

function _expiryPaint() {
  // SH-2/MA-3 guard: μην ζωγραφίσεις αν ο χρήστης έχει ήδη φύγει.
  if (typeof currentPage !== 'undefined' && currentPage !== 'maint_expiry') return;
  _mntCloseDrawer();
  const truckRows = _expiryVehicleRows(MAINT.trucks, TRUCK_EXPIRY_FIELDS, 'Truck');
  const trailerRows = _expiryVehicleRows(MAINT.trailers, TRAILER_EXPIRY_FIELDS, 'Trailer');
  const all = [...truckRows, ...trailerRows];

  // KPIs — count per vehicle (not per document)
  const expiredTrucks = truckRows.filter(r => r.worst !== null && r.worst < 0).length;
  const expiredTrailers = trailerRows.filter(r => r.worst !== null && r.worst < 0).length;
  const expiring30 = all.filter(r => r.worst !== null && r.worst >= 0 && r.soon).length;
  const valid = all.filter(r => r.worst === null || (r.worst >= 0 && !r.soon)).length;
  const expired = expiredTrucks + expiredTrailers;
  const total = all.length;
  const compliant = total - expired;
  const compliancePct = _pctOf(compliant, total);
  const compCls = compliancePct === null ? '' : compliancePct >= 90 ? 'ok' : compliancePct >= 70 ? 'warn' : 'bad';

  const renewals = _expiryRenewals();
  const renewed7 = Object.values(renewals).filter(r => r.ago <= 7).length;

  const fTrucks = _expiryFilterRows(truckRows);
  const fTrailers = _expiryFilterRows(trailerRows);

  // Report the figures this page shows. The key names say what is being
  // counted, because that is the whole confusion this page sat at the centre
  // of: expiredVehicles here vs expiredDocRows on the Maintenance Dashboard.
  if (typeof reportPageMetrics === 'function') reportPageMetrics('maint_expiry', {
    expiredVehicles: expired,
    expiringVehicles30d: expiring30,
    validVehicles: valid,
    totalVehicles: total,
    compliantVehicles: compliant,
    compliancePct,
  });

  // Δ2: zero → disabled (the active one stays clickable so the reader can see it is empty).
  const pill = (id, label, count, sev) =>
    `<button type="button" class="mnt-pill ${sev || ''} ${_expiryTab === id ? 'active' : ''}" ${count || _expiryTab === id ? '' : 'disabled'} onclick="_expiryTab='${id}';_expiryPaint()"><b>${count}</b> ${label}</button>`;

  const docCell = (r, d) => {
    const editAttr = `onclick="_expInlineEdit(event,'${r.id}','${d.field}','${r.vType}')"`;
    if (!d.date) return `<td class="mnt-cell-edit" ${editAttr} title="Κλικ για καταχώρηση"><span class="mnt-dim">—</span></td>`;
    const due = _dueText(d.days, _expiryWarnDays(r.country, d.label));
    return `<td class="mnt-cell-edit mnt-num" ${editAttr} title="Κλικ για αλλαγή">${_fmtDMY(d.date)} <span class="${due.band || due.cls}" style="font-size:var(--text-sm);margin-left:4px">${due.text}</span></td>`;
  };
  const renewCell = (plate) => {
    const rn = renewals[String(plate).toUpperCase()];
    if (!rn) return `<td><span class="mnt-dim">—</span></td>`;
    return `<td><span class="mnt-ok">✓</span> <span class="mnt-mid" style="font-size:var(--text-sm)">${EXPIRY_DOC_GR[rn.doc] || rn.doc} — ${_relDays(rn.date)}</span></td>`;
  };
  const vehicleCell = (r) => {
    const sub = [r.brand, r.model].filter(Boolean).join(' ');
    const kind = r.vType === 'Trailer' && r.trailerType ? ` · ${escapeHtml(r.trailerType)}` : '';
    return `<td><div class="mnt-cell2"><span class="mnt-main">${escapeHtml(r.plate)}</span><span class="mnt-dim">${escapeHtml(sub) || 'μάρκα/μοντέλο — δεν έχει καταχωρηθεί'}${kind}</span></div></td>`;
  };
  const rowsFor = (rows, fields, vType) => rows.map(r => {
    const cells = fields.map(ef => {
      const d = r.docs.find(x => x.field === ef.field);
      if (!d) return `<td><span class="mnt-dim" style="font-size:var(--text-sm)">δεν απαιτείται</span></td>`;
      return docCell(r, d);
    }).join('');
    const insurer = vType === 'Truck'
      ? `<td class="mnt-cell-edit mnt-mid" onclick="_expInsurerEdit(event,'${r.id}','Truck')" title="Κλικ για αλλαγή">${r.insurer ? escapeHtml(r.insurer) : '<span class="mnt-dim">—</span>'}</td>`
      : `<td><span class="mnt-dim">—</span></td>`;
    return `<tr>${vehicleCell(r)}${cells}${insurer}${renewCell(r.plate)}</tr>`;
  }).join('');
  // Groups the expiry table by registration country (owner 7/9 — same rule
  // and helper as the fleet lists in core/entity.js, so the two screens can
  // never disagree on group order/naming). Vehicles sort by plate INSIDE each
  // group here — the table's normal worst-expiry-first order would otherwise
  // scatter a country's rows across every group instead of keeping them together.
  const groupedRowsFor = (rows, fields, vType, colspan) => {
    const byPlate = [...rows].sort((a, b) => String(a.plate).localeCompare(String(b.plate)));
    return groupByCountry(byPlate, r => r.country).map(g => `
      <tr class="entity-group-row"><td colspan="${colspan}" style="background:#F0F5FA;color:var(--text-dim);font-size:10px;font-weight:600;letter-spacing:1px;text-transform:uppercase;padding:8px 18px;cursor:default">${escapeHtml(g.name)} · ${g.items.length}</td></tr>
      ${rowsFor(g.items, fields, vType)}
    `).join('');
  };
  const emptyRow = (cols, msg) => `<tr><td colspan="${cols}" style="height:auto;padding:0">${showEmpty({ illustration: 'truck', title: msg, description: 'Άλλαξε φίλτρο ή αναζήτηση για να δεις οχήματα.' })}</td></tr>`;

  const truckHead = TRUCK_EXPIRY_FIELDS.map(ef => `<th>${ef.label === 'Insurance' ? 'ΑΣΦΑΛΕΙΑ' : ef.label}</th>`).join('');
  const trailerHead = TRAILER_EXPIRY_FIELDS.map(ef => `<th>${ef.label === 'Insurance' ? 'ΑΣΦΑΛΕΙΑ' : ef.label}</th>`).join('');

  document.getElementById('content').innerHTML = `
    <div class="mnt-head">
      <span class="mnt-title">Λήξεις Εγγράφων</span>
      <span class="mnt-sub">${total} ενεργά οχήματα</span>
      ${pill('all', 'όλα', total)}
      ${pill('expired', 'ληγμένα', expired, 'is-danger')}
      ${pill('expiring30', 'λήγουν σύντομα', expiring30, 'is-warning')}
      ${pill('valid', 'σε ισχύ', valid, 'is-ok')}
      ${_expiryDocType ? `<button type="button" class="mnt-pill active" onclick="_expiryDocType='';_expiryPaint()" title="Καθαρισμός φίλτρου εγγράφου">μόνο ${escapeHtml(EXPIRY_DOC_GR[_expiryDocType] || _expiryDocType)} ✕</button>` : ''}
      <span class="mnt-spacer"></span>
      <input class="mnt-search" id="exp-q" placeholder="Αναζήτηση πινακίδας ή μάρκας…" value="${escapeHtml(_expirySearch)}" oninput="_expirySearchFn(this.value)">
      <button type="button" class="btn btn-ghost btn-sm" onclick="_expiryExportCSV()">Εξαγωγή CSV</button>
      <button type="button" class="btn btn-ghost btn-sm" onclick="_expiryPrint()">${icon('printer', 14)} Εκτύπωση</button>
      ${_mntRefreshBtn("MAINT._loaded=false;MREQ._loaded=false;renderExpiryAlerts()")}
    </div>

    <div class="mnt-kpis">
      <button type="button" class="mnt-kpi ${_expiryTab === 'all' && !_expiryDocType ? 'active' : ''}" onclick="_expiryTab='all';_expiryDocType='';_expiryPaint()">
        <span class="mnt-kpi-l">Συμμόρφωση στόλου</span>
        <span class="mnt-kpi-v ${compCls}" style="font-size:var(--text-xl)">${compliancePct === null ? '—' : compliancePct + '%'}</span>
        <span class="mnt-bar"><i class="${compCls}" style="width:${compliancePct || 0}%"></i></span>
        <span class="mnt-kpi-s">${compliant}/${total} οχήματα χωρίς ληγμένο έγγραφο</span>
      </button>
      <button type="button" class="mnt-kpi ${_expiryTab === 'expired' ? 'active' : ''}" onclick="_expiryTab='expired';_expiryPaint()">
        <span class="mnt-kpi-l">Οχήματα με ληγμένο</span>
        <span class="mnt-kpi-v ${expired ? 'bad' : 'ok'}" style="font-size:var(--text-xl)">${expired}</span>
        <span class="mnt-kpi-s">${expiredTrucks} ${expiredTrucks === 1 ? 'φορτηγό' : 'φορτηγά'} · ${expiredTrailers} ${expiredTrailers === 1 ? 'ρυμούλκα' : 'ρυμούλκες'}${expired ? ' — άμεση ανανέωση' : ''}</span>
      </button>
      <button type="button" class="mnt-kpi ${_expiryTab === 'expiring30' ? 'active' : ''}" onclick="_expiryTab='expiring30';_expiryPaint()">
        <span class="mnt-kpi-l" title="30 ημέρες· 60 για το ΚΤΕΟ βουλγαρικών οχημάτων">Λήγουν σύντομα</span>
        <span class="mnt-kpi-v ${expiring30 ? 'warn' : 'ok'}" style="font-size:var(--text-xl)">${expiring30}</span>
        <span class="mnt-kpi-s">${expiring30 ? 'χρειάζονται προγραμματισμό' : 'τίποτα δεν λήγει σύντομα'}</span>
      </button>
      <div class="mnt-kpi">
        <span class="mnt-kpi-l">Ανανεώθηκαν — 7 ημ.</span>
        <span class="mnt-kpi-v ${renewed7 ? 'ok' : ''}" style="font-size:var(--text-xl)">${MREQ._expiryLoadFailed ? '—' : renewed7}</span>
        <span class="mnt-kpi-s">${MREQ._expiryLoadFailed ? 'το ιστορικό ενεργειών δεν φορτώθηκε' : 'από το ιστορικό ενεργειών («✓ Ανανεώθηκε»)'}</span>
      </div>
    </div>

    <div class="mnt-section"><b>ΦΟΡΤΗΓΑ</b><span class="mnt-sub">${fTrucks.length}${fTrucks.length !== truckRows.length ? ` από ${truckRows.length}` : ''} ενεργά</span></div>
    <table class="mnt-table" id="exp-tbl-trucks">
      <thead><tr><th style="width:18%">ΟΧΗΜΑ</th>${truckHead}<th>ΑΣΦΑΛΙΣΤΗΣ</th><th>ΑΝΑΝΕΩΘΗΚΕ</th></tr></thead>
      <tbody>${fTrucks.length ? groupedRowsFor(fTrucks, TRUCK_EXPIRY_FIELDS, 'Truck', 3 + TRUCK_EXPIRY_FIELDS.length) : emptyRow(3 + TRUCK_EXPIRY_FIELDS.length, 'Κανένα φορτηγό σε αυτή την κατηγορία')}</tbody>
    </table>

    <div class="mnt-section" style="margin-top:var(--space-4)"><b>ΡΥΜΟΥΛΚΕΣ</b><span class="mnt-sub">${fTrailers.length}${fTrailers.length !== trailerRows.length ? ` από ${trailerRows.length}` : ''} ενεργές</span></div>
    <table class="mnt-table" id="exp-tbl-trailers">
      <thead><tr><th style="width:18%">ΟΧΗΜΑ</th>${trailerHead}<th>ΑΣΦΑΛΙΣΤΗΣ</th><th>ΑΝΑΝΕΩΘΗΚΕ</th></tr></thead>
      <tbody>${fTrailers.length ? groupedRowsFor(fTrailers, TRAILER_EXPIRY_FIELDS, 'Trailer', 3 + TRAILER_EXPIRY_FIELDS.length) : emptyRow(3 + TRAILER_EXPIRY_FIELDS.length, 'Καμία ρυμούλκα σε αυτή την κατηγορία')}</tbody>
    </table>
    <div class="mnt-foot">Ασφαλιστής ρυμουλκών: δεν υπάρχει στήλη στον πίνακα trailers — δεν καταχωρείται ακόμη. · Κλικ σε ημερομηνία ή ασφαλιστή για επεξεργασία.</div>`;

  // ΧΩΡΙΣΤΑ ανά πίνακα, ΠΟΤΕ μαζί: φορτηγά και ρυμούλκες έχουν ίδιο πλήθος
  // στηλών, αλλά ο ΑΣΦΑΛΙΣΤΗΣ είναι γεμάτος στα φορτηγά και κενός στις
  // ρυμούλκες. Κοινή κρίση θα κρατούσε ζωντανές 37 παύλες.
  collapseEmptyColumns('exp-tbl-trucks', 'maint:expiry:trucks');
  collapseEmptyColumns('exp-tbl-trailers', 'maint:expiry:trailers');
}

function _expirySearchFn(v) {
  _expirySearch = v.toLowerCase().trim();
  _expiryPaint();
  const el = document.getElementById('exp-q');
  if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
}

function _expiryExportCSV() {
  const truckRows = _expiryVehicleRows(MAINT.trucks, TRUCK_EXPIRY_FIELDS, 'Truck');
  const trailerRows = _expiryVehicleRows(MAINT.trailers, TRAILER_EXPIRY_FIELDS, 'Trailer');
  // Apply same shared filter (tab + search)
  const all = [..._expiryFilterRows(truckRows), ..._expiryFilterRows(trailerRows)];
  if (!all.length) { toast('Δεν υπάρχουν δεδομένα για εξαγωγή', 'error'); return; }
  const rows = [['Τύπος','Πινακίδα','Μάρκα','Μοντέλο','KTEO λήξη','KTEO ημέρες','KEK/FRC λήξη','KEK/FRC ημέρες','Ασφάλεια λήξη','Ασφάλεια ημέρες','Ασφαλιστής']];
  all.forEach(r => {
    const d = r.docs;
    const kt = d.find(x => x.label === 'KTEO'), kf = d.find(x => x.label === 'KEK' || x.label === 'FRC'), ins = d.find(x => x.label === 'Insurance');
    rows.push([_mntTypeGr(r.vType), r.plate, r.brand, r.model,
      kt?.date||'', kt?.days??'', kf?.date||'', kf?.days??'', ins?.date||'', ins?.days??'', r.insurer]);
  });
  const csv = rows.map(r => r.map(c => `"${String(csvSafeCell(c)).replace(/"/g,'""')}"`).join(',')).join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `fleet_expiry_${localToday()}.csv`; a.click(); URL.revokeObjectURL(a.href);
  toast('Το CSV εξήχθη');
}

// Print through the app's own stylesheet (tokens), not a copied colour list.
function _expiryPrint() {
  const content = document.getElementById('content').innerHTML;
  const css = document.getElementById('maint-css')?.textContent || '';
  const base = document.baseURI.replace(/[^/]*$/, '');
  const win = window.open('', '_blank');
  if (!win) { toast('Ο browser μπλόκαρε το παράθυρο εκτύπωσης', 'error'); return; }
  win.document.write(`<!DOCTYPE html><html lang="el"><head><meta charset="utf-8"><title>Λήξεις Εγγράφων — Petras Group</title>
    <link href="https://fonts.googleapis.com/css2?family=Syne:wght@400;700;800&family=DM+Sans:wght@400;500;600&display=swap" rel="stylesheet">
    <link rel="stylesheet" href="${base}assets/style.css">
    <style>${css}
      body { padding:var(--space-6); background:var(--surface-card); color:var(--text); font-family:'DM Sans',sans-serif; }
      button, input, .mnt-foot { display:none !important; }
      .mnt-kpi { display:flex; }
      @media print { body { padding:var(--space-3); } }
    </style></head><body>${content}</body></html>`);
  win.document.close();
  setTimeout(() => win.print(), 900);
}

// ═════════════════════════════════════════════════════════════════
// PAGE: ΙΣΤΟΡΙΚΟ SERVICE (w2-maint-service-overview 156:577)
// ═════════════════════════════════════════════════════════════════
let _svcFilters = { vehicle: '', type: '', status: '', year: '', workshop: '', review: '', q: '' };

async function renderServiceRecords() {
  document.getElementById('content').innerHTML = showLoading('Φόρτωση ιστορικού service…');
  try {
    await _maintLoad(true);
    _svcPaint();
  } catch(e) {
    document.getElementById('content').innerHTML = _mntErrorHtml('το ιστορικό service', 'δεν υπάρχουν εργασίες', 'renderServiceRecords()');
    console.error(e);
  }
}

function _svcSetFilter(k, v) {
  _svcFilters[k] = v;
  _svcPaint();
  // Το _svcPaint ξαναγράφει ΟΛΟ το #content, οπότε το πεδίο αναζήτησης χάνει την
  // εστίαση σε κάθε πλήκτρο. Την επαναφέρουμε με τον δρομέα στο τέλος, αλλιώς η
  // αναζήτηση είναι απλώς αδύνατη.
  if (k === 'q') {
    const el = document.getElementById('svc-q');
    if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
  }
}

function _svcClearFilters() {
  Object.keys(_svcFilters).forEach(k => _svcFilters[k] = '');
  _svcPaint();
}

function _svcSortedHistory() {
  return [...MAINT.history].sort((a, b) => (b.fields['Date']||'').localeCompare(a.fields['Date']||''));
}

// One table row for a service record — shared by Ιστορικό Service and the
// per-vehicle histories (showVehicle toggles the ΟΧΗΜΑ/ΚΑΤΗΓΟΡΙΑ column).
function _svcRowHtml(r, showVehicle) {
  const f = r.fields;
  const cat = MAINT_TYPE_LABEL[f['Type']] || f['Type'] || '';
  const status = MAINT_STATUS_LABEL[f['Status']] || f['Status'] || '—';
  const review = f['Needs Review'] ? `<span class="mnt-warn" style="font-size:var(--text-xs)">θέλει έλεγχο</span>` : '';
  // Description and parts are free text and used to wrap to 2–3 lines: the row
  // stays ≤44px (DESIGN.md #5), the full text is in the title and in the card.
  const desc = escapeHtml(f['Description'] || '');
  const descCell = `<span class="mnt-clip" title="${desc}">${desc || '—'}</span>`;
  const first = showVehicle
    ? `<td><div class="mnt-cell2"><span class="mnt-main">${escapeHtml(f['Vehicle Plate'] || '—')}</span><span class="mnt-dim">${_mntTypeGr(f['Vehicle Type']) || '—'}</span></div></td>
       <td><div class="mnt-cell2">${descCell}${cat ? `<span class="mnt-dim mnt-clip">${escapeHtml(cat)}</span>` : ''}</div></td>`
    : `<td class="mnt-mid" style="font-size:var(--text-sm)">${escapeHtml(cat || '—')}</td>
       <td>${descCell}</td>`;
  const parts = escapeHtml(f['Parts'] || '');
  return `<tr class="click" onclick="_svcOpenCard('${r.id}')">
    <td class="mnt-num" data-sort-value="${escapeHtml(String(f['Date'] || '').slice(0, 10))}">${_fmtDMY(f['Date'])}</td>
    ${first}
    <td>${_wsCell(f['Workshop'])}</td>
    <td class="mnt-mid" style="font-size:var(--text-sm)">${parts ? `<span class="mnt-clip" title="${parts}">${parts}</span>` : '<span class="mnt-dim">—</span>'}</td>
    <td class="r mnt-num" style="font-weight:500">${_fmtCost(f['Cost'])}</td>
    <td class="r mnt-num mnt-mid">${f['Odometer km'] ? Number(f['Odometer km']).toLocaleString('el-GR') : '<span class="mnt-dim">—</span>'}</td>
    <td data-sort-value="${escapeHtml(status)}"><div class="mnt-cell2"><span class="mnt-mid" style="font-size:var(--text-sm)">${escapeHtml(status)}</span>${review}</div></td>
  </tr>`;
}

function _svcPaint() {
  // SH-2/MA-3 guard: μην ζωγραφίσεις αν ο χρήστης έχει ήδη φύγει.
  if (typeof currentPage !== 'undefined' && currentPage !== 'maint_svc') return;
  _mntCloseDrawer();
  let records = _svcSortedHistory();

  // Apply filters
  if (_svcFilters.vehicle) records = records.filter(r => r.fields['Vehicle Plate'] === _svcFilters.vehicle);
  if (_svcFilters.type)    records = records.filter(r => r.fields['Type'] === _svcFilters.type);
  if (_svcFilters.status)  records = records.filter(r => r.fields['Status'] === _svcFilters.status);
  if (_svcFilters.year)    records = records.filter(r => (r.fields['Date']||'').startsWith(_svcFilters.year));
  if (_svcFilters.workshop) records = records.filter(r => _wsName(r.fields['Workshop']) === _svcFilters.workshop);
  if (_svcFilters.review)  records = records.filter(r => _svcFilters.review === 'yes' ? !!r.fields['Needs Review'] : !r.fields['Needs Review']);
  if (_svcFilters.q) {
    // Ένα πεδίο που ψάχνει παντού: με 1.091 εγγραφές το «θυμάμαι τι έγινε αλλά όχι πότε»
    // είναι η συνηθισμένη περίπτωση, και τα dropdown δεν το καλύπτουν.
    const q = _svcFilters.q.toLowerCase();
    records = records.filter(r => {
      const f = r.fields;
      return [f['Vehicle Plate'], f['Description'], f['Parts'], f['Invoice Number'],
              f['Notes'], _wsName(f['Workshop']), MAINT_TYPE_LABEL[f['Type']] || f['Type']]
        .some(v => String(v || '').toLowerCase().includes(q));
    });
  }

  const allRecs = MAINT.history;
  const types = [...new Set(allRecs.map(r => r.fields['Type']).filter(Boolean))].sort();
  const vehicles = [...new Set(allRecs.map(r => r.fields['Vehicle Plate']).filter(Boolean))].sort();
  const statuses = [...new Set(allRecs.map(r => r.fields['Status']).filter(Boolean))].sort();
  const years = [...new Set(allRecs.map(r => (r.fields['Date']||'').slice(0,4)).filter(Boolean))].sort().reverse();
  const workshops = [...new Set(allRecs.map(r => _wsName(r.fields['Workshop'])).filter(n => n && n !== '—'))].sort();
  const reviewCount = allRecs.filter(r => r.fields['Needs Review']).length;
  const anyFilter = Object.values(_svcFilters).some(Boolean);

  const sel = (key, label, allLabel, opts) => `<select class="mnt-select" title="${label}" onchange="_svcSetFilter('${key}',this.value)">
      <option value="">${label}: ${allLabel}</option>
      ${opts.map(([v, l]) => `<option value="${escapeHtml(v)}" ${_svcFilters[key] === v ? 'selected' : ''}>${escapeHtml(l)}</option>`).join('')}
    </select>`;

  document.getElementById('content').innerHTML = `
    <div class="mnt-head">
      <span class="mnt-title">Ιστορικό Service</span>
      <span class="mnt-sub">${allRecs.length.toLocaleString('el-GR')} εργασίες${anyFilter ? ` · εμφανίζονται ${records.length.toLocaleString('el-GR')}` : ''}</span>
      ${sel('vehicle', 'Όχημα', 'Όλα', vehicles.map(v => [v, v]))}
      ${sel('type', 'Τύπος', 'Όλοι', types.map(t => [t, MAINT_TYPE_LABEL[t] || t]))}
      ${sel('workshop', 'Συνεργείο', 'Όλα', workshops.map(w => [w, w]))}
      ${sel('year', 'Έτος', 'Όλα', years.map(y => [y, y]))}
      ${sel('status', 'Κατάσταση', 'Όλες', statuses.map(s => [s, MAINT_STATUS_LABEL[s] || s]))}
      <button type="button" class="mnt-pill is-warning ${_svcFilters.review === 'yes' ? 'active' : ''}" ${reviewCount || _svcFilters.review === 'yes' ? '' : 'disabled'} title="Εγγραφές με προβληματικό δεδομένο στην πηγή" onclick="_svcSetFilter('review', _svcFilters.review === 'yes' ? '' : 'yes')"><b>${reviewCount}</b> θέλουν έλεγχο</button>
      ${anyFilter ? `<button type="button" class="mnt-link" onclick="_svcClearFilters()">καθαρισμός ✕</button>` : ''}
      <span class="mnt-spacer"></span>
      <input id="svc-q" class="mnt-search" style="width:200px" placeholder="Αναζήτηση…" title="Περιγραφή, ανταλλακτικό, τιμολόγιο, συνεργείο, πινακίδα"
             value="${escapeHtml(_svcFilters.q||'')}" oninput="_svcSetFilter('q',this.value)">
      <button type="button" class="btn btn-ghost btn-sm" onclick="_svcOpenForm(null, {scan:true})">Σάρωση τιμολογίου</button>
      <button type="button" class="btn btn-primary btn-sm" onclick="_svcOpenForm()">Νέα εγγραφή</button>
      ${_mntRefreshBtn("MAINT.history=[];renderServiceRecords()")}
    </div>

    <table class="mnt-table mnt-fixed" id="svc-tbl" data-sort-id="maint_svc">
      <thead><tr>
        <th style="width:100px" data-sort="date">ΗΜ/ΝΙΑ</th><th style="width:150px" data-sort="text">ΟΧΗΜΑ</th><th data-sort="text">ΕΡΓΑΣΙΑ</th><th style="width:200px" data-sort="text">ΣΥΝΕΡΓΕΙΟ</th>
        <th style="width:130px" data-sort="text">ΑΡ. ΑΝΤ/ΚΟΥ</th><th class="r" style="width:110px" data-sort="num">ΚΟΣΤΟΣ</th><th class="r" style="width:120px" data-sort="num">ΟΔΟΜΕΤΡΟ</th><th style="width:140px" data-sort="text">ΚΑΤΑΣΤΑΣΗ</th>
      </tr></thead>
      <tbody>${records.length ? records.map(r => _svcRowHtml(r, true)).join('') : `<tr><td colspan="8" style="height:auto;padding:0">${showEmpty({
            illustration: 'order',
            title: anyFilter ? 'Καμία εργασία με αυτά τα φίλτρα' : 'Καμία καταγραφή συντήρησης ακόμη',
            description: anyFilter ? 'Άλλαξε ή καθάρισε τα φίλτρα.' : 'Εδώ καταγράφονται συντηρήσεις, επισκευές και έλεγχοι των οχημάτων του στόλου.',
            action: anyFilter ? { label: 'Καθαρισμός φίλτρων', onClick: '_svcClearFilters()' } : { label: 'Νέα εγγραφή', onClick: '_svcOpenForm()' }
          })}</td></tr>`}</tbody>
    </table>`;

  // ΑΡ. ΑΝΤ/ΚΟΥ και ΟΔΟΜΕΤΡΟ ΔΕΝ κρύβονται εδώ, και είναι σκόπιμο: έχουν 62 και
  // 76 πραγματικές τιμές αντίστοιχα στις 1.095 (Supabase 3/9). Ο κανόνας κόβει
  // μόνο στο 100%. Θα κρυφτούν μόνοι τους όταν ένα φίλτρο αφήσει ορατές μόνο
  // γραμμές χωρίς τιμή — εκεί όντως δεν λένε τίποτα.
  collapseEmptyColumns('svc-tbl', 'maint:svc');
  // Click a header to sort (T73, Nick 14/10: every simple table, one way).
  if (typeof TableSort !== 'undefined') TableSort.apply(document.getElementById('content'));
}

// ── Record card (w2-maint-service-record-card 196:754) ──────────
function _svcOpenCard(id) {
  const rec = MAINT.history.find(r => r.id === id);
  if (!rec) { toast('Η εγγραφή δεν βρέθηκε', 'error'); return; }
  const f = rec.fields;
  const ws = _wsRec(f['Workshop']);
  const cat = MAINT_TYPE_LABEL[f['Type']] || f['Type'] || '';
  const status = MAINT_STATUS_LABEL[f['Status']] || f['Status'] || '—';
  const next = f['Next Service km'] ? `στα ${Number(f['Next Service km']).toLocaleString('el-GR')} χλμ`
             : f['Next Service Date'] ? _fmtDMY(f['Next Service Date'], true) : null;
  const spec = (label, val) => `<div class="ecard-spec"><span class="ecard-spec-label" style="min-width:150px">${label}</span><span class="ecard-spec-val${val ? '' : ' dim'}">${val || '—'}</span></div>`;
  const wsContact = ws ? [ws.fields['City'], ws.fields['Phone']].filter(Boolean).join(' · ') : '';
  _mntHost('mnt-drawer-host').innerHTML = `
    <div class="mnt-drawer-bg" onclick="_mntCloseDrawer()"></div>
    <div class="mnt-drawer" role="dialog" aria-modal="true" aria-label="Εγγραφή service ${escapeHtml(f['Vehicle Plate'] || '')}">
      <div class="mnt-drawer-head">
        <div style="display:flex;align-items:center;gap:var(--space-2)">
          <span class="mnt-drawer-plate">${escapeHtml(f['Vehicle Plate'] || '—')}</span>
          <span class="mnt-dim">${escapeHtml(cat)}${f['Vehicle Type'] ? ' · ' + _mntTypeGr(f['Vehicle Type']) : ''}</span>
          <button type="button" class="mnt-drawer-x" onclick="_mntCloseDrawer()" aria-label="Κλείσιμο">✕</button>
        </div>
        <span class="mnt-dim">${_fmtDMY(f['Date'], true)} · ${escapeHtml(status)}${f['Needs Review'] ? ' · θέλει έλεγχο' : ''}</span>
      </div>
      <div class="ecard-sec"><div class="ecard-sec-title">Εργασία</div><div class="ecard-sec-body">${escapeHtml(f['Description'] || '') || '<span class="mnt-dim">δεν έχει καταχωρηθεί</span>'}</div></div>
      <div class="ecard-sec"><div class="ecard-sec-title">Στοιχεία</div>
        ${spec('Κόστος', _fmtCost(f['Cost']) === '—' ? '' : _fmtCost(f['Cost']))}
        ${spec('Οδόμετρο', f['Odometer km'] ? Number(f['Odometer km']).toLocaleString('el-GR') + ' χλμ' : '')}
        ${spec('Αρ. τιμολογίου', escapeHtml(f['Invoice Number'] || ''))}
        ${spec('Επόμενο σέρβις', next ? escapeHtml(next) : '')}
      </div>
      <div class="ecard-sec"><div class="ecard-sec-title">Ανταλλακτικά</div><div class="ecard-sec-body">${escapeHtml(f['Parts'] || '') || '<span class="mnt-dim">—</span>'}</div></div>
      <div class="ecard-sec"><div class="ecard-sec-title">Συνεργείο</div>
        <div style="display:flex;align-items:center;gap:var(--space-2)"><span style="font-weight:500;color:var(--text)">${ws ? escapeHtml(ws.fields['Name'] || '—') : '<span class="mnt-dim">δεν έχει καταχωρηθεί</span>'}</span>
          ${ws ? `<span class="mnt-spacer"></span><button type="button" class="mnt-link" onclick="_mntOpenWorkshop('${ws.id}')">καρτέλα →</button>` : ''}</div>
        ${ws ? `<div class="mnt-dim" style="margin-top:var(--space-1)">${wsContact ? escapeHtml(wsContact) : 'πόλη/τηλέφωνο — δεν έχουν καταχωρηθεί'}</div>` : ''}
      </div>
      <div class="ecard-sec" style="border-bottom:none"><div class="ecard-sec-title">Σημειώσεις</div><div class="ecard-sec-body mnt-mid">${escapeHtml(f['Notes'] || '') || '<span class="mnt-dim">—</span>'}</div></div>
      <div class="mnt-drawer-foot">
        <button type="button" class="btn btn-ghost btn-sm" style="margin-right:auto;color:var(--danger)" onclick="_svcDelete('${rec.id}')">Διαγραφή</button>
        <button type="button" class="btn btn-ghost btn-sm" onclick="_mntCloseDrawer()">Κλείσιμο</button>
        <button type="button" class="btn btn-primary btn-sm" onclick="_mntCloseDrawer();_svcOpenForm('${rec.id}')">Επεξεργασία</button>
      </div>
    </div>`;
}

// «καρτέλα →»: the Workshops screen has no deep link, so navigate and select
// once its list has rendered (bounded wait — gives up silently after 4s).
function _mntOpenWorkshop(wsId) {
  _mntCloseDrawer();
  navigate('workshops');
  let tries = 0;
  const t = setInterval(() => {
    tries++;
    const ready = document.getElementById('workshops_table') && typeof selectEntity === 'function'
      && typeof _entityState !== 'undefined' && _entityState.workshops?.records?.length;
    if (ready) { clearInterval(t); selectEntity('workshops', wsId); }
    else if (tries > 20) clearInterval(t);
  }, 200);
}

// ── Form (w2-maint-service-form 165:679) ─────────────────────────
function _svcOpenForm(editId, opts) {
  const rec = editId ? MAINT.history.find(r => r.id === editId) : null;
  const f = rec ? rec.fields : {};

  const allVehicles = [
    ...MAINT.trucks.map(t => ({ plate: t.fields['License Plate']||'', type: 'Truck' })),
    ...MAINT.trailers.map(t => ({ plate: t.fields['License Plate']||'', type: 'Trailer' })),
  ].filter(v => v.plate).sort((a,b) => (a.type === b.type ? 0 : a.type === 'Truck' ? -1 : 1) || a.plate.localeCompare(b.plate));

  const wsOpts = MAINT.workshops
    .filter(w => w.fields['Active'])
    .map(w => `<option value="${w.id}"${(f['Workshop']||[])[0]===w.id?' selected':''}>${escapeHtml(w.fields['Name']||'?')}</option>`)
    .join('');

  const vPlate = f['Vehicle Plate'] || '';
  const field = (label, inner, extra) => `<div class="form-field"><label class="form-label">${label}</label>${inner}${extra || ''}</div>`;

  _mntHost('mnt-modal-host').innerHTML = `
    <div class="mf-overlay" onclick="if(event.target===this)_mntCloseModal()">
      <div class="mf-modal" role="dialog" aria-modal="true">
        <div class="mf-head"><span>${editId ? 'Επεξεργασία Service' : 'Νέο Service'}</span>
          <button type="button" class="mnt-drawer-x" onclick="_mntCloseModal()" aria-label="Κλείσιμο">✕</button></div>
        <div class="mf-body">
          <div class="mf-scan">
            <input type="file" id="mf-scanfile" accept="image/*,application/pdf" style="display:none" onchange="_svcScanInvoice(this)">
            <button type="button" class="btn btn-ghost btn-sm" onclick="document.getElementById('mf-scanfile').click()">Σάρωση τιμολογίου (AI)</button>
            <span id="mf-scanstatus" class="mnt-dim">συμπληρώνει μόνο τα κενά πεδία — ο χρήστης ελέγχει πριν την αποθήκευση</span>
          </div>
          <div class="mf-row">
            ${field('Όχημα *', `<select class="form-select" id="mf-vehicle" data-fh-search>
                <option value="">Επιλογή οχήματος…</option>
                ${allVehicles.map(v => `<option value="${escapeHtml(v.plate)}|${v.type}"${vPlate===v.plate?' selected':''}>${escapeHtml(v.plate)} (${_mntTypeGr(v.type)})</option>`).join('')}
              </select>`, '<div class="ef-err" id="mf-err-vehicle"></div>')}
            ${field('Ημερομηνία', `<input class="form-input" type="date" id="mf-date" value="${f['Date']?toLocalDate(f['Date']):localToday()}">`)}
          </div>
          <div class="mf-row">
            ${field('Τύπος', `<select class="form-select" id="mf-type">${MAINT_TYPES.map(([v,l]) => `<option value="${v}"${f['Type']===v?' selected':''}>${l}</option>`).join('')}</select>`)}
            ${field('Συνεργείο', `<select class="form-select" id="mf-workshop"><option value="">—</option>${wsOpts}</select>`)}
          </div>
          ${field('Περιγραφή', `<textarea class="form-textarea" id="mf-desc" rows="2">${escapeHtml(f['Description']||'')}</textarea>`)}
          <div class="mf-row">
            ${field('Κόστος €', `<input class="form-input" type="number" id="mf-cost" step="0.01" value="${f['Cost'] ?? ''}">`, '<div class="ef-err" id="mf-err-cost"></div>')}
            ${field('Χιλιόμετρα (οδόμετρο)', `<input class="form-input" type="number" id="mf-odo" value="${f['Odometer km'] ?? ''}">`, '<div class="ef-err" id="mf-err-odo"></div>')}
            ${field('Αρ. Τιμολογίου', `<input class="form-input" type="text" id="mf-inv" value="${escapeHtml(f['Invoice Number']||'')}">`)}
          </div>
          ${field('Ανταλλακτικά', `<textarea class="form-textarea" id="mf-parts" rows="2">${escapeHtml(f['Parts']||'')}</textarea>`)}
          <div class="mf-row">
            ${field('Επόμενο Service (ημ/νία)', `<input class="form-input" type="date" id="mf-nextdate" value="${f['Next Service Date']?toLocalDate(f['Next Service Date']):''}">`)}
            ${field('Επόμενο Service (km)', `<input class="form-input" type="number" id="mf-nextkm" value="${f['Next Service km'] ?? ''}">`)}
            ${field('Κατάσταση', `<select class="form-select" id="mf-status">
                ${[['Completed','Ολοκληρώθηκε'],['Scheduled','Προγραμματισμένο'],['In Progress','Σε εξέλιξη']].map(([v,l]) => `<option value="${v}"${(f['Status']||'Completed')===v?' selected':''}>${l}</option>`).join('')}
              </select>`)}
          </div>
          ${field('Σημειώσεις', `<textarea class="form-textarea" id="mf-notes" rows="2">${escapeHtml(f['Notes']||'')}</textarea>`)}
        </div>
        <div class="mf-foot">
          ${editId ? `<button type="button" class="btn btn-ghost btn-sm" style="margin-right:auto;color:var(--danger)" onclick="_svcDelete('${editId}')">Διαγραφή</button>` : ''}
          <button type="button" class="btn btn-ghost btn-sm" onclick="_mntCloseModal()">Άκυρο</button>
          <button type="button" class="btn btn-primary btn-sm" onclick="_svcSave('${editId||''}')">Αποθήκευση</button>
        </div>
      </div>
    </div>`;
  // T33 (owner 13/10): type to find the plate; the select stays what _svcSave reads.
  fhSelectSearch(document.getElementById('mf-vehicle'));
  if (opts && opts.scan) document.getElementById('mf-scanfile')?.click();
}

/* ── AI invoice scan → prefill form (verify-before-commit: user reviews, then saves) ── */
async function _svcScanInvoice(input) {
  const file = input.files && input.files[0];
  input.value = '';
  if (!file) return;
  const st = document.getElementById('mf-scanstatus');
  st.textContent = '⏳ Ανάγνωση τιμολογίου…';
  try {
    const pre = await scanPreprocessFile(file);
    const src = { type: 'base64', media_type: pre.mediaType, data: pre.base64 };
    const block = pre.mediaType === 'application/pdf'
      ? { type: 'document', source: src }
      : { type: 'image', source: src };
    const data = await scanCallAnthropic({
      model: SCAN_MODEL_SONNET,
      max_tokens: 1000,
      system: 'You extract data from vehicle service/workshop invoices (Greek or English). Return ONLY JSON: {"date":"YYYY-MM-DD"|null,"cost":number|null,"invoice_number":string|null,"plate":string|null,"odometer_km":number|null,"description":string|null,"parts":string|null,"workshop_name":string|null}. cost = total invoice amount including VAT. plate = vehicle license plate if printed on the invoice. Greek dates DD/MM/YYYY convert to YYYY-MM-DD. description = short summary of the work performed. Unknown fields = null.',
      messages: [{ role: 'user', content: [block, { type: 'text', text: 'Extract the service invoice data as JSON.' }] }],
    });
    const raw = data.content.find(c => c.type === 'text')?.text || '{}';
    const j = (typeof scanExtractJSON === 'function')
      ? scanExtractJSON(raw)
      : JSON.parse(raw.replace(/```json|```/g, '').trim());

    // Fill only fields the user hasn't typed yet
    const setIfEmpty = (id, val) => {
      const el = document.getElementById(id);
      if (el && val != null && val !== '' && !el.value) el.value = val;
    };
    setIfEmpty('mf-date', j.date);
    setIfEmpty('mf-cost', j.cost);
    setIfEmpty('mf-inv', j.invoice_number);
    setIfEmpty('mf-odo', j.odometer_km);
    setIfEmpty('mf-desc', j.description);
    setIfEmpty('mf-parts', j.parts);
    if (j.plate) {
      const norm = s => String(s).replace(/[\s\-]/g, '').toUpperCase();
      const sel = document.getElementById('mf-vehicle');
      if (sel && !sel.value) {
        const hit = [...sel.options].find(o => o.value && norm(o.value.split('|')[0]) === norm(j.plate));
        if (hit) sel.value = hit.value;
      }
    }
    if (j.workshop_name) {
      const ws = document.getElementById('mf-workshop');
      if (ws && !ws.value) {
        const q = String(j.workshop_name).toLowerCase().trim();
        const hit = [...ws.options].find(o => o.value &&
          (o.text.toLowerCase().includes(q) || q.includes(o.text.toLowerCase())));
        if (hit) ws.value = hit.value;
      }
    }
    st.textContent = '✓ Συμπληρώθηκε — ελέγξτε τα πεδία πριν την αποθήκευση';
  } catch (e) {
    st.textContent = '❌ Αποτυχία ανάγνωσης — συμπληρώστε χειροκίνητα';
    if (typeof logError === 'function') logError(e, 'maint_invoice_scan');
  }
}

async function _svcSave(editId) {
  const setErr = (id, msg) => { const el = document.getElementById(id); if (el) el.textContent = msg || ''; };
  setErr('mf-err-vehicle'); setErr('mf-err-cost'); setErr('mf-err-odo');
  const vSel = document.getElementById('mf-vehicle').value;
  const [plate, vType] = vSel ? vSel.split('|') : ['',''];
  if (!plate) { setErr('mf-err-vehicle', 'Επιλέξτε όχημα'); return; }

  // Completed records must carry Cost + Odometer km — they feed the per-km
  // wear-rate calibration (TRIP_COSTS_SPEC §10.2 item 10)
  const stVal   = document.getElementById('mf-status').value;
  const costRaw = document.getElementById('mf-cost').value.trim();
  const odoRaw  = document.getElementById('mf-odo').value.trim();
  if (stVal === 'Completed' && (costRaw === '' || odoRaw === '')) {
    if (costRaw === '') setErr('mf-err-cost', 'Απαιτείται για ολοκληρωμένο service');
    if (odoRaw === '')  setErr('mf-err-odo', 'Απαιτείται για ολοκληρωμένο service');
    return;
  }

  const fields = {
    'Vehicle Plate': plate,
    'Vehicle Type': vType,
    'Date': document.getElementById('mf-date').value || null,
    'Type': document.getElementById('mf-type').value,
    'Description': document.getElementById('mf-desc').value || null,
    'Cost': parseFloat(document.getElementById('mf-cost').value) || null,
    'Odometer km': parseInt(document.getElementById('mf-odo').value) || null,
    'Invoice Number': document.getElementById('mf-inv').value || null,
    'Parts': document.getElementById('mf-parts').value || null,
    'Next Service Date': document.getElementById('mf-nextdate').value || null,
    'Next Service km': parseInt(document.getElementById('mf-nextkm').value) || null,
    'Status': document.getElementById('mf-status').value,
    'Notes': document.getElementById('mf-notes').value || null,
  };
  const wsVal = document.getElementById('mf-workshop').value;
  if (wsVal) fields['Workshop'] = [wsVal];

  // Link to the vehicle record itself. Vehicle Plate above is kept for display and
  // search, but it is no longer what ties the record to a truck or trailer.
  const vList = (vType === 'Truck' ? MAINT.trucks : MAINT.trailers) || [];
  const vRec  = vList.find(v => v.fields['License Plate'] === plate);
  if (!vRec) {
    setErr('mf-err-vehicle', `Το όχημα ${plate} δεν βρέθηκε στον στόλο`);
    return;
  }
  fields[vType === 'Truck' ? 'Truck' : 'Trailer'] = [vRec.id];

  try {
    if (editId) {
      await atSafePatch(TABLES.MAINT_HISTORY, editId, fields);
      toast('Η εγγραφή ενημερώθηκε ✓');
    } else {
      await atCreate(TABLES.MAINT_HISTORY, fields);
      toast('Η εγγραφή δημιουργήθηκε ✓');
    }
    _mntCloseModal();
    MAINT.history = [];
    _mntRepaintCurrent();
  } catch(e) {
    reportError('Η αποθήκευση απέτυχε', e);
  }
}

async function _svcDelete(id) {
  if (!(await confirmAction('Διαγραφή αυτής της εγγραφής service;', { danger: true, confirmLabel: 'Διαγραφή' }))) return;
  try {
    await atSoftDelete(TABLES.MAINT_HISTORY, id);
    toast('Η εγγραφή διαγράφηκε');
    _mntCloseModal(); _mntCloseDrawer();
    MAINT.history = [];
    _mntRepaintCurrent();
  } catch(e) { reportError('Η διαγραφή απέτυχε', e); }
}

// After a write, redraw whichever maintenance screen is open (the form can be
// opened from four of them).
function _mntRepaintCurrent() {
  const p = (typeof currentPage !== 'undefined') ? currentPage : 'maint_svc';
  if (p === 'maint_trucks') return _renderHistory('trucks');
  if (p === 'maint_trailers') return _renderHistory('trailers');
  if (p === 'maint_dash') return renderMaintDash();
  return renderServiceRecords();
}

// ═════════════════════════════════════════════════════════════════
// PAGES: ΙΣΤΟΡΙΚΟ ΦΟΡΤΗΓΩΝ / ΡΥΜΟΥΛΚΩΝ (173:824 / 173:1492)
// ═════════════════════════════════════════════════════════════════
let _historyVehicle = { trucks: '', trailers: '' };

// MT-2/ML-4: είσοδος από το detail του οχήματος (Trucks/Trailers) στο
// ιστορικό ΤΟΥ, προεπιλεγμένο — η σελίδα ιστορικού παύει να είναι
// «σελίδα-για-ένα-dropdown»: φτάνεις με το όχημα ήδη διαλεγμένο.
function _openVehicleHistory(entityKey, plate) {
  const vType = entityKey === 'trucks' ? 'trucks' : 'trailers';
  if (plate) _historyVehicle[vType] = plate;
  navigate(vType === 'trucks' ? 'maint_trucks' : 'maint_trailers');
}
window._openVehicleHistory = _openVehicleHistory;

async function renderTrucksHistory()   { await _renderHistory('trucks'); }
async function renderTrailersHistory() { await _renderHistory('trailers'); }

async function _renderHistory(vType) {
  document.getElementById('content').innerHTML = showLoading('Φόρτωση ιστορικού…');
  try {
    await _maintLoad(true);
    _historyPaint(vType);
  } catch(e) {
    document.getElementById('content').innerHTML = _mntErrorHtml('το ιστορικό συντήρησης', 'δεν υπάρχουν εργασίες', `_renderHistory('${vType}')`);
    console.error(e);
  }
}

// History UI state per vType
const _historyFilter = { trucks: {}, trailers: {} };

function _historySetFilter(vType, k, v) {
  _historyFilter[vType][k] = v;
  _historyPaint(vType);
  if (k === 'q') { const el = document.getElementById('hist-q'); if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } }
}

function _historyPaint(vType) {
  const page = vType === 'trucks' ? 'maint_trucks' : 'maint_trailers';
  // SH-2/MA-3 guard: η σελίδα ιστορικού γράφει μετά από αργό fetch.
  if (typeof currentPage !== 'undefined' && currentPage !== page) return;
  _mntCloseDrawer();
  const vehicles = vType === 'trucks' ? MAINT.trucks : MAINT.trailers;
  const vTypeLabel = vType === 'trucks' ? 'Truck' : 'Trailer';   // DB value in 'Vehicle Type'
  const vTypeGr    = vType === 'trucks' ? 'φορτηγό' : 'ρυμούλκα'; // display only
  // No auto-selection. The first active plate used to be selected silently, so
  // the page opened on CB0138HO with a full title and an empty history — and
  // an empty history for the wrong vehicle reads exactly like an empty history
  // for the right one. Nothing is selected until someone selects it.
  // See docs/design/DEEP_AUDIT_2026-08-04/maint_trucks.md MT-4 / Π3 and Figma 173:1492.
  const selected = _historyVehicle[vType];
  const state = _historyFilter[vType];

  const vehicleOpts = vehicles
    .filter(v => v.fields['Active'])
    .sort((a,b) => (a.fields['License Plate']||'').localeCompare(b.fields['License Plate']||''))
    .map(v => {
      const p = v.fields['License Plate']||'?';
      return `<option value="${escapeHtml(p)}"${selected===p?' selected':''}>${escapeHtml(p)} — ${escapeHtml([v.fields['Brand'], v.fields['Model']].filter(Boolean).join(' '))}</option>`;
    }).join('');

  // All records for selected vehicle (for stats)
  const allRecs = selected
    ? MAINT.history
        .filter(r => r.fields['Vehicle Plate'] === selected && r.fields['Vehicle Type'] === vTypeLabel)
        .sort((a, b) => (b.fields['Date']||'').localeCompare(a.fields['Date']||''))
    : [];

  const years = [...new Set(allRecs.map(r => (r.fields['Date']||'').slice(0, 4)).filter(Boolean))].sort().reverse();
  const types = [...new Set(allRecs.map(r => r.fields['Type']).filter(Boolean))].sort();

  let records = allRecs;
  if (state.year)  records = records.filter(r => (r.fields['Date']||'').startsWith(state.year));
  if (state.type)  records = records.filter(r => r.fields['Type'] === state.type);
  if (state.q) {
    const q = state.q.toLowerCase();
    records = records.filter(r => {
      const f = r.fields;
      return [f['Description'], f['Type'], MAINT_TYPE_LABEL[f['Type']], f['Parts'], f['Invoice Number'], f['Notes'], _wsName(f['Workshop'])]
        .some(v => String(v || '').toLowerCase().includes(q));
    });
  }

  const year = new Date().getFullYear();
  const ytd = allRecs.filter(r => (r.fields['Date']||'').startsWith(String(year)));
  const prev = allRecs.filter(r => (r.fields['Date']||'').startsWith(String(year - 1)));
  const ytdCost = _sumCost(ytd), prevCost = _sumCost(prev);
  const delta = (prevCost.sum > 0 && ytdCost.n) ? Math.round((ytdCost.sum - prevCost.sum) / prevCost.sum * 100) : null;
  const avg = ytdCost.n ? ytdCost.sum / ytdCost.n : null;
  const last = allRecs[0] || null;
  const firstYear = allRecs.length ? (allRecs[allRecs.length - 1].fields['Date'] || '').slice(0, 4) : '';
  const nextSvc = last ? (last.fields['Next Service km'] ? `επόμενο στα ${Number(last.fields['Next Service km']).toLocaleString('el-GR')} χλμ`
                        : last.fields['Next Service Date'] ? `επόμενο ${_fmtDMY(last.fields['Next Service Date'])}` : 'επόμενο σέρβις — δεν έχει καταχωρηθεί') : '';

  // Category breakdown (current year) and top workshops (all years)
  const byType = {};
  ytd.forEach(r => { const t = r.fields['Type'] || 'Other'; byType[t] = byType[t] || { count: 0, cost: 0 }; byType[t].count++; byType[t].cost += Number(r.fields['Cost']) || 0; });
  const typeEntries = Object.entries(byType).sort((a, b) => b[1].cost - a[1].cost).slice(0, 5);
  const maxTypeCost = typeEntries.length ? typeEntries[0][1].cost : 0;
  const byWs = {};
  allRecs.forEach(r => { const n = _wsName(r.fields['Workshop']); if (!n || n === '—') return; byWs[n] = (byWs[n] || 0) + (Number(r.fields['Cost']) || 0); });
  const topWs = Object.entries(byWs).sort((a, b) => b[1] - a[1]).slice(0, 5);

  const vRec = selected ? vehicles.find(v => v.fields['License Plate'] === selected) : null;
  const canNew = !!selected;

  document.getElementById('content').innerHTML = `
    <div class="mnt-head">
      <span class="mnt-title">${vType === 'trucks' ? 'Ιστορικό Φορτηγών' : 'Ιστορικό Ρυμουλκών'}</span>
      <select class="mnt-select wide" id="hist-vehicle-${vType}" data-fh-search title="Όχημα" onchange="_historyVehicle['${vType}']=this.value;_historyFilter['${vType}']={};_historyPaint('${vType}')">
        <option value="">Επίλεξε ${vTypeGr}…</option>
        ${vehicleOpts}
      </select>
      ${selected ? `
        <select class="mnt-select" title="Έτος" onchange="_historySetFilter('${vType}','year',this.value)">
          <option value="">Έτος: Όλα</option>
          ${years.map(y => `<option value="${y}"${state.year===y?' selected':''}>${y}</option>`).join('')}
        </select>
        <select class="mnt-select" title="Κατηγορία" onchange="_historySetFilter('${vType}','type',this.value)">
          <option value="">Κατηγορία: Όλες</option>
          ${types.map(t => `<option value="${escapeHtml(t)}"${state.type===t?' selected':''}>${escapeHtml(MAINT_TYPE_LABEL[t] || t)}</option>`).join('')}
        </select>
        <span class="mnt-pill static"><b>${records.length}</b> ${records.length === 1 ? 'εργασία' : 'εργασίες'}${records.length !== allRecs.length ? ` από ${allRecs.length}` : ''}</span>
      ` : ''}
      <span class="mnt-spacer"></span>
      ${selected ? `<input id="hist-q" class="mnt-search" style="width:180px" placeholder="Αναζήτηση εργασίας…" value="${escapeHtml(state.q || '')}" oninput="_historySetFilter('${vType}','q',this.value)">` : ''}
      <button type="button" class="btn btn-ghost btn-sm" onclick="_historyExport('${vType}')" ${canNew ? '' : 'disabled title="Επίλεξε πρώτα όχημα"'}>Εξαγωγή CSV</button>
      <button type="button" class="btn btn-primary btn-sm" onclick="_svcOpenFormForVehicle('${vType}')" ${canNew ? '' : 'disabled title="Επίλεξε πρώτα όχημα"'}>Νέα εγγραφή</button>
      ${_mntRefreshBtn(`MAINT.history=[];_renderHistory('${vType}')`)}
    </div>

    ${!selected ? `
      <div style="max-width:420px;margin:var(--space-8) auto 0">${showEmpty({
        illustration: 'truck',
        title: vType === 'trucks' ? 'Κανένα φορτηγό επιλεγμένο' : 'Καμία ρυμούλκα επιλεγμένη',
        description: `Επίλεξε ${vTypeGr} από τη λίστα πάνω για να δεις το ιστορικό ${vType === 'trucks' ? 'του' : 'της'}.`,
      })}</div>
      <p class="mnt-note" style="text-align:center;max-width:560px;margin:var(--space-3) auto 0">Τίποτα δεν προεπιλέγεται — κενό ιστορικό λάθος οχήματος μοιάζει με κενό ιστορικό του σωστού. Από την καρτέλα οχήματος φτάνεις εδώ με το όχημα ήδη διαλεγμένο.</p>
    ` : `
      <div class="mnt-kpis">
        <div class="mnt-kpi">
          <span class="mnt-kpi-l">Δαπάνη ${year}</span>
          <span class="mnt-kpi-v" style="font-size:var(--text-xl)">${ytdCost.n ? _fmtCost(ytdCost.sum) : '—'}${delta !== null ? `<small class="${delta > 0 ? 'mnt-warn' : 'mnt-ok'}">${delta > 0 ? '+' : ''}${delta}% vs ${year - 1}</small>` : ''}</span>
          <span class="mnt-kpi-s">${prevCost.n ? `${year - 1}: ${_fmtCost(prevCost.sum)}` : `${year - 1}: καμία εργασία`}${ytdCost.missing ? ` · ${ytdCost.missing} χωρίς κόστος` : ''}</span>
        </div>
        <div class="mnt-kpi">
          <span class="mnt-kpi-l">Εργασίες ${year}</span>
          <span class="mnt-kpi-v" style="font-size:var(--text-xl)">${ytd.length}</span>
          <span class="mnt-kpi-s">${allRecs.length} συνολικά${firstYear ? ` από το ${firstYear}` : ''}</span>
        </div>
        <div class="mnt-kpi">
          <span class="mnt-kpi-l">Μ.Ο. ανά εργασία</span>
          <span class="mnt-kpi-v" style="font-size:var(--text-xl)">${avg === null ? '—' : _fmtCost(avg)}</span>
          <span class="mnt-kpi-s">${avg === null ? `καμία εργασία με κόστος το ${year}` : `μέσος όρος ${year} (${ytdCost.n} με κόστος)`}</span>
        </div>
        <div class="mnt-kpi">
          <span class="mnt-kpi-l">Τελευταίο σέρβις</span>
          <span class="mnt-kpi-v" style="font-size:var(--text-xl)">${last ? _fmtDMY(last.fields['Date']) : '—'}</span>
          <span class="mnt-kpi-s">${last ? `${_relDays(last.fields['Date'])} · ${nextSvc}` : 'καμία εργασία καταχωρημένη'}</span>
        </div>
      </div>

      <div class="mnt-grid2">
        <div class="mnt-card">
          <span class="mnt-card-t">Ανάλυση ανά κατηγορία — ${year}</span>
          ${typeEntries.length ? typeEntries.map(([t, s]) => `
            <div class="mnt-row" style="min-height:22px;font-size:var(--text-xs)">
              <span style="width:180px;flex-shrink:0">${escapeHtml(MAINT_TYPE_LABEL[t] || t)}</span>
              <span class="mnt-bar thick grow"><i style="width:${maxTypeCost ? Math.round(s.cost / maxTypeCost * 100) : 0}%"></i></span>
              <span class="mnt-dim mnt-num" style="width:32px;text-align:right">${s.count}×</span>
              <span class="mnt-num" style="width:70px;text-align:right;font-weight:700">${_fmtCost(s.cost)}</span>
            </div>`).join('') : `<span class="mnt-dim">Καμία εργασία το ${year}</span>`}
        </div>
        <div class="mnt-card">
          <span class="mnt-card-t">Κορυφαία συνεργεία — όλα τα έτη</span>
          ${topWs.length ? topWs.map(([n, c], i) => `
            <div class="mnt-row" style="min-height:22px;font-size:var(--text-xs)">
              <span class="mnt-dim" style="width:24px;font-weight:700">#${i + 1}</span>
              <span class="grow">${escapeHtml(n)}</span>
              <span class="mnt-num" style="font-weight:700">${_fmtCost(c)}</span>
            </div>`).join('') : `<span class="mnt-dim">Κανένα συνεργείο καταχωρημένο</span>`}
        </div>
      </div>

      <table class="mnt-table mnt-fixed" id="hist-tbl">
        <thead><tr>
          <th style="width:110px">ΗΜ/ΝΙΑ</th><th style="width:200px">ΚΑΤΗΓΟΡΙΑ</th><th>ΕΡΓΑΣΙΑ</th><th style="width:220px">ΣΥΝΕΡΓΕΙΟ</th>
          <th style="width:130px">ΑΡ. ΑΝΤ/ΚΟΥ</th><th class="r" style="width:120px">ΚΟΣΤΟΣ</th><th class="r" style="width:130px">ΟΔΟΜΕΤΡΟ</th><th style="width:140px">ΚΑΤΑΣΤΑΣΗ</th>
        </tr></thead>
        <tbody>${records.length ? records.map(r => _svcRowHtml(r, false)).join('') : `<tr><td colspan="8" style="height:auto;padding:0">${showEmpty({
          illustration: 'order',
          title: allRecs.length ? 'Καμία εργασία με αυτά τα φίλτρα' : `Καμία εργασία για ${escapeHtml(selected)}`,
          description: allRecs.length ? 'Άλλαξε έτος, κατηγορία ή αναζήτηση.' : `Δεν έχει καταχωρηθεί ιστορικό για αυτ${vType === 'trucks' ? 'ό το φορτηγό' : 'ή τη ρυμούλκα'}${vRec ? '' : ' (δεν βρέθηκε στον ενεργό στόλο)'}.`,
          action: allRecs.length ? null : { label: 'Νέα εγγραφή', onClick: `_svcOpenFormForVehicle('${vType}')` },
        })}</td></tr>`}</tbody>
      </table>
    `}`;
  fhSelectSearch(document.getElementById('hist-vehicle-' + vType)); // T33: type to find the plate

  // Ένα όχημα τη φορά: εδώ οι στήλες αδειάζουν πολύ πιο εύκολα από ό,τι στο
  // συνολικό Ιστορικό — γι' αυτό ο κανόνας κρίνει τις ΟΡΑΤΕΣ γραμμές και όχι
  // τον πίνακα ολόκληρο. Χωριστό κλειδί ανά τύπο οχήματος.
  collapseEmptyColumns('hist-tbl', 'maint:hist:' + vType);
}

// Export history to CSV
function _historyExport(vType) {
  const selected = _historyVehicle[vType];
  if (!selected) { if (typeof toast === 'function') toast('Επίλεξε πρώτα όχημα', 'error'); return; }
  const vTypeLabel = vType === 'trucks' ? 'Truck' : 'Trailer';
  const recs = MAINT.history
    .filter(r => r.fields['Vehicle Plate'] === selected && r.fields['Vehicle Type'] === vTypeLabel)
    .sort((a, b) => (b.fields['Date']||'').localeCompare(a.fields['Date']||''));
  if (!recs.length) { if (typeof toast === 'function') toast('Δεν υπάρχουν εγγραφές για εξαγωγή'); return; }
  const rows = [['Ημερομηνία','Κατηγορία','Συνεργείο','Εργασία','Ανταλλακτικά','Κόστος','Οδόμετρο km','Κατάσταση']];
  recs.forEach(r => {
    const f = r.fields;
    rows.push([
      f['Date']||'', MAINT_TYPE_LABEL[f['Type']] || f['Type'] || '', _wsName(f['Workshop']),
      f['Description']||'', f['Parts']||'', f['Cost'] ?? '', f['Odometer km'] ?? '', MAINT_STATUS_LABEL[f['Status']] || f['Status'] || ''
    ]);
  });
  const csv = rows.map(r => r.map(c => `"${String(csvSafeCell(c)).replace(/"/g,'""')}"`).join(',')).join('\n');
  const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${vType}-history-${selected.replace(/\s+/g,'_')}-${localToday()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  if (typeof toast === 'function') toast('Το CSV εξήχθη');
}

// Expose globally
window._expiryGoto = _expiryGoto;   // used by the Maintenance Dashboard KPI buttons
window._historyExport = _historyExport;
window._historyFilter = _historyFilter;

function _svcOpenFormForVehicle(vType) {
  const selected = _historyVehicle[vType];
  _svcOpenForm();
  if (selected) {
    const vTypeLabel = vType === 'trucks' ? 'Truck' : 'Trailer';
    const sel = document.getElementById('mf-vehicle');
    if (sel) sel.value = `${selected}|${vTypeLabel}`;
  }
}

// ═════════════════════════════════════════════════════════════════
// PAGE: ΚΕΝΤΡΟ ΣΥΝΤΗΡΗΣΗΣ (w2-maint-dashboard 193:823)
// ═════════════════════════════════════════════════════════════════
let _maintDashRefreshTimer = null;
const _MONTHS_GR = ['Ιαν','Φεβ','Μαρ','Απρ','Μαϊ','Ιουν','Ιουλ','Αυγ','Σεπ','Οκτ','Νοε','Δεκ'];

async function renderMaintDash() {
  const c = document.getElementById('content');
  c.innerHTML = showLoading('Φόρτωση κέντρου συντήρησης…');
  try {
    await _maintLoad(true);
    _maintDashPaint();
    // Auto-refresh every 5 minutes while the page stays open
    if (_maintDashRefreshTimer) clearInterval(_maintDashRefreshTimer);
    _maintDashRefreshTimer = setInterval(() => {
      if (typeof currentPage !== 'undefined' && currentPage === 'maint_dash') {
        MAINT._loaded = false;
        MAINT.history = [];
        renderMaintDash();
      } else {
        clearInterval(_maintDashRefreshTimer);
        _maintDashRefreshTimer = null;
      }
    }, 5 * 60 * 1000);
  } catch(e) {
    console.error('Maintenance Dashboard error:', e);
    c.innerHTML = _mntErrorHtml('τα δεδομένα συντήρησης', 'ο στόλος είναι εντάξει', 'renderMaintDash()');
  }
}

function _maintDashPaint() {
  const c = document.getElementById('content');
  const now = new Date();
  const year = now.getFullYear();

  const activeTrucks = MAINT.trucks.filter(t => t.fields['Active']);
  const activeTrailers = MAINT.trailers.filter(t => t.fields['Active']);
  const totalFleet = activeTrucks.length + activeTrailers.length;

  const allExpRows = _expiryBuildRows();
  const expiredRows = allExpRows.filter(r => r.days !== null && r.days < 0);
  const expiring30Rows = allExpRows.filter(r => r.days !== null && r.days >= 0 && r.days <= _expiryWarnDays(r.country, r.docType));
  const kteoExpired = expiredRows.filter(r => r.docType === 'KTEO').length;
  const kekExpired = expiredRows.filter(r => r.docType === 'KEK').length;
  const insExpired = expiredRows.filter(r => r.docType === 'Insurance').length;
  const frcExpired = expiredRows.filter(r => r.docType === 'FRC').length;

  // Per-vehicle rows (worst document first) — the same table maint_expiry shows.
  const vehicleRows = [..._expiryVehicleRows(MAINT.trucks, TRUCK_EXPIRY_FIELDS, 'Truck'), ..._expiryVehicleRows(MAINT.trailers, TRAILER_EXPIRY_FIELDS, 'Trailer')]
    .sort((a, b) => (a.worst === null ? 1 : b.worst === null ? -1 : a.worst - b.worst));
  const expiredVehicles = vehicleRows.filter(r => r.worst !== null && r.worst < 0).length;
  const compliancePct = _pctOf(totalFleet - expiredVehicles, totalFleet);
  const compCls = compliancePct === null ? '' : compliancePct >= 90 ? 'ok' : compliancePct >= 70 ? 'warn' : 'bad';
  const worst6 = vehicleRows.filter(r => r.worst !== null).slice(0, 6);

  // Year spend / damages
  const yearRecs = MAINT.history.filter(r => (r.fields['Date'] || '').startsWith(String(year)));
  const yearCost = _sumCost(yearRecs);
  const monthsElapsed = now.getMonth() + 1;
  const accidents = yearRecs.filter(r => r.fields['Type'] === 'Accident');
  const accCost = _sumCost(accidents);

  // Last 6 months
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(year, now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    months.push({ key, label: _MONTHS_GR[d.getMonth()], recs: [] });
  }
  for (const r of MAINT.history) {
    const m = months.find(x => (r.fields['Date'] || '').startsWith(x.key));
    if (m) m.recs.push(r);
  }
  months.forEach(m => { m.cost = _sumCost(m.recs); });
  const sixSum = months.reduce((s, m) => s + m.cost.sum, 0);
  const sixN = months.reduce((s, m) => s + m.cost.n, 0);
  const sixMissing = months.reduce((s, m) => s + m.cost.missing, 0);
  const maxMonth = Math.max(...months.map(m => m.cost.sum), 0);
  const peak = maxMonth > 0 ? months.find(m => m.cost.sum === maxMonth) : null;
  let peakNote = '';
  if (peak) {
    const top = [...peak.recs].filter(r => Number.isFinite(Number(r.fields['Cost']))).sort((a, b) => Number(b.fields['Cost']) - Number(a.fields['Cost']))[0];
    if (top) {
      const share = _pctOf(Number(top.fields['Cost']), peak.cost.sum);
      peakNote = `${peak.label}: ${escapeHtml(top.fields['Description'] || MAINT_TYPE_LABEL[top.fields['Type']] || 'εργασία')} ${escapeHtml(top.fields['Vehicle Plate'] || '')} (${_fmtCost(top.fields['Cost'])}) — το ${share}% του μήνα (${_fmtCost(peak.cost.sum)})`;
    }
  }

  // Recent 5 and category top 5
  const recent = _svcSortedHistory().slice(0, 5);
  const byType = {};
  yearRecs.forEach(r => { const t = r.fields['Type'] || 'Other'; byType[t] = (byType[t] || 0) + (Number(r.fields['Cost']) || 0); });
  const cats = Object.entries(byType).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const maxCat = cats.length ? cats[0][1] : 0;

  // Report the figures this page shows. expiredDocRows is the DOCUMENT count
  // (one row per expired certificate) — deliberately a different key from
  // maint_expiry's expiredVehicles, so the audit compares like with like and
  // can state why the two legitimately differ.
  if (typeof reportPageMetrics === 'function') reportPageMetrics('maint_dash', {
    expiredDocRows: expiredRows.length,
    kteoExpired, kekExpired, frcExpired, insExpired,
    expiredVehicles,
    totalFleet,
    activeTrucks: activeTrucks.length,
    activeTrailers: activeTrailers.length,
    compliantVehicles: totalFleet - expiredVehicles,
    compliancePct,
  });

  // SH-2/MA-3: the fetches above take seconds. If the user has navigated
  // away meanwhile, writing here would paint THIS page under ANOTHER page's
  // title — reproduced live 8/8 (topbar «Drivers», content «Επισκόπηση
  // Στόλου»). currentPage is the router's source of truth.
  if (typeof currentPage !== 'undefined' && currentPage !== 'maint_dash') return;
  _mntCloseDrawer();

  const hhmm = now.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit' });

  c.innerHTML = `
    <div class="mnt-head">
      <span class="mnt-title">Κέντρο Συντήρησης</span>
      <span class="mnt-sub">στόλος &amp; έγγραφα σε μία ματιά</span>
      <span class="mnt-spacer"></span>
      <span class="mnt-sub" style="font-size:var(--text-xs)">Ενημερώθηκε ${hhmm} · ανανέωση κάθε 5'</span>
      ${_mntRefreshBtn("MAINT._loaded=false;MAINT.history=[];renderMaintDash()")}
    </div>

    <div class="mnt-kpis">
      <button type="button" class="mnt-kpi" onclick="_expiryGoto('all')">
        <span class="mnt-kpi-l">Σύνολο στόλου</span>
        <span class="mnt-kpi-v">${totalFleet}</span>
        <span class="mnt-kpi-s">ενεργά · ${activeTrucks.length} φορτηγά, ${activeTrailers.length} ρυμ. · ${MAINT.trucks.length + MAINT.trailers.length} σύνολο</span>
      </button>
      <button type="button" class="mnt-kpi" onclick="_expiryGoto('all')">
        <span class="mnt-kpi-l">Συμμόρφωση</span>
        <span class="mnt-kpi-v ${compCls}">${compliancePct === null ? '—' : compliancePct + '%'}</span>
        <span class="mnt-kpi-s">${totalFleet - expiredVehicles}/${totalFleet} χωρίς ληγμένο έγγραφο</span>
      </button>
      <button type="button" class="mnt-kpi" onclick="_expiryGoto('expired')">
        <span class="mnt-kpi-l">Ληγμένα έγγραφα</span>
        <span class="mnt-kpi-v ${expiredRows.length ? 'bad' : 'ok'}">${expiredRows.length}</span>
        <span class="mnt-kpi-s">${expiredRows.length ? `σε ${expiredVehicles} ${expiredVehicles === 1 ? 'όχημα' : 'οχήματα'} — άνοιγμα στις Λήξεις` : 'κανένα ληγμένο έγγραφο'}</span>
      </button>
      <button type="button" class="mnt-kpi" onclick="_expiryGoto('expiring30')">
        <span class="mnt-kpi-l" title="30 ημέρες· 60 για το ΚΤΕΟ βουλγαρικών οχημάτων">Λήγουν σύντομα</span>
        <span class="mnt-kpi-v ${expiring30Rows.length ? 'warn' : 'ok'}">${expiring30Rows.length}</span>
        <span class="mnt-kpi-s">${expiring30Rows.length ? 'έγγραφα — προγραμματισμός' : 'τίποτα δεν λήγει σύντομα'}</span>
      </button>
      <div class="mnt-kpi">
        <span class="mnt-kpi-l">Ζημιές ${year}</span>
        <span class="mnt-kpi-v">${accidents.length}</span>
        <span class="mnt-kpi-s">${accidents.length
          ? `${accCost.n ? _fmtCost(accCost.sum) : '—'}${yearCost.sum > 0 && accCost.n ? ` = ${_pctOf(accCost.sum, yearCost.sum)}% της δαπάνης έτους (${_fmtCost(yearCost.sum)})` : ''}${accCost.missing ? ` · ${accCost.missing} χωρίς κόστος` : ''}`
          : 'καμία καταχωρημένη ζημιά / ατύχημα'}</span>
      </div>
      <div class="mnt-kpi">
        <span class="mnt-kpi-l">Δαπάνη ${year}</span>
        <span class="mnt-kpi-v">${yearCost.n ? _fmtCost(yearCost.sum) : '—'}</span>
        <span class="mnt-kpi-s">${yearCost.n ? `μ.ό. ${_fmtCost(yearCost.sum / monthsElapsed)} / μήνα (${monthsElapsed} μήνες)` : `καμία εργασία με κόστος το ${year}`}${yearCost.missing ? ` · ${yearCost.missing} χωρίς κόστος` : ''}</span>
      </div>
    </div>

    <div class="mnt-grid2">
      <div class="mnt-card">
        <span class="mnt-card-t">Μηνιαία δαπάνη συντήρησης — 6 μήνες</span>
        <span class="mnt-card-lead">${sixN ? `${_fmtCost(sixSum)} σύνολο · μ.ό. ${_fmtCost(sixSum / 6)}/μήνα` : 'καμία εργασία με κόστος τους τελευταίους 6 μήνες'}${sixMissing ? ` <span class="mnt-dim">· ${sixMissing} χωρίς κόστος</span>` : ''}</span>
        <div class="mnt-bars">
          ${months.map(m => `<div class="mnt-bar-col">
            <span class="v">${m.cost.n ? _fmtK(m.cost.sum) : '—'}</span>
            <i class="${peak && m.key === peak.key ? 'peak' : ''}" style="height:${maxMonth ? Math.max(2, Math.round(m.cost.sum / maxMonth * 135)) : 2}px"></i>
            <span>${m.label}${peak && m.key === peak.key ? ' · κορύφωση' : ''}</span>
          </div>`).join('')}
        </div>
        ${peakNote ? `<span class="mnt-note">${peakNote}</span>` : ''}
      </div>

      <div class="mnt-card">
        <span class="mnt-card-t">Λήξεις ανά όχημα — τα ${worst6.length} χειρότερα</span>
        ${worst6.length ? worst6.map(r => {
          const d = r.docs.filter(x => x.days !== null).sort((a, b) => a.days - b.days)[0];
          const due = _dueText(d.days, _expiryWarnDays(r.country, d.label));
          return `<div class="mnt-row click" style="height:32px" onclick="_expiryGoto(${d.days < 0 ? "'expired'" : "'all'"}, '', '${escapeHtml(r.plate)}')">
            <span class="w110">${escapeHtml(r.plate)}</span>
            <span class="w80">${EXPIRY_DOC_GR[d.label] || d.label}</span>
            <span class="${due.band || due.cls}" style="font-weight:700">${due.text}</span>
            <span class="grow"></span>
            <span class="mnt-link">άνοιγμα →</span>
          </div>`;
        }).join('') : `<span class="mnt-dim">Κανένα έγγραφο με ημερομηνία λήξης καταχωρημένη</span>`}
      </div>

      <div class="mnt-card">
        <span class="mnt-card-t">Πρόσφατα service</span>
        ${recent.length ? recent.map(r => { const f = r.fields; return `<div class="mnt-row click" onclick="_svcOpenCard('${r.id}')">
            <span class="w50 mnt-num">${_fmtDM(f['Date'])}</span>
            <span class="w100">${escapeHtml(f['Vehicle Plate'] || '—')}</span>
            <span class="grow">${escapeHtml(f['Description'] || MAINT_TYPE_LABEL[f['Type']] || '—')}</span>
            <span class="amt mnt-num">${_fmtCost(f['Cost'])}</span>
          </div>`; }).join('') : `<span class="mnt-dim">Καμία καταγραφή συντήρησης ακόμη</span>`}
        <button type="button" class="mnt-link" style="align-self:flex-start" onclick="navigate('maint_svc')">όλο το ιστορικό →</button>
      </div>

      <div class="mnt-card">
        <span class="mnt-card-t">Δαπάνη έτους ανά κατηγορία — οι ${cats.length || 5} μεγαλύτερες</span>
        ${cats.length ? cats.map(([t, cost]) => `<div style="display:flex;flex-direction:column;gap:var(--space-1);min-height:32px;justify-content:center">
            <div class="mnt-row" style="min-height:0"><span class="grow">${escapeHtml(MAINT_TYPE_LABEL[t] || t)}</span><span class="amt mnt-num">${_fmtCost(cost)}</span></div>
            <span class="mnt-bar"><i style="width:${maxCat ? Math.round(cost / maxCat * 100) : 0}%"></i></span>
          </div>`).join('') : `<span class="mnt-dim">Καμία εργασία το ${year}</span>`}
      </div>
    </div>`;
}

// ═════════════════════════════════════════════════════════════════
// PAGE: ΕΝΤΟΛΕΣ ΕΡΓΑΣΙΑΣ (w2-maint-requests-overview 158:585)
// ═════════════════════════════════════════════════════════════════
const MREQ = { data: [], _loaded: false, _expiryLoadFailed: false };
let _mreqTab = 'active';   // 'active' | 'sos' | 'urgent' | 'done' | 'all'
let _mreqSearch = '';

const MREQ_FIELDS = ['Vehicle Plate','Vehicle Type','Description','Priority','Status','Date Reported','Workshop','Notes','Estimated Cost'];
const MREQ_PRIORITIES = ['SOS','Άμεσα','Κανονικό'];
const MREQ_STATUSES = ['Pending','In Progress','Done'];

async function _mreqLoad(force) {
  if (!MREQ._loaded || force) {
    MREQ.data = await atGetAll(TABLES.MAINT_REQ, { fields: MREQ_FIELDS }, false);
    MREQ._loaded = true;
  }
}

// Who entered each work order (walkthrough item 5, T37, option 3): read from
// the audit log, which holds the creator of every live work order since 13/9
// (19 of 19 on 15/10). No column, no Worker change; GET /audit answers only
// owner and management (AUDIT_READERS), so the other roles never call it and
// see the list as before. A failed read shows no stamp and is logged, never a
// wrong name. Map: record id → {actor, at}.
const MREQ_CREATORS = { by: null, loading: false };
async function _mreqLoadCreators() {
  if (typeof ROLE === 'undefined' || !['owner', 'management'].includes(ROLE)) return;
  if (MREQ_CREATORS.loading) return;
  const token = localStorage.getItem('tms_jwt');
  if (!token || typeof PROXY_URL === 'undefined') return;
  MREQ_CREATORS.loading = true;
  try {
    const by = new Map();
    // The route pages at 200; read until a short page (5 pages = 1,000 orders).
    for (let off = 0, page = 0; page < 5; page++, off += 200) {
      const res = await fetch(`${PROXY_URL}/audit?table=maint_req&action=create&limit=200&offset=${off}`, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error('audit read ' + res.status);
      const rows = ((await res.json()) || {}).entries || [];
      // Newest first: the oldest create of a record wins (a re-created id keeps its first author).
      for (const e of rows) if (e && e.record_id) by.set(String(e.record_id), { actor: e.actor || '', at: e.created_at || '' });
      if (rows.length < 200) break;
    }
    MREQ_CREATORS.by = by;
    if (typeof currentPage === 'undefined' || currentPage === 'maint_req') _mreqPaint();
  } catch (e) {
    if (typeof logError === 'function') logError(e, 'maint_req: creators from audit');
  } finally {
    MREQ_CREATORS.loading = false;
  }
}
// «από Thodoris · 10:48» in Athens time, or '' when unknown. The day is added
// («· 12/10 10:48») only when it differs from «Αναφέρθηκε» right above it: the
// 150px column cut the repeated day's time.
function _mreqCreatorLine(recId, reported) {
  const c = MREQ_CREATORS.by && MREQ_CREATORS.by.get(String(recId));
  if (!c || !c.actor) return '';
  const name = typeof userDisplayName === 'function' ? userDisplayName(c.actor) : c.actor;
  let when = '';
  const d = c.at ? new Date(c.at) : null;
  if (d && !isNaN(d)) {
    const tz = { timeZone: 'Europe/Athens' };
    const hm = d.toLocaleTimeString('el-GR', Object.assign({ hour: '2-digit', minute: '2-digit', hour12: false }, tz));
    const sameDay = String(reported || '').slice(0, 10) === d.toLocaleDateString('en-CA', tz);
    when = ' · ' + (sameDay ? '' : d.toLocaleDateString('el-GR', Object.assign({ day: '2-digit', month: '2-digit' }, tz)) + ' ') + hm;
  }
  return 'από ' + name + when;
}

async function renderMaintRequests() {
  document.getElementById('content').innerHTML = showLoading('Φόρτωση εντολών εργασίας…');
  try {
    await _mreqLoad();
    if (!MAINT._loaded) await _maintLoad();
    _mreqPaint();
    _mreqLoadCreators();
  } catch(e) {
    document.getElementById('content').innerHTML = _mntErrorHtml('οι εντολές εργασίας', 'δεν υπάρχουν εντολές', 'renderMaintRequests()');
    if (typeof logError === 'function') logError(e, 'maintenance requests load');
  }
}

// H8 fix: normalize Greek priority strings (NFC) to handle Unicode variants
const _normP = s => (s||'').normalize('NFC').trim();
function _mreqPrioHtml(p) {
  const n = _normP(p);
  if (n === 'SOS') return '<span class="mnt-bad" style="font-size:var(--text-sm);font-weight:700">SOS</span>';
  if (n === 'Άμεσα') return '<span class="mnt-warn" style="font-size:var(--text-sm);font-weight:700">ΆΜΕΣΑ</span>';
  return '<span class="mnt-mid" style="font-size:var(--text-sm);font-weight:700">ΚΑΝΟΝΙΚΟ</span>';
}

// Build auto-generated expiry work orders (≤14 days)
function _mreqExpiryAlerts() {
  const alerts = [];
  const check = (vehicles, fields, vType) => {
    for (const v of vehicles) {
      const f = v.fields;
      if (!f['Active']) continue;
      const plate = f['License Plate'] || '';
      for (const ef of _expiryFieldsFor(f, fields)) {
        const d = f[ef.field];
        if (!d) continue;
        const days = _daysUntil(d);
        if (days !== null && days <= 14) {
          // Skip if a manual work order already exists for same plate + same doc type keyword
          const hasManual = MREQ.data.some(r =>
            (r.fields['Vehicle Plate']||'').toUpperCase() === plate.toUpperCase() &&
            r.fields['Status'] !== 'Done' &&
            (r.fields['Description']||'').toUpperCase().includes(ef.label.toUpperCase())
          );
          if (hasManual) continue;
          alerts.push({
            plate, vType, doc: ef.label, days, date: toLocalDate(d),
            desc: `${ef.label} ${days < 0 ? 'ληγμένο' : 'λήγει'} — ${Math.abs(days)} ημ. ${days < 0 ? 'πριν' : 'ακόμη'}`,
          });
        }
      }
    }
  };
  check(MAINT.trucks, TRUCK_EXPIRY_FIELDS, 'Truck');
  check(MAINT.trailers, TRAILER_EXPIRY_FIELDS, 'Trailer');
  alerts.sort((a,b) => a.days - b.days);
  return alerts;
}

function _mreqSetSearch(v) {
  _mreqSearch = v.toLowerCase().trim();
  _mreqPaint();
  const el = document.getElementById('mreq-q');
  if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
}

function _mreqPaint() {
  // SH-2/MA-3 guard: μην ζωγραφίσεις αν ο χρήστης έχει ήδη φύγει.
  if (typeof currentPage !== 'undefined' && currentPage !== 'maint_req') return;
  _mntCloseDrawer();
  // H7 note: missing priority defaults to 'Κανονικό' (2) which is correct for sort
  const po = { 'SOS': 0, 'Άμεσα': 1, 'Κανονικό': 2 };
  const all = [...MREQ.data].sort((a,b) => {
    const pa = po[_normP(a.fields['Priority'])] ?? 2;
    const pb = po[_normP(b.fields['Priority'])] ?? 2;
    if (pa !== pb) return pa - pb;
    return (b.fields['Date Reported']||'').localeCompare(a.fields['Date Reported']||'');
  });

  const active = all.filter(r => r.fields['Status'] !== 'Done');
  const done = all.filter(r => r.fields['Status'] === 'Done');
  const sosList = active.filter(r => _normP(r.fields['Priority']) === 'SOS');
  const urgentList = active.filter(r => _normP(r.fields['Priority']) === 'Άμεσα');
  let filtered = _mreqTab === 'active' ? active : _mreqTab === 'done' ? done : _mreqTab === 'sos' ? sosList : _mreqTab === 'urgent' ? urgentList : all;
  if (_mreqSearch) {
    const q = _mreqSearch;
    filtered = filtered.filter(r => [r.fields['Vehicle Plate'], r.fields['Description'], r.fields['Notes'], r.fields['Workshop']]
      .some(v => String(v || '').toLowerCase().includes(q)));
  }
  const expiryAlerts = _mreqTab !== 'done' ? _mreqExpiryAlerts() : [];

  // Δ2: zero → disabled (the active one stays clickable so the reader can see it is empty).
  const pill = (id, label, count, sev) =>
    `<button type="button" class="mnt-pill ${sev || ''} ${_mreqTab === id ? 'active' : ''}" ${count || _mreqTab === id ? '' : 'disabled'} onclick="_mreqTab='${id}';_mreqPaint()"><b>${count}</b> ${label}</button>`;

  const rows = filtered.map(r => {
    const f = r.fields;
    const vt = _mntVehicleType(f['Vehicle Plate'], f['Vehicle Type']);
    const isSos = _normP(f['Priority']) === 'SOS' && f['Status'] !== 'Done';
    const status = MREQ_STATUS_LABEL[f['Status']] || f['Status'] || '—';
    const desc = escapeHtml(f['Description'] || ''), notes = escapeHtml(f['Notes'] || ''), wsn = escapeHtml(f['Workshop'] || '');
    const who = escapeHtml(_mreqCreatorLine(r.id, f['Date Reported']));
    return `<tr class="click ${isSos ? 'sos' : ''}" onclick="_mreqOpenForm('${r.id}')">
      <td data-sort-value="${po[_normP(f['Priority'])] ?? 2}">${_mreqPrioHtml(f['Priority'])}</td>
      <td><div class="mnt-cell2"><span class="mnt-main">${escapeHtml(f['Vehicle Plate'] || '—')}</span><span class="mnt-dim">${_mntTypeGr(vt) || 'εκτός ενεργού στόλου'}</span></div></td>
      <td><div class="mnt-cell2"><span class="mnt-clip" title="${desc}">${desc || '—'}</span>${notes ? `<span class="mnt-dim mnt-clip" title="${notes}">${notes}</span>` : ''}</div></td>
      <td class="mnt-mid">${wsn ? `<span class="mnt-clip" title="${wsn}">${wsn}</span>` : '<span class="mnt-dim" style="font-size:var(--text-sm)">δεν έχει οριστεί</span>'}</td>
      <td class="mnt-mid mnt-num" data-sort-value="${escapeHtml(String(f['Date Reported'] || '').slice(0, 10))}">${who ? `<div class="mnt-cell2"><span>${_fmtDMY(f['Date Reported'])}</span><span class="mnt-dim mnt-clip" title="${who}">${who}</span></div>` : _fmtDMY(f['Date Reported'])}</td>
      <td onclick="event.stopPropagation()" data-sort-value="${escapeHtml(status)}">
        <div style="display:flex;align-items:center;gap:var(--space-2)">
          <span style="font-weight:${f['Status'] === 'In Progress' ? 500 : 400}">${escapeHtml(status)}</span>
          ${_mreqPrintBtn(r.id)}
          ${f['Status'] !== 'Done' ? `<button type="button" class="btn btn-ghost btn-sm" title="Σήμανση ως ολοκληρωμένη" onclick="_mreqQuickStatus('${r.id}','Done')">✓ Ολοκληρώθηκε</button>` : ''}
        </div>
      </td>
    </tr>`;
  }).join('');

  document.getElementById('content').innerHTML = `
    <div class="mnt-head">
      <span class="mnt-title">Εντολές Εργασίας</span>
      ${pill('active', 'ενεργές', active.length)}
      ${pill('sos', 'SOS', sosList.length, 'is-danger')}
      ${pill('urgent', 'άμεσα', urgentList.length, 'is-warning')}
      ${pill('done', 'ολοκληρωμένες', done.length, 'is-dim')}
      ${pill('all', 'όλες', all.length, 'is-dim')}
      <span class="mnt-spacer"></span>
      <input id="mreq-q" class="mnt-search" style="width:200px" placeholder="Αναζήτηση πινακίδας…" value="${escapeHtml(_mreqSearch)}" oninput="_mreqSetSearch(this.value)">
      <button type="button" id="mreq-list-prt-wo" class="btn btn-ghost btn-sm" title="Όλες οι ανοιχτές εντολές εργασίας, με το δρομολόγιο κάθε οχήματος (δεξί κλικ: κοινή χρήση)" onclick="_mreqPrintList(this,'wo')">${icon('printer', 14)} <span class="mreq-list-lbl">Εκτύπωση εντολών</span></button>
      <button type="button" id="mreq-list-prt-docs" class="btn btn-ghost btn-sm" title="Όλα τα έγγραφα που έληξαν ή λήγουν σε 14 ημέρες, με το δρομολόγιο κάθε οχήματος (δεξί κλικ: κοινή χρήση)" onclick="_mreqPrintList(this,'docs')">${icon('printer', 14)} <span class="mreq-list-lbl">Εκτύπωση λήξεων</span></button>
      <button type="button" class="btn btn-ghost btn-sm" onclick="navigate('maint_svc')" title="MS-2">Ιστορικό Service</button>
      <button type="button" class="btn btn-primary btn-sm" onclick="_mreqOpenForm()">Νέα εντολή</button>
      ${_mntRefreshBtn("MREQ._loaded=false;renderMaintRequests()")}
    </div>

    <table class="mnt-table mnt-fixed" data-sort-id="maint_req">
      <thead><tr>
        <th style="width:150px" data-sort="num">ΠΡΟΤΕΡΑΙΟΤΗΤΑ</th><th style="width:170px" data-sort="text">ΟΧΗΜΑ</th><th data-sort="text">ΠΕΡΙΓΡΑΦΗ</th><th style="width:200px" data-sort="text">ΣΥΝΕΡΓΕΙΟ</th><th style="width:150px" data-sort="date">ΑΝΑΦΕΡΘΗΚΕ</th><th style="width:250px">ΚΑΤΑΣΤΑΣΗ</th>
      </tr></thead>
      <tbody>${filtered.length ? rows : `<tr><td colspan="6" style="height:auto;padding:0">${showEmpty({
            illustration: 'truck',
            title: _mreqSearch ? 'Καμία εντολή για αυτή την αναζήτηση' : _mreqTab === 'done' ? 'Καμία ολοκληρωμένη εντολή ακόμη' : 'Καμία ενεργή εντολή εργασίας',
            description: _mreqSearch ? 'Δοκίμασε άλλη πινακίδα ή λέξη.' : _mreqTab === 'done' ? 'Οι ολοκληρωμένες συντηρήσεις θα εμφανίζονται εδώ.' : 'Δημιούργησε εντολή, ή δες τις λήξεις εγγράφων παρακάτω.',
            action: (_mreqTab !== 'done' && !_mreqSearch) ? { label: 'Νέα εντολή', onClick: '_mreqOpenForm()' } : null
          })}</td></tr>`}</tbody>
    </table>

    <!-- Αυτόματα από λήξεις. Συμπτυγμένα, όριο 10. Δεν είναι εντολές εργασίας —
         είναι η ίδια πληροφορία με τις Λήξεις Εγγράφων. Έδιναν 3.913px ύψος
         για 1 πραγματική εντολή, και 64 κουμπιά «Done» που έκλειναν κάτι που
         δεν άνοιξε ποτέ κανείς. maint_req.md MR-1/MR-3/MR-4/MR-6. -->
    ${expiryAlerts.length ? `<details>
      <summary class="mnt-band">
        <span>▸</span>
        <b>ΑΠΟ ΛΗΞΕΙΣ ΕΓΓΡΑΦΩΝ (${expiryAlerts.length})</b>
        <span>Δεν είναι εντολές εργασίας — προέρχονται από τα έγγραφα του στόλου</span>
        <span class="mnt-spacer"></span>
        <button type="button" class="mnt-link" style="font-size:var(--text-sm);font-weight:500" onclick="event.preventDefault();event.stopPropagation();_expiryGoto('expired')">Άνοιγμα στις Λήξεις Εγγράφων →</button>
      </summary>
      <table class="mnt-table">
        <thead><tr>
          <th style="width:170px">ΟΧΗΜΑ</th><th>ΕΓΓΡΑΦΟ</th><th style="width:140px">ΚΑΤΑΣΤΑΣΗ</th><th style="width:130px">ΗΜ. ΛΗΞΗΣ</th><th style="width:250px">ΕΝΕΡΓΕΙΕΣ</th>
        </tr></thead>
        <tbody>${expiryAlerts.slice(0, 10).map(ea => `<tr>
          <td><div class="mnt-cell2"><span class="mnt-main">${escapeHtml(ea.plate)}</span><span class="mnt-dim">${_mntTypeGr(ea.vType)}</span></div></td>
          <td>${EXPIRY_DOC_GR[ea.doc] || ea.doc} — <span class="${ea.days < 0 ? 'mnt-bad' : 'mnt-warn'}">${ea.days < 0 ? `ληγμένο ${Math.abs(ea.days)} ημ.` : `λήγει σε ${ea.days} ημ.`}</span></td>
          <td class="${ea.days < 0 ? 'mnt-bad' : 'mnt-warn'}" style="font-size:var(--text-sm)">${ea.days < 0 ? 'ΛΗΓΜΕΝΟ' : 'ΛΗΓΕΙ'}</td>
          <td class="mnt-num mnt-mid">${_fmtDMY(ea.date)}</td>
          <td><button type="button" class="btn btn-ghost btn-sm" title="Καταγράφει ολοκληρωμένη εντολή ανανέωσης" onclick="_mreqDismissExpiry('${ea.plate.replace(/'/g,"\\'")}','${ea.doc}','${ea.desc.replace(/'/g,"\\'")}')">✓ Ανανεώθηκε</button></td>
        </tr>`).join('')}</tbody>
      </table>
      ${expiryAlerts.length > 10 ? `<button type="button" class="mnt-link" style="display:block;width:100%;text-align:center;padding:var(--space-2) 0" onclick="_expiryGoto('expired')">Δες και τα άλλα ${expiryAlerts.length - 10} στις Λήξεις Εγγράφων →</button>` : ''}
    </details>` : ''}`;
  // Right-click / long-press on a row's printer: the share menu (print rule).
  // One listener on the table, which is redrawn on every paint.
  const tbl = document.querySelector('#content .mnt-table');
  if (tbl && typeof shareMenuDelegate === 'function') shareMenuDelegate(tbl, '.mreq-prt', el => _mreqShareOpts(el.dataset.rec));
  for (const mode of ['wo', 'docs']) {
    const listBtn = document.getElementById('mreq-list-prt-' + mode);
    if (listBtn && typeof attachShareMenu === 'function') attachShareMenu(listBtn, { title: _MREQ_LIST_TITLE[mode], getText: () => _mreqListText(mode), onPrint: () => _mreqPrintList(listBtn, mode) });
  }
  // Click a header to sort (T73); the drawn order (priority, then newest) is the third click.
  if (typeof TableSort !== 'undefined') TableSort.apply(document.getElementById('content'));
}

async function _mreqDismissExpiry(plate, docType, desc) {
  try {
    const fields = {
      'Vehicle Plate': plate,
      'Vehicle Type': _mntVehicleType(plate) || null,
      // Stable marker, read back by _expiryRenewals() («ΑΝΑΝΕΩΘΗΚΕ» column).
      'Description': docType + ' — Renewal',
      'Priority': 'SOS',
      'Status': 'Done',
      'Date Reported': localToday(),
      'Notes': desc,
    };
    const created = await atCreate(TABLES.MAINT_REQ, fields);
    MREQ.data.push(created);
    toast('Καταγράφηκε η ανανέωση ✓');
    _mreqPaint();
  } catch(e) { reportError('Σφάλμα δημιουργίας αιτήματος συντήρησης', e); }
}

async function _mreqQuickStatus(recId, newStatus) {
  try {
    await atSafePatch(TABLES.MAINT_REQ, recId, { Status: newStatus });
    const rec = MREQ.data.find(r => r.id === recId);
    if (rec) rec.fields['Status'] = newStatus;
    _mreqPaint();
  } catch(e) { reportError('Η αλλαγή κατάστασης απέτυχε', e); }
}

// ── Print: one A4 sheet per work order, for the workshop (T34) ───────
// Walkthrough 13/10 item 2: «εδώ πέρα δεν υπάρχει κουμπί για εκτύπωση… να τη
// δώσει σε κάποιον και να την αναθέσει». A document print, so it follows the
// print rule (Nick 15/10): a printer icon beside the work order; click prints,
// right-click / long-press is the share menu with the same order as text, for
// WhatsApp to the workshop (no PDF: the Worker's /print/pdf knows only orders).
// It prints the SAVED record: open edits print after «Αποθήκευση».
function _mreqRec(recId) { return MREQ.data.find(r => r.id === recId) || null; }
function _mreqSheetFields(f) {
  const vt = _mntTypeGr(_mntVehicleType(f['Vehicle Plate'], f['Vehicle Type']));
  return [
    ['Όχημα', [f['Vehicle Plate'] || '—', vt].filter(Boolean).join(' · ')],
    ['Προτεραιότητα', _normP(f['Priority']) || 'Κανονικό'],
    ['Κατάσταση', MREQ_STATUS_LABEL[f['Status']] || f['Status'] || '—'],
    ['Ημ. αναφοράς', _fmtDMY(f['Date Reported'], true)],
    ['Συνεργείο', f['Workshop'] || '—'],
    // No estimated cost on the sheet or the WhatsApp text (owner, call 16/10/2026: «δεν υπάρχει λόγος να το
    // κρατήσουμε»). The form field stays until he says it goes too.
  ];
}
function _mreqText(recId) {
  const r = _mreqRec(recId); if (!r) return '';
  const f = r.fields;
  return ['ΕΝΤΟΛΗ ΕΡΓΑΣΙΑΣ · PETRAS GROUP',
    ..._mreqSheetFields(f).map(([k, v]) => `${k}: ${v}`),
    `Περιγραφή: ${f['Description'] || '—'}`,
    ...(f['Notes'] ? [`Σημειώσεις: ${f['Notes']}`] : [])].join('\n');
}
function _mreqPrint(recId) {
  const r = _mreqRec(recId);
  if (!r) { toast('Η εντολή δεν βρέθηκε: ανανέωσε τη σελίδα', 'warn'); return; }
  const f = r.fields;
  const sos = _normP(f['Priority']) === 'SOS';
  const rows = _mreqSheetFields(f).map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(String(v))}</td></tr>`).join('');
  // Printed from a hidden frame, not a new tab (Nick 15/10: a bare HTML tab
  // looked strange): the click opens the browser's print dialog straight over
  // the page, where «Save as PDF» gives the PDF. One frame, reused.
  let fr = document.getElementById('mreqPrintFrame');
  if (fr) fr.remove();
  fr = document.createElement('iframe');
  fr.id = 'mreqPrintFrame';
  fr.setAttribute('aria-hidden', 'true');
  fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(fr);
  const win = fr.contentWindow;
  win.document.open();
  win.document.write(`<!DOCTYPE html><html lang="el"><head><meta charset="utf-8"><title>Εντολή εργασίας ${escapeHtml(f['Vehicle Plate'] || '')}</title>
    <style>
      @page { size: A4; margin: 16mm; }
      * { -webkit-print-color-adjust: exact; print-color-adjust: exact; box-sizing: border-box; }
      body { font: 13px/1.45 'DM Sans', Arial, sans-serif; color: #0B1929; margin: 0; }
      .hd { display: flex; justify-content: space-between; align-items: baseline; border-bottom: 2px solid #0B1929; padding-bottom: 8px; margin-bottom: 14px; }
      .hd h1 { font-size: 20px; margin: 0; letter-spacing: .5px; }
      .hd .co { font-weight: 700; } .hd .pr { color: #475569; font-size: 11px; }
      .sos { display: inline-block; background: #DC2626; color: #fff; font-weight: 700; padding: 2px 10px; border-radius: 4px; margin-left: 8px; font-size: 13px; }
      table { border-collapse: collapse; width: 100%; margin-bottom: 14px; }
      th, td { text-align: left; border: 1px solid #CBD5E1; padding: 7px 10px; vertical-align: top; }
      th { width: 32%; background: #F1F5F9; font-weight: 600; }
      h2 { font-size: 13px; text-transform: uppercase; letter-spacing: .4px; margin: 14px 0 6px; }
      .txt { border: 1px solid #CBD5E1; padding: 8px 10px; min-height: 56px; white-space: pre-wrap; }
      .lines div { border-bottom: 1px solid #94A3B8; height: 28px; }
      .sign { display: flex; gap: 24px; margin-top: 28px; }
      .sign div { flex: 1; border-top: 1px solid #0B1929; padding-top: 4px; font-size: 11px; color: #475569; }
    </style></head><body>
    <div class="hd"><div><h1>ΕΝΤΟΛΗ ΕΡΓΑΣΙΑΣ${sos ? '<span class="sos">SOS</span>' : ''}</h1><span class="co">PETRAS GROUP</span></div>
      <div class="pr">Εκτύπωση ${escapeHtml(_fmtDMY(localToday(), true))}</div></div>
    <table>${rows}</table>
    <h2>Περιγραφή</h2><div class="txt">${escapeHtml(f['Description'] || '—')}</div>
    ${f['Notes'] ? `<h2>Σημειώσεις</h2><div class="txt">${escapeHtml(f['Notes'])}</div>` : ''}
    <h2>Παρατηρήσεις συνεργείου</h2><div class="lines"><div></div><div></div><div></div><div></div><div></div></div>
    <div class="sign"><div>Υπογραφή συνεργείου</div><div>Ημερομηνία παράδοσης</div><div>Παρέλαβε (Petras Group)</div></div>
    </body></html>`);
  win.document.close();
  setTimeout(() => { win.focus(); win.print(); }, 250);
}
// The share menu's options for one work order (text only, see above).
function _mreqShareOpts(recId) {
  const r = _mreqRec(recId); if (!r) return null;
  return { title: 'Εντολή εργασίας ' + (r.fields['Vehicle Plate'] || ''), getText: async () => _mreqText(recId), onPrint: () => _mreqPrint(recId) };
}
function _mreqPrintBtn(recId, withLabel) {
  return `<button type="button" class="btn btn-ghost btn-sm mreq-prt" data-rec="${escapeHtml(recId)}" title="Εκτύπωση εντολής (δεξί κλικ: κοινή χρήση)" aria-label="Εκτύπωση εντολής" onclick="event.stopPropagation();_mreqPrint('${recId}')">${icon('printer', 14)}${withLabel ? ' Εκτύπωση' : ''}</button>`;
}

// ── Print the whole list, for the dispatchers' plan (owner 24/10/2026) ──
// Figma «Εντολές Εργασίας · Εκτύπωση λίστας (24-10)», approved 24/10. One
// sheet answering «which vehicle can I not send, what is wrong with it, where
// is it»: every open work order + every document expired or due within 14 days
// (the SAME rule as the assign-picker warnings, vehicleWarnings in utils.js),
// one row per vehicle, with its trip of the next 7 days. It ignores the tab and
// the search on purpose: a planning list that silently drops vehicles is worse
// than none. No prices anywhere.
// Thodoris 27/10 (via owner): two sheets, not one. mode 'wo' prints only the
// open work orders, 'docs' only the documents; the rules below are unchanged.
const _MREQ_LEGAL_DOCS = ['KTEO', 'Insurance', 'ΤΑΧΟΓΡΑΦΟΣ'];   // expired = the vehicle may not leave
const _MREQ_LIST_TITLE = { wo: 'Εντολές εργασίας', docs: 'Λήξεις εγγράφων' };
const _mreqFold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
const _mreqDM = s => { const p = toLocalDate(s).split('-'); return p.length === 3 ? p[2] + '/' + p[1] : '—'; };
function _mreqShift(ymd, days) { const d = new Date(ymd + 'T00:00:00'); d.setDate(d.getDate() + days); return toLocalDate(d); }

// Trips: orders + national loads + groupage around today (window below). Any failed read REJECTS: the sheet then prints «?» and says so in the
// title — a blank trip cell would read as «free».
async function _mreqTripsLoad() {
  const t0 = localToday();
  // Loaded in the last 30 days, OR still delivering from 9 days back: a long
  // trip loaded earlier must not read as «no trip».
  const rng = `AND(IS_BEFORE({Loading DateTime},'${_mreqShift(t0, 8)}'),OR(IS_AFTER({Loading DateTime},'${_mreqShift(t0, -30)}'),IS_AFTER({Delivery DateTime},'${_mreqShift(t0, -9)}')))`;
  const base = ['Truck', 'Trailer', 'Driver', 'Loading DateTime', 'Delivery DateTime', 'Status'];
  const [ord, nl, cl] = await Promise.all([
    atGetAll(TABLES.ORDERS, { filterByFormula: rng, fields: [...base, 'Loading Location 1', 'Unloading Location 1'] }, false),
    atGetAll(TABLES.NAT_LOADS, { filterByFormula: rng, fields: [...base, 'Pickup Location 1', 'Delivery Location 1'] }, false),
    atGetAll(TABLES.CONS_LOADS, { filterByFormula: rng, fields: [...base, 'Loading Location 1', 'Delivery Location 1'] }, false),
  ]);
  const one = (f, k) => (f[k] || [])[0] || '';
  const map = (recs, from, to) => (recs || []).filter(r => (r.fields['Status'] || '') !== 'Cancelled').map(r => {
    const f = r.fields;
    return { truck: one(f, 'Truck'), trailer: one(f, 'Trailer'), driver: one(f, 'Driver'),
      ld: toLocalDate(f['Loading DateTime']), dd: toLocalDate(f['Delivery DateTime']), from: one(f, from), to: one(f, to) };
  }).filter(t => t.ld);
  return [...map(ord, 'Loading Location 1', 'Unloading Location 1'), ...map(nl, 'Pickup Location 1', 'Delivery Location 1'), ...map(cl, 'Loading Location 1', 'Delivery Location 1')];
}

// The model the sheet and the shared text are built from. trips === null means
// the trip read failed («?» everywhere, no «Στον δρόμο» section).
function _mreqListModel(trips, mode) {
  const t0 = localToday(), yday = _mreqShift(t0, -1), wkBack = _mreqShift(t0, -8), wkFwd = _mreqShift(t0, 8);
  const locName = id => { const l = getRefLocations().find(x => x.id === id); return l ? (l.fields['City'] || l.fields['Name'] || '') : ''; };
  const drvName = id => { const d = getRefDrivers().find(x => x.id === id); return d ? (d.fields['Full Name'] || '') : ''; };
  const veh = new Map();   // plate key → vehicle
  const vOf = (plate, kind, id) => {
    const k = _vwPlate(plate); if (!k) return null;
    if (!veh.has(k)) veh.set(k, { plate: String(plate).trim(), kind, id: id || null, items: [] });
    const v = veh.get(k); if (id && !v.id) { v.id = id; v.kind = kind; } return v;
  };
  // 1. Documents (active vehicles only, same window as the bell and the pickers).
  if (mode === 'docs') [[MAINT.trucks, TRUCK_EXPIRY_FIELDS, 'truck'], [MAINT.trailers, TRAILER_EXPIRY_FIELDS, 'trailer']].forEach(([list, fields, kind]) => {
    for (const r of list || []) {
      const f = r.fields || {}; if (!f['Active'] || !f['License Plate']) continue;
      for (const ef of _expiryFieldsFor(f, fields)) {
        const days = f[ef.field] ? _daysUntil(f[ef.field]) : null;
        if (days === null || days > 14) continue;
        vOf(f['License Plate'], kind, r.id).items.push({ t: days < 0 ? (_MREQ_LEGAL_DOCS.includes(ef.label) ? 1 : 3) : 5, doc: _VW_DOC_GR[ef.label] || ef.label, days, date: toLocalDate(f[ef.field]) });
      }
    }
  });
  // 2. Open work orders. The two kinds never share a sheet any more, so a
  // work order that names a document no longer absorbs that document's line.
  const known = new Map();
  (MAINT.trucks || []).forEach(r => known.set(_vwPlate(r.fields['License Plate']), ['truck', r.id]));
  (MAINT.trailers || []).forEach(r => known.set(_vwPlate(r.fields['License Plate']), ['trailer', r.id]));
  for (const r of mode === 'wo' ? MREQ.data : []) {
    const f = r.fields || {}; if ((f['Status'] || '') === 'Done' || !f['Vehicle Plate']) continue;
    const kn = known.get(_vwPlate(f['Vehicle Plate']));
    const v = vOf(f['Vehicle Plate'], kn ? kn[0] : (f['Vehicle Type'] === 'Trailer' ? 'trailer' : 'truck'), kn ? kn[1] : null);
    const p = _normP(f['Priority']);
    const it = { t: p === 'SOS' ? 2 : p === 'Άμεσα' ? 4 : 6, prio: p || 'Κανονικό', text: f['Description'] || '—', shop: f['Workshop'] || '', date: toLocalDate(f['Date Reported']) };
    v.items.push(it);
  }
  const vs = [...veh.values()].filter(v => v.items.length);
  // 3. Rank = the worst item: expired KTEO/insurance/tacho 1 · SOS 2 · other
  // expired document 3 · Άμεσα 4 · due 5 · normal 6.
  for (const v of vs) {
    // Work orders: SOS, then Άμεσα. Documents: ONE line per vehicle, the ones
    // that stop it first (ΚΤΕΟ / insurance / tacho), then the most overdue —
    // as approved in Figma. A sheet holds one kind only (mode).
    const docs = v.items.filter(it => it.doc).sort((a, b) => a.t - b.t || a.days - b.days);
    const wos = v.items.filter(it => !it.doc).sort((a, b) => a.t - b.t || a.date.localeCompare(b.date));
    v.docs = docs;
    v.items = docs.length ? wos.concat([{ doc: true, list: docs, t: Math.min(...docs.map(d => d.t)), days: docs[0].days, date: docs[0].date }]) : wos;
    v.rank = Math.min(...v.items.map(it => it.t));
    v.oldest = v.docs.map(d => d.date).concat(wos.map(w => w.date)).filter(Boolean).sort()[0] || '';
    if (trips === null) { v.trip = null; continue; }
    // A plate typed on a work order that is not in the fleet cannot be matched
    // to trips: say so, never «—» (which reads as «no trip»).
    if (!v.id) { v.trip = { unknown: true, running: false }; continue; }
    const mine = trips.filter(t => (v.kind === 'trailer' ? t.trailer : t.truck) === v.id);
    // Running or next (not delivered before today, loading before +8 days)
    // wins over a delivery of yesterday: a truck that delivered yesterday and
    // leaves tomorrow is «φεύγει», and with an SOS it belongs on the road list.
    const byLd = (a, b) => a.ld.localeCompare(b.ld);
    const cur = mine.filter(t => (t.dd || t.ld) >= t0 && t.ld < wkFwd).sort(byLd)[0]
      || mine.filter(t => (t.dd || t.ld) === yday).sort(byLd)[0];
    const last = cur ? null : mine.filter(t => t.dd && t.dd < yday && t.dd >= wkBack).sort((a, b) => b.dd.localeCompare(a.dd))[0];
    const t = cur || last;
    if (!t) { v.trip = false; continue; }
    const pairId = v.kind === 'trailer' ? t.truck : t.trailer;
    const pairRef = (v.kind === 'trailer' ? getRefTrucks() : getRefTrailers()).find(x => x.id === pairId);
    const route = [locName(t.from), locName(t.to)];
    let state, past = false;
    if (!cur || (t.dd && t.dd < t0)) { state = 'παρέδωσε ' + _mreqDM(t.dd) + (route[1] ? ' · ' + route[1] : ''); past = true; }
    else if (t.ld > t0) state = 'φεύγει ' + _mreqDM(t.ld);
    else if (!t.dd) state = 'φόρτωσε ' + _mreqDM(t.ld);
    else if (t.dd === t0) state = 'παραδίδει ' + _mreqDM(t.dd);
    else state = 'στον δρόμο ως ' + _mreqDM(t.dd);
    v.trip = { state, past, running: !past,
      route: past ? '' : (route[0] || route[1] ? (route[0] || 'τόπος —') + ' → ' + (route[1] || 'τόπος —') : 'τόπος —'),
      sub: [past && route[0] ? 'από ' + route[0] : '', drvName(t.driver), pairRef ? 'με ' + pairRef.fields['License Plate'] : '', !past && !t.dd ? 'χωρίς ημ. παράδοσης' : ''].filter(Boolean).join(' · '),
      pairKey: pairRef ? _vwPlate(pairRef.fields['License Plate']) : '' };
  }
  // 4. Sections: «Στον δρόμο» = SOS or an expired document while running or
  // leaving within 7 days; the rest by vehicle kind. Within a rank, vehicles
  // running or leaving first, then a recent delivery, then the oldest.
  const tripScore = v => !v.trip || v.trip.unknown ? 0 : v.trip.running ? 2 : 1;
  const order = (a, b) => a.rank - b.rank || tripScore(b) - tripScore(a) || a.oldest.localeCompare(b.oldest) || a.plate.localeCompare(b.plate);
  const onRoad = vs.filter(v => v.trip && v.trip.running && v.rank <= 3).sort(order);
  const rest = vs.filter(v => !onRoad.includes(v));
  const sections = [
    ...(trips === null ? [] : [{ key: 'road', title: 'ΣΤΟΝ ΔΡΟΜΟ', rows: onRoad }]),
    { key: 'truck', title: 'ΦΟΡΤΗΓΑ', rows: rest.filter(v => v.kind !== 'trailer').sort(order) },
    { key: 'trailer', title: 'ΡΥΜΟΥΛΚΟΥΜΕΝΑ', rows: rest.filter(v => v.kind === 'trailer').sort(order) },
  ];
  const where = {}; sections.forEach(s => s.rows.forEach(v => { where[_vwPlate(v.plate)] = s.key; }));
  const label = { road: 'στον δρόμο', truck: 'φορτηγά', trailer: 'ρυμουλκούμενα' };
  vs.forEach(v => { if (v.trip && v.trip.pairKey && where[v.trip.pairKey]) v.trip.sub += ' (κι αυτό στη λίστα · ' + label[where[v.trip.pairKey]] + ')'; });
  const wos = vs.flatMap(v => v.items.filter(it => !it.doc)), docs = vs.flatMap(v => v.docs);
  return { mode, sections, failed: trips === null, total: vs.length,
    sos: wos.filter(i => i.prio === 'SOS').length, urgent: wos.filter(i => i.prio === 'Άμεσα').length,
    expired: docs.filter(d => d.days < 0).length, due: docs.filter(d => d.days >= 0).length };
}
const _mreqDocTxt = d => d.list ? d.list.map(_mreqDocTxt).join(' · ')
  : d.doc + (d.days < 0 ? ' έληξε πριν ' + (-d.days) + ' ημ.' : d.days === 0 ? ' λήγει σήμερα' : ' λήγει σε ' + d.days + ' ημ.');

let _mreqListBusy = false;
async function _mreqListBuild(mode) {
  await preloadReferenceData();
  let trips = null;
  try { trips = await _mreqTripsLoad(); }
  catch (e) { if (typeof logError === 'function') logError(e, 'maint_req: print list trips'); }
  return _mreqListModel(trips, mode);
}
async function _mreqPrintList(btn, mode) {
  if (_mreqListBusy) return;
  _mreqListBusy = true;
  const lbl = btn && btn.querySelector('.mreq-list-lbl'), was = lbl ? lbl.textContent : '';
  // Both list buttons share the busy flag: disable both, or a click on the
  // other one would be swallowed without a sign.
  const all = document.querySelectorAll('[id^="mreq-list-prt-"]');
  if (lbl) lbl.textContent = 'Ετοιμάζεται…'; all.forEach(b => { b.disabled = true; });
  try { _mreqListPrintHtml(await _mreqListBuild(mode)); }
  catch (e) { toast('Η λίστα δεν τυπώθηκε: ' + (e.message || 'σφάλμα'), 'error'); if (typeof logError === 'function') logError(e, 'maint_req: print list'); }
  finally { _mreqListBusy = false; if (lbl) lbl.textContent = was; all.forEach(b => { b.disabled = false; }); }
}
function _mreqListPrintHtml(m) {
  const E = s => escapeHtml(String(s ?? ''));
  const wo = m.mode === 'wo', title = _MREQ_LIST_TITLE[m.mode];
  const badge = it => it.prio === 'SOS' ? '<span class="b sos">SOS</span>' : it.prio === 'Άμεσα' ? '<span class="b urg">Άμεσα</span>' : '';
  const line = it => it.doc
    ? `<td></td><td class="${it.list.some(d => d.days < 0) ? 'x' : ''}">${E(_mreqDocTxt(it))}</td><td></td><td class="d">λ. ${E(_mreqDM(it.date))}</td>`
    : `<td>${badge(it)}</td><td class="${it.prio === 'SOS' ? 's' : ''}">${E(it.text)}</td><td class="w">${it.shop ? E(it.shop) : '<span class="m">—</span>'}</td><td class="d">${it.date ? 'άν. ' + E(_mreqDM(it.date)) : ''}</td>`;
  const trip = (v, road) => m.failed ? '<b>?</b>'
    : !v.trip ? '<span class="m">—</span>'
    : v.trip.unknown ? '<b>?</b> <span class="sub">πινακίδα εκτός στόλου · δεν ελέγχθηκε</span>'
    : `<span class="st${road ? ' b2' : ''}">${E(v.trip.state)}</span>${v.trip.route ? ' &nbsp;' + E(v.trip.route) : ''}${v.trip.sub ? `<div class="sub">${E(v.trip.sub)}</div>` : ''}`;
  const rows = s => s.rows.map(v => v.items.map((it, i) => `<tr class="${i === v.items.length - 1 ? 'end' : 'in'}">${i === 0 ? `<td class="p" rowspan="${v.items.length}">${E(v.plate)}${s.key === 'road' && v.kind === 'trailer' ? '<div class="k">ρυμ.</div>' : ''}</td>` : ''}${line(it)}${i === 0 ? `<td class="t" rowspan="${v.items.length}">${trip(v, s.key === 'road')}</td>` : ''}</tr>`).join('')).join('');
  // The section title is a header row: it repeats on every printed page the
  // section runs onto and can never stay alone at the foot of a page.
  const sec = s => !s.rows.length ? '' : `<section class="${s.key === 'road' ? 'road' : ''}">
    <table><colgroup><col style="width:8%"><col style="width:5.5%"><col style="width:30%"><col style="width:19%"><col style="width:7%"><col></colgroup>
    <thead><tr class="cap"><td colspan="6"><h2>${s.title} <small>${s.rows.length} οχήματα</small></h2></td></tr><tr><th>ΟΧΗΜΑ</th><th></th><th>ΤΙ ΕΧΕΙ</th><th>${wo ? 'ΣΥΝΕΡΓΕΙΟ' : ''}</th><th class="d">ΗΜ/ΝΙΑ</th><th class="tr">${m.failed ? 'ΔΡΟΜΟΛΟΓΙΟ — ΔΕΝ ΕΛΕΓΧΘΗΚΕ' : 'ΔΡΟΜΟΛΟΓΙΟ 7 ΗΜ.'}</th></tr></thead>
    <tbody>${rows(s)}</tbody></table></section>`;
  const now = new Date();
  const stamp = now.toLocaleDateString('el-GR', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }) + ' ' + now.toLocaleTimeString('el-GR', { hour: '2-digit', minute: '2-digit', hour12: false });
  // Hidden frame, like the single work-order print (Nick 15/10): the click
  // opens the browser's print dialog over the page; «Save as PDF» is there.
  let fr = document.getElementById('mreqListFrame'); if (fr) fr.remove();
  fr = document.createElement('iframe'); fr.id = 'mreqListFrame'; fr.setAttribute('aria-hidden', 'true');
  fr.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
  document.body.appendChild(fr);
  const win = fr.contentWindow;
  win.document.open();
  win.document.write(`<!DOCTYPE html><html lang="el"><head><meta charset="utf-8"><title>${E(title)} ${E(localToday())}</title>
    <link href="https://fonts.googleapis.com/css2?family=Syne:wght@700&family=DM+Sans:wght@400;500;600;700&family=DM+Mono:wght@400;500&display=swap" rel="stylesheet">
    <style>
      @page { size: A4 landscape; margin: 11mm 11mm 12mm; @bottom-right { content: "σελ. " counter(page) " / " counter(pages); font: 7pt 'DM Sans', Arial, sans-serif; color: #475569; } }
      * { -webkit-print-color-adjust: exact; print-color-adjust: exact; box-sizing: border-box; }
      body { font: 8pt/1.3 'DM Sans', Arial, sans-serif; color: #0B1929; margin: 0; }
      .hd { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0B1929; padding-bottom: 5px; margin-bottom: 7px; }
      .hd h1 { font: 700 15pt 'Syne', 'DM Sans', Arial, sans-serif; margin: 0; } .hd h1 span { font: 700 8pt 'DM Sans', Arial, sans-serif; letter-spacing: .06em; margin-left: 8px; }
      .hd .when { font-weight: 500; margin-top: 2px; } .hd .co { font-weight: 700; letter-spacing: .06em; font-size: 8pt; }
      .note { border: 1.5px solid #0B1929; padding: 5px 9px; font-weight: 600; margin-bottom: 7px; }
      .kpi { margin-bottom: 8px; }
      h2 { font: 700 8.5pt 'Syne', 'DM Sans', Arial, sans-serif; letter-spacing: .06em; margin: 0; } tr.cap td { padding: 8px 0 3px; } section + section { margin-top: 2px; } h2 small { font: 400 7pt 'DM Sans', Arial, sans-serif; color: #64748B; letter-spacing: 0; margin-left: 6px; }
      table { width: 100%; border-collapse: collapse; table-layout: fixed; }
      thead { display: table-header-group; }
      th { background: #F1F5F9; border-bottom: 1.5px solid #0B1929; font-size: 5.8pt; font-weight: 700; letter-spacing: .06em; color: #475569; text-align: left; padding: 2.5px 5px; }
      th.tr { color: #0B1929; } th.d, td.d { text-align: right; }
      td { padding: 2.5px 5px; vertical-align: top; } tr { break-inside: avoid; } tr.end td, td.p, td.t { border-bottom: 1px solid #CBD5E1; }
      section.road tbody tr:last-child td { border-bottom: 2px solid #0B1929; }
      section.road tbody td.p { border-left: 2px solid #0B1929; } section.road tbody td.t { border-right: 2px solid #0B1929; }
      section.road tbody tr:first-child td { border-top: 2px solid #0B1929; }
      td.p { font: 500 8.2pt 'DM Mono', ui-monospace, monospace; } td.p .k { font: 6.5pt 'DM Sans', Arial, sans-serif; color: #475569; }
      td.d { font: 7.3pt 'DM Mono', ui-monospace, monospace; color: #334155; white-space: nowrap; }
      td.w { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 7.6pt; }
      .s { font-weight: 600; } .x { color: #B91C1C; font-weight: 600; } .m { color: #64748B; }
      .b { display: inline-block; width: 32px; text-align: center; font-size: 6pt; font-weight: 700; border-radius: 2px; padding: 1px 0; }
      .b.sos { background: #B91C1C; color: #fff; letter-spacing: .06em; } .b.urg { border: 1px solid #0B1929; }
      .st { font-weight: 600; } .st.b2 { font-weight: 700; } .sub { font-size: 6.6pt; color: #64748B; }
      .ft { margin-top: 10px; border-top: 1px solid #CBD5E1; padding-top: 4px; font-size: 6.2pt; color: #475569; }
    </style></head><body>
    <div class="hd"><div><h1>${E(title)}${m.failed ? '<span>ΔΡΟΜΟΛΟΓΙΑ ΔΕΝ ΕΛΕΓΧΘΗΚΑΝ</span>' : ''}</h1><div class="when">Κατάσταση ${E(stamp)}</div></div><div class="co">PETRAS GROUP</div></div>
    ${m.failed ? '<div class="note">Τα δρομολόγια δεν φορτώθηκαν. Κενό ή «?» στη στήλη Δρομολόγιο δεν σημαίνει ελεύθερο.</div>' : ''}
    <div class="kpi">${m.total} οχήματα · ${wo ? `${m.sos} SOS · ${m.urgent} Άμεσα` : `${m.expired} έγγραφα ληγμένα · ${m.due} λήγουν σε ≤14 ημ.`}</div>
    ${m.total ? m.sections.map(sec).join('') : `<p>${wo ? 'Καμία ανοιχτή εντολή εργασίας.' : 'Κανένα έγγραφο που έληξε ή λήγει σε 14 ημέρες.'}</p>`}
    <div class="ft">${wo
      ? 'Σειρά: SOS → Άμεσα → κανονικό· στην ίδια βαθμίδα πρώτα όσα κινούνται, μετά όσα παρέδωσαν πρόσφατα. «Στον δρόμο» = SOS ενώ εκτελεί ή φεύγει μέσα σε 7 ημ.'
      : 'Σειρά: ληγμένο ΚΤΕΟ / ασφάλεια / ταχογράφος → ληγμένο ΚΕΚ / FRC → λήγει σε ≤14 ημ.· στην ίδια βαθμίδα πρώτα όσα κινούνται, μετά όσα παρέδωσαν πρόσφατα. «Στον δρόμο» = ληγμένο έγγραφο ενώ εκτελεί ή φεύγει μέσα σε 7 ημ.'}<br>
    Πηγή: TMS · ${wo ? 'ανοιχτή εντολή = κατάσταση όχι «Ολοκληρώθηκε»' : 'έγγραφα: έληξε ή λήγει σε ≤14 ημ. (ίδιος κανόνας με την ανάθεση)'} · δρομολόγιο: διεθνή, εθνικά και groupage, από χθες έως +7 ημ., αλλιώς η τελευταία παράδοση έως 7 ημ. πίσω · ${wo ? 'άν. = άνοιξε η εντολή' : 'λ. = λήξη'}</div>
    </body></html>`);
  win.document.close();
  // The frame does not inherit the app's fonts: wait for them (at most 2.5 s),
  // else the sheet prints in Arial — still complete, only plainer.
  // fonts.ready alone can resolve before the stylesheet arrives (no face
  // known yet), so wait for the <link> first, then the faces it declares.
  const go = () => { win.focus(); win.print(); };
  const link = win.document.querySelector('link[rel=stylesheet]');
  const css = link && !link.sheet ? new Promise(r => { link.onload = link.onerror = r; }) : Promise.resolve();
  const faces = css.then(() => win.document.fonts ? Promise.all([...win.document.fonts].map(f => f.load().catch(() => null))).then(() => win.document.fonts.ready) : null);
  Promise.race([faces, new Promise(r => setTimeout(r, 3000))]).then(() => setTimeout(go, 100));
}
// Right-click / long-press: the same list as text (WhatsApp), like one order.
async function _mreqListText(mode) {
  const m = await _mreqListBuild(mode);
  const out = [_mreqFold(_MREQ_LIST_TITLE[mode]) + ' · PETRAS GROUP · ' + _mreqDM(localToday()), m.failed ? 'ΔΡΟΜΟΛΟΓΙΑ ΔΕΝ ΕΛΕΓΧΘΗΚΑΝ' : ''].filter(Boolean);
  for (const s of m.sections) {
    if (!s.rows.length) continue;
    out.push('', s.title + ' (' + s.rows.length + ')');
    for (const v of s.rows) {
      const what = v.items.map(it => it.doc ? _mreqDocTxt(it) : (it.prio !== 'Κανονικό' ? it.prio + ' ' : '') + it.text).join(' · ');
      const tr = m.failed || (v.trip && v.trip.unknown) ? ' — δρομολόγιο: ?' : v.trip ? ' — ' + v.trip.state + (v.trip.route ? ' ' + v.trip.route : '') : '';
      out.push(v.plate + ': ' + what + tr);
    }
  }
  return out.join('\n');
}

// ── Form (w2-maint-request-form 165:769) ─────────────────────────
function _mreqOpenForm(editId) {
  const rec = editId ? MREQ.data.find(r => r.id === editId) : null;
  const f = rec ? rec.fields : {};

  const allVehicles = [
    ...MAINT.trucks.filter(t=>t.fields['Active']).map(t => ({ plate: t.fields['License Plate']||'', type: 'Truck' })),
    ...MAINT.trailers.filter(t=>t.fields['Active']).map(t => ({ plate: t.fields['License Plate']||'', type: 'Trailer' })),
  ].filter(v => v.plate).sort((a, b) => (a.type === b.type ? 0 : a.type === 'Truck' ? -1 : 1) || a.plate.localeCompare(b.plate));
  const known = allVehicles.some(v => v.plate === f['Vehicle Plate']);
  const custom = !!(f['Vehicle Plate'] && !known);

  const field = (label, inner, extra) => `<div class="form-field"><label class="form-label">${label}</label>${inner}${extra || ''}</div>`;
  const prioLabel = { 'SOS': 'SOS', 'Άμεσα': 'Άμεσα', 'Κανονικό': 'Κανονικό' };

  _mntHost('mnt-modal-host').innerHTML = `
  <div class="mf-overlay" onclick="if(event.target===this)_mntCloseModal()">
    <div class="mf-modal" role="dialog" aria-modal="true">
      <div class="mf-head"><span>${editId ? 'Επεξεργασία Εντολής Εργασίας' : 'Νέα Εντολή Εργασίας'}</span>
        <button type="button" class="mnt-drawer-x" onclick="_mntCloseModal()" aria-label="Κλείσιμο">✕</button></div>
      <div class="mf-body">
        <div class="mf-row">
          ${field('Όχημα *', `<select class="form-select" id="mreq-plate" data-fh-search onchange="document.getElementById('mreq-plate-custom-wrap').style.display=this.value==='__custom'?'':'none'">
              <option value="">— Επιλογή —</option>
              ${allVehicles.map(v => `<option value="${escapeHtml(v.plate)}"${f['Vehicle Plate']===v.plate?' selected':''}>${escapeHtml(v.plate)} (${_mntTypeGr(v.type)})</option>`).join('')}
              <option value="__custom"${custom ? ' selected' : ''}>Άλλο όχημα (πληκτρολόγηση)</option>
            </select>`, `<div id="mreq-plate-custom-wrap" style="${custom ? '' : 'display:none'};margin-top:var(--space-2)"><input class="form-input" id="mreq-plate-custom" value="${escapeHtml(custom ? f['Vehicle Plate'] : '')}" placeholder="π.χ. CB1286KE"></div><div class="ef-err" id="mreq-err-plate"></div>`)}
          ${field('Ημ. αναφοράς', `<input class="form-input" type="date" id="mreq-date" value="${f['Date Reported']?toLocalDate(f['Date Reported']):localToday()}">`)}
        </div>
        <div class="mf-row">
          ${field('Προτεραιότητα', `<select class="form-select" id="mreq-prio">${MREQ_PRIORITIES.map(p => `<option value="${p}"${_normP(f['Priority'])===p?' selected':''}>${prioLabel[p]}</option>`).join('')}</select>`)}
          ${field('Κατάσταση', `<select class="form-select" id="mreq-status">${MREQ_STATUSES.map(s => `<option value="${s}"${(f['Status']||'Pending')===s?' selected':''}>${MREQ_STATUS_LABEL[s]}</option>`).join('')}</select>`)}
        </div>
        ${field('Περιγραφή *', `<textarea class="form-textarea" id="mreq-desc" rows="2">${escapeHtml(f['Description']||'')}</textarea>`, '<div class="ef-err" id="mreq-err-desc"></div>')}
        <div class="mf-row">
          ${field('Συνεργείο', `<select class="form-select" id="mreq-workshop">
              <option value="">— Επιλογή —</option>
              ${MAINT.workshops.filter(w=>w.fields['Active']).map(w =>
                `<option value="${escapeHtml(w.fields['Name']||'')}"${f['Workshop']===w.fields['Name']?' selected':''}>${escapeHtml(w.fields['Name']||'?')}${w.fields['City']?' — '+escapeHtml(w.fields['City']):''}</option>`
              ).join('')}
              <option value="__other"${f['Workshop']&&!MAINT.workshops.find(w=>w.fields['Name']===f['Workshop'])?' selected':''}>Άλλο</option>
            </select>`)}
          ${field('Εκτ. Κόστος €', `<input class="form-input" type="number" id="mreq-cost" step="0.01" min="0" value="${f['Estimated Cost']!=null?escapeHtml(String(f['Estimated Cost'])):''}" placeholder="—">`)}
        </div>
        ${field('Σημειώσεις', `<textarea class="form-textarea" id="mreq-notes" rows="2">${escapeHtml(f['Notes']||'')}</textarea>`)}
      </div>
      <div class="mf-foot">
        ${editId?`<button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger)" onclick="_mreqDelete('${editId}')">Διαγραφή</button>${_mreqPrintBtn(editId, true)}`:''}
        <button type="button" class="btn btn-ghost btn-sm" onclick="_mntCloseModal()">Άκυρο</button>
        <button type="button" class="btn btn-primary btn-sm" onclick="_mreqSave('${editId||''}')">Αποθήκευση</button>
      </div>
    </div>
  </div>`;
  const prt = editId && document.querySelector('.mf-modal .mreq-prt');
  if (prt && typeof attachShareMenu === 'function') { const o = _mreqShareOpts(editId); if (o) attachShareMenu(prt, o); }
  // T33 (owner 13/10): type to find the plate. «Άλλο όχημα» stays listed whatever is
  // typed, and picking it carries the typed plate into the free-text box.
  fhSelectSearch(document.getElementById('mreq-plate'), { keep: { __custom: 'mreq-plate-custom' } });
}

async function _mreqSave(editId) {
  const setErr = (id, msg) => { const el = document.getElementById(id); if (el) el.textContent = msg || ''; };
  setErr('mreq-err-plate'); setErr('mreq-err-desc');
  const sel = document.getElementById('mreq-plate');
  const plate = sel.value === '__custom' || !sel.value
    ? document.getElementById('mreq-plate-custom').value.trim()
    : sel.value;
  if (!plate) { setErr('mreq-err-plate', 'Απαιτείται όχημα'); return; }
  const desc = document.getElementById('mreq-desc').value.trim();
  if (!desc) { setErr('mreq-err-desc', 'Απαιτείται περιγραφή'); return; }

  const wsVal = document.getElementById('mreq-workshop').value;
  const fields = {
    'Vehicle Plate': plate,
    'Vehicle Type': _mntVehicleType(plate) || null,
    'Description': desc,
    // H7 fix: ensure Priority always has a value — default 'Κανονικό'
    'Priority': document.getElementById('mreq-prio').value || 'Κανονικό',
    'Status': document.getElementById('mreq-status').value,
    'Date Reported': document.getElementById('mreq-date').value || null,
    'Workshop': wsVal === '__other' ? null : (wsVal || null),
    'Notes': document.getElementById('mreq-notes').value.trim() || null,
    // Unlocked 13/9 (Thodoris go-live audit): the lock said «λείπει ο χάρτης
    // του Worker», but `"Estimated Cost": "estimated_cost"` has been in the
    // deployed map since 3/9 (bundle checked 13/9) and the column exists.
    // A typed value now reaches the row; an empty box writes null.
    'Estimated Cost': (() => { const v = document.getElementById('mreq-cost').value; return v === '' ? null : parseFloat(v); })(),
  };

  try {
    if (editId) {
      await atSafePatch(TABLES.MAINT_REQ, editId, fields);
      const rec = MREQ.data.find(r => r.id === editId);
      if (rec) Object.assign(rec.fields, fields);
      toast('Η εντολή ενημερώθηκε ✓');
    } else {
      const created = await atCreate(TABLES.MAINT_REQ, fields);
      MREQ.data.push(created);
      toast('Η εντολή δημιουργήθηκε ✓');
      _mreqLoadCreators();   // the new order's own audit row names its author
    }
    _mntCloseModal();
    _mreqPaint();
  } catch(e) { reportError('Αποτυχία αποθήκευσης αιτήματος συντήρησης', e); }
}

async function _mreqDelete(recId) {
  if (!(await confirmAction('Διαγραφή αυτής της εντολής εργασίας;', { danger: true, confirmLabel: 'Διαγραφή' }))) return;
  try {
    await atSoftDelete(TABLES.MAINT_REQ, recId);
    MREQ.data = MREQ.data.filter(r => r.id !== recId);
    _mntCloseModal();
    _mreqPaint();
  } catch(e) { reportError('Αποτυχία διαγραφής αιτήματος συντήρησης', e); }
}
