// ═══════════════════════════════════════════════════════════════════════
// WEEKLY NATIONAL v5 — pure logic (global WN5L)
// ─────────────────────────────────────────────────────────────────────
// Plan: docs/superpowers/plans/2026-10-26-f4a-national-v5-screens.md, Task T4. Input: the JSON of GET /plan/board
// (worker/migrations/072_plan_functions.sql plan_board); the fixture tests/fixtures/wn5-week.json is held to that
// SQL by tests/wn5-logic.test.js, so a new key of the board cannot be missed here.
//
// Plain functions on plain objects: no DOM, no WNATL, no Date.now() — «today» is an argument — so the board, the
// queue and the Veroia line read ONE rule each and node --test proves them without a browser. The same file loads
// as a browser global and as a node module. At load it only defines WN5L (tests/wn5-contract.test.js).
//
// What this file does NOT decide (principle 3, spec §3 Board): whether something is executed, dimmed or late. Those
// come from the base (v_rt_stop_state.dim / side_dim / cycle_dim / has_late / has_vehicle, v_piece_state.overdue)
// and are copied as they are. What is computed here is display only: the day a row sits under, the numbering of
// cycles and points, sums of pallets, the Athens hh:mm of an instant.
// ═══════════════════════════════════════════════════════════════════════
(function () {
'use strict';

const freeze = Object.freeze;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
// Pallets of one trailer: the capacity of core/load-plan.js (owner 17/11), never a 33 of its own. The board (plan_board)
// sends no pallet type, so every load counts as euro: 33, the base's over_33 warning (Ε-17). Display only.
const CAP = (typeof LoadPlan !== 'undefined' ? LoadPlan : require('./load-plan.js')).capacity({});
// Local pickups (owner 25/11, «Yes, by distance»): a VS export's loading point within 80 km of Veroia is picked up by
// the local driver, never by a national truck, so its waiting row is a «Τοπική παραλαβή», not one more load «χωρίς
// φορτηγό». Measured 25/11: the waiting VS export places of W47/W48 sit at 13–77 km or at 198 km and more, so 80 km
// splits them with room either side. ONE rule for the board, ΕΠΟΜΕΝΑ and the «+» lists (localPlace), never a copy.
const LOCAL_PICKUP_KM = 80;
function kmBetween(a, b) {
  const rad = (x) => (x * Math.PI) / 180;
  const dLa = rad(b.lat - a.lat), dLo = rad(b.lon - a.lon);
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLo / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h)));
}
const _coordOk = (c) => !!c && Number.isFinite(c.lat) && Number.isFinite(c.lon) && Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180;
// true = local, false = not, null = cannot tell (no catalogue of coordinates, or the place / the hub has none). A place
// without coordinates is NOT local: it stays a load without a truck and the board says why (never a guessed distance).
function localPlace(locId, coordOf, hubId) {
  if (typeof coordOf !== 'function' || hubId == null || locId == null || locId === '') return null;
  if (Number(locId) === Number(hubId)) return null;
  const h = coordOf(Number(hubId)), p = coordOf(Number(locId));
  if (!_coordOk(h) || !_coordOk(p)) return null;
  return kmBetween(h, p) <= LOCAL_PICKUP_KM;
}
// Upper case is TYPED (the tonos trap of CSS text-transform).
const DOW_HEAD = freeze(['ΚΥΡΙΑΚΗ', 'ΔΕΥΤΕΡΑ', 'ΤΡΙΤΗ', 'ΤΕΤΑΡΤΗ', 'ΠΕΜΠΤΗ', 'ΠΑΡΑΣΚΕΥΗ', 'ΣΑΒΒΑΤΟ']);
const LISTS = freeze(['cycles', 'waiting', 'hub', 'notices']);
const ATH_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Athens', year: 'numeric', month: '2-digit', day: '2-digit' });
const ATH_TIME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Athens', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

class ShapeError extends Error {
  constructor(what) { super('plan_board shape: ' + what); this.name = 'ShapeError'; this.what = what; }
}

// pallets: one decimal at most (numeric(6,1)). F1/F4 (owner 28/10, 080): pallets not known yet come as null and STAY
// null - never 0 (principle 1: an unknown read as 0 makes a truck look emptier than it is). A sum is the sum of the
// known ones plus how many are unknown (_unk): the screens write «;π» for one unknown, «12+;» for a sum with unknowns.
const r1 = (x) => (x == null ? null : Math.round(Number(x) * 10) / 10);
const _sum = (items) => r1(items.reduce((n, x) => n + (x.pallets == null ? 0 : Number(x.pallets)), 0));
const _unk = (items) => items.filter((x) => x.pallets == null).length;
// «;» unknown (alone, or nothing known beside it) · «12» · «12+;» (known 12 and unknown pieces): ONE text for every v5
// screen — the forms, the sheet, the dialogs and the ramp call it, none keeps a copy
function palText(n, unknown) {
  if (n == null || (unknown > 0 && !Number(n))) return ';';
  const t = String(Math.round(Number(n) * 10) / 10).replace('.', ',');
  return unknown > 0 ? t + '+;' : t;
}
const _ms = (iso) => { const t = new Date(iso).getTime(); return Number.isNaN(t) ? Infinity : t; };
// The board's row order: days by the row's day (dayKey: a ΚΑΘΟΔΟΣ by its first delivery day, a row with no ΚΑΘΟΔΟΣ by
// its ΑΝΟΔΟΣ loading day, owner 8/11 — until then the Veroia loading day); inside a day the cycles first, then the
// loads waiting for a vehicle (Figma 2011:7745 row order). The cycles stand in tiers (tierOf, owner 8/12/2026): our
// trucks that go down AND come back, then our trucks on one side only, then the partners, then those without a
// vehicle; by that time inside a tier. The truck numbers follow (boardNumbers). ONE rule: «Παραγγελίες ›
// Εβδομάδα» sorts its national rows with it too, so Ειρήνη compares the two lists row by row (owner 2/11/2026).
// Rows: { dayKey, kind: 'cycle' | other, tier?: 0..3, sortAt: ISO, key }; a row without tier counts as tier 0.
function rowOrder(a, b) {
  return String(a.dayKey || '').localeCompare(String(b.dayKey || ''))
    || (a.kind === b.kind ? 0 : a.kind === 'cycle' ? -1 : 1)
    || ((a.tier || 0) - (b.tier || 0))
    || ((_ms(a.sortAt) - _ms(b.sortAt)) || 0)
    || String(a.key).localeCompare(String(b.key));
}
function athensDay(iso) { if (!iso) return null; const d = new Date(iso); return Number.isNaN(d.getTime()) ? null : ATH_DAY.format(d); }
function athensTime(iso) { if (!iso) return null; const d = new Date(iso); return Number.isNaN(d.getTime()) ? null : ATH_TIME.format(d); }
// F1 (owner 28/10): a point entered without a window is stored as its whole Athens day, 00:00–23:59 (the order form's
// default, as the Δ1 default of #160): the schema keeps a window on every national point and the base invents no hour.
// ONE reader rule for every screen (principle 3): the same Athens day, 00:00 to 23:59 = «όλη η ημέρα», never an hour
// someone agreed. A window over two days is never «όλη η ημέρα».
const DAY_WIN = freeze({ from: '00:00', to: '23:59' });
function allDay(fromIso, toIso) {
  const a = athensDay(fromIso);
  return !!a && a === athensDay(toIso) && athensTime(fromIso) === DAY_WIN.from && athensTime(toIso) === DAY_WIN.to;
}
// F64 (owner 31/10): the base wants planned_to > planned_from, so «the same hour» is stored as one minute (08:00–08:01)
// and an arrival with no hour («ως 23:59») as 23:58–23:59. Printed as stored, both read as a window nobody agreed.
// ONE reader rule for the board and the driver sheet (principle 3): a window of at most one minute is an instant,
// «στις 08:00»; the instant that ends the day is the deadline «ως 23:59»; the whole day stays «όλη η ημέρα».
// It reads the Athens clock (HH:MM, what the board's model carries): a window over midnight is never an instant. An
// old 24 h «08:00 → 08:00 next day» stored before F64 keeps «08:00–08:00»: its row sits on the end day, and «στις 08:00»
// there would name an appointment that never was (code review). null when an end is missing (each screen keeps «—»).
function winText(from, to, all) {
  if (!from || !to) return null;
  if (all) return 'όλη η ημέρα';
  const min = (hm) => { const x = /^(\d{2}):(\d{2})$/.exec(hm); return x ? Number(x[1]) * 60 + Number(x[2]) : NaN; };
  const d = min(to) - min(from);
  if (d === 1) return to === DAY_WIN.to ? 'ως ' + DAY_WIN.to : 'στις ' + from;
  return from + '–' + to;
}
function _addDays(day, n) { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); }
function _dowOf(day) { const [y, m, d] = day.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); }
// The board's day words come from ONE place, WI4.dayLabel (core/wi4-logic.js): «Τρί 13/10».
function _wi4() {
  if (typeof WI4 !== 'undefined') return WI4;
  if (typeof require === 'function') { try { return require('./wi4-logic.js'); } catch (_) { return null; } }
  return null;
}
const _dow = (day) => { const lg = _wi4(); return lg && day ? lg.dayLabel(day).split(' ')[0] : day || ''; };
const _rate = (x) => Number(x).toLocaleString('el-GR', { maximumFractionDigits: 2 });
const _idOrNull = (x) => (x === null || x === undefined || x === '' || !Number.isFinite(Number(x)) ? null : Number(x));
// The distinct temperatures of a point's loads (°C, ascending): what the driver keeps the trailer at. Unknown = none
// (an empty list), never 0 — a missing temperature is not «0 °C» (trap 2 of CLAUDE.md).
const _temps = (items) => [...new Set((items || []).map((x) => x && x.temperature_c)
  .filter((t) => t !== null && t !== undefined && t !== '' && Number.isFinite(Number(t))).map(Number))].sort((a, b) => a - b);

