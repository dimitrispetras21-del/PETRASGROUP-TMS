// ═══════════════════════════════════════════════════════════════════════
// WEEKLY INTERNATIONAL v4 — «Σειρά οδηγών» panel (global WI4DQ)
// ─────────────────────────────────────────────────────────────────────
// Spec: docs/superpowers/specs/2026-12-05-driver-queue-design.md (owner 4–5/12).
// The order in which our drivers come back from last week's trips, dragged
// onto the board's ΑΝΑΘΕΣΗ cells. An OPTIONAL tool: the board works the same
// whether this file loads, fails or is never opened.
//
// Rules this file keeps:
//   - the logic lives in core/driver-queue.js (pure, node-tested); this file
//     only reads, draws and dispatches;
//   - an assignment goes through the EXISTING path (WI_INTERNAL.saveFromPopover),
//     never a second write of its own (principle 3: one assignment code path);
//   - lazy: nothing is fetched before the first open (the board pays nothing);
//   - a failed read says so («δεν φόρτωσε»), never an empty list read as «nobody»;
//   - the availability table (migration 120) may not exist yet: the queue then
//     runs on computed values and the editor says the saving is not active;
//   - every save is READ BACK from the table before it is called done (the
//     toast is not proof);
//   - messages name orders and trips in words (core/plain-ref.js), never codes.
// ═══════════════════════════════════════════════════════════════════════
(function () {
'use strict';

// Its own MIME: the board's import drag uses application/x-wi-import. Each
// drop target checks its own type, so neither drag can land on the other's
// cells (an import dropped on an assignment would otherwise re-assign a truck).
const MIME = 'application/x-wi-driver';
const I = () => window.WI_INTERNAL;
const X = () => (window.WI_INTERNAL && WI_INTERNAL.WINTL) || null;
const DQ = () => window.DriverQueue;
const _esc = (s) => (typeof escapeHtml === 'function' ? escapeHtml(s) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
const _toast = (m, t) => { if (typeof toast === 'function') toast(m, t); };
const _errToast = (m) => { if (typeof showErrorToast === 'function') showErrorToast(m, 'error', 8000); else _toast(m, 'error'); };
function _logErr(e, where) { try { if (typeof logError === 'function') logError(e, where); } catch (_) {} }

// Calendar-day helpers on 'YYYY-MM-DD' (UTC arithmetic: DST never shifts a day).
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
function _ymd(v) {
  if (!v) return null;
  const t = String(v).trim();
  if (DAY_RE.test(t)) return t;
  const d = new Date(t);
  if (isNaN(d)) return null;
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
function _add(iso, n) { const [y, m, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); }
const _dm = (iso) => (typeof PlainRef !== 'undefined' ? PlainRef.dm(iso) : iso);
// Sentence-case day names for the warning sentence («είναι διαθέσιμος Παρασκευή»);
// the table uses DriverQueue.dayLabel's capitals, as the Excel list did.
const GR_DAY = ['Κυριακή', 'Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο'];
const _dayWord = (iso) => (iso ? GR_DAY[new Date(iso + 'T12:00:00Z').getUTCDay()] : '');
const _noAcc = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '');

const WARN_TEXT = {
  no_dates: 'Η επιστροφή δεν έχει ημέρα φόρτωσης ή παράδοσης — έλεγξε την παραγγελία',
  no_return: 'Δεν έχει περαστεί επιστροφή — δεν ξέρουμε πότε γυρίζει. Κλικ στη διαθεσιμότητα για να ορίσεις μέρα',
  vs_far: 'Ημερομηνία Βέροιας πάνω από 6 μέρες μετά τη φόρτωση — έλεγξε την παραγγελία',
};

// ─── State ──────────────────────────────────────────────────────────────
const S = {
  open: false,
  st: 'idle',          // idle (never opened) · loading · ok · err
  err: '',
  week: null, ws: null, loadedAt: null, stale: false, seq: 0,
  lk: null,            // /costs/lookups: drivers / trucks / trailers with legacy_id (= facade rec id)
  rtsPrev: [], rtsPrev2: [], ordersById: {},
  avail: { ok: false, rows: [], err: '' },   // DRIVER AVAILABILITY of this week (migration 120)
  res: null,           // DriverQueue.build output
  dragging: null,      // the queue row being dragged (dragover cannot read the data)
  busy: false,
};

// Counted in the board's week-year: in January, W53 is still the week of 26/12 (C26).
const _weekStart = (w) => (typeof TmsWeek !== 'undefined' ? TmsWeek.startOfDate(TmsWeek.start(w, ((window.WI_INTERNAL || {}).WINTL || {}).year)) : null);
const _weekNo = (iso) => (typeof TmsWeek !== 'undefined' ? TmsWeek.numOf(iso) : '');
const _byPg = (arr, id) => (arr || []).find((x) => x && x.id === id) || null;
const _byRec = (arr, rec) => (arr || []).find((x) => x && x.legacy_id === rec) || null;
const _me = () => { try { return (typeof user !== 'undefined' && user && (user.name || user.username)) || ''; } catch (_) { return ''; } };
const _surname = (d) => String((d && d.full_name) || '').trim().split(/\s+/)[0].toUpperCase() || '—';

// ─── Reads ──────────────────────────────────────────────────────────────
// Read through plFetch (no retry toast): a table that does not exist yet must
// not paint «Τα δεδομένα δεν φορτώθηκαν» over the board — the editor says it.
async function _readAvail(ws) {
  if (typeof TABLES === 'undefined' || !TABLES.DRIVER_AVAIL) return { ok: false, rows: [], err: 'no table id' };
  try {
    const f = encodeURIComponent(`{Week Start}='${ws}'`);
    const r = await plFetch(`/v0/${AT_BASE}/${TABLES.DRIVER_AVAIL}?pageSize=100&filterByFormula=${f}`);
    return { ok: true, rows: (r && r.records) || [], err: '' };
  } catch (e) {
    return { ok: false, rows: [], err: String((e && e.message) || e) };
  }
}

// The return legs' orders: those the board already holds, the rest in one read
// per 40 ids by «Order No» (= orders.id, the id the RT legs carry).
async function _readOrders(ids) {
  const out = {}, x = X();
  const mine = ((x && x.data && x.data.exports) || []).concat((x && x.data && x.data.imports) || []);
  for (const r of mine) { const n = Number(r && r.fields && r.fields['Order No']); if (n && ids.includes(n)) out[n] = r; }
  const missing = ids.filter((n) => !out[n]);
  for (let i = 0; i < missing.length; i += 40) {
    const part = missing.slice(i, i + 40);
    const f = part.length > 1 ? `OR(${part.map((n) => `{Order No}=${n}`).join(',')})` : `{Order No}=${part[0]}`;
    const recs = await atGetAll(TABLES.ORDERS, { filterByFormula: f,
      fields: ['Order No', 'Loading DateTime', 'Delivery DateTime', 'Veroia Switch', 'VS CD Date'] }, false);
    for (const r of recs || []) { const n = Number(r.fields && r.fields['Order No']); if (n) out[n] = r; }
  }
  return out;
}

async function load() {
  const x = X(); if (!x) return;
  const seq = ++S.seq;
  S.week = x.week; S.ws = _weekStart(x.week); S.loadedAt = x._loadedAt || null; S.stale = false;
  S.st = 'loading'; S.err = ''; _paintAll();
  try {
    // Three weeks back: a trip counts by the day its return loads (core splitWeeks, owner 8/12), so one that
    // left in W−3 and loads its return in W−2 must be read too.
    const ws = S.ws, from = _add(ws, -21), to = _add(ws, -1);
    const [rt, lk] = await Promise.all([plFetch(`/costs/rt?from=${from}&to=${to}`), plFetch('/costs/lookups')]);
    if (seq !== S.seq) return;
    // A cut answer could drop a driver: said, never read as «not on the road».
    if (rt && rt.truncated) throw new Error('η λίστα δρομολογίων κόπηκε');
    const all = ((rt && rt.records) || []).filter((r) => { const d = _ymd(r.date_start); return d && d >= from && d <= to; });
    S.lk = lk || {};
    // Only the return legs decide when a truck is back; the core picks them, one rule for both.
    const ids = [...new Set(all.filter((r) => r.scope === 'INTL')
      .flatMap((r) => DQ().returnLegs(r).map((l) => Number(l.order_id)).filter(Boolean)))];
    const [orders, avail] = await Promise.all([_readOrders(ids), _readAvail(ws)]);
    if (seq !== S.seq) return;
    const split = DQ().splitWeeks(all, orders, ws);
    S.rtsPrev = split.rtsPrev; S.rtsPrev2 = split.rtsPrev2;
    S.ordersById = orders; S.avail = avail;
    if (!avail.ok) console.info('[wi4dq] driver availability not readable — computed values only:', avail.err);
    S.st = 'ok';
  } catch (e) {
    if (seq !== S.seq) return;
    S.st = 'err'; S.err = String((e && e.message) || e);
    _logErr(e, 'wi4 driver queue: load');
  }
  rebuild(); _paintAll();
}

// ─── Build (pure logic + the board's own assignments) ─────────────────
function _assigned() {
  const x = X(), out = {};
  if (!x || !S.lk) return out;
  for (const r of x.rows || []) {
    if (r.type !== 'export' || !r.saved || !r.driverId || r.partnerId) continue;
    const d = _byRec(S.lk.drivers, r.driverId); if (!d) continue;
    const rec = (x.data.exports || []).find((o) => o.id === (r.orderIds || [])[0]);
    const text = rec && typeof PlainRef !== 'undefined' ? PlainRef.orderOf(rec) : '';
    // A list per driver: his own W−1 export can sit here too, and the build keeps only a new one.
    const orderNo = rec && rec.fields ? Number(rec.fields['Order No']) || null : null;
    (out[d.id] = out[d.id] || []).push({ text: text || 'εξαγωγή αυτής της εβδομάδας', rowOid: rec ? rec.id : null, orderNo,
      day: rec && rec.fields ? _ymd(rec.fields['Loading DateTime']) : null });
  }
  return out;
}
function _overrides() {
  if (!S.avail.ok || !S.lk) return [];
  return S.avail.rows.map((r) => {
    const f = r.fields || {}, rec = Array.isArray(f.Driver) ? f.Driver[0] : f.Driver;
    const d = _byRec(S.lk.drivers, rec);
    return d ? { rec: r.id, driver_id: d.id, week: _ymd(f['Week Start']), available_on: _ymd(f['Available On']),
      status_text: f['Status Text'] || null, updated_by: f['Updated By'] || null, updated_at: f['Updated At'] || null } : null;
  }).filter(Boolean);
}
function rebuild() {
  if (S.st !== 'ok' || !DQ()) { S.res = null; return; }
  const lk = S.lk || {};
  S.res = DQ().build({ week: S.ws, rtsPrev: S.rtsPrev, rtsPrev2: S.rtsPrev2, ordersById: S.ordersById,
    drivers: lk.drivers, trucks: lk.trucks, trailers: lk.trailers, assignedThisWeek: _assigned(), overrides: _overrides() });
  // The computed value of each row, kept for the ✎ title and «Επαναφορά».
  const auto = DQ().build({ week: S.ws, rtsPrev: S.rtsPrev, rtsPrev2: S.rtsPrev2, ordersById: S.ordersById,
    drivers: lk.drivers, trucks: lk.trucks, trailers: lk.trailers, assignedThisWeek: {}, overrides: [] });
  const byD = new Map(auto.rows.map((r) => [r.driver_id, r]));
  S.res.rows.concat(S.res.statusRows).forEach((r) => { r.auto = byD.get(r.driver_id) || null; });
}

// ─── Markup ─────────────────────────────────────────────────────────────
function _label() {
  if (S.st === 'err') return '<b>Σειρά οδηγών</b> · <span class="wi4dq-bad">δεν φόρτωσε</span>';
  if (S.st === 'loading' || !S.res) return '<b>Σειρά οδηγών</b>' + (S.st === 'loading' ? ' · …' : '');
  const c = S.res.counts;
  return `<b>Σειρά οδηγών</b> · <span class="c">${c.total}</span> · <em>${c.free} ελεύθεροι</em>`;
}
// The board's v4 header calls this (modules/weekly_intl_v2.js _colsHTML).
function buttonHTML() {
  return `<button type="button" id="wi4dq-btn" class="wi4dq-btn${S.open ? ' on' : ''}" aria-expanded="${S.open}" aria-controls="wi4dq" ` +
    `title="Οι οδηγοί με τη σειρά που γυρίζουν από τα διεθνή της προηγούμενης εβδομάδας" onclick="event.stopPropagation();WI4DQ.toggle()">` +
    `${_label()}<span class="cv" aria-hidden="true">⌄</span></button>`;
}
const _range = (v) => (v && v.from ? (v.to && v.to !== v.from ? _noAcc(DQ().dayLabel(v, { short: true })).toUpperCase() : DQ().dayLabel(v.from)) : '');
const _rangeDm = (v) => (v && v.from ? (v.to && v.to !== v.from ? `${_dm(v.from)}–${_dm(v.to)}` : _dm(v.from)) : '');
const _when = (iso) => { const d = iso ? new Date(iso) : null; return d && !isNaN(d) ? `${PlainRef.day(_ymd(iso))} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : ''; };
function _routeTxt(r) {
  // An assigned driver: where he goes now matters more than how he came back (owner 5/12: visible at first sight).
  if (r.assigned) return '✓ ' + (r.assigned.day ? DQ().dayLabel(r.assigned.day, { short: true }) + ' ' + _dm(r.assigned.day) : 'ανατέθηκε');
  if (r.fromPrev2) return 'από W' + _weekNo(_add(S.ws, -14));
  if (!r.loadDate) return '—';
  return `${DQ().dayLabel(r.loadDate, { short: true })} → ${DQ().dayLabel(r.back, { short: true }) || '?'}`;
}
function _availTD(r) {
  const editable = ' tabindex="0" role="button"';
  if (r.status_text) return `<td class="st" data-av="${r.driver_id}"${editable} title="${_esc(_manualTitle(r))}">${_esc(r.status_text)}</td>`;
  if (r.now) return `<td class="av now" data-av="${r.driver_id}"${editable} title="Γύρισε πριν αρχίσει η εβδομάδα · κλικ: αλλαγή">ΤΩΡΑ</td>`;
  if (!r.available.from) return `<td class="av" data-av="${r.driver_id}"${editable} title="Χωρίς υπολογισμό · κλικ: ορισμός">—</td>`;
  const pen = r.manual ? `<span class="pen" aria-label="αλλαγμένη">✎</span>` : '';
  const t = r.manual ? _manualTitle(r) : `Διαθέσιμος ${_range(r.available)} ${_rangeDm(r.available)} (γύρισμα + 2 μέρες) · κλικ: αλλαγή`;
  // Day and date in two fixed columns, so every row's dates line up under each other (tabular numerals).
  return `<td class="av" data-av="${r.driver_id}"${editable} title="${_esc(t)}"><span class="dn">${_esc(_range(r.available))}</span><small>${_esc(_rangeDm(r.available))}</small>${pen}</td>`;
}
function _manualTitle(r) {
  const auto = r.auto && r.auto.available && r.auto.available.from ? `${_range(r.auto.available)} ${_rangeDm(r.auto.available)}` : '—';
  return `άλλαξε από ${r.updated_by || 'άγνωστο'} · ${_when(r.updated_at) || 'άγνωστη ώρα'} · υπολογισμός: ${auto}`;
}
function _rowTitle(r) {
  const d = r.driver || {}, plates = [(r.truck || {}).license_plate, (r.trailer || {}).license_plate].filter(Boolean).join(' / ');
  const lines = [[d.full_name, plates].filter(Boolean).join(' · ')];
  // «Back from W−2» only when there is a return: a trip with its export alone has not come back.
  if (r.fromPrev2 && r.loadDate) lines.push('γύρισε από επιστροφή W' + _weekNo(_add(S.ws, -14)));
  else if (r.loadDate) lines.push(`φορτώνει επιστροφή ${PlainRef.day(r.loadDate)} · γύρισμα ${_range(r.back)} ${_rangeDm(r.back)}`);
  if (r.warn && !r.manual) lines.push('! ' + WARN_TEXT[r.warn]);
  if (r.assigned) lines.push('→ ' + r.assigned.text);
  return lines.join('\n');
}
// The drag handle, drawn (not a glyph): shown on hover so the row says it can be picked up.
const GRIP = '<svg class="grip" aria-hidden="true" width="6" height="10" viewBox="0 0 6 10"><g fill="currentColor"><circle cx="1" cy="1" r="1"/><circle cx="5" cy="1" r="1"/><circle cx="1" cy="5" r="1"/><circle cx="5" cy="5" r="1"/><circle cx="1" cy="9" r="1"/><circle cx="5" cy="9" r="1"/></g></svg>';
function _rowHTML(r, i) {
  const done = !!r.assigned;
  const bang = r.warn && !r.manual ? ` <span class="wi4dq-bang" title="${_esc(WARN_TEXT[r.warn])}">!</span>` : '';
  const plates = [(r.truck || {}).license_plate, (r.trailer || {}).license_plate].filter(Boolean).join('/');
  return `<tr class="${done ? 'done' : 'd'}" data-dq="${r.driver_id}"${done ? '' : ' draggable="true"'} title="${_esc(_rowTitle(r))}">` +
    `<td class="aa">${done ? '' : GRIP}${i + 1}</td><td class="nm">${_esc(_surname(r.driver))}${bang}</td><td class="rt${done ? ' asg' : ''}">${_esc(_routeTxt(r))}</td>` +
    `${_availTD(r)}<td class="pl">${_esc(plates)}</td></tr>`;
}
function _panelHTML() {
  // S.ws is empty until the first load: the week is only named once there is a result.
  const wk = S.ws ? _weekNo(_add(S.ws, -7)) : '';
  // One title line (owner 5/12, «look like the Weekly»): the how-to lives in the «!» tooltip, not on screen.
  const help = `Επιστροφές W${wk} · σύρε όνομα στη στήλη ΑΝΑΘΕΣΗ. Ιδιόκτητος στόλος, με τη σειρά που γίνονται διαθέσιμοι. «Φορτ. → Γυρ.» = μέρα που φορτώνει την επιστροφή → μέρα που φτάνει πίσω· Διαθεσιμότητα = γύρισμα + 2 μέρες. Κλικ στη διαθεσιμότητα για αλλαγή: μέρα ή κείμενο (π.χ. ΕΛΛΑΔΑ). Όποιος έχει κείμενο πάει στο κόκκινο κάτω.`;
  const head = `<div class="wi4dq-h"><span class="t">ΣΕΙΡΑ ΟΔΗΓΩΝ</span>` +
    (S.res ? `<span class="n"><em>${S.res.counts.free} ελεύθεροι</em>${S.res.counts.total > S.res.counts.free ? `<span class="g">${S.res.counts.total - S.res.counts.free} ανατέθηκαν</span>` : ''}</span><span class="wk">επιστροφές W${wk}</span><span class="wi4dq-bang info" title="${_esc(help)}">!</span>` : '') +
    '<button type="button" class="x" data-dq-close title="Κλείσιμο (Esc)" aria-label="Κλείσιμο">×</button></div>';
  if (S.st === 'loading' || S.st === 'idle') return head + '<div class="wi4dq-msg">Φόρτωση δρομολογίων…</div>';
  if (S.st === 'err') return head + `<div class="wi4dq-msg bad" role="alert">Η σειρά δεν φόρτωσε — δεν σημαίνει ότι δεν υπάρχουν οδηγοί. <button type="button" class="wi4-link" data-dq-retry>↻ Ξαναδοκίμασε</button></div>`;
  const rows = S.res.rows, red = S.res.statusRows;
  const body = rows.length || red.length
    ? `<table class="wi4dq-xl"><colgroup><col class="c1"><col class="c2"><col class="c3"><col class="c4"><col class="c5"></colgroup>` +
      '<thead><tr><th class="aa">Α/Α</th><th>ΟΔΗΓΟΣ</th><th>ΦΟΡΤ. → ΓΥΡ.</th><th>ΔΙΑΘΕΣΙΜΟΤΗΤΑ</th><th class="pl">ΦΟΡΤΗΓΟ</th></tr></thead>' +
      `<tbody>${rows.map(_rowHTML).join('')}</tbody>` +
      (red.length ? `<tbody class="red"><tr class="sep"><td colspan="5"></td></tr>${red.map((r, i) => _rowHTML(r, rows.length + i)).join('')}</tbody>` : '') + '</table>'
    : `<div class="wi4dq-msg">Κανένα διεθνές δρομολόγιο ιδιόκτητου στόλου τις W${wk} και W${_weekNo(_add(S.ws, -14))}.</div>`;
  return head + `<div class="wi4dq-body">${body}</div>`;
}

let _el = null;
function _panel() {
  if (_el && document.body.contains(_el)) return _el;
  _el = document.createElement('div');
  _el.id = 'wi4dq'; _el.className = 'wi4dq'; _el.setAttribute('role', 'dialog'); _el.setAttribute('aria-label', 'Σειρά οδηγών');
  document.body.appendChild(_el);
  _el.addEventListener('click', _onPanelClick);
  _el.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-av]')) { e.preventDefault(); _openPick(+e.target.dataset.av, e.target); } });
  _el.addEventListener('dragstart', _onDragStart);
  _el.addEventListener('dragend', _onDragEnd);
  return _el;
}
function _paintAll() {
  const b = document.getElementById('wi4dq-btn');
  if (b) { b.innerHTML = `${_label()}<span class="cv" aria-hidden="true">⌄</span>`; b.classList.toggle('on', S.open); b.setAttribute('aria-expanded', String(S.open)); }
  if (!S.open) { if (_el) _el.classList.remove('open'); return; }
  const p = _panel();
  const keep = p.querySelector('.wi4dq-body'), top = keep ? keep.scrollTop : 0;
  p.innerHTML = _panelHTML();
  const nb = p.querySelector('.wi4dq-body'); if (nb) nb.scrollTop = top;
  p.classList.add('open');
  place();
}

// Over the import side only (spec): left edge = the ΕΙΣΑΓΩΓΗ header's, so
// export and the ΑΝΑΘΕΣΗ cells stay visible as drop targets. The right edge is
// the board's (the import's ΑΠΟ ΒΕΡΟΙΑ leg too): the Figma board had no ΑΠΟ
// ΒΕΡΟΙΑ column, and without it the names did not fit at 1280. Fixed to the
// viewport under the sticky column header, so it stays while the board scrolls.
function place() {
  if (!_el) return;
  const h = document.querySelector('#content .wi4 .wi4-cols .wi4-c-imp');
  if (!S.open || !h || !h.getClientRects().length) { _el.classList.remove('open'); return; }
  const hb = h.getBoundingClientRect(), cols = h.closest('.wi4-cols').getBoundingClientRect();
  const fr = h.closest('.wi4-cols').querySelector('.wi4-c-fr'), right = Math.max(hb.right, fr && fr.getClientRects().length ? fr.getBoundingClientRect().right : 0);
  const top = Math.max(cols.bottom, 0);
  _el.style.left = Math.round(hb.left) + 'px';
  const w = Math.round(Math.min(right, innerWidth - 8) - hb.left);
  _el.style.width = w + 'px';
  // Figma 2851:10135 (1280) drops the ΦΟΡΤΗΓΟ column; so does a narrow window
  // at any width: the names come first.
  _el.classList.toggle('narrow', innerWidth < 1366 || w < 470);
  _el.style.top = Math.round(top) + 'px';
  _el.style.maxHeight = Math.max(160, Math.round(innerHeight - top - 12)) + 'px';
  _el.classList.add('open');
}

function toggle(open) {
  const o = open == null ? !S.open : !!open;
  S.open = o;
  if (!o) { _closePick(); _paintAll(); return; }
  const x = X();
  const need = S.st === 'idle' || S.st === 'err' || S.stale || (x && (S.week !== x.week));
  _paintAll();
  if (need) load();
}

// Called at the end of every v4 paint (modules/weekly_intl_v2.js _paint): the
// board's rows changed (an assignment, a re-read, another week).
function onPaint() {
  const x = X(); if (!x || S.st === 'idle') return;
  // Another week: last week's trips of THAT week, never this one's numbers.
  if (S.week !== x.week) { S.res = null; S.seq++; if (S.open) load(); else { S.st = 'idle'; _paintAll(); } return; }
  // A re-read of the board: the trips again when open, on the next open otherwise.
  if (S.loadedAt !== (x._loadedAt || null)) { if (S.open) { load(); return; } S.stale = true; }
  rebuild(); _paintAll();
}

// ─── Panel clicks and the availability editor ────────────────────────
function _onPanelClick(e) {
  if (e.target.closest('[data-dq-close]')) { toggle(false); return; }
  if (e.target.closest('[data-dq-retry]')) { load(); return; }
  const av = e.target.closest('[data-av]');
  if (av) { e.stopPropagation(); _openPick(+av.dataset.av, av); }
}
let _pick = null;
function _closePick() { if (_pick) { _pick.remove(); _pick = null; } }
const _rowOf = (pg) => (S.res ? S.res.rows.concat(S.res.statusRows).find((r) => r.driver_id === pg) : null);
function _openPick(pg, host) {
  _closePick();
  const r = _rowOf(pg); if (!r) return;
  const on = S.avail.ok;
  const cur = r.manual && !r.status_text ? r.available.from : null;
  const days = Array.from({ length: 9 }, (_, i) => _add(S.ws, i));
  const auto = r.auto ? (r.auto.now ? 'ΤΩΡΑ' : `${_range(r.auto.available)} ${_rangeDm(r.auto.available)}`) : '—';
  _pick = document.createElement('div');
  _pick.className = 'wi4dq-pick'; _pick.setAttribute('role', 'dialog'); _pick.setAttribute('aria-label', 'Διαθεσιμότητα ' + _surname(r.driver));
  _pick.innerHTML = `<div class="h">Διαθεσιμότητα · ${_esc(_surname(r.driver))}</div>` +
    (on ? '' : '<div class="off" role="note">Η αποθήκευση διαθεσιμότητας δεν είναι ακόμη ενεργή</div>') +
    `<div class="days">${days.map((d) => `<button type="button" data-day="${d}"${cur === d ? ' class="cur"' : ''}${on ? '' : ' disabled'}>${DQ().dayLabel(d)} <small>${_dm(d)}</small></button>`).join('')}</div>` +
    `<hr><div class="lbl">ή κείμενο</div><input type="text" maxlength="60" data-txt placeholder="π.χ. ΕΛΛΑΔΑ, ΑΔΕΙΑ, ??" value="${_esc(r.status_text || '')}"${on ? '' : ' disabled'} aria-label="Κείμενο διαθεσιμότητας">` +
    (r.manual ? `<hr><button type="button" class="auto" data-reset${on ? '' : ' disabled'}>Επαναφορά στον υπολογισμό <small>${_esc(auto)}</small></button>` : '');
  document.body.appendChild(_pick);
  const b = host.getBoundingClientRect(), w = _pick.offsetWidth || 230;
  _pick.style.left = Math.max(8, Math.min(b.left, innerWidth - w - 8)) + 'px';
  _pick.style.top = Math.max(8, Math.min(b.bottom + 4, innerHeight - _pick.offsetHeight - 8)) + 'px';
  _pick.addEventListener('click', (e) => {
    e.stopPropagation();
    const btn = e.target.closest('button'); if (!btn || btn.disabled) return;
    if (btn.dataset.day) _saveAvail(r, { day: btn.dataset.day });
    else if (btn.hasAttribute('data-reset')) _saveAvail(r, { reset: true });
  });
  const inp = _pick.querySelector('[data-txt]');
  inp.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    // Greek capitals carry no accents («ΆΔΕΙΑ» → «ΑΔΕΙΑ»), as the Excel list wrote them.
    const t = _noAcc(inp.value.trim().replace(/\s+/g, ' ')).toUpperCase();
    if (t) _saveAvail(r, { text: t.slice(0, 60) });
  });
  if (on) inp.focus();
}

async function _saveAvail(r, v) {
  if (S.busy || !S.avail.ok) return;
  if (I() && I().blockReadOnly()) return;
  const name = _surname(r.driver), ws = S.ws;
  const rec = (_overrides().find((o) => o.driver_id === r.driver_id && o.week === ws) || {}).rec || null;
  const drvRec = r.driver && r.driver.legacy_id;
  if (!drvRec) { _errToast(`Ο ${name} δεν βρέθηκε στη λίστα οδηγών — η διαθεσιμότητα δεν γράφτηκε`); return; }
  S.busy = true; _closePick();
  try {
    // The DB CHECK wants exactly one of the two: the other is sent as null.
    const fields = { 'Available On': v.day || null, 'Status Text': v.text || null, 'Updated By': _me() };
    // Reset = soft delete by PATCH, not DELETE: no role has DELETE on this table (owner 23/8, DELETE stays narrow).
    // The facade hides a row with deleted_at set, so the read-back below sees it gone.
    if (v.reset) { if (rec) await atPatch(TABLES.DRIVER_AVAIL, rec, { 'Deleted At': new Date().toISOString(), 'Updated By': _me() }); }
    else if (rec) await atPatch(TABLES.DRIVER_AVAIL, rec, fields);
    else await atCreate(TABLES.DRIVER_AVAIL, Object.assign({ Driver: [drvRec], 'Week Start': ws }, v.day ? { 'Available On': v.day } : { 'Status Text': v.text }, { 'Updated By': _me() }), { noUndo: true });
    // noUndo: the toolbar Undo would show the record code and undo by DELETE, which no role has here; «Επαναφορά» is the undo.
  } catch (e) {
    S.busy = false;
    _logErr(e, 'wi4 driver queue: availability save');
    _errToast(`Η διαθεσιμότητα του ${name} ΔΕΝ γράφτηκε — ${String((e && e.message) || e).slice(0, 120)}`);
    return;
  }
  // Read back: the table, not the answer, says what is written (principle 2).
  const back = await _readAvail(ws);
  S.busy = false;
  if (back.ok) S.avail = back;
  const got = back.ok ? _overrides().find((o) => o.driver_id === r.driver_id && o.week === ws) : undefined;
  const okNow = back.ok && (v.reset ? !got : got && (v.day ? got.available_on === v.day : got.status_text === v.text));
  rebuild(); _paintAll();
  if (!okNow) {
    _logErr(new Error('driver availability read-back mismatch: ' + JSON.stringify({ want: v, got: got || null, readOk: back.ok })), 'wi4 driver queue: read-back');
    _errToast(`Η διαθεσιμότητα του ${name} δεν φαίνεται στη βάση μετά την αποθήκευση — ξαναδοκίμασε`);
    return;
  }
  _toast(v.reset ? `${name}: πάλι ο υπολογισμός` : `${name}: ${v.day ? `${DQ().dayLabel(v.day)} ${_dm(v.day)}` : `«${v.text}»`} ✓`);
}

// ─── Drag from the queue onto an ΑΝΑΘΕΣΗ cell ─────────────────────────
function _onDragStart(e) {
  const tr = e.target.closest && e.target.closest('tr.d[data-dq]');
  if (!tr) return;
  if (I() && I().blockReadOnly()) { e.preventDefault(); return; }
  S.dragging = +tr.dataset.dq;
  tr.classList.add('dragging');
  _closePick();
  try { e.dataTransfer.setData(MIME, String(S.dragging)); e.dataTransfer.effectAllowed = 'move'; } catch (_) {}
  _ghost(e, _rowOf(S.dragging));
}
// The drag image is the board's own truck tile (plates over the driver), so what is carried looks like what lands.
// The browser snapshots it at setDragImage time; the node is removed on the next frame.
function _ghost(e, r) {
  if (!r || !e.dataTransfer || !e.dataTransfer.setDragImage) return;
  const plates = [(r.truck || {}).license_plate, (r.trailer || {}).license_plate].filter(Boolean).join(' · ');
  const g = document.createElement('div');
  g.className = 'wi4dq-ghost';
  g.innerHTML = `<span class="wi4-box own"><span class="wi4-l1 wi4-plate">${_esc(plates || '—')}</span><span class="wi4-l2">${_esc((r.driver || {}).full_name || _surname(r.driver))}</span></span>`;
  document.body.appendChild(g);
  try { e.dataTransfer.setDragImage(g, 14, 16); } catch (_) {}
  requestAnimationFrame(() => g.remove());
}
function _onDragEnd() { S.dragging = null; _mark(null); if (_el) _el.querySelectorAll('.dragging').forEach((n) => n.classList.remove('dragging')); }
const _isOurs = (e) => { try { return [...((e.dataTransfer && e.dataTransfer.types) || [])].includes(MIME); } catch (_) { return false; } };

// Attributes for an export's ΑΝΑΘΕΣΗ cell (modules/weekly_intl_v2.js _expRowHTML).
function dropAttrs(rowId) {
  return ` data-dq-row="${rowId}" ondragover="WI4DQ.over(event,${rowId})" ondragleave="WI4DQ.leave(event)" ondrop="WI4DQ.drop(event,${rowId})"`;
}
const _boardRow = (rowId) => ((X() && X().rows) || []).find((r) => r.id === rowId) || null;
const _expRec = (row) => ((X() && X().data.exports) || []).find((o) => o.id === (row.orderIds || [])[0]) || null;

// The warning, never a refusal (spec): a note, or loading before availability.
function verdict(q, loadDay) {
  const nm = (q.driver && q.driver.full_name) || _surname(q.driver);
  if (q.status_text) return `Ο ${nm} έχει σημείωση «${q.status_text}»`;
  const a = q.available || {};
  if (q.now || !a.from || !loadDay) return null;
  if (loadDay < a.from) return `Ο ${nm} είναι διαθέσιμος ${_dayWord(a.from)}, η φόρτωση είναι ${_dayWord(loadDay)}`;
  if (loadDay === a.from && a.to && a.to > a.from) return `Ο ${nm} ίσως είναι διαθέσιμος ${_dayWord(a.to)}, η φόρτωση είναι ${_dayWord(loadDay)}`;
  return null;
}
let _hint = null;
function _mark(cell, text, warn) {
  document.querySelectorAll('.wi4dq-over').forEach((n) => { if (n !== cell) n.classList.remove('wi4dq-over', 'wi4dq-warn'); });
  if (!cell) { if (_hint) _hint.classList.remove('on'); return; }
  cell.classList.add('wi4dq-over'); cell.classList.toggle('wi4dq-warn', !!warn);
  if (!_hint) { _hint = document.createElement('div'); _hint.className = 'wi4dq-hint'; document.body.appendChild(_hint); }
  _hint.textContent = text; _hint.className = 'wi4dq-hint on' + (warn ? ' warn' : '');
  const b = cell.getBoundingClientRect();
  _hint.style.left = Math.round(b.left) + 'px'; _hint.style.top = Math.round(b.top - 28) + 'px';
}
function over(e, rowId) {
  if (!_isOurs(e)) return;          // an import drag (or a file) is not ours: no preventDefault = no drop here
  e.preventDefault(); e.stopPropagation();
  const q = _rowOf(S.dragging), row = _boardRow(rowId), rec = row && _expRec(row);
  if (!q || !row) return;
  const w = verdict(q, _ymd(rec && rec.fields['Loading DateTime']));
  const cur = row.driverId ? ((X().data.drivers || []).find((d) => d.id === row.driverId) || {}).label || row.driverLabel : '';
  _mark(e.currentTarget, w || (cur ? `Αντί για ${cur}` : `Ανάθεση σε ${_surname(q.driver)}`), !!w);
}
function leave(e) { if (_isOurs(e) && !e.currentTarget.contains(e.relatedTarget)) _mark(null); }
async function drop(e, rowId) {
  let id = '';
  try { id = e.dataTransfer.getData(MIME); } catch (_) { id = ''; }
  if (!id) return;                   // not a driver drag: the cell's other handlers (none today) keep it
  e.preventDefault(); e.stopPropagation();
  _mark(null); S.dragging = null;
  await assign(+id, rowId);
}

// One assignment = the board's own popover save (WI_INTERNAL.saveFromPopover):
// same writes, confirms, RT sync, VS sync and re-read as a click in the popover.
async function assign(pg, rowId) {
  const in_ = I(); if (!in_ || in_.blockReadOnly()) return;
  const q = _rowOf(pg), row = _boardRow(rowId);
  if (!q || !row) return;
  if (row.type !== 'export' || row.hasSplitLegs || row.partnerId || row.partnerLabel) { _toast('Ο οδηγός ανατίθεται σε εξαγωγή με ιδιόκτητο όχημα ή «ΠΡΟΣ ΑΝΑΘΕΣΗ»', 'warn'); return; }
  const rec = _expRec(row);
  const what = (rec && typeof PlainRef !== 'undefined' && PlainRef.orderOf(rec)) || 'το φορτίο';
  const d = q.driver || {}, t = q.truck || {}, tl = q.trailer || {};
  const name = d.full_name || _surname(d);
  if (!d.legacy_id) { _errToast(`Ο ${name} δεν βρέθηκε στη λίστα οδηγών — η ανάθεση δεν έγινε`); return; }
  if (!t.legacy_id) { _toast(`Ο ${name} δεν έχει φορτηγό στο τελευταίο δρομολόγιο — ανάθεση από το κελί ΑΝΑΘΕΣΗ`, 'warn'); return; }
  const x = X();
  const curDrv = row.driverId ? (((x.data.drivers || []).find((v) => v.id === row.driverId) || {}).label || row.driverLabel || 'άλλον οδηγό') : '';
  if (row.driverId === d.legacy_id && row.truckId === t.legacy_id) { _toast(`Ο ${name} είναι ήδη σε αυτό το φορτίο`, 'warn'); return; }
  // A truck already on the row without a driver is replaced too: asked like a driver (review 5/12).
  const curTruck = !curDrv && ((row.truckId && row.truckId !== t.legacy_id) || (row.trailerId && row.trailerId !== (tl.legacy_id || '')))
    ? [row.truckLabel, row.trailerLabel].filter(Boolean).join(' · ') || 'άλλο όχημα' : '';
  const w = verdict(q, _ymd(rec && rec.fields['Loading DateTime']));
  if (curDrv || curTruck || w) {
    const plate = [t.license_plate, tl.license_plate].filter(Boolean).join(' · ');
    const msg = (curDrv ? `Το ${what} έχει τον ${curDrv}. Αντικατάσταση με ${name};` : curTruck ? `Το ${what} έχει το φορτηγό ${curTruck}. Αντικατάσταση με ${plate} · ${name};` : `${what}\nΟδηγός: ${name} · ${plate}`) + (w ? `\n\n⚠ ${w}` : '');
    const ok = await confirmAction(msg, { title: curDrv ? 'Η γραμμή έχει ήδη οδηγό' : curTruck ? 'Η γραμμή έχει ήδη φορτηγό' : 'Ανάθεση πριν τη διαθεσιμότητα', confirmLabel: curDrv || curTruck ? 'Αντικατάσταση' : 'Ανάθεση' });
    if (!ok) return;
  }
  // saveFromPopover reads the popover's inputs FIRST (syncPop): a popover left
  // open, or a hidden one still holding this row's inputs, would override the
  // dropped driver with what it shows. Closed and emptied before the save.
  in_.closePopover();
  const pop = document.getElementById('wi-popover'); if (pop) pop.innerHTML = '';
  const keys = ['truckId', 'truckLabel', 'trailerId', 'trailerLabel', 'driverId', 'driverLabel', 'partnerId', 'partnerLabel', 'partnerPlates'];
  const before = Object.fromEntries(keys.map((k) => [k, row[k]]));
  const lab = (arr, id, fb) => ((arr || []).find((v) => v.id === id) || {}).label || fb || '';
  Object.assign(row, {
    truckId: t.legacy_id, truckLabel: lab(x.data.trucks, t.legacy_id, t.license_plate),
    trailerId: tl.legacy_id || '', trailerLabel: tl.legacy_id ? lab(x.data.trailers, tl.legacy_id, tl.license_plate) : '',
    driverId: d.legacy_id, driverLabel: lab(x.data.drivers, d.legacy_id, d.full_name),
    partnerId: '', partnerLabel: '', partnerPlates: '',
  });
  const oid = (row.orderIds || [])[0], loadedAt = x._loadedAt;
  try { await in_.saveFromPopover(rowId); }
  catch (e2) { _logErr(e2, 'wi4 driver queue: saveFromPopover'); }
  // A successful save ends with a re-read of the week (renderWeeklyIntl): the
  // board then holds what the TABLE says, and that is checked here.
  if (X()._loadedAt !== loadedAt) {
    const now = (X().rows || []).find((r) => (r.orderIds || []).includes(oid));
    if (!now || now.driverId !== d.legacy_id) {
      _logErr(new Error(`driver queue: assignment read-back mismatch on ${oid}`), 'wi4 driver queue: read-back');
      _errToast(`Ο ${name} δεν φαίνεται στη βάση για ${what} μετά την αποθήκευση — έλεγξε τη γραμμή`);
    }
    return;
  }
  // No re-read: the save stopped before writing (a confirm declined, a check)
  // or failed (it says so on the row). The row goes back to its own values,
  // and if the table holds anything else the week is read again.
  Object.assign(row, before);
  try {
    const live = await atGetOne(TABLES.ORDERS, oid);
    const drv = typeof getLinkedId === 'function' ? getLinkedId(live && live.fields && live.fields.Driver) : null;
    if ((drv || '') !== (before.driverId || '')) await in_.renderWeeklyIntl();
  } catch (e3) { _logErr(e3, 'wi4 driver queue: read after a stopped save'); }
}

// ─── Global listeners (installed once; act only while the panel is open) ──
let _installed = false;
function _install() {
  if (_installed) return; _installed = true;
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !S.open) return;
    const m = document.getElementById('modalOverlay');
    if (m && m.classList.contains('open')) return;   // Esc belongs to the dialog first
    if (_pick) { _closePick(); return; }
    toggle(false);
  });
  document.addEventListener('click', (e) => { if (_pick && !e.target.closest('.wi4dq-pick')) _closePick(); }, true);
  addEventListener('resize', () => { if (S.open) place(); });
  // capture: the board scrolls inside #content, not the window
  document.addEventListener('scroll', () => { if (S.open) place(); if (_pick) _closePick(); }, true);
}
_install();

window.WI4DQ = Object.freeze({ MIME, buttonHTML, dropAttrs, over, leave, drop, assign, toggle, onPaint, place, verdict,
  // the rig reads the state; nothing in the app does
  _state: () => ({ open: S.open, st: S.st, err: S.err, ws: S.ws, availOk: S.avail.ok, res: S.res }) });
})();
