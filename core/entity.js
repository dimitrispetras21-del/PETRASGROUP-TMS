// ═══════════════════════════════════════════════
// CORE — ENTITY ENGINE
// Generic CRUD renderer for master data tables
// ═══════════════════════════════════════════════

// ═══════════════════════════════════════════════════════════════════════
// ΚΟΙΝΟΣ ΚΑΝΟΝΑΣ — ΣΤΗΛΕΣ ΠΟΥ ΔΕΝ ΕΧΟΥΝ ΠΕΙ ΠΟΤΕ ΤΙΠΟΤΑ
// ═══════════════════════════════════════════════════════════════════════
// ΤΙ ΛΥΝΕΙ (μετρημένο 3/9/2026): ΑΝΑΝΕΩΘΗΚΕ 65/65 κενή · ΑΣΦΑΛΙΣΤΗΣ
// ρυμουλκών 37/37 (δεν υπάρχει καν στήλη `insurance_partner` στο trailers) ·
// Πόλη/Τηλέφωνο συνεργείων 0/70 · Επαφή συνεργατών 0/432 · Reference/
// Μεταφορικό/Δελτίο στο Ισοζύγιο. Έπιαναν 26–31% του πλάτους σε αρκετούς
// πίνακες, και οι παύλες τους έχουν ΜΕΓΑΛΥΤΕΡΗ αντίθεση (17.85:1) από τα
// ίδια τα δεδομένα — τραβούσαν το μάτι περισσότερο από την πληροφορία.
//
// ΓΙΑΤΙ ΕΔΩ και όχι σε δικό του `core/dead-columns.js`: νέο αρχείο σημαίνει
// νέο <script> στο app.html, που αυτός ο γύρος δεν αγγίζει. Το entity.js
// φορτώνεται πριν από ΟΛΑ τα modules (app.html:117), άρα οι τέσσερις οθόνες
// που το καλούν (entity · maintenance · locations · pallet_ledger) το βρίσκουν
// έτοιμο. Μεταφέρεται αυτούσιο αν κάποτε γίνει δικό του αρχείο.
//
// ΤΟ ΚΑΤΩΦΛΙ ΕΙΝΑΙ ΑΠΟΦΑΣΗ, ΟΧΙ ΛΕΠΤΟΜΕΡΕΙΑ — και είναι 100%. Το 93% ΔΕΝ
// κρύβεται: το ΟΔΟΜΕΤΡΟ έχει 76 πραγματικές τιμές σε 1.095 γραμμές (Supabase
// 3/9, σε ΚΑΘΕ έτος: 21+43+8) και αυτές ακριβώς οι 76 είναι που ψάχνει
// κάποιος. Κάθε κατώφλι κάτω από το 100% κρύβει δεδομένα από κάποιον· το 100%
// δεν είναι κρίση, είναι μέτρηση. Αλλάζει σε ΕΝΑ σημείο: DEAD_COL_THRESHOLD.
//
// «ΟΡΑΤΕΣ ΓΡΑΜΜΕΣ», ΟΧΙ ΟΛΟΣ Ο ΠΙΝΑΚΑΣ: ο κανόνας κρίνει ό,τι αποδίδεται τώρα,
// γι' αυτό δουλεύει πάνω στο DOM και όχι πάνω στα records. Συνέπεια που είναι
// χαρακτηριστικό, όχι σφάλμα: η Επαφή πελατών (1 γεμάτη στις 1.920) κρύβεται
// στις πρώτες 500 και ΞΑΝΑΕΜΦΑΝΙΖΕΤΑΙ μόλις η αναζήτηση φέρει τον έναν πελάτη
// που την έχει. Το ίδιο ανά σελίδα στις Τοποθεσίες.
//
// ΤΟ ΠΕΔΙΟ ΔΕΝ ΧΑΝΕΤΑΙ: μόνο `display:none`. Τα <th>/<td> μένουν στο DOM, και
// η καρτέλα, η φόρμα και η εξαγωγή CSV διαβάζουν από τα δεδομένα — δεν
// περνούν από εδώ καθόλου.
//
// ΚΑΙ ΑΚΟΥΓΕΤΑΙ (αρχή 1): κάτω από τον πίνακα μπαίνει γραμμή που ΟΝΟΜΑΖΕΙ τις
// στήλες που κρύφτηκαν, με κουμπί επαναφοράς. Χωρίς αυτό θα ήταν σιωπηλή
// εξαφάνιση πεδίου — ακριβώς το λάθος που το έργο ήδη πλήρωσε.

// Κενό = τίποτα ή σκέτη παύλα. Το «— δεν έχει καταχωρηθεί» ΔΕΝ είναι κενό:
// είναι πρόταση, και η στήλη που τη γράφει κάνει τη δουλειά της.
const DEAD_COL_EMPTY_RE = /^[\s—–-]*$/;
// 1 = κενή σε ΟΛΕΣ τις ορατές γραμμές. Βλ. «ΤΟ ΚΑΤΩΦΛΙ» παραπάνω πριν το αλλάξεις.
const DEAD_COL_THRESHOLD = 1;

const _deadColRevealed = new Set();   // κλειδιά που ο χρήστης ξε-έκρυψε
const _deadColRoots = {};             // κλειδί → ρίζα, για το toggle

/**
 * Κρύβει οπτικά κάθε στήλη που είναι κενή σε όλες τις ορατές γραμμές.
 * Ξαναεκτελείται σε κάθε βάψιμο· είναι idempotent (καθαρίζει πρώτα τα δικά της).
 * @param {HTMLElement|string} root - πίνακας ή περιέκτης πινάκων (id ή στοιχείο).
 *   Περιέκτης ΜΟΝΟ όταν όλοι οι πίνακες μέσα μοιράζονται τις ίδιες στήλες
 *   (Ισοζύγιο: μία κεφαλίδα, ένας πίνακας ανά ομάδα). Στις Λήξεις περνιέται
 *   κάθε πίνακας ΧΩΡΙΣΤΑ: φορτηγά και ρυμούλκες έχουν ίδιο πλήθος στηλών αλλά
 *   ο ΑΣΦΑΛΙΣΤΗΣ είναι γεμάτος μόνο στα φορτηγά.
 * @param {string} key - σταθερό κλειδί ανά πίνακα· κρατά το «Εμφάνιση» ζωντανό
 *   μετά από repaint (κάθε πάτημα στην αναζήτηση ξαναγράφει το innerHTML).
 */
function collapseEmptyColumns(root, key) {
  const el = typeof root === 'string' ? document.getElementById(root) : root;
  if (!el) return;
  _deadColRoots[key] = el;

  // Πάντα από μηδέν. Ο πίνακας των Τοποθεσιών ΔΕΝ ξαναχτίζεται σε κάθε βάψιμο
  // (αλλάζει μόνο το tbody), οπότε κεφαλίδα κρυμμένη στη σελίδα 1 θα έμενε
  // κρυμμένη και στη σελίδα 7 που έχει τιμές.
  el.querySelectorAll('[data-deadcol]').forEach(n => {
    n.style.display = ''; n.removeAttribute('data-deadcol');
  });
  const prev = document.querySelector(`[data-deadcol-note="${key}"]`);
  if (prev) prev.remove();

  const trs = [...el.querySelectorAll('tr')];
  const headRow = trs.find(r => r.querySelector('th'));
  if (!headRow) return;
  const head = [...headRow.cells];
  // Γραμμές δεδομένων = ίδιο πλήθος κελιών με την κεφαλίδα. Αυτό κόβει τις
  // γραμμές colspan (κενή κατάσταση, «πρώτες 500 από…»), που αλλιώς θα
  // μετριόνταν ως ένα κενό κελί σε κάθε στήλη και θα έκρυβαν ΟΛΟΝ τον πίνακα.
  const rows = trs.filter(r => r !== headRow && !r.querySelector('th')
                               && r.cells.length === head.length);
  if (!rows.length) return;   // κενός πίνακας: οι κεφαλίδες ΜΕΝΟΥΝ

  const label = th => (th.textContent.trim() || th.getAttribute('title') || '');
  const dead = [];
  head.forEach((th, i) => {
    // Στήλη χωρίς όνομα = στήλη ενεργειών/εικονιδίου, δεν κρίνεται από κείμενο.
    // Το title μετράει ως όνομα: το «Δελτίο» του Ισοζυγίου ζει μόνο εκεί.
    if (!label(th) || th.hasAttribute('data-keep-col')) return;
    const empty = rows.filter(r => DEAD_COL_EMPTY_RE.test(r.cells[i].textContent)).length;
    if (empty / rows.length >= DEAD_COL_THRESHOLD) dead.push(i);
  });
  if (!dead.length) return;

  const hidden = !_deadColRevealed.has(key);
  if (hidden) {
    // Τα <col> κρύβονται ΜΑΖΙ με τα κελιά: με table-layout:fixed (Ισοζύγιο) τα
    // πλάτη έρχονται από το colgroup, οπότε κρυμμένο κελί με ορατό col αφήνει
    // τη στήλη να κρατά τον χώρο της και δεν κερδίζεται τίποτα.
    const cgs = [...el.querySelectorAll('colgroup')].filter(g => g.children.length === head.length);
    dead.forEach(i => {
      [head[i], ...rows.map(r => r.cells[i]), ...cgs.map(g => g.children[i])]
        .forEach(n => { n.style.display = 'none'; n.setAttribute('data-deadcol', ''); });
    });
  }

  const note = document.createElement('div');
  note.setAttribute('data-deadcol-note', key);
  note.style.cssText = 'display:flex;align-items:center;gap:var(--space-2);flex-wrap:wrap;'
    + 'padding:var(--space-2) var(--space-3);color:var(--text-dim);font-size:var(--text-xs)';
  const txt = document.createElement('span');
  txt.textContent = (hidden ? 'Κρυμμένες στήλες — καμία τιμή στις γραμμές που βλέπεις: '
                            : 'Χωρίς καμία τιμή στις γραμμές που βλέπεις: ');
  const names = document.createElement('b');
  names.style.fontWeight = '600';
  names.textContent = dead.map(i => label(head[i])).join(', ');
  txt.appendChild(names);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = hidden ? 'Εμφάνιση' : 'Απόκρυψη';
  btn.style.cssText = 'background:none;border:0;padding:0;cursor:pointer;'
    + 'color:var(--accent-text);font:inherit;text-decoration:underline';
  btn.onclick = () => toggleDeadColumns(key);
  note.append(txt, btn);
  el.insertAdjacentElement('afterend', note);
}

function toggleDeadColumns(key) {
  if (_deadColRevealed.has(key)) _deadColRevealed.delete(key);
  else _deadColRevealed.add(key);
  const el = _deadColRoots[key];
  if (el && el.isConnected) collapseEmptyColumns(el, key);
}

