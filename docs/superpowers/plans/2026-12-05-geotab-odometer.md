# MyGeotab → TMS, Φάση 1: χιλιόμετρα φορτηγών · σχέδιο υλοποίησης

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Κάθε νύχτα το TMS παίρνει μόνο του τον χιλιομετρητή των 25 φορτηγών από το MyGeotab, τον κρατά ως ιστορικό
(`truck_odometer_readings`) και ο Στόλος δείχνει την τελευταία τιμή από την προβολή `v_truck_odometer`.

**Architecture:** Ξεχωριστός Worker `petras-geotab-sync` (μόνο cron) διαβάζει το Geotab JSON-RPC και καλεί **μία** συνάρτηση
Postgres (`geotab_odometer_ingest`) με δικό του ρόλο `geotab_sync`, που έχει μόνο `EXECUTE` πάνω της. Όλος ο κανόνας
(αντιστοίχιση, ημέρα, πτώση, κατάσταση run) ζει στη βάση. Ο Worker παραγωγής μόνο διαβάζει την προβολή· το front end
δείχνει αριθμό + ώρα στην κάρτα και στη λίστα Φορτηγά.

**Tech Stack:** Cloudflare Workers (cron, `nodejs_compat`, πακέτο `postgres`), Supabase Postgres (plpgsql, `monitoring.checks`),
vanilla JS front end, `node --test` (και PGlite, όπου υπάρχει, για τη migration).

**Spec:** `docs/superpowers/specs/2026-12-05-geotab-odometer-design.md` (εγκεκριμένο από owner 5/12).


> **Ενημέρωση 5/12 (μετά την υλοποίηση των εργασιών 1–2, PR #383):** η migration είναι η **122** (το 121 το πήρε τον ίδιο μήνα ο
> πίνακας φορτίων). Η μέτρηση 1α έδωσε `DiagnosticOdometerAdjustmentId` 26/26 έναντι 22/26: αυτό διαβάζει ο sync Worker.
> Ο κώδικας της 122 στο PR #383 έχει τις διορθώσεις του code review (xhigh, δύο γύροι) και **υπερισχύει** των μπλοκ της εργασίας 2 εδώ.

## Global Constraints

- Supabase = SELECT μόνο. Κάθε εγγραφή, migration, `CREATE ROLE` ή `REVOKE` θέλει **ρητή έγκριση του Δημήτρη στη συνομιλία**· dry run πρώτα, εκτέλεση **μετά τις 15:00**.
- Worker deploy (και των δύο) **μόνο μετά τις 15:00**, μόνο από worktree / branch του PR. Ποτέ από τον κύριο φάκελο.
- Ποτέ push στο `main`, ποτέ force push. Branch → PR → merge ο Δημήτρης.
- Κωδικοί (Geotab, `geotab_sync`, προσωρινός ρόλος) **ποτέ** σε αρχείο του repo, σε commit ή σε μήνυμα· τους βάζει ο owner (`wrangler secret put`, `ALTER ROLE … PASSWORD`, `.dev.vars` που δεν γίνεται commit). Ο agent **δεν** διαβάζει το `.dev.vars`.
- Χρήστης Geotab: **νέος, View only, μόνο για το TMS** (όχι ο λογαριασμός του KRONOS).
- Μηνύματα χωρίς κωδικούς: φορτηγό = πινακίδα, ποτέ id / `rec…`.
- Κάθε PR: `/code-review` — migration και Workers **xhigh**, front end **medium**, docs **low**· ξανά αν αλλάξει το PR.
- Αλλαγή αρχείου που φορτώνει το `app.html`: bump `?v=` + `SW_VERSION` με **τον ίδιο αριθμό, που δίνει ο συντονιστής πριν από το PR**.
- Πριν από deploy του Worker παραγωγής: `git fetch origin && git merge origin/main` στο branch (οδηγία ValueDriven 5/12)· το `tools/predeploy-check.mjs` δεν παρακάμπτεται ποτέ.
- Σχόλια κώδικα στα αγγλικά, γράφουν το «γιατί». Αρχεία migration ASCII (κανόνας των 1xx).
- Πλήρης σουίτα πριν από κάθε PR: `node --test tests/*.test.js tests/*.test.mjs` και `node --test worker/test/*.test.mjs` = 0 αποτυχίες.

## Χάρτης αρχείων

| Αρχείο | Ευθύνη | Εργασία |
|---|---|---|
| `geotab-sync/src/geotab.js` | κλήσεις JSON-RPC στο Geotab (Authenticate, Get, ExecuteMultiCall) | 1 |
| `geotab-sync/src/payload.js` | καθαρές συναρτήσεις: ενεργές συσκευές, payload, κανονικοποίηση πινακίδας | 1 |
| `geotab-sync/tools/measure.mjs` | μέτρηση 1α: τα δύο diagnostics ανά συσκευή → `measure.json` | 1 |
| `geotab-sync/tools/compare.mjs` | σύγκριση με τη λίστα Assets (CSV) → πόσα ±1 χλμ | 1 |
| `geotab-sync/probe/` | μέτρηση 1β: Worker που κάνει `SELECT 1` μέσω pooler με προσωρινό ρόλο | 1 |
| `geotab-sync/tools/seed-sql.mjs` | από `measure.json` + `trucks.json` → οι γραμμές `VALUES` της 122 | 2 |
| `worker/migrations/drafts/122_geotab_odometer{,_dryrun,_verify,_rollback}.sql` | πίνακες, συνάρτηση, ρόλος, προβολή, `maint_plan`, έλεγχοι | 2 |
| `worker/test/migration-122.test.mjs` | ASCII, dry run = apply, PGlite: συμπεριφορά της συνάρτησης | 2 |
| `geotab-sync/src/index.js` | `scheduled`: διάβασμα → payload → ingest, retry, `DRY_RUN` | 3 |
| `geotab-sync/wrangler.toml`, `package.json`, `.gitignore`, `README.md` | ρύθμιση Worker | 1, 3 |
| `geotab-sync/test/*.test.mjs` | tests του sync | 1, 3 |
| `worker/src/index.js` | `TABLES` + `PERMISSIONS` (μόνο GET) | 4 |
| `worker/tools/worker-guard.mjs`, `worker/guard-flags.txt`, `worker/test/worker-guard-odo.test.mjs` | σημάδι `--odo` | 4 |
| `config.js` | `TABLES.TRUCK_ODOMETER` | 5 |
| `core/odometer-view.js`, `tests/odometer-view.test.js` | το κείμενο της κάρτας (καθαρό, με test) | 5 |
| `core/entity.js` | κάρτα + στήλη «Χλμ» | 5 |
| `app.html`, `sw.js` | νέο script + bump | 5 |
| `docs/sessions/…`, `docs/SESSION.md`, `docs/DECISION_LOG.md`, `CLAUDE.md` | ίχνος + νέο σημάδι φρουρού | 6 |

Σειρά PR: **PR-A** (Εργασίες 1–2: εργαλεία μέτρησης + migration, πριν από κάθε εκτέλεση) → **PR-B** (Εργασία 3, sync Worker) →
**PR-C** (Εργασίες 4–5, Worker παραγωγής + front end). Η Εργασία 6 μπαίνει σε κάθε PR για το δικό του κομμάτι.

---

### Task 1: Geotab client, καθαρές συναρτήσεις και οι δύο μετρήσεις

**Files:**
- Create: `geotab-sync/package.json`, `geotab-sync/.gitignore`
- Create: `geotab-sync/src/geotab.js`, `geotab-sync/src/payload.js`
- Create: `geotab-sync/tools/measure.mjs`, `geotab-sync/tools/compare.mjs`
- Create: `geotab-sync/probe/wrangler.toml`, `geotab-sync/probe/index.js`
- Test: `geotab-sync/test/geotab.test.mjs`, `geotab-sync/test/payload.test.mjs`

**Interfaces:**
- Produces:
  - `geotabCall(fetchFn, server, method, params) → Promise<any>` (ρίχνει `Error('Geotab <method>: …')`, ποτέ με τα params)
  - `authenticate(fetchFn, {database, userName, password}) → Promise<{server, credentials}>`
  - `readOdometers(fetchFn, session, diagnosticId, nowIso) → Promise<{devices, results}>` (`results[i]` = πίνακας StatusData της `devices[i]`)
  - `activeDevices(devices, nowIso) → devices[]`
  - `latestStatus(list) → {data, dateTime} | null`
  - `buildPayload({startedAt, devices, results, error}) → {started_at, devices:[{device_id,name,plate,vin,odometer_m,read_at}], error}`
  - `normalizePlate(s) → string`
  - αρχείο `geotab-sync/measure.json` (δεν γίνεται commit): `[{device_id, name, plate, vin, adjusted_km, raw_km}]`

- [ ] **Step 1: Ρυθμίσεις φακέλου**

`geotab-sync/package.json`:
```json
{
  "name": "petras-geotab-sync",
  "private": true,
  "type": "module",
  "comment": "Nightly MyGeotab odometer → Supabase (spec docs/superpowers/specs/2026-12-05-geotab-odometer-design.md). Run `npm install` before wrangler.",
  "scripts": { "test": "node --test test/*.test.mjs" },
  "dependencies": { "postgres": "^3.4.5" }
}
```

`geotab-sync/.gitignore`:
```
# credentials (owner fills them; never committed, never read by an agent)
.dev.vars
probe/.dev.vars
# measurement output: device ids and odometers, kept out of the public repo
measure.json
trucks.json
assets.csv
node_modules/
```

- [ ] **Step 2: Γράψε τα tests που αποτυγχάνουν**

`geotab-sync/test/payload.test.mjs`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { activeDevices, latestStatus, buildPayload, normalizePlate } from '../src/payload.js';

const NOW = '2026-12-06T00:30:00.000Z';

test('activeDevices drops devices whose activeTo is in the past (archived in Geotab)', () => {
  const ds = [{ id: 'b1', activeTo: '2050-01-01T00:00:00.000Z' }, { id: 'b2', activeTo: '2026-01-01T00:00:00.000Z' }, { id: 'b3' }];
  assert.deepEqual(activeDevices(ds, NOW).map((d) => d.id), ['b1', 'b3']);
});

test('latestStatus picks the newest dateTime, null for an empty or missing list', () => {
  assert.equal(latestStatus([]), null);
  assert.equal(latestStatus(undefined), null);
  const s = latestStatus([{ data: 1, dateTime: '2026-12-04T10:00:00.000Z' }, { data: 2, dateTime: '2026-12-05T10:00:00.000Z' }]);
  assert.deepEqual(s, { data: 2, dateTime: '2026-12-05T10:00:00.000Z' });
});

test('buildPayload: one entry per device, metres kept as metres, a device with no reading has nulls', () => {
  const p = buildPayload({
    startedAt: NOW,
    devices: [
      { id: 'b1', name: 'ΚΖΗ1234', licensePlate: 'KZH-1234', vehicleIdentificationNumber: 'VIN1' },
      { id: 'b2', name: 'CB0142HO', licensePlate: '', vehicleIdentificationNumber: '' },
    ],
    results: [[{ data: 503000499.6, dateTime: '2026-12-05T18:00:00.000Z' }], []],
  });
  assert.equal(p.started_at, NOW);
  assert.equal(p.error, null);
  assert.deepEqual(p.devices[0], { device_id: 'b1', name: 'ΚΖΗ1234', plate: 'KZH-1234', vin: 'VIN1', odometer_m: 503000499.6, read_at: '2026-12-05T18:00:00.000Z' });
  assert.deepEqual(p.devices[1], { device_id: 'b2', name: 'CB0142HO', plate: null, vin: null, odometer_m: null, read_at: null });
});

test('buildPayload with an error and no devices: the database writes a failed run', () => {
  assert.deepEqual(buildPayload({ startedAt: NOW, error: 'Geotab Authenticate: InvalidUserException' }),
    { started_at: NOW, devices: [], error: 'Geotab Authenticate: InvalidUserException' });
});

test('buildPayload refuses a results array that does not line up with the devices', () => {
  assert.throws(() => buildPayload({ startedAt: NOW, devices: [{ id: 'b1' }], results: [] }), /results/);
});

test('normalizePlate: spaces, dashes, Greek homoglyphs and O/0 collapse to one form', () => {
  assert.equal(normalizePlate('ΚΖΗ-1234'), normalizePlate('kzh 1234'));
  assert.equal(normalizePlate('CB 0142 HO'), normalizePlate('CB0142H0'));
  assert.equal(normalizePlate(null), '');
});
```

`geotab-sync/test/geotab.test.mjs`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { geotabCall, authenticate, readOdometers } from '../src/geotab.js';

const fakeFetch = (handler) => {
  const calls = [];
  const fn = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    const out = handler(body, url);
    return { ok: out.status ? out.status < 400 : true, status: out.status || 200, json: async () => out.json };
  };
  fn.calls = calls;
  return fn;
};

test('authenticate uses the server Geotab returns in path, my.geotab.com for ThisServer', async () => {
  let f = fakeFetch(() => ({ json: { result: { path: 'my123.geotab.com', credentials: { sessionId: 's' } } } }));
  assert.deepEqual(await authenticate(f, { database: 'd', userName: 'u', password: 'p' }), { server: 'my123.geotab.com', credentials: { sessionId: 's' } });
  assert.equal(f.calls[0].url, 'https://my.geotab.com/apiv1');
  f = fakeFetch(() => ({ json: { result: { path: 'ThisServer', credentials: { sessionId: 's' } } } }));
  assert.equal((await authenticate(f, { database: 'd', userName: 'u', password: 'p' })).server, 'my.geotab.com');
});

test('a Geotab error is thrown with the method name and never with the password', async () => {
  const f = fakeFetch(() => ({ json: { error: { name: 'JSONRPCError', message: 'Incorrect login credentials' } } }));
  await assert.rejects(authenticate(f, { database: 'd', userName: 'u', password: 'SECRET-PW' }), (e) => {
    assert.match(e.message, /^Geotab Authenticate: Incorrect login credentials$/);
    assert.doesNotMatch(e.message, /SECRET-PW/);
    return true;
  });
});

test('an HTTP failure is thrown, not read as an empty answer', async () => {
  const f = fakeFetch(() => ({ status: 503, json: {} }));
  await assert.rejects(geotabCall(f, 'my.geotab.com', 'Get', {}), /Geotab Get: HTTP 503/);
});

test('readOdometers: Get Device, then ONE ExecuteMultiCall with one StatusData call per active device, fromDate = toDate = now', async () => {
  const NOW = '2026-12-06T00:30:00.000Z';
  const f = fakeFetch((b) => {
    if (b.method === 'Get') return { json: { result: [{ id: 'b1' }, { id: 'b2', activeTo: '2020-01-01T00:00:00.000Z' }] } };
    return { json: { result: [[{ data: 1000, dateTime: NOW }]] } };
  });
  const r = await readOdometers(f, { server: 's.geotab.com', credentials: { sessionId: 'x' } }, 'DiagnosticOdometerAdjustmentId', NOW);
  assert.deepEqual(r.devices.map((d) => d.id), ['b1']);
  assert.equal(f.calls.length, 2);
  const mc = f.calls[1].body;
  assert.equal(mc.method, 'ExecuteMultiCall');
  assert.equal(mc.params.calls.length, 1);
  assert.deepEqual(mc.params.calls[0].params.search, { deviceSearch: { id: 'b1' }, diagnosticSearch: { id: 'DiagnosticOdometerAdjustmentId' }, fromDate: NOW, toDate: NOW });
  assert.deepEqual(mc.params.credentials, { sessionId: 'x' });
});

test('readOdometers with no active device makes no MultiCall', async () => {
  const f = fakeFetch(() => ({ json: { result: [] } }));
  const r = await readOdometers(f, { server: 's', credentials: {} }, 'X', '2026-12-06T00:30:00.000Z');
  assert.deepEqual(r, { devices: [], results: [] });
  assert.equal(f.calls.length, 1);
});
```

