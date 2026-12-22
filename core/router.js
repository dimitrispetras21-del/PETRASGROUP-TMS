// ═══════════════════════════════════════════════
// CORE — ROUTER & SIDEBAR
// ═══════════════════════════════════════════════

// Δ6 (3/9/2026): τα labels είναι ΕΛΛΗΝΙΚΑ και ταυτίζονται με τον τίτλο που
// γράφει η ίδια η σελίδα — μέχρι σήμερα 41 από 43 ήταν αγγλικά πάνω από
// ελληνικό περιεχόμενο, και μέσα στην ΙΔΙΑ ομάδα συνυπήρχαν «Επισκόπηση
// Στόλου» με «Work Orders»/«Expiry Alerts»/«Service Records». Η ίδια οθόνη
// λεγόταν τρεις φορές αλλιώς: μενού, breadcrumb, τίτλος.
// ΠΗΓΗ κάθε ονόματος — ο τίτλος που ήδη ζωγραφίζει ο κώδικας:
//   entity.js titleV2 (Πελάτες/Συνεργάτες/Οδηγοί/Φορτηγά/Ρυμούλκες/Συνεργεία),
//   maintenance.js .mnt-title (Εντολές Εργασίας/Λήξεις Εγγράφων/Ιστορικό
//   Service/Ιστορικό Φορτηγών/Ιστορικό Ρυμουλκών), locations.js .ev2-title
//   (Τοποθεσίες), orders_*.js .page-title (Διεθνείς/Εθνικές Παραγγελίες),
//   daily_ops.js (Ημερήσιο Πλάνο), daily_ramp (Πίνακας Ράμπας), invoicing.js
//   (Τιμολόγηση), pallet_ledger.js (Ισοζύγιο Παλετών), performance.js (Η
//   Απόδοσή μου), audit_trail.js (Ιστορικό Ενεργειών), metrics_audit.js
//   (Έλεγχος Μετρήσεων), router.js showComingSoon (Μισθοδοσία Οδηγών,
//   Ρυθμίσεις).
// ΕΞΑΙΡΕΣΗ: «TRIP PnL» μένει ως έχει — είναι ο όρος του owner και ο τίτλος
// που γράφει το modules/costs.js. Μετάφρασή του θα δημιουργούσε τέταρτο όνομα.
// ΤΑ SECTIONS επίσης: το breadcrumb του navigate() συνθέτει «section / label».
const NAV = [
  { section: 'Σχεδιασμός', perm: 'planning', items: [
    { id: 'dashboard',      label: 'Πίνακας Ελέγχου',     icon: 'layout_grid' },
    { id: 'weekly_intl',    label: 'Εβδομαδιαίο Διεθνών', icon: 'globe' },
    { id: 'weekly_natl',    label: 'Εβδομαδιαίο Εθνικών', icon: 'home' },
    // «Εθνικές Παραλαβές» (weekly_pickups) removed 4/10/2026: it was an iframe
    // of petras-assign/national_consolidation.html — HTTP 401 inside the app at
    // the 4/8 audit, 404 since at least 3/9 (curl re-checked 4/10): a menu
    // entry that opened nothing. A stale #weekly_pickups / tms_page now lands
    // in navigate()'s default case («Άγνωστη σελίδα … καταργήθηκε»), like any
    // unknown route. If the page is rebuilt it comes back as a real module
    // here, not as an iframe.
  ]},
  { section: 'Ημερήσια Λειτουργία', perm: 'planning', items: [
    { id: 'daily_ops',      label: 'Ημερήσιο Πλάνο',      icon: 'list_checks' },
    { id: 'daily_ramp',     label: 'Πίνακας Ράμπας',      icon: 'activity' },
  ]},
  // Owner 28/9/2026: international + national orders, invoicing, the weekly
  // overview and «Χωρίς τιμή» are ONE page (modules/orders_hub.js). The old
  // ids orders_intl / orders_natl / invoicing are aliases — see _ORDERS_ALIAS.
  { section: 'Παραγγελίες', perm: 'orders', items: [
    { id: 'orders',      label: 'Παραγγελίες',          icon: 'file_text' },
    { id: 'locations',   label: 'Τοποθεσίες',           icon: 'map_pin' },
  ]},
  { section: 'Πελάτες & Συνεργάτες', perm: 'clients', items: [
    { id: 'clients',  label: 'Πελάτες',    icon: 'building' },
    { id: 'partners', label: 'Συνεργάτες', icon: 'users' },
  ]},
  { section: 'Οδηγοί', perm: 'drivers', items: [
    { id: 'drivers', label: 'Οδηγοί',             icon: 'user' },
    // The section is «Οδηγοί» (drivers:view for dispatcher), but this page is
    // money (costs) — same gate as navigate()/renderPayroll(). Without its own
    // perm key it would inherit the section's 'drivers' and show to dispatcher.
    { id: 'payroll', label: 'Μισθοδοσία Οδηγών',  icon: 'coins', perm: 'costs' },
  ]},
  { section: 'Συντήρηση', perm: 'maintenance', items: [
    { id: 'maint_dash',   label: 'Επισκόπηση Στόλου', icon: 'layout_grid' },
    { id: 'maint_req',    label: 'Εντολές Εργασίας',  icon: 'list_checks' },
    { id: 'maint_expiry', label: 'Λήξεις Εγγράφων',   icon: 'alert_triangle' },
    { id: 'maint_svc',    label: 'Ιστορικό Service',  icon: 'tool' },
  ]},
  { section: 'Στόλος', perm: 'maintenance', items: [
    { id: 'trucks',         label: 'Φορτηγά',            icon: 'truck' },
    { id: 'trailers',       label: 'Ρυμούλκες',          icon: 'truck' },
    { id: 'workshops',      label: 'Συνεργεία',          icon: 'tool' },
    { id: 'maint_trucks',   label: 'Ιστορικό Φορτηγών',  icon: 'clock' },
    { id: 'maint_trailers', label: 'Ιστορικό Ρυμουλκών', icon: 'clock' },
  ]},
  { section: 'Οικονομικά', perm: 'orders', items: [
    { id: 'pallet_ledger', label: 'Ισοζύγιο Παλετών', icon: 'package' },
    // Same gate as Μισθοδοσία Οδηγών (spec 2026-09-07 §3): perm 'costs', not
    // the section's 'orders' — accountant (full) and owner (full) write,
    // management (view) reads, dispatcher (none) never sees it.
    { id: 'expenses',      label: 'Έξοδα Δρομολογίων', icon: 'coins', perm: 'costs' },
    { id: 'costs',         label: 'TRIP PnL',         icon: 'coins', role: 'owner' },
  ]},
  { section: 'Ανάλυση', perm: 'ceo_dashboard', items: [
    { id: 'ceo_dashboard', label: 'Πίνακας Διοίκησης', icon: 'award' },
    // perm:'performance' (13/9): the section gate is ceo_dashboard (none for
    // dispatcher) — without its own key the page config.js grants as
    // performance:'view' was unreachable for the role it is meant for.
    { id: 'performance',   label: 'Η Απόδοσή μου',     icon: 'trending_up', perm: 'performance' },
  ]},
  { section: 'Διαχείριση', perm: 'settings', items: [
    { id: 'settings',      label: 'Ρυθμίσεις',           icon: 'settings' },
    // role:'owner' (13/9): navigate() already refuses non-owners for both of
    // these; without the flag the item showed for management and dead-ended.
    { id: 'metrics_audit', label: 'Έλεγχος Μετρήσεων',   icon: 'bar_chart', role: 'owner' },
    { id: 'trash',         label: 'Κάδος',               icon: 'trash' },
    { id: 'error_log',     label: 'Καταγραφή Σφαλμάτων', icon: 'alert_triangle', role: 'owner' },
    // Distinct from Metrics Audit (data-consistency checks) and Error Log (JS
    // errors): this is who-changed-what, read from the server-side trail.
    { id: 'audit_trail',   label: 'Ιστορικό Ενεργειών',  icon: 'clock' },
    // Every role has a bell, so every role gets the page (Nick 14/10). perm:
    // 'planning' because it is the one section every role holds (config.js
    // PERMS); without an item perm the group's 'settings' would hide it from
    // dispatcher, accountant and warehouse. The page shows only the user's own alerts.
    { id: 'notifications', label: 'Ειδοποιήσεις',        icon: 'bell', perm: 'planning' },
  ]},
];

