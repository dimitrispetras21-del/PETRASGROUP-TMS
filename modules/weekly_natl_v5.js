// ═══════════════════════════════════════════════════════════════════════
// WEEKLY NATIONAL v5 — the board of the new national model (global WN5)
// ─────────────────────────────────────────────────────────────────────
// Plan: docs/superpowers/plans/2026-10-26-f4a-national-v5-screens.md (Tasks T3, T5–T8, T10). Spec:
// docs/superpowers/specs/2026-10-21-national-v5-design.md §3. Figma KO7l2AfucR3HJEDIg1Yptr: board 2011:7745 with
// the owner changes of 25/10 (H1 2120:7738), menu 2011:8858, states Δ12 2069:8579. Behind FEATURES.WN_V5.
//
// Unlike Weekly International v4 (a second renderer over WINTL), v5 OWNS its data: one read, GET /plan/board
// ?week=<Saturday>, through planFetch (core/plan-api.js) — never the facade. The rows come from WN5L.model
// (core/wn5-logic.js): this file draws, it decides nothing the base decides. The week stays ONE: WNATL.week
// (core/ui.js ←/→ and the tabs move it, then renderWeeklyNatl() hands over through its one seam line).
//
// Rules this file keeps (each one a past incident of this project, as in modules/weekly_intl_v2.js):
//   - At load it ONLY defines WN5 (plus reading ?wn5= once): no listener, timer, observer or fetch.
//   - paint() never throws. A failure is STICKY for the session (_broken): the old board is drawn, with one
//     banner, until the next load — every hook then routes to the old board against the old board's DOM.
//   - Unknown ≠ empty: a board that did not arrive shows «—» and the Worker's message, never «καμία φόρτωση» or 0.
//   - The screen computes no rule of the base: dimming, lateness and days come from the board JSON (WN5L copies).
//   - No time in the ΑΝΑΘΕΣΗ column, the Veroia loading time under «Βέροια» in ΦΟΡΤΩΣΗ (owner 25/10).
//   - No Greek text of the Worker or the DB is copied here (principle 3): their messages are shown as they come.
//   - No role gate (owner 10/10, decision 41): buttons are not hidden, the Worker's 403 speaks.
//   - Rows are found by rt_id / piece_id at the moment of a click, never by a DOM index.
//   - Cells hold spans and buttons only (no nested div): tests/wn5-board-html.test.js reads the HTML by cell.
//   - No hex (static ratchet, unit weekly_natl_v5 = 0): every colour is a class of the wn5 / wi4 blocks of
//     assets/style.css.
// ═══════════════════════════════════════════════════════════════════════
(function () {
'use strict';

const L = () => (typeof WN5L !== 'undefined' ? WN5L : null);
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[1-9]\d{0,14}$/;
const MONTH_GEN = Object.freeze(['Ιανουαρίου', 'Φεβρουαρίου', 'Μαρτίου', 'Απριλίου', 'Μαΐου', 'Ιουνίου', 'Ιουλίου',
  'Αυγούστου', 'Σεπτεμβρίου', 'Οκτωβρίου', 'Νοεμβρίου', 'Δεκεμβρίου']);
// The short month of a range that has no room for the long one (whole-frame r2, 2120:7829): «26 Σεπ – 2 Οκτ».
const MONTH_SHORT = Object.freeze(['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μαΐ', 'Ιουν', 'Ιουλ', 'Αυγ', 'Σεπ', 'Οκτ', 'Νοε', 'Δεκ']);
// Two stops per point column at 1920 (Figma 2011:7745: two ~178px stops), the rest behind «+N». At ≤1600 (1440 with
// the sidebar) a point column is ~240px: two stops side by side wrapped every name and doubled the row height, so it
// shows ONE whole stop + «+N» (fidelity T5 r1). Decided at paint (the same query as the wn5 CSS block); a resize
// across 1600 repaints once (_install), so a hidden stop never hides behind a CSS rule the rigs cannot see.
// Since 8/12/2026 the delivery cells and the ΑΝΟΔΟΣ loadings fit by their measured width instead (_ptsHTML col,
// owner «όσα χωράνε, όπως Διεθνών»); this query still counts the ΦΟΡΤΩΣΗ of the ΚΑΘΟΔΟΣ and the ΕΠΟΜΕΝΑ cards.
const NARROW_MQ = '(max-width:1600px)';
function _visPts() {
  try { return typeof window.matchMedia === 'function' && window.matchMedia(NARROW_MQ).matches ? 1 : 2; } catch (_) { return 2; }
}
// Inline SVG with currentColor: core/icons.js has no plane, and a colour literal here would break the ratchet.
// Figma 2011:9279 «αντιγραφή πινακίδων»: the 13px copy glyph (two squares), stroke 1.08 at that size.
const COPY = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="13" height="13" x="9" y="9" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const PLANE = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2 11 13"/><path d="M22 2 15 22l-4-9-9-4 20-7z"/></svg>';
// Figma 2011:10090 «icon/plus» in the «+» box's colour (whole-frame r3, not a text glyph). 3f (coordinator 1/11): 12px,
// stroke 1.5 — the 11px / 1.1 glyph read fainter than the «+1» chip beside it.
const PLUS = '<svg width="12" height="12" viewBox="0 0 11 11" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5.5 2.29v6.42M2.29 5.5h6.42"/></svg>';
// ✈ is the row's action menu, only (coordinator 1/11, «one icon one meaning»): a waiting national order's button opens
// its order card, so it draws a page glyph of its own — the same ✈ opened a card on one row and a menu on the next.
const DOC = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>';
const CHEV = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

const _esc = (s) => (typeof escapeHtml === 'function'
  ? escapeHtml(String(s == null ? '' : s))
  : String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'));
const _id = (x) => (ID_RE.test(String(x)) ? String(x) : '');   // safe to embed in an inline handler
function _logErr(e, where) { try { if (typeof logError === 'function') logError(e instanceof Error ? e : new Error(String(e)), where); } catch (_) {} }
function _ls(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }
function _lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch (_) { return false; } }

// ── session state (memory only) ──
let _seq = 0;            // load sequence: an older answer never paints over a newer week
let _state = 'loading';  // 'loading' | 'ok' | 'empty' | 'err'
let _sat = null;         // the Saturday on screen
let _board = null;       // the last board that ARRIVED for _sat (kept through a failed re-read: «ό,τι ήρθε μένει»)
let _m = null;           // WN5L.model(_board) of the last paint
let _okAt = null;        // when the board arrived (display only)
let _lastErr = null;     // the PlanError (or local error) of the last read
let _idsErr = null;      // GET /plan/lookups failed: place names cannot be read (live fix 1, 28/10) — shown, never «—» in silence
let _idsOk = false;      // the catalogue is loaded: only then are ids named (a pending one is not «unknown id»)
let _refErr = null;      // the reference LOCATIONS (coordinates of the local pickups) failed to load: said, never silent
let _qOld = false;       // the old requests' cards opened in the ΕΠΟΜΕΝΑ band
let _oldOpen = false;    // «παλιά αιτήματα · N» opened by the user: kept across repaints until the week changes
let _idsFailAt = 0;      // when it last failed: asked again after 60 s or on the user's ↻, never on every reload
let _idsForce = false;   // the user's ↻ (reload('user')) asks again at once
let _stale = null;       // a save landed but the board read after it failed: {at} — the rows show the state BEFORE it (F11)
// 092 (F45): the international's Veroia day of each VS at a hub stop of the board (GET /plan/vs-state cross_dock_date),
// so a truck at Veroia on another day than the VS is marked on its row (coordinator 1/11: never two numbers in silence)
let _vsDays = new Map();  // order_id → { cd, first, rts } (days 'YYYY-MM-DD' | null, rts: Set of rt ids); absent = not read / before 092
let _hubVs = new Map();   // rt_stop id → { day, rt, orders: [order_id] } of the VS legs there (from the last board)
let _vsRead = 'ok';       // the read of those days: 'loading' | 'ok' | 'err' (the leg form says why a field is missing)
let _vsPending = null;    // that read in flight (settles, never rejects): the leg form waits for it (vsDaysSettled)
// The reload reasons of a write that the base has CONFIRMED (a 200): if the read after one fails, the screen must not
// look as if the save did not happen (live F11, 28/10: a 503 after «Ανάθεση» left «ΠΡΟΣ ΑΝΑΘΕΣΗ» on screen and invited
// a second assignment). Every caller of WN5.reload after a confirmed write uses one of these.
const SAVE_RELOADS = Object.freeze(['save', 'handover', 'order-saved', 'segment-removed']);
let _closed = null;      // the first writes_closed answer of the session (Ε-6; set by markClosed)
let _qAll = false;       // «Όλα N ▾» of the ΕΠΟΜΕΝΑ band
let _tabFrom = null;     // the first week of the strip (1c): set once, moved only when the week on screen leaves it
let _qRaw = '';          // the search text, memory only; cleared when the week changes (Ε-25)
let _sIdx = 0;           // the match Enter is on («1/2»)
const _qi = new Map();   // row key → search text of the last paint (fhSearchBlob: the fields of a row kept apart)
let _installed = false, _bannerShown = false, _warned = false;
let _toToday = false;    // 3a: the next paint with a board scrolls to today (set when a week opens, not on a reload)
let _focusAfter = null;  // a row key to show once the board of the week just opened has painted (the away row's «W45»)
// The numbers of this board's rows of another week (owner 8/11, «15 · W45»), read from THEIR weeks' boards after the
// paint (_awayKick): for = the board they were read for (another board = not read yet), nums rt_id → { n, week },
// failed / pending = weeks whose board did not come / is on its way.
let _away = { for: null, nums: new Map(), failed: new Set(), pending: new Set() };
let _ptr = null;         // the pointer's last {x, y}: the row under it keeps its place across a repaint
let _restored = false;   // Π-23: the week of this tab read back once, at the first render after a page load
const WEEK_KEY = 'tms_wn5_week';   // sessionStorage: the tab's week survives a reload, a new tab opens on today's
const _closedDays = new Set();   // days the USER folded; the board never folds a day itself (owner 12/10)
const _errLogged = new Set();    // shape lines already logged (one row per distinct line per session)

// ═══ Flag, opt-in (Ε-1: three states like WI_V2) ═══
// ?wn5= is read once at load and dropped from the address, so a copied link does not spread an opt-in.
(function _readOptInParam() {
  try {
    const m = /[?&]wn5=([01])(?:&|$)/.exec(String((typeof location !== 'undefined' && location.search) || ''));
    if (!m) return;
    _lsSet('tms_wn5', m[1]);
    const u = new URL(location.href);
    u.searchParams.delete('wn5');
    history.replaceState(history.state, '', u.pathname + u.search + u.hash);
  } catch (_) { /* no opt-in: the old board, as today */ }
})();

function _flagRaw() { return typeof FEATURES !== 'undefined' && FEATURES ? FEATURES.WN_V5 : undefined; }
function _user() { try { return (typeof user !== 'undefined' && user && user.username) || ''; } catch (_) { return ''; } }
function _pilot() { try { return typeof WN_V5_USERS !== 'undefined' && Array.isArray(WN_V5_USERS) ? WN_V5_USERS : []; } catch (_) { return []; } }
function _decide() {
  const lg = typeof WI4 !== 'undefined' ? WI4 : null;
  if (!lg) return 'old';
  const raw = _flagRaw();
  // Unknown = closed (principle 5); one warning names the bad value.
  if (!_warned && lg.normFlag(raw) !== raw) { _warned = true; try { console.warn('[weekly natl v5] FEATURES.WN_V5 =', raw, "→ read as 'off'"); } catch (_) {} }
  // The same three-state rule as Weekly International (core/wi4-logic.js v2Decide): 'off' wins over every opt-in.
  return lg.v2Decide({ flag: raw, pilot: _pilot(), user: _user(), optIn: _ls('tms_wn5') }) === 'v4' ? 'v5' : 'old';
}
// ═══ Day L (F5 FE-2, owner Q-10): «Παλιά προβολή» only for weeks before L ═══
// The old board is history from day L: the base refuses its INSERTs (plan:legacy_frozen) and the Worker its edits
// except the owner's. So a «Παλιά προβολή» choice (tms_wn5 = '0') holds only for a week whose Saturday is before
// the base's cutover_day; a week from L on is v5 for everyone the flag opens it to. The day comes from the base
// (core/plan-config.js), never from a date in this file (principle 3). Until PlanConfig answers 'after' — 'before',
// 'unknown', a Worker without the route, the file not loaded — the choice holds as today: the old board is a READ
// path, its writes are refused below the screen, and an unknown day never traps a user in one view. An 'unknown'
// answer is said on the v5 bar («Η ημέρα μετάβασης δεν διαβάστηκε»), never silent (principle 1).
let _cfg = null, _cfgAt = 0, _cfgBusy = false, _cfgForce = false;
// At most one ask a minute, whatever the state. F25 (live 28/10): an 'after' is asked too — its DAY can move (079:
// 31/10 → 24/10) and a tab opened before kept the old day until a full reload. WHEN an 'after' is old enough to be
// read again is PlanConfig's rule (AFTER_RECHECK_MS, one source); the board asks {recheck: true} and waits for that
// answer, at once ({recheck: 'now'}) on the user's ↻. A moved day repaints the page and says so; a recheck that fails
// keeps the day read before and the bar says at once that it was not read again (principle 1: never silently stale).
const CFG_RETRY_MS = 60 * 1000;
function _dm(day) { return Number(day.slice(8)) + '/' + Number(day.slice(5, 7)); }   // '2026-10-31' → «31/10»
function _afterL(sat) { return !!_cfg && _cfg.state === 'after' && !!_cfg.cutoverDay && typeof sat === 'string' && sat >= _cfg.cutoverDay; }
function _recheckNoteHTML() {
  const on = !!(_cfg && _cfg.state === 'after' && _cfg.recheckErr && _cfg.cutoverDay);
  return `<span class="wi4-range" data-old-view="recheck"${on ? ` title="${_esc(String(_cfg.recheckErr.message || ''))}"` : ' hidden'}>`
    + (on ? `Η ημέρα μετάβασης δεν ξαναδιαβάστηκε · ισχύει η ${_esc(_dm(_cfg.cutoverDay))}` : '') + '</span>';
}
// The note follows every answer in place — on and off — without repainting the board under a click
function _recheckNote() {
  try {
    const el = document.querySelector('.wn5-bar [data-old-view="recheck"]');
    if (!el) return;
    // compared by what is seen (shown, words), not by markup: the browser writes «hidden» back as hidden=""
    const box = document.createElement('div');
    box.innerHTML = _recheckNoteHTML();
    const nu = box.firstElementChild;
    if (el.hidden === nu.hidden && el.textContent === nu.textContent) return;
    el.replaceWith(nu); _fitUpd(); _topFit();
  } catch (_) {}
}
function _cfgKick() {
  if (_cfgBusy || typeof PlanConfig === 'undefined') return;
  const after = !!_cfg && _cfg.state === 'after';
  if (!_cfgForce && Date.now() - _cfgAt < CFG_RETRY_MS) return;
  const force = _cfgForce;
  _cfgForce = false;
  _cfgBusy = true;
  // ↻: day L read again at once, whatever is kept ('now' for an 'after', fresh for the rest). Otherwise the board waits
  // for PlanConfig's re-read of an aged 'after' ({recheck: true}); other screens get the kept one at once.
  PlanConfig.load(force ? { recheck: 'now', fresh: true } : after ? { recheck: true } : undefined).then((r) => {
    const was = _cfg && _cfg.state;
    const wasDay = _cfg && _cfg.cutoverDay;
    _cfg = r; _cfgAt = Date.now();
    // Paint again only when the answer changes what THIS week shows: it became 'after' and the week is ≥ L (a stored
    // old view gives way to v5, the bar loses its button), or it became 'unknown' on the v5 board (the bar says so),
    // or day L itself moved (F25: the bar, the old-view choice and the «before L» line all read it).
    // A week before L keeps what it painted: no second load of the old board.
    let sat = null;
    try { sat = weekParam(window.WNATL.week); } catch (_) { /* no week: nothing to repaint */ }
    const now = r && r.state;
    const moved = was === 'after' && now === 'after' && wasDay !== r.cutoverDay;
    const page = typeof currentPage !== 'undefined' && currentPage === 'weekly_natl' && typeof window.renderWeeklyNatl === 'function';
    if (page) _recheckNote();
    // a failed (or recovered) recheck alone repaints nothing but its bar line (_recheckNote): a repaint in the middle of
    // a click would replace the row, close a menu
    // 3c: a v5 week before L on screen trades its seven empty days for the «before L» line (the old board stays as is)
    if (!page || !(moved
      || (now !== was && sat && ((now === 'after' && _afterL(sat)) || (now === 'after' && _preL(sat) && _sat === sat && _decide() === 'v5')
        || (now === 'unknown' && _sat === sat && _decide() === 'v5'))))) return;
    // F22 (live 28/10): the v5 board of this week already on screen only needs its bar again — a repaint from the board
    // in hand, not a second GET /plan/board (every open read the board twice ~40 ms apart, on a base that was timing
    // out). A render in flight paints the new bar itself when its board lands. The «moved» toast is said only here,
    // on the page repainted now. A throw lands in the log and the old board, never in an unhandled rejection.
    try {
      if (moved && typeof toast === 'function') toast(`Η ημέρα μετάβασης εθνικών άλλαξε: ${_dm(wasDay)} → ${_dm(r.cutoverDay)} — η προβολή ενημερώθηκε`, 'warn');
      if (_sat === sat && !WN5._broken && document.querySelector('#content > .wn5') && (_decide() === 'v5' || _afterL(sat))) { if (!paint()) _fallback(); }
      else window.renderWeeklyNatl();
    } catch (e) { _logErr(e, 'weekly natl v5: repaint after day L'); _fallback(); }
  }, () => { _cfgAt = Date.now(); }).finally(() => {   // load() never rejects; belt and braces
    _cfgBusy = false;
    // a ↻ pressed while this ask ran is served now, not by whatever calls active() next (a click it would repaint under)
    if (_cfgForce) _cfgKick();
  });
}
// The old-view choice is set aside for a week ≥ L: v5 is what the flag would show without the choice.
function _oldViewBlocked() {
  if (_ls('tms_wn5') !== '0') return false;
  const lg = typeof WI4 !== 'undefined' ? WI4 : null;
  if (!lg || lg.v2Decide({ flag: _flagRaw(), pilot: _pilot(), user: _user(), optIn: null }) !== 'v4') return false;
  _cfgKick();
  let sat = null;
  try { sat = weekParam(window.WNATL.week); } catch (_) { return false; }
  return _afterL(sat);
}
function active() {
  try {
    if (WN5._broken === true) return false;
    if (typeof currentPage === 'undefined' || currentPage !== 'weekly_natl') return false;
    if (_decide() === 'v5') { _cfgKick(); return true; }
    return _oldViewBlocked();
  } catch (_) { return false; }
}
function _switch(v) {
  _lsSet('tms_wn5', v === '1' ? '1' : '0');
  if (v !== '1') _cleanup();
  if (typeof window.renderWeeklyNatl === 'function') window.renderWeeklyNatl();
}

// ═══ Week ═══
// /plan/board wants the Saturday of the TMS week (Sat–Fri, core/tms-week.js); the Worker refuses anything else.
function weekParam(week, year) {
  if (typeof TmsWeek === 'undefined') throw new Error('TmsWeek missing (core/tms-week.js)');
  return TmsWeek.startOfDate(TmsWeek.start(Number(week), year));
}
function _week(n, home) {
  // No cap either way (C26, 15/11): W53 + 1 and W2 − 1 cross the year. The number is counted in today's week-year
  // (TmsWeek.start's default) and may be 54 or 0; the tabs show the real number through _wkNo.
  const v = Number(n);
  if (!Number.isInteger(v) || !window.WNATL) return;
  if (home === true) _tabFrom = null;   // «Σήμερα»: the strip goes back to its own place around the current week
  window.WNATL.week = v;
  window.renderWeeklyNatl();
}
function _onWeekChange() { _toToday = true; _closedDays.clear(); _qAll = false; _qOld = false; _oldOpen = false; _qRaw = ''; _sIdx = 0; _stale = null; _rdClose(); }

// ═══ Load ═══
// Π-23 (owner 28/10): a reload opened the current week, not the one the dispatcher was on. The tab keeps its week in
// sessionStorage (a new tab or a new day of work starts on today's week as before) and the first render after a load
// reads it back — only while WNATL.week is still the default (another page that opened a given week keeps it).
function _restoreWeek() {
  if (_restored) return;
  _restored = true;
  try {
    // The week's Saturday, never its bare number (C26, 22/12): «53» kept in December read as December of the NEW year
    // after New Year. Nothing (or an old number) stored = today's week.
    const kept = sessionStorage.getItem(WEEK_KEY);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(kept || '') || typeof TmsWeek === 'undefined') return;
    const n = TmsWeek.indexIn(kept, TmsWeek.yearOf(new Date()));
    const cur = typeof TmsWeek !== 'undefined' ? TmsWeek.current() : null;
    if (Number.isInteger(n) && window.WNATL && window.WNATL.week === cur && n !== cur) window.WNATL.week = n;
  } catch (_) { /* no storage: today's week, as before */ }
}
// No reportPageMetrics under v5 (F4α T10): the metrics audit (modules/metrics_audit.js) compares the OLD board's
// numbers (weekNumberDefault, kathodos / anodos …) under the page key weekly_natl; a v5 report under the same key
// would be a different count with the same name. Until Φ4β defines v5 metrics the audit says «δεν άνοιξε» — honest.
async function render() {
  const seq = ++_seq;
  let week;
  _restoreWeek();
  try { week = weekParam(window.WNATL.week); } catch (e) { _fail(e); return _fallback(); }
  try { sessionStorage.setItem(WEEK_KEY, week); } catch (_) {}
  if (week !== _sat) { _board = null; _m = null; _okAt = null; _onWeekChange(); }
  _sat = week; _state = 'loading'; _lastErr = null;
  if (!_board && !paint()) return _fallback();
  let board = null, err = null;
  // The board names places by id only (074a nat_from / nat_to): their names come from the ONE catalogue of /plan
  // (PlanIds, GET /plan/lookups), read beside the board — once per session when it succeeds, asked again at the next
  // open when it failed (decision 44: no automatic retry). Live 28/10: without it every place read «—».
  // A failure is not re-asked on every render (each save reloads the board): one try per 60 s, or the user's ↻ —
  // else one dead route would write an app_errors row per act (decision 44: no automatic retry).
  const retry = !_idsOk && (_idsForce || !_idsFailAt || Date.now() - _idsFailAt > 60000);
  _idsForce = false;
  let idsDone = _idsOk || !retry;
  const ids = !retry ? Promise.resolve(null)
    : (typeof PlanIds !== 'undefined' && typeof PlanIds.load === 'function' ? PlanIds.load() : Promise.resolve({ ok: false, err: { message: 'core/plan-ids.js missing' } }))
      .catch((e) => ({ ok: false, err: e }))
      .then((r) => {
        idsDone = true;
        _idsOk = !!(r && r.ok);
        _idsErr = _idsOk ? null : ((r && r.err) || { message: 'άγνωστο σφάλμα' });
        _idsFailAt = _idsOk ? 0 : Date.now();
        return r;
      });
  try { board = await planFetch('GET', '/plan/board?week=' + week); } catch (e) { err = e; }
  // The board does not wait long for its names: up to 1.5 s, then it paints («—» for a moment, no strip) and paints
  // again when the catalogue lands (only if this render still owns the screen).
  if (!idsDone) await Promise.race([ids, new Promise((r) => setTimeout(r, 1500))]);
  if (!idsDone) ids.then(() => { if (seq === _seq && active() && _board) paint(); });
  // the coordinates of the local pickups (owner 25/11) come with the reference data the login already started: the
  // board never waits for them, it paints again when they land, and a failure is said in _refHTML (principle 1)
  if (typeof REF_DATA !== 'undefined' && !REF_DATA._loaded && typeof preloadReferenceData === 'function') {
    preloadReferenceData().then(() => { _refErr = null; }, (e) => { _refErr = e || { message: 'άγνωστο σφάλμα' }; })
      .then(() => { if (seq === _seq && active() && _board && _refChanged()) paint(); });
  }
  if (seq !== _seq || !active()) return;               // a newer render, or another page, owns the screen now
  if (err && err._sessionGone) return;                  // the login page is on its way; nothing to draw
  if (!err && (!board || typeof board !== 'object' || board.week !== week)) {
    err = { kind: 'client', message: 'Η απάντηση του πίνακα ήταν για άλλη εβδομάδα (' + String(board && board.week) + ') — ενημέρωσε τον Δημήτρη' };
    _logErr(new Error(err.message), 'weekly natl v5: board week');
  }
  if (err) { _state = 'err'; _lastErr = err; }
  else { _board = board; _okAt = new Date(); _state = _isEmpty(board) ? 'empty' : 'ok'; _stale = null; _vsDayKick(board, seq); }
  if (!paint()) return _fallback();
  if (!err) _awayKick(seq);
}
// Owner 8/11 («15 · W45»): a row of another week carries the number its own week's board gives it — WN5L.awayNumbers
// on that board, the rule «Παραγγελίες › Εβδομάδα» uses too. One GET per such week (usually one), only when the board
// has such rows, after the paint: the board never waits for it, and the numbers are filled in place (_awayFill). A
// week that does not come is said in its rows' cell (title), never a guessed number (principle 1).
async function _awayKick(seq) {
  const board = _board, m = _m;
  const weeks = m ? L().awayWeeks(m) : [];
  // st: this read's own state — a later read replaces _away, and a late answer of this one must not touch that one
  const st = { for: board, nums: new Map(), failed: new Set(), pending: new Set(weeks) };
  _away = st;
  if (!weeks.length) return;
  const models = new Map();
  await Promise.all(weeks.map(async (w) => {
    try {
      const b = await planFetch('GET', '/plan/board?week=' + w);
      if (!b || typeof b !== 'object' || b.week !== w) throw new Error('board: answer for week ' + String(b && b.week) + ', not ' + w);
      models.set(w, modelOf(b));
    } catch (e) {
      if (!(e && (e.name === 'PlanError' || e._sessionGone))) _logErr(e, 'weekly natl v5: away board ' + w);
      st.failed.add(w);
    }
  }));
  if (seq !== _seq || !active() || _board !== board || _away !== st) return;
  st.nums = L().awayNumbers(m, models);
  st.pending = new Set();
  _awayFill();
}
function _awayFill() {
  for (const el of document.querySelectorAll('#content .wn5 .wn5-row.wn5-away[data-rt] .wn5-awno')) {
    const r = _rowOf(el.closest('.wn5-row').dataset.rt);
    if (r && r.away) el.outerHTML = _awayNoHTML(r);
  }
}
// 092: the VS legs of the board's stops, and the international's Veroia day of those VS, read beside the board
// (one GET, at most 500 ids: plan_vs_state's limit). It never holds the board back and never repaints it: the marks
// are filled in place (_vsMarkFill), so a menu or popover opened meanwhile stays (code review xhigh). The days of the
// last board are dropped at once (_vsRead 'loading'): a failed read leaves no old day standing beside a new board.
// Before 092 the answer has no cross_dock_date: no mark, as today.
function _vsDayKick(board, seq) {
  const idx = new Map();
  // a malformed board is WN5L.model's to refuse (the old board and its banner): nothing here may throw first
  const arr = (x) => (Array.isArray(x) ? x : []);
  for (const c of arr(board.cycles)) {
    // every stop with a VS leg; the mark is drawn only beside the stops the model calls Veroia (kath.veroia, end:
    // WN5L's hub rule), so no second hub test lives here
    for (const s of arr(c && c.stops)) {
      const ids = arr(s && s.legs).filter((l) => l && /^vs_/.test(String(l.kind || '')) && l.order_id != null).map((l) => Number(l.order_id));
      if (ids.length) idx.set(Number(s.stop_id), { day: s.stop_day || null, rt: Number(c.rt_id), orders: [...new Set(ids)] });
    }
  }
  _hubVs = idx;
  _vsDays = new Map();
  const ids = [...new Set([...idx.values()].flatMap((h) => h.orders))].slice(0, 500);
  if (!ids.length || typeof planFetch !== 'function') { _vsRead = 'ok'; _vsPending = null; return; }
  _vsRead = 'loading';
  _vsPending = planFetch('GET', '/plan/vs-state?order_ids=' + ids.join(',')).then((ans) => {
    if (seq !== _seq || !active()) return;
    const m = new Map();
    const day = (x) => (x ? String(x).slice(0, 10) : null);
    for (const id of ids) {
      const v = ans && ans[String(id)];
      if (v && typeof v === 'object' && Object.prototype.hasOwnProperty.call(v, 'cross_dock_date')) {
        m.set(id, { cd: day(v.cross_dock_date), first: day(v.first_hub_day), rts: new Set((Array.isArray(v.root_rts) ? v.root_rts : []).map(Number)) });
      }
    }
    _vsDays = m;
    _vsRead = 'ok';
    _vsMarkFill();
  }).catch((e) => {
    if (seq !== _seq) return;
    _vsRead = 'err';
    // logged once: planFetch logs a PlanError that is not a designed answer itself; a designed one and a fault of
    // this code are logged here (principle 1: the marks that are off are never off in silence)
    const pe = typeof PlanError === 'function' && e instanceof PlanError;
    const designed = pe && typeof PlanApi !== 'undefined' && PlanApi.isDesigned(e);
    if (!(e && e._sessionGone) && (!pe || designed)) _logErr(e, 'weekly natl v5: /plan/vs-state (Veroia day marks)');
  });
}
// The mark beside a hub stop whose VS the international has at Veroia on another day («VS Κυρ 1/11»); the whole
// sentence is in the title. Only on a truck that carries a WHOLE piece of the VS (root_rts of plan_vs_state): a part
// split at Veroia and loaded days later is there on purpose, never a mismatch; a truck «Ορισμός ημέρας» could not move
// (its stop ran, a rule of its own) is, whatever its day. Nothing when the days agree, or when the day was not read.
function _vsMarkText(stopId) {
  const h = _hubVs.get(Number(stopId));
  if (!h) return null;
  const days = [...new Set(h.orders.map((o) => _vsDays.get(o)).filter((v) => v && v.cd && v.cd !== h.day && v.rts && v.rts.has(h.rt))
    .map((v) => v.cd))].sort();
  return days.length ? days.map(_dl).join(', ') : null;
}
function _vsDayMark(stopId) {
  if (stopId == null || !_hubVs.has(Number(stopId))) return '';
  const id = _id(stopId);
  const txt = _vsMarkText(stopId);
  const h = _hubVs.get(Number(stopId));
  return txt ? `<span class="wn5-vsday" data-vsmark="${id}" title="${_esc('Η διεθνής έχει Βέροια ' + txt + ' · το φορτηγό ' + _dl(h.day))}">VS ${_esc(txt)}</span>`
    : `<span class="wn5-vsday" data-vsmark="${id}" hidden></span>`;
}
function _vsMarkFill() {
  for (const el of document.querySelectorAll('#content .wn5 [data-vsmark]')) {
    const txt = _vsMarkText(el.dataset.vsmark);
    const h = _hubVs.get(Number(el.dataset.vsmark));
    el.hidden = !txt;
    el.textContent = txt ? 'VS ' + txt : '';
    if (txt) el.title = 'Η διεθνής έχει Βέροια ' + txt + ' · το φορτηγό ' + _dl(h && h.day); else el.removeAttribute('title');
  }
}
// The international's Veroia day of a VS as the board read it (the leg form's «Ημέρα Βέροιας»): {cd, first, rts} (cd =
// orders.cross_dock_date, first = the first Veroia day of its trucks, rts = the cycles with a whole piece of it), null =
// the base answered without it (before
// 092), undefined = not read; vsDayRead() says why ('loading' | 'ok' | 'err')
function vsDayOf(orderId) { const k = Number(orderId); return _vsDays.has(k) ? _vsDays.get(k) : (_vsRead === 'ok' ? null : undefined); }
function vsDayRead() { return _vsRead; }
// The leg form re-reads the board when it opens (findAfterReuse), which starts a new read of the days: it waits for it,
// so its «Ημέρα Βέροιας» is never the day of before a save
function vsDaysSettled() { return _vsPending || Promise.resolve(); }
// Empty = the three lists that make rows came back empty (a malformed list is not «empty»: WN5L.model refuses it).
function _isEmpty(b) {
  const n = (k) => (Array.isArray(b[k]) ? b[k].length : 1);
  return n('cycles') === 0 && n('waiting') === 0 && n('hub') === 0;
}
// reason names the caller (a write, the user's «Ανανέωση», a reuse check) for the trace; the read is the same.
async function reload(reason) {
  // the user's ↻ also asks the catalogue and day L again, at once — day L beside the board read, not after it
  if (reason === 'user') { _idsForce = true; _cfgForce = true; _cfgKick(); }
  await render();
  const ok = _state === 'ok' || _state === 'empty';
  // a confirmed save whose read failed: the strip says the save happened and the rows are old (F11, principle 1)
  if (!ok && SAVE_RELOADS.includes(reason) && _state === 'err' && active()) { _stale = { at: new Date() }; paint(); }
  return ok ? _m : null;
}
// request_reused (F2 note 1): the first send WAS saved but no ids came back — read the board again and find it.
// pred receives the WHOLE re-read board JSON ({week, cycles, waiting, hub, notices}) and returns the found
// object or null: the callers (T17, T19, T20, T23, T25) know where their record lives; findAfterReuse((b) => b)
// is the one way to get a fresh board snapshot when a form, sheet or card opens.
async function findAfterReuse(pred) {
  await reload('reuse');
  if (!_board || _state === 'err' || typeof pred !== 'function') return null;
  return pred(_board) || null;
}
function snapshot() {
  return { state: _state, week: _sat, rows: document.querySelectorAll('#content .wn5 .wn5-row').length,
    writesClosed: !!_closed, lastErr: _lastErr ? String(_lastErr.message) : null };
}
// The last board JSON and the model painted from it, for wn5_actions.js / wn5_veroia.js: the ids an action
// needs (location_id, stop_id) live only in the JSON. Read-only by contract: a dialog snapshots what it shows.
function state() { return { board: _board, model: _m }; }
function markClosed(err) { _closed = { message: err && err.message ? String(err.message) : '' }; }
function _fallback() {
  try { if (typeof window.renderWeeklyNatl === 'function') return window.renderWeeklyNatl(); }
  catch (e) { _logErr(e, 'weekly natl v5: fallback to the old board'); }
}

// ═══ paint() ═══
function paint() {
  try { _paint(); return true; } catch (e) { _fail(e); return false; }
}
function _fail(e) {
  WN5._broken = true;   // sticky for the session
  try { _cleanup(); } catch (_) {}
  _logErr(e, 'weekly natl v5: paint failed — old board until reload');
  try { console.error('[weekly natl v5] paint failed:', e); } catch (_) {}
  if (_bannerShown) return;
  _bannerShown = true;
  // The old board repaints #content after its load, so the banner sits just ABOVE #content, once, and leaves with
  // the page (the router has no leave hook).
  try {
    const content = document.getElementById('content');
    if (!content || !content.parentNode) return;
    const b = document.createElement('div');
    b.className = 'wi4-banner';
    b.setAttribute('role', 'alert');
    b.textContent = 'Η νέα προβολή απέτυχε — δείχνουμε την παλιά μέχρι την επόμενη φόρτωση';
    content.parentNode.insertBefore(b, content);
    const gone = () => {
      if (!b.isConnected) return;
      if (typeof currentPage !== 'undefined' && currentPage !== 'weekly_natl') { b.remove(); return; }
      setTimeout(gone, 3000);
    };
    setTimeout(gone, 3000);
  } catch (_) { /* the old board is on screen either way */ }
}
function _modelOpts() {
  const hubId = typeof PlanIds !== 'undefined' && typeof PlanIds.hub === 'function' ? PlanIds.hub() : null;
  const mo = { today: _today() };
  if (hubId != null) mo.hubId = hubId;
  if (_idsOk && typeof PlanIds !== 'undefined' && typeof PlanIds.place === 'function') mo.place = (id) => PlanIds.place(id);
  const co = coordOf();
  if (co) mo.coord = co;
  return mo;
}
// After the reference data lands: paint again only when it changes what the board shows (a row becomes a local pickup,
// or the failure strip appears) and nothing is open on it — a paint closes the open menu / window (the form and compose
// rigs caught a «+» or a form closed under the user's click). Otherwise the next paint (every save, every week) has it.
function _refChanged() {
  if (!_m || document.querySelector('.wn5-dlg, .wi4-dlg[role="dialog"], .wn5-menu')) return false;
  if (_refErr) return !!_refHTML(_m);
  let m2 = null;
  try { m2 = L().model(_board, _modelOpts()); } catch (_) { return false; }
  const loc = (m) => m.days.flatMap((d) => d.rows).filter((r) => r.pickupLocal).map((r) => r.key).join();
  return loc(m2) !== loc(_m);
}
// The coordinates of a place by its /plan id, for WN5L.localPlace (owner 25/11, local pickups): /plan/lookups carries
// none, so the place's legacy id is looked up in the reference LOCATIONS (Latitude / Longitude, core/api.js
// preloadReferenceData). null while either catalogue is not loaded: then no row is a local pickup and _refHTML says why.
let _coordSrc = null, _coordMap = null;
function coordOf() {
  if (!_idsOk || typeof PlanIds === 'undefined' || typeof getRefLocations !== 'function') return null;
  const recs = typeof REF_DATA !== 'undefined' && REF_DATA._loaded ? getRefLocations() : null;
  if (!recs || !recs.length) return null;
  if (_coordSrc !== recs) {
    _coordSrc = recs;
    _coordMap = new Map();
    for (const r of recs) {
      const f = (r && r.fields) || {};
      const num = (v) => (v == null || v === '' ? NaN : Number(v));
      _coordMap.set(r.id, { lat: num(f.Latitude), lon: num(f.Longitude) });
    }
  }
  return (id) => { const p = PlanIds.place(id); return (p && _coordMap.get(p.legacy_id)) || null; };
}
// The model of a board JSON read by another page, with the board's own options (hub, today): «Παραγγελίες ›
// Εβδομάδα» numbers its nationals from it (WN5L.boardNumbers), so its rows and numbers are the board's, never a copy.
// Throws WN5L.ShapeError on a malformed board, as _paint does.
function modelOf(board) { return L().model(board, _modelOpts()); }
function _paint() {
  const content = document.getElementById('content');
  if (!content) throw new Error('#content missing');
  const lg = L();
  if (!lg) throw new Error('WN5L missing (core/wn5-logic.js)');
  // A board that cannot be drawn (WN5L.ShapeError) throws here: the old board, loudly — never half a v5 board.
  // The 072 board names no hub stop: the catalogue's hub id (PlanIds.hub(), T12) when it is loaded, else WN5L reads
  // it from base facts (Ε-27). A hub[] row is at Veroia either way (071 at_hub). Neither → WN5L.HUB_UNKNOWN in
  // m.errors, which _shapeHTML shows and _logShape logs once (Ε-44): never Veroia as an ordinary stop in silence.
  _m = _board ? lg.model(_board, _modelOpts()) : null;
  _closeMenu();
  // the page opened again (from another page, or back from the old board) is a week opening too (3a)
  if (!content.querySelector(':scope > .wn5')) _toToday = true;
  const anchor = _toToday || _focusAfter ? null : _anchorTake(content);
  _ptsAt.clear();
  content.innerHTML = _rootHTML();
  // the one listener of the board's actions lives on this root and dies with it at the next paint
  if (typeof WN5Act !== 'undefined') WN5Act.bind(document.querySelector('#content > .wn5'));
  document.body.classList.add('wn5-on');
  _topMount();
  _install();
  _logShape(_m);
  _buildIndex(_m);
  _legMark();   // F22: a leg read in flight keeps its mark on the repainted row
  _applySearch(false);
  _fitUpd();
  _fitAfterFonts();
  _layoutPts();
  _place(content, anchor);
  _rdFill();   // an open «Διαδρομή» follows the board just painted
}
// Where the board stands after a paint. A week just opened: the row an away row's «W45» pointed to, else today's
// day in the current week (3a: the days already passed took the top half of the screen), else the week's top. A
// repaint of the same week (a save, ↻, a re-read): the row under the pointer stays at the same height on screen — the
// dispatcher opened the wrong order because a save re-drew the board and the rows slid under the pointer (coordinator
// 1/11). Days are never folded for this (owner 12/10): only the scroll moves.
function _place(sc, anchor) {
  if (!_m) return;   // the board has not arrived: what is pending waits for the paint that has it
  if (_focusAfter) { const k = _focusAfter; _focusAfter = null; _toToday = false; if (focusRow(k)) return; }
  if (_toToday) { _toToday = false; _scrollToday(sc); return; }
  _anchorPut(sc, anchor);
}
function _scrollToday(sc) {
  const sec = _m.current ? sc.querySelector(':scope > .wn5 .wn5-day.today') : null;
  if (!sec) { sc.scrollTop = 0; return; }
  sc.scrollTop = 0;
  const y = sec.getBoundingClientRect().top - sc.getBoundingClientRect().top;
  // today already in the top half: the ΕΠΟΜΕΝΑ band above it stays in view
  if (y < sc.clientHeight / 2) return;
  const cols = sc.querySelector(':scope > .wn5 .wn5-cols');
  sc.scrollTop = y - (cols ? cols.getBoundingClientRect().height : 0);
}
// The element of the board under the pointer (else the first one visible) and its height on screen, before a repaint
// of the same week. By key, never by index: the rows are found again by what they are.
function _anchorTake(sc) {
  try {
    const root = sc.querySelector(':scope > .wn5');
    if (!root || root.dataset.week !== _sat) return null;
    const pick = (e) => {
      const day = e && e.closest ? e.closest('.wn5-dayh') : null;
      if (day && root.contains(day)) return { sel: `.wn5-day[data-date="${day.parentElement.dataset.date}"]`, el: day.parentElement };
      const k = e && e.closest ? e.closest('[data-key]') : null;
      return k && root.contains(k) ? { sel: `[data-key="${CSS.escape(k.getAttribute('data-key'))}"]`, el: k } : null;
    };
    let a = _ptr ? pick(document.elementFromPoint(_ptr.x, _ptr.y)) : null;
    if (!a) {
      const top = sc.getBoundingClientRect().top;
      const e = [...root.querySelectorAll('#wn5-rows [data-key]')].find((x) => x.getBoundingClientRect().bottom > top + 1);
      a = e ? pick(e) : null;
    }
    return a ? { sel: a.sel, top: a.el.getBoundingClientRect().top } : null;
  } catch (_) { return null; }
}
function _anchorPut(sc, a) {
  if (!a) return;
  const el = sc.querySelector(':scope > .wn5 ' + a.sel);
  if (!el) return;
  const d = el.getBoundingClientRect().top - a.top;
  if (Math.abs(d) >= 1) sc.scrollTop += d;
}
// Figma H1 «↻ Ενημερώθηκε …»: the word shows whenever it fits and goes first when it does not — before the bar's
// overflow cuts the time. Measured, not a breakpoint: the range («26 Σεπτεμβρίου – 2 Οκτωβρίου») and the sidebar
// (open or folded) change the room at the same window width.
function _fitUpd() {
  try {
    const b = _bar(), bl = b && b.querySelector('.wi4-bar-l');
    if (!bl) return;
    // Measured with the range whole (.wn5-fit): outside the measure the range may shrink, which would hide the need.
    bl.classList.add('wn5-fit');
    bl.classList.remove('wn5-upd-short', 'wn5-rg-short');
    if (bl.scrollWidth > bl.clientWidth + 1) bl.classList.add('wn5-upd-short');
    // whole-frame r2 (2120:7829): the range is drawn whole. A range across two months that still has no room once the
    // word has gone takes the short months («26 Σεπ – 2 Οκτ»); the long form stays in its title.
    if (bl.scrollWidth > bl.clientWidth + 1) bl.classList.add('wn5-rg-short');
    bl.classList.remove('wn5-fit');
  } catch (_) { /* the word stays; the range gives way by its ellipsis */ }
}
// The measure at paint ran with whatever font was there: the web fonts (and their Greek subsets, fetched only when
// Greek text appears) swap in later and widen the bar's words without changing #content's size, so the
// ResizeObserver never fires and the range got the ellipsis while «Ενημερώθηκε» stayed. Measured again when they land.
function _fitAfterFonts() {
  // the webfonts move the columns: the points measure again (_layoutPts)
  try { if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => { if (active()) { _fitUpd(); _layoutPts(); } }); } catch (_) {}
}
function _today() { return typeof localToday === 'function' ? localToday() : ''; }
// The day words come from ONE place (core/wi4-logic.js dayLabel): «Τρί 13/10» / «Τρί».
const _dl = (d) => (d && typeof WI4 !== 'undefined' ? WI4.dayLabel(d) : d || '—');
const _dow = (d) => _dl(d).split(' ')[0];
// F1/F4 (owner 28/10, 080): pallets not known yet read «;π», a sum with unknown pieces «12+;π» (WN5L.palText: one
// text for every v5 screen), never 0π
const _pal = (n, unknown) => WN5L.palText(n, unknown) + 'π';
// A point's pallets, one number per order when it has several (WN5L parts, wave 2c): «15 + 18π», never «33π» alone
const _ptPal = (p) => (Array.isArray(p.parts) && p.parts.length > 1 ? p.parts.map((n) => WN5L.palText(n, 0)).join(' + ') + 'π' : _pal(p.pallets, p.palUnknown));
function _chipCls(day, today) { return !day || !today ? 'next' : day === today ? 'today' : day < today ? 'past' : 'next'; }
function _rowOf(rtId) {
  if (!_m) return null;
  const id = Number(rtId);
  for (const d of _m.days) for (const r of d.rows) if (r.rtId === id) return r;
  return null;
}
function _cycleOf(rtId) { return _board ? _board.cycles.find((c) => c.rt_id === Number(rtId)) || null : null; }

