// ═══════════════════════════════════════════════
// PETRAS GROUP TMS — CONFIG
// ═══════════════════════════════════════════════

const AT_BASE  = 'appElT5CQV6JQvym8';

// ── API Mode ──
// C2 CUTOVER 2026-07-28: USE_PROXY=true and PROXY_URL now points at Worker 2
// (petras-tms-backend, the Stage 2 Supabase backend), NOT the old Worker 1
// Airtable pass-through. The browser no longer talks to Airtable at all.
// ⚠️ index.html carries an independent copy of these two lines (the login page
// does not load config.js); both copies MUST stay in lockstep (F-E4).
// Rollback: set both copies back to false + bump SW_VERSION (see
// .reference/ops__c2-cutover-runbook.md in the ops repo).
const USE_PROXY  = true;
const PROXY_URL  = 'https://petras-tms-backend-staging.petrasgroup.workers.dev';

// ── Sentry DSN (error monitoring) ──
// ⚠️ EMPTY = THE APP HAS NO PRODUCTION ERROR REPORTING. Every error goes to the
// browser console and a 200-entry localStorage log, both of which nobody is
// watching. Filling this in is the single change that turns "nobody knew it
// broke" into "we were told". Free tier covers this app's volume many times over.
//
// Get a DSN at https://sentry.io, then paste it here. Nothing else is needed:
// both init paths (app.html's primary one and core/utils.js's fallback for the
// login/print pages) read THIS value, and logError() forwards automatically.
//
// Wiring note (fixed 2026-07-27): core/utils.js used to read a different name,
// `window.SENTRY_DSN`, which was never set anywhere, so that path was dead even
// when this value was filled in. Both now read TMS_SENTRY_DSN. If you add a
// third place that needs the DSN, read it from here rather than introducing
// another name; that mismatch is exactly what silently disabled reporting.
//
// Remember to bump this file's ?v= tag in app.html AND SW_VERSION in sw.js when
// you set it, or cached clients will keep the empty value and stay dark.
const TMS_SENTRY_DSN = '';

// Direct mode credentials: STRIPPED 2026-07-28 (post-C2). The app talks only to
// the Worker now, so no browser code needs a raw key. The consts stay declared
// (empty) so direct-mode code paths parse; direct mode itself is rollback-only.
// A rollback needing a live token restores it from a secure channel, NEVER by
// reverting this commit: the old PAT is scheduled for revocation and the old
// Anthropic key is already revoked (2026-07-21). Local browsing uses the
// gitignored config.local.js override with a READ-ONLY token, as before.
const AT_TOKEN = '';
const ANTH_KEY = '';