// ── Entity Config Registry ───────────────────────
const ENTITY_CONFIG = {

  clients: {
    tableId: TABLES.CLIENTS,
    label: 'Clients',
    labelSingle: 'Client',
    // Wave 1, fifth entity (Figma clients-overview 118:309, client-card
    // 122:636, clients-form 120:395). Contact Person and Payment Terms Days
    // were dead until 30/8/2026 (no Worker column); the map now has both and
    // the form writes them — measured 7/9: 1/1.920 and 0/1.920, i.e. simply
    // not filled in yet, not dropped.
    // The card shows VOLUME and FREQUENCY only — never revenue or margin
    // (owner lock 23/8: the dispatcher has full access here).
    v2: true,
    titleV2: 'Πελάτες',
    activeLabels: ['Ενεργός', 'Ανενεργός'],
    defaultFilters: [{ field: 'Active', val: 'true', type: 'bool' }],
    formTitles: ['Νέος πελάτης', 'Επεξεργασία πελάτη'],
    cardSubtitle: ['Country', 'City'],
    cardSubtitleSep: ' · ',
    cardSpecsTitle: 'Επικοινωνία',
    cardSpecs: [
      { f: 'Contact Person',     label: 'Υπεύθυνος επαφής' },
      { f: 'Phone',              label: 'Τηλέφωνο', phone: true },
      { f: 'Email',              label: 'Email' },
      { f: 'Adress',             label: 'Διεύθυνση' },
      { f: 'VAT Number',         label: 'ΑΦΜ' },
      { f: 'Payment Terms Days', label: 'Όροι πληρωμής' },
    ],
    cardActivity: 'orders',
    cardActivityTitle: 'Δραστηριότητα',
    cardRecentTitle: 'Πρόσφατες παραγγελίες',
    perm: 'clients',
    searchFields: ['Company Name', 'City', 'Contact Person', 'VAT Number'],
    searchHint: 'Αναζήτηση: εταιρεία, πόλη, επαφή, ΑΦΜ…',
    filters: [
      { field: 'Country', label: 'Χώρα', type: 'dynamic', allLabel: 'Όλες' },
      { field: 'Active',  label: 'Κατάσταση', type: 'bool', options: [
        { val: '', label: 'Όλα' },
        { val: 'true',  label: 'Ενεργός' },
        { val: 'false', label: 'Ανενεργός' },
      ]},
    ],
    columns: [
      { field: 'Company Name',  label: 'Εταιρεία',  primary: true },
      { field: 'Country',       label: 'Χώρα' },
      { field: 'City',          label: 'Πόλη' },
      { field: 'Contact Person',label: 'Επαφή' },
      { field: 'Phone',         label: 'Τηλέφωνο' },
      { field: 'Active',        label: 'Κατάσταση', type: 'active' },
    ],
    // Per clients-form 120:395: Στοιχεία εταιρείας / Επικοινωνία.
    formFields: [
      { section: 'Στοιχεία εταιρείας', fields: [
        { f: 'Company Name', label: 'Επωνυμία', req: true },
        { f: 'VAT Number',   label: 'ΑΦΜ' },
      ]},
      // Empty section label — see the "sec.section" comment in buildEntityModal:
      // this is a 3-col continuation of ΣΤΟΙΧΕΙΑ ΕΤΑΙΡΕΙΑΣ above, not a new
      // heading (clients-form 120:395 puts Χώρα/Πόλη/Διεύθυνση on one row).
      { section: '', cols: 3, fields: [
        { f: 'Country',      label: 'Χώρα', type: 'country' },
        { f: 'City',         label: 'Πόλη' },
        { f: 'Adress',       label: 'Διεύθυνση' },
      ]},
      { section: 'Επικοινωνία', fields: [
        { f: 'Contact Person', label: 'Υπεύθυνος επαφής',
        },
        { f: 'Phone',          label: 'Τηλέφωνο' },
        { f: 'Email',          label: 'Email', type: 'email' },
        { f: 'Payment Terms Days', label: 'Όροι πληρωμής (ημέρες)', type: 'number',
        },
      ]},
    ],
    // detailSections/history intentionally absent — the v2 card replaced them.
  },

  partners: {
    tableId: TABLES.PARTNERS,
    label: 'Partners',
    labelSingle: 'Partner',
    // Wave 1, sixth entity (Figma partners-overview 118:622, partner-card
    // 122:703, partners-form 120:463). Contact Person was dead until 30/8/2026;
    // the Worker map has it now and the form writes it (7/9: 0/432 filled in
    // yet). The card shows assignment volume — the old panel's margin,
    // revenue and rates do NOT return (owner lock 23/8; the mock has none).
    v2: true,
    titleV2: 'Συνεργάτες',
    activeLabels: ['Ενεργός', 'Ανενεργός'],
    defaultFilters: [{ field: 'Active', val: 'true', type: 'bool' }],
    formTitles: ['Νέος συνεργάτης', 'Επεξεργασία συνεργάτη'],
    cardSubtitle: ['Country'],
    cardSpecsTitle: 'Επικοινωνία',
    cardSpecs: [
      { f: 'Contact Person', label: 'Υπεύθυνος επαφής' },   // dead — renders «—»
      { f: 'Phone',          label: 'Τηλέφωνο', phone: true },
      { f: 'Email',          label: 'Email' },
      { f: 'Adress',         label: 'Διεύθυνση' },
      { f: 'VAT Number',     label: 'ΑΦΜ' },
    ],
    cardActivity: 'assignments',
    cardActivityTitle: 'Αναθέσεις',
    cardRecentTitle: 'Πρόσφατες αναθέσεις',
    perm: 'clients',
    searchFields: ['Company Name', 'Contact Person', 'VAT Number'],
    searchHint: 'Αναζήτηση: εταιρεία, επαφή, ΑΦΜ…',
    filters: [
      { field: 'Country', label: 'Χώρα', type: 'dynamic', allLabel: 'Όλες' },
      { field: 'Active',  label: 'Κατάσταση', type: 'bool', options: [
        { val: '', label: 'Όλα' },
        { val: 'true',  label: 'Ενεργός' },
        { val: 'false', label: 'Ανενεργός' },
      ]},
    ],
    columns: [
      { field: 'Company Name',  label: 'Εταιρεία',  primary: true },
      { field: 'Country',       label: 'Χώρα' },
      { field: 'Contact Person',label: 'Επαφή' },
      { field: 'Phone',         label: 'Τηλέφωνο' },
      { field: 'Email',         label: 'Email' },
      { field: 'Active',        label: 'Κατάσταση', type: 'active' },
    ],
    formFields: [
      { section: 'Στοιχεία εταιρείας', fields: [
        { f: 'Company Name', label: 'Επωνυμία', req: true },
        { f: 'VAT Number',   label: 'ΑΦΜ' },
        { f: 'Country',      label: 'Χώρα', type: 'country' },
        { f: 'Adress',       label: 'Διεύθυνση' },
      ]},
      { section: 'Επικοινωνία', fields: [
        { f: 'Contact Person', label: 'Υπεύθυνος επαφής',
        },
        { f: 'Phone',          label: 'Τηλέφωνο' },
        { f: 'Email',          label: 'Email', type: 'email' },
      ]},
    ],
    // detailSections/history intentionally absent — the v2 card replaced them.
  },

  drivers: {
    tableId: TABLES.DRIVERS,
    label: 'Drivers',
    labelSingle: 'Driver',
    // Wave 1, third entity (Figma driver-overview 116:300, drivers-form
    // 120:521). Non-vehicle card: license instead of documents, the salary
    // dead-field notice, round trips with the truck plate, and the per-truck
    // aggregation. No mileage, no maintenance sections.
    v2: true,
    titleV2: 'Οδηγοί',
    countNoun: ['οδηγός', 'οδηγοί'],
    activeLabels: ['Ενεργός', 'Ανενεργός'],
    defaultFilters: [{ field: 'Active', val: 'true', type: 'bool' }],
    formTitles: ['Νέος οδηγός', 'Επεξεργασία οδηγού'],
    typeLabels: { Internal: 'Εσωτερικός', External: 'Εξωτερικός' },
    cardSubtitle: ['Phone'],
    cardTag: { f: 'Type', emphasize: ['Internal'] },
    cardDocsTitle: 'Δίπλωμα',
    cardDocsLink: false,   // maint_expiry tracks vehicles, not licences
    cardActivity: 'orders',
    cardActivityTitle: 'Παραδόσεις',
    // Ο σύνδεσμος «Driver» υπάρχει στον χάρτη του Worker (ORDERS links).
    // Το ποσοστό βγαίνει από τις ΠΑΡΑΓΓΕΛΙΕΣ, όχι από τα round trips: τα
    // ct_round_trips έχουν 14 γραμμές για 99 orders μέχρι να γίνει η Φ2.
    cardActivityLink: 'Driver',
    cardDocs: [
      // labelField: the row leads with the licence NUMBER (mock), the static
      // label is only the fallback for a driver with no number recorded.
      { f: 'License Expiry', label: 'Δίπλωμα', labelField: 'License Number' },
    ],
    // Salary: the FIRST of the three dead fields (plan §2.1) — 0/59 rows have
    // a value because the Worker map has no salary column. Shown as designed:
    // the truth, not a zero. perm 'full' = same visibility as the column
    // (DV-3: dispatcher never sees payroll).
    cardNotice: {
      title: 'Μισθός', f: 'Salary Base', perm: 'full',
      emptyText: 'Δεν έχει καταχωρηθεί',
      helper: 'Το πεδίο δεν αποθηκεύεται ακόμη — εκκρεμεί στήλη στη βάση.',
    },
    cardRt: true,
    cardTruckAgg: true,
    // 060 (owner 4/10, 5/10): «a track record for every driver» — anyone may
    // do a local move, not only the locals — read from local_moves itself
    // (Relay.loadForDriver, core/relay.js). No amounts, so every role that
    // sees drivers sees it.
    cardLocalMoves: true,
    perm: 'drivers',
    // owner 25/11: the dispatcher (drivers:'view') may CREATE a driver, nothing
    // more — edit, active toggle and delete stay behind canEdit ('full'). Named
    // by role, not by 'view': a future role with 'view' gains nothing. Mirrors
    // the Worker row PERMISSIONS.dispatcher.drivers = ["GET","POST"].
    createRoles: ['dispatcher'],
    searchFields: ['Full Name', 'License Number'],
    searchHint: 'Αναζήτηση: όνομα, αρ. διπλώματος…',
    filters: [
      { field: 'Type', label: 'Τύπος', type: 'select', options: [
        { val: '', label: 'Όλα' },
        { val: 'Internal', label: 'Εσωτερικός' },
        { val: 'External', label: 'Εξωτερικός' },
      ]},
      { field: 'Active', label: 'Κατάσταση', type: 'bool', options: [
        { val: '', label: 'Όλα' },
        { val: 'true',  label: 'Ενεργός' },
        { val: 'false', label: 'Ανενεργός' },
      ]},
    ],
    columns: [
      { field: 'Full Name',      label: 'Οδηγός', primary: true },
      { field: 'Phone',          label: 'Τηλέφωνο' },
      { field: 'Type',           label: 'Τύπος', type: 'tag', emphasize: ['Internal'] },
      // Η στήλη «Μισθός» ΕΦΥΓΕ από τη λίστα (owner 3/9). ΔΕΝ κρύφτηκε: το
      // κρύψιμο λέει «κενή σήμερα, ίσως γεμίσει αύριο», και εδώ αυτό είναι
      // ψέμα — δεν υπάρχει στήλη salary/wage στο `drivers` (information_schema
      // 29/8, ξαναμετρημένο 3/9), άρα δεν μπορεί να γεμίσει χωρίς migration.
      // Το πεδίο ΔΕΝ χάθηκε: μένει στη φόρμα (κλειδωμένο, με τον λόγο) και στην
      // καρτέλα (cardNotice «Δεν έχει καταχωρηθεί») — εκεί όπου η απουσία
      // εξηγείται αντί να καταλαμβάνει μια στήλη με 59 παύλες.
      { field: 'License Number', label: 'Αρ. διπλώματος' },
      { field: 'License Expiry', label: 'Δίπλωμα έως', type: 'expiry' },
      { field: 'Active',         label: 'Κατάσταση', type: 'active' },
    ],
    // Per drivers-form 120:521 — same fields; Μισθός disabled with the reason
    // spelled out. Disabled fields are also SKIPPED on save (see
    // saveEntityRecord): the facade would silently drop the value and toast
    // success — the trap this screen family exists to close.
    formFields: [
      { section: 'Στοιχεία', fields: [
        { f: 'Full Name',   label: 'Ονοματεπώνυμο', req: true },
        // req (15/9): the select had no required flag and 79/81 rows are NULL
        // (SELECT 15/9) — Μισθοδοσία shows «—» for every one of them. The type
        // decides how the driver is paid, so a driver without it is not saved.
        { f: 'Type',        label: 'Τύπος', type: 'select', req: true, options: [
          { val: 'Internal', label: 'Εσωτερικός' }, { val: 'External', label: 'Εξωτερικός' }] },
        { f: 'Phone',       label: 'Τηλέφωνο' },
        { f: 'Salary Base', label: 'Βασικός μισθός', type: 'number',
          // ΔΙΑΦΕΡΕΙ από τα άλλα τρία: εδώ η ΣΤΗΛΗ ΔΕΝ ΥΠΑΡΧΕΙ στη βάση
          // (επαληθεύτηκε 29/8 με information_schema — δεν υπάρχει salary/wage
          // στο drivers). Δεν αρκεί deploy· θέλει migration, δηλαδή απόφαση
          // owner. Μέχρι τότε μένει κλειστό: ανοιχτό πεδίο που πετά την τιμή
          // με μήνυμα επιτυχίας είναι χειρότερο από κλειδωμένο (αρχή 1).
          disabled: true, disabledReason: 'Δεν αποθηκεύεται — δεν υπάρχει στήλη στη βάση' },
      ]},
      { section: 'Δίπλωμα', fields: [
        { f: 'License Number', label: 'Αρ. διπλώματος' },
        { f: 'License Expiry', label: 'Δίπλωμα έως', type: 'date' },
      ]},
    ],
    // detailSections intentionally absent — the v2 card replaced the panel.
  },

  trucks: {
    tableId: TABLES.TRUCKS,
    label: 'Trucks',
    labelSingle: 'Truck',
    // Wave 1 (Figma truck-overview 103:290): one header bar, no stats strip,
    // 40px rows. Per-entity flag so the other five screens keep the old path
    // until their own turn — one screen at a time (plan 2026-08-29 §3).
    v2: true,
    titleV2: 'Φορτηγά',
    countNoun: ['όχημα', 'οχήματα'],
    // «Ενεργό» (vehicle), not the generic Active/Inactive — DESIGN.md ΜΕΡΟΣ Ε:
    // the screen speaks Greek; the boolean stays untouched in the DB.
    activeLabels: ['Ενεργό', 'Ανενεργό'],
    // The mock's default state is «Κατάσταση: Ενεργός» pre-selected: the working
    // set is the active fleet, inactive is one click away on the same chip.
    defaultFilters: [{ field: 'Active', val: 'true', type: 'bool' }],
    // Record card (embedded in truck-overview 103:290). Docs render ALWAYS,
    // a missing date says so — a truck with no recorded ΚΤΕΟ is exactly the
    // information that was found by audit months late (the ATP incident).
    cardSubtitle: ['Brand', 'Model'],
    cardKm: true,    // trailers have no odometer — the section exists only here
    cardMaint: true,
    cardRt: true,
    cardDocs: [
      { f: 'KTEO Expiry',        label: 'ΚΤΕΟ' },
      { f: 'KEK Expiry',         label: 'ΚΕΚ' },
      { f: 'Insurance Expiry',   label: 'Ασφάλεια' },
      { f: 'Tachograph Expiry',  label: 'Ταχογράφος' },
    ],
    cardSpecs: [
      { f: 'VIN',               label: 'VIN' },
      { f: 'Euro Standard',     label: 'Euro', stripPrefix: 'Euro ' },
      { f: 'Tare Weight kg',    label: 'Απόβαρο', unit: 'kg', num: true },
      { f: 'Year',              label: 'Έτος 1ης ταξ.' },
      { f: 'Insurance Partner', label: 'Ασφαλιστής' },
      // date: true — raw ISO string would otherwise print unformatted, the
      // only date among these six specs (owner 6/9).
      { f: 'Next Maintenance Date', label: 'Επόμενη συντήρηση', date: true },
      { f: 'Notes',             label: 'Σημειώσεις' },
    ],
    perm: 'maintenance',
    searchFields: ['License Plate', 'VIN', 'Brand', 'Model', 'Insurance Partner'],
    searchHint: 'Αναζήτηση: πινακίδα, VIN, μάρκα…',
    // defaultSort: ['Country','License Plate'] — v2 has no per-column default
    // sort concept, so it's read generically in _entitySortRecords (owner 6/9).
    defaultSort: ['Country', 'License Plate'],
    // KPI cards (§C, owner 6/9) — 4 for trucks (adds Συντήρηση), 3 for
    // trailers. Shared computation lives in _fleetKpiCards so the two
    // configs never drift on what counts as "expiring" or "no country".
    kpiCards: records => _fleetKpiCards('trucks', records, true),
    filters: [
      { field: 'Country', label: 'Χώρα', type: 'dynamic', allLabel: 'Όλες' },
      { field: 'Brand',  label: 'Μάρκα',  type: 'dynamic' },
      { field: 'Active', label: 'Κατάσταση', type: 'bool', options: [
        { val: '', label: 'Όλα' },
        { val: 'true',  label: 'Ενεργός' },
        { val: 'false', label: 'Ανενεργός' },
      ]},
      { field: '_compliance', label: 'Έγγραφα', type: 'select', options: [
        { val: '', label: 'Όλα' },
        { val: 'expired',  label: 'Με ληγμένο' },
        { val: 'expiring', label: 'Λήγει <30 ημ.' },
        // due30 = expired ∪ expiring, i.e. exactly the KPI card's own count
        // (review 6/9, Critical #1) — selectable here too, not just card-only,
        // so the dropdown can show the value the card just applied.
        { val: 'due30',    label: 'Λήγει σε 30 ημ. (όλα)' },
        { val: 'ok',       label: 'Όλα εντάξει' },
      ]},
    ],
    columns: [
      { field: 'License Plate',       label: 'Πινακίδα', primary: true },
      { field: 'Country',             label: 'Χώρα' },
      { field: 'Brand',               label: 'Μάρκα' },
      { field: 'Model',               label: 'Μοντέλο' },
      // keepEmpty: filled by _enrichTrucksOdometer after the first paint. «—» = no reading, never 0.
      // Before Έτος so the open side panel does not cover it at 1280.
      { field: '_odoKm',              label: 'Χιλιόμετρα', type: 'number', unit: 'km', keepEmpty: true },
      { field: 'Year',                label: 'Έτος', type: 'number' },
      { field: 'Euro Standard',       label: 'Euro', stripPrefix: 'Euro ' },
      { field: 'Tare Weight kg',      label: 'Απόβαρο', type: 'number', unit: 'kg' },
      { field: 'VIN',                 label: 'VIN' },
      { field: 'Active',              label: 'Κατάσταση', type: 'active' },
    ],
    // Regrouped per the truck-form mock (119:345): same 12 fields, nothing
    // lost — Τεχνικά and Σημειώσεις split out of the two old sections.
    formTitles: ['Νέο φορτηγό', 'Επεξεργασία φορτηγού'],
    formFields: [
      { section: 'Ταυτότητα', fields: [
        { f: 'License Plate', label: 'Πινακίδα', req: true },
        { f: 'VIN',           label: 'Αριθμός πλαισίου (VIN)' },
        { f: 'Country',       label: 'Χώρα', type: 'country' },
      ]},
      // Empty section label — 3-col continuation of ΤΑΥΤΟΤΗΤΑ above
      // (truck-form 119:345: Μάρκα/Μοντέλο/Έτος share one row).
      { section: '', cols: 3, fields: [
        { f: 'Brand',         label: 'Μάρκα' },
        { f: 'Model',         label: 'Μοντέλο' },
        { f: 'Year',          label: 'Έτος (1η ταξ.)', type: 'number' },
      ]},
      { section: 'Τεχνικά', fields: [
        { f: 'Euro Standard', label: 'Euro', type: 'select', options: ['Euro 3','Euro 4','Euro 5','Euro 6'] },
        { f: 'Tare Weight kg', label: 'Απόβαρο (kg)', type: 'number' },
        // shown, never sent: the only writer is the nightly Geotab read (122)
        { f: '_odoText', label: 'Χιλιόμετρα (km)', disabled: true, disabledReason: 'Έρχονται από το Geotab' },
      ]},
      { section: 'Έγγραφα', fields: [
        { f: 'KTEO Expiry',       label: 'ΚΤΕΟ έως',        type: 'date' },
        { f: 'KEK Expiry',        label: 'ΚΕΚ έως',         type: 'date' },
        { f: 'Insurance Expiry',  label: 'Ασφάλεια έως',    type: 'date' },
        { f: 'Insurance Partner', label: 'Ασφαλιστής' },
        { f: 'Tachograph Expiry', label: 'Ταχογράφος έως',  type: 'date' },
      ]},
      // Trucks only (owner 6/9): the field the audit found requested but
      // uncolumned — real once worker/migrations/017_fleet.sql deploys.
      { section: 'Συντήρηση', fields: [
        { f: 'Next Maintenance Date', label: 'Επόμενη συντήρηση', type: 'date' },
      ]},
      { section: 'Σημειώσεις', fields: [
        { f: 'Notes', label: 'Σημειώσεις', type: 'textarea' },
      ]},
    ],
    // Inline validation (v2 form): '' = ok, otherwise the message under the
    // field. Only the rule the mock defines — nothing invented.
    validators: {
      'Tare Weight kg': v => v !== '' && parseFloat(v) < 0 ? 'Το απόβαρο δεν μπορεί να είναι αρνητικό' : '',
    },
    // detailSections intentionally absent: the v2 record card (cardDocs/
    // cardSpecs above) replaced the old detail panel for trucks — a stale
    // parallel list here would be a second source of truth.
  },

  trailers: {
    tableId: TABLES.TRAILERS,
    label: 'Trailers',
    labelSingle: 'Trailer',
    // Wave 1, second entity (Figma trailers-overview 118:935, trailer-card
    // 122:569, trailers-form 120:573). Same v2 engine as trucks; differences
    // are config: type badge, no mileage section, no insurer.
    v2: true,
    titleV2: 'Ρυμούλκες',
    countNoun: ['ρυμούλκα', 'ρυμούλκες'],
    activeLabels: ['Ενεργό', 'Ανενεργό'],
    defaultFilters: [{ field: 'Active', val: 'true', type: 'bool' }],
    formTitles: ['Νέα ρυμούλκα', 'Επεξεργασία ρυμούλκας'],
    cardSubtitle: ['Brand', 'Model'],
    cardSubtitleExtra: 'Year',
    // Display-only Greek for stored English values (ΜΕΡΟΣ Ε: η μετάφραση στην
    // εμφάνιση, ποτέ με γράψιμο νέων τιμών). DB today: Reefer 32,
    // Curtainsider 7, Ρυμούλκα 1 (μετρήθηκε 29/8). Emphasis on Reefer only —
    // the cold chain is the business.
    typeLabels: { Reefer: 'Ψυγείο', Curtainsider: 'Τέντα' },
    cardTag: { f: 'Trailer Type', emphasize: ['Reefer'] },
    cardMaint: true,
    cardRt: true,
    cardDocs: [
      { f: 'KTEO Expiry',      label: 'ΚΤΕΟ' },
      { f: 'FRC Expiry',       label: 'ATP/FRC' },
      { f: 'Insurance Expiry', label: 'Ασφάλεια' },
    ],
    cardSpecs: [
      { f: 'VIN',            label: 'VIN' },
      { f: 'Tare Weight kg', label: 'Απόβαρο', unit: 'kg', num: true },
      { f: 'Year',           label: 'Έτος 1ης ταξ.' },
      { f: 'Notes',          label: 'Σημειώσεις' },
    ],
    validators: {
      'Tare Weight kg': v => v !== '' && parseFloat(v) < 0 ? 'Το απόβαρο δεν μπορεί να είναι αρνητικό' : '',
    },
    perm: 'maintenance',
    searchFields: ['License Plate', 'VIN', 'Brand', 'Model', 'Trailer Type'],
    searchHint: 'Αναζήτηση: πινακίδα, VIN, τύπος…',
    // Same generic default-sort path as trucks (see _entitySortRecords, owner 6/9).
    defaultSort: ['Country', 'License Plate'],
    // KPI cards (§C, owner 6/9) — 3 cards, no Συντήρηση (trailers have no
    // Next Maintenance Date). Same shared computation as trucks.
    kpiCards: records => _fleetKpiCards('trailers', records, false),
    filters: [
      { field: 'Country', label: 'Χώρα', type: 'dynamic', allLabel: 'Όλες' },
      { field: 'Trailer Type', label: 'Τύπος',   type: 'dynamic', labels: { Reefer: 'Ψυγείο', Curtainsider: 'Τέντα' } },
      { field: 'Active',       label: 'Κατάσταση', type: 'bool', options: [
        { val: '', label: 'Όλα' },
        { val: 'true',  label: 'Ενεργός' },
        { val: 'false', label: 'Ανενεργός' },
      ]},
      { field: '_compliance', label: 'Έγγραφα', type: 'select', options: [
        { val: '', label: 'Όλα' },
        { val: 'expired',  label: 'Με ληγμένο' },
        { val: 'expiring', label: 'Λήγει <30 ημ.' },
        // due30 = expired ∪ expiring, same as trucks above (review 6/9, Critical #1).
        { val: 'due30',    label: 'Λήγει σε 30 ημ. (όλα)' },
        { val: 'ok',       label: 'Όλα εντάξει' },
      ]},
    ],
    columns: [
      { field: 'License Plate',           label: 'Πινακίδα',  primary: true },
      { field: 'Country',                 label: 'Χώρα' },
      { field: 'Brand',                   label: 'Μάρκα' },
      { field: 'Model',                   label: 'Μοντέλο' },
      { field: 'Year',                    label: 'Έτος', type: 'number' },
      // Badge, not plain text (mock): Ψυγείο highlighted — the cold chain is
      // what the dispatcher scans for. Stored value stays English.
      { field: 'Trailer Type',            label: 'Τύπος', type: 'tag', emphasize: ['Reefer'] },
      { field: 'VIN',                     label: 'VIN' },
      { field: 'Tare Weight kg',          label: 'Απόβαρο', type: 'number', unit: 'kg' },
      { field: 'Active',                  label: 'Κατάσταση', type: 'active' },
    ],
    // Regrouped per trailers-form 120:573 — same 10 fields, nothing lost.
    formFields: [
      { section: 'Ταυτότητα', fields: [
        { f: 'License Plate', label: 'Πινακίδα', req: true },
        { f: 'VIN',           label: 'Αριθμός πλαισίου (VIN)' },
        { f: 'Country',       label: 'Χώρα', type: 'country' },
      ]},
      // Empty section label — 3-col continuation of ΤΑΥΤΟΤΗΤΑ above
      // (trailers-form 120:573: Μάρκα/Μοντέλο/Έτος share one row).
      { section: '', cols: 3, fields: [
        { f: 'Brand',         label: 'Μάρκα' },
        { f: 'Model',         label: 'Μοντέλο' },
        { f: 'Year',          label: 'Έτος (1η ταξ.)', type: 'number' },
      ]},
      { section: 'Τεχνικά', fields: [
        { f: 'Trailer Type',  label: 'Τύπος', type: 'select', options: [
          { val: 'Reefer', label: 'Ψυγείο' }, { val: 'Curtainsider', label: 'Τέντα' },
          'Box', 'Flatbed', 'Tanker', 'Ρυμούλκα'] },
        { f: 'Tare Weight kg', label: 'Απόβαρο (kg)', type: 'number' },
      ]},
      { section: 'Έγγραφα', fields: [
        { f: 'KTEO Expiry',      label: 'ΚΤΕΟ έως',     type: 'date' },
        { f: 'FRC Expiry',       label: 'ATP/FRC έως',  type: 'date' },
        { f: 'Insurance Expiry', label: 'Ασφάλεια έως', type: 'date' },
        { f: 'Notes',            label: 'Σημειώσεις',   type: 'textarea' },
      ]},
    ],
    // detailSections intentionally absent — the v2 card replaced the panel.
  },

  workshops: {
    tableId: TABLES.WORKSHOPS,
    label: 'Workshops',
    labelSingle: 'Workshop',
    // Wave 1, fourth entity (Figma workshops-overview 118:1356, workshop-card
    // 122:762, workshops-form 120:654). The list's Εργασίες/Δαπάνη/Τελευταία
    // columns come from the maint_history enrichment — now a standalone step
    // (_enrichWorkshopsV2), no longer welded to the old stats strip.
    v2: true,
    titleV2: 'Συνεργεία',
    countNoun: ['συνεργείο', 'συνεργεία'],
    // «Ενεργός» to match the wording the Κατάσταση filter always had here.
    activeLabels: ['Ενεργός', 'Ανενεργός'],
    defaultFilters: [{ field: 'Active', val: 'true', type: 'bool' }],
    formTitles: ['Νέο συνεργείο', 'Επεξεργασία συνεργείου'],
    cardSubtitle: ['City'],
    // Specialty values are already Greek in the DB — lavender pill (mock).
    cardTag: { f: 'Specialty', style: 'ecard-badge-svc' },
    cardSpecsTitle: 'Επικοινωνία',
    cardSpecs: [
      { f: 'Contact Person', label: 'Υπεύθυνος επαφής' },
      { f: 'Phone',          label: 'Τηλέφωνο', phone: true },
      { f: 'Email',          label: 'Email' },
      { f: 'Address',        label: 'Διεύθυνση' },
    ],
    cardUsage: true,
    cardMaint: true,
    cardMaintBy: 'workshop',
    cardMaintTitle: 'Πρόσφατες εργασίες',
    perm: 'maintenance',
    // Aliases/Notes είναι αναζητήσιμα επίτηδες: το import της 6-8-2026 έγραψε εκεί τις
    // 107 παλιές γραφές του Excel («ΣΑΡΑΚΑΚΗ», «SOULIS»…), οπότε αναζήτηση με το όνομα
    // που θυμάται ο χρήστης βρίσκει το συνεργείο ακόμη κι αν καταχωρήθηκε αλλιώς.
    searchFields: ['Name', 'City', 'Contact Person', 'Specialty', 'Aliases', 'Notes', 'Phone', 'VAT Number'],
    searchHint: 'Αναζήτηση: όνομα, παλιά γραφή, πόλη, ειδικότητα, ΑΦΜ, τηλέφωνο…',
    filters: [
      { field: 'Specialty', label: 'Ειδικότητα', type: 'dynamic' },
      { field: 'Country',   label: 'Χώρα',       type: 'dynamic' },
      // Το φίλτρο «Πόλη» ΕΦΥΓΕ (owner 3/9): `workshops.city` είναι 0/70 στη
      // Supabase, άρα το dynamic dropdown πρόσφερε μία και μόνη επιλογή —
      // «Όλα». Ένα φίλτρο που δεν φιλτράρει υπόσχεται δεδομένα που δεν
      // υπάρχουν. Η ΣΤΗΛΗ μένει (η στήλη city υπάρχει και μπορεί να γεμίσει)
      // και κρύβεται μόνη της από τον κανόνα των κενών στηλών.
      { field: 'Active',    label: 'Κατάσταση',    type: 'bool', options: [
        { val: '', label: 'Όλα' },
        { val: 'true',  label: 'Ενεργός' },
        { val: 'false', label: 'Ανενεργός' },
      ]},
    ],
    columns: [
      { field: 'Name',           label: 'Όνομα',      primary: true },
      // Plain text, no pin (mock 118:1356) — the pin said nothing the word
      // next to it did not.
      { field: 'City',           label: 'Πόλη' },
      { field: 'Specialty',      label: 'Ειδικότητα' },
      { field: 'Phone',          label: 'Τηλέφωνο' },
      // keepEmpty: γεμίζουν από το _enrichWorkshopsV2, ΜΕΤΑ το πρώτο βάψιμο.
      { field: '_serviceCount',  label: 'Εργασίες', type: 'number', keepEmpty: true },
      { field: '_totalSpend',    label: 'Δαπάνη',    type: 'currency', keepEmpty: true },
      { field: '_lastUsed',      label: 'Τελευταία χρήση', type: 'date_rel', keepEmpty: true },
      { field: 'Active',         label: 'Κατάσταση', type: 'active' },
    ],
    // Per workshops-form 120:654: Στοιχεία / Επικοινωνία / Διεύθυνση.
    formFields: [
      { section: 'Στοιχεία', fields: [
        { f: 'Name',           label: 'Επωνυμία', req: true },
        // 13/9 (Thodoris go-live): the Worker map and the columns carried
        // VAT Number/Legal Name since 6/8, but no form section ever offered
        // them — 0/70 written. Same two fields the clients/partners forms have.
        { f: 'Legal Name',     label: 'Νομική επωνυμία' },
        { f: 'VAT Number',     label: 'ΑΦΜ' },
        // Ίδιες ακριβώς τιμές με όσες έγραψε το import — αλλιώς κάθε επεξεργασία
        // συνεργείου θα δημιουργούσε νέα, παράλληλη ειδικότητα και το φίλτρο θα
        // γέμιζε διπλές κατηγορίες (αγγλικές από τη φόρμα, ελληνικές από τα δεδομένα).
        { f: 'Specialty',      label: 'Ειδικότητα', type: 'select', options: ['Σέρβις','Ελαστικά','Φρένα/ανάρτηση','Ψύξη','Κινητήρας','Ηλεκτρικά','Αμάξωμα','Πέταλο/κοτσαδούρα','Έλεγχοι'] },
        // 15/9: searchable since 6/8 (searchFields above) but no form field ever
        // wrote it — only the import could add an old spelling. text[] column,
        // hence type 'list' (comma-separated on screen, array on the wire).
        { f: 'Aliases',        label: 'Παλιές γραφές', type: 'list', hint: 'Χωρισμένες με κόμμα' },
      ]},
      { section: 'Επικοινωνία', fields: [
        { f: 'Contact Person', label: 'Υπεύθυνος επαφής' },
        { f: 'Phone',          label: 'Τηλέφωνο' },
        { f: 'Email',          label: 'Email', type: 'email' },
      ]},
      { section: 'Διεύθυνση', fields: [
        // PARTNERS + CLIENTS use 'Adress' (typo, single 'd'). WORKSHOPS is
        // assumed to use correctly-spelled 'Address' per current Airtable schema.
        // If a 422 'Unknown field name: Address' appears for WORKSHOPS, change here.
        { f: 'Address',        label: 'Διεύθυνση' },
        { f: 'City',           label: 'Πόλη' },
        // Country existed only as a list filter (line ~609) — no form field ever
        // wrote it, so the filter always ran against whatever import wrote in.
        // Same select as clients/partners (owner 5/9: one country list).
        { f: 'Country',        label: 'Χώρα', type: 'country' },
        { f: 'Notes',          label: 'Σημειώσεις', type: 'textarea' },
      ]},
    ],
    // detailSections intentionally absent — the v2 card replaced the panel.
  },

};

// ── State ────────────────────────────────────────
const _entityState = {};
// Sort state per entity: { col: null|index, dir: 0|1|2 }
const _entitySort = {};

// ── Main Renderer ─────────────────────────────────
async function renderEntity(entityKey) {
  const cfg = ENTITY_CONFIG[entityKey];
  if (!cfg) return renderComingSoon(entityKey);

  const c = document.getElementById('content');
  c.innerHTML = showLoading();

  let records;
  try {
    records = await atGet(cfg.tableId);
  } catch (e) {
    if (cfg.v2) {
      // Rule #7 (DESIGN.md): a failed load must never look like an empty
      // table or an eternal skeleton. Old-path screens keep their current
      // behaviour until each one's own redesign step.
      // What happened · what it does NOT mean · what to do (DESIGN.md #7). The
      // retry re-enters here rather than reloading, so the sidebar and the
      // session stay as they were.
      c.innerHTML = showError('Δεν φορτώθηκαν οι εγγραφές — δεν σημαίνει ότι δεν υπάρχουν. Έλεγξε τη σύνδεση και ξαναδοκίμασε.')
        + `<div style="text-align:center;padding:0 0 16px"><button type="button" class="btn btn-secondary btn-sm" onclick="renderEntity('${entityKey}')">Ξαναδοκίμασε</button></div>`;
      if (typeof logError === 'function') logError(e, 'entity list load');
      return;
    }
    throw e;
  }

  _entityState[entityKey] = { records, filtered: records, selected: null, q: '', filters: {} };
  if (cfg.v2 && cfg.defaultFilters) {
    for (const df of cfg.defaultFilters) {
      _entityState[entityKey].filters[df.field] = { val: df.val, type: df.type };
    }
  }

  // Report the row count for every master-data page in one place. This is where
  // "36 trucks" comes from, while the Dashboard and Maintenance both say 27 —
  // they count only Active. Nothing on screen says so, which is why the audit
  // read it as a third fleet total. Reporting both numbers lets the audit state
  // the reason instead of flagging a fault.
  // See docs/design/DEEP_AUDIT_2026-08-04/trucks.md TR-3.
  if (typeof reportPageMetrics === 'function') {
    const hasActive = records.some(r => 'Active' in (r.fields || {}));
    reportPageMetrics(entityKey, Object.assign(
      { total: records.length },
      hasActive ? { active: records.filter(r => r.fields['Active']).length } : {}
    ));
  }

  // Build dynamic filter options
  const dynamicOpts = {};
  for (const fi of cfg.filters) {
    if (fi.type === 'dynamic') {
      // CL-1/PA-1: το φίλτρο χώρας πρόσφερε GR · GREECE · ΕΛΛΑΔΑ ως τρεις
      // ΞΕΧΩΡΙΣΤΕΣ επιλογές, οπότε όποιος διάλεγε «GR» έχανε σιωπηλά τους
      // άλλους δύο. Οι επιλογές ομαδοποιούνται πλέον στον κωδικό ISO (one
      // list everywhere, owner 5/9) — η τιμή της εγγραφής μένει ανέγγιχτη.
      const _isCountry = /country|χωρα|χώρα/i.test(fi.field) || /country/i.test(fi.label || '');
      if (_isCountry && typeof countryCode === 'function') {
        const codes = new Set();
        let hasUnknown = false;
        records.forEach(r => {
          const raw = r.fields[fi.field];
          if (!raw) return;
          const c = countryCode(raw);
          if (c) codes.add(c); else hasUnknown = true;
        });
        // Sorted by the Greek name the option shows, not the raw code.
        dynamicOpts[fi.field] = [...codes].sort((a, b) => countryName(a).localeCompare(countryName(b), 'el'));
        // K3: an unrecognised spelling is never dropped — it gets ONE shared
        // bucket instead of one stray option per misspelling.
        if (hasUnknown) dynamicOpts[fi.field].push('__unknown');
      } else {
        dynamicOpts[fi.field] = [...new Set(records
          .map(r => _isCountry && typeof normalizeCountry === 'function'
            ? normalizeCountry(r.fields[fi.field]) : r.fields[fi.field])
          .filter(Boolean))].sort();
      }
    }
  }

  const canEdit = can(cfg.perm) === 'full';
  const canCreate = canCreateEntity(entityKey);

  const _i = n => (typeof icon === 'function') ? icon(n, 16) : '';

  // Shared by both layouts. The selected-attr matters only when defaultFilters
  // pre-set state (v2); on the old path it is always empty, output unchanged.
  const _sel = (fi, v) => {
    const cur = _entityState[entityKey].filters[fi.field];
    return cur && cur.val === v ? 'selected' : '';
  };
  const filtersHTML = cfg.filters.map(fi => {
    if (fi.type === 'bool' || fi.type === 'select') {
      // ΜΕΡΟΣ Δ2 «ανενεργό»: an option that would match nothing is disabled
      // (grey, not selectable) instead of leading to an empty table. Counted
      // on the UNFILTERED records with the very predicate the filter applies
      // (_entityFilterPred), so the option and the result can never disagree.
      // A predicate the engine cannot build leaves the option live.
      const _dead = o => {
        if (!o.val) return false;
        const pred = _entityFilterPred(cfg, fi.field, o.val, fi.type, entityKey);
        return !!pred && !records.some(pred);
      };
      // id lets applyEntityFilters() re-sync this <select> after a KPI card
      // sets the filter programmatically (review 6/9, Important #1) — before
      // this, a card-driven filter change left the dropdown stuck on "Όλα".
      return `<select class="svc-filter" id="${entityKey}_filter_${fi.field}" onchange="entityFilter('${entityKey}','${fi.field}',this.value,'${fi.type||''}')">
        ${fi.options.map(o => `<option value="${o.val}" ${_sel(fi, o.val)}${_dead(o) ? ' disabled title="Καμία εγγραφή"' : ''}>${fi.label}: ${o.label}</option>`).join('')}
      </select>`;
    } else if (fi.type === 'dynamic') {
      const opts = dynamicOpts[fi.field] || [];
      const _isCountry = /country|χωρα|χώρα/i.test(fi.field) || /country/i.test(fi.label || '');
      // Country options carry a code as VALUE but a Greek name as label
      // (one list everywhere, owner 5/9); every other dynamic filter keeps
      // showing the raw stored value, same as before.
      const optLabel = o => _isCountry && typeof countryName === 'function'
        ? (o === '__unknown' ? 'άγνωστη γραφή' : countryName(o))
        : (fi.labels && fi.labels[o]) || o;
      return `<select class="svc-filter" onchange="entityFilter('${entityKey}','${fi.field}',this.value,'')">
        <option value="">${fi.label}: ${fi.allLabel || 'Όλα'}</option>
        ${opts.map(o => `<option value="${o}">${optLabel(o)}</option>`).join('')}
      </select>`;
    }
    return '';
  }).join('');

  if (cfg.v2) {
    // Wave 1 layout (Figma truck-overview 103:290): title, count, filters,
    // search and the primary action live in ONE bar inside the list panel.
    // The old page-header + stats strip cost two rows that rule #5
    // (≥20 rows visible at 1080p) cannot afford — spec 2026-08-29 §3.
    // Expiries live in the record card, never in the list (spec §3); the
    // Έγγραφα filter chip stays because it already exists.
    const searchHTML = `<input class="ev2-search" placeholder="${cfg.searchHint || 'Αναζήτηση…'}"
            oninput="entitySearch('${entityKey}', this.value)" id="${entityKey}_search">`;
    const newBtnHTML = canCreate ? `
          <button class="btn btn-primary btn-sm ev2-new" onclick="openEntityCreate('${entityKey}')">
            ${_i('plus')}
            Νέα εγγραφή
          </button>` : '';
    // KPI cards (§C, owner 6/9) go BELOW the header and ABOVE the filters —
    // which means splitting the one-row bar into title+count, then the KPI
    // row, then filters+search+action, but ONLY for the two entities that
    // define kpiCards. Clients/partners/drivers/workshops keep the original
    // single ev2-bar untouched below.
    c.innerHTML = `
    ${cfg.kpiCards ? _kpiCardsCss() : ''}
    <div class="entity-layout entity-v2">
      <div class="entity-list-panel">
        <div class="ev2-bar">
          <span class="ev2-title">${cfg.titleV2 || cfg.label}</span>
          <span class="ev2-count" id="${entityKey}_count"></span>
          ${cfg.kpiCards ? '' : filtersHTML}
          ${cfg.kpiCards ? '' : searchHTML}
          ${cfg.kpiCards ? '' : newBtnHTML}
        </div>
        ${cfg.kpiCards ? `<div class="ekpi-row" id="${entityKey}_kpi"></div>` : ''}
        ${cfg.kpiCards ? `<div class="ev2-bar">${filtersHTML}${searchHTML}${newBtnHTML}</div>` : ''}
        <div class="ev2-stats" id="${entityKey}_stats_strip"></div>
        <div class="entity-table-wrap" id="${entityKey}_table"></div>
      </div>
      <div class="entity-detail-panel hidden" id="${entityKey}_detail"></div>
    </div>`;
    // One shared path renders table + count, so the default filters are
    // applied exactly the way a user's own click would apply them.
    applyEntityFilters(entityKey);
    _renderStatsBarV2(entityKey, records);
    if (cfg.kpiCards) _renderKpiCards(entityKey, records);
    if (entityKey === 'workshops') _enrichWorkshopsV2(entityKey, records);
    if (entityKey === 'trucks') _enrichTrucksOdometer(entityKey, records);
    return;
  }

  c.innerHTML = `
    <div class="page-header" style="margin-bottom:var(--space-4)">
      <div>
        <div class="page-title">${cfg.label}</div>
        <div class="page-sub" id="${entityKey}_sub">${records.length} ${records.length===1?'εγγραφή':'εγγραφές'}</div>
      </div>
      ${canCreate ? `
      <button class="btn btn-primary btn-sm" onclick="openEntityCreate('${entityKey}')">
        ${_i('plus')}
        Νέα εγγραφή
      </button>` : ''}
    </div>

    ${(entityKey === 'partners' || entityKey === 'clients' || entityKey === 'workshops' || entityKey === 'drivers' || entityKey === 'trucks' || entityKey === 'trailers') ? `<div id="${entityKey}_stats_strip" style="margin-bottom:var(--space-4)"></div>` : ''}

    <div class="entity-layout">
      <div class="entity-list-panel">
        <div class="entity-toolbar-v2">
          <div class="entity-search-wrap">
            ${_i('search')}
            <input class="entity-search-input" placeholder="${cfg.searchHint || 'Αναζήτηση…'}"
              oninput="entitySearch('${entityKey}', this.value)" id="${entityKey}_search">
          </div>
          ${filtersHTML}
          <span class="entity-count-chip" id="${entityKey}_count">${records.length}</span>
        </div>
        <div class="entity-table-wrap" id="${entityKey}_table">
          ${buildEntityTable(entityKey, records)}
        </div>
      </div>
      <div class="entity-detail-panel hidden" id="${entityKey}_detail"></div>
    </div>`;

  if (entityKey === 'partners')  _renderPartnersStatsStrip(records);
  if (entityKey === 'clients')   _renderClientsStatsStrip(records);
  // DV-5/TR-5/TL-5: ο στόλος είχε μηδέν KPI ενώ Clients/Partners είχαν τρία.
  if (entityKey === 'drivers' || entityKey === 'trucks' || entityKey === 'trailers')
    _renderFleetStatsStrip(entityKey, records);
}

