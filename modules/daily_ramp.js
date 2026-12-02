// ═══════════════════════════════════════════════════════════════
// DAILY RAMP BOARD — v2.1
// Vermion Fresh — Veroia warehouse
// 2-col: Inbound | Outbound + Combined timeline + Stock
// ═══════════════════════════════════════════════════════════════
(function() {
'use strict';

const RAMP = {
  date: localToday(),
  records: [], trucks: [], drivers: [], locs: [], clients: [], stock: [],
};
const _rampFilters = {};

const RAMP_FIELDS = [
  'Plan Date','Time','Type','Status','Pallets','Goods',
  'Supplier/Client','Notes','Postponed To','Temperature',
  'Order','National Order','National Load','Truck','Driver',
  'Is Veroia Switch','Ramp Category','Stock Status',
  'Loading Points','Delivery Points',
  'Stop Client 1','Stop Client 2','Stop Client 3','Stop Client 4','Stop Client 5',
  'Stop Location 1','Stop Location 2','Stop Location 3','Stop Location 4','Stop Location 5',
  'Stop Pallets 1','Stop Pallets 2','Stop Pallets 3','Stop Pallets 4','Stop Pallets 5',
  'Stop Temp 1','Stop Temp 2','Stop Temp 3','Stop Temp 4','Stop Temp 5',
  'Stop Ref 1','Stop Ref 2','Stop Ref 3','Stop Ref 4','Stop Ref 5',
];

/* ── CSS moved to assets/style.css ── */

/* ── ENTRY ────────────────────────────────────────────────────── */
let _rampAutoRefresh = null;

// Read-only gate for planning:view roles (13/9, Thodoris go-live audit): the
// ramp board had no role check at all — every drag, time edit and «Ολοκληρώθηκε»
// was live for management while the Worker grants it ramp: GET only.
function _rampBlockReadOnly(){
  if(typeof can!=='function' || can('planning')==='full') return false;
  toast('Μόνο ανάγνωση για τον ρόλο σου','warn');
  return true;
}

async function renderDailyRamp() {
  // a day change or refresh first writes what is waiting out its undo window (the rows it re-reads must include it)
  if (typeof _rampPending !== 'undefined' && _rampPending.size) await _rampFlush();
  document.getElementById('content').innerHTML = showLoading('Φόρτωση ράμπας…');
  try { await _rampLoad(); _rampDraw(); }
  // Failure ≠ empty (DESIGN.md #7): what happened, what it does NOT mean, what
  // to do. Wording only — the flow around it is unchanged.
  catch(e) { document.getElementById('content').innerHTML = `<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:16px;padding:8px 12px;border:1px solid var(--danger);border-radius:var(--radius);color:var(--danger);font-size:var(--text-sm);background:var(--surface-card)"><span>Ο Πίνακας Ράμπας δεν φορτώθηκε — δεν σημαίνει ότι δεν υπάρχουν κινήσεις σήμερα.</span><button class="btn btn-primary btn-sm" onclick="renderDailyRamp()">Ξαναδοκίμασε</button></div>`; console.error(e); }
  // Auto-refresh every 2 minutes while on this page (disable after 3 consecutive failures)
  clearInterval(_rampAutoRefresh);
  let _rampFailCount = 0;
  _rampAutoRefresh = setInterval(async () => {
    if (currentPage !== 'daily_ramp') { clearInterval(_rampAutoRefresh); return; }
    // Crash-test fix: skip refresh if user is actively editing an input/select/textarea.
    // Previous behavior: auto-refresh wiped in-flight edits (time/client/pallets)
    // without warning, causing data loss.
    const activeTag = (document.activeElement?.tagName || '').toLowerCase();
    if (['input','select','textarea'].includes(activeTag)) {
      return;  // skip this tick, retry in 2 min
    }
    // Skip refresh if a recent edit is still within cooldown — prevents the
    // race where Airtable hasn't indexed our mutation yet and we'd pull stale.
    if (_rampInEditCooldown() || _rampPending.size) {
      return;
    }
    try { await _rampLoad(); _rampDraw(); _rampFailCount = 0;
      // DR-5: πες ΠΟΤΕ ανανεώθηκε — το auto-refresh ήταν αόρατο.
      const ri=document.getElementById('rampRefreshInfo');
      if(ri) ri.textContent='Ενημερώθηκε '+new Date().toLocaleTimeString('el-GR',{hour:'2-digit',minute:'2-digit'});
    }
    catch(e) {
      _rampFailCount++;
      console.warn('Ramp auto-refresh failed:', e);
      if (_rampFailCount >= 3) {
        clearInterval(_rampAutoRefresh);
        if (typeof showErrorToast === 'function') showErrorToast('Η αυτόματη ανανέωση της ράμπας σταμάτησε μετά από 3 αποτυχίες. Πάτησε Ανανέωση.', 'error');
        if (typeof logError === 'function') logError(e, 'daily_ramp auto-refresh threshold');
      }
    }
  }, 120000);
}

async function _rampLoad() {
  if (!RAMP.trucks.length || !RAMP.clients.length) {
    await preloadReferenceData();
    RAMP.trucks=getRefTrucks().filter(r=>r.fields['Active']).map(r=>({id:r.id,lb:r.fields['License Plate']||''}));
    RAMP.drivers=getRefDrivers().filter(r=>r.fields['Active']).map(r=>({id:r.id,lb:r.fields['Full Name']||''}));
    RAMP.locs=getRefLocations();
    RAMP.clients=getRefClients();
  }

  // Auto-sync: create RAMP records from ORDERS, NAT_ORDERS, CONS_LOADS.
  // Only for a role that may write ramp (13/9): for management the sync
  // fired ramp POSTs on every visit, each a 403, ending in a toast that sent
  // the user to an Error Log he cannot open.
  if(typeof can!=='function' || can('planning')==='full') await _rampAutoSync();

  // Single combined query: today's ramp + stock + postponed (split client-side)
  // Reduces 3 parallel API calls → 1 call
  // Stock requires EXPLICIT 'In Stock' (blank is ambiguous, don't auto-count)
  const combinedFilter = `OR(IS_SAME({Plan Date},'${RAMP.date}','day'),AND({Type}='Παραλαβή',{Status}='Done',{Stock Status}='In Stock'),{Postponed To}!=BLANK())`;
  const [allRamp, v5] = await Promise.all([
    atGetAll(TABLES.RAMP,{filterByFormula:combinedFilter,fields:RAMP_FIELDS},false),
    _rampV5Load(RAMP.date),
  ]);
  RAMP.v5 = v5;

  // Split results client-side
  const recs = allRamp.filter(r => toLocalDate(r.fields['Plan Date']) === RAMP.date).concat(v5.rows);
  const stock = allRamp.filter(r => r.fields['Type']==='Παραλαβή' && r.fields['Status']==='Done' && r.fields['Stock Status']==='In Stock');
  const postponed = allRamp.filter(r => r.fields['Postponed To'] && toLocalDate(r.fields['Postponed To']) === RAMP.date);

  recs.sort((a,b)=>(a.fields['Time']||'ZZ').localeCompare(b.fields['Time']||'ZZ'));
  RAMP.records=recs;
  RAMP.stock=stock;
  RAMP.postponed=postponed;
}

/* ── NATIONAL v5 AT VEROIA (F5, spec §5 Ε14) ─────────────────── */
// From day L the national leg at Veroia lives in v5 (rt_stops of the hub), not in NL: 074 soft-deletes the NLs of
// hub day ≥ L and 022's trigger takes their RAMP rows with them, and the base refuses new NLs. These rows are READ
// from GET /plan/board on every load and never written to RAMP: a copy would drift from the board the national
// desk edits (principle 3). v5 computes execution from the day (spec §2.3) and moves times on the board, so the rows
// carry no Done / Postpone / time edit. Before L (PlanConfig 'before') nothing here asks /plan/board and nothing is
// drawn: the page is today's page. 'unknown' reads anyway (harmless: v5 has no rows before L) and says so.
// Plan docs/superpowers/plans/2026-10-28-f5-national-v5-cutover.md §10 (d2).
const _rampV5Logged = new Set();
function _rampV5Log(e, where) {
  // once per message per tab: the 2′ auto-refresh must not write the same app_errors row every tick
  const k = where + '|' + (e && e.message);
  if (_rampV5Logged.has(k)) return;
  _rampV5Logged.add(k);
  try { if (typeof logError === 'function') logError(e, where); } catch (_) { /* reporting never cascades */ }
}
async function _rampPlanState() {
  if (typeof PlanConfig === 'undefined') {
    _rampV5Log(new Error('core/plan-config.js not loaded'), 'daily_ramp v5: PlanConfig');
    return 'unknown';
  }
  try { return (await PlanConfig.load()).state; } catch (e) { _rampV5Log(e, 'daily_ramp v5: PlanConfig.load'); return 'unknown'; }
}
// The hub's numeric id: the catalogue's is_hub (one GET /plan/lookups per session), else the board's own VS
// (WN5L.hubFromBoard, the rule the v5 board uses). Never a name or a legacy id.
async function _rampHubId(board, errors) {
  if (typeof PlanIds !== 'undefined') {
    try { const r = await PlanIds.load(); if (r && r.ok) { const h = PlanIds.hub(); if (h != null) return h; } } catch (_) { /* falls back below */ }
  }
  return typeof WN5L !== 'undefined' ? WN5L.hubFromBoard(board, errors) : null;
}
async function _rampV5Load(day) {
  const state = await _rampPlanState();
  if (state === 'before') return { state, rows: [], err: null };
  const week = TmsWeek.startOfDate(day);
  if (!week) return { state, rows: [], err: null };      // a cleared date input: no day, nothing to ask
  let board;
  try {
    board = await planFetch('GET', '/plan/board?week=' + week);
    if (!board || typeof board !== 'object' || board.week !== week
        || !Array.isArray(board.cycles) || !Array.isArray(board.waiting) || !Array.isArray(board.hub)) {
      const e = new Error('Η απάντηση του Εβδομαδιαίου Εθνικών ήρθε σε άγνωστη μορφή');
      _rampV5Log(e, 'daily_ramp v5: board shape');
      return { state, rows: [], err: e };
    }
  } catch (e) {
    // planFetch logs what is not a designed answer; every role has GET board, so a designed one is a bug too
    if (e && e._sessionGone) return { state, rows: [], err: null };
    if (e && typeof PlanApi !== 'undefined' && PlanApi.isDesigned(e)) _rampV5Log(e, 'daily_ramp v5: board');
    return { state, rows: [], err: e || new Error('board') };
  }
  // hub[] items are at the hub by definition (071 at_hub); only stops and waiting pieces need its id
  const needsHub = board.cycles.some(c => (c.stops || []).length) || board.waiting.length > 0;
  const errors = [];
  const hubId = needsHub ? await _rampHubId(board, errors) : null;
  if (errors.length || (hubId == null && needsHub)) {
    const e = new Error(errors[0] || 'Δεν βρέθηκε ο κόμβος Βέροιας');
    _rampV5Log(e, 'daily_ramp v5: hub');
    return { state, rows: [], err: e };
  }
  try { return { state, rows: _rampV5Rows(board, day, hubId), err: null }; }
  catch (e) { _rampV5Log(e, 'daily_ramp v5: board shape'); return { state, rows: [], err: e }; }
}
// The vehicle at one stop: with 072b a cycle may change truck at a point (segments[].stop_ids), so a hub stop
// names ITS segment's vehicle, never blindly the cycle's. WN5L.segmentsOf is the board's own reading (a 072 board
// without segments = one segment from the cycle); a malformed list throws, and the caller shows the red strip.
function _rampVehicleAt(c) {
  const segs = typeof WN5L !== 'undefined' ? WN5L.segmentsOf(c).segments : [c];
  const byStop = new Map();
  for (const g of segs) for (const id of g.stop_ids || []) byStop.set(id, g);
  return stopId => {
    // one segment = the whole cycle; with several, a stop in none of them is a board this screen cannot read:
    // «—» and logged, never the first segment's truck by guess
    const g = segs.length === 1 ? segs[0] : byStop.get(stopId);
    if (!g) { _rampV5Log(new Error(`κύκλος ${c.rt_id}: η στάση ${stopId} δεν ανήκει σε τμήμα οχήματος`), 'daily_ramp v5: segments'); return { vehicle: '', driver: '' }; }
    return { vehicle: g.trip_type === 'PARTNER' ? g.partner : g.truck, driver: g.driver };
  };
}
// One ramp line per (hub stop of the day, load | unload), plus the pieces no truck carries yet that today's NL
// would have shown: a piece that STARTS at Veroia (VS import, a national from Veroia) on its ready day, and a piece
// heading TO Veroia on its due day. A piece that came in on a cycle and waits at the hub is stock, not a movement:
// its arrival is already the cycle's unload line.
function _rampV5Rows(board, day, hubId) {
  const isHub = id => hubId != null && id != null && Number(id) === Number(hubId);
  const d10 = v => (v == null ? '' : String(v).slice(0, 10));
  const rows = [];
  for (const c of board.cycles) {
    const stops = Array.isArray(c.stops) ? c.stops : [];
    // every leg appears at its pickup AND its drop stop: the far end of a hub line is the leg's other stop
    const at = new Map();
    for (const s of stops) for (const l of s.legs || []) { if (!at.has(l.leg_id)) at.set(l.leg_id, []); at.get(l.leg_id).push(s); }
    let vehicleAt = null;      // read only for a cycle that has a hub stop on this day
    for (const s of stops) {
      if (!isHub(s.location_id) || d10(s.stop_day) !== day) continue;
      for (const act of ['unload', 'load']) {
        const legs = (s.legs || []).filter(l => l.act === act);
        if (!legs.length) continue;
        const far = [...new Set(legs.flatMap(l => (at.get(l.leg_id) || []).filter(o => o !== s).map(o => o.location)).filter(Boolean))];
        vehicleAt = vehicleAt || _rampVehicleAt(c);
        rows.push(_rampV5Rec(`stop:${s.stop_id}:${act}`, Object.assign({ day, act, items: legs, time: s.planned_from, far, executed: s.executed === true }, vehicleAt(s.stop_id))));
      }
    }
  }
  for (const h of board.hub) {
    if (h.inbound_rt_id == null && d10(h.nat_ready_day) === day) rows.push(_rampV5Rec(`hub:${h.piece_id}`, { day, act: 'load', items: [h], pending: true }));
  }
  for (const w of board.waiting) {
    if (isHub(w.nat_to_location_id) && d10(w.nat_due_day) === day) rows.push(_rampV5Rec(`wait:${w.piece_id}`, { day, act: 'unload', items: [w], pending: true }));
  }
  return rows;
}
function _rampV5Rec(key, o) {
  const uniq = a => [...new Set(a)];
  const clients = uniq(o.items.map(x => x.client).filter(Boolean));
  const temps = uniq(o.items.map(x => x.temperature_c).filter(v => v != null && v !== '').map(String));
  const vs = o.items.some(x => x.kind === 'vs_import' || x.kind === 'vs_export');
  const pal = Math.round(o.items.reduce((s, x) => s + (Number(x.pallets) || 0), 0) * 10) / 10;
  // F1/F4 (owner 28/10, 080): a v5 piece may have no pallets yet (null). 'Pallets' stays the known number (the KPIs
  // add it up); the line SAYS the unknown («12+;», «;») through _palText, never a 0 or a blank that looks counted
  const palUnk = o.items.filter(x => x.pallets == null).length;
  // one rule: core/wn5-logic.js (loaded before this file); without it the line still says «;», never a bare number
  const palText = !palUnk ? '' : typeof WN5L !== 'undefined' && WN5L.palText ? WN5L.palText(pal, palUnk) : ';';
  const t = o.time ? new Date(o.time) : null;
  const isIn = o.act === 'unload';
  const far = (o.far || []).join(' / ');
  return { id: 'v5:' + key, _v5: { pending: !!o.pending }, fields: {
    'Plan Date': o.day, 'Time': t && !isNaN(t) ? t.toISOString() : '',
    'Type': isIn ? 'Παραλαβή' : 'Φόρτωση', 'Status': o.executed ? 'Done' : 'Planned',
    'Pallets': pal, '_palText': palText, 'Supplier/Client': clients.join(' / ') || '—', 'Goods': '', 'Temperature': temps.join(' / '),
    'Is Veroia Switch': vs, 'Ramp Category': vs ? 'VS Simple' : '',
    'Loading Points': isIn ? far : '', 'Delivery Points': isIn ? '' : far,
    // plate / partner and driver come as names from the board, not as facade links
    '_v5Truck': o.vehicle || '', '_v5Driver': o.driver || '',
  } };
}
function _rampV5Strip() {
  const v = RAMP.v5;
  if (!v || v.state === 'before') return '';
  const box = (color, text, retry) => `<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin:0 0 var(--space-4);padding:8px 12px;border:1px solid ${color};border-radius:var(--radius);color:${color};font-size:var(--text-sm);background:var(--surface-card)"><span>${text}</span>${retry ? '<button class="btn btn-primary btn-sm" onclick="renderDailyRamp()">Ξαναδοκίμασε</button>' : ''}</div>`;
  if (v.err) return box('var(--danger)', 'Οι εθνικές κινήσεις v5 δεν διαβάστηκαν — η ράμπα δείχνει μόνο τις υπόλοιπες.', true);
  if (v.state === 'unknown') return box('var(--warning)', 'Η κατάσταση μετάβασης εθνικών (v5) δεν διαβάστηκε — οι εθνικές κινήσεις v5 διαβάστηκαν από το Εβδομαδιαίο Εθνικών.', true);
  return '';
}

/* ── AUTO-SYNC: Create RAMP records from ORDER_STOPS (single source of truth) ── */
async function _rampAutoSync() {
  const date = RAMP.date;

  // ── Existing RAMP records for dedup ──
  // Include: today's records, any postponed records, and records postponed-to-today
  const dedupFields = ['Order','National Order','National Load','Type','Ramp Category','Supplier/Client','Status','Notes','Time','Plan Date','Postponed To','Pallets'];
  const allExistingRaw = await atGetAll(TABLES.RAMP, {
    filterByFormula: `OR(IS_SAME({Plan Date},'${date}','day'),IS_SAME({Postponed To},'${date}','day'),{Postponed To}!=BLANK())`,
    fields: dedupFields,
  }, false);

  const existingStopKeys = new Set();
  const existingKeys = new Set();
  const existingClientKeys = new Set();

  for (const r of allExistingRaw) {
    const note = r.fields['Notes']||'';
    // New stop-based key (STOP:recXXX)
    const stopM = note.match(/^STOP:(rec[a-zA-Z0-9]+)/);
    if (stopM) existingStopKeys.add(stopM[1]);
    // Legacy CL-based key
    const clM = note.match(/^CL:(rec[a-zA-Z0-9]+)/);
    if (clM) existingStopKeys.add('CL:'+clM[1]);
    // Legacy primary key: Order/NatOrder/NatLoad + Type + Category. 'National
    // Load' is the real link written by this sync from 7/9 (spec
    // national-load-source); 'National Order' stays for genuine national-order
    // ramp rows written elsewhere.
    const oid = getLinkId(r.fields['Order'])||'';
    const nid = getLinkId(r.fields['National Order'])||getLinkId(r.fields['National Load'])||'';
    existingKeys.add(`${oid||nid||r.id}_${r.fields['Type']}_${r.fields['Ramp Category']||''}`);
    // Client-based key — only for rows typed by hand (no stop marker, no order/
    // load link). Built from every row it made a second genuine same-day stop of
    // the same client with the same pallet count vanish from the board (audit 13/9).
    if (!stopM && !clM && !oid && !nid)
      existingClientKeys.add(`${r.fields['Supplier/Client']||''}_${r.fields['Type']}_${parseInt(r.fields['Pallets'])||0}`);
  }

  // ── Query ORDER_STOPS for today (INTL + NAT_LOADS parents only, not NAT_ORDERS) ──
  const stopsFilter = `AND(IS_SAME({${F.STOP_DATETIME}},'${date}','day'),OR({${F.STOP_PARENT_ORDER}}!=BLANK(),{${F.STOP_PARENT_NL}}!=BLANK()))`;
  const allStops = await atGetAll(TABLES.ORDER_STOPS, {
    filterByFormula: stopsFilter,
    fields: [F.STOP_TYPE, F.STOP_NUMBER, F.STOP_LOCATION, F.STOP_DATETIME,
             F.STOP_PALLETS, F.STOP_CLIENT, F.STOP_GOODS, F.STOP_TEMP,
             F.STOP_REF, F.STOP_NOTES, F.STOP_PARENT_ORDER, F.STOP_PARENT_NL]
  }, false).catch(()=>[]);

  // Filter for Veroia location client-side (ARRAYJOIN on linked fields returns names, not IDs)
  const veroiaStops = allStops.filter(s => {
    const loc = (s.fields[F.STOP_LOCATION]||[])[0];
    return loc === F.VEROIA_LOC;
  });

  if (!veroiaStops.length) return;

  // ── Collect parent IDs ──
  const intlIds = new Set(), nlIds = new Set();
  for (const s of veroiaStops) {
    const iid = (s.fields[F.STOP_PARENT_ORDER]||[])[0];
    const nid = (s.fields[F.STOP_PARENT_NL]||[])[0];
    if (iid) intlIds.add(iid);
    if (nid) nlIds.add(nid);
  }

  // ── Batch-fetch parent records ──
  const [intlParents, nlParents] = await Promise.all([
    intlIds.size ? atGetAll(TABLES.ORDERS, {
      filterByFormula: `OR(${[...intlIds].map(id=>`RECORD_ID()="${id}"`).join(',')})`,
      fields: ['Direction','Veroia Switch','National Groupage','Truck','Driver','Client','ORDER STOPS']
    }, false).catch(()=>[]) : [],
    nlIds.size ? atGetAll(TABLES.NAT_LOADS, {
      filterByFormula: `OR(${[...nlIds].map(id=>`RECORD_ID()="${id}"`).join(',')})`,
      fields: ['Direction','Truck','Driver','Client','Source Type','ORDER STOPS']
    }, false).catch(()=>[]) : [],
  ]);
  const intlMap = Object.fromEntries(intlParents.map(r=>[r.id,r]));
  const nlMap = Object.fromEntries(nlParents.map(r=>[r.id,r]));

  // ── Batch-fetch sibling stops for Loading/Delivery Points ──
  const allSibIds = new Set();
  intlParents.forEach(r=>(r.fields['ORDER STOPS']||[]).forEach(id=>allSibIds.add(id)));
  nlParents.forEach(r=>(r.fields['ORDER STOPS']||[]).forEach(id=>allSibIds.add(id)));
  const sibMap = {};
  if (allSibIds.size) {
    try {
      const idArr = [...allSibIds];
      for (let b = 0; b < idArr.length; b += 100) {
        const batch = idArr.slice(b, b+100);
        const sibStops = await atGetAll(TABLES.ORDER_STOPS, {
          filterByFormula: `OR(${batch.map(id=>`RECORD_ID()="${id}"`).join(',')})`,
          fields: [F.STOP_TYPE, F.STOP_NUMBER, F.STOP_LOCATION, F.STOP_PARENT_ORDER, F.STOP_PARENT_NL]
        }, false);
        for (const s of sibStops) {
          const pid = (s.fields[F.STOP_PARENT_ORDER]||[])[0] || (s.fields[F.STOP_PARENT_NL]||[])[0];
          if (!pid) continue;
          if (!sibMap[pid]) sibMap[pid] = [];
          sibMap[pid].push(s);
        }
      }
    } catch(e) { console.warn('Ramp: sibling stops fetch failed:', e); }
  }

  // ── Build RAMP records from Veroia stops ──
  const toCreate = [];
  for (const stop of veroiaStops) {
    const sf = stop.fields;
    const stopType = sf[F.STOP_TYPE];
    const intlPid = (sf[F.STOP_PARENT_ORDER]||[])[0];
    const nlPid = (sf[F.STOP_PARENT_NL]||[])[0];
    const parentId = intlPid || nlPid;

    // Already synced (by stop ID)?
    if (existingStopKeys.has(stop.id)) continue;

    // Determine Ramp Type: Loading@Veroia=Φόρτωση, Unloading@Veroia=Παραλαβή
    // Cross-dock: Export=Φόρτωση (truck departs), Import=Παραλαβή (truck arrives)
    let rampType;
    if (stopType === 'Loading') rampType = 'Φόρτωση';
    else if (stopType === 'Unloading') rampType = 'Παραλαβή';
    else if (stopType === 'Cross-dock') {
      // Check BOTH intl and nl parent — NAT_LOADS cross-docks must also work
      const p = intlPid ? intlMap[intlPid] : (nlPid ? nlMap[nlPid] : null);
      const dir = p?.fields['Direction'] || '';
      // Export / ΑΝΟΔΟΣ / South→North = outbound = Φόρτωση
      rampType = (dir === 'Export' || dir === F.CL_ANODOS || dir === 'South→North') ? 'Φόρτωση' : 'Παραλαβή';
    } else continue;

    // Determine Ramp Category
    let category = '', isVS = false;
    if (intlPid) {
      const p = intlMap[intlPid];
      if (p?.fields['Veroia Switch'] && p?.fields['National Groupage']) {
        category = 'VS + Groupage'; isVS = true;
      } else if (p?.fields['Veroia Switch']) {
        category = 'VS Simple'; isVS = true;
      } else {
        category = 'Vermion Fresh';
      }
    } else if (nlPid) {
      // NAT_LOADS parent — classify by Source Type
      const p = nlMap[nlPid];
      const srcType = p?.fields['Source Type'] || '';
      category = srcType === 'Groupage' ? 'VS + Groupage' : (srcType === 'Direct' ? 'VS Simple' : 'Direct');
      isVS = (srcType === 'Direct' || srcType === 'Groupage');
    }

    // Legacy dedup (Order+Type+Category)
    const legacyKey = `${parentId||stop.id}_${rampType}_${category}`;
    if (existingKeys.has(legacyKey)) continue;

    // Resolve client name
    const clientStr = _rampClientFromStop(sf, intlPid ? intlMap[intlPid] : nlPid ? nlMap[nlPid] : null);

    // Client-based dedup
    const clientKey = `${clientStr}_${rampType}_${parseInt(sf[F.STOP_PALLETS])||0}`;
    if (existingClientKeys.has(clientKey)) continue;

    // Mark as used
    existingStopKeys.add(stop.id);
    existingKeys.add(legacyKey);
    existingClientKeys.add(clientKey);

    // Build RAMP record
    const rec = {
      'Plan Date': date,
      'Type': rampType,
      'Status': 'Planned',
      'Is Veroia Switch': isVS,
      'Goods': sf[F.STOP_GOODS] || '',
      'Pallets': sf[F.STOP_PALLETS] || 0,
      'Supplier/Client': clientStr || '—',
      'Notes': `STOP:${stop.id}`,
    };
    if (category) rec['Ramp Category'] = category;
    if (sf[F.STOP_TEMP]) rec['Temperature'] = String(sf[F.STOP_TEMP]);
    if (intlPid) rec['Order'] = [intlPid];
    // nlPid is a NATIONAL LOAD id — writes to its own link ('National Load',
    // migration 022 / spec national-load-source), never 'National Order':
    // that label resolves against national_orders and would 400 on a load id
    // (the 6/9-7/9 bug this replaces). 'National Order' stays reserved for a
    // ramp row whose parent really is a national order (F.STOP_PARENT_NAT),
    // which this auto-sync does not create today.
    if (nlPid) rec['National Load'] = [nlPid];

    // Truck/Driver from parent
    const parent = intlPid ? intlMap[intlPid] : nlPid ? nlMap[nlPid] : null;
    if (parent) {
      const pf = parent.fields;
      if (pf['Truck']?.length) rec['Truck'] = [pf['Truck'][0]?.id || pf['Truck'][0]];
      if (pf['Driver']?.length) rec['Driver'] = [pf['Driver'][0]?.id || pf['Driver'][0]];
    }

    // Loading/Delivery Points from sibling stops
    const siblings = sibMap[parentId] || [];
    if (siblings.length) {
      rec['Loading Points'] = _rampResolveFromStops(siblings, 'Loading');
      rec['Delivery Points'] = _rampResolveFromStops(siblings, 'Unloading');
    }

    toCreate.push(rec);
  }

  // ── Create new RAMP records ──
  if (toCreate.length) {
    let _rampSyncFailed = 0;
    for (let i = 0; i < toCreate.length; i += 10) {
      const batch = toCreate.slice(i, i+10);
      // A failed create here used to vanish to console only: the ramp board
      // would silently miss a stop with no trace. Route to the persistent log
      // so a recurring sync failure is visible in the Error Log, not just live.
      // noUndo (4/10/2026): this runs detached after an order save (order-sync)
      // and on board render — nobody «made» these rows, and arming the toolbar
      // Undo here made Undo of a new national order delete a RAMP row instead.
      await Promise.all(batch.map(fields => atCreate(TABLES.RAMP, fields, { noUndo: true }).catch(e => {
        _rampSyncFailed++;
        if (typeof logError === 'function') logError(e, '_rampAutoSync: create RAMP record');
        else console.error('Ramp sync error:', e);
      })));
    }
    _tmsLog(`Ramp auto-sync: created ${toCreate.length - _rampSyncFailed}/${toCreate.length} records from ORDER_STOPS`);
    if (_rampSyncFailed && typeof showErrorToast === 'function') {
      showErrorToast(`Ramp sync: ${_rampSyncFailed} εγγραφές απέτυχαν — δες Error Log`, 'warn');
    }
  }
}

/** Resolve client name from ORDER_STOP fields, fallback to parent */
function _rampClientFromStop(sf, parent) {
  const clientArr = sf[F.STOP_CLIENT];
  const clientId = Array.isArray(clientArr) ? clientArr[0] : null;
  if (clientId) {
    const rec = RAMP.clients.find(c => c.id === clientId);
    if (rec) return rec.fields['Company Name'] || '';
  }
  if (parent) {
    const pc = parent.fields['Client'];
    if (typeof pc === 'string') return pc;
    if (Array.isArray(pc) && pc.length) {
      const pcId = pc[0]?.id || pc[0];
      const rec = RAMP.clients.find(c => c.id === pcId);
      return rec ? (rec.fields['Company Name']||'') : '';
    }
  }
  return '';
}

/** Resolve location names from ORDER_STOPS records */
function _rampResolveFromStops(stops, stopType) {
  return stops
    .filter(s => s.fields[F.STOP_TYPE] === stopType)
    .sort((a, b) => (a.fields[F.STOP_NUMBER]||0) - (b.fields[F.STOP_NUMBER]||0))
    .map(s => {
      const locArr = s.fields[F.STOP_LOCATION];
      const id = Array.isArray(locArr) ? locArr[0] : null;
      if (!id) return '';
      const loc = RAMP.locs.find(r => r.id === id);
      return loc ? (loc.fields['Name'] || loc.fields['City'] || '') : '';
    })
    .filter(Boolean).join(' / ') || '';
}

/* ── HELPERS (using shared data-helpers.js) ───────────────────── */
// a v5 line (Ε14) carries the board's names; every other line resolves its facade link
const _rTruck=f=>f['_v5Truck']!==undefined?f['_v5Truck']:(getTruckPlate(getLinkedId(f['Truck']))||'');
const _rDriver=f=>f['_v5Driver']!==undefined?f['_v5Driver']:(getDriverName(getLinkedId(f['Driver']))||'');
// Strip internal markers that must never leak to the UI:
//   - `STOP:recXXXXXX...` (sync-correlation markers written to Notes)
//   - Bare Airtable record IDs (14-17 char strings starting with "rec")
// Applied as a final safety net over resolveClientStr to guard against legacy
// records whose Supplier/Client got a raw ID instead of a resolved name.
function _rStripMarkers(s) {
  if (typeof s !== 'string') return s;
  return s
    .replace(/STOP:rec[A-Za-z0-9]{14,17}/g, '')
    .replace(/\brec[A-Za-z0-9]{14,17}\b/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}
const _rResolveClientStr = str => _rStripMarkers(resolveClientStr(str));
function _rCat(f){
  const c=f['Ramp Category']||'',vs=f['Is Veroia Switch'];
  if(c==='Vermion Fresh')return'<span class="vs-badge vf">VF</span>';
  if(c==='VS + Groupage')return'<span class="vs-badge vsg">VS+G</span>';
  if(c==='VS Simple'||vs)return'<span class="vs-badge vs">VS</span>';
  return '';
}

/* ── DRAW ─────────────────────────────────────────────────────── */
// Redesign 12/2026 (DESIGN.md ΜΕΡΟΣ Η, the sample screen of the new system): the warehouse worker stands at the
// ramp with a tablet. One card per movement, two columns (in / out), sorted by time, done cards drop to the bottom
// in the pale «done» green. Nothing is hidden on a narrow screen: the card keeps the truck. The old four tables
// (in, out, timeline, stock) became two columns + stock; the timeline lives on only in the print source below,
// because _rampPrint() copies markup and paper still wants one list by time.
const _rampFmtDay = d => {
  try { const x = new Date(d + 'T12:00:00'); return x.toLocaleDateString('el-GR', { weekday: 'long', day: 'numeric', month: 'numeric' }); }
  catch (_) { return d; }
};
const _rNum = n => String(Math.round((Number(n) || 0) * 10) / 10).replace('.', ',');

function _rampDraw() {
  const today=localToday();
  const tmrw=localTomorrow();

  // Apply client-side filters
  let recs=RAMP.records;
  if(_rampFilters._q){const q=_rampFilters._q;recs=recs.filter(r=>{const f=r.fields;
    return(f['Supplier/Client']||'').toLowerCase().includes(q)||(f['Goods']||'').toLowerCase().includes(q)
      ||(f['Loading Points']||'').toLowerCase().includes(q)||(f['Delivery Points']||'').toLowerCase().includes(q)
      ||(_rTruck(f)||'').toLowerCase().includes(q);});}
  if(_rampFilters.cat){const cv=_rampFilters.cat;recs=recs.filter(r=>{const c=r.fields['Ramp Category']||'';
    if(cv==='VF')return c==='Vermion Fresh';if(cv==='VS')return c==='VS Simple'||r.fields['Is Veroia Switch'];
    if(cv==='VS+G')return c==='VS + Groupage';if(cv==='Direct')return!c&&!r.fields['Is Veroia Switch'];return true;});}

  const isDone=r=>r.fields['Status']==='Done';
  // done (or waiting out its undo window) sinks; within each group, by time
  const sinks=r=>isDone(r)||_rampPending.has(r.id)?1:0;
  const order=a=>[...a].sort((x,y)=>sinks(x)-sinks(y)||(x.fields['Time']||'ZZ').localeCompare(y.fields['Time']||'ZZ'));
  const inb=order(recs.filter(r=>r.fields['Type']==='Παραλαβή'));
  const out=order(recs.filter(r=>r.fields['Type']==='Φόρτωση'));
  const inPal=inb.reduce((s,r)=>s+(r.fields['Pallets']||0),0);
  const outPal=out.reduce((s,r)=>s+(r.fields['Pallets']||0),0);
  const net=inPal-outPal;
  // F1/F4 (080): v5 lines whose pallets are not all known (_palText): the sums are a floor and say «+;», never complete
  const inUnk=inb.some(r=>r.fields['_palText']), outUnk=out.some(r=>r.fields['_palText']);
  const unkTag=(u)=>u?'+;':'';
  // the net with unknowns is not a floor: unknown IN pieces raise it, unknown OUT pieces lower it — «+;», «−;», «±;»
  const netTag=inUnk&&outUnk?'±;':inUnk?'+;':outUnk?'−;':'';
  const total=recs.length;
  const done=recs.filter(isDone).length;
  const stockPal=RAMP.stock.reduce((s,r)=>s+(r.fields['Pallets']||0),0);

  // Stock by client
  const sbc={};
  RAMP.stock.forEach(r=>{const cl=r.fields['Supplier/Client']||'Άγνωστος';
    if(!sbc[cl])sbc[cl]={pal:0,items:[]};sbc[cl].pal+=(r.fields['Pallets']||0);sbc[cl].items.push(r);});

  // Time options
  const tOpts=(()=>{const h=[];for(let i=0;i<24;i++)for(let m=0;m<60;m+=30){const t=String(i).padStart(2,'0')+':'+String(m).padStart(2,'0');h.push(t);}return h;})();

  // Combined timeline (print only, see the note above)
  const allSorted=[...recs].sort((a,b)=>(a.fields['Time']||'ZZ').localeCompare(b.fields['Time']||'ZZ'));

  const _i = (n, s) => (typeof icon === 'function') ? icon(n, s || 14) : '';
  const col=(side,title,arrow,list,doneN,addType,emptyTitle)=>`
      <section class="rp-col" aria-label="${title}">
        <header class="rp-col-hd ${side}"><h2><span aria-hidden="true">${arrow}</span> ${title}</h2>
          <span class="rp-col-count">${doneN} από ${list.length} έγιναν</span></header>
        <div class="rp-list">${list.length?list.map(r=>_rRow(r,tOpts)).join('')
          :`<div class="rp-empty"><p>${emptyTitle}</p><button type="button" class="rp-btn" onclick="_rampAddNew('${addType}')">${_i('plus')} ${addType==='Παραλαβή'?'Άφιξη':'Αναχώρηση'}</button></div>`}</div>
      </section><!--/rp-col ${side}-->`;
  const sum=(label,val,unit)=>`<div class="rp-sum-item"><span class="rp-sum-lbl">${label}</span><b class="rp-sum-val">${val}</b>${unit?`<span class="rp-sum-unit">${unit}</span>`:''}</div>`;

  document.getElementById('content').innerHTML=`
  <div class="rp">
    <div class="rp-head">
      <div class="rp-title"><h1>Ράμπα</h1><span class="rp-sub">Βέροια · ${escapeHtml(_rampFmtDay(RAMP.date))}</span></div>
      <div class="rp-days" role="group" aria-label="Ημέρα">
        <button type="button" class="rp-day${RAMP.date===today?' is-on':''}" aria-pressed="${RAMP.date===today}" onclick="_rampSD('${today}')">Σήμερα</button>
        <button type="button" class="rp-day${RAMP.date===tmrw?' is-on':''}" aria-pressed="${RAMP.date===tmrw}" onclick="_rampSD('${tmrw}')">Αύριο</button>
        <input type="date" class="rp-date" aria-label="Άλλη ημέρα" value="${RAMP.date}" onchange="_rampSD(this.value)">
      </div>
      <div class="rp-tools">
        <button type="button" class="rp-btn" onclick="_rampAddNew('Παραλαβή')">${_i('plus')} Άφιξη</button>
        <button type="button" class="rp-btn" onclick="_rampAddNew('Φόρτωση')">${_i('plus')} Αναχώρηση</button>
        <button type="button" class="rp-btn rp-quiet" aria-label="Εκτύπωση" title="Εκτύπωση" onclick="_rampPrint()">${_i('file_text',16)}</button>
        <button type="button" class="rp-btn rp-quiet" title="Εξαγωγή CSV" onclick="_rampExportCSV()">CSV</button>
        <button type="button" class="rp-btn rp-quiet" aria-label="Ανανέωση" title="Αυτόματη ανανέωση κάθε 2 λεπτά" onclick="renderDailyRamp()">${_i('refresh',16)}</button>
      </div>
    </div>
    ${_rampV5Strip()}
    <div class="rp-bar">
      <div class="rp-sum">
        ${sum('Έγιναν',`${done}/${total}`,'')}
        ${sum('Μπαίνουν',`+${_rNum(inPal)}${unkTag(inUnk)}`,'παλ.')}
        ${sum('Βγαίνουν',`−${_rNum(outPal)}${unkTag(outUnk)}`,'παλ.')}
        ${sum('Καθαρό',`${net>=0?'+':'−'}${_rNum(Math.abs(net))}${netTag}`,'παλ.')}
        ${sum('Απόθεμα',_rNum(stockPal),'παλ.')}
      </div>
      <div class="rp-filter">
        <label class="rp-search">${_i('search')}<input type="search" aria-label="Αναζήτηση" placeholder="Πελάτης, τόπος, πινακίδα" value="${escapeHtml(_rampFilters._q||'')}" oninput="_rampSearch(this.value)"></label>
        <select class="rp-select" aria-label="Κατηγορία" onchange="_rampFilterBy('cat',this.value)">
          <option value="">Όλες οι κατηγορίες</option>
          <option value="VF"${_rampFilters.cat==='VF'?' selected':''}>Vermion Fresh</option>
          <option value="VS"${_rampFilters.cat==='VS'?' selected':''}>Veroia Switch</option>
          <option value="VS+G"${_rampFilters.cat==='VS+G'?' selected':''}>VS + Groupage</option>
          <option value="Direct"${_rampFilters.cat==='Direct'?' selected':''}>Απευθείας</option>
        </select>
        <span id="rampRefreshInfo" class="rp-fresh"></span>
      </div>
    </div>

    <div class="rp-board">
      ${col('inbound','Μπαίνουν','↓',inb,inb.filter(isDone).length,'Παραλαβή','Καμία άφιξη αυτή την ημέρα')}
      ${col('outbound','Βγαίνουν','↑',out,out.filter(isDone).length,'Φόρτωση','Καμία αναχώρηση αυτή την ημέρα')}
    </div>

    ${(RAMP.postponed||[]).length?`<section class="rp-aside" aria-label="Αναβλήθηκαν">
      <h2 class="rp-aside-hd">Αναβλήθηκαν από αυτή την ημέρα <span>${RAMP.postponed.length}</span></h2>
      <div class="rp-plist">${RAMP.postponed.map(r=>{
        const f=r.fields, isIn=f['Type']==='Παραλαβή';
        const movedTo=f['Plan Date']?f['Plan Date'].substring(5).split('-').reverse().join('/'):'—';
        return`<div class="rp-prow"><span class="rp-dir">${isIn?'↓ Μπαίνει':'↑ Βγαίνει'}</span>
          <span class="rp-prow-client">${_rResolveClientStr(f['Supplier/Client']||'—')}</span>
          <span class="rp-prow-pal">${escapeHtml(String(f['_palText']||f['Pallets']||''))} παλ.</span>
          <span class="rp-prow-to">στις ${movedTo}</span>
          <button type="button" class="rp-btn" onclick="_rampRestore('${r.id}')">Επαναφορά</button></div>`;}).join('')}</div>
    </section>`:''}

    <section class="rp-aside" aria-label="Απόθεμα">
      <h2 class="rp-aside-hd">Απόθεμα στην αποθήκη <span>${_rNum(stockPal)} παλ.</span></h2>
      ${Object.keys(sbc).length?`<table class="rp-stock"><thead><tr><th>Πελάτης</th><th class="n">Παλέτες</th><th>Παρελήφθη</th><th class="n">Ημέρες</th></tr></thead><tbody>${Object.keys(sbc).sort().map(cl=>{
        const d=sbc[cl],dates=d.items.map(r=>r.fields['Plan Date']).filter(Boolean).sort(),
          oldest=dates[0]||'',days=oldest?Math.floor((Date.now()-new Date(oldest).getTime())/864e5):null,
          dc=days==null?'':days<=1?'fresh':days<=3?'aging':'old';
        return`<tr><td>${escapeHtml(cl)}</td><td class="n">${_rNum(d.pal)}</td><td>${oldest?oldest.substring(5).split('-').reverse().join('/'):'—'}</td><td class="n stock-days ${dc}">${days==null?'—':days}</td></tr>`;
      }).join('')}</tbody></table>`:`<p class="rp-none">Η αποθήκη είναι άδεια.</p>`}
    </section>

    <div id="rampPrintSrc" hidden>
      <div class="page-title">Πίνακας Ράμπας</div><div class="page-sub">Βέροια · ${escapeHtml(_rampFmtDay(RAMP.date))}</div>
      <table class="ramp-t"><thead><tr>
        <th>Ώρα</th><th>Τύπος</th><th>Πελάτης</th><th>Τόπος</th><th>Εμπόρευμα</th><th>Θερμ.</th><th>Παλέτες</th><th>Φορτηγό</th><th>Οδηγός</th><th>Κατάσταση</th>
      </tr></thead><tbody>${allSorted.map(r=>_rTlRow(r)).join('')}</tbody></table>
    </div>
  </div>`;
  _rampTick();
}

/* ── CARD ─────────────────────────────────────────────────────── */
// One movement. Layout (desktop and tablet alike): time over truck (what the worker matches at the door) ·
// client over place · pallets · action.
function _rRow(rec,tOpts) {
  const f=rec.fields,id=rec.id;
  const done=f['Status']==='Done';
  const pend=_rampPending.get(id);
  const time=_rampTimeHHMM(f['Time']);
  const client=_rStripMarkers(f['Supplier/Client']||'—')||'—';
  const goods=escapeHtml(_rStripMarkers((f['Goods']||'')));
  const temp=escapeHtml(f['Temperature']||f['Temperature °C']||'');
  const pal=escapeHtml(String(f['_palText']||(f['Pallets']!=null&&f['Pallets']!==''?_rNum(f['Pallets']):'')));
  const truck=escapeHtml(_rTruck(f));
  const driver=escapeHtml(_rDriver(f));
  const isIn=f['Type']==='Παραλαβή';
  const verb=isIn?'Παρελήφθη':'Φορτώθηκε';
  const v5=rec._v5;

  const timeEl=v5?`<span class="rp-time-v">${time||'—'}</span>`
    :`<select class="rp-time-sel" aria-label="Ώρα" onchange="_rampSvTime('${id}',this.value)"><option value="">--:--</option>${tOpts.map(t=>`<option value="${t}"${time===t?' selected':''}>${t}</option>`).join('')}</select>`;

  // v5 lines (Ε14) are read-only here: the national desk moves them on its weekly board. The worker sees WHERE it
  // changes, never the internal name «v5» (audit 2/12).
  let act;
  if(done) act=`<span class="rp-done-mark">✓ ${v5?'Έγινε':verb}</span>`;
  else if(v5) act=`<span class="rp-lock" title="Αλλάζει από το Εβδομαδιαίο Εθνικών">${_rLockSvg} Από το Εβδομαδιαίο Εθνικών</span>`;
  // a read-only role (planning:view — management, accountant, and today also warehouse) gets no write button: the
  // old one answered «Μόνο ανάγνωση» only after the tap. The card still says what is open.
  else if(typeof can==='function' && can('planning')!=='full') act=`<span class="rp-lock" title="Μόνο ανάγνωση για τον ρόλο σου">${_rLockSvg} Μόνο ανάγνωση</span>`;
  else if(pend) act=`<button type="button" class="rp-btn rp-undo" title="${verb}· γράφεται σε λίγα δευτερόλεπτα" onclick="_rampUndo('${id}')">Αναίρεση <span data-undo-left="${id}">${Math.max(1,Math.ceil((pend.until-Date.now())/1000))}</span></button>`;
  else act=`<button type="button" class="rp-btn rp-do" onclick="_rampDoSoon('${id}','${isIn}')">✓ ${verb}</button>
      <details class="rp-more"><summary class="rp-btn rp-quiet" aria-label="Περισσότερα">⋯</summary>
        <div class="rp-menu"><button type="button" onclick="_rampPostpone('${id}')">Αναβολή για την επόμενη ημέρα</button></div></details>`;

  // VS+G consolidated loads: the suppliers under the card, read from the structured Stop fields
  const notes = f['Notes']||'';
  const isVSG = (f['Ramp Category']||'')==='VS + Groupage';
  const clientDisplay = _rResolveClientStr(isVSG && client.includes(' | ')
    ? client.split(' | ').slice(1).join(' / ')
    : client);
  let subHtml = '';
  if (isVSG) {
    const stops = [];
    for (let si = 1; si <= 5; si++) {
      const sc = f[`Stop Client ${si}`];
      if (!sc) break;
      stops.push({ client: sc, loc: f[`Stop Location ${si}`] || '', pal: f[`Stop Pallets ${si}`] || 0, temp: f[`Stop Temp ${si}`] || '', ref: f[`Stop Ref ${si}`] || '' });
    }
    // Fallback: parse Notes for legacy records without Stop fields
    if (!stops.length && notes) {
      notes.split('\n')
        .filter(l => l && !l.startsWith('CL:') && !l.startsWith('STOP:'))
        .forEach(line => {
          const p = line.split(' | ');
          stops.push({ client: p[0]?.trim()||'', loc: p[1]?.trim()||'', pal: p[2]||'', temp: p[3]||'', ref: p[4]||'' });
        });
    }
    if (stops.length) subHtml = `<ul class="rp-subs">${stops.map(s => `<li><span>↳ ${escapeHtml(s.client)}</span><span>${escapeHtml(s.loc)}</span><span>${escapeHtml(String(s.ref||''))}</span><span class="n">${typeof s.pal==='number' ? _rNum(s.pal)+' παλ.' : escapeHtml(String(s.pal))}</span></li>`).join('')}</ul>`;
  }

  const locField = escapeHtml(_rStripMarkers(isIn ? (f['Loading Points']||'') : (f['Delivery Points']||'')));
  const place=[locField, temp?temp+'°C':'', goods].filter(Boolean).join(' · ');
  // Unknown is not none (DESIGN.md #3): a v5 piece with no truck yet is «Προς ανάθεση»; a legacy row whose truck
  // was never linked says «—» (the RAMP map has no truck link, a known gap), never «no truck».
  const truckEl=truck?`<span class="rp-plate">${truck}</span>${driver?`<span class="rp-driver">${driver}</span>`:''}`
    :v5&&v5.pending?'<span class="rp-nobody">Προς ανάθεση</span>'
    :'<span class="rp-unknown" title="Δεν έχει καταχωρηθεί φορτηγό">—</span>';

  return`<article class="rp-card${done?' is-done':''}${pend?' is-pending':''}${v5&&!done?' is-locked':''}" data-id="${escapeHtml(id)}">
    <div class="rp-when"><div class="rp-time">${timeEl}</div><div class="rp-truck">${truckEl}</div></div>
    <div class="rp-what"><div class="rp-client">${clientDisplay}${_rCat(f)}</div>${place?`<div class="rp-place">${place}</div>`:''}</div>
    <div class="rp-pal"><b>${pal||'—'}</b><span>παλ.</span></div>
    <div class="rp-act">${act}</div>
    ${subHtml}
  </article>`;
}
const _rLockSvg='<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>';

/* ── TIMELINE ROW (print) ─────────────────────────────────────── */
function _rTlRow(rec) {
  const f=rec.fields;
  const status=f['Status']||'Planned';
  const isDone=status==='Done';
  const isIn=f['Type']==='Παραλαβή';
  const typeBadge=isIn?'<span class="tl-type in">ΕΙΣ</span>':'<span class="tl-type out">ΕΞ</span>';
  // Display only — `status` above keeps the raw 'Planned'/'Done' value.
  const statusTxt=isDone?'✓ Ολοκληρώθηκε'
    :rec._v5?(rec._v5.pending?'Προς ανάθεση':'Προγραμματισμένο')
    :f['Postponed To']?'Αναβλήθηκε'
    :'Προγραμματισμένο';

  const tlLoc = escapeHtml(isIn ? (f['Loading Points']||'') : (f['Delivery Points']||''));
  return`<tr class="${isDone?'done':''}">
    <td>${_rampTimeHHMM(f['Time'])||'—'}</td><td>${typeBadge}</td>
    <td>${_rResolveClientStr(f['Supplier/Client']||'—')}</td>
    <td>${tlLoc||'—'}</td>
    <td>${escapeHtml((f['Goods']||'').substring(0,35))}</td>
    <td>${escapeHtml((f['Temperature']||f['Temperature °C'])?((f['Temperature']||f['Temperature °C'])+'°C'):'')}</td>
    <td>${escapeHtml(f['_palText']||f['Pallets']||'')}</td>
    <td>${escapeHtml(_rTruck(f)||'—')}</td><td>${escapeHtml(_rDriver(f)||'—')}</td>
    <td>${statusTxt}</td></tr>`;
}

/* ── UNDO WINDOW ──────────────────────────────────────────────── */
// DESIGN.md ΜΕΡΟΣ Η: what can be undone does not ask. «Φορτώθηκε» used to open a confirm dialog on the most frequent
// tap of the day. Now the card turns done at once, shows «Αναίρεση» for 5 s, and only then is _rampDone() called —
// the same write as before, just later. Nothing is lost on the way out: leaving the page or the day writes what is
// pending immediately, and closing the tab with something pending asks first.
const RAMP_UNDO_MS = 5000;
const _rampPending = new Map();          // id -> { timer, isIn, until }
let _rampTicker = null;
function _rampDoSoon(id,isIn){
  if(_rampBlockReadOnly()) return;
  if(_rampV5Refuse(id)) return;
  if(_rampPending.has(id)) return;
  const until=Date.now()+RAMP_UNDO_MS;
  _rampPending.set(id,{ timer:setTimeout(()=>_rampCommit(id),RAMP_UNDO_MS), isIn, until });
  _rampMarkEdit();
  _rampDraw();
}
function _rampUndo(id){
  const p=_rampPending.get(id); if(!p) return;
  clearTimeout(p.timer); _rampPending.delete(id);
  _rampDraw();
  toast('Αναιρέθηκε· δεν γράφτηκε τίποτα','info');
}
function _rampCommit(id){
  const p=_rampPending.get(id); if(!p) return Promise.resolve();
  clearTimeout(p.timer); _rampPending.delete(id);
  return _rampDone(id,p.isIn);
}
function _rampFlush(){ return Promise.all([..._rampPending.keys()].map(_rampCommit)); }
// the countdown on the undo buttons; also writes what is pending the moment the user is on another page
function _rampTick(){
  if(_rampTicker || !_rampPending.size) return;
  _rampTicker=setInterval(()=>{
    if(!_rampPending.size){ clearInterval(_rampTicker); _rampTicker=null; return; }
    if(typeof currentPage!=='undefined' && currentPage!=='daily_ramp'){ _rampFlush(); return; }
    for(const [id,p] of _rampPending){
      const el=document.querySelector(`[data-undo-left="${id}"]`);
      if(el) el.textContent=String(Math.max(1,Math.ceil((p.until-Date.now())/1000)));
    }
  },250);
}
if(typeof window.addEventListener==='function'){
  window.addEventListener('pagehide',()=>{ if(_rampPending.size) _rampFlush(); });
  window.addEventListener('beforeunload',e=>{ if(_rampPending.size){ _rampFlush(); e.preventDefault(); e.returnValue=''; } });
}
/* ── ACTIONS ──────────────────────────────────────────────────── */
// Cooldown flag: when set, auto-refresh skips one tick. Prevents race where a
// fresh mutation is committed to Airtable but the next auto-refresh fires
// before the server reflects it, pulling back the stale value.
let _rampEditCooldownUntil = 0;
function _rampMarkEdit() { _rampEditCooldownUntil = Date.now() + 10000; }  // 10s
function _rampInEditCooldown() { return Date.now() < _rampEditCooldownUntil; }

function _rampSD(d){RAMP.date=d;renderDailyRamp();}
// A v5 line (Ε14) is not a RAMP row: no write path may take its id, whatever calls it (a stale onclick, the
// console). Born closed — the national desk changes it on the board.
function _rampV5Refuse(id){
  if(!String(id).startsWith('v5:')) return false;
  toast('Η γραμμή v5 αλλάζει μόνο από το Εβδομαδιαίο Εθνικών','warn');
  return true;
}
async function _rampSvF(id,fld,v){
  if(_rampBlockReadOnly()) return;
  if(_rampV5Refuse(id)) return;
  _rampMarkEdit();
  try {
    await atSafePatch(TABLES.RAMP,id,{[fld]:v||null});
    const r=RAMP.records.find(x=>x.id===id);if(r)r.fields[fld]=v;
    if(fld==='Time')_rampDraw();
    toast(v?'✓':'—');
  } catch(e) {
    console.error('[ramp] _rampSvF failed for', fld, e && e.message);
    if (typeof logError === 'function') logError(e, `ramp_sv_${fld}`);
    reportError('Δεν αποθηκεύτηκε');
  }
}
// 13/9 (Sotiris go-live audit): `ramp.event_time` is a timestamptz, but this
// screen wrote a bare «HH:MM» — Postgres refused it and NO ramp row has ever
// carried a time (0/61). The value is now the plan day + the chosen hour in
// the browser's local zone (Athens), stored as UTC ISO; readers convert back.
function _rampTimeHHMM(raw){
  if(!raw) return '';
  if(String(raw).includes('T')){ const d=new Date(raw); return isNaN(d)?'':String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0'); }
  return String(raw).slice(0,5);
}
async function _rampSvTime(id,v){
  if(_rampBlockReadOnly()) return;
  if(_rampV5Refuse(id)) return;
  // Mark edit cooldown so auto-refresh doesn't overwrite our optimistic update
  // before the indexed read reflects the change.
  _rampMarkEdit();
  try {
    const r0=RAMP.records.find(x=>x.id===id);
    const day=toLocalDate(r0?.fields['Plan Date']||'')||localToday();
    const iso=v?new Date(day+'T'+v+':00').toISOString():null;
    await atSafePatch(TABLES.RAMP,id,{'Time': iso});
    const r=RAMP.records.find(x=>x.id===id);
    if(r)r.fields['Time']=iso||'';
    // Re-sort and re-draw
    RAMP.records.sort((a,b)=>(a.fields['Time']||'ZZ').localeCompare(b.fields['Time']||'ZZ'));
    _rampDraw();
    toast('Η ώρα αποθηκεύτηκε');
  } catch(e) {
    console.error('[ramp] _rampSvTime failed:', e && e.message);
    if (typeof logError === 'function') logError(e, 'ramp_sv_time');
    reportError('Η ώρα δεν αποθηκεύτηκε');
  }
}

async function _rampDone(id,isIn){
  if(_rampBlockReadOnly()) return;
  if(_rampV5Refuse(id)) return;
  const fields={'Status':'Done'};
  // isIn may arrive as boolean (direct call) or string 'true'/'false' (via onclick template literal).
  // Accept both so Stock Status is set reliably for inbound deliveries.
  const isInbound = isIn === true || isIn === 'true';
  if(isInbound) fields['Stock Status']='In Stock';
  try{
    await atSafePatch(TABLES.RAMP,id,fields);
    invalidateCache(TABLES.RAMP);

    // ── Sync RAMP Done → ORDERS / NAT_ORDERS Status ──
    // Outbound (Παράδοση) Done = truck loaded & departed Veroia → ORDER 'In Transit'
    // Inbound (Παραλαβή) Done = goods received at Veroia (Loaded leg complete)
    //   For non-VS orders this also means the order has been loaded → 'In Transit'
    const r = RAMP.records.find(x=>x.id===id);
    // core/ui.js has ONE #toast: a closing «Done ✓» painted green over the red «ΔΕΝ πέρασε» a sync failure had just
    // shown (after day L, Q-10's 422 legacy_closed on a historic load). The row IS done; the failure stays on screen.
    let syncFailed = false;
    if (r) {
      const orderId = getLinkId(r.fields['Order']);
      const natOrderId = getLinkId(r.fields['National Order']);
      const isOutbound = r.fields['Type']==='Φόρτωση';
      // Outbound always advances to In Transit. Inbound only advances if not VS (VS inbound is just a leg).
      const isVS = r.fields['Is Veroia Switch']===true || r.fields['Is Veroia Switch']==='Yes';
      const shouldAdvance = isOutbound || !isVS;

      if (shouldAdvance && orderId) {
        try {
          const orderRec = await atGetOne(TABLES.ORDERS, orderId);
          const curSt = orderRec?.fields?.['Status'] || '';
          if (curSt!=='In Transit' && curSt!=='Delivered' && curSt!=='Invoiced' && curSt!=='Cancelled') {
            await atSafePatch(TABLES.ORDERS, orderId, {'Status':'In Transit'});
            invalidateCache(TABLES.ORDERS);
            try { await paSyncStatus({ parentType:'order', parentId:orderId, status:'In Transit' }); }
            catch(e) { console.warn('PA sync (ramp):', e.message); }
          }
        } catch(e) {
          // Heard, not console.warn (audit 13/9): the ramp row is Done but the order stayed on its old status.
          syncFailed = true;
          toast('Η ράμπα ολοκληρώθηκε αλλά η παραγγελία ΔΕΝ πέρασε σε μεταφορά', 'danger');
          if (typeof logError === 'function') logError(e, 'ramp done Order sync ' + orderId);
        }
      }
      if (shouldAdvance && natOrderId) {
        try {
          const noRec = await atGetOne(TABLES.NAT_ORDERS, natOrderId);
          const curSt = noRec?.fields?.['Status'] || '';
          if (curSt!=='In Transit' && curSt!=='Delivered' && curSt!=='Invoiced' && curSt!=='Cancelled') {
            await atSafePatch(TABLES.NAT_ORDERS, natOrderId, {'Status':'In Transit'});
            invalidateCache(TABLES.NAT_ORDERS);
            // Central sync — status propagation to downstream
            if (typeof syncOrderDownstream === 'function') {
              syncOrderDownstream(natOrderId, { source: 'natl', changedFields: ['Status'], skipVS: true, skipGRP: true, skipRamp: true, skipPL: true })
                .catch(e => console.warn('[ramp→nat sync]', e));
            }
          }
        } catch(e) {
          syncFailed = true;
          toast('Η ράμπα ολοκληρώθηκε αλλά η εθνική παραγγελία ΔΕΝ πέρασε σε μεταφορά', 'danger');
          if (typeof logError === 'function') logError(e, 'ramp done NatOrder sync ' + natOrderId);
        }
      }

      // NAT_LOADS-parented ramp row (National Load link, spec
      // national-load-source Γ3): only outbound advances the load — inbound at
      // Veroia is just the cross-dock leg, same reasoning as VS above («VS
      // inbound is just a leg»).
      const nlId = getLinkedId(r.fields['National Load']);
      if (isOutbound && nlId) {
        try {
          const nlRec = await atGetOne(TABLES.NAT_LOADS, nlId);
          const curSt = nlRec?.fields?.['Status'] || '';
          if (curSt!=='In Transit' && curSt!=='Delivered' && curSt!=='Invoiced' && curSt!=='Cancelled') {
            await atSafePatch(TABLES.NAT_LOADS, nlId, {'Status':'In Transit'});
            invalidateCache(TABLES.NAT_LOADS);
          }
          // National-order-sourced load: advance the national order too, now on
          // the correct table (today's intent, fixed — Ε4). A VS-sourced load
          // (Source Order) leaves the international order untouched from here:
          // its status lives in Weekly International.
          const srcNoId = getLinkedId(nlRec?.fields?.['Source National Order']);
          if (srcNoId) {
            const noRec = await atGetOne(TABLES.NAT_ORDERS, srcNoId);
            const noSt = noRec?.fields?.['Status'] || '';
            if (noSt!=='In Transit' && noSt!=='Delivered' && noSt!=='Invoiced' && noSt!=='Cancelled') {
              await atSafePatch(TABLES.NAT_ORDERS, srcNoId, {'Status':'In Transit'});
              invalidateCache(TABLES.NAT_ORDERS);
              if (typeof syncOrderDownstream === 'function') {
                syncOrderDownstream(srcNoId, { source: 'natl', changedFields: ['Status'], skipVS: true, skipGRP: true, skipRamp: true, skipPL: true })
                  .catch(e => console.warn('[ramp→nat sync]', e));
              }
            }
          }
        } catch(e) {
          // Silent console.warn hid this: the ramp row is Done but the load /
          // national order kept a stale status (spec national-load-source,
          // global constraint — every failure is heard).
          syncFailed = true;
          toast('Η ράμπα ολοκληρώθηκε αλλά το φορτίο/η παραγγελία ΔΕΝ ενημερώθηκε', 'danger');
          if (typeof logError === 'function') logError(e, 'ramp done National Load sync ' + nlId);
        }
      }
    }

    if (!syncFailed) toast(isInbound ? 'Παρελήφθη ✓' : 'Φορτώθηκε ✓');
    renderDailyRamp();
  } catch(e) {
    // The RAMP row itself was not written: say so, and that nothing changed (audit 2/12: a bare «Error» left the
    // worker guessing). The card goes back to its open state so the button is there to try again.
    if (typeof logError === 'function') logError(e, 'ramp done ' + id);
    toast('Δεν σημειώθηκε. Δεν άλλαξε τίποτα· πάτησε ξανά.', 'danger');
    _rampDraw();
  }
}

async function _rampRestore(id){
  if(_rampBlockReadOnly()) return;
  if(_rampV5Refuse(id)) return;
  _rampMarkEdit();
  try {
    await atSafePatch(TABLES.RAMP,id,{'Plan Date':RAMP.date,'Postponed To':null});
    invalidateCache(TABLES.RAMP);
    toast('Επέστρεψε σε αυτή την ημέρα');
    renderDailyRamp();
  } catch(e) {
    console.error('[ramp] _rampRestore failed for', id, e && e.message);
    if (typeof logError === 'function') logError(e, 'ramp_restore');
    reportError('Η επαναφορά δεν έγινε');
  }
}
async function _rampPostpone(id){
  if(_rampBlockReadOnly()) return;
  if(_rampV5Refuse(id)) return;
  // Date arithmetic: anchor at noon to avoid DST off-by-one. 864e5 = 1 day in ms.
  // Guard: ensure RAMP.date is a valid YYYY-MM-DD string before computing tomorrow.
  if (!RAMP.date || !/^\d{4}-\d{2}-\d{2}$/.test(RAMP.date)) {
    toast('Η ημέρα της ράμπας δεν διαβάζεται. Πάτησε Ανανέωση.','danger');
    return;
  }
  const tmrw = toLocalDate(new Date(new Date(RAMP.date+'T12:00:00').getTime()+864e5));
  _rampMarkEdit();
  try {
    await atSafePatch(TABLES.RAMP, id, {
      'Plan Date': tmrw,
      'Postponed To': RAMP.date,  // marker so the record appears in postponed list on the original date
    });
    invalidateCache(TABLES.RAMP);
    // Optimistic in-memory update so the re-render reflects the move without waiting for re-fetch
    const r = RAMP.records.find(x => x.id === id);
    if (r) {
      r.fields['Plan Date'] = tmrw;
      r.fields['Postponed To'] = RAMP.date;
    }
    toast('Αναβλήθηκε για '+tmrw.substring(5).split('-').reverse().join('/'));
    renderDailyRamp();
  } catch(e) {
    console.error('[ramp] _rampPostpone failed for', id, e && e.message);
    if (typeof logError === 'function') logError(e, 'ramp_postpone');
    reportError('Η αναβολή δεν έγινε');
  }
}

function _rampAddNew(type){
  if(_rampBlockReadOnly()) return;
  const trOpts=RAMP.trucks.map(t=>`<option value="${t.id}">${t.lb}</option>`).join('');
  const drOpts=RAMP.drivers.map(d=>`<option value="${d.id}">${d.lb}</option>`).join('');
  const catOpts=['Vermion Fresh','VS Simple','VS + Groupage','Other'].map(c=>`<option value="${c}">${c}</option>`).join('');

  openModal(`Νέα ${type==='Παραλαβή'?'άφιξη':'αναχώρηση'}`,`
    <div class="form-grid">
      <div class="form-field"><label class="form-label">Ώρα</label>
        <input class="form-input" id="nr_time" type="text" placeholder="08:00" style="max-width:100px"></div>
      <div class="form-field"><label class="form-label">Κατηγορία</label>
        <select class="form-select" id="nr_cat">${catOpts}</select></div>
      <div class="form-field"><label class="form-label">Πελάτης</label>
        <input class="form-input" id="nr_client" type="text"></div>
      <div class="form-field"><label class="form-label">Εμπόρευμα</label>
        <input class="form-input" id="nr_goods" type="text"></div>
      <div class="form-field"><label class="form-label">Θερμοκρασία °C</label>
        <input class="form-input" id="nr_temp" type="text" placeholder="π.χ. 2"></div>
      <div class="form-field"><label class="form-label">Παλέτες</label>
        <input class="form-input" id="nr_pal" type="number" min="0"></div>
      <div class="form-field"><label class="form-label">Φορτηγό</label>
        <select class="form-select" id="nr_truck" data-fh-search><option value="">—</option>${trOpts}</select></div>
      <div class="form-field"><label class="form-label">Οδηγός</label>
        <select class="form-select" id="nr_driver"><option value="">—</option>${drOpts}</select></div>
    </div>`,
    `<button class="btn btn-ghost" onclick="closeModal()">Άκυρο</button>
     <button class="btn btn-primary" onclick="_rampSaveNew('${type}')">Αποθήκευση</button>`);
  fhSelectSearch(document.getElementById('nr_truck')); // T33: type to find the plate
}

async function _rampSaveNew(type){
  if(_rampBlockReadOnly()) return;
  const fields={'Plan Date':RAMP.date,'Type':type,'Status':'Planned'};
  const v=id=>document.getElementById(id)?.value?.trim();
  if(v('nr_time'))    fields['Time']=v('nr_time');
  if(v('nr_cat'))     fields['Ramp Category']=v('nr_cat');
  if(v('nr_client'))  fields['Supplier/Client']=v('nr_client');
  if(v('nr_goods'))   fields['Goods']=v('nr_goods');
  if(v('nr_temp'))    fields['Temperature']=v('nr_temp');
  if(v('nr_pal'))     fields['Pallets']=parseFloat(v('nr_pal'));
  if(v('nr_truck'))   fields['Truck']=[v('nr_truck')];
  if(v('nr_driver'))  fields['Driver']=[v('nr_driver')];
  if(v('nr_cat')&&v('nr_cat').includes('VS')) fields['Is Veroia Switch']=true;

  try{const res=await atCreate(TABLES.RAMP,fields);
    if(res?.error)throw new Error(res.error.message);
    invalidateCache(TABLES.RAMP);closeModal();toast('Προστέθηκε');renderDailyRamp();
  }catch(e){reportError('Δεν προστέθηκε', e);}
}

// ── CSV Export — exports the current view (records + stock for the date) ──
function _rampExportCSV() {
  try {
    const rows = [['Type','Time','Status','Client','Goods','Pallets','Temp','Loading Points','Delivery Points','Truck','Driver','Postponed To','Notes']];
    const records = (RAMP.records || []);
    records.forEach(r => {
      const f = r.fields;
      const time = (f['Time']||'').includes('T') ? f['Time'].split('T')[1].substring(0,5) : (f['Time']||'');
      rows.push([
        f['Type']||'',
        time,
        f['Status']||'',
        _rStripMarkers(_rResolveClientStr(f['Supplier/Client']||'')),
        f['Goods']||'',
        f['_palText']||f['Pallets']||'',
        f['Temperature']||f['Temperature °C']||'',
        _rStripMarkers(f['Loading Points']||''),
        _rStripMarkers(f['Delivery Points']||''),
        _rTruck(f),
        _rDriver(f),
        f['Postponed To']||'',
        (f['Notes']||'').replace(/STOP:rec[A-Za-z0-9]+/g,'').trim(),
      ]);
    });
    const csv = rows.map(r => r.map(c => `"${String(c==null?'':csvSafeCell(c)).replace(/"/g,'""')}"`).join(',')).join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `ramp_${RAMP.date||localToday()}.csv`;
    a.click(); URL.revokeObjectURL(url);
    toast('Το CSV κατέβηκε');
  } catch(e) {
    console.error('[ramp] export CSV failed:', e);
    reportError('Η εξαγωγή δεν έγινε', e);
  }
}

function _rampPrint() {
  // the print source is the one list by time that _rampDraw keeps hidden; the cards are a screen layout
  const content = (document.getElementById('rampPrintSrc') || document.getElementById('content')).innerHTML;
  // The print window is a separate document and does not load style.css, so
  // var(--token) cannot resolve there. The values are read from the live
  // :root at print time — one home for every colour (DESIGN.md #1), and the
  // paper follows the screen if a token ever changes. No hex lives here.
  const T = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const win = window.open('','_blank');
  win.document.write(`<!DOCTYPE html><html><head><title>Πίνακας Ράμπας — Vermion Fresh</title>
    <link href="https://fonts.googleapis.com/css2?family=Syne:wght@400;700;800&family=DM+Sans:wght@400;500&display=swap" rel="stylesheet">
    <style>
      * { box-sizing:border-box; margin:0; padding:0; }
      body { font-family:'DM Sans',sans-serif; padding:16px; color:${T('--text')}; font-size:12px; font-variant-numeric:tabular-nums; }
      .page-title { font-family:'Syne',sans-serif; font-size:18px; font-weight:700; }
      .page-sub { font-size:11px; color:${T('--text-mid')}; margin-bottom:12px; }
      .ramp-kpis { display:flex; gap:8px; margin-bottom:12px; }
      .ramp-kpi { border:1px solid ${T('--border')}; border-radius:6px; padding:8px 12px; flex:1; }
      .ramp-kpi-lbl { font-size:11px; font-weight:600; color:${T('--text-mid')}; text-transform:uppercase; letter-spacing:1px; }
      .ramp-kpi-val { font-family:'DM Sans',sans-serif; font-size:18px; font-weight:700; }
      .ramp-kpi-sub { font-size:11px; color:${T('--text-mid')}; }
      .ramp-pair { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:12px; }
      .ramp-sec-hd { background:${T('--surface-dark')}; color:${T('--text-on-dark')}; padding:4px 12px; border-radius:6px 6px 0 0;
        font-family:'Syne',sans-serif; font-size:11px; font-weight:800; letter-spacing:1.5px; text-transform:uppercase;
        display:flex; justify-content:space-between; }
      table { width:100%; border-collapse:collapse; border:1px solid ${T('--border')}; border-top:none; }
      thead th { padding:4px 8px; font-size:11px; font-weight:600; letter-spacing:.8px; text-transform:uppercase;
        color:${T('--text-mid')}; background:${T('--surface-sunken')}; border-bottom:1px solid ${T('--border')}; text-align:left; }
      tbody td { padding:4px 8px; font-size:12px; border-bottom:1px solid ${T('--border')}; }
      .sub-row td { font-size:11px; color:${T('--text-mid')}; background:${T('--surface-sunken')}; }
      .rn { font-family:'Syne',sans-serif; font-weight:700; color:${T('--text-mid')}; }
      .btn, select.tinp, .ramp-toolbar, .ramp-day-btn, .ramp-date-inp { display:none !important; }
      .tl-type { font-size:11px; font-weight:800; padding:0 4px; border-radius:6px; color:${T('--surface-card')}; }
      .tl-type.in { background:${T('--ok')}; } .tl-type.out { background:${T('--accent')}; }
      .vs-badge { font-size:11px; font-weight:800; padding:0 4px; border-radius:6px; border:1px solid; }
      /* VS+G has no token of its own (no purple in DESIGN.md B); the letters
         carry the meaning, so it prints in the mid text grey. */
      .vs-badge.vf { color:${T('--ok')}; border-color:${T('--ok')}; } .vs-badge.vs { color:${T('--accent')}; border-color:${T('--accent')}; }
      .vs-badge.vsg { color:${T('--text-mid')}; border-color:${T('--text-mid')}; }
      .stock-days.fresh { color:${T('--ok')}; } .stock-days.aging { color:${T('--warn')}; } .stock-days.old { color:${T('--danger')}; }
      @media print { body { padding:8px; } }
    </style></head><body>${content}</body></html>`);
  win.document.close();
  setTimeout(()=>win.print(), 500);
}

// Expose functions used from onclick/onchange handlers
function _rampSearch(q){_rampFilters._q=q.toLowerCase().trim();_rampDraw();}
function _rampFilterBy(k,v){if(!v)delete _rampFilters[k];else _rampFilters[k]=v;_rampDraw();}

window.renderDailyRamp = renderDailyRamp;
window._rampAddNew = _rampAddNew;
window._rampPrint = _rampPrint;
window._rampExportCSV = _rampExportCSV;
window._rampSD = _rampSD;
window._rampSearch = _rampSearch;
window._rampFilterBy = _rampFilterBy;
window._rampRestore = _rampRestore;
window._rampDone = _rampDone;
window._rampDoSoon = _rampDoSoon;
window._rampUndo = _rampUndo;
window._rampPostpone = _rampPostpone;
window._rampSaveNew = _rampSaveNew;
window._rampSvF = _rampSvF;
window._rampSvTime = _rampSvTime;
// 9/9: order-sync.js calls `_rampAutoSync` by global name — inside the IIFE it
// was invisible and the RAMP step of every downstream sync silently skipped.
window._rampAutoSync = _rampAutoSync;
})();
