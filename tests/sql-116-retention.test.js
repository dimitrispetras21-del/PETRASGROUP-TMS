// tests/sql-116-retention.test.js - run: node --test tests/sql-116-retention.test.js
// The 116 drafts (app_errors kept 6 months by a daily pg_cron job; ValueDriven 3/12/2026), plain node, no database:
// every file is there, ASCII only, the dry run holds the migration's block unchanged, every file names the same job,
// schedule and command, the job deletes ONLY app_errors and only by age, and verify only reads.
// Proven on the local copy 3/12/2026: dry run kept nothing, run, refusal on a second run, verify all true, pg_cron ran
// the command (7 months deleted, today kept), rollback.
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
const P = '116_app_errors_retention';
const FILES = [`${P}.sql`, `${P}_dryrun.sql`, `${P}_rollback.sql`, `${P}_verify.sql`];
const JOB = 'retention-app-errors';
const WHEN = '40 2 * * *';
const CMD = "DELETE FROM public.app_errors WHERE created_at < now() - interval '6 months'";
const WRITES = /\b(DELETE|UPDATE|INSERT|TRUNCATE|DROP|ALTER|GRANT|REVOKE)\b/gi;

test('every 116 file is there and ASCII only', () => {
  for (const f of FILES) assert.doesNotMatch(read(f), /[^\x00-\x7F]/, `${f} holds a non-ASCII character`);
});

test('the dry run holds the migration block unchanged, then undoes it with its own error', () => {
  const main = read(`${P}.sql`);
  const inner = main.slice(main.indexOf('DO $do$') + 'DO $do$'.length, main.lastIndexOf('END $do$;')).trim();
  const dry = read(`${P}_dryrun.sql`);
  const a = dry.indexOf('verbatim =====') + 'verbatim ====='.length;
  const block = dry.slice(a, dry.indexOf('-- ===== end of the verbatim block')).trim();
  assert.strictEqual(block, `${inner}\nEND;`);
  assert.match(dry, /RAISE EXCEPTION 'DRY RUN 116 finished - EVERYTHING UNDONE, nothing kept\.';\s*END \$dry\$;\s*$/);
});

test('one job, one schedule, one command in every file', () => {
  for (const f of [`${P}.sql`, `${P}_verify.sql`]) {
    const s = read(f);
    assert.ok(s.includes(`'${JOB}'`), `${f}: job name`);
    assert.ok(s.includes(`'${WHEN}'`), `${f}: schedule`);
    assert.ok(s.includes(`$c$${CMD}$c$`), `${f}: command`);
  }
  assert.ok(read(`${P}_rollback.sql`).includes(`'${JOB}'`));
  // not a 'tms-%' name: 048's reverse unschedules every tms-% job, and must not take this one with it
  assert.doesNotMatch(JOB, /^tms-/);
});

test('the job deletes only app_errors, only by age; nothing else in 116 writes a table', () => {
  const body = read(`${P}.sql`).replace(/--[^\n]*/g, '');
  assert.deepStrictEqual(body.match(WRITES), ['DELETE']);
  assert.match(CMD, /^DELETE FROM public\.app_errors WHERE created_at < now\(\) - interval '6 months'$/);
  assert.doesNotMatch(body, /audit_log/i);
});

test('verify only reads', () => {
  const v = read(`${P}_verify.sql`).replace(/--[^\n]*/g, '').replace(/\$c\$[^$]*\$c\$/g, "''");
  assert.strictEqual(v.match(WRITES), null);
  assert.doesNotMatch(v, /cron\.(un)?schedule/i);
  assert.strictEqual((v.match(/^\s*SELECT\b/gim) || []).length, 1);
});