const TABLES = {
  TRIPS:         'tblgoyV26PBc6L9uE',
  ORDERS:        'tblgHlNmLBH3JTdIM',
  TRIP_COSTS:    'tblWUus6uSpqE1LMW',
  TRUCKS:        'tblEAPExIAjiA3asD',
  TRAILERS:      'tblDcrqRJXzPrtYLm',
  DRIVERS:       'tbl7UGmYhc2Y82pPs',
  DRIVER_LEDGER: 'tblZVr4BCr9sGFf8n',
  FUEL:          'tblxRFsMeVhlLrBjF',
  NAT_TRIPS:     'tbloI9yAxxyOJpMyr',
  NAT_ORDERS:    'tblGHCCsTMqAy4KR2',
  CLIENTS:       'tblFWKAQVUzAM8mCE',
  PARTNERS:      'tblLHl5m8bqONfhWv',
  LOCATIONS:     'tblxu8DRfTQOFRCzS',
  RAMP:          'tblT8W5WcuToBQNiY',
  GL_LINES:      'tblxUAaIsUMEDl3qQ',
  CONS_LOADS:    'tbl5XSLQjOnG6yLCW',
  WORKSHOPS:     'tblMiFxbm9ky8PCQi',
  MAINT_HISTORY: 'tbllPbPPd6N3zEZF1',
  MAINT_REQ:     'tbl3vhUmzKDWhJynR',
  NAT_LOADS:     'tblVW42cZnfC47gTb',
  // Τοπικές κινήσεις — γεννήθηκε στη Supabase, χωρίς Airtable προέλευση,
  // γι' αυτό το id είναι το pg name. Χάρτης: worker/src/index.js
  // Απαιτεί db/migrations/2026-08-10_local_moves.sql
  LOCAL_MOVES:   'local_moves',
  PALLET_LEDGER: 'tblAAH3N1bIcBRPXi',           // DEPRECATED alias
  PALLET_LEDGER_SUPPLIERS: 'tblAAH3N1bIcBRPXi', // renamed from PALLET LEDGER
  PALLET_LEDGER_PARTNERS:  'tblAUixdjwpgnJ1hK', // new: partner exchanges only
  ORDER_STOPS:   'tblaeY5QOHAS1gyE8',
  RAMP_EVENTS:   'tbllHu40WSq4yWg5S',
  PARTNER_ASSIGN:'tblUhgqnmiam5MGNK',
  // Shared scan few-shot examples (Postgres scan_examples via the Worker).
  // Declared ONCE: until 27/9/2026 a second `SCAN_TRAINING: ''` (Airtable-era
  // placeholder) further down silently won and switched shared learning off.
  SCAN_TRAINING:'tblScanTraining000',
  METRICS_SNAPSHOTS: 'tblakFiR37kf4uQXy',
  // Scan round 3 (core/order-docs.js): GET-only facade table backing the
  // paperclip badge index — one atGetAll(fields:['Order']) tells the list/
  // weekly/daily screens which orders have a stored document. The actual
  // file bytes never go through this Airtable-style path (upload/list/file
  // are their own /docs/* Worker routes) — this id exists only so 'Order'
  // resolves through the normal facade cache (2 min, same as ORDERS).
  ORDER_DOCS: 'tblOrderDocuments',
  // Stock lots (migration 057, owner 3–4/10/2026): one row per lot of pallets a
  // client leaves in a warehouse; the pieces are ordinary ORDERS that link to it
  // («Stock Lot»). Born in Postgres, so the id is a facade route name, not an
  // Airtable id. The Worker reads it from stock_v_lots (remaining, complete…)
  // and writes only «Order» and «Closed Note» — no money label exists on it.
  STOCK_LOTS: 'tblStockLots',
  // Driver availability (migration 120, owner 4/12/2026): the driver queue's manual value per driver and week
  // (a day OR a short text). Born in Postgres, so a facade route name, not an Airtable id.
  DRIVER_AVAIL: 'tblDriverAvail',
};

// ── Claude model IDs ───────────────────────────────────────────────────
// Single source of truth for every Anthropic API call (scan, AI chat, pallet
// OCR). Centralised here so a model deprecation is a one-line change, not a
// grep across core/ + modules/. Verify against the live deprecation list
// before changing: https://platform.claude.com/docs/en/docs/about-claude/model-deprecations
// History: claude-sonnet-4-20250514 retired 2026-06-15 → claude-sonnet-4-6.
//          claude-haiku-4-20250514 was never a valid ID → claude-haiku-4-5-20251001.
const MODELS = {
  OPUS:   'claude-opus-5',             // Claude 5 — στη λίστα ALLOWED_MODELS του Worker
  SONNET: 'claude-sonnet-5',           // Claude 5
  HAIKU:  'claude-haiku-4-5-20251001', // active Haiku 4.5
};

