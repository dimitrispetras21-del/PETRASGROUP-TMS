// modules/wn5_actions.js — National v5 board actions (F4α T11–T18), behind FEATURES.WN_V5.
//
// Rules (in the spirit of modules/wi4_actions.js, which stays untouched):
//  1. Nothing runs at load: this file only defines window.WN5Act. A listener is added when a dialog opens (and
//     removed when it closes) or on the board root that WN5.paint() hands to WN5Act.bind() — the root is rebuilt
//     on every paint, so its one listener dies with it. Every handler starts with the WN5.active() guard.
//  2. Every /plan call goes through planFetch (core/plan-api.js): one fetch per press, never a resend (decision 44).
//     A failed press keeps the dialog open with the Worker's words; the next press is the user's.
//  3. Every refusal shows error.message as the Worker wrote it (principle 3). The only words of this file are
//     headings, button labels and the labels of core/wn5-labels.js.
//  4. Bodies come from the dialog's state only: a dialog snapshots what it shows when it opens and never reads
//     the live board again, so two presses send the same bytes (request_reused, F2 note 6). No Date.now().
//  5. No role gate (owner 10/10, Δ12 tile 8 «η οθόνη δεν κρύβει κουμπιά»): every role sees every button; the
//     Worker's 403 speaks in the strip.
//  6. Colours only through classes of assets/style.css (critics unit weekly_natl_v5: hex 0).
//  7. Writes are open since day L (Worker PLAN_WRITES_OPEN = true, 28/10). A 409 writes_closed (a Worker rolled back
//     to before L) still becomes a «ΠΡΟΕΠΙΣΚΟΠΗΣΗ» strip and locks every save button for the session (Ε-6); dry runs
//     and reads stay open.
(function () {
  'use strict';
  const WN5Act = {};
  const KIT = {};                       // internals shared with modules/wn5_veroia.js (T19); not a public API
  const ACTS = Object.create(null);     // data-act on the board root → handler(el, ev); each Task adds its own
  const K = () => PlanApi.KIND;
  const _esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const _log = (e, ctx) => { try { if (typeof logError === 'function') logError(e, ctx); } catch (_) { /* logging never breaks an action */ } };
  const _live = () => typeof WN5 !== 'undefined' && WN5.active();
  const _copy = (o) => JSON.parse(JSON.stringify(o == null ? {} : o));
  const _state = () => (typeof WN5 !== 'undefined' && typeof WN5.state === 'function' && WN5.state()) || { board: null, model: null };

  // ═══ Result strips (Ε-7): one per host, the Worker's message as it is ═══
  // The heading is the screen's own word for the KIND of answer; the text is error.message.
  // stale is «ΔΕΝ ΑΠΟΘΗΚΕΥΤΗΚΕ» like every 422 of Δ12 (2069:9518, the code table): the Worker's message already says
  // «Κάτι άλλαξε…», a heading with the same words read it twice.
  const STRIP_HEAD = Object.freeze({
    refusal: 'ΔΕΝ ΑΠΟΘΗΚΕΥΤΗΚΕ', stale: 'ΔΕΝ ΑΠΟΘΗΚΕΥΤΗΚΕ', reused: 'ΕΙΧΕ ΗΔΗ ΑΠΟΘΗΚΕΥΤΕΙ', need_token: 'ΧΡΕΙΑΖΕΤΑΙ ΕΠΙΒΕΒΑΙΩΣΗ',
    preview: 'ΠΡΟΕΠΙΣΚΟΠΗΣΗ', busy: 'ΔΕΝ ΑΠΟΘΗΚΕΥΤΗΚΕ', unknown: 'ΜΠΟΡΕΙ ΝΑ ΑΠΟΘΗΚΕΥΤΗΚΕ', leak: 'ΣΦΑΛΜΑ',
    slow: 'ΑΡΓΗ ΑΠΑΝΤΗΣΗ', schema: 'ΣΦΑΛΜΑ', failed: 'ΣΦΑΛΜΑ', forbidden: 'ΔΕΝ ΑΠΟΘΗΚΕΥΤΗΚΕ', client: 'ΣΦΑΛΜΑ',
    offline: 'ΧΩΡΙΣ ΣΥΝΔΕΣΗ', warning: 'ΠΡΟΕΙΔΟΠΟΙΗΣΗ', joined: 'ΣΤΟ ΙΔΙΟ ΔΡΟΜΟΛΟΓΙΟ',
  });
  let _closed = null;                   // the first 409 writes_closed of the session (Ε-6)
  const _closedErr = () => _closed;
  const _unkWarn = new Set();
  // The way on sits at the strip's end, Medium, in the strip's own colour (Δ12 .wn5-strip-act).
  function _act(el, text, fn) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'wi4-link wn5-strip-act'; b.textContent = text;
    b.addEventListener('click', fn);
    el.appendChild(b);
    return b;
  }
  // 086 (owner 1/11, relaxed rules): a truck or driver already on another cycle at those hours is a warning with an
  // explicit yes, never a dead end. The same request again with accept_busy — on the target of a /plan/legs or
  // /plan/move, on the body of PATCH /plan/rt — and the base keeps the pair named with an audit row (086
  // plan_seg_overlap_mark); a third overlap nobody accepted is still refused at COMMIT. Only once: a request that
  // already carried it gets no second offer. null = nothing to offer (another code, another route).
  const BUSY_CODES = Object.freeze(['truck_busy', 'driver_busy']);
  // the strip's button is data-act «accept-busy-send» (it re-sends); the day dialog's own line is «accept-busy» (it
  // re-runs the dry run): a dialog's click handler reads data-act, so the two never fire each other
  const ACCEPT_TEXT = 'Αποθήκευση έτσι κι αλλιώς';
  // The base accepts EVERY truck / driver overlap of the save, while the refusal names the first one only (086's open
  // item 1, owner): the button says so, never more silent than the base (code review high, 1/11)
  const ACCEPT_TITLE = 'Δέχεσαι κάθε επικάλυψη φορτηγού και οδηγού αυτής της αποθήκευσης· γράφεται στο ιστορικό';
  // The offer: pressed once (disabled at once, no double send); gone as soon as the form it answers is edited (a
  // field, a pick, a click in its body): it would send the values of before the edit (code review high, 1/11)
  function _acceptBtn(el, fn, formEl) {
    const b = _act(el, ACCEPT_TEXT, () => { if (b.disabled) return; b.disabled = true; fn(); });
    b.setAttribute('data-act', 'accept-busy-send');
    b.title = ACCEPT_TITLE;
    if (formEl) {
      const off = () => { b.remove(); for (const t of ['input', 'change', 'click']) formEl.removeEventListener(t, off, true); };
      for (const t of ['input', 'change', 'click']) formEl.addEventListener(t, off, true);
    }
    return b;
  }
  function _withAccept(req, e) {
    if (!e || !BUSY_CODES.includes(e.code) || !req || !req.body || typeof req.body !== 'object') return null;
    const body = _copy(req.body);
    if (req.method === 'PATCH' && /^\/plan\/rt\/\d+$/.test(req.path || '')) {
      if (body.accept_busy === true) return null;
      body.accept_busy = true;
    } else if (req.method === 'POST' && /^\/plan\/(legs|move)$/.test(req.path || '') && body.target && typeof body.target === 'object') {
      if (body.target.accept_busy === true) return null;
      body.target.accept_busy = true;
    } else return null;
    return Object.assign({}, req, { body });
  }
  // «Ανανέωση ↻» (Δ12 2069:9518, 2069:10146): when the base says the screen is behind — a stale_confirm, or a refusal
  // whose message (the Worker's own words, PLAN_RULE_TEXT) asks for «ανανέωσε». Read from the message, not from a
  // list of codes here: a second list of the Worker's codes would drift (principle 3).
  const _wantsReread = (x, kind) => kind === 'stale' || /ανανέωσε/i.test(String(x.message || ''));
  // F33 (owner 28/10): the base's stop_order (071 plan_rt_problem) said in words. Since 093 the base refuses only an
  // order no truck can drive, between stops of the SAME side (a stop that ends before the one ahead of it starts); the
  // ΑΝΟΔΟΣ before the ΚΑΘΟΔΟΣ is no refusal. Owner 3/11 («λιγότερα»): the forms no longer warn about the order of
  // stops BEFORE the press (the Π1 line «θα τελείωνε πριν αρχίσει» is gone), so only this refusal is left, said
  // without a trip code or an id («(305)» named nothing).
  // 110 (item 7): the newest change by a person on trip c as the board showed it (087 last_change.at; null = none yet),
  // for expect_change. undefined = not sent (FEATURES.WN_EXPECT off: a base before 110 refuses the key).
  const ROLE_GR = Object.freeze({ owner: 'τον owner', dispatcher: 'dispatcher', management: 'τη διοίκηση', accountant: 'το λογιστήριο', warehouse: 'την αποθήκη' });
  const _expectOf = (c) => (typeof featureOn === 'function' && featureOn('WN_EXPECT') && c ? ((c.last_change && c.last_change.at) || null) : undefined);
  const _withExpect = (body, exp) => (exp === undefined || !body ? body : Object.assign({}, body, { expect_change: exp }));
  function _orderErr(e) {
    // 110: another person changed the trip since the board was read — said in words that ask for «ανανέωσε» (the
    // strip's «Ανανέωση ↻», _wantsReread); the base's detail is a role and a time, ASCII
    if (e && !Array.isArray(e) && e.code === 'rt_changed' && !e._said) {
      // who and when, from the base's detail «<role> <time>»: error.detail from the Worker of 8/11 (no code in its
      // text), else - an older Worker, e.g. after a rollback - «rt_changed:<role> <time>» inside its message
      const ISO = '(\\d{4}-\\d{2}-\\d{2}T[0-9:.]+(?:Z|[+-]\\d{2}:?\\d{2}))';
      const m = typeof e.detail === 'string' && e.detail
        ? new RegExp('^\\s*([a-z]*)\\s*' + ISO + '?').exec(e.detail)   // either half may be missing (no role / no time)
        : new RegExp('rt_changed:\\s*([a-z]*)\\s+' + ISO).exec(String(e.message || ''));
      const role = m && ROLE_GR[m[1]] ? ROLE_GR[m[1]] : 'άλλον χρήστη';
      const when = m && m[2] ? ' ' + _dayShort(_ymdOf(m[2])) + ' ' + _hm(m[2]) : '';
      // the form keeps what it saw when it opened, so a retry here would be refused again: close it, then reopen
      return Object.assign({}, e, { message: 'Το δρομολόγιο άλλαξε στο μεταξύ από ' + role + when + '. Κλείσε, ανανέωσε και ξανάνοιξε· δεν γράφτηκε τίποτα', _said: true });
    }
    if (!e || Array.isArray(e) || e.code !== 'stop_order' || e._said) return e;
    const msg = 'Οι στάσεις του δρομολογίου δεν θα ήταν σε χρονική σειρά: μια στάση θα τελείωνε πριν αρχίσει η στάση πριν από αυτήν '
      + '(μια παράδοση πριν από τη φόρτωσή της). Άλλαξε την ημέρα ή την ώρα της, ή διάλεξε άλλο φορτηγό.';
    return Object.assign({}, e, { kind: e.kind, code: e.code, message: msg, _said: true });
  }

  // 086: for a screen that sends on its own (the Veroia board's «Νέο φορτίο»): the same offer as _send
  WN5Act.withAccept = _withAccept;
  WN5Act.acceptBtn = (el, fn) => _acceptBtn(el, fn, null);

  // Π2 (owner 2/11, W50 test: every second load of a truck on the same day was refused, «όλη η ημέρα» windows always
  // overlap) and owner 3/11 («λιγότερα»): the ONE warning of the board's forms. The driver, the truck or the trailer
  // («θάλαμος») of a save already on another trip of the board the SAME calendar day is said BEFORE the press, in
  // amber, by their names, the day and that trip's places: «Marios Brachos είναι σε άλλο δρομολόγιο Δευ 9/11 ·
  // Larisa → Athens». No hours: a trip that runs only the day before or after says nothing. The save carries
  // accept_busy from the first press (one press, not a refusal and then «Αποθήκευση έτσι κι αλλιώς»).
  // Why the screen and the base agree: the base (086) refuses a truck or driver whose HOURS overlap another trip's
  // unless the save sends accept_busy, and keeps each accepted pair with an audit row. Two trips whose hours overlap
  // share a day, so every save the base would refuse has been said here. The trailer has no rule in the base: said,
  // nothing to accept. A trip's day is the day of the segment that uses that vehicle (072b: after a handover another
  // truck drives it). Said but NOT pre-accepted when a day of the span is outside the loaded week: the base accepts
  // EVERY overlap of the save, and one the screen cannot name must not pass silently. There, and on any path the
  // board cannot read, the refusal and its offer stay.
  const _segsOf = (c) => { try { return typeof WN5L !== 'undefined' ? WN5L.segmentsOf(c).segments : [c]; } catch (e) { return [c]; } };
  const _usesId = (c, key, id) => id != null && (c[key] === id || _segsOf(c).some((g) => g[key] === id));
  const _coversDay = (c, d) => (c.date_start <= d && d <= c.date_end) || _ymdOf(c.end_at) === d;
  // where a trip ends, in words: «Larisa ως Τρί 23:59» (its last stop, the hub as «Βέροια»)
  const _endAt = (c, day) => {
    const last = (c.stops || []).slice().sort((x, y) => Date.parse(x.planned_to) - Date.parse(y.planned_to)).pop();
    const at = last ? (last.location_id === _hubId() ? 'Βέροια' : last.location || _placeName(last.location_id)) : '—';
    const endDay = _ymdOf(c.end_at);
    return at + ' ως ' + (endDay === day ? '' : _dayShort(endDay).split(' ')[0] + ' ') + _hm(c.end_at);
  };
  // the first and last day of the part of trip c a vehicle drives: its segment's from_at / to_at (072b), else the trip's
  const _segDays = (c, g) => {
    const lo = g && g.from_at ? _ymdOf(g.from_at) : c.date_start || _ymdOf(c.start_at);
    const hi = g && g.to_at ? _ymdOf(g.to_at) : [c.date_end, _ymdOf(c.end_at)].filter(Boolean).sort().pop();
    return [lo, hi];
  };
  // a vehicle's or a driver's name: the board's (the trip or its segment), else the catalogue's (read once per call:
  // PlanIds.list maps and sorts it), else a plain word — never an id, and never a trip left out for want of a name
  const BUSY_KINDS = Object.freeze([['truck_id', 'truck', 'το φορτηγό', ''], ['trailer_id', 'trailer', 'ο θάλαμος', 'θάλαμος '], ['driver_id', 'driver', 'ο οδηγός', '']]);
  function _nameOf(kind, id, g, c, cat) {
    const n = (g && g[kind]) || (c && c[kind + '_id'] === id && c[kind]);
    if (n) return String(n);
    try {
      if (!cat[kind]) cat[kind] = new Map((typeof PlanIds !== 'undefined' ? PlanIds.list(kind) : []).map((v) => [v.id, v.label]));
      const x = cat[kind].get(id);
      return x && x !== '—' ? x : '';
    } catch (e) { return ''; }
  }
  // a trip's places in words, on the days named (else its whole route): «Larisa → Athens», the hub as «Βέροια»; the
  // city when the catalogue has it (the place's name otherwise)
  function _route(c, days) {
    const hub = _hubId();
    const all = (c.stops || []).slice().sort((x, y) => Date.parse(x.planned_from) - Date.parse(y.planned_from));
    const on = all.filter((s) => days.includes(_ymdOf(s.planned_to)) || days.includes(_ymdOf(s.planned_from)));
    const ps = (on.length ? on : all).map((s) => (s.location_id === hub ? 'Βέροια' : _placeCity(s.location_id) || s.location || _placeName(s.location_id)));
    const ws = ps.filter((x, i) => x && x !== '—' && x !== ps[i - 1]);
    return !ws.length ? '' : ws.length === 1 ? ws[0] : ws[0] + ' → ' + ws[ws.length - 1];
  }
  // o = { trucks, trailers, drivers (ids), days: [first, last], self (trip ids that are the save's own), cycles
  // (default: the board), intl (the international trips, default: the board's intl_trips), week (default: the
  // board's), accept (false: said only — a form that writes nothing) }
  // → null (nothing on the board) | { text, accept, rts (the trips named), trips: [{ c, days, route, names }] }
  function _busyOf(o) {
    if (!o || !o.days || !o.days[0] || !o.days[1]) return null;
    const [a, b] = o.days;
    const self = new Set((o.self || []).filter((x) => x != null));
    const ask = { truck_id: o.trucks, trailer_id: o.trailers, driver_id: o.drivers };
    const trips = [], cat = {};
    // a trip's own segments decide (072b): a cycle that began with a partner keeps trip_type PARTNER on its row while
    // a later segment drives our truck, so the trip is never skipped by its row's type — a partner segment has no ids
    for (const c of (o.cycles || _cycles()).slice().sort((x, y) => Date.parse(x.start_at) - Date.parse(y.start_at))) {
      if (self.has(c.rt_id)) continue;
      const names = [], days = new Set();
      for (const [key, kind, word, pre] of BUSY_KINDS) {
        for (const id of [...new Set((ask[key] || []).filter((x) => x != null))]) {
          const segs = _segsOf(c).filter((g) => g[key] === id);
          let hit = false;
          for (const g of segs) {
            const [lo, hi] = _segDays(c, g);
            for (let d = a; d <= b; d = _addDays(d, 1)) if (lo && hi && lo <= d && d <= hi) { days.add(d); hit = true; }
          }
          const nm = hit ? _nameOf(kind, id, segs[0], c, cat) : '';
          const n = hit ? (nm ? pre + nm : word) : '';
          if (n && !names.includes(n)) names.push(n);
        }
      }
      if (!days.size) continue;
      const ds = [...days].sort();
      trips.push({ c, days: ds, route: _route(c, ds), names });
    }
    // Sotiris report 8/11 (item 4): an international truck (IAZ8302, CB0229PB) put on a national trip read «ελεύθερο»
    // — the board holds the national (model 2) trips only, and the base's same-truck note on international trips
    // (072 plan_h_v1_warn, v1_same_truck) came only from the time panel's dry run or after the save. The board's
    // intl_trips (109) are the same trips by the same rule (its day span, an open trip on its first day): a truck
    // only (the base keeps no trailer / driver of an international trip there). No list (a base before 109) = as before.
    const intl = o.intl !== undefined ? o.intl : (_state().board || {}).intl_trips;   // a form's own copy first, as o.cycles
    // one line per truck: two international trips of the same truck on the same days (live 8/11: IAZ8302 9/11) said
    // the same sentence twice — their days are joined into one
    if (Array.isArray(intl)) for (const id of [...new Set((o.trucks || []).filter((x) => x != null))]) {
      const days = new Set();
      let first = null;
      for (const t of intl) {
        if (t.truck_id !== id || self.has(t.rt_id)) continue;
        const lo = t.date_start, hi = t.date_end || t.date_start;
        for (let d = a; d <= b; d = _addDays(d, 1)) if (lo && lo <= d && d <= hi) { days.add(d); first = first || t; }
      }
      if (!first) continue;
      const nm = _nameOf('truck', id, null, { truck_id: first.truck_id, truck: first.truck }, cat);
      trips.push({ c: { rt_id: first.rt_id, intl: true, stops: [] }, days: [...days].sort(), route: 'διεθνές', names: [nm || 'το φορτηγό'] });
    }
    if (!trips.length) return null;
    const wk = o.week !== undefined ? o.week : (_state().board || {}).week;
    let blind = false;
    if (wk) for (let d = a; d <= b; d = _addDays(d, 1)) if (d < wk || d > _addDays(wk, 6)) blind = true;
    const accept = o.accept !== false && !blind;
    const text = trips.map((t) => t.names.join(' / ') + ' είναι σε άλλο δρομολόγιο ' + t.days.map(_dayShort).join(', ') + (t.route ? ' · ' + t.route : '') + '.').join(' ');
    return { accept, rts: trips.map((t) => t.c.rt_id), trips, text };
  }
  // the days a request's new stops put the trip on; one past the trip's own days stretches it to them (the gap too)
  function _stopDays(stops, c) {
    const ds = (stops || []).flatMap((s) => [s.planned_from, s.planned_to]).filter(Boolean).map(_ymdOf).filter(Boolean).sort();
    if (!ds.length) return null;
    let lo = ds[0], hi = ds[ds.length - 1];
    if (c && c.date_end && c.date_end < lo) lo = c.date_end;
    if (c && c.date_start && c.date_start > hi) hi = c.date_start;
    return [lo, hi];
  }
  // The board's overlaps of a POST /plan/legs | /plan/move: its target trip's vehicles (every segment), or a new own
  // trip's; c = the target as the form snapshotted it. null for a partner, «wait», another route.
  function _reqBusy(req, c) {
    const b = req && !req.missing && req.body;
    if (!b || req.method !== 'POST' || !/^\/plan\/(legs|move)$/.test(req.path || '') || !b.target) return null;
    const t = b.target;
    if (t.rt_id != null) {
      c = c && c.rt_id === t.rt_id ? c : _cycle(t.rt_id);
      if (!c || c.trip_type === 'PARTNER') return null;
      const g = _segsOf(c);
      return _busyOf({ trucks: [c.truck_id, ...g.map((x) => x.truck_id)], trailers: [c.trailer_id, ...g.map((x) => x.trailer_id)],
        drivers: [c.driver_id, ...g.map((x) => x.driver_id)], days: _stopDays(b.stops, c), self: [c.rt_id] });
    }
    if (t.new_rt && t.new_rt.trip_type === 'OWNED') {
      return _busyOf({ trucks: [t.new_rt.truck_id], trailers: [t.new_rt.trailer_id], drivers: [t.new_rt.driver_id], days: _stopDays(b.stops, null) });
    }
    return null;
  }
  // the request a save sends: with accept_busy only when the overlap is pre-accepted AND the screen shows those words
  // now (shown: the text beside the save at the press, '' when none; a board read since the line was drawn never
  // widens it). shown left out only where the caller draws o.text itself in the same step (the drag's two-step list).
  function _busySend(req, o, shown) {
    if (!o || !o.accept || (shown !== undefined && !String(shown || '').includes(o.text))) return req;
    return _withAccept(req, { code: 'truck_busy' }) || req;
  }
  // one amber line from the warnings of a save (busyOf); null = none
  const _softOf = (...ts) => { const t = ts.filter(Boolean).join(' '); return t ? { warn: t } : null; };
  WN5Act.strip = function strip(hostEl, x) {
    if (!hostEl) return null;
    for (const old of hostEl.querySelectorAll(':scope > .wn5-strip')) old.remove();
    if (x == null || (Array.isArray(x) && !x.length)) return null;
    if (x && x._sessionGone) return null;            // the session flow (core/api.js) already took the page
    x = _orderErr(x);                                // F33: a stop_order said in words, never «(305)»
    const el = document.createElement('div');
    el.className = 'wn5-strip';
    el.setAttribute('role', 'status');
    let kind;
    const h = document.createElement('b'); h.className = 'wn5-strip-h';
    const t = document.createElement('span'); t.className = 'wn5-strip-t';
    if (Array.isArray(x)) {
      kind = 'warning';
      const lines = x.map((w) => {
        const l = WN5Lab.warningLine(w);
        if (l.unknown && !_unkWarn.has(w && w.code)) { _unkWarn.add(w && w.code); _log(new Error('wn5: unknown warning ' + (w && w.code)), 'WN5Act warning'); }
        return l.text;
      });
      el.dataset.kind = kind; h.textContent = STRIP_HEAD.warning;
      // one warning is one line, «ΠΡΟΕΙΔΟΠΟΙΗΣΗ · …» (Δ12 2104:145961); only several make a list
      if (lines.length === 1) { t.textContent = lines[0]; el.append(h, t); }
      else {
        const ul = document.createElement('ul');
        for (const text of lines) { const li = document.createElement('li'); li.textContent = text; ul.appendChild(li); }
        el.append(h, ul);
      }
    } else {
      kind = x.kind === K().CLOSED ? 'preview' : (STRIP_HEAD[x.kind] ? x.kind : 'client');
      if (x.kind === K().CLOSED) {
        _closed = x;
        if (typeof WN5 !== 'undefined' && typeof WN5.markClosed === 'function') WN5.markClosed(x);
      }
      el.dataset.kind = kind;
      h.textContent = STRIP_HEAD[kind];
      // the Worker's words as they are; a body without a message still says its code, never an empty strip
      t.textContent = String(x.message || '') || '(' + String(x.code || 'χωρίς κωδικό') + ')';
      el.append(h, t);
      if (kind === 'unknown' && typeof WN5 !== 'undefined') {
        // «μπορεί να αποθηκεύτηκε» (Ε-7): the user checks the board, then presses the same button again (same request_id)
        _act(el, 'Έλεγχος στο board', () => { WN5.reload('check'); });
      } else if (typeof WN5 !== 'undefined' && _wantsReread(x, kind)) {
        // a re-read by hand, one per press (never automatic); an open dialog stays as it is
        const re = _act(el, 'Ανανέωση ', () => { WN5.reload('user'); });
        re.setAttribute('data-act', 'reload');
        // the «↻» is drawn as an icon (.wn5-ico-re); the glyph stays the button's text
        const ico = document.createElement('span'); ico.className = 'wn5-ico-re'; ico.setAttribute('aria-hidden', 'true'); ico.textContent = '↻';
        re.appendChild(ico);
      }
    }
    hostEl.insertBefore(el, hostEl.firstChild);
    return el;
  };

  // The board's own host for strips after a dialog closed (warnings of a save, a refusal of a direct action).
  function _boardHost() {
    const root = document.querySelector('#content > .wn5');
    if (!root) return null;
    let h = root.querySelector(':scope > .wn5-acthost');
    if (!h) {
      h = document.createElement('div');
      h.className = 'wn5-acthost';
      root.insertBefore(h, root.firstElementChild ? root.firstElementChild.nextSibling : null);   // under the title bar
    }
    return h;
  }

  // ═══ Dialogs: .wi4-dlg[role=dialog][data-wn5] (role=dialog keeps ←/→ off the week, core/ui.js _WK_OVERLAYS) ═══
  let _cur = null;
  function _close(d) {
    if (!d || d.closed) return;
    d.closed = true;
    window.removeEventListener('keydown', d.onKey, true);
    if (d.back.parentNode) d.back.parentNode.removeChild(d.back);
    if (_cur === d) _cur = null;
    if (d.ro) d.ro.disconnect();
    if (d.onClose) { try { d.onClose(); } catch (e) { _log(e, 'WN5Act dialog close'); } }
  }
  // opts: { wide, anchor (a popover placed under it), end (an element: the popover's right edge on its right edge, so
  // it opens to the left of it), ask (the two-step frame of Δ5: no «×», Άκυρο and the verb are
  // its only buttons — Esc and a click outside still close it), pop (a popover with no «×»: Esc, a click outside),
  // fit (a popover read whole: above the row rather than scrolling, _place), onClose }
  function _dlg(kind, title, opts) {
    opts = opts || {};
    WN5Act.closeAll();
    const back = document.createElement('div');
    back.className = 'wi4-dlg-back wn5-dlg-back' + (opts.anchor ? ' wn5-pop-back' : '');
    const dlg = document.createElement('div');
    dlg.className = 'wi4-dlg wn5-dlg' + (opts.wide ? ' wn5-wide' : '') + (opts.ask ? ' wn5-ask' : '');
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.setAttribute('aria-label', title);
    dlg.setAttribute('data-wn5', kind);
    dlg.tabIndex = -1;
    dlg.innerHTML = '<div class="wi4-dlg-hd"><span class="wi4-dlg-t"></span>'
      + (opts.ask || opts.pop ? '' : '<button type="button" class="wi4-link wi4-dlg-x" aria-label="Κλείσιμο">×</button>') + '</div>'
      + '<div class="wn5-dlg-msg" role="status"></div><div class="wn5-dlg-b"></div><div class="wi4-dlg-ft"></div>';
    dlg.querySelector('.wi4-dlg-t').textContent = title;
    back.appendChild(dlg);
    document.body.appendChild(back);
    const d = { kind, back, dlg, msg: dlg.querySelector('.wn5-dlg-msg'), body: dlg.querySelector('.wn5-dlg-b'),
      ft: dlg.querySelector('.wi4-dlg-ft'), anchor: opts.anchor || null, end: opts.end || null, fit: !!opts.fit, busy: false, locked: false, closed: false,
      onClose: opts.onClose || null, refresh: null };
    // Esc and a click outside close it, never in the middle of a send (its answer must land somewhere).
    // Sotiris report 8/11 (item 8): and never at once over typed work — the first press says so, the second closes
    // (_dlgUserClose). The dialog's own «Άκυρο» is a deliberate press and still closes.
    d.onKey = (ev) => { if (ev.key === 'Escape' && !d.busy) { ev.preventDefault(); ev.stopPropagation(); _dlgUserClose(d); } };
    window.addEventListener('keydown', d.onKey, true);
    back.addEventListener('mousedown', (ev) => { if (ev.target === back && !d.busy) _dlgUserClose(d); });
    const x = dlg.querySelector('.wi4-dlg-x');
    if (x) x.addEventListener('click', () => { if (!d.busy) _dlgUserClose(d); });
    // what the user typed (isTrusted 'input': a select and a checkbox fire it too); a search / filter box is no work
    dlg.addEventListener('input', (ev) => {
      if (!ev.isTrusted || d.closed) return;
      const el = ev.target;
      if (el && el.matches && el.matches('[type="search"], [role="searchbox"]')) return;
      d.touched = true;
      if (d.askClose) { d.askClose = false; _dlgAsk(d, false); }
    }, true);
    // A popover that grows after it was placed (a refusal strip, a redraw) is placed again, so its foot never ends
    // below the window (T13: the 422 strip pushed a fixed popover 34px past a 900px viewport)
    // It watches the content (strip + body), not the popover: _place sets the popover's own max-height, and watching
    // that would feed its own change back into the observer.
    if (d.anchor && typeof ResizeObserver === 'function') { d.ro = new ResizeObserver(() => { if (!d.closed) _place(d); }); d.ro.observe(d.msg); d.ro.observe(d.body); }
    _cur = d;
    return d;
  }
  // item 8 (8/11): the one line «Δεν αποθηκεύτηκε…» above the foot of a dialog with typed work, asked once
  function _dlgAsk(d, on) {
    let el = d.dlg.querySelector(':scope > .wn5-dlg-ask');
    if (!on) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.className = 'wn5-dlg-ask'; el.setAttribute('role', 'status'); d.dlg.insertBefore(el, d.ft); }
    el.textContent = 'Δεν αποθηκεύτηκε. Πάτα ξανά για κλείσιμο χωρίς αποθήκευση.';   // Esc, × or the backdrop: any of them closes now
  }
  function _dlgUserClose(d) {
    if (!d || d.busy || d.closed) return;
    if (d.touched && !d.askClose) { d.askClose = true; _dlgAsk(d, true); return; }
    _close(d);
  }
  // A popover sits under its anchor and inside the window; called after the content is in.
  // Taller than the room under the row, it keeps its top under the row and scrolls inside (.wn5-dlg overflow-y),
  // never moves up over the row and the «+» that opened it (Figma 2011:10305; T13 fidelity r2: 579px under RT 201
  // at 1440×900 was pushed to top 313). Only when the room under the row is short (< 240) and the room above is
  // larger does it open above the row instead, again without covering it.
  const POP_MIN = 240;
  function _place(d) {
    if (!d.anchor || !d.anchor.getBoundingClientRect) return;
    const r = d.anchor.getBoundingClientRect();
    // vertically the board row that holds the anchor (the «+» is 8px shorter than its row), so the row stays seen
    const row = d.anchor.closest ? d.anchor.closest('.wn5-row') : null;
    const v = row ? row.getBoundingClientRect() : r;
    d.dlg.style.maxHeight = '';
    const w = d.dlg.offsetWidth, h = d.dlg.offsetHeight, vh = window.innerHeight;
    const below = vh - v.bottom - 12, above = v.top - 12;
    const x = d.end && d.end.getBoundingClientRect ? d.end.getBoundingClientRect().right - w : r.left;
    d.dlg.style.left = Math.max(8, Math.min(x, window.innerWidth - w - 8)) + 'px';
    // F65 (owner 1/11): a popover that must be read whole (opts.fit: the day panel — a month of six weeks, then its
    // time fields) opens above the row when it fits there whole and not under it, instead of scrolling inside
    const whole = d.fit && h > below && h <= above;
    if (h <= below || ((below >= POP_MIN || below >= above) && !whole)) {
      d.dlg.style.top = (v.bottom + 4) + 'px';
      if (h > below) d.dlg.style.maxHeight = Math.max(below, 0) + 'px';
    } else {
      d.dlg.style.top = Math.max(8, v.top - 4 - h) + 'px';
      if (h > above) d.dlg.style.maxHeight = Math.max(above, 0) + 'px';
    }
  }
  const SAVES = '[data-act="save"],[data-act="confirm"]';
  function _btns(d, sending) {
    for (const b of d.dlg.querySelectorAll(SAVES)) b.disabled = true;
    if (!sending && !d.locked) {
      if (d.refresh) d.refresh();
      else for (const b of d.dlg.querySelectorAll(SAVES)) b.disabled = false;
    }
  }
  function _lock(d) { d.locked = true; for (const b of d.dlg.querySelectorAll(SAVES)) b.disabled = true; }
  // Called by each dialog after it drew its buttons: before day L, the preview strip and no save (Ε-6).
  function _gate(d) { if (_closed) { WN5Act.strip(d.msg, _closed); _lock(d); } }

  WN5Act.closeAll = function closeAll() { if (_cur) _close(_cur); };

  // After a confirmed 200 (or a request_reused found on the board): re-read the board, then say what the base
  // said — warnings as a strip, and «ενημερώθηκε … διεθνών» only when this act tells the international desk (Ε-3).
  // Owner 1/11: «Υπέρβαση Χπ … — αποθηκεύτηκε» stood above every save of a full truck and did not say whether it was a
  // problem. Over 33 is allowed (F49, a warning, never a refusal) and the truck's row already says it, in its red /
  // amber pallet figure, so after a save it is quiet: only on the row. Before a save (the two-step preview, the x/33
  // chips of Δ1 / «+») it is still said. Every other warning of the answer is shown as before.
  WN5Act.savedWarnings = (ws) => (Array.isArray(ws) ? ws.filter((w) => !(w && w.code === 'over_33')) : []);
  // Owner 3/11 («λιγότερα»): the forms of the board (Ανάθεση, «+», Αλλαγή οχήματος, Αλλαγή στον δρόμο, Νέο φορτίο)
  // say no stop text: side_time (093, an ΑΝΟΔΟΣ before the ΚΑΘΟΔΟΣ — the base keeps its trace in audit_log) and which
  // stop goes to which vehicle (072b seg_stop_moved / seg_stop_straddles, named by #id) stay out of their preview and
  // done line; the x/33 of a truck is its own red number there, never a line. The order forms keep savedWarnings.
  const FORM_QUIET = Object.freeze(['side_time', 'seg_stop_moved', 'seg_stop_straddles']);
  WN5Act.formWarnings = (ws) => WN5Act.savedWarnings(ws).filter((w) => !(w && FORM_QUIET.includes(w.code)));
  // Sotiris report 8/11 (item 7): the form closes at once, the board's re-read takes 2-4 s, and in that time the old
  // rows (the piece still «ΠΡΟΣ ΑΝΑΘΕΣΗ») stayed clickable — a second assign of the same piece. The board is held
  // (no clicks, rows faded) until the re-read lands or fails; #content carries the mark because paint() redraws
  // what is inside it.
  async function _heldReload() {
    const c = document.getElementById('content');
    if (c) { c.classList.add('wn5-reloading'); c.setAttribute('aria-busy', 'true'); }
    try { return !!(await WN5.reload('save')); }
    finally { if (c) { c.classList.remove('wn5-reloading'); c.removeAttribute('aria-busy'); } }
  }
  async function _afterSave(out, okText, opts) {
    opts = opts || {};
    let fresh = true;
    if (!opts.reloaded && typeof WN5 !== 'undefined') fresh = await _heldReload();
    // F50 (owner 31/10): the rows renumber per truck after a save, so the cycle just saved can land elsewhere on the
    // board — it is found again by its id and shown (scrolled into view, marked, flashed once), as the Weekly
    // International's focusRow. Only on a fresh board: on a stale one its place is the old one.
    // 124: a load that joined its truck's trip is on THAT trip now - its own row is gone from the board
    const rt = _id(out && out.joined && out.joined.rt_id) || _id(opts.rt) || _id(out && out.ids && out.ids.rt_id);
    if (fresh && rt && typeof WN5 !== 'undefined' && typeof WN5.focusRow === 'function') WN5.focusRow('rt:' + rt);
    const host = _boardHost();
    const ws = WN5Act.formWarnings(out && out.warnings);   // the board's own saves: the forms' rule (owner 3/11)
    if (host && ws.length) WN5Act.strip(host, ws);
    const intl = opts.intl && out && Array.isArray(out.notice_ids) && out.notice_ids.length ? ' · ενημερώθηκε και ο υπεύθυνος διεθνών' : '';
    // okText may read the answer (e.g. already:true of a cancel says «ήταν ήδη ακυρωμένη»)
    const said = typeof okText === 'function' ? okText(out || {}) : okText;
    // F11: the save is real even when the read after it failed — the toast says both (the board's strip says why)
    if (typeof toast === 'function') toast(said + intl + (fresh ? '' : ' · ο πίνακας δεν ανανεώθηκε — πάτα Ανανέωση'), fresh ? 'success' : 'warn');
    if (host && out && out.joined) _joinedStrip(host, out.joined);
    return fresh;
  }
  // 124 (owner 5/12, E2 «αυτόματα, και το λέει»): a load of the board given the truck of that day's other side went
  // into that truck's trip, in the same save (answer.joined = {rt_id, side, from_rt_id}). Said in words - the day and
  // the trip by plate and driver, never its code (owner 8/11) - with «Αναίρεση»: the side back to a trip of its own
  // with the same vehicle, as the assignment made before 124 (POST /plan/loads/unjoin), the board read again after it.
  function _joinedText(j) {
    const c = _cycle(_id(j.rt_id));
    const other = j.side === 'ANODOS' ? 'KATHODOS' : 'ANODOS';
    const ds = (c && Array.isArray(c.stops) ? c.stops : []).filter((s) => s.side === other)
      .map((s) => WN5L.athensDay(j.side === 'ANODOS' ? s.planned_to : s.planned_from)).filter(Boolean).sort();
    const d = j.side === 'ANODOS' ? ds[ds.length - 1] : ds[0];
    const day = d ? (typeof PlainRef !== 'undefined' && PlainRef.day ? PlainRef.day(d) : d) : '';
    const name = c ? _cycLabel(c) : '';
    return `Η ${j.side === 'ANODOS' ? 'άνοδος' : 'κάθοδος'} μπήκε στο δρομολόγιο${day ? ' της ' + day : ''}${name ? ' του ' + name : ''}`
      + ' · ένα δρομολόγιο, μία γραμμή μισθοδοσίας';
  }
  function _joinedStrip(host, j) {
    if (_id(j.rt_id) == null || (j.side !== 'ANODOS' && j.side !== 'KATHODOS')) return null;
    for (const old of host.querySelectorAll(':scope > .wn5-strip[data-kind="joined"]')) old.remove();
    const el = document.createElement('div');
    el.className = 'wn5-strip'; el.dataset.kind = 'joined'; el.setAttribute('role', 'status');
    const h = document.createElement('b'); h.className = 'wn5-strip-h'; h.textContent = STRIP_HEAD.joined;
    const t = document.createElement('span'); t.className = 'wn5-strip-t'; t.textContent = _joinedText(j);
    el.append(h, t);
    const b = _act(el, 'Αναίρεση', async () => {
      if (b.disabled) return;
      b.disabled = true;
      let out;
      try { out = await planFetch('POST', '/plan/loads/unjoin', { body: { rt_id: _id(j.rt_id), side: j.side } }); }
      catch (e) {
        if (e && e._sessionGone) { b.disabled = false; return; }   // signed in again, the same press works
        el.remove();
        // the refusal says the base was read again («ξαναδιαβάστηκε»): so is the board, held like a save's re-read (code
        // review xhigh 5/12), and it shows what the base holds now; the strip goes on the board's host after the repaint
        // (the old host may be gone with it)
        if (typeof WN5 !== 'undefined' && typeof WN5.reload === 'function') { try { await _heldReload(); } catch (_) { /* the strip still says why */ } }
        WN5Act.strip(_boardHost() || host, e);   // the Worker's words (board_unjoin, 503 before 124): the load stays in the trip
        return;
      }
      el.remove();
      await _afterSave(out, 'Αναιρέθηκε · το φορτίο είναι ξανά δικό του δρομολόγιο με το ίδιο φορτηγό', {});
    });
    b.setAttribute('data-act', 'unjoin');
    host.insertBefore(el, host.firstChild);
    return el;
  }

  // F50: the cycle a request names (a «+», an assign or a move to a cycle, a PATCH of one); a new cycle's id comes in
  // the answer (_afterSave reads ids.rt_id)
  function _reqRt(req) { return _id(req && req.body && req.body.target && req.body.target.rt_id) || _id((/^\/plan\/rt\/(\d+)/.exec((req && req.path) || '') || [])[1]); }
  // One send of a dialog. req = { method, path, body, requestId? }.
  // opts = { slot (PlanApi.slot of a creation), onReused (pred for WN5.findAfterReuse), intl }
  async function _send(d, req, okText, opts) {
    opts = opts || {};
    if (_closed) { _gate(d); return null; }
    if (d.askClose) { d.askClose = false; _dlgAsk(d, false); }   // a send takes back «πάτα ξανά Esc» (item 8)
    d.busy = true; _btns(d, true);
    let out;
    try {
      out = await planFetch(req.method, req.path, req.requestId ? { body: req.body, requestId: req.requestId } : { body: req.body });
    } catch (e) {
      d.busy = false;
      if (e && e._sessionGone) return null;
      if (e && e.kind === K().REUSED && opts.onReused && typeof WN5 !== 'undefined') {
        // request_reused = the FIRST press was saved and the answer carries no ids: the board says what was
        // saved, so read it before saying «αποθηκεύτηκε» (F2 note 6)
        const hit = await WN5.findAfterReuse(opts.onReused);
        if (hit) {
          if (opts.slot) opts.slot.confirm();
          _close(d);
          // F50 here too: the board was re-read by findAfterReuse; the cycle the request names is shown
          const rt0 = _reqRt(req);
          await _afterSave({ warnings: [], notice_ids: [] }, (typeof okText === 'function' ? okText({}) : okText) + ' (είχε ήδη σταλεί)', { reloaded: true, rt: rt0 });
          return hit;
        }
      }
      const el = WN5Act.strip(d.msg, _orderErr(e));
      const acc = _withAccept(req, e);
      // opts.current(): the request the form would send NOW. The offer is only for the values it was refused with:
      // a form changed since (a pick from a list outside the body, by the keyboard, leaves no trace in d.body) is
      // said, and the user presses «Αποθήκευση» again (code review high r2, 1/11)
      if (el && acc) _acceptBtn(el, () => {
        if (d.busy || d.closed) return;
        const now = typeof opts.current === 'function' ? _withAccept(opts.current(), e) : acc;
        if (!now || JSON.stringify(now.body) !== JSON.stringify(acc.body)) {
          WN5Act.strip(d.msg, _clientErr('form_changed', 'Η φόρμα άλλαξε μετά την άρνηση — πάτα «Αποθήκευση» για να ελεγχθεί ξανά'));
          return;
        }
        _send(d, acc, okText, opts);
      }, d.body);
      // A request_reused the board does not show (the record lies in another week, or the form was edited after a
      // plan_unknown): the SAME slot id would answer request_reused on every press — a dead end. The Worker's strip
      // says where to look; the save stays locked until the window closes (a new window = a new request_id).
      if (e && (e.kind === K().CLOSED || e.kind === K().REUSED || e.code === 'rt_changed')) _lock(d); else _btns(d, false);
      if (opts.onFail) { try { opts.onFail(e); } catch (e2) { _log(e2, 'WN5Act send onFail'); } }
      return null;
    }
    if (opts.slot) opts.slot.confirm();      // a new request_id only after a confirmed 200 (replayed included)
    const rt = _reqRt(req);
    if (typeof opts.keep === 'function') {
      // entry test 25/11 (finding 2): a window that stays for the next press (the «+» of a side). It stays busy (its
      // buttons off) while the board is read again, then opts.keep redraws it from the new board — never a line of
      // the old one pressed twice.
      // Only on a fresh board: a stale one still lists what was just added (code review high). Any way it does not
      // reopen, the window closes — never left busy, where Esc and a click outside are ignored.
      let fresh = false;
      try { fresh = await _afterSave(out, okText, { intl: opts.intl, rt }); }
      catch (e) { _log(e, 'WN5Act send keep reload'); }
      let again = false;
      if (fresh && !d.closed) { try { again = opts.keep(out) === true; } catch (e) { _log(e, 'WN5Act send keep'); } }
      if (!again) _close(d);
      return out;
    }
    _close(d);
    await _afterSave(out, okText, { intl: opts.intl, rt });
    return out;
  }

  // ═══ Two steps: dry run → list → confirm (S-82) ═══
  const DOC_KINDS = Object.freeze(['payroll_amount', 'costs', 'local_payroll', 'invoiced']);   // «Παραστατικά που υπάρχουν» (Δ5)
  // The grey box at the end of a token list (Figma H4 2125:7771, H6 2147:7768): the list is a promise only while
  // nothing changes (stale_confirm). Δ5 draws none, so a caller asks for it with spec.note = true.
  const TOKEN_NOTE = 'Αν αλλάξει κάτι στο μεταξύ, η λίστα ξαναβγαίνει.';
  const _unkCons = new Set();
  function _consHTML(dry, s, fieldVal) {
    const list = Array.isArray(dry && dry.consequences) ? dry.consequences : [];
    const li = (c) => {
      const l = WN5Lab.consequenceLine(c);
      if (l.unknown && !_unkCons.has(c && c.kind)) { _unkCons.add(c && c.kind); _log(new Error('wn5: unknown consequence ' + (c && c.kind)), 'WN5Act consequence'); }
      // the category word before the line, as Δ5 / H4 draw it («Μισθοδοσία · γραμμή μισθοδοσίας …»)
      const cat = c && Object.prototype.hasOwnProperty.call(WN5Lab.CATEGORY, c.kind) ? WN5Lab.CATEGORY[c.kind] + ' · ' : '';
      return '<li data-kind="' + _esc(c && c.kind) + '"' + (l.unknown ? ' data-unknown="1"' : '') + '>' + _esc(cat + l.text) + '</li>';
    };
    const docs = list.filter((c) => DOC_KINDS.includes(c && c.kind));
    const acts = list.filter((c) => !DOC_KINDS.includes(c && c.kind));
    // s.what: rows the screen adds to «Τι θα γίνει» from the board it holds, before the base's own (Δ5 2053:8081 —
    // plan_rt_clear sends only the documents, the cycle and its loads are on the board). No data-kind: they are
    // not consequences of the base.
    const what = typeof s.what === 'function' ? (s.what(list) || []) : [];
    let h = (s.intro || []).map((p) => '<p>' + _esc(p) + '</p>').join('');
    // Π2: the overlap the save accepts (or only says), amber, before the list it confirms
    if (s.warn) h += '<p class="wn5-why wn5-soft" data-busy>' + _esc(s.warn) + '</p>';
    if (docs.length) h += '<div class="wn5-cons-h">Παραστατικά που υπάρχουν</div><ul class="wn5-cons">' + docs.map(li).join('') + '</ul>';
    if (acts.length || what.length) h += '<div class="wn5-cons-h">Τι θα γίνει</div><ul class="wn5-cons">'
      + what.map((t) => '<li data-row="what">' + _esc(t) + '</li>').join('') + acts.map(li).join('') + '</ul>';
    if (!list.length && !what.length) h += '<p class="wn5-none">Καμία επίπτωση: δεν αλλάζει τίποτα άλλο.</p>';
    if (s.note === true) h += '<p class="wn5-tok">' + _esc(TOKEN_NOTE) + '</p>';
    if (s.field) h += '<label class="wn5-field"><span>' + _esc(s.field.label) + '</span><textarea data-field rows="2">' + _esc(fieldVal || '') + '</textarea></label>';
    return h;
  }
  let _ask = null;                       // { s, d, resolve, field }
  function _askDialog(dry, s) {
    return new Promise((resolve) => {
      if (!_ask || _ask.s !== s || _ask.d.closed) {
        const d = _dlg(s.kind, s.title, { ask: true, onClose: () => { if (_ask && _ask.d === d) { const r = _ask.resolve; _ask = null; if (r) r(null); } } });
        _ask = { s, d, resolve: null, field: '' };
        d.ft.innerHTML = '<button type="button" class="wi4-btn" data-act="cancel">Άκυρο</button>'
          + '<button type="button" class="wi4-btn pri' + (s.danger ? ' wn5-danger' : '') + '" data-act="confirm">' + _esc(s.verb) + '</button>';
        d.refresh = () => {
          const c = d.dlg.querySelector('[data-act="confirm"]');
          const empty = !!s.field && !(_ask && _ask.field.trim());
          if (c) c.disabled = d.locked || d.busy || empty;
          _why(d.ft.querySelector('[data-act="cancel"]'), 'beforebegin', empty ? 'Λείπει: ' + s.field.label.replace(/\s*\*$/, '').toLowerCase() : null);
        };
        d.dlg.addEventListener('click', (ev) => {
          const b = ev.target.closest('[data-act]');
          if (!b || b.disabled) return;
          if (b.dataset.act === 'cancel') { if (!d.busy) _close(d); return; }
          if (b.dataset.act !== 'confirm' || !_ask || _ask.d !== d || !_ask.resolve) return;
          const r = _ask.resolve; _ask.resolve = null;
          WN5Act.strip(d.msg, null);
          d.busy = true; _btns(d, true);
          r({ extra: s.field ? { [s.field.key]: _ask.field.trim() } : {} });
        });
        d.dlg.addEventListener('input', (ev) => { if (ev.target.matches('[data-field]')) { _ask.field = ev.target.value; d.refresh(); } });
      }
      _ask.resolve = resolve;
      const d = _ask.d;
      d.busy = false;
      d.body.innerHTML = _consHTML(dry, s, _ask.field);
      _gate(d);
      d.refresh();
      const f = d.dlg.querySelector('[data-field]') || d.dlg.querySelector('[data-act="confirm"]');
      if (f && !f.disabled) f.focus();
    });
  }
  WN5Act._ui = {
    ask: _askDialog,
    // a failure: inside the open two-step dialog, else on the caller's host, else on the board
    fail(s, e) {
      e = _orderErr(e);
      // 086: the same two steps again with accept_busy. The caller's own continuation is gone (its twoStep returned):
      // its dialog (a picker, the ask) closes here, a failure of the re-run is said on the board, and the board is
      // re-read and said with the caller's own words (s.okText) when it saves
      const acc = _withAccept(s, e);
      const accept = acc ? () => {
        WN5Act.closeAll();
        if (_ask && !_ask.d.closed) _close(_ask.d);
        WN5Act.twoStep(Object.assign({}, s, { body: acc.body, host: null }))
          .then((out) => { if (out) _afterSave(out, s.okText || 'Αποθηκεύτηκε', { intl: !!s.intl, rt: _reqRt(acc) }); });
      } : null;
      if (_ask && !_ask.d.closed) {
        _ask.d.busy = false;
        const el = WN5Act.strip(_ask.d.msg, e);
        if (el && accept) _acceptBtn(el, accept, null);
        if (e && e.kind === K().CLOSED) _lock(_ask.d); else _ask.d.refresh();
        return;
      }
      // a host that left the page (its dialog closed) says nothing to anyone: the board's host then (principle 1)
      const el = WN5Act.strip(s && s.host && s.host.isConnected ? s.host : _boardHost(), e);
      if (el && accept) _acceptBtn(el, accept, null);
    },
    done() { if (_ask) _close(_ask.d); },
  };

  WN5Act.twoStep = async function twoStep(spec) {
    const s = Object.assign({ kind: 'confirm', verb: 'Επιβεβαίωση', danger: false }, spec);
    const ui = WN5Act._ui;
    // a fresh copy each time: planFetch adds dry_run / confirm_token to what it is given
    const dryRun = () => planFetch(s.method, s.path, { body: _copy(s.body), dry: true });
    let dry;
    try { dry = await dryRun(); } catch (e) { ui.fail(s, e); return null; }
    let opened = false;
    for (;;) {
      const list = Array.isArray(dry.consequences) ? dry.consequences : [];
      let extra = {};
      // s.ask: the dialog opens even when the base sends no list, because the screen has rows of its own to say
      // first (H6 2147:7746: «σβήνονται και τα n τμήματα» — plan_rt_clear lists no segment)
      if (opened || s.field || s.ask || dry.needs_confirm === true || list.length > 0) {
        opened = true;
        const ans = await ui.ask(dry, s);
        if (!ans) return null;
        extra = ans.extra || {};
      } else if (_closed) {
        ui.fail(s, _closed);                 // Ε-6: the execution would only be a second 409
        return null;
      }
      // the SAME body as the dry run, plus what the dialog asked for and the token (decision 7)
      const body = Object.assign(_copy(s.body), extra, { confirm_token: dry.confirm_token });
      try {
        const out = await planFetch(s.method, s.path, { body });
        if (opened) ui.done();
        return out;
      } catch (e) {
        ui.fail(s, e);
        if (e && (e.kind === K().NEED_TOKEN || e.kind === K().STALE)) {
          // the list changed (or was never seen): a new dry run, the new list, its token
          try { dry = await dryRun(); } catch (e2) { ui.fail(s, e2); if (!opened) return null; }
          opened = true;
          continue;
        }
        if (!opened) return null;
        // the dialog stays open with the strip; nothing is sent again until the user presses again
      }
    }
  };

  // ═══ The board root: one delegated click listener per painted root ═══
  const DRAG = { pid: null, over: null };   // F32: the load being dragged (survives a repaint of the root)
  WN5Act.bind = function bind(root) {
    if (!root || root._wn5Bound) return;
    root._wn5Bound = true;
    root.addEventListener('click', (ev) => {
      if (!_live()) return;
      const el = ev.target.closest('[data-act]');
      if (!el || !root.contains(el)) return;
      const fn = ACTS[el.getAttribute('data-act')];
      if (!fn) return;                     // a data-act of another file (T5/T7) keeps its own handler
      ev.preventDefault(); ev.stopPropagation();
      try { fn(el, ev); } catch (e) { _log(e, 'WN5Act ' + el.getAttribute('data-act')); }
    });
    // F32 (owner 28/10, real-user test): a ΠΡΟΣ ΑΝΑΘΕΣΗ row dragged onto a cycle row did nothing (text got selected,
    // no message: the v5 board had no drag). Now the drop opens THAT cycle's «+» on the load's side with its line
    // marked: one press «Πρόσθεσε» puts it there. A drop never writes by itself — the Veroia window and the warnings
    // (stop_order, another day, capacity) are said first, as on every other way in (principle 1).
    // the drag lives in DRAG (outside this root): the root is rebuilt on every paint, and a repaint during a drag (a
    // reload) must not leave the drop on the new root with nothing to drop (code review)
    const mark = (row) => { if (DRAG.over === row) return; if (DRAG.over) DRAG.over.classList.remove('wn5-drop'); DRAG.over = row; if (row) row.classList.add('wn5-drop'); };
    root.addEventListener('dragstart', (ev) => {
      // a local pickup of «ΤΟΠΙΚΑ» (owner 9/12) is dragged onto a truck's row as its waiting row was
      const row = ev.target && ev.target.closest ? ev.target.closest('.wn5-row[data-piece][draggable="true"], .wn5-loc-pick[data-piece][draggable="true"]') : null;
      if (!row || !_live()) return;
      DRAG.pid = _id(row.dataset.piece);
      try { ev.dataTransfer.setData('text/plain', 'wn5-piece:' + DRAG.pid); ev.dataTransfer.effectAllowed = 'move'; } catch (_) { /* the drop reads DRAG.pid */ }
    });
    root.addEventListener('dragover', (ev) => {
      if (DRAG.pid == null) return;
      const row = ev.target.closest ? ev.target.closest('.wn5-row[data-rt]') : null;
      mark(row);
      if (row) { ev.preventDefault(); try { ev.dataTransfer.dropEffect = 'move'; } catch (_) { /* cosmetic */ } }
    });
    root.addEventListener('dragleave', (ev) => { if (DRAG.over && !DRAG.over.contains(ev.relatedTarget)) mark(null); });
    // dragend fires on the source row; once a repaint detached it, it never reaches a root — the next dragstart resets
    root.addEventListener('dragend', () => { DRAG.pid = null; mark(null); });
    root.addEventListener('drop', (ev) => {
      const pid = DRAG.pid, row = ev.target.closest ? ev.target.closest('.wn5-row[data-rt]') : null;
      DRAG.pid = null; mark(null);
      if (pid == null || !row || !_live()) return;
      ev.preventDefault();
      const it = _item(pid);
      if (!it) { WN5Act.strip(_boardHost(), _clientErr('piece_missing', 'Η παράδοση δεν είναι πια στο board — ανανέωσε')); return; }
      const side = _sideFor(it);
      WN5Act.plus(_id(row.dataset.rt), side, row.querySelector('.wn5-plus[data-side="' + side + '"]') || row, { focus: pid });
    });
    // owner 31/10 (pack 2): a point's right-click menu (delete) and the drag of a point to another truck or day
    if (typeof WN5Edit !== 'undefined') WN5Edit.bind(root);
  };

  Object.assign(KIT, { expectOf: _expectOf, withExpect: _withExpect });
  Object.assign(KIT, { esc: _esc, log: _log, copy: _copy, state: _state, dlg: _dlg, close: _close, place: _place,
    lock: _lock, btns: _btns, gate: _gate, send: _send, afterSave: _afterSave, boardHost: _boardHost, closedErr: _closedErr });

  // ═══ T12 · Athens time, the board snapshot, the stops of an assignment ═══
  // Display and request times are Europe/Athens wall times (the board sends ISO with offset; days are Athens days,
  // computed by the server). A request time is built from a day + a typed HH:MM with the offset of THAT day, never
  // from the clock (rule 4).
  const _TZ = 'Europe/Athens';
  let _fmt = null;
  function _parts(iso) {
    if (!iso) return null;
    const d = new Date(iso);
    if (isNaN(d.getTime())) return null;
    if (!_fmt) _fmt = new Intl.DateTimeFormat('en-GB', { timeZone: _TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const p = {};
    for (const x of _fmt.formatToParts(d)) p[x.type] = x.value;
    return { ymd: p.year + '-' + p.month + '-' + p.day, hm: (p.hour === '24' ? '00' : p.hour) + ':' + p.minute };
  }
  const _hm = (iso) => { const p = _parts(iso); return p ? p.hm : '—'; };
  // F1 (owner 28/10): a window of the whole Athens day (00:00–23:59, the forms' and Δ1's default for a point entered
  // without one) reads «όλη η ημέρα», never an hour someone agreed — ONE rule, WN5L.allDay (core/wn5-logic.js)
  const _allDay = (a, b) => typeof WN5L !== 'undefined' && typeof WN5L.allDay === 'function' && WN5L.allDay(a, b);
  // F64: the board's one text rule (WN5L.winText): one minute «στις 08:00», the day's last minute «ως 23:59»
  const _hmw = (a, b) => (WN5L.winText(_hm(a), _hm(b), _allDay(a, b)) || _hm(a) + '–' + _hm(b));
  const _ymdOf = (iso) => { const p = _parts(iso); return p ? p.ymd : null; };
  const DOW = ['Κυρ', 'Δευ', 'Τρί', 'Τετ', 'Πέμ', 'Παρ', 'Σάβ'];
  // typed in capitals (never text-transform: the tonos stays in some browsers)
  const DOW_GEN = ['ΤΗΣ ΚΥΡΙΑΚΗΣ', 'ΤΗΣ ΔΕΥΤΕΡΑΣ', 'ΤΗΣ ΤΡΙΤΗΣ', 'ΤΗΣ ΤΕΤΑΡΤΗΣ', 'ΤΗΣ ΠΕΜΠΤΗΣ', 'ΤΗΣ ΠΑΡΑΣΚΕΥΗΣ', 'ΤΟΥ ΣΑΒΒΑΤΟΥ'];
  const _dow = (ymd) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
  const _dm = (ymd) => (ymd ? ymd.slice(8, 10) + '/' + ymd.slice(5, 7) : '—');
  const _dayShort = (ymd) => (ymd ? DOW[_dow(ymd)] + ' ' + _dm(ymd) : '—');
  const _addDays = (ymd, n) => { const [y, m, d] = ymd.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
  // the Athens offset of a wall time on a day ('+03:00' in summer, '+02:00' in winter)
  function _offset(ymd, hm) {
    const [y, m, d] = ymd.split('-').map(Number);
    const [h, mi] = hm.split(':').map(Number);
    const guess = Date.UTC(y, m - 1, d, h, mi);
    const p = _parts(new Date(guess).toISOString());
    const [py, pm, pd] = p.ymd.split('-').map(Number);
    const [ph, pmi] = p.hm.split(':').map(Number);
    const off = Math.round((Date.UTC(py, pm - 1, pd, ph, pmi) - guess) / 60000);
    const a = Math.abs(off);
    return (off >= 0 ? '+' : '-') + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0');
  }
  const _iso = (ymd, hm) => ymd + 'T' + hm + ':00' + _offset(ymd, hm);
  // a window that ends at or before it starts ends the next day (a 22:00–06:00 arrival)
  // F64 (live 31/10, VS 644): the same hour twice is «at 08:00», that day — it read as 24 h to the next day and moved
  // the truck. The base wants planned_to > planned_from (071 rt_stops_win): it is the minute that starts there (23:59:
  // the minute that ends there). An end before the start still crosses midnight (a night window).
  const _hmMin = (hm) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
  const _minHm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const _win = (ymd, from, to) => {
    if (to === from) { const m = _hmMin(from); return m < 1439 ? [_iso(ymd, from), _iso(ymd, _minHm(m + 1))] : [_iso(ymd, _minHm(m - 1)), _iso(ymd, to)]; }
    return [_iso(ymd, from), _iso(to < from ? _addDays(ymd, 1) : ymd, to)];
  };
  // «0730», «7:30» → «07:30»; anything else → '' (the same reading as wi4_actions _hhmm)
  function _hhmm(v) {
    let s = String(v || '').trim();
    if (/^\d{4}$/.test(s)) s = s.slice(0, 2) + ':' + s.slice(2);
    else if (/^\d:\d{2}$/.test(s)) s = '0' + s;
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(s) ? s : '';
  }
  const _t = (x) => (typeof x === 'string' && /^\d{2}:\d{2}$/.test(x) ? x : _hm(x));      // model times: HH:MM or ISO
  // F1/F4 (owner 28/10, 080): pallets not known yet (null) read «;», a sum with unknowns «12+;» (WN5L.palText), never 0
  const _pal = (n) => (n == null ? ';' : String(Math.round(Number(n) * 10) / 10).replace('.', ','));
  const _sum = (a) => a.reduce((s, x) => s + (typeof x === 'number' && isFinite(x) ? x : 0), 0);
  const _unkN = (a) => a.filter((x) => x == null).length;   // how many of these pallets are not known yet
  const _palU = (n, unk) => WN5L.palText(n, unk);
  const _clientErr = (code, message) => ({ kind: 'client', code, message });
  const _id = (v) => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? n : null; };
  const _norm = (s) => (typeof fhSearchNorm === 'function' ? fhSearchNorm(s) : String(s || '').toLowerCase());

  const _cycles = () => { const b = _state().board; return b && Array.isArray(b.cycles) ? b.cycles : []; };
  const _cycle = (rtId) => _cycles().find((c) => c.rt_id === rtId) || null;
  function _allItems() {
    const b = _state().board || {};
    return [...(b.waiting || []).map((x) => Object.assign({ at_hub: false }, x)), ...(b.hub || []).map((x) => Object.assign({ at_hub: true }, x))];
  }
  const _item = (pieceId) => _allItems().find((x) => x.piece_id === pieceId) || null;
  // a group goes whole: plan_put_group takes every waiting piece of the order, the ones at the hub too (072:860)
  const _groupItems = (g) => _allItems().filter((x) => (g.order_id != null ? x.order_id === g.order_id : x.nat_order_id === g.nat_order_id));
  // Owner 8/12: a piece sent to the load board is that board's work (WN5L.onBoard, the one rule the board's rows use
  // too): the «+» lists and the order a row assigns leave it out. _allItems keeps it, so _item and the order card
  // still know it. Without WN5L nothing is hidden (shown twice beats lost).
  const _onBoard = (x) => typeof WN5L !== 'undefined' && typeof WN5L.onBoard === 'function' && WN5L.onBoard(x);
  const _offBoard = (list) => list.filter((x) => !_onBoard(x));
  function _row(rtId) {
    const m = _state().model;
    for (const d of (m && m.days) || []) for (const r of d.rows || []) if (r.rtId === rtId) return r;
    return null;
  }
  // The cycles that LOAD on a day (their ΚΑΘΟΔΟΣ day, else their ΑΝΟΔΟΣ one; one earlier / later than the week counts
  // on its first / last day), in board order. Not the board's day section: since owner 8/11 a ΚΑΘΟΔΟΣ row stands on its
  // DELIVERY day, and «ΚΥΚΛΟΙ ΤΗΣ ΔΕΥΤΕΡΑΣ» of «Μεταφορά σε…» would then lose the trucks loading Monday for Tuesday.
  function _dayRows(ymd) {
    const m = _state().model;
    if (!m || !Array.isArray(m.days) || !m.days.length) return [];
    const first = m.days[0].date, last = m.days[m.days.length - 1].date;
    const out = [];
    for (const d of m.days) for (const r of d.rows || []) {
      if (r.kind !== 'cycle' || r.rtId == null) continue;
      const k0 = WN5L.loadDayOf(r);
      const k = !k0 || k0 < first ? first : k0 > last ? last : k0;
      if (k === ymd) out.push(r);
    }
    return out;
  }
  // the hub's location id: the Veroia stop the model names, else the catalogue (PlanIds.hub)
  function _hubId() {
    const m = _state().model;
    for (const d of (m && m.days) || []) for (const r of d.rows || []) for (const sd of [r.kath, r.anod]) {
      if (sd && sd.veroia && sd.veroia.stopId != null) {
        const c = _cycle(r.rtId);
        const s = c && (c.stops || []).find((x) => x.stop_id === sd.veroia.stopId);
        if (s) return s.location_id;
      }
    }
    return typeof PlanIds !== 'undefined' ? PlanIds.hub() : null;
  }
  // the board's own rule (WN5L.waitSide: the hub ends, then 075's direction), so the window never assigns the other side
  const _sideFor = (it) => WN5L.waitSide(it, _hubId());
  // F27: a VS piece's Veroia day through VsDates.vsNatDates (core/vs-dates.js), the one copy of the Veroia-day rule:
  // the cross-dock as it is, the owner's ±1 only when it is empty (est). Its cross-dock here is nat_ready_day of an
  // import / nat_due_day of an export (071 v_shipments), else the day of a known window at Veroia (Ε-26). null for a
  // national or stock; VsDates missing is logged, never a silent fallback.
  function _vsHubDay(it) {
    const imp = !!it && it.kind === 'vs_import';
    if (!it || it.is_stock || (!imp && it.kind !== 'vs_export')) return null;
    if (typeof VsDates === 'undefined') { _log(new Error('wn5: VsDates missing (core/vs-dates.js)'), 'WN5Act vsHubDay'); return null; }
    const cd = (imp ? it.nat_ready_day : it.nat_due_day) || _ymdOf(imp ? it.load_from : it.deliver_from) || null;
    const r = VsDates.vsNatDates(imp ? 'Import' : 'Export', it.nat_ready_day, it.nat_due_day, cd);
    return r && r.hub ? { day: r.hub, est: !cd } : null;
  }
  // F33 (owner 28/10): a national whose own end IS Veroia arrives there on its due day, else on its loading day — on
  // or after its loading, never before. «+» put the arrival of #92 (Volos → Veroia, loading Thu 29/10) on its cycle's
  // Wed 28/10, before the cycle's ΚΑΘΟΔΟΣ, and the base refused it (stop_order). est = no due day: the loading day is
  // the default, said «εκτίμηση». null for a VS (_vsHubDay), stock, a national picked up at Veroia (its nat_ready_day
  // is its supplier's day) and a to_hub drop (Veroia is not its end).
  function _natHubDay(it, hub) {
    if (!it || it.kind !== 'national' || it.is_stock || hub == null || it.nat_to_location_id !== hub) return null;
    const load = _ymdOf(it.load_from) || it.nat_ready_day || null, due = it.nat_due_day || null;
    const day = due && (!load || due >= load) ? due : load;
    return day ? { day, est: day !== due } : null;
  }
  // a stop's day by the board's rule (wn5-logic _point): its stop_day, else the Athens day of planned_to
  const _stopDay = (s) => (s ? s.stop_day || _ymdOf(s.planned_to) : null);
  // what a piece needs on the target side (plan_h_put): a stop at its position (pickup) and at its national end
  // (drop, or Veroia with to_hub). null place = the board did not send it (hub[] of 072, Ε-26).
  function _needs(it, toHub, hub) {
    const pick = it.at_hub ? hub : (it.position_location_id == null ? null : it.position_location_id);
    const drop = toHub ? hub : (it.nat_to_location_id == null ? null : it.nat_to_location_id);
    // day / key: a stop with no window of its own (every VS bridge: order_stops hold dates only, 074a) is placed on
    // ITS day — the loading on nat_ready_day, the delivery on nat_due_day — with the window the user gives (B1, 28/10)
    const dLoad = it.nat_ready_day || null, dDrop = it.nat_due_day || it.nat_ready_day || null;
    // hubDay (F27): a VS's Veroia day (_vsHubDay; hubEst = the ±1 estimate, named «εκτίμηση»); F33: a national's
    // arrival at Veroia, its own end (_natHubDay), on its drop only. None for stock (its parent's day) nor for a
    // national picked up at Veroia: the dialog's day stays for those.
    const vh = _vsHubDay(it), hubDay = vh ? vh.day : null, hubEst = !!(vh && vh.est);
    const nh = vh ? null : _natHubDay(it, hub);
    return [
      { loc: pick, from: it.load_from || null, to: it.load_to || null, hub: pick != null && pick === hub, role: 'load', day: dLoad, key: 'load:' + pick, hubDay, hubEst },
      { loc: drop, from: it.deliver_from || null, to: it.deliver_to || null, hub: drop != null && drop === hub, role: 'drop', day: dDrop, key: 'drop:' + drop,
        hubDay: nh ? nh.day : hubDay, hubEst: nh ? nh.est : hubEst, pickLoc: pick },
    ];
  }
  // B1 (live 28/10): 072 refuses a new stop without planned_from / planned_to (decision 4: the base invents no hour),
  // and a VS bridge has no window on the board. A window-less stop takes the window the user gave (typed[n.key]), and
  // until then the whole of its day, 00:00–23:59 — always shown where it is used (Δ1 fields, «+» line, split badge),
  // never a silent hour. null = the stop's day is not known either (then it stays «window» missing).
  const DAY_WIN = Object.freeze({ from: '00:00', to: '23:59' });
  function _dayWin(n, typed) {
    const v = (typed && typed[n.key]) || DAY_WIN;
    const f = _hhmm(v.from), t = _hhmm(v.to);
    return n && n.day && f && t ? _win(n.day, f, t) : null;
  }
  // F27 (owner 28/10): a typed Veroia window is written on a VS piece's OWN Veroia day (hubDay of _needs: its
  // cross_dock_date), never on the dialog's day: that is the row's day in Δ1 (an export's PICKUP day), the cycle's in
  // «+», the panel's earliest in «Σε φορτηγό ▾», and wrote VS 617 (cross-dock Fri 30/10) on Thu 29/10. F33: so is a national
  // ending at Veroia (_natHubDay). A national picked up at Veroia, a stock remainder and a moved piece (_moveParts: its window comes from the source stop) carry no hubDay: [] → the
  // caller's day stays.
  const _hubDays = (needs) => [...new Set((needs || []).filter((n) => n.hub && n.hubDay).map((n) => n.hubDay))].sort();
  // «(εκτίμηση)» after a Veroia day that came from the empty-cross-dock rule, never a bare estimated day (principle 1);
  // only when that day IS an estimate — a real cross-dock day an estimated sibling lands on stays unmarked
  const _hubEst = (needs, day) => ((needs || []).some((n) => n.hub && n.hubDay === day && n.hubEst) && !(needs || []).some((n) => n.hub && n.hubDay === day && !n.hubEst) ? ' (εκτίμηση)' : '');
  const _hubDayText = (needs, day) => _dayShort(day) + _hubEst(needs, day);
  // One Veroia stop per side (decision 6) holds one day. Pieces with two Veroia days have no right one: null, and the
  // save stays off with the days named (_lackText) — 0 such orders live on 28/10, so this blocks nothing real.
  function _hubDayOf(needs, fallback) {
    const ds = _hubDays(needs);
    return ds.length === 1 ? ds[0] : ds.length ? null : fallback || null;
  }
  // One stop per place per side (decision 6): a live stop of the target on that side is named by stop_id; any other
  // place becomes a new stop with its pieces' window (the earliest start, the latest end of the pieces there); a NEW
  // Veroia stop takes the window the user typed (Ε-5: the base invents no hour, and neither does the screen).
  // Never seq (decision 5), never one stop_id twice. missing: 'place' | 'window' | 'hub'; lack: the needs behind them,
  // so a disabled save can name the stop it waits for (owner 28/10).
  // F64: a piece window stored as one instant (a deadline «ως 23:59») would be a stop whose end is its start (071
  // rt_stops_win refuses it): the minute that ends there at 23:59, else the minute that starts there — _win's rule
  function _ownWin(from, to) {
    const a = Date.parse(from), b = Date.parse(to);
    if (!(Number.isFinite(a) && Number.isFinite(b)) || b !== a) return { planned_from: from, planned_to: to };
    return _hm(to) === DAY_WIN.to ? { planned_from: new Date(b - 60000).toISOString(), planned_to: to } : { planned_from: from, planned_to: new Date(a + 60000).toISOString() };
  }
  // the day the piece of a delivery need is picked up on this request: its pickup stop of the request (a new one, or a
  // live one of the cycle by stop_id). null = not known (no pickup place, or the pickup is on the other side).
  function _pickDayOf(n, seen, cyc, side) {
    if (n.pickLoc == null) return null;
    const p = seen.get(n.pickLoc);
    if (!p) return null;
    if (p.planned_from) return _ymdOf(p.planned_from);
    const ex = p.stop_id != null && cyc ? (cyc.stops || []).find((s) => s.stop_id === p.stop_id && s.side === side) : null;
    return ex ? (ex.stop_day || _ymdOf(ex.planned_from)) : null;
  }
  function _stopsFor(needs, cyc, side, hubWin, winOf) {
    const out = [], seen = new Map(), miss = new Set(), lack = [], hubNew = [], late = [];
    for (const n of needs) {
      if (n.loc == null) { miss.add('place'); lack.push(n); continue; }
      const prev = seen.get(n.loc);
      if (prev) {
        if (prev.location_id != null && !n.hub && n.from && n.to) {
          if (new Date(n.from) < new Date(prev.planned_from)) prev.planned_from = n.from;
          if (new Date(n.to) > new Date(prev.planned_to)) prev.planned_to = n.to;
        }
        continue;
      }
      const ex = cyc && (cyc.stops || []).find((s) => s.side === side && s.location_id === n.loc);
      let st;
      if (ex) st = { ref: 's' + ex.stop_id, stop_id: ex.stop_id };
      else if (n.hub) {
        // a moved piece brings its Veroia window from the source stop (072:1208-1215: places and windows of the
        // source); only a load that never had one waits for the typed window
        const w = hubWin || (n.own && n.from && n.to ? [n.from, n.to] : null);
        if (!w) { miss.add('hub'); lack.push(n); continue; }
        st = { ref: 'n' + n.loc, location_id: n.loc, side, planned_from: w[0], planned_to: w[1] };
        hubNew.push(st);
      }
      else if (!n.from || !n.to) {
        // Sotiris report 8/11 (item 1): a delivery with no window of its own goes on its day (nat_due_day: the day of
        // the international's delivery stop). A VS piece that waited at Veroia past that day (internationals 553/554/555, due
        // 27/10, left 28/10–3/11) was sent «picked up at Veroia 28/10, delivered 27/10» and the base refused it rightly
        // (093 stop_order: a delivery before its own loading). The delivery goes on its loading day at the earliest —
        // the day the truck takes it, said on the form (lateFrom) — and the international is not touched: editing it
        // to unblock the board moved its cross-dock too (028 order_dates_follow) and unplanned its national legs.
        const pd = n.role === 'drop' ? _pickDayOf(n, seen, cyc, side) : null;
        const nn = pd && n.day && pd > n.day ? Object.assign({}, n, { day: pd, lateFrom: n.day }) : n;
        const w = typeof winOf === 'function' ? winOf(nn) : null;
        if (!w) { miss.add('window'); lack.push(n); continue; }
        st = { ref: 'n' + n.loc, location_id: n.loc, side, planned_from: w[0], planned_to: w[1] };
        // screen only, never in the stop sent to the base (its stops take the 072 keys alone)
        if (nn.lateFrom) late.push({ loc: n.loc, due: nn.lateFrom, day: pd });
      }
      else st = Object.assign({ ref: 'n' + n.loc, location_id: n.loc, side }, _ownWin(n.from, n.to));
      seen.set(n.loc, st);
      out.push(st);
    }
    // Owner 1/11 (one Veroia default, «όλη η ημέρα»): a NEW Veroia arrival of the whole day on ΑΝΟΔΟΣ starts when that
    // day's last pickup ends — the request's own and the cycle's. The base orders a side by planned_from (072
    // plan_h_reseq) and refuses an arrival before its own pickup (leg_order): from 00:00 Veroia would come first. The
    // order form's rule (F66) and a new point's (wn5_edit putNew). A pickup of the whole day too (ends 23:59) leaves it
    // as it is: the same start, and the request's order keeps the pickup first (board rig f32).
    if (side === 'ANODOS') for (const h of hubNew) {
      if (!WN5L.allDay(h.planned_from, h.planned_to)) continue;
      const day = _ymdOf(h.planned_from);
      const ends = out.filter((x) => x !== h && x.planned_to).map((x) => x.planned_to)
        .concat(((cyc && cyc.stops) || []).filter((x) => x.side === side && x.location_id !== h.location_id).map((x) => x.planned_to))
        .filter((t) => t && _ymdOf(t) === day).map((t) => Date.parse(t)).filter((t) => Number.isFinite(t) && t < Date.parse(h.planned_to));
      const last = ends.length ? Math.max(...ends) : null;
      // written at the day's Athens offset, as every other stop of the request (_iso)
      if (last != null && last > Date.parse(h.planned_from)) h.planned_from = _iso(day, _hm(new Date(last).toISOString()));
    }
    return { stops: out, missing: [...miss], lack, late };
  }
  function _cycText(c, r) {
    const t = r && r.tiles && r.tiles[0];
    const par = c.trip_type === 'PARTNER';
    return { cls: par ? 'par' : (c.truck_id != null ? 'own' : 'un'),
      l1: t && t.line1 ? t.line1 : (par ? (c.partner || '—') : ([c.truck, c.trailer].filter(Boolean).join(' · ') || 'ΠΡΟΣ ΑΝΑΘΕΣΗ')),
      l2: t && t.line2 ? t.line2 : (par ? '' : (c.driver || '')) };
  }
  // Sotiris report 8/11 (item 12), owner rule 31/10: a trip in a message or a title is named by who drives it (plate ·
  // driver, or the partner; «ΠΡΟΣ ΑΝΑΘΕΣΗ» without one) — never by its RT code
  const _cycLabel = (c) => { const x = _cycText(c || {}); return [x.l1, x.l2].filter(Boolean).join(' · '); };
  // 127: one side of a cycle as a LOAD, the way an order is named (PlainRef.order, owner 8/11): its clients, the first
  // loading place → the last unloading place, the day of the first loading. Null when that side loads nothing.
  function _loadLabel(c, side) {
    if (!c || typeof PlainRef === 'undefined') return null;
    const ss = (c.stops || []).filter((s) => s.side === side);
    const ld = ss.filter((s) => (s.legs || []).some((l) => l.act === 'load'));
    const ul = ss.filter((s) => (s.legs || []).some((l) => l.act === 'unload'));
    if (!ld.length) return null;
    const cl = [...new Set(ld.flatMap((s) => (s.legs || []).filter((l) => l.act === 'load').map((l) => l.client)).filter(Boolean))];
    return PlainRef.order({ client: cl.join(' / '), from: ld[0].location, to: ul.length ? ul[ul.length - 1].location : null,
      day: _ymdOf(ld[0].planned_from) }) || null;
  }
  // the labels of the Worker's codes name a trip through the board on screen (core/wn5-labels.js setNamer)
  try {
    if (typeof WN5Lab !== 'undefined' && typeof WN5Lab.setNamer === 'function') {
      WN5Lab.setNamer((id, code) => { const c = _cycles().find((x) => (id != null && x.rt_id === id) || (code && x.code === code)); return c ? _cycLabel(c) : null; });
    }
    // 127 (owner 6/12): a load of the board named as an order («ΦΑΓΕ, Larisa → Veroia · Πέμ 10/12»), for «Τοπικό» off
    if (typeof WN5Lab !== 'undefined' && typeof WN5Lab.setLoadNamer === 'function') {
      WN5Lab.setLoadNamer((id, side) => _loadLabel(_cycles().find((x) => x.rt_id === id), side));
    }
  } catch (e) { _log(e, 'WN5Act namer'); }
  // an own vehicle's plates in DM Mono like the board's ΑΝΑΘΕΣΗ cell (.wi4-plate, Figma Δ1), never the body font
  const _boxHTML = (x) => '<div class="wi4-box ' + x.cls + '"><span class="wi4-l1' + (x.cls === 'own' ? ' wi4-plate' : '') + '">' + _esc(x.l1) + '</span>' + (x.l2 ? '<span class="wi4-l2">' + _esc(x.l2) + '</span>' : '') + '</div>';
  const _sideOfRow = (r, side) => (r ? (side === 'ANODOS' ? r.anod : r.kath) : null);
  const _sidePal = (r, side) => { const sd = _sideOfRow(r, side); return sd && typeof sd.pallets === 'number' ? sd.pallets : 0; };
  const _sideUnk = (r, side) => { const sd = _sideOfRow(r, side); return (sd && sd.palUnknown) || 0; };
  // F1: a Veroia window of the whole day (WN5L model: allDay) reads «όλη η ημέρα», never 00:00–23:59
  const _veroiaOf = (r, side) => { const sd = _sideOfRow(r, side); return sd && sd.veroia ? (sd.veroia.allDay ? 'όλη η ημέρα' : _t(sd.veroia.from) + '–' + _t(sd.veroia.to)) : null; };
  // over capacity is a warning, never a refusal (Δ1, Ε-17: the sum of the side's loadings, like 072 over_33)
  // unk: pieces whose pallets are not known yet — the x/33 is then a floor, said «n+;/33» with its title (F1/F4)
  const _capHTML = (n, tail, unk) => '<span class="wn5-cap' + (n > 33 ? ' over' : '') + '"' + (unk ? ' title="παλέτες άγνωστες σε ' + unk + (unk === 1 ? ' φορτίο' : ' φορτία') + '"' : '') + '>→ '
    + _palU(n, unk) + '/33' + (n > 33 ? ' · υπέρβαση ' + _pal(n - 33) : '') + (tail || '') + '</span>';
  const _optsHTML = (list, cur) => list.filter((x) => x.active).map((x) => '<option value="' + x.id + '"' + (x.id === cur ? ' selected' : '') + '>' + _esc(x.label) + '</option>').join('');
  // trucks with no cycle over that day; a cycle that ENDS that day frees its truck from its end time (display only:
  // the DB refuses a real overlap with truck_busy)
  function _freeTrucks(day, exceptTruck) {
    const busy = new Map();
    for (const c of _cycles()) {
      if (c.trip_type !== 'OWNED' || c.truck_id == null || !(c.date_start <= day && day <= c.date_end)) continue;
      const v = _ymdOf(c.end_at) === day ? _hm(c.end_at) : 'busy';
      const p = busy.get(c.truck_id);
      busy.set(c.truck_id, p === 'busy' || v === 'busy' ? 'busy' : (!p || v > p ? v : p));
    }
    // item 4 (8/11): a truck on an international trip that day is not free either (109 intl_trips, _busyOf's rule)
    const intl = (_state().board || {}).intl_trips;
    if (Array.isArray(intl)) for (const t of intl) if (t.truck_id != null && t.date_start <= day && day <= (t.date_end || t.date_start)) busy.set(t.truck_id, 'busy');
    const all = typeof PlanIds !== 'undefined' ? PlanIds.list('truck') : [];
    return all.filter((t) => t.active && t.id !== exceptTruck && busy.get(t.id) !== 'busy').map((t) => Object.assign({ from: busy.get(t.id) || null, next: _nextCycle(t.id, day) }, t));
  }
  // the truck's next cycle after that day on the loaded board (Δ1 «επόμενο: ΑΝΟΔΟΣ Τετ 14/10»): its first stop's side
  // and its start day. The board holds one week, so null means «not on this board», and the line is left out —
  // never «no next cycle».
  function _nextCycle(truckId, day) {
    const c = _cycles().filter((x) => x.trip_type === 'OWNED' && x.truck_id === truckId && x.date_start > day)
      .sort((a, b) => String(a.date_start).localeCompare(String(b.date_start)))[0];
    const s0 = c && (c.stops || []).slice().sort((a, b) => a.seq - b.seq)[0];
    const side = s0 ? ({ ANODOS: 'ΑΝΟΔΟΣ', KATHODOS: 'ΚΑΘΟΔΟΣ' })[s0.side] || null : null;
    return c ? { side, day: c.date_start } : null;
  }
  // 089 (P-7): a partner trip with a ΚΑΘΟΔΟΣ and an ΑΝΟΔΟΣ and one vehicle has two fees: the base keeps the whole fee
  // (partner_rate) and the ΑΝΟΔΟΥ part (its segment's partner_rate_anodos). No part on such a trip = «κόμιστρο ΑΝΟΔΟΥ
  // λείπει» (never 0, never silent - coordinator 1/11); it is typed in the trip's own «Ανάθεση» (wn5_assign.js rule 6).
  // only once 089 runs: its segments name partner_rate_anodos (null included); before it nothing changes here
  const _bothSides = (c) => { const s = new Set((c.stops || []).map((x) => x.side)); const g = c.segments || [];
    return s.has('KATHODOS') && s.has('ANODOS') && g.length === 1 && 'partner_rate_anodos' in g[0]; };
  const _partOf = (c) => { const g = (c.segments || [])[0]; return g && g.partner_rate_anodos != null ? Number(g.partner_rate_anodos) : null; };
  const _partMissing = (c) => c.trip_type === 'PARTNER' && c.partner_rate != null && _bothSides(c) && _partOf(c) === null;
  const _feeText = (c) => {
    const an = _bothSides(c) ? _partOf(c) : null;
    if (an === null) return 'κόμιστρο ' + _pal(c.partner_rate) + ' €';
    // money to the cent (_pal rounds pallets to one decimal: ΚΑΘΟΔΟΥ + ΑΝΟΔΟΥ must read as the fee the P&L reads)
    const eur = (n) => String(Math.round(Number(n) * 100) / 100).replace('.', ',');
    return 'ΚΑΘΟΔΟΥ ' + eur(Number(c.partner_rate) - an) + ' € · ΑΝΟΔΟΥ ' + eur(an) + ' €';
  };
  function _rate(txt) {
    const s = String(txt == null ? '' : txt).trim().replace(',', '.');
    if (!s) return { ok: true, v: null };                 // empty = «κόμιστρο λείπει», never 0 (S-44)
    const n = Number(s);
    return Number.isFinite(n) && n >= 0 ? { ok: true, v: Math.round(n * 100) / 100 } : { ok: false, v: null };
  }
  Object.assign(KIT, { parts: _parts, hm: _hm, hmw: _hmw, ymdOf: _ymdOf, dm: _dm, dayShort: _dayShort, addDays: _addDays, iso: _iso, win: _win, hhmm: _hhmm,
    t: _t, pal: _pal, sum: _sum, clientErr: _clientErr, id: _id, norm: _norm, cycles: _cycles, cycle: _cycle, item: _item, groupItems: _groupItems,
    row: _row, dayRows: _dayRows, hubId: _hubId, vsHubDay: _vsHubDay, sideFor: _sideFor, needs: _needs, stopsFor: _stopsFor, dayWin: _dayWin, cycText: _cycText, boxHTML: _boxHTML,
    sidePal: _sidePal, sideUnk: _sideUnk, veroiaOf: _veroiaOf, capHTML: _capHTML, optsHTML: _optsHTML, freeTrucks: _freeTrucks, rate: _rate, DOW_GEN, dow: _dow });

  // ═══ T12 · the assignment window Δ1 (Figma 2051:7735): one window for four entries ═══
  // The request of one candidate, from the window's state only. cand: 'rt:<id>' | 'truck:<id>' | 'partner'.
  function _assignReq(st, cand) {
    const parts = String(cand || '').split(':');
    const kind = parts[0], id = _id(parts[1]);
    // T14: «Πίσω στην αναμονή» / «Πίσω στη Βέροια» — wait takes no stops (072:1162)
    if (st.mode === 'move' && kind === 'wait') return { method: 'POST', path: '/plan/move', body: { from: st.from, target: { wait: true } } };
    let target, cyc = null;
    if (kind === 'rt' && id && st.cyc[id]) { cyc = st.cyc[id]; target = { rt_id: id, side: st.side }; }
    else if (kind === 'truck' && id) target = { new_rt: { trip_type: 'OWNED', truck_id: id, trailer_id: st.trailer || null, driver_id: st.driver || null }, side: st.side };
    else if (kind === 'partner' && st.partner) {
      const r = _rate(st.rateTxt);
      if (!r.ok) return null;
      target = { new_rt: { trip_type: 'PARTNER', partner_id: st.partner, partner_rate: r.v }, side: st.side };
    } else return null;
    const hd = _hubDayOf(st.needs, st.day);
    const r = _stopsFor(st.needs, cyc, st.side, _hubWinOf(st, hd, _hubAsked(st)), (n) => _dayWin(n, st.win));
    if (r.missing.length) return { missing: r.missing, lack: r.lack };
    return { method: 'POST', path: '/plan/move', body: { from: st.from, target, stops: r.stops } };
  }
  // The Veroia window field is asked only when a Veroia stop would have no window: a move carries the source's
  // (_stopsFor), so an asterisk over a field nothing waits for claims a requirement that does not exist (Figma 2011:9294)
  const _hubAsked = (st) => st.needs.some((n) => n.hub && !(n.own && n.from && n.to));
  // Owner 1/11: ONE Veroia default everywhere — its window fields left empty are «όλη η ημέρα» (00:00–23:59) of the
  // pieces' Veroia day, as the empty window of the order form and «όλη η ημέρα» of «Ανάθεση». It opened as 00:00 – 23:59
  // typed in «Μεταφορά σε…» and as two empty fields that blocked the save in «+». One end alone is still missing, never
  // guessed. asked = false (a moved piece that brings its own Veroia window): empty keeps that window, a default must not
  // win over it in _stopsFor.
  function _hubWinOf(st, hd, asked) {
    if (!hd) return null;
    const empty = (x) => !String(x == null ? '' : x).trim();
    if (empty(st.hubFrom) && empty(st.hubTo)) return asked ? _win(hd, DAY_WIN.from, DAY_WIN.to) : null;
    const f = _hhmm(st.hubFrom), t = _hhmm(st.hubTo);
    return f && t ? _win(hd, f, t) : null;
  }
  // Owner 28/10: a save that is off says why, in red, beside it — a grey button alone read as «it does not click»
  // (Δ1 of a VS bridge, 28/10). The reason is the data's only; an off button while sending (busy) or after a closed
  // answer (locked) has its own strip. where: 'afterend' of a row / a button, 'beforebegin' of a footer's first button.
  function _why(anchor, where, text) {
    if (!anchor) return null;
    const soft = !!(text && typeof text === 'object');   // { warn }: a warning, the save stays on (busyOf)
    if (soft) text = text.warn;
    const sib = where === 'beforebegin' ? anchor.previousElementSibling : anchor.nextElementSibling;
    let w = sib && sib.classList.contains('wn5-why') ? sib : null;
    if (!text) { if (w) w.remove(); return null; }
    if (!w) { w = document.createElement(where === 'beforebegin' ? 'span' : 'div'); w.className = 'wn5-why'; anchor.insertAdjacentElement(where, w); }
    if (w.textContent !== text) w.textContent = text;
    w.classList.toggle('wn5-soft', soft);
    return w;
  }
  KIT.why = _why;   // the national order forms' «Λείπει: …» (wn5_forms.js, F26): one footer reason, not two
  // one missing stop in words: «παράθυρο παράδοσης <place>», «άφιξη Βέροιας», …
  function _lackText(st, n) {
    const act = n.role === 'load' ? 'φόρτωσης' : 'παράδοσης';
    if (n.hub) {
      const ds = _hubDays(st.needs);
      // Δ1 takes a VS whole (plan_put_group): one piece at a time is the «+» of a cycle (one line per piece)
      if (ds.length > 1) return 'μία ημέρα Βέροιας (οι παραδόσεις έχουν ' + ds.map(_dayShort).join(', ') + '): ανά παράδοση από το «+» του κύκλου';
      return st.side === 'ANODOS' ? 'άφιξη Βέροιας' : 'παράθυρο φόρτωσης Βέροιας';
    }
    if (n.loc == null) return 'προορισμός ' + act + ' (δεν ήρθε από τη βάση)';
    return n.day ? 'παράθυρο ' + act + ' ' + _placeName(n.loc) : 'ημέρα ' + act + ' ' + _placeName(n.loc) + ' (δεν ήρθε από τη βάση)';
  }
  // the board gives the ids of a cycle («rt:») and of «wait»; a new vehicle or a partner needs the catalogue
  const _needsIds = (cand) => !/^(rt:|wait$)/.test(cand || '');
  const _missWords = (st, req) => 'Λείπει: ' + [...new Set((req.lack || []).map((n) => _lackText(st, n)))].join(', ');
  function _assignWhy(st, cand, req) {
    const kind = String(cand || '').split(':')[0];
    if (_needsIds(cand) && !st.ids.ok) return 'Λείπουν οι κατάλογοι: δεν φορτώθηκαν, κλείσε και ξανάνοιξε';
    if (kind === 'partner' && !st.partner) return 'Λείπει: συνεργάτης';
    if (kind === 'partner' && !_rate(st.rateTxt).ok) return 'Κόμιστρο: μόνο αριθμός (π.χ. 350 ή 350,50)';
    if (req && req.missing) return _missWords(st, req);
    // Π2: the overlap of the trip or the new truck, amber, beside its button (the save sends accept_busy, _pickSave)
    const cyc = kind === 'rt' ? st.cyc[_id(String(cand).split(':')[1])] : null;
    if (req && kind === 'rt') return _softOf((_reqBusy(req, cyc) || {}).text);
    if (req) return _softOf((_reqBusy(req) || {}).text);
    return 'Δεν στέλνεται: ανανέωσε τον πίνακα';
  }

  // a group header: the caps label, then a lighter suffix (Figma Δ1: «ΚΥΚΛΟΙ ΤΗΣ ΔΕΥΤΕΡΑΣ 12/10 · ένωση · 4»)
  const _grpHTML = (grp, label, tail) => '<div class="wn5-grp-h" data-grp="' + grp + '">' + _esc(label) + (tail ? '<span>' + _esc(tail) + '</span>' : '') + '</div>';
  function _assignHTML(st) {
    let h = '';
    h += '<input type="search" class="wn5-dq" data-q placeholder="Αναζήτηση φορτηγού, οδηγού ή συνεργάτη" value="' + _esc(st.q) + '">';
    if (!st.ids.ok) h += '<div class="wn5-miss" data-ids-miss>Οι κατάλογοι δεν είναι διαθέσιμοι ακόμη: νέο φορτηγό και συνεργάτης ανοίγουν όταν έρθουν.</div>';
    if (_stopsFor(st.needs, null, st.side, ['probe', 'probe'], (n) => _dayWin(n, st.win)).missing.length) {
      h += '<div class="wn5-miss" data-place-miss>Η ανάθεση θέλει τον προορισμό και την ημέρα κάθε φόρτωσης και παράδοσης· για αυτή την παραγγελία δεν ήρθαν από τη βάση.</div>';
    }
    // B1: one window per stop the board brought without one (a VS bridge), on its own day, filled with the whole day
    {
      const seenW = new Set();
      for (const n of st.needs) {
        if (n.hub || n.loc == null || (n.from && n.to) || !n.day || seenW.has(n.key)) continue;
        seenW.add(n.key);
        const v = st.win[n.key] || DAY_WIN;
        h += '<div class="wn5-hubwin wn5-stopwin" data-stopwin="' + _esc(n.key) + '"><span>' + (n.role === 'load' ? 'Φόρτωση' : 'Παράδοση') + ' ' + _esc(_placeName(n.loc)) + ' · ' + _esc(_dayShort(n.day)) + ' *</span>'
          + '<input class="wn5-hm" data-win="' + _esc(n.key) + '" data-k="from" inputmode="numeric" placeholder="ΗΗ:ΛΛ" value="' + _esc(v.from) + '"> – '
          + '<input class="wn5-hm" data-win="' + _esc(n.key) + '" data-k="to" inputmode="numeric" placeholder="ΗΗ:ΛΛ" value="' + _esc(v.to) + '">'
          + '<small>όλη η ημέρα, αν δεν ξέρεις ώρα</small></div>';
      }
    }
    // the field's hours are put on the pieces' Veroia day (_assignReq, F27), so it names that day, as the stop fields
    // above name theirs; two Veroia days are both named, and the save says it cannot pick one
    if (_hubAsked(st)) {
      const hd = _hubDayOf(st.needs, st.day);
      h += '<div class="wn5-hubwin"><span>' + (st.side === 'ANODOS' ? 'Άφιξη Βέροιας' : 'Παράθυρο φόρτωσης Βέροιας') + ' · ' + _esc(hd ? _hubDayText(st.needs, hd) : _hubDays(st.needs).map((d) => _hubDayText(st.needs, d)).join(' / ')) + '</span>'
        + '<input class="wn5-hm" data-hub="from" inputmode="numeric" placeholder="ΗΗ:ΛΛ" value="' + _esc(st.hubFrom) + '"> – '
        + '<input class="wn5-hm" data-hub="to" inputmode="numeric" placeholder="ΗΗ:ΛΛ" value="' + _esc(st.hubTo) + '">'
        + '<small>κενό: όλη η ημέρα · μόνο όταν γίνεται νέα στάση Βέροιας</small></div>';
    }
    {
      // a group with no line is not drawn (Figma Δ1 shows only groups with content, audit B-21): «· 0» heads nothing
      if (st.rows.length || st.road.length) h += _grpHTML('rt', 'ΚΥΚΛΟΙ ' + DOW_GEN[_dow(st.day)] + ' ' + _dm(st.day), ' · ένωση · ' + (st.rows.length + st.road.length));
      const hdList = _hubDays(st.needs), hdRow = hdList.length === 1 ? hdList[0] : null, hubLoc = hdList.length ? _hubId() : null;
      // F27 (code review): «Ένωση» puts the pieces in the cycle's own Veroia stop (decision 6), whatever its day — a
      // stop of another day than the pieces' Veroia day is said beside the capacity; without one, a new Veroia stop
      // on a day the cycle does not run stretches it there (the DB answers truck_busy if its truck is taken).
      // Warnings, never refusals.
      // with two Veroia days (a new stop is refused) joining an existing stop is said too: it matches one at most
      const hubWarnOf = (c) => {
        const hs = hubLoc != null && (c.stops || []).find((s) => s.side === st.side && s.location_id === hubLoc);
        const hsDay = _stopDay(hs);
        const w = hsDay ? (hsDay !== hdRow ? 'Βέροια ' + _wd(hsDay) + ', όχι ' + hdList.map(_wd).join('/') : null)
          : hdRow && (hdRow < c.date_start || hdRow > c.date_end) ? 'Βέροια ' + _wd(hdRow) + ', ο κύκλος ' + _wd(c.date_start) + (c.date_end !== c.date_start ? '–' + _wd(c.date_end) : '') : null;
        return w ? '<span class="wn5-hubday">' + _esc(w) + '</span> ' : '';
      };
      const btn = (c) => '<button type="button" class="wi4-btn sm" data-act="save" data-cand="rt:' + c.rt_id + '">' + (st.mode === 'move' ? 'Μεταφορά' : 'Ένωση') + '</button></div>';
      for (const r of st.rows) {
        const c = st.cyc[r.rtId];
        const tx = _cycText(c, r.row);
        let rate = '';
        if (c.trip_type === 'PARTNER') {
          rate = c.partner_rate == null
            ? ' <span class="wn5-flag-red">κόμιστρο λείπει</span> <span class="wn5-nw"><input class="wn5-rate" data-rate-rt="' + c.rt_id + '" inputmode="decimal" placeholder="—" aria-label="Κόμιστρο €"><span class="wn5-eur">€</span></span> <button type="button" class="wi4-btn sm" data-act="rate" data-rt="' + c.rt_id + '" hidden>Κράτα</button>'
            : ' <span class="wn5-cand-m">' + _esc(_feeText(c)) + '</span>' + (_partMissing(c) ? ' <span class="wn5-flag-red">κόμιστρο ΑΝΟΔΟΥ λείπει</span>' : '');
        }
        // a partner cycle keeps the board's own fact on its second line («Μόνο κάθοδος · συνεργάτης», the model's gap
        // side), with the Veroia window and the pallets on the first (Figma Δ1 Pelagos row)
        const gap = c.trip_type === 'PARTNER' && r.row && r.row.anod && r.row.anod.gap ? r.row.anod.gap.text : null;
        const where = r.veroia ? 'Βέροια ' + r.veroia : 'χωρίς στάση Βέροιας';
        const l1 = gap ? where + ' · ' + _palU(r.pallets, r.palUnk) + 'π σήμερα' : where;
        const l2 = gap || _palU(r.pallets, r.palUnk) + 'π σήμερα';
        h += '<div class="wn5-cand" data-line="rt" data-s="' + _esc(_norm([tx.l1, tx.l2, c.code].join(' '))) + '">' + _boxHTML(tx)
          + '<span class="wn5-cand-m"><b>' + _esc(l1) + '</b><span>' + _esc(l2) + '</span></span>'
          + '<span>' + hubWarnOf(c) + _capHTML(r.pallets + st.pallets, '', (r.palUnk || 0) + (st.palUnk || 0)) + rate + '</span>' + btn(c);
      }
      // F34: a cycle on the road that day, joinable. The box as on the board (its row's tile: «κύκλος n/m»); «ως Δευ
      // 22:00» names the day, the date is in the row. Beside the capacity, «+»'s warnings (_plusChips): the cycle's
      // Veroia stop of another day, and a load / delivery of the pieces on a day the side does not stop.
      const hubNow = st.road.length ? _hubId() : null;
      for (const c of st.road) {
        const row = _row(c.rt_id), tx = _cycText(c, row), pal = _sidePal(row, st.side), pu = _sideUnk(row, st.side), v = _veroiaOf(row, st.side);
        const sideDays = new Set((c.stops || []).filter((s) => s.side === st.side && s.location_id !== hubNow).map(_stopDay).filter(Boolean));
        // code review: «… ως» names the cycle's LAST stop, where end_at is — «Βέροια» only when that stop is Veroia
        const last = (c.stops || []).slice().sort((x, y) => new Date(x.planned_to) - new Date(y.planned_to)).pop();
        const endAt = last ? (last.location_id === hubNow ? 'Βέροια' : last.location || _placeName(last.location_id)) : 'τέλος';
        const own = st.needs.filter((n) => !n.hub && n.role === (st.side === 'ANODOS' ? 'load' : 'drop')).map((n) => (n.from ? _ymdOf(n.from) : n.day)).filter(Boolean);
        const other = sideDays.size ? [...new Set(own)].filter((d) => !sideDays.has(d)).sort() : [];
        const otherWarn = other.length ? '<span class="wn5-cap over">' + _esc((st.side === 'ANODOS' ? 'φόρτωση ' : 'παράδοση ') + other.map(_wd).join('/') + ', άλλη ημέρα') + '</span> ' : '';
        h += '<div class="wn5-cand" data-line="road" data-s="' + _esc(_norm([tx.l1, tx.l2, c.code].join(' '))) + '">' + _boxHTML(tx)
          + '<span class="wn5-cand-m"><b>' + _esc(_dayShort(c.date_start) + ' · στο δρόμο · ' + endAt + ' ως ' + DOW[_dow(_ymdOf(c.end_at))] + ' ' + _hm(c.end_at)) + '</b>'
          + '<span>' + _esc((v ? 'Βέροια ' + v : 'χωρίς στάση Βέροιας') + ' · ' + _palU(pal, pu) + 'π') + '</span></span>'
          + '<span>' + hubWarnOf(c) + otherWarn + _capHTML(pal + st.pallets, '', pu + (st.palUnk || 0)) + '</span>' + btn(c);
      }
    }
    // without the catalogue the list's size is unknown, never 0 (principle 1): the header has no count then, and the
    // line above says why
    // B-21: hidden only when the catalogue says 0 — without it the count is unknown and the header stays (line above)
    // code review: trucks whose days outside the week are unknown are not called free in the header either
    const unk = st.free.length && st.free.every((t) => t.unknown);
    if (st.free.length || !st.ids.ok) h += _grpHTML('free', unk ? 'ΦΟΡΤΗΓΑ' : 'ΕΛΕΥΘΕΡΑ ΦΟΡΤΗΓΑ', ' · νέο φορτηγό' + (st.ids.ok ? ' · ' + st.free.length : '') + (unk ? ' · διαθεσιμότητα άγνωστη εκτός εβδομάδας' : ''));
    for (const t of st.free) {
      const key = 'truck:' + t.id;
      const next = t.next ? 'επόμενο: ' + (t.next.side ? t.next.side + ' ' : '') + _dayShort(t.next.day) : '';
      h += '<div class="wn5-cand" data-line="free" data-s="' + _esc(_norm(t.label)) + '"><div class="wi4-box own"><span class="wi4-l1 wi4-plate">' + _esc(t.label) + '</span></div>'
        + '<span class="wn5-cand-m"><b>' + _esc(t.unknown ? 'διαθεσιμότητα ' + t.unknown.map(_dayShort).join(', ') + ' άγνωστη εκτός εβδομάδας' : t.from ? 'ελεύθερο από ' + t.from : 'ελεύθερο') + '</b>' + (next ? '<span>' + _esc(next) + '</span>' : '') + '</span>'
        + '<span>' + _capHTML(st.pallets, ' · νέο φορτηγό', st.palUnk) + '</span>'
        + '<button type="button" class="wi4-btn sm" data-act="pick" data-cand="' + key + '"' + (st.ids.ok ? '' : ' disabled') + '>Ανάθεση</button></div>';
      if (st.pick === key) {
        h += '<div class="wn5-more" data-more="' + key + '">'
          + '<label class="wn5-field"><span>Ρυμούλκα</span><select data-trailer data-fh-search><option value="">—</option>' + _optsHTML(st.trailers, st.trailer) + '</select></label>'
          + '<label class="wn5-field"><span>Οδηγός</span><select data-driver data-fh-search><option value="">—</option>' + _optsHTML(st.drivers, st.driver) + '</select></label>'
          + '<button type="button" class="wi4-btn sm pri" data-act="save" data-cand="' + key + '">Ανάθεση</button></div>';
      }
    }
    h += _grpHTML('partner', 'ΣΥΝΕΡΓΑΤΗΣ', st.ids.ok ? ' · ' + st.partners.filter((p) => p.active).length : '')
      + '<div class="wn5-cand" data-line="partner" data-s="' + _esc(_norm(st.partners.map((p) => p.label).join(' '))) + '">'
      + '<label class="wn5-field"><span>Συνεργάτης</span><select data-partner data-fh-search' + (st.ids.ok ? '' : ' disabled') + '><option value="">—</option>' + _optsHTML(st.partners, st.partner) + '</select></label>'
      + '<span class="wn5-cand-m"><span>κόμιστρο · κενό = «κόμιστρο λείπει»</span></span>'
      + '<span>' + _capHTML(st.pallets, ' · δρομολόγιο συνεργάτη', st.palUnk) + ' ' + '<span class="wn5-nw"><input class="wn5-rate" data-rate inputmode="decimal" placeholder="—" value="' + _esc(st.rateTxt) + '" aria-label="Κόμιστρο €"><span class="wn5-eur">€</span></span></span>'
      + '<button type="button" class="wi4-btn sm" data-act="save" data-cand="partner">Ανάθεση</button></div>';
    if (st.mode === 'move') {
      h += '<div class="wn5-grp-h" data-grp="wait">ΑΛΛΟ</div><div class="wn5-cand" data-line="wait">'
        // Figma 2011:9294 «Πίσω στη Βέροια» / «… σπάσιμο μόνο εκεί», a choice like the others: its title at the list's
        // left edge (no box), the moved pallets at the right. Its «απόθεμα Βέροιας» is left out: the base makes stock
        // only of a split's remainder (071 v_piece_state.is_stock), and the line must not claim it (R-66).
        // «Πίσω στην αναμονή» (a load picked up elsewhere) is not in Figma: R-66.
        + '<span class="wn5-alt"><b>' + (st.allHub ? 'Πίσω στη Βέροια' : 'Πίσω στην αναμονή') + '</b>'
        + '<span>' + (st.allHub ? 'σπάσιμο μόνο εκεί' : 'γυρίζουν ΠΡΟΣ ΑΝΑΘΕΣΗ') + '</span></span>'
        + '<span><span class="wn5-alt-p">' + _palU(st.pallets, st.palUnk) + 'π</span></span>'
        + '<button type="button" class="wi4-btn sm" data-act="save" data-cand="wait">Μεταφορά</button></div>';
      // the source vehicle after the move (Figma 2011:9294 «ΚΖΗ 2108 · 33 → 24/33»), from its board row; a source
      // with no row on the loaded board has no line, never a guessed load
      if (st.src) h += '<div class="wn5-srcafter" data-src-after>' + _esc(st.src.label) + ' · ' + _palU(st.src.before, st.src.unk) + ' → ' + _palU(st.src.before - st.pallets, Math.max(0, (st.src.unk || 0) - (st.palUnk || 0))) + '/33</div>';
    }
    return h;
  }

  // «Ανάθεση» is the Weekly International form since 31/10 (owner, Figma 2394:7793): modules/wn5_assign.js. This list
  // (_assignHTML / _picker) stays for «Μεταφορά σε…» only.
  WN5Act.assign = function assign(src, ctx) {
    if (typeof WN5Assign === 'undefined') { WN5Act.strip(_boardHost(), _clientErr('assign_missing', 'Η φόρμα ανάθεσης δεν φορτώθηκε — ανανέωσε τη σελίδα')); return null; }
    return WN5Assign.open(src, ctx);
  };

  // The candidates of a window, snapshotted: the day's cycles (minus st.skipRt, the source of a move), the cycles
  // still on the road that day (joinable, F34), the catalogue lists (Ε-2). «Μεταφορά σε…» only since 31/10: the
  // assignment is the form of wn5_assign.js.
  async function _loadCands(st) {
    {
      const ids = new Set();
      for (const r of _dayRows(st.day)) {
        const c = _cycle(r.rtId);
        if (!c || c.rt_id === st.skipRt) continue;
        ids.add(c.rt_id);
        st.cyc[c.rt_id] = _copy(c);
        st.rows.push({ rtId: c.rt_id, row: _copy(r), pallets: _sidePal(r, st.side), palUnk: _sideUnk(r, st.side), veroia: _veroiaOf(r, st.side) });
      }
      // F34 (owner 28/10): a cycle still running on the day — started before it, ending that day or later, or its
      // Veroia end that day — is joinable, as «+» joins it, with «+»'s warnings (_assignHTML). Listed but not offered,
      // it was a dead end: Δ1 had the piece's day but not the cycle, «+» the cycle but not the day (#92 on RT-1303).
      st.road = _copy(_cycles().filter((c) => !ids.has(c.rt_id) && c.rt_id !== st.skipRt && c.date_start < st.day
        && (st.day <= c.date_end || _ymdOf(c.end_at) === st.day)));
      for (const c of st.road) st.cyc[c.rt_id] = c;
    }
    st.ids = typeof PlanIds !== 'undefined' ? await PlanIds.load() : { ok: false };
    if (st.ids.ok) {
      st.free = _freeTrucks(st.day, null);
      // F27 (code review): a new truck's cycle runs to the Veroia day too (an export picked up Tuesday reaches Veroia
      // Thursday), so it is offered only when free on every day from one to the other — else the DB refuses it with
      // truck_busy after the press
      const hd = _hubDayOf(st.needs, st.day);
      const [a, b] = hd && hd !== st.day ? (hd < st.day ? [hd, st.day] : [st.day, hd]) : [st.day, st.day];
      // code review of PR 171: the board holds the cycles of ONE week, so a day outside it has no cycles to read and
      // _freeTrucks would call every truck free. Such days are named on each truck («διαθεσιμότητα … άγνωστη εκτός
      // εβδομάδας»), never «ελεύθερο»; the base still refuses a real overlap (truck_busy).
      const wk = (_state().board || {}).week || null;
      const out = [];
      for (let d = a; d <= b; d = _addDays(d, 1)) {
        if (wk && (d < wk || d > _addDays(wk, 6))) { out.push(d); continue; }
        if (d === st.day) continue;
        const also = new Set(_freeTrucks(d, null).map((t) => t.id));
        st.free = st.free.filter((t) => also.has(t.id));
      }
      if (out.length) for (const t of st.free) t.unknown = out;
      st.trailers = PlanIds.list('trailer'); st.drivers = PlanIds.list('driver'); st.partners = PlanIds.list('partner');
    }
  }
  // One press of a candidate: an assignment is one send; a move goes through the two steps (T14).
  function _pickSave(d, st, cand, btn) {
    const req0 = _assignReq(st, cand);
    if (!req0 || req0.missing) return;
    // Π2: the overlap said beside the button goes with the press (accept_busy), and again in the two-step list
    const kind = String(cand).split(':')[0];
    const bz = kind === 'rt' ? _reqBusy(req0, st.cyc[_id(String(cand).split(':')[1])]) : _reqBusy(req0);
    const row = btn && (btn.closest('.wn5-more') ? btn : btn.closest('.wn5-cand'));
    const shown = row && row.nextElementSibling && row.nextElementSibling.classList.contains('wn5-why') ? row.nextElementSibling.textContent : '';
    const req = _busySend(req0, bz, shown);
    // a move drops legs: the two steps of S-82; a refusal before the list lands in this window (host)
    d.busy = true; _btns(d, true);
    WN5Act.twoStep({ method: req.method, path: req.path, body: req.body, kind: 'move', title: 'Μεταφορά · ' + st.what, verb: 'Μεταφορά', host: d.msg, okText: 'Μεταφέρθηκε', intl: true,
      warn: bz && shown.includes(bz.text) ? bz.text : null })
      .then(async (out) => {
        if (!d.closed) { d.busy = false; _btns(d, false); }
        if (out) { _close(d); await _afterSave(out, 'Μεταφέρθηκε', { intl: true, rt: _reqRt(req) }); }
      });
  }
  function _picker(st, kind, title) {
    // Owner 28/10 → 1/11: an empty required Veroia window is its whole day — now left empty and said «κενό: όλη η
    // ημέρα» (_hubWinOf), no longer typed in as 00:00 – 23:59: one default, read the same in every form.
    const d = _dlg(kind, title, { wide: true });
    d.ft.innerHTML = '<button type="button" class="wi4-btn" data-act="cancel">Άκυρο</button>';
    // Figma Δ1 header: the meta inline after the title in grey, «Μόνο ελεύθερα | Όλα» at the top right. In the header,
    // not the body, so a redraw of the body keeps the filter where it is.
    const hd = d.dlg.querySelector('.wi4-dlg-hd');
    // A move's meta is its own row under the title (Figma 2013:7752), so it opens without the inline «· » separator
    hd.querySelector('.wi4-dlg-t').insertAdjacentHTML('afterend', '<span class="wn5-dlg-meta">' + (kind === 'move' ? '' : '· ') + _esc(st.meta) + '</span>'
      + '<span class="wn5-seg" role="group">'
      + '<button type="button" data-act="seg" data-v="free" class="' + (st.filter === 'free' ? 'on' : '') + '">Μόνο ελεύθερα</button>'
      + '<button type="button" data-act="seg" data-v="all" class="' + (st.filter === 'all' ? 'on' : '') + '">Όλα</button></span>');
    const filter = () => {
      const q = st.q ? _norm(st.q) : '';
      for (const ln of d.body.querySelectorAll('.wn5-cand[data-line]')) {
        const off = (st.filter === 'free' && (ln.dataset.line === 'rt' || ln.dataset.line === 'road')) || (q && !String(ln.dataset.s || '').includes(q));
        ln.hidden = !!off;
      }
      // F48 (owner 1/11): the search narrows the partners too. Their line stayed for one matching name and its list
      // still opened on every partner; now the list holds the matches (and the partner already picked). Disabled
      // options are the ones fhSelectSearch leaves out, and its observer redraws an open list.
      const ps = d.body.querySelector('select[data-partner]');
      if (ps) for (const o of ps.options) {
        if (!o.value) continue;
        const out = !!q && o.value !== ps.value && !_norm(o.text).includes(q);
        o.disabled = out; o.hidden = out;
      }
      // a group whose every line is filtered out loses its header too: «ΚΥΚΛΟΙ … · 3» over nothing reads as a list
      // that failed to paint. A group that has no lines at all keeps its header (its count, or the line that says why).
      for (const gh of d.body.querySelectorAll('.wn5-grp-h')) {
        const lines = [];
        for (let n = gh.nextElementSibling; n && !n.matches('.wn5-grp-h'); n = n.nextElementSibling) if (n.matches('.wn5-cand[data-line]')) lines.push(n);
        gh.hidden = lines.length > 0 && lines.every((n) => n.hidden);
      }
      // a row's red «Λείπει: …» goes and comes with its row
      for (const w of d.body.querySelectorAll('.wn5-cand + .wn5-why')) w.hidden = w.previousElementSibling.hidden;
      // F48 (live 31/10): the «Ρυμούλκα / Οδηγός» panel of a picked truck goes with its truck's line — the search
      // left it open under a hidden line, orphaned, saving for a truck the list no longer showed
      for (const m of d.body.querySelectorAll('.wn5-more[data-more]')) {
        const b = d.body.querySelector('.wn5-cand[data-line="free"] [data-cand="' + m.dataset.more + '"]');
        m.hidden = !!(b && b.closest('.wn5-cand').hidden);
      }
    };
    d.refresh = () => {
      for (const b of d.dlg.querySelectorAll(SAVES)) {
        const req = _assignReq(st, b.dataset.cand);
        b.disabled = d.locked || d.busy || !req || !!req.missing || (_needsIds(b.dataset.cand) && !st.ids.ok);
        // beside the button: inside «Ρυμούλκα / Οδηγός / Ανάθεση» after it, else under its row
        const row = b.closest('.wn5-more') ? null : b.closest('.wn5-cand');
        const w = _why(row || b, 'afterend', _assignWhy(st, b.dataset.cand, req));
        if (w && row) w.hidden = row.hidden;
      }
    };
    const draw = () => {
      d.body.innerHTML = _assignHTML(st);
      if (typeof fhSelectSearchIn === 'function') fhSelectSearchIn(d.body);
      filter();
      d.refresh();
    };
    d.dlg.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-act]');
      if (!b || b.disabled || !_live()) return;
      const a = b.dataset.act;
      if (a === 'cancel') { if (!d.busy) _close(d); }
      else if (a === 'seg') { st.filter = b.dataset.v === 'free' ? 'free' : 'all'; for (const x of d.dlg.querySelectorAll('.wn5-seg button')) x.classList.toggle('on', x.dataset.v === st.filter); filter(); }
      else if (a === 'pick') { st.pick = st.pick === b.dataset.cand ? null : b.dataset.cand; st.trailer = null; st.driver = null; draw(); }
      else if (a === 'save') _pickSave(d, st, b.dataset.cand, b);
      else if (a === 'rate') {
        // a partner cycle's rate is its own act (one RPC), never piggy-backed on «Ένωση»
        const rt = _id(b.dataset.rt);
        const inp = rt && d.dlg.querySelector('[data-rate-rt="' + rt + '"]');
        const r = _rate(inp && inp.value);
        if (rt && r.ok && r.v !== null) _send(d, { method: 'PATCH', path: '/plan/rt/' + rt, body: _withExpect({ set: { partner_rate: r.v } }, _expectOf(_cycle(rt))) }, 'Γράφτηκε το κόμιστρο');
      }
    });
    d.dlg.addEventListener('input', (ev) => {
      const el = ev.target;
      if (el.matches('[data-q]')) { st.q = el.value; filter(); }
      else if (el.matches('[data-hub]')) { if (el.dataset.hub === 'from') st.hubFrom = el.value; else st.hubTo = el.value; d.refresh(); }
      else if (el.matches('[data-win]')) {
        const w = st.win[el.dataset.win] || (st.win[el.dataset.win] = Object.assign({}, DAY_WIN));
        w[el.dataset.k === 'to' ? 'to' : 'from'] = el.value;
        d.refresh();
      }
      else if (el.matches('[data-rate]')) { st.rateTxt = el.value; d.refresh(); }
      else if (el.matches('[data-rate-rt]')) {
        // «Κράτα» only once there is a rate to keep: an empty press did nothing, and the hidden button keeps the partner
        // line on one 40px row as Figma Δ1 2051:7735 (field + € + the line's button)
        const r = _rate(el.value), kb = d.dlg.querySelector('[data-act="rate"][data-rt="' + el.dataset.rateRt + '"]');
        if (kb) kb.hidden = !(r.ok && r.v !== null);
      }
    });
    d.dlg.addEventListener('change', (ev) => {
      const el = ev.target;
      if (el.matches('[data-trailer]')) st.trailer = _id(el.value);
      else if (el.matches('[data-driver]')) st.driver = _id(el.value);
      else if (el.matches('[data-partner]')) st.partner = _id(el.value);
      else return;
      d.refresh();
    });
    draw();
    _gate(d);
    return d;
  }

  // red «ΠΡΟΣ ΑΝΑΘΕΣΗ» of a waiting order (the row) or of a cycle without vehicle, and «Ανάθεση» of ΕΠΟΜΕΝΑ;
  // the ids are read at click time (rule of v4: never a DOM index)
  ACTS.assign = (el) => {
    const card = el.closest('.wn5-qcard[data-piece]');
    // a local pickup is an item of «ΤΟΠΙΚΑ» since owner 9/12 (.wn5-loc-pick, the piece and its day on it), not a row
    const row = el.closest('.wn5-row') || el.closest('.wn5-loc-pick[data-piece]');
    const pid = _id(card ? card.dataset.piece : row && row.dataset.piece);
    if (pid) {
      const it = _item(pid);
      if (!it) { WN5Act.strip(_boardHost(), _clientErr('piece_missing', 'Η παράδοση δεν είναι πια στο board — ανανέωσε')); return; }
      const group = it.order_id != null ? { order_id: it.order_id } : (it.nat_order_id != null ? { nat_order_id: it.nat_order_id } : null);
      const dayEl = row && row.closest('.wn5-day[data-date], .wn5-loc-pick[data-date]');
      // 114: a part of a split load is its own row and goes alone; the order's other rows go without its parts
      // (plan_put_group would take every waiting piece of the order, the parts too). Owner 8/12: so does a piece that
      // waits at Veroia for its own reason (WN5L.atHubAlone: stock, unloaded there, sent to be split), as the removed
      // Veroia board's «Σε φορτηγό ▾» sent it.
      const alone = (x) => x.parent_piece_id != null || (x.at_hub === true && WN5L.atHubAlone(x));
      // Owner 8/12: the order's pieces sent to the load board stay out the same way (plan_put_group would take them,
      // code review 8/12): an order sent in part assigns only what the Weekly shows of it
      const parts = group ? _groupItems(group).filter((x) => alone(x) || _onBoard(x)) : [];
      const src = alone(it) ? { pieces: [{ piece_id: pid }] }
        // band: the order, for the form's «μόνο αυτό το σημείο» and its heading; the body stays these pieces
        : parts.length ? { pieces: _groupItems(group).filter((x) => !alone(x) && !_onBoard(x)).map((x) => ({ piece_id: x.piece_id })), band: group }
          : group ? { group } : { pieces: [{ piece_id: pid }] };
      // The removed Veroia board's two day rules (rigs 8/12), kept for a piece at Veroia pressed on its own row:
      // - one that goes alone opens as «Σε φορτηγό ▾» did, through the hub entry, on its Veroia day (WN5Hub.dayOf: never
      //   its parent's or supplier's day), the ΚΑΘΟΔΟΣ side;
      // - a late one opens as «Νέο φορτίο» did: a Veroia stop today, whole day (the form's hub context), so its delivery
      //   follows the pickup and is never sent on a passed day (Sotiris 8/11 item 1).
      // Any other piece at Veroia keeps the row's own day and window (live F12: its shipment's Veroia hours).
      // (a late one only when everything it sends is at Veroia: an order's piece still at its supplier never gets a
      // Veroia day it does not pass through, code review 8/12)
      const allHub = () => (src.group ? _groupItems(src.group) : (src.pieces || []).map((x) => _item(x.piece_id) || {})).every((x) => x.at_hub === true);
      if (it.at_hub === true && (alone(it) || (it.overdue && allHub())) && typeof WN5Hub !== 'undefined') {
        const day = WN5Hub.dayOf(pid);
        WN5Act.assign(src, Object.assign({ entry: alone(it) ? 'hub' : (card ? 'queue' : 'row'), day, side: 'KATHODOS', focus: pid, anchor: el },
          it.overdue && day ? { hub: { day, from: '00:00', to: '23:59' } } : {}));
        return;
      }
      WN5Act.assign(src,
        // focus: the piece pressed, for «μόνο αυτές οι παλέτες» (F42); anchor: kept for the callers, the form itself is a
        // centred window since owner 3/11 (wn5_assign.js _form)
        { day: it.nat_ready_day || (dayEl && dayEl.dataset.date) || null, side: _sideFor(it), entry: card ? 'queue' : 'row', focus: pid, anchor: el });
      return;
    }
    const rt = _id(row && row.dataset.rt);
    if (rt) WN5Act.assign(null, { entry: 'row', rtId: rt, anchor: el });
  };

  // ═══ T13 · «+» on a side: «Νέα παραγγελία | Από αναμονή» (Figma 2011:10022) ═══
  // A place's name for a line: the board's own stop name first, then the catalogue (Ε-2), never invented.
  function _placeName(loc) {
    if (loc == null) return '—';
    for (const c of _cycles()) for (const s of c.stops || []) if (s.location_id === loc && s.location) return s.location;
    const p = typeof PlanIds !== 'undefined' ? PlanIds.place(loc) : null;
    return p && p.name ? p.name : '—';
  }
  // the city under the place (Figma 2011:10306): the catalogue's only (the board carries none); '' until it is read
  function _placeCity(loc) {
    try { const p = loc != null && typeof PlanIds !== 'undefined' ? PlanIds.place(loc) : null; return p && p.city ? p.city : ''; } catch (e) { return ''; }
  }
  const _wd = (ymd) => (ymd ? DOW[_dow(ymd)] : '—');
  // «φεύγει ως 22:00» / «φεύγει ως Τετ 22:00»: the day is the base's leave_by (decision 18), named only when it is not
  // the side's own day (Figma 2011:10350/10426); «22:00» is the screen's word (S-113). Overdue = «έπρεπε να φύγει …» in
  // red (.wn5-late), which already says it is late: no « · καθυστέρηση» tail to break the 40px line.
  const _leaveBy = (it, day) => (it.leave_by ? (it.overdue ? 'έπρεπε να φύγει ' : 'φεύγει ως ') + (it.leave_by === day ? '' : _wd(it.leave_by) + ' ') + '22:00' : '');
  function _takeOf(st, it) {
    // one decimal at most, more than 0, not above the stock (072:742-750 refuse the rest; the button stays off)
    const s = String(st.take[it.piece_id] == null ? it.pallets : st.take[it.piece_id]).trim().replace(',', '.');
    const n = Number(s);
    return Number.isFinite(n) && n > 0 && n <= it.pallets && Math.round(n * 10) === n * 10 ? n : null;
  }
  function _plusReq(st, it) {
    if (it._ro) return null;
    // F27: one field for every line, each line's window on its own Veroia day — never the cycle's start (st.day)
    const needs = _needs(it, false, st.hub), hd = _hubDayOf(needs, st.day);
    const r = _stopsFor(needs, st.cyc, st.side, _hubWinOf(st, hd, true), (n) => _dayWin(n));
    if (r.missing.length) return { missing: r.missing, lack: r.lack };
    const piece = { piece_id: it.piece_id };
    if (it.is_stock) {
      const n = _takeOf(st, it);
      if (n === null) return null;
      piece.take_pallets = n;               // stock: always the number typed (equal = no split, 072:744)
    }
    return { method: 'POST', path: '/plan/legs', body: { pieces: [piece], target: { rt_id: st.rtId, side: st.side }, stops: r.stops } };
  }
  const _plusWin = (st, it) => (st.side === 'ANODOS' ? [it.load_from, it.load_to] : [it.deliver_from, it.deliver_to]);
  // Entry test 25/11 (finding 7): one stop per place per side (decision 6), so a piece added to a side that already
  // stops at its place joins THAT stop, on that stop's day — a Monday pickup became Sunday and only the Veroia chip
  // hinted at it. Each existing stop the request joins on another day than the piece's own: { stopId, hub, verb,
  // place, stopDay, ownDay }. Said on the line before the press and in the window after it, with «Αλλαγή ημέρας».
  function _joinNotes(st, it, req) {
    if (req === undefined) req = _plusReq(st, it);
    if (!req || req.missing || !req.body) return [];
    const out = [];
    for (const n of _needs(it, false, st.hub)) {
      const ex = (st.cyc.stops || []).find((x) => x.side === st.side && x.location_id === n.loc);
      if (!ex || !(req.body.stops || []).some((x) => x.stop_id === ex.stop_id)) continue;
      const own = n.hub ? n.hubDay : (_ymdOf(n.from) || n.day);
      const day = _stopDay(ex);
      if (!own || !day || own === day) continue;
      out.push({ stopId: ex.stop_id, hub: n.hub, verb: n.role === 'load' ? 'φόρτωση' : 'παράδοση', place: n.hub ? 'Βέροια' : _placeName(n.loc), stopDay: day, ownDay: own });
    }
    return out;
  }
  const _joinText = (j) => 'Μπήκε στη ' + j.verb + ' ' + j.place + ' ' + _dayShort(j.stopDay) + ' (το φορτίο είναι ' + _dayShort(j.ownDay) + ')';
  // What the line does to the side, as chips pushed against «Πρόσθεσε» (Figma 2011:10306): the cycle's Veroia stop of
  // another day, then x/33. Owner 3/11 («λιγότερα»): no other warning in the forms of the board — the «άλλη ημέρα» of a
  // load, the «φτάνει 16:00 · φόρτωση …» hours and the stop's rank «μπαίνει 3η» are gone; the one warning is the busy
  // driver / truck / trailer of the same day, beside «Πρόσθεσε» (_plusWhy).
  function _plusChips(st, it) {
    // a rota load is never on the truck with the side's loads (WN5L _rotaSplit): its x/33 is its own (code review high)
    const n = (st.rota ? 0 : st.pallets) + (it.is_stock ? (_takeOf(st, it) || 0) : (it.pallets == null ? 0 : it.pallets));
    const unk = (st.rota ? 0 : (st.palUnk || 0)) + (!it.is_stock && it.pallets == null ? 1 : 0);   // F1/F4: a floor when pallets are unknown
    const warn = [];
    // F27 (code review): a VS's Veroia day (the owner's rule: its own, even when it has passed) is said when it is not
    // the side's — a new Veroia stop off the side's days, or the cycle's existing Veroia stop of another day, which
    // the piece joins (decision 6): where the load goes, never a refusal.
    const hds = it._ro ? [] : _hubDays(_needs(it, false, st.hub));
    if (hds.length === 1) {
      // a side with no stops yet is judged by the cycle's own days, as Δ1's rows (code review r5)
      const off = st.sideDays.length > 0 ? !st.sideDays.includes(hds[0]) : (hds[0] < st.cyc.date_start || hds[0] > st.cyc.date_end);
      if (st.hubStopDay && st.hubStopDay !== hds[0]) warn.push('Βέροια ' + _wd(st.hubStopDay) + ', όχι ' + _wd(hds[0]));
      else if (!st.hubStop && off) warn.push('Βέροια ' + _wd(hds[0]) + ', άλλη ημέρα');
    }
    // finding 7 (25/11): a pickup / delivery that joins the side's stop of another day is said too, as the Veroia one
    if (!it._ro) for (const j of _joinNotes(st, it)) if (!j.hub) warn.push(j.verb + ' ' + _wd(j.stopDay) + ', όχι ' + _wd(j.ownDay));
    // the Veroia-day chip has its own look (.wn5-hubday, code review of PR 171): not the capacity's amber «υπέρβαση»
    return warn.map((w) => '<span class="wn5-hubday">' + _esc(w) + '</span>').join('') + _capHTML(n, '', unk);
  }
  // why a line's «Πρόσθεσε» is off (owner 28/10, red beside it): the Veroia window is the user's field above the list;
  // a place or a day the board does not carry is the base's (Ε-26); a stock «πόσες» out of range
  function _plusWhy(st, it, req) {
    if (req === undefined) req = _plusReq(st, it);
    if (!req) return 'Λείπει: πόσες, από 0,1 ως ' + _pal(it.pallets) + ' (ένα δεκαδικό)';
    return req.missing ? _missWords(st, req) : _softOf((_reqBusy(req, st.cyc) || {}).text);
  }
  // A rota line (Figma 2607:8466, screenshot comparison 8/11): «day hh:mm · pickup → delivery» over «client · Nπ», as
  // the Weekly International's rota panel — the two places, since the load is picked up on the truck's way, not at
  // Veroia; no x/33 chip (its pallets are its own, WN5L _rotaSplit).
  function _rotaLineHTML(st, it) {
    const from = it.nat_from_location_id != null ? it.nat_from_location_id : it.position_location_id;
    const to = it.nat_to_location_id;
    const day = _ymdOf(it.load_from) || it.nat_ready_day;
    const when = it.load_from ? _wd(_ymdOf(it.load_from)) + ' ' + _hmw(it.load_from, it.load_to) : day ? _wd(day) + ' όλη η ημέρα' : '—';
    const why = _plusWhy(st, it);
    // Figma 2607:8466: a load picked up before the truck's last delivery is allowed and said in amber (relaxed rules,
    // owner 31/10), never left out — the day before is in the list by the International's own rule
    const early = st.rotaAt && it.load_from && (_ymdOf(it.load_from) + ' ' + _hm(it.load_from)) < st.rotaAt
      ? '<span class="wn5-miss wn5-soft wn5-rearly" data-rota-early>φορτώνει πριν την παράδοση του φορτηγού (' + _esc(st.rotaAtTxt) + ') · επιτρέπεται</span>' : '';
    // the busy warning is said once above the list (d.refresh), never on the line
    const miss = (why && !why.warn ? '<span class="wn5-miss wn5-why">' + _esc(why) + '</span>' : '') + early;
    const s = _norm([it.client, it.reference, _placeName(from), _placeName(to)].join(' '));
    return '<div class="wn5-pline wn5-rline" data-piece="' + it.piece_id + '" data-s="' + _esc(s) + '" data-r="' + _esc(_refDigits(it.reference)) + '" title="' + _esc([it.client, it.reference].filter(Boolean).join(' · ')) + '">'
      + '<span class="wn5-cand-m wn5-pl-who"><b>' + _esc(_placeName(from) + ' → ' + _placeName(to)) + '</b><span>' + _esc(it.client || '—') + '</span></span>'
      + '<span class="wn5-cand-m wn5-pl-when"><b>' + _esc(when) + '</b><span>' + _esc(_pal(it.pallets)) + 'π</span></span>'
      + '<span class="wn5-pcap">' + miss + '</span>'
      + '<button type="button" class="wi4-btn sm" data-act="save" data-piece="' + it.piece_id + '">Σύνδεση</button></div>';
  }
  function _plusLineHTML(st, it) {
    if (st.rota) return _rotaLineHTML(st, it);
    const anod = st.side === 'ANODOS';
    const win = _plusWin(st, it);
    // B1: a piece with no window of its own goes in on its day, whole day — said here, never a silent hour
    const wday = st.side === 'ANODOS' ? it.nat_ready_day : (it.nat_due_day || it.nat_ready_day);
    // F27: a line that would make a new Veroia stop names the day the field's hours go on, when it is not the line's
    // own day already («Πέμ όλη η ημέρα · Βέροια Παρ»: an export picked up Thursday reaches Veroia Friday)
    const hn = !it._ro && !st.hubStop ? _needs(it, false, st.hub) : [], hdays = _hubDays(hn);
    const shown = win[0] ? _ymdOf(win[0]) : wday;    // the day the line shows (code review r5)
    const vday = hdays.length === 1 && hdays[0] !== shown ? ' · Βέροια ' + _wd(hdays[0]) + _hubEst(hn, hdays[0]) : '';
    const when = (win[0] ? _wd(_ymdOf(win[0])) + ' ' + _hmw(win[0], win[1]) : wday ? _wd(wday) + ' όλη η ημέρα' : '—') + vday;
    const loc = anod ? it.position_location_id : it.nat_to_location_id;
    const place = _placeName(loc), city = _placeCity(loc);
    const why = it._ro ? null : _plusWhy(st, it);
    const miss = why && !why.warn ? '<span class="wn5-miss wn5-why">' + _esc(why) + '</span>' : '';
    const pal = it.is_stock
      ? '<span class="' + (it.overdue ? 'wn5-late' : 'wn5-leave') + '">' + _esc(_pal(it.pallets) + 'π · ' + _leaveBy(it, st.day)) + '</span>'
      : '<span>' + _esc(_pal(it.pallets)) + 'π</span>';
    const take = it.is_stock && !it._ro ? '<label class="wn5-take">πόσες <input class="wn5-hm" data-take="' + it.piece_id + '" inputmode="decimal" value="' + _esc(st.take[it.piece_id] == null ? it.pallets : st.take[it.piece_id]) + '"> από ' + _esc(_pal(it.pallets)) + '</label>' : '';
    const s = _norm([it.client, it.reference, place, city].join(' '));
    // col 1 = the place, as the frame (the group header names the client); the client and the reference stay in the
    // line's title and in its search text. ΑΝΟΔΟΣ adds its reference under the place (2011:10446 «Aspropyrgos · VS-140»).
    return '<div class="wn5-pline' + (it._ro ? ' wn5-na' : st.focus && st.focus(it) ? ' wn5-pfocus' : '') + '" data-piece="' + it.piece_id + '" data-s="' + _esc(s) + '" data-r="' + _esc(_refDigits(it.reference)) + '" title="' + _esc([it.client, it.reference].filter(Boolean).join(' · ')) + '">'
      + '<span class="wn5-cand-m wn5-pl-who"><b>' + _esc(place) + '</b><span><span data-city="' + _esc(loc == null ? '' : loc) + '">' + _esc(city) + '</span>'
      + (anod && it.reference ? '<span class="wn5-pl-ref">' + _esc(it.reference) + '</span>' : '') + '</span></span>'
      + '<span class="wn5-cand-m wn5-pl-when"><b>' + _esc(when) + '</b>' + pal + '</span>'
      + '<span class="wn5-pcap">' + (it._ro ? '' : '<span class="wn5-pchips">' + _plusChips(st, it) + '</span>' + take) + miss + '</span>'
      + (it._ro ? '<span class="wn5-pl-ro">για την ΑΝΟΔΟ</span>' : '<button type="button" class="wi4-btn sm" data-act="save" data-piece="' + it.piece_id + '">' + (st.rota ? 'Σύνδεση' : 'Πρόσθεσε') + '</button>') + '</div>';
  }
  const _cnt = (items) => (items.length > 1 ? ' · ' + items.length : '');
  // Entry test 25/11 (finding 1): the dispatcher names an international by its last digits with a dash («-6865» for
  // 6100136865), as in his own sheet. A query of «-» + digits matches the end of the reference's digits; any other
  // query matches the line's words as before (one normalisation: fhSearchNorm).
  const _refDigits = (ref) => String(ref || '').replace(/\D+/g, '');
  function _plusMatch(q, s, r) {
    const raw = String(q || '').trim();
    if (!raw) return true;
    const tail = /^[-–—]\s*(\d+)$/.exec(raw);
    if (tail) return String(r || '').endsWith(tail[1]);
    return String(s || '').includes(_norm(raw));
  }
  // F53 (live 31/10): plan_board lists a waiting load only up to the Friday of the week it was asked for (072
  // plan_board: nat_ready_day <= week + 6). A trip that runs past that Friday (Fri 30/10 → Sun 1/11) missed a VS of
  // Sun 1/11 in its «+», while the same «+» from the next week showed it. The list is the trip's own days: the weeks
  // after the loaded one, up to the trip's last day (its end, its side's stop days), are read once when the «+» opens
  // and their loads ready by that day join the list. A read that fails is said with its days, never a silent gap.
  // one week's board for the «+» (F53). No cache across openings: caching waits for the owner (PRIME DIRECTIVE); the
  // main loader's own check (weekly_natl_v5 render) holds — an answer for another week, or without its lists, is a
  // failed read, logged and said as such, never «nothing waiting» (code review r3/r4)
  function _moreWeek(w) {
    return planFetch('GET', '/plan/board?week=' + w).then((x) => {
      const bad = !x || typeof x !== 'object' ? 'κενή απάντηση'
        : x.week !== w ? 'η απάντηση ήταν για άλλη εβδομάδα (' + String(x.week) + ')'
        : !Array.isArray(x.waiting) || !Array.isArray(x.hub) ? 'η απάντηση ήρθε χωρίς λίστα αναμονής' : null;
      if (!bad) return x;
      const e = _clientErr('board_shape', bad);
      _log(new Error('wn5 plus: board ' + w + ': ' + bad), 'WN5Act plus more');
      throw e;
    });
  }
  async function _plusMore(st, week) {
    const have = new Set(_allItems().map((x) => x.piece_id));
    // one GET per week, each Saturday after the loaded one, side by side; at most 3 (a trip is days long, never weeks):
    // days past them are said, never dropped in silence (code review)
    const weeks = [];
    for (let w = _addDays(week, 7); w <= st.beyond.to; w = _addDays(w, 7)) weeks.push(w);
    const read = weeks.slice(0, 3);
    const res = await Promise.allSettled(read.map(_moreWeek));
    const out = [];
    let i = 0;
    // the weeks read in a row from the loaded one: their loads join; the first that failed and every day after it are
    // the ones said unread (a week read after a failed one is not used, so the line never claims less than it shows)
    for (; i < res.length && res[i].status === 'fulfilled'; i++) {
      const b = res[i].value;
      const items = [...((b && b.waiting) || []).map((x) => Object.assign({ at_hub: false }, x)), ...((b && b.hub) || []).map((x) => Object.assign({ at_hub: true }, x))];
      for (const it of items) {
        // its day: the base's ready day, else its window's (a VS without cross-dock has no nat_ready_day, code review)
        const rd = it.nat_ready_day || _ymdOf(it.load_from) || _ymdOf(it.deliver_from);
        if (have.has(it.piece_id) || (rd && rd > st.beyond.to) || _onBoard(it)) continue;
        have.add(it.piece_id);
        out.push(it);
      }
    }
    st.more = out;
    if (i < res.length && res[i].reason && res[i].reason._sessionGone) { st.beyond.state = 'ok'; return; }   // the login page takes over
    if (i < res.length) { st.beyond.state = 'failed'; st.beyond.from = read[i]; st.beyond.err = res[i].reason; }
    else if (read.length < weeks.length) { st.beyond.state = 'cut'; st.beyond.from = weeks[read.length]; }
    else st.beyond.state = 'ok';
  }
  // F53 (code review r8): the loaded week's groups keep their order and the later weeks' new groups come after them,
  // so a line read later lands under the ones on screen (a press aimed before the redraw waits, d.settle). ONE group
  // per head: a VS with pieces on both sides of the week, the stock, the ΑΝΟΔΟΣ requests are never said twice with
  // half the count (code review r9); inside a group the loaded week's lines come first (the order of `all`)
  function _plusGroups(st) {
    if (st.rota) return _rotaGroups(st, _copy(_offBoard(_allItems()).concat(st.more || [])));
    const loaded = _plusGroupsOf(st, _copy(_offBoard(_allItems())));
    if (!st.more || !st.more.length) return loaded;
    const at = new Map(loaded.map((g, i) => [g.head, i]));
    return _plusGroupsOf(st, _copy(_offBoard(_allItems()).concat(st.more)))
      .map((g, i) => [g, at.has(g.head) ? at.get(g.head) : loaded.length + i]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
  }
  // Rota mode of the «+» window (owner 8/11, ✈ «⤷ Επόμενο φορτίο με το ίδιο φορτηγό ›», as _wiRotCands of the
  // Weekly International): the national loads waiting for a vehicle that load from the day before the side's last
  // delivery on, by loading time, of either direction (the truck takes them on its way, whatever the order's own side —
  // so no read-only «για την ΑΝΟΔΟ» line). VS and Veroia stock are not a rota (owner: «άσε τη Βέροια»). What the list
  // left out by date is counted and said under it (st.rotaCut), never a silent «none».
  function _rotaGroups(st, all) {
    const dayOf = (it) => _ymdOf(it.load_from) || it.nat_ready_day || null;
    const cand = [];
    let cut = 0;
    for (const it of all) {
      if (it.is_stock || it.at_hub || it.kind !== 'national') continue;
      // «άσε τη Βέροια» (owner 8/11): a load that leaves from or goes to Veroia is not a rota (code review high)
      if (st.hub != null && (it.nat_from_location_id === st.hub || it.nat_to_location_id === st.hub || it.position_location_id === st.hub)) continue;
      const d = dayOf(it);
      if (st.rotaFrom && d && d < st.rotaFrom) { cut++; continue; }
      cand.push(Object.assign(it, { _ro: false }));
    }
    cand.sort((a, b) => String(a.load_from || dayOf(a) || '').localeCompare(String(b.load_from || dayOf(b) || '')));
    st.rotaCut = cut;
    return cand.length ? [{ head: 'ΕΘΝΙΚΑ ΣΕ ΑΝΑΜΟΝΗ · ΙΔΙΟ ΦΟΡΤΗΓΟ', sub: _cnt(cand) + (st.rotaFrom ? ' · φορτώνουν από ' + _dayShort(st.rotaFrom) : ''), items: cand }] : [];
  }
  function _plusGroupsOf(st, all) {
    const anodIt = all.filter((it) => !it.is_stock && _sideFor(it) === 'ANODOS');
    const groups = [];
    if (st.side === 'KATHODOS') {
      const kath = all.filter((it) => !it.is_stock && _sideFor(it) === 'KATHODOS');
      const by = (key, head) => {
        const m = new Map();
        for (const it of kath.filter((x) => key(x) != null)) { const k = key(it); if (!m.has(k)) m.set(k, []); m.get(k).push(it); }
        for (const items of m.values()) {
          const vs = items[0].kind === 'vs_import';
          // «φτάνει» = the time the load is at Veroia: a VS's load_from, and a national's only when its pickup IS Veroia
          // (at the hub or positioned there). A national picked up at its own place has load_from = that pickup window,
          // not an arrival, so it gets no «φτάνει» (Ε-35: no ETA the board does not carry).
          const atV = vs || items[0].at_hub || (items[0].position_location_id != null && items[0].position_location_id === st.hub);
          const arr = atV && items[0].load_from ? ' · φτάνει ' + _hm(items[0].load_from) : '';
          // the grey «αργό VS» chip = the base's overdue of a waiting VS (Ε-35: the flag only, no time — plan_board
          // carries none); the count only from two lines up (Figma 2011:10373 «· φτάνει 18:00 · 3π»)
          const chip = vs && items.some((x) => x.overdue === true) ? 'αργό VS' : null;
          groups.push({ head: head(items[0]), chip, sub: arr + _cnt(items) + ' · ' + _palU(_sum(items.map((x) => x.pallets)), _unkN(items.map((x) => x.pallets))) + 'π', items });
        }
      };
      by((x) => (x.kind === 'vs_import' ? 'o' + x.order_id : null), (x) => (x.reference || 'VS') + ' · ' + (x.client || '—'));
      by((x) => (x.kind === 'national' ? 'n' + x.nat_order_id : null), (x) => 'ΕΘΝ · ' + (x.client || '—'));
      const stock = all.filter((it) => it.is_stock && it.at_hub);
      if (stock.length) groups.push({ head: 'ΑΠΟΘΕΜΑ ΒΕΡΟΙΑΣ', sub: _cnt(stock) + ' · ' + _pal(_sum(stock.map((x) => x.pallets))) + 'π', items: stock });
      if (anodIt.length) groups.push({ head: 'ΑΙΤΗΜΑΤΑ ΑΝΟΔΟΥ', sub: _cnt(anodIt) + ' · μόνο από το «+» της ΑΝΟΔΟΥ', items: anodIt.map((x) => Object.assign(x, { _ro: true })) });
    } else if (anodIt.length) {
      // Entry test 25/11 (finding 1): one list of ~70 requests, oldest first (since 29/10), had to be scrolled for
      // every truck. The requests are grouped by their order, as the ΚΑΘΟΔΟΣ list, and the groups of the truck's own
      // loading day come first, then the nearest days — a request of three weeks ago is the last thing looked for.
      const m = new Map();
      for (const it of anodIt) {
        const k = it.order_id != null ? 'o' + it.order_id : it.nat_order_id != null ? 'n' + it.nat_order_id : 'p' + it.piece_id;
        if (!m.has(k)) m.set(k, []);
        m.get(k).push(it);
      }
      const gs = [];
      for (const items of m.values()) {
        const day = items.map(_anodDay).filter(Boolean).sort()[0] || null;
        const head = items[0].kind === 'national' ? 'ΕΘΝ · ' + (items[0].client || '—') : (items[0].reference || 'VS') + ' · ' + (items[0].client || '—');
        // the deadline at Veroia of the old single head (Figma 2011:10446), now per order: the earliest end of its windows
        const by = items.map((x) => x.deliver_to).filter((x) => x && !isNaN(new Date(x).getTime())).sort((a, b) => new Date(a) - new Date(b))[0];
        gs.push({ head, day, sub: (day ? ' · ' + _dayShort(day) : '') + (by ? ' · στη Βέροια ως ' + _wd(_ymdOf(by)) + ' ' + _hm(by) : '') + _cnt(items) + ' · ' + _palU(_sum(items.map((x) => x.pallets)), _unkN(items.map((x) => x.pallets))) + 'π', items });
      }
      // owner 25/11: a VS export picked up near Veroia is the local driver's (WN5L.localPlace, the board's one rule):
      // still offered, marked «τοπική» and after the trucks' own requests. A place without coordinates is not local.
      const co = typeof WN5L !== 'undefined' && typeof WN5 !== 'undefined' && typeof WN5.coordOf === 'function' ? WN5.coordOf() : null;
      // the board's hub (PlanIds.hub, as _modelOpts), then the cycles' Veroia stop: one hub for the board and this list
      const hubL = (typeof PlanIds !== 'undefined' && typeof PlanIds.hub === 'function' && PlanIds.hub()) || st.hub;
      const locOf = (it) => (it.nat_from_location_id != null ? it.nat_from_location_id : it.position_location_id);
      for (const g of gs) {
        g.local = !!co && g.items.every((it) => it.kind === 'vs_export' && WN5L.localPlace(locOf(it), co, hubL) === true);
        if (g.local) g.chip = 'τοπική';
      }
      const far = (g) => (g.day && st.day ? Math.abs(_dayDiff(st.day, g.day)) : 1e6);
      gs.sort((a, b) => (a.local ? 1 : 0) - (b.local ? 1 : 0) || far(a) - far(b) || String(a.day || '').localeCompare(String(b.day || '')));
      groups.push(...gs);
    }
    return groups;
  }
  // the day an ΑΝΟΔΟΣ request is picked up: its own window, else the base's ready day (as its line shows it)
  const _anodDay = (it) => _ymdOf(it.load_from) || it.nat_ready_day || null;

  function _plusAnchor(rtId, side) {
    return document.querySelector('#content .wn5-row[data-rt="' + rtId + '"] [data-act="plus"][data-side="' + side + '"]');
  }
  function _plusAgain(d, st, notes) {
    const a = _plusAnchor(st.rtId, st.side);
    if (!a) return false;                // the row is gone from the new board: nothing to add to (the caller closes)
    const nd = WN5Act.plus(st.rtId, st.side, a, { q: st.q, rota: st.rota });
    if (!nd) return false;
    if (!notes.length) return true;
    const el = document.createElement('div');
    el.className = 'wn5-strip';
    el.dataset.kind = 'warning';
    el.setAttribute('role', 'status');
    el.dataset.joined = '1';
    const t = document.createElement('span'); t.className = 'wn5-strip-t'; t.textContent = notes.map(_joinText).join(' · ');
    el.appendChild(t);
    // the day of that stop is changed in the one-stop day panel (its own dry run and save), from here in one press
    _act(el, 'Αλλαγή ημέρας ›', () => { const a2 = _plusAnchor(st.rtId, st.side); WN5Act.datePanel(st.rtId, st.side, a2 || a, { stopId: notes[0].stopId }); });
    nd.msg.insertBefore(el, nd.msg.firstChild);
    return true;
  }

  WN5Act.plus = function plus(rtId, side, anchorEl, opts) {
    const c = _cycle(_id(rtId));
    if (!c) { WN5Act.strip(_boardHost(), _clientErr('rt_missing', 'Ο κύκλος δεν είναι στο board που φορτώθηκε — ανανέωσε')); return null; }
    side = side === 'ANODOS' ? 'ANODOS' : 'KATHODOS';
    const r = _row(c.rt_id);
    const sd = _sideOfRow(r, side);
    const hub = _hubId();
    // the snapshot (rule 4): the cycle, the side's capacity, the waiting pieces as they are now
    const sideStops = _copy((c.stops || []).filter((s) => s.side === side && s.location_id !== hub));
    const hubStop = (c.stops || []).find((s) => s.side === side && s.location_id === hub) || null;
    const st = { rtId: c.rt_id, side, cyc: _copy(c), hub, day: (sd && sd.day) || WN5L.loadDayOf(r) || c.date_start,
      pallets: _sidePal(r, side), palUnk: _sideUnk(r, side), veroia: _veroiaOf(r, side), take: {}, hubFrom: '', hubTo: '', q: (opts && opts.q) || '', mode: 'wait', groups: [],
      sideStops, sideDays: [...new Set(sideStops.map((s) => s.stop_day || _ymdOf(s.planned_from)).filter(Boolean))],
      hubWin: hubStop && hubStop.planned_from && hubStop.planned_to ? [hubStop.planned_from, hubStop.planned_to] : null,
      more: [], beyond: null };
    // F53: the trip's last day past the loaded week's Friday → those days are read (_plusMore) once, after the draw
    const week = (_state().board || {}).week;
    const lastDay = [c.date_end].concat(st.sideDays).filter(Boolean).sort().pop();
    if (week && lastDay && lastDay > _addDays(week, 6)) st.beyond = { from: _addDays(week, 7), to: lastDay, state: 'loading', err: null };
    // rota mode (owner 8/11): from the day before the side's last delivery, as the Weekly International's _wiRotCands
    st.rota = !!(opts && opts.rota);
    const lastDel = sd && !sd.gap && sd.to && sd.to.length ? sd.to[sd.to.length - 1].day : null;
    st.rotaFrom = st.rota && lastDel ? _addDays(lastDel, -1) : null;
    // the END of the last delivery's window as «YYYY-MM-DD HH:MM» Athens (WN5L points carry day + from/to; an all-day
    // window ends 23:59): a candidate loading before the truck is done delivering is amber (code review high: the
    // window's start missed every same-day pickup before an all-day delivery)
    const lastD = st.rota && sd && !sd.gap && sd.to && sd.to.length ? sd.to[sd.to.length - 1] : null;
    st.rotaAt = lastD && lastD.day ? lastD.day + ' ' + (lastD.to || '23:59') : null;
    st.rotaAtTxt = lastD && lastD.day ? _dayShort(lastD.day) + (lastD.to && lastD.to !== '23:59' ? ' ως ' + lastD.to : '') : '';
    st.groups = _plusGroups(st);
    st.hubStop = !!hubStop;
    st.hubStopDay = _stopDay(hubStop);
    // F32: a dropped load — its order's lines are marked, and its own Veroia window on its Veroia day fills the field
    // (as Δ1's F12), still editable; never a window of another day (the field's hours go on the load's Veroia day)
    const fIt = opts && opts.focus != null ? _item(_id(opts.focus)) : null;
    const same = (x) => !!fIt && (fIt.order_id != null ? x.order_id === fIt.order_id : fIt.nat_order_id != null ? x.nat_order_id === fIt.nat_order_id : x.piece_id === fIt.piece_id);
    st.focus = fIt ? same : null;
    if (fIt && !hubStop) {
      const fn = _needs(fIt, false, hub), hd = _hubDayOf(fn, st.day);
      const hw = fn.find((n) => n.hub && n.from && n.to && _ymdOf(n.from) === hd);
      // F64: a deadline stored as one instant («ως 23:59») is the day up to it, 00:00–23:59 — never 23:59–23:59,
      // which read as 24 h to the next day
      if (hw) { st.hubTo = _hm(hw.to); st.hubFrom = _hm(hw.from) === st.hubTo ? DAY_WIN.from : _hm(hw.from); }
    }
    const box = _cycText(c, r);
    const anod = side === 'ANODOS';
    const title = st.rota ? '⤷ Επόμενο φορτίο · ίδιο φορτηγό · ' + (anod ? 'Άνοδος' : 'Κάθοδος') : anod ? 'Πρόσθεσε στην ΑΝΟΔΟ' : 'Πρόσθεσε στην ΚΑΘΟΔΟ';
    // rota: the truck and where it is free — its last delivery of the side (Figma 2607:8466), no Veroia window or x/33
    const lastPt = st.rota && sd && !sd.gap && sd.to && sd.to.length ? sd.to[sd.to.length - 1] : null;
    const meta = st.rota ? [box.l1.split(' · ')[0], lastPt ? 'τελευταία παράδοση ' + _dayShort(lastPt.day) + ' · ' + (lastPt.name || '—') : null].filter(Boolean).join(' · ')
      : [box.l1.split(' · ')[0], _dayShort(st.day), st.veroia ? 'φόρτωση ' + st.veroia : null, _palU(st.pallets, st.palUnk) + '/33'].filter(Boolean).join(' · ');
    // A popover (Figma 2011:10306/10447): no «×» and no footer — Esc, a click outside or another «+» close it. The
    // header holds title · meta and «Νέα παραγγελία | Από αναμονή», like Δ1 (T12): a redraw of the body keeps them.
    const d = _dlg('plus', title, { anchor: anchorEl, wide: true, pop: true });
    d.dlg.classList.add('wn5-plusdlg');
    if (anod) d.dlg.classList.add('wn5-plus-a');
    d.dlg.querySelector('.wi4-dlg-t').insertAdjacentHTML('afterend', '<span class="wn5-dlg-meta">· ' + _esc(meta) + '</span>'
      // the rota picks from waiting loads only: no «Νέα παραγγελία | Από αναμονή» switch
      + (st.rota ? '' : '<span class="wn5-seg" role="group"><button type="button" data-act="seg" data-v="new">Νέα παραγγελία</button>'
      + '<button type="button" data-act="seg" data-v="wait" class="on">Από αναμονή</button></span>'));
    const filter = () => {
      for (const ln of d.body.querySelectorAll('.wn5-pline')) ln.hidden = !_plusMatch(st.q, ln.dataset.s, ln.dataset.r);
      // a group whose lines are all filtered out loses its head too
      for (const gh of d.body.querySelectorAll('[data-gh]')) gh.hidden = !d.body.querySelector('.wn5-pline[data-g="' + gh.dataset.gh + '"]:not([hidden])');
      if (d.refresh) d.refresh();   // the busy line above follows what the search shows (code review)
    };
    const byId = (pid) => { for (const g of st.groups) for (const it of g.items) if (it.piece_id === pid) return it; return null; };
    d.refresh = () => {
      const busy = [];
      for (const b of d.dlg.querySelectorAll('[data-act="save"][data-piece]')) {
        const it = byId(_id(b.dataset.piece));
        const req = it && _plusReq(st, it);
        b.disabled = d.locked || d.busy || !req || !!req.missing;
        const cap = b.closest('.wn5-pline') && b.closest('.wn5-pline').querySelector('.wn5-pcap');
        let text = it ? _plusWhy(st, it, req) : 'Δεν στέλνεται: ανανέωσε τον πίνακα';
        // entry test 25/11 (finding 1): the same 3-line «… είναι σε άλλο δρομολόγιο …» stood under every line; the
        // busy warning (amber, the save stays on) is said once above the list, each distinct sentence once
        const ln = b.closest('.wn5-pline');
        if (text && text.warn) { if (!(ln && ln.hidden) && !busy.includes(text.warn)) busy.push(text.warn); text = null; }
        let m = cap && cap.querySelector('.wn5-why');
        if (!text) { if (m) m.remove(); }
        else if (cap) {
          if (!m) { m = document.createElement('span'); m.className = 'wn5-miss wn5-why'; cap.appendChild(m); }
          m.textContent = text.warn || text;
          m.classList.toggle('wn5-soft', !!text.warn);
        }
      }
      const top = d.body.querySelector('[data-pbusy]');
      if (top) { top.textContent = busy.join(' '); top.hidden = !busy.length; }
    };
    const draw = () => {
      for (const x of d.dlg.querySelectorAll('.wi4-dlg-hd .wn5-seg button')) x.classList.toggle('on', x.dataset.v === st.mode);
      let h = '';
      if (st.mode === 'new') {
        h += '<p class="wn5-miss">Η σύντομη φόρμα ανοίγει με τη φόρμα εθνικής v5.</p>';
      } else {
        // Figma 2011:10315/10316 (ΚΑΘΟΔΟΣ only; the ΑΝΟΔΟΣ frame 10446 has no hint): what «Νέα παραγγελία» pre-fills.
        // Drawn only once the form exists, as the ΠΡΟΡΥΘΜΙΣΗ; an unassigned cycle has no truck to name, so it is left out.
        if (!anod && !st.rota && typeof WN5Form !== 'undefined' && typeof WN5Form.openOrder === 'function') {
          const truck = box.cls === 'un' ? null : box.l1.split(' · ')[0];
          h += '<div class="wn5-grey wn5-phint">«Νέα παραγγελία» ανοίγει τη σύντομη φόρμα με ' + _esc(_dayShort(st.day)) + ', ΚΑΘΟΔΟ'
            + (truck ? ' και ' + _esc(truck) : '') + ' έτοιμα· τιμή, παλέτες και παράθυρο μπαίνουν και αργότερα.</div>';
        }
        // Entry test 25/11 (finding 1): the ΑΝΟΔΟΣ list grew to ~70 requests, so it has the search of the ΚΑΘΟΔΟΣ too
        // (Figma 2011:10446 had none: it drew the requests of one day). «-6865» finds the international ending in 6865.
        h += '<input type="search" class="wn5-dq" data-q placeholder="' + (anod && !st.rota ? 'Αναζήτηση (πελάτης, σημείο, αριθμός ή -τελευταία ψηφία)' : 'Αναζήτηση στην αναμονή (πελάτης, σημείο, VS)') + '" value="' + _esc(st.q) + '">';
        // the busy driver / truck / trailer, said once above the list (filled by d.refresh), never under every line
        h += '<div class="wn5-miss wn5-soft wn5-pbusy" data-pbusy hidden></div>';
        if (!st.hubStop && st.groups.some((g) => g.items.some((it) => !it._ro && _needs(it, false, hub).some((n) => n.hub)))) {
          h += '<div class="wn5-hubwin"><span>' + (anod ? 'Άφιξη Βέροιας' : 'Παράθυρο φόρτωσης Βέροιας') + '</span>'
            + '<input class="wn5-hm" data-hub="from" placeholder="ΗΗ:ΛΛ" value="' + _esc(st.hubFrom) + '"> – <input class="wn5-hm" data-hub="to" placeholder="ΗΗ:ΛΛ" value="' + _esc(st.hubTo) + '">'
            + '<small>κενό: όλη η ημέρα · στην ημέρα Βέροιας κάθε φορτίου</small></div>';
        }
        // «none» only when every day of the trip was read: a day not read is never said to have nothing (code review r7)
        if (!st.groups.length && !(st.beyond && st.beyond.state !== 'ok')) h += '<p class="wn5-none">' + (st.rota ? 'Κανένα εθνικό φορτίο σε αναμονή' + (st.rotaFrom ? ' από ' + _esc(_dayShort(st.rotaFrom)) + ' και μετά' : '') + '.' : 'Καμία παράδοση σε αναμονή για αυτό το σκέλος.') + '</p>';
        st.groups.forEach((g, gi) => { h += '<div class="wn5-grp-h" data-gh="' + gi + '">' + _esc(g.head) + (g.chip ? '<span class="wn5-grp-c">' + _esc(g.chip) + '</span>' : '') + '<span class="wn5-grp-s">' + _esc(g.sub) + '</span></div>' + g.items.map((it) => _plusLineHTML(st, it).replace('<div class="wn5-pline', '<div data-g="' + gi + '" class="wn5-pline')).join(''); });
        // F53: the days after the loaded week: being read, or not read (with the base's words) — never a silent gap;
        // under the list, so its going away and the lines read later move nothing above it
        if (st.beyond && st.beyond.state !== 'ok') {
          const days = _dayShort(st.beyond.from) + (st.beyond.to !== st.beyond.from ? '–' + _dayShort(st.beyond.to) : '');
          h += st.beyond.state === 'loading' ? '<p class="wn5-grey" data-beyond="loading">Αναμονή ' + _esc(days) + ': φορτώνει…</p>'
            : '<p class="wn5-miss" data-beyond="' + st.beyond.state + '">Αναμονή ' + _esc(days) + ': δεν διαβάστηκε ('
              + _esc(st.beyond.state === 'cut' ? 'πάνω από 3 εβδομάδες' : (st.beyond.err && st.beyond.err.message) || 'σφάλμα') + ')</p>';
        }
        if (!st.groups.some((g) => g.items.some((it) => !it._ro && same(it))) && fIt) h += '<p class="wn5-miss" data-focus-miss>Το φορτίο που έσυρες δεν μπαίνει σε αυτή την πλευρά από εδώ — άνοιξε την «Ανάθεση» της γραμμής του.</p>';
        // Figma 2011:10022 (ΑΝΟΔΟΣ): «ΠΡΟΡΥΘΜΙΣΗ · Άδειες παλέτες · εθνική 1 € · Άνοιγμα» — the T20 form prefilled (Ε-39).
        // Drawn only once the form exists, so no dead line before T20.
        // what the rota list left out by date, said (never a silent «none»: the Weekly International's own rule)
        if (st.rota && st.rotaCut) h += '<p class="wn5-grey" data-rota-cut>Εκτός λίστας: ' + st.rotaCut + ' που φορτώνουν πριν τις ' + _esc(_dayShort(st.rotaFrom)) + '</p>';
        if (anod && !st.rota && typeof WN5Form !== 'undefined' && typeof WN5Form.openOrder === 'function') {
          // one line from the row's 24px inset (2011:10488): label · sub, then «Άνοιγμα» at the right — not the Δ1
          // candidate grid, whose empty 176px box column pushed the text 200px in and stacked it
          h += '<div class="wn5-grp-h">ΠΡΟΡΥΘΜΙΣΗ</div><div class="wn5-cand wn5-preset" data-line="preset"><span class="wn5-preset-m"><b>Άδειες παλέτες · εθνική 1 €</b>'
            + '<span>πελάτης, σημείο, ποσότητα</span></span><button type="button" class="wi4-btn sm" data-act="preset">Άνοιγμα</button></div>';
        }
        // the closing grey band of the ΚΑΘΟΔΟΣ frame (2011:10444); the ΑΝΟΔΟΣ frame has none (it has no stock)
        // Approved copy of 2011:10445; «(π.χ. …)» names the first arriving VS of this list (none → left out, never invented).
        // The T21 sentence («Αλλαγές ή αφαίρεση: κλικ στο σκέλος → φόρμα σκέλους.») joins with the leg form.
        if (!anod && !st.rota) {
          const vsEx = st.groups.find((g) => g.items.some((it) => it.kind === 'vs_import' && it.reference));
          const eg = vsEx ? ' (π.χ. ' + vsEx.items.find((it) => it.kind === 'vs_import' && it.reference).reference + ')' : '';
          h += '<p class="wn5-grey wn5-pnote">Προειδοποίηση, όχι άρνηση. Ποσότητα («πόσες») μόνο για απόθεμα που είναι ήδη στη Βέροια (owner 21/10): το υπόλοιπο μένει απόθεμα. Φορτίο που φτάνει' + _esc(eg) + ' μπαίνει ολόκληρο· για σπάσιμο → «⋯ Σπάσε…» στη γραμμή ΠΡΟΣ ΑΝΑΘΕΣΗ.</p>';
        }
      }
      d.body.innerHTML = h;
      filter();
      d.refresh();
      _place(d);
    };
    d.dlg.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-act]');
      if (!b || b.disabled || !_live()) return;
      const a = b.dataset.act;
      if (a === 'seg') {
        st.mode = b.dataset.v === 'new' ? 'new' : 'wait';
        if (st.mode === 'new' && typeof WN5Form !== 'undefined' && typeof WN5Form.openOrder === 'function') {
          _close(d);
          WN5Form.openOrder({ side, day: st.day, rtId: st.rtId, veroia: sd && sd.veroia ? { from: _t(sd.veroia.from), to: _t(sd.veroia.to) } : undefined });
          return;
        }
        draw();
      } else if (a === 'preset') {
        _close(d);
        WN5Form.openOrder({ side, day: st.day, rtId: st.rtId, veroia: sd && sd.veroia ? { from: _t(sd.veroia.from), to: _t(sd.veroia.to) } : undefined, preset: 'empties' });
      } else if (a === 'save') {
        if (d.settle && performance.now() < d.settle) return;
        const it = byId(_id(b.dataset.piece));
        const req = it && _plusReq(st, it);
        // Π2: with accept_busy when the line shows the overlap now (one press)
        // no line drawn = nothing shown: '' never pre-accepts (undefined would skip the check, code review high)
        const shown = (d.body.querySelector('[data-pbusy]:not([hidden])') || {}).textContent || '';
        if (req && !req.missing) {
          const notes = _joinNotes(st, it, req);
          const said = 'Προστέθηκε στο σκέλος' + (notes.length ? ' · ' + notes.map(_joinText).join(' · ') : '');
          _send(d, _busySend(req, _reqBusy(req, st.cyc), shown), said, { intl: true, current: () => { const it2 = byId(_id(b.dataset.piece)); return it2 && _plusReq(st, it2); },
            // finding 2 (25/11): a truck of 4 pieces was 4 openings and 4 searches — the window opens again on the
            // new board (its x/33 and list as they are now), with the search and the joined-day note kept
            keep: () => _plusAgain(d, st, notes) });
        }
      }
    });
    d.dlg.addEventListener('input', (ev) => {
      const el = ev.target;
      if (el.matches('[data-q]')) { st.q = el.value; filter(); return; }   // filter() refreshes
      if (el.matches('[data-hub]')) {
        // each line's red «Λείπει: …» follows the field in d.refresh below
        if (el.dataset.hub === 'from') st.hubFrom = el.value; else st.hubTo = el.value;
      } else if (el.matches('[data-take]')) {
        const pid = _id(el.dataset.take); st.take[pid] = el.value;
        const it = byId(pid), chips = el.closest('.wn5-pline').querySelector('.wn5-pchips');
        if (it && chips) chips.innerHTML = _plusChips(st, it);
      } else return;
      d.refresh();
    });
    draw();
    _gate(d);
    if (st.beyond) {
      // a throw outside the reads is said as a failed read too, never a «φορτώνει…» that stays (code review r2)
      const fail = (e) => { _log(e, 'WN5Act plus more'); st.beyond.state = 'failed'; st.beyond.err = e; };
      _plusMore(st, week).catch(fail).then(() => {
        if (d.closed) return;
        // the redraw keeps what was typed (st holds it) and the field the user is in
        const a = document.activeElement;
        const sel = a && d.body.contains(a) ? (a.matches('[data-q]') ? '[data-q]' : a.dataset.hub ? '[data-hub="' + a.dataset.hub + '"]'
          : a.dataset.take ? '[data-take="' + a.dataset.take + '"]' : null) : null;
        st.groups = _plusGroups(st);
        if (st.mode !== 'wait') return;
        const top = [d.body.scrollTop, d.dlg.scrollTop];
        draw();
        d.body.scrollTop = top[0]; d.dlg.scrollTop = top[1];
        // a press aimed before the redraw is not taken for a line it now lands on (code review r8): 400 ms
        d.settle = performance.now() + 400;
        const back = sel && d.body.querySelector(sel);
        if (back) { back.focus(); try { back.setSelectionRange(back.value.length, back.value.length); } catch (_) { /* search inputs */ } }
      }).catch((e) => _log(e, 'WN5Act plus more draw'));
    }
    if (fIt) {
      const ln = d.body.querySelector('.wn5-pline.wn5-pfocus');
      if (ln && ln.scrollIntoView) ln.scrollIntoView({ block: 'nearest' });
    }
    // the city under each place comes from the catalogue (Ε-2): filled in place when it is read, never a redraw (a
    // typed «πόσες» or search stays as it is); without the catalogue the line keeps the place alone
    if (typeof PlanIds !== 'undefined') {
      PlanIds.load().then((res) => {
        if (!res || !res.ok || d.closed) return;
        for (const x of d.body.querySelectorAll('[data-city]')) { const loc = _id(x.dataset.city); if (loc) x.textContent = _placeCity(loc); }
        for (const ln of d.body.querySelectorAll('.wn5-pline[data-piece]')) {
          const it = byId(_id(ln.dataset.piece));
          if (it) { const loc = st.side === 'ANODOS' ? it.position_location_id : it.nat_to_location_id; ln.dataset.s = _norm([it.client, it.reference, _placeName(loc), _placeCity(loc)].join(' ')); }
        }
      }, (e) => _log(e, 'WN5Act plus PlanIds'));
    }
    return d;
  };
  ACTS.plus = (el) => { const row = el.closest('.wn5-row[data-rt]'); WN5Act.plus(_id(row && row.dataset.rt), el.dataset.side, el); };

  // ═══ T14 · «Μεταφορά σε…» (Δ6): the Δ1 list in mode 'move', then the two steps ═══
  // What a moved piece needs on its new side, read from the SOURCE cycle (072:1208-1215: where its first moved leg
  // picks up, where it ends): its load stop and its unload stop there, with their windows.
  function _moveParts(src, pieceIds, hub) {
    const needs = [], items = [];
    for (const pid of pieceIds) {
      let pick = null, drop = null, leg = null;
      for (const s of src.stops || []) for (const l of s.legs || []) {
        if (l.piece_id !== pid) continue;
        if (l.act === 'load' && !pick) { pick = s; leg = l; }
        if (l.act === 'unload') drop = s;
      }
      if (!pick || !drop) continue;
      needs.push({ loc: pick.location_id, from: pick.planned_from, to: pick.planned_to, hub: pick.location_id === hub, own: true },
                 { loc: drop.location_id, from: drop.planned_from, to: drop.planned_to, hub: drop.location_id === hub, own: true });
      items.push({ piece_id: pid, side: pick.side, pallets: leg.pallets, client: leg.client, reference: leg.reference, pickHub: pick.location_id === hub,
        dropLoc: drop.location_id, dropName: drop.location_id === hub ? 'Βέροια' : (drop.location || null), dropFrom: drop.planned_from || null });
    }
    return { needs, items };
  }
  KIT.moveParts = _moveParts;   // the drag of a point (wn5_edit.js): one reading of «what a moved piece needs»

  // Where the board shows the pieces after ✈ «Σπάσιμο»: «ΠΡΟΣ ΑΝΑΘΕΣΗ» (owner 8/12: the Veroia board that listed some
  // of them «για μοίρασμα» is gone; every piece at Veroia without a truck is such a row)
  const _whereBack = () => 'Οι παραδόσεις γύρισαν στη Βέροια ως ΠΡΟΣ ΑΝΑΘΕΣΗ';

  WN5Act.move = async function move(from, ctx) {
    ctx = ctx || {};
    const src = _cycle(_id(from && from.rt_id));
    if (!src) { WN5Act.strip(ctx.host || _boardHost(), _clientErr('rt_missing', 'Ο κύκλος δεν είναι στο board που φορτώθηκε — ανανέωσε')); return null; }
    const hub = _hubId();
    let pieceIds;
    if (Array.isArray(from.piece_ids)) pieceIds = from.piece_ids.map(_id).filter(Boolean);
    else {
      // a whole side: its loads whose delivery is not done (an executed leg stays, 072:1098)
      const side = from.side === 'ANODOS' ? 'ANODOS' : 'KATHODOS';
      const done = new Set((src.stops || []).filter((s) => s.executed).map((s) => s.stop_id));
      const dropOf = new Map();
      for (const s of src.stops || []) for (const l of s.legs || []) if (l.act === 'unload') dropOf.set(l.piece_id, s.stop_id);
      pieceIds = [...new Set((src.stops || []).filter((s) => s.side === side).flatMap((s) => (s.legs || []).filter((l) => l.act === 'load' && !done.has(dropOf.get(l.piece_id))).map((l) => l.piece_id)))];
    }
    const mp = _moveParts(src, pieceIds, hub);
    const side = from.side || (mp.items[0] && mp.items[0].side) || 'KATHODOS';
    const r = _row(src.rt_id);
    const sd = _sideOfRow(r, side);
    // Figma 2013:7751/7752: «Μεταφορά σε… · Phi Deli · 9π» over «VS-118 · ΚΑΘΟΔΟΣ · παράδοση Τρί 13/10» — where it
    // goes and how much, then which load, which side, which delivery day. Never the client (the Δ1 rule of T12).
    const sideW = side === 'ANODOS' ? 'ΑΝΟΔΟΣ' : 'ΚΑΘΟΔΟΣ';
    const whole = !Array.isArray(from.piece_ids);
    const pal = _sum(mp.items.map((x) => x.pallets)), palUnk = _unkN(mp.items.map((x) => x.pallets));
    const drops = [...new Set(mp.items.map((x) => x.dropLoc))];
    const place = mp.items[0] ? (mp.items[0].dropName || _placeName(mp.items[0].dropLoc)) : '—';
    const refs = [...new Set(mp.items.map((x) => x.reference).filter(Boolean))].join(', ') || '—';
    const firstDrop = mp.items.map((x) => x.dropFrom).filter(Boolean).sort((a, b) => new Date(a) - new Date(b))[0];
    const head = whole ? 'όλη η ' + sideW + ' · ' + _palU(pal, palUnk) + 'π' : place + (drops.length > 1 ? ' +' + (drops.length - 1) : '') + ' · ' + _palU(pal, palUnk) + 'π';
    const meta = [whole ? _cycLabel(src) : refs, sideW, whole ? mp.items.length + (mp.items.length === 1 ? ' παράδοση' : ' παραδόσεις') : null,
      firstDrop ? 'παράδοση ' + _dayShort(_ymdOf(firstDrop)) : null].filter(Boolean).join(' · ');
    const what = whole ? 'όλη η ' + sideW + ' · ' + _cycLabel(src) : refs + ' · ' + place;
    const tx0 = _cycText(src, r);
    const srcAfter = r ? { label: src.trip_type === 'PARTNER' ? tx0.l1 : (src.truck || tx0.l1), before: _sidePal(r, side), unk: _sideUnk(r, side) } : null;
    const st = { mode: 'move', from: _copy(from), side, day: ctx.day || (sd && sd.day) || WN5L.loadDayOf(r) || src.date_start, skipRt: src.rt_id,
      rtId: null, group: null, pieces: null, items: _copy(mp.items), needs: _copy(mp.needs), pallets: pal, palUnk,
      allHub: mp.items.length > 0 && mp.items.every((x) => x.pickHub), cyc: {}, rows: [], road: [], free: [], trailers: [], drivers: [], partners: [],
      ids: { ok: false }, pick: null, trailer: null, driver: null, partner: null, rateTxt: '', hubFrom: '', hubTo: '', filter: 'all', q: '', ref: '',
      what, meta, src: srcAfter };
    if (ctx.direct === 'wait') {
      // ✈ «Σπάσιμο παραγγελιών → Βέροια»: no list of candidates, straight to the two steps — ONLY when every
      // delivery loads at Veroia. target {wait:true} sends a piece back to where it stands (072:1162): for a load
      // picked up elsewhere that is not Veroia, and a line saying «στη Βέροια» would lie (principles 1, 2). So: a
      // visible refusal on the board, and nothing is sent.
      // No undelivered load on the ΚΑΘΟΔΟΣ (all delivered, or none): «φορτώνει και αλλού» would be untrue — its own line.
      if (!mp.items.length) {
        WN5Act.strip(ctx.host || _boardHost(), _clientErr('nothing_to_split', 'Δεν υπάρχουν παραδόσεις της ΚΑΘΟΔΟΥ για σπάσιμο · ' + _cycLabel(src)));
        return null;
      }
      if (!st.allHub) {
        WN5Act.strip(ctx.host || _boardHost(), _clientErr('not_all_hub', 'Το «Σπάσιμο παραγγελιών → Βέροια» θέλει όλες τις παραδόσεις της ΚΑΘΟΔΟΥ να φορτώνουν στη Βέροια· ' + _cycLabel(src) + ' φορτώνει και αλλού — άνοιξε το σκέλος και «Μεταφορά σε…»'));
        return null;
      }
      // the body of the «ΑΛΛΟ» line itself (one builder for both ways to the same act, principle 3)
      const req = _assignReq(st, 'wait');
      const out = await WN5Act.twoStep({ method: req.method, path: req.path, body: req.body, kind: 'move',
        title: 'Σπάσιμο παραγγελιών → Βέροια · ' + _cycLabel(src), verb: 'Μεταφορά', host: ctx.host });
      // the words follow the re-read board (_afterSave reloads first), never the promise of the menu line
      if (out) await _afterSave(out, _whereBack, { intl: true });
      return out;
    }
    if (ctx.direct === 'unlink') {
      // a rota leg (owner 8/11, WN5.rotaMenu «Αποσύνδεση από το δρομολόγιο»): this load back to waiting (ΕΠΟΜΕΝΑ),
      // where it stands — the same «ΑΛΛΟ» body and two steps as above, without the split's «all at Veroia» rule (a
      // rota load is picked up at its own place by design). Nothing to send = said, never a silent nothing.
      if (!mp.items.length) {
        WN5Act.strip(ctx.host || _boardHost(), _clientErr('nothing_to_unlink', 'Το σκέλος δεν βρέθηκε στο δρομολόγιο που φορτώθηκε — ανανέωσε'));
        return null;
      }
      const req = _assignReq(st, 'wait');
      const out = await WN5Act.twoStep({ method: req.method, path: req.path, body: req.body, kind: 'move',
        title: 'Αποσύνδεση από το δρομολόγιο · ' + what, verb: 'Αποσύνδεση', host: ctx.host });
      if (out) await _afterSave(out, _whereBack, { intl: true });
      return out;
    }
    await _loadCands(st);
    return _picker(st, 'move', 'Μεταφορά σε… · ' + head);
  };

  // ═══ T15 · «Καθαρισμός ανάθεσης» (Δ5 2053:8079): two steps on POST /plan/rt/:id/clear ═══
  // «Τι θα γίνει» of Δ5 (2053:8081), what plan_rt_clear does (decision 12, 072:1837-1896): the vehicle leaves the
  // WHOLE cycle — truck and driver only, never the trailer, and the cycle number once (the truck's other cycles
  // stay); the deliveries of the ΚΑΘΟΔΟΣ and the loadings of the ΑΝΟΔΟΣ stay together as ΠΡΟΣ ΑΝΑΘΕΣΗ; a payroll
  // line with an amount is deleted; cost lines stay without a cycle and the desk gets a costs_without_rt notice.
  function _clearWhat(c, r, list) {
    const who = c.trip_type === 'PARTNER' ? [c.partner].filter(Boolean) : [c.truck, c.driver].filter(Boolean);
    const no = r && r.cycleNo;
    let from = 'από όλο τον κύκλο (κάθοδος + άνοδος)';
    if (no && no.m > 1) {
      const rest = [];
      for (let k = 1; k <= no.m; k++) if (k !== no.n) rest.push(k + '/' + no.m);
      from = 'από τον κύκλο ' + no.n + '/' + no.m + '· ' + (rest.length === 1 ? 'ο ' + rest[0] + ' μένει' : 'οι ' + rest.join(', ') + ' μένουν');
    }
    const rows = [(who.length ? who.join(' · ') : 'η ανάθεση') + (who.length > 1 ? ' βγαίνουν ' : ' βγαίνει ') + from];
    const days = (pts) => {
      const d = [...new Set(pts.map((p) => p.day).filter(Boolean))].sort();
      return d.length ? ' (' + _dayShort(d[0]) + (d.length > 1 ? '–' + _dayShort(d[d.length - 1]) : '') + ')' : '';
    };
    const del = (r && r.kath && r.kath.to) || [], load = (r && r.anod && r.anod.from) || [];
    const parts = [];
    if (del.length) parts.push(del.length + (del.length === 1 ? ' παράδοση' : ' παραδόσεις') + days(del));
    if (load.length) parts.push(load.length + (load.length === 1 ? ' φόρτωση' : ' φορτώσεις') + ' ΑΝΟΔΟΥ' + days(load));
    rows.push(parts.length ? parts.join(' + ') + (del.length + load.length > 1 ? ' → μαζί ΠΡΟΣ ΑΝΑΘΕΣΗ' : ' → ΠΡΟΣ ΑΝΑΘΕΣΗ')
      : 'οι στάσεις του κύκλου → ΠΡΟΣ ΑΝΑΘΕΣΗ');
    if (list.some((x) => x && x.kind === 'payroll_amount')) rows.push('η μισθοδοσία του κύκλου σβήνεται');
    return rows.concat(_costRows(list, true));
  }
  // «DKV: οι 2 γραμμές μένουν χωρίς δρομολόγιο» per costs item; « → ειδοποίηση» where the act raises the notice
  // (Δ5 / H6 clear: Φ2 decision 13). H4 removal draws it without: whether a removal raises one is Φ3's (DKV-3).
  function _costRows(list, notice) {
    const rows = [];
    for (const x of list) {
      if (!x || x.kind !== 'costs') continue;
      const n = typeof x.count === 'number' ? x.count : null;
      rows.push((x.pay_source || 'Έξοδα') + ': ' + (n === 1 ? 'η 1 γραμμή μένει' : 'οι ' + (n === null ? '' : n + ' ') + 'γραμμές μένουν')
        + ' χωρίς δρομολόγιο' + (notice ? ' → ειδοποίηση' : ''));
    }
    return rows;
  }
  KIT.costRows = _costRows;
  // H6 «Καθαρισμός ανάθεσης» on a cycle with segments (Figma 2147:7746, decision 12): every segment goes and the cycle
  // keeps ONE segment without assignment; loads and stops stay. names = the segment labels as the card shows them.
  function _clearSegWhat(names, list) {
    const rows = ['σβήνονται και τα ' + names.length + ' τμήματα (' + names.join(', ') + ')', 'ο κύκλος μένει με ένα τμήμα χωρίς ανάθεση'];
    const pay = list.filter((x) => x && x.kind === 'payroll_amount').length;
    if (pay > 1) rows.push('οι ' + pay + ' γραμμές μισθοδοσίας σβήνονται');
    else if (pay === 1) rows.push('η μισθοδοσία του κύκλου σβήνεται');
    return rows.concat(_costRows(list, true), ['φορτία και στάσεις δεν αλλάζουν']);
  }
  // opts.segs (the cycle card, T26): the labels of a cycle's segments. With two or more, the H6 dialog: the RT code in
  // the title (several vehicles), no Δ5 line, the segment rows, the token note, and the list always shown before the
  // clear — even with no document, the segments that go are said before anything is written.
  WN5Act.clear = async function clear(rtId, opts) {
    const c = _cycle(_id(rtId));
    if (!c) { WN5Act.strip(_boardHost(), _clientErr('rt_missing', 'Ο κύκλος δεν είναι στο board που φορτώθηκε — ανανέωσε')); return null; }
    const segs = opts && Array.isArray(opts.segs) && opts.segs.length > 1 ? opts.segs.slice() : null;
    const r = _row(c.rt_id);
    const box = _cycText(c, r);
    const no = r && r.cycleNo ? ' · κύκλος ' + (r.cycleNo.m > 1 ? r.cycleNo.n + '/' + r.cycleNo.m : r.cycleNo.n) : '';
    const out = await WN5Act.twoStep(segs ? {
      method: 'POST', path: '/plan/rt/' + c.rt_id + '/clear', body: {}, kind: 'clear', danger: true, verb: 'Καθαρισμός',
      title: 'Καθαρισμός ανάθεσης · ' + _cycLabel(c) + ';', ask: true, note: true,
      what: (list) => _clearSegWhat(segs, list),
    } : {
      method: 'POST', path: '/plan/rt/' + c.rt_id + '/clear', body: {}, kind: 'clear', danger: true, verb: 'Καθαρισμός',
      title: 'Καθαρισμός ανάθεσης · ' + box.l1.split(' · ')[0] + no + ';',
      // Δ5's own words (Ε-8): after 072b a breakdown is a vehicle change of the cycle card (decision 36)
      intro: ['Λάθος ανάθεση: ό,τι καθαρίζεται, δεν έγινε. Βλάβη: «Αλλαγή οχήματος» στην καρτέλα κύκλου.'],
      what: (list) => _clearWhat(c, r, list),
    });
    // a costs_without_rt notice goes to the national desk: it shows in the notices strip after the re-read
    if (out) await _afterSave(out, 'Καθαρίστηκε η ανάθεση', { rt: c.rt_id });
    return out;
  };

  // ═══ T16 · the date panel Δ4 (Figma 2053:7837): a dry run per change, the same body on save ═══
  const MONTHS = ['Ιανουάριος', 'Φεβρουάριος', 'Μάρτιος', 'Απρίλιος', 'Μάιος', 'Ιούνιος', 'Ιούλιος', 'Αύγουστος', 'Σεπτέμβριος', 'Οκτώβριος', 'Νοέμβριος', 'Δεκέμβριος'];
  const WD = ['Δε', 'Τρ', 'Τε', 'Πε', 'Πα', 'Σα', 'Κυ'];
  const _utc = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  const _dayDiff = (a, b) => Math.round((_utc(b) - _utc(a)) / 86400000);
  // the same wall time N days later in Athens (display and explicit stops; the base shifts by an interval)
  const _shiftIso = (iso, n) => { const p = _parts(iso); return p ? _iso(_addDays(p.ymd, n), p.hm) : iso; };
  // 086: «Αποθήκευση έτσι κι αλλιώς» on a busy conflict = the same body with accept_busy, dry run and save alike (the
  // key compares the bodies, so the flag is part of it); a new day or window drops it (it accepted THAT overlap)
  function _dateBody(st) {
    const b = _dateBody0(st);
    if (b && st.accept) b.accept_busy = true;
    if (b && st.expect !== undefined) b.expect_change = st.expect;   // 110: as the board showed it when the panel opened
    return b;
  }
  function _dateBody0(st) {
    if (st.one) {
      // F29 (live 28/10): ONE stop of the cycle, any place — its own day and window as stops[] alone (plan_rt_update
      // 072:1714-1723, step 1), no shift: nothing else of the side moves. The window's hours go on the chosen day.
      const f1 = _hhmm(st.from), t1 = _hhmm(st.to), day = st.sel || st.cur;
      if (!f1 || !t1 || (day === st.cur && f1 === st.from0 && t1 === st.to0)) return null;
      const w = _win(day, f1, t1);
      return { stops: [{ stop_id: st.vStop.stop_id, planned_from: w[0], planned_to: w[1] }] };
    }
    const delta = st.sel ? _dayDiff(st.cur, st.sel) : 0;
    const f = _hhmm(st.from), t = _hhmm(st.to);
    const stops = [];
    // a new Veroia window on the stop's OLD day: the base applies stops, then the shift (072:1714-1733)
    if (st.vStop && f && t && (f !== st.from0 || t !== st.to0)) {
      const w = _win(st.vDay, f, t);
      stops.push({ stop_id: st.vStop.stop_id, planned_from: w[0], planned_to: w[1] });
    }
    // ☐ ANODOS too: its stops explicit in the SAME body (one shift per body; one save = one act, Ε-4)
    if (delta && st.alsoAnod) for (const s of st.anodStops) stops.push({ stop_id: s.stop_id, planned_from: _shiftIso(s.planned_from, delta), planned_to: _shiftIso(s.planned_to, delta) });
    const body = {};
    if (stops.length) body.stops = stops;
    if (delta) body.shift = { side: st.side, delta: delta + ' days' };
    return Object.keys(body).length ? body : null;
  }
  // a Veroia window edited into something that is not ΗΗ:ΛΛ: _dateBody leaves it out, so with a new day the save would
  // send the shift alone and drop the typed hour unseen (principle 1) — the save stays off and says so
  const _dateBadWin = (st) => !!st.vStop && (st.from !== st.from0 || st.to !== st.to0) && (!_hhmm(st.from) || !_hhmm(st.to));
  // why «Αποθήκευση» of the date panel is off (owner 28/10): nothing changed, an hour that is not ΗΗ:ΛΛ, the dry run
  // still out, refused (its strip) or a conflict (its line on the right)
  function _dateWhy(st, body) {
    if (_dateBadWin(st)) return 'Λείπει: παράθυρο σε μορφή ΗΗ:ΛΛ';
    // a preview with warnings saves (093: the base keeps them, with a trace): said beside the save, amber ({ warn })
    if (body && st.okFor === JSON.stringify(body) && rtSaveBody(st.dryBody, st.dryAnswer)) {
      return st.preview && (st.preview.warnings || []).length ? { warn: 'Αποθηκεύεται με προειδοποίηση · δες δεξιά' } : null;
    }
    if (!body) return 'Λείπει: άλλη ημέρα ή νέο παράθυρο';
    if (st.err) return 'Δεν αποθηκεύεται: δες το μήνυμα πάνω';
    if (st.preview && st.preview.conflict) return 'Δεν αποθηκεύεται: σύγκρουση, δες δεξιά';
    if (st.dryAnswer && !rtSaveBody(st.dryBody, st.dryAnswer)) return 'Δεν αποθηκεύεται: η προεπισκόπηση ήρθε χωρίς επιβεβαίωση';
    return 'Περιμένει την προεπισκόπηση…';
  }
  function _calHTML(st) {
    const y = st.view[0], m = st.view[1];
    const lead = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7;        // Monday first
    const days = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
    let h = '<div class="wn5-cal"><div class="wn5-cal-h"><button type="button" class="wi4-link" data-act="mon" data-d="-1" aria-label="Προηγούμενος μήνας">‹</button>'
      + '<span>' + MONTHS[m] + ' ' + y + '</span><button type="button" class="wi4-link" data-act="mon" data-d="1" aria-label="Επόμενος μήνας">›</button></div><div class="wn5-cal-g">'
      + WD.map((w) => '<span class="wn5-cal-w">' + w + '</span>').join('');
    for (let i = 0; i < lead; i++) h += '<span></span>';
    for (let dd = 1; dd <= days; dd++) {
      const ymd = y + '-' + String(m + 1).padStart(2, '0') + '-' + String(dd).padStart(2, '0');
      // Figma 2053:7881: once another day is chosen, the cycle's own day keeps a dashed ring (what it was)
      const cls = (ymd === (st.sel || st.cur) ? ' sel' : '') + (st.sel && ymd === st.cur ? ' orig' : '') + (ymd === st.today ? ' today' : '');
      h += '<button type="button" class="wn5-cal-d' + cls + '" data-act="day" data-day="' + ymd + '">' + dd + '</button>';
    }
    // the last week runs to Sunday with the next month's first days, greyed and not a choice (Figma «1» after 31)
    const tail = (7 - ((lead + days) % 7)) % 7;
    for (let dd = 1; dd <= tail; dd++) h += '<span class="wn5-cal-d out" aria-hidden="true">' + dd + '</span>';
    return h + '</div></div>';
  }
  const _dayHm = (iso) => DOW[_dow(_ymdOf(iso))] + ' ' + _hm(iso);                // «Τετ 12:00»
  // one result row (Figma 2053:7939-7950): the name, under it «old day → » and the new value in blue
  const _resLi = (name, old, now, attr) => '<li' + (attr || '') + '><div class="wn5-res-n">' + name + '</div><div class="wn5-res-s">' + _esc(old)
    + (now == null ? '' : ' → <b>' + _esc(now) + '</b>') + '</div></li>';
  // a cycle of the loaded board by its RT code (plates · n/m, its rt for «Ανάθεση n/m…»); null when not on it
  function _cycleByCode(code) {
    const c = code ? _cycles().find((x) => x.code === code) : null;
    if (!c) return null;
    const r = _row(c.rt_id);
    // «2/2» only when the truck has more than one cycle (Figma 2053:8076); a lone cycle is named by its plates
    const no = r && r.cycleNo && r.cycleNo.m > 1 ? r.cycleNo.n + '/' + r.cycleNo.m : null;
    return { rtId: c.rt_id, no, start: c.start_at, label: [_cycText(c, r).l1.split(' · ')[0], no].filter(Boolean).join(' · ') };
  }
  // What a conflict can honestly name. 072 sends next_rt:null with EVERY conflict (072:1820-1824), so the row is
  // never built on next_rt. Only truck_busy / driver_busy carry the other cycle, its RT code in conflict.detail
  // (plan_h_busy, 072:1434-1450; the Worker keeps detail). It is «Επόμενος κύκλος», with the way out and
  // «Ανάθεση…», only when it starts after this cycle; an earlier one is named neutrally. Any other code (a window,
  // a constraint name, a busy code without detail): the Worker's words alone, nothing guessed (principle 8).
  const BUSY_WHO = { truck_busy: 'φορτηγό', driver_busy: 'οδηγό' };
  function _conflictOf(st, cf) {
    if (!cf || !Object.prototype.hasOwnProperty.call(BUSY_WHO, cf.code) || cf.detail == null || !String(cf.detail).trim()) return null;
    const code = String(cf.detail).trim();
    const o = _cycleByCode(code);
    const self = _cycle(st.rtId);
    const next = !!(o && o.start && self && self.start_at) && new Date(o.start) > new Date(self.start_at);
    return { label: o ? o.label : code, next, rtId: next ? o.rtId : null, no: o ? o.no : null, who: BUSY_WHO[cf.code] };
  }
  function _dateResHTML(st) {
    const body = _dateBody(st);
    if (!body) return '<p class="wn5-none">Διάλεξε ημέρα ή άλλαξε το παράθυρο.</p>';
    const delta = st.sel ? _dayDiff(st.cur, st.sel) : 0;
    const n = Math.abs(delta);
    const sgn = (delta > 0 ? '+' : '−') + n;
    let h = '<div class="wn5-cons-h">ΑΠΟΤΕΛΕΣΜΑ' + (delta ? ' · ' + sgn + (n === 1 ? ' ΗΜΕΡΑ' : ' ΗΜΕΡΕΣ') : '') + '</div><ul class="wn5-res">';
    const f = _hhmm(st.from), t = _hhmm(st.to);
    let k = 0, kathEnd = null;
    const after = new Map();
    for (const s of st.sideStops) {
      const isV = !!st.vStop && s.stop_id === st.vStop.stop_id;
      if (st.one && !isV) continue;   // F29: the one stop's line only, the others do not move
      let a = s.planned_from, b = s.planned_to;
      if (isV && f && t) { const w = _win(st.one ? (st.sel || st.vDay) : st.vDay, f, t); a = w[0]; b = w[1]; }
      if (delta && !st.one) { a = _shiftIso(a, delta); b = _shiftIso(b, delta); }
      after.set(s.stop_id, [a, b]);
      if (!kathEnd || new Date(b) > new Date(kathEnd)) kathEnd = b;
      const place = [((s.legs || [])[0] || {}).client, s.location].filter(Boolean).join(' · ');
      // numbered = the side's own work as the board numbers it (KATHODOS its deliveries, ANODOS its loadings);
      // a loading on the way (THESSALONIKI) is named, never counted as a delivery
      const no = st.num ? st.num.get(s.stop_id) : (isV ? null : ++k);
      const loads = (s.legs || []).some((l) => l.act === 'load'), unloads = (s.legs || []).some((l) => l.act === 'unload');
      const name = isV && !st.one ? (st.side === 'KATHODOS' ? 'Φόρτωση Βέροιας' : 'Βέροια · τέλος κύκλου')
        : no != null ? no + '  ' + place
        : (loads && !unloads ? 'Φόρτωση · ' : 'Παράδοση · ') + place;
      h += _resLi(_esc(name), _dayShort(_ymdOf(s.planned_from)), _dayShort(_ymdOf(a)) + ' · ' + _hmw(a, b), ' data-stop="' + _esc(s.stop_id) + '"');
      // «↳ Φόρτωση με τοπικό» under the stop it serves (Figma 2069:8573). plan_rt_update step 3 (095, owner 2/11)
      // moves its day by the days its stop moves, so a loading the evening before stays the evening before:
      // «δεν αλλάζει» only when the stop keeps its day.
      const ll = s.local_loading;
      if (ll) {
        const time = [ll.time_from, ll.time_to].filter(Boolean).map((x) => String(x).slice(0, 5)).join('–');
        const d0 = _ymdOf(s.planned_from), d1 = _ymdOf(a);
        const newDay = ll.move_date && d0 && d1 ? _addDays(ll.move_date, _dayDiff(d0, d1)) : null;
        const old = (ll.move_date ? _dayShort(ll.move_date) : '—') + (time ? ' ' + time : '');
        h += '<li class="wn5-res-loc" data-local="' + _esc(ll.local_move_id) + '"><div class="wn5-res-n">↳ Φόρτωση με τοπικό · <b>' + _esc(ll.driver || 'χωρίς οδηγό') + '</b></div>'
          + '<div class="wn5-res-s">' + _esc(old) + (ll.move_date && newDay && newDay !== ll.move_date ? ' → <b>' + _esc(_dayShort(newDay)) + '</b>' : ' · δεν αλλάζει') + '</div></li>';
      }
    }
    // own cycle without ANODOS: the empty return after the last delivery moves with it (Figma 2053:7951; board T5)
    if (st.gapStop && after.has(st.gapStop.stop_id)) {
      const g = st.gapStop, nb = after.get(g.stop_id)[1];
      const was = 'ελεύθερο από ' + _dayShort(_ymdOf(g.planned_to)) + ' ' + _hm(g.planned_to);
      h += _resLi(_esc('Κενό γύρισμα · ' + (g.location || '—')), was, nb === g.planned_to ? null : _dayShort(_ymdOf(nb)) + ' ' + _hm(nb), ' data-row="gap"');
    }
    // the ANODOS of this cycle (Figma 2053:8070-8075): stays put unless ticked; amber when the KATHODOS now ends after it starts
    // (one stop: the ANODOS never moves with it — its stops stay known, so «Κενό γύρισμα» reads the cycle as it is)
    if (delta && st.anodStops.length && !st.one) {
      const lo = st.anodLoads.length ? st.anodLoads : st.anodStops;
      const a0 = lo.reduce((x, s) => (new Date(s.planned_from) < new Date(x) ? s.planned_from : x), lo[0].planned_from);
      const b0 = lo.reduce((x, s) => (new Date(s.planned_to) > new Date(x) ? s.planned_to : x), lo[0].planned_to);
      const d0 = _dayShort(_ymdOf(a0));
      const name = _esc('ΑΝΟΔΟΣ · ' + lo.length + (lo.length === 1 ? ' φορτίο' : ' φορτία') + ' · ' + _hmw(a0, b0));
      const over = !st.alsoAnod && kathEnd && new Date(kathEnd) > new Date(a0);
      if (st.alsoAnod) h += _resLi(name, d0, _dayShort(_ymdOf(_shiftIso(a0, delta))), ' data-row="anod"');
      else h += '<li data-row="anod"' + (over ? ' class="wn5-res-warn"' : '') + '><div class="wn5-res-n">' + name + '</div><div class="wn5-res-s">'
        + _esc(d0 + (over ? ' · πριν τελειώσει η ΚΑΘΟΔΟΣ (' + _dayHm(kathEnd) + ')' : ' · δεν αλλάζει')) + '</div></li>';
      const last = st.anodStops[st.anodStops.length - 1];
      // a placeholder: the panel puts its ONE checkbox here (stable, never re-created while a preview arrives)
      h += '<li class="wn5-res-chk" data-chk data-lab="' + _esc('Μετακίνηση και της ΑΝΟΔΟΥ ' + sgn) + '" data-sub="'
        + _esc('→ ' + _dayShort(_ymdOf(_shiftIso(a0, delta))) + ' · τέλος κύκλου ως ' + _dayShort(_ymdOf(_shiftIso(last.planned_to, delta))) + ' ' + _hm(last.planned_to)) + '"></li>';
    }
    const pv = st.preview;
    if (pv) {
      if (pv.conflict) {
        // a conflict is a red line and never saves (Figma 2053:8076-8078); its name only from conflict.detail
        const cx = _conflictOf(st, pv.conflict);
        const busy = BUSY_CODES.includes(pv.conflict.code);
        const red = '<div class="wn5-res-s wn5-conflict">' + _esc(pv.conflict.message || '(' + (pv.conflict.code || 'σύγκρουση') + ')') + (busy ? '' : ' · δεν αποθηκεύεται') + '</div>'
          + (busy ? '<button type="button" class="wi4-link" data-act="accept-busy" title="' + _esc(ACCEPT_TITLE) + '">' + _esc(ACCEPT_TEXT) + '</button>' : '');
        if (!cx) h += '<li data-row="conflict">' + red + '</li>';
        else if (!cx.next) h += '<li data-row="conflict"><div class="wn5-res-n">' + _esc('Κύκλος · ' + cx.label) + '</div>' + red + '</li>';
        else h += '<li data-row="next"><div class="wn5-res-n">' + _esc('Επόμενος κύκλος · ' + cx.label) + '</div>' + red
          + '<div class="wn5-res-s">' + _esc('Άλλη ημέρα ή ανάθεση ' + (cx.no ? 'του ' + cx.no : 'του επόμενου κύκλου') + ' σε άλλο ' + cx.who + '.') + '</div></li>';
      } else if (st.accept) {
        // Π2: the trips the board named, amber (an acceptance by the user's own press keeps the generic words)
        h += '<li data-row="accepted"><div class="wn5-res-n">Επικάλυψη με άλλα δρομολόγια (φορτηγό / οδηγός)</div>' + (st.busyText
          ? '<div class="wn5-res-s wn5-why wn5-soft">' + _esc(st.busyText) + '</div></li>' : '<div class="wn5-res-s">αποδεκτή, κάθε μία · γράφεται στο ιστορικό</div></li>');
      } else if (pv.next_rt) {
        // without a conflict 072 sends the next cycle of the truck or driver (072:1796-1801)
        const nx = _cycleByCode(pv.next_rt.code);
        h += _resLi(_esc('Επόμενος κύκλος · ' + (nx ? nx.label : '—')), _dayShort(_ymdOf(pv.next_rt.start_at)) + ' ' + _hm(pv.next_rt.start_at), null, ' data-row="next"');
      } else h += '<li data-row="next"><div class="wn5-res-n">Επόμενος κύκλος · κανένας</div></li>';
    }
    h += '</ul>';
    // 072b (👤7 = β): a change that removes a vehicle handover names it here, under ΑΠΟΤΕΛΕΣΜΑ, with the base's list;
    // the save then carries that list's token (rtSaveBody). Drawn from the dry-run answer only: an edit drops it.
    const da = st.dryAnswer;
    if (da && da.needs_confirm === true) {
      h += '<ul class="wn5-cons">' + (Array.isArray(da.consequences) ? da.consequences : []).map((c) => {
        const l = WN5Lab.consequenceLine(c);
        if (l.unknown && !_unkCons.has(c && c.kind)) { _unkCons.add(c && c.kind); _log(new Error('wn5: unknown consequence ' + (c && c.kind)), 'WN5Act datePanel'); }
        // the handover's date and hour never part (T26 fidelity): «13/10 03:00» stays on one line
        return '<li data-kind="' + _esc(c && c.kind) + '"' + (l.unknown ? ' data-unknown="1"' : '') + '><span>' + _esc(l.text).replace(/\d{1,2}\/\d{1,2} \d{1,2}:\d{2}/g, (m) => '<span class="wn5-nw">' + m + '</span>') + '</span></li>';
      }).join('') + '</ul>';
    }
    if (pv) {
      for (const v of pv.vs_day || []) h += '<p class="wn5-intl">' + _esc('ενημερώνει τη διεθνή #' + v.order_id + ' · ' + _dm(String(v.from || '').slice(0, 10)) + ' → ' + _dm(String(v.to || '').slice(0, 10))) + '</p>';
      // 093 (owner 2/11): what the base only warns about (side_time: an ANODOS before the KATHODOS) saves; amber, never
      // the red of a conflict, which stays the only thing that keeps «Αποθήκευση» off
      if ((pv.warnings || []).length) h += '<ul class="wn5-cons wn5-cons-warn">' + pv.warnings.map((w) => '<li data-kind="' + _esc(w && w.code) + '">' + _esc(WN5Lab.warningLine(w).text) + '</li>').join('') + '</ul>';
    } else if (!st.err) h += '<p class="wn5-none">Διαβάζει την προεπισκόπηση…</p>';
    return h + '<p class="wn5-none wn5-res-end">' + (st.one ? 'Αλλάζει μόνο αυτή η στάση· οι άλλες στάσεις μένουν ως έχουν.' : 'Οι ώρες μένουν ίδιες· τα παράθυρα ξαναελέγχονται.') + '</p>';
  }

  // Π2: the board's overlaps of a date change: the trip's vehicles on its days before and after the change
  function _dateBusy(st, body) {
    const c = _cycle(st.rtId);
    if (!c || c.trip_type === 'PARTNER' || !body) return null;
    const delta = st.sel && !st.one ? _dayDiff(st.cur, st.sel) : 0;
    const ds = [c.date_start, c.date_end, delta ? _addDays(c.date_start, delta) : null, delta ? _addDays(c.date_end, delta) : null,
      ...(body.stops || []).flatMap((s) => [_ymdOf(s.planned_from), _ymdOf(s.planned_to)])].filter(Boolean).sort();
    const g = _segsOf(c);
    return _busyOf({ trucks: [c.truck_id, ...g.map((x) => x.truck_id)], trailers: [c.trailer_id, ...g.map((x) => x.trailer_id)],
      drivers: [c.driver_id, ...g.map((x) => x.driver_id)], days: [ds[0], ds[ds.length - 1]], self: [c.rt_id] });
  }
  // opts.stopId (F29, live 28/10): the panel for ONE stop of the side — its day and window — from the leg form; the
  // stop times of a cycle outside Veroia could not be changed from any screen while the base took stops[] (072).
  WN5Act.datePanel = function datePanel(rtId, side, anchorEl, opts) {
    const c = _cycle(_id(rtId));
    if (!c) { WN5Act.strip(_boardHost(), _clientErr('rt_missing', 'Ο κύκλος δεν είναι στο board που φορτώθηκε — ανανέωσε')); return null; }
    side = side === 'ANODOS' ? 'ANODOS' : 'KATHODOS';
    const hub = _hubId();
    const sideStops = _copy((c.stops || []).filter((s) => s.side === side));
    if (!sideStops.length) { WN5Act.strip(_boardHost(), _clientErr('side_empty', 'Αυτή η πλευρά δεν έχει στάσεις: το «+» βάζει πρώτο φορτίο')); return null; }
    const oneId = opts && opts.stopId != null ? _id(opts.stopId) : null;
    const one = oneId ? sideStops.find((s) => s.stop_id === oneId) || null : null;
    if (opts && opts.stopId != null && !one) { WN5Act.strip(_boardHost(), _clientErr('stop_missing', 'Η στάση δεν είναι πια στο board που φορτώθηκε — ανανέωσε')); return null; }
    // in the one-stop panel that stop takes the Veroia stop's place: its window fields, its day on the calendar
    const vStop = one || sideStops.find((s) => s.location_id === hub) || null;
    const ref = one || (side === 'KATHODOS' && vStop ? vStop : sideStops[0]);
    const cur = _ymdOf(ref.planned_from);
    const st = { rtId: c.rt_id, side, one: !!one, sideStops, vStop, vDay: vStop ? _ymdOf(vStop.planned_from) : null, cur, sel: null, expect: _expectOf(c),
      view: [Number(cur.slice(0, 4)), Number(cur.slice(5, 7)) - 1],
      from0: vStop ? _hm(vStop.planned_from) : '', to0: vStop ? _hm(vStop.planned_to) : '', from: '', to: '', alsoAnod: false,
      anodStops: side === 'KATHODOS' ? _copy((c.stops || []).filter((s) => s.side === 'ANODOS')) : [],
      // display only (the «σήμερα» ring of the calendar); never part of a body
      today: typeof localToday === 'function' ? localToday() : null, preview: null, err: null, okFor: null, seq: 0,
      // the body of the last dry run and its answer (072b: needs_confirm / confirm_token / consequences); any edit
      // after it drops the answer, so a token never outlives the change it was given for
      dryBody: null, dryAnswer: null };
    st.from = st.from0; st.to = st.to0;
    const r = _row(c.rt_id);
    const box = _cycText(c, r);
    const no = r && r.cycleNo ? ' · κύκλος ' + (r.cycleNo.m > 1 ? r.cycleNo.n + '/' + r.cycleNo.m : r.cycleNo.n) : '';
    // the side's own work as the board numbers it (KATHODOS: deliveries, ANODOS: loadings); no row → the old count
    const sd = _sideOfRow(r, side);
    const own = sd ? (side === 'KATHODOS' ? sd.to : sd.from) : null;
    st.num = own ? new Map(own.map((p) => [p.stopId, p.n])) : null;
    st.anodLoads = r && r.anod ? st.anodStops.filter((s) => (r.anod.from || []).some((p) => p.stopId === s.stop_id)) : [];
    // «Κενό γύρισμα»: an own cycle with no ANODOS frees the truck after its last delivery (the board's T5 line)
    const lastTo = side === 'KATHODOS' && c.trip_type !== 'PARTNER' && !st.anodStops.length && sd && sd.to.length ? sd.to[sd.to.length - 1] : null;
    st.gapStop = lastTo ? sideStops.find((s) => s.stop_id === lastTo.stopId) || null : null;
    const nDel = own ? own.length : sideStops.filter((s) => s.location_id !== hub).length;
    const head = (side === 'KATHODOS' ? 'ΚΑΘΟΔΟΣ' : 'ΑΝΟΔΟΣ') + ' · ' + box.l1.split(' · ')[0] + no + ' · ' + nDel + (nDel === 1 ? (side === 'KATHODOS' ? ' παράδοση' : ' φόρτωση') : (side === 'KATHODOS' ? ' παραδόσεις' : ' φορτώσεις'));
    const d = _dlg('date', one ? 'Ώρα στάσης · ' + (one.location_id === hub ? 'Βέροια' : one.location || '—')
      : side === 'KATHODOS' ? 'Ημερομηνία φόρτωσης Βέροιας' : 'Ημερομηνία ΑΝΟΔΟΥ', { anchor: anchorEl, fit: true });
    if (one) d.dlg.dataset.stop = String(one.stop_id);
    // the meta under the title, across the dialog (Figma 2053:7840)
    d.dlg.querySelector('.wi4-dlg-t').insertAdjacentHTML('afterend', '<span class="wn5-dlg-meta">' + _esc(head) + '</span>');
    // «Ανάθεση n/m…» (Figma 2082:7735): only for a conflict whose next cycle is on the loaded board
    d.ft.innerHTML = '<button type="button" class="wi4-btn" data-act="next" style="display:none"></button>'
      + '<button type="button" class="wi4-btn" data-act="cancel">Άκυρο</button><button type="button" class="wi4-btn pri" data-act="save">Αποθήκευση</button>';
    d.refresh = () => {
      const b = d.dlg.querySelector('[data-act="save"]');
      const body = _dateBody(st);
      if (!b) return;
      b.disabled = d.locked || d.busy || !body || st.okFor !== JSON.stringify(body) || !rtSaveBody(st.dryBody, st.dryAnswer) || _dateBadWin(st);
      _why(d.ft.querySelector('[data-act="cancel"]'), 'beforebegin', _dateWhy(st, body));
      b.textContent = st.dryAnswer && st.dryAnswer.needs_confirm === true ? 'Αποθήκευση · επιβεβαίωση' : 'Αποθήκευση';
    };
    // The skeleton is built ONCE. A preview answer redraws only the result column: the window inputs are never
    // re-created (someone typing an hour while a dry run is in flight keeps the field and the keystrokes; a
    // removed focused input fired blur → change → a nested redraw inside innerHTML = NotFoundError, review r1),
    // and the ΑΝΟΔΟΣ checkbox is one element moved into its row, never rebuilt. The calendar redraws on a click only.
    d.body.innerHTML = '<div class="wn5-datep"><div><div data-cal></div>' + (vStop ? '<div class="wn5-hubwin"><span>' + (side === 'KATHODOS' || one ? 'Παράθυρο' : 'Άφιξη Βέροιας') + '</span>'
      + '<input class="wn5-hm" data-win="from" value="' + _esc(st.from) + '"> – <input class="wn5-hm" data-win="to" value="' + _esc(st.to) + '"></div>' : '')
      + '</div><div class="wn5-datep-r"></div></div>';
    const calEl = d.body.querySelector('[data-cal]'), resEl = d.body.querySelector('.wn5-datep-r');
    const chk = document.createElement('li');
    chk.className = 'wn5-res-chk';
    chk.innerHTML = '<label class="wn5-anod"><input type="checkbox" data-anod><span></span></label><div class="wn5-res-s"></div>';
    const drawCal = () => {
      const f = document.activeElement, day = f && calEl.contains(f) ? f.dataset.day : null;
      calEl.innerHTML = _calHTML(st);
      const again = day && calEl.querySelector('[data-day="' + day + '"]');
      if (again) again.focus();
    };
    let drawing = false, redo = false;
    const draw = () => {
      if (drawing) { redo = true; return; }     // never a redraw inside a redraw
      drawing = true;
      try {
        const hadFocus = document.activeElement === chk.querySelector('input');
        resEl.innerHTML = _dateResHTML(st);
        const ph = resEl.querySelector('li[data-chk]');
        if (ph) {
          chk.querySelector('span').textContent = ph.dataset.lab;
          chk.querySelector('.wn5-res-s').textContent = ph.dataset.sub;
          chk.querySelector('input').checked = st.alsoAnod;
          ph.replaceWith(chk);
          if (hadFocus) chk.querySelector('input').focus();
        }
        const cx = st.preview && st.preview.conflict ? _conflictOf(st, st.preview.conflict) : null;
        const nb = d.ft.querySelector('[data-act="next"]');
        nb.style.display = cx && cx.next ? '' : 'none';
        nb.textContent = cx && cx.next ? 'Ανάθεση ' + (cx.no || 'επόμενου κύκλου') + '…' : '';
        nb.dataset.rt = cx && cx.next ? cx.rtId : '';
        if (st.err) WN5Act.strip(d.msg, st.err);
        else if (_closed) WN5Act.strip(d.msg, _closed);
        else WN5Act.strip(d.msg, null);
        d.refresh();
        _place(d);
      } finally { drawing = false; }
      if (redo) { redo = false; draw(); }
    };
    // one dry run per change; an answer that is no longer for the panel's state is dropped (seq). keep = a refusal
    // of the save that stays on the strip over the new dry run (428 need_token / 422 stale_confirm: the new list)
    const run = async (keep) => {
      if (!st.accept) st.busyText = null;
      const body = _dateBody(st);
      st.preview = null; st.err = keep || null; st.okFor = null; st.dryBody = null; st.dryAnswer = null;
      if (!body) { draw(); return; }
      const my = ++st.seq;
      const key = JSON.stringify(body);
      draw();
      try {
        const out = await planFetch('PATCH', '/plan/rt/' + st.rtId, { body: _copy(body), dry: true });
        if (my !== st.seq || d.closed) return;
        st.preview = out && out.preview ? out.preview : null;
        if (!st.preview) {
          st.err = _clientErr('bad_answer', 'Η προεπισκόπηση ήρθε χωρίς αποτέλεσμα — ενημέρωσε τον Δημήτρη');
          _log(new Error('wn5: rt dry run without preview'), 'WN5Act datePanel');
        } else {
          st.dryBody = body; st.dryAnswer = out;
          if (!st.preview.conflict) st.okFor = key;     // a conflict never saves (Figma Δ4 β)
          // Π2 (owner 2/11): a busy truck / driver the board can name whole is accepted at once — the dry run again with
          // accept_busy, the trips in amber, one press «Αποθήκευση». Only when the trip the base named is among them
          // (the base accepts every overlap of the save); else the red line and «Αποθήκευση έτσι κι αλλιώς» stay.
          else if (!st.accept && BUSY_CODES.includes(st.preview.conflict.code)) {
            const bz = _dateBusy(st, body), named = String(st.preview.conflict.detail || '').trim(), other = named ? _cycles().find((x) => x.code === named) : null;
            if (bz && bz.accept && other && bz.rts.includes(other.rt_id)) { st.accept = true; st.busyText = bz.text; run(); return; }
          }
        }
      } catch (e) {
        if (my !== st.seq || d.closed) return;
        st.err = e;
      }
      draw();
    };
    d.dlg.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-act]');
      if (!b || b.disabled || !_live()) return;
      const a = b.dataset.act;
      if (a === 'cancel') { if (!d.busy) _close(d); }
      else if (a === 'next') { if (!d.busy && b.dataset.rt) WN5Act.assign(null, { entry: 'row', rtId: _id(b.dataset.rt) }); }
      else if (a === 'mon') { const v = new Date(Date.UTC(st.view[0], st.view[1] + Number(b.dataset.d), 1)); st.view = [v.getUTCFullYear(), v.getUTCMonth()]; drawCal(); _place(d); }
      else if (a === 'day') { st.sel = b.dataset.day === st.cur ? null : b.dataset.day; st.accept = false; drawCal(); run(); }
      else if (a === 'accept-busy') { if (!d.busy) { st.accept = true; run(); } }
      else if (a === 'save') {
        const body = _dateBody(st);
        const sb = rtSaveBody(st.dryBody, st.dryAnswer);
        // the list changed (422 stale_confirm) or was never seen (428): a new dry run shows the new list and token,
        // the same rule as twoStep; the user presses again
        const onFail = (e) => { if (e && (e.kind === K().NEED_TOKEN || e.kind === K().STALE)) run(e); };
        if (body && sb && st.okFor === JSON.stringify(body)) _send(d, { method: 'PATCH', path: '/plan/rt/' + st.rtId, body: sb }, 'Άλλαξε η ημερομηνία', { intl: true, onFail });
      }
    });
    d.dlg.addEventListener('input', (ev) => {
      // an edit after the dry run: its token dies with it (072b), the save waits for the next dry run
      if (ev.target.matches('[data-win]')) { if (ev.target.dataset.win === 'from') st.from = ev.target.value; else st.to = ev.target.value; st.okFor = null; st.accept = false; if (st.dryAnswer) { st.dryAnswer = null; draw(); } else d.refresh(); }
    });
    d.dlg.addEventListener('change', (ev) => {
      if (ev.target.matches('[data-win]')) run();
      else if (ev.target.matches('[data-anod]')) { st.alsoAnod = ev.target.checked; st.accept = false; run(); }
    });
    // owner 31/10 (pack 2): a point dragged onto another day opens its own one-stop panel with that day chosen and
    // its dry run on screen; the save stays the user's press (a drop never writes by itself)
    const pre = one && opts && /^\d{4}-\d{2}-\d{2}$/.test(String(opts.day || '')) && opts.day !== st.cur ? opts.day : null;
    if (pre) { st.sel = pre; st.view = [Number(pre.slice(0, 4)), Number(pre.slice(5, 7)) - 1]; }
    drawCal();
    if (pre) run(); else draw();
    _gate(d);
    return d;
  };
  ACTS.date = (el) => { const row = el.closest('.wn5-row[data-rt]'); WN5Act.datePanel(_id(row && row.dataset.rt), el.dataset.side, el); };

  // ═══ T17 · «Φόρτωση με τοπικό» (decision 44): request_id on the creation, never on the cancel ═══
  // the stops a local driver can load: the cycle's pickups outside Veroia (Veroia is loaded by the cycle's truck), of
  // ONE side. Owner 8/11 (Figma 2607:8466, «καλύπτει και τα 2 leg»): the ✈ line opens Κάθοδος / Άνοδος — until then
  // only the ΚΑΘΟΔΟΣ was offered; 072 / 095 always took any pickup (plan_local_loading_problem: a load leg at the
  // stop), so the ΑΝΟΔΟΣ is the screen's change only. No side = ΚΑΘΟΔΟΣ, as before (callers without one).
  function _localStops(c, hub, side) {
    const sd = side === 'ANODOS' ? 'ANODOS' : 'KATHODOS';
    return (c.stops || []).filter((s) => s.side === sd && s.location_id !== hub && (s.legs || []).some((l) => l.act === 'load'));
  }
  function _localBody(st) {
    const body = { rt_stop_id: st.stop, driver_id: st.driver, truck_id: st.truck };
    if (st.trailer) body.trailer_id = st.trailer;
    const f = _hhmm(st.from), t = _hhmm(st.to);
    if (f) body.time_from = f;
    if (t) body.time_to = t;
    if (String(st.notes || '').trim()) body.notes = String(st.notes).trim();
    // 095 (owner 2/11): the loading's own day only when it is not its stop's (the base's default) — e.g. the evening before
    const sd = _localStopDay(st);
    if (st.day && sd && st.day !== sd) body.move_date = st.day;
    return body;
  }
  // owner 2/11: the base refuses a local loading more than 7 days from its stop (095 plan_local_loading, move_date:7_days)
  const LOCAL_DAY_MAX = 7;
  // the Athens day of the stop picked in the form (the day the base writes when the body names none)
  const _localStopDay = (st) => { const s = (st.stops || []).find((x) => x.stop_id === st.stop); return s ? _ymdOf(s.planned_from) : null; };
  WN5Act.local = async function local(rtStopId, rtId, side) {
    const sid = _id(rtStopId);
    let c = rtId ? _cycle(_id(rtId)) : null;
    if (!c && sid) c = _cycles().find((x) => (x.stops || []).some((s) => s.stop_id === sid)) || null;
    if (!c) { WN5Act.strip(_boardHost(), _clientErr('rt_missing', 'Ο κύκλος δεν είναι στο board που φορτώθηκε — ανανέωσε')); return null; }
    const sStop = sid ? (c.stops || []).find((s) => s.stop_id === sid) : null;
    const sd = side === 'ANODOS' || (!side && sStop && sStop.side === 'ANODOS') ? 'ANODOS' : 'KATHODOS';
    const stops = _copy(_localStops(c, _hubId(), sd));
    const st = { rtId: c.rt_id, stop: stops.some((s) => s.stop_id === sid) ? sid : null, driver: null, truck: null, trailer: null,
      from: '', to: '', notes: '', ids: { ok: false }, stops, day: null,
      // one id per open creation window (decision 44): kept in this closure only, minted now, renewed after a 200
      slot: PlanApi.slot() };
    st.ids = typeof PlanIds !== 'undefined' ? await PlanIds.load() : { ok: false };
    const lists = st.ids.ok ? { d: PlanIds.list('driver'), t: PlanIds.list('truck'), r: PlanIds.list('trailer') } : { d: [], t: [], r: [] };
    const d = _dlg('local', 'Φόρτωση με τοπικό · ' + (sd === 'ANODOS' ? 'Άνοδος' : 'Κάθοδος') + ' · ' + _cycLabel(c), { onClose: () => st.slot.close() });
    d.ft.innerHTML = '<button type="button" class="wi4-btn" data-act="cancel">Άκυρο</button><button type="button" class="wi4-btn pri" data-act="save">Αποθήκευση</button>';
    const stopLabel = (s) => _dayShort(_ymdOf(s.planned_from)) + ' · ' + _hmw(s.planned_from, s.planned_to) + ' · ' + (s.location || '—')
      + ' · ' + [...new Set((s.legs || []).filter((l) => l.act === 'load').map((l) => l.client))].join(', ');
    d.body.innerHTML = (st.ids.ok ? '' : '<div class="wn5-miss" data-ids-miss>Οι κατάλογοι δεν είναι διαθέσιμοι ακόμη: οδηγός και φορτηγό διαλέγονται όταν έρθουν.</div>')
      + '<label class="wn5-field"><span>Στάση *</span><select data-stop><option value="">—</option>'
      + stops.map((s) => '<option value="' + s.stop_id + '"' + (s.stop_id === st.stop ? ' selected' : '') + '>' + _esc(stopLabel(s)) + '</option>').join('') + '</select></label>'
      // ✈ audit 8/11: the two empty cases said apart — the side does not exist, or it loads only at Veroia
      + (stops.length ? '' : '<p class="wn5-none">' + ((c.stops || []).some((s) => s.side === sd)
        ? `Η ${sd === 'ANODOS' ? 'άνοδος' : 'κάθοδος'} του δρομολογίου δεν φορτώνει έξω από τη Βέροια.`
        : `Το δρομολόγιο δεν έχει ${sd === 'ANODOS' ? 'άνοδο' : 'κάθοδο'}.`) + '</p>')
      + '<label class="wn5-field"><span>Οδηγός *</span><select data-driver data-fh-search><option value="">—</option>' + _optsHTML(lists.d, null) + '</select></label>'
      + '<label class="wn5-field"><span>Φορτηγό *</span><select data-truck data-fh-search><option value="">—</option>' + _optsHTML(lists.t, null) + '</select></label>'
      + '<label class="wn5-field"><span>Ρυμούλκα</span><select data-trailer data-fh-search><option value="">—</option>' + _optsHTML(lists.r, null) + '</select></label>'
      + '<label class="wn5-field"><span>Ημέρα</span><input type="date" data-day value="' + _esc(_localStopDay(st) || '') + '"></label>'
      + '<div class="wn5-miss" data-dayw hidden></div>'
      + '<div class="wn5-hubwin"><span>Ώρα</span><input class="wn5-hm" data-time="from" placeholder="ΗΗ:ΛΛ"> – <input class="wn5-hm" data-time="to" placeholder="ΗΗ:ΛΛ"></div>'
      + '<label class="wn5-field"><span>Σημειώσεις</span><textarea data-notes rows="2"></textarea></label>'
      + '<p class="wn5-none">Η σειρά του κύκλου δεν αλλάζει· φαίνεται η ↳ υποσημείωση.</p>';
    if (typeof fhSelectSearchIn === 'function') fhSelectSearchIn(d.body);
    d.refresh = () => {
      const b = d.dlg.querySelector('[data-act="save"]');
      // a typed time that is not HH:MM keeps the button off: it would be stored as text (072 time_from is free text)
      const badTime = (st.from && !_hhmm(st.from)) || (st.to && !_hhmm(st.to));
      // 095 (owner 2/11): another day than the stop's is allowed (loaded the evening before) and said, amber; more than
      // 7 days from it is refused by the base (a wrong year or month), so it is said here and the save stays off
      const sd = _localStopDay(st), dw = d.body.querySelector('[data-dayw]');
      const other = !!(st.day && sd && st.day !== sd);
      const far = other && Math.abs(_dayDiff(sd, st.day)) > LOCAL_DAY_MAX;
      if (b) b.disabled = d.locked || d.busy || !st.ids.ok || !st.stop || !st.driver || !st.truck || !!badTime || far;
      dw.hidden = !other || far;
      dw.textContent = other && !far ? 'Άλλη ημέρα από τη στάση (' + _dayShort(sd) + ')' : '';
      const lack = st.ids.ok ? [!st.stop && 'στάση', !st.driver && 'οδηγός', !st.truck && 'φορτηγό'].filter(Boolean) : [];
      _why(d.ft.querySelector('[data-act="cancel"]'), 'beforebegin', !st.ids.ok ? 'Λείπουν οι κατάλογοι: δεν φορτώθηκαν, κλείσε και ξανάνοιξε'
        : lack.length ? 'Λείπει: ' + lack.join(', ') : badTime ? 'Ώρα: σε μορφή ΗΗ:ΛΛ'
        : far ? 'Ημέρα: έως ' + LOCAL_DAY_MAX + ' ημέρες από τη στάση (' + _dayShort(sd) + ')' : null);
    };
    d.dlg.addEventListener('change', (ev) => {
      const el = ev.target;
      if (el.matches('[data-stop]')) {
        st.stop = _id(el.value);
        // a day the user did not set follows the stop picked (the base's own default); a day typed before the stop
        // that turns out to be the stop's own is the default too
        if (st.day && st.day === _localStopDay(st)) st.day = null;
        if (!st.day) d.body.querySelector('[data-day]').value = _localStopDay(st) || '';
      } else if (el.matches('[data-day]')) {
        // only a day other than the stop's is the user's own (it then stays when the stop changes); the stop's day or
        // an emptied field is «the stop's day» (the field shows it again on leaving it, never while it is typed)
        st.day = /^\d{4}-\d{2}-\d{2}$/.test(el.value) && el.value !== _localStopDay(st) ? el.value : null;
      }
      else if (el.matches('[data-driver]')) st.driver = _id(el.value);
      else if (el.matches('[data-truck]')) st.truck = _id(el.value);
      else if (el.matches('[data-trailer]')) st.trailer = _id(el.value);
      else return;
      d.refresh();
    });
    d.dlg.addEventListener('focusout', (ev) => {
      if (ev.target.matches('[data-day]') && !st.day) ev.target.value = _localStopDay(st) || '';
    });
    d.dlg.addEventListener('input', (ev) => {
      const el = ev.target;
      if (el.matches('[data-time]')) { if (el.dataset.time === 'from') st.from = el.value; else st.to = el.value; }
      else if (el.matches('[data-notes]')) st.notes = el.value;
      else return;
      d.refresh();
    });
    d.dlg.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-act]');
      if (!b || b.disabled || !_live()) return;
      if (b.dataset.act === 'cancel') { if (!d.busy) _close(d); return; }
      if (b.dataset.act !== 'save') return;
      const body = _localBody(st);
      const stopId = body.rt_stop_id, driverId = body.driver_id;
      _send(d, { method: 'POST', path: '/plan/local-loading', body, requestId: st.slot.id }, 'Γράφτηκε η φόρτωση με τοπικό', {
        slot: st.slot,
        // request_reused = the first press was saved: the board must show this loading before «αποθηκεύτηκε»
        onReused: (b2) => {
          for (const cy of (b2 && b2.cycles) || []) for (const s of cy.stops || []) {
            if (s.stop_id === stopId && s.local_loading && s.local_loading.driver_id === driverId) return s.local_loading;
          }
          return null;
        },
      });
    });
    d.refresh();
    _gate(d);
    return d;
  };

  WN5Act.localCancel = function localCancel(localMoveId) {
    const id = _id(localMoveId);
    let hit = null;
    for (const c of _cycles()) for (const s of c.stops || []) if (s.local_loading && s.local_loading.local_move_id === id) hit = { c, s };
    if (!hit) { WN5Act.strip(_boardHost(), _clientErr('local_missing', 'Η φόρτωση με τοπικό δεν είναι πια στο board — ανανέωσε')); return null; }
    const ll = hit.s.local_loading;
    const d = _dlg('local', 'Ακύρωση φόρτωσης με τοπικό');
    d.body.innerHTML = '<p>' + _esc([ll.driver || '—', _dayShort(ll.move_date), [ll.time_from, ll.time_to].filter(Boolean).join('–'), hit.s.location || '—'].filter(Boolean).join(' · ')) + '</p>'
      + '<p class="wn5-none">Η φόρτωση ακυρώνεται· η στάση και οι παραδόσεις του κύκλου μένουν.</p>';
    d.ft.innerHTML = '<button type="button" class="wi4-btn" data-act="cancel">Άκυρο</button><button type="button" class="wi4-btn pri wn5-danger" data-act="confirm">Ακύρωση φόρτωσης</button>';
    d.dlg.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-act]');
      if (!b || b.disabled || !_live()) return;
      if (b.dataset.act === 'cancel') { if (!d.busy) _close(d); return; }
      if (b.dataset.act !== 'confirm') return;
      // no request_id on a cancel (072:2229); a second cancel answers already:true
      _send(d, { method: 'POST', path: '/plan/local-loading', body: { local_move_id: id, cancel: true } },
        (out) => (out.already ? 'Η φόρτωση με τοπικό ήταν ήδη ακυρωμένη' : 'Ακυρώθηκε η φόρτωση με τοπικό'));
    });
    _gate(d);
    return d;
  };
  // ═══ «Στον πίνακα» (owner 8/12: «μόλις φεύγουν από το weekly να μπουν στο πίνακα, κατευθείαν να ανοίγουν») ═══
  // One press on a waiting row: its order is sent to the load board (POST /plan/loads/send, 121: every point of the order),
  // the Weekly is read again (the row leaves by board_sent) and the board opens on that order - no second «+» there.
  // expect = what this screen saw: the order is on the board when any of its pieces is (121's own rule); a change by
  // someone else in the meantime is refused (board_changed) and said, never overwritten.
  WN5Act.toBoard = async (el) => {
    if (!_live() || !el || el.disabled) return;
    const row = el.closest('.wn5-row[data-piece], .wn5-loc-pick[data-piece]');
    const it = _item(_id(row && row.dataset.piece));
    if (!it) { WN5Act.strip(_boardHost(), _clientErr('piece_missing', 'Η παράδοση δεν είναι πια στο Εβδομαδιαίο — ανανέωσε')); return; }
    const ref = it.order_id != null ? { order_id: it.order_id } : it.nat_order_id != null ? { nat_order_id: it.nat_order_id } : null;
    if (!ref) return;
    // An order the board would not show (WN5L.boardEarly, the rule the screen uses to hide the icon too) is not sent,
    // and said why: a safety net for an icon drawn before WN_LOADS_FROM or the board changed.
    const from = typeof WN_LOADS_FROM === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(WN_LOADS_FROM) ? WN_LOADS_FROM : '';
    const m = _state().model;
    if (WN5L.boardEarly(_groupItems(ref), m && m.hubId != null ? m.hubId : null, from)) {
      const day = from && typeof PlainRef !== 'undefined' && PlainRef.day ? PlainRef.day(from) : from;
      WN5Act.strip(_boardHost(), _clientErr('board_before', from
        ? 'Ο πίνακας φορτίων δείχνει από ' + day + ': αυτή η παραγγελία είναι για νωρίτερα και μένει εδώ για ανάθεση'
        : 'Ο πίνακας φορτίων δεν έχει ημέρα έναρξης: πες το στον Δημήτρη'));
      return;
    }
    el.disabled = true;
    const send = (expect) => planFetch('POST', '/plan/loads/send', { body: Object.assign({}, ref, { sent: true, expect }) });
    const saw = _groupItems(ref).some(_onBoard);
    try {
      // a point added to an order already on the board (121: «marked by the next send of the order») is the one case where
      // the Weekly sees none of it sent while the base does: once refused board_changed, the send says «on the board» -
      // never the other way round, so an order someone took off the board is never put back (code review xhigh 8/12)
      try { await send(saw); }
      catch (e) { if (saw || !e || e.code !== 'board_changed') throw e; await send(true); }
    } catch (e) {
      el.disabled = false;
      if (e && e._sessionGone) return;   // signed in again, the same press works
      WN5Act.strip(_boardHost(), e);     // the Worker's words (board_changed, board_no_points): the row stays
      return;
    }
    let fresh = false;
    try { fresh = await _heldReload(); } catch (e) { _log(e, 'WN5Act toBoard reload'); }
    // the send is real even when the read after it failed: the strip says the Weekly is old (principle 1)
    if (!fresh) WN5Act.strip(_boardHost(), _clientErr('board_stale', 'Στάλθηκε στον πίνακα · το Εβδομαδιαίο δεν ανανεώθηκε — πάτα Ανανέωση'));
    if (typeof WN5Loads !== 'undefined' && typeof WN5Loads.open === 'function') await WN5Loads.open({ focus: ref });
  };
  ACTS['to-board'] = (el) => { WN5Act.toBoard(el).catch((e) => _log(e, 'WN5Act toBoard')); };

  ACTS['local-cancel'] = (el) => WN5Act.localCancel(_id(el.dataset.lm));

  // ═══ 127 · a local load of the board (owner 6/12/2026) ═══
  // «Τοπικό» on the board means the local driver loads it, never a truck of the lanes («αν φορτιο ειναι τοπικο, τοτε δεν
  // ειναι στον πινακα μακρινων»). This form gives the load its local driver and vehicle: POST /plan/loads/local writes one
  // local loading per point in one transaction, and 060 writes the day's ΤΟΠΙΚΟ payroll line, without an amount. The
  // same form changes them (a point already loaded by the same driver and vehicle is kept). A truck for the load is not
  // here: the dispatcher first takes «Τοπικό» off on the board, and the load goes back to «ΠΡΟΣ ΑΝΑΘΕΣΗ».
  const _boardLocalOf = (c, side) => (c && Array.isArray(c.board) ? c.board.find((b) => b && b.side === side && b.local === true) : null);
  // the points of the load: a stop of that side with a load leg (a ΚΑΘΟΔΟΣ loads at Veroia), as the base's act counts them
  const _boardLocalPts = (c, side) => (c.stops || []).filter((s) => s.side === side && (s.legs || []).some((l) => l.act === 'load'));
  const _boardLocalWhat = (c, side) => _boardLocalPts(c, side).map((s) => (s.location || '—') + ' · '
    + (s.legs || []).filter((l) => l.act === 'load').reduce((n, l) => n + (Number(l.pallets) || 0), 0) + 'π').join(', ');
  WN5Act.localBoard = async function localBoard(rtId, side) {
    const sd = side === 'ANODOS' ? 'ANODOS' : 'KATHODOS';
    const c = _cycle(_id(rtId));
    if (!c || !_boardLocalOf(c, sd)) { WN5Act.strip(_boardHost(), _clientErr('board_local_gone', 'Το τοπικό φορτίο άλλαξε — ανανέωσε τη σελίδα')); return null; }
    const pts = _boardLocalPts(c, sd);
    const ll = pts.map((s) => s.local_loading).filter(Boolean);
    const same = (k) => (ll.length && ll.every((x) => x[k] === ll[0][k]) ? ll[0][k] : null);
    const st = { driver: same('driver_id'), truck: same('truck_id'), trailer: null, ids: { ok: false },
      // one id per open creation window (decision 44), as the per-stop local loading
      slot: PlanApi.slot() };
    st.ids = typeof PlanIds !== 'undefined' ? await PlanIds.load() : { ok: false };
    const lists = st.ids.ok ? { d: PlanIds.list('driver'), t: PlanIds.list('truck'), r: PlanIds.list('trailer') } : { d: [], t: [], r: [] };
    // a prefilled driver / truck the list does not offer (inactive) shows «—»: it is not sent either - the dispatcher
    // picks again what the field shows (/code-review xhigh 6/12)
    const offered = (list, id) => list.some((x) => x.active && x.id === id);
    if (!offered(lists.d, st.driver)) st.driver = null;
    if (!offered(lists.t, st.truck)) st.truck = null;
    const day = pts.length ? _ymdOf(pts[0].planned_from) : null;
    const d = _dlg('local', 'Τοπικό φορτίο · ' + (sd === 'ANODOS' ? 'Άνοδος' : 'Κάθοδος') + (day ? ' · ' + _dayShort(day) : ''), { onClose: () => st.slot.close() });
    d.ft.innerHTML = '<button type="button" class="wi4-btn" data-act="cancel">Άκυρο</button><button type="button" class="wi4-btn pri" data-act="save">Αποθήκευση</button>';
    d.body.innerHTML = (st.ids.ok ? '' : '<div class="wn5-miss" data-ids-miss>Οι κατάλογοι δεν είναι διαθέσιμοι ακόμη: οδηγός και φορτηγό διαλέγονται όταν έρθουν.</div>')
      + '<p data-what>' + _esc(_boardLocalWhat(c, sd) || '—') + '</p>'
      + '<label class="wn5-field"><span>Οδηγός *</span><select data-driver data-fh-search><option value="">—</option>' + _optsHTML(lists.d, st.driver) + '</select></label>'
      + '<label class="wn5-field"><span>Φορτηγό *</span><select data-truck data-fh-search><option value="">—</option>' + _optsHTML(lists.t, st.truck) + '</select></label>'
      + '<label class="wn5-field"><span>Ρυμούλκα</span><select data-trailer data-fh-search><option value="">—</option>' + _optsHTML(lists.r, null) + '</select></label>';
    if (typeof fhSelectSearchIn === 'function') fhSelectSearchIn(d.body);
    d.refresh = () => {
      const b = d.dlg.querySelector('[data-act="save"]');
      if (b) b.disabled = d.locked || d.busy || !st.ids.ok || !pts.length || !st.driver || !st.truck;
      const lack = st.ids.ok ? [!st.driver && 'οδηγός', !st.truck && 'φορτηγό'].filter(Boolean) : [];
      _why(d.ft.querySelector('[data-act="cancel"]'), 'beforebegin', !st.ids.ok ? 'Λείπουν οι κατάλογοι: δεν φορτώθηκαν, κλείσε και ξανάνοιξε'
        : !pts.length ? 'Το φορτίο δεν έχει σημεία φόρτωσης' : lack.length ? 'Λείπει: ' + lack.join(', ') : null);
    };
    d.dlg.addEventListener('change', (ev) => {
      const el = ev.target;
      if (el.matches('[data-driver]')) st.driver = _id(el.value);
      else if (el.matches('[data-truck]')) st.truck = _id(el.value);
      else if (el.matches('[data-trailer]')) st.trailer = _id(el.value);
      else return;
      d.refresh();
    });
    d.dlg.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-act]');
      if (!b || b.disabled || !_live()) return;
      if (b.dataset.act === 'cancel') { if (!d.busy) _close(d); return; }
      if (b.dataset.act !== 'save') return;
      const body = { rt_id: c.rt_id, side: sd, driver_id: st.driver, truck_id: st.truck };
      if (st.trailer) body.trailer_id = st.trailer;
      const driverId = st.driver;
      _send(d, { method: 'POST', path: '/plan/loads/local', body, requestId: st.slot.id }, 'Γράφτηκε ο τοπικός οδηγός του φορτίου', {
        slot: st.slot,
        // request_reused = the first press was saved: the board must show every point loaded by this driver first
        onReused: (b2) => {
          const cy = ((b2 && b2.cycles) || []).find((x) => x.rt_id === c.rt_id);
          const ps = cy ? _boardLocalPts(cy, sd) : [];
          return ps.length && ps.every((s) => s.local_loading && s.local_loading.driver_id === driverId) ? cy : null;
        },
      });
    });
    d.refresh();
    _gate(d);
    return d;
  };
  WN5Act.localBoardCancel = function localBoardCancel(rtId, side) {
    const sd = side === 'ANODOS' ? 'ANODOS' : 'KATHODOS';
    const c = _cycle(_id(rtId));
    if (!c || !_boardLocalOf(c, sd)) { WN5Act.strip(_boardHost(), _clientErr('board_local_gone', 'Το τοπικό φορτίο άλλαξε — ανανέωσε τη σελίδα')); return null; }
    const ll = _boardLocalPts(c, sd).map((s) => s.local_loading).filter(Boolean);
    const d = _dlg('local', 'Ακύρωση τοπικού οδηγού');
    d.body.innerHTML = '<p>' + _esc([[...new Set(ll.map((x) => x.driver).filter(Boolean))].join(' / ') || '—', _boardLocalWhat(c, sd)].filter(Boolean).join(' · ')) + '</p>'
      + '<p class="wn5-none">Οι φορτώσεις ακυρώνονται· το φορτίο μένει «Τοπικό», χωρίς οδηγό.</p>';
    d.ft.innerHTML = '<button type="button" class="wi4-btn" data-act="cancel">Πίσω</button><button type="button" class="wi4-btn pri wn5-danger" data-act="confirm">Ακύρωση φορτώσεων</button>';
    d.dlg.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-act]');
      if (!b || b.disabled || !_live()) return;
      if (b.dataset.act === 'cancel') { if (!d.busy) _close(d); return; }
      if (b.dataset.act !== 'confirm') return;
      // no request_id on a cancel (127, as 072's local loading); a second cancel answers already:true
      _send(d, { method: 'POST', path: '/plan/loads/local', body: { rt_id: c.rt_id, side: sd, cancel: true } },
        (out) => (out.already ? 'Το φορτίο δεν είχε τοπικό οδηγό' : 'Ακυρώθηκε ο τοπικός οδηγός του φορτίου'));
    });
    _gate(d);
    return d;
  };
  // «Σε μακρινό» (owner 6/12): the load goes back to the long-haul board from the Weekly itself, without the board's
  // sheet. POST /plan/loads/local {local: false} runs the SAME function of the base as the sheet's untick
  // (plan_h_board_local_set): the loadings are cancelled in one transaction, a ΤΟΠΙΚΟ line without amounts goes, one
  // with amounts goes to review (B-08), and the load is in «ΠΡΟΣ ΑΝΑΘΕΣΗ». It asks first, as the panel's «Ακύρωση»:
  // the load leaves the panel, and a local driver's loadings go with it.
  WN5Act.localBoardOff = function localBoardOff(rtId, side) {
    const sd = side === 'ANODOS' ? 'ANODOS' : 'KATHODOS';
    const c = _cycle(_id(rtId));
    if (!c || !_boardLocalOf(c, sd)) { WN5Act.strip(_boardHost(), _clientErr('board_local_gone', 'Το τοπικό φορτίο άλλαξε — ανανέωσε τη σελίδα')); return null; }
    const name = _loadLabel(c, sd) || 'Το φορτίο';
    // the strip already names the load when a local loading went (board_local_off): then the toast is short, never the same sentence twice
    const said = (out) => Array.isArray(out.warnings) && out.warnings.some((w) => w && w.code === 'board_local_off');
    const ok = (out) => (out.already ? 'Το φορτίο ήταν ήδη στα μακρινά'
      : said(out) ? 'Γύρισε στα μακρινά, στο «ΠΡΟΣ ΑΝΑΘΕΣΗ»' : name + ': γύρισε στα μακρινά, στο «ΠΡΟΣ ΑΝΑΘΕΣΗ»');
    const req = { method: 'POST', path: '/plan/loads/local', body: { rt_id: c.rt_id, side: sd, local: false } };
    const ll = _boardLocalPts(c, sd).map((s) => s.local_loading).filter(Boolean);
    const who = [...new Set(ll.map((x) => x.driver).filter(Boolean))].map((x) => (typeof PlainRef !== 'undefined' ? PlainRef.person(x) : x));
    const d = _dlg('local', 'Σε μακρινό');
    d.body.innerHTML = '<p>' + _esc(name) + '</p>'
      + '<p class="wn5-none">' + (ll.length ? 'Ακυρώνεται η τοπική φόρτωση (' + _esc(who.join(', ') || '—') + ')· ' : '')
      + 'το φορτίο πάει στο «ΠΡΟΣ ΑΝΑΘΕΣΗ».</p>';
    // red only when something of someone's goes (the loadings); a load without a local driver just changes list
    d.ft.innerHTML = '<button type="button" class="wi4-btn" data-act="cancel">Πίσω</button><button type="button" class="wi4-btn pri' + (ll.length ? ' wn5-danger' : '') + '" data-act="confirm">Σε μακρινό</button>';
    d.dlg.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-act]');
      if (!b || b.disabled || !_live()) return;
      if (b.dataset.act === 'cancel') { if (!d.busy) _close(d); return; }
      if (b.dataset.act !== 'confirm') return;
      // no request_id (as the cancel): a second «off» answers already:true and writes nothing
      _send(d, req, ok);
    });
    _gate(d);
    return d;
  };
  ACTS['local-board'] = (el) => WN5Act.localBoard(_id(el.dataset.rt), el.dataset.side);
  ACTS['local-board-cancel'] = (el) => WN5Act.localBoardCancel(_id(el.dataset.rt), el.dataset.side);
  ACTS['local-board-off'] = (el) => WN5Act.localBoardOff(_id(el.dataset.rt), el.dataset.side);

  // ═══ T18 · order card and «Διαγραφή παραγγελίας» (Figma 2011:10496), from the loaded board only (Ε-9) ═══
  // Everything the board knows of one national order: its waiting pieces and its legs on the week's cycles.
  function _orderFacts(natOrderId) {
    const items = _allItems().filter((x) => x.nat_order_id === natOrderId);
    const legs = [];
    for (const c of _cycles()) for (const s of c.stops || []) for (const l of s.legs || []) if (l.nat_order_id === natOrderId) legs.push({ c, s, l });
    return { items, legs };
  }
  const _temp = (t) => (typeof t === 'number' && isFinite(t) ? (t > 0 ? '+' : '') + String(t).replace('.', ',') + ' °C' : '—');
  const _sideWord = (side) => (side === 'ANODOS' ? 'ΑΝΟΔΟΣ' : 'ΚΑΘΟΔΟΣ');
  function _cardHTML(no, f) {
    const any = f.items[0] || (f.legs[0] && f.legs[0].l) || {};
    // «#N-2244» (Figma 2011:10506 / 10583): the '#' before the reference too, not only before the bare id
    const ref = '#' + (any.reference || no);
    // price and PE: the waiting pieces carry them, and since 074 the cycle's legs too (live F12, 28/10: an assigned
    // order read «Τιμή —» / «PE —» while the base had them). The dispatcher sees the price (locked decision 23/8).
    const src = f.items.concat(f.legs.map((x) => x.l));
    const price = src.find((x) => typeof x.price === 'number');
    // F4 (owner 28/10, 080): a price not written yet comes as price: null — «λείπει», never «—» (= the board did not say)
    const noPrice = !price && src.some((x) => Object.prototype.hasOwnProperty.call(x, 'price') && x.price === null);
    const pe = src.find((x) => typeof x.pallet_exchange === 'boolean');
    const pals = f.items.map((x) => x.pallets).concat(f.legs.filter((x) => x.l.act === 'load').map((x) => x.l.pallets));
    const pal = _sum(pals), palUnk = _unkN(pals);
    const assigned = f.legs.length > 0;
    const side = assigned ? f.legs[0].s.side : (f.items[0] ? _sideFor(f.items[0]) : 'KATHODOS');
    const row = (k, v) => '<div class="wn5-kv"><span>' + _esc(k) + '</span><b>' + _esc(v) + '</b></div>';
    // a long value wraps between its « · » parts, never inside one (fidelity T18: «10:00–» / «12:00» split the window)
    const rowP = (k, parts) => '<div class="wn5-kv"><span>' + _esc(k) + '</span><b>'
      + parts.map((p) => '<span class="wn5-np">' + _esc(p) + '</span>').join(' · ') + '</b></div>';
    // the Figma card is a navy head with the chips under the title, then one ruled section per heading
    const sec = (head, rows) => '<section class="wn5-sec"><div class="wn5-sec-h">' + head + '</div>' + rows + '</section>';
    const chips = '<div class="wn5-chips"><span class="wn5-chip">ΕΘΝΙΚΗ</span><span class="wn5-chip">' + _sideWord(side) + '</span>'
      + '<span class="wn5-chip ' + (assigned ? 'ok' : 'un') + '">' + (assigned ? 'ΑΝΑΤΕΘΗΚΕ' : 'ΠΡΟΣ ΑΝΑΘΕΣΗ') + '</span></div>';
    let h = sec('ΣΤΟΙΧΕΙΑ', row('Πελάτης', any.client || '—')
      // absent on both the pieces and the legs = «—», never a guess
      + row('Τιμή', price ? _pal(price.price) + ' € (χωρίς ΦΠΑ) · τιμολογείται χωριστά' : noPrice ? 'λείπει — γράψε την από «Επεξεργασία»' : '—')
      // F1: unknown pallets are said, never summed as 0 («;» all unknown, «12+;» some)
      + row('Παλέτες', palUnk ? (pal ? _palU(pal, palUnk) : ';') + ' · άγνωστες σε ' + palUnk + (palUnk === 1 ? ' φορτίο' : ' φορτία') : pal ? _pal(pal) : '—') + row('Θερμοκρασία', _temp(any.temperature_c)) + row('PE', pe ? (pe.pallet_exchange ? 'Ναι' : 'Όχι') : '—'));
    // one national order has one client, already in «Πελάτης»: a stop line names the place, the day and the window,
    // never the client again (live F12, 28/10 — it read as a second place under the first)
    const stopLine = (s, l) => [s.location || '—', _dayShort(_ymdOf(s.planned_from)), _hmw(s.planned_from, s.planned_to), _pal(l.pallets) + 'π'];
    const when = (a, b) => (a ? [_dayShort(_ymdOf(a)), _hmw(a, b)] : ['—']);
    let st = '';
    for (const x of f.legs) st += rowP(x.l.act === 'load' ? 'Φόρτωση' : 'Παράδοση', stopLine(x.s, x.l));
    for (const it of f.items) {
      st += rowP('Φόρτωση', [_placeName(it.at_hub ? _hubId() : it.position_location_id), ...when(it.load_from, it.load_to), _pal(it.pallets) + 'π'])
        + rowP('Παράδοση', [_placeName(it.nat_to_location_id), ...when(it.deliver_from, it.deliver_to), _pal(it.pallets) + 'π']);
    }
    h += sec('ΣΤΑΣΕΙΣ', st);
    let cy = '';
    const seen = new Set();
    for (const x of f.legs) {
      if (seen.has(x.c.rt_id)) continue;
      seen.add(x.c.rt_id);
      const r = _row(x.c.rt_id), t0 = r && r.tiles && r.tiles[0];
      const sd = _sideOfRow(r, x.s.side);
      const vs = sd && sd.veroia && sd.veroia.stopId != null ? (x.c.stops || []).find((s) => s.stop_id === sd.veroia.stopId) : null;
      const v = _veroiaOf(r, x.s.side);
      // «Βέροια Δευ 12/10 16:00–18:00» (2011:10560): the Veroia stop's own day, no « · » between day and window
      // Figma 2011:10556 «ΚΖΗ 2108 · Dimou A. · νέος κύκλος»: truck · driver · the cycle word — no trailer, no RT code.
      // A handover cycle (072b, several tiles) names its first segment as the board's first tile does (truck, driver).
      const veh = x.c.trip_type === 'PARTNER' ? [x.c.partner]
        : x.c.truck_id == null ? ['ΠΡΟΣ ΑΝΑΘΕΣΗ']
          : r && r.tiles && r.tiles.length > 1 && t0 ? [t0.line1, t0.line2] : [x.c.truck, x.c.driver || 'χωρίς οδηγό'];
      const cn = r && r.cycleNo ? 'κύκλος ' + (r.cycleNo.m > 1 ? r.cycleNo.n + '/' + r.cycleNo.m : r.cycleNo.n) : null;
      const vp = veh.concat(cn).filter((t) => t && t !== '—');
      cy += rowP('Φορτηγό', vp.length ? vp : ['—'])
        + row('Σκέλος', _sideWord(x.s.side) + (v ? ' · Βέροια ' + (vs ? _dayShort(_ymdOf(vs.planned_from)) + ' ' : '') + v : ''));
    }
    if (!seen.size) cy += row('Φορτηγό', 'ΠΡΟΣ ΑΝΑΘΕΣΗ');
    h += sec('ΚΥΚΛΟΣ', cy);
    // «invoiced» is not on the board: the delete list (dry run) says it when it is true
    h += sec('ΤΙΜΟΛΟΓΗΣΗ', row('Τιμολογήθηκε', '—'));
    return { html: h, chips, ref, client: any.client || '—', pal, palUnk };
  }
  // «Τι θα γίνει» rows the screen adds from the board it holds (Figma 2011:10585–10600): each vehicle's x/33 after the
  // order leaves, each stop left with no leg (plan_h_stops_sweep drops it), and each cycle that stays. The base's own
  // list follows them.
  function _deleteWhat(f, ctx, list) {
    const out = ['σβήνεται 1 παραγγελία · ' + (ctx.client || '—') + (ctx.pal || ctx.palUnk ? ' · ' + _palU(ctx.pal, ctx.palUnk) + 'π' : '')];
    const sides = new Map();
    for (const x of f.legs) {
      if (x.l.act !== 'load') continue;
      const k = x.c.rt_id + '|' + x.s.side;
      const p = sides.get(k) || { c: x.c, side: x.s.side, n: 0, unk: 0 };
      p.n += Number(x.l.pallets) || 0;
      if (x.l.pallets == null) p.unk++;
      sides.set(k, p);
    }
    for (const p of sides.values()) {
      const before = _sidePal(_row(p.c.rt_id), p.side);
      const bu = _sideUnk(_row(p.c.rt_id), p.side);
      out.push((p.c.truck || p.c.partner || '—') + ' πάει ' + _palU(before, bu) + ' → ' + _palU(Math.max(0, before - p.n), Math.max(0, bu - p.unk)) + '/33');
    }
    const stops = new Set();
    for (const x of f.legs) {
      if (stops.has(x.s.stop_id) || !(x.s.legs || []).every((l) => l.nat_order_id === ctx.no)) continue;
      stops.add(x.s.stop_id);
      out.push('η στάση ' + (x.s.location || '—') + ' · ' + _wd(_ymdOf(x.s.planned_from)) + ' ' + _hmw(x.s.planned_from, x.s.planned_to)
        + ' φεύγει από την ' + (x.s.side === 'ANODOS' ? 'άνοδο' : 'κάθοδο'));
    }
    // Figma 2011:10597: a cycle that keeps other legs stays with its payroll line. 072 lists rt_cancelled (with the
    // payroll) only for a cycle the order empties; the row is said only when the board agrees (another leg of another
    // order on the cycle) AND the base sent no rt_cancelled for it — never a «μένει» the base would contradict.
    const gone = new Set((list || []).filter((c) => c && c.kind === 'rt_cancelled').map((c) => Number(c.rt_id)));
    const cyc = [...new Map(f.legs.map((x) => [x.c.rt_id, x.c])).values()];
    const stay = cyc.filter((c) => !gone.has(Number(c.rt_id))
      && (c.stops || []).some((s) => (s.legs || []).some((l) => l.nat_order_id !== ctx.no)));
    for (const c of stay) {
      const name = cyc.length > 1 ? ' ' + _cycLabel(c) : '';
      out.push((c.trip_type === 'PARTNER' ? '' : 'η μισθοδοσία δεν αλλάζει · ') + 'ο κύκλος' + name + ' μένει');
    }
    return out;
  }

  WN5Act.orderCard = function orderCard(natOrderId) {
    const no = _id(natOrderId);
    const f = no ? _orderFacts(no) : { items: [], legs: [] };
    if (!f.items.length && !f.legs.length) {
      if (typeof toast === 'function') toast('Η παραγγελία #' + (no || '—') + ' είναι σε άλλη εβδομάδα — άνοιξε εκείνη την εβδομάδα', 'info');
      return null;
    }
    const card = _cardHTML(no, f);
    // 520 wide as the Figma card (2011:10503), the .wn5-dlg default — not the 800 «wide» shell
    const d = _dlg('card', card.ref + ' · ' + card.client);
    d.dlg.classList.add('wn5-ocard');
    // Figma audit B-25: a long client name stops at two lines (CSS), the whole title stays readable on hover
    d.dlg.querySelector('.wi4-dlg-t').title = card.ref + ' · ' + card.client;
    d.dlg.querySelector('.wi4-dlg-hd').insertAdjacentHTML('beforeend', card.chips);
    d.body.innerHTML = card.html;
    // «Επεξεργασία» opens the v5 national form (T20); delete is here and nowhere else (owner 19/10)
    d.ft.innerHTML = '<button type="button" class="wi4-btn" data-act="edit">Επεξεργασία</button>'
      + '<button type="button" class="wi4-btn wn5-danger-o" data-act="delete">Διαγραφή παραγγελίας</button>';
    d.dlg.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-act]');
      if (!b || b.disabled || !_live()) return;
      if (b.dataset.act === 'delete') WN5Act.deleteOrder(no, { host: d.msg, ref: card.ref, client: card.client, pal: card.pal, palUnk: card.palUnk });
      else if (b.dataset.act === 'edit') {
        _close(d);   // the card's own close (its listeners go with it) before the form takes the screen
        WN5Form.openOrder({ natOrderId: no });   // T20: edit = PATCH /plan/orders/:id, only what changed
      }
    });
    _gate(d);
    return d;
  };

  WN5Act.deleteOrder = async function deleteOrder(natOrderId, ctx) {
    ctx = ctx || {};
    const no = _id(natOrderId);
    if (!no) return null;
    const f = _orderFacts(no);
    const out = await WN5Act.twoStep({
      method: 'POST', path: '/plan/delete', body: { nat_order_id: no }, kind: 'delete', danger: true, verb: 'Διαγραφή', host: ctx.host,
      title: 'Διαγραφή παραγγελίας ' + (ctx.ref || '#' + no) + ';',
      // owner 21/10: «δεν έγινε», final, no restore (S-80)
      intro: ['Η διαγραφή είναι οριστική: δεν υπάρχει επαναφορά. Αν έγινε λάθος, καταχωρείται νέα παραγγελία· το ίχνος μένει στο Audit Trail.'],
      // 072 lists «invoiced» whenever national_orders.invoiced is true (plan_delete), so its absence from the list is
      // the base saying «not invoiced» (Figma 2011:10600)
      what: (list) => _deleteWhat(f, Object.assign({ no }, ctx), list).concat(list.some((c) => c && c.kind === 'invoiced') ? [] : ['δεν είχε τιμολογηθεί · τίποτα στο ERP']),
      // the reason is checked at execution only and is not part of the token (072:1951-1966)
      field: { key: 'reason', label: 'Λόγος διαγραφής *' },
    });
    if (out) await _afterSave(out, 'Διαγράφηκε η παραγγελία ' + (ctx.ref || '#' + no), {});
    return out;
  };

  // The distinct orders of a cycle on the loaded board: national orders and the international orders of its VS.
  function _cycleOrderMaps(c) {
    const nat = new Map(), vs = new Map();
    for (const s of (c && c.stops) || []) for (const l of s.legs || []) {
      if (l.nat_order_id != null) nat.set(l.nat_order_id, l);
      else if (l.order_id != null) vs.set(l.order_id, l);
    }
    return { nat, vs };
  }
  // the number beside ✈ «Άνοιγμα παραγγελιών»; null (no number) when the cycle is not on the board
  WN5Act.cycleOrderCount = function cycleOrderCount(rtId) {
    const c = _cycle(_id(rtId));
    if (!c) return null;
    const { nat, vs } = _cycleOrderMaps(c);
    return nat.size + vs.size;
  };
  // ✈ «Άνοιγμα παραγγελιών»: one national order = its card; else the list (a VS is the international's order)
  WN5Act.cycleOrders = function cycleOrders(rtId) {
    const c = _cycle(_id(rtId));
    if (!c) { WN5Act.strip(_boardHost(), _clientErr('rt_missing', 'Ο κύκλος δεν είναι στο board που φορτώθηκε — ανανέωσε')); return null; }
    const { nat, vs } = _cycleOrderMaps(c);
    if (nat.size === 1 && !vs.size) return WN5Act.orderCard([...nat.keys()][0]);
    const d = _dlg('card', 'Παραγγελίες · ' + _cycLabel(c));
    let h = '';
    // owner 31/10: delete from the Weekly too, one press from the cycle's list (the card keeps its own)
    for (const [no, l] of nat) h += '<div class="wn5-cand" data-line="nat"><span class="wn5-cand-m"><b>' + _esc(l.reference || '#' + no) + '</b><span>' + _esc(l.client || '—') + '</span></span><span>εθνική</span>'
      + '<button type="button" class="wi4-btn sm wn5-danger-o" data-act="del" data-no="' + no + '">Διαγραφή</button>'
      + '<button type="button" class="wi4-btn sm" data-act="card" data-no="' + no + '">Καρτέλα</button></div>';
    for (const [, l] of vs) h += '<div class="wn5-cand" data-line="vs"><span class="wn5-cand-m"><b>' + _esc(l.reference || 'VS') + '</b><span>' + _esc(l.client || '—') + '</span></span>'
      + '<span>διεθνής παραγγελία · αλλάζει από το Weekly Διεθνών</span><span></span><span></span></div>';
    d.body.innerHTML = h || '<p class="wn5-none">Ο κύκλος δεν έχει παραγγελίες.</p>';
    d.ft.innerHTML = '<button type="button" class="wi4-btn" data-act="cancel">Κλείσιμο</button>';
    d.dlg.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-act]');
      if (!b || !_live()) return;
      if (b.dataset.act === 'cancel') _close(d);
      else if (b.dataset.act === 'card') WN5Act.orderCard(_id(b.dataset.no));
      else if (b.dataset.act === 'del') {
        const no2 = _id(b.dataset.no), l = nat.get(no2) || {};
        WN5Act.deleteOrder(no2, { host: d.msg, ref: l.reference ? '#' + l.reference : null, client: l.client || null });
      }
    });
    return d;
  };

  // ═══ the actions of T12–T18 go above this line ═══

  // 072b (👤7 = β): the Δ4 dry run of PATCH /plan/rt/:id carries needs_confirm / confirm_token / consequences ONLY
  // when the change would remove a vehicle handover; the execution sends that token back. A dry run with
  // preview.conflict brings no list and no token, and that never means «nothing is removed» (072b plan
  // §Παράδοση στη Φ4 (ii)): no save until a new dry run without the conflict. ONE rule, used by the Δ4 panel.
  function rtSaveBody(dryBody, dryAnswer) {
    if (!dryBody || !dryAnswer || dryAnswer.dry_run !== true) return null;
    if (dryAnswer.preview && dryAnswer.preview.conflict) return null;
    const body = Object.assign({}, dryBody);
    delete body.dry_run;
    if (dryAnswer.needs_confirm === true) {
      if (!dryAnswer.confirm_token) return null;
      body.confirm_token = dryAnswer.confirm_token;
    }
    return body;
  }
  WN5Act.rtSaveBody = rtSaveBody;

  // for modules/wn5_assign.js (the form of «Ανάθεση») and the Veroia board: the same day, place and order rules
  Object.assign(KIT, { hubDayOf: _hubDayOf, hubDays: _hubDays, stopDay: _stopDay, placeName: _placeName, placeCity: _placeCity,
    wd: _wd, dow: _dow,
    // Π2: one reading of «busy» for every save (wn5_assign.js, wn5_edit.js, wn5_veroia.js)
    cycLabel: _cycLabel, busyOf: _busyOf, reqBusy: _reqBusy, busySend: _busySend, stopDays: _stopDays, softOf: _softOf, endAt: _endAt, segsOf: _segsOf, usesId: _usesId, coversDay: _coversDay });
  WN5Act._kit = KIT;
  WN5Act._plusMatch = _plusMatch;   // pure: pinned by tests/wn5-entry-fixes.test.js
  window.WN5Act = WN5Act;
})();
