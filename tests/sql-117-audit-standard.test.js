// tests/sql-117-audit-standard.test.js - run: node --test tests/sql-117-audit-standard.test.js
// The 117 drafts (audit_log append-only + weekly database-size check B-101; ValueDriven 3/12/2026), plain node, no
// database: every file is there, ASCII only, the dry run holds the migration's block unchanged, 117 takes write rights
// away and gives none, the check SQL passes the same rules as monitoring.check_sql_guard, verify only reads.
// Proven on the local copy 3/12/2026: dry run kept nothing, run, refusal on a second run, verify all true, the check
// SQL runs as tms_check_runner, service_role inserts and is refused UPDATE and DELETE, the local app's saves still
// wrote 37 audit rows through the Worker and the triggers, rollback.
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
const P = '117_audit_log_standard';
const FILES = [`${P}.sql`, `${P}_dryrun.sql`, `${P}_rollback.sql`, `${P}_verify.sql`];
const CHECK_SQL = 'SELECT round(sum(relpages) * 8192 / 1048576.0) FROM pg_class';
const noComments = (s) => s.replace(/--[^\n]*/g, '');

test('every 117 file is there and ASCII only', () => {
  for (const f of FILES) assert.doesNotMatch(read(f), /[^\x00-\x7F]/, `${f} holds a non-ASCII character`);
});

test('the dry run holds the migration block unchanged, then undoes it with its own error', () => {
  const main = read(`${P}.sql`);
  const inner = main.slice(main.indexOf('DO $do$') + 'DO $do$'.length, main.lastIndexOf('END $do$;')).trim();
  const dry = read(`${P}_dryrun.sql`);
  const a = dry.indexOf('verbatim =====') + 'verbatim ====='.length;
  const block = dry.slice(a, dry.indexOf('-- ===== end of the verbatim block')).trim();
  assert.strictEqual(block, `${inner}\nEND;`);
  assert.match(dry, /RAISE EXCEPTION 'DRY RUN 117 finished - EVERYTHING UNDONE, nothing kept\.';\s*END \$dry\$;\s*$/);
});

test('117 takes UPDATE, DELETE and TRUNCATE away from the API roles and grants nothing', () => {
  const body = noComments(read(`${P}.sql`));
  assert.ok(body.includes('REVOKE UPDATE, DELETE, TRUNCATE ON public.audit_log FROM anon, authenticated, service_role;'));
  assert.strictEqual(body.match(/\bGRANT\b/gi), null);
  assert.doesNotMatch(body, /\b(UPDATE|DELETE FROM|TRUNCATE)\s+(public\.)?audit_log\b/i);
  assert.ok(body.includes("has_table_privilege('service_role', 'public.audit_log', 'INSERT, SELECT')"), 'the Worker keeps INSERT and SELECT');
});

test('B-101: the same SQL in every file, and it passes monitoring.check_sql_guard\'s rules', () => {
  for (const f of [`${P}.sql`, `${P}_verify.sql`]) assert.ok(read(f).includes(`$q$${CHECK_SQL}$q$`), `${f}: check SQL`);
  // the guard (schema monitoring.check_sql_guard): one SELECT/WITH statement, only listed function names
  const allowed = ['count', 'sum', 'max', 'min', 'abs', 'coalesce', 'left', 'btrim', 'round', 'extract', 'array_agg', 'now',
    'exists', 'in', 'any', 'date', 'greatest', 'least', 'lower', 'upper', 'length', 'select', 'from', 'where', 'and', 'or',
    'not', 'on', 'as', 'join', 'filter', 'over', 'values', 'interval', 'case', 'when', 'then', 'else', 'end', 'between',
    'is', 'having', 'by'];
  assert.match(CHECK_SQL, /^\s*(select|with)\s/i);
  assert.ok(!CHECK_SQL.includes(';'));
  for (const m of CHECK_SQL.matchAll(/([a-z_][a-z0-9_]*)\s*\(/gi)) assert.ok(allowed.includes(m[1].toLowerCase()), `${m[1]}() not allowed`);
  assert.match(read(`${P}.sql`), /'>', c_red, NULL, 'P3', 'weekly'/);
});

test('the rollback gives back only what production had (UPDATE to service_role) and removes B-101', () => {
  const r = noComments(read(`${P}_rollback.sql`));
  assert.deepStrictEqual(r.match(/GRANT [^;]*;/g), ['GRANT UPDATE ON public.audit_log TO service_role;']);
  assert.match(r, /DELETE FROM monitoring\.checks WHERE id = c_check;/);
});

test('verify only reads', () => {
  const v = noComments(read(`${P}_verify.sql`)).replace(/\$q\$[^$]*\$q\$/g, "''").replace(/'[^']*'/g, "''");
  assert.strictEqual(v.match(/\b(DELETE|UPDATE|INSERT|TRUNCATE|DROP|ALTER|GRANT|REVOKE)\b/gi), null);
  assert.strictEqual((v.match(/^\s*SELECT\b/gim) || []).length, 1);
});