// ── Μπάρα γενικών στατιστικών, v2 (owner 29/8/2026) ────────────────────────
// Η προηγούμενη μπάρα ΧΑΘΗΚΕ ΣΙΩΠΗΛΑ στη μετάβαση σε v2: το νέο layout έπαψε
// να αποδίδει το <div id="..._stats_strip">, οι τρεις παλιές συναρτήσεις
// ξεκινούν με `if (!el) return;`, και οι κλήσεις τους έμειναν ΜΕΤΑ το
// `return` του v2 κλάδου. Και οι έξι οθόνες είναι v2 — άρα δεν έτρεχαν ποτέ.
// Τίποτα δεν έσπασε, τίποτα δεν το είπε (αρχή 1). Μετρημένο 29/8/2026.
//
// ΚΑΝΟΝΑΣ ΠΕΡΙΕΧΟΜΕΝΟΥ: μόνο ό,τι υπολογίζεται από τα records που ο πίνακας
// ήδη φόρτωσε. Καμία νέα κλήση. Οι παλιές strips Πελατών/Συνεργατών σάρωναν
// ORDERS + NATIONAL ORDERS ολόκληρα σε κάθε φόρτωση σελίδας — αλλαγή
// απόδοσης, που κατά την PRIME DIRECTIVE δεν μπαίνει χωρίς ρητή απόφαση.
const _EXPIRY_FIELDS = {
  drivers:  ['License Expiry'],
  // Tachograph Expiry added 6/9 (owner: «κρατάμε tachograph_expiry, μόνο σε
  // φορτηγά, είναι πολύ σημαντικό») — trucks only, real once worker/
  // migrations/017_fleet.sql deploys.
  trucks:   ['KTEO Expiry', 'KEK Expiry', 'Insurance Expiry', 'Tachograph Expiry'],
  trailers: ['KTEO Expiry', 'FRC Expiry', 'Insurance Expiry'],
};

function _renderStatsBarV2(entityKey, records) {
  const el = document.getElementById(entityKey + '_stats_strip');
  if (!el) return;
  // Ό,τι φέρει € κρύβεται από dispatcher/warehouse (costs:'none', config.js:334-345).
  // Ίδια πύλη με τον σύνδεσμο TRIP PnL πιο κάτω — μία πηγή αλήθειας για τα ποσά.
  const showMoney = typeof can === 'function' && can('costs') !== 'none';
  const stat = (label, value, color) =>
    `<span class="ev2-stat"><span class="ev2-stat-label">${label}</span>` +
    `<span class="ev2-stat-value"${color ? ` style="color:${color}"` : ''}>${value}</span></span>`;

  const active = records.filter(r => r.fields['Active']).length;
  const out = [stat('Σύνολο', records.length)];

  const EXP = _EXPIRY_FIELDS[entityKey];
  if (EXP) {
    const now = Date.now();
    let expired = 0, soon = 0, unknown = 0;
    for (const r of records) {
      const days = EXP.map(f => r.fields[f]).filter(Boolean)
        .map(v => Math.floor((new Date(v).getTime() - now) / 86400000));
      // Κανόνας #3: «καμία ημερομηνία καταχωρημένη» ΔΕΝ είναι «όλα εντάξει».
      // Μετριέται χωριστά, αλλιώς ένα όχημα χωρίς ΚΤΕΟ φαίνεται συμμορφούμενο.
      if (!days.length) { unknown++; continue; }
      if (days.some(d => d < 0)) expired++;
      else if (days.some(d => d <= 30)) soon++;
    }
    out.push(stat(entityKey === 'drivers' ? 'Ενεργοί' : 'Ενεργά', active,
      active ? 'var(--ok)' : 'var(--text-dim)'));
    out.push(stat(entityKey === 'drivers' ? 'Ληγμένο δίπλωμα' : 'Ληγμένο έγγραφο', expired,
      expired ? 'var(--danger)' : 'var(--ok)'));
    out.push(stat('Λήγει <30 ημ.', soon, soon ? 'var(--warn)' : 'var(--text-dim)'));
    if (unknown) out.push(stat('Χωρίς ημερομηνία', unknown, 'var(--text-mid)'));
  } else if (entityKey === 'workshops') {
    // Τα _serviceCount/_totalSpend έρχονται από το _enrichWorkshopsV2, που
    // τρέχει ΜΕΤΑ. Ώσπου να έρθουν, οι δύο τελευταίες μετρήσεις λείπουν αντί
    // να δείχνουν 0 — και η enrichment ξανακαλεί αυτή τη συνάρτηση.
    const used = records.filter(r => r.fields['_serviceCount']).length;
    out.push(stat('Ενεργά', active, active ? 'var(--ok)' : 'var(--text-dim)'));
    if (records.some(r => r.fields['_serviceCount'] != null)) {
      out.push(stat('Σε χρήση', used, used ? 'var(--ok)' : 'var(--text-dim)'));
      const jobs = records.reduce((s, r) => s + (r.fields['_serviceCount'] || 0), 0);
      out.push(stat('Εργασίες', jobs));
      if (showMoney) {
        const spend = records.reduce((s, r) => s + (r.fields['_totalSpend'] || 0), 0);
        out.push(stat('Δαπάνη', '€' + Math.round(spend).toLocaleString('el-GR')));
      }
    }
  } else {
    // clients / partners — η δουλειά εδώ είναι «ποιον καλώ», οπότε μετριέται
    // αυτό ακριβώς: πόσοι ΔΕΝ έχουν τηλέφωνο. Χώρες = πόσες διακριτές τιμές
    // έχει το φίλτρο, που κάνει ορατή και την ασυνέπεια (GR/GREECE/ΕΛΛΑΔΑ).
    const noPhone = records.filter(r => !r.fields['Phone']).length;
    const countries = new Set(records.map(r => r.fields['Country']).filter(Boolean)).size;
    out.push(stat('Ενεργοί', active, active ? 'var(--ok)' : 'var(--text-dim)'));
    out.push(stat('Χώρες', countries));
    out.push(stat('Χωρίς τηλέφωνο', noPhone, noPhone ? 'var(--warn)' : 'var(--ok)'));
  }

  el.innerHTML = out.join('');
}

// ── KPI cards, trucks & trailers only (§C, owner 6/9/2026) ─────────────────
// Shared by both configs' `kpiCards` (see trucks/trailers ENTITY_CONFIG above)
// so "expiring" and "no country" are computed once, not once per screen —
// principle 3 (two sources of truth means none). Computed from the records
// the screen already holds — no new fetch (PRIME DIRECTIVE: no perf/
// architecture change without asking).
// ONE expiry rule for the «Έγγραφα» filter and the KPI card: the card used
// floor()/«≤30» and the filter ceil()/«<30», so a document due in 31 days was
// counted on the card face but missing from the click-through — 18 vs 14 on
// the live trucks list, 6/9/2026 21:35 (four insurances expiring 7/10).
function _expiryStatus(d) {
  if (!d) return 'none';
  const days = Math.ceil((new Date(d) - new Date()) / 86400000);
  return days < 0 ? 'expired' : days < 30 ? 'expiring' : 'ok';
}

function _fleetKpiCards(entityKey, records, withMaintenance) {
  const now = Date.now();
  const active = records.filter(r => r.fields['Active']);

  // 1. Fleet age — mean of (this year − Year) over ACTIVE records that HAVE a
  // Year. Inactive vehicles are excluded on purpose: a retired 2004 truck
  // still sitting in the table would drag the "current fleet" number down.
  const thisYear = new Date().getFullYear();
  const withYear = active.filter(r => r.fields['Year']);
  const avgAge = withYear.length
    ? withYear.reduce((s, r) => s + (thisYear - parseInt(r.fields['Year'], 10)), 0) / withYear.length
    : null;
  const cardAge = {
    label: 'Ηλικία στόλου',
    value: avgAge == null ? '—' : avgAge.toFixed(1),
    sub: `${withYear.length} από ${active.length} με έτος`,
  };

  // 2. Per country — value is the ISO code tally itself ("GR 25 · BG 11"),
  // never the Greek display name: this card is a compact count, not a label
  // (contrast with the Χώρα filter dropdown, which does show Greek names).
  // Grouped by countryCode() same as the dynamic filter above, so "GR" /
  // "Greece" / "ΕΛΛΑΔΑ" tally as one bucket instead of three (owner 5/9).
  // Same base as card 1 (active records) — review 6/9, Finding 4: counting
  // this one over ALL records while card 1 counts only active ones let the
  // two cards disagree (e.g. an inactive truck with no Country inflating
  // "χωρίς χώρα" without ever showing up in the age card's denominator).
  const counts = new Map();
  let noCountry = 0;
  active.forEach(r => {
    const raw = r.fields['Country'];
    if (!raw) { noCountry++; return; }
    const code = (typeof countryCode === 'function' && countryCode(raw)) || raw;
    counts.set(code, (counts.get(code) || 0) + 1);
  });
  const sortedCounts = [...counts.entries()].sort((a, b) => b[1] - a[1]);
  const cardCountry = {
    label: 'Ανά χώρα',
    value: sortedCounts.length ? sortedCounts.map(([c, n]) => `${c} ${n}`).join(' · ') : '—',
    sub: noCountry ? `χωρίς χώρα ${noCountry}` : '',
  };

  // 3. Documents expiring — same field list as the Έγγραφα filter chip
  // (_EXPIRY_FIELDS, the one source — see the _compliance fallback in
  // _entityFilterPred). A record counts once even with several fields due.
  const EXP = _EXPIRY_FIELDS[entityKey] || [];
  // Base = active, like cards 1–2: the click filters INSIDE the default
  // «Ενεργό» list, so counting inactive vehicles here showed 26 while the click
  // listed 14 (live check 6/9 21:20). Card and list must agree.
  const expiringCount = active.filter(r => EXP.some(f => {
    const s = _expiryStatus(r.fields[f]); // same rule as the filter's due30
    return s === 'expired' || s === 'expiring';
  })).length;
  const cardExpiring = {
    label: 'Λήγουν σε 30 ημ.',
    value: String(expiringCount),
    sub: '',
    // Applies the SAME _compliance filter the dropdown uses — entityFilter()
    // is the one path that sets/reads filter state (no second mechanism).
    // 'due30' = expired ∪ expiring, matching this card's own count exactly
    // (review 6/9, Critical #1 fix — 'expiring' alone silently excluded
    // already-expired records, so a click showed fewer rows than the number
    // on the card). The dropdown carries the same value as an option now,
    // so it stays inspectable after the click, not just applied blind.
    onClick: `entityFilter('${entityKey}','_compliance','due30','select')`,
  };

  const cards = [cardAge, cardCountry, cardExpiring];

  // 4. Trucks only — Next Maintenance Date has no table column of its own
  // (cardSpecs/the form only, T2 6/9), so sorting by it can't go through
  // entitySortToggle's column-index lookup — see entitySortByField below.
  if (withMaintenance) {
    const maintCount = active.filter(r => { // same base as the other cards (6/9)
      const d = r.fields['Next Maintenance Date'];
      if (!d) return false;
      const days = Math.floor((new Date(d).getTime() - now) / 86400000);
      return days <= 14;
    }).length;
    cards.push({
      label: 'Συντήρηση 14 ημ.',
      value: String(maintCount),
      sub: '',
      onClick: `entitySortByField('${entityKey}','Next Maintenance Date',1)`,
      // No table column exists to hang a ▲/▼ arrow on (see entitySortByField
      // below), so _renderKpiCards uses this to highlight the card itself as
      // the sort indicator instead (review 6/9, Important #1).
      sortField: 'Next Maintenance Date',
    });
  }
  return cards;
}

/**
 * Renders the KPI card row for a v2 fleet screen into `#{entityKey}_kpi`.
 * No-op when the config doesn't define `kpiCards` (clients/partners/drivers/
 * workshops keep their current layout unchanged).
 */
function _renderKpiCards(entityKey, records) {
  const cfg = ENTITY_CONFIG[entityKey];
  const el = document.getElementById(entityKey + '_kpi');
  if (!el || !cfg || !cfg.kpiCards) return;
  const cards = cfg.kpiCards(records) || [];
  // A card that sorted by its own field (the maintenance card — no table
  // column exists to show a ▲/▼ arrow instead) stays visibly "on" after the
  // click, same idea as a header's sort arrow (review 6/9, Important #1).
  const sortState = _entitySort[entityKey];
  el.innerHTML = cards.map(c => {
    const isActive = c.sortField && sortState && sortState.field === c.sortField;
    return `
    <div class="ekpi-card${c.onClick ? ' clickable' : ''}${isActive ? ' active' : ''}" ${c.onClick ? `onclick="${c.onClick}"` : ''}>
      <div class="ekpi-label">${c.label}</div>
      <div class="ekpi-value">${c.value}</div>
      ${c.sub ? `<div class="ekpi-sub">${c.sub}</div>` : ''}
    </div>`;
  }).join('');
}

// Same visual language as dashboard.js's .dh-card (navy label, big number,
// dim subtitle) but its OWN rule block — importing dashboard.js's CSS into
// entity.js would couple two independently-deployed modules for a handful of
// declarations (owner 6/9: "do not import dashboard CSS").
function _kpiCardsCss() {
  return `<style>
.ekpi-row{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:var(--space-3);padding:var(--space-3) var(--space-6);background:var(--bg-card);border-bottom:1px solid var(--silver-light);flex-shrink:0}
@media (max-width:720px){.ekpi-row{grid-template-columns:1fr}}
.ekpi-card{background:var(--surface-card);border:1px solid var(--border);border-radius:var(--radius);padding:var(--space-3);min-width:0;text-align:left}
.ekpi-card.clickable{cursor:pointer}
.ekpi-card.clickable:hover{border-color:var(--accent)}
.ekpi-card.active{border-color:var(--accent);border-width:2px}
.ekpi-label{font-family:'Syne',sans-serif;font-weight:700;font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:var(--navy)}
.ekpi-value{font-size:28px;font-weight:700;line-height:1.2;margin-top:4px;font-variant-numeric:tabular-nums;color:var(--text)}
.ekpi-sub{font-size:12px;color:var(--text-dim);margin-top:2px}
</style>`;
}

/**
 * Sorts a v2 entity list by a field name directly, bypassing entitySortToggle's
 * column-index lookup — needed for the trucks "Συντήρηση" KPI card, which
 * sorts by Next Maintenance Date even though that field has no table column
 * (owner 6/9). Same `_entitySort` state and re-render path as a header click
 * (see the `s.field` branch in _entitySortRecords) — not a second mechanism.
 */
function entitySortByField(entityKey, field, dir) {
  _entitySort[entityKey] = { col: null, dir, field };
  applyEntityFilters(entityKey);
}

// ── Fleet stats strips (DV-5, TR-5, TL-5) ─────────────────
// Purely from the records already fetched for the table — no extra requests.
// «Λήξεις» counts vehicles/drivers with at least one EXPIRED document, and
// «<30 ημ.» those whose nearest expiry lands inside the next month.
function _renderFleetStatsStrip(entityKey, records) {
  const el = document.getElementById(entityKey + '_stats_strip');
  if (!el) return;
  const EXP = entityKey === 'drivers' ? ['License Expiry']
            : entityKey === 'trucks'  ? ['KTEO Expiry','KEK Expiry','Insurance Expiry']
            : ['KTEO Expiry','FRC Expiry','Insurance Expiry'];
  const now = Date.now();
  let expired = 0, soon = 0;
  for (const r of records) {
    const days = EXP.map(f => r.fields[f]).filter(Boolean)
      .map(v => Math.floor((new Date(v).getTime() - now) / 86400000));
    if (!days.length) continue;
    if (days.some(d => d < 0)) expired++;
    else if (days.some(d => d <= 30)) soon++;
  }
  const active = records.filter(r => r.fields['Active']).length;
  const card = (label, val, color) => {
    const valColor = (!color || color === 'var(--text)') ? 'var(--text-inverse)' : color;
    return `<div class="tms-stat-card" style="min-width:140px;flex:0 0 auto">
      <div class="tms-stat-label">${label}</div>
      <div class="tms-stat-value" style="color:${valColor};font-variant-numeric:tabular-nums">${val}</div>
    </div>`;
  };
  el.innerHTML = `<div style="display:flex;gap:12px;flex-wrap:wrap;margin-bottom:var(--space-4)">
    ${card('Σύνολο', records.length)}
    ${card(entityKey === 'drivers' ? 'Ενεργοί' : 'Ενεργά', active, active ? 'var(--panel-ok)' : 'var(--panel-dim)')}
    ${card(entityKey === 'drivers' ? 'Ληγμένο δίπλωμα' : 'Με ληγμένο έγγραφο', expired, expired ? 'var(--panel-bad-hi)' : 'var(--panel-ok)')}
    ${card('Λήγει <30 ημ.', soon, soon ? 'var(--panel-warn)' : 'var(--panel-dim)')}
  </div>`;
}

// ── Workshops enrichment (v2) ───────────────────────────────────────────────
// Εργασίες/Δαπάνη/Τελευταία χρήση are DERIVED list columns: one pass over
// maint_history, attached to the in-memory records, one re-render. Extracted
// from the old stats strip, which the v2 layout removed — the columns must
// not die with the strip. Unused workshops stay UNSET on purpose: the columns
// read «—», never 0/€0 — rule #3, and the fix for the 4 unknown-as-zero
// workshop cells measured on 28/8.
async function _enrichWorkshopsV2(entityKey, workshops) {
  try {
    const history = await safeFetch(
      () => atGetAll(TABLES.MAINT_HISTORY, { fields: ['Workshop', 'Cost', 'Date'] }, true),
      'workshops: maintenance history'
    );
    // The fill lands after an await. If the user has left the Workshops list
    // meanwhile (its table is gone) or opened it again (a newer render owns
    // _entityState), there is nothing to fill: applyEntityFilters wrote into
    // a null table — «Cannot set properties of null (setting 'innerHTML')»,
    // Παντελής 6/10 06:55. Not a failure to report: a failed history read was
    // already logged by safeFetch above, on its own line.
    const st = _entityState[entityKey];
    if (!document.getElementById(entityKey + '_table') || !st || st.records !== workshops) return;
    if (didFail(history)) throw new Error('maintenance history failed');
    const count = {}, spend = {}, last = {};
    for (const r of history) {
      const wid = (r.fields['Workshop'] || [])[0];
      if (!wid) continue;
      count[wid] = (count[wid] || 0) + 1;
      spend[wid] = (spend[wid] || 0) + (parseFloat(r.fields['Cost']) || 0);
      const d = r.fields['Date'];
      if (d && (!last[wid] || d > last[wid])) last[wid] = d;
    }
    for (const w of workshops) {
      if (!count[w.id]) continue;   // never used → stays unset → «—»
      w.fields['_serviceCount'] = count[w.id];
      w.fields['_totalSpend'] = spend[w.id];
      w.fields['_lastUsed'] = last[w.id] || '';
    }
    applyEntityFilters(entityKey);
    // Η μπάρα αποδόθηκε πριν φτάσει το ιστορικό: τότε είχε μόνο Σύνολο/Ενεργά.
    // Τώρα που υπάρχουν Εργασίες/Δαπάνη, ξανασχεδιάζεται με αυτά.
    _renderStatsBarV2(entityKey, workshops);
  } catch (e) {
    // Rule #7/#1: the three columns stay «—» AND the screen says why —
    // a silent enrichment failure would read as «κανένα συνεργείο σε χρήση».
    const bar = document.querySelector('.ev2-bar');
    if (bar && !document.getElementById('ev2_enrich_warn')) {
      bar.insertAdjacentHTML('beforeend',
        '<span id="ev2_enrich_warn" class="ecard-fail">⚠ Εργασίες/Δαπάνη δεν φόρτωσαν</span>');
    }
    if (typeof logError === 'function') logError(e, 'workshops enrichment');
  }
}

// Kilometres of the trucks (122, owner 14/12): one read of v_truck_odometer for the list, the form and the card, keyed
// by the truck's record id. Throws on a failed read; a truck without a Geotab device is simply absent.
async function _truckOdometers() {
  if (typeof OdometerView === 'undefined') throw new Error('core/odometer-view.js not loaded');
  const byTruck = new Map();
  for (const r of await atGetAll(TABLES.TRUCK_ODOMETER, {}, true)) {
    const t = (r.fields['Truck'] || [])[0];
    if (t) byTruck.set(t, r.fields);
  }
  return byTruck;
}