// ═══ Root, bar, states ═══
function _rootHTML() {
  // While loading, or when the read failed with nothing before it, the days come from an empty board of the week:
  // the counters say «…» / «—» (known = false), never «καμία φόρτωση» or 0 (Δ12 πλακ. 2–3).
  const m = _m || L().model({ week: _sat, cycles: [], waiting: [], hub: [], notices: [] }, { today: _today() });
  const known = !!_m;
  return `<div class="wi4 wn5" data-week="${_esc(_sat)}" data-state="${_esc(_state)}"${_stale && _state === 'err' ? ' data-stale="1"' : ''}>`
    + _barHTML() + _errHTML() + (known ? _idsHTML() + _refHTML(m) + _shapeHTML(m) : '') + _boardHTML(m, known) + '</div>';
}
function _barHTML() {
  const w = Number(window.WNATL && window.WNATL.week);
  // «Ενημερώθηκε» is a word that gives way when the bar has no room for it (_fitUpd); the time stays. The time, not
  // «μόλις τώρα» (Figma): no timer refreshes the words, and «μόλις τώρα» would still say so an hour later.
  const upd = _state === 'loading' ? _esc('Διαβάζει…') : _okAt ? `<span class="wn5-upd-w">Ενημερώθηκε </span>${_hhmm(_okAt)}` : '—';
  return '<div class="wi4-bar wn5-bar"><div class="wi4-bar-l"><span class="wi4-title">Εβδομαδιαίο Εθνικών</span>'
    + `<span class="wi4-range" title="${_esc(_rangeText(_sat))}"><span class="wn5-rg-l">${_esc(_rangeText(_sat))}</span><span class="wn5-rg-s">${_esc(_rangeText(_sat, true))}</span></span>`
    + `<button type="button" class="wn5-upd" data-act="reload" title="Ανανέωση" onclick="WN5.reload('user')"><span class="wn5-ico-re" aria-hidden="true">↻</span> ${upd}</button></div>`
    + `<nav class="wi4-tabs" aria-label="Εβδομάδες">${_tabsHTML(w)}</nav>`
    + '<div class="wi4-bar-r">'
    // F25: day L was read before and could not be read again — the board says which day it still uses
    + _recheckNoteHTML()
    // Q-10: the old view only for a week before day L; from L on it is not offered, and a stored choice says why.
    // 3c (coordinator 1/11): a week before L says so in the middle of the board, with the button (_preLHTML), not here —
    // the line and the button came and went with the week and moved «+ Νέα παραγγελία». Whatever the bar says goes
    // BEFORE that button, so the button keeps the bar's right edge in every week.
    + (_afterL(_sat)
      ? (_ls('tms_wn5') === '0' ? `<span class="wi4-range" data-old-view="closed">Η παλιά προβολή υπάρχει μόνο για εβδομάδες πριν από ${_esc(_dm(_cfg.cutoverDay))}</span>` : '')
      : _preL(_sat) ? ''
        : (_cfg && _cfg.state === 'unknown' ? '<span class="wi4-range" data-old-view="unknown">Η ημέρα μετάβασης δεν διαβάστηκε</span>' : '')
          + _oldBtnHTML())
    // Figma 7745 / H1 right group: «Προβολή ▾» · «Σάρωση» · «+ Νέα παραγγελία». «Προβολή ▾» and «Σάρωση» wait for
    // Φ4β (Ε-42, Ε-38): the scan creates an order of the OLD model, which this board never shows (principle 1).
    // «+ Νέα παραγγελία» comes with the v5 form (T20): never a button that opens nothing, never the old form here.
    + (typeof WN5Form !== 'undefined' && typeof OrdersCommon !== 'undefined' && OrdersCommon.newOrderButton
      ? OrdersCommon.newOrderButton('WN5Form.openOrder({})', '+ Νέα παραγγελία', 'Νέα εθνική παραγγελία v5 — χωρίς έξοδο από το εβδομαδιαίο') : '')
    + '</div></div>';
}
const _oldBtnHTML = () => '<button type="button" class="wi4-btn sm" title="Το παλιό Εβδομαδιαίο Εθνικών" onclick="WN5._switch(\'0\')">Παλιά προβολή</button>';
// a week before day L lives in the old model (074 ran, the week's Saturday is earlier)
function _preL(sat) { return !!_cfg && _cfg.state === 'after' && !!_cfg.cutoverDay && typeof sat === 'string' && sat < _cfg.cutoverDay; }
// 3c: one quiet line in the middle of the board, where its national work is and the way to it — never seven empty
// «καμία φόρτωση» days, which read as «nothing was planned that week»
function _preLHTML() {
  return `<div class="wn5-prel" role="status"><span data-old-view="before">Εβδομάδα πριν από ${_esc(_dm(_cfg.cutoverDay))}: τα εθνικά της είναι στην παλιά προβολή</span>${_oldBtnHTML()}</div>`;
}
// The strip stands still (coordinator 1/11, 1c): it was the seven weeks around the one on screen, so every click
// re-drew it one place over and the week just pressed slid away under the pointer, and «Σήμερα» came and went (the
// tabs are centred in the bar, so its width moved them too). Now the seven weeks start two before the current one and
// move only when the week on screen leaves them, by as little as it takes; «Σήμερα» is always there, inert on the
// current week.
function _tabsFrom(w, cur) {
  if (!Number.isInteger(_tabFrom)) _tabFrom = (Number.isInteger(cur) ? cur : w) - 2;
  if (w < _tabFrom) _tabFrom = w;
  else if (w > _tabFrom + 6) _tabFrom = w - 6;
  return _tabFrom;
}
// The real number of week n (n counted in today's week-year, may be 54 or 0): «W2», never «W54».
function _wkNo(n) { return typeof TmsWeek !== 'undefined' ? TmsWeek.norm(n).week : n; }
function _tabsHTML(w) {
  if (!Number.isInteger(w)) return '';
  const cur = typeof TmsWeek !== 'undefined' ? TmsWeek.current() : null;
  const from = _tabsFrom(w, cur);
  let h = `<button type="button" class="wi4-tab" aria-label="Προηγούμενη εβδομάδα" onclick="WN5._week(${w - 1})">‹</button>`;
  for (let n = from; n <= from + 6; n++) {
    const q = _waitOf(n - w);
    h += `<button type="button" class="wi4-tab${n === w ? ' on' : ''}" data-w="${n}" onclick="WN5._week(${n})"${q ? ` title="${q} ${q === 1 ? 'παραγγελία' : 'παραγγελίες'} χωρίς φορτηγό"` : ''}>W${_wkNo(n)}${n === cur ? '<span class="wi4-tab-cur" aria-hidden="true"></span>' : ''}${q ? `<span class="wn5-tab-n">${q}</span>` : ''}</button>`;
  }
  h += `<button type="button" class="wi4-tab" aria-label="Επόμενη εβδομάδα" onclick="WN5._week(${w + 1})">›</button>`;
  if (Number.isInteger(cur)) h += `<button type="button" class="wi4-tab wn5-tab-today" data-today="1"${cur === w ? ' disabled aria-disabled="true"' : ''} onclick="WN5._week(${cur}, true)">Σήμερα</button>`;
  return h;
}
// A-3 (087, Figma A-3 «W43 ①»): the orders without a truck of the tab d weeks from the loaded one, as the base counts
// them (waiting_weeks: the rows of ΠΡΟΣ ΑΝΑΘΕΣΗ by their ready week). 0 before 087 or before the first read: no badge.
let _wwLast = null;      // the last board's waiting_weeks: shown while the next week loads, so a click does not
                         // empty and refill the badges and shift the centred strip twice (1c; code review high, 1/11)