// The Veroia hub has no flag on the board's stops (072 plan_board sends location_id only). Its id is read from the
// one fact the base guarantees about a VS (072 leg_place, «από την αφετηρία του, μέσω Βέροιας»): a vs_import starts
// at the hub, a vs_export ends there. A hub[] item IS at the hub (071 at_hub); it names its destination
// (nat_to_location_id, 074a) but not where it stands, so it says nothing about the hub's id. No VS in the week → null (opts.hubId from PlanIds.hub() when the catalogue exists, Ε-27); model()
// then puts HUB_UNKNOWN on the board, never a silent ordinary «ΒΕΡΟΙΑ» stop (Ε-44).
function hubFromBoard(board, errors) {
  const seen = new Set();
  for (const w of (board && board.waiting) || []) {
    if (w.kind === 'vs_import' && w.nat_from_location_id != null) seen.add(Number(w.nat_from_location_id));
    if (w.kind === 'vs_export' && w.nat_to_location_id != null) seen.add(Number(w.nat_to_location_id));
  }
  for (const c of (board && board.cycles) || []) for (const s of c.stops || []) for (const l of s.legs || []) {
    if ((l.kind === 'vs_import' && l.act === 'load') || (l.kind === 'vs_export' && l.act === 'unload')) seen.add(Number(s.location_id));
  }
  if (seen.size > 1 && errors) errors.push('Δεν βρέθηκε ένας μόνο κόμβος Βέροιας στα δεδομένα (θέσεις ' + [...seen].join(', ') + ')');
  return seen.size === 1 ? [...seen][0] : null;
}

// 072 boards carry no `segments` key: one segment from the cycle's own vehicle, drawn exactly as today (R-59).
// With 072b the key is a non-empty list; present but not that is a shape the screen cannot draw (OPEN-9).
function segmentsOf(cycle) {
  if (!cycle || typeof cycle !== 'object') throw new ShapeError('cycle');
  if (!Object.prototype.hasOwnProperty.call(cycle, 'segments')) {
    const stops = Array.isArray(cycle.stops) ? cycle.stops : [];
    // has_vehicle is the base's (v_rt_stop_state); only a cycle without stops falls back to that view's own CASE.
    const has = stops.length ? stops[0].has_vehicle === true : cycle.trip_type === 'PARTNER' ? cycle.partner_id != null : cycle.truck_id != null;
    return { source: 'cycle', segments: [{ segment_id: null, label: null, trip_type: cycle.trip_type, truck_id: cycle.truck_id, truck: cycle.truck,
      trailer_id: cycle.trailer_id, trailer: cycle.trailer, driver_id: cycle.driver_id, driver: cycle.driver, partner_id: cycle.partner_id,
      partner: cycle.partner, partner_rate: cycle.partner_rate, has_vehicle: has, stop_ids: null }] };
  }
  if (!Array.isArray(cycle.segments) || !cycle.segments.length) throw new ShapeError(`cycles[${cycle.rt_id}].segments`);
  return { source: 'segments', segments: cycle.segments };
}

// 124 (owner 5/12, E2): the trip a load of the board joins when it is given an own truck - the base's rule (124
// plan_rt_update), read from the board on screen so the form can say it BEFORE the press. The base is the judge: what
// it cannot see here (money, a local loading) it checks itself, and the answer's «joined» is what the screen then says.
// c: the load (a trip without a vehicle, a board row, stops on one side). v = { truck, driver, trailer } of the form.
// → null (no join: the call is what it was), { one: cycle } or { many: [cycles] } (the base then joins none).
function joinTarget(cycles, rtId, v) {
  const list = Array.isArray(cycles) ? cycles : [];
  const c = list.find((x) => x && x.rt_id === rtId);
  if (!c || !v || v.truck == null || c.truck_id != null || c.trailer_id != null || c.driver_id != null || c.partner_id != null) return null;
  if (c.trip_type !== 'OWNED' || !Array.isArray(c.board) || !c.board.length || !Array.isArray(c.stops) || !c.stops.length) return null;
  const sides = [...new Set(c.stops.map((s) => s.side))];
  if (sides.length !== 1 || !c.board.some((b) => b && b.side === sides[0])) return null;
  const side = sides[0];
  const days = (st, k) => st.map((s) => athensDay(s[k])).filter(Boolean).sort();
  const own = days(c.stops, side === 'ANODOS' ? 'planned_from' : 'planned_to');
  const day = side === 'ANODOS' ? own[0] : own[own.length - 1];
  const other = side === 'ANODOS' ? 'KATHODOS' : 'ANODOS';
  const hits = list.filter((x) => {
    if (!x || x.rt_id === rtId || x.trip_type !== 'OWNED' || x.truck_id !== v.truck) return false;
    if (v.driver != null && x.driver_id !== v.driver) return false;
    if (v.trailer != null && x.trailer_id !== v.trailer) return false;
    let seg;
    try { seg = segmentsOf(x); } catch (_) { return false; }
    if (seg.segments.length !== 1) return false;
    const st = Array.isArray(x.stops) ? x.stops : [];
    if (st.some((s) => s.side === side)) return false;
    const od = days(st.filter((s) => s.side === other), side === 'ANODOS' ? 'planned_to' : 'planned_from');
    if (!od.length) return false;
    return (side === 'ANODOS' ? od[od.length - 1] : od[0]) === day;
  });
  return hits.length === 1 ? { one: hits[0], side, day } : hits.length > 1 ? { many: hits, side, day } : null;
}
// Owned cycles of one truck in the week, by start: «κύκλος 1» alone, «1/2», «2/2» (owner 22/10). Partners: none.
function cycleNumbers(cycles) {
  const by = new Map();
  for (const c of cycles || []) {
    if (c.trip_type === 'PARTNER' || c.truck_id == null) continue;
    if (!by.has(c.truck_id)) by.set(c.truck_id, []);
    by.get(c.truck_id).push(c);
  }
  const out = new Map();
  for (const list of by.values()) {
    list.sort((a, b) => _ms(a.start_at) - _ms(b.start_at) || a.rt_id - b.rt_id);
    list.forEach((c, i) => out.set(c.rt_id, { n: i + 1, m: list.length }));
  }
  return out;
}

// x/33 of one side: the pallets its stops load (raw board stops of that side).
function capacity(sideStops) {
  const loads = (sideStops || []).flatMap((s) => (s.legs || []).filter((l) => l.act === 'load'));
  const pallets = _sum(loads);
  return { pallets, unknown: _unk(loads), over: pallets > CAP ? r1(pallets - CAP) : 0 };
}

// «μπαίνει kη»: the place a new stop would take by its planned_from (display only — the base orders the stops).
function stopRank(stops, plannedFrom) {
  const at = _ms(plannedFrom);
  return 1 + (stops || []).filter((s) => _ms(s.planned_from) < at).length;
}

function searchParts(row) {
  return (row && Array.isArray(row._parts) ? row._parts : []).filter((x) => x != null && String(x).trim() !== '').map(String);
}

function _legs(s, act) { return (s.legs || []).filter((l) => l.act === act); }
// Owner 2/11 (loose rules now: an order saves without a price or an hour, and is completed later): what it still lacks
// is said on the board, so nothing is forgotten. «λείπει τιμή»: a NATIONAL order whose price came as null (080 keeps a
// missing price NULL, plan_board sends the key) — an absent key is «the board did not say», never «missing», and a VS
// sends price: null by design (its price is the international's), so only nat_order_id counts. Once per order on a
// row, on its first point drawn. No «λείπει ώρα» (owner 2/11): «όλη η ημέρα» is the normal case — hours go only where
// the dispatcher wants them — and a note shows only when it asks for an action.
// «PE» (owner 2/11, «θέλω να φαίνεται και το PE flag στα εθνικά»): the clients of a side whose loads carry pallet
// exchange, from plan_board's own key (legs[] and waiting[]: vs.pallet_exchange = the national order's, or for a VS
// piece the INTERNATIONAL order's, 071 v_shipment). null = none, never «Όχι» for a key the board did not send (hub[]
// items have none: they are never marked).
// 126 (load board wave 4, owner 29/11 «πρώτα φορτίο, μετά παραγγελία»): a leg of a point with no order behind it
// (plan_board leg.unordered) has no client. It is named so where a client would stand, never left blank: a blank reads
// as «a client the board did not load», and the line must keep asking for its order until the invoicing (rule 9)
const NO_ORDER = 'χωρίς παραγγελία';
function _who(l) { return (l && l.client) || (l && l.unordered === true ? NO_ORDER : null); }
function _peOf(items) {
  const on = (items || []).filter((x) => x && x.pallet_exchange === true);
  return on.length ? { clients: [...new Set(on.map((x) => x.client).filter(Boolean))] } : null;
}
const _noPriceIds = (items) => [...new Set(items.filter((x) => x && x.nat_order_id != null
  && Object.prototype.hasOwnProperty.call(x, 'price') && x.price === null).map((x) => x.nat_order_id))];
