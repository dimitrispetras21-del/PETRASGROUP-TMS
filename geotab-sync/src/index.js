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
        // sql.json, not JSON.stringify: a string parameter cast to jsonb arrives as one jsonb STRING (seen 5/12: "devices must be an array")
        const [row] = await sql`select geotab_odometer_ingest(${sql.json(payload)}) as r`;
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
