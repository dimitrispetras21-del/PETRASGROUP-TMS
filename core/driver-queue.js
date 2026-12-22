// ═══════════════════════════════════════════════════════════════════════
// DRIVER QUEUE — the order in which our drivers come back (global DriverQueue)
// ─────────────────────────────────────────────────────────────────────
// Spec: docs/superpowers/specs/2026-12-05-driver-queue-design.md (owner 4–5/12).
// Replaces the Excel list «Α/Α · ΟΔΗΓΟΣ · ΔΙΑΘΕΣΙΜΟΤΗΤΑ». Pure: no DOM, no
// clock, no fetch, so node --test proves it (tests/driver-queue.test.js).
// The «back» rule is ONE function on purpose: later a GPS source (MyGeotab)
// will feed it, and two copies of the rule would drift (principle 3).
// Live calculation (owner 4/12): nothing is stored except manual overrides.
// UMD like core/plain-ref.js: require() in node, window.DriverQueue in the page.
// ═══════════════════════════════════════════════════════════════════════
(function () {
'use strict';

const LONG = Object.freeze(['ΚΥΡΙΑΚΗ', 'ΔΕΥΤΕΡΑ', 'ΤΡΙΤΗ', 'ΤΕΤΑΡΤΗ', 'ΠΕΜΠΤΗ', 'ΠΑΡΑΣΚΕΥΗ', 'ΣΑΒΒΑΤΟ']);
const SHORT = Object.freeze(['Κυρ', 'Δευ', 'Τρί', 'Τετ', 'Πέμ', 'Παρ', 'Σάβ']);
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const VS_FAR_DAYS = 6; // spec assumption: VS > 6 days after loading is a data error

// Calendar day: 'YYYY-MM-DD' as it is; a datetime in LOCAL time (slicing a UTC
// ISO string gives the wrong day near midnight in Athens, see core/wi4-logic.js).
function ymd(v) {
  if (v == null || v === '') return null;
  const t = String(v).trim();
  if (DAY_RE.test(t)) return t;
  const d = new Date(t);
  if (isNaN(d)) return null;
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
// Day arithmetic in UTC on the calendar day, so DST never shifts it.
const toMs = (iso) => { const m = DAY_RE.exec(iso); return Date.UTC(+m[1], +m[2] - 1, +m[3]); };
const addDays = (iso, n) => (iso ? new Date(toMs(iso) + n * 864e5).toISOString().slice(0, 10) : null);
const diff = (a, b) => Math.round((toMs(b) - toMs(a)) / 864e5);

// Owner's table, A = load day of the return: delivery ≤ B → delivery; = Γ → Γ;
// = Δ with VS on Γ → Γ; otherwise Γ..Δ. A VS later than Γ counts as the
// delivery (spec assumption, to confirm in the PR).
function backDay({ loadDate, deliveryDate, vsDate } = {}) {
  const a = ymd(loadDate), d0 = ymd(deliveryDate), vs = ymd(vsDate);
  if (!a || !d0) return { from: null, to: null, warn: 'no_dates' };
  const warn = vs && diff(a, vs) > VS_FAR_DAYS ? 'vs_far' : null;
  const g = addDays(a, 2);
  let d = d0;
  if (vs && vs > g && vs < d0) d = vs;
  const n = diff(a, d);
  if (n <= 2) return { from: d, to: d, warn };
  if (n === 3 && vs === g) return { from: g, to: g, warn };
  return { from: g, to: addDays(a, 3), warn };
}

function availableFrom(back) {
  back = back || {};
  return { from: addDays(back.from, 2), to: addDays(back.to, 2) };
}

function dayLabel(v, opts) {
  const names = opts && opts.short ? SHORT : LONG;
  const one = (iso) => (iso && DAY_RE.test(iso) ? names[new Date(toMs(iso)).getUTCDay()] : '');
  if (v && typeof v === 'object') {
    if (!v.from) return '';
    return v.to && v.to !== v.from ? `${one(v.from)}/${one(v.to)}` : one(v.from);
  }
  return one(v);
}

const fieldsOf = (rec) => (rec && rec.fields) || rec || {};
const ourIntl = (r) => r && r.scope === 'INTL' && String(r.status || '').toLowerCase() !== 'cancelled'
  && r.driver_id != null && r.partner_id == null;
const startKey = (r) => String(r.start_at || r.date_start || '');

// Latest RT per driver: a driver with two RTs in the week counts by the last.
function latestByDriver(rts) {
  const m = new Map();
  for (const r of (rts || []).filter(ourIntl)) {
    const cur = m.get(r.driver_id);
    if (!cur || startKey(r) > startKey(cur)) m.set(r.driver_id, r);
  }
  return m;
}

// The return = the IMPORT legs with the highest seq; with several orders on it,
// the one that loads last decides when the truck is back. Only IMPORT counts: a trip
// whose return is not entered yet has just its export, and taking that as the return
// showed the driver free on the day he unloads in Europe (owner 5/12, W50). The same when an
// export comes after the import: the truck ends abroad, so the earlier import is not his return.
function returnLegs(rt) {
  const legs = ((rt && rt.ct_rt_legs) || []).filter((l) => l && l.order_id != null);
  if (!legs.length) return [];
  const top = Math.max(...legs.map((l) => Number(l.seq) || 0));
  return legs.filter((x) => (Number(x.seq) || 0) === top && String(x.direction || '').toUpperCase() === 'IMPORT');
}

function returnDates(rt, ordersById) {
  const legs = returnLegs(rt);
  if (!legs.length) return null;
  let best = null;
  for (const l of legs) {
    const f = fieldsOf((ordersById || {})[l.order_id]);
    const c = { load: ymd(f['Loading DateTime']), del: ymd(f['Delivery DateTime']),
      vs: f['Veroia Switch'] ? ymd(f['VS CD Date']) : null, order_id: l.order_id };
    if (!best || (c.load || '') > (best.load || '')) best = c;
  }
  return best;
}

// Which week a trip counts in = the day its return LOADS (owner 8/12). By its start day, a trip that left on
// Wednesday–Friday of W−2 and loads its return in W−1 sat on top as «back from W−2 · ΤΩΡΑ» (W51: 5 drivers).
// A trip with no return yet counts by its start. From the last week on (a return that loads this week or later
// too) it is W−1; before W−2, it is no longer in the queue.
function splitWeeks(rts, ordersById, week) {
  const mid = addDays(week, -7), from = addDays(week, -14);
  const rtsPrev = [], rtsPrev2 = [];
  for (const r of rts || []) {
    if (!r) continue;
    const ret = returnDates(r, ordersById);
    const key = (ret && ret.load) || ymd(r.date_start || r.start_at);
    if (!key) continue;
    if (key >= mid) rtsPrev.push(r);
    else if (key >= from) rtsPrev2.push(r);
  }
  return { rtsPrev, rtsPrev2 };
}

function build({ week, rtsPrev, rtsPrev2, ordersById, drivers, trucks, trailers, assignedThisWeek, overrides } = {}) {
  const byId = (arr, id) => (arr || []).find((x) => x && x.id === id) || null;
  const prev = latestByDriver(rtsPrev), prev2 = latestByDriver(rtsPrev2);
  const ov = new Map((overrides || []).filter((o) => o && o.week === week).map((o) => [o.driver_id, o]));
  const assigned = assignedThisWeek || {};
  // Every order the driver's own last-weeks trips carry. An export of his own W−1 trip that delivers this week sits
  // on this week's board too; it is the trip he is on, not a new assignment (audit 5/12: 6 of 18 drivers struck).
  const own = new Map();
  for (const rt of [].concat(rtsPrev || [], rtsPrev2 || [])) {
    // A cancelled trip is not the one he is on: its export may be his NEW assignment this week.
    if (!rt || rt.driver_id == null || rt.status === 'cancelled') continue;
    const set = own.get(rt.driver_id) || new Set();
    for (const l of rt.ct_rt_legs || []) if (l && l.order_id != null) set.add(Number(l.order_id));
    own.set(rt.driver_id, set);
  }
  const newAssignment = (pg) => {
    const mine = own.get(pg) || new Set();
    return [].concat(assigned[pg] || []).find((a) => a && !(a.orderNo != null && mine.has(Number(a.orderNo)))) || null;
  };
  const rows = [], statusRows = [];
  const entries = [...prev.values()].map((r) => [r, false])
    .concat([...prev2.values()].filter((r) => !prev.has(r.driver_id)).map((r) => [r, true]));
  for (const [rt, fromPrev2] of entries) {
    const ret = returnDates(rt, ordersById);
    const back = ret ? backDay({ loadDate: ret.load, deliveryDate: ret.del, vsDate: ret.vs })
      : { from: null, to: null, warn: 'no_return' };
    const row = {
      driver_id: rt.driver_id, driver: byId(drivers, rt.driver_id), truck: byId(trucks, rt.truck_id),
      trailer: byId(trailers, rt.trailer_id), rt_id: rt.id, order_id: ret ? ret.order_id : null,
      loadDate: ret ? ret.load : null, back: { from: back.from, to: back.to }, warn: back.warn,
      available: availableFrom(back), fromPrev2, now: false, manual: false,
      assigned: newAssignment(rt.driver_id),
    };
    // «ΤΩΡΑ» only when the W−2 return already ended before this week began.
    if (fromPrev2 && back.to && back.to < week) row.now = true;
    const o = ov.get(rt.driver_id);
    if (o) {
      row.manual = true; row.updated_by = o.updated_by || null; row.updated_at = o.updated_at || null;
      if (o.status_text) { row.status_text = o.status_text; statusRows.push(row); continue; }
      if (o.available_on) { row.available = { from: o.available_on, to: o.available_on }; row.now = false; }
    }
    rows.push(row);
  }
  // A row without dates goes last but never disappears (spec «αν σπάσει»); a vs_far row has its days, so it keeps its place.
  // A manual day clears the warning: the dispatcher has told us the answer.
  const bad = (r) => ((r.warn === 'no_dates' || r.warn === 'no_return') && !r.manual ? 1 : 0);
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  rows.sort((a, b) => bad(a) - bad(b) || (b.fromPrev2 - a.fromPrev2)
    || cmp(a.available.from || '9', b.available.from || '9') || cmp(a.loadDate || '9', b.loadDate || '9')
    || (Number(a.rt_id) || 0) - (Number(b.rt_id) || 0));
  return { rows, statusRows,
    counts: { total: rows.length + statusRows.length, free: rows.filter((r) => !r.assigned).length } };
}

const DriverQueue = Object.freeze({ backDay, availableFrom, dayLabel, returnLegs, splitWeeks, build });
if (typeof module !== 'undefined') module.exports = DriverQueue; else window.DriverQueue = DriverQueue;
})();