function _waitOf(d) {
  // the board of the week on screen; while another week LOADS, the last one's counts (they name absolute weeks, a week
  // outside its window shows none until the new board lands); none while a read stands failed. The last counts may
  // be from an older board than the one before (a failed read in between): they last only until the new board lands
  const own = _m && _m.week === _sat && Array.isArray(_m.waitingWeeks) ? _m.waitingWeeks : null;
  if (own) _wwLast = own;
  const ww = own || (_state === 'loading' ? _wwLast : null);
  if (!ww || !DAY_RE.test(String(_sat || ''))) return 0;
  const [y, mo, da] = _sat.split('-').map(Number);
  const sat = new Date(Date.UTC(y, mo - 1, da + 7 * d)).toISOString().slice(0, 10);
  const x = ww.find((e) => e.week === sat);
  return x && x.orders > 0 ? x.orders : 0;
}
// «10–16 Οκτωβρίου», or «26 Σεπτεμβρίου – 2 Οκτωβρίου» across a month; short: «10–16 Οκτ», «26 Σεπ – 2 Οκτ».
function _rangeText(sat, short) {
  if (!DAY_RE.test(String(sat || ''))) return '';
  const [y, m, d] = sat.split('-').map(Number);
  const a = new Date(Date.UTC(y, m - 1, d)), b = new Date(Date.UTC(y, m - 1, d + 6));
  const M = short ? MONTH_SHORT : MONTH_GEN;
  return a.getUTCMonth() === b.getUTCMonth()
    ? `${a.getUTCDate()}–${b.getUTCDate()} ${M[b.getUTCMonth()]}`
    : `${a.getUTCDate()} ${M[a.getUTCMonth()]} – ${b.getUTCDate()} ${M[b.getUTCMonth()]}`;
}
function _hhmm(d) { return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; }
// Δ12 πλακ. 3: the Worker's message as it came, what it does NOT mean, and the one way on — a press, never a timer.
function _errHTML() {
  if (_state !== 'err' || !_lastErr) return '';
  // F11: the save is done, only the read after it failed — never «ΣΦΑΛΜΑ» alone, which reads as «not saved»
  if (_stale) {
    return `<div class="wn5-strip" data-kind="stale" data-stale="1" role="alert"><b>ΑΠΟΘΗΚΕΥΤΗΚΕ · Ο ΠΙΝΑΚΑΣ ΔΕΝ ΑΝΑΝΕΩΘΗΚΕ</b>`
      + `<span>Η αλλαγή γράφτηκε (${_hhmm(_stale.at)}), αλλά η ανάγνωση μετά απέτυχε: ${_esc(_lastErr.message)}</span>`
      + '<span class="wn5-strip-sub">Οι σειρές δείχνουν την κατάσταση ΠΡΙΝ από την αλλαγή — μην την ξανακάνεις· πάτα Ανανέωση</span>'
      + '<button type="button" class="wi4-link wn5-strip-act" data-act="reload" onclick="WN5.reload(\'user\')">Ανανέωση <span class="wn5-ico-re" aria-hidden="true">↻</span></button></div>';
  }
  const last = _okAt ? ` · Τελευταία πλήρης ${_hhmm(_okAt)}` : '';
  return `<div class="wn5-strip" data-kind="${_esc(_lastErr.kind || 'failed')}" role="alert"><b>ΣΦΑΛΜΑ</b><span>${_esc(_lastErr.message)}</span>`
    + `<span class="wn5-strip-sub">${_board ? 'Ό,τι ήρθε πριν μένει στην οθόνη' : 'Η εβδομάδα δεν διαβάστηκε — δεν σημαίνει ότι είναι άδεια'}${last}</span>`
    + '<button type="button" class="wi4-link wn5-strip-act" data-act="reload" onclick="WN5.reload(\'user\')">Ανανέωση <span class="wn5-ico-re" aria-hidden="true">↻</span></button></div>';
}
// The catalogue of places did not load: the rows still paint, their places read «—», and this strip says why (the
// Worker's message as it came). planFetch / PlanIds already logged what is not a designed answer.
function _idsHTML() {
  if (!_idsErr) return '';
  return `<div class="wn5-strip" data-kind="client" data-ids="failed" role="alert"><b>ΟΝΟΜΑΤΑ ΤΟΠΩΝ</b><span>Οι κατάλογοι τόπων δεν φορτώθηκαν — οι τόποι δείχνουν «—»: ${_esc(_idsErr.message || '')}</span>`
    + '<button type="button" class="wi4-link wn5-strip-act" data-act="reload" onclick="WN5.reload(\'user\')">Ανανέωση <span class="wn5-ico-re" aria-hidden="true">↻</span></button></div>';
}
// The reference LOCATIONS did not load (owner 25/11): the local pickups cannot be told by distance, so every waiting
// VS export stays ΠΡΟΣ ΑΝΑΘΕΣΗ and this strip says why — only on a week that has such a load.
function _refHTML(m) {
  if (!_refErr || !m || !m.days.some((d) => d.rows.some((r) => r.kind === 'unassigned' && r.vsExport))) return '';
  return `<div class="wn5-strip" data-kind="client" data-ref="failed" role="alert"><b>ΤΟΠΙΚΕΣ ΠΑΡΑΛΑΒΕΣ</b><span>Οι συντεταγμένες των τόπων δεν φορτώθηκαν — οι τοπικές παραλαβές μετριούνται ως ΠΡΟΣ ΑΝΑΘΕΣΗ: ${_esc(_refErr.message || '')}</span>`
    + '<button type="button" class="wi4-link wn5-strip-act" data-act="reload" onclick="WN5.reload(\'user\')">Ανανέωση <span class="wn5-ico-re" aria-hidden="true">↻</span></button></div>';
}
// A part of the board WN5L could not place (a stop with an unknown side, two hubs): said on screen and logged once
// per distinct line — never dropped in silence (principle 1).
function _shapeHTML(m) {
  if (!m.errors.length) return '';
  return `<div class="wn5-strip" data-kind="client" role="alert"><b>ΔΕΔΟΜΕΝΑ ΠΟΥ ΔΕΝ ΣΧΕΔΙΑΣΤΗΚΑΝ</b><span>${_esc(m.errors.join(' · '))}</span></div>`;
}
function _logShape(m) {
  if (!m) return;
  for (const line of m.errors) {
    if (_errLogged.has(line)) continue;
    _errLogged.add(line);
    _logErr(new Error(line), 'weekly natl v5: board shape');
  }
}