// Lucide icon helper — pulls SVGs from core/icons.js (single source of truth)
function _navIcon(name) {
  if (typeof icon === 'function') return icon(name, 16);
  return ''; // fallback if icons.js not loaded
}

// Per-group collapsed state persistence
function _navGroupKey(gi) { return `tms_nav_grp_${gi}_collapsed`; }
function _navGroupIsCollapsed(gi) {
  // SH-8: the comment always promised «first group open, rest collapsed» but
  // the code returned false for everyone — 10 open groups, 32 items, on every
  // first visit. The code now does what the comment says. Users who have
  // toggled groups keep their stored choices untouched.
  const stored = localStorage.getItem(_navGroupKey(gi));
  if (stored === null) return gi !== 0;
  return stored === '1';
}
function _navGroupSetCollapsed(gi, collapsed) {
  localStorage.setItem(_navGroupKey(gi), collapsed ? '1' : '0');
}

// ── Sidebar ───────────────────────────────────────
function renderNav() {
  const nav = document.getElementById('sidebarNav');
  let html = '';

  // ⌘K quick-jump button at the top
  if (typeof openCommandPalette === 'function') {
    html += '<button class="sidebar-cmdk" onclick="openCommandPalette()" title="Quick jump (⌘K)">'
          + (typeof icon === 'function' ? icon('search', 14) : '')
          + '<span class="sidebar-cmdk-label">Quick jump…</span>'
          + '<kbd>⌘K</kbd>'
          + '</button>';
  }

  NAV.forEach((group, gi) => {
    // 13/9: a section whose own perm is 'none' still shows an item that
    // carries its OWN perm the role does have (Ανάλυση is ceo_dashboard:none
    // for dispatcher, but «Η Απόδοσή μου» is performance:view) — the empty-
    // section check below hides the header when nothing survives.
    if (can(group.perm) === 'none' && !group.items.some(i => i.perm && can(i.perm) !== 'none')) return;
    // Build items first so a section that ends up with zero visible items
    // after per-item gating (role or perm) skips its header too — e.g. if a
    // future section held only an owner-only item, a dispatcher must not see
    // an empty section title with nothing underneath.
    let itemsHtml = '';
    for (const item of group.items) {
      // Per-item role gate (e.g. TRIP PnL: owner-only — spec §10.2.11)
      if (item.role && typeof ROLE !== 'undefined' && ROLE !== item.role) continue;
      // Per-item perm gate (e.g. Μισθοδοσία Οδηγών: perm 'costs', not the
      // section's 'drivers' — see the item's own comment above in NAV).
      if (item.perm && can(item.perm) === 'none') continue;
      // An item without its own perm inherits the section's (13/9).
      if (!item.perm && can(group.perm) === 'none') continue;
      // A real <a href> (Παντελής 15/9): the browser's own right-click «open
      // in new tab» / middle-click work, and the hash it carries is what
      // init() reads. Left click stays in-app (preventDefault → navigate).
      // .nav-item already sets colour and text-decoration in style.css, so
      // the anchor renders exactly like the old div. Enter activates a link
      // natively; only Space still needs the keydown.
      itemsHtml += '<a class="nav-item" href="app.html#' + item.id + '" data-tooltip="' + item.label
            + '" onclick="event.preventDefault();navigate(\'' + item.id + '\')"'
            + ' onkeydown="if(event.key===\' \'){event.preventDefault();navigate(\'' + item.id + '\')}"'
            + ' id="nav_' + item.id + '">'
            + '<div class="nav-icon">' + _navIcon(item.icon) + '</div>'
            + '<span class="nav-label">' + item.label + '</span>'
            // PR-1/CO-4: unbuilt pages get a pill, not "(soon)" baked into the
            // label — one convention, visually distinct from working entries.
            + (item.soon ? '<span style="font-size:9px;color:var(--text-dim);border:1px solid var(--border-mid);border-radius:8px;padding:1px 6px;margin-left:6px;flex-shrink:0">σύντομα</span>' : '')
            + '</a>';
    }
    if (!itemsHtml) return;
    // The group of the CURRENT page always renders open — a collapsed default
    // must never hide where the user actually is.
    const hasActive = group.items.some(it => it.id === currentPage);
    const collapsed = !hasActive && _navGroupIsCollapsed(gi);
    const sid = 'navgrp_' + gi;
    html += '<div class="nav-section' + (collapsed ? ' collapsed-section' : '') + '" onclick="toggleNavSection(this,\'' + sid + '\',' + gi + ')">'
          + '<span>' + group.section + '</span>'
          + '<span class="chevron">' + _navIcon('chevron_down') + '</span>'
          + '</div>';
    html += '<div class="nav-group-items' + (collapsed ? ' collapsed-items' : '') + '" id="' + sid + '">' + itemsHtml + '</div>';
  });
  nav.innerHTML = html;

  // Re-apply active state after re-render so the highlighted nav item
  // matches currentPage (otherwise the first render loses active state
  // and navigating before re-render leaves stale highlighting).
  if (currentPage) {
    const navEl = document.getElementById('nav_' + currentPage);
    if (navEl) navEl.classList.add('active');
  }
}