// ── Airtable field name constants ──────────────────────────────────────
// Single source of truth. Modules should migrate to F.XXX over time.
// Fields with unusual naming are marked with comments.
const F = {
  // ── ORDERS (International) ──────────────────────────────────────
  ORDER_NUMBER:     'Order Number',
  DIRECTION:        'Direction',
  STATUS:           'Status',
  BRAND:            'Brand',
  TYPE:             'Type',
  LOADING_DT:       'Loading DateTime',
  DELIVERY_DT:      'Delivery DateTime',
  LOADING_SUMMARY:  'Loading Summary',
  DELIVERY_SUMMARY: 'Delivery Summary',
  CLIENT:           'Client',
  CLIENT_NAME:      'Client Name',
  CLIENT_SUMMARY:   'Client Summary',
  REFERENCE:        'Reference',
  GOODS:            'Goods',
  TEMP:             'Temperature °C',
  REEFER_MODE:      'Refrigerator Mode',
  TOTAL_PALLETS:    'Total Pallets',
  LOADING_PALLETS1: 'Loading Pallets 1',
  UNLOADING_PALLETS1:'Unloading Pallets 1',
  PALLET_TYPE:      'Pallet Type',
  PALLET_EXCHANGE:  'Pallet Exchange',
  PALLET_SHEET1:    'Pallet Sheet 1 Uploaded',
  PALLET_SHEET2:    'Pallet Sheet 2 Uploaded',
  GROSS_WEIGHT:     'Gross Weight kg',
  PRICE:            'Price',
  NET_PRICE:        'Net Price',
  INVOICE_STATUS:   'Invoice Status',
  INVOICED:         'Invoiced',
  HIGH_RISK:        'High Risk Flag',
  CARRIER_TYPE:     'Carrier Type',
  NOTES:            'Notes',
  TRUCK:            'Truck',
  DRIVER:           'Driver',
  TRAILER:          'Trailer',
  PARTNER:          'Partner',
  IS_PARTNER:       'Is Partner Trip',
  PARTNER_PLATES:   'Partner Truck Plates',
  PARTNER_RATE:     'Partner Rate',
  MATCHED_IMPORT:   'Matched Import ID',
  DELIVERY_PERF:    'Delivery Performance',
  NAT_ORDER_CREATED:'National Order Created',
  WEEK_NUM:         'Week Number',          // Formula field, NOT writable (leading space removed)
  VEROIA_SWITCH:    'Veroia Switch',       // Trailing space removed
  NAT_GROUPAGE:     'National Groupage',
  TRIPS_EXPORT:     'TRIPS (Export Order)',
  TRIPS_IMPORT:     'TRIPS (Import Order)',
  // Loading/Unloading locations (1-5)
  LOADING_LOC1:     'Loading Location 1',
  LOADING_LOC2:     'Loading Location 2',
  LOADING_LOC3:     'Loading Location 3',
  UNLOADING_LOC1:   'Unloading Location 1',
  UNLOADING_LOC2:   'Unloading Location 2',
  UNLOADING_LOC3:   'Unloading Location 3',
  // Ops checklist fields
  TEMP_OK:          'Temp OK',
  DOCS_READY:       'Docs Ready',
  ADVANCE_PAID:     'Advance Paid',
  SECOND_CARD:      'Second Card',
  CMR_PHOTO:        'CMR Photo Received',
  CLIENT_NOTIFIED:  'Client Notified',
  DRIVER_NOTIFIED:  'Driver Notified',
  ETA:              'ETA',

  // ── NATIONAL ORDERS ──────────────────────────────────────────────
  PALLETS:          'Pallets',           // NAT_ORDERS uses 'Pallets' not 'Total Pallets'
  PICKUP_LOC:       'Pickup Location',
  PICKUP_LOC1:      'Pickup Location 1',
  DELIVERY_LOC:     'Delivery Location',
  DELIVERY_LOC1:    'Delivery Location 1',
  LINKED_TRIP:      'Linked Trip',
  NAT_TRIPS:        'NATIONAL TRIPS',
  NAT_TRIPS2:       'NATIONAL TRIPS 2',
  LINKED_NAT_ORDER: 'Linked National Order',
  LOADING_LOC_GL:   'Loading Location',  // GL_LINES uses this

  // ── NAT_LOADS ────────────────────────────────────────────────────
  NAME:             'Name',
  SOURCE_TYPE:      'Source Type',
  SOURCE_RECORD:    'Source Record',
  SOURCE_ORDERS:    'Source Orders',
  TEMPERATURE_C:    'Temperature C',     // NAT_LOADS uses 'Temperature C' (no °)
  MATCHED_LOAD:     'Matched Load',
  LOADING_DATE:     'Loading Date',
  DELIVERY_DATE:    'Delivery Date',

  // ── TRUCKS / TRAILERS ────────────────────────────────────────────
  LICENSE_PLATE:    'License Plate',
  ACTIVE:           'Active',
  KTEO_EXPIRY:      'KTEO Expiry',
  KEK_EXPIRY:       'KEK Expiry',
  INSURANCE_EXPIRY: 'Insurance Expiry',

  // ── DRIVERS ──────────────────────────────────────────────────────
  FULL_NAME:        'Full Name',

  // ── CLIENTS ──────────────────────────────────────────────────────
  COMPANY_NAME:     'Company Name',

  // ── PARTNERS ─────────────────────────────────────────────────────
  ADDRESS:          'Adress',              // Single 'd' — Airtable typo

  // ── LOCATIONS ────────────────────────────────────────────────────
  LOC_NAME:         'Name',
  LOC_CITY:         'City',
  LOC_COUNTRY:      'Country',
  LATITUDE:         'Latitude',
  LONGITUDE:        'Longitude',

  // ── RAMP PLAN ────────────────────────────────────────────────────
  PLAN_DATE:        'Plan Date',
  RAMP_TYPE:        'Type',
  RAMP_TIME:        'Time',
  RAMP_STATUS:      'Status',
  SUPPLIER_CLIENT:  'Supplier/Client',
  RAMP_CAT:         'Ramp Category',
  RAMP_TEMPERATURE: 'Temperature',       // RAMP uses 'Temperature' (no °C)
  POSTPONED_TO:     'Postponed To',
  STOCK_STATUS:     'Stock Status',
  IS_VS:            'Is Veroia Switch',
  LOADING_POINTS:   'Loading Points',
  DELIVERY_POINTS:  'Delivery Points',
  RAMP_ORDER:       'Order',
  RAMP_NAT_ORDER:   'National Order',

  // ── CONSOLIDATED LOADS ───────────────────────────────────────────
  GROUPAGE_ID:      'Groupage ID',

  // ── GROUPAGE LINES ───────────────────────────────────────────────
  GL_STATUS:        'Status',
  GL_PALLETS:       'Pallets',

  // ── Direction values (NOT field names — used as values) ──────────
  // All national tables use arrow format: South→North / North→South
  DIR_NS:           'North→South',        // ΚΑΘΟΔΟΣ
  DIR_SN:           'South→North',        // ΑΝΟΔΟΣ
  CL_KATHODOS:      'North→South',        // unified — was 'ΚΑΘΟΔΟΣ'
  CL_ANODOS:        'South→North',        // unified — was 'ΑΝΟΔΟΣ'

  // ── Special records ──────────────────────────────────────────────
  VEROIA_LOC:       'recJucKOhC1zh4IP3',

  // ── MAINTENANCE ──────────────────────────────────────────────────
  MAINT_STATUS:     'Status',

  // ── ORDER_STOPS ──────────────────────────────────────────────────
  STOP_LABEL:           'Stop Label',
  STOP_PARENT_ORDER:    'Parent Order',
  STOP_PARENT_NAT:      'Parent Nat Order',
  STOP_PARENT_NL:       'Parent Nat Load',
  STOP_NUMBER:          'Stop Number',
  STOP_TYPE:            'Stop Type',
  STOP_LOCATION:        'Location',
  STOP_DATETIME:        'DateTime',
  STOP_PALLETS:         'Pallets',
  STOP_CLIENT:          'Client at Stop',
  STOP_TEMP:            'Temperature',
  STOP_REF:             'Reference',
  STOP_GOODS:           'Goods',
  STOP_NOTES:           'Notes',
  STOP_PALLET_SHEET:    'Pallet Sheet',
  STOP_PALLET_SHEET_OK: 'Pallet Sheet OK',
  STOP_PALLETS_LOADED:  'Pallets Loaded',
  STOP_PALLETS_EXCHANGED:'Pallets Exchanged',
  // 111 (owner 8/11, the new international form): the optional window of a point (HH:MM, empty = all day) and the
  // desk's «μέσω Βέροιας» per point (empty = follows the VS, false = direct). Deploy order: 111 → Worker → screens.
  STOP_TIME_FROM:       'Time From',
  STOP_TIME_TO:         'Time To',
  STOP_VIA_HUB:         'Via Hub',
  // 113 (owner 15/11, «ανά σημείο»): the point's place inside its groupage, counted among the load's loading points
  // and among its delivery points; empty = the old rule (Group ID order list, then Stop Number). Written only by the
  // one form's groupage. Deploy order: 113 → Worker → screens.
  STOP_LOAD_SEQ:        'Load Seq',

  // ── PARTNER_ASSIGN ───────────────────────────────────────────────
  PA_PARTNER:       'Partner',
  PA_ORDER:         'Order',
  PA_NAT_LOAD:      'Nat Load',
  PA_ASSIGN_DATE:   'Assignment Date',
  PA_STATUS:        'Status',
  PA_RATE:          'Partner Rate',
  PA_NOTES:         'Notes',
  PA_PAYMENT_TERMS: 'Payment Terms',

  // ── RAMP_EVENTS ──────────────────────────────────────────────────
  RE_SOURCE_STOP:   'Source Stop',
  RE_SOURCE_ORDER:  'Source Order',
  RE_PLAN_DATE:     'Plan Date',
  RE_TIME_SLOT:     'Time Slot',
  RE_RAMP_NUMBER:   'Ramp Number',
  RE_DIRECTION:     'Direction',
  RE_STATUS:        'Status',
  RE_TRUCK:         'Truck',
  RE_DRIVER:        'Driver',
  RE_PALLETS:       'Pallets',
  RE_CLIENT:        'Client',
  RE_LOC_NAME:      'Location Name',
  RE_GOODS:         'Goods',
  RE_TEMPERATURE:   'Temperature',
  RE_NOTES:         'Notes',
  RE_IS_VS:         'Is Veroia Switch',
  RE_RAMP_CAT:      'Ramp Category',

  // ── API meta fields ──────────────────────────────────────────────
  LAST_MODIFIED:    'Last Modified',
};