// ═══ Board body ═══
function _boardHTML(m, known) {
  // the row numbers: WN5L.boardNumbers, the one count «Παραγγελίες › Εβδομάδα» shows too (owner 2/11)
  const no = L().boardNumbers(m);
  // 3c: a week before day L. Empty (as it always is: its national work is in the old model) = the one line instead of
  // the board; with rows (a v5 load dated before L) the rows are drawn under it, never hidden.
  const preL = known && _preL(m.week);
  // every row counts here, the local pickups too: they are drawn in «ΤΟΠΙΚΑ» below, which this early return would skip
  if (preL && !m.days.some((d) => d.rows.length)) return _preLHTML();
  return (preL ? _preLHTML() : '') + _qbandHTML(m, known)
    // Δ12 2069:10269 (fidelity T7 r1): the no-match words are a strip of their own under the band, not text inside it.
    + '<div id="wn5-snone" class="wn5-snone" role="status" hidden></div>'
    // Δ12 (empty / loading / error frames): no column heads over a board with no row — they head nothing.
    + (m.days.some((d) => _tableRows(d).length) ? _colsHTML() : '')
    + `<div id="wn5-rows">${m.days.map((d) => _dayHTML(d, m, known, no)).join('')}</div>`
    + (known ? _localsHTML(m) : '');
}
// «ΤΟΠΙΚΑ» under the board (owner 8/11, Figma 2607:8131 approved; the v4 board's «ΤΟΠΙΚΕΣ» section back): one line per
// day of the week, one local driver per line, his moves ①② in time order — Φόρτωση (a local loading) or Παράδοση
// (✈ «Παράδοση με τοπικό», a vehicle change). The words are WN5L.localPanel's. Only the days with a move are drawn
// (owner 8/12/2026, «να χωράνε περισσότερες γραμμές»: seven «κανένας τοπικός» lines took a screen's worth of height);
// a week with none says so on one line. A move's button acts on THAT move: «Ακύρωση» of a loading
// (the T17 cancel), «Άνοιγμα» of a delivery (the cycle card where the change lives).
function _localsHTML(m) {
  if (!m || !m.week) return '';
  const days = [];
  for (let i = 0; i < 7; i++) days.push(_addDay(m.week, i));
  const byDay = new Map(L().localPanel(m).map((x) => [x.day, x]));
  const n = [...byDay.values()].filter((x) => days.includes(x.day)).reduce((a, x) => a + x.drivers.reduce((b, g) => b + g.moves.length, 0), 0);
  // ①…⑳, then the plain number: 25 old local pickups of W50 (9/12) under one group read ⑳ five times (ux-audit 9/12)
  const circ = (i) => (i < 20 ? String.fromCharCode(0x2460 + i) : String(i + 1));
  // one local move (a loading, a delivery, a local load of the board) or a local pickup (owner 9/12, _locPickHTML)
  const mvHTML = (mv, i, day) => (mv.kind === 'pickup' ? _locPickHTML(mv, circ(i), day)
    : `<span class="wn5-loc-mv${mv.dim ? ' wn5-dim' : ''}"${mv.kind === 'board' ? ` data-lb="${_id(mv.rtId)}"` : ''}><b class="wn5-loc-n">${circ(i)}</b>`
        + `<span class="wn5-loc-k ${mv.kind}">${mv.kind === 'load' ? 'Φόρτωση' : mv.kind === 'board' ? 'Φορτίο' : 'Παράδοση'}</span>`
        + `<span class="wn5-loc-w">${_esc([mv.at, mv.what].filter(Boolean).join(' · '))}</span>`
        // 127: what needs doing on a local load is a «!» whose words are on hover (owner 14/11: no explanations on screen);
        // it takes focus, so the words reach the keyboard too (ux-review 6/12)
        + (mv.warn ? `<span class="wn5-loc-bang" role="img" tabindex="0" title="${_esc(mv.warn)}" aria-label="${_esc(mv.warn)}">!</span>` : '')
        + `<span class="wn5-loc-y">${_esc([mv.side ? (mv.side === 'ANODOS' ? 'άνοδος' : 'κάθοδος') : '', mv.why].filter(Boolean).join(' · '))}</span>`
        + (mv.kind === 'load' ? `<button type="button" class="wi4-link" data-act="local-cancel" data-lm="${_id(mv.id)}">Ακύρωση</button>`
          // 127 (owner 6/12): a local load of the board gets its local driver here, never a truck. «Σε μακρινό» takes
          // «Τοπικό» off from here too, without going back to the board - the same function of the base as the board's untick
          : mv.kind === 'board' ? `<button type="button" class="wi4-link" data-act="local-board" data-rt="${_id(mv.rtId)}" data-side="${_esc(mv.side)}">${mv.assigned ? 'Αλλαγή' : 'Ανάθεση'}</button>`
            + (mv.assigned ? `<button type="button" class="wi4-link" data-act="local-board-cancel" data-rt="${_id(mv.rtId)}" data-side="${_esc(mv.side)}">Ακύρωση</button>` : '')
            + `<button type="button" class="wi4-link" data-act="local-board-off" data-rt="${_id(mv.rtId)}" data-side="${_esc(mv.side)}">Σε μακρινό</button>`
          : `<button type="button" class="wi4-link" onclick="WN5Hand.cycleCard(${_id(mv.rtId)})">Άνοιγμα</button>`)
        + '</span>');
  const whoHTML = (g) => `<span class="wn5-loc-who"><span class="wi4-l1">${_esc(g.driver)}</span><span class="wi4-l2">${_esc(g.vehicle ? g.vehicle + ' · τοπικός' : g.moves.every((mv) => (mv.kind === 'board' && !mv.assigned) || mv.kind === 'pickup') ? 'προς ανάθεση' : 'τοπικός')}</span></span>`;
  const blank = '<span class="wn5-loc-day"></span>';
  const dayHTML = (day) => {
    const x = byDay.get(day);
    const head = `<span class="wn5-loc-day${x ? ' on' : ''}">${_esc(_dl(day))}</span>`;
    if (!x) return `<div class="wn5-loc-row wn5-loc-empty">${head}<span class="wn5-loc-none">κανένας τοπικός</span></div>`;
    // owner 9/12: the local pickups older than the week (carried to its first day) fold into «παλιά αιτήματα · N» as they
    // did among the rows (owner 25/11: folded, never hidden; the same open state, a search opens it). Live W50 9/12:
    // 25 of the 30 pickups were old - unfolded they took the whole panel.
    const isOld = (mv) => mv.kind === 'pickup' && !!mv.old;
    const groups = x.drivers.map((g) => Object.assign({}, g, { moves: g.moves.filter((mv) => !isOld(mv)) })).filter((g) => g.moves.length);
    const old = x.drivers.flatMap((g) => g.moves.filter(isOld));
    return groups.map((g, gi) => `<div class="wn5-loc-row">${gi ? blank : head}${whoHTML(g)}`
        + '<span class="wn5-loc-moves">' + g.moves.map((mv, i) => mvHTML(mv, i, day)).join('') + '</span></div>').join('')
      + (old.length ? `<details class="wn5-loc-old"${_oldOpen ? ' open' : ''} ontoggle="WN5._oldTog(this.open)">`
        + `<summary class="wn5-loc-row">${groups.length ? blank : head}<span class="wn5-loc-none wn5-loc-oldh">παλιά αιτήματα · ${old.length}</span></summary>`
        + `<div class="wn5-loc-row">${blank}${whoHTML({ driver: 'χωρίς τοπικό οδηγό', vehicle: null, moves: old })}`
        + '<span class="wn5-loc-moves">' + old.map((mv, i) => mvHTML(mv, i, day)).join('') + '</span></div></details>' : '');
  };
  return `<details class="wn5-locals" open><summary><span class="wn5-loc-h">ΤΟΠΙΚΑ</span><span class="wn5-loc-sub">οδηγός × ημέρα · ${n} ${n === 1 ? 'κίνηση' : 'κινήσεις'}`
    + (typeof TmsWeek !== 'undefined' && TmsWeek.numOf(m.week) ? ' · W' + _esc(String(TmsWeek.numOf(m.week))) : '')
    // owner 14/11: no explanations on screen - the rule for a move of another week's trip is a «!» with its words on hover;
    // inside <summary>, so a click on it must not fold the panel (ux-review 8/12)
    + '</span><span class="wn5-loc-bang" role="img" tabindex="0" onclick="event.preventDefault()" title="Κίνηση για δρομολόγιο άλλης εβδομάδας: στην εβδομάδα εκείνη" aria-label="Κίνηση για δρομολόγιο άλλης εβδομάδας: στην εβδομάδα εκείνη">!</span></summary>'
    + (days.some((d) => byDay.has(d)) ? days.filter((d) => byDay.has(d)).map(dayHTML).join('')
      : '<div class="wn5-loc-row wn5-loc-empty wn5-loc-wk"><span class="wn5-loc-none">κανένας τοπικός αυτή την εβδομάδα</span></div>')
    + '</details>';
}
// A local pickup in «ΤΟΠΙΚΑ» (owner 9/12): the waiting row it was, in the panel's words. It keeps everything the row had:
// the piece (data-piece: «Ανάθεση», «Στον πίνακα φορτίων», «⋯ Σπάσε» and the drag onto a truck read it, as on a row), its
// key for the search (data-qi), the late mark, an old request's own day, the references in title. «Ανάθεση» opens the
// row's assignment window: a pickup has no RT, so it takes a vehicle there if one is needed (owner 25/11).
function _locPickHTML(mv, n, day) {
  const r = mv.row;
  // «VS άνοδος» is every pickup by definition: in title, not on each of 30 lines (ux-review 9/12)
  const title = [(r.refs || []).join(', '), mv.why].filter(Boolean).join(' → ') + ' · VS άνοδος, παραγγελία του Εβδομαδιαίου Διεθνών';
  return `<span class="wn5-loc-mv wn5-loc-pick" data-piece="${_id(mv.pieceId)}" data-qi="${_esc(mv.key)}" data-key="${_esc(mv.key)}" data-date="${_esc(day)}" draggable="true">`
    + `<b class="wn5-loc-n">${n}</b><span class="wn5-loc-k pickup">Παραλαβή</span>`
    + `<span class="wn5-loc-w" title="${_esc(title)}">${_esc([mv.at, mv.what].filter(Boolean).join(' · '))}</span>`
    + (mv.late ? '<span class="wn5-late-w">αργό</span>' : '')
    // what the row said too: the temperature of its loads and its day at Veroia (the ΑΝΟΔΟΣ delivery box)
    + `<span class="wn5-loc-y">${_esc([mv.why, _tempTxt({ temps: [...new Set(r.anod.from.flatMap((p) => p.temps || []))] }),
      r.anod.toDay ? 'Βέροια ' + _dl(r.anod.toDay) : '', mv.old ? 'από ' + _dl(mv.old) : ''].filter(Boolean).join(' · '))}</span>`
    + '<button type="button" class="wi4-link" data-act="assign" title="Ανάθεση οχήματος, αν χρειαστεί">Ανάθεση</button>'
    + _waitTailHTML(r) + '</span>';
}
function _addDay(ymd, n) { const [y, mo, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, mo - 1, d + n)).toISOString().slice(0, 10); }
function _qbandHTML(m, known) {
  const search = _searchHTML(known);
  if (!known) return `<div class="wi4-q wn5-q">${search}<div class="wi4-q-hd"><span>ΕΠΟΜΕΝΑ · ${_state === 'loading' ? '…' : '—'}</span></div></div>`;
  // owner 25/11: «ΕΠΟΜΕΝΑ · N» is the week's own; the requests older than the week are one line beside it,
  // «παλιά αιτήματα · N ▾», whose cards open in place (never hidden, owner 15/11)
  const qOld = m.queue.filter((it) => it.old);
  const q = m.queue.filter((it) => !it.old);
  // what the count leaves out is said beside it (owner rule 15/11): the local pickups shown this week. Since owner 9/12
  // they stand in «ΤΟΠΙΚΑ» under the board, a screen away: the count takes you there (_toLocals)
  const nLoc = m.days.reduce((a, d) => a + d.rows.filter((r) => _isPickup(r) && r.vs).length, 0);
  const locTxt = nLoc ? `<button type="button" class="wi4-link wn5-q-old wn5-q-loc" data-q-loc="${nLoc}" title="Στα ΤΟΠΙΚΑ, κάτω από τον πίνακα" onclick="WN5._toLocals()">τοπικές παραλαβές · ${nLoc}</button>` : '';
  // owner 8/12: what was sent to the load board leaves the rows; how many, said here (principle 1) - they come back as
  // a load without a truck once the board makes them one, or as rows if they are taken off the board
  const nBoard = Number(m.onBoard) || 0;
  const boardTxt = nBoard ? `<span class="wn5-q-old wn5-q-board" data-q-board="${nBoard}" title="Στάλθηκαν στον πίνακα φορτίων. Ξαναφαίνονται εδώ όταν γίνουν φορτίο.">στον πίνακα · ${nBoard}</span>` : '';
  // owner 8/12 (graphics): the side counts and the load board's door stand at the band's right end, on its one line -
  // stacked under «ΕΠΟΜΕΝΑ» they made the band 63px, and the door alone took a 36px band of its own
  const door = typeof WN5Loads !== 'undefined' && WN5Loads.on() ? WN5Loads.doorHTML(m) : '';
  const oldBtn = locTxt + boardTxt + (qOld.length ? `<button type="button" class="wi4-link wn5-q-old" data-q-old="${qOld.length}" aria-expanded="${_qOld}" onclick="WN5._qOldTog()">παλιά αιτήματα · ${qOld.length} ${_qOld ? '▴' : '▾'}</button>` : '');
  const oldCards = _qOld && qOld.length ? `<div class="wn5-qcards wn5-qcards-old">${qOld.map((it) => _qcardHTML(it, m)).join('')}</div>` : '';
  const side = oldBtn || door ? `<span class="wn5-q-side">${oldBtn}${door}</span>` : '';
  if (!q.length) return `<div class="wi4-q wn5-q">${search}<div class="wi4-q-hd"><span>ΕΠΟΜΕΝΑ · <span class="wn5-lc">κανένα</span></span></div>${side}${oldCards}</div>`;
  // Three cards at 1920 (Figma 2011:7745 / H1). At ≤1600 three cards of ~350px cut the client and its «+N» away
  // (fidelity T5 r2), so two show and «Όλα 3 ▾» — Figma's own link at the end of the band — opens the rest. The same
  // query and the same one repaint on crossing 1600 as the stops (_visPts).
  const max = _visPts() === 1 ? 2 : 3;
  const shown = _qAll ? q : q.slice(0, max);
  // A card is one VS order (the base assigns an order whole), its pieces are the board's points.
  const nVs = String(q.length);
  const more = q.length > max ? `<button type="button" class="wi4-link wi4-q-all" onclick="WN5._qMore()">${_qAll ? 'Λιγότερα ▴' : `Όλες οι ${q.length} ▾`}</button>` : '';
  // Owner 31/10 (no «κομμάτι» on the board): the count is the VS orders, as the cards; their pieces are on the rows.
  return `<div class="wi4-q wn5-q">${search}<div class="wi4-q-hd"><span>ΕΠΟΜΕΝΑ · ${nVs}</span><span class="wi4-q-n">${_esc(_qSub(q, m.today))}</span></div>`
    + `<div class="wn5-qcards">${shown.map((it) => _qcardHTML(it, m)).join('')}</div>${more}${side}${oldCards}</div>`;
}
// «2 VS από Δευ · 1 Παρ» (Figma 2011:7745): how many of the queue fall on each day; «VS» once, on the first.
function _qSub(q, today) {
  const by = new Map();
  for (const it of q) by.set(it.day, (by.get(it.day) || 0) + 1);
  // «από» on the first day (Figma 2011:7745 «2 VS από Δευ · 1 Παρ»), never before «σήμερα».
  return [...by.entries()].map(([d, n], i) => `${n}${i ? '' : ' VS'} ${d && d === today ? 'σήμερα' : (i ? '' : 'από ') + _dow(d)}`).join(' · ');
}
// «VS-118 → Rentis +2» (Figma 2011:7745): the first destination and how many more, so the 28px card is never cut
// mid-name; the whole line stays in title (with the client). The places come from the catalogue (live fix 1, 28/10)
// and the client is off the board (owner 28/10, as the rows): a ΚΑΘΟΔΟΣ VS names where it goes, an ΑΝΟΔΟΣ one where it
// loads («←»). The reason stands where Figma has «φτάνει 14:00» (no arrival on the board) — never an invented hour.
function _qcardHTML(it, m) {
  const today = m.today;
  // 2g (coordinator 1/11): no «χωρίς φορτηγό» (every card is one) and no red rail on every card: a late one says
  // «αργό», once
  const late = it.reason === 'late';
  let row = null;
  for (const d of m.days) for (const r of d.rows) if (!row && r.kind === 'unassigned' && r.pieceIds[0] === it.pieceId) row = r;
  const anod = !!(row && !row.kath && row.anod);
  const pts = row ? (anod ? row.anod.from : (row.kath ? row.kath.to : [])) : [];
  const pl = [...new Set(pts.map((p) => p.name))];
  // Three spans (fidelity T5 r2): at 1440 the card is ~350px and the place is what gives way — the code and «+N»
  // stay whole, so «+2» is never cut away with the name (the whole line is in title).
  // a VS without a reference starts at its arrow (Figma audit B-11): a «—» before it read as a missing place
  // the place, never the VS reference list («2087, 1839, 2103, …» read as a code, 2g); the references stay in title
  const named = pl.filter((x) => x && x !== '—');
  const short = `<span class="wn5-qc-k">${anod ? '←' : '→'}</span><span class="wn5-qc-cl">${_esc(named[0] || it.code || 'VS')}</span>`
    + (named.length > 1 ? `<span class="wn5-qc-n">+${named.length - 1}</span>` : '');
  return `<div class="wi4-qcard wn5-qcard" data-piece="${_id(it.pieceId)}">`
    + `<span class="wi4-dc ${_chipCls(it.day, today)}">${_esc(_dl(it.day))}</span>`
    + `<span class="wi4-qcard-t"><span class="wi4-l1 wn5-qc-l1" title="${_esc(it.title)}">${short}</span><span class="wi4-l2">${_esc(_pal(it.pallets, it.palUnknown))}${late ? ' · <span class="wn5-late-w">αργό</span>' : ''}</span></span>`
    + '<button type="button" class="wi4-btn sm" data-act="assign">Ανάθεση</button></div>';
}
function _qOldTog() {
  _qOld = !_qOld;
  const q = document.querySelector('#content .wn5 .wn5-q');
  if (q && _m) q.outerHTML = _qbandHTML(_m, true);
}
function _qMore() {
  _qAll = !_qAll;
  const q = document.querySelector('#content .wn5 .wn5-q');
  if (q && _m) q.outerHTML = _qbandHTML(_m, true);
}
// Column heads of Figma H1 2120:7738: «ΑΝΑΘΕΣΗ» alone (owner 25/10), no Veroia-time column anywhere.
function _colsHTML() {
  // Owner 31/10: the column names only — no «N κύκλοι» counts, no «ανά ημέρα φόρτωσης Βέροιας» note (a professional
  // board does not count «cycles»; the rows are what is counted).
  return '<div class="wn5-cols" role="row">'
    // The printed week (owner 10/11) starts here, in the head of the number column: the top bar has no room for one
    // more button at 1440 (its right side takes its full width, so each pixel there is taken from the title and the
    // range: the rig's bar-fit check failed with a word and with an icon). It is a real button, bordered like the
    // board's other controls: as a bare grey icon the owner did not find it («δεν υπάρχει κουμπί εκτύπωσης», 10/11).
    // The header shows only on a board that was read, so there is never a sheet of a week that did not load.
    + `<span class="wn5-c-idx"><button type="button" class="wn5-print" data-act="print-week" title="Εκτύπωση εβδομάδας" aria-label="Εκτύπωση εβδομάδας" onclick="WN5.printWeek()">${typeof icon === 'function' ? icon('printer', 15, '', 2) : '⎙'}</button></span>`
    + '<span class="wn5-c-kd">ΚΑΘΟΔΟΣ</span><span class="wn5-c-kfl">ΦΟΡΤΩΣΗ</span>'
    + '<span class="wn5-c-kto">ΠΑΡΑΔΟΣΗ</span>'
    + '<span class="wn5-c-kpal">ΠΑΛ.</span><span class="wn5-c-asg wn5-h-asg">ΑΝΑΘΕΣΗ</span>'
    + '<span class="wn5-c-ad">ΑΝΟΔΟΣ</span><span class="wn5-c-afl">ΦΟΡΤΩΣΗ</span>'
    // 2e (coordinator 1/11): one name for the delivery column of both sides
    + '<span class="wn5-c-ato">ΠΑΡΑΔΟΣΗ</span><span class="wn5-c-apal">ΠΑΛ.</span></div>';
}
function _dayHTML(d, m, known, no) {
  const today = d.date === m.today;
  // a day whose only loads are local pickups draws none here: they are in «ΤΟΠΙΚΑ» on that day, and the head says so
  const rows = _tableRows(d);
  const onlyLoc = known && !d.empty && !rows.length;
  const nPick = d.rows.length - rows.length;
  const empty = known && (d.empty || onlyLoc);
  const fold = known && !empty;
  const closed = fold && _closedDays.has(d.date);
  // Δ12 πλακ. 2: while the week is read, today's day shows two grey bars — shape only, no number, no row (the rigs and
  // snapshot() count .wn5-row; a bar is never one).
  const skel = !known && _state === 'loading' && today;
  // Days are ALWAYS open (owner 12/10, Weekly National too): an empty day draws no chevron in ANY week — Δ12 πλακ. 1's
  // «›» on every day of an empty week read as «folded» (live W44, 28/10), while an empty day of a week with loads had
  // none (Figma H1 «ΤΡΙΤΗ 13/10 · σήμερα · καμία φόρτωση»). Nothing to open, so nothing that looks closed.
  const [name, date] = d.head.split(' ');
  // A day the user folded says what it hides (owner 28/10, live: one click on a day head folded it and its rows
  // looked deleted). Drawn on every foldable day, shown by CSS only while it is closed (.wn5-day.closed); a click on
  // it is a click on the head, which opens the day again.
  // every line the fold hides: a row, its «⇄» line and its «↳ Φόρτωση με τοπικό» lines (as _rowHTML draws them)
  const n = rows.reduce((a, r) => a + 1 + (r.handovers && r.handovers.length ? 1 : 0) + (Array.isArray(r.local) ? r.local.length : 0), 0);
  const tail = (today ? '<span class="wi4-today"> · σήμερα</span>' : '')
    + (!known ? `<span class="wn5-dayx"> · ${_state === 'loading' ? '…' : '—'}</span>` : empty ? (onlyLoc ? '<button type="button" class="wi4-link wn5-dayx wn5-dayloc" onclick="WN5._toLocals()" title="Στα ΤΟΠΙΚΑ, κάτω από τον πίνακα"> · μόνο τοπικά</button>'
      : '<span class="wn5-dayx"> · καμία φόρτωση</span>') : '')
    // a day with trucks AND local pickups says how many wait in «ΤΟΠΙΚΑ» (ux-review 9/12): plain text here, the head is
    // itself a button (the fold) and a button inside it would be two controls in one; the band's count leads there
    + (fold && nPick ? `<span class="wn5-dayx wn5-dayloc"> · τοπικά ${nPick}</span>` : '')
    + (fold ? `<span class="wn5-dayhid">▸ ${n} ${n === 1 ? 'γραμμή κρυμμένη' : 'γραμμές κρυμμένες'} · άνοιγμα</span>` : '');
  const head = `<div class="wi4-dayh wn5-dayh"${fold ? ` role="button" tabindex="0" aria-expanded="${!closed}" onclick="WN5._dayTog('${d.date}')"` : ''}>`
    + (fold || skel ? `<span class="wi4-chev">${CHEV}</span>` : '<span class="wi4-dayh-sp"></span>')
    + `<span class="wi4-dayn">${_esc(name)} <span class="wi4-dayd">${_esc(date)}</span></span>${tail}</div>`;
  const body = fold ? `<div class="wi4-day-body">${_dayRowsHTML(d, m, no)}</div>`
    : skel ? `<div class="wi4-day-body wn5-skel-b" aria-hidden="true">${'<div class="wn5-skel"><span></span><span></span><span></span><span></span><span></span><span></span></div>'.repeat(2)}</div>` : '';
  return `<section class="wi4-day wn5-day${today ? ' today' : ''}${empty ? ' empty' : ''}${closed ? ' closed' : ''}" data-date="${d.date}">${head}${body}</section>`;
}
// The rows a day draws in the trucks' table: every row of the model but the local pickups, which owner 9/12 wants in
// «ΤΟΠΙΚΑ» under the board (WN5L.localPanel draws them there, on the same day). ONE filter for the rows, the day's
// «N γραμμές κρυμμένες», its «καμία φόρτωση» and the column heads, so a count never includes what the day does not show.
const _isPickup = (r) => r.kind === 'unassigned' && r.pickupLocal === true;
const _tableRows = (d) => d.rows.filter((r) => !_isPickup(r));
// A day's rows in two parts (owner 25/11): the old requests first, folded into one line «παλιά αιτήματα · N» that
// opens in place (never hidden, owner 15/11); then the day's own rows.
function _dayRowsHTML(d, m, no) {
  const rows = _tableRows(d);
  const old = rows.filter((r) => r.kind === 'unassigned' && r.old);
  const rest = rows.filter((r) => !(r.kind === 'unassigned' && r.old));
  const html = (list) => list.map((r) => _rowHTML(r, m, no)).join('');
  return (old.length ? `<details class="wn5-dgrp wn5-dgrp-old" data-grp="old"${_oldOpen ? ' open' : ''} ontoggle="WN5._oldTog(this.open)">`
      + `<summary class="wn5-dgrp-h">παλιά αιτήματα · ${old.length}</summary>${html(old)}</details>` : '')
    + html(rest);
}
function _oldTog(open) { _oldOpen = !!open; if (open) _layoutPts(); }   // its rows had no width while folded
// «τοπικές παραλαβές · N» of the band: «ΤΟΠΙΚΑ» opened (if the user folded it) and brought into view
function _toLocals() {
  const el = document.querySelector('#content .wn5 details.wn5-locals');
  if (!el) return;
  el.open = true;
  try { el.scrollIntoView({ block: 'start', behavior: 'smooth' }); } catch (_) { el.scrollIntoView(); }
}
// Days are folded only by the user's click (owner 12/10), and stay as the user left them until the week changes.
function _dayTog(date) {
  if (!DAY_RE.test(String(date || ''))) return;
  const sec = document.querySelector(`#content .wn5 .wn5-day[data-date="${date}"]`);
  if (!sec || sec.classList.contains('empty')) return;
  if (_closedDays.has(date)) _closedDays.delete(date); else _closedDays.add(date);
  const closed = _closedDays.has(date);
  sec.classList.toggle('closed', closed);
  if (!closed) _layoutPts();   // its rows had no width while folded
  const h = sec.querySelector('.wn5-dayh');
  if (h) h.setAttribute('aria-expanded', String(!closed));
}

