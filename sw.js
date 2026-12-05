// ═══════════════════════════════════════════════════════════
// SERVICE WORKER — Petras Group TMS
// Strategies:
//   - App shell: cache on install, network-first on fetch
//   - Airtable API (GET): network-first, cache fallback
//   - Static assets (fonts, images): cache-first
//   - Offline banner via postMessage to all clients
// ═══════════════════════════════════════════════════════════

const SW_VERSION = '1796150000';

// Το vendor/leaflet/* ΔΕΝ μπαίνει στο APP_SHELL επίτηδες: το pre-cache στο
// install θα κατέβαζε 228 KB σε κάθε χρήστη, ακυρώνοντας το lazy loading της
// καρτέλας «Χάρτης». Ο κανόνας 3 παρακάτω (network-first) το cachάρει μόνο του
// μετά το πρώτο άνοιγμα του χάρτη — άρα δουλεύει offline από εκεί και πέρα.

// ── App shell files to pre-cache on install ──────────────
const APP_SHELL = [
  '/PETRASGROUP-TMS/app.html',
  '/PETRASGROUP-TMS/index.html',
  '/PETRASGROUP-TMS/config.js',
  '/PETRASGROUP-TMS/logo.png',
  '/PETRASGROUP-TMS/assets/style.css',
  // Core
  '/PETRASGROUP-TMS/core/api.js',
  // National v5 (F4α): app.html loads it on every page; a wrong path here fails the whole install.
  '/PETRASGROUP-TMS/core/plan-api.js',
  // National v5 F5 (FE-1): PlanConfig, loaded on every page right after plan-api.js.
  '/PETRASGROUP-TMS/core/plan-config.js',
  // F36: app.html loads both on every page; the login window and the reload that waits for open forms.
  '/PETRASGROUP-TMS/core/relogin.js',
  '/PETRASGROUP-TMS/core/sw-update.js',
  // T188: app.html loads it on every page; the re-read on a return to the tab.
  '/PETRASGROUP-TMS/core/fresh-on-return.js',
  '/PETRASGROUP-TMS/core/auth.js',
  '/PETRASGROUP-TMS/core/router.js',
  '/PETRASGROUP-TMS/core/utils.js',
  // Both weekly boards call TmsWeek while loading — offline without it they break.
  '/PETRASGROUP-TMS/core/tms-week.js',
  '/PETRASGROUP-TMS/core/ui.js',
  '/PETRASGROUP-TMS/core/entity.js',
  '/PETRASGROUP-TMS/core/pa-helpers.js',
  // The Veroia day rule (WP-A): orders_intl.js and its VS sync call it — an
  // offline shell without it would fail every order save's national sync.
  '/PETRASGROUP-TMS/core/vs-dates.js',
  // Local relays (060): Weekly International, Daily Ops, the Drivers card and
  // the payroll card read (and the first two edit) them through it.
  '/PETRASGROUP-TMS/core/relay.js',
  // Weekly International v4 (TECH_DESIGN §a.1): app.html loads all four on
  // every page. A WRONG path here fails cache.addAll and with it the whole SW
  // update, so tests/sw-app-shell.test.js checks every entry exists on disk.
  // The load rules (16/11): wi4-logic.js and the board read them on every page — offline without it the board breaks.
  '/PETRASGROUP-TMS/core/load-group.js',
  '/PETRASGROUP-TMS/core/load-plan.js',
  '/PETRASGROUP-TMS/core/wi4-logic.js',
  '/PETRASGROUP-TMS/core/week-paper.js',
  '/PETRASGROUP-TMS/core/wi4-presence.js',
  '/PETRASGROUP-TMS/core/wn5-logic.js',
  '/PETRASGROUP-TMS/core/load-board.js',
  '/PETRASGROUP-TMS/core/wn5-labels.js',
  '/PETRASGROUP-TMS/core/plan-ids.js',
  '/PETRASGROUP-TMS/core/ai-chat.js',
  // Modules
  '/PETRASGROUP-TMS/modules/dashboard.js',
  '/PETRASGROUP-TMS/modules/weekly_intl.js',
  '/PETRASGROUP-TMS/modules/weekly_intl_v2.js',
  '/PETRASGROUP-TMS/modules/wi4_actions.js',
  '/PETRASGROUP-TMS/core/driver-queue.js',
  '/PETRASGROUP-TMS/modules/wi4_driver_queue.js',
  '/PETRASGROUP-TMS/modules/weekly_natl.js',
  '/PETRASGROUP-TMS/modules/weekly_natl_v5.js',
  '/PETRASGROUP-TMS/modules/wn5_actions.js',
  '/PETRASGROUP-TMS/modules/wn5_assign.js',
  '/PETRASGROUP-TMS/modules/wn5_veroia.js',
  '/PETRASGROUP-TMS/modules/wn5_compose.js',
  '/PETRASGROUP-TMS/modules/wn5_forms.js',
  '/PETRASGROUP-TMS/modules/wn5_sheet.js',
  '/PETRASGROUP-TMS/modules/wn5_handover.js',
  '/PETRASGROUP-TMS/modules/wn5_edit.js',
  '/PETRASGROUP-TMS/modules/wn5_road.js',
  '/PETRASGROUP-TMS/modules/wn5_loads.js',
  '/PETRASGROUP-TMS/modules/daily_ramp.js',
  '/PETRASGROUP-TMS/modules/daily_ops.js',
  '/PETRASGROUP-TMS/modules/orders_intl.js',
  '/PETRASGROUP-TMS/modules/orders_intl_group.js',
  '/PETRASGROUP-TMS/modules/orders_natl.js',
  // One «Παραγγελίες» page since 28/9/2026: the two modules above no longer
  // draw a list — without these the dispatchers' main screen fails offline.
  '/PETRASGROUP-TMS/core/orders-list.js',
  '/PETRASGROUP-TMS/core/orders-common.js',
  '/PETRASGROUP-TMS/core/order-quick-edit.js',
  '/PETRASGROUP-TMS/modules/orders_hub.js',
  '/PETRASGROUP-TMS/modules/orders_catalog.js',
  '/PETRASGROUP-TMS/modules/orders_invoice_ops.js',
  '/PETRASGROUP-TMS/modules/orders_invoicing_view.js',
  '/PETRASGROUP-TMS/modules/orders_week_view.js',
  '/PETRASGROUP-TMS/modules/orders_noprice_view.js',
  '/PETRASGROUP-TMS/modules/locations.js',
  '/PETRASGROUP-TMS/modules/maintenance.js',
  '/PETRASGROUP-TMS/modules/pallet_upload.js',
  '/PETRASGROUP-TMS/modules/pallet_ledger.js',
  '/PETRASGROUP-TMS/modules/performance.js',
];

