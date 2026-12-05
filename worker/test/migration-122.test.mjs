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

  // malformed fields are skipped, never fatal: the run row survives and the good device is written
  r = await ingest({ started_at: 'not a date', error: null, devices: [
    d({ device_id: null, odometer_m: 1000, read_at: '2026-12-08T18:00:00Z' }),
    d({ device_id: dev[1].device_id, odometer_m: 100000600, read_at: 'garbage' }),
    d({ device_id: dev[0].device_id, odometer_m: 400001000, read_at: '2026-12-08T18:00:00Z' }) ] });
  assert.equal(r.devices_seen, 3);
  assert.equal(r.readings_written, 1);
  assert.equal(r.status, 'partial');
  assert.ok((await db.query(`SELECT 1 FROM geotab_sync_runs WHERE id = ${r.run_id}`)).rows.length);

  // a sold truck's reading does not make a run 'ok' while a live truck is missing
  await db.exec(`DELETE FROM geotab_devices WHERE truck_id NOT IN (${dev[0].truck_id}, ${dev[1].truck_id})`);
  await db.exec(`UPDATE trucks SET deleted_at = now() WHERE id = ${dev[1].truck_id}`);
  r = await ingest({ started_at: '2026-12-09T00:30:00Z', error: null, devices: [
    d({ device_id: dev[1].device_id, odometer_m: 100002000, read_at: '2026-12-09T18:00:00Z' }) ] });
  assert.equal(r.readings_written, 1);
  assert.equal(r.status, 'partial'); // the live truck dev[0] has no row from this run

  // a malformed payload is refused, not read as zero devices
  await assert.rejects(db.query(`SELECT geotab_odometer_ingest('{"devices": 5}'::jsonb)`), /devices must be an array/);

  // maint_plan lost its two columns
  const cols = (await db.query(`SELECT column_name FROM information_schema.columns WHERE table_name = 'maint_plan' AND column_name IN ('current_odometer_km','odometer_reading_date')`)).rows;
  assert.equal(cols.length, 0);

  // the second apply stops
  await assert.rejects(db.exec(apply), /122 already applied/);
});