// ═══ Rows ═══
// Executed = 40% by DAY (owner 21–22/10, Figma 2035:7735 / rule 2036:7735): the class follows ONLY the base's flags
// (WN5L copies v_rt_stop_state.dim / side_dim / cycle_dim) — the screen never compares a date. On top of the base's
// own rule (never without a vehicle, never when late) the screen keeps the owner's «ποτέ σβηστό ό,τι θέλει δουλειά»
// as a guard: a load waiting for a vehicle, a cycle without one, and a late stop are never dimmed, even if a flag
// said so (a corrupt answer must not hide work).
// 3b (coordinator 1/11): the faded look says «already done» INSIDE the week being worked. A past week is read as a
// record — every row of it is done, and forty-per-cent rows made a whole week hard to read — so the base's flags are
// followed only when the week on screen is the current TMS week (WN5L model.current: today is in it).
function _dimOk(r, m) { return r.kind === 'cycle' && r.rail !== 'red' && !!m && m.current === true; }
const _dc = (on) => (on ? ' wn5-dim' : '');
// A window the board did not send (hub[] of 072, Ε-26) is «—», never «null–null» and never a guess (as T5).
// F1 (owner 28/10): a point entered without a window is its whole day; the model says so (allDay, WN5L.allDay: one
// rule) and the board names it «όλη η ημέρα», never an hour someone agreed. F64: one minute is «στις 08:00», the day's
// last minute «ως 23:59» — WN5L.winText, the rule the driver sheet reads too.
const _winTxt = (f, t, all) => WN5L.winText(f, t, all) || '—';
const _win = (f, t, all) => _esc(_winTxt(f, t, all));
function _rowHTML(r, m, no) {
  const n = r.kind === 'cycle' ? no.get(r.rtId) : null;
  const ok = _dimOk(r, m);
  // 2a: a waiting load has no rail (its one red is the word «αργό», critics r1: rail + word + chip said it three
  // times); a cycle keeps WN5L's rail
  const rail = r.kind === 'unassigned' ? '' : r.rail === 'red' ? ' wi4-r-red' : r.late ? ' wi4-r-amb' : '';
  const ids = r.rtId != null ? ` data-rt="${_id(r.rtId)}"` : ` data-piece="${_id(r.pieceIds[0])}"`;
  // F32: a ΠΡΟΣ ΑΝΑΘΕΣΗ row is dragged onto a cycle row (wn5_actions.js WN5Act.bind: the drop opens that cycle's «+»)
  const drag = r.rtId == null && r.kind === 'unassigned' ? ' draggable="true"' : '';
  let h = `<div class="wn5-row${rail}${_dc(ok && r.rowDim)}${r.away ? ' wn5-away' : ''}${r.bare ? ' wn5-bare' : ''}" data-key="${_esc(r.key)}" data-qi="${_esc(r.key)}"${ids}${drag}>`
    + `<div class="wn5-c-idx">${r.away ? _awayNoHTML(r) : `<span class="wi4-no">${n == null ? '' : n}</span>`}`
    + (r.rtId != null ? `<button type="button" class="wi4-plane" title="Ενέργειες σειράς" aria-haspopup="menu" onclick="WN5.rowMenu(event, ${_id(r.rtId)})">${PLANE}</button>`
      // a national order waiting for a vehicle (waiting[] or hub[]): the same order card as a cycle's «Άνοιγμα
      // παραγγελιών» (Επεξεργασία, Διαγραφή) — without it an order could not be fixed or deleted before it was on a
      // truck (live F6, 28/10). A VS is the international's order: it changes in the Weekly International.
      : r.kind === 'unassigned' && r.group && r.group.nat_order_id != null ? orderCardBtn(r.group.nat_order_id)
        // 2f: a VS has no national order card (it changes in the Weekly International): its column says what it is
        : r.kind === 'unassigned' && r.vs ? '<span class="wn5-vstag" title="Παραγγελία του Εβδομαδιαίου Διεθνών">VS</span>' : '')
    + '</div>'
    + _kathHTML(r, m, ok)
    + `<div class="wn5-asg">${r.segSource === 'segments' && r.tiles.length > 1 ? _tilesHTML(r) : r.tiles.map((t) => _boxHTML(t, r)).join('')}${_cpyHTML(r)}</div>`
    + _anodHTML(r, m, ok)
    + '</div>';
  for (const x of r.rota || []) h += _rotaHTML(r, x, ok, m);
  h += _handRowHTML(r, ok);
  for (const lm of r.local) h += _localHTML(r, lm, ok);
  return h;
}
// A rota leg (owner 8/11, Figma 2607:7796): a real load of another client that the same truck carries after a
// delivery of its side, so it is a line INSIDE the truck's row — no number, no ✈, the assignment written once (the
// row's: «ίδιος οδηγός, ίδιο όχημα»), indented under its side's columns: day → day, pickup → delivery, its own
// pallets. Click = the order card; right-click = «Αποσύνδεση από το δρομολόγιο» (WN5.rotaMenu). WN5L decides what is
// a rota leg (base's stop order); this only draws it.
function _rotaHTML(r, x, ok, m) {
  const k = x.side === 'KATHODOS';
  const today = m && m.today;
  const toDay = x.toDay && x.toDay !== x.day ? `<span class="wn5-dc2">→ ${_esc(_dl(x.toDay))}</span>` : '';
  const pal = _palHTML({ pallets: x.pallets, palUnknown: x.palUnknown, over: 0, pe: null });
  const title = `Σκέλος ρότας · ίδιο φορτηγό${x.client ? ' · ' + x.client : ''} — κλικ: καρτέλα παραγγελίας · δεξί κλικ: αποσύνδεση`;
  return `<div class="wn5-sub wn5-rota wn5-rota-${k ? 'k' : 'a'}${_dc(ok && r.rowDim)}" data-qi="${_esc(r.key)}" data-key="rota:${_id(x.legId)}" data-rt="${_id(r.rtId)}"`
    + ` data-leg-id="${_id(x.legId)}" title="${_esc(title)}" onclick="WN5.rotaOpen(event, ${_id(r.rtId)}, ${_id(x.legId)})" oncontextmenu="WN5.rotaMenu(event, ${_id(r.rtId)}, ${_id(x.legId)})">`
    + '<span class="wn5-c-idx"></span>'
    + `<span class="wn5-${k ? 'kd' : 'ad'} wn5-rota-d"><span class="wi4-dc ${_chipCls(x.day, today)}">${_esc(_dl(x.day))}</span>${toDay}</span>`
    + `<span class="wn5-${k ? 'fl' : 'afl'}">${_ptHTML(x.from, null, ok, false)}</span>`
    + `<span class="wn5-${k ? 'kto' : 'ato'}">${_ptHTML(x.to, null, ok, false)}</span>`
    + `<span class="wn5-${k ? 'kpal' : 'apal'}">${pal}</span>`
    + '</div>';
}
function _rotaOf(rtId, legId) {
  const r = _rowOf(rtId);
  return r && (r.rota || []).find((x) => x.legId === legId) || null;
}
// Click on a rota line: its order card (the same one «Άνοιγμα παραγγελιών» opens); a leg without a national order
// (a VS) says where it changes instead of doing nothing.
function rotaOpen(ev, rtId, legId) {
  try { if (ev && ev.stopPropagation) ev.stopPropagation(); } catch (_) {}
  const x = _rotaOf(rtId, legId);
  if (!x) return;
  if (x.natOrderId != null) { _orderCard(ev, x.natOrderId); return; }
  if (typeof toast === 'function') toast('Το σκέλος είναι παραγγελία του Εβδομαδιαίου Διεθνών: αλλάζει εκεί.', 'warn');
}
// Right-click on a rota line: «Καρτέλα παραγγελίας» · «Αποσύνδεση από το δρομολόγιο». The unlink is the existing
// move back to waiting (POST /plan/move, dry run → «τι θα γίνει» → confirm), for this load only.
function rotaMenu(ev, rtId, legId) {
  try { if (ev && ev.preventDefault) ev.preventDefault(); if (ev && ev.stopPropagation) ev.stopPropagation(); } catch (_) {}
  _closeMenu();
  const x = _rotaOf(rtId, legId);
  if (!x || !active()) return;
  const el = document.createElement('div');
  el.id = 'wn5-menu';
  el.className = 'wn5-menu';
  el.setAttribute('role', 'menu');
  el.setAttribute('data-wn5-overlay', 'menu');
  el.innerHTML = `<div class="wn5-m-hd"><span class="wi4-l1">Σκέλος ρότας · ίδιο φορτηγό</span><span class="wi4-l2">${_esc([x.client, x.from.name + ' → ' + x.to.name].filter(Boolean).join(' · '))}</span></div>`
    + '<button type="button" role="menuitem" class="wn5-m-i" data-item="card"><span class="wi4-l1">Καρτέλα παραγγελίας</span></button>'
    + '<div class="wn5-m-sep" role="separator"></div>'
    + '<button type="button" role="menuitem" class="wn5-m-i danger" data-item="unlink"><span class="wi4-l1">Αποσύνδεση από το δρομολόγιο</span><span class="wi4-l2">→ ΕΠΟΜΕΝΑ</span></button>';
  document.body.appendChild(el);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-item]');
    if (!b) return;
    _closeMenu();
    try {
      if (b.getAttribute('data-item') === 'card') rotaOpen(e, rtId, legId);
      else WN5Act.move({ piece_ids: [x.pieceId], rt_id: rtId, side: x.side }, { direct: 'unlink' });
    } catch (err) {
      _logErr(err, 'weekly natl v5: rota menu');
      if (typeof toast === 'function') toast('Η ενέργεια δεν άνοιξε: ' + String((err && err.message) || err), 'danger');
    }
  });
  const px = ev && Number.isFinite(ev.clientX) ? ev.clientX : 120, py = ev && Number.isFinite(ev.clientY) ? ev.clientY : 120;
  el.style.left = Math.max(8, Math.min(px, window.innerWidth - el.offsetWidth - 8)) + 'px';
  el.style.top = Math.max(8, Math.min(py, window.innerHeight - el.offsetHeight - 8)) + 'px';
  const first = el.querySelector('[role="menuitem"]');
  if (first) first.focus();
}
function _kathHTML(r, m, ok) {
  const s = r.kath;
  // «Χωρίς κάθοδο»: the dashed slot ends where ΠΑΛ. begins, and the «+» stays in the side's ΠΑΛ. cell, outside the box,
  // where every row has it (Figma 2011:10217)
  // A load waiting for its ΑΝΟΔΟΣ only (a vs_export to Veroia): the empty ΚΑΘΟΔΟΣ is the dashed «Χωρίς κάθοδο» of
  // RT-T106/T107 (Figma H1), and «ΠΡΟΣ ΑΝΑΘΕΣΗ» names its side (owner 28/10, live fix 3: beside a bare «—» the shared
  // ΑΝΑΘΕΣΗ column read as the ΚΑΘΟΔΟΣ's own). No «+» here: a waiting row is not a cycle with a free side.
  // 2b (coordinator 1/11): an empty side is light text on a cycle (the «+» of its ΠΑΛ. shows on hover) and nothing at
  // all on a waiting load — never a dashed box across the row that reads as a field to fill
  if (!s) return r.kind === 'cycle' ? `<div class="wn5-kspan wn5-gspan"><span class="wn5-gapbox">Χωρίς κάθοδο</span></div><div class="wn5-kpal wn5-gpal">${_plusHTML(r, 'KATHODOS')}</div>`
    : '<div class="wn5-kspan"></div>';
  // The head of the side (its day, «Βέροια», the Veroia window) dims with the day of its loading stop.
  const hd = _dc(ok && s.headDim);
  const toDay = s.toDay && s.toDay !== s.day ? `<span class="wn5-dc2${hd}">→ ${_esc(_dl(s.toDay))}</span>` : '';
  // A VS waiting for a vehicle names its reference under the day (Figma H1 «Δευ 12/10 / VS-118», «VS-121 αργό»):
  // the queue card and the row then read as the same load.
  // A waiting VS (2f, critics r2): its reference under «Βέροια» in ΦΟΡΤΩΣΗ (a place that is
  // empty for such a row: the board has no Veroia window for it), the first number whole and «+N» for the rest of a
  // list («2087 +6», all in title), never «208…». Stacked in the 70px day cell they made the row three lines tall.
  const refList = r.kind === 'unassigned' && r.vs && r.refs.length ? String(r.refs[0]).split(/\s*,\s*/).filter(Boolean) : [];
  // late (critics r3): the day chip itself turns red and says «αργό» in its title — one mark, no second line
  const lateK = r.kind === 'unassigned' && r.late;
  const vsRef = refList.length ? `<span class="wn5-dc2 wn5-kref" title="${_esc(r.refs[0])}">${_esc(refList[0])}${refList.length > 1 ? ' +' + (refList.length - 1) : ''}</span>` : '';
  // the reference goes under «Βέροια» when the board has no Veroia window for the load, else under the day (never lost)
  const refInFl = !!(s.veroia && !WN5L.winText(s.veroia.from, s.veroia.to, s.veroia.allDay));
  return `<div class="wn5-kd">${lateK ? `<span class="wi4-dc red" title="αργό">${_esc(_dl(s.day))}</span>` : _chipHTML(r, 'KATHODOS', `wi4-dc ${_chipCls(s.day, m.today)}${hd}`, _dl(s.day))}${toDay}${refInFl ? '' : vsRef}</div>`
    + `<div class="wn5-fl"${_legAttr(r, 'KATHODOS')}>${_flHTML(s, ok, hd, refInFl ? vsRef : '', r.bare ? Infinity : null)}</div>`
    + `<div class="wn5-kto${_hx(r, s, null)}"${_legAttr(r, 'KATHODOS')}>${_hxHTML(r, s, null)}${_ptsHTML(s.to, ok, null, false, r.bare ? Infinity : null, s.toDay, 'kto')}</div>`
    + `<div class="wn5-kpal"${_legAttr(r, 'KATHODOS')}>${_palHTML(s)}${_plusHTML(r, 'KATHODOS')}${_prtHTML(r, 'KATHODOS')}</div>`;
}
function _anodHTML(r, m, ok) {
  const s = r.anod;
  // the mirror of «Χωρίς κάθοδο» for a load waiting for its ΚΑΘΟΔΟΣ only (owner 28/10, live fix 3)
  if (!s) return '<div class="wn5-aspan"></div>';
  // «Κενό γύρισμα» is a free return to fill (a dashed slot); a partner cycle's «Μόνο κάθοδος · συνεργάτης» is a fact,
  // plain grey text (Figma H1 / 7745). The words are WN5L's; the screen only picks the look by the vehicle.
  if (s.gap) {
    const par = r.tiles.length > 0 && r.tiles.every((t) => t.type === 'par');
    // Figma H1: in the dashed slot «Κενό γύρισμα» reads darker than what follows it (look only: WN5L's text is split
    // at its first « · », nothing is added or dropped).
    const cut = par ? -1 : s.gap.text.indexOf(' · ');
    // One inner run: the slot is a flex box, and a bare « · …» beside the span would be its own item and lose its space.
    // The inner run is a .wi4-ell that the wn5 block lets WRAP at every width (DESIGN.md #6, whole-frame fix round 1:
    // r4 cut it at ≤1600); the whole text is also in title.
    const ell = `class="wi4-ell" title="${_esc(s.gap.text)}"`;
    const txt = cut > 0 ? `<span ${ell}><span class="wn5-gaph">${_esc(s.gap.text.slice(0, cut))}</span>${_esc(s.gap.text.slice(cut))}</span>` : par ? _esc(s.gap.text) : `<span ${ell}>${_esc(s.gap.text)}</span>`;
    // a partner's «Μόνο κάθοδος» is a fact, not a slot (plain text), yet its ΑΝΟΔΟΣ still has the side's «+» in ΠΑΛ., as
    // every side of a cycle row (Figma 2011:10299 row 4); the «+» sits outside the dashed box (2011:10217)
    return `<div class="wn5-aspan wn5-gspan"><span class="${par ? 'wn5-gaptxt' : 'wn5-gapbox'}">${txt}</span></div><div class="wn5-apal wn5-gpal">${_plusHTML(r, 'ANODOS')}</div>`;
  }
  const hd = _dc(ok && s.headDim);
  // 2d: the day and date when the end is the day's end (the default «23:59»: «Δευ 2/11»), «ως Τετ 12:00» only for an
  // hour someone set
  const endT = r.end ? L().athensTime(r.end.by) : '';
  const endDay = r.end ? L().athensDay(r.end.by) : '';
  const endHour = endT && endT !== '23:59';
  const endBy = r.end ? (endHour ? `ως ${_dow(endDay)} ${endT}` : _dl(endDay)) : '';
  // the delivery-day box (dd, below) names the day: under «Βέροια» only its hour then, «ως 06:00», or nothing — the
  // same day twice in one cell read as two facts. Another day than the box keeps its day (the title has it all).
  const endL2 = r.end && s.toDay === endDay ? (endHour ? `ως ${endT}` : '') : endBy;
  const end = r.end ? `<span class="wn5-end${_dc(ok && r.end.dim)}"${_segAttr(r.end.segLabel)} title="${_esc(`Βέροια · ${endBy}`)}"><span class="wi4-l1">Βέροια</span>${endL2 ? `<span class="wi4-l2">${_esc(endL2)}</span>` : ''}${_vsDayMark(r.end.stopId)}</span>` : '';
  // ΠΡΟΣ that delivers somewhere AND ends at Veroia (1e, coordinator 1/11): the end stands after the stops as the last
  // stop in its own look, on the same line (CSS: a flex row, the stop names one line with «…»), never under them.
  // a waiting load of the ΑΝΟΔΟΣ only: its late mark is this day chip (the ΚΑΘΟΔΟΣ chip carries it otherwise)
  const lateA = r.kind === 'unassigned' && r.late && !r.kath;
  // Its delivery day is a box of its own, the loading chip's twin, after the arrow and before the deliveries (owner 9/11,
  // «πλαίσιο ημέρα παράδοσης στο ΑΝΟΔΟΣ»; 8/11 «όπως το διεθνών»: the Weekly International's import chip, wi4-l-dd).
  // Always shown, the same day too, as there. Inside the ΠΡΟΣ cell, not a 13th grid column: the header, rows, rota
  // lines and spans share one 12-column grid. A side that only ends at Veroia has it too (WN5L toDay = the end's day):
  // the arrival at Veroia is that ΑΝΟΔΟΣ's delivery, as the international VS import's box is its Veroia day.
  // It fades with its deliveries (or the end), not with the loading (a loaded ΑΝΟΔΟΣ still has its delivery to do).
  const ddDim = s.to.length ? s.to.every((p) => p.dim && !p.late) : !!(r.end && r.end.dim);
  // a late delivery turns the box red, the board's one red (as the late loading chip), «αργό» in its title
  const ddLate = s.to.some((p) => p.late);
  const dd = s.toDay
    ? `<span class="wn5-add"><span class="wi4-dc ${ddLate ? 'red' : _chipCls(s.toDay, m.today)}${ddLate ? '' : _dc(ok && ddDim)}" title="${ddLate ? 'Ημέρα παράδοσης · αργό' : 'Ημέρα παράδοσης'}">${_esc(_dl(s.toDay))}</span></span>`
    : '';
  return `<div class="wn5-ad">${_prtHTML(r, 'ANODOS')}${lateA ? `<span class="wi4-dc red" title="αργό">${_esc(_dl(s.day))}</span>` : _chipHTML(r, 'ANODOS', `wi4-dc ${_chipCls(s.day, m.today)}${hd}`, _dl(s.day))}</div>`
    // ΑΝΟΔΟΣ: as many numbered points as fit, as the Weekly International (owner 8/12/2026, «όσα χωράνε, όπως
    // Διεθνών»; until then one point whole and «+N», owner 1/11). The «+N» names the rest in its title, a late one never
    // folded first.
    + `<div class="wn5-afl"${_legAttr(r, 'ANODOS')}>${_ptsHTML(s.from, ok, null, false, r.bare ? Infinity : null, s.day, 'afl')}</div>`
    + `<div class="wn5-ato${_hx(r, s, r.end)}"${_legAttr(r, 'ANODOS')}>${_hxHTML(r, s, r.end)}${dd}${_ptsHTML(s.to, ok, null, false, r.bare ? Infinity : null, s.toDay || s.day, 'ato')}${end}</div>`
    + `<div class="wn5-apal"${_legAttr(r, 'ANODOS')}>${_palHTML(s)}${_plusHTML(r, 'ANODOS')}</div>`;
}
// ΦΟΡΤΩΣΗ of ΚΑΘΟΔΟΣ: «Βέροια» and its window stay together (owner 25/10); a loading the cycle makes BEFORE Veroia
// (WN5L vBefore, by the base's stop order) comes first, numbered with Veroia among the cell's loadings (Figma H1
// row 5 «1 Thessaloniki»); the ones after it follow. Veroia itself carries no number box: its word is its mark.
// Like every point (owner 28/10): place + city; the clients are in the order card and the titles.
// The number sits INSIDE the place line here (inl): the two flow as one run, so a place that does not fit beside its
// number goes whole to the next line, and that run is the box cut at two lines (long names, owner 28/10).
function _flHTML(s, ok, hd, vsRef, max) {
  if (!s.veroia) return _ptsHTML(s.from, ok, null, true, max, s.day);
  // 2d: no window known → «Βέροια» alone, never «Βέροια —»; a waiting VS puts its reference there (vsRef)
  const vw = WN5L.winText(s.veroia.from, s.veroia.to, s.veroia.allDay);
  const vh = `<span class="wn5-vh${hd}">Βέροια</span>${vw ? `<span class="wn5-vtime${hd}"${_segAttr(s.veroia.segLabel)}>${_esc(vw)}</span>` : vsRef || ''}${_vsDayMark(s.veroia.stopId)}`;
  const k = Math.min(s.vBefore || 0, s.from.length);
  return _ptsHTML(s.from.slice(0, k), ok, 1, true, max, s.day) + vh + _ptsHTML(s.from.slice(k), ok, k + 2, true, max, s.day);
}
// start (a number) = number the points from it, boxes always shown (a cell that also has «Βέροια»); else WN5L's n and
// no box on a lone point (wi4 rule 6). Every point is place + city (owner 28/10), so no cell is «place only» any more.
// day0 (owner 2/11, «Ναι, και στα Εθνικά»): the day the cell's head already states (a ΚΑΘΟΔΟΣ's deliveries: toDay, the
// FIRST delivery day; every other cell: the side's day). A shown point of another day than the one before it gets the
// divider «Τετ 4/11» (WI4.dayBreaks, the Weekly International's own rule), over the SHOWN order: a break that fell on
// a folded point still lands on the next shown one. A folded point of another day than day0 is named on the «+N».
// col ('kto' | 'afl' | 'ato'): the cell shows as many points as fit its width, by the Weekly International's own rule
// (WI4.points: ≤4 all when they fit at 56px each, else as many as fit beside a «+N»; owner 8/12/2026, «όσα χωράνε,
// όπως Διεθνών»). The width is measured after the paint (_layoutPts), per cell, and only a cell whose count changes is
// drawn again; until a cell was measured the last width of its column is used, never a guess that flashes.
function _ptsHTML(pts, ok, start, inl, max, day0, col) {
  if (!pts.length) return '';
  const fit = !!col && max == null;
  const vis = max === Infinity ? pts.length : fit ? _fitN(pts.length, _ptW[col]) : max != null ? Math.min(max, _visPts()) : _visPts();
  const k = fit ? 'n' + (++_ptsSeq) : null;
  if (k) _ptsAt.set(k, { pts, ok, start, inl, day0, col });
  return `<span class="wi4-pts wn5-pts"${k ? ` data-pk="${k}" data-vis="${vis}"` : ''}>${_ptsInner(pts, ok, start, inl, vis, day0)}</span>`;
}
const _ptsAt = new Map();   // the fitted cells of the last paint: data-pk → what _ptsInner needs to draw them again
let _ptsSeq = 0;
const _ptW = {};            // the last measured width of each fitted column
function _fitN(n, w) {
  // not measured yet: the count before 8/12 (one or two by the 1600 query), so the first paint does not flash all
  if (!(w > 0) || typeof WI4 === 'undefined' || typeof WI4.points !== 'function') return Math.min(n, _visPts());
  return WI4.points(Array.from({ length: n }, () => ({})), w).shown.length;
}
// Reads every fitted cell's width first, then draws again only the cells whose count changed (one layout pass).
function _layoutPts() {
  try {
    const els = [...document.querySelectorAll('#content .wn5 .wn5-pts[data-pk]')];
    const ws = els.map((el) => el.clientWidth);
    els.forEach((el, i) => {
      const d = _ptsAt.get(el.dataset.pk);
      if (!d || !ws[i]) return;   // a folded day: measured when it opens (_dayTog / _oldTog)
      _ptW[d.col] = ws[i];
      const v = _fitN(d.pts.length, ws[i]);
      if (String(v) === el.dataset.vis) return;
      el.dataset.vis = String(v);
      el.innerHTML = _ptsInner(d.pts, d.ok, d.start, d.inl, v, d.day0);
    });
  } catch (e) { try { console.warn('[weekly natl v5] points layout:', e); } catch (_) {} }
}
function _ptsInner(pts, ok, start, inl, vis, day0) {
  const num = start == null ? (p) => (pts.length === 1 ? null : p.n) : (p, i) => start + i;
  // «Ποτέ σβηστό ό,τι θέλει δουλειά» (rule 2036:7735): a late stop is never folded into «+N» while a slot holds an
  // on-time one — at ≤1600 (one slot) RT-T104's late 2nd stop would otherwise vanish into a grey «+1». The late ones
  // take the slots first; the shown and the folded keep the base's order and their own numbers.
  const idx = pts.map((p, i) => i);
  // then a point where the vehicle changes (its ΑΡΧΙΚΟ / ΕΝΔΙΑΜΕΣΟ / ΤΕΛΙΚΟ bar, 072b): folded into «+N» the bar would
  // be gone and the row would no longer say where the truck changes (code review medium, 1/11)
  const seg = (i) => SEG_LABELS.includes(pts[i].segLabel);
  const shown = new Set([...idx.filter((i) => pts[i].late), ...idx.filter((i) => !pts[i].late && seg(i)),
    ...idx.filter((i) => !pts[i].late && !seg(i))].slice(0, vis));
  const rest = idx.filter((i) => !shown.has(i));
  // More late stops than slots: the chip itself carries the amber, so a hidden late stop is still seen. The same for
  // a folded order without its price (owner 2/11, «λείπει τιμή»: code review xhigh) — never only in a title.
  const restLate = rest.some((i) => pts[i].late);
  const restGap = rest.some((i) => pts[i].noPrice);
  const ri = rest.find((i) => pts[i].day && day0 && pts[i].day !== day0 && !pts[i].hub);
  const restDay = ri === undefined ? '' : pts[ri].day;
  const more = rest.length
    ? `<span class="wi4-more${restLate ? ' wn5-late' : ''}${restGap ? ' wn5-gap' : ''}" title="${_esc(rest.map((i) => `${num(pts[i], i) || pts[i].n}. ${_ptFull(pts[i])}`).join('\n'))}"><b>+${rest.length}</b>${restDay ? `<span class="wi4-more-d">${_esc(_dow(restDay))}</span>` : ''}</span>`
    : '';
  const sh = idx.filter((i) => shown.has(i));
  const brk = typeof WI4 !== 'undefined' && WI4.dayBreaks ? WI4.dayBreaks(sh.map((i) => (pts[i].hub ? '' : pts[i].day)), day0) : [];
  return `${sh.map((i, j) => _ptHTML(pts[i], num(pts[i], i), ok, inl, brk[j])).join('')}${more}`;
}
// Who, then where (Figma H1 «Omega Market · Rentis»): the client in bold, the place in grey. Two runs that break
// between them, the «·» staying on the first line («ΠΕΛΑΤΗΣ Δ ·» / «Aspropyrgos»), never inside a name that fits. A waiting load's point
// IS its client (the board names no place for it, Ε-26): drawn once, never «ΠΕΛΑΤΗΣ Β · ΠΕΛΑΤΗΣ Β».
function _ptWho(p) {
  const cl = Array.isArray(p.clients) ? p.clients : [];
  return cl.length && !(cl.length === 1 && cl[0] === p.name) ? cl.join(', ') : null;
}
// The temperatures of the point's loads (WN5L temps: known ones only), «+4 °C», «+2 / +4 °C» (the driver sheet's form,
// modules/wn5_sheet.js _temp). None known = nothing drawn: the line never says «0 °C» for a missing value.
function _tempTxt(p) {
  const ts = Array.isArray(p && p.temps) ? p.temps : [];
  return ts.length ? ts.map((t) => (t > 0 ? '+' : '') + String(t).replace('.', ',')).join(' / ') + ' °C' : '';
}
// Each point with its own day: a delivery of Tuesday stays bold until Tuesday ends, even if its hour passed.
// The point's city: the catalogue's (PlanIds, GET /plan/lookups) for its place id; '' while the catalogue is not in.
// The town of the hub reads «Βέροια» wherever it shows (1e): the catalogue keeps places in Latin (owner 9/8), and a
// client's «Veria» beside the cycle's end «Βέροια» read as two places.
const _cityName = (c) => (/^ver(?:o?i)a$/i.test(String(c).trim()) ? 'Βέροια' : String(c));
function _ptCity(p) {
  if (p && p.city) return _cityName(p.city);
  if (!p || p.locId == null || typeof PlanIds === 'undefined' || typeof PlanIds.place !== 'function') return '';
  try { const x = PlanIds.place(p.locId); return x && x.city ? _cityName(x.city) : ''; } catch (_) { return ''; }
}
// Owner 28/10 (over Figma's «who, then where»): a point reads as on the Weekly International — the PLACE in bold on
// line 1 (.wi4-l1), its city under it on line 2 (.wi4-l2) with the window, pallets and temperature. The client is
// not on the row (a long company name filled four lines and the place got lost; the national dispatcher plans by
// place): it is in the order card and in this title.
// The whole stop in one line, place first as on the row, the client last: the point's title and the «+N» list.
// B-12: the deadline of an ΑΝΟΔΟΣ ending at Veroia — the window's END (its own day: a window can cross midnight), else
// the base's due day; never an hour the base did not give
const _hubBy = (p) => (p.to && (p.toDay || p.day) ? `${_dow(p.toDay || p.day)} ${p.to}` : p.due ? _dl(p.due) : '');
// Owner 2/11 (loose rules: save first, complete later): an order saved without its price says so, in amber (WN5L _marks).
function _ptFull(p) {
  if (p.hub) return `Βέροια${_hubBy(p) ? ' · ως ' + _hubBy(p) : ''} · ${_pal(p.pallets, p.palUnknown)}${p.noPrice ? ' · λείπει τιμή' : ''}`;   // the same words in title and «+N»
  const city = _ptCity(p), who = _ptWho(p);
  return `${p.name}${city ? ', ' + city : ''} · ${_winTxt(p.from, p.to, p.allDay)} · ${_ptPal(p)}${_tempTxt(p) ? ' · ' + _tempTxt(p) : ''}${who ? ' · ' + who : ''}${p.noPrice ? ' · λείπει τιμή' : ''}`;
}
function _ptHTML(p, n, ok, inl, brk) {
  // Figma audit B-12 (H1): a load waiting for its ΑΝΟΔΟΣ that ends at Veroia reads as a cycle's end (r.end): «Βέροια
  // · τέλος κύκλου», then its deadline; no city «Veroia» under «Βέροια». The deadline is the window's end when the
  // board has one, else the base's due DAY (nat_due_day) — no hour is invented for it.
  if (p.hub) {
    const by = _hubBy(p);
    return `<span class="wi4-pt wn5-pt wn5-end${p.late ? ' wn5-late' : ''}" data-stop="${_id(p.stopId)}" title="${_esc(_ptFull(p))}">`
      // the mark shares the deadline's line: the end cell holds two lines (code review xhigh)
      + `<span class="wi4-l1">Βέροια</span>${by || p.noPrice ? `<span class="wi4-l2">${by ? 'ως ' + _esc(by) : ''}${by && p.noPrice ? ' · ' : ''}${p.noPrice ? '<span class="wn5-noprice">λείπει τιμή</span>' : ''}</span>` : ''}</span>`;
  }
  const city = _ptCity(p);
  const full = _ptFull(p);
  const pw = WN5L.winText(p.from, p.to, p.allDay);
  const miss = p.noPrice ? '<span class="wn5-noprice">λείπει τιμή</span> · ' : '';
  // The first point of another day (_ptsHTML brk): its day leads line 2, the ink line on its left is the divider.
  const dd = brk ? `<span class="wi4-pt-dd">${_esc(_dl(brk))}</span> · ` : '';
  return `<span class="wi4-pt wn5-pt${brk ? ' wi4-pt-nd' : ''}${p.late ? ' wn5-late' : ''}${_dc(ok && p.dim && !p.late)}" data-stop="${_id(p.stopId)}"${_segAttr(p.segLabel)} title="${_esc(full)}">`
    + (n == null ? `<span class="wi4-l1">${_esc(p.name)}</span>`
      : inl ? `<span class="wi4-l1"><span class="wi4-pt-n">${n}</span> ${_esc(p.name)}</span>`
        : `<span class="wi4-pt-n">${n}</span><span class="wi4-l1">${_esc(p.name)}</span>`)
    // 2d: a part the board does not know is left out of the line, never «· — ·»
    + `<span class="wi4-l2${p.late ? ' wi4-t-amb' : ''}">${dd}${city ? `<span class="wn5-pcity">${_esc(city)}</span> · ` : ''}${pw ? _esc(pw) + ' · ' : ''}${miss}${_esc(_ptPal(p))}${_tempTxt(p) ? `<span class="wn5-temp"> · ${_esc(_tempTxt(p))}</span>` : ''}</span></span>`;
}
// The day chip of a side. On a cycle row it is a button: T16, it opens the date panel Δ4 of its side
// (Figma 2011:8858 / 2053:7837). The classes stay those of T5/T6 (dim, «σήμερα»); other rows keep a plain chip.
function _chipHTML(r, side, cls, label) {
  if (r.kind !== 'cycle' || r.rtId == null) return `<span class="${cls}">${_esc(label)}</span>`;
  return `<button type="button" class="${cls}" data-act="date" data-side="${side === 'ANODOS' ? 'ANODOS' : 'KATHODOS'}" title="Αλλαγή ημερομηνίας">${_esc(label)}</button>`;
}
// T21: a click on a side of a cycle opens its leg form (Figma 2011:9294, Δ7 2069:7746). One attribute for both sides,
// on the side's place and pallet cells; not on the day cell, whose chip is the Δ4 button. Only on a cycle row (the
// ΠΡΟΣ ΑΝΑΘΕΣΗ rows keep data-act="assign") and never on an empty side («Χωρίς κάθοδο», «Κενό γύρισμα»: no leg).
function _legAttr(r, side) {
  if (r.kind !== 'cycle' || r.rtId == null) return '';
  const sd = side === 'ANODOS' ? 'ANODOS' : 'KATHODOS';
  return ` data-leg="${sd}" onclick="WN5._leg(event, ${_id(r.rtId)}, '${sd}')"`;
}
// A click on a control inside the side (the «+», a later print button) is that control's own: ignored here, so the
// controls need no stopPropagation and a «+» never opens the leg form too.
// F22 (live 28/10): the leg form reads the whole board again before it opens (decision 31). On a heavy week that read
// took seconds or hit the base's timeout, the screen showed nothing meanwhile, every impatient click started one more
// read, and a failed read ended in the form's «Ο κύκλος δεν βρέθηκε στην εβδομάδα που φαίνεται» — it read as a week
// stuck on the old one, «until a reload» (the reload opens the lighter current week). So: the clicked row says at once
// that it is reading (.wn5-leg-busy, aria-busy), one leg read at a time (a click while one runs is that same read),
// and a read that failed is said as what it is, with the way on (↻). The week state itself was right all along.
let _legBusy = null;   // {rt, timer} of the leg read running: keyed by cycle (a repaint replaces the row, not the cycle)
// The busy mark is (re)drawn by cycle, so a paint during the read (its own board re-read) keeps it on the new row
function _legMark() {
  for (const r of document.querySelectorAll('#content .wn5-row.wn5-leg-busy')) { r.classList.remove('wn5-leg-busy'); r.removeAttribute('aria-busy'); }
  const r = _legBusy && document.querySelector(`#content .wn5-row[data-rt="${_legBusy.rt}"]`);
  if (r) { r.classList.add('wn5-leg-busy'); r.setAttribute('aria-busy', 'true'); }
}
function _leg(ev, rtId, side) {
  const t = ev && ev.target;
  if (t && t.closest && t.closest('button, a, input, select, [data-act]')) return;
  if (!active() || !ID_RE.test(String(rtId)) || typeof WN5Form === 'undefined' || typeof WN5Form.openLeg !== 'function') return;
  if (_legBusy) {
    // the same side of the same cycle already shows its read; any other click is told why it waits, never a silent nothing
    const sd = side === 'ANODOS' ? 'ANODOS' : 'KATHODOS';
    if ((_legBusy.rt !== Number(rtId) || _legBusy.side !== sd) && typeof toast === 'function') toast('Ανοίγει ήδη μια άλλη γραμμή — δοκίμασε ξανά μόλις ανοίξει', 'info');   // owner 31/10: no «σκέλος» on the board
    return;
  }
  // one token per click: only its own end (or its own 90 s guard) releases it. A read that never settles must not lock
  // every leg for the session: the form's reads (board, catalogue, places) each give up at 30 s, the lock at 90 s.
  const lock = { rt: Number(rtId), side: side === 'ANODOS' ? 'ANODOS' : 'KATHODOS', timer: null };
  const free = () => { if (_legBusy === lock) { _legBusy = null; _legMark(); } clearTimeout(lock.timer); };
  lock.timer = setTimeout(free, 90000);
  _legBusy = lock;
  _legMark();
  Promise.resolve(WN5Form.openLeg(Number(rtId), side === 'ANODOS' ? 'ANODOS' : 'KATHODOS'))
    .then((ok) => {
      if (ok !== false || _state !== 'err' || !_lastErr || !active() || typeof toast !== 'function') return;
      // one #toast (core/ui.js): this replaces at once the form's «Ο κύκλος δεν βρέθηκε …», which a failed read is not
      toast(`Δεν άνοιξε: ο πίνακας δεν ξαναδιαβάστηκε (${_esc(String(_lastErr.message || ''))}) — τίποτα δεν χάθηκε· πάτα Ανανέωση`, 'danger');
    })
    .catch((e) => _logErr(e, 'weekly natl v5: leg form'))
    .finally(free);
}
// T13: «+» on hover of the side (Figma 2011:10022); data-side is the API's ASCII side, the label is Greek. Only on a
// cycle row (an unassigned row has no cycle to add to), also on an empty side so a first load can go in.
function _plusHTML(r, side) {
  if (r.kind !== 'cycle' || r.rtId == null) return '';
  return `<button type="button" class="wn5-plus" data-act="plus" data-side="${side === 'ANODOS' ? 'ANODOS' : 'KATHODOS'}" aria-label="Πρόσθεσε στην ${side === 'ANODOS' ? 'ΑΝΟΔΟ' : 'ΚΑΘΟΔΟ'}" title="Πρόσθεσε">${PLUS}</button>`;
}
// whole-frame r2 (Figma 2011:9279 / 9282): copy the plates from the assignment box on row hover — the Weekly
// International .wi4-cpy shortcut, beside the ✈ line it repeats. The same copyPlatesOf (Ε-22: the cycle's truck and
// trailer only, the clipboard only, nothing written). No button where there is nothing to copy (a partner's cycle,
// a cycle without a vehicle): never a control that only says «no plates».
function _cpyHTML(r) {
  if (r.kind !== 'cycle' || r.rtId == null) return '';
  const pl = _platesOf(r.rtId);
  if (!pl) return '';
  return `<button type="button" class="wn5-cpy" title="Αντιγραφή πινακίδων: ${_esc(pl)}" aria-label="Αντιγραφή πινακίδων ${_esc(pl)}" onclick="WN5._cpy(event, ${_id(r.rtId)})">${COPY}</button>`;
}
// ✈ of a waiting national order (live F6, 28/10): its card, the one T18 built for a cycle's orders.
// One button for the ΠΡΟΣ ΑΝΑΘΕΣΗ row and the Veroia panel (live F23, 28/10: an order sent back to Veroia had no way
// to its card), so the two cannot drift apart. '' without a national order id: a VS is the international's order.
function orderCardBtn(natOrderId) {
  const id = _id(natOrderId);
  return id ? `<button type="button" class="wi4-plane wn5-ocard" title="Καρτέλα παραγγελίας" aria-label="Καρτέλα παραγγελίας" data-act="ocard" onclick="WN5._orderCard(event, ${id})">${DOC}</button>` : '';
}
function _orderCard(ev, natOrderId) {
  try { if (ev && ev.stopPropagation) ev.stopPropagation(); } catch (_) {}
  if (!active() || !ID_RE.test(String(natOrderId)) || typeof WN5Act === 'undefined') return;
  WN5Act.orderCard(Number(natOrderId));
}
// «Αντιγράφηκε» over the glyph (2011:9282) only when the clipboard took the text: a refusal is copyPlates' own box.
function _cpy(ev, rtId) {
  try { if (ev && ev.stopPropagation) ev.stopPropagation(); } catch (_) {}
  const b = ev && ev.currentTarget;
  if (!active() || !ID_RE.test(String(rtId))) return;
  Promise.resolve(copyPlatesOf(rtId)).then((ok) => {
    if (ok !== true || !b || !b.isConnected) return;
    const old = b.querySelector('.wn5-cpy-tip');
    if (old) old.remove();
    const tip = document.createElement('span');
    tip.className = 'wn5-cpy-tip';
    tip.setAttribute('role', 'status');
    tip.textContent = 'Αντιγράφηκε';
    b.appendChild(tip);
    setTimeout(() => tip.remove(), 1500);
  }).catch((e) => _logErr(e, 'weekly natl v5: copy plates'));
}
// T23: the printer on hover of a side with stops (Figma 2011:9284 ΚΑΘΟΔΟΣ / 2011:9288 ΑΝΟΔΟΣ): the driver sheet of that
// side + its WhatsApp text. In the gap beside the side (CSS), so it moves nothing; never on an empty side (no stop to
// print) nor on an unassigned row (no cycle). icon() is absent in the node tests of _html: the button stays, empty.
function _prtHTML(r, side) {
  if (r.kind !== 'cycle' || r.rtId == null) return '';
  const sd = side === 'ANODOS' ? 'ANODOS' : 'KATHODOS';
  const svg = typeof icon === 'function' ? icon('printer', 12, '', 2) : '';
  return `<button type="button" class="wn5-prt" data-act="sheet" data-side="${sd}" title="Φύλλο οδηγού · ${sd === 'KATHODOS' ? 'Κάθοδος' : 'Άνοδος'}" aria-label="Φύλλο οδηγού" onclick="event.stopPropagation();WN5Sheet.print(${_id(r.rtId)}, '${sd}')">${svg}</button>`;
}
function _palHTML(s) {
  // F1/F4: a side with pieces of unknown pallets reads «12+;», titled how many — the x/33 is a floor, never «OK»
  const unk = s.palUnknown || 0;
  const title = [s.over ? `υπέρβαση ${_pal(s.over)}` : '', unk ? `παλέτες άγνωστες σε ${unk} ${unk === 1 ? 'φορτίο' : 'φορτία'}` : ''].filter(Boolean).join(' · ');
  const pal = `<span class="wi4-pal${s.over ? ' over' : ''}${unk ? ' unk' : ''}"${title ? ` title="${_esc(title)}"` : ''}>${_esc(WN5L.palText(s.pallets, unk))}</span>`;
  // «PE» (owner 2/11): the Weekly International's own chip (.wi4-pe), over the pallets in the 50px ΠΑΛ. cell (beside
  // them it pushed the «+» out); titled with the clients whose loads exchange pallets (WN5L side.pe).
  if (!s.pe) return pal;
  const who = s.pe.clients.length ? ' · ' + s.pe.clients.join(', ') : '';
  return `<span class="wn5-palst"><span class="wi4-pe" title="${_esc('Ανταλλαγή παλετών' + who)}">PE</span>${pal}</span>`;
}
// 072b tiles (Figma H1 2120:7738, H3 2123:7735, Ε5 2140:7810): one tile per segment, side by side, no «/». The
// ΑΡΧΙΚΟ keeps a straight 3px line at the column's edge; every next tile has a slanted left side in its colour (CSS).
// The words are WN5L's tiles (one source with the model, T4 _tile: plate + driver, or partner + rate / «κόμιστρο
// λείπει», Ε-13 / decision 41). No time, no trailer, no «κύκλος n/m» on a tile — the ↳ row, the card and the sheet
// say those. A click on a tile opens the cycle card (H6, T25); until that file exists the click does nothing.
const SEG_GR = Object.freeze({ initial: 'ΑΡΧΙΚΟ', intermediate: 'ΕΝΔΙΑΜΕΣΟ', final: 'ΤΕΛΙΚΟ' });
const SEG_LABELS = Object.keys(SEG_GR);
const _segAttr = (l) => (SEG_LABELS.includes(l) ? ` data-seg-label="${l}"` : '');
function _tilesHTML(r) {
  const tile = (t) => {
    const lab = SEG_LABELS.includes(t.label) ? t.label : '';
    const gr = SEG_GR[lab] || '';
    return `<button type="button" class="wn5-tile ${t.type}" data-seg="${_id(t.segmentId)}" data-label="${lab}" title="${_esc([gr, t.line1, t.line2].filter(Boolean).join(' · '))}"`
      + ` onclick="event.stopPropagation();if(window.WN5Hand)WN5Hand.cycleCard(${_id(r.rtId)})"><span class="wn5-tl-bg" aria-hidden="true"></span>`
      + `<span class="wn5-tl-1"><span class="wn5-tl-l">${gr}</span><span class="wn5-tl-p">${_esc(t.line1)}</span></span>`
      + `<span class="wn5-tl-d${t.missing ? ' wn5-missing' : ''}">${_esc(t.line2)}</span></button>`;
  };
  return `<div class="wn5-tiles n${r.tiles.length}">${r.tiles.map(tile).join('')}</div>`;
}
// A reason the map does not know is said («άλλος λόγος · <code>») and logged (principle 1), never a silent blank.
// Logged once per code per page load: every repaint calls this, and a log row per repaint would bury the one signal.
const _segReasonLogged = new Set();
function _segReason(code) {
  const lr = WN5Lab.reasonLine(code);
  if (lr.unknown && !_segReasonLogged.has(String(code))) {
    _segReasonLogged.add(String(code));
    _logErr(new Error('wn5: unknown handover reason ' + code), 'WN5 tiles');
  }
  return lr.text;
}
// ⇄ in place of the → of the side where the next segment starts (Figma 2138:7745): one per side, even for two changes
// (H3 2139:7735). Only on a side whose arrow is drawn (its ΠΑΡΑΔΟΣΗ / ΠΡΟΣ cell has something).
function _hxOn(r, s, end) {
  if (!r.handovers || !r.handovers.length || !s) return false;
  if (!s.to.length && !end) return false;
  const ids = [...s.from, ...s.to].map((p) => p.stopId).concat(s.veroia ? [s.veroia.stopId] : [], end ? [end.stopId] : []);
  return r.handovers.some((x) => ids.includes(x.afterStopId));
}
const _hx = (r, s, end) => (_hxOn(r, s, end) ? ' wn5-hx' : '');
function _hxHTML(r, s, end) {
  if (!_hxOn(r, s, end)) return '';
  return `<span class="wn5-hand-x" title="Αλλαγή οχήματος" onclick="event.stopPropagation();if(window.WN5Hand)WN5Hand.cycleCard(${_id(r.rtId)})">⇄</span>`;
}
// ↳ «⇄ <point> · <day time> · <reason>» under the cycle (Figma H1 2138:7747; two changes = two entries by time, H3
// 2139:7737). The point is the dispatcher's own place_note, the time the segment's start: both the base's.
function _handRowHTML(r, ok) {
  if (!r.handovers || !r.handovers.length) return '';
  const items = r.handovers.slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).map((x) => {
    const when = x.at ? `${_dow(L().athensDay(x.at))} ${L().athensTime(x.at)}` : '—';
    return `<span class="wn5-hand-i">⇄ ${_esc(x.place_note || '—')} · ${_esc(when)}</span><span class="wn5-hand-s">·</span><span class="wn5-hand-i">${_esc(_segReason(x.reason))}</span>`;
  }).join('<span class="wn5-hand-gap"></span>');
  return `<div class="wn5-sub wn5-hand${_dc(ok && r.rowDim)}" data-qi="${_esc(r.key)}" data-key="hand:${_id(r.rtId)}" data-rt="${_id(r.rtId)}">`
    + `<span class="wn5-c-idx"><span class="wn5-hand-ar">↳</span></span><span class="wn5-hand-sp"></span>${items}</div>`;
}
// The icons after a waiting load's assignment: «Στον πίνακα φορτίων» and «⋯» → «Σπάσε…». ONE drawing for a ΠΡΟΣ ΑΝΑΘΕΣΗ
// row and a local pickup of «ΤΟΠΙΚΑ» (owner 9/12): nothing a row could do is lost when the pickup moved there.
function _waitTailHTML(r) {
  // «⋯» → «Σπάσε…» of one load the base allows to split (WN5L canSplit): at its loading point (114, owner 8/11, 25/11)
  // or at Veroia (owner 8/12). A local pickup keeps it too: it waits at its own loading point like any other (26/11).
  const more = r && r.canSplit && typeof WN5Hub !== 'undefined'
    ? `<button type="button" class="wn5-wmore" aria-label="Περισσότερα" title="Σπάσε σε μέρη" onclick="event.stopPropagation();WN5Hub.waitMore(${_id(r.pieceIds[0])}, this)">⋯</button>` : '';
  // owner 8/12 («να μπουν στον πίνακα κατευθείαν»): one press sends the row's order to the load board and opens it there
  // (WN5Act toBoard); the row leaves by board_sent. Only while the board is open to all (WN_LOADS) and the row is an order
  // and only when the board would show it (owner 9/12: the icon on a W50 row only said «μένει εδώ»): WN5L.boardEarly,
  // the same rule WN5Act.toBoard keeps as its safety net
  const toB = r && r.group && typeof WN5Loads !== 'undefined' && WN5Loads.on() && !_boardEarly(r.group)
    // an icon of the «⋯»'s size: a word here cut «ΠΡΟΣ ΑΝΑΘΕΣΗ» to «ΠΡΟ…» at 1440 (shots 8/12); the words are its title
    ? '<button type="button" class="wn5-tob" data-act="to-board" aria-label="Στον πίνακα φορτίων" title="Στον πίνακα φορτίων: στέλνεται και ανοίγει εκεί">'
      + '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 9.5V13h12V9.5M8 2.5v7M5 6.5l3 3 3-3"/></svg></button>' : '';
  return toB + more;
}
// Every piece of the order (waiting and at the hub), as WN5Act sends it, against the board's start day (WN5L.boardEarly)
function _boardEarly(g) {
  const b = _board || {};
  const same = (x) => (g.order_id != null ? x.order_id === g.order_id : x.nat_order_id === g.nat_order_id);
  const items = [...(b.waiting || []).filter(same).map((x) => Object.assign({ at_hub: false }, x)),
    ...(b.hub || []).filter(same).map((x) => Object.assign({ at_hub: true }, x))];
  // the model's hub, as WN5Act.toBoard reads it: the icon and the send never disagree on a piece's side (code review 9/12)
  const hub = _m && _m.hubId != null ? _m.hubId : null;
  return L().boardEarly(items, hub, typeof WN_LOADS_FROM === 'string' ? WN_LOADS_FROM : '');
}
function _boxHTML(t, r) {
  // «ΠΡΟΣ ΑΝΑΘΕΣΗ» opens the assignment window (wired by the actions file, Task T12). A waiting row of one side names
  // the side it assigns, «ΑΝΟΔΟΣ →» / «← ΚΑΘΟΔΟΣ» (owner 28/10, live fix 3): the ΑΝΑΘΕΣΗ column is shared (H1 grid).
  // Red, as the Weekly International's empty assignment (owner 8/11; it replaces 2a's quiet grey mark of 1/11). The
  // side it assigns is the one with content — no «← ΚΑΘΟΔΟΣ» line.
  if (t.type === 'un') {
    // a local pickup (owner 25/11) is no truck's work: since 9/12 it is drawn in «ΤΟΠΙΚΑ» (_localsHTML), never as a row
    return '<button type="button" class="wi4-box un" data-act="assign" title="Ανάθεση οχήματος"><span class="wi4-l1">ΠΡΟΣ ΑΝΑΘΕΣΗ</span></button>' + _waitTailHTML(r);
  }
  // The tile is 28px high: a long name is cut by the wi4 rule with a visible «…» and stays whole in title. A tile with
  // nothing under the name (a partner without a plate, 2i) gives the name both lines.
  if (!t.line2) return `<span class="wi4-box ${t.type} wn5-box1"><span class="wi4-l1" title="${_esc(t.line1)}">${_esc(t.line1)}</span></span>`;
  return `<span class="wi4-box ${t.type}"><span class="wi4-l1${t.type === 'own' ? ' wi4-plate' : ''}" title="${_esc(t.line1)}">${_esc(t.line1)}</span>`
    + `<span class="wi4-l2${t.missing ? ' wn5-missing' : ''}" title="${_esc(t.line2)}">${_esc(t.line2)}</span></span>`;
}
// «↳ Φόρτωση με τοπικό» under its row (Figma 2011:7745 row 3): who, when, for which stop. It dims with the stop it
// serves (the base's flag of that stop): the board carries no flag of its own for a local move.
function _localHTML(r, lm, ok) {
  const time = [lm.time_from, lm.time_to].filter(Boolean).map((t) => String(t).slice(0, 5)).join('–');
  return `<div class="wn5-sub${_dc(ok && lm.dim)}" data-qi="${_esc(r.key)}" data-key="local:${_id(lm.local_move_id)}" data-stop="${_id(lm.stopId)}">`
    // «↳» in the 48px index column, as the ⇄ sub-row's (.wn5-hand-ar, Figma 2011:7745 / H1): the text then starts at the
    // ΚΑΘΟΔΟΣ chip column. The space between the two cells is no grid item; it keeps «↳ Φόρτωση» in the row's text.
    + '<span class="wn5-c-idx"><span class="wn5-hand-ar">↳</span></span> '
    // 095: a day other than the stop's (loaded the evening before) is allowed and marked amber, never refused
    + `<span class="wn5-sub-t"><b>Φόρτωση με τοπικό</b> · ${_esc(lm.driver || 'χωρίς οδηγό')} · ${lm.otherDay ? `<span class="wn5-oday" title="Άλλη ημέρα από τη στάση">${_esc(_dl(lm.move_date))}</span>` : _esc(_dl(lm.move_date))}${time ? ' ' + _esc(time) : ''}`
    + (lm.pickup
      // a pickup (Figma 2011:8305): what is loaded there → Βέροια, then the delivery it is for (none named when the
      // leg unloads at Veroia or off this cycle — never the pickup's own place after «για»)
      ? ` · ${_esc(lm.pickup.who ? `${lm.pickup.who}, ${lm.pickup.place}` : lm.pickup.place)} → Βέροια · ${_esc(_pal(lm.pickup.pallets, lm.pickup.palUnknown))}`
        + (lm.forStops && lm.forStops.length ? ` · για ${lm.forStops.map((f) => `${_esc(f.name)}${f.n ? ` (στάση ${f.n})` : ''}`).join(', ')}` : '')
      : `${lm.stopName ? ` · για ${_esc(lm.stopName)}${lm.stopN ? ` (στάση ${lm.stopN})` : ''}` : ''}`)
    // T17: the cancel of THIS loading (no request_id); the id is the board's local_move_id
    + `<button type="button" class="wi4-link wn5-sub-x" data-act="local-cancel" data-lm="${_id(lm.local_move_id)}">Ακύρωση</button></span></div>`;
}
// Owner 8/11 («να εμφανίζονται και στην άλλη ολόκληρα όμως με ένα διακριτικό», «15 · W45»): a cycle of another week
// is its whole row here, and its number cell is the mark: the number it has on ITS week's board and that week, which
// is a link to the row there. It replaces 3d's one thin «συνέχεια από W44» line (1/11). The number comes from that
// board (_awayKick); until it lands «…», and a week that could not be read is «?» with the reason in the title.
function _awayNoHTML(r) {
  const w = typeof TmsWeek !== 'undefined' ? TmsWeek.numOf(r.away.week) : null;
  const mine = _away.for === _board;
  const a = mine ? _away.nums.get(r.rtId) : null;
  const failed = mine && _away.failed.has(r.away.week);
  const wait = !mine || _away.pending.has(r.away.week);
  const wl = w ? 'W' + w : 'άλλη εβδομάδα';
  const t = a ? `Φορτηγό της ${wl}: ο αριθμός του εκεί είναι ${a.n}`
    : failed ? `Φορτηγό της ${wl}: το Εβδομαδιαίο της ${wl} δεν διαβάστηκε — ο αριθμός του δεν φαίνεται`
      : wait ? `Φορτηγό της ${wl}: ο αριθμός του διαβάζεται`
        : `Φορτηγό της ${wl}: δεν βρέθηκε αριθμός στο Εβδομαδιαίο εκείνης`;
  const n = a ? String(a.n) : failed ? '?' : wait ? '…' : '—';
  // the press moves by whole weeks from the week on screen (WNATL.week has no year: «W1» seen from W52 is week 53,
  // the January the strip walks into — never W1 of this year; code review high 8/11)
  const step = _m && DAY_RE.test(String(_m.week)) ? Math.round((Date.parse(r.away.week + 'T12:00:00Z') - Date.parse(_m.week + 'T12:00:00Z')) / 6048e5) : null;
  const to = step != null && window.WNATL && Number.isInteger(window.WNATL.week) ? window.WNATL.week + step : null;
  const go = w && to != null ? `<button type="button" class="wn5-awk" title="${_esc(t + ' — άνοιγμα της ' + wl)}" onclick="WN5._goRow(${to}, '${_esc(r.key)}')">${_esc(wl)}</button>`
    : `<span class="wn5-awk">${_esc(wl)}</span>`;
  return `<span class="wn5-awno" title="${_esc(t)}"><span class="wi4-no">${_esc(n)}</span>${go}</span>`;
}
// The week of a row and the row itself, shown once its board has painted (focusRow after render, never a guess)
function _goRow(w, key) {
  if (!Number.isInteger(Number(w)) || !active()) return;
  _focusAfter = String(key);
  _week(Number(w));
}
// ═══ end of rows ═══