// Same guards as _enrichWorkshopsV2: the list may be gone or drawn again by the time the read lands. A failed read
// says so on the bar; «—» alone would read as «no device».
async function _enrichTrucksOdometer(entityKey, trucks) {
  const shown = () => document.getElementById(entityKey + '_table') && (_entityState[entityKey] || {}).records === trucks;
  const note = (text) => {
    // replaced, not added: two renders can share one cached list, and both enrichments then end here
    const old = document.getElementById('ev2_odo_warn');
    if (old) old.remove();
    const bar = document.querySelector('.ev2-bar');
    if (bar && text) bar.insertAdjacentHTML('beforeend', `<span id="ev2_odo_warn" class="ecard-fail">${_ecEsc(text)}</span>`);
  };
  try {
    const byTruck = await _truckOdometers();
    if (!shown()) return;
    for (const t of trucks) {
      const n = OdometerView.km(byTruck.get(t.id));
      if (n == null) delete t.fields['_odoKm']; else t.fields['_odoKm'] = n;
      t.fields['_odoText'] = OdometerView.formText(byTruck.get(t.id));
    }
    applyEntityFilters(entityKey);
    note(OdometerView.listNote(trucks.filter(t => t.fields['Active'] && byTruck.has(t.id))
      .map(t => ({ plate: t.fields['License Plate'], fields: byTruck.get(t.id) })), Date.now()));
  } catch (e) {
    if (shown()) {
      // the truck records outlive the odometer read in the cache: a number of an earlier read must not stay under
      // a message that says nothing loaded
      for (const t of trucks) { delete t.fields['_odoKm']; t.fields['_odoText'] = 'δεν φόρτωσαν'; }
      applyEntityFilters(entityKey);
      note('⚠ Τα χιλιόμετρα δεν φόρτωσαν');
    }
    if (typeof logError === 'function') logError(e, 'trucks odometer');
  }
}

// ── National v5 readers (F5, Ε12/Ε13 — dormant until day L) ──────────────
// From day L a v5 national order has no partner_assignments row and no order_stops (spec 2.1: no mirror), and a
// cycle's vehicle lives in its segments (072b): the cycle row holds only the FIRST segment's copy. These helpers
// add the v5 half next to today's reads (partner card, round-trip cards, Locations). What is v5 is the base's
// answer — before L an empty list — and no screen computes the cut from a date (principle 3).
// PlanConfig 'before' = no v5 call at all: the screen is today's. 'unknown' (or no PlanConfig: app.html loads it
// only from stream (e)'s bump) reads anyway — before L the reads answer empty, so the picture is today's; a
// failure is said on screen, never a silent 0 (principle 1).
// Never rejects: PlanConfig.load() answers 'unknown' on any failure, and a throw here (a broken PlanConfig) is
// 'unknown' too — run beside today's reads, the gate must never take today's half down with it.
async function _v5Gate() {
  if (typeof PlanConfig === 'undefined') return { state: 'unknown' };
  try {
    const r = await PlanConfig.load();
    return r && r.state === 'before' ? null : { state: (r && r.state) || 'unknown' };
  } catch (e) {
    if (typeof logError === 'function') logError(e, 'v5 gate: PlanConfig.load');
    return { state: 'unknown' };
  }
}
// A 404 no_route before L is the known gap (Worker before deploy 1, like PlanConfig and PlanIds): undefined,
// not logged. After L a missing route is a fault and throws like any other.
function _v5Gap(gate, e) {
  return gate.state !== 'after' && !!e && e.status === 404 && e.code === 'no_route';
}
async function _v5Get(gate, path) {
  if (typeof planFetch !== 'function') throw new Error('core/plan-api.js not loaded');
  try {
    return await planFetch('GET', path, gate.state === 'after' ? undefined : { designed: ['no_route'] });
  } catch (e) {
    if (_v5Gap(gate, e)) return undefined;
    throw e;
  }
}
// The ONE rec… ↔ numeric id catalogue (core/plan-ids.js, GET /plan/lookups). undefined = no catalogue yet.
async function _v5Ids(gate) {
  if (typeof PlanIds === 'undefined') throw new Error('core/plan-ids.js not loaded');
  const r = await PlanIds.load();
  if (r.ok) return PlanIds;
  if (_v5Gap(gate, r.err)) return undefined;
  throw r.err;
}
// numeric id → {legacy_id, label} for one catalogue list
function _v5ById(ids, kind) {
  const m = new Map();
  for (const x of ids.list(kind)) m.set(x.id, x);
  return m;
}
// planFetch logs every answer that is not a designed one; the rest (a 403 on a read every role holds, a missing
// catalogue row, a local fault) is logged here, once.
function _v5Log(e, where) {
  const logged = !!e && e.name === 'PlanError' && !/^ids_(missing|kind)$/.test(String(e.code || ''))
    && !(typeof PlanApi !== 'undefined' && PlanApi.isDesigned(e));
  if (!logged && typeof logError === 'function') logError(e, where);
}
// PlanIds keeps its catalogue for the whole session (core/plan-ids.js): a record created after it loaded is not
// in it (ids_missing), and a retry reads the same catalogue — only a reload helps, so that is what is said.
function _v5FailText(gate, e) {
  if (e && e.code === 'ids_missing') {
    return '⚠ Τα εθνικά v5 δεν διαβάστηκαν: η εγγραφή είναι νεότερη από τον κατάλογο της σελίδας — ανανέωσε τη σελίδα.';
  }
  return '⚠ Τα εθνικά v5 δεν διαβάστηκαν — η εικόνα είναι ελλιπής.'
    + (gate && gate.state === 'unknown' ? ' Κατάσταση μετάβασης άγνωστη.' : '') + ' Ξαναδοκίμασε.';
}
// The local day of a timestamp, as the rest of the card shows days (CL-3: local, not UTC).
function _v5Day(ts) { return ts ? toLocalDate(ts) : ''; }
// GET /plan/activity?<key>=<value> (F5 d3 contract). undefined = route not there yet (before L only).
async function _v5Activity(gate, key, value) {
  const d = await _v5Get(gate, '/plan/activity?' + key + '=' + encodeURIComponent(value));
  if (d === undefined) return undefined;
  if (!d || typeof d !== 'object') throw new Error('plan/activity: unreadable answer');
  return d;
}
// A v5 cycle of a partner, in the words partner_assignments uses (the cards read PA statuses): cancelled →
// Cancelled; the end of a cycle (spec 2.3, v_rt_cycle.ended) → Delivered; else Assigned. ended null = not known:
// '—', counted neither active nor done. Rate = the sum of this partner's segment rates; none set → null («—»),
// never €0 (decision 41: the partner rate is for every role).
function _v5PartnerRow(c) {
  const segs = Array.isArray(c.segs) ? c.segs : [];
  const rates = segs.map(s => s.partner_rate).filter(v => typeof v === 'number' && isFinite(v));
  const from = segs.map(s => s.from_at).filter(Boolean).sort()[0] || c.start_at;
  return {
    code: c.code || '',
    status: c.status === 'cancelled' ? 'Cancelled' : c.ended === true ? 'Delivered' : c.ended === false ? 'Assigned' : '—',
    date: _v5Day(from), rate: rates.length ? rates.reduce((s, v) => s + v, 0) : null,
  };
}

// ── Partners top stats strip ──────────────────────
async function _renderPartnersStatsStrip(partners) {
  const el = document.getElementById('partners_stats_strip');
  if (!el) return;
  try {
    const allPA = await atGetAll(TABLES.PARTNER_ASSIGN, {
      // Margin Percent / Client Revenue: διαβάζονται στα :1179 και :1210-1211 αλλά
      // δεν ζητιούνταν — άρα μέσο περιθώριο και έσοδα έβγαιναν μόνιμα 0 (audit 25/8).
      fields: [F.PA_PARTNER, F.PA_STATUS, F.PA_RATE, F.PA_ASSIGN_DATE,
               'Margin Percent', 'Client Revenue'],
    }, false);

    const activePartners = partners.filter(p => p.fields['Active']).length;
    const activeAssign   = allPA.filter(r => ['Assigned','In Transit'].includes(r.fields[F.PA_STATUS]||'')).length;

    // This-month spend
    const now = new Date();
    const yyyymm = toLocalDate(now).slice(0, 7); // CL-3: local month, not UTC
    const monthSpend = allPA
      .filter(r => (r.fields[F.PA_ASSIGN_DATE]||'').startsWith(yyyymm))
      .reduce((s,r)=>s+(parseFloat(r.fields[F.PA_RATE])||0), 0);

    // Top 3 partners by total rate
    const byPartner = {};
    for (const r of allPA) {
      const pid = (r.fields[F.PA_PARTNER]||[])[0];
      if (!pid) continue;
      byPartner[pid] = (byPartner[pid] || 0) + (parseFloat(r.fields[F.PA_RATE])||0);
    }
    const pNameById = {};
    for (const p of partners) pNameById[p.id] = p.fields['Company Name'] || '—';
    const top3 = Object.entries(byPartner)
      .sort((a,b)=>b[1]-a[1])
      .slice(0,3)
      .map(([pid,total]) => ({ name: pNameById[pid]||'Unknown', total }));

    const card = (label, val, color) => {
      const valColor = (!color || color === 'var(--text)') ? 'var(--text-inverse)' : color;
      return `<div class="tms-stat-card" style="min-width:140px;flex:0 0 auto">
        <div class="tms-stat-label">${label}</div>
        <div class="tms-stat-value" style="color:${valColor}">${val}</div>
      </div>`;
    };

    const topHTML = top3.length
      ? `<div class="tms-stat-card" style="flex:1;min-width:260px">
          <div class="tms-stat-label" style="margin-bottom:6px">Top 3 Συνεργάτες (All Time)</div>
          ${top3.map((p,i) => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0;font-size:12px">
              <span style="color:rgba(255,255,255,0.85)"><strong style="color:var(--panel-accent)">#${i+1}</strong> ${p.name}</span>
              <span style="color:var(--text-inverse);font-weight:700">€${Math.round(p.total).toLocaleString()}</span>
            </div>`).join('')}
        </div>`
      : '';

    el.innerHTML = `
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        ${card('Ενεργοί Συνεργάτες', activePartners)}
        ${card('Ενεργές Αναθέσεις', activeAssign, activeAssign>0?'var(--accent)':'var(--text-dim)')}
        ${card('Τρέχων Μήνας', '€'+Math.round(monthSpend).toLocaleString(), 'var(--success)')}
        ${topHTML}
      </div>`;
  } catch(e) {
    el.innerHTML = `<div style="color:var(--danger);font-size:11px">Stats unavailable</div>`;
    if (typeof logError === 'function') logError(e, 'entity stats widget');
  }
}

// ── Clients top stats strip ───────────────────────
async function _renderClientsStatsStrip(clients) {
  const el = document.getElementById('clients_stats_strip');
  if (!el) return;
  try {
    const [intl, natl] = await Promise.all([
      atGetAll(TABLES.ORDERS,     { fields: ['Client','Status','Price','Loading DateTime'] }, false),
      atGetAll(TABLES.NAT_ORDERS, { fields: ['Client','Status','Price','Loading DateTime'] }, false),
    ]);
    const all = [...intl, ...natl];

    const activeClients = clients.filter(c => c.fields['Active']).length;
    const activeOrders  = all.filter(r => !['Delivered','Invoiced','Cancelled'].includes(r.fields['Status']||'')).length;

    const yyyymm = toLocalDate(new Date()).slice(0, 7); // CL-3: local month, not UTC
    const monthRev = all
      .filter(r => (r.fields['Loading DateTime']||'').startsWith(yyyymm))
      .reduce((s,r)=>s+(parseFloat(r.fields['Price'])||0), 0);

    // Top 3 clients by total revenue (all time)
    const byClient = {};
    for (const r of all) {
      const cid = (r.fields['Client']||[])[0];
      if (!cid) continue;
      byClient[cid] = (byClient[cid] || 0) + (parseFloat(r.fields['Price'])||0);
    }
    const cNameById = {};
    for (const c of clients) cNameById[c.id] = c.fields['Company Name'] || '—';
    const top3 = Object.entries(byClient)
      .sort((a,b)=>b[1]-a[1])
      .slice(0,3)
      .map(([cid,total]) => ({ name: cNameById[cid]||'Unknown', total }));

    const card = (label, val, color) => {
      const valColor = (!color || color === 'var(--text)') ? 'var(--text-inverse)' : color;
      return `<div class="tms-stat-card" style="min-width:140px;flex:0 0 auto">
        <div class="tms-stat-label">${label}</div>
        <div class="tms-stat-value" style="color:${valColor}">${val}</div>
      </div>`;
    };

    const topHTML = top3.length
      ? `<div class="tms-stat-card" style="flex:1;min-width:260px">
          <div class="tms-stat-label" style="margin-bottom:6px">Top 3 Πελάτες (All Time)</div>
          ${top3.map((p,i) => `
            <div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0;font-size:12px">
              <span style="color:rgba(255,255,255,0.85)"><strong style="color:var(--panel-accent)">#${i+1}</strong> ${p.name}</span>
              <span style="color:var(--text-inverse);font-weight:700">€${Math.round(p.total).toLocaleString()}</span>
            </div>`).join('')}
        </div>`
      : '';

    el.innerHTML = `
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        ${card('Ενεργοί Πελάτες', activeClients)}
        ${card('Ανοιχτές Παραγγελίες', activeOrders, activeOrders>0?'var(--accent)':'var(--text-dim)')}
        ${card('Τρέχων Μήνας', '€'+Math.round(monthRev).toLocaleString(), 'var(--success)')}
        ${topHTML}
      </div>`;
  } catch(e) {
    el.innerHTML = `<div style="color:var(--danger);font-size:11px">Stats unavailable</div>`;
    if (typeof logError === 'function') logError(e, 'entity stats widget');
  }
}

function entitySortToggle(entityKey, colIdx) {
  if (!_entitySort[entityKey]) _entitySort[entityKey] = { col: null, dir: 0 };
  const s = _entitySort[entityKey];
  if (s.col === colIdx) {
    s.dir = (s.dir + 1) % 3;
    if (s.dir === 0) s.col = null;
  } else {
    s.col = colIdx;
    s.dir = 1;
  }
  applyEntityFilters(entityKey);
}

function _entitySortRecords(entityKey, recs) {
  const s = _entitySort[entityKey];
  const cfg = ENTITY_CONFIG[entityKey];
  // Explicit field sort, set by entitySortByField (the KPI "Συντήρηση" card,
  // owner 6/9) — bypasses the column-index lookup below because Next
  // Maintenance Date has no table column to point an index at. `s.col` stays
  // null here, so this check must run BEFORE the "no sort" branch, which
  // otherwise treats col===null as "nothing chosen".
  if (s && s.field) {
    const dir = s.dir === 2 ? -1 : 1;
    return [...recs].sort((a, b) => {
      // No date = sorts last regardless of direction, same idea as the
      // date branch further down (empty is worse than any real date here).
      const ta = a.fields[s.field] ? new Date(a.fields[s.field]).getTime() : Infinity;
      const tb = b.fields[s.field] ? new Date(b.fields[s.field]).getTime() : Infinity;
      return (ta - tb) * dir;
    });
  }
  if (!s || s.col === null || s.dir === 0) {
    // DV-4: with no user sort, drivers came back in DB order and the first
    // screen was mostly Inactive people. Active first; DB order within each
    // group (sort() is stable). Only when the user hasn't chosen a column —
    // an explicit sort must keep meaning exactly what they clicked.
    if (entityKey === 'drivers') {
      // The column is LABELLED «Status» but the field is the boolean 'Active'
      // — the first version compared fields['Status'], which doesn't exist,
      // so nothing sorted. Caught live on the dispatcher check (7/8).
      return [...recs].sort((a, b) => (b.fields['Active'] ? 1 : 0) - (a.fields['Active'] ? 1 : 0));
    }
    // v2 has no per-column "default sort" concept, so a config-driven list of
    // fields is read generically here — the ONE place default order is
    // decided, not a copy per screen (trucks/trailers: Χώρα, μετά Πινακίδα —
    // owner 6/9).
    if (cfg && cfg.defaultSort) {
      return [...recs].sort((a, b) => {
        for (const f of cfg.defaultSort) {
          // Blank goes LAST regardless of direction — plain localeCompare('')
          // sorted empty-Country trucks to the TOP of the list, which is the
          // opposite of the intent (a truck missing Country is an exception
          // to notice, not the headline row) — review 6/9, Important #2.
          const av = String(a.fields[f] || ''), bv = String(b.fields[f] || '');
          if (!av && bv) { return 1; }
          if (av && !bv) { return -1; }
          const c = av.localeCompare(bv);
          if (c) return c;
        }
        return 0;
      });
    }
    return recs;
  }
  // ΠΡΕΠΕΙ να είναι η ΙΔΙΑ λίστα με αυτήν που παρήγαγε τις κεφαλίδες: ο δείκτης
  // ταξινόμησης έρχεται από τη θέση στη ΦΙΛΤΡΑΡΙΣΜΕΝΗ λίστα, οπότε αν εδώ
  // διαβαζόταν η πλήρης cfg.columns, μια κρυμμένη στήλη θα μετατόπιζε τους
  // δείκτες και θα ταξινομούσε ΑΛΛΗ στήλη από αυτήν που πάτησε ο χρήστης.
  const col = _entityVisibleCols(cfg)[s.col];
  if (!col) return recs;
  const dir = s.dir === 1 ? 1 : -1;
  // H13 fix: explicit handlers for new column types so sorting matches display order
  const isNum = col.type === 'number' || col.type === 'currency'
                || col.field.match(/Year|Salary|Tank|Weight|Capacity|Pallets|Lt|kg|HP/i);
  const isDate = col.type === 'expiry' || col.type === 'date_rel'
                 || col.field.match(/Date|Expiry/i);
  const isCompliance = col.type === 'compliance';
  return [...recs].sort((a, b) => {
    let va = a.fields[col.field], vb = b.fields[col.field];
    if (va == null) va = ''; if (vb == null) vb = '';
    if (isNum) return ((parseFloat(va)||0) - (parseFloat(vb)||0)) * dir;
    if (isDate) {
      // For date_rel and expiry, sort by underlying timestamp (not display string).
      // Fallbacks: empty string → epoch 0 (sorts to oldest in ascending).
      const ta = va ? new Date(va).getTime() : 0;
      const tb = vb ? new Date(vb).getTime() : 0;
      return ((isNaN(ta) ? 0 : ta) - (isNaN(tb) ? 0 : tb)) * dir;
    }
    if (isCompliance) {
      // Sort by worst expiry status across all doc fields in the compliance column.
      // 0 = expired (worst), 1 = expiring <30d, 2 = ok, 3 = missing.
      const scoreOf = r => {
        let worst = 3;
        (col.fields || []).forEach(fc => {
          const d = r.fields[fc.field];
          if (!d) return;
          const days = Math.ceil((new Date(d) - new Date()) / 86400000);
          const s = days < 0 ? 0 : days < 30 ? 1 : 2;
          if (s < worst) worst = s;
        });
        return worst;
      };
      return (scoreOf(a) - scoreOf(b)) * dir;
    }
    if (col.type === 'active') { va = va ? 'Active' : 'Inactive'; vb = vb ? 'Active' : 'Inactive'; }
    return String(va).toLowerCase().localeCompare(String(vb).toLowerCase()) * dir;
  });
}

/**
 * Empty state for the entity tables, distinguishing two situations the old
 * copy collapsed into one.
 *
 * It used to always say "Try adjusting filters or create a new X". On Workshops
 * — 0 records in the database, no filter active — that sent the user off to
 * fiddle with filters that were not the cause, and hid the real message: the
 * table is empty, and 66 work orders have nowhere to be assigned. An empty
 * result after filtering and an empty table are different problems with
 * different next steps.
 *
 * One change, six pages (clients, partners, workshops, trucks, trailers,
 * drivers). See docs/design/DEEP_AUDIT_2026-08-04/workshops.md WS-2.
 *
 * @param {string} entityKey
 * @param {Object} cfg - ENTITY_CONFIG entry
 * @returns {string} HTML
 */
function _entityEmptyState(entityKey, cfg) {
  const st = _entityState[entityKey] || {};
  const totalUnfiltered = (st.records || []).length;
  const isFiltered = totalUnfiltered > 0;
  const illustration = (entityKey === 'trucks' || entityKey === 'trailers') ? 'truck'
    : isFiltered ? 'search' : 'inbox';

  if (typeof showEmpty !== 'function') {
    return `<div style="text-align:center;padding:40px;color:var(--text-dim)">${
      isFiltered ? 'Καμία εγγραφή με αυτά τα φίλτρα' : 'Δεν υπάρχει καμία εγγραφή ακόμη'}</div>`;
  }

  if (isFiltered) {
    return showEmpty({
      illustration,
      title: 'Καμία εγγραφή με αυτά τα φίλτρα',
      description: `Υπάρχουν ${totalUnfiltered} συνολικά — δοκίμασε να καθαρίσεις την αναζήτηση ή τα φίλτρα.`,
      action: { label: 'Καθαρισμός φίλτρων', onClick: `clearEntityFilters('${entityKey}')` },
    });
  }
  return showEmpty({
    illustration,
    title: 'Δεν υπάρχει καμία εγγραφή ακόμη',
    description: 'Ο πίνακας είναι κενός — δεν φταίνε τα φίλτρα.',
    action: { label: `+ ${cfg.labelSingle}`, onClick: `openEntityCreate('${entityKey}')` },
  });
}

/**
 * Reset search + filters for an entity page. Re-renders through renderEntity so
 * the visible controls are rebuilt from state (line 326 resets q and filters);
 * resetting state alone would leave the inputs showing values that no longer
 * apply. atGet is cached, so this does not necessarily hit the network.
 * Called from the filtered empty state — see _entityEmptyState above.
 * @param {string} entityKey
 */
function clearEntityFilters(entityKey) {
  renderEntity(entityKey);
}

/**
 * Οι στήλες που επιτρέπεται να δει ο τρέχων ρόλος.
 * Μια στήλη με perm:'full' κρύβεται όταν το δικαίωμα του τμήματος είναι μόνο
 * ανάγνωση (DV-3). ΣΗΜΕΡΑ ΚΑΜΙΑ ΣΤΗΛΗ ΔΕΝ ΤΟ ΧΡΗΣΙΜΟΠΟΙΕΙ: η μόνη που το είχε
 * ήταν ο ΜΙΣΘΟΣ των οδηγών, που αφαιρέθηκε 3/9 (δεν υπάρχει στήλη στη βάση).
 * Ο μηχανισμός μένει γιατί η επόμενη στήλη μισθοδοσίας/κόστους θα τον θέλει.
 * CLIENT-SIDE ΜΟΝΟ: το πεδίο εξακολουθεί να επιστρέφεται από το backend.
 * @param {Object} cfg - ENTITY_CONFIG entry
 * @returns {Array} ορατές στήλες
 */
// DV-7: display-only τηλέφωνο — τα δεδομένα μένουν όπως γράφτηκαν.
// «+30 693 683 0209» και «6936862513» εμφανίζονται ομοιόμορφα: +30 693 686 2513.
function _fmtPhone(v) {
  if (!v) return v;
  const d = String(v).replace(/[^\d+]/g, '');
  const ten = d.startsWith('+30') ? d.slice(3) : d.startsWith('0030') ? d.slice(4) : d.startsWith('30') && d.length === 12 ? d.slice(2) : d;
  if (/^\d{10}$/.test(ten)) return '+30 ' + ten.slice(0,3) + ' ' + ten.slice(3,6) + ' ' + ten.slice(6);
  return String(v);
}

function _entityVisibleCols(cfg) {
  return cfg.columns.filter(c => !c.perm || can(cfg.perm) === c.perm);
}

// Render cap: 500 rows max to keep DOM responsive. Previously was a silent 200 cap
// which hid entries in growing tables (clients/partners > 200). Now we render up to
// 500 and say so twice — in the count next to the title and in a footer row —
// so nobody reads «1.820 εγγραφές» over a table that holds 500.
const ENTITY_RENDER_CAP = 500;

function buildEntityTable(entityKey, records) {
  const cfg = ENTITY_CONFIG[entityKey];
  // TR-2/TL-3: δύο πινακίδες που κανονικοποιούνται στην ΙΔΙΑ τιμή είναι σχεδόν
  // σίγουρα η ίδια εγγραφή δύο φορές — ΙΑΒ 1099 και IAB1099. Σημαίνονται ώστε
  // να τις δει άνθρωπος. ΔΕΝ ενώνονται και ΔΕΝ γράφεται τίποτα: η πινακίδα
  // είναι κλειδί σύνδεσης, και μια αυτόματη συγχώνευση θα έσπαγε linked records.
  const _plateField = (cfg.columns.find(c => /plate|πινακ/i.test(c.field || '')) || {}).field;
  const _dupPlates = new Set();
  if (_plateField && typeof normalizePlate === 'function') {
    const seen = new Map();
    records.forEach(r => {
      const n = normalizePlate(r.fields[_plateField]);
      if (!n) return;
      if (seen.has(n)) _dupPlates.add(n); else seen.set(n, r.id);
    });
  }
  // Πύλη ρόλου ανά στήλη (DV-3) — χωρίς χρήστη σήμερα· βλ. _entityVisibleCols.
  const cols = _entityVisibleCols(cfg);
  const s = _entitySort[entityKey] || { col: null, dir: 0 };
  const sortedRecs = _entitySortRecords(entityKey, records);
  const ths = cols.map((c, i) => {
    const arrow = s.col===i ? (s.dir===1?' <span style="color: var(--accent-text)">▲</span>':s.dir===2?' <span style="color: var(--accent-text)">▼</span>':'') : '';
    // Sorting was mouse-only; aria-sort also tells a screen reader the state.
    const ariaSort = s.col===i ? (s.dir===1?'ascending':s.dir===2?'descending':'none') : 'none';
    // Numeric cells render right-aligned (see the 'number' branch in the cell
    // renderer); the header did not, so every numeric column read as misaligned —
    // header hugging the left edge, values far right. Match the cell alignment.
    // v2: right-aligned are ONLY variable-length quantities (unit columns) and
    // money — Year is a fixed 4-digit label and stays left (spec 2026-08-29 §3).
    const alignRight = cfg.v2 ? (c.type === 'currency' || !!c.unit)
                              : (c.type === 'number' || c.type === 'currency');
    // keepEmpty: εξαίρεση από τον κανόνα των κενών στηλών, για στήλες που
    // γεμίζουν ΜΕΤΑ το πρώτο βάψιμο. Χωρίς αυτό οι τρεις στήλες εμπλουτισμού
    // των Συνεργείων κρύβονταν στο πρώτο render και επανέρχονταν 200ms μετά —
    // ο πίνακας αναπηδούσε μπροστά στα μάτια του χρήστη σε κάθε φόρτωση.
    return `<th ${c.keepEmpty ? 'data-keep-col ' : ''}style="cursor:pointer;user-select:none${alignRight?';text-align:right':''}" aria-sort="${ariaSort}" tabindex="0" role="button"
      onclick="entitySortToggle('${entityKey}',${i})"
      onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();entitySortToggle('${entityKey}',${i})}">${c.label}${arrow}</th>`;
  }).join('');
  const truncated = sortedRecs.length > ENTITY_RENDER_CAP;
  const rowsToRender = truncated ? sortedRecs.slice(0, ENTITY_RENDER_CAP) : sortedRecs;
  // Country group headers (owner 7/9: fleet + documents split by registration
  // country) — only for screens whose default order IS Country-first, and only
  // while that default is actually in effect. The moment the user clicks a
  // column header (s.col/s.field set), the list is a plain sort again: a
  // group header above rows no longer grouped by that key would lie.
  const usingCountryGroups = cfg && cfg.defaultSort && cfg.defaultSort[0] === 'Country'
    && !(s && s.field) && (!s || s.col === null || s.dir === 0);
  const bodyHtml = sortedRecs.length === 0
    ? `<tr><td colspan="${cols.length+1}" style="padding:0">${_entityEmptyState(entityKey, cfg)}</td></tr>`
    : usingCountryGroups && typeof groupByCountry === 'function'
      ? groupByCountry(rowsToRender, r => r.fields['Country']).map(g => `
        <tr class="entity-group-row"><td colspan="${cols.length+1}" style="background:#F0F5FA;color:var(--text-dim);font-size:10px;font-weight:600;letter-spacing:1px;text-transform:uppercase;padding:8px 18px;cursor:default">${_ecEsc(g.name)} · ${g.items.length}</td></tr>
        ${g.items.map(r => buildEntityRow(entityKey, r, cols, _plateField, _dupPlates)).join('')}
      `).join('')
      : rowsToRender.map(r => buildEntityRow(entityKey, r, cols, _plateField, _dupPlates)).join('');
  return `<table>
    <thead><tr>${ths}<th></th></tr></thead>
    <tbody>
      ${bodyHtml}
      ${truncated ? `<tr><td colspan="${cols.length+1}" style="padding:8px 16px;background:var(--warn-bg);color:var(--warn);font-size:12px;text-align:center;font-variant-numeric:tabular-nums">⚠ Εμφανίζονται οι πρώτες ${ENTITY_RENDER_CAP} από ${sortedRecs.length.toLocaleString('el-GR')} — στένεψε με αναζήτηση ή φίλτρο για να δεις τις υπόλοιπες</td></tr>` : ''}
    </tbody>
  </table>`;
}