function toggleNavSection(el, groupId, gi) {
  const items = document.getElementById(groupId);
  const isCollapsed = el.classList.toggle('collapsed-section');
  items.classList.toggle('collapsed-items', isCollapsed);
  if (typeof gi === 'number') _navGroupSetCollapsed(gi, isCollapsed);
}

function toggleSidebar() {
  const sb   = document.getElementById('sidebar');
  const icon = document.getElementById('toggleIcon');
  sb.classList.toggle('collapsed');
  const isCollapsed = sb.classList.contains('collapsed');
  icon.textContent = isCollapsed ? '▶' : '◀';
  localStorage.setItem('tms_sidebar_collapsed', isCollapsed ? 'true' : 'false');
}

// Mobile off-canvas drawer — toggled by hamburger in topbar.
// Adds/removes 'mobile-nav-open' class on body to drive CSS slide-in animation.
function toggleMobileNav() {
  const open = document.body.classList.toggle('mobile-nav-open');
  const btn = document.querySelector('.mobile-nav-toggle');
  if (btn) btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  // Lock body scroll when drawer open
  document.body.style.overflow = open ? 'hidden' : '';
}
function closeMobileNav() {
  if (!document.body.classList.contains('mobile-nav-open')) return;
  document.body.classList.remove('mobile-nav-open');
  const btn = document.querySelector('.mobile-nav-toggle');
  if (btn) btn.setAttribute('aria-expanded', 'false');
  document.body.style.overflow = '';
}
// Expose for inline onclick handlers
if (typeof window !== 'undefined') {
  window.toggleMobileNav = toggleMobileNav;
  window.closeMobileNav = closeMobileNav;
}

