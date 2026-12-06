// core/wn5-labels.js — National v5 (F4α, T11): the ONLY texts of the v5 screens for codes the Worker sends WITHOUT
// a text: warnings[].code of a write or a preview, consequences[].kind of a dry run. Every other message the screen
// shows is error.message, preview.conflict.message or notice.message as the Worker / the DB wrote it (principle 3:
// a second copy of a Worker text drifts). tests/wn5-labels.test.js holds both maps equal to the codes 072 builds.
//
// Amounts: the DB strips amount / advance / expenses / invoice_number for every role but owner and accountant
// (plan_h_strip_amounts, 072:381). A line shows an amount ONLY when the key is present in the item — the screen never
// checks a role (owner 23/10, decision 41; no role gate on screens, owner 10/10).
// No line says «πληρωμένη» (decision 10, S-85): the base cannot know what was paid, so the list names the month.
// Pure: no DOM, no clock — one piece of state only, the trip namer a page may set (setNamer, item 12 8/11): without it
// every line is the same for every caller. UMD like core/wi4-logic.js: require() in node tests, window.WN5Lab in the page.
(function (root) {
  'use strict';
  const SIDE_ACC = Object.freeze({ KATHODOS: 'ΚΑΘΟΔΟ', ANODOS: 'ΑΝΟΔΟ' });
  const side = (s) => SIDE_ACC[s] || '—';
  const num = (n) => (typeof n === 'number' && isFinite(n) ? n : null);
  const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k) && o[k] !== null && o[k] !== undefined;
  function pal(n) { const v = num(n); return v === null ? '—' : String(Math.round(v * 10) / 10).replace('.', ','); }
  // The month as Figma H4/H6 write it (approval 25/10, Σ8): «γραμμή μισθοδοσίας με ποσό (Οκτώβριος)».
  const MONTHS = Object.freeze(['Ιανουάριος', 'Φεβρουάριος', 'Μάρτιος', 'Απρίλιος', 'Μάιος', 'Ιούνιος', 'Ιούλιος', 'Αύγουστος', 'Σεπτέμβριος', 'Οκτώβριος', 'Νοέμβριος', 'Δεκέμβριος']);
  // Sotiris report 8/11 (item 12), owner rule 31/10: a trip is never named by its RT code on the screen. The Worker
  // names one by rt_id / code only; the page that holds the board gives the name (plate · driver, the partner) with
  // setNamer(fn(rt_id, code) → text | null). Without a name the line says «το δρομολόγιο» / «το φορτηγό», never the code.
  let _namer = null;
  function rtName(id, code) {
    try { const n = _namer ? _namer(id == null ? null : Number(id), code || null) : null; return n ? String(n) : null; }
    catch (_) { return null; }
  }
  function setNamer(fn) { _namer = typeof fn === 'function' ? fn : null; }
  // 127 (owner 6/12): a LOAD of the board is named as an order is («ΦΑΓΕ, Larisa → Veroia · Πέμ 10/12», PlainRef.order):
  // the page that holds the board gives it with setLoadNamer(fn(rt_id, side) → text | null). Without it, «Το φορτίο».
  let _loadNamer = null;
  function loadName(id, sd) {
    try { const n = _loadNamer ? _loadNamer(id == null ? null : Number(id), sd || null) : null; return n ? String(n) : null; }
    catch (_) { return null; }
  }
  function setLoadNamer(fn) { _loadNamer = typeof fn === 'function' ? fn : null; }
  // a driver as the papers write one («Σαρίδης Γ.»): core/plain-ref.js person, the one copy (principle 3)
  function person(full) {
    const P = typeof PlainRef !== 'undefined' ? PlainRef
      : (typeof require === 'function' ? (() => { try { return require('./plain-ref.js'); } catch (_) { return null; } })() : null);
    return P && typeof P.person === 'function' ? P.person(full) : String(full || '');
  }
  function month(m) { const x = /^(\d{4})-(\d{2})$/.exec(String(m || '')); return x && MONTHS[Number(x[2]) - 1] ? MONTHS[Number(x[2]) - 1] : '—'; }
  function day(d) { const x = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return x ? x[3] + '/' + x[2] : '—'; }
  function eur(n) {
    const v = num(n);
    return v === null ? null : v.toLocaleString('el-GR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' €';
  }
  // «· ποσό 120,00 € · προκαταβολή 50,00 €» — each part only when its key came in the item.
  function amounts(c) {
    const out = [];
    for (const [k, w] of [['amount', 'ποσό'], ['advance', 'προκαταβολή'], ['expenses', 'έξοδα']]) {
      if (has(c, k) && eur(c[k])) out.push(w + ' ' + eur(c[k]));
    }
    return out.length ? ' · ' + out.join(' · ') : '';
  }

  // The trailer's pallets are ONE number (principle 3): WN5L.CAP of core/wn5-logic.js, itself held to the over_33
  // HAVING of 072 by tests/wn5-logic.test.js — never a second literal here. Read at call time: app.html loads
  // wn5-logic.js before this file, node require()s it; a sandbox without it gets lines without the number.
  function cap() {
    if (typeof WN5L !== 'undefined' && WN5L && typeof WN5L.CAP === 'number') return WN5L.CAP;
    if (typeof require === 'function') { try { return require('./wn5-logic.js').CAP; } catch (_) { return null; } }
    return null;
  }

  const WARNING = Object.freeze({
    // 124 (owner 5/12, E2): the truck has two trips that could take the load that day - the base joins none (it does
    // not guess) and the load stays a trip of its own; the user picks with «+» on the trip it belongs to
    board_join_many: () => 'Το φορτηγό έχει δύο δρομολόγια εκείνη την ημέρα — το φορτίο έμεινε χωριστό δρομολόγιο',
    // 124: the truck's trip of that day already has an amount in payroll, priced without this load - the base does not
    // change what that line covers in silence; the load stays a trip of its own (two lines) and the user is told
    board_join_paid: () => 'Το δρομολόγιο του φορτηγού εκείνης της ημέρας έχει ήδη ποσό στη μισθοδοσία — το φορτίο έμεινε χωριστό δρομολόγιο',
    // 124 (code review xhigh 5/12): any other join the form announced that the base did not make is said, never
    // silent, with its reason (why): that trip changed while the save waited for it - a fresh look may join it -, or
    // the load already has a local loading, a payroll amount or a cost line (the screen does not see those)
    board_join_skipped: (w) => (w && w.why === 'changed'
      ? 'Το δρομολόγιο του φορτηγού άλλαξε την ώρα της αποθήκευσης — το φορτίο έμεινε χωριστό δρομολόγιο· δες ξανά τον πίνακα'
      : w && w.why === 'load'
        ? 'Το φορτίο έχει ήδη τοπική φόρτωση, ποσό μισθοδοσίας ή έξοδα — δεν μπήκε στο δρομολόγιο του φορτηγού, έμεινε χωριστό δρομολόγιο'
        : 'Το φορτίο δεν μπήκε στο δρομολόγιο του φορτηγού — έμεινε χωριστό δρομολόγιο'),
    // 124: a piece the board had marked «δεν υπάρχει» was put on a trip, so it exists: the mark went with the save
    not_there_cleared: () => 'Ένα φορτίο του πίνακα που ήταν «δεν υπάρχει» μπήκε σε δρομολόγιο — δεν είναι πια «δεν υπάρχει»',
    // 127 («Τοπικό», owner 6/12): a local load of the board got a truck through another path than the board (an API
    // call, an older screen). The base keeps the truck and says it; B-66 stays red until the truck or «Τοπικό» goes
    board_local_vehicle: (w) => 'Το φορτίο της ' + side(w.side) + ' είναι «Τοπικό» και πήρε φορτηγό — βγάλε το φορτηγό ή το «Τοπικό» στον πίνακα',
    // 127: the local loadings of a load went with this act - «Τοπικό» taken off (off), a point that left the load
    // (stop) or a load taken apart (apart). A ΤΟΠΙΚΟ payroll line with an amount goes to review (local_payroll_review)
    // «Τοπικό» off (off), from the board's sheet or the Weekly's «Σε μακρινό» - the same base function - names the load
    // and whose local loading went (owner 6/12): «ΦΑΓΕ, Larisa → Veroia · Πέμ 10/12: γύρισε στα μακρινά· η τοπική
    // φόρτωση (Σαρίδης Γ.) ακυρώθηκε». The names come in the warning: the re-read board no longer has those loadings
    board_local_off: (w) => {
      const n = Array.isArray(w && w.local_move_ids) ? w.local_move_ids.length : 0;
      const drv = [...new Set((Array.isArray(w && w.drivers) ? w.drivers : []).filter(Boolean))].map(person).filter(Boolean);
      if (w && w.why === 'off') {
        return (loadName(w.rt_id, w.side) || 'Το φορτίο') + ': γύρισε στα μακρινά'
          + (drv.length ? '· η τοπική φόρτωση (' + drv.join(', ') + ') ακυρώθηκε' : n ? '· η φόρτωση με τοπικό ακυρώθηκε' : '');
      }
      const what = n === 1 ? 'Η φόρτωση με τοπικό ακυρώθηκε' : (n ? n + ' φορτώσεις με τοπικό ακυρώθηκαν' : 'Οι φορτώσεις με τοπικό ακυρώθηκαν');
      return what + ({ off: ': το φορτίο δεν είναι πια «Τοπικό»', stop: ': το σημείο βγήκε από το φορτίο', apart: ': το φορτίο χωρίστηκε' }[w && w.why] || '');
    },
    // A preview before a save: the side and the sum. After a save over_33 is never a line (owner 1/11: it stays on the
    // truck's row, WN5Act.savedWarnings), so the «— αποθηκεύτηκε» form of Δ12 tile 7 is gone with its last caller.
    over_33: (w) => {
      const c = cap();
      if (num(w.pallets) === null || c === null) return 'Υπέρβαση ' + (c === null ? '' : c + ' ') + 'παλετών στην ' + side(w.side);
      return 'Υπέρβαση ' + pal(w.pallets - c) + 'π στην ' + side(w.side) + ' · ' + pal(w.pallets) + '/' + c;
    },
    mixed_temp: (w) => 'Μεικτές θερμοκρασίες στην ' + side(w.side) + ' · διαφορά ' + pal(w.delta_c) + ' °C',
    v1_same_truck: () => 'Το ίδιο φορτηγό είναι σε διεθνές δρομολόγιο τις ίδιες ημέρες',
    local_payroll_review: () => 'Η γραμμή μισθοδοσίας του τοπικού οδηγού με ποσό πάει για έλεγχο στο λογιστήριο',
    vs_day_differs: (w) => 'Η ημέρα του VS διαφέρει από την πρώτη ημέρα του στη Βέροια (' + day(w.first_hub_day) + ')',
    // 092: the pallets were written, but the international order has no column of that point (its stop number is not 1-10)
    // 092: a truck «Ορισμός ημέρας» could not move with the VS day (its stop ran, or one of its own rules says no)
    vs_truck_kept: (w) => (w.truck || 'Το φορτηγό') + ' μένει στη Βέροια ' + day(w.day) + ' — '
      + ({ executed: 'η στάση του έγινε', truck_busy: 'είναι απασχολημένο τότε', driver_busy: 'ο οδηγός είναι απασχολημένος τότε',
           need_token: 'έχει αλλαγή οχήματος', leg_order: 'οι στάσεις του δεν το επιτρέπουν' }[w.reason] || 'δεν μετακινείται'),
    // 093 (owner 2/11, "we relax the rules"): an ANODOS of the trip runs before one of its KATHODOS - the base saves it
    // and writes it in the history; day = each stop's Athens day, the day of its planned_to (a night window 22:00-06:00
    // lives on its morning; the base sends it)
    side_time: (w) => {
      const a = w.anodos || {}, k = w.kathodos || {};
      return 'Η ΑΝΟΔΟΣ (' + (a.location || '—') + ' ' + day(a.day) + ') γίνεται πριν από την ΚΑΘΟΔΟ (' + (k.location || '—') + ' '
        + day(k.day) + ') · αποθηκεύεται, γράφεται στο ιστορικό';
    },
    vs_order_column_missing: () => 'Οι παλέτες γράφτηκαν· η διεθνής παραγγελία δεν έχει πεδίο για αυτό το σημείο — έλεγξέ τη',
    // 095 (owner 2/11): a local loading kept on another day than its stop (loaded the evening before) — allowed, said
    local_loading_other_day: (w) => 'Η φόρτωση με τοπικό γράφτηκε ' + day(w.move_date) + ', η στάση είναι ' + day(w.stop_day),
    // 072b: a stop that the new vehicle now executes (the driver sheet and the payroll days follow it)
    seg_stop_moved: (w) => `η στάση #${w.stop_id} περνά στο όχημα του άλλου τμήματος (#${w.from_segment_id} → #${w.to_segment_id})`,
    // 072b H-24: the handover time falls inside the stop's window — it stays with the segment of its arrival (H-9)
    seg_stop_straddles: (w) => `η ώρα της αλλαγής πέφτει μέσα στο παράθυρο της στάσης #${w.stop_id}: μένει στο τμήμα της άφιξης`,
    // 081 (owner 31/10): a point's new window did not take its truck's stop with it, and why. 'shared' names how many
    // other points stop there: the stop-time change moves it for all of them, with its own preview. 'windows_differ':
    // points of the same save asked the one stop for different windows (no other point is there to count). Any other
    // reason is a rule the move broke (owner 31/10, loose rules now): the point was saved and the stop stayed.
    stop_kept: (w) => {
      const n = Array.isArray(w.others) ? w.others.length : 0;
      const nm = rtName(w.rt_id, w.rt_code);
      const head = `η στάση του φορτηγού${nm ? ' (' + nm + ')' : ''} δεν άλλαξε`;
      if (w.reason === 'executed') return head + ': έχει ήδη εκτελεστεί';
      if (w.reason === 'handover') return head + ': ο κύκλος έχει αλλαγή οχήματος · «Αλλαγή ώρας στάσης ›»';
      if (w.reason === 'windows_differ') return head + ': σημεία αυτής της αποθήκευσης ζητούν διαφορετική ώρα εκεί · «Αλλαγή ώρας στάσης ›»';
      // a rule the move would break (the point was saved, the stop stayed): the rule in words, never a code; the
      // busy detail only when it is cycle codes (in a race plan_h_finish can only name its EXCLUDE constraint)
      if (w.reason === 'truck_busy') return head + ': το φορτηγό είναι απασχολημένο τότε';   // detail = RT codes: not shown (item 12)
      if (w.reason === 'driver_busy') return head + ': ο οδηγός είναι απασχολημένος τότε';
      if (w.reason === 'stop_order' || w.reason === 'side_order' || w.reason === 'leg_order') return head + ': η νέα ώρα χαλάει τη σειρά των στάσεων του κύκλου · «Αλλαγή ώρας στάσης ›»';
      if (w.reason === 'payroll_locked') return head + ': η μισθοδοσία του κύκλου έχει ήδη ποσά';
      if (w.reason !== 'shared') return head + ': η μετακίνηση δεν επιτρέπεται εδώ · «Αλλαγή ώρας στάσης ›»';
      return head + `: εξυπηρετεί και ${n === 1 ? '1 άλλο σημείο' : n > 1 ? n + ' άλλα σημεία' : 'άλλα σημεία'} · «Αλλαγή ώρας στάσης ›» την αλλάζει για όλα`;
    },
  });

  const CONSEQUENCE = Object.freeze({
    // 073: one payroll line per driver of the cycle; when the item carries the driver's segment (segment_text,
    // «RT-… · ΑΡΧΙΚΟ ως <σημείο>») the line names it, without the key it stays byte-identical to T11's.
    payroll_amount: (c) => 'γραμμή μισθοδοσίας με ποσό (' + (c.segment_text ? c.segment_text + ' · ' : '') + month(c.month) + ')' + amounts(c),
    costs: (c) => {
      const n = num(c.count);
      const head = (n === null ? '—' : String(n)) + ' ' + (n === 1 ? 'γραμμή' : 'γραμμές') + ' ' + (c.pay_source || 'εξόδων');
      return has(c, 'amount') && eur(c.amount) ? head + ' · ' + eur(c.amount) : head;
    },
    executed_leg: (c) => 'διόρθωση: η παράδοση της ' + day(c.stop_day) + ' έχει ήδη γίνει',
    later_leg: (c) => { const n = rtName(c.rt_id, c.code); return 'φεύγει μαζί και το επόμενο σκέλος' + (n ? ' · ' + n : ''); },
    local_loading: (c) => 'ακυρώνεται η φόρτωση με τοπικό της ' + day(c.move_date),
    local_payroll: (c) => 'γραμμή μισθοδοσίας τοπικού με ποσό (' + month(c.month) + ')' + amounts(c) + ' · πάει για έλεγχο στο λογιστήριο',
    rt_cancelled: (c) => { const n = rtName(c.rt_id, c.code); return 'το δρομολόγιο' + (n ? ' · ' + n + ' ·' : '') + ' θα σβηστεί'; },
    // invoice_number is a money key: a dispatcher's item never has it (S-87)
    invoiced: (c) => (has(c, 'invoice_number') ? 'τιμολογήθηκε (' + c.invoice_number + '): ' : 'τιμολογήθηκε: ') + 'το ERP κάνει το πιστωτικό',
    // 072b (👤7 = β): Move, Delete and plan_rt_update that narrow a cycle past a handover remove it after the token
    seg_removed: (c) => `θα αφαιρεθεί η αλλαγή οχήματος ${c.place_note || '—'} ${c.at_athens || ''}`.trim(),
    // 072b «one step» (owner 26/10): the same plan_rt_update also changes the vehicle of the ONE segment that stays.
    // The item carries ids only (no plate / name), so the line says what happens, not which vehicle.
    seg_vehicle: (c) => 'το τμήμα που μένει παίρνει το νέο ' + (c.trip_type === 'PARTNER' ? 'συνεργάτη' : 'όχημα'),
    // 072b prev_partner_rate: the previous segment's partner rate changes with the handover (decision 41: the rate is
    // shown to every role that writes it, so it is not a stripped amount)
    partner_rate: (c) => 'κόμιστρο ' + (c.partner || 'συνεργάτη') + ': ' + (eur(c.rate_from) || '—') + ' → ' + (eur(c.rate_to) || '—'),
    // 073 (F3 decision 8): a confirmed pallet line on a leg that leaves — counted, never money: every role sees it;
    // it is reversed after the token and a new pending line is written for the new movement.
    pallets_confirmed: (c) => `επιβεβαιωμένη γραμμή παλετών · ${c.event_type === 'LOADING' ? 'φόρτωση' : c.event_type === 'DELIVERY' ? 'παράδοση' : String(c.event_type)}`
      + ` · πήραμε ${c.taken} · δώσαμε ${c.given} — αντιλογίζεται μετά την επιβεβαίωση`,
    // 074a (F5 Ε-19): deleting an international order takes its VS bridge pieces off the v5 cycles. The item carries
    // ids and the cycle code only (no client, no amount, no place, no reference). «της στάσης #6101» (live 28/10) named
    // an internal order_stops id nobody can read, so the line names the cycle and whose load it is: this international
    // order's, or a national order made from it (nat_order_id: the base's id, not the reference the board shows, so
    // not printed). A place name comes only when the item carries one (c.place: a base change, proposed in the PR of
    // 28/10) — never an id.
    piece_on_rt: (c) => `βγαίνει από ${(() => { const n = rtName(c.rt_id, c.code); return n ? 'το ' + n : 'το φορτηγό'; })()} `
      + (c.place ? `το φορτίο για ${c.place}` : c.nat_order_id != null ? 'το φορτίο της εθνικής που βγήκε από αυτή την παραγγελία' : 'το φορτίο αυτής της παραγγελίας'),
  });

  // The category word the two-step list puts before a line (Figma Δ5 2053:8079 and H4 2125:7738: «Μισθοδοσία · …»).
  // Only the kinds a frame draws with one; costs keeps its own words (see the T11 test that pins «2 γραμμές DKV»).
  const CATEGORY = Object.freeze({ payroll_amount: 'Μισθοδοσία', local_payroll: 'Μισθοδοσία' });

  // An unknown code is shown, never dropped (principle 1, Ε-21); the caller logs it once.
  function warningLine(w) {
    const f = w && Object.prototype.hasOwnProperty.call(WARNING, w.code) ? WARNING[w.code] : null;
    return f ? { text: f(w), unknown: false } : { text: 'προειδοποίηση · ' + String((w && w.code) || '—'), unknown: true };
  }
  function consequenceLine(c) {
    const f = c && Object.prototype.hasOwnProperty.call(CONSEQUENCE, c.kind) ? CONSEQUENCE[c.kind] : null;
    return f ? { text: f(c), unknown: false } : { text: 'άλλη επίπτωση · ' + String((c && c.kind) || '—'), unknown: true };
  }

  // H-19 / R-18 (072b): the eight reasons of a vehicle handover, the CHECK seg_reason_list of 072b. The screen's
  // ONLY copy of them, drift-tested against the SQL (tests/wn5-labels.test.js). «Βλάβη φορτηγού» here and
  // «Βλάβη οχήματος» in the Daily (067, OPS_DELAY) are two approved texts for the same code (HPLAN:121): keep both.
  // group = the two headings of the H2 list (ΑΠΡΟΒΛΕΠΤΟ / ΠΡΟΓΡΑΜΜΑΤΙΣΜΕΝΟ) and «Άλλο». 095 (owner 2/11): the reason
  // is optional and «Άλλο» needs no note (CHECK seg_other_note dropped).
  const REASON = Object.freeze({
    vehicle_breakdown: Object.freeze({ text: 'Βλάβη φορτηγού', group: 'unplanned' }),
    reefer_breakdown: Object.freeze({ text: 'Βλάβη ψυγείου', group: 'unplanned' }),
    accident: Object.freeze({ text: 'Ατύχημα', group: 'unplanned' }),
    driver_hours: Object.freeze({ text: 'Ώρες οδηγού (ταχογράφος)', group: 'unplanned' }),
    driver_unavailable: Object.freeze({ text: 'Κώλυμα οδηγού (ασθένεια κ.λπ.)', group: 'unplanned' }),
    planned_driver: Object.freeze({ text: 'Προγραμματισμένη αλλαγή οδηγού', group: 'planned' }),
    planned_truck: Object.freeze({ text: 'Προγραμματισμένη αλλαγή φορτηγού', group: 'planned' }),
    other: Object.freeze({ text: 'Άλλο', group: 'other' }),
  });
  // An unknown code is said, never dropped (principle 1); the caller logs it once. No reason (095) is «—».
  function reasonLine(code) {
    if (code === null || code === undefined || code === '') return { text: '—', unknown: false };
    const r = Object.prototype.hasOwnProperty.call(REASON, code) ? REASON[code] : null;
    return r ? { text: r.text, unknown: false } : { text: 'άλλος λόγος · ' + String(code), unknown: true };
  }
  // 098 (owner 2/11, «Αλλαγή στον δρόμο»): the reasons of a transfer stop = the eight of 072b + two planned ones
  // (CHECK rt_stops_transfer_reason of 098, the one list; pinned by tests/wn5-labels.test.js). Separate from REASON:
  // the 072b handover keeps refusing these two (seg_reason_list), so a whole-vehicle save sends them as a note.
  const ROAD_REASON = Object.freeze(Object.assign({}, REASON, {
    meeting: Object.freeze({ text: 'Συνάντηση', group: 'planned' }),
    partner_handover: Object.freeze({ text: 'Παράδοση συνεργάτη', group: 'planned' }),
  }));

  const WN5Lab = Object.freeze({ WARNING, CONSEQUENCE, CATEGORY, REASON, ROAD_REASON, warningLine, consequenceLine, reasonLine, setNamer, setLoadNamer });
  if (typeof module !== 'undefined' && module.exports) module.exports = WN5Lab;
  else root.WN5Lab = WN5Lab;
})(typeof window !== 'undefined' ? window : this);