/**
 * @param {string} [plateField] - όνομα πεδίου πινακίδας, από buildEntityTable
 * @param {Set<string>} [dupPlates] - κανονικοποιημένες πινακίδες που εμφανίζονται >1 φορά
 *   ΠΡΕΠΕΙ να περνιούνται ως ορίσματα: υπολογίζονται μία φορά ανά πίνακα στη
 *   buildEntityTable, που είναι ΑΛΛΗ εμβέλεια από αυτήν εδώ.
 */
function buildEntityRow(entityKey, r, cols, plateField, dupPlates) {
  const f = r.fields;
  const cfg = ENTITY_CONFIG[entityKey];
  const cells = cols.map(col => {
    // stripPrefix: ΜΟΝΟ εμφάνιση, ποτέ η αποθηκευμένη τιμή. Η στήλη «Euro»
    // κρατά «Euro 6», οπότε η επικεφαλίδα και κάθε κελί έλεγαν τη λέξη δύο
    // φορές — 28 περιττές επαναλήψεις σε μία οθόνη. Μετονομασία της ετικέτας
    // αποκλείεται: το «Euro» είναι ένα από τα 24 πεδία του συμβολαίου (σκληρή
    // πύλη, entity.json) και θα έριχνε τον κριτή #1.
    const _raw = f[col.field];
    const val = (col.stripPrefix && typeof _raw === 'string' && _raw.startsWith(col.stripPrefix))
      ? _raw.slice(col.stripPrefix.length) : _raw;
    if (col.type === 'active') {
      // v2 speaks Greek on screen (DESIGN.md ΜΕΡΟΣ Ε); the stored boolean and
      // the old screens' English badge stay as they are until their own turn.
      const onL  = (cfg.v2 && cfg.activeLabels) ? cfg.activeLabels[0] : 'Active';
      const offL = (cfg.v2 && cfg.activeLabels) ? cfg.activeLabels[1] : 'Inactive';
      return `<td><span class="badge ${val ? 'badge-green' : 'badge-grey'}">${val ? onL : offL}</span></td>`;
    }
    if (col.type === 'tag') {
      // Pill with display-only Greek label; emphasis (cold-chain blue) only
      // for the values the mock highlights. Stored value untouched.
      if (!val) return '<td style="color:var(--text-dim)">—</td>';
      const lbl = (cfg.typeLabels && cfg.typeLabels[val]) || val;
      const hi = (col.emphasize || []).includes(val);
      return `<td><span class="badge ${hi ? 'ev2-tag-hi' : 'badge-grey'}">${lbl}</span></td>`;
    }
    if (col.type === 'expiry' && val) {
      return `<td>${expiryLabel(val)}</td>`;
    }
    if (col.type === 'compliance') {
      // Show KT/KK/INS or KT/FRC/INS mini-blocks based on multiple expiry fields
      const blocks = (col.fields || []).map(fc => {
        const d = f[fc.field];
        if (!d) return `<span class="md-comp-block none">${fc.label}</span>`;
        const days = Math.ceil((new Date(d) - new Date()) / 86400000);
        const cls = days < 0 ? 'expired' : days < 30 ? 'warn' : 'ok';
        return `<span class="md-comp-block ${cls}" title="${fc.label} · ${d}${days < 0 ? ' (expired ' + Math.abs(days) + 'd ago)' : ' (' + days + 'd left)'}">${fc.label}</span>`;
      }).join('');
      return `<td style="white-space:nowrap"><div style="display:inline-flex;gap:3px">${blocks}</div></td>`;
    }
    if (col.type === 'temp_range') {
      // Display min/max temp range compactly
      const min = f['Temp Range Min °C'];
      const max = f['Temp Range Max °C'];
      if (min == null && max == null) return '<td style="color:var(--text-dim)">—</td>';
      return `<td style="white-space:nowrap;font-family:'DM Sans',monospace;font-size:11px;color:var(--text-mid)">${min != null ? min : '?'}°/${max != null ? max : '?'}°</td>`;
    }
    if (col.type === 'city') {
      // City with map pin icon prefix
      if (!val) return '<td style="color:var(--text-dim)">—</td>';
      const pin = (typeof icon === 'function') ? icon('map_pin', 12) : '';
      return `<td><span style="display:inline-flex;align-items:center;gap:4px;color:var(--text-mid)">${pin}${val}</span></td>`;
    }
    if (col.type === 'currency') {
      if (cfg.v2) {
        // Enrichment leaves unused rows UNSET on purpose: unknown/none reads
        // «—», never €0 (rule #3 — the workshops unknown-as-zero cells die here).
        if (val == null || val === '') return '<td style="color:var(--text-dim);text-align:right;font-variant-numeric:tabular-nums">—</td>';
        return `<td style="font-variant-numeric:tabular-nums;text-align:right;font-weight:600">€${Math.round(val).toLocaleString('el-GR')}</td>`;
      }
      if (val == null || val === 0) return '<td style="color:var(--text-dim);font-variant-numeric:tabular-nums">€0</td>';
      return `<td style="font-variant-numeric:tabular-nums;font-weight:600">€${Math.round(val).toLocaleString()}</td>`;
    }
    if (col.type === 'date_rel') {
      if (cfg.v2) {
        // Absolute Greek date (mock 118:1356) — «3d ago» made the reader do
        // the math the screen already knew.
        if (!val) return '<td style="color:var(--text-dim)">—</td>';
        return `<td style="white-space:nowrap;font-variant-numeric:tabular-nums">${_ecDate(val)}</td>`;
      }
      if (!val) return '<td style="color:var(--text-dim);font-size:11px">Never</td>';
      const days = Math.floor((Date.now() - new Date(val).getTime()) / 86400000);
      const label = days === 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 30 ? `${days}d ago` : days < 365 ? `${Math.round(days/30)}mo ago` : `${Math.round(days/365)}y ago`;
      const color = days < 30 ? 'var(--success)' : days < 90 ? 'var(--text-mid)' : 'var(--text-dim)';
      return `<td style="color:${color};font-size:11px;white-space:nowrap" title="${val}">${label}</td>`;
    }
    // Empty numerics used to fall through to the generic (left-aligned) cell below,
    // so a column mixed right-aligned digits with left-aligned em-dashes and read as
    // broken. Keep the whole numeric column on one axis, filled or not.
    if (col.type === 'number') {
      // Η μονάδα (π.χ. kg) μπαίνει δίπλα στον αριθμό, σε πιο σβηστό χρώμα ώστε
      // η στήλη να διαβάζεται ως αριθμοί και όχι ως κείμενο (owner 6-8-2026).
      const unit = col.unit && val != null && val !== ''
        ? ` <span style="color:var(--text-dim);font-size:11px">${col.unit}</span>` : '';
      // v2: thousands separator (7.420) — but only where a unit marks a
      // measured quantity. Year is a label, not an amount: «2.021» is wrong.
      const num = (cfg.v2 && col.unit && val != null && val !== '' && !isNaN(parseFloat(val)))
        ? parseFloat(val).toLocaleString('el-GR') : val;
      const shown = num != null && num !== '' ? num : '—';
      // v2 alignment mirrors the header rule above: only unit quantities right.
      const alignRight = cfg.v2 ? !!col.unit : true;
      return `<td style="font-variant-numeric:tabular-nums${alignRight ? ';text-align:right' : ''}">${shown}${unit}</td>`;
    }
    if (col.primary) {
      const dup = plateField && col.field === plateField && typeof normalizePlate === 'function'
        && dupPlates && dupPlates.has(normalizePlate(val));
      // A plate is a number in a column (ΜΕΡΟΣ Γ): tabular digits so ΙΑΒ 1099
      // and ΙΑΒ 1100 line up. 11px is the floor for text that is read.
      const numeric = plateField && col.field === plateField ? ' style="font-variant-numeric:tabular-nums"' : '';
      return `<td${numeric}><strong style="color:var(--text)">${val || '—'}</strong>${dup
        ? ' <span title="Υπάρχει άλλη εγγραφή με οπτικά ίδια πινακίδα — ελληνικά/λατινικά ομόγλυφα ή κενό" style="font-size:11px;font-weight:700;color:var(--warn);white-space:nowrap">⚠ διπλότυπο;</span>'
        : ''}</td>`;
    }
    if (col.field === 'Phone' && val) return `<td style="font-variant-numeric:tabular-nums;white-space:nowrap">${_fmtPhone(val)}</td>`;
    if (col.field === 'Country' && val && typeof countryName === 'function') {
      // One list everywhere (owner 5/9): the cell always shows the Greek
      // name, whatever spelling the record stores. A spelling countryCode()
      // cannot resolve is shown muted instead of hidden (K3/K7 — the screen
      // must say it does not know, not pretend it does).
      const known = typeof countryIsKnown !== 'function' || countryIsKnown(val);
      return known
        ? `<td>${_ecEsc(countryName(val))}</td>`
        : `<td style="color:var(--text-dim)" title="άγνωστη γραφή — χρειάζεται διόρθωση">${_ecEsc(countryName(val))}</td>`;
    }
    return `<td>${val != null && val !== '' ? val : '—'}</td>`;
  }).join('');

  // The whole row selects a record, so it must be reachable without a mouse.
  // role+tabindex rather than a <button> wrapper because a <tr> cannot contain
  // one without breaking the table. One change, six master-data pages.
  // See docs/design/DEEP_AUDIT_2026-08-04/clients.md CL-4 / trucks.md TR-6.
  return `<tr onclick="selectEntity('${entityKey}','${r.id}')" id="row_${r.id}"
    tabindex="0" role="button" aria-label="Άνοιγμα εγγραφής"
    onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();selectEntity('${entityKey}','${r.id}')}">${cells}
    <td style="width:32px">
      ${/* owner 25/11: the row pencil was shown to every role and a 'view' role got 403 on save; with create open
         to the dispatcher for drivers, edit must stay visibly closed — same gate as the card's ✎ (canEdit). */
        can(cfg.perm) === 'full' ? `<button type="button" class="btn-icon" aria-label="Επεξεργασία" onclick="event.stopPropagation();openEntityEdit('${entityKey}','${r.id}')">
        <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">
          <path d="M11 2l3 3-9 9H2v-3l9-9z"/>
        </svg>
      </button>` : ''}
    </td>
  </tr>`;
}

// ── Search / Filter ───────────────────────────────
function entitySearch(entityKey, q) {
  _entityState[entityKey].q = q.toLowerCase();
  applyEntityFilters(entityKey);
}

function entityFilter(entityKey, field, val, type) {
  const st = _entityState[entityKey];
  if (!val) { delete st.filters[field]; }
  else       { st.filters[field] = { val, type }; }
  applyEntityFilters(entityKey);
}

/**
 * The predicate one filter value applies to a record — or null when the
 * engine has no rule for it (then the filter is a no-op, as before).
 * Lives apart from applyEntityFilters because the filter dropdowns count
 * their options with it (ΜΕΡΟΣ Δ2, zero → disabled); a second copy of these
 * rules next to the <option>s would drift (principle 3).
 * @param {string} [entityKey] - only needed for `_compliance`'s _EXPIRY_FIELDS fallback (owner 6/9)
 * @returns {null|function(Object):boolean}
 */
function _entityFilterPred(cfg, field, val, type, entityKey) {
  // Το ταίριασμα γίνεται στην ίδια κανονική μορφή που παρήγαγε την επιλογή,
  // αλλιώς «GR» δεν θα έβρισκε ποτέ τις εγγραφές που λένε «ΕΛΛΑΔΑ».
  if (/country|χωρα|χώρα/i.test(field) && typeof countryCode === 'function') {
    // '__unknown' is the shared bucket for spellings countryCode() cannot
    // resolve (K3) — matched by absence of a code, not by any code value.
    return r => {
      const raw = r.fields[field];
      if (val === '__unknown') return !!raw && countryCode(raw) == null;
      return countryCode(raw) === val;
    };
  }
  if (/country|χωρα|χώρα/i.test(field) && typeof normalizeCountry === 'function') {
    return r => normalizeCountry(r.fields[field]) === normalizeCountry(val);
  }
  if (field === '_compliance') {
    // Compliance filter: check expiry dates from the compliance column config
    const complianceCol = cfg.columns.find(c => c.type === 'compliance');
    // Trucks/trailers v2 configs have no `type: 'compliance'` column (that
    // mini-block cell only exists on the maintenance screen), so this always
    // returned null here — the Έγγραφα dropdown rendered but filtered nothing
    // on those two screens (T2 audit, 6/9/2026). _EXPIRY_FIELDS is already the
    // one place per-entity expiry fields live (feeds _renderStatsBarV2 above),
    // so it's reused as the fallback instead of a second list.
    const expFields = complianceCol ? complianceCol.fields.map(fc => fc.field) : _EXPIRY_FIELDS[entityKey];
    if (!expFields) return null;
    return r => {
      const statuses = expFields.map(fld => _expiryStatus(r.fields[fld]));
      if (val === 'expired')  return statuses.includes('expired');
      if (val === 'expiring') return statuses.includes('expiring') && !statuses.includes('expired');
      // due30 mirrors the KPI card's own count exactly (expired ∪ expiring) —
      // added because the card's onClick used 'expiring' alone, which silently
      // dropped every already-expired record from the click-through result
      // even though they're counted on the card face (review 6/9, Critical #1).
      if (val === 'due30')    return statuses.includes('expired') || statuses.includes('expiring');
      if (val === 'ok')       return statuses.every(s => s === 'ok' || s === 'none');
      return true;
    };
  }
  if (type === 'bool') {
    const boolVal = val === 'true';
    return r => !!r.fields[field] === boolVal;
  }
  return r => String(r.fields[field] || '') === val;
}

function applyEntityFilters(entityKey) {
  const cfg = ENTITY_CONFIG[entityKey];
  const st  = _entityState[entityKey];
  let recs  = st.records;

  if (st.q) {
    // TR-2/TL-3: οι πινακίδες έχουν ανάμεικτα ελληνικά/λατινικά ομόγλυφα
    // (ΙΑΖ8302 με ελληνικό γιώτα δίπλα σε IAZ7245 με λατινικό I) και άλλοτε
    // με κενό, άλλοτε χωρίς. Είναι οπτικά ταυτόσημα και δεν βρίσκονταν ΠΟΤΕ
    // μεταξύ τους. Η αναζήτηση δοκιμάζει και την κανονική μορφή· η αρχική
    // αναζήτηση υποστρώματος παραμένει, ώστε να μη χαθεί κανένα αποτέλεσμα.
    const qPlate = (typeof normalizePlate === 'function') ? normalizePlate(st.q) : '';
    recs = recs.filter(r => cfg.searchFields.some(sf => {
      const raw = String(r.fields[sf] || '');
      if (raw.toLowerCase().includes(st.q)) return true;
      return !!qPlate && typeof normalizePlate === 'function'
        && normalizePlate(raw).includes(qPlate);
    }));
  }
  for (const [field, { val, type }] of Object.entries(st.filters)) {
    const pred = _entityFilterPred(cfg, field, val, type, entityKey);
    if (pred) recs = recs.filter(pred);
  }

  st.filtered = recs;
  // Re-sync bool/select <select>s to the state that just applied — a KPI
  // card can set st.filters without ever touching the <select> itself, so
  // without this the dropdown kept showing "Όλα" while the table was
  // already filtered (review 6/9, Important #1). Reuses st.filters, the
  // same object _sel() reads at initial render — no new state.
  (cfg.filters || []).forEach(fi => {
    if (fi.type !== 'bool' && fi.type !== 'select') return;
    const el = document.getElementById(entityKey + '_filter_' + fi.field);
    if (el) el.value = (st.filters[fi.field] || {}).val || '';
  });
  const noun = cfg.countNoun || ['εγγραφή', 'εγγραφές'];
  document.getElementById(entityKey + '_table').innerHTML = buildEntityTable(entityKey, recs);
  // Η ΜΟΝΗ διαδρομή που αποδίδει τον πίνακα και για τις έξι οθόνες — άρα και το
  // μόνο σημείο που χρειάζεται ο κανόνας των κενών στηλών.
  collapseEmptyColumns(entityKey + '_table', 'entity:' + entityKey);
  // When the table is capped, the count says so HERE, at the top, and not
  // only in the footer 500 rows down that nobody scrolls to (principle 1).
  const capped = recs.length > ENTITY_RENDER_CAP ? `πρώτες ${ENTITY_RENDER_CAP} από ` : '';
  document.getElementById(entityKey + '_count').textContent =
    capped + recs.length.toLocaleString('el-GR') + ' ' + (recs.length === 1 ? noun[0] : noun[1]);
}