function _marks(pts) {
  const seen = new Set();
  for (const p of pts) {
    const fresh = (p._np || []).filter((id) => !seen.has(id));
    fresh.forEach((id) => seen.add(id));
    p.noPrice = fresh.length > 0;
    delete p._np;
  }
}
// The pallets of a point, one number per order (owner 5/12, wave 2c; weekly-notes §1): two orders loaded or delivered
// at the same place are one stop of the base, and their sum alone («33π») hid that they are 15 + 18. null for one
// order, or when a pallet count is missing (the sum then already says «?»).
function _parts(legs) {
  const by = new Map();
  for (const l of legs || []) {
    if (l.pallets == null) return null;
    // one order = one number: a national order by its id, a VS leg by its INTERNATIONAL order (its pieces are parts of
    // one load, never two orders), a piece of neither by itself
    const k = l.nat_order_id != null ? 'n' + l.nat_order_id : l.order_id != null ? 'o' + l.order_id : 'p' + l.piece_id;
    by.set(k, (by.get(k) || 0) + Number(l.pallets));
  }
  return by.size > 1 ? [...by.values()].map(r1) : null;
}
function _point(s, pallets, legs, unknown) {
  // locId: the screen names the place's city from the catalogue (owner 28/10: place + city, as the Weekly International)
  return { stopId: s.stop_id, n: 0, name: s.location || '—', city: null, locId: s.location_id == null ? null : Number(s.location_id),
    clients: [...new Set((s.legs || []).map(_who).filter(Boolean))], temps: _temps(legs),
    from: athensTime(s.planned_from), to: athensTime(s.planned_to), allDay: allDay(s.planned_from, s.planned_to), pallets, palUnknown: unknown || 0,
    parts: _parts(legs),
    dim: s.dim === true, late: s.has_late === true, segmentId: null, segLabel: null, day: s.stop_day || athensDay(s.planned_to),
    _np: _noPriceIds(legs) };
}
// One side of a cycle. KATHODOS: the hub stop is the Veroia loading (its window shows under «Βέροια», on the side,
// never on the vehicle tile: owner 25/10); ANODOS: the last hub stop closes the cycle («Βέροια · τέλος κύκλου»).
function _side(name, list, hubId) {
  const isHub = (s) => hubId != null && Number(s.location_id) === hubId;
  const hubIdx = list.map((s, i) => (isHub(s) ? i : -1)).filter((i) => i >= 0);
  const vIdx = name === 'KATHODOS' && hubIdx.length ? hubIdx[0] : -1;
  const eIdx = name === 'ANODOS' && hubIdx.length ? hubIdx[hubIdx.length - 1] : -1;
  const from = [], to = [];
  let vBefore = 0;   // loadings the cycle makes BEFORE its Veroia loading (list is in seq order): drawn first (Figma H1 row 5)
  list.forEach((s, i) => {
    if (i === vIdx || i === eIdx) return;
    const loads = _legs(s, 'load'), unloads = _legs(s, 'unload');
    const isFrom = loads.length && !unloads.length ? true : unloads.length ? false : name === 'ANODOS';
    if (isFrom && vIdx >= 0 && i < vIdx) vBefore++;
    (isFrom ? from : to).push(_point(s, isFrom ? _sum(loads) : _sum(unloads), isFrom ? loads : unloads, _unk(isFrom ? loads : unloads)));
  });
  from.forEach((p, i) => { p.n = i + 1; });
  to.forEach((p, i) => { p.n = i + 1; });
  const v = vIdx >= 0 ? list[vIdx] : null;
  const dayStop = v || list[0];
  const e = eIdx >= 0 ? list[eIdx] : null;
  // ΑΝΟΔΟΣ (owner 8/11, «όπως το διεθνών, θέλω να εμφανίζεται η ημέρα παράδοσης των ΑΝΟΔΩΝ»): its first delivery, else
  // its arrival at Veroia (the cycle's end), as the Weekly International's import shows its delivery day
  const aTo = name !== 'ANODOS' ? null : to.length ? to[0].day : e ? e.stop_day || athensDay(e.planned_to) : null;
  const pallets = _sum(list.flatMap((s) => _legs(s, 'load')));
  const palUnknown = _unk(list.flatMap((s) => _legs(s, 'load')));
  return {
    side: {
      // toDay = the FIRST delivery day (owner 2/11, «Ναι, και στα Εθνικά»): the head says «→ Τρί 3/11» and a point
      // of a later day carries its own divider «Τετ 4/11» (WI4.dayBreaks), as on the Weekly International. Until 2/11
      // it was the LAST day, so a Tuesday delivery read as Wednesday's.
      side: name, day: dayStop.stop_day || null, toDay: name === 'KATHODOS' ? (to.length ? to[0].day : null) : aTo,
      veroia: v ? { stopId: v.stop_id, from: athensTime(v.planned_from), to: athensTime(v.planned_to), allDay: allDay(v.planned_from, v.planned_to) } : null, vBefore,
      headDim: dayStop.dim === true, from, to, pallets, palUnknown, over: pallets > CAP ? r1(pallets - CAP) : 0,
      sideDim: list[0].side_dim === true, gap: null, pe: _peOf(list.flatMap((s) => s.legs || [])),
    },
    endStop: eIdx >= 0 ? list[eIdx] : null,
  };
}
// Owner 8/11 («ρότα προώθησης … είναι ένα πραγματικό φορτίο, άρα κανονικό leg· το δρομολόγιο αποτελείται από τρία,
// τέσσερα, πέντε leg»; «όπως στα διεθνή, άσε τη Βέροια»): a load the truck picks up AFTER it has delivered another
// load on the same side is a rota leg — the same truck takes another client's load on the way. The base already
// keeps it in the cycle (POST /plan/legs, by seq); nothing stores «rota», so it is read from the base's own stop order
// (seq), the one order the driver sheet also prints. Veroia stops never count (the hub is not a rota). A rota leg
// leaves the side's ΦΟΡΤΩΣΗ / ΠΑΡΑΔΟΣΗ cells and its pallets (they are never on the truck together with the side's,
// so the x/33 stays true) and is drawn as its own line inside the row (WN5 _rotaHTML, Figma 2607:7796).
function _rotaSplit(name, list, hubId) {
  const isHub = (s) => hubId != null && Number(s.location_id) === hubId;
  const unloadAt = new Map();
  list.forEach((s, i) => { for (const l of _legs(s, 'unload')) unloadAt.set(l.leg_id, i); });
  const rota = [];
  const ids = new Set();
  list.forEach((s, i) => {
    if (isHub(s)) return;
    for (const l of _legs(s, 'load')) {
      const u = unloadAt.get(l.leg_id);
      if (u === undefined || u <= i || isHub(list[u])) continue;
      // another load delivered (not at Veroia) at or before this pickup, by the base's order
      const after = list.slice(0, i + 1).some((x) => !isHub(x) && _legs(x, 'unload').some((v) => v.leg_id !== l.leg_id && !ids.has(v.leg_id)));
      if (!after) continue;
      ids.add(l.leg_id);
      const t = list[u];
      const unl = _legs(t, 'unload').filter((v) => v.leg_id === l.leg_id);
      const from = _point(s, _sum([l]), [l], _unk([l]));
      const to = _point(t, _sum(unl), unl, _unk(unl));
      rota.push({ legId: l.leg_id, pieceId: l.piece_id, natOrderId: l.nat_order_id == null ? null : l.nat_order_id,
        client: _who(l), reference: l.reference || null, side: name, from, to,
        pallets: _sum([l]), palUnknown: _unk([l]), day: from.day, toDay: to.day });
    }
  });
  if (!ids.size) return { list, rota };
  const kept = list.map((s) => ((s.legs || []).some((l) => ids.has(l.leg_id)) ? Object.assign({}, s, { legs: s.legs.filter((l) => !ids.has(l.leg_id)) }) : s))
    .filter((s, i) => isHub(s) || (s.legs || []).length || !(list[i].legs || []).length);
  return { list: kept, rota };
}
// bare: no vehicle on the cycle yet (a load of the national load board, «ΠΡΟΣ ΑΝΑΘΕΣΗ»). «Κενό γύρισμα · ελεύθερο από …»
// speaks of a truck that comes back empty: on a line without a truck it said what is not (owner 5/12, wave 2c;
// weekly-notes §1). Such a line says only that it has no ΑΝΟΔΟΣ, the mirror of «Χωρίς κάθοδο».
function _gapSide(c, kath, bare) {
  let text = 'Κενό γύρισμα';
  if (bare) text = 'Χωρίς άνοδο';
  else if (c.trip_type === 'PARTNER') text = 'Μόνο κάθοδος · συνεργάτης';
  else if (kath && kath.to.length) {
    const last = kath.to[kath.to.length - 1];
    // 2h (coordinator 1/11): the day the truck is free, its hour only when it is not the day's end, and no repeat of
    // the delivery the ΚΑΘΟΔΟΣ cell already names beside it
    text = `Κενό γύρισμα · ελεύθερο από ${_dow(last.day)}${last.to && last.to !== '23:59' ? ' ' + last.to : ''}`;
  }
  return { side: 'ANODOS', day: null, toDay: null, veroia: null, vBefore: 0, headDim: false, from: [], to: [], pallets: 0, over: 0, sideDim: false, gap: { text }, pe: null };
}
// c: the cycle (115, owner 25/11): a partner's plates and driver are the trip's free text, not a segment's
function _tile(s, multi, c) {
  const type = s.has_vehicle !== true ? 'un' : s.trip_type === 'PARTNER' ? 'par' : 'own';
  const t = { type, label: s.label || null, line1: '', line2: '', segmentId: s.segment_id == null ? null : s.segment_id,
    partnerRate: type === 'par' && s.partner_rate != null ? Number(s.partner_rate) : null, missing: false };
  if (type === 'un') { t.line1 = 'ΠΡΟΣ ΑΝΑΘΕΣΗ'; return t; }
  if (type === 'par') {
    t.line1 = s.partner || '—';
    if (multi) {
      // H3 segment tile (Ε-13): the rate of THIS partner segment. Decision 41: for every role; an empty one is an
      // open item, never 0 (S-44).
      t.missing = t.partnerRate == null;
      t.line2 = t.missing ? 'κόμιστρο λείπει' : `${_rate(t.partnerRate)} €`;
    } else {
      // A one-segment cycle stays exactly as F0 7745 / H1 (R-59, Σ5): line 2 is the partner's plate. The 072 board
      // carries none (Ε-35) → «—», never the rate in its place (Ε-36). The rate stays data (partnerRate, rates):
      // Δ1, the move list and the cycle card show it.
      // 2i (coordinator 1/11): nothing under the name rather than a bare «—»; the name on one line with «…» (CSS)
      // 115 (owner 25/11): the plates and the driver the dispatcher typed, so two trucks of one partner on a day
      // differ; a board before 115 has neither key and the line stays empty, as before
      t.line2 = [c && c.partner_plates, c && c.partner_driver].filter(Boolean).join(' · ');
    }
    return t;
  }
  if (multi) { t.line1 = s.truck || '—'; t.line2 = s.driver || 'χωρίς οδηγό'; return t; }   // Σ5: no trailer, no «κύκλος n/m»
  t.line1 = [s.truck, s.trailer].filter(Boolean).join(' · ') || '—';
  // Owner 31/10: the driver alone — no «κύκλος n/m» on the board (the term is not the trade's); cycleNo stays data for
  // the driver sheet and the menu.
  t.line2 = s.driver || 'χωρίς οδηγό';
  return t;
}
// 127 («Τοπικό», owner 6/12/2026: «αν φορτιο ειναι τοπικο, τοτε δεν ειναι στον πινακα μακρινων»): a load of the board
// marked local (plan_board cycles[].board [{side, local}]) is the local driver's work. It is never a line of the trucks'
// lanes nor «ΠΡΟΣ ΑΝΑΘΕΣΗ»; the ΤΟΠΙΚΑ panel holds it, one item per load. null when the cycle has no local board side.
//   only    - every side the cycle has is a local board side: the row leaves the lanes (model() puts it in m.boardLocals);
//   parts   - one per local side, each with its points and loadings summed as below (the panel's items);
//   points  - its loading points (a stop of a local side with a load leg; for a ΚΑΘΟΔΟΣ that is Veroia), each with its
//             live local loading (stops[].local_loading) or null;
//   driver / truck - the one local driver and plate of its loadings, null when none; drivers - every driver named;
//   vehicle - the trip has a truck or a partner of its own: a local load that should not have one (another path than the
//             board, e.g. the API; 127 plan_rt_update says board_local_vehicle and B-66 turns red). Said, never hidden.
function _boardLocal(c, by, tiles) {
  const sides = Array.isArray(c.board) ? [...new Set(c.board.filter((b) => b && b.local === true && by[b.side]).map((b) => b.side))] : [];
  if (!sides.length) return null;
  const points = sides.flatMap((sd) => by[sd].filter((s) => _legs(s, 'load').length).map((s) => {
    const ll = s.local_loading && typeof s.local_loading === 'object' ? s.local_loading : null;
    return { stopId: s.stop_id, side: sd, name: s.location || '—', pallets: _sum(_legs(s, 'load')), palUnknown: _unk(_legs(s, 'load')),
      day: athensDay(s.planned_from), dim: s.dim === true,
      loading: ll ? { id: ll.local_move_id, driverId: ll.driver_id == null ? null : ll.driver_id, driver: ll.driver || null,
        truckId: ll.truck_id == null ? null : ll.truck_id, truck: ll.truck || null } : null };
  }));
  // the loadings of a set of points: one local driver / plate, or several said as such
  const sum = (pts) => {
    const done = pts.filter((p) => p.loading);
    const drivers = [...new Set(done.map((p) => p.loading.driver || 'χωρίς όνομα'))];
    const plates = [...new Set(done.map((p) => p.loading.truck).filter(Boolean))];
    return { points: pts, driver: drivers.length === 1 ? drivers[0] : drivers.length ? drivers.join(' / ') : null, drivers,
      driverId: done.length && done.every((p) => p.loading.driverId === done[0].loading.driverId) ? done[0].loading.driverId : null,
      truck: plates.length ? plates.join(' / ') : null,
      truckId: done.length && done.every((p) => p.loading.truckId === done[0].loading.truckId) ? done[0].loading.truckId : null,
      missing: done.length ? pts.length - done.length : 0, assigned: done.length > 0 };
  };
  // parts: one per local side - the base's act (plan_board_local_assign) takes ONE side, so a load local on both sides is
  // two items of the panel, each with its own «Ανάθεση» (ux-review 6/12: one item for both left a side unreachable)
  return Object.assign(sum(points), { sides, only: Object.keys(by).filter((k) => by[k].length).every((k) => sides.includes(k)),
    parts: sides.map((sd) => Object.assign(sum(points.filter((p) => p.side === sd)), { side: sd })),
    vehicle: tiles.some((t) => t.type !== 'un') });
}
// A cycle's tier (owner 8/12/2026): 0 our truck with ΚΑΘΟΔΟΣ and ΑΝΟΔΟΣ · 1 our truck on one side · 2 partner ·
// 3 no vehicle yet. A cycle with our truck on any segment is ours (a partner who takes one leg does not make the
// whole truck a partner's); «both sides» means real stops on each side, never the «Κενό γύρισμα» line of _gapSide.
function tierOf(tiles, hasK, hasA) {
  if (tiles.some((t) => t.type === 'own')) return hasK && hasA ? 0 : 1;
  return tiles.some((t) => t.type === 'par') ? 2 : 3;
}
function _cycleRow(c, hubId, nums, errors) {
  if (!Array.isArray(c.stops)) throw new ShapeError(`cycles[${c.rt_id}].stops`);
  const name = c.code || 'RT ' + c.rt_id;
  const stops = c.stops.slice().sort((a, b) => a.seq - b.seq);
  if (!stops.length) errors.push(`${name}: κύκλος χωρίς στάσεις`);
  const by = { KATHODOS: [], ANODOS: [] };
  for (const s of stops) {
    if (!by[s.side]) { errors.push(`${name}: η στάση ${s.stop_id} έχει άγνωστη πλευρά «${s.side}» — δεν σχεδιάστηκε`); continue; }
    by[s.side].push(s);
  }
  const rK = _rotaSplit('KATHODOS', by.KATHODOS, hubId), rA = _rotaSplit('ANODOS', by.ANODOS, hubId);
  const K = rK.list.length ? _side('KATHODOS', rK.list, hubId) : null;
  const A = rA.list.length ? _side('ANODOS', rA.list, hubId) : null;
  const rota = rK.rota.concat(rA.rota);
  const kath = K ? K.side : null;
  const seg = segmentsOf(c);
  const tiles = seg.segments.map((s) => _tile(s, seg.source === 'segments' && seg.segments.length > 1, c));
  const bare = tiles.length > 0 && tiles.every((t) => t.type === 'un');
  const anod = A ? A.side : _gapSide(c, kath, bare);
  const no = nums.get(c.rt_id) || null;
  const pts = [...(kath ? kath.from.concat(kath.to) : []), ...anod.from, ...anod.to, ...rota.flatMap((x) => [x.from, x.to])];
  _marks(pts);
  // «15 + 18π» only on a line without a vehicle (weekly-notes §1 is the «ΠΡΟΣ ΑΝΑΘΕΣΗ» line, which wraps): a truck's row
  // keeps one figure per point in cells drawn for one line, where «15 + 18π» would be cut to «15 …»
  if (!bare) for (const p of pts) p.parts = null;
  // H-9 (072b): each point's segment from stop_ids alone; the Veroia loading head and the cycle end are stops too
  // (Figma H1 2120:8921 draws the segment line under «Βέροια · τέλος κύκλου» as well).
  const segs = stopSegments(c);
  const segOf = (id) => (segs.has(id) ? segs.get(id) : null);
  for (const p of pts) { const g = segOf(p.stopId); p.segmentId = g ? g.segmentId : null; p.segLabel = g ? g.label : null; }
  // Only when the stop has a segment: a one-segment cycle keeps exactly today's veroia / end objects (R-59).
  if (kath && kath.veroia && segOf(kath.veroia.stopId)) kath.veroia.segLabel = segOf(kath.veroia.stopId).label;
  const local = stops.filter((s) => s.local_loading).map((s) => {
    const p = pts.find((x) => x.stopId === s.stop_id);
    // T17 attaches a local loading to a pickup outside Veroia (Figma 2011:8305): the line names what is picked up
    // there («<client>, <place> → Βέροια · 10π») and the delivery it is FOR — the stop where the same leg unloads,
    // with that leg's client and the stop's number on the board. Printing the pickup's own place after «για» would
    // say the goods are for the pickup. A stop with no load legs (a delivery) keeps the T5 «για <place> (στάση n)».
    const loads = hubId != null && Number(s.location_id) === hubId ? [] : _legs(s, 'load');
    const pickup = loads.length ? { who: [...new Set(loads.map(_who).filter(Boolean))].join(', ') || null,
      place: s.location || '—', pallets: _sum(loads), palUnknown: _unk(loads) } : null;
    const forStops = [];
    for (const l of loads) {
      const t = stops.find((x) => x !== s && (x.legs || []).some((u) => u.act === 'unload' && u.leg_id === l.leg_id));
      const tp = t ? pts.find((x) => x.stopId === t.stop_id) : null;
      if (!tp) continue;   // unloaded at Veroia or off this cycle: no delivery of this cycle to name
      const unl = t.legs.find((u) => u.act === 'unload' && u.leg_id === l.leg_id);
      const name = (unl && unl.client) || tp.name;
      let f = forStops.find((x) => x.stopId === t.stop_id);
      if (!f) forStops.push(f = { stopId: t.stop_id, names: [], n: tp.n });
      if (!f.names.includes(name)) f.names.push(name);
    }
    // truck: the local driver's plate (migration 112, owner 8/11); absent before it — the panel then says «τοπικός» alone
    return { stopId: s.stop_id, side: s.side, local_move_id: s.local_loading.local_move_id, driver: s.local_loading.driver || null,
      truck: s.local_loading.truck || null,
      move_date: s.local_loading.move_date || null, time_from: s.local_loading.time_from || null, time_to: s.local_loading.time_to || null,
      // 095 (owner 2/11): a loading may run on another day than its stop (the evening before) — the board marks it
      otherDay: !!s.local_loading.move_date && !!athensDay(s.planned_from) && s.local_loading.move_date !== athensDay(s.planned_from),
      dim: s.dim === true, stopName: s.location || null, stopN: p ? p.n : null,
      pickup, forStops: forStops.map((f) => ({ stopId: f.stopId, name: f.names.join(', '), n: f.n })) };
  });
  const legs = stops.flatMap((s) => s.legs || []);
  const boardLocal = _boardLocal(c, by, tiles);
  const clients = [...new Set(legs.map(_who).filter(Boolean))];
  const refs = [...new Set([c.code, ...legs.map((l) => l.reference)].filter(Boolean))];
  const places = [...new Set(stops.map((s) => s.location).filter(Boolean))];
  // The row's day and time (owner 8/11, «κάθοδος ανά ημέρα παράδοσης και ΑΝΟΔΟΣ ανά ημέρα φόρτωσης»): a ΚΑΘΟΔΟΣ by its
  // first delivery (the day its head says «→»), a cycle without one by its ΑΝΟΔΟΣ loading. Until 8/11 it was the
  // Veroia loading day, so a Friday loading delivered on Saturday stood on Friday and in the earlier week.
  const kDel = kath && kath.to.length ? by.KATHODOS.find((s) => s.stop_id === kath.to[0].stopId) : null;
  const sortStop = kDel || (kath && kath.veroia && by.KATHODOS.find((s) => s.stop_id === kath.veroia.stopId)) || by.KATHODOS[0] || by.ANODOS[0] || null;
  return {
    key: 'rt:' + c.rt_id, rtId: c.rt_id, kind: 'cycle', dayKey: kath ? kath.toDay || kath.day : anod.day, tier: tierOf(tiles, !!K, !!A),
    kath, anod, tiles, segSource: seg.source, cycleNo: no,
    end: A && A.endStop ? { place: 'Βέροια', by: A.endStop.planned_to, stopId: A.endStop.stop_id, dim: A.endStop.dim === true,
      ...(segOf(A.endStop.stop_id) ? { segLabel: segOf(A.endStop.stop_id).label } : {}) } : null,
    local, handovers: handoversOf(c), rota,
    late: stops.some((s) => s.has_late === true),
    rail: tiles.some((t) => t.type === 'un') ? 'red' : null,
    // no vehicle at all (wave 2c): the screen names every place of the line, never «+N» (weekly-notes §1)
    bare,
    // 127 («Τοπικό», owner 6/12): a load of the board marked local, or null - see _boardLocal
    boardLocal,
    rowDim: stops.length > 0 && stops[0].cycle_dim === true,
    rates: { partner_rate: c.partner_rate == null ? null : Number(c.partner_rate), missing: c.trip_type === 'PARTNER' && c.partner_rate == null },
    pieceIds: [...new Set(legs.map((l) => l.piece_id))], group: null, vs: false, clients, refs,
    sortAt: sortStop ? sortStop.planned_from : c.start_at,
    // set by model(): the row belongs to another week (its dayKey is outside this one) — { week, dir: 'from' | 'to' }
    carried: false, away: null,
    _parts: [c.truck, c.trailer, c.driver, c.partner, c.partner_plates, c.partner_driver, ...clients, ...places, ...refs],
  };
}
// A hub[] item that waits at Veroia for its own reason: stock (a part that stayed after a split), unloaded there by a
// cycle (inbound_rt_id), or sent to be split (for_split, 087). Until 8/12/2026 these lived only in the Veroia board;
// the owner removed that board (8/12, «οκ τη προταση»), so each is now its own «ΠΡΟΣ ΑΝΑΘΕΣΗ» row, assigned alone, as
// the board's «Σε φορτηγό ▾» did (a group put would also sweep the order's other pieces).
const atHubAlone = (h) => h.is_stock === true || h.inbound_rt_id != null || h.for_split === true;
// Owner 8/12: a waiting / hub piece sent to the load board (plan_board board_sent: waiting[] since 124, hub[] since 128)
// is that board's work, and the Weekly does not offer it a second time. ONE predicate for model()'s rows and the
// screen's other lists of waiting pieces («+», rota, the order a row assigns). Only a literal true: an absent key (hub[]
// before 128) is «not sent».
const onBoard = (w) => !!w && w.board_sent === true;
// The visible line of a week whose hub id is unknown (Ε-27, Ε-44): no PlanIds.hub() (GET /plan/lookups not live)
// and no VS leg to read it from. A cycle then cannot name its Veroia stop: its window would vanish from under
// «Βέροια» and Veroia would read as an ordinary point. Said on the board, never in silence (principle 1).
const HUB_UNKNOWN = 'Η Βέροια δεν αναγνωρίστηκε σε αυτή την εβδομάδα — οι ώρες φόρτωσης Βέροιας δεν φαίνονται και η Βέροια δείχνεται ως απλή στάση';
// The day a load waits under: its loading window, else the base's nat_ready_day. A hub[] item has no load_from
// (Ε-26) and its nat_ready_day comes from orders.cross_dock_date, which can be empty: then the owner's rule for an
// import VS (23/8, «import = Delivery Date − 1»), the day before nat_due_day; else nat_due_day. Never the week's
// Saturday by default.
function _loadDay(w) {
  const d = athensDay(w.load_from) || w.nat_ready_day || null;
  if (d || !DAY_RE.test(String(w.nat_due_day || ''))) return d;
  return w.kind === 'vs_import' ? _addDays(w.nat_due_day, -1) : w.nat_due_day;
}
// The side a waiting piece goes on — ONE rule for the board's row and the assignment window (wn5_actions _sideFor):
// standing at the hub = ΚΑΘΟΔΟΣ; towards the hub (a vs_export, or nat_to = hub) = ΑΝΟΔΟΣ; neither end the hub = the
// order's own direction (075: plan_board's waiting[].direction, from the form's «Κατεύθυνση»; 072 never stored it),
// and with no direction (before 075, or never chosen) ΚΑΘΟΔΟΣ as before.
function waitSide(w, hubId) {
  if (!w) return 'KATHODOS';
  const hub = hubId != null ? Number(hubId) : null;
  if (w._atHub === true || w.at_hub === true || (hub != null && Number(w.nat_from_location_id) === hub)) return 'KATHODOS';
  if (w.kind === 'vs_export' || (hub != null && w.nat_to_location_id != null && Number(w.nat_to_location_id) === hub)) return 'ANODOS';
  return w.direction === 'ANODOS' || w.direction === 'KATHODOS' ? w.direction : 'KATHODOS';
}
// «Στον πίνακα φορτίων» is refused for an order the load board would not show (owner 9/12, one rule for the icon and the
// send): the board shows points of its day from WN_LOADS_FROM on (121 plan_loads_read, E9: ΑΝΟΔΟΣ its ready day,
// ΚΑΘΟΔΟΣ its due day), so an order with a piece before that day would leave the Weekly and never show there (code
// review xhigh 8/12). No valid start day: the board cannot open at all. items = every piece of the order (hub ones with
// at_hub true), as WN5Act sends them.
function boardEarly(items, hubId, from) {
  if (typeof from !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(from)) return true;
  return (items || []).some((x) => { const d = waitSide(x, hubId) === 'ANODOS' ? x.nat_ready_day : x.nat_due_day; return !!d && d < from; });
}
// A load without a vehicle is a «ΠΡΟΣ ΑΝΑΘΕΣΗ» row of its order (all its pieces: a VS with two deliveries is one
// row with two points, Figma 2011:7745 VS-118) — one row because the base assigns the order whole (072
// plan_put_group: «a group is its waiting pieces, whole»). Its side: towards the hub = ΑΝΟΔΟΣ, else ΚΑΘΟΔΟΣ.
function _waitRow(list, hubId, errors, nameOf) {
  const ws = list.slice().sort((a, b) => a.piece_id - b.piece_id);
  const w0 = ws[0];
  // _atHub: the piece came in hub[] — at Veroia by the base rule (071 at_hub), whatever id the board names
  const atHub = (w) => w._atHub === true || (hubId != null && Number(w.nat_from_location_id) === hubId);
  // Decided over ALL the pieces, never by the lowest one: a groupage may load at Veroia AND elsewhere (Ε-19 N×1),
  // and then the row has the «Βέροια» head and one loading point per other place.
  const hubWs = ws.filter(atHub), outWs = ws.filter((w) => !atHub(w));
  const anodos = !hubWs.length && waitSide(w0, hubId) === 'ANODOS';
  // Each piece is a point at ITS place (074a: every waiting / hub item names nat_from / nat_to): the loading place of an
  // ΑΝΟΔΟΣ, the delivery place of a ΚΑΘΟΔΟΣ, with the client before it («ΠΕΛΑΤΗΣ · τόπος», Figma H1). A place the
  // catalogue cannot name is «—» and a line of the board's error strip (nameOf), never the client in its place.
  const pts = ws.map((w, i) => ({ stopId: null, n: i + 1, name: nameOf(anodos ? w.nat_from_location_id : w.nat_to_location_id), city: null,
    locId: _idOrNull(anodos ? w.nat_from_location_id : w.nat_to_location_id),
    clients: w.client ? [w.client] : [], temps: _temps([w]),
    from: athensTime(anodos ? w.load_from : w.deliver_from), to: athensTime(anodos ? w.load_to : w.deliver_to),
    allDay: anodos ? allDay(w.load_from, w.load_to) : allDay(w.deliver_from, w.deliver_to), pallets: r1(w.pallets), palUnknown: w.pallets == null ? 1 : 0,
    // late is the row's (2f): one «αργό» beside the day, never every stop of a waiting VS in amber
    dim: false, late: false, segmentId: null, segLabel: null, day: athensDay(anodos ? w.load_from : w.deliver_from), _np: _noPriceIds([w]) }));
  const pallets = _sum(ws), palUnknown = _unk(ws);
  const loadDay = ws.map(_loadDay).filter(Boolean).sort()[0] || null;
  // A ΚΑΘΟΔΟΣ load that starts outside the hub: one loading point per place (nat_from), named by the catalogue.
  const byFrom = new Map();
  for (const w of anodos ? [] : outWs) {
    const k = String(w.nat_from_location_id);
    if (!byFrom.has(k)) byFrom.set(k, []);
    byFrom.get(k).push(w);
  }
  const origin = [...byFrom.values()].map((g, i) => ({ stopId: null, n: i + 1, name: nameOf(g[0].nat_from_location_id), city: null, locId: _idOrNull(g[0].nat_from_location_id), clients: [], temps: _temps(g),
    from: athensTime(g[0].load_from), to: athensTime(g[0].load_to), allDay: allDay(g[0].load_from, g[0].load_to),
    pallets: _sum(g), palUnknown: _unk(g), dim: false, late: false, segmentId: null, segLabel: null, day: _loadDay(g[0]), _np: _noPriceIds(g) }));
  // ΠΡΟΣ of an ΑΝΟΔΟΣ: where the loads go (nat_to), one point per place — «Βέροια» for the hub (a vs_export), never
  // an empty cell for a destination the board knows.
  const byTo = new Map();
  for (const w of anodos ? ws : []) {
    const k = String(w.nat_to_location_id);
    if (!byTo.has(k)) byTo.set(k, []);
    byTo.get(k).push(w);
  }
  // hub: the ΑΝΟΔΟΣ ends at Veroia (the screen draws it as a cycle's end, Figma audit B-12) and due is the base's day
  // for it (the earliest nat_due_day of the group), never an hour. A waiting ΚΑΘΟΔΟΣ's toDay is its EARLIEST delivery
  // day (its points come in the board's order, not by day): a point of another day carries its own divider.
  const dest = [...byTo.values()].map((g, i) => ({ stopId: null, n: i + 1, name: nameOf(g[0].nat_to_location_id), city: null, locId: _idOrNull(g[0].nat_to_location_id), clients: [], temps: [],
    from: athensTime(g[0].deliver_from), to: athensTime(g[0].deliver_to), allDay: allDay(g[0].deliver_from, g[0].deliver_to), pallets: _sum(g), palUnknown: _unk(g), dim: false, late: false, segmentId: null, segLabel: null,
    day: athensDay(g[0].deliver_from), toDay: athensDay(g[0].deliver_to), hub: hubId != null && Number(g[0].nat_to_location_id) === hubId,
    due: g.map((w) => w.nat_due_day).filter((d) => DAY_RE.test(String(d || ''))).sort()[0] || null, _np: _noPriceIds(g) }));
  // ΑΝΟΔΟΣ: the day it is delivered (owner 8/11, as the ΚΑΘΟΔΟΣ «→»): its earliest delivery window, else the base's due day
  const aTo = dest.map((p) => p.day || p.due).filter(Boolean).sort()[0] || null;
  const side = { side: anodos ? 'ANODOS' : 'KATHODOS', day: loadDay, toDay: anodos ? aTo : !pts.length ? null : pts.map((p) => p.day).filter(Boolean).sort()[0] || null,
    veroia: !anodos && hubWs.length ? { stopId: null, from: athensTime(hubWs[0].load_from), to: athensTime(hubWs[0].load_to), allDay: allDay(hubWs[0].load_from, hubWs[0].load_to) } : null, vBefore: 0,
    headDim: false, from: anodos ? pts : origin, to: anodos ? dest : pts, pallets, palUnknown, over: pallets > CAP ? r1(pallets - CAP) : 0, sideDim: false, gap: null, pe: _peOf(ws) };
  _marks(side.from.concat(side.to));
  const refs = [...new Set(ws.map((w) => w.reference).filter(Boolean))];
  const clients = [...new Set(ws.map((w) => w.client).filter(Boolean))];
  // Day L (F5 FE-2, owner 28/10): no more «… δεν ήρθαν (Worker)» line under ΠΡΟΣ ΑΝΑΘΕΣΗ. 074a sends the window
  // keys for every hub[] item (Ε-26), so an ABSENT key is a broken board, said once per row in the error strip
  // (model.errors), never a waiting line; a key present with null (a stop without a window) shows «—».
  const wk = anodos ? 'load_from' : 'deliver_from';
  if (ws.some((w) => !Object.prototype.hasOwnProperty.call(w, wk))) errors.push(`${refs[0] || 'κομμάτι ' + w0.piece_id}: ο πίνακας ήρθε χωρίς «${wk}» — τα παράθυρα δείχνουν «—»`);
  // the row's day (owner 8/11): a ΚΑΘΟΔΟΣ by its first delivery, an ΑΝΟΔΟΣ by its loading — the cycles' rule; the time
  // inside the day is that delivery's (else the loading's)
  const dayKey = (!anodos && side.toDay) || loadDay;
  const delAt = !anodos && side.toDay ? ws.filter((w) => athensDay(w.deliver_from) === side.toDay).map((w) => w.deliver_from).sort((a, b) => _ms(a) - _ms(b))[0] : null;
  return {
    key: 'wait:' + w0.piece_id, rtId: null, kind: 'unassigned', dayKey,
    kath: anodos ? null : side, anod: anodos ? side : null,
    tiles: [{ type: 'un', label: null, line1: 'ΠΡΟΣ ΑΝΑΘΕΣΗ', line2: '', segmentId: null, partnerRate: null }],
    segSource: 'cycle', cycleNo: null, end: null, local: [], handovers: [],
    late: ws.some((w) => w.overdue === true), rail: 'red', rowDim: false, rates: { partner_rate: null, missing: false },
    pieceIds: ws.map((w) => w.piece_id),
    // «Σπάσε…» on the row of ONE load with known pallets. 114 (owner 8/11, 25/11): waiting at its own loading point;
    // the board says parent_piece_id only from 114 on, so a board without the key is a base that would refuse
    // (not_at_hub) and the row offers nothing. Never at a transfer stop (code review xhigh): its parts would become
    // stock that no screen shows. Owner 8/12: a piece standing at Veroia (not stock) splits here too, as it did on the
    // Veroia board that was removed.
    canSplit: ws.length === 1 && w0.is_stock !== true && Number(w0.pallets) > 0
      && (hubWs.length === 1 || (!hubWs.length && w0.position_location_id != null && Number(w0.position_location_id) === Number(w0.nat_from_location_id)
        && Object.prototype.hasOwnProperty.call(w0, 'parent_piece_id'))),
    group: w0.order_id != null ? { order_id: w0.order_id } : w0.nat_order_id != null ? { nat_order_id: w0.nat_order_id } : null,
    vs: String(w0.kind || '').startsWith('vs_'), vsExport: anodos && ws.every((w) => w.kind === 'vs_export'), pickupLocal: false, old: false, clients, refs, sortAt: delAt || w0.load_from, _parts: [...clients, ...refs],
    // the first week whose board carries the row (072 plan_board: nat_ready_day ≤ the week's Friday; none = every week)
    readyDay: ws.some((w) => !DAY_RE.test(String(w.nat_ready_day || ''))) ? null : ws.map((w) => w.nat_ready_day).sort()[0],
  };
}