function restoreSidebar() {
  // One-time migration: clear stale collapsed flag from before the
  // navigate-auto-collapse fix, so users don't stay stuck closed forever.
  if (!localStorage.getItem('tms_sidebar_v2_migrated')) {
    localStorage.removeItem('tms_sidebar_collapsed');
    localStorage.setItem('tms_sidebar_v2_migrated', '1');
    return;
  }
  // Honor user's explicit toggle preference if set
  if (localStorage.getItem('tms_sidebar_collapsed') === 'true') {
    const sb = document.getElementById('sidebar');
    const icon = document.getElementById('toggleIcon');
    if (sb) sb.classList.add('collapsed');
    if (icon) icon.textContent = '▶';
  }
}

// ── Router ────────────────────────────────────────
let currentPage = '';

/**
 * Navigate to a page by ID. Updates sidebar highlight, topbar breadcrumb,
 * persists the choice to localStorage, and renders the target module.
 * @param {string} page - Page identifier (e.g. 'dashboard', 'orders_intl')
 */
// The three old order pages are one page since 28/9/2026 (owner). Their ids
// stay valid — bookmarks, the remembered tms_page, dashboard/command-palette
// links and every navigate('orders_intl') in other modules land on the hub
// with the matching scope/view instead of «Άγνωστη σελίδα».
const _ORDERS_ALIAS = {
  orders_intl: { scope: 'intl', view: 'catalog' },
  orders_natl: { scope: 'natl', view: 'catalog' },
  invoicing:   { view: 'invoicing' },
};