// ── User roster: usernames, roles and display names only, never password data ──
// Logins are verified by the backend (`users` table, bcrypt). TWO rosters must
// stay in sync MANUALLY:
//   1. THIS array (loaded by app.html; auth.js _authRoleTampered checks it),
//   2. the backend `users` table (what actually authenticates).
// The old comment here called this the "single source of truth", which it never
// was, and that lie caused a real bug: the demo_* accounts were added to
// index.html and the backend but NOT here, so app.html's tamper guard bounced
// every demo login back to the login screen (found 2026-07-28 by walking the
// live post-C2 app; the roster-mismatch class F-E3, third occurrence).
const USERS = [
  { username: 'dimitris',   role: 'owner',      name: 'Dimitris Petras' },
  { username: 'pantelis',   role: 'dispatcher', name: 'Pantelis Tsanaktsidis' },
  { username: 'sotiris',    role: 'dispatcher', name: 'Sotiris Koulouriotis' },
  { username: 'thodoris',   role: 'management', name: 'Thodoris Vainas' },
  { username: 'eirini',     role: 'accountant', name: 'Eirini Papazoi' },
  { username: 'alexia',     role: 'accountant', name: 'Alexia' },
  { username: 'kelesmitos', role: 'dispatcher', name: 'Dimitris Kelesmitos' },
  // Valuedriven account for reproducing issues on production (approved 12/10/2026).
  // owner since 16/10 (Nick, to test every page incl. the owner-only ones). Since
  // 4/12/2026 only owner, dispatcher and accountant delete an order (T162,
  // ORDER_DELETE_ROLES in the Worker). The backend `users` row is set to owner in the same release,
  // or the tamper guard logs nick out.
  { username: 'nick',       role: 'owner',      name: 'Nick Melistas' },
  // Demo accounts, one per role, mirroring index.html + the backend seed
  // (ops/seed-demo-users.sh). The tamper guard needs the username+role pair.
  { username: 'demo_owner',      role: 'owner',      name: 'Demo Owner' },
  { username: 'demo_management', role: 'management', name: 'Demo Management' },
  { username: 'demo_accountant', role: 'accountant', name: 'Demo Accountant' },
  { username: 'demo_dispatcher', role: 'dispatcher', name: 'Demo Dispatcher' },
  { username: 'demo_warehouse',  role: 'warehouse',  name: 'Demo Warehouse' },
];