// ── Detail Panel ──────────────────────────────────
function selectEntity(entityKey, recId) {
  const cfg = ENTITY_CONFIG[entityKey];
  const st  = _entityState[entityKey];
  const rec = st.records.find(r => r.id === recId);
  if (!rec) return;

  document.querySelectorAll(`#${entityKey}_table tbody tr`).forEach(tr => tr.classList.remove('selected'));
  const row = document.getElementById('row_' + recId);
  if (row) row.classList.add('selected');

  const panel = document.getElementById(entityKey + '_detail');
  panel.classList.remove('hidden');

  if (cfg.v2) { _renderEntityCardV2(entityKey, rec, panel); return; }

  const f = rec.fields;
  const primaryField = cfg.columns.find(c => c.primary)?.field || Object.keys(f)[0];
  const title = f[primaryField] || recId.slice(-6);
  const canEdit = can(cfg.perm) === 'full';

  panel.innerHTML = `
    <div class="detail-header">
      <div class="detail-title">${title}</div>
      <div class="detail-actions">
        ${(entityKey === 'trucks' || entityKey === 'trailers') ? `<button type="button" class="btn btn-ghost btn-sm" title="Ιστορικό service αυτού του οχήματος" onclick="_openVehicleHistory('${entityKey}','${(f['License Plate']||'').replace(/'/g,"\\'")}')">Ιστορικό ›</button>` : ''}
        ${canEdit ? `<button type="button" class="btn-icon" title="Edit" onclick="openEntityEdit('${entityKey}','${recId}')">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8">
            <path d="M11 2l3 3-9 9H2v-3l9-9z"/>
          </svg>
        </button>
        <button class="active-toggle ${f['Active'] ? 'on' : 'off'}" onclick="toggleActive('${entityKey}','${recId}',${!f['Active']})">
          ${f['Active'] ? '● Active' : '○ Inactive'}
        </button>` : ''}
        <button type="button" class="btn-icon" onclick="document.getElementById('${entityKey}_detail').classList.add('hidden')">✕</button>
      </div>
    </div>
    <div class="detail-body">
      ${cfg.detailSections.map(sec => `
        <div class="detail-section">
          <div class="detail-section-title">${sec.title}</div>
          ${sec.fields.map(field => {
            let val = f[field];
            if (val == null || val === '') return '';
            let displayVal = val;
            if (typeof val === 'boolean') displayVal = val ? 'Yes' : 'No';
            if (field.includes('Expiry') || field.includes('Date')) displayVal = expiryLabel(val);
            // PA-5: the raw DB field name leaked to the UI — «Adress» (the
            // PARTNERS/CLIENTS typo) was shown verbatim. The form already
            // defines a display label per field; reuse it here. The DB field
            // name itself must NOT change — records and filters depend on it.
            const fdef = (cfg.formFields || []).flatMap(s2 => s2.fields).find(x => x.f === field);
            const lbl = fdef?.label || field;
            if (fdef?.unit) displayVal = `${displayVal} ${fdef.unit}`;
            return `<div class="detail-field">
              <span class="detail-field-label">${lbl}</span>
              <span class="detail-field-value">${displayVal}</span>
            </div>`;
          }).join('')}
        </div>
      `).join('')}
      ${cfg.history ? `<div class="detail-section">
        <div class="detail-section-title">${cfg.history.type==='partner'?'Assignments & Performance':cfg.history.type==='client'?'Orders & Performance':'Order History'}</div>
        <div id="entity_history_${recId}" style="font-size:11px;color:var(--text-dim)">Loading...</div>
      </div>` : ''}
    </div>`;

  // Load order history async
  if (cfg.history) _loadEntityHistory(cfg.history.type, recId, title);
}

// ── Record card v2 (Wave 1, Figma truck-overview 103:290) ──────────────────
// Instant half: header, documents, specs — everything already on the record.
// Async half: mileage, round trips, damages — each section fetches on its own
// and each failure speaks for itself (rule #7): a dead backend section shows a
// warning, never a blank. Section bodies carry the record id in their DOM ids,
// so a response landing after the user selected ANOTHER record finds no
// element and silently expires instead of painting stale data.

function _ecEsc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

function _ecDate(d) {
  if (!d) return '—';
  const dt = new Date(d);
  if (isNaN(dt)) return _ecEsc(d);
  return dt.toLocaleDateString('el-GR', { day: '2-digit', month: 'short', year: 'numeric' }).replace(/\./g, '');
}

// ct_round_trips.status vocabulary (owner 5/9/2026) — no RT code on screen,
// so the status word is the only thing the card says about where a round
// trip stands. An unmapped value falls back to the raw text (K3: unknown is
// shown, never hidden as if it matched one of the known five).
const RT_STATUS_WORD = { planned: 'προγραμματισμένο', in_progress: 'σε εξέλιξη', closed: 'κλειστό', complete: 'ολοκληρωμένο', cancelled: 'ακυρωμένο' };

function _ecRange(a, b) {
  const da = a ? new Date(a) : null, db = b ? new Date(b) : null;
  const fm = d => d.toLocaleDateString('el-GR', { day: '2-digit', month: 'short' }).replace(/\./g, '');
  if (da && db) {
    if (da.getMonth() === db.getMonth() && da.getFullYear() === db.getFullYear())
      return String(da.getDate()).padStart(2, '0') + '–' + fm(db);
    return fm(da) + ' – ' + fm(db);
  }
  return da ? fm(da) : db ? fm(db) : '—';
}

// Document line: the words carry the meaning, the color only repeats it
// (rule #2). A missing date is said out loud — a truck with no recorded ΚΤΕΟ
// is exactly what the audit found months late (rule #3: unknown is not fine).
function _ecDocState(val) {
  if (!val) return { dot: 'none', text: 'δεν έχει καταχωρηθεί', cls: 'dim', date: '—' };
  const days = Math.ceil((new Date(val) - new Date()) / 86400000);
  if (days < 0)   return { dot: 'bad',  text: `έληξε πριν ${Math.abs(days)} ${Math.abs(days) === 1 ? 'ημέρα' : 'ημέρες'}`, cls: 'bad',  date: _ecDate(val) };
  if (days <= 30) return { dot: 'warn', text: `λήγει σε ${days} ${days === 1 ? 'ημέρα' : 'ημέρες'}`, cls: 'warn', date: _ecDate(val) };
  return { dot: 'ok', text: 'εντάξει', cls: 'ok', date: _ecDate(val) };
}

const _ecPlate = s => (typeof normalizePlate === 'function')
  ? normalizePlate(s) : String(s || '').toUpperCase().replace(/\s/g, '');

function _renderEntityCardV2(entityKey, rec, panel) {
  const cfg = ENTITY_CONFIG[entityKey];
  const f = rec.fields;
  const recId = rec.id;
  const canEdit = can(cfg.perm) === 'full';
  const primaryField = cfg.columns.find(c => c.primary)?.field || Object.keys(f)[0];
  const title = f[primaryField] || recId.slice(-6);
  // Phones render formatted, same as the list column (DV-7).
  const sub = (cfg.cardSubtitle || []).map(x => x === 'Phone' ? _fmtPhone(f[x])
    : x === 'Country' && typeof countryName === 'function' ? countryName(f[x]) : f[x]).filter(Boolean).join(cfg.cardSubtitleSep || ' ')
    + (cfg.cardSubtitleExtra && f[cfg.cardSubtitleExtra] ? ' · ' + f[cfg.cardSubtitleExtra] : '');
  const [onL, offL] = cfg.activeLabels || ['Ενεργό', 'Ανενεργό'];
  // Type badge next to the status badge (trailer-card mock: ΨΥΓΕΙΟ).
  const tagV = cfg.cardTag ? f[cfg.cardTag.f] : null;
  const tagHTML = tagV
    ? `<span class="badge ${cfg.cardTag.style || ((cfg.cardTag.emphasize || []).includes(tagV) ? 'ev2-tag-hi' : 'badge-grey')}">${_ecEsc((cfg.typeLabels && cfg.typeLabels[tagV]) || tagV)}</span>`
    : '';

  const docsHTML = (cfg.cardDocs || []).map(d => {
    const s = _ecDocState(f[d.f]);
    // labelField: the row can lead with a value from the record itself —
    // the driver card shows the licence NUMBER, not a static word.
    const lbl = d.labelField ? (f[d.labelField] || d.label) : d.label;
    return `<div class="ecard-doc">
      <span class="ecard-dot ${s.dot}"></span>
      <span class="ecard-doc-label">${_ecEsc(lbl)}</span>
      <span class="ecard-doc-date">${s.date}</span>
      <span class="ecard-doc-state ${s.cls}">${s.text}</span>
    </div>`;
  }).join('');

  const specsHTML = (cfg.cardSpecs || []).map(sp => {
    let v = f[sp.f];
    if (v == null || v === '')
      return `<div class="ecard-spec"><span class="ecard-spec-label">${sp.label}</span><span class="ecard-spec-val dim">—</span></div>`;
    if (sp.num && !isNaN(parseFloat(v))) v = parseFloat(v).toLocaleString('el-GR');
    if (sp.phone) v = _fmtPhone(v);
    if (sp.date) v = _ecDate(v);
    // Μόνο εμφάνιση, ποτέ η αποθηκευμένη τιμή: το πεδίο κρατά «Euro 6» ενώ η
    // ετικέτα λέει ήδη «Euro» — «Euro | Euro 6». Μετονομασία της ετικέτας δεν
    // γίνεται: το «Euro» είναι ένα από τα 24 πεδία του συμβολαίου (σκληρή
    // πύλη, entity.json) και θα έπεφτε ο κριτής #1.
    if (sp.stripPrefix && typeof v === 'string' && v.startsWith(sp.stripPrefix))
      v = v.slice(sp.stripPrefix.length);
    return `<div class="ecard-spec"><span class="ecard-spec-label">${sp.label}</span><span class="ecard-spec-val">${_ecEsc(v)}${sp.unit ? ` <span class="dim">${sp.unit}</span>` : ''}</span></div>`;
  }).join('');

  // «όλα →»: the driver card goes to the driver's ledger in Μισθοδοσία (every
  // round trip of the driver lives there), gated like the payroll page itself
  // — costs !== 'none', so management (costs:'view') gets the link it can use.
  // The old gate was === 'full' and hid it from management (audit 15/9).
  // Vehicles still go to TRIP PnL, an owner-only page: 'full' stays there.
  const costsPerm = typeof can === 'function' ? can('costs') : 'none';
  const rtLink = entityKey === 'drivers'
    ? (costsPerm !== 'none'
        ? `<button type="button" class="ecard-link" onclick="_ecOpenDriverPayroll('${recId}')">όλα →</button>` : '')
    : (costsPerm === 'full'
        ? `<button type="button" class="ecard-link" onclick="navigate('costs')">όλα →</button>` : '');

  panel.innerHTML = `
    <div class="ecard-head">
      <div class="ecard-head-main">
        <div class="ecard-title-row">
          <span class="ecard-title">${_ecEsc(title)}</span>
        </div>
        ${/* Status + type pill + meta text on one row under the title
              (Figma client-card 122:636 / driver-overview 116:300) — moved
              out of the title row so a long name never pushes the pills off
              to one side. One status indicator only: canEdit gets the LIVE
              button (still calling toggleActive, styled as the same pill so
              it doesn't read as a second, different control); read-only
              roles keep the static badge. Two indicators of the same state
              at once was the audit-29/8 bug this replaces, not reintroduces. */''}
        <div class="ecard-meta-row">
          ${canEdit
            ? `<button type="button" class="badge ${f['Active'] ? 'badge-green' : 'badge-grey'}" onclick="toggleActive('${entityKey}','${recId}',${!f['Active']})">${f['Active'] ? onL : offL}</button>`
            : `<span class="badge ${f['Active'] ? 'badge-green' : 'badge-grey'}">${f['Active'] ? onL : offL}</span>`}
          ${tagHTML}
          ${sub ? `<span class="ecard-sub">${_ecEsc(sub)}</span>` : ''}
          <span id="ec_${recId}_svc"></span>
        </div>
      </div>
      <div class="detail-actions">
        ${canEdit ? `<button type="button" class="btn-icon" title="Επεξεργασία" onclick="openEntityEdit('${entityKey}','${recId}')">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M11 2l3 3-9 9H2v-3l9-9z"/></svg>
        </button>` : ''}
        <button type="button" class="btn-icon" onclick="document.getElementById('${entityKey}_detail').classList.add('hidden')">✕</button>
      </div>
    </div>
    <div class="detail-body ecard-body">
      ${cfg.cardKm ? `<div class="ecard-sec">
        <div class="ecard-sec-title">Χιλιόμετρα</div>
        <div class="ecard-sec-body"><div id="ec_${recId}_km">Φόρτωση…</div><div id="ec_${recId}_kmsvc"></div></div>
      </div>` : ''}
      ${(cfg.cardDocs || []).length ? `<div class="ecard-sec">
        <div class="ecard-sec-title">${cfg.cardDocsTitle || 'Έγγραφα'}
          ${cfg.cardDocsLink === false ? '' : `<button type="button" class="ecard-link" onclick="navigate('maint_expiry')">Διαχείριση →</button>`}
        </div>
        ${docsHTML}
      </div>` : ''}
      ${cfg.cardNotice && (!cfg.cardNotice.perm || can(cfg.perm) === cfg.cardNotice.perm) ? `<div class="ecard-sec">
        <div class="ecard-sec-title">${cfg.cardNotice.title}</div>
        ${f[cfg.cardNotice.f] != null && f[cfg.cardNotice.f] !== ''
          ? `<div class="ecard-spec-val">${_ecEsc(f[cfg.cardNotice.f])}</div>`
          : `<div class="ecard-empty">${cfg.cardNotice.emptyText}</div>
             ${cfg.cardNotice.helper ? `<div class="ecard-km-sub">${cfg.cardNotice.helper}</div>` : ''}`}
      </div>` : ''}
      ${(cfg.cardSpecs || []).length ? `<div class="ecard-sec">
        <div class="ecard-sec-title">${cfg.cardSpecsTitle || 'Στοιχεία οχήματος'}</div>
        ${specsHTML}
      </div>` : ''}
      ${cfg.cardUsage ? `<div class="ecard-sec">
        <div class="ecard-sec-title">Χρήση</div>
        <div class="ecard-usage">
          <div class="ecard-usage-item"><span class="ecard-usage-num">${f['_serviceCount'] != null ? f['_serviceCount'] : '—'}</span><span class="ecard-usage-lbl">εργασίες</span></div>
          <div class="ecard-usage-item"><span class="ecard-usage-num">${f['_totalSpend'] != null ? '€' + Math.round(f['_totalSpend']).toLocaleString('el-GR') : '—'}</span><span class="ecard-usage-lbl">δαπάνη</span></div>
          <div class="ecard-usage-item"><span class="ecard-usage-num">${f['_lastUsed'] ? _ecDate(f['_lastUsed']) : '—'}</span><span class="ecard-usage-lbl">τελευταία</span></div>
        </div>
      </div>` : ''}
      ${cfg.cardRt ? `<div class="ecard-sec">
        <div class="ecard-sec-title">Round trips ${rtLink}</div>
        <div class="ecard-sec-body" id="ec_${recId}_rt">Φόρτωση…</div>
      </div>` : ''}
      ${cfg.cardTruckAgg ? `<div class="ecard-sec">
        <div class="ecard-sec-title">Με ποια φορτηγά</div>
        <div class="ecard-sec-body" id="ec_${recId}_agg">Φόρτωση…</div>
      </div>` : ''}
      ${cfg.cardLocalMoves ? `<div class="ecard-sec">
        <div class="ecard-sec-title">Τοπικές κινήσεις</div>
        <div class="ecard-sec-body" id="ec_${recId}_lm">Φόρτωση…</div>
      </div>` : ''}
      ${cfg.cardActivity ? `<div class="ecard-sec">
        <div class="ecard-sec-title">${cfg.cardActivityTitle || 'Δραστηριότητα'}</div>
        <div class="ecard-sec-body" id="ec_${recId}_act">Φόρτωση…</div>
      </div>
      <div class="ecard-sec">
        <div class="ecard-sec-title">${cfg.cardRecentTitle || 'Πρόσφατες'}
          ${cfg.cardActivity === 'orders' ? `<button type="button" class="ecard-link" onclick="navigate('orders_intl')">όλες →</button>` : ''}
        </div>
        <div class="ecard-sec-body" id="ec_${recId}_recent">Φόρτωση…</div>
      </div>` : ''}
      ${cfg.cardMaint ? `<div class="ecard-sec">
        <div class="ecard-sec-title">${cfg.cardMaintTitle || 'Ζημιές & επισκευές'}
          ${cfg.cardMaintBy === 'workshop'
            ? `<button type="button" class="ecard-link" onclick="navigate('maint_svc')">όλες →</button>`
            : `<button type="button" class="ecard-link" onclick="_openVehicleHistory('${entityKey}','${String(f['License Plate'] || '').replace(/'/g, "\\'")}')">όλα →</button>`}
        </div>
        <div class="ecard-sec-body" id="ec_${recId}_mh">Φόρτωση…</div>
      </div>` : ''}
    </div>`;

  if (cfg.cardKm) _loadEntityCardOdometer(rec);
  if (cfg.cardMaint) _loadEntityCardMaint(entityKey, rec);
  if (cfg.cardRt) _loadEntityCardRT(entityKey, rec);
  if (cfg.cardLocalMoves) _loadEntityCardLocalMoves(rec);
  if (cfg.cardActivity) _loadEntityCardActivity(entityKey, rec);
}

// The driver's track record (060): newest 10 local moves, the rest counted.
// A failed read is said as such — «Καμία» only when the read succeeded empty.
async function _loadEntityCardLocalMoves(rec) {
  const body = () => document.getElementById(`ec_${rec.id}_lm`);
  try {
    if (typeof Relay === 'undefined') throw new Error('core/relay.js not loaded');
    const rows = await Relay.loadForDriver(rec.id);
    const el = body();
    if (!el) return;
    el.innerHTML = rows.length
      ? Relay.HISTORY_CSS + Relay.historyListHtml(rows.slice(0, 10)) + (rows.length > 10 ? `<div class="ecard-km-sub">+${rows.length - 10} παλαιότερες</div>` : '')
      : `<div class="ecard-empty">Καμία τοπική κίνηση.</div>`;
  } catch (e) {
    const el = body();
    if (el) el.innerHTML = `<div class="ecard-fail">⚠ Δεν φόρτωσαν οι τοπικές κινήσεις${e && e.code === 'no_move_kind' ? ' — ' + escapeHtml(e.message) : ''}.</div>`;
    if (typeof logError === 'function') logError(e, 'entity card: local moves');
  }
}

async function _loadEntityCardOdometer(rec) {
  const put = (html) => { const el = document.getElementById(`ec_${rec.id}_km`); if (el) el.innerHTML = html; };
  try {
    const f = (await _truckOdometers()).get(rec.id);
    put(f ? OdometerView.cardHtml(f, Date.now()) : `<div class="ecard-empty">Χωρίς ένδειξη από το Geotab.</div>`);
  } catch (e) {
    put(`<div class="ecard-fail">⚠ Δεν φόρτωσαν τα χιλιόμετρα.</div>`);
    if (typeof logError === 'function') logError(e, 'entity card: odometer');
  }
}

async function _loadEntityCardMaint(entityKey, rec) {
  const cfg = ENTITY_CONFIG[entityKey];
  const recId = rec.id;
  const plate = String(rec.fields['License Plate'] || '');
  const byWorkshop = cfg && cfg.cardMaintBy === 'workshop';
  try {
    const hist = await atGetAll(TABLES.MAINT_HISTORY, {
      fields: ['Truck', 'Trailer', 'Workshop', 'Vehicle Plate', 'Date', 'Description', 'Type', 'Cost', 'Odometer km'],
    }, true);
    // Fetch ALL and filter client-side, like modules/maintenance.js does: the
    // link field is authoritative, the plate string is the legacy fallback —
    // and plates need normalizePlate (Greek/Latin homoglyphs, TR-2).
    const linkField = byWorkshop ? 'Workshop' : (entityKey === 'trailers' ? 'Trailer' : 'Truck');
    const mine = hist.filter(r =>
      ((r.fields[linkField] || [])[0] === recId) ||
      (!byWorkshop && !!plate && _ecPlate(r.fields['Vehicle Plate']) === _ecPlate(plate))
    ).sort((a, b) => String(b.fields['Date'] || '').localeCompare(String(a.fields['Date'] || '')));

    const kmEl = document.getElementById(`ec_${recId}_kmsvc`);
    if (kmEl) {
      // The odometer ON THE DAY of the last service that wrote one: an event of the service, under the current
      // number from Geotab, never a second «current» (principle 3). Most services carry none, so absence is silent.
      // The mock's «επόμενο σέρβις» progress bar is NOT built: next_service_km
      // is 0/1091 — unbacked design, recorded in OBSERVATIONS for the owner.
      const withOdo = mine.filter(r => r.fields['Odometer km'] != null && r.fields['Odometer km'] !== '');
      kmEl.innerHTML = withOdo.length
        ? `<div class="ecard-km-sub">σε σέρβις ${_ecDate(withOdo[0].fields['Date'])} · ${parseFloat(withOdo[0].fields['Odometer km']).toLocaleString('el-GR')} χλμ</div>`
        : '';
    }

    const mhEl = document.getElementById(`ec_${recId}_mh`);
    if (mhEl) {
      // Σύνοψη ζημιών/επισκευών (owner 30/8): «εκτός από τις σημειώσεις ανά
      // record να γράφουν και γενικά στατιστικά — σύνολο ζημιών».
      // Το κόστος δείχνει «—» όταν ΚΑΜΙΑ εργασία δεν έχει καταχωρημένο ποσό:
      // κανόνας #3 — «δεν κοστολογήθηκε» δεν είναι «κόστισε 0». Οι εργασίες
      // ΧΩΡΙΣ ποσό μετριούνται χωριστά, ώστε ένα χαμηλό σύνολο να μη
      // διαβάζεται ως «φθηνό όχημα» ενώ απλώς λείπουν τιμολόγια.
      const costs = mine.map(r => r.fields['Cost']).filter(c => c != null && c !== '');
      const totalCost = costs.reduce((s, c) => s + (parseFloat(c) || 0), 0);
      const noCost = mine.length - costs.length;
      const sumHTML = mine.length ? `<div class="ecard-usage">
          <div class="ecard-usage-item"><span class="ecard-usage-num">${mine.length}</span><span class="ecard-usage-lbl">${mine.length === 1 ? 'εργασία' : 'εργασίες'}</span></div>
          <div class="ecard-usage-item"><span class="ecard-usage-num">${costs.length ? '€' + Math.round(totalCost).toLocaleString('el-GR') : '—'}</span><span class="ecard-usage-lbl">σύνολο</span></div>
          ${noCost ? `<div class="ecard-usage-item"><span class="ecard-usage-num">${noCost}</span><span class="ecard-usage-lbl">χωρίς κόστος</span></div>` : ''}
        </div>` : '';
      mhEl.innerHTML = mine.length
        ? sumHTML + mine.slice(0, 3).map(r => {
            const rf = r.fields;
            const cost = rf['Cost'] != null && rf['Cost'] !== ''
              ? '€' + Math.round(parseFloat(rf['Cost']) || 0).toLocaleString('el-GR') : '—';
            // Workshop card leads with the amount (mock 122:762) and names the
            // vehicle; vehicle cards lead with the date.
            return byWorkshop
              ? `<div class="ecard-row">
                  <span class="ecard-row-code">${cost}</span>
                  <span class="ecard-row-date">${_ecDate(rf['Date'])}</span>
                  <span class="ecard-row-main">${_ecEsc([rf['Vehicle Plate'], rf['Description'] || rf['Type']].filter(Boolean).join(' — ') || '—')}</span>
                </div>`
              : `<div class="ecard-row">
              <span class="ecard-row-date">${_ecDate(rf['Date'])}</span>
              <span class="ecard-row-main">${_ecEsc(rf['Description'] || rf['Type'] || '—')}</span>
              <span class="ecard-row-amt">${cost}</span>
            </div>`;
          }).join('') + (mine.length > 3 ? `<div class="ecard-more">+${mine.length - 3} ακόμη</div>` : '')
        : `<div class="ecard-empty">Καμία εργασία καταγεγραμμένη ${byWorkshop ? 'για αυτό το συνεργείο' : 'για αυτό το όχημα'}.</div>`;
    }
  } catch (e) {
    // ΜΙΑ αποτυχία → ΕΝΑ μήνυμα. Πριν (audit 29/8) η ίδια πρόταση γραφόταν
    // και στις δύο ενότητες, και μαζί με το «δεν φόρτωσαν τα δρομολόγια» η
    // καρτέλα φορτηγού έδειχνε ΤΡΙΑ προειδοποιητικά — από δύο αιτίες. Δεν
    // ήταν πιο ειλικρινής, φαινόταν σπασμένη.
    //
    // Το μήνυμα μένει στο «mh» (ΖΗΜΙΕΣ & ΕΠΙΣΚΕΥΕΣ), που ΕΙΝΑΙ το ιστορικό
    // συντήρησης. Τα ΧΙΛΙΟΜΕΤΡΑ έρχονται από το Geotab με δική τους ανάγνωση
    // (122) και δεν τα αγγίζει αυτή η αποτυχία· η μικρή γραμμή «σε σέρβις»
    // μένει κενή.
    const mhFail = document.getElementById(`ec_${recId}_mh`);
    if (mhFail) mhFail.innerHTML = `<div class="ecard-fail">⚠ Δεν φόρτωσε το ιστορικό συντήρησης.</div>`;
    if (typeof logError === 'function') logError(e, 'entity card: maint history');
  }

  // «ΣΕ ΣΕΡΒΙΣ»: an open In-Progress maintenance request on this plate.
  // Supplementary — its failure is logged but must not take the card down.
  try {
    if (!plate) return;   // workshops: no plate, no «ΣΕ ΣΕΡΒΙΣ» badge to compute
    const reqs = await atGetAll(TABLES.MAINT_REQ, { fields: ['Vehicle Plate', 'Status'] }, true);
    const inSvc = reqs.some(r => r.fields['Status'] === 'In Progress'
      && !!plate && _ecPlate(r.fields['Vehicle Plate']) === _ecPlate(plate));
    const el = document.getElementById(`ec_${recId}_svc`);
    if (el && inSvc) el.innerHTML = `<span class="badge ecard-badge-svc">ΣΕ ΣΕΡΒΙΣ</span>`;
  } catch (e) {
    if (typeof logError === 'function') logError(e, 'entity card: maint_req');
  }
}

async function _loadEntityCardRT(entityKey, rec) {
  const cfg = ENTITY_CONFIG[entityKey];
  const recId = rec.id;
  const body = () => document.getElementById(`ec_${recId}_rt`);
  try {
    if (typeof ctFetch !== 'function') throw new Error('ctFetch unavailable');
    // /costs/rt carries NO money columns (worker: «λίστα ΧΩΡΙΣ αποτελέσματα
    // PnL») — safe for every role that can read it. Entity facade IDs (recXXXX)
    // map via /costs/lookups.legacy_id to Postgres IDs for filtering round trips.
    // This avoids fragile name/plate string matching (spelling variants, renames).
    const isTrailer = entityKey === 'trailers';
    const isDriver = entityKey === 'drivers';
    const lk = await ctFetch('/costs/lookups');
    // Match this entity record's facade ID (recId) to find the Postgres ID
    const pgId = isDriver
      ? (lk.drivers || []).find(x => x.legacy_id === recId)?.id
      : ((isTrailer ? lk.trailers : lk.trucks) || [])
          .find(x => x.legacy_id === recId)?.id;
    let el = body();
    if (!el) return;
    if (pgId === undefined) {
      const noMatch = `<div class="ecard-empty">${isDriver ? 'Ο οδηγός' : 'Το όχημα'} δεν έχει αντιστοιχιστεί στα δρομολόγια κόστους.</div>`;
      el.innerHTML = noMatch;
      // The aggregation feeds off the same match — it must not stay «Φόρτωση…».
      const aggE = document.getElementById(`ec_${recId}_agg`);
      if (aggE) aggE.innerHTML = noMatch;
      return;
    }
    // Round trips filtered by the Postgres ID in the Worker (19/10): /costs/rt
    // answers the newest 200 trips, and unfiltered that was 200 over every
    // driver, so a card lost its older trips and its per-truck counts once the
    // base passed 200. The browser filter stays: a Worker deployed before
    // driver_id/trailer_id ignores them, and the card is then as before.
    const rtQ = isTrailer ? 'trailer_id=' : isDriver ? 'driver_id=' : 'truck_id=';
    // the gate (PlanConfig, one read per session) runs beside /costs/rt, not after it
    const [res, gate] = await Promise.all([ctFetch('/costs/rt?' + rtQ + encodeURIComponent(pgId)), _v5Gate()]);
    el = body();
    if (!el) return;
    let recsAll = res.records || [];
    if (isTrailer) recsAll = recsAll.filter(r => r.trailer_id === pgId);
    if (isDriver)  recsAll = recsAll.filter(r => r.driver_id === pgId);
    // 072b: a v5 cycle's vehicle lives in its segments and the cycle row (what /costs/rt filters) holds only the
    // FIRST segment's copy — a driver or vehicle that joined by a handover would miss the cycle. Its segments are
    // read from /plan/activity and the missing cycles join the list. A failed read keeps today's list and says so.
    let v5Warn = '';
    if (gate) {
      try {
        const d = await _v5Activity(gate, isTrailer ? 'trailer_id' : isDriver ? 'driver_id' : 'truck_id', pgId);
        if (d) {
          const have = new Set(recsAll.map(r => r.id));
          const extra = (d.cycles || []).filter(c => !have.has(c.rt_id)).map(c => {
            const segs = Array.isArray(c.segs) ? c.segs : [];
            const truckSeg = segs.find(g => g.truck_id != null);
            return { id: c.rt_id, code: c.code, status: c.status, model: 2, ended: c.ended,
              date_start: _v5Day(segs.map(g => g.from_at).filter(Boolean).sort()[0] || c.start_at),
              date_end: _v5Day(segs.map(g => g.to_at).filter(Boolean).sort().pop() || c.end_at),
              route_text: c.route_text || null, route_legs: null,
              truck_id: truckSeg ? truckSeg.truck_id : null };
          });
          if (extra.length) {
            recsAll = recsAll.concat(extra)
              .sort((a, b) => String(b.date_start || '').localeCompare(String(a.date_start || '')));
          }
          if (d.truncated) v5Warn = '⚠ Εθνικά v5: η ανάγνωση έφτασε το όριο — η λίστα είναι ελλιπής.';
        }
      } catch (e) {
        v5Warn = _v5FailText(gate, e);
        _v5Log(e, 'entity card: v5 segments');
      }
    }
    const rts = recsAll.slice(0, 5);
    const plateById = {};
    for (const x of lk.trucks || []) plateById[x.id] = x.license_plate;
    // Leg block (owner 5/9): /costs/rt now carries route_legs from
    // dl_v_rt_route (migration 012, merged in the worker) — same shape and
    // renderer as the driver ledger (core/utils.js:rtLegBlockHtml), so this
    // card and the ledger never disagree on what a leg shows (αρχή 3).
    // No RT code on screen (owner rule) — it only lives in the title attr.
    el.innerHTML = rts.length
      ? rts.map(rt => {
          // A v5 cycle's status stays planned for ever (071 rt_v2_status): its end is v_rt_cycle.ended (Ε21,
          // /costs/rt «ended»). Unknown (null) is said as «—», never as still running. Model 1 as before.
          const status = rt.model === 2 && rt.status !== 'cancelled'
            ? (rt.ended === true ? RT_STATUS_WORD.complete : rt.ended === false ? RT_STATUS_WORD.planned : '—')
            : RT_STATUS_WORD[rt.status] || _ecEsc(rt.status || '—');
          const legs = Array.isArray(rt.route_legs) && rt.route_legs.length
            ? rtLegBlockHtml(rt.route_legs)
            : `<div class="ecard-empty">${rt.route_text ? _ecEsc(rt.route_text) : 'Καμία καταγεγραμμένη διαδρομή.'}</div>`;
          return `<div class="ecard-rt" title="${_ecEsc(rt.code || ('RT-' + rt.id))}">
            <div class="ecard-rt-head">
              <span class="ecard-row-date">${_ecRange(rt.date_start, rt.date_end)}</span>
              <span class="ecard-row-state">${status}</span>
            </div>
            ${legs}
          </div>`;
        }).join('')
      : `<div class="ecard-empty">Καμία καταγεγραμμένη διαδρομή.</div>`;
    if (v5Warn) el.insertAdjacentHTML('beforeend', `<div class="ecard-fail v5-warn" role="alert">${_ecEsc(v5Warn)}</div>`);

    // «Με ποια φορτηγά» (driver card): per-truck round-trip counts from the
    // SAME fetch — bars are relative to the driver's own busiest truck.
    if (cfg && cfg.cardTruckAgg) {
      const aggEl = document.getElementById(`ec_${recId}_agg`);
      if (aggEl) {
        const byTruck = {};
        for (const r of recsAll) {
          if (r.truck_id == null) continue;
          byTruck[r.truck_id] = (byTruck[r.truck_id] || 0) + 1;
        }
        const rows = Object.entries(byTruck).sort((a, b) => b[1] - a[1]).slice(0, 5);
        const max = rows.length ? rows[0][1] : 0;
        aggEl.innerHTML = rows.length
          ? rows.map(([tid, n]) => `<div class="ecard-agg-row">
              <span class="ecard-row-code">${_ecEsc(plateById[tid] || ('#' + tid))}</span>
              <span class="ecard-agg-n">${n} round trip${n === 1 ? '' : 's'}</span>
              <span class="ecard-agg-bar"><span style="width:${Math.round(n / max * 100)}%"></span></span>
            </div>`).join('')
          : `<div class="ecard-empty">Καμία καταγεγραμμένη διαδρομή.</div>`;
        // the bars are built from the same list: if its v5 half is missing, so may be a truck here
        if (v5Warn) aggEl.insertAdjacentHTML('beforeend', `<div class="ecard-fail v5-warn" role="alert">${_ecEsc(v5Warn)}</div>`);
      }
    }
  } catch (e) {
    // A 403 is an answer, not an outage — say which of the two it is. The
    // aggregation feeds off the same fetch, so it fails alongside.
    const msg = /forbidden|403/i.test(String(e && e.message))
      ? `<div class="ecard-empty">Ο ρόλος σου δεν έχει πρόσβαση στα δρομολόγια.</div>`
      : `<div class="ecard-fail">⚠ Δεν φόρτωσαν τα δρομολόγια.</div>`;
    const el = body();
    if (el) el.innerHTML = msg;
    const aggEl = document.getElementById(`ec_${recId}_agg`);
    if (aggEl) aggEl.innerHTML = msg;
    if (typeof logError === 'function') logError(e, 'entity card: round trips');
  }
}