// ═══ ✈ row menu (Figma 2011:8858) ═══
// Each Task appends its line to WN5.MENU_ITEMS; `order` keeps the Figma order whatever the order of the Tasks:
// 10 Άνοιγμα παραγγελιών · 20 Ανάθεση · 30 Νέα παραγγελία · 40 Φόρτωση με τοπικό · 50 Σπάσιμο · 60 Εκτύπωση ·
// 70 Αντιγραφή πινακίδων · 80 Αλλαγή οχήματος… · 90 Καθαρισμός (danger, after a separator).
function rowMenu(ev, rtId) {
  try { if (ev && ev.stopPropagation) ev.stopPropagation(); } catch (_) {}
  _closeMenu();
  if (!active() || !ID_RE.test(String(rtId))) return;
  const row = _rowOf(rtId);
  if (!row) return;
  const items = WN5.MENU_ITEMS.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
  const el = document.createElement('div');
  el.id = 'wn5-menu';
  el.className = 'wn5-menu';
  el.setAttribute('role', 'menu');               // core/ui.js: ←/→ never change the week under an open menu
  el.setAttribute('data-wn5-overlay', 'menu');
  el.innerHTML = `<div class="wn5-m-hd"><span class="wi4-l1">${_esc(_menuTitle(row))}</span><span class="wi4-l2">${_esc(_menuSub(row))}</span></div>`
    + items.map((it) => (it.danger ? '<div class="wn5-m-sep" role="separator"></div>' : '') + _menuItemHTML(it, rtId)).join('');
  document.body.appendChild(el);
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-item]');
    if (!b) return;
    const id = b.getAttribute('data-item');
    if (b.getAttribute('aria-haspopup') === 'menu') { _subToggle(el, id); return; }   // a «›» line opens its submenu
    const it = _menuFind(items, id);
    _closeMenu();
    // ✈ audit 8/11: a line that throws before its window opens went to the error log only, the click did nothing.
    // It is said too (principle 1); the async lines' rejections are said by the app's own handler (app.html).
    if (it && typeof it.run === 'function') {
      try { it.run(Number(rtId), e); } catch (err) {
        _logErr(err, 'weekly natl v5: menu ' + it.id);
        if (typeof toast === 'function') toast(`«${it.label}» δεν άνοιξε: ${String((err && err.message) || err)}`, 'danger');
      }
    }
  });
  // → opens the submenu of a «›» line, ← closes it and goes back to its line (Figma 2011:8858). Stopped here, so the
  // week never moves under an open menu (core/ui.js also checks role=menu).
  el.addEventListener('keydown', (e) => {
    const b = e.target && e.target.closest ? e.target.closest('[data-item]') : null;
    if (!b) return;
    if (e.key === 'ArrowRight' && b.getAttribute('aria-haspopup') === 'menu') { e.preventDefault(); e.stopPropagation(); _subToggle(el, b.getAttribute('data-item'), true); }
    else if (e.key === 'ArrowLeft' && b.closest('[data-sub]')) {
      e.preventDefault(); e.stopPropagation();
      const id = b.closest('[data-sub]').getAttribute('data-sub');
      _subToggle(el, id, false);
      const pb = el.querySelector(`[data-item="${id}"]`);
      if (pb) pb.focus();
    }
  });
  // Figma 2011:8858: the menu opens to the right of the ✈, its top on the row's top.
  const btn = ev && ev.currentTarget && ev.currentTarget.getBoundingClientRect ? ev.currentTarget : null;
  const a = btn ? btn.getBoundingClientRect() : { right: 120, top: 120 };
  const rowEl = btn && btn.closest ? btn.closest('.wn5-row') : null;
  const top = rowEl ? rowEl.getBoundingClientRect().top : a.top;
  el.style.left = Math.max(8, Math.min(a.right + 4, window.innerWidth - el.offsetWidth - 8)) + 'px';
  el.style.top = Math.max(8, Math.min(top, window.innerHeight - el.offsetHeight - 8)) + 'px';
  const first = el.querySelector('[role="menuitem"]');
  if (first) first.focus();
}
// One line per Figma item (2011:8858, 8 lines under the head): a line with `children` is «label ›» and its submenu (role=menu,
// hidden until opened), so the same label is never drawn twice; `count` is the number on the right.
function _menuItemHTML(it, rtId) {
  let n = null;
  if (typeof it.count === 'function') { try { n = it.count(rtId); } catch (err) { _logErr(err, 'weekly natl v5: menu count ' + it.id); } }
  const kids = Array.isArray(it.children) && it.children.length > 0;
  const tail = (it.sub ? `<span class="wi4-l2">${_esc(it.sub)}</span>` : '') + (Number.isFinite(n) ? `<span class="wn5-m-n">${n}</span>` : '')
    + (kids ? '<span class="wn5-m-ar" aria-hidden="true">›</span>' : '');
  let h = `<button type="button" role="menuitem" class="wn5-m-i${it.danger ? ' danger' : ''}" data-item="${_esc(it.id)}"${kids ? ' aria-haspopup="menu" aria-expanded="false"' : ''}>`
    + `<span class="wi4-l1">${_esc(it.label)}</span>${tail}</button>`;
  if (kids) {
    h += `<div class="wn5-m-sub" role="menu" data-sub="${_esc(it.id)}" hidden>`
      + it.children.map((c) => `<button type="button" role="menuitem" class="wn5-m-i" data-item="${_esc(c.id)}"><span class="wi4-l1">${_esc(c.label)}</span></button>`).join('')
      + '</div>';
  }
  return h;
}
function _menuFind(items, id) {
  for (const it of items) {
    if (it.id === id) return it;
    for (const c of it.children || []) if (c.id === id) return c;
  }
  return null;
}
// Open (true) / close (false) / toggle one submenu; any other open one closes. The flyout sits beside its line.
function _subToggle(menu, id, open) {
  const sub = menu.querySelector(`[data-sub="${id}"]`);
  const btn = menu.querySelector(`[data-item="${id}"]`);
  if (!sub || !btn) return;
  const on = open === undefined ? sub.hidden : open;
  for (const o of menu.querySelectorAll('[data-sub]')) {
    if (o === sub) continue;
    o.hidden = true;
    const ob = menu.querySelector(`[data-item="${o.getAttribute('data-sub')}"]`);
    if (ob) ob.setAttribute('aria-expanded', 'false');
  }
  sub.hidden = !on;
  btn.setAttribute('aria-expanded', String(on));
  if (on) {
    sub.style.top = btn.offsetTop + 'px';
    const f = sub.querySelector('[role="menuitem"]');
    if (f) f.focus();
  }
}
// The labels of the ✈ menu of a row, in order, «›» lines with their children — what the rigs hold to Figma.
function _menuItems(rtId) {
  return WN5.MENU_ITEMS.slice().sort((a, b) => (a.order || 0) - (b.order || 0))
    .map((it) => ({ id: it.id, label: it.label, children: (it.children || []).map((c) => c.label) }));
}
function _menuTitle(row) {
  const c = _cycleOf(row.rtId);
  // plates · driver, or the partner (owner 31/10: no RT code, no «κύκλος n/m» on the board)
  return (c && ([c.truck, c.driver].filter(Boolean).join(' · ') || c.partner)) || '—';
}
function _menuSub(row) {
  const s = row.kath || row.anod;
  if (!s || !s.day) return '';
  return _dl(s.day) + (row.kath && row.kath.veroia ? ` · Βέροια ${_winTxt(row.kath.veroia.from, row.kath.veroia.to, row.kath.veroia.allDay)}` : '');
}
function _closeMenu() { const m = document.getElementById('wn5-menu'); if (m) m.remove(); }
// Ε-22: only the cycle's truck and trailer — nothing of the hub, nothing of a VS (Veroia is never shown to a
// client). A partner's cycle has no plates on the board: copyPlates says so instead of copying nothing.
function _platesOf(rtId) {
  const c = _cycleOf(rtId);
  return c && typeof platesText === 'function' ? platesText(c.truck, c.trailer, null) : '';
}
// ✈ «Παράδοση με τοπικό › Κάθοδος | Άνοδος»: the vehicle change opened at the side's first delivery (its place and
// day), titled for what it is. A side without a delivery is said, never an empty form.
function localDelivery(rtId, side) {
  const r = _rowOf(rtId);
  const s = r && (side === 'ANODOS' ? r.anod : r.kath);
  const p = s && !s.gap && s.to && s.to.length ? s.to[0] : null;
  const sideW = side === 'ANODOS' ? 'Άνοδος' : 'Κάθοδος';
  if (!p) {
    if (typeof toast === 'function') toast(`Το δρομολόγιο δεν έχει παράδοση στην ${side === 'ANODOS' ? 'άνοδο' : 'κάθοδο'}.`, 'warn');
    return false;
  }
  return WN5Hand.change(Number(rtId), { title: 'Παράδοση με τοπικό · ' + sideW, day: p.day || '', place: p.name || '', note: 'Παράδοση με τοπικό' });
}
function copyPlatesOf(rtId) {
  const text = _platesOf(rtId);
  return typeof copyPlates === 'function' ? copyPlates(text) : false;
}