// Role permission matrix
const PERMS = {
  owner:      { planning:'full', orders:'full',  clients:'full', maintenance:'full', drivers:'full', costs:'full',  settings:'full', performance:'full', ceo_dashboard:'full' },
  dispatcher: { planning:'full', orders:'full',  clients:'full', maintenance:'view', drivers:'view', costs:'none',  settings:'none', performance:'view',  ceo_dashboard:'none' },
  management: { planning:'view', orders:'view',  clients:'full', maintenance:'full', drivers:'full', costs:'view',  settings:'full', performance:'view',  ceo_dashboard:'none' },
  accountant: { planning:'view', orders:'view',  clients:'full', maintenance:'view', drivers:'full', costs:'full',  settings:'none', performance:'view',  ceo_dashboard:'none' },
  // Warehouse was missing here until 2026-07-27 while existing in the backend
  // RBAC matrix, so `can()` fell through to its 'none' default and a warehouse
  // login saw an entirely empty app. Fails safe, but useless for demonstrating
  // the role. Mirrors src/middleware/rbac.js `warehouse`: read-only on the
  // order/load tables it needs to load and unload, and no costs or settings
  // at all (a cost table is exactly what warehouse must not see).
  // Keep these two in step: the UI hides, the backend enforces.
  warehouse:  { planning:'view', orders:'view',  clients:'none', maintenance:'none', drivers:'none', costs:'none',  settings:'none', performance:'none', ceo_dashboard:'none' },
};