function model(board, opts) {
  const o = opts || {};
  if (!board || typeof board !== 'object' || Array.isArray(board)) throw new ShapeError('board');
  if (!DAY_RE.test(String(board.week || ''))) throw new ShapeError('week');
  for (const k of LISTS) if (!Array.isArray(board[k])) throw new ShapeError(k);
  const errors = [];
  const week = board.week, last = _addDays(week, 6);
  const today = DAY_RE.test(String(o.today || '')) ? o.today : null;
  const hubId = o.hubId != null ? Number(o.hubId) : hubFromBoard(board, errors);
  // hubFromBoard already wrote a line when the facts disagree (two hubs); a week with cycles, or with a waiting
  // national (its ΑΝΟΔΟΣ/ΚΑΘΟΔΟΣ side depends on whether it ends at Veroia), and no id at all gets its own (Ε-44).
  // A week with neither has nothing to place.
  const needsHub = board.cycles.length > 0 || board.waiting.some((w) => w && w.kind === 'national');
  if (hubId == null && needsHub && !errors.length) errors.push(HUB_UNKNOWN);
  // The place names of the waiting / hub rows (the board has ids only): opts.place(id) → {name} from the catalogue
  // (PlanIds.place, GET /plan/lookups). Without a catalogue every such place is «—» and the screen says why (its own
  // strip); with one, an id it does not hold is one error line per id — never a silent «—».
  const place = typeof o.place === 'function' ? o.place : null;
  const unnamed = new Set();
  const nameOf = (id) => {
    if (id === null || id === undefined || id === '') return '—';
    if (hubId != null && Number(id) === hubId) return 'Βέροια';
    if (!place) return '—';
    const p = place(Number(id));
    if (p && p.name) return String(p.name);
    if (!unnamed.has(String(id))) { unnamed.add(String(id)); errors.push(`τόπος #${id} δεν υπάρχει στον κατάλογο τόπων — δείχνεται «—»`); }
    return '—';
  };
  const nums = cycleNumbers(board.cycles);
  const rows = board.cycles.map((c) => _cycleRow(c, hubId, nums, errors));
  const groups = new Map();
  const add = (w, atHub) => {
    // 114: a part of a split is its own row, assigned alone (a group put would take its sibling too)
    const gk0 = w.parent_piece_id != null || (atHub && atHubAlone(w)) ? 'p' + w.piece_id
      : w.order_id != null ? 'o' + w.order_id : w.nat_order_id != null ? 'n' + w.nat_order_id : 'p' + w.piece_id;
    // Owner 8/12: a piece sent to the load board is that board's work, so the Weekly does not show it a second time as
    // «ΠΡΟΣ ΑΝΑΘΕΣΗ», in ΕΠΟΜΕΝΑ or among the old requests. ONE rule, here, where every waiting row is born: its row is
    // still built (apart, so the order's pieces not sent keep their own row) and marked onBoard; the placing below counts
    // it in onBoard instead of drawing it, so nothing leaves the screen without a number (principle 1). Only a literal
    // true hides: hub[] has no key before migration 128, and an absent key is «not sent» - shown as before, never hidden
    // in silence. «Εκτός πίνακα» (board_at back to null) makes it false and the row comes back.
    const gk = (onBoard(w) ? 'b:' : '') + gk0;
    if (!groups.has(gk)) groups.set(gk, []);
    groups.get(gk).push(atHub ? Object.assign({ _atHub: true }, w) : w);
  };
  // The rows come from BOTH lists: 072 puts every piece standing at Veroia in hub[] (072:2443 «not ps.at_hub»),
  // so an import VS without a national truck is never in waiting[] (fixture note, Interfaces).
  // every piece at Veroia without a truck is a row (owner 8/12: no Veroia board any more); stock is at Veroia, so it
  // comes in hub[] — a stock piece also in waiting[] would be the same piece twice
  for (const w of board.waiting) if (w.is_stock !== true) add(w, false);
  for (const h of board.hub) add(h, true);
  for (const [gk, list] of groups) {
    const r = _waitRow(list, hubId, errors, nameOf);
    if (gk.startsWith('b:')) r.onBoard = true;
    rows.push(r);
  }
  // Local pickups (LOCAL_PICKUP_KM): a waiting VS export whose every loading point is within the distance. opts.coord
  // (id → {lat, lon}) is the screen's catalogue of coordinates; without it no row is local (the screen says why). A
  // point it cannot measure keeps the row a load without a truck, and the place is said once (principle 1).
  const coord = typeof o.coord === 'function' ? o.coord : null;
  const noCoord = new Set();
  for (const r of rows) {
    if (r.kind !== 'unassigned' || r.onBoard || !r.vsExport || !coord) continue;
    const pts = r.anod.from.filter((p) => p.locId != null);
    const seen = pts.map((p) => localPlace(p.locId, coord, hubId));
    seen.forEach((v, i) => { if (v === null) noCoord.add(pts[i].name && pts[i].name !== '—' ? pts[i].name : 'τόπος χωρίς όνομα'); });
    r.pickupLocal = pts.length > 0 && seen.every((v) => v === true);
  }
  if (coord && hubId != null && noCoord.size && !_coordOk(coord(hubId))) errors.push('Η Βέροια δεν έχει συντεταγμένες — οι τοπικές παραλαβές μετριούνται ως ΠΡΟΣ ΑΝΑΘΕΣΗ');
  else for (const n of noCoord) errors.push(`${n}: χωρίς συντεταγμένες — μετριέται ως ΠΡΟΣ ΑΝΑΘΕΣΗ, όχι ως τοπική παραλαβή`);
  rows.sort(rowOrder);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const date = _addDays(week, i);
    days.push({ date, head: `${DOW_HEAD[_dowOf(date)]} ${Number(date.slice(8))}/${Number(date.slice(5, 7))}`, rows: [], empty: true });
  }
  // A cycle that started the week before (or ends after it) sits on the first (last) day, never dropped.
  // A load waiting for a vehicle sits on ITS day only (coordinator 1/11, 1a): the base sends every waiting / hub
  // item whose ready day is on or before the week's Friday (072 plan_board, «it never leaves the board until
  // planned»), so without this rule a load of Mon 26/10 stood on the Saturday of EVERY later week. A load older
  // than the week moves to its Saturday only in the current TMS week (the «αργό» carried forward), where today is;
  // in any other week it is left out (it shows on its own day, in its own week). One rule (placeOf) for the rows and
  // the ΕΠΟΜΕΝΑ queue: the two never count different loads. The Veroia shelf is not placed by week: it lists what was
  // unloaded at Veroia or sent there to be split, whatever the week (087: a waiting VS is never on it).
  const current = today != null && today >= week && today <= last;
  const placeOf = (r) => {
    if (r.kind !== 'unassigned') return !r.dayKey || r.dayKey < week ? week : r.dayKey > last ? last : r.dayKey;
    if (r.dayKey && r.dayKey >= week && r.dayKey <= last) return r.dayKey;
    // delivered after the week: on its delivery day in that week, and here on the last day when it LOADS in this week
    // (code review high 8/11: a Friday loading for Monday must not leave the week it is loaded in — the tab badge, the
    // base's ready-week count, still counts it here). One that loaded before this week falls to the rule below, so it is
    // never on the Friday of every week until its delivery (re-review 8/11, the 1a trap).
    if (r.dayKey && r.dayKey > last) {
      const ld = loadDayOf(r);
      if (ld && ld >= week && ld <= last) return last;
      if (!ld || ld > last) return null;
    }
    // older than the week: the base sends it from its ready day's week on, so a load whose loading day is earlier than
    // its ready day (edited dates) is in no earlier board — it stands on this Saturday, never on no day at all
    return current || (r.readyDay != null && r.readyDay >= week) ? week : null;
  };
  const shown = new Set();
  const boardLocals = [];
  let nOnBoard = 0;
  for (const r of rows) {
    const k = placeOf(r);
    if (k == null) continue;
    // sent to the load board (add above): counted where this week would have drawn it, never drawn
    if (r.onBoard) { nOnBoard++; continue; }
    // 127: a local load is the ΤΟΠΙΚΑ panel's, on its day, never a lane's row nor «ΠΡΟΣ ΑΝΑΘΕΣΗ» (owner 6/12); it has no
    // truck, so it takes no number (boardNumbers counts the lanes)
    if (r.kind === 'cycle' && r.boardLocal && r.boardLocal.only) { boardLocals.push({ day: k, row: r }); continue; }
    // A cycle whose day (dayKey) is in another week belongs to THAT week: its number is there (3d, coordinator 1/11 —
    // else one truck had two numbers, 15 in W44 and 2 in W45). Owner 8/11 («να εμφανίζονται και στην άλλη ολόκληρα
    // όμως με ένα διακριτικό»): here it is the WHOLE row too, marked as the other week's (away), on this week's first
    // day when its week is earlier, on the last when it is later. It replaces 3d's one thin «συνέχεια» line.
    if (r.kind === 'cycle') {
      const out = !!r.dayKey && (r.dayKey < week || r.dayKey > last);
      r.carried = out;
      r.away = out ? { week: weekOf(r.dayKey), dir: r.dayKey < week ? 'from' : 'to' } : null;
    }
    // an old request (owner 25/11): a load waiting since a day before this week, carried to its first day. The screen
    // folds these into one line «παλιά αιτήματα · N» that opens in place: never hidden (owner 15/11, some moves are
    // written after the fact), and out of the «ΕΠΟΜΕΝΑ · N» count, which is the week's own (owner 25/11).
    if (r.kind === 'unassigned') r.old = !!r.dayKey && r.dayKey < week;
    days.find((d) => d.date === k).rows.push(r);
    if (r.kind === 'unassigned') for (const id of r.pieceIds) shown.add(id);
  }
  // The rows of an earlier week's trucks stand together at the top of their day, those of a later week's at the bottom,
  // the day's own rows between them in the order above: sorted only by day they were interleaved with the late loads
  // carried to the same Saturday (live check 1/11). Stable: each part keeps its order.
  const dirOf = (r) => (r.away ? r.away.dir : '');
  for (const d of days) d.rows = d.rows.filter((r) => dirOf(r) === 'from').concat(d.rows.filter((r) => !r.away), d.rows.filter((r) => dirOf(r) === 'to'));
  for (const d of days) d.empty = d.rows.length === 0;
  // ΕΠΟΜΕΝΑ: every VS still without a truck that this week shows. 'late' = the base's overdue of such a VS
  // (v_piece_state.overdue); a VS already on a cycle that delivers after its day is that row's amber rail (has_late),
  // never a card.
  // A local pickup is not a VS waiting for a truck (owner 25/11): its own group on the board, never a card here. An old
  // one is a card with old: true, which the band counts apart from the week's.
  const queue = rows.filter((r) => r.kind === 'unassigned' && r.vs && !r.pickupLocal && shown.has(r.pieceIds[0])).map((r) => ({
    old: r.old,
    pieceId: r.pieceIds[0],
    orderId: r.group && r.group.order_id != null ? r.group.order_id : null,
    natOrderId: r.group && r.group.nat_order_id != null ? r.group.nat_order_id : null,
    code: r.refs[0] || '', title: `${r.refs[0] || '—'} → ${r.clients.join(' · ') || '—'}`, day: r.dayKey, pieces: r.pieceIds.length,
    pallets: (r.kath || r.anod).pallets, palUnknown: (r.kath || r.anod).palUnknown || 0, late: r.late, reason: r.late ? 'late' : 'no_truck',
  }));
  const item = (h) => ({ pieceId: h.piece_id, client: h.client || null, place: null, pallets: r1(h.pallets), leave_by: h.leave_by || null,
    overdue: h.overdue === true, nat_due_day: h.nat_due_day || null, kind: h.kind, reference: h.reference || null });
  // hub.split / hub.stock: what waits at Veroia for its own reason (atHubAlone). No screen lists them any more (each is
  // a «ΠΡΟΣ ΑΝΑΘΕΣΗ» row since 8/12); «Σπάσε…» reads them for a piece's Veroia day (modules/wn5_veroia.js _pieceDay).
  const split = board.hub.filter((h) => h.is_stock !== true && atHubAlone(h)).map(item);
  const isW = (x) => x && typeof x === 'object' && DAY_RE.test(String(x.week || '')) && Number.isFinite(Number(x.orders));
  const stock = board.hub.filter((h) => h.is_stock === true).map(item);
  return {
    // current: the week on screen is the TMS week of today — the board dims what is done only there (3b)
    week, today, current, hubId, days, queue,
    // 127: the week's local loads of the board, { day, row } - drawn by localPanel only
    boardLocals,
    // owner 8/12: the loads without a truck this week would show that wait on the load board instead (the band says it)
    onBoard: nOnBoard,
    // 087: orders without a truck per week (A-3, the tab badges) and the last partner rates (P-8); null before 087,
    // so a screen can tell «none» from «not sent» (principle 1)
    waitingWeeks: Array.isArray(board.waiting_weeks) ? board.waiting_weeks.filter(isW).map((x) => ({ week: x.week, orders: Number(x.orders) })) : null,
    rateHistory: Array.isArray(board.rate_history) ? board.rate_history.filter((x) => x && x.partner_rate != null) : null,
    hub: { day: today && today >= week && today <= last ? today : week, split, stock, pallets: { split: _sum(split), stock: _sum(stock), splitUnknown: _unk(split), stockUnknown: _unk(stock) }, empty: !split.length && !stock.length },
    errors,
  };
}

