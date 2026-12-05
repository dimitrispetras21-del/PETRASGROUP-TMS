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
// odometers are whole km: every separator goes («245,582» and «245.582» alike); «--» or empty is missing, not 0
const km = (v) => { const d = String(v ?? '').replace(/\D/g, ''); return d ? Number(d) : NaN; };
const assets = new Map(lines.slice(1).map((l) => { const c = split(l); return [c[iName], km(c[iOdo])]; }));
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