// ── Feature switches (αρχή 5: ό,τι γεννιέται, γεννιέται κλειστό) ──
// ORDER_SPLIT (owner 6/9/2026): «Σπάσιμο σκέλους» in Weekly International.
// Needs migration 018 in the base AND the Worker with «Parent Order»/«Leg No»
// deployed — without them the facade would silently drop the two fields and
// leave orphan legs. Flip to true only after both, then bump ?v= in app.html.
// GROUP_TILES (owner 8/9/2026, spec docs/design/2026-09-08-groupage-tiles.md):
// segmented single-pill groupage on Weekly International. Off = today's board
// renders byte-for-byte unchanged. Flip to true only after live verification.
// STOCK_LOTS (owner 3–4/10/2026, plan .claude/plans/stock-lots-v5.md): lots in
// a warehouse + pieces on our trucks. Off = no lot checkbox, no shelf, no piece
// entry. Born closed: flip only after migration 057 verify (V0–V8 + rules test
// 50/50), the Worker with «Stock Lot»/tblStockLots live, both front branches
// merged and the live proofs counted in the base. The data-based guards (a
// piece is never invoiced alone, a lot waits for its pieces) do NOT depend on
// this switch. Remove the switch one week after go-live.
// ON since 5/10/2026 evening: 057 + 057b executed (rules test 119/119), Worker
// d30184c6 live, live proofs on two test orders (mark, charge, unmark, delete)
// counted in the base and cleaned to 0 (docs/stock-lots/EXECUTION-PHI1.md step 8).
// WI_V2 (Weekly International v4, docs/weekly-intl-redesign/TECH_DESIGN.md §b):
// three states, 'off' | 'pilot' | 'on'. 'off' is the central kill switch: it
// overrides every per-browser opt-in (?wi4=1 → localStorage tms_wi4), so the
// owner never has to visit each browser to stop the new board. Any other value
// (a typo, true, undefined, a cached config.js without the key) is read as
// 'off' — unknown = closed (principle 5). Born 'off': with it the old board
// renders byte-for-byte as before, proved by the identity rig.
// 'on' since 11/10/2026 by the owner («α», for everyone). Rollback = set 'off'
// again (+ config.js ?v= and SW_VERSION); each user can pick «Παλιά προβολή».
// WI_PRESENCE: live «who else is here» heartbeats (§g). Born false: it costs
// Worker requests on the Free plan (100k/day for the WHOLE app), so it waits
// for the owner's 14-day Cloudflare number, SQL 068 and the presence Worker.
// WN_V5 (Weekly National v5, plan docs/superpowers/plans/2026-10-26-f4a-national-v5-screens.md): the board of the
// new national model, reading and writing ONLY through /plan/* (core/plan-api.js). Three states like WI_V2:
// 'off' | 'pilot' | 'on'; 'off' overrides every per-browser opt-in (?wn5=1 → localStorage tms_wn5), and any other
// value reads as 'off' (principle 5). Born 'off': with it the old board renders byte-for-byte as before (identity
// rig tests/critics/wn5-identity-rig.js) and the v5 files do nothing at load. It opens in Φ5, on day L, in the SAME
// deploy that sets PLAN_WRITES_OPEN = true in the Worker (decision Ε-24) — before that every v5 write answers 409.
// 'on' from day L, 28/10/2026 (F5 FE-2, merged at Runbook R-8 after Worker deploy 2 opened the writes): every user.
// The planned owner-only pilot (Q-9) was skipped by the owner when the cutover moved to 28/10 (PR #122 closed).
// Rollback = 'pilot' (WN_V5_USERS keeps the owner: v5 for the owner alone, and as with WI_V2 a ?wn5=1 browser) or 'off',
// + config.js ?v= and SW_VERSION; 'off' overrides every opt-in.
// WN_ROAD (owner 2/11, «Αλλαγή στον δρόμο», modules/wn5_road.js): the Worker b329ff91 (POST /plan/transfer) and the
// SQL 098 / 099 are live since 2/11. false = the ✈ and right-click menus as before (✈ «Αλλαγή οχήματος…»).
// WN_COMPOSE («Σύνθεση φορτίων», modules/wn5_compose.js): false = the Veroia board as before (a browser with
// localStorage tms_wn5_compose = '1' still opts in). Both: 'pilot' (owner 3/11) = only the users of WN_V5_USERS,
// for one real test each before everyone; then true. Read through featureOn(), one rule for both.
// WN_EXPECT (110, Sotiris report 8/11 item 7): a change of a trip (vehicle, rate, day) sends expect_change, the newest
// change by a person the board showed; another person's change since then is refused (rt_changed), never overwritten
// in silence. 110 EXECUTED 8/11 by the owner (verify md5_ok / worker_exec / takes_key): on. Back to false BEFORE a
// 110 rollback (a base without 110 refuses the key, bad_input).
// WN_LOADS (BUILD-PROPOSAL wave 1, docs/national-v5/load-board-2026-11-29): the national load board, a sheet over the
// Weekly National v5. false until wave 2 connects it to the base; true / 'pilot' only on the owner's word. Wave 5:
// true for every user (owner 8/12, «Για όλους», not a pilot first). Rollback = false here (+ ?v= / SW_VERSION): the
// base and the Worker keep every load, the Weekly simply stops showing the board's door.
// WN_LOADS_FROM (owner 5/12, E9 «από την ημέρα που ανοίγει»): the first day the board offers what waits, set ONCE, on
// the day the switch opens (YYYY-MM-DD). Empty = the board does not read and says so: a guessed day would hide or show
// a week of waiting pallets in silence (principle 1). Set 8/12/2026, the day the owner opened it (wave 5).
// INTL_GROUP_FORM (owner 15/11): the one international form for a single load and a groupage, with the side panel of
// loading / delivery order (modules/orders_intl_group.js). false = the form of 8/11 alone, as before (rollback).
const WN_LOADS_FROM = '2026-12-08';
const FEATURES = { INTL_GROUP_FORM: true, ORDER_SPLIT: true, GROUP_TILES: true, STOCK_LOTS: true, WI_V2: 'on', WI_PRESENCE: false, WN_V5: 'on', WN_ROAD: 'pilot', WN_COMPOSE: 'pilot', WN_EXPECT: true, WN_LOADS: true };
// Pilot usernames for FEATURES.WI_V2 === 'pilot' (PLAN §2.1). Empty = nobody.
const WI_V2_USERS = [];
// Pilot usernames for FEATURES.WN_V5 === 'pilot' (Ε-1): only a name the owner gives. Empty = nobody.
const WN_V5_USERS = ['dimitris'];
// true → on; 'pilot' → on only for a user of WN_V5_USERS (read at call time: `user` is set after login); anything
// else → off (principle 5: an unknown value stays closed).
function featureOn(name) {
  const v = typeof FEATURES !== 'undefined' && FEATURES ? FEATURES[name] : undefined;
  if (v === true) return true;
  if (v !== 'pilot') return false;
  try { return typeof user !== 'undefined' && !!user && WN_V5_USERS.includes(user.username); } catch (_) { return false; }
}
// Presence beat pacing in ms (§g.4): every 5 s while the user is active, 30 s
// once idle for 2 minutes. The Worker's next_ms can only slow it down, and the
// client never beats faster than every 2.5 s whatever these say.
const WI_PRESENCE_MS = { active: 5000, idle: 30000, idleAfter: 120000 };