// H-9 (072b): a stop's segment is the one whose stop_ids hold it (plan_h_seg_of_stop, the segment of its
// arrival) — never a time computation of the screen. One segment = no label at all (R-59: exactly today).
function stopSegments(cycle) {
  const out = new Map();
  const { source, segments } = segmentsOf(cycle);
  if (source !== 'segments' || segments.length < 2) return out;
  for (const g of segments) for (const id of g.stop_ids || []) out.set(id, { segmentId: g.segment_id, label: g.label || null });
  return out;
}
// The handover points of a cycle: for every segment after the first, the last stop executed before it and the
// first one after it (a middle segment with no stop of its own takes the next segment that has one, H3).
function handoversOf(cycle) {
  const { source, segments } = segmentsOf(cycle);
  if (source !== 'segments' || segments.length < 2) return [];
  const seq = new Map((cycle.stops || []).map((s) => [s.stop_id, s.seq]));
  const last = (ids) => ids.reduce((a, b) => (a === null || seq.get(b) > seq.get(a) ? b : a), null);
  const first = (ids) => ids.reduce((a, b) => (a === null || seq.get(b) < seq.get(a) ? b : a), null);
  const out = [];
  for (let i = 1; i < segments.length; i++) {
    let before = null;
    for (let j = i - 1; j >= 0 && before === null; j--) before = last(segments[j].stop_ids || []);
    let after = null;
    for (let j = i; j < segments.length && after === null; j++) after = first(segments[j].stop_ids || []);
    const g = segments[i];
    // who takes over (the new segment's vehicle) and its note: the local panel names «Παράδοση με τοπικό» by them
    out.push({ at: g.from_at, place_note: g.place_note, reason: g.reason, segmentId: g.segment_id, label: g.label || null, beforeStopId: before, afterStopId: after,
      note: g.reason_note || null, driver: g.driver || null, truck: g.truck || null, partner: g.partner || null, tripType: g.trip_type || null });
  }
  return out;
}