function navigate(page) {
  if (_ORDERS_ALIAS[page] && typeof OrdersHub !== 'undefined') {
    OrdersHub.preset(_ORDERS_ALIAS[page]);
    page = 'orders';
  }
  // Permission guard: block navigation if user lacks access
  const _pagePerm = {};
  NAV.forEach(g => g.items.forEach(i => { _pagePerm[i.id] = i.perm || g.perm; }));
  const reqPerm = _pagePerm[page];
  if (reqPerm && typeof can === 'function' && can(reqPerm) === 'none') {
    if (typeof toast === 'function') toast('Δεν έχετε πρόσβαση σε αυτή τη σελίδα', 'error');
    if (typeof logError === 'function') logError(new Error('Permission denied: ' + page), 'navigate');
    // A remembered page must never outlive the role that could open it
    // (Cursor audit 16/9: pantelis booted into `payroll` left behind by an
    // owner session on the same browser → 6× denied in 31s, white screen,
    // F5, again). Forget it, and at boot (no page drawn yet) land on the
    // dashboard instead of returning into nothing.
    try { if (localStorage.getItem('tms_page') === page) localStorage.removeItem('tms_page'); } catch (_) {}
    if (!currentPage && page !== 'dashboard') navigate('dashboard');
    return;
  }
  currentPage = page;
  localStorage.setItem('tms_page', page);
  // the page's age for the top bar and for the re-read on a return to the tab (core/fresh-on-return.js, T188)
  if (typeof tmsFreshDrawn === 'function') tmsFreshDrawn();
  // The hash mirrors the page (Παντελής 15/9) so F5 and a link opened in a
  // new tab land on the same screen. replaceState, not location.hash: no
  // hashchange round-trip and no history entry per click — Back keeps
  // leaving the app exactly as it did before.
  try { if (location.hash !== '#' + page) history.replaceState(null, '', '#' + page); } catch (_) {}

  // Auto-close mobile drawer after navigation so the user sees the new page.
  if (window.matchMedia('(max-width: 768px)').matches) {
    closeMobileNav();
  }

  // Auto-collapse sidebar ONLY on mobile (≤768px) — never on desktop.
  // Previously auto-collapsed on every navigate AND persisted, which made the
  // sidebar feel "permanently closed" on desktop after the first click.
  const sb = document.getElementById('sidebar');
  if (sb && window.matchMedia('(max-width: 768px)').matches && !sb.classList.contains('collapsed')) {
    sb.classList.add('collapsed');
    const icon = document.getElementById('toggleIcon');
    if (icon) icon.textContent = '▶';
    // Do NOT persist — mobile collapse is transient (user reopens via hamburger)
  }

  document.querySelectorAll('.nav-item').forEach(el => el.classList.remove('active'));
  const navEl = document.getElementById('nav_' + page);
  if (navEl) {
    navEl.classList.add('active');
    // Auto-open parent section if collapsed
    const group = navEl.closest('.nav-group-items');
    if (group && group.classList.contains('collapsed-items')) {
      const section = group.previousElementSibling;
      if (section) {
        section.classList.remove('collapsed-section');
        group.classList.remove('collapsed-items');
      }
    }
  }

  // A route that is not in NAV used to fall through with `label = page`, so the
  // topbar and the coming-soon body both showed the raw route id — "costs_dash"
  // as a page title. Reachable through ?page=, ⌘K, or a stale bookmark.
  // The id is still worth showing, but as evidence, not as a name.
  // See docs/design/DEEP_AUDIT_2026-08-04/print.md PP-2.
  let label = '', section = '', known = false;
  for (const g of NAV) {
    const item = g.items.find(i => i.id === page);
    if (item) { label = item.label; section = g.section; known = true; break; }
  }
  if (!known) label = 'Άγνωστη σελίδα';
  const topbar = document.getElementById('topbarTitle');
  if (section && section !== label) {
    topbar.innerHTML = `<span style="color:var(--text-dim);font-weight:400">${section}</span> <span style="color:var(--text-dim);margin:0 4px;font-weight:300">/</span> ${label}`;
  } else {
    topbar.textContent = label;
  }

  const c = document.getElementById('content');
  // Reset content styles (some pages override these — e.g. payroll/expenses set padding 0)
  c.style.padding = '';
  c.style.overflow = '';
  c.style.background = '';
  c.style.height = '';
  c.style.minHeight = '';

  // T83 (14/10): a page module that failed to load (network drop, a broken
  // deploy, a stale service worker) leaves its render function undefined, so
  // the call below threw a ReferenceError and the page stayed blank with no
  // word. Say so, offer a reload, and log it once per page and session.
  // T210: what the page's renderer returns (a promise for the async ones), so the top bar's «Ενημερώθηκε» is
  // stamped when the page's read ends, never before it (core/fresh-on-return.js tmsFreshRead).
  let _read;
  try {
  switch (page) {
    // Planning
    case 'dashboard':      _read = renderDashboard();            break;
    case 'weekly_intl':    _read = renderWeeklyIntl(); break;
    case 'weekly_natl':    _read = renderWeeklyNatl();       break;
    case 'daily_ops':      _read = renderDailyOps();                                      break;
    case 'daily_ramp':     _read = renderDailyRamp(); break;
    // Orders
    case 'orders':         _read = renderOrders();                break;
    case 'locations':      _read = renderLocations();                                     break;
    // Clients & Partners
    case 'clients':        _read = renderEntity('clients');       break;
    case 'partners':       _read = renderEntity('partners');      break;
    case 'pallet_ledger':  _read = renderPalletLedger();          break;
    // Maintenance
    case 'maint_dash':     _read = renderMaintDash();       break;
    case 'maint_req':      _read = renderMaintRequests();   break;
    case 'maint_expiry':   _read = renderExpiryAlerts();    break;
    case 'maint_svc':      _read = renderServiceRecords();  break;
    case 'maint_trucks':   _read = renderTrucksHistory();   break;
    case 'maint_trailers': _read = renderTrailersHistory(); break;
    case 'workshops':      _read = renderEntity('workshops'); break;
    case 'trucks':         _read = renderEntity('trucks');        break;
    case 'trailers':       _read = renderEntity('trailers');      break;
    // Drivers
    case 'drivers':        _read = renderEntity('drivers');       break;
    // Gate on ONE key (spec 5/9 §4): costs. owner/accountant 'full',
    // management 'view' — all three may open it; the Worker decides writes.
    // dispatcher has costs:'none' and never sees driver money.
    case 'payroll':        _read = renderPayroll();                                   break;
    // Same gate note as payroll above — perm 'costs', not the section's 'orders'.
    case 'expenses':       _read = renderExpenses();                                  break;
    // Costs
    // Not in NAV — reachable only via ?page= or a stale bookmark. See
    // docs/design/DEEP_AUDIT_2026-08-04/costs.md CO-1. Blocked on the
    // TRIP_COSTS table, which does not exist in the backend yet (CO-2).
    case 'costs_dash':     c.innerHTML = showComingSoon('Πίνακας Κόστους', {
      icon: 'bar_chart',
      today: 'Δεν υπάρχει συγκεντρωτική εικόνα κόστους. Η σελίδα δεν εμφανίζεται στο μενού — φτάνεις εδώ από παλιό σύνδεσμο.',
      eta: 'Εξαρτάται από τα Κόστη Δρομολογίων, που με τη σειρά τους περιμένουν τον πίνακα TRIP_COSTS.',
    }); break;
    case 'costs':          _read = renderTripPnl();                                   break;
    case 'pl':             c.innerHTML = showComingSoon('Κερδοφορία', {
      icon: 'trending_up',
      today: 'Ο τζίρος φαίνεται στην Τιμολόγηση και στο CEO Dashboard. Το περιθώριο δεν υπολογίζεται πουθενά, γιατί λείπει η πλευρά του κόστους.',
      eta: 'Χρειάζεται πρώτα τα Κόστη Δρομολογίων. Έσοδα χωρίς κόστη δεν είναι κερδοφορία.',
    });      break;
    // CEO
    case 'ceo_dashboard':  _read = renderCEODashboard();                                  break;
    // HR
    case 'performance':    _read = renderPerformance();                                   break;
    // Settings
    case 'settings':
      if (can('settings') !== 'full') { c.innerHTML = showAccessDenied(); break; }
      c.innerHTML = showComingSoon('Ρυθμίσεις', {
        icon: 'settings',
        today: 'Οι ρυθμίσεις αλλάζουν στο config.js και ανεβαίνουν με deploy. Χρήστες και ρόλοι ορίζονται εκεί.',
        eta: 'Οθόνη ρυθμίσεων δεν έχει προγραμματιστεί. Οι αλλαγές ρόλων περνούν από τον owner.',
      });
      break;
    case 'trash':
      if (can('settings') !== 'full') { c.innerHTML = showAccessDenied(); break; }
      _read = renderTrashViewer();
      break;
    case 'error_log':
      // AD-3: αυτό ήταν το ΜΟΝΟ route του Admin χωρίς gate, ανάμεσα σε
      // settings/trash/metrics_audit που όλα ελέγχουν. Το Error Log δείχνει
      // stack traces, ονόματα πεδίων και περιεχόμενο αιτημάτων.
      if (can('settings') !== 'full') { c.innerHTML = showAccessDenied(); break; }
      _read = renderErrorLog();
      break;
    case 'metrics_audit':
      // MA-4: ήταν σε can('settings'), που το έχει ΚΑΙ το management — ενώ η
      // απόφαση ήταν owner-only. Δείχνει κάθε μέτρηση της επιχείρησης, τζίρο
      // και ανοιχτά υπόλοιπα, μαζί.
      if ((typeof ROLE !== 'undefined' ? ROLE : '') !== 'owner') { c.innerHTML = showAccessDenied(); break; }
      _read = renderMetricsAudit();
      break;
    case 'notifications':
      // No can() gate: every role has a bell, and the page lists only that
      // user's own alerts (built by _refreshNotifs from the same reads).
      _read = renderNotifications();
      break;
    case 'audit_trail':
      // No can() gate here on purpose: the trail spans every table, so it is
      // not expressible in the per-section PERMS model. The module checks the
      // role itself, and the SERVER is the real boundary (owner + management).
      _read = renderAuditTrail();
      break;
    default:
      // Unknown route: say so, and show the id as EVIDENCE rather than as a
      // title. Before this, "costs_dash" appeared as the page heading and read
      // like a half-built feature instead of a bad link. See print.md PP-2.
      c.innerHTML = known
        ? showComingSoon(label)
        : showComingSoon(label) + `<div style="text-align:center;color:var(--text-dim);font-size:12px;margin-top:-28px">
            Ζητήθηκε: <code>${escapeHtml(String(page))}</code> — ο σύνδεσμος είναι λάθος ή η σελίδα καταργήθηκε.
          </div>`;
  }
  } catch (e) {
    // a page that crashed while drawing did not read: the top bar says so, and the error goes on as before
    if (!(e instanceof ReferenceError)) { if (typeof tmsFreshRead === 'function') tmsFreshRead(false); throw e; }
    c.innerHTML = showError(`Η σελίδα «${label}» δεν φόρτωσε σωστά: λείπει ένα αρχείο της εφαρμογής. Κάνε ανανέωση με Ctrl+Shift+R· αν μένει, το σφάλμα έχει καταγραφεί.`);
    window._routerMissLogged = window._routerMissLogged || {};
    if (!window._routerMissLogged[page] && typeof logError === 'function') { window._routerMissLogged[page] = true; logError(e, 'router: page module missing: ' + page); }
    _read = false;   // the page did not load: the top bar must not say «Ενημερώθηκε»
  }
  if (typeof tmsFreshRead === 'function') tmsFreshRead(_read);

  // Inject footer after page renders (delay for async renderers)
  setTimeout(() => {
    if (!document.querySelector('.page-footer') && c.scrollHeight > 100) {
      c.insertAdjacentHTML('beforeend',
        `<div class="page-footer"><span class="footer-logo">PETRAS GROUP TMS</span><span>v2.0 · ${new Date().getFullYear()}</span></div>`);
    }
  }, 2000);
}

/**
 * Log the current user out. Clears session data and redirects to the login page.
 */
function logout() {
  if (typeof clearApiCaches === 'function') clearApiCaches();
  localStorage.removeItem('tms_user'); localStorage.removeItem('tms_jwt'); localStorage.removeItem('tms_page');
  window.location.href = 'index.html';
}