// Driver card «όλα →»: open the driver's own ledger card in Μισθοδοσία.
// renderPayroll() (router) resets the ledger state to the home grid and paints
// it after its own fetch, so calling renderPayrollDriver at once would race
// it — whichever fetch landed last would own the screen. Wait for the home
// grid, then open the card; on timeout the user is on the payroll home with
// the driver in the list, never on a blank screen.
async function _ecOpenDriverPayroll(recId) {
  let pgId;
  try {
    const lk = await ctFetch('/costs/lookups');
    pgId = (lk.drivers || []).find(x => x.legacy_id === recId)?.id;
  } catch (e) { if (typeof logError === 'function') logError(e, 'entity card: payroll link'); }
  navigate('payroll');
  if (pgId === undefined || typeof renderPayrollDriver !== 'function') return;
  for (let i = 0; i < 40; i++) {
    await new Promise(r => setTimeout(r, 200));
    if (document.querySelector('.dl-card')) { await renderPayrollDriver(pgId); return; }
  }
}

// ── Activity (clients: orders · partners: assignments) ─────────────────────
// Volume and frequency ONLY — no prices, no margins, no rates: the dispatcher
// has full access to these screens and never sees P&L (owner lock 23/8). The
// fetches deliberately exclude every money field the old panel used to pull.
// ── Επίδοση παράδοσης — ΕΝΑΣ ορισμός για όλες τις καρτέλες ─────────────────
// ΟΡΙΣΜΟΣ (owner 30/8/2026): «στην ώρα του» είναι ό,τι ο dispatcher σήμανε
// «Παραδόθηκε». Το κουμπί «Delay» γράφει 'Delayed'. Τελεία.
//
// ⛔ ΜΗΝ ΤΟ ΥΠΟΛΟΓΙΣΕΙΣ ΠΟΤΕ ΑΠΟ ΗΜΕΡΟΜΗΝΙΕΣ. Το actual_delivery_date
// καταγράφει ΠΟΤΕ ΠΑΤΗΘΗΚΕ ΤΟ ΚΟΥΜΠΙ, όχι πότε παραδόθηκε το φορτίο: η ομάδα
// δουλεύει 05:30-14:30, οπότε μια παράδοση Κυριακής σημαίνεται τη Δευτέρα.
// Μετρημένο 30/8: 51 από 89 έχουν actual > planned και ΚΑΜΙΑ δεν είναι
// αργοπορία. Ένας «έξυπνος» υπολογισμός από ημερομηνίες θα κατηγορούσε
// οδηγούς για 51 αργοπορίες που δεν συνέβησαν ποτέ.
//
// Επιστρέφει null όταν καμία εγγραφή δεν έχει ένδειξη — κανόνας #3: «δεν
// ξέρουμε» δεν γράφεται 0%.
function _ecOnTime(perfValues) {
  const judged = perfValues.filter(p => p === 'On Time' || p === 'Delayed');
  if (!judged.length) return null;
  const onTime = judged.filter(p => p === 'On Time').length;
  // «unjudged» = όσες δεν κρίθηκαν ποτέ. Εμφανίζεται δίπλα στο ποσοστό, ώστε
  // ένα 100% από 3 στις 40 να μη διαβάζεται σαν 100% από 40.
  return { pct: Math.round(onTime * 100 / judged.length), judged: judged.length,
           unjudged: perfValues.length - judged.length };
}

async function _loadEntityCardActivity(entityKey, rec) {
  const cfg = ENTITY_CONFIG[entityKey];
  const recId = rec.id;
  const actEl = () => document.getElementById(`ec_${recId}_act`);
  const recEl = () => document.getElementById(`ec_${recId}_recent`);
  const kpi = (n, l) => `<div class="ecard-usage-item"><span class="ecard-usage-num">${n}</span><span class="ecard-usage-lbl">${l}</span></div>`;
  try {
    let rows = [], k1, k2, k3, k4 = '', k5 = '', v5Warn = '';
    if (cfg.cardActivity === 'orders') {
      // Ο σύνδεσμος είναι παραμετρικός: πελάτης → {Client}, οδηγός → {Driver}.
      // Έτσι ο ΟΡΙΣΜΟΣ της επίδοσης μένει ΕΝΑΣ (αρχή 3)· χωρίς αυτό η καρτέλα
      // οδηγού θα χρειαζόταν δεύτερο, παράλληλο υπολογισμό.
      const linkField = cfg.cardActivityLink || 'Client';
      const filter = `FIND("${recId}", ARRAYJOIN({${linkField}}, ","))>0`;
      const [intl, natl] = await Promise.all([
        // «Delivery Performance» + «Price»: ο owner ζήτησε 30/8 ποσοστό
        // παράδοσης και τζίρο ανά πελάτη. Μπαίνουν στο ΥΠΑΡΧΟΝ fetch —
        // κανένα νέο αίτημα, καμία αλλαγή απόδοσης.
        atGetAll(TABLES.ORDERS,     { filterByFormula: filter, fields: ['Reference', 'Loading Location 1', 'Unloading Location 1', 'Loading DateTime', 'Delivery Performance', 'Price'] }, false),
        atGetAll(TABLES.NAT_ORDERS, { filterByFormula: filter, fields: ['Reference', 'Pickup Location 1', 'Delivery Location 1', 'Loading DateTime', 'Delivery Performance', 'Price'] }, false),
      ]);
      const all = [
        ...intl.map(r => ({ ref: r.fields['Reference'],
          date: String(r.fields['Loading DateTime'] || '').slice(0, 10),
          perf: r.fields['Delivery Performance'] || '',
          price: parseFloat(r.fields['Price']) || 0,
          route: (typeof orderRoute === 'function' && orderRoute(r.fields, 24)) || '' })),
        ...natl.map(r => ({ ref: r.fields['Reference'],
          date: toLocalDate(r.fields['Loading DateTime']),
          perf: r.fields['Delivery Performance'] || '',
          price: parseFloat(r.fields['Price']) || 0,
          route: `${getLocationName(getLinkedId(r.fields['Pickup Location 1'])) || '—'} → ${getLocationName(getLinkedId(r.fields['Delivery Location 1'])) || '—'}` })),
      ].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
      rows = all.slice(0, 3).map(o => ({ code: o.ref ? '#' + o.ref : '—', date: o.date, main: o.route || '—' }));
      const total = all.length;
      const lastD = total ? all[0].date : null;
      // Lifetime monthly rate: total / months between first and last order
      // (min one month) — the mock's «4,2 τον μήνα», computed honestly.
      let perMonth = null;
      if (total) {
        const firstD = all[total - 1].date;
        const months = Math.max(1, (new Date(lastD) - new Date(firstD)) / (30.44 * 86400000));
        perMonth = (total / months).toLocaleString('el-GR', { maximumFractionDigits: 1 });
      }
      k1 = kpi(total, total === 1 ? 'παραγγελία' : 'παραγγελίες');
      k2 = kpi(lastD ? _ecDate(lastD) : '—', 'τελευταία');
      k3 = kpi(perMonth != null ? perMonth : '—', 'τον μήνα');
      // Ποσοστό παράδοσης + τζίρος (owner 30/8). Το ποσοστό δείχνει ΠΑΝΤΑ σε
      // πόσες παραγγελίες στηρίζεται: «100%» από 3 κρίσεις δεν είναι το ίδιο
      // πράγμα με «100%» από 300, και χωρίς τον παρονομαστή διαβάζονται ίδια.
      const ot = _ecOnTime(all.map(o => o.perf));
      k4 = kpi(ot ? ot.pct + '%' : '—', ot ? `στην ώρα (${ot.judged})` : 'στην ώρα');
      // Τζίρος ΜΟΝΟ για πελάτη: το ίδιο ποσό στην καρτέλα οδηγού θα διαβαζόταν
      // ως αμοιβή του οδηγού, ενώ είναι έσοδο από τον πελάτη.
      if (linkField === 'Client') {
        const rev = all.reduce((s, o) => s + o.price, 0);
        k5 = kpi(rev ? '€' + Math.round(rev).toLocaleString('el-GR') : '—', 'τζίρος');
      }
    } else {
      const [pa, gate] = await Promise.all([paListByPartner(recId), _v5Gate()]);
      // Ε12: the partner's national v5 cycles (no PA row from day L), one «NAT» row each. A failed read keeps
      // the PA half and says the rest is missing.
      let v5 = [];
      if (gate) {
        try {
          const ids = await _v5Ids(gate);
          const d = ids && await _v5Activity(gate, 'partner_id', ids.id('partner', recId));
          if (d) {
            v5 = (d.cycles || []).map(_v5PartnerRow);
            if (d.truncated) v5Warn = '⚠ Εθνικά v5: η ανάγνωση έφτασε το όριο — τα σύνολα είναι ελλιπή.';
          }
        } catch (e) {
          v5Warn = _v5FailText(gate, e);
          _v5Log(e, 'partner card: v5');
        }
      }
      const items = [
        ...pa.map(r => ({
          code: (Array.isArray(r.fields[F.PA_ORDER]) && r.fields[F.PA_ORDER].length) ? 'INTL' : 'NAT',
          date: String(r.fields[F.PA_ASSIGN_DATE] || '').slice(0, 10),
          main: r.fields[F.PA_STATUS] || '—',
          key: String(r.fields[F.PA_ASSIGN_DATE] || ''),
        })),
        // No RT code on screen (owner rule): it lives in the row's title only.
        ...v5.map(c => ({ code: 'NAT', date: c.date, main: c.status, title: c.code, key: c.date })),
      ];
      const activeN = items.filter(r => ['Assigned', 'In Transit'].includes(r.main)).length;
      const sorted = [...items].sort((a, b) => b.key.localeCompare(a.key));
      rows = sorted.slice(0, 3);
      k1 = kpi(items.length, items.length === 1 ? 'ανάθεση' : 'αναθέσεις');
      k2 = kpi(sorted.length && sorted[0].date ? _ecDate(sorted[0].date) : '—', 'τελευταία');
      k3 = kpi(activeN, activeN === 1 ? 'ενεργή' : 'ενεργές');
      // Τζίρος συνεργάτη = τι του πληρώσαμε. Δωρεάν: το paListByPartner ζητά
      // ΟΛΑ τα πεδία ({}), οπότε το Rate έχει ήδη έρθει.
      const paid = pa.reduce((s, r) => s + (parseFloat(r.fields[F.PA_RATE]) || 0), 0)
        + v5.filter(c => c.status !== 'Cancelled').reduce((s, c) => s + (c.rate || 0), 0);
      k5 = kpi(paid ? '€' + Math.round(paid).toLocaleString('el-GR') : '—', 'τζίρος');
      // Ποσοστό παράδοσης: η επίδοση ζει στην ΠΑΡΑΓΓΕΛΙΑ, όχι στην ανάθεση.
      // Χωριστό try ώστε μια αποτυχία εδώ να χάνει ΜΟΝΟ αυτό το νούμερο και
      // όχι όλη την καρτέλα. Χωρίς filterByFormula: ο πίνακας έχει ~100
      // γραμμές και είναι στην cache· ένα φίλτρο σε άγνωστο πεδίο θα γύριζε
      // 422 (η μόνη διαδρομή του facade που κάνει θόρυβο).
      try {
        const linked = new Set(pa.flatMap(r => r.fields[F.PA_ORDER] || []));
        if (linked.size) {
          const ords = await atGetAll(TABLES.ORDERS, { fields: ['Delivery Performance'] }, false);
          const ot = _ecOnTime(ords.filter(o => linked.has(o.id))
            .map(o => o.fields['Delivery Performance'] || ''));
          if (ot) k4 = kpi(ot.pct + '%', `στην ώρα (${ot.judged})`);
        }
      } catch (e) {
        if (typeof logError === 'function') logError(e, 'partner card: on-time');
      }
    }
    const a = actEl();
    if (a) a.innerHTML = `<div class="ecard-usage">${k1}${k2}${k3}${k4}${k5}</div>`
      + (v5Warn ? `<div class="ecard-fail v5-warn" role="alert">${_ecEsc(v5Warn)}</div>` : '');
    const rEl = recEl();
    if (rEl) rEl.innerHTML = rows.length
      ? rows.map(o => `<div class="ecard-row"${o.title ? ` title="${_ecEsc(o.title)}"` : ''}>
          <span class="ecard-row-code">${_ecEsc(o.code)}</span>
          <span class="ecard-row-date">${o.date ? _ecDate(o.date) : '—'}</span>
          <span class="ecard-row-main">${_ecEsc(o.main)}</span>
        </div>`).join('')
      : `<div class="ecard-empty">${cfg.cardActivity === 'orders' ? 'Καμία παραγγελία καταγεγραμμένη.' : 'Καμία ανάθεση καταγεγραμμένη.'}</div>`;
  } catch (e) {
    for (const g of [actEl(), recEl()]) {
      if (g) g.innerHTML = `<div class="ecard-fail">⚠ Δεν φόρτωσε το ιστορικό.</div>`;
    }
    if (typeof logError === 'function') logError(e, 'entity card: activity');
  }
}

// ── Order History for Clients & Partners ─────────
// Two-row cell (DESIGN.md ΜΕΡΟΣ Ζ): origin above, destination below, dimmed.
// Replaces an ellipsis at 120–140px that cut location names — rule #6: the
// dispatcher phones these places, so the name is never clipped.
function _entityRouteCell(route) {
  const parts = String(route || '—').split(' → ');
  if (parts.length < 2) return parts[0];
  return `<div>${parts[0]}</div><div style="color:var(--text-dim)">→ ${parts.slice(1).join(' → ')}</div>`;
}

async function _loadEntityHistory(type, recId, name) {
  const el = document.getElementById('entity_history_' + recId);
  if (!el) return;
  try {
    let orders = [];
    if (type === 'client') {
      // Client linked in ORDERS + NAT_ORDERS tables
      const filter = `FIND("${recId}", ARRAYJOIN({Client}, ","))>0`;
      const [intl, natl] = await Promise.all([
        atGetAll(TABLES.ORDERS,     { filterByFormula: filter, fields: ['Direction','Loading Location 1','Unloading Location 1','Status','Total Pallets','Loading DateTime','Price','Delivery Performance'] }, false),
        atGetAll(TABLES.NAT_ORDERS, { filterByFormula: filter, fields: ['Direction','Pickup Location 1','Delivery Location 1','Status','Pallets','Loading DateTime','Price','Delivery Performance'] }, false),
      ]);
      orders = [
        ...intl.map(r => ({ type:'INTL', dir:r.fields['Direction']||'—', route:orderRoute(r.fields, 20)||'—', status:r.fields['Status']||'—', pals:r.fields['Total Pallets']||0, date:(r.fields['Loading DateTime']||'').substring(0,10), price:parseFloat(r.fields['Price'])||0, perf:r.fields['Delivery Performance']||'' })),
        // F1/F4 (080): a v5 national order may have no pallets yet — the facade omits the NULL key: «—», never 0
        ...natl.map(r => ({ type:'NATL', dir:r.fields['Direction']||'—', route:`${getLocationName(getLinkedId(r.fields['Pickup Location 1']))||'—'} → ${getLocationName(getLinkedId(r.fields['Delivery Location 1']))||'—'}`, status:r.fields['Status']||'—', pals:r.fields['Pallets'] != null ? r.fields['Pallets'] : '—', date:toLocalDate(r.fields['Loading DateTime']), price:parseFloat(r.fields['Price'])||0, perf:r.fields['Delivery Performance']||'' })),
      ];
      _renderClientOrders(el, orders);
      return;
    } else if (type === 'partner') {
      // Partner assignments via PARTNER_ASSIGN table (unified INTL + NAT)
      const paRecs = await paListByPartner(recId);
      _renderPartnerAssignments(el, paRecs);
      return;
    }
    orders.sort((a,b) => (b.date||'').localeCompare(a.date||''));
    if (!orders.length) {
      el.innerHTML = '<div style="color:var(--text-dim);padding:8px 0;font-size:11px">No orders found</div>';
      return;
    }
    el.innerHTML = `
      <div style="font-size:11px;color:var(--text-dim);margin-bottom:6px">${orders.length} orders</div>
      <table style="width:100%;border-collapse:collapse;font-size:11px">
        <thead><tr style="border-bottom:1px solid var(--border)">
          <th style="text-align:left;padding:4px 6px;font-size:9px;font-weight:600;letter-spacing:.5px;text-transform:uppercase;color:var(--text-dim)">Date</th>
          <th style="text-align:left;padding:4px 6px;font-size:9px;font-weight:600;letter-spacing:.5px;text-transform:uppercase;color:var(--text-dim)">Type</th>
          <th style="text-align:left;padding:4px 6px;font-size:9px;font-weight:600;letter-spacing:.5px;text-transform:uppercase;color:var(--text-dim)">Route</th>
          <th style="text-align:center;padding:4px 6px;font-size:9px;font-weight:600;letter-spacing:.5px;text-transform:uppercase;color:var(--text-dim)">Pal</th>
          <th style="text-align:left;padding:4px 6px;font-size:9px;font-weight:600;letter-spacing:.5px;text-transform:uppercase;color:var(--text-dim)">Status</th>
        </tr></thead>
        <tbody>${orders.slice(0,30).map(o => `<tr style="border-bottom:1px solid var(--border)">
          <td style="padding:4px 6px;color:var(--text-mid)">${o.date||'—'}</td>
          <td style="padding:4px 6px"><span style="font-size:9px;font-weight:700;color:${o.type==='INTL'?'var(--accent)':'var(--success)'}">${o.type}</span></td>
          <td style="padding:4px 6px;color:var(--text)">${_entityRouteCell(o.route)}</td>
          <td style="padding:4px 6px;text-align:center;color:var(--text-mid)">${o.pals}</td>
          <td style="padding:4px 6px"><span class="badge ${o.status==='Delivered'?'badge-green':o.status==='Invoiced'?'badge-blue':o.status==='Assigned'?'badge-yellow':'badge-grey'}" style="font-size:9px">${o.status}</span></td>
        </tr>`).join('')}${orders.length>30?`<tr><td colspan="5" style="padding:6px;text-align:center;color:var(--text-dim)">+${orders.length-30} more</td></tr>`:''}</tbody>
      </table>`;
  } catch(e) {
    el.innerHTML = `<div style="color:var(--danger);font-size:11px">Failed to load orders list</div>`;
    if (typeof logError === 'function') logError(e, 'entity orders table');
  }
}

// ── Partner: render PA metrics cards + assignment history ─────────
function _renderPartnerAssignments(el, paRecs) {
  // Metrics
  const total     = paRecs.length;
  const active    = paRecs.filter(r => ['Assigned','In Transit'].includes(r.fields[F.PA_STATUS]||'')).length;
  const completed = paRecs.filter(r => r.fields[F.PA_STATUS]==='Delivered').length;
  const totalSpent= paRecs.filter(r => r.fields[F.PA_STATUS]==='Delivered')
                          .reduce((s,r)=>s+(parseFloat(r.fields[F.PA_RATE])||0),0);
  const avgRate   = total ? paRecs.reduce((s,r)=>s+(parseFloat(r.fields[F.PA_RATE])||0),0)/total : 0;
  const marginVals= paRecs.map(r=>parseFloat(r.fields['Margin Percent'])).filter(n=>!isNaN(n));
  const avgMargin = marginVals.length ? marginVals.reduce((s,v)=>s+v,0)/marginVals.length : 0;
  // Revenue/Margin only where the owner lock 23/8 allows P&L (costs != 'none',
  // same gate as orders_week_view.js). Since 4/10/2026 the Worker strips these
  // labels for other roles (ledger A7 / SA-11), so a dispatcher would otherwise
  // read «€0» revenue and «Avg Margin 0.0%» — an absent field shown as a
  // measured number (facade trap #2). Hidden, not zeroed.
  const showPL = typeof can === 'function' && can('costs') !== 'none';

  const card = (label,val,color) => `
    <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:6px;padding:8px">
      <div style="font-size:9px;color:var(--text-dim);text-transform:uppercase;letter-spacing:.5px">${label}</div>
      <div style="font-size:15px;font-weight:700;color:${color||'var(--text)'};margin-top:2px">${val}</div>
    </div>`;

  const metricsHTML = `
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:12px">
      ${card('Σύνολο', total)}
      ${card('Ενεργά', active, active>0?'var(--accent)':'var(--text-dim)')}
      ${card('Completed', completed, 'var(--success)')}
      ${card('Total Spent', '€'+Math.round(totalSpent).toLocaleString())}
      ${card('Avg Rate', '€'+Math.round(avgRate).toLocaleString())}
      ${showPL ? card('Avg Margin', avgMargin.toFixed(1)+'%', avgMargin>=20?'var(--success)':avgMargin>=10?'var(--warning)':avgMargin>0?'var(--danger)':'var(--text-dim)') : ''}
    </div>`;

  if (!paRecs.length) {
    el.innerHTML = metricsHTML + '<div style="color:var(--text-dim);padding:8px 0;font-size:11px">No assignments yet</div>';
    return;
  }

  // Sort by assignment date desc
  paRecs.sort((a,b)=>(b.fields[F.PA_ASSIGN_DATE]||'').localeCompare(a.fields[F.PA_ASSIGN_DATE]||''));

  const rowsHTML = paRecs.slice(0,30).map(r => {
    const f      = r.fields;
    const date   = (f[F.PA_ASSIGN_DATE]||'').substring(0,10);
    const rate   = parseFloat(f[F.PA_RATE])||0;
    const rev    = parseFloat(f['Client Revenue'])||0;
    const margin = parseFloat(f['Margin Percent']);
    const status = f[F.PA_STATUS]||'—';
    const isOrder= Array.isArray(f[F.PA_ORDER]) && f[F.PA_ORDER].length;
    const kind   = isOrder ? 'INTL' : 'NAT';
    const kindColor = isOrder ? 'var(--accent)' : 'var(--success)';
    const marginTxt = isNaN(margin) ? '—' : margin.toFixed(1)+'%';
    const marginColor = isNaN(margin) ? 'var(--text-dim)' : margin>=20?'var(--success)':margin>=10?'var(--warning)':'var(--danger)';
    const badgeCls = status==='Delivered'?'badge-green':status==='In Transit'?'badge-blue':status==='Assigned'?'badge-yellow':'badge-grey';
    return `<tr style="border-bottom:1px solid var(--border)">
      <td style="padding:4px 6px;color:var(--text-mid)">${date||'—'}</td>
      <td style="padding:4px 6px"><span style="font-size:9px;font-weight:700;color:${kindColor}">${kind}</span></td>
      <td style="padding:4px 6px;text-align:right;color:var(--text);font-weight:600">€${rate.toFixed(0)}</td>
      ${showPL ? `<td style="padding:4px 6px;text-align:right;color:var(--text-mid)">€${rev.toFixed(0)}</td>
      <td style="padding:4px 6px;text-align:right;color:${marginColor};font-weight:600">${marginTxt}</td>` : ''}
      <td style="padding:4px 6px"><span class="badge ${badgeCls}" style="font-size:9px">${status}</span></td>
    </tr>`;
  }).join('');

  el.innerHTML = metricsHTML + `
    <div style="font-size:11px;color:var(--text-dim);margin-bottom:6px">${paRecs.length} assignments</div>
    <table style="width:100%;border-collapse:collapse;font-size:11px">
      <thead><tr style="border-bottom:1px solid var(--border)">
        <th style="text-align:left;padding:4px 6px;font-size:9px;font-weight:600;letter-spacing:.5px;text-transform:uppercase;color:var(--text-dim)">Date</th>
        <th style="text-align:left;padding:4px 6px;font-size:9px;font-weight:600;letter-spacing:.5px;text-transform:uppercase;color:var(--text-dim)">Type</th>
        <th style="text-align:right;padding:4px 6px;font-size:9px;font-weight:600;letter-spacing:.5px;text-transform:uppercase;color:var(--text-dim)">Rate</th>
        ${showPL ? `<th style="text-align:right;padding:4px 6px;font-size:9px;font-weight:600;letter-spacing:.5px;text-transform:uppercase;color:var(--text-dim)">Revenue</th>
        <th style="text-align:right;padding:4px 6px;font-size:9px;font-weight:600;letter-spacing:.5px;text-transform:uppercase;color:var(--text-dim)">Margin</th>` : ''}
        <th style="text-align:left;padding:4px 6px;font-size:9px;font-weight:600;letter-spacing:.5px;text-transform:uppercase;color:var(--text-dim)">Status</th>
      </tr></thead>
      <tbody>${rowsHTML}${paRecs.length>30?`<tr><td colspan="${showPL ? 6 : 4}" style="padding:6px;text-align:center;color:var(--text-dim)">+${paRecs.length-30} more</td></tr>`:''}</tbody>
    </table>`;
}

