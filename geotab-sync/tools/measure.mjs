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