// ═══ ✈ «Διαδρομή»: the shared route diagram of one row (owner 8/11, change 4) ═══
// The same vertical diagram as «Παραγγελίες › Εβδομάδα» and «Παλέτες › Εβδομάδα» (core/route-diagram.js, adapter
// boardCycle; docs/route-diagram/DESIGN.md §4), drawn from the board this screen already read (GET /plan/board):
// no new read, nothing to save in it. A light panel on the right, as the Orders week card (480px; × and Esc close),
// so the board's rows stay as they are. A repaint of the board (a save, ↻) redraws it from the new board, so it never
// shows a route the base has changed since; a row gone from the week is said in red, never an old drawing.
let _rdRt = null;
function _rdCtx() {
  const A = RouteDiagramAdapters;
  const ctx = { today: A.athensDay(new Date().toISOString()) };
  // the hub as the board's model takes it (_modelOpts, else the base facts): without it the Veroia stop of a VS would
  // draw as an ordinary stop, not «Cross-dock · Βέροια»
  const mo = _modelOpts();
  const hub = mo.hubId != null ? mo.hubId : (_board ? L().hubFromBoard(_board, []) : null);
  if (hub != null) ctx.hubId = hub;
  // The board names no city or country. Both from catalogues the screen already holds: the city from GET /plan/lookups
  // (PlanIds.place), the country from the reference LOCATIONS through the place's legacy id (OrdersCommon._locMeta).
  // Not loaded → the function is not given and the diagram prints no country: never «χώρα;» from a read that failed.
  if (_idsOk && typeof PlanIds !== 'undefined' && typeof PlanIds.place === 'function') {
    ctx.cityOf = (id) => { const p = PlanIds.place(Number(id)); return p && p.city ? p.city : null; };
    if (typeof OrdersCommon !== 'undefined' && !OrdersCommon.locationsFailed && typeof OrdersCommon._locMeta === 'function') {
      ctx.countryOf = (id) => {
        const p = PlanIds.place(Number(id));
        const lm = p && p.legacy_id ? OrdersCommon._locMeta(p.legacy_id) : null;
        // no reference record for it (no name): unknown, not missing — undefined prints nothing
        if (!lm || !lm.name) return undefined;
        return lm.cc || null;
      };
    }
  }
  return ctx;
}
const _rdMsg = (txt) => `<div class="rd"><div class="rd-note" data-tone="red">${_esc(txt)}</div></div>`;
function _rdBodyHTML(rtId) {
  const c = _cycleOf(rtId);
  if (!c) return _rdMsg('Το φορτηγό δεν είναι πια σε αυτή την εβδομάδα — η διαδρομή δεν σχεδιάζεται.');
  // a stale app.html without core/route-diagram.js (service worker mid-update) lands in the catch below: said in
  // the panel like any other failure, never an uncaught error behind a menu line that opens nothing
  try {
    return RouteDiagram.render(RouteDiagramAdapters.boardCycle(c, _rdCtx()));
  } catch (e) {
    // the cause goes to the log; the dispatcher reads plain words (owner 31/10)
    _logErr(e, 'weekly natl v5: route diagram');
    return _rdMsg('Η διαδρομή δεν σχεδιάστηκε.');
  }
}
// truck · driver (or the partner) · its days — never a code (owner 31/10, 8/11)
function _rdSub(rtId) {
  const c = _cycleOf(rtId);
  if (!c) return '';
  const who = [c.truck, c.driver].filter(Boolean).join(' · ') || c.partner || 'Χωρίς ανάθεση';
  const days = c.date_start ? _dl(c.date_start) + (c.date_end && c.date_end !== c.date_start ? ' → ' + _dl(c.date_end) : '') : '';
  return [who, days].filter(Boolean).join(' · ');
}
function routeOpen(rtId) {
  if (!active() || !ID_RE.test(String(rtId))) return false;
  _rdClose();
  _rdRt = Number(rtId);
  const el = document.createElement('aside');
  el.className = 'wn5-rdp';
  el.setAttribute('data-wn5-overlay', 'route');   // _cleanup removes it when the board leaves
  el.setAttribute('role', 'dialog');               // core/ui.js: ←/→ never move the week under it
  el.setAttribute('aria-label', 'Διαδρομή');
  el.innerHTML = '<div class="wn5-rdp-h"><b>Διαδρομή</b><span data-rd-sub></span>'
    + '<button type="button" class="wn5-rdp-x" aria-label="Κλείσιμο">×</button></div><div class="wn5-rdp-b" data-rd-body></div>';
  el.querySelector('.wn5-rdp-x').addEventListener('click', _rdClose);
  document.body.appendChild(el);
  _rdFill();
  el.querySelector('.wn5-rdp-x').focus();
  return true;
}
function _rdFill() {
  const el = document.querySelector('body > .wn5-rdp');
  if (!el || _rdRt == null) return;
  el.querySelector('[data-rd-sub]').textContent = _rdSub(_rdRt);
  el.querySelector('[data-rd-body]').innerHTML = _rdBodyHTML(_rdRt);
}
function _rdClose() {
  _rdRt = null;
  try { document.querySelectorAll('body > .wn5-rdp').forEach((x) => x.remove()); } catch (_) {}
}

// ═══ Session hooks (installed once, at the first paint; every one starts with the v5 guard) ═══
function _install() {
  if (_installed) return;
  _installed = true;
  const content = document.getElementById('content');
  // The router has no leave hook (as for v4): a page change replaces #content's children.
  if (content && typeof MutationObserver === 'function') {
    new MutationObserver(() => { if (!content.querySelector('.wn5')) _cleanup(); }).observe(content, { childList: true });
  }
  // The window or the sidebar changed #content's width: «Ενημερώθηκε» is measured again (_fitUpd).
  // The points of each cell follow its width too (_layoutPts): the window, the sidebar, or the table shown again after
  // a search with no match all change #content's size.
  if (content && typeof ResizeObserver === 'function') new ResizeObserver(() => { if (active()) { _fitUpd(); if (content.querySelector('.wn5')) _layoutPts(); } }).observe(content);
  // ...and when a web font lands after the paint (the swap widens the words, not #content: _fitAfterFonts).
  try { if (document.fonts && typeof document.fonts.addEventListener === 'function') document.fonts.addEventListener('loadingdone', () => { if (active() && document.querySelector('#content .wn5')) _fitUpd(); }); } catch (_) {}
  // A click outside the open ✈ menu closes it (capture: before any other handler acts on the click).
  document.addEventListener('click', (e) => {
    if (!document.getElementById('wn5-menu')) return;
    if (e.target && e.target.closest && e.target.closest('#wn5-menu, .wi4-plane')) return;
    _closeMenu();
  }, true);
  document.addEventListener('keydown', _onKey, true);
  // the pointer's place, for the anchor of a repaint (_anchorTake); read only, never acted on
  document.addEventListener('pointermove', (e) => { _ptr = { x: e.clientX, y: e.clientY }; }, { capture: true, passive: true });
  // One stop or two per point column (_visPts) is chosen at paint: crossing 1600px repaints from the board on hand.
  try {
    const mq = typeof window.matchMedia === 'function' ? window.matchMedia(NARROW_MQ) : null;
    if (mq && typeof mq.addEventListener === 'function') mq.addEventListener('change', () => { if (active() && _board && document.querySelector('#content .wn5')) paint(); });
  } catch (_) { /* the layout stays as painted: wrapped, never cut */ }
}
function _onKey(e) {
  if (!active() || !document.querySelector('#content .wn5')) return;
  if (e.key === 'Escape' && document.getElementById('wn5-menu')) { _closeMenu(); e.preventDefault(); e.stopPropagation(); return; }
  // Esc closes the «Διαδρομή» panel only when no window stands over it: a v5 window's own Esc is that window's. Only a
  // window on screen counts (the app's #modal stays in the page, hidden, with role=dialog aria-modal).
  const over = () => [...document.querySelectorAll('[role="dialog"][aria-modal="true"], [role="alertdialog"]')].some((x) => x.getClientRects().length > 0);
  if (e.key === 'Escape' && document.querySelector('body > .wn5-rdp') && !over()) {
    _rdClose(); e.preventDefault(); e.stopPropagation(); return;
  }
  // «/» focuses the search, as on the Weekly International — never while typing in a field.
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey
      && !(e.target && e.target.closest && e.target.closest('input, textarea, select, [contenteditable="true"]'))) {
    e.preventDefault();
    searchFocus();
  }
}
// ═══ ONE top bar (Figma 2120:7825 «Top bar 60px», as on 2011:7745) ═══
// The frame draws title, range, ↻, week tabs, actions, bell and avatar in ONE 60px bar; the app's own bar stacked over
// the board's repeated the title and cost ~56px of a 900px screen (whole-frame r3). This is the Weekly International
// v4 mechanism (modules/weekly_intl_v2.js _topMount, owner 11/10), mirrored here because WIV2's functions are private
// and its page-leave observer removes #wi4-top / wi4-top-on whenever WIV2 is not active — i.e. at every v5 paint. So
// v5 has its own slot (#wn5-top, class "wi4 wn5" so every `.wi4 …` / `.wn5 …` rule still reaches the bar) and its own
// body class (wn5-top-on, assets/style.css wn5 block). The bar is painted with the board, then moved; _cleanup (page
// left, «Παλιά προβολή», a failed paint → old board) takes it out and the app's own title and Sign out come back.
function _bar() { return document.querySelector('#wn5-top > .wn5-bar') || document.querySelector('#content > .wn5 > .wn5-bar'); }
function _topMount() {
  const tb = document.querySelector('.main > .topbar');
  const bar = document.querySelector('#content > .wn5 > .wn5-bar');
  if (!tb || !bar) return;   // no app top bar (a bare page): the bar stays on the board, as before
  let slot = document.getElementById('wn5-top');
  if (!slot) {
    slot = document.createElement('div');
    slot.id = 'wn5-top';
    slot.className = 'wi4 wn5 wn5-top';
    tb.insertBefore(slot, tb.querySelector('.topbar-right'));
  }
  slot.replaceChildren(bar);
  document.body.classList.add('wn5-top-on');
  _umenuMount();
  // measured after wn5-top-on: that class hides the name, the role and Sign out, which changes .topbar-right's width
  _topFit();
  _topWatch();
}
// The frame centres the week tabs between the title's left edge and the avatar's right edge (2120:7826 and 2120:7861
// are both 663 wide, the bell and the avatar INSIDE the right one). Here they are the app's .topbar-right, outside the
// bar's grid: the slot reaches under it by its width + the top bar's gap (--wn5-tr) and the actions step back by as
// much (CSS), so the two side tracks are equal again. The variable lives on the slot and leaves with it.
function _topFit() {
  const slot = document.getElementById('wn5-top');
  const tb = slot && slot.parentElement, tr = tb && tb.querySelector('.topbar-right');
  if (!tr) return;
  const w = tr.getBoundingClientRect().width + (parseFloat(getComputedStyle(tb).columnGap) || 0);
  slot.style.setProperty('--wn5-tr', w + 'px');
}
// ONE observer on the app's top bar and its right end (the undo button appears there without the bar changing size).
let _topRO = null;
function _topWatch() {
  const tb = !_topRO && typeof ResizeObserver === 'function' && document.querySelector('.main > .topbar');
  if (!tb) return;
  _topRO = new ResizeObserver(() => { if (document.getElementById('wn5-top')) { _topFit(); _fitUpd(); } });
  _topRO.observe(tb);
  const tr = tb.querySelector('.topbar-right');
  if (tr) _topRO.observe(tr);
}
function _topUnmount() {
  const slot = document.getElementById('wn5-top');
  if (slot) slot.remove();
  try { document.body.classList.remove('wn5-top-on'); } catch (_) {}
  _umenuUnmount();
}
// Name, role and Sign out behind the avatar (the frame ends the bar with the avatar «Δ» alone), as WIV2 does: built
// from what the app wrote in the chip, so it never disagrees with it. Never a bar without a way to sign out.
let _umenu = null;
function _umenuTog(ev) {
  if (!_umenu) return;
  if (ev && ev.target && _umenu.contains(ev.target)) return;
  if (ev) ev.stopPropagation();
  const open = _umenu.hidden;
  _umenu.hidden = !open;
  if (_umenu.parentElement) _umenu.parentElement.setAttribute('aria-expanded', String(open));
  if (open) document.addEventListener('click', _umenuClose, { once: true });
}
function _umenuClose() {
  if (!_umenu) return;
  _umenu.hidden = true;
  if (_umenu.parentElement) _umenu.parentElement.setAttribute('aria-expanded', 'false');
}
// Esc, Enter and Space stop here; inside the menu the button keeps its own Enter/Space. The open menu owns ↓/↑/Home/End.
function _umenuKey(ev) {
  if (!_umenu) return;
  const chip = _umenu.parentElement;
  if (!_umenu.hidden && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(ev.key)) {
    const its = [..._umenu.querySelectorAll('[role="menuitem"]')];
    if (!its.length) return;
    ev.preventDefault(); ev.stopPropagation();
    const i = its.indexOf(document.activeElement), last = its.length - 1;
    const k = ev.key === 'Home' ? 0 : ev.key === 'End' ? last
      : ev.key === 'ArrowDown' ? (i < 0 || i === last ? 0 : i + 1) : (i <= 0 ? last : i - 1);
    its[k].focus();
    return;
  }
  if (ev.key !== 'Escape' && ev.key !== 'Enter' && ev.key !== ' ') return;
  ev.stopPropagation();
  if (ev.key === 'Escape') { ev.preventDefault(); _umenuClose(); if (chip) chip.focus(); return; }
  if (_umenu.contains(ev.target)) return;
  ev.preventDefault(); _umenuTog(ev);
  if (!_umenu.hidden) { const f = _umenu.querySelector('[role="menuitem"]'); if (f) f.focus(); }
}
function _umenuOut(ev) {
  if (!_umenu || _umenu.hidden) return;
  const chip = _umenu.parentElement;
  if (ev.relatedTarget && chip && !chip.contains(ev.relatedTarget)) _umenuClose();
}
// The chip's button attributes, set on every mount AND once more after the current task: leaving the Weekly
// International for v5, WIV2's page-leave MutationObserver runs its _umenuUnmount in the microtasks AFTER v5's paint
// mounted this menu and strips them unconditionally — and a cached week paints only once, so a later paint cannot be
// relied on. Without this the chip stayed unfocusable and «Αποσύνδεση» mouse-only (whole-frame fix round 1).
function _umenuReapply() { if (_umenu && _umenu.isConnected && _umenu.parentElement) _umenuChip(_umenu.parentElement); }
function _umenuChip(chip) {
  const name = (document.getElementById('userName') || {}).textContent || '';
  chip.setAttribute('role', 'button');
  chip.setAttribute('tabindex', '0');
  chip.setAttribute('aria-haspopup', 'true');
  chip.setAttribute('aria-expanded', String(!!_umenu && !_umenu.hidden));
  chip.title = name ? name + ' — Αποσύνδεση' : 'Αποσύνδεση';
}
function _umenuMount() {
  const chip = document.querySelector('.topbar .user-chip');
  if (!chip) return;
  setTimeout(_umenuReapply, 0);   // after the observers of this task (WIV2's page-leave) have run
  if (_umenu) { _umenuReapply(); return; }
  const name = (document.getElementById('userName') || {}).textContent || '';
  const role = (document.getElementById('roleBadge') || {}).textContent || '';
  const m = document.createElement('div');
  m.className = 'wi4-umenu wn5-umenu';
  m.hidden = true;
  m.setAttribute('role', 'menu');
  m.innerHTML = `<div class="wi4-umenu-h">${_esc(name)}${role ? ` <span>· ${_esc(role)}</span>` : ''}</div>`
    + '<button type="button" role="menuitem" onclick="logout()">Αποσύνδεση</button>'
    // the assistant (core/ai-chat.js): its floating button covered the ΠΑΛ. column and its «+» while scrolling (owner
    // 1/11), so on this page it is hidden (CSS, body.wn5-top-on) and opened from here; after «Αποσύνδεση», which keeps
    // the first place (the keyboard lands on it)
    + (typeof _aicToggle === 'function' ? '<button type="button" role="menuitem" onclick="_aicToggle()">Νάκης · βοηθός</button>' : '');
  chip.appendChild(m);
  // the floating button is hidden (CSS) only while this menu holds the way to the assistant
  document.body.classList.toggle('wn5-aic-menu', typeof _aicToggle === 'function');
  chip.addEventListener('click', _umenuTog);
  chip.addEventListener('keydown', _umenuKey);
  chip.addEventListener('focusout', _umenuOut);
  _umenu = m;
  _umenuChip(chip);
}
function _umenuUnmount() {
  document.body.classList.remove('wn5-aic-menu');
  if (!_umenu) return;
  const chip = _umenu.parentElement;
  _umenu.remove();
  _umenu = null;
  document.removeEventListener('click', _umenuClose);
  if (!chip) return;
  chip.removeEventListener('click', _umenuTog);
  chip.removeEventListener('keydown', _umenuKey);
  chip.removeEventListener('focusout', _umenuOut);
  // Leaving v5 for the Weekly International: its paint may have put ITS menu on the chip before this observer ran —
  // the chip's button attributes are then its, not ours to take away.
  if (chip.querySelector('.wi4-umenu')) return;
  ['role', 'tabindex', 'aria-haspopup', 'aria-expanded', 'title'].forEach((a) => chip.removeAttribute(a));
}
function _cleanup() {
  try { if (typeof WN5Act !== 'undefined') WN5Act.closeAll(); } catch (_) {}   // no dialog survives the page it belongs to
  try { document.body.classList.remove('wn5-on'); } catch (_) {}
  try { _topUnmount(); } catch (e) { _logErr(e, 'weekly natl v5: top bar unmount'); }
  // Every body-level overlay of v5 carries data-wn5-overlay: one rule removes them all when the board leaves.
  try { document.querySelectorAll('body > [data-wn5-overlay]').forEach((el) => el.remove()); } catch (_) {}
}