// ── Client: render metrics cards + order history ─────────
function _renderClientOrders(el, orders) {
  // Metrics
  const total     = orders.length;
  const active    = orders.filter(o => !['Delivered','Invoiced','Cancelled'].includes(o.status)).length;
  const delivered = orders.filter(o => ['Delivered','Invoiced'].includes(o.status));
  const revenue   = delivered.reduce((s,o)=>s+(o.price||0), 0);
  const avgValue  = delivered.length ? revenue/delivered.length : 0;
  const perfVals  = orders.filter(o => o.perf === 'On Time' || o.perf === 'Delayed');
  const onTime    = perfVals.filter(o => o.perf === 'On Time').length;
  const onTimePct = perfVals.length ? (onTime / perfVals.length * 100) : 0;

  const card = (label,val,color) => `
    <div style="background:var(--bg-card);border:1px solid var(--border);border-radius:6px;padding:8px">
      <div style="font-size:9px;color:var(--text-dim);text-transform:uppercase;letter-spacing:.5px">${label}</div>
      <div style="font-size:15px;font-weight:700;color:${color||'var(--text)'};margin-top:2px">${val}</div>
    </div>`;

  const metricsHTML = `
    <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-bottom:12px">
      ${card('Σύνολο', total)}
      ${card('Ενεργά', active, active>0?'var(--accent)':'var(--text-dim)')}
      ${card('Delivered', delivered.length, 'var(--success)')}
      ${card('Revenue', '€'+Math.round(revenue).toLocaleString())}
      ${card('Avg Value', '€'+Math.round(avgValue).toLocaleString())}
      ${card('On-Time', perfVals.length ? onTimePct.toFixed(0)+'%' : '—',
        !perfVals.length ? 'var(--text-dim)' : onTimePct>=90?'var(--success)':onTimePct>=75?'var(--warning)':'var(--danger)')}
    </div>`;

  if (!orders.length) {
    el.innerHTML = metricsHTML + '<div style="color:var(--text-dim);padding:8px 0;font-size:11px">No orders yet</div>';
    return;
  }

  // Sort by date desc
  orders.sort((a,b) => (b.date||'').localeCompare(a.date||''));

  const rowsHTML = orders.slice(0,30).map(o => {
    const kindColor = o.type==='INTL' ? 'var(--accent)' : 'var(--success)';
    const badgeCls  = o.status==='Delivered'?'badge-green':o.status==='Invoiced'?'badge-blue':o.status==='Assigned'?'badge-yellow':o.status==='In Transit'?'badge-blue':'badge-grey';
    return `<tr style="border-bottom:1px solid var(--border)">
      <td style="padding:4px 6px;color:var(--text-mid)">${o.date||'—'}</td>
      <td style="padding:4px 6px"><span style="font-size:9px;font-weight:700;color:${kindColor}">${o.type}</span></td>
      <td style="padding:4px 6px;color:var(--text)">${_entityRouteCell(o.route)}</td>
      <td style="padding:4px 6px;text-align:center;color:var(--text-mid)">${o.pals}</td>
      <td style="padding:4px 6px;text-align:right;color:var(--text);font-weight:600">${o.price?'€'+Math.round(o.price):'—'}</td>
      <td style="padding:4px 6px"><span class="badge ${badgeCls}" style="font-size:9px">${o.status}</span></td>
    </tr>`;
  }).join('');

  el.innerHTML = metricsHTML + `
    <div style="font-size:11px;color:var(--text-dim);margin-bottom:6px">${orders.length} orders</div>
    <table style="width:100%;border-collapse:collapse;font-size:11px">
      <thead><tr style="border-bottom:1px solid var(--border)">
        <th style="text-align:left;padding:4px 6px;font-size:9px;font-weight:600;letter-spacing:.5px;text-transform:uppercase;color:var(--text-dim)">Date</th>
        <th style="text-align:left;padding:4px 6px;font-size:9px;font-weight:600;letter-spacing:.5px;text-transform:uppercase;color:var(--text-dim)">Type</th>
        <th style="text-align:left;padding:4px 6px;font-size:9px;font-weight:600;letter-spacing:.5px;text-transform:uppercase;color:var(--text-dim)">Route</th>
        <th style="text-align:center;padding:4px 6px;font-size:9px;font-weight:600;letter-spacing:.5px;text-transform:uppercase;color:var(--text-dim)">Pal</th>
        <th style="text-align:right;padding:4px 6px;font-size:9px;font-weight:600;letter-spacing:.5px;text-transform:uppercase;color:var(--text-dim)">Price</th>
        <th style="text-align:left;padding:4px 6px;font-size:9px;font-weight:600;letter-spacing:.5px;text-transform:uppercase;color:var(--text-dim)">Status</th>
      </tr></thead>
      <tbody>${rowsHTML}${orders.length>30?`<tr><td colspan="6" style="padding:6px;text-align:center;color:var(--text-dim)">+${orders.length-30} more</td></tr>`:''}</tbody>
    </table>`;
}

async function toggleActive(entityKey, recId, newVal) {
  await atPatch(ENTITY_CONFIG[entityKey].tableId, recId, { 'Active': newVal });
  invalidateCache(ENTITY_CONFIG[entityKey].tableId);
  await renderEntity(entityKey);
  toast(newVal ? 'Marked as Active' : 'Marked as Inactive');
}

// ── Create / Edit Modal ───────────────────────────
// One answer to «may this role create here» for every screen that offers a create
// (the entity page, and the national «Ανάθεση» driver list): 'full' on the section,
// or the role named in cfg.createRoles (drivers: dispatcher, owner 25/11).
function canCreateEntity(entityKey) {
  const cfg = ENTITY_CONFIG[entityKey];
  if (!cfg) return false;
  return can(cfg.perm) === 'full' || (cfg.createRoles || []).includes(ROLE);
}

// A driver created by name + type from another screen (the national «Ανάθεση», owner 25/11). The write stays
// here, with the master-data pages: the v5 modules never write through the facade (tests/wn5-versions.test.js).
// Same fields and same catalogue refresh as saveEntityRecord (F62): Full Name + Type, both in the Worker's DRIVERS
// map. Returns the created record ({id: legacy id, fields}); throws on a refusal or offline (never a fake id).
async function createDriverQuick(name, type) {
  if (!canCreateEntity('drivers')) throw new Error('Ο ρόλος σας δεν δημιουργεί οδηγούς');
  if (type !== 'Internal' && type !== 'External') throw new Error('Λείπει ο τύπος του οδηγού');
  // offline atCreate QUEUES the POST and sends it on reconnect: the form would say «not written» while the driver
  // arrives later, and a retry would queue a duplicate (code review xhigh). Refused here, nothing queued.
  if (typeof _isOnline === 'function' && !_isOnline()) throw new Error('δεν υπάρχει σύνδεση — δοκίμασε ξανά όταν επανέλθει');
  // noUndo: the assignment saved next goes through /plan (no undo entry), so the toolbar Undo would still point at
  // this create and soft-delete the driver now on the trip (owner) or 403 (dispatcher) (code review xhigh)
  const rec = await atCreate(TABLES.DRIVERS, { 'Full Name': name, Type: type }, { noUndo: true });
  if (!rec || !rec.id || rec._offline) throw new Error('Ο οδηγός δεν γράφτηκε — δεν υπάρχει σύνδεση');
  invalidateCache(TABLES.DRIVERS);
  if (typeof PlanIds !== 'undefined' && typeof PlanIds.stale === 'function') PlanIds.stale();
  return rec;
}

function openEntityCreate(entityKey) {
  buildEntityModal(entityKey, null, {});
}

// T208 (ValueDriven 27/11/2026): what the edit form SHOWED, kept when it opens, so the save compares with
// that and not with a list that may have been read again since. See saveEntityRecord.
let _entitySeen = null;

function openEntityEdit(entityKey, recId) {
  const st  = _entityState[entityKey];
  const rec = st.records.find(r => r.id === recId);
  if (!rec) return;
  _entitySeen = { entityKey, recId, fields: JSON.parse(JSON.stringify(rec.fields || {})) };
  buildEntityModal(entityKey, recId, rec.fields);
}

function buildEntityModal(entityKey, recId, fields) {
  const cfg    = ENTITY_CONFIG[entityKey];
  const isEdit = !!recId;
  const isV2   = !!cfg.v2;
  let bodyHTML = '<div class="form-grid cols-1" style="gap:0">';

  for (const sec of cfg.formFields) {
    // sec.section, not sec.title: every ENTITY_CONFIG formFields entry keys
    // its heading as `section`, and this line read `title` — so every modal
    // of all six entities rendered «undefined» headings in production.
    // Caught 29/8 by the form probe; nobody had reported it.
    const secLabel = sec.section || sec.title || '';
    // Empty label = a 3-column continuation row under the PREVIOUS heading
    // (clients-form 120:395: ΣΤΟΙΧΕΙΑ ΕΤΑΙΡΕΙΑΣ is one 2-col row then one
    // 3-col row — a second heading here would just repeat the same word).
    // The grid still gets the heading's top margin so the two rows read as
    // one section instead of colliding.
    bodyHTML += secLabel
      ? `<div style="margin-bottom:4px;margin-top:16px"><div class="detail-section-title">${secLabel}</div></div>`
      : '';
    bodyHTML += `<div class="form-grid${sec.cols === 3 ? ' cols-3' : ''}"${secLabel ? '' : ' style="margin-top:16px"'}>`;
    for (const field of sec.fields) {
      // Every stored value is escaped into the markup: a « " » in a name cut the value off, and the save then
      // wrote the cut value back (T208 review, 27/11: 42 active clients have one).
      const val = fields[field.f] ?? '';
      let input = '';
      if (field.type === 'textarea') {
        input = `<textarea class="form-textarea" id="ef_${field.f.replace(/\s/g,'_')}" rows="3">${_ecEsc(val)}</textarea>`;
      } else if (field.type === 'select') {
        const opts = Array.isArray(field.options)
          ? field.options.map(o => typeof o === 'string'
              ? `<option value="${o}" ${val===o?'selected':''}>${o}</option>`
              : `<option value="${o.val}" ${val===o.val?'selected':''}>${o.label}</option>`).join('')
          : '';
        input = `<select class="form-select" id="ef_${field.f.replace(/\s/g,'_')}">
          <option value="">${isV2 ? '— Επιλογή —' : '— Select —'}</option>${opts}</select>`;
      } else if (field.type === 'date') {
        const dv = val ? val.split('T')[0] : '';
        input = `<input class="form-input" type="date" id="ef_${field.f.replace(/\s/g,'_')}" value="${_ecEsc(dv)}" oninput="this.nextElementSibling.textContent=dateReadout(this.value)">`
              + `<div class="ef-hint form-date-readout">${dateReadout(dv)}</div>`;
      } else if (field.type === 'number') {
        // No «0» placeholder on dead fields: a grey 0 in a disabled box reads
        // as a stored zero — exactly what rule #3 forbids.
        input = `<input class="form-input" type="number" id="ef_${field.f.replace(/\s/g,'_')}" value="${_ecEsc(val)}"${field.disabled ? '' : ' placeholder="0"'}>`;
      } else if (field.type === 'email') {
        input = `<input class="form-input" type="email" id="ef_${field.f.replace(/\s/g,'_')}" value="${_ecEsc(val)}" placeholder="email@example.com">`;
      } else if (field.type === 'country') {
        // One list everywhere (owner 5/9): the option VALUES are ISO codes,
        // the visible names are Greek. A legacy spelling the list cannot
        // resolve stays selected as "… (άγνωστη γραφή)" instead of being
        // silently swapped for a guess (K3) — see core/countries.js.
        input = `<select class="form-input" id="ef_${field.f.replace(/\s/g,'_')}">${countryOptionsHtml(val)}</select>`;
      } else if (field.type === 'list') {
        // text[] column shown as one comma-separated line (see saveEntityRecord).
        const shown = Array.isArray(val) ? val.join(', ') : val;
        input = `<input class="form-input" type="text" id="ef_${field.f.replace(/\s/g,'_')}" value="${_ecEsc(shown)}" placeholder="${field.label}">`;
      } else {
        input = `<input class="form-input" type="text" id="ef_${field.f.replace(/\s/g,'_')}" value="${_ecEsc(val)}" placeholder="${field.label}${field.req?' *':''}">`;
      }
      // Dead fields (plan §2.1): disabled with the reason spelled out — the
      // facade would accept the value, discard it, and toast success.
      if (field.disabled) {
        input = input.replace('<input ', '<input disabled ')
                     .replace('<select ', '<select disabled ')
                     .replace('<textarea ', '<textarea disabled ');
      }
      // v2: a message slot under every field — inline errors instead of the
      // old alert(); «Προαιρετικό» hint on non-required textareas (mock).
      const errSlot = isV2 ? `${field.disabled && field.disabledReason
          ? `<div class="ef-hint">${field.disabledReason}</div>` : ''
        }<div class="ef-err" id="eferr_ef_${field.f.replace(/\s/g,'_')}"></div>${
        field.hint ? `<div class="ef-hint">${field.hint}</div>` : ''}${
        field.type === 'textarea' && !field.req ? '<div class="ef-hint">Προαιρετικό</div>' : ''}` : '';
      bodyHTML += `<div class="form-field ${field.type==='textarea'?'span-2':''}">
        <label class="form-label">${field.label}${field.req?' *':''}</label>
        ${input}${errSlot}
      </div>`;
    }
    bodyHTML += '</div>';
  }
  bodyHTML += '</div>';

  const footerHTML = isV2 ? `
    <span class="ef-footnote" id="ef_note_${entityKey}" style="visibility:hidden">Τα πεδία με σφάλμα εμποδίζουν την αποθήκευση</span>
    <button class="btn btn-ghost" onclick="closeModal()">Ακύρωση</button>
    <button class="btn btn-primary" id="ef_save_${entityKey}" onclick="saveEntityRecord('${entityKey}','${recId||''}')">
      ${isEdit ? 'Αποθήκευση' : 'Δημιουργία'}
    </button>` : `
    <button class="btn btn-ghost" onclick="closeModal()">Cancel</button>
    <button class="btn btn-success" onclick="saveEntityRecord('${entityKey}','${recId||''}')">
      ${isEdit ? 'Save Changes' : 'Create'}
    </button>`;

  // v2 titles come whole from config — genitive/nominative do not compose
  // from one noun («Νέο φορτηγού» is broken Greek). The record's primary
  // field goes to openModal as its own `chip` argument (Figma clients-form
  // 120:395: an accent-coloured span, no dash) instead of being concatenated
  // into the title string — that used to render as plain black text via
  // textContent, losing the colour distinction entirely.
  const primaryF = (cfg.columns.find(c => c.primary) || {}).field;
  const chip = isEdit && primaryF && fields[primaryF] ? fields[primaryF] : '';
  const title = isV2
    ? `${isEdit ? ((cfg.formTitles || [])[1] || 'Επεξεργασία') : ((cfg.formTitles || [])[0] || 'Νέα εγγραφή')}`
    : `${isEdit ? 'Edit' : 'New'} ${cfg.labelSingle}`;
  openModal(title, bodyHTML, footerHTML, chip);

  if (isV2) {
    // One delegated listener re-validates as the user types, so the message
    // (and the disabled save) clears the moment the value becomes valid.
    document.getElementById('modalBody').addEventListener('input', () => entityRevalidate(entityKey));
  }
}

// v2 inline validation. Live pass (submit=false) runs only the cfg.validators
// rules — an empty required field is not an error while the user is still
// filling the form. The submit pass adds the required check. Returns true
// when the form may be saved.
function entityRevalidate(entityKey, submit = false) {
  const cfg = ENTITY_CONFIG[entityKey];
  if (!cfg.v2) return true;
  const rules = cfg.validators || {};
  let errors = 0;
  for (const sec of cfg.formFields) {
    for (const field of sec.fields) {
      if (field.disabled) continue;
      const id = 'ef_' + field.f.replace(/\s/g, '_');
      const el = document.getElementById(id);
      if (!el) continue;
      const v = el.value.trim();
      let msg = '';
      if (submit && field.req && !v) msg = `Το πεδίο «${field.label}» είναι υποχρεωτικό`;
      else if (rules[field.f]) msg = rules[field.f](v) || '';
      el.classList.toggle('error', !!msg);
      const errEl = document.getElementById('eferr_' + id);
      if (errEl) errEl.textContent = msg;
      if (msg) errors++;
    }
  }
  const save = document.getElementById('ef_save_' + entityKey);
  const note = document.getElementById('ef_note_' + entityKey);
  if (save) save.disabled = errors > 0;
  if (note) note.style.visibility = errors ? 'visible' : 'hidden';
  return errors === 0;
}

async function saveEntityRecord(entityKey, recId) {
  const cfg    = ENTITY_CONFIG[entityKey];

  // v2: the full pass (validators + required) paints the messages inline and
  // blocks the save — no alert() (mock truck-form: field errors block saving).
  if (cfg.v2 && !entityRevalidate(entityKey, true)) return;

  // Edit: a field the user EMPTIED must reach the table as null. `if (!val)
  // continue` skipped it, the PATCH carried the other fields, the Worker
  // answered 200 and the toast said «ενημερώθηκε» while the old value stayed
  // in the column — a silent drop on every entity (audit 15/9). Only fields
  // that HAD a value are nulled, so audit_log shows real changes only.
  // fieldsToColumns keeps null (`if (column) row[column] = value`) and
  // PostgREST writes it — worker/src/index.js handleFacadeUpdate, read 15/9.
  const seen = _entitySeen && _entitySeen.entityKey === entityKey && _entitySeen.recId === recId ? _entitySeen.fields : null;
  const orig = recId ? seen || (((_entityState[entityKey] || {}).records || []).find(r => r.id === recId) || {}).fields || {} : {};
  const hadValue = v => v != null && v !== '' && !(Array.isArray(v) && !v.length);
  const fields = {};
  for (const sec of cfg.formFields) {
    for (const field of sec.fields) {
      if (field.disabled) continue;   // dead field: never sent, never lied about
      const id = 'ef_' + field.f.replace(/\s/g, '_');
      const el = document.getElementById(id);
      if (!el) continue;
      let val = el.value.trim();
      if (!val) {
        if (recId && hadValue(orig[field.f])) fields[field.f] = null;
        continue;
      }
      if (field.type === 'number') val = parseFloat(val);
      // list: comma-separated on screen, text[] in the table (workshops.aliases)
      // — a plain string there is a «malformed array literal» 500, not a save.
      if (field.type === 'list') val = val.split(/[,;\n]/).map(x => x.trim()).filter(Boolean);
      fields[field.f] = val;
    }
  }

  if (!cfg.v2) {
    const reqField = cfg.formFields.flatMap(s => s.fields).find(f => f.req);
    if (reqField && !fields[reqField.f]) {
      alert(`Field "${reqField.label}" is required`);
      return;
    }
  }

  // T208: an edit sends only the fields the user changed, with `_expect` = what the form showed for them. The whole
  // form used to go back, so a field someone else changed meanwhile was silently put back to the old value, and two
  // edits of one field were last-write-wins. Now an untouched field is never written, and a field someone else
  // changed answers 409 with nothing written (Worker «_expect», §g.2). Same comparator as the Worker (WI4.sameValue,
  // shared vectors). List fields hold arrays the check cannot read (Worker 400), so they are written unchecked;
  // the Worker takes at most 12 labels, so a 13th change is written unchecked too.
  let expect;
  if (recId) {
    const sameValue = typeof WI4 !== 'undefined' && WI4 && WI4.sameValue;
    if (sameValue) {
      // A text input drops line breaks from what it shows (31 client addresses hold one), so an untouched field is
      // compared the way the input shows it; otherwise every save wrote the address back with its lines run together.
      const shown = v => (typeof v === 'string' ? v.replace(/[\r\n]+/g, '') : v);
      for (const k of Object.keys(fields)) if (sameValue(fields[k], orig[k], k) || sameValue(shown(fields[k]), shown(orig[k]), k)) delete fields[k];
      if (!Object.keys(fields).length) {
        closeModal();
        toast(cfg.v2 ? 'Δεν άλλαξε τίποτα' : 'Nothing changed');
        return;
      }
      const listLabels = new Set(cfg.formFields.flatMap(s => s.fields).filter(f => f.type === 'list').map(f => f.f));
      const checked = Object.keys(fields).filter(k => !listLabels.has(k)).slice(0, 12);
      if (checked.length) {
        expect = {};
        for (const k of checked) expect[k] = orig[k] === undefined ? null : orig[k];
      }
    } else if (typeof logError === 'function') {
      // wi4-logic.js not loaded: the save goes out as it always did, and says so once.
      logError(new Error('WI4.sameValue missing: entity edit sent whole, no _expect'), 'saveEntityRecord ' + entityKey);
    }
  }

  const btn = document.activeElement;
  if (btn) { btn.textContent = cfg.v2 ? 'Αποθήκευση…' : 'Saving...'; btn.disabled = true; }

  try {
    if (recId) {
      const res = await atSafePatch(cfg.tableId, recId, fields, expect ? { expect } : undefined);
      if (res && res.conflict) {
        // Nothing was written. The form stays open so the user can copy what they typed; the list is read again,
        // so the next opening shows what is there now.
        if (btn) { btn.textContent = cfg.v2 ? 'Αποθήκευση' : 'Save'; btn.disabled = false; }
        const label = f => ((cfg.formFields.flatMap(s => s.fields).find(x => x.f === f) || {}).label) || f;
        const now = (res.fields || []).map(f => {
          const v = (res.current || {})[f];
          // A link answers with a record id, which means nothing to the user: name the field only.
          if (Array.isArray(v) || /^rec[A-Za-z0-9]{6,}$/.test(String(v))) return label(f);
          return `${label(f)}: ${v == null || v === '' ? 'κενό' : '«' + v + '»'}`;
        }).join(', ');
        const who = res.by === 'auto' ? 'η εγγραφή άλλαξε αυτόματα' : 'άλλος χρήστης άλλαξε την εγγραφή';
        showErrorToast(`Δεν αποθηκεύτηκε τίποτα: ${who} από τότε που την άνοιξες${now ? ' (τώρα ' + now + ')' : ''}. Κλείσε τη φόρμα, άνοιξέ την ξανά και ξανακάνε την αλλαγή σου.`, 'warn', 15000);
        invalidateCache(cfg.tableId);
        renderEntity(entityKey).catch(e => { if (typeof logError === 'function') logError(e, 'entity reload after conflict'); });
        return;
      }
    } else {
      // a role that may create but not delete (dispatcher on drivers, owner 25/11) gets no Undo: its undo is a
      // DELETE the Worker refuses (code review xhigh)
      await atCreate(cfg.tableId, fields, can(cfg.perm) === 'full' ? undefined : { noUndo: true });
      // F62: a client (or partner, truck, trailer, driver) created here is not in the v5 catalogue (/plan/lookups)
      // read before it, so the national forms would offer it and then refuse its save (ids_missing) until a reload.
      // Same mechanism as a new place (F52, fhLocationSaved): the next opening of a form reads the catalogue again.
      // Not for an edit: a rename keeps the number the catalogue already holds.
      if ([TABLES.CLIENTS, TABLES.PARTNERS, TABLES.TRUCKS, TABLES.TRAILERS, TABLES.DRIVERS].includes(cfg.tableId)
        && typeof PlanIds !== 'undefined' && typeof PlanIds.stale === 'function') PlanIds.stale();
    }
    invalidateCache(cfg.tableId);
    closeModal();
    toast(cfg.v2 ? (recId ? 'Η εγγραφή ενημερώθηκε' : 'Η εγγραφή δημιουργήθηκε')
                 : (recId ? 'Record updated' : 'Record created'));
    await renderEntity(entityKey);
  } catch(e) {
    if (btn) { btn.textContent = cfg.v2 ? 'Αποθήκευση' : 'Save'; btn.disabled = false; }
    reportError('Σφάλμα αποθήκευσης εγγραφής', e);
  }
}
