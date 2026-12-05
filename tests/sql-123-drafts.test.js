// tests/sql-123-drafts.test.js - run: node --test tests/sql-123-drafts.test.js
// The 123 drafts (national load board, wave 2b: plan_board_apply writes the board's loads; owner 5/12) at build time,
// plain node, no database:
//   - every file and the builder are there; ASCII only; the writing files are ONE DO block; verify only reads;
//   - the generated dry runs, rollback and verify have 0 drift (the rollback declares 123's own constants block);
//   - the md5s 123 guards on are production's texts of 5/12 (SELECT that day);
//   - 123 creates three functions and patches ONE (plan_h_reseq, one hunk); no table, column or trigger; grants only
//     the act to the Worker; the rollback reverses the hunk and refuses while the board holds work.
// The behaviour is proven on PGlite by tms-auditor/test/plan-123.test.mjs (dry run, GO, the act, refusals, rollback).
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const DRAFTS = path.join(ROOT, 'worker/migrations/drafts');
// drafts/ until the owner runs them, then one up (CLAUDE.md rule 5); never both
const file = (f) => {
  const d = path.join(DRAFTS, f), m = path.join(ROOT, 'worker/migrations', f);
  if (fs.existsSync(d) && fs.existsSync(m)) throw new Error(`${f} in drafts/ AND one up`);
  return fs.existsSync(d) ? d : m;
};
const read = (f) => fs.readFileSync(file(f), 'utf8');
const strip = (s) => s.replace(/--[^\n]*/g, '');
const P = '123_plan_board_apply';
const DO_FILES = [`${P}.sql`, `${P}_dryrun.sql`, `${P}_rollback.sql`, `${P}_rollback_dryrun.sql`];
const BUILDER = path.join(DRAFTS, 'tools/build-123.mjs');
const constOf = (src, n) => (new RegExp(`${n} CONSTANT text := '([0-9a-f]{32})'`).exec(src) || [])[1];

test('123: every file is there, ASCII only; one DO block per writing file; verify only reads', () => {
  for (const f of [...DO_FILES, `${P}_verify.sql`]) {
    const bad = read(f).split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /[^\x00-\x7f]/.test(l));
    assert.deepStrictEqual(bad, [], `${f}: non-ASCII lines`);
  }
  for (const f of DO_FILES) assert.strictEqual((strip(read(f)).match(/^DO \$/gm) || []).length, 1, f);
  const v = strip(read(`${P}_verify.sql`));
  assert.ok(!/\b(insert|update|delete|create|alter|drop|grant|revoke|truncate)\b/i.test(v));
});

test('123: the builder has no drift (dry runs, rollback, verify)', () => {
  assert.match(execFileSync(process.execPath, [BUILDER, '--check']).toString(), /0 drift/);
});

test('123: guards on production\'s texts of 5/12; the rollback declares the same constants', () => {
  const src = read(`${P}.sql`);
  const live = {
    m_reseq_live: 'b02f0d47d0f35cf539131f5e8378bad3', m_read_live: 'f203ca03fb83b959091e587ad84cbc5b',
    m_put_live: '3b86b9a173e94a7cd45bb4fb53d9b387', m_target_live: 'a56f5d9fe6a321aeef3db7b030ccdb6e',
    m_drop_live: 'cb48e1aeba2d8e78191b9fc47eae6d67', m_sweep_live: 'e95fbdd0ad5f082f8895165c726b67ef',
    m_cancel_live: '2f3cdfe09caa8c548e5a30e0f06c84fa', m_follow_live: '06fdac4113e4b852e2734882bbad4d98',
    m_replay_live: '28b01f380ea20eea9e38959767310fc2', m_remember_live: 'cd4164c46d887b29e4410c6875381c5a',
    m_finish_live: '59d88ec85661d3ef2ac957aecd0e0fcd',
  };
  for (const [n, m] of Object.entries(live)) assert.strictEqual(constOf(src, n), m, n);
  // the text 123 writes: measured on production's text with the hunk applied (SELECT 5/12), proven again on PGlite
  assert.ok(/^[0-9a-f]{32}$/.test(constOf(src, 'm_reseq_new')));
  const rb = read(`${P}_rollback.sql`);
  for (const n of [...Object.keys(live), 'm_reseq_new']) assert.strictEqual(constOf(rb, n), constOf(src, n), `rollback ${n}`);
});

