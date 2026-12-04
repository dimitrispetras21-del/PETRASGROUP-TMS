// tests/sql-118-cash-once.test.js - run: node --test tests/sql-118-cash-once.test.js
// The 118 drafts (a driver's cash expense counts once in a trip's costs; ValueDriven 4/12/2026, ops T10), plain node,
// no database: every file is there, ASCII only, the dry run holds the migration's block unchanged, every file names
// the same view fingerprints, 118 changes only the two views (no table, no row), the overlap is LEAST(CASH lines with VAT,
// dl_entries.expenses) floored at 0 (dl_cash_sync, 042, writes "Exoda M" as the CASH lines' net + VAT) in the view, the proofs and verify alike, the rollback restores the old lines_net,
// and verify only reads. The Worker reads the new column for the P&L paper.
// Proven on the local copy (dump of 4/12/2026): dry run kept nothing; run: 511 trips, 111 with an overlap, 6,995.52 EUR
// counted once, profit of the 459 open trips up by exactly that; verify all true; a second run refused; rollback back
// to the old sums; a second rollback refused; 118 again after the rollback, verify all true.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
// drafts/ until the owner runs them, then one up (CLAUDE.md rule 5); never both
const file = (f) => {
  const d = path.join(ROOT, 'worker/migrations/drafts', f), m = path.join(ROOT, 'worker/migrations', f);
  if (fs.existsSync(d) && fs.existsSync(m)) throw new Error(`${f} in drafts/ AND one up`);
  return fs.existsSync(d) ? d : m;
};
const read = (f) => fs.readFileSync(file(f), 'utf8');
const P = '118_cash_counted_once';
const FILES = [`${P}.sql`, `${P}_dryrun.sql`, `${P}_rollback.sql`, `${P}_verify.sql`];
const MD5 = {
  costsBefore: '32945bb70c7f33cab47f2f0c2f8c9d2b', pnlBefore: '64e90e0dcb8d1d970b6ba7ddaed28983',
  costsAfter: 'd0c92eb6b46f4e9ccf604cc8bef7a6d3', pnlAfter: 'b18fae7231b6c80b55bbab70a09224d4', costsRb: '4212b12eb469dc8059056af4ea6f2403'
};
const OV = 'LEAST(GREATEST(COALESCE(li.cash_gross, 0::numeric), 0::numeric), GREATEST(COALESCE(dl.expenses, 0::numeric), 0::numeric))';
const noComments = (s) => s.replace(/--[^\n]*/g, '');

test('every 118 file is there and ASCII only', () => {
  for (const f of FILES) assert.doesNotMatch(read(f), /[^\x00-\x7F]/, `${f} holds a non-ASCII character`);
});

test('the dry run holds the migration block unchanged, then undoes it with its own error', () => {
  const main = read(`${P}.sql`);
  const inner = main.slice(main.indexOf('DO $do$') + 'DO $do$'.length, main.lastIndexOf('END $do$;')).trim();
  const dry = read(`${P}_dryrun.sql`);
  const a = dry.indexOf('verbatim =====') + 'verbatim ====='.length;
  const block = dry.slice(a, dry.indexOf('-- ===== end of the verbatim block')).trim();
  assert.strictEqual(block, `${inner}\nEND;`);
  assert.match(dry, /RAISE EXCEPTION 'DRY RUN 118 finished - EVERYTHING UNDONE, nothing kept\.';\s*END \$dry\$;\s*$/);
});

test('the same fingerprints in every file: refuse a changed view, prove the new one', () => {
  const main = read(`${P}.sql`);
  for (const k of Object.keys(MD5)) assert.ok(main.includes(`'${MD5[k]}'`), `118: ${k}`);
  const rb = read(`${P}_rollback.sql`);
  for (const k of ['costsAfter', 'pnlAfter', 'costsRb']) assert.ok(rb.includes(`'${MD5[k]}'`), `rollback: ${k}`);
  const v = read(`${P}_verify.sql`);
  for (const k of ['costsAfter', 'pnlAfter']) assert.ok(v.includes(`'${MD5[k]}'`), `verify: ${k}`);
});

test('118 changes only the two views: no table written, the overlap subtracted once and shown as the last column', () => {
  // the two temp tables (ON COMMIT DROP) are the only other objects it makes
  const body = noComments(read(`${P}.sql`)).replace(/ON COMMIT DROP/g, '');
  assert.strictEqual((body.match(/CREATE TEMP TABLE _118_\w+/g) || []).length, 2);
  assert.strictEqual(body.match(/\b(DELETE|UPDATE|INSERT|TRUNCATE|DROP|ALTER|GRANT|REVOKE)\b/gi), null);
  assert.deepStrictEqual(body.match(/CREATE OR REPLACE VIEW public\.\w+/g), ['CREATE OR REPLACE VIEW public.ct_v_rt_costs', 'CREATE OR REPLACE VIEW public.ct_v_rt_pnl']);
  assert.ok(body.includes(`+ COALESCE(dl.expenses, 0::numeric) - ${OV} AS lines_net,`));
  assert.ok(body.includes(`AS partner_invoiced,\n      ${OV} AS dl_cash_overlap\n`), 'the new column is the last of ct_v_rt_costs');
  assert.ok(body.includes('AS v5_revenue_missing,\n      c.dl_cash_overlap\n'), 'and the last of ct_v_rt_pnl');
  assert.match(body, /sum\(ct_cost_lines\.net \+ COALESCE\(ct_cost_lines\.vat, 0::numeric\)\) FILTER \(WHERE ct_cost_lines\.pay_source = 'CASH'::text AND ct_cost_lines\.category <> 'partner_rate'::text\) AS cash_gross/);
});

test('the rollback restores the old lines_net and keeps the column at 0; verify only reads', () => {
  const rb = noComments(read(`${P}_rollback.sql`));
  assert.ok(rb.includes('+ COALESCE(dl.expenses, 0::numeric) AS lines_net,'));
  assert.ok(rb.includes('0::numeric AS dl_cash_overlap'));
  assert.ok(!rb.includes('cash_gross'), 'no trace of the overlap in the rollback view');
  const v = noComments(read(`${P}_verify.sql`));
  assert.strictEqual(v.match(/\b(DELETE|UPDATE|INSERT|TRUNCATE|DROP|ALTER|GRANT|REVOKE|CREATE)\b/gi), null);
  assert.strictEqual((v.match(/^\s*SELECT\b/gim) || []).length, 1);
});

test('the P&L paper reads the new column from the Worker', () => {
  const w = fs.readFileSync(path.join(ROOT, 'worker/src/index.js'), 'utf8');
  assert.match(w, /dbSelectRaw\(env, "ct_v_rt_costs", P\(\{ select: "[^"]*\bdl_cash_overlap\b/);
});