- [ ] **Step 3: Τρέξε, πρέπει να αποτύχουν**

Run: `cd geotab-sync && node --test test/*.test.mjs`
Expected: FAIL, `Cannot find module '../src/payload.js'` / `'../src/geotab.js'`.

- [ ] **Step 4: Υλοποίηση**

`geotab-sync/src/payload.js`:
```js
// Pure helpers of the nightly odometer sync. No network, no clock: everything is passed in, so node --test proves it.
// Metres stay metres here: the conversion to km and every rule (mapping, day, decrease, run status) live in the
// database function geotab_odometer_ingest (principle 4: the rule as low as it holds).

export function activeDevices(devices, nowIso) {
  // Geotab keeps archived devices with activeTo in the past; they have no fresh odometer and are not trucks any more
  return (devices || []).filter((d) => !d.activeTo || d.activeTo > nowIso);
}

export function latestStatus(list) {
  let best = null;
  for (const s of list || []) if (!best || s.dateTime > best.dateTime) best = s;
  return best ? { data: best.data, dateTime: best.dateTime } : null;
}

export function buildPayload({ startedAt, devices = [], results = [], error = null }) {
  // a results array out of step with devices would put one truck's km on another: refuse loudly (principle 1)
  if (devices.length !== results.length) throw new Error(`buildPayload: ${devices.length} devices but ${results.length} results`);
  return {
    started_at: startedAt,
    devices: devices.map((d, i) => {
      const s = latestStatus(results[i]);
      return {
        device_id: d.id,
        name: d.name ?? null,
        plate: d.licensePlate || null,
        vin: d.vehicleIdentificationNumber || null,
        odometer_m: s && Number.isFinite(s.data) ? s.data : null,
        read_at: s ? s.dateTime : null,
      };
    }),
    error,
  };
}

// Greek capitals that look like Latin ones (the TR-2 homoglyph issue), and O → 0 because the Geotab name of
// CB 0142 HO is typed «CB0142H0». Used only to build the one-off mapping seed, never at night.
const HOMO = { 'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I', 'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T', 'Υ': 'Y', 'Χ': 'X' };
export function normalizePlate(s) {
  return String(s || '').toUpperCase().replace(/[\s\-.]/g, '').replace(/./g, (c) => HOMO[c] || c).replace(/O/g, '0');
}
```

`geotab-sync/src/geotab.js`:
```js
// MyGeotab JSON-RPC (https://<server>/apiv1). Errors carry the method name only, never the params: params hold the
// password and the session, and error text ends up in geotab_sync_runs.error and in Workers Logs.
import { activeDevices } from './payload.js';

export async function geotabCall(fetchFn, server, method, params) {
  const res = await fetchFn(`https://${server}/apiv1`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ method, params }),
  });
  if (!res.ok) throw new Error(`Geotab ${method}: HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`Geotab ${method}: ${body.error.message || body.error.name || 'error'}`);
  return body.result;
}

export async function authenticate(fetchFn, { database, userName, password }) {
  const r = await geotabCall(fetchFn, 'my.geotab.com', 'Authenticate', { database, userName, password });
  // Geotab answers with the server that holds the database; «ThisServer» means the one we asked
  const server = r.path && r.path !== 'ThisServer' ? r.path : 'my.geotab.com';
  return { server, credentials: r.credentials };
}

export async function readOdometers(fetchFn, session, diagnosticId, nowIso) {
  const all = await geotabCall(fetchFn, session.server, 'Get', { typeName: 'Device', credentials: session.credentials });
  const devices = activeDevices(all, nowIso);
  if (!devices.length) return { devices: [], results: [] };
  // fromDate = toDate = now returns the last known value of the diagnostic per device: one row, not a history
  const calls = devices.map((d) => ({
    method: 'Get',
    params: { typeName: 'StatusData', search: { deviceSearch: { id: d.id }, diagnosticSearch: { id: diagnosticId }, fromDate: nowIso, toDate: nowIso } },
  }));
  const results = await geotabCall(fetchFn, session.server, 'ExecuteMultiCall', { calls, credentials: session.credentials });
  return { devices, results };
}
```

- [ ] **Step 5: Τρέξε, πρέπει να περάσουν**

Run: `cd geotab-sync && node --test test/*.test.mjs`
Expected: PASS, 11 tests.

- [ ] **Step 6: Εργαλεία μέτρησης 1α**

`geotab-sync/tools/measure.mjs`:
```js
// Measurement 1a (spec, execution order step 1): which odometer diagnostic matches the Assets list of MyGeotab.
// Read only. Credentials come from geotab-sync/.dev.vars (GEOTAB_DATABASE, GEOTAB_USER, GEOTAB_PASSWORD), filled by
// the owner; run: node --env-file=geotab-sync/.dev.vars geotab-sync/tools/measure.mjs > geotab-sync/measure.json
import { authenticate, readOdometers } from '../src/geotab.js';
import { latestStatus } from '../src/payload.js';

const { GEOTAB_DATABASE: database, GEOTAB_USER: userName, GEOTAB_PASSWORD: password } = process.env;
if (!database || !userName || !password) { console.error('missing GEOTAB_* in the env file'); process.exit(2); }
const now = new Date().toISOString();
const session = await authenticate(fetch, { database, userName, password });
const adj = await readOdometers(fetch, session, 'DiagnosticOdometerAdjustmentId', now);
const raw = await readOdometers(fetch, session, 'DiagnosticOdometerId', now);
const km = (s) => (s && Number.isFinite(s.data) ? Math.round(s.data / 1000) : null);
const out = adj.devices.map((d, i) => ({
  device_id: d.id, name: d.name ?? null, plate: d.licensePlate || null, vin: d.vehicleIdentificationNumber || null,
  adjusted_km: km(latestStatus(adj.results[i])),
  raw_km: km(latestStatus(raw.results[raw.devices.findIndex((x) => x.id === d.id)])),
}));
console.log(JSON.stringify(out, null, 2));
console.error(`${out.length} devices`);
```

`geotab-sync/tools/compare.mjs`:
```js
// Compares measure.json with the Assets list of MyGeotab, exported by the owner as CSV (Assets → Export → CSV) and
// saved as geotab-sync/assets.csv. Prints, per diagnostic, how many devices agree within ±1 km. The winner must be
// 25 / 25 on the trucks; anything else stops the plan (spec: decided by measurement, not by assumption).
// Run: node geotab-sync/tools/compare.mjs geotab-sync/measure.json geotab-sync/assets.csv
import { readFileSync } from 'node:fs';

const [mFile, cFile] = process.argv.slice(2);
const measured = JSON.parse(readFileSync(mFile, 'utf8'));
const lines = readFileSync(cFile, 'utf8').split(/\r?\n/).filter(Boolean);
const split = (l) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((c) => c.replace(/,$/, '').replace(/^"|"$/g, '').replace(/""/g, '"').trim());
const head = split(lines[0]).map((h) => h.toLowerCase());
const iName = head.findIndex((h) => h === 'name' || h === 'asset name' || h === 'device');
const iOdo = head.findIndex((h) => h.includes('odometer'));
if (iName < 0 || iOdo < 0) { console.error(`columns not found in ${cFile}: ${head.join(' | ')}`); process.exit(2); }
const assets = new Map(lines.slice(1).map((l) => { const c = split(l); return [c[iName], Number(String(c[iOdo]).replace(/[^\d.]/g, ''))]; }));
let adj = 0, raw = 0, missing = 0;
for (const m of measured) {
  const a = assets.get(m.name);
  if (!Number.isFinite(a)) { missing++; console.log(`no Assets row: ${m.name}`); continue; }
  const okA = m.adjusted_km != null && Math.abs(m.adjusted_km - a) <= 1;
  const okR = m.raw_km != null && Math.abs(m.raw_km - a) <= 1;
  adj += okA; raw += okR;
  if (!okA || !okR) console.log(`${m.name}: Assets ${a} · adjusted ${m.adjusted_km} · raw ${m.raw_km}`);
}
console.log(`DiagnosticOdometerAdjustmentId ${adj}/${measured.length} · DiagnosticOdometerId ${raw}/${measured.length} · no Assets row ${missing}`);
```

- [ ] **Step 7: Μέτρηση 1α (θέλει τον χρήστη View only του owner)**

Ο owner γράφει στο `geotab-sync/.dev.vars` (ο agent δεν το ανοίγει):
```
GEOTAB_DATABASE=petrasgroup
GEOTAB_USER=<ο νέος χρήστης View only>
GEOTAB_PASSWORD=<ο κωδικός του>
```
και εξάγει τη λίστα Assets ως CSV στο `geotab-sync/assets.csv`. Μετά:

Run: `node --env-file=geotab-sync/.dev.vars geotab-sync/tools/measure.mjs > geotab-sync/measure.json`
Expected στο stderr: `26 devices` (25 φορτηγά + το ψυγείο).

Run: `node geotab-sync/tools/compare.mjs geotab-sync/measure.json geotab-sync/assets.csv`
Expected: ένα από τα δύο συμφωνεί σε όλα τα φορτηγά (25 από τα 25· το ψυγείο μετρά ή λείπει). **Αν κανένα δεν είναι 25/25 στα φορτηγά: ΣΤΑΜΑΤΑ** και δείξε τον πίνακα στον owner.

Γράψε το αποτέλεσμα (ποιο diagnostic, X/25) στο `docs/sessions/` του session· αυτό είναι η τιμή `ODOMETER_DIAGNOSTIC` της Εργασίας 3.

- [ ] **Step 8: Μέτρηση 1β: Worker → pooler με δικό του ρόλο**

`geotab-sync/probe/wrangler.toml`:
```toml
# Measurement 1b only (spec, execution order step 1): can a Worker reach the Supabase pooler as a custom
# least-privilege role? Run with `npx wrangler dev --remote` (Cloudflare's network, localhost URL); never deployed.
name = "petras-geotab-probe"
main = "index.js"
compatibility_date = "2026-12-01"
compatibility_flags = ["nodejs_compat"]
workers_dev = false
```

`geotab-sync/probe/index.js`:
```js
import postgres from 'postgres';

export default {
  async fetch(_req, env) {
    // prepare: false — the transaction pooler (port 6543) does not keep prepared statements between transactions
    const sql = postgres(env.PROBE_DB_URL, { prepare: false, max: 1, connect_timeout: 10 });
    try {
      const [r] = await sql`select current_user as u, 1 as one`;
      return Response.json({ ok: true, user: r.u, one: r.one });
    } catch (e) {
      return Response.json({ ok: false, error: e.message }, { status: 500 });
    } finally {
      await sql.end({ timeout: 2 });
    }
  },
};
```

Ο owner, με έγκριση στη συνομιλία, στον SQL editor (εγγραφή στη βάση: μετά τις 15:00):
```sql
CREATE ROLE geotab_probe LOGIN PASSWORD '<διαλέγει ο owner>' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT CONNECTION LIMIT 1;
```
και γράφει στο `geotab-sync/probe/.dev.vars`:
`PROBE_DB_URL=postgres://geotab_probe.gatejgbpyodlepkvqkgf:<κωδικός>@<host του pooler από Supabase → Connect>:6543/postgres`

Run: `cd geotab-sync && npm install && cd probe && npx wrangler dev --remote` και σε δεύτερο τερματικό `curl -s http://localhost:8787/`
Expected: `{"ok":true,"user":"geotab_probe","one":1}`.
**Αν όχι: ΣΤΑΜΑΤΑ και ρώτα τον owner** (δεν πέφτουμε στο `service_role`).

Μετά, ο owner: `DROP ROLE geotab_probe;` και σβήνει το `probe/.dev.vars`. Επαλήθευση (μόνο ανάγνωση):
`SELECT count(*) FROM pg_roles WHERE rolname = 'geotab_probe';` → `0`.

- [ ] **Step 9: Commit**

```bash
git add geotab-sync/package.json geotab-sync/.gitignore geotab-sync/src geotab-sync/test geotab-sync/tools/measure.mjs geotab-sync/tools/compare.mjs geotab-sync/probe/wrangler.toml geotab-sync/probe/index.js
git commit -m "geotab-sync: Geotab client, pure payload helpers and the two step-1 measurements"
```
(`package-lock.json` μπαίνει κι αυτό αν το έφτιαξε το `npm install`. Ποτέ `.dev.vars`, `measure.json`, `assets.csv`.)

---

### Task 2: Migration 122 (πίνακες, συνάρτηση, ρόλος, προβολή, `maint_plan`, έλεγχοι)

**Files:**
- Create: `geotab-sync/tools/seed-sql.mjs`
- Create: `worker/migrations/drafts/122_geotab_odometer.sql`, `…_dryrun.sql`, `…_verify.sql`, `…_rollback.sql`
- Test: `worker/test/migration-122.test.mjs`

**Interfaces:**
- Consumes: `normalizePlate` (Task 1)· `geotab-sync/measure.json` (Task 1, Step 7)
- Produces (για τις Εργασίες 3–5):
  - `public.geotab_odometer_ingest(p jsonb) RETURNS jsonb` → `{run_id, status, devices_seen, readings_written, unmapped_devices, decreases}`
  - ρόλος `geotab_sync` (LOGIN, χωρίς κωδικό ως να τον βάλει ο owner)
  - προβολή `public.v_truck_odometer(id, legacy_id, truck_id, odometer_km, read_at, checked_at, source, decreased, checked_age_hours, deleted_at)`
  - έλεγχοι `B-102` (δεν ήρθαν χιλιόμετρα) και `B-103` (άγνωστη συσκευή / πτώση), `enabled = false`

Πριν γράψεις: `ls worker/migrations worker/migrations/drafts | grep '^12'`. Αν το 122 το πήρε άλλος, πάρε τον επόμενο ελεύθερο και άλλαξέ τον **παντού** σε αυτή την εργασία. Το ίδιο για τα `B-102/B-103`:
`SELECT id FROM monitoring.checks WHERE id IN ('B-102','B-103');` → 0 γραμμές (5/12 το μεγαλύτερο ήταν `B-101`).

- [ ] **Step 1: Τα δεδομένα της αντιστοίχισης (μόνο ανάγνωση)**

Εξαγωγή φορτηγών (SELECT, μέσω Supabase MCP ή SQL editor) στο `geotab-sync/trucks.json`:
```sql
SELECT json_agg(json_build_object('id', id, 'plate', license_plate) ORDER BY id)
FROM trucks WHERE deleted_at IS NULL;
```

`geotab-sync/tools/seed-sql.mjs`:
```js
// Builds the VALUES rows of migration 122's device mapping from measure.json (Task 1) and trucks.json (a SELECT of
// trucks). Matching by normalized plate, then by normalized device name; a device that matches no truck or two
// trucks is printed and the tool exits 1 (no guessing — the mapping is written once, by a person who read it).
// Run: node geotab-sync/tools/seed-sql.mjs geotab-sync/measure.json geotab-sync/trucks.json 'CB2998EE'
// The third argument lists device names that are not trucks (the reefer), comma separated.
import { readFileSync } from 'node:fs';
import { normalizePlate } from '../src/payload.js';

const [mFile, tFile, ignoredArg = ''] = process.argv.slice(2);
const measured = JSON.parse(readFileSync(mFile, 'utf8'));
const trucks = JSON.parse(readFileSync(tFile, 'utf8'));
const ignored = new Set(ignoredArg.split(',').map((s) => normalizePlate(s)).filter(Boolean));
const q = (s) => (s == null ? 'NULL' : `'${String(s).replace(/'/g, "''")}'`);
const ascii = (s) => (s == null ? null : /^[\x20-\x7E]*$/.test(s) ? s : null); // migration files are ASCII
let bad = 0;
const rows = [];
for (const m of measured) {
  if (ignored.has(normalizePlate(m.name))) {
    rows.push(`  (${q(m.device_id)}, NULL, ${q(ascii(m.name))}, ${q(ascii(m.plate))}, ${q(ascii(m.vin))}, 'reefer, outside phase 1')`);
    continue;
  }
  const keys = [normalizePlate(m.plate), normalizePlate(m.name)].filter(Boolean);
  const hits = trucks.filter((t) => keys.includes(normalizePlate(t.plate)));
  if (hits.length !== 1) { bad++; console.error(`${m.name}: ${hits.length} trucks match`); continue; }
  rows.push(`  (${q(m.device_id)}, ${hits[0].id}, ${q(ascii(m.name))}, ${q(ascii(m.plate))}, ${q(ascii(m.vin))}, NULL)`);
}
if (bad) process.exit(1);
console.log(rows.join(',\n'));
console.error(`${rows.length} rows (${rows.filter((r) => r.endsWith('NULL)')).length} trucks)`);
```

Run: `node geotab-sync/tools/seed-sql.mjs geotab-sync/measure.json geotab-sync/trucks.json CB2998EE > /private/tmp/claude-501/s/218182401857/scratchpad/seed.sql`
Expected στο stderr: `26 rows (25 trucks)`, exit 0.

Ο αριθμός φορτηγού (`truck_id`) μπαίνει ως αριθμός: είναι το κλειδί της αντιστοίχισης. Η πινακίδα φαίνεται δίπλα στο dry run για έλεγχο από άνθρωπο.

- [ ] **Step 2: Γράψε το test που αποτυγχάνει**

`worker/test/migration-122.test.mjs`:
```js
// 122 (owner 5/12/2026, MyGeotab phase 1: truck odometers): the four files are ASCII, the dry run carries the apply
// block word for word, the seed was generated (no marker left), and, where PGlite is installed (PGLITE=<path to
// @electric-sql/pglite/dist/index.js>), on a small copy of trucks / maint_plan / monitoring.checks: one reading per
// truck per day, a re-run the same day adds nothing, a lower value is kept with decreased = true, an unknown device
// is counted, an error with no devices is a failed run, and the second apply stops.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const M = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../migrations');
const FILES = ['122_geotab_odometer.sql', '122_geotab_odometer_dryrun.sql', '122_geotab_odometer_rollback.sql', '122_geotab_odometer_verify.sql'];
const read = (f) => fs.readFileSync([path.join(M, 'drafts', f), path.join(M, f)].find((p) => fs.existsSync(p)) || path.join(M, f), 'utf8');