test('123 creates three functions, patches ONE (plan_h_reseq, one hunk); no table, column, trigger; grants only the act', () => {
  const src = strip(read(`${P}.sql`));
  assert.deepStrictEqual([...src.matchAll(/CREATE (TABLE|VIEW|INDEX|TRIGGER|FUNCTION)\s+(public\.)?([a-z_]+)/g)].map((m) => m[3]),
    ['plan_h_board_load', 'plan_h_board_split', 'plan_board_apply']);
  assert.ok(!/ALTER TABLE|ADD COLUMN|CREATE TRIGGER|\bDROP\b/.test(src), 'no table changed, nothing dropped, no trigger');
  assert.deepStrictEqual([...src.matchAll(/CREATE OR REPLACE FUNCTION public\.([a-z_]+)/g)].map((m) => m[1]), ['plan_h_reseq']);
  assert.deepStrictEqual([...src.matchAll(/GRANT ([A-Z ]+) ON ([^;]+?) TO ([^;]+);/g)].map((m) => `${m[1]} ${m[2].trim()} ${m[3].trim()}`),
    ["EXECUTE FUNCTION %s service_role', c_act)"]);
  // the hunk adds the user's order and changes nothing of 081 / 086 around it
  const r1a = /r_1a CONSTANT text := \$h\$([\s\S]*?)\$h\$;/.exec(read(`${P}.sql`))[1];
  const r1b = /r_1b CONSTANT text := \$h\$([\s\S]*?)\$h\$;/.exec(read(`${P}.sql`))[1];
  assert.ok(r1b.includes('if g.mine then') && r1b.includes('user_seq'));
  assert.strictEqual(r1b.replace(/,\n {18}bool_and[^\n]*\n {18}array_agg[^\n]*/, '').replace(/ {4}-- 123[\s\S]*$/, ''), r1a);
});

test('123: the hour note is written only by the act and read by no rule; the act refuses a stale screen (rule 5)', () => {
  const src = strip(read(`${P}.sql`));
  const fns = Object.fromEntries([...src.matchAll(/CREATE FUNCTION public\.([a-z_]+)\([\s\S]*?AS \$f\$([\s\S]*?)\$f\$/g)].map((m) => [m[1], m[2]]));
  assert.deepStrictEqual(Object.keys(fns), ['plan_h_board_load', 'plan_h_board_split', 'plan_board_apply']);
  assert.ok(/plan_h_raise\('board_changed'/.test(fns.plan_board_apply));
  assert.ok(/plan_h_replay\(p, 'plan_board_apply'/.test(fns.plan_board_apply) && /plan_h_remember\(p, 'plan_board_apply'/.test(fns.plan_board_apply));
  assert.ok(/plan_h_finish\(\)/.test(fns.plan_board_apply), 'every rule of 071 is checked inside the act');
  assert.ok(!/hour_note/.test(fns.plan_h_board_split));
});

test('123 rollback: refuses while the board holds work, reverses the hunk with its md5, and 121\'s rollback waits for it', () => {
  const rb = strip(read(`${P}_rollback.sql`));
  assert.match(rb, /rows hold what the board wrote/);
  assert.match(rb, /replace\(p\.prosrc, r_1b, r_1a\)/);
  assert.match(rb, /DROP FUNCTION public\.plan_board_apply/);
  assert.match(read('121_plan_load_board_rollback.sql'), /plan_board_apply\(jsonb,text,text\)'\) IS NOT NULL/);
});