// The board's row numbers (owner 2/11/2026: «το 1 να αντιστοιχεί στο 1» — and for the nationals «ο αριθμός του
// φορτηγού από το board v5»): rt_id → n, in the order the board draws its rows (days, then each day's rows). Only a
// cycle row of the week counts: a load waiting for a vehicle has no number, and a cycle of another week (away) is
// numbered in THAT week, not here. ONE count: the board (weekly_natl_v5.js) paints these numbers and «Παραγγελίες ›
// Εβδομάδα» shows them, so the two can never number one truck differently.
// The local panel «ΤΟΠΙΚΑ» (owner 8/11, Figma 2607:8131): the week's local moves by day, then by local driver, each
// driver's moves ①② in time order. Two kinds, both from what the board already carries (no new read):
//  · Φόρτωση = a local loading of a stop (stops[].local_loading, 072 + 095), with what is picked up and for whom;
//  · Παράδοση = a vehicle change (072b) made from ✈ «Παράδοση με τοπικό», known by its note («Παράδοση με τοπικό»,
//    pre-filled by that window): the local takes the load over from that point and the national truck is free.
// A loading whose day falls outside the board's week, on a cycle the board does not read, is not here: the panel
// says so under its head (the board reads only the cycles of the week).
const LOCAL_DELIVERY_NOTE = 'Παράδοση με τοπικό';
function localPanel(m) {
  const days = new Map();
  const add = (day, it) => { if (!day) return; if (!days.has(day)) days.set(day, []); days.get(day).push(it); };
  const seen = new Set();
  // 127 (owner 6/12): one item per local load of the board, whatever its loadings; its own loadings are not repeated
  // as «Φόρτωση» items. «!» (warn) = something to do: the trip has a truck of its own, or a point has no loading
  const week = new Set(((m && m.days) || []).map((d) => d.date));
  const boardItem = (r, day) => {
    const b = r.boardLocal;
    for (const q of b.parts) {
      const warn = [b.vehicle ? 'Έχει και φορτηγό: είτε βγάλε το φορτηγό είτε το «Τοπικό»' : null,
        q.missing ? `${q.missing === 1 ? 'Ένα σημείο' : q.missing + ' σημεία'} χωρίς φόρτωση με τοπικό` : null,
        q.drivers.length > 1 ? 'Δύο οδηγοί στο ίδιο φορτίο' : null].filter(Boolean);
      // the item's day: its side's first loading point (a load local on both sides may load on two days) - when that
      // day is in the week drawn; else the row's own, so no side of a load out of the lanes is drawn nowhere
      // (/code-review xhigh 6/12: a ΚΑΘΟΔΟΣ on Sunday and an ΑΝΟΔΟΣ on the next Monday)
      const pd = q.points[0] && q.points[0].day;
      add(pd && (week.has(pd) || !week.has(day)) ? pd : day, { kind: 'board', rtId: r.rtId, id: r.rtId + ':' + q.side, side: q.side,
        driver: q.driver || 'χωρίς τοπικό οδηγό', vehicle: q.truck, at: '', assigned: q.assigned, driverId: q.driverId, truckId: q.truckId,
        what: q.points.map((p) => `${p.name} · ${palText(p.pallets, p.palUnknown)}π`).join(', ') || '—',
        why: r.clients.join(', '), warn: warn.length ? warn.join(' · ') : null, dim: q.points.length > 0 && q.points.every((p) => p.dim) });
    }
  };
  for (const x of (m && m.boardLocals) || []) { seen.add(x.row.rtId); boardItem(x.row, x.day); }
  // owner 9/12 («τα τοπικα θελω να εμφανιζονται στον κατω πινακα»): a local pickup (owner 25/11, LOCAL_PICKUP_KM) is a
  // «Παραλαβή» item of this panel on the day the board placed it, never a row among the trucks'. It stays in m.days, so
  // the printed week, the numbers and the search read the model as before; only the screen draws it here. It has no
  // RT yet: its «Ανάθεση» is the waiting row's assignment window (a vehicle if one is needed), never 127's local driver.
  // row = the model's row, for the screen's actions of a waiting row («⋯ Σπάσε», «Στον πίνακα φορτίων»).
  for (const d of (m && m.days) || []) for (const r of d.rows || []) {
    if (r.kind !== 'unassigned' || !r.pickupLocal || !r.anod) continue;
    // one point: its window first, as every item of the panel; several: each point with its own window (code review 9/12)
    const pts = r.anod.from;
    const win = (p) => (p && !p.allDay ? [p.from, p.to].filter(Boolean).join('–') : '');
    add(d.date, { kind: 'pickup', rtId: null, id: r.key, key: r.key, pieceId: r.pieceIds[0], row: r, side: 'ANODOS',
      driver: 'χωρίς τοπικό οδηγό', vehicle: null, assigned: false,
      at: pts.length === 1 ? win(pts[0]) : '',
      what: pts.map((p) => [pts.length > 1 ? win(p) : '', p.name].filter(Boolean).join(' ') + ` · ${palText(p.pallets, p.palUnknown)}π`).join(', ') + ' → Βέροια',
      why: r.clients.join(', '), late: r.late === true, old: r.old === true ? r.dayKey : null, warn: null, dim: false });
  }
  for (const d of (m && m.days) || []) for (const r of d.rows || []) {
    if (r.kind !== 'cycle' || seen.has(r.rtId)) continue;
    seen.add(r.rtId);
    const truck = (r.tiles && r.tiles[0] && r.tiles[0].line1) || null;
    // a local board side on a trip that also has another side (only through another path than the board): the load is
    // an item of its own, with its «!», and the trip stays in the lanes for the rest
    if (r.boardLocal) boardItem(r, loadDayOf(r) || d.date);
    for (const lm of r.local || []) {
      if (r.boardLocal && r.boardLocal.sides.includes(lm.side)) continue;
      add(lm.move_date || null, { kind: 'load', rtId: r.rtId, id: lm.local_move_id, driver: lm.driver || 'χωρίς οδηγό', vehicle: lm.truck || null, side: lm.side || 'KATHODOS',
        at: [lm.time_from, lm.time_to].filter(Boolean).map((t) => String(t).slice(0, 5)).join('–'),
        what: lm.pickup ? `${lm.pickup.who ? lm.pickup.who + ', ' : ''}${lm.pickup.place} → Βέροια · ${palText(lm.pickup.pallets, lm.pickup.palUnknown)}π` : (lm.stopName || '—'),
        why: (lm.forStops && lm.forStops.length ? 'για ' + lm.forStops.map((f) => f.name).join(', ') : '') + (truck ? (lm.forStops && lm.forStops.length ? ' · ' : '') + 'με ' + truck : ''),
        dim: lm.dim === true });
    }
    for (const h of r.handovers || []) {
      // the note the window pre-fills; a dispatcher may add to it («… Δευτέρα»), so it is its START that counts
      if (!h.note || !String(h.note).trim().startsWith(LOCAL_DELIVERY_NOTE)) continue;
      add(athensDay(h.at), { kind: 'deliver', rtId: r.rtId, id: h.segmentId, driver: h.tripType === 'PARTNER' ? (h.partner || 'Συνεργάτης') : (h.driver || 'χωρίς οδηγό'),
        vehicle: h.tripType === 'PARTNER' ? null : h.truck, side: null, at: athensTime(h.at) || '',
        what: `${h.place_note || '—'} → παράδοση`, why: truck ? `το ${truck} ελεύθερο από ${athensTime(h.at) || ''}`.trim() : '', dim: false });
    }
  }
  const out = [];
  for (const [day, items] of [...days.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const by = new Map();
    for (const it of items.sort((a, b) => String(a.at).localeCompare(String(b.at)))) {
      if (!by.has(it.driver)) by.set(it.driver, { driver: it.driver, vehicle: null, plates: [], moves: [] });
      const g = by.get(it.driver);
      // every plate the driver uses that day, in time order (code review xhigh: two trucks read as one)
      if (it.vehicle && !g.plates.includes(it.vehicle)) g.plates.push(it.vehicle);
      g.vehicle = g.plates.length ? g.plates.join(' / ') : null;
      g.moves.push(it);
    }
    out.push({ day, drivers: [...by.values()] });
  }
  return out;
}

function boardNumbers(m) {
  const out = new Map();
  let n = 0;
  for (const d of (m && m.days) || []) for (const r of d.rows) if (r.kind === 'cycle' && !r.carried) out.set(r.rtId, ++n);
  return out;
}
// The day a row LOADS (its ΚΑΘΟΔΟΣ day, else its ΑΝΟΔΟΣ one): the row's day until 8/11, and still the day of the
// screens that ask «which trucks work that day» (the «+» / «Μεταφορά σε…» list, the assignment form), while dayKey
// became the delivery day for the board's order (code review high 8/11).
function loadDayOf(r) { return (r && ((r.kath && r.kath.day) || (r.anod && r.anod.day))) || null; }
// The TMS week (its Saturday) of a day: the board's own week unit (plan_board ?week=<Saturday>).
function weekOf(day) {
  if (!DAY_RE.test(String(day || ''))) return null;
  return _addDays(day, -((_dowOf(day) + 1) % 7));
}
// The other weeks whose boards hold the numbers of this board's away rows (owner 8/11: «15 · W45»), ascending.
function awayWeeks(m) {
  const ws = new Set();
  for (const d of (m && m.days) || []) for (const r of d.rows) if (r.away && r.away.week) ws.add(r.away.week);
  return [...ws].sort();
}
// rt_id → { n, week } for this board's away rows, from the models of their own weeks (week → WN5L.model): the number
// is boardNumbers of THAT week, so the board and «Παραγγελίες › Εβδομάδα» show the same «15 · W45». A week not given,
// or a row its board does not number, is absent: the caller says why (never a guessed number).
function awayNumbers(m, models) {
  const out = new Map(), nums = new Map();
  for (const d of (m && m.days) || []) for (const r of d.rows) {
    if (!r.away || !models || !models.has(r.away.week)) continue;
    if (!nums.has(r.away.week)) nums.set(r.away.week, boardNumbers(models.get(r.away.week)));
    const n = nums.get(r.away.week).get(r.rtId);
    if (n != null) out.set(r.rtId, { n, week: r.away.week });
  }
  return out;
}

const WN5L = freeze({ model, localPlace, kmBetween, LOCAL_PICKUP_KM,boardNumbers, localPanel, LOCAL_DELIVERY_NOTE, loadDayOf, weekOf, awayWeeks, awayNumbers, rowOrder, waitSide, boardEarly, segmentsOf, joinTarget, stopSegments, handoversOf, searchParts, cycleNumbers, capacity, stopRank, hubFromBoard, atHubAlone, onBoard, athensDay, athensTime, allDay, winText, DAY_WIN, palText, CAP, HUB_UNKNOWN, ShapeError });
if (typeof module !== 'undefined') module.exports = WN5L; else window.WN5L = WN5L;
})();