// ── Helpers ──────────────────────────────────────────────

function isAirtableAPI(url) {
  return url.hostname === 'api.airtable.com';
}

function isStaticAsset(url) {
  return url.hostname === 'fonts.googleapis.com'
      || url.hostname === 'fonts.gstatic.com'
      || /\.(png|jpg|jpeg|gif|svg|ico|woff2?|ttf|eot)(\?|$)/i.test(url.pathname);
}

// Notify all clients about online/offline status
function notifyClients(msg) {
  self.clients.matchAll({ type: 'window' }).then(clients => {
    clients.forEach(c => c.postMessage(msg));
  });
}

// ── INSTALL: pre-cache app shell ────────────────────────
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(SW_VERSION)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

// ── ACTIVATE: purge old caches, claim clients ───────────
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== SW_VERSION).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
      .then(() => notifyClients({ type: 'SW_ACTIVATED', version: SW_VERSION }))
  );
});

// ── FETCH ───────────────────────────────────────────────
// 8/9/2026: the backend host must never be cached by this SW. Rule 3 below
// stored EVERY «other» OK response and served it when the network failed, so a
// flaky moment could paint orders from a previous visit. Planning data is
// network-only: if the network is down the app must say so, not show old truth.
const BACKEND_HOSTS = ['petras-tms-backend-staging.petrasgroup.workers.dev', 'petras-tms-backend.petrasgroup.workers.dev'];
self.addEventListener('fetch', e => {
  try {
    const u = new URL(e.request.url);
    if (BACKEND_HOSTS.includes(u.hostname)) { e.respondWith(fetch(e.request, { cache: 'no-store' })); return; }
  } catch (_) {}
  const url = new URL(e.request.url);

  // ── 1. Airtable API: network-first, cache GET responses ──
  if (isAirtableAPI(url)) {
    if (e.request.method !== 'GET') return; // POST/PATCH/DELETE pass through
    e.respondWith(
      fetch(e.request)
        .then(res => {
          if (res.ok) {
            // Store cache timestamp as a custom header in cached response
            const headers = new Headers(res.headers);
            headers.set('X-Cache-Timestamp', String(Date.now()));
            const cachedRes = new Response(res.clone().body, {
              status: res.status,
              statusText: res.statusText,
              headers: headers
            });
            caches.open(SW_VERSION).then(cache => cache.put(e.request, cachedRes));
          }
          notifyClients({ type: 'SW_ONLINE' });
          return res;
        })
        .catch(() => {
          notifyClients({ type: 'SW_OFFLINE' });
          return caches.match(e.request).then(cached => {
            if (cached) {
              const cacheTs = cached.headers.get('X-Cache-Timestamp');
              if (cacheTs) {
                const ageMs = Date.now() - parseInt(cacheTs, 10);
                notifyClients({ type: 'SW_CACHE_AGE', ageMs });
              }
            }
            return cached;
          });
        })
    );
    return;
  }

  // ── 2. Static assets (fonts, images): cache-first ──
  if (isStaticAsset(url)) {
    e.respondWith(
      caches.match(e.request).then(cached => {
        if (cached) return cached;
        return fetch(e.request).then(res => {
          if (res.ok) {
            const clone = res.clone();
            caches.open(SW_VERSION).then(cache => cache.put(e.request, clone));
          }
          return res;
        });
      })
    );
    return;
  }

  // ── 3. App shell / other: network-first, cache fallback ──
  e.respondWith(
    fetch(e.request)
      .then(res => {
        if (res.ok) {
          const clone = res.clone();
          caches.open(SW_VERSION).then(cache => cache.put(e.request, clone));
        }
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});

// ── MESSAGE: handle skip-waiting from app ───────────────
self.addEventListener('message', e => {
  if (e.data && e.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});
