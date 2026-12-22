// modules/wn5_veroia.js — National v5: «Σπάσε…», the ONLY place a delivery is split (S-111), behind FEATURES.WN_V5.
// Until 8/12/2026 this file also drew the Veroia board (the «ΒΕΡΟΙΑ» shelf over the Weekly, its «Νέο φορτίο» and the ✈
// «Στον Πίνακα Βέροιας»). The owner removed it on 8/12 («οκ τη προταση»): loads are built on the national load board
// (modules/wn5_loads.js, «Φορτία»), and a piece at Veroia without a truck is a «ΠΡΟΣ ΑΝΑΘΕΣΗ» row of the Weekly
// (core/wn5-logic.js). What stays here is the split, opened from the «⋯» of such a row (waitMore).
//
// Rules:
//  1. Nothing at load: this file only defines window.WN5Hub. Its buttons are inline handlers, each starting with the
//     WN5.active() guard.
//  2. Data = the board JSON (WN5.state) and its model (core/wn5-logic.js). Days are the base's (leave_by, overdue:
//     decision 18).
//  3. «Σπάσε…» is one of the three creations with a request_id (decision 44): one PlanApi.slot per open window,
//     memory only, the same id on every press until a confirmed 200; request_reused is checked on the board.
//  4. Colours only through classes of assets/style.css (critics unit weekly_natl_v5: hex 0).
//  5. A value that did not come is «—», never a guess.
(function () {
  'use strict';
  const K = () => WN5Act._kit;
  const _live = () => typeof WN5 !== 'undefined' && WN5.active();

  // A piece's Veroia day when the piece itself names none: the earliest nat_ready_day of what waits there to be split,
  // else the earliest leave_by of the stock — an overdue one leaves on the model's hub day (today in the week). The
  // model's hub.day alone is today: on a Tuesday it would offer Tuesday's trucks for a delivery that loads on Monday.
  // Clamped to the loaded week, the only days whose cycles the board has.
  // a stock piece's day: its leave_by, or the model's hub day (today) once overdue
  const _stockDay = (h, hub) => (h.overdue ? hub && hub.day : h.leave_by) || null;
  function _hubDay(model) {
    const k = K();
    const hub = model.hub;
    let days = (hub.split || []).map((h) => (k.item(h.pieceId) || {}).nat_ready_day).filter(Boolean);
    if (!days.length) days = (hub.stock || []).map((h) => _stockDay(h, hub)).filter(Boolean);
    let d = days.sort()[0] || hub.day || null;
    if (d && model.week) { const last = k.addDays(model.week, 6); if (d < model.week) d = model.week; else if (d > last) d = last; }
    return d;
  }
  // F27: a piece's own Veroia day, the one the split offers trucks on — a VS's cross-dock (vsHubDay), stock its own
  // hub.stock entry (overdue, leave_by), a national at Veroia none on the board (its nat_ready_day is its supplier's,
  // code review r3) → _hubDay
  function _pieceDay(it, model) {
    const k = K(), hub = model && model.hub;
    const se = it && it.is_stock && hub ? (hub.stock || []).find((h) => h.pieceId === it.piece_id) : null;
    const vh = it && !it.is_stock ? k.vsHubDay(it) : null;
    const own = it ? (it.is_stock ? _stockDay(se || it, hub) : vh ? vh.day : null) : null;
    return own || (hub ? _hubDay(model) : null);
  }
  // the cycles of the hub's day that load at Veroia (their KATHODOS has a Veroia stop)
  function _trucks(day) {
    const k = K();
    return k.dayRows(day).filter((r) => r.kath && r.kath.veroia).map((r) => {
      const c = k.cycle(r.rtId);
      return c ? { rtId: r.rtId, c, r, pal: k.sidePal(r, 'KATHODOS'), unk: k.sideUnk(r, 'KATHODOS'), win: k.veroiaOf(r, 'KATHODOS') } : null;
    }).filter(Boolean);
  }
  // the small list of the «⋯» of a row: gone on any outside press or Escape
  let _pop = null;
  function _popClose() { if (_pop) { document.removeEventListener('mousedown', _pop.out, true); window.removeEventListener('keydown', _pop.key, true); _pop.el.remove(); _pop = null; } }
  function _popOpen(anchor, html, onPick) {
    _popClose();
    const el = document.createElement('div');
    el.className = 'wn5-hub-pop';
    el.setAttribute('role', 'menu');
    el.innerHTML = html;
    document.body.appendChild(el);
    const r = anchor.getBoundingClientRect();
    el.style.top = (r.bottom + 4) + 'px';
    el.style.left = Math.max(8, Math.min(r.right - el.offsetWidth, window.innerWidth - el.offsetWidth - 8)) + 'px';
    const out = (ev) => { if (!el.contains(ev.target)) _popClose(); };
    const key = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); _popClose(); } };
    el.addEventListener('click', (ev) => { const b = ev.target.closest('[data-v]'); if (b) { const v = b.dataset.v; _popClose(); onPick(v); } });
    document.addEventListener('mousedown', out, true);
    window.addEventListener('keydown', key, true);
    _pop = { el, out, key };
  }
  // «⋯» of a «ΠΡΟΣ ΑΝΑΘΕΣΗ» row whose one load the base allows to split (WN5L canSplit): «Σπάσε…» only.
  // 114 (owner 8/11, 25/11): a load waiting at its loading point splits into parts that each stay «ΠΡΟΣ ΑΝΑΘΕΣΗ»;
  // a piece standing at Veroia (owner 8/12, the Veroia board removed) splits as it did on that board: a part goes on a
  // truck that loads at Veroia that day, or stays there and leaves by a day.
  function waitMore(pieceId, anchor) {
    if (!_live()) return;
    const k = K(), id = k.id(pieceId);
    if (!id || !anchor) return;
    const it = k.item(id);
    const atHub = !!(it && it.at_hub);
    _popOpen(anchor, '<button type="button" class="wn5-hub-pi" data-v="split">Σπάσε…</button>', (v) => { if (v === 'split') split(id, anchor, atHub ? null : { start: true }); });
  }


  // ═══ «Σπάσε…» (Figma 2011:8822): parts that add up, one POST with a request_id ═══
  const _valid = (s) => { const n = Number(String(s == null ? '' : s).trim().replace(',', '.')); return Number.isFinite(n) && n > 0 && Math.round(n * 10) === n * 10 ? n : null; };
  function _splitBody(st) {
    return { piece_id: st.pieceId, parts: st.parts.map((p) => {
      const o = { pallets: _valid(p.pal) };
      // 114: a part split at its loading point waits as the load did; the base takes pallets only there
      if (st.start) return o;
      // Π2: a part whose truck is on another trip those days — said on its line when it was chosen — carries accept_busy
      if (p.rt) { o.target = { rt_id: p.rt, side: 'KATHODOS' }; o.stops = p.stops; if (p.busy && p.busy.accept) o.target.accept_busy = true; }
      // B-26 (088): a part that stays leaves by the day shown, ALWAYS sent: the shown day is the written day, and the
      // base's default (nat_due_day − 1) is never re-decided here (principle 3). Needs 088 live: before it, bad_input.
      else if (p.t === 'stay' && p.day) o.leave_by = p.day;
      return o;
    }) };
  }
  function _partsOk(st) {
    if (st.parts.length < 2) return false;
    let sum = 0;
    for (const p of st.parts) {
      const n = _valid(p.pal);
      if (n === null || !p.t || (p.rt && !p.stops)) return false;
      sum += n;
    }
    return Math.round(sum * 10) === Math.round(st.total * 10);   // parts_sum (072:900), checked before the button lights
  }
  // opts.start (114): the load waits at its own loading point (a «ΠΡΟΣ ΑΝΑΘΕΣΗ» row of the Weekly): parts and their
  // sum only, no truck and no «φεύγει ως» — each part stays «ΠΡΟΣ ΑΝΑΘΕΣΗ» and is assigned on its own afterwards
  function split(pieceId, anchor, opts) {
    if (!_live()) return null;
    const k = K();
    const start = !!(opts && opts.start);
    const pid = k.id(pieceId);
    const it = pid ? k.item(pid) : null;
    // start: at its loading point only (WN5L canSplit's rule), never a load waiting at a transfer stop
    const atStart = (x) => !x.at_hub && x.is_stock !== true && x.position_location_id != null && Number(x.position_location_id) === Number(x.nat_from_location_id);
    if (start ? (!it || !atStart(it)) : (!it || !it.at_hub)) {
      WN5Act.strip(k.boardHost(), k.clientErr('piece_missing', start ? 'Το φορτίο δεν περιμένει πια στη φόρτωσή του — ανανέωσε' : 'Η παράδοση δεν είναι πια στη Βέροια — ανανέωσε'));
      return null;
    }
    // F1 (080): a piece whose pallets are not known yet does not split (the base refuses it: parts_sum … pallets
    // unknown) — said here, before a dialog whose sum could never close
    if (it.pallets == null) { WN5Act.strip(k.boardHost(), k.clientErr('pallets_unknown', 'Οι παλέτες του φορτίου δεν είναι γνωστές — γράψε τες πρώτα στην παραγγελία (Καρτέλα → Επεξεργασία), μετά σπάσε')); return null; }
    // the trucks of the PIECE's Veroia day, (_pieceDay), never the earliest day of everything at Veroia:
    // that is the earliest of every row, and offered trucks that had loaded days before (usability test 2/11 §3.1).
    // Clamped to the loaded week, the only days whose cycles the board has.
    const m = (WN5.state() || {}).model;
    let day = start ? null : (_pieceDay(it, m) || it.nat_ready_day);
    if (m && m.week && day) { const last = k.addDays(m.week, 6); if (day < m.week) day = m.week; else if (day > last) day = last; }
    const hubId = k.hubId();
    // the snapshot (rule 4): the piece, its needs, the day's Veroia cycles with their delivery stops; the label says
    // the day beside the hours, so «14:00–23:59» never reads as today
    const st = { pieceId: pid, total: it.pallets, item: k.copy(it), needs: k.needs(it, false, hubId), day, start,
      trucks: start ? [] : _trucks(day).map((t) => ({ rtId: t.rtId, cyc: k.copy(t.c), label: k.cycText(t.c, t.r).l1.split(' · ')[0] + ' · Βέροια ' + k.dayShort(day) + (t.win ? ' ' + t.win : ''), pal: t.pal, unk: t.unk || 0,
        sideStops: k.copy((t.c.stops || []).filter((s) => s.side === 'KATHODOS' && s.location_id !== hubId)) })),
      parts: [{ t: '', rt: null, pal: '', stops: null }, { t: 'stay', rt: null, pal: '', stops: null }],
      slot: PlanApi.slot() };
    // B-26 (Figma 2011:8744): the day a part that stays leaves by, shown and changeable before the save, prefilled
    // with the base's own: the evening before the national day (decision 18). Never the piece's leave_by: stock has
    // no «⋯» (it is not split here), and a piece sent back to Veroia after riding still holds its old stock day.
    st.defDay = !start && it.nat_due_day ? k.addDays(it.nat_due_day, -1) : null;
    st.parts[1].day = st.defDay;
    if (start) for (const p of st.parts) p.t = 'stay';
    // a popover under the row's «⋯» (Figma 2011:8744: drawn floating over the board), no «×»
    // Figma 2011:8822: the popover ends at the row's buttons and opens to their left, over the lists it splits, so the
    // ΦΟΡΤΗΓΑ capacity column beside them stays in view (whole-frame r4: opened rightwards it covered «27/33 · 6 ελεύθερες»)
    const a = anchor && anchor.getBoundingClientRect ? anchor : null;
    const d = k.dlg('split', 'Σπάσε · ' + (it.client || '—') + ' · ' + k.pal(it.pallets) + 'π', { pop: true, anchor: a, onClose: () => st.slot.close() });
    d.ft.innerHTML = '<button type="button" class="wi4-btn" data-act="cancel">Άκυρο</button><button type="button" class="wi4-btn pri" data-act="save">Σπάσε</button>';
    const sumHTML = () => {
      const ns = st.parts.map((p) => _valid(p.pal));
      const s = ns.reduce((a, n) => a + (n || 0), 0);
      const okSum = Math.round(s * 10) === Math.round(st.total * 10) && ns.every((n) => n !== null);
      return '<span class="wn5-sum' + (okSum ? ' ok' : '') + '">' + k.esc(ns.map((n) => (n === null ? '—' : k.pal(n))).join(' + ') + ' = ' + k.pal(s) + (okSum ? ' ✓' : ' · πρέπει ' + k.pal(st.total))) + '</span>';
    };
    // what a part does: on a truck «before → after/33 · μπαίνει kη» (Figma 2011:8832); staying, the day it leaves by
    const badgeHTML = (p) => {
      if (st.start) return '';
      const tr = p.rt ? st.trucks.find((t) => t.rtId === p.rt) : null;
      if (tr) {
        const after = tr.pal + (_valid(p.pal) || 0);
        let rank = null;
        try { if (typeof WN5L !== 'undefined' && st.item.deliver_from) rank = WN5L.stopRank(tr.sideStops, st.item.deliver_from); } catch (e) { k.log(e, 'WN5Hub split stopRank'); }
        return '<span class="wn5-cap' + (after > 33 ? ' over' : '') + '">' + k.esc(WN5L.palText(tr.pal, tr.unk) + ' → ' + WN5L.palText(after, tr.unk) + '/33' + (after > 33 ? ' · υπέρβαση ' + k.pal(after - 33) : '') + (rank > 0 ? ' · μπαίνει ' + rank + 'η' : '')) + '</span>'
          // item 1 (8/11): a delivery whose day had passed goes on the truck's Veroia day — the day said is the sent one
          + (p.stops ? (st.needs.some((n) => n.role === 'drop' && !n.hub && !(n.from && n.to) && n.day) ? ' <span class="wn5-part-u">παράδοση ' + k.esc(k.dayShort(p.late && p.late.length ? p.late[0].day : st.needs.find((n) => n.role === 'drop').day)) + ' όλη η ημέρα</span>' : '')
            : ' <span class="wn5-miss">λείπει ο προορισμός από τη βάση</span>')
          + (p.busy ? ' <span class="wn5-why wn5-soft" data-busy>' + k.esc(p.busy.text) + '</span>' : '');
      }
      if (p.t !== 'stay') return '';
      if (!p.day) return '<span class="wn5-part-u">μένει απόθεμα</span>';
      // relaxed rules (owner 31/10): a day gone or after the delivery is allowed, said before the save. «Today» is the
      // Athens day, the one the base's overdue reads (071 v_piece_state), whatever the machine's clock zone.
      const today = WN5L.athensDay(new Date().toISOString()) || '';
      const warn = today && p.day < today ? 'έχει περάσει · θα φαίνεται σε καθυστέρηση'
        : st.defDay && p.day > st.defDay ? 'μετά την παράδοση ' + k.dayShort(st.item.nat_due_day) : '';
      return '<span class="wn5-part-u">φεύγει ως</span><span class="wn5-part-d wn5-lb">'
        + '<button type="button" class="wn5-lb-b" data-act="lb" data-n="-1" data-i="' + st.parts.indexOf(p) + '" aria-label="Μία ημέρα νωρίτερα">‹</button>'
        + '<span>' + k.esc(k.dayShort(p.day) + ' 22:00') + '</span>'
        + '<button type="button" class="wn5-lb-b" data-act="lb" data-n="1" data-i="' + st.parts.indexOf(p) + '" aria-label="Μία ημέρα αργότερα">›</button></span>'
        + (warn ? ' <span class="wn5-miss">' + k.esc(warn) + '</span>' : '');
    };
    const partHTML = (p, i) => {
      if (st.start) {
        return '<div class="wn5-part" data-i="' + i + '"><span class="wn5-part-u wn5-part-n">Μέρος ' + (i + 1) + '</span>'
          + '<input class="wn5-hm wn5-part-p" data-part-pal data-i="' + i + '" inputmode="decimal" aria-label="Παλέτες του μέρους ' + (i + 1) + '" value="' + k.esc(p.pal) + '"><span class="wn5-part-u">παλέτες</span></div>';
      }
      const opts = '<option value="">— διάλεξε —</option><option value="stay"' + (p.t === 'stay' ? ' selected' : '') + '>μένει στη Βέροια</option>'
        + st.trucks.map((t) => '<option value="rt:' + t.rtId + '"' + (p.t === 'rt:' + t.rtId ? ' selected' : '') + '>' + k.esc(t.label) + '</option>').join('');
      return '<div class="wn5-part" data-i="' + i + '"><select data-part-target data-i="' + i + '" aria-label="Πού πάει το μέρος ' + (i + 1) + '">' + opts + '</select>'
        + '<input class="wn5-hm wn5-part-p" data-part-pal data-i="' + i + '" inputmode="decimal" aria-label="Παλέτες του μέρους ' + (i + 1) + '" value="' + k.esc(p.pal) + '"><span class="wn5-part-u">παλέτες</span>'
        + '<span class="wn5-hub-sp"></span><span class="wn5-pbadge" data-i="' + i + '">' + badgeHTML(p) + '</span></div>';
    };
    const draw = () => {
      d.body.innerHTML = (st.start
        ? '<p class="wn5-split-i">' + k.esc('Άθροισμα ' + k.pal(st.total) + '· κάθε μέρος μένει «ΠΡΟΣ ΑΝΑΘΕΣΗ».') + '</p>'
        : '<p class="wn5-split-i">Πού πάει κάθε μέρος· το άθροισμα πρέπει να είναι ' + k.esc(k.pal(st.total)) + '.</p>')
        // no truck loads at Veroia that day: said, never an empty list that reads as «not loaded yet» (principle 1)
        + (st.trucks.length || st.start ? '' : '<p class="wn5-split-i wn5-split-none">' + k.esc('Κανένα φορτηγό δεν φορτώνει στη Βέροια ' + (st.day ? k.dayShort(st.day) : '—')) + '</p>')
        + st.parts.map(partHTML).join('') + '<div class="wn5-split-f"><button type="button" class="wi4-link" data-act="more">+ ακόμη ένα μέρος</button><span class="wn5-hub-sp"></span>' + sumHTML() + '</div>';
      d.refresh();
    };
    // a keystroke redraws the sum and the badges, never the inputs (focus and caret stay)
    d.refresh = () => {
      const b = d.dlg.querySelector('[data-act="save"]');
      if (b) b.disabled = d.locked || d.busy || !_partsOk(st);
      const s = d.body.querySelector('.wn5-sum');
      if (s) s.outerHTML = sumHTML();
      for (const el of d.body.querySelectorAll('.wn5-pbadge')) { const p = st.parts[Number(el.dataset.i)]; if (p) el.innerHTML = badgeHTML(p); }
    };
    d.dlg.addEventListener('change', (ev) => {
      const el = ev.target;
      if (!el.matches('[data-part-target]')) return;
      const p = st.parts[Number(el.dataset.i)];
      p.t = el.value;
      p.rt = /^rt:/.test(el.value) ? k.id(el.value.slice(3)) : null;
      if (p.t === 'stay' && !p.day) p.day = st.defDay;
      // a part on a truck needs its stops on that cycle: the Veroia stop and the delivery (072 plan_h_put per part)
      const tr = p.rt ? st.trucks.find((t) => t.rtId === p.rt) : null;
      // B1: a delivery with no window of its own (a VS bridge) goes on its day, whole day — the badge says it
      const r = tr ? k.stopsFor(st.needs, tr.cyc, 'KATHODOS', null, (n) => k.dayWin(n)) : null;
      p.stops = r && !r.missing.length ? r.stops : null;
      p.late = r && !r.missing.length ? r.late : [];
      // Π2: the truck's other trips on those days, read once at the choice (the line shows it, the save sends it)
      p.busy = tr && p.stops ? k.reqBusy({ method: 'POST', path: '/plan/legs', body: { target: { rt_id: p.rt, side: 'KATHODOS' }, stops: p.stops } }, tr.cyc) : null;
      draw();
    });
    d.dlg.addEventListener('input', (ev) => {
      const el = ev.target;
      if (!el.matches('[data-part-pal]')) return;
      st.parts[Number(el.dataset.i)].pal = el.value;
      d.refresh();
    });
    d.dlg.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-act]');
      if (!b || b.disabled || !_live()) return;
      if (b.dataset.act === 'cancel') { if (!d.busy) k.close(d); }
      else if (b.dataset.act === 'more') { st.parts.push({ t: st.start ? 'stay' : '', rt: null, pal: '', stops: null }); draw(); }
      else if (b.dataset.act === 'lb') {
        const p = st.parts[Number(b.dataset.i)];
        // not while a press is on its way: its bytes are the request (rule 3, decision 44)
        if (p && p.day && !d.busy) {
          p.day = k.addDays(p.day, Number(b.dataset.n));
          d.refresh();
          // refresh rewrote the badge: the same arrow again, so a keyboard user keeps stepping
          const again = d.body.querySelector('[data-act="lb"][data-i="' + b.dataset.i + '"][data-n="' + b.dataset.n + '"]');
          if (again) again.focus();
        }
      }
      else if (b.dataset.act === 'save' && _partsOk(st)) {
        k.send(d, { method: 'POST', path: '/plan/pieces/split', body: _splitBody(st), requestId: st.slot.id }, 'Αποθηκεύτηκε το σπάσιμο', {
          slot: st.slot, intl: true,
          // 114: refused at the loading point (not_at_hub) = the load took a truck since the board was read, or the
          // owner closed new splits there (114's partial rollback) — said in words, the Worker's «στη Βέροια» would
          // point at the wrong place
          onFail: st.start ? (e) => { if (e && e.code === 'not_at_hub') WN5Act.strip(d.msg, k.clientErr('not_at_start', 'Δεν σπάει εδώ: μπήκε σε φορτηγό ή το σπάσιμο στη φόρτωση έκλεισε — ανανέωσε')); } : null,
          // request_reused: saved by the first press — the piece is no longer on the board's lists (it split)
          onReused: (b2) => (!(b2 && ((b2.hub || []).some((h) => h.piece_id === pid) || (b2.waiting || []).some((w) => w.piece_id === pid))) ? { piece_id: pid } : null),
        });
      }
    });
    draw();
    k.place(d);
    k.gate(d);
    return d;
  }

  // The day the assignment form opens on for a piece that waits at Veroia alone (WN5L.atHubAlone), pressed on its own
  // ΠΡΟΣ ΑΝΑΘΕΣΗ row: the piece's Veroia day (_pieceDay, the rule the removed board's «Σε φορτηγό ▾» used), and a late
  // piece today, never a past day (the removed «Νέο φορτίο»'s rule; Sotiris 8/11 item 1: a past day is refused).
  function dayOf(pieceId) {
    const k = K(), m = (WN5.state() || {}).model;
    const it = k.item(k.id(pieceId));
    let d = _pieceDay(it, m);
    const today = m && m.today;
    // today only while today is in the loaded week: an older week's board has none of today's trucks (code review 8/12)
    const inWeek = today && m.week && today >= m.week && today <= K().addDays(m.week, 6);
    if (d && it && it.overdue && inWeek && d < today) d = today;
    return d || null;
  }
  window.WN5Hub = Object.freeze({ split, waitMore, dayOf });
})();