// ═══ Search (Pantelis/owner 21/10, Figma 2036:7752) ═══
// ONE rule with the Weekly boards: fhSearchNorm / fhSearchBlob of core/form-helpers.js. Rows that do not match fade
// to .35, matches are raised — nothing is hidden while something matches; with no match at all the table hides until
// «Καθάρισμα ×» (Δ12 tile 6, Ε-29). Day heads, the ΕΠΟΜΕΝΑ band and the Veroia line
// carry no data-qi and never fade; a «↳» sub-row carries its row's key and goes with it.
const SEARCH_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/></svg>';
function _searchHTML(known) {
  return `<label class="wi4-search wn5-search">${SEARCH_ICON}<input id="wn5-search" type="text" placeholder="Αναζήτηση" autocomplete="off" aria-label="Αναζήτηση στον πίνακα"`
    + `${known ? '' : ' disabled'} value="${_esc(_qRaw)}" oninput="WN5.search(this.value)" onkeydown="WN5._searchKey(event)">`
    + '<span id="wn5-search-n" class="wi4-search-n"><span class="wi4-key">/</span></span></label>';
}
function _buildIndex(m) {
  _qi.clear();
  if (!m || typeof fhSearchBlob !== 'function') return;
  for (const d of m.days) for (const r of d.rows) _qi.set(r.key, fhSearchBlob(L().searchParts(r)));
}
function _applySearch(scroll) {
  const root = document.querySelector('#content .wn5');
  if (!root) return;
  const nq = _qRaw && typeof fhSearchNorm === 'function' ? fhSearchNorm(_qRaw) : '';
  const hits = [];
  root.querySelectorAll('[data-qi]').forEach((el) => {
    const hit = !!nq && (_qi.get(el.getAttribute('data-qi')) || '').includes(nq);
    el.classList.toggle('wi4-dim', !!nq && !hit);
    el.classList.toggle('wi4-sm', hit);
    // a local pickup in «ΤΟΠΙΚΑ» (owner 9/12) is found as its row was: counted and reached by Enter
    if (hit && (el.classList.contains('wn5-row') || el.classList.contains('wn5-loc-pick'))) hits.push(el);
  });
  if (_sIdx >= hits.length) _sIdx = 0;
  // a match among the folded old requests opens them (owner 25/11: folded, never hidden from a search)
  for (const el of hits) { const g = el.closest('details.wn5-dgrp-old'); if (g && !g.open) { g.open = true; _oldOpen = true; } }
  // and one in a folded «ΤΟΠΙΚΑ» opens it
  for (const el of hits) for (const sel of ['details.wn5-locals', 'details.wn5-loc-old']) { const lp = el.closest(sel); if (lp && !lp.open) { lp.open = true; if (sel === 'details.wn5-loc-old') _oldOpen = true; } }
  const n = document.getElementById('wn5-search-n');
  // Figma 2036:7902: «1/2» in the same key cap as «/». No match keeps the «/» cap (Δ12 2069:10409, never «0/0» and
  // never «—», which Δ12 keeps for an unknown count); the strip below says it in words.
  if (n) n.innerHTML = `<span class="wi4-key">${hits.length ? `${_sIdx + 1}/${hits.length}` : '/'}</span>`;
  const none = document.getElementById('wn5-snone');
  const empty = !!nq && !hits.length;
  // Δ12 tile 6 (approved 22/10, Ε-29): with no match the table hides until «Καθάρισμα ×»; the line says why. A
  // query with matches never hides anything (faded at .35 only).
  const rowsEl = document.getElementById('wn5-rows');
  if (rowsEl) rowsEl.hidden = empty;
  // the column heads go with the table (2069:10269: nothing under the strip)
  const cols = root.querySelector('.wn5-cols');
  if (cols) cols.hidden = empty;
  if (none) {
    none.hidden = !empty;
    none.innerHTML = empty
      ? `<b>ΑΝΑΖΗΤΗΣΗ</b><span class="wn5-snone-t"> · Κανένα αποτέλεσμα για «${_esc(_qRaw)}» στη W${_esc(String(window.WNATL && _wkNo(window.WNATL.week)))}</span> <button type="button" class="wi4-link" onclick="WN5.search('')">Καθάρισμα ×</button>`
      : '';
  }
  if (scroll && hits[_sIdx]) hits[_sIdx].scrollIntoView({ block: 'center' });
}
function search(q) {
  _qRaw = String(q == null ? '' : q);
  _sIdx = 0;
  const inp = document.getElementById('wn5-search');
  if (inp && inp.value !== _qRaw) inp.value = _qRaw;
  _applySearch(true);
}
function searchFocus() {
  const inp = document.getElementById('wn5-search');
  if (inp && !inp.disabled) { inp.focus(); inp.select(); }
}
function _searchKey(ev) {
  if (!ev) return;
  if (ev.key === 'Enter') {
    ev.preventDefault();
    const n = document.querySelectorAll('#content .wn5 .wn5-row.wi4-sm, #content .wn5 .wn5-loc-pick.wi4-sm').length;
    if (!n) return;
    _sIdx = (_sIdx + 1) % n;
    _applySearch(true);
  } else if (ev.key === 'Escape') {
    // stop here: core/ui.js would otherwise take the same Esc for the modal
    ev.preventDefault();
    ev.stopPropagation();
    search('');
    if (ev.target && ev.target.blur) ev.target.blur();
  }
}

// A row found again and shown (F50, owner 31/10): its day opened if the user folded it, scrolled
// into view, marked as the row in hand (.wn5-focus, until the next paint) and flashed once — the Weekly International's
// focusRow. false = no such row on this board (nothing scrolls).
function focusRow(key) {
  const k = String(key).replace(/["\\]/g, '');
  // a local pickup is an item of «ΤΟΠΙΚΑ» since owner 9/12: found there too, its folds opened (ux-review 9/12)
  const sel = `#content .wn5 .wn5-row[data-key="${k}"], #content .wn5 .wn5-loc-pick[data-key="${k}"]`;
  let el = document.querySelector(sel);
  const day = el && el.closest('.wn5-day.closed');
  if (day) { _dayTog(day.dataset.date); el = document.querySelector(sel); }
  if (!el) return false;
  for (const f of ['details.wn5-locals', 'details.wn5-loc-old']) { const d = el.closest(f); if (d && !d.open) d.open = true; }
  for (const x of document.querySelectorAll('#content .wn5 .wn5-focus')) x.classList.remove('wn5-focus');
  el.classList.add('wn5-focus', 'wn5-flash');
  try { el.scrollIntoView({ block: 'nearest' }); } catch (_) {}
  setTimeout(() => { if (el.isConnected) el.classList.remove('wn5-flash'); }, 1500);
  return true;
}
// ═══ Exports ═══
// ═══ The printed week (owner 10/11, «οκ το προχωράμε»; plates: «Ναι, με πινακίδα») ═══════════════════
// The national sheet is drawn by WeekPaper (core/week-paper.js) from the board JSON and the model this screen
// painted: nothing is recomputed here. The one extra read is the plate of the international truck of each Veroia
// Switch order: the board names an order by its id only, and its trip is in /costs/rt?order_ids= (the read
// core/rt-feed.js uses, open to the roles of this screen), 50 ids a call. A failed read is said and the sheet
// prints without plates («διεθνές ;»), never with a wrong or silently empty one.
async function _intlPlates(orderIds) {
  const ids = [...new Set(orderIds.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))];
  const out = new Map(ids.map((id) => [id, []]));
  if (!ids.length) return out;
  if (typeof plFetch !== 'function') throw new Error('week paper: core/pallet-feed.js is not loaded');
  // the cached catalogue of core/rt-feed.js where it is loaded (one reader of /costs/lookups)
  const lk = typeof _rtLookups === 'function' ? await _rtLookups() : await plFetch('/costs/lookups');
  const plateOf = (rt) => {
    const t = rt.truck_id != null ? ((lk && lk.trucks) || []).find((x) => x.id === rt.truck_id) : null;
    if (t && t.license_plate) return String(t.license_plate);
    const p = rt.partner_id != null ? ((lk && lk.partners) || []).find((x) => x.id === rt.partner_id) : null;
    return p && p.company_name ? 'ΣΥΝ ' + String(p.company_name) : null;
  };
  for (let i = 0; i < ids.length; i += 50) {
    const part = ids.slice(i, i + 50);
    const r = await plFetch('/costs/rt?order_ids=' + part.join(','));
    for (const rt of (r && r.records) || []) {
      // an international trip only: a national one that holds the order must never lend its plate to the blue box
      if (rt.status === 'cancelled' || rt.scope === 'NATL' || rt.model === 2) continue;
      const pl = plateOf(rt); if (!pl) continue;
      for (const l of rt.ct_rt_legs || []) { const a = out.get(Number(l.order_id)); if (a && !a.includes(pl)) a.push(pl); }
    }
  }
  return out;
}
const _paperPlates = new WeakMap();   // board JSON → { at, plates: Map order id → plates }
function _paperOrders() {
  const ids = [];
  for (const c of (_board && _board.cycles) || []) for (const s of c.stops || []) for (const l of s.legs || []) if (String(l.kind || '').startsWith('vs_') && l.order_id != null) ids.push(l.order_id);
  for (const d of (_m && _m.days) || []) for (const r of d.rows || []) if (r.kind === 'unassigned' && r.vs && r.group && r.group.order_id != null) ids.push(r.group.order_id);
  return ids;
}
async function printWeek() {
  try {
    if (!_board || !_m || typeof WeekPaper === 'undefined' || typeof _printWeekShell !== 'function') throw new Error('week paper: the board or WeekPaper is missing');
    const board = _board, m = _m, sat = _sat, at = _okAt;   // the week on screen when the button was pressed
    // Read once per board: the print window opens after this read, and a browser may refuse a window that opens long
    // after the click. The second press then finds the plates here and opens at once. A failed read is not kept.
    // Kept two minutes only: long enough for that second press, short enough that a truck assigned on the
    // international board since is on the next sheet.
    const kept = _paperPlates.get(board);
    let plates = kept && Date.now() - kept.at < 120000 ? kept.plates : null;
    try { if (!plates) { plates = await _intlPlates(_paperOrders()); _paperPlates.set(board, { at: Date.now(), plates }); } }
    catch (e) {
      _logErr(e, 'weekly natl v5: week paper, plates of the international trucks');
      if (typeof toast === 'function') toast('Οι πινακίδες των διεθνών φορτηγών δεν διαβάστηκαν: το χαρτί τυπώνεται χωρίς αυτές', 'warn');
    }
    const wkNo = (d) => (typeof TmsWeek !== 'undefined' && DAY_RE.test(String(d || '')) ? TmsWeek.numOf(new Date(d + 'T12:00:00')) : '');
    const p = WeekPaper.natlModel(board, m, {
      numbers: L().boardNumbers(m), platesOf: plates ? (id) => plates.get(Number(id)) || [] : () => undefined,
      weekNoOf: wkNo, weekNo: wkNo(sat), range: _rangeText(sat), dayOf: (iso) => L().athensDay(iso),
      stamp: at ? `${WeekPaper.dayShort(L().athensDay(at.toISOString()))}/${at.getMonth() + 1} ${_hhmm(at)}` : '—',
    });
    _printWeekShell(`Εβδομάδα ${p.week} · Εθνικά`, WeekPaper.natlHTML(p));
  } catch (err) {
    _logErr(err, 'weekly natl v5: week paper');
    if (typeof toast === 'function') toast('Η εκτύπωση της εβδομάδας δεν έγινε', 'danger');
  }
}

const WN5 = {
  _broken: false,
  active,
  render,
  paint,
  reload,
  findAfterReuse,
  modelOf,
  coordOf,
  _oldTog,
  _toLocals,
  _qOldTog,
  snapshot,
  state,
  markClosed,
  weekParam,
  rowMenu,
  rotaOpen,
  rotaMenu,
  copyPlates: copyPlatesOf,
  search,
  searchFocus,
  _searchKey,
  focusRow,
  _leg,
  _cpy,
  _orderCard,
  orderCardBtn,
  routeOpen,
  MENU_ITEMS: [
    // T18: the orders of the cycle with their number (Figma 2011:8858 «Άνοιγμα παραγγελιών 4»); delete lives in the
    // order card only (owner 19/10)
    { id: 'orders', order: 10, label: 'Άνοιγμα παραγγελιών', count: (rtId) => WN5Act.cycleOrderCount(rtId), run: (rtId) => WN5Act.cycleOrders(rtId) },
    // owner 8/11 (change 4): the row's route as the shared diagram, read-only, beside the orders it shows
    { id: 'route', order: 15, label: 'Διαδρομή', run: (rtId) => routeOpen(rtId) },
    // T12: the same Δ1 window as the red box and ΕΠΟΜΕΝΑ; on a cycle it changes the vehicle (PATCH /plan/rt/:id)
    { id: 'assign', order: 20, label: 'Ανάθεση / αλλαγή φορτηγού ή συνεργάτη', run: (rtId) => WN5Act.assign(null, { entry: 'menu', rtId }) },
    // T20: the same short form as the «+» of a leg (S-45): target = this cycle's side, day/Veroia from the cycle
    { id: 'new-order', order: 30, label: 'Νέα παραγγελία σε αυτό το δρομολόγιο', children: [
      { id: 'new-order-k', label: 'Κάθοδος', run: (rtId) => WN5Form.openOrder({ side: 'KATHODOS', rtId }) },
      { id: 'new-order-a', label: 'Άνοδος', run: (rtId) => WN5Form.openOrder({ side: 'ANODOS', rtId }) }] },
    // Owner 8/11 (Figma 2607:8466, approved): «⤷ Επόμενο φορτίο με το ίδιο φορτηγό ›» = the rota of the Weekly
    // International — a load of another client the same truck takes after its deliveries, on either side. It is the
    // side's «+» window in its rota mode (WN5Act.plus opts.rota): the same body to POST /plan/legs, so nothing new is
    // written; the leg then shows inside the row (WN5L _rotaSplit, _rotaHTML).
    { id: 'rota', order: 35, label: '⤷ Επόμενο φορτίο με το ίδιο φορτηγό', sub: 'κάθοδος · άνοδος', children: [
      { id: 'rota-k', label: 'Κάθοδος', run: (rtId) => WN5Act.plus(rtId, 'KATHODOS', null, { rota: true }) },
      { id: 'rota-a', label: 'Άνοδος', run: (rtId) => WN5Act.plus(rtId, 'ANODOS', null, { rota: true }) }] },
    // T17: the stop is chosen inside the window (its day is the stop's day, 072:2283). Owner 8/11: both sides.
    { id: 'local', order: 40, label: 'Φόρτωση με τοπικό', sub: 'κάθοδος · άνοδος', children: [
      { id: 'local-k', label: 'Κάθοδος', run: (rtId) => WN5Act.local(null, rtId, 'KATHODOS') },
      { id: 'local-a', label: 'Άνοδος', run: (rtId) => WN5Act.local(null, rtId, 'ANODOS') }] },
    // Owner 8/11 (Figma 2607:8131, the driver who stayed at the destination till Monday): a local driver delivers so
    // the truck leaves. It is the existing vehicle change (072b) from the delivery point, pre-filled; the local is
    // paid as a trip, the national truck is free from that hour. No new write path.
    { id: 'local-deliv', order: 45, label: 'Παράδοση με τοπικό', sub: 'κάθοδος · άνοδος', children: [
      { id: 'local-deliv-k', label: 'Κάθοδος', run: (rtId) => localDelivery(rtId, 'KATHODOS') },
      { id: 'local-deliv-a', label: 'Άνοδος', run: (rtId) => localDelivery(rtId, 'ANODOS') }] },
    // T14: the KATHODOS deliveries go back to Veroia for splitting (S-69, Figma 2011:8858 note)
    { id: 'split-hub', order: 50, label: 'Σπάσιμο παραγγελιών', sub: '→ Βέροια', run: (rtId) => WN5Act.move({ rt_id: rtId, side: 'KATHODOS' }, { direct: 'wait' }) },
    // T23: one click = the A4 to print + the same as a WhatsApp text in the clipboard (Figma 2011:10998).
    // ONE «Εκτύπωση / WhatsApp ›» line with the submenu of Figma 2011:8858: «Κάθοδος · Άνοδος · Όλο το δρομολόγιο».
    { id: 'sheet', order: 60, label: 'Εκτύπωση / WhatsApp', children: [
      { id: 'sheet-k', label: 'Κάθοδος', run: (rtId) => WN5Sheet.print(rtId, 'KATHODOS') },
      { id: 'sheet-a', label: 'Άνοδος', run: (rtId) => WN5Sheet.print(rtId, 'ANODOS') },
      { id: 'sheet-all', label: 'Όλο το δρομολόγιο', run: (rtId) => WN5Sheet.print(rtId, 'ALL') }] },
    { id: 'plates', order: 70, label: 'Αντιγραφή πινακίδων', run: (rtId) => copyPlatesOf(rtId) },
    // owner 31/10 (B-13 = α, Figma 2396:7831): the way into the vehicle change (H2) for every cycle, also one never changed
    // owner 2/11 (Q2, «μοναδικό κουμπί»): with WN5Road.on() (featureOn('WN_ROAD')) the one entry «Αλλαγή στον δρόμο…» (modules/wn5_road.js),
    // which becomes the 072b change by itself when the base says whole_vehicle; without it the line above, as before
    { id: 'handover', order: 80,
      get label() { return typeof WN5Road !== 'undefined' && WN5Road.on() ? 'Αλλαγή στον δρόμο…' : 'Αλλαγή οχήματος…'; },
      get sub() { return typeof WN5Road !== 'undefined' && WN5Road.on() ? '' : '›'; },
      run: (rtId) => (typeof WN5Road !== 'undefined' && WN5Road.on() ? WN5Road.open(rtId) : WN5Hand.entry(rtId)) },
    // T15: last and red (Figma 2011:8858); owner + dispatcher on the Worker, but visible to all (Δ12 tile 8)
    { id: 'clear', order: 90, label: 'Καθαρισμός ανάθεσης', sub: 'κάθοδος + άνοδος', danger: true, run: (rtId) => WN5Act.clear(rtId) },
  ],
  // The board HTML of a model, for tests/wn5-board-html.test.js (pure: model in, string out).
  // board: the plan_board the rows came from (the «Στον πίνακα» rule reads every piece of an order), for this paint only
  _html: (m, board) => { const k = _board, km = _m; if (board) { _board = board; _m = m; } try { return _boardHTML(m, true); } finally { _board = k; _m = km; } },
  _menuItems,
  vsDayOf,
  // the printed week (core/week-paper.js): the bar's button, and the plates read for tests and rigs
  printWeek, _intlPlates,
  vsDayRead,
  vsDaysSettled,
  _dayTog,
  _qMore,
  _week,
  _goRow,
  _switch,
};
window.WN5 = WN5;
})();