test('122 files are ASCII', () => {
  for (const f of FILES) assert.ok(!/[^\x00-\x7F]/.test(read(f)), f);
});

test('the dry run is the apply block plus proofs, and ends in a deliberate error', () => {
  const apply = read('122_geotab_odometer.sql');
  const dry = read('122_geotab_odometer_dryrun.sql');
  const part = (s, a, b) => s.slice(s.indexOf(a), s.indexOf(b));
  assert.equal(part(dry, '\nBEGIN\n', '-- ===== DRY RUN ONLY').trimEnd(), part(apply, '\nBEGIN\n', 'END\n$do$;').trimEnd());
  assert.match(dry, /RAISE EXCEPTION 'DRY RUN 122 finished: [^']*nothing kept \(deliberate error\)'/);
});

test('the device seed was generated: no marker left, 26 rows of which 1 ignored', () => {
  const apply = read('122_geotab_odometer.sql');
  assert.doesNotMatch(apply, /@@SEED@@/);
  const seed = apply.slice(apply.indexOf('-- seed:begin'), apply.indexOf('-- seed:end'));
  assert.equal((seed.match(/^\s+\('/gm) || []).length, 26);
  assert.equal((seed.match(/'reefer, outside phase 1'\)/g) || []).length, 1);
});

test('born closed: EXECUTE only to geotab_sync, nothing to PUBLIC/anon/authenticated, no password in the file', () => {
  const apply = read('122_geotab_odometer.sql');
  assert.match(apply, /REVOKE ALL ON FUNCTION public\.geotab_odometer_ingest\(jsonb\) FROM PUBLIC, anon, authenticated, service_role;/);
  assert.match(apply, /GRANT EXECUTE ON FUNCTION public\.geotab_odometer_ingest\(jsonb\) TO geotab_sync;/);
  // the only mention allowed is the comment telling the owner to set it outside the repo
  assert.equal((apply.match(/PASSWORD/g) || []).length, 1);
  assert.match(apply, /^-- {3}ALTER ROLE geotab_sync PASSWORD '<chosen by the owner>';$/m);
});

const PGLITE = process.env.PGLITE;
test('behaviour on PGlite', { skip: !PGLITE && 'PGLITE not set' }, async () => {
  const { PGlite } = await import(PGLITE);
  const db = new PGlite();
  await db.exec(`
    CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role; CREATE ROLE tms_reader; CREATE ROLE tms_check_runner;
    CREATE TABLE trucks (id bigint PRIMARY KEY, legacy_id text, license_plate text, brand text, model text, deleted_at timestamptz);
    CREATE TABLE maint_plan (id bigint PRIMARY KEY, truck_id bigint, service_interval_km integer, last_service_date date,
      last_service_odometer_km integer, current_odometer_km integer, odometer_reading_date date, notes text,
      created_at timestamptz, updated_at timestamptz, deleted_at timestamptz);
    CREATE VIEW maint_plan_status AS SELECT p.*, t.license_plate, t.brand, t.model,
      p.last_service_odometer_km + p.service_interval_km AS next_service_km,
      p.last_service_odometer_km + p.service_interval_km - p.current_odometer_km AS km_remaining
      FROM maint_plan p JOIN trucks t ON t.id = p.truck_id WHERE p.deleted_at IS NULL;
    CREATE SCHEMA monitoring;
    CREATE TABLE monitoring.checks (id text PRIMARY KEY, title text, flows text[], sql_text text, ids_sql text, entity_table text,
      red_op text, red_value numeric, baseline numeric, severity text, schedule_tag text, is_queue boolean, impact text,
      next_step text, confidence text, exceptions text, tolerance numeric, code_pointers text[], sha_verified text,
      enabled boolean, disabled_reason text);
    INSERT INTO monitoring.checks (id, red_value) VALUES ('B-54', 0);
  `);
  // the seed of the real file names real truck ids; the PGlite copy gets exactly those trucks
  const apply = read('122_geotab_odometer.sql');
  const ids = [...apply.matchAll(/^\s+\('[^']*', (\d+),/gm)].map((m) => m[1]);
  await db.exec(ids.map((id) => `INSERT INTO trucks VALUES (${id}, 'rec${id}', 'P${id}', 'b', 'm', NULL);`).join('\n'));
  await db.exec(apply);
  const dev = (await db.query(`SELECT device_id, truck_id FROM geotab_devices WHERE truck_id IS NOT NULL ORDER BY truck_id LIMIT 2`)).rows;
  const ingest = async (p) => (await db.query('SELECT geotab_odometer_ingest($1::jsonb) AS r', [JSON.stringify(p)])).rows[0].r;
  const d = (o) => ({ name: 'n', plate: null, vin: null, ...o });

  let r = await ingest({ started_at: '2026-12-06T00:30:00Z', error: null, devices: [
    d({ device_id: dev[0].device_id, odometer_m: 503000400, read_at: '2026-12-05T18:00:00Z' }),
    d({ device_id: dev[1].device_id, odometer_m: 100000600, read_at: '2026-12-05T18:00:00Z' }),
    d({ device_id: 'b-new', odometer_m: 5, read_at: '2026-12-05T18:00:00Z' }),
  ] });
  assert.equal(r.readings_written, 2);
  assert.equal(r.unmapped_devices, 1);
  assert.equal(r.status, 'partial'); // 25 mapped, 2 written
  const km = (await db.query(`SELECT odometer_km FROM truck_odometer_readings WHERE truck_id = ${dev[0].truck_id}`)).rows;
  assert.deepEqual(km, [{ odometer_km: 503000 }]);

  // same day again: no new row
  await ingest({ started_at: '2026-12-06T01:00:00Z', error: null, devices: [
    d({ device_id: dev[0].device_id, odometer_m: 503000400, read_at: '2026-12-05T18:00:00Z' }) ] });
  assert.equal((await db.query('SELECT count(*)::int AS n FROM truck_odometer_readings')).rows[0].n, 2);

  // a lower value on a later day: kept, decreased = true
  await db.exec(`UPDATE truck_odometer_readings SET reading_date = reading_date - 1, checked_at = checked_at - interval '1 day'`);
  r = await ingest({ started_at: '2026-12-07T00:30:00Z', error: null, devices: [
    d({ device_id: dev[0].device_id, odometer_m: 400000000, read_at: '2026-12-06T18:00:00Z' }) ] });
  assert.equal(r.decreases, 1);
  const last = (await db.query(`SELECT odometer_km, decreased FROM v_truck_odometer WHERE truck_id = ${dev[0].truck_id}`)).rows[0];
  assert.deepEqual(last, { odometer_km: 400000, decreased: true });

  // an error and no devices: a failed run, with the error kept
  r = await ingest({ started_at: '2026-12-08T00:30:00Z', error: 'Geotab Authenticate: HTTP 503', devices: [] });
  assert.equal(r.status, 'failed');
  assert.equal((await db.query(`SELECT error FROM geotab_sync_runs WHERE id = ${r.run_id}`)).rows[0].error, 'Geotab Authenticate: HTTP 503');

  // a malformed payload is refused, not read as zero devices
  await assert.rejects(db.query(`SELECT geotab_odometer_ingest('{"devices": 5}'::jsonb)`), /devices must be an array/);

  // maint_plan lost its two columns
  const cols = (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'maint_plan' AND column_name IN ('current_odometer_km','odometer_reading_date')`)).rows;
  assert.equal(cols.length, 0);

  // the second apply stops
  await assert.rejects(db.exec(apply), /122 already applied/);
});
```

- [ ] **Step 3: Τρέξε, πρέπει να αποτύχει**

Run: `node --test worker/test/migration-122.test.mjs`
Expected: FAIL, `ENOENT … 122_geotab_odometer.sql`.

- [ ] **Step 4: Η migration**

`worker/migrations/drafts/122_geotab_odometer.sql`:
```sql
-- 122 MyGeotab phase 1: truck odometers (owner 5/12/2026). Spec: docs/superpowers/specs/2026-12-05-geotab-odometer-design.md
-- One DO block (the Supabase SQL editor is not atomic across statements). Run after 15:00, only after the dry run and
-- the owner's go in the chat. ASCII only.
-- After it, the owner sets the password in the SQL editor, OUTSIDE this file (the repo is public):
--   ALTER ROLE geotab_sync PASSWORD '<chosen by the owner>';
DO $do$
DECLARE
  v_b54_before int;
  v_mapped int;
  v_ignored int;
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);

  -- ===== PART 0: guards
  IF to_regclass('public.truck_odometer_readings') IS NOT NULL THEN RAISE EXCEPTION '122 already applied'; END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'geotab_sync') THEN RAISE EXCEPTION '122: role geotab_sync exists already'; END IF;
  IF (SELECT count(*) FROM public.maint_plan) > 0 THEN
    RAISE EXCEPTION '122: maint_plan has rows; its odometer columns would be dropped with data in them - stop and ask the owner';
  END IF;
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role','tms_reader','tms_check_runner')) <> 5 THEN
    RAISE EXCEPTION '122: an expected role is missing';
  END IF;
  IF EXISTS (SELECT 1 FROM monitoring.checks WHERE id IN ('B-102','B-103')) THEN RAISE EXCEPTION '122: check id B-102 or B-103 taken'; END IF;
  SELECT count(*) INTO v_b54_before FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace ns ON ns.oid = c.relnamespace
   WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND ns.nspname = 'public';

  -- ===== PART 1: tables
  CREATE TABLE public.geotab_sync_runs (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    started_at timestamptz NOT NULL,
    finished_at timestamptz,
    status text NOT NULL CHECK (status IN ('ok','partial','failed')),
    devices_seen integer NOT NULL DEFAULT 0,
    readings_written integer NOT NULL DEFAULT 0,
    unmapped_devices integer NOT NULL DEFAULT 0,
    decreases integer NOT NULL DEFAULT 0,
    error text
  );

  CREATE TABLE public.geotab_devices (
    device_id text PRIMARY KEY,
    -- NULL = not a truck of ours yet; a person maps it, the night never guesses
    truck_id bigint UNIQUE REFERENCES public.trucks(id) ON DELETE RESTRICT,
    device_name text,
    plate_seen text,
    vin_seen text,
    -- a device with a reason here (the reefer) is known and does not count as "unknown device" in B-103
    ignored_reason text,
    first_seen_at timestamptz NOT NULL DEFAULT now(),
    last_seen_at timestamptz NOT NULL DEFAULT now(),
    CHECK (truck_id IS NULL OR ignored_reason IS NULL)
  );

  CREATE TABLE public.truck_odometer_readings (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    truck_id bigint NOT NULL REFERENCES public.trucks(id) ON DELETE RESTRICT,
    -- the Athens day of the RUN (checked_at), not of the reading: a parked truck still gets its row every night
    reading_date date NOT NULL,
    odometer_km integer NOT NULL CHECK (odometer_km BETWEEN 0 AND 5000000),
    read_at timestamptz NOT NULL,
    checked_at timestamptz NOT NULL,
    source text NOT NULL CHECK (source IN ('geotab','manual')),
    device_id text REFERENCES public.geotab_devices(device_id) ON DELETE RESTRICT,
    decreased boolean NOT NULL DEFAULT false,
    run_id bigint REFERENCES public.geotab_sync_runs(id) ON DELETE RESTRICT,
    UNIQUE (truck_id, reading_date, source)
  );
  CREATE INDEX truck_odometer_readings_latest ON public.truck_odometer_readings (truck_id, checked_at DESC, read_at DESC);

  -- seed:begin (generated by geotab-sync/tools/seed-sql.mjs from the 5/12 measurement; read by a person in the dry run)
  INSERT INTO public.geotab_devices (device_id, truck_id, device_name, plate_seen, vin_seen, ignored_reason)
  VALUES
  -- @@SEED@@ paste the output of seed-sql.mjs here and delete this line
  ;
  -- seed:end
  SELECT count(*) FILTER (WHERE truck_id IS NOT NULL), count(*) FILTER (WHERE ignored_reason IS NOT NULL)
    INTO v_mapped, v_ignored FROM public.geotab_devices;
  IF v_mapped <> 25 OR v_ignored <> 1 THEN RAISE EXCEPTION '122: seed gives % trucks and % ignored, expected 25 and 1', v_mapped, v_ignored; END IF;

  -- ===== PART 2: the one door for writes
  CREATE FUNCTION public.geotab_odometer_ingest(p jsonb) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $f$
  DECLARE
    v_now timestamptz := now();
    v_day date := (now() AT TIME ZONE 'Europe/Athens')::date;
    v_run bigint;
    d jsonb;
    v_truck bigint;
    v_ign text;
    v_km integer;
    v_prev integer;
    v_seen int := 0; v_written int := 0; v_unmapped int := 0; v_dec int := 0; v_mapped int;
    v_status text;
  BEGIN
    -- a payload without a devices array is a bug in the Worker, not "zero trucks" (principle 1)
    IF p IS NULL OR jsonb_typeof(p->'devices') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'geotab_odometer_ingest: devices must be an array';
    END IF;
    INSERT INTO geotab_sync_runs (started_at, status, error)
    VALUES (coalesce((p->>'started_at')::timestamptz, v_now), 'failed', left(p->>'error', 500))
    RETURNING id INTO v_run;

    FOR d IN SELECT value FROM jsonb_array_elements(p->'devices') LOOP
      v_seen := v_seen + 1;
      v_prev := NULL;
      INSERT INTO geotab_devices (device_id, device_name, plate_seen, vin_seen, first_seen_at, last_seen_at)
      VALUES (d->>'device_id', d->>'name', d->>'plate', d->>'vin', v_now, v_now)
      ON CONFLICT (device_id) DO UPDATE SET device_name = EXCLUDED.device_name, plate_seen = EXCLUDED.plate_seen,
        vin_seen = EXCLUDED.vin_seen, last_seen_at = v_now
      RETURNING truck_id, ignored_reason INTO v_truck, v_ign;
      IF v_truck IS NULL THEN
        IF v_ign IS NULL THEN v_unmapped := v_unmapped + 1; END IF;
        CONTINUE;
      END IF;
      -- a mapped device with no reading is simply not written; B-102 names the truck the next morning
      IF d->>'odometer_m' IS NULL OR d->>'read_at' IS NULL THEN CONTINUE; END IF;
      v_km := round((d->>'odometer_m')::numeric / 1000)::int;
      SELECT odometer_km INTO v_prev FROM truck_odometer_readings
       WHERE truck_id = v_truck AND source = 'geotab' AND reading_date < v_day
       ORDER BY reading_date DESC LIMIT 1;
      -- a lower value is kept and flagged, never refused or "fixed": a device swap or a Geotab correction is a fact
      INSERT INTO truck_odometer_readings (truck_id, reading_date, odometer_km, read_at, checked_at, source, device_id, decreased, run_id)
      VALUES (v_truck, v_day, v_km, (d->>'read_at')::timestamptz, v_now, 'geotab', d->>'device_id', coalesce(v_km < v_prev, false), v_run)
      ON CONFLICT (truck_id, reading_date, source) DO UPDATE SET
        checked_at = EXCLUDED.checked_at,
        run_id = EXCLUDED.run_id,
        device_id = EXCLUDED.device_id,
        odometer_km = CASE WHEN EXCLUDED.read_at > truck_odometer_readings.read_at THEN EXCLUDED.odometer_km ELSE truck_odometer_readings.odometer_km END,
        decreased = CASE WHEN EXCLUDED.read_at > truck_odometer_readings.read_at THEN EXCLUDED.decreased ELSE truck_odometer_readings.decreased END,
        read_at = GREATEST(EXCLUDED.read_at, truck_odometer_readings.read_at);
      v_written := v_written + 1;
      IF v_km < v_prev THEN v_dec := v_dec + 1; END IF;
    END LOOP;

    SELECT count(*) INTO v_mapped FROM geotab_devices WHERE truck_id IS NOT NULL;
    v_status := CASE WHEN v_written = 0 THEN 'failed' WHEN v_written < v_mapped THEN 'partial' ELSE 'ok' END;
    UPDATE geotab_sync_runs SET finished_at = clock_timestamp(), status = v_status, devices_seen = v_seen,
      readings_written = v_written, unmapped_devices = v_unmapped, decreases = v_dec
     WHERE id = v_run;
    RETURN jsonb_build_object('run_id', v_run, 'status', v_status, 'devices_seen', v_seen, 'readings_written', v_written,
      'unmapped_devices', v_unmapped, 'decreases', v_dec);
  END
  $f$;

  -- ===== PART 3: the role that may only call it (owner 5/12: its own role, not service_role)
  CREATE ROLE geotab_sync LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT CONNECTION LIMIT 2;
  GRANT USAGE ON SCHEMA public TO geotab_sync;
  REVOKE ALL ON FUNCTION public.geotab_odometer_ingest(jsonb) FROM PUBLIC, anon, authenticated, service_role;
  GRANT EXECUTE ON FUNCTION public.geotab_odometer_ingest(jsonb) TO geotab_sync;

  -- ===== PART 4: the current odometer is derived, never stored (principle 3)
  CREATE VIEW public.v_truck_odometer WITH (security_invoker = true) AS
  SELECT DISTINCT ON (r.truck_id)
         r.truck_id AS id,
         'odo' || r.truck_id AS legacy_id,     -- the facade addresses rows by legacy_id
         r.truck_id, r.odometer_km, r.read_at, r.checked_at, r.source, r.decreased,
         round(extract(epoch FROM now() - r.checked_at) / 3600.0, 1) AS checked_age_hours,
         NULL::timestamptz AS deleted_at      -- the facade filters deleted_at=is.null on every read
    FROM public.truck_odometer_readings r
   ORDER BY r.truck_id, r.checked_at DESC, r.read_at DESC;

  -- maint_plan: the second copy of the current odometer goes (0 rows, guarded above)
  DROP VIEW public.maint_plan_status;
  ALTER TABLE public.maint_plan DROP COLUMN current_odometer_km, DROP COLUMN odometer_reading_date;
  CREATE VIEW public.maint_plan_status WITH (security_invoker = true) AS
  SELECT p.id, p.truck_id, p.service_interval_km, p.last_service_date, p.last_service_odometer_km, p.notes,
         p.created_at, p.updated_at, p.deleted_at, t.license_plate, t.brand, t.model,
         p.last_service_odometer_km + p.service_interval_km AS next_service_km,
         p.last_service_odometer_km + p.service_interval_km - o.odometer_km AS km_remaining
    FROM public.maint_plan p
    JOIN public.trucks t ON t.id = p.truck_id
    LEFT JOIN public.v_truck_odometer o ON o.truck_id = p.truck_id
   WHERE p.deleted_at IS NULL;

  -- ===== PART 5: born closed (principle 5)
  ALTER TABLE public.geotab_sync_runs ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.geotab_devices ENABLE ROW LEVEL SECURITY;
  ALTER TABLE public.truck_odometer_readings ENABLE ROW LEVEL SECURITY;
  REVOKE ALL ON public.geotab_sync_runs, public.geotab_devices, public.truck_odometer_readings,
               public.v_truck_odometer, public.maint_plan_status FROM PUBLIC, anon, authenticated, service_role;
  -- the production Worker only reads (service_role); writes go through the function alone
  GRANT SELECT ON public.geotab_sync_runs, public.geotab_devices, public.truck_odometer_readings,
                  public.v_truck_odometer, public.maint_plan_status TO service_role;
  GRANT SELECT ON public.geotab_sync_runs, public.geotab_devices, public.truck_odometer_readings,
                  public.v_truck_odometer TO tms_reader, tms_check_runner;
  CREATE POLICY monitor_read ON public.geotab_sync_runs FOR SELECT TO tms_reader, tms_check_runner USING (true);
  CREATE POLICY monitor_read ON public.geotab_devices FOR SELECT TO tms_reader, tms_check_runner USING (true);
  CREATE POLICY monitor_read ON public.truck_odometer_readings FOR SELECT TO tms_reader, tms_check_runner USING (true);

  -- ===== PART 6: the two checks, off until the first good live night (spec, step 4)
  INSERT INTO monitoring.checks (id, title, flows, sql_text, ids_sql, entity_table, red_op, red_value, severity,
    schedule_tag, is_queue, confidence, exceptions, code_pointers, enabled, disabled_reason)
  VALUES
  ('B-102', U&'\0394\03b5\03bd \03ae\03c1\03b8\03b1\03bd \03c7\03b9\03bb\03b9\03cc\03bc\03b5\03c4\03c1\03b1 \03b1\03c0\03cc \03c4\03bf Geotab', '{}',
   $q$SELECT (CASE WHEN coalesce((SELECT max(started_at) FROM geotab_sync_runs WHERE status = 'ok'), '-infinity') < now() - interval '30 hours' THEN 1 ELSE 0 END)
     + (SELECT count(*) FROM geotab_devices g WHERE g.truck_id IS NOT NULL
          AND NOT EXISTS (SELECT 1 FROM truck_odometer_readings r WHERE r.truck_id = g.truck_id AND r.checked_at > now() - interval '48 hours'))$q$,
   $q$SELECT coalesce(array_agg(t.legacy_id ORDER BY t.license_plate), '{}') FROM geotab_devices g JOIN trucks t ON t.id = g.truck_id
     WHERE NOT EXISTS (SELECT 1 FROM truck_odometer_readings r WHERE r.truck_id = g.truck_id AND r.checked_at > now() - interval '48 hours')$q$,
   'trucks', '>', 0, 'P2', 'daily', false, 'fixed SQL check', 'A parked truck does not count (freshness is checked_at).',
   '{geotab-sync/src/index.js,worker/migrations/122_geotab_odometer.sql}', false, 'off until the first good live night (spec 122, step 4)'),
  ('B-103', U&'\0386\03b3\03bd\03c9\03c3\03c4\03b7 \03c3\03c5\03c3\03ba\03b5\03c5\03ae Geotab \03ae \03c7\03b9\03bb\03b9\03bf\03bc\03b5\03c4\03c1\03b7\03c4\03ae\03c2 \03c0\03bf\03c5 \03ad\03c0\03b5\03c3\03b5', '{}',
   $q$SELECT (SELECT count(*) FROM geotab_devices WHERE truck_id IS NULL AND ignored_reason IS NULL)
     + (SELECT count(*) FROM truck_odometer_readings WHERE decreased AND checked_at > now() - interval '48 hours')$q$,
   $q$SELECT coalesce(array_agg(DISTINCT t.legacy_id), '{}') FROM truck_odometer_readings r JOIN trucks t ON t.id = r.truck_id
     WHERE r.decreased AND r.checked_at > now() - interval '48 hours'$q$,
   'trucks', '>', 0, 'P3', 'daily', false, 'fixed SQL check', 'The reefer (ignored_reason) does not count.',
   '{worker/migrations/122_geotab_odometer.sql}', false, 'off until the first good live night (spec 122, step 4)');

  -- ===== PART 7: proofs
  IF has_function_privilege('anon', 'public.geotab_odometer_ingest(jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.geotab_odometer_ingest(jsonb)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.geotab_odometer_ingest(jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('geotab_sync', 'public.geotab_odometer_ingest(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION '122 proof: EXECUTE is not geotab_sync only';
  END IF;
  IF has_table_privilege('geotab_sync', 'public.truck_odometer_readings', 'SELECT,INSERT,UPDATE,DELETE')
     OR has_table_privilege('anon', 'public.v_truck_odometer', 'SELECT')
     OR has_table_privilege('service_role', 'public.truck_odometer_readings', 'INSERT,UPDATE,DELETE,TRUNCATE') THEN
    RAISE EXCEPTION '122 proof: a table is open beyond the plan';
  END IF;
  BEGIN
    INSERT INTO public.truck_odometer_readings (truck_id, reading_date, odometer_km, read_at, checked_at, source)
    SELECT truck_id, current_date, -1, now(), now(), 'geotab' FROM public.geotab_devices WHERE truck_id IS NOT NULL LIMIT 1;
    RAISE EXCEPTION '122 proof: a negative odometer was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  -- no trigger added: B-54 (count of enabled public triggers) must not move
  IF (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace ns ON ns.oid = c.relnamespace
       WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND ns.nspname = 'public') <> v_b54_before THEN
    RAISE EXCEPTION '122 proof: trigger count moved';
  END IF;
  PERFORM pg_notify('pgrst', 'reload schema');
  RAISE NOTICE '122 applied: % trucks mapped, % ignored; set the geotab_sync password next (outside the repo)', v_mapped, v_ignored;
END
$do$;
```

Οι τίτλοι των ελέγχων είναι ελληνικά γραμμένα ως `U&'…'` ώστε το αρχείο να μένει ASCII: «Δεν ήρθαν χιλιόμετρα από το Geotab»
και «Άγνωστη συσκευή Geotab ή χιλιομετρητής που έπεσε». Στο dry run ο owner τα βλέπει αποκωδικοποιημένα (Step 7).

Μετά: αντικατέστησε τη γραμμή `-- @@SEED@@ …` με το περιεχόμενο του
`/private/tmp/claude-501/s/218182401857/scratchpad/seed.sql` (Step 1).

`worker/migrations/drafts/122_geotab_odometer_dryrun.sql`: τα ίδια σχόλια κεφαλίδας με `DRY RUN` στην πρώτη γραμμή, το ίδιο
`DO $do$ DECLARE …`, και από `BEGIN` έως πριν το `END\n$do$;` **λέξη προς λέξη** το apply. Μετά:
```sql
  -- ===== DRY RUN ONLY: what would be written, for the owner to read, then nothing kept
  RAISE NOTICE 'devices: %', (SELECT string_agg(g.device_name || ' -> ' || coalesce(t.license_plate, '(' || g.ignored_reason || ')'), '; ' ORDER BY t.license_plate)
                              FROM public.geotab_devices g LEFT JOIN public.trucks t ON t.id = g.truck_id);
  RAISE NOTICE 'maint_plan rows: %', (SELECT count(*) FROM public.maint_plan);
  RAISE NOTICE 'check titles: %', (SELECT string_agg(id || ' ' || title, ' | ' ORDER BY id) FROM monitoring.checks WHERE id IN ('B-102','B-103'));
  RAISE EXCEPTION 'DRY RUN 122 finished: % trucks mapped, % ignored, nothing kept (deliberate error)', v_mapped, v_ignored;
END
$do$;
```
Οι NOTICE με τις πινακίδες είναι ο έλεγχος από άνθρωπο: κάθε όνομα συσκευής δίπλα σε μία πινακίδα του TMS.

`worker/migrations/drafts/122_geotab_odometer_verify.sql`:
```sql
-- 122 VERIFY - read-only, ONE row. Run after 122 (and any time after). ASCII.
-- EXPECTED after 122: applied '122 in place', mapped 25, ignored 1, exec_only_sync true, role_login true,
--   maint_plan_cols 0, checks_off 2, b54_equals_triggers true. readings_today / last_run_status move from the first night.
-- The proof of a night is readings_today = 25 and last_run_status = 'ok', never the Worker log.
SELECT CASE WHEN to_regclass('public.truck_odometer_readings') IS NOT NULL THEN '122 in place' ELSE 'before 122' END AS applied,
       CASE WHEN to_regclass('public.geotab_devices') IS NULL THEN 0 ELSE (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM public.geotab_devices WHERE truck_id IS NOT NULL', false, true, '')))[1]::text::int END AS mapped,
       CASE WHEN to_regclass('public.geotab_devices') IS NULL THEN 0 ELSE (xpath('/row/c/text()', query_to_xml('SELECT count(*) AS c FROM public.geotab_devices WHERE ignored_reason IS NOT NULL', false, true, '')))[1]::text::int END AS ignored,
       coalesce((SELECT has_function_privilege('geotab_sync', p.oid, 'EXECUTE') AND NOT has_function_privilege('anon', p.oid, 'EXECUTE')
                   AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')
                   FROM pg_proc p WHERE p.proname = 'geotab_odometer_ingest'), false) AS exec_only_sync,
       coalesce((SELECT rolcanlogin FROM pg_roles WHERE rolname = 'geotab_sync'), false) AS role_login,
       (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'maint_plan'
          AND column_name IN ('current_odometer_km','odometer_reading_date')) AS maint_plan_cols,
       (SELECT count(*) FROM monitoring.checks WHERE id IN ('B-102','B-103') AND NOT enabled) AS checks_off,
       (SELECT red_value::int FROM monitoring.checks WHERE id = 'B-54') = (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
          JOIN pg_namespace ns ON ns.oid = c.relnamespace WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND ns.nspname = 'public') AS b54_equals_triggers,
       CASE WHEN to_regclass('public.truck_odometer_readings') IS NULL THEN 0 ELSE (xpath('/row/c/text()', query_to_xml(
         $q$SELECT count(*) AS c FROM public.truck_odometer_readings WHERE reading_date = (now() AT TIME ZONE 'Europe/Athens')::date$q$, false, true, '')))[1]::text::int END AS readings_today,
       CASE WHEN to_regclass('public.geotab_sync_runs') IS NULL THEN NULL ELSE (xpath('/row/s/text()', query_to_xml(
         'SELECT status AS s FROM public.geotab_sync_runs ORDER BY id DESC LIMIT 1', false, true, '')))[1]::text END AS last_run_status;
```

`worker/migrations/drafts/122_geotab_odometer_rollback.sql`:
```sql
-- 122 ROLLBACK. One DO block, ASCII. Step 1 (always): the role cannot log in any more, the checks go off, maint_plan
-- gets its two columns and its old status view back. Step 2 (ONLY with the flag): the history is dropped - past days
-- cannot be fetched from Geotab again, so it needs an explicit decision of the owner, in the same session first:
--   SELECT set_config('geotab.drop_history', 'yes', false);
DO $do$
BEGIN
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('search_path', 'public, pg_temp', true);
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'geotab_sync') THEN ALTER ROLE geotab_sync NOLOGIN; END IF;
  UPDATE monitoring.checks SET enabled = false, disabled_reason = '122 rolled back' WHERE id IN ('B-102','B-103');

  DROP VIEW IF EXISTS public.maint_plan_status;
  ALTER TABLE public.maint_plan ADD COLUMN IF NOT EXISTS current_odometer_km integer, ADD COLUMN IF NOT EXISTS odometer_reading_date date;
  CREATE VIEW public.maint_plan_status AS
  SELECT p.id, p.truck_id, p.service_interval_km, p.last_service_date, p.last_service_odometer_km, p.current_odometer_km,
         p.odometer_reading_date, p.notes, p.created_at, p.updated_at, p.deleted_at, t.license_plate, t.brand, t.model,
         p.last_service_odometer_km + p.service_interval_km AS next_service_km,
         p.last_service_odometer_km + p.service_interval_km - p.current_odometer_km AS km_remaining
    FROM public.maint_plan p JOIN public.trucks t ON t.id = p.truck_id
   WHERE p.deleted_at IS NULL;
  REVOKE ALL ON public.maint_plan_status FROM PUBLIC, anon, authenticated;
  GRANT SELECT ON public.maint_plan_status TO service_role;

  IF current_setting('geotab.drop_history', true) = 'yes' THEN
    DELETE FROM monitoring.checks WHERE id IN ('B-102','B-103');
    DROP VIEW IF EXISTS public.v_truck_odometer;
    DROP FUNCTION IF EXISTS public.geotab_odometer_ingest(jsonb);
    DROP TABLE IF EXISTS public.truck_odometer_readings;
    DROP TABLE IF EXISTS public.geotab_devices;
    DROP TABLE IF EXISTS public.geotab_sync_runs;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'geotab_sync') THEN
      REVOKE USAGE ON SCHEMA public FROM geotab_sync;
      DROP ROLE geotab_sync;
    END IF;
    RAISE NOTICE '122 rolled back, history dropped';
  ELSE
    RAISE NOTICE '122 rolled back: geotab_sync NOLOGIN, maint_plan restored; history KEPT (no geotab.drop_history flag)';
  END IF;
  PERFORM pg_notify('pgrst', 'reload schema');
END
$do$;
```
Σημείωση για το PR: η νέα `maint_plan_status` κρατά μόνο `SELECT` στο `service_role`. Σήμερα έχει και INSERT/UPDATE κ.λπ., που
σε προβολή με JOIN δεν κάνουν τίποτα. Καμία προβολή δεν εξαρτάται από αυτήν (`pg_depend` 5/12: 0).

- [ ] **Step 5: Τρέξε τα tests**

Run: `node --test worker/test/migration-122.test.mjs`
Expected: 4 PASS, 1 skipped (`PGLITE not set`).
Αν υπάρχει PGlite (όπως στα tests της 113): `PGLITE=<path>/@electric-sql/pglite/dist/index.js node --test worker/test/migration-122.test.mjs` → 5 PASS.
Αν το PGlite δεν δέχεται κάτι (π.χ. `security_invoker`, `CONNECTION LIMIT`), **μην** αλλάξεις τη migration για χάρη του test· γράψε στο PR ποιο κομμάτι δεν ελέγχθηκε τοπικά.

- [ ] **Step 6: Commit + PR-A + review**

```bash
git add geotab-sync/tools/seed-sql.mjs worker/migrations/drafts/122_geotab_odometer*.sql worker/test/migration-122.test.mjs
git commit -m "122 draft: Geotab odometer history, ingest function, geotab_sync role, view, checks"
git push -u origin HEAD
gh pr create --fill
```
`/code-review xhigh` στο PR· ευρήματα και διορθώσεις στο σώμα του PR.

- [ ] **Step 7: Dry run → έγκριση → εκτέλεση (owner, μετά τις 15:00)**

1. Ο owner τρέχει το `122_geotab_odometer_dryrun.sql` στον SQL editor. Expected: NOTICE με 26 ζεύγη «συσκευή → πινακίδα», `maint_plan rows: 0`, οι δύο τίτλοι στα ελληνικά, και το σφάλμα `DRY RUN 122 finished: 25 trucks mapped, 1 ignored, nothing kept (deliberate error)`.
2. Ο owner διαβάζει τα 26 ζεύγη· **ρητό «ναι» στη συνομιλία**.
3. Μετά τις 15:00 τρέχει το `122_geotab_odometer.sql`, και μετά `ALTER ROLE geotab_sync PASSWORD '…';` (μόνο στον editor).
4. Verify: `122_geotab_odometer_verify.sql` → `122 in place · 25 · 1 · true · true · 0 · 2 · true · 0 · NULL`.
5. `git mv worker/migrations/drafts/122_geotab_odometer*.sql worker/migrations/` σε commit του ίδιου PR.

---

### Task 3: Ο sync Worker `petras-geotab-sync`

**Files:**
- Create: `geotab-sync/src/index.js`, `geotab-sync/wrangler.toml`, `geotab-sync/README.md`
- Test: `geotab-sync/test/sync.test.mjs`

**Interfaces:**
- Consumes: `authenticate`, `readOdometers`, `buildPayload` (Task 1)· `geotab_odometer_ingest(jsonb)` (Task 2)
- Produces: `runSync(env, deps) → Promise<{dry_run: true, payload} | ingestResult>` όπου
  `deps = { fetch, sleep(ms), now() → ISO string, ingest(payload) → Promise<object> }`

- [ ] **Step 1: Γράψε το test που αποτυγχάνει**

`geotab-sync/test/sync.test.mjs`:
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runSync } from '../src/index.js';

const ENV = { GEOTAB_DATABASE: 'petrasgroup', GEOTAB_USER: 'u', GEOTAB_PASSWORD: 'SECRET-PW', ODOMETER_DIAGNOSTIC: 'DiagnosticOdometerAdjustmentId', DRY_RUN: '0' };
const NOW = '2026-12-06T00:30:00.000Z';

const geotab = ({ failAuth = 0 } = {}) => {
  let auth = 0;
  return async (_url, init) => {
    const b = JSON.parse(init.body);
    const json = (x) => ({ ok: true, status: 200, json: async () => x });
    if (b.method === 'Authenticate') {
      auth++;
      if (auth <= failAuth) return { ok: false, status: 503, json: async () => ({}) };
      return json({ result: { path: 'ThisServer', credentials: { sessionId: 's' } } });
    }
    if (b.method === 'Get') return json({ result: [{ id: 'b1', name: 'KZH1234' }] });
    return json({ result: [[{ data: 503000400, dateTime: '2026-12-05T18:00:00.000Z' }]] });
  };
};
const deps = (over = {}) => {
  const d = { fetch: geotab(), sleep: async () => { d.slept = (d.slept || 0) + 1; }, now: () => NOW, ingested: [],
    ingest: async (p) => { d.ingested.push(p); return { status: 'ok' }; }, ...over };
  return d;
};

test('a good night: one ingest call with the device and its metres', async () => {
  const d = deps();
  assert.deepEqual(await runSync(ENV, d), { status: 'ok' });
  assert.equal(d.ingested.length, 1);
  assert.deepEqual(d.ingested[0].devices[0], { device_id: 'b1', name: 'KZH1234', plate: null, vin: null, odometer_m: 503000400, read_at: '2026-12-05T18:00:00.000Z' });
  assert.equal(d.ingested[0].error, null);
});

test('Geotab down once: waits and retries, then ingests normally', async () => {
  const d = deps({ fetch: geotab({ failAuth: 1 }) });
  await runSync(ENV, d);
  assert.equal(d.slept, 1);
  assert.equal(d.ingested[0].devices.length, 1);
});

test('Geotab down twice: ingests a failed run with the error, never with the password', async () => {
  const d = deps({ fetch: geotab({ failAuth: 2 }) });
  await runSync(ENV, d);
  assert.deepEqual(d.ingested[0].devices, []);
  assert.equal(d.ingested[0].error, 'Geotab Authenticate: HTTP 503');
  assert.doesNotMatch(JSON.stringify(d.ingested[0]), /SECRET-PW/);
});

test('DRY_RUN=1 reads Geotab and does not write', async () => {
  const d = deps();
  const r = await runSync({ ...ENV, DRY_RUN: '1' }, d);
  assert.equal(r.dry_run, true);
  assert.equal(r.payload.devices.length, 1);
  assert.equal(d.ingested.length, 0);
});

test('a missing secret or diagnostic is an error before any call, not an empty night', async () => {
  const d = deps();
  await assert.rejects(runSync({ ...ENV, GEOTAB_PASSWORD: '' }, d), /missing GEOTAB_PASSWORD/);
  await assert.rejects(runSync({ ...ENV, ODOMETER_DIAGNOSTIC: '' }, d), /missing ODOMETER_DIAGNOSTIC/);
  assert.equal(d.ingested.length, 0);
});

test('the database refusing the ingest is thrown, so the cron run shows as failed in Workers Logs', async () => {
  const d = deps({ ingest: async () => { throw new Error('connection refused'); } });
  await assert.rejects(runSync(ENV, d), /connection refused/);
});
```

- [ ] **Step 2: Τρέξε, πρέπει να αποτύχει**

Run: `cd geotab-sync && node --test test/sync.test.mjs`
Expected: FAIL, `Cannot find module '../src/index.js'`.

- [ ] **Step 3: Υλοποίηση**

`geotab-sync/src/index.js`:
```js
// petras-geotab-sync: once a night, every truck's odometer from MyGeotab into Supabase (spec
// docs/superpowers/specs/2026-12-05-geotab-odometer-design.md). Cron only; fetch answers 404 (no public endpoint).
// One database call per night, as the role geotab_sync, which may only EXECUTE geotab_odometer_ingest: every rule
// lives in that function, this Worker only reads Geotab and hands the payload over.
// If this breaks, check B-102 says so the next morning: what alarms is the silence, not only the error.
import postgres from 'postgres';
import { authenticate, readOdometers } from './geotab.js';
import { buildPayload } from './payload.js';

const RETRY_MS = 2 * 60 * 1000;
const REQUIRED = ['GEOTAB_DATABASE', 'GEOTAB_USER', 'GEOTAB_PASSWORD', 'ODOMETER_DIAGNOSTIC'];

async function readAll(env, deps, startedAt) {
  const session = await authenticate(deps.fetch, { database: env.GEOTAB_DATABASE, userName: env.GEOTAB_USER, password: env.GEOTAB_PASSWORD });
  const { devices, results } = await readOdometers(deps.fetch, session, env.ODOMETER_DIAGNOSTIC, deps.now());
  return buildPayload({ startedAt, devices, results });
}

export async function runSync(env, deps) {
  for (const k of REQUIRED) if (!env[k]) throw new Error(`missing ${k}`);
  const startedAt = deps.now();
  let payload;
  try {
    payload = await readAll(env, deps, startedAt);
  } catch (first) {
    console.warn(`geotab read failed, retrying in 2 min: ${first.message}`);
    await deps.sleep(RETRY_MS);
    try {
      payload = await readAll(env, deps, startedAt);
    } catch (second) {
      // the failed night is WRITTEN (status failed), so the table says it, not only the log
      payload = buildPayload({ startedAt, error: String(second.message || second).slice(0, 500) });
    }
  }
  if (env.DRY_RUN === '1') {
    console.log(JSON.stringify({ dry_run: true, started_at: payload.started_at, error: payload.error,
      devices: payload.devices.map((d) => ({ name: d.name, km: d.odometer_m == null ? null : Math.round(d.odometer_m / 1000), read_at: d.read_at })) }));
    return { dry_run: true, payload };
  }
  const result = await deps.ingest(payload);
  console.log(JSON.stringify({ ingest: result }));
  return result;
}

function realDeps(env) {
  return {
    fetch: (url, init) => fetch(url, init),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: () => new Date().toISOString(),
    async ingest(payload) {
      // prepare: false — Supabase's transaction pooler does not keep prepared statements
      const sql = postgres(env.SYNC_DB_URL, { prepare: false, max: 1, connect_timeout: 15 });
      try {
        const [row] = await sql`select geotab_odometer_ingest(${JSON.stringify(payload)}::jsonb) as r`;
        return row.r;
      } finally {
        await sql.end({ timeout: 5 });
      }
    },
  };
}

export default {
  async scheduled(_event, env, ctx) {
    if (!env.SYNC_DB_URL && env.DRY_RUN !== '1') throw new Error('missing SYNC_DB_URL');
    ctx.waitUntil(runSync(env, realDeps(env)).catch((e) => {
      console.error(`geotab sync failed: ${e.message}`);
      throw e;
    }));
  },
  async fetch() {
    return new Response('not found', { status: 404 });
  },
};
```

- [ ] **Step 4: Τρέξε τα tests**

Run: `cd geotab-sync && node --test test/*.test.mjs`
Expected: PASS, 17 tests (6 + 5 + 6).

- [ ] **Step 5: Ρύθμιση Worker**

`geotab-sync/wrangler.toml` (η τιμή `ODOMETER_DIAGNOSTIC` = ο νικητής της μέτρησης 1α, Task 1 Step 7):
```toml
# petras-geotab-sync — spec docs/superpowers/specs/2026-12-05-geotab-odometer-design.md
# Secrets (set by the owner with `npx wrangler secret put <NAME>`, never in this file):
#   GEOTAB_DATABASE, GEOTAB_USER, GEOTAB_PASSWORD (the View-only TMS user), SYNC_DB_URL (pooler URL as geotab_sync)
name = "petras-geotab-sync"
main = "src/index.js"
compatibility_date = "2026-12-01"
compatibility_flags = ["nodejs_compat"]
workers_dev = false
preview_urls = false

[triggers]
# 00:30 UTC = 02:30 Athens in winter, 03:30 in summer; either way before the 02:10 UTC daily checks of the NEXT night
crons = ["30 0 * * *"]

[vars]
# "1" = read Geotab and log, write nothing (first night, spec step 3). "0" from the first live night.
DRY_RUN = "1"
ODOMETER_DIAGNOSTIC = "DiagnosticOdometerAdjustmentId"

[observability]
enabled = true
```

`geotab-sync/README.md`:
```markdown
# petras-geotab-sync

Nightly (00:30 UTC) MyGeotab odometer of every truck → `geotab_odometer_ingest` in Supabase.
Spec: `docs/superpowers/specs/2026-12-05-geotab-odometer-design.md`. Not part of the production Worker and not under
its guard: a separate deploy, after 15:00, from the PR worktree.

- Tests: `npm test`
- Deploy: `npm install && npx wrangler deploy`
- Run once by hand (Cloudflare's network, nothing public): `npx wrangler dev --remote --test-scheduled`, then
  `curl "http://localhost:8787/__scheduled?cron=30+0+*+*+*"`
- Proof of a night (in the table, never the log): `SELECT status, readings_written FROM geotab_sync_runs ORDER BY id DESC LIMIT 1;`
- Stop: empty `crons` and deploy, or `npx wrangler delete petras-geotab-sync`; then `enabled = false` on B-102 / B-103.
- Revoke database access: `ALTER ROLE geotab_sync NOLOGIN;`
```

- [ ] **Step 6: Commit + PR-B + review**

```bash
git add geotab-sync/src/index.js geotab-sync/wrangler.toml geotab-sync/README.md geotab-sync/test/sync.test.mjs
git commit -m "geotab-sync: nightly Worker (cron 00:30 UTC), DRY_RUN first"
git push -u origin HEAD
gh pr create --fill
```
`/code-review xhigh`.

- [ ] **Step 7: Πρώτη νύχτα σε DRY_RUN (μετά την εκτέλεση της 122, μετά τις 15:00)**

1. Ο owner: `cd geotab-sync && npm install && for k in GEOTAB_DATABASE GEOTAB_USER GEOTAB_PASSWORD SYNC_DB_URL; do npx wrangler secret put $k; done`
2. `npx wrangler deploy` (από το worktree του PR-B).
3. Χειροκίνητη δοκιμή: `npx wrangler dev --remote --test-scheduled` και `curl "http://localhost:8787/__scheduled?cron=30+0+*+*+*"` → στο log μία γραμμή `{"dry_run":true,…}` με 26 συσκευές και km· σύγκρινε 5 φορτηγά με τη λίστα Assets.
4. Το πρωί μετά τη νύχτα: Workers Logs του `petras-geotab-sync` → η ίδια γραμμή `dry_run`. Η βάση **δεν** έχει γραμμές:
   `SELECT count(*) FROM truck_odometer_readings;` → `0`.

- [ ] **Step 8: Πρώτη ζωντανή νύχτα**

1. `DRY_RUN = "0"` στο `wrangler.toml`, commit στο PR-B, `npx wrangler deploy`.
2. Το πρωί, **η απόδειξη είναι ο πίνακας**: verify της 122 → `readings_today = 25`, `last_run_status = 'ok'`.
3. Με έγκριση owner (εγγραφή στη βάση):
   `UPDATE monitoring.checks SET enabled = true, disabled_reason = NULL WHERE id IN ('B-102','B-103');`
   Επαλήθευση: `SELECT id, enabled FROM monitoring.checks WHERE id IN ('B-102','B-103');` → δύο `true`.
4. Κριτήρια αποδοχής του spec: 3 νύχτες × 25, δείγμα 5 φορτηγών ±1 χλμ τη 2η και 3η νύχτα· δεύτερη εκτέλεση την ίδια μέρα (το `curl` του Step 7, με `DRY_RUN = "0"`) → ο αριθμός γραμμών της ημέρας μένει 25.
5. Λάθος κωδικός (κριτήριο του spec): τοπικά, `.dev.vars` με λάθος `GEOTAB_PASSWORD` και `DRY_RUN=0` σε `wrangler dev --remote --test-scheduled` → νέα γραμμή `failed` στο `geotab_sync_runs` με `error` χωρίς τον κωδικό.

---

### Task 4: Worker παραγωγής: ανάγνωση της `v_truck_odometer`

**Files:**
- Modify: `worker/src/index.js` (`TABLES`, μετά το `tbllPbPPd6N3zEZF1` MAINT_HISTORY· `PERMISSIONS` owner / management / accountant / dispatcher)
- Modify: `worker/tools/worker-guard.mjs`, `worker/guard-flags.txt`
- Test: `worker/test/worker-guard-odo.test.mjs`

**Interfaces:**
- Consumes: `v_truck_odometer` (Task 2)
- Produces: facade id `tblOdo4Kq9GtXm2Lw` («TRUCK ODOMETER») με πεδία `Truck` (σύνδεση), `"Odometer km"`, `"Read At"`, `"Checked At"`, `Source`, `Decreased`, `"Checked Age Hours"`· σημάδι φρουρού `--odo`

Πριν: `git fetch origin && git merge origin/main` (οδηγία ValueDriven 5/12). Αν το `--davail` δεν είναι πια το τελευταίο σημάδι του φρουρού, το `--odo` μπαίνει **μετά το τελευταίο**· τότε αλλάζουν ανάλογα ο αριθμός ορισμάτων, η εξάρτηση `odo 1 needs <τελευταίο> 1`, το `BASE` και οι αριθμοί σημαδιών του test.

- [ ] **Step 1: Γράψε το test που αποτυγχάνει**

`worker/test/worker-guard-odo.test.mjs`:
```js
// worker/tools/worker-guard.mjs --odo (122, owner 5/12/2026: MyGeotab truck odometers, read only): the facade map
// `pg: "v_truck_odometer"` exactly once. --odo 0 before that deploy, --odo 1 after it; only after --davail 1 (one chain).
// Plus the read-only promise: GET only, for four roles, never warehouse.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const TOOL = path.join(here, '..', 'tools', 'worker-guard.mjs');
const index = readFileSync(path.join(here, '..', 'src', 'index.js'), 'utf8');
const rules = readFileSync(path.join(here, '..', 'src', 'import-rules.mjs'), 'utf8');
const parser = readFileSync(path.join(here, '..', '..', 'core', 'dkv-parser.js'), 'utf8');
const dir = mkdtempSync(path.join(tmpdir(), 'worker-guard-odo-'));
const write = (name, text) => { const f = path.join(dir, name); writeFileSync(f, text); return f; };
const run = (file, ...args) => {
  const r = spawnSync(process.execPath, [TOOL, file, ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
};
const PLAN = /\nvar PLAN_WRITES_OPEN = true;\n/.test(index) ? '2' : '1';
const BASE = ['--plan', PLAN, '--handover', '1', '--f3', '1', '--f5', '1', '--edit', '1', '--invoiced', '1', '--rate2', '1', '--self', '1',
  '--road', '1', '--wchk', '1', '--dkv', '1', '--pnlp', '1', '--pmiss', '1', '--ifs', '1', '--pnl', '1', '--plain', '1', '--seq', '1', '--chg', '1', '--odr', '1',
  '--davail', '1'];
const bundle = index + '\n' + rules + '\n' + parser;
const MARK = 'pg: "v_truck_odometer"';
const BUNDLE = write('bundle.js', bundle);
const BEFORE = write('before.js', bundle.split(MARK).join('pg: "v_truck_odometer_gone"'));
const TWICE = write('twice.js', bundle + '\n' + MARK + ',\n');

test('a bundle of this source: --odo 1 → GUARD OK (52 markers, …, davail=1, odo=1); --odo 0 stops on the one row', () => {
  assert.equal(index.split(MARK).length - 1, 1);
  let r = run(BUNDLE, ...BASE, '--odo', '1');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /GUARD OK \(52 markers, .*davail=1, odo=1\)/);
  r = run(BUNDLE, ...BASE, '--odo', '0');
  assert.equal(r.code, 1, r.out);
  assert.equal((r.out.match(/^STOP /gm) || []).length, 1);
});

test('the Worker before it: --odo 0 OK, --odo 1 STOP; twice = STOP; without --odo as before (51)', () => {
  assert.equal(run(BEFORE, ...BASE, '--odo', '0').code, 0);
  assert.equal(run(BEFORE, ...BASE, '--odo', '1').code, 1);
  assert.equal(run(TWICE, ...BASE, '--odo', '1').code, 1);
  const r = run(BEFORE, ...BASE);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /GUARD OK \(51 markers, .*davail=1\) /);
});

test('usage: --odo 1 needs --davail 1; a wrong flag name or value, or a flag after it, is exit 2, never OK', () => {
  const noDavail = BASE.slice(0, -1).concat('0');
  assert.equal(run(BUNDLE, ...noDavail, '--odo', '1').code, 2);
  assert.equal(run(BUNDLE, ...BASE, '--odox', '1').code, 2);
  assert.equal(run(BUNDLE, ...BASE, '--odo', '2').code, 2);
  assert.equal(run(BUNDLE, ...BASE, '--odo', '1', '--zz', '1').code, 2);
});

test('nobody writes the odometer view through the facade: GET only for four roles, warehouse not at all', () => {
  const start = index.indexOf('var PERMISSIONS = {');
  const perms = index.slice(start, index.indexOf('\n};', start));
  const lines = perms.split('\n').filter((l) => /^\s+v_truck_odometer:/.test(l));
  assert.equal(lines.length, 4, 'owner, management, accountant, dispatcher');
  for (const l of lines) assert.match(l, /v_truck_odometer: \["GET"\],?$/);
  assert.doesNotMatch(perms.slice(perms.indexOf('\n  warehouse: {')), /v_truck_odometer/);
});
```

- [ ] **Step 2: Τρέξε, πρέπει να αποτύχει**

Run: `node --test worker/test/worker-guard-odo.test.mjs`
Expected: FAIL (το σημάδι δεν υπάρχει, το `--odo` δίνει exit 2).

- [ ] **Step 3: Η γραμμή στο `TABLES`** (αμέσως μετά το κλείσιμο του `tbllPbPPd6N3zEZF1: { … },`)

```js
  // TRUCK ODOMETER (122, owner 5/12/2026): the current odometer of each truck, derived by the view from the nightly
  // MyGeotab history. READ ONLY for every role (see PERMISSIONS): the only writer is the separate Worker
  // petras-geotab-sync through geotab_odometer_ingest. Labels checked against the view's columns.
  tblOdo4Kq9GtXm2Lw: {
    name: "TRUCK ODOMETER",
    pg: "v_truck_odometer",
    fields: {
      "Odometer km": "odometer_km",
      "Read At": "read_at",
      "Checked At": "checked_at",
      Source: "source",
      Decreased: "decreased",
      "Checked Age Hours": "checked_age_hours"
    },
    links: {
      Truck: { column: "truck_id", table: "trucks" }
    }
  },
```
Έλεγξε ότι το μοτίβο `links` είναι ίδιο με του `Truck` στο MAINT_HISTORY (`grep -n 'Truck: {' worker/src/index.js`) και ακολούθησε εκείνη τη μορφή αν διαφέρει.

- [ ] **Step 4: `PERMISSIONS`**: μία γραμμή σε καθέναν από τους owner, management, accountant, dispatcher (στον owner δίπλα στο `order_documents: ["GET"]`, στους άλλους δίπλα στη γραμμή `trucks`):

```js
    // 122: read only for everyone, owner included — a wildcard "*" would open POST/PATCH/DELETE on the view by itself
    // (facade trap 3); the only writer is petras-geotab-sync through the database function
    v_truck_odometer: ["GET"],
```
Ο warehouse **δεν** παίρνει γραμμή (δεν βλέπει φορτηγά σήμερα· χωρίς `*` = 403).

- [ ] **Step 5: Ο φρουρός** (`worker/tools/worker-guard.mjs`)

1. Στη γραμμή `// Usage:` και στο μήνυμα `usage:`: `[--davail 0|1]` → `[--davail 0|1 [--odo 0|1]]` (ένα `]` ακόμη στο τέλος της αλυσίδας), και στο μήνυμα `, davail 1 needs odr 1` → `, davail 1 needs odr 1, odo 1 needs davail 1`.
2. Στα σχόλια των σημαδιών, μετά το `--davail`:
```js
//   --odo    optional, only after --davail (122, owner 5/12/2026: MyGeotab truck odometers, read only): the facade map
//            `pg: "v_truck_odometer"` - exactly once. 0 = before that deploy, 1 = after it; 1 needs --davail 1. Deploy
//            it ONLY after 122 ran (a Worker reading a missing view answers 500). Without it: as before.
```
3. Destructuring: `…, daFlag, daArg] = args;` → `…, daFlag, daArg, ooFlag, ooArg] = args;`· στο σχόλιο από κάτω «forty-one with --davail» → «forty-one with --davail, forty-three with --odo».
4. Στον έλεγχο: `[5, 7, …, 39, 41]` → `[5, 7, …, 39, 41, 43]`, η γραμμή του `--davail` γίνεται `(args.length >= 41 && (…))`, και από κάτω της:
```js
    || (args.length === 43 && (ooFlag !== '--odo' || !['0', '1'].includes(ooArg) || (ooArg === '1' && daArg !== '1')))
```
5. Μετά το μπλοκ `davail`:
```js
const odo = ooFlag === undefined ? null : Number(ooArg);
if (odo !== null) {
  // 122 (owner 5/12): the facade table of v_truck_odometer; a bundle without it answers 404 to the trucks card
  rows.push(['pg: "v_truck_odometer" (χιλιόμετρα Geotab, 122)', count('pg: "v_truck_odometer"'), (n) => (odo === 1 ? n === 1 : n === 0)]);
}
```
6. Στο `GUARD OK (…)`, αμέσως μετά το `${davail !== null ? `, davail=${davail}` : ''}`: `${odo !== null ? `, odo=${odo}` : ''}`.

`worker/guard-flags.txt`: ` --odo 1` στο τέλος της γραμμής (το `guard-flags.test.mjs` απαιτεί όλα τα σημάδια του φρουρού· με τη γραμμή TABLES στον κώδικα, το `--odo 1` περνά).

- [ ] **Step 6: Τρέξε όλα τα tests του Worker**

Run: `node --test worker/test/*.test.mjs`
Expected: 0 αποτυχίες· `worker-guard-odo` 4 PASS, `guard-flags` PASS.
Και: `node --test tests/*.test.js tests/*.test.mjs` → 0 αποτυχίες.

- [ ] **Step 7: Commit** (στο ίδιο branch με την Εργασία 5· ένα PR-C)

```bash
git add worker/src/index.js worker/tools/worker-guard.mjs worker/guard-flags.txt worker/test/worker-guard-odo.test.mjs
git commit -m "worker: read-only TRUCK ODOMETER (v_truck_odometer), GET for four roles, guard --odo"
```

- [ ] **Step 8: Deploy (μετά την πρώτη ζωντανή νύχτα, μετά τις 15:00, από το worktree του PR-C)**

```bash
git fetch origin && git merge origin/main
node --test worker/test/*.test.mjs
cd worker && npx wrangler deploy --dry-run --outdir /private/tmp/claude-501/s/218182401857/scratchpad/odo-bundle
node tools/worker-guard.mjs /private/tmp/claude-501/s/218182401857/scratchpad/odo-bundle/index.js $(grep -v '^#' guard-flags.txt | head -1)
```
Expected: `GUARD OK (52 markers, … odo=1)`. Μετά `CLOUDFLARE_API_TOKEN=$CF_API_TOKEN npx wrangler deploy` (το `predeploy-check` τρέχει μόνο του), λήψη από CF, φρουρός ξανά, bindings πριν/μετά μέσω CF API. Smoke ως owner: `GET` στο `tblOdo4Kq9GtXm2Lw` → 25 εγγραφές· `POST` στο ίδιο → 403.
Rollback: `wrangler rollback <προηγούμενο>` → φρουρός με `--odo 0`.

---

### Task 5: Front end: κάρτα φορτηγού και στήλη «Χλμ»

**Files:**
- Create: `core/odometer-view.js`
- Test: `tests/odometer-view.test.js`
- Modify: `config.js` (κάτω από τη γραμμή `MAINT_HISTORY:`), `core/entity.js` (στήλες trucks ~457, κλήση enrichment ~895, `_enrichWorkshopsV2` ~1226, κάρτα ~2222, κλήση φόρτωσης ~2283, `_loadEntityCardMaint` ~2326, CSS των `.ecard-km`), `app.html`, `sw.js`

**Interfaces:**
- Consumes: facade `tblOdo4Kq9GtXm2Lw` (Task 4)
- Produces: `OdometerView.cardHtml(fields, nowMs) → string`, `OdometerView.listKm(fields) → number | null`,
  `OdometerView.athens(iso) → {day, time}`· `TABLES.TRUCK_ODOMETER`

Πριν: skill `ux-engine:ux-auditor` πάνω στην κάρτα, και screenshots της σημερινής κάρτας και λίστας στα 1280 / 1440 / 1920.

- [ ] **Step 1: Γράψε το test που αποτυγχάνει**

`tests/odometer-view.test.js`:
```js
// tests/odometer-view.test.js — run: node --test tests/odometer-view.test.js
// core/odometer-view.js: the truck card's odometer text (spec 122, owner 5/12/2026).
'use strict';
process.env.TZ = 'Europe/Athens';
const { test } = require('node:test');
const assert = require('node:assert');
const OV = require('../core/odometer-view.js');

const NOW = Date.parse('2026-12-05T08:00:00Z'); // Σάβ 5/12 10:00 Athens
const F = { 'Odometer km': 503000, 'Read At': '2026-12-04T16:00:00Z', 'Checked At': '2026-12-05T00:30:00Z', Decreased: false };

test('athens: weekday and day/month in Athens time', () => {
  assert.deepStrictEqual(OV.athens('2026-12-05T00:30:00Z'), { day: 'Σάβ 5/12', time: '02:30' });
});

test('fresh reading: big number, «Geotab · ελέγχθηκε», and the last movement when it is another day', () => {
  const h = OV.cardHtml(F, NOW);
  assert.match(h, /<span class="ecard-km-num">503\.000<\/span>/);
  assert.match(h, /Geotab · ελέγχθηκε Σάβ 5\/12 02:30 · τελευταία κίνηση Παρ 4\/12/);
  assert.doesNotMatch(h, /ecard-km-stale|ecard-odo-sign/);
});

test('same day: no «τελευταία κίνηση»', () => {
  assert.doesNotMatch(OV.cardHtml({ ...F, 'Read At': '2026-12-05T00:10:00Z' }, NOW), /τελευταία κίνηση/);
});

test('checked more than 48 hours ago: red line «δεν έχει ενημερωθεί από …»', () => {
  const h = OV.cardHtml({ ...F, 'Checked At': '2026-12-03T00:30:00Z' }, NOW);
  assert.match(h, /class="ecard-km-sub ecard-km-stale">δεν έχει ενημερωθεί από Πέμ 3\/12</);
});

test('decreased: the «!» sign with its message on hover, no text on the page', () => {
  const h = OV.cardHtml({ ...F, Decreased: true }, NOW);
  assert.match(h, /<span class="ecard-odo-sign" title="Ο χιλιομετρητής έπεσε σε σχέση με την προηγούμενη μέρα· έλεγξε τη συσκευή">!<\/span>/);
});

test('listKm: the number, or null for a missing or non-numeric value (the list shows «—», never 0)', () => {
  assert.strictEqual(OV.listKm(F), 503000);
  assert.strictEqual(OV.listKm({}), null);
  assert.strictEqual(OV.listKm({ 'Odometer km': '' }), null);
});
```

- [ ] **Step 2: Τρέξε, πρέπει να αποτύχει**

Run: `node --test tests/odometer-view.test.js`
Expected: FAIL, `Cannot find module '../core/odometer-view.js'`.

- [ ] **Step 3: Υλοποίηση `core/odometer-view.js`**

```js
// ═══════════════════════════════════════════════════════════════════════
// ODOMETER VIEW — the truck card's odometer text (global OdometerView)
// Spec docs/superpowers/specs/2026-12-05-geotab-odometer-design.md (owner 5/12/2026).
// Freshness is measured on Checked At (when the TMS asked Geotab), never on Read At (when the truck last moved): a
// truck parked over the weekend is fresh, a broken sync is not. Pure: no DOM, no clock (nowMs is passed in).
// ═══════════════════════════════════════════════════════════════════════
(function () {
'use strict';
const DAYS = ['Κυρ', 'Δευ', 'Τρί', 'Τετ', 'Πέμ', 'Παρ', 'Σάβ'];
const STALE_MS = 48 * 3600 * 1000;
const DECREASED_MSG = 'Ο χιλιομετρητής έπεσε σε σχέση με την προηγούμενη μέρα· έλεγξε τη συσκευή';

function athens(iso) {
  const d = new Date(new Date(iso).toLocaleString('en-US', { timeZone: 'Europe/Athens' }));
  const pad = (n) => String(n).padStart(2, '0');
  return { day: `${DAYS[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

function listKm(f) {
  const v = f && f['Odometer km'];
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function cardHtml(f, nowMs) {
  const km = listKm(f);
  const checked = athens(f['Checked At']);
  const read = athens(f['Read At']);
  const stale = nowMs - Date.parse(f['Checked At']) > STALE_MS;
  const sign = f['Decreased'] ? `<span class="ecard-odo-sign" title="${DECREASED_MSG}">!</span>` : '';
  const sub = stale
    ? `<div class="ecard-km-sub ecard-km-stale">δεν έχει ενημερωθεί από ${checked.day}</div>`
    : `<div class="ecard-km-sub">Geotab · ελέγχθηκε ${checked.day} ${checked.time}${read.day !== checked.day ? ` · τελευταία κίνηση ${read.day}` : ''}</div>`;
  return `<div class="ecard-km"><span class="ecard-km-num">${km == null ? '—' : km.toLocaleString('el-GR')}</span><span class="ecard-km-unit">χλμ</span>${sign}</div>${sub}`;
}

const OdometerView = Object.freeze({ athens, listKm, cardHtml });
if (typeof module !== 'undefined') module.exports = OdometerView; else window.OdometerView = OdometerView;
})();
```

- [ ] **Step 4: Τρέξε το test**

Run: `node --test tests/odometer-view.test.js`
Expected: PASS, 6 tests.

- [ ] **Step 5: `config.js`** (κάτω από `MAINT_HISTORY: 'tbllPbPPd6N3zEZF1',`)

```js
  // 122 (owner 5/12/2026): current odometer per truck, nightly from MyGeotab; read only for every role
  TRUCK_ODOMETER: 'tblOdo4Kq9GtXm2Lw',
```

- [ ] **Step 6: `core/entity.js`: κάρτα**

1. Η ενότητα «Χιλιόμετρα» (~2222) παίρνει δύο θέσεις:
```js
      ${cfg.cardKm ? `<div class="ecard-sec">
        <div class="ecard-sec-title">Χιλιόμετρα</div>
        <div class="ecard-sec-body" id="ec_${recId}_km"><div id="ec_${recId}_kmgeo">Φόρτωση…</div><div id="ec_${recId}_kmsvc"></div></div>
      </div>` : ''}
```
2. Δίπλα στο `if (cfg.cardMaint) _loadEntityCardMaint(entityKey, rec);` (~2283):
```js
  if (cfg.cardKm) _loadEntityCardOdometer(rec);
```
3. Νέα συνάρτηση, πάνω από το `async function _loadEntityCardMaint`:
```js
// Χιλιόμετρα από το Geotab (122, owner 5/12): the number comes ONLY from v_truck_odometer; the service reading below
// stays an event of the service, not a second current odometer (principle 3). A failed read says so — never 0,
// never empty (principle 1). No row = the truck has no Geotab device (7 active trucks on 5/12).
async function _loadEntityCardOdometer(rec) {
  const el = () => document.getElementById(`ec_${rec.id}_kmgeo`);
  try {
    if (typeof OdometerView === 'undefined') throw new Error('core/odometer-view.js not loaded');
    const rows = await atGetAll(TABLES.TRUCK_ODOMETER, {}, true);
    const e = el();
    if (!e) return;
    const row = rows.find((r) => (r.fields['Truck'] || [])[0] === rec.id);
    e.innerHTML = row ? OdometerView.cardHtml(row.fields, Date.now()) : `<div class="ecard-empty">Δεν υπάρχει συσκευή Geotab.</div>`;
  } catch (err) {
    const e = el();
    if (e) e.innerHTML = `<div class="ecard-fail">⚠ Δεν φορτώθηκαν τα χιλιόμετρα.</div>`;
    if (typeof logError === 'function') logError(err, 'entity card: odometer');
  }
}
```
4. Στο `_loadEntityCardMaint` (~2326), το μπλοκ `kmEl` γράφει πια στη δεύτερη θέση και μόνο τη μικρή γραμμή:
```js
    const kmEl = document.getElementById(`ec_${recId}_kmsvc`);
    if (kmEl) {
      // The service reading is the odometer ON THE DAY OF THE SERVICE (maint_history), kept as a second small line
      // under the Geotab number (spec 122). Absent → nothing: the Geotab line above already speaks for the truck.
      const withOdo = mine.filter(r => r.fields['Odometer km'] != null && r.fields['Odometer km'] !== '');
      kmEl.innerHTML = withOdo.length
        ? `<div class="ecard-km-sub">τελευταία ένδειξη σε σέρβις · ${parseFloat(withOdo[0].fields['Odometer km']).toLocaleString('el-GR')} χλμ · ${_ecDate(withOdo[0].fields['Date'])}</div>`
        : '';
    }
```
(Το παλιό σχόλιο «NOT a live odometer: 72/1091 …» φεύγει μαζί με τον κώδικα που περιέγραφε.)

5. CSS, δίπλα στους κανόνες `.ecard-km` (`grep -n "ecard-km-sub{" core/entity.js`):
```css
.ecard-km-stale{color:var(--danger,#B91C1C)}
.ecard-odo-sign{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;margin-left:6px;border-radius:50%;background:var(--danger,#B91C1C);color:#fff;font-size:11px;font-weight:700;cursor:help;vertical-align:middle}
```
Αν υπάρχει ήδη κλάση για το «!» (`grep -rn '>!</span>' core modules | head`), χρησιμοποίησε εκείνη και άλλαξε ανάλογα το test.

- [ ] **Step 7: `core/entity.js`: στήλη «Χλμ»**

1. Στις στήλες του `trucks` (~457), μετά το `Tare Weight kg`:
```js
      // keepEmpty: filled by _enrichTrucksOdometer AFTER the first paint (122). «—» when no reading, never 0.
      { field: '_odoKm',              label: 'Χλμ', type: 'number', keepEmpty: true },
```
2. Δίπλα στο `if (entityKey === 'workshops') _enrichWorkshopsV2(entityKey, records);` (~895):
```js
    if (entityKey === 'trucks') _enrichTrucksOdometer(entityKey, records);
```
3. Νέα συνάρτηση μετά το `_enrichWorkshopsV2`:
```js
// Χλμ column of the trucks list (122): one read of v_truck_odometer, attached in memory, one re-render. Same guards as
// _enrichWorkshopsV2 (the list may be gone or re-rendered by the time the read lands). A failed read keeps «—» AND
// says so on the bar — «—» alone would read as «no device» (principle 1).
async function _enrichTrucksOdometer(entityKey, trucks) {
  try {
    const rows = await safeFetch(() => atGetAll(TABLES.TRUCK_ODOMETER, {}, true), 'trucks: odometer');
    const st = _entityState[entityKey];
    if (!document.getElementById(entityKey + '_table') || !st || st.records !== trucks) return;
    if (didFail(rows)) throw new Error('odometer read failed');
    const byTruck = {};
    for (const r of rows) { const t = (r.fields['Truck'] || [])[0]; if (t) byTruck[t] = OdometerView.listKm(r.fields); }
    for (const t of trucks) if (byTruck[t.id] != null) t.fields['_odoKm'] = byTruck[t.id];
    applyEntityFilters(entityKey);
  } catch (e) {
    const bar = document.querySelector('.ev2-bar');
    if (bar && !document.getElementById('ev2_odo_warn')) {
      bar.insertAdjacentHTML('beforeend', '<span id="ev2_odo_warn" class="ecard-fail">⚠ Τα χιλιόμετρα δεν φόρτωσαν</span>');
    }
    if (typeof logError === 'function') logError(e, 'trucks odometer enrichment');
  }
}
```
Έλεγξε ότι οι στήλες `type: 'number'` στοιχίζονται δεξιά στη λίστα v2 (`grep -n "type === 'number'" core/entity.js`)· αν όχι, ακολούθησε τον μηχανισμό που ήδη χρησιμοποιεί το «Απόβαρο».

- [ ] **Step 8: `app.html` + `sw.js`**

Ζήτα από τον συντονιστή τον αριθμό `<N>` (ίδιος και στα τρία σημεία). Στο `app.html`, αμέσως πριν από τη γραμμή του `core/entity.js`:
```html
<script src="core/odometer-view.js?v=<N>"></script>
```
και `core/entity.js?v=<N>`, `config.js?v=<N>`· στο `sw.js`: `const SW_VERSION = '<N>';`.

- [ ] **Step 9: Δοκιμή με ανοιχτή οθόνη (πριν από το push)**

Τοπικός server (`.claude/launch.json`), σύνδεση ως owner:
1. Λίστα Φορτηγά: στήλη «Χλμ» με αριθμό στα 25, «—» στα φορτηγά χωρίς συσκευή. Console χωρίς σφάλματα.
2. Κάρτα φορτηγού με συσκευή: μεγάλος αριθμός, «Geotab · ελέγχθηκε …», από κάτω η ένδειξη σέρβις αν υπάρχει.
3. Κάρτα φορτηγού χωρίς συσκευή: «Δεν υπάρχει συσκευή Geotab.» + ένδειξη σέρβις.
4. Αποτυχία: μπλόκαρε στο DevTools το URL του `tblOdo4Kq9GtXm2Lw` → κάρτα «⚠ Δεν φορτώθηκαν τα χιλιόμετρα.», λίστα «⚠ Τα χιλιόμετρα δεν φόρτωσαν».
5. **Η απόδειξη στον πίνακα:** δείγμα 3 φορτηγών, ο αριθμός της οθόνης = `SELECT t.license_plate, o.odometer_km FROM v_truck_odometer o JOIN trucks t ON t.id = o.truck_id ORDER BY 1;`
6. Ως dispatcher: ίδια εικόνα (GET).
7. Screenshots πριν → μετά στα 1280 / 1440 / 1920, πίνακας διαφορών στο PR.

Πλήρης σουίτα: `node --test tests/*.test.js tests/*.test.mjs` και `node --test worker/test/*.test.mjs` → 0 αποτυχίες.

- [ ] **Step 10: Commit + PR-C + review**

```bash
git add core/odometer-view.js tests/odometer-view.test.js config.js core/entity.js app.html sw.js
git commit -m "trucks: odometer from Geotab on the card and in the list (read only)"
git push -u origin HEAD
gh pr create --fill
```
`/code-review xhigh` (το PR έχει και Worker)· ξανά αν αλλάξει. Merge ο Δημήτρης, **μετά** το deploy του Worker της Εργασίας 4 (αλλιώς η κάρτα λέει «Δεν φορτώθηκαν»).

---

### Task 6: Ίχνος (σε κάθε PR, για το δικό του κομμάτι)

**Files:**
- Create: `docs/sessions/YYYY-MM-DD-dimitris-geotab-<θέμα>.md` (έως 5 κουκκίδες)
- Modify: `docs/SESSION.md` (μόνο η δική μας γραμμή στο «Now»), `docs/DECISION_LOG.md`, `CLAUDE.md` (σημάδι φρουρού, μόνο στο PR-C)

- [ ] **Step 1: `docs/DECISION_LOG.md`** (PR-A), στη μορφή του αρχείου:
```markdown
## 2026-12-05 · MyGeotab Φ1: χιλιόμετρα ως ιστορικό, ξεχωριστός Worker, δικός ρόλος βάσης
- **Επιλογή:** νέα γραμμή ανά φορτηγό ανά ημέρα (`truck_odometer_readings`), ο τρέχων = προβολή· Worker `petras-geotab-sync`· ρόλος `geotab_sync` μόνο με `EXECUTE` στη `geotab_odometer_ingest`· diagnostic = ο νικητής της μέτρησης 1α (γράφεται με το X/25).
- **Εναλλακτικές:** στήλη στο `trucks` (χάνεται το ιστορικό)· `pg_cron` + `pg_net`· μέσα στον Worker παραγωγής· `service_role` ως κλειδί.
- **Απόδειξη:** audit 5/12 (25/25 πινακίδες)· μετρήσεις 1α/1β· spec `docs/superpowers/specs/2026-12-05-geotab-odometer-design.md`.
- **Ποιος:** owner 5/12.
```

- [ ] **Step 2: `CLAUDE.md`** (PR-C, μετά το deploy): στη λίστα σημαδιών του φρουρού, μετά το σημάδι της 120:
```markdown
   - χιλιόμετρα Geotab, μόνο ανάγνωση (122 + Worker <version id>, ζωντανό <ημέρα>): `pg: "v_truck_odometer"`, ακριβώς μία
     φορά (`--odo 1`). Επείγουσα επαναφορά: `wrangler rollback <προηγούμενο>` → φρουρός με `--odo 0`· η 122 στη βάση μένει,
     η κάρτα λέει «Δεν φορτώθηκαν τα χιλιόμετρα». Ο sync Worker `petras-geotab-sync` είναι **εκτός** φρουρού (δικό του deploy).
```
και η «σημερινή εντολή» του φρουρού με ` --odo 1` στο τέλος και τον νέο αριθμό σημαδιών.

- [ ] **Step 3: Session file + «Now»** σε κάθε PR, στο commit του PR.

---

## Self-review (5/12)

- **Κάλυψη spec:** πίνακες / συνάρτηση / ρόλος / προβολή / `maint_plan` / έλεγχοι → Task 2· sync Worker, retry, DRY_RUN, secrets → Task 3· μετρήσεις 1α/1β → Task 1· Worker παραγωγής, PERMISSIONS, φρουρός, merge ValueDriven → Task 4· κάρτα (αριθμός, ελέγχθηκε, τελευταία κίνηση, κόκκινο >48h, «!», σέρβις, χωρίς συσκευή, αποτυχία) και στήλη → Task 5· κριτήρια αποδοχής → Task 3 Step 8, Task 4 Step 8, Task 5 Step 9· επαναφορά → rollback 122, README, Task 4 Step 8.
- **Ονόματα:** `geotab_odometer_ingest`, `geotab_sync`, `v_truck_odometer`, `tblOdo4Kq9GtXm2Lw`, `TABLES.TRUCK_ODOMETER`, `OdometerView.cardHtml/listKm/athens`, `--odo`, `B-102/B-103`: ίδια σε όλες τις εργασίες.
- **Τιμές που βγαίνουν από μέτρηση, όχι κενά:** οι 26 γραμμές αντιστοίχισης (Task 2 Step 1· το test αρνείται το σημάδι `@@SEED@@`) και το `ODOMETER_DIAGNOSTIC` (Task 1 Step 7).
