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
