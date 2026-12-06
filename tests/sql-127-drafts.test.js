// tests/sql-127-drafts.test.js - run: node --test tests/sql-127-drafts.test.js
// The 127 drafts (national load board: "Local" = the Weekly's local panel + a TOPIKO payroll line; owner 6/12) at
// build time, plain node, no database:
//   - every file and the builder are there; ASCII only; the writing files are ONE DO block; verify only reads;
//   - the generated part (B-66 from its check file), dry runs, rollback and verify have 0 drift;
//   - the md5s 127 guards on are production's texts of 6/12 (plan_local_loading, plan_rt_update, dl_local_day_sync)
//     and 126's text of plan_board_apply;
//   - 127 creates one act (service_role only) and two closed helpers, patches three functions, adds one check; no table,
//     column, trigger or view; no amount is ever written (the TOPIKO line is 060's, without amounts);
//   - the rollback reverses every hunk, then drops what 127 made and takes B-66 out.
// The behaviour is proven on PGlite by tms-auditor/test/plan-127.test.mjs.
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
const P = '127_plan_board_local';
const DO_FILES = [`${P}.sql`, `${P}_dryrun.sql`, `${P}_rollback.sql`, `${P}_rollback_dryrun.sql`];
const BUILDER = fs.existsSync(path.join(DRAFTS, 'tools/build-127.mjs'))
  ? path.join(DRAFTS, 'tools/build-127.mjs') : path.join(ROOT, 'worker/migrations/tools/build-127.mjs');
const constOf = (src, n) => (new RegExp(`${n} CONSTANT text := '([0-9a-f]{32})'`).exec(src) || [])[1];

test('127: every file is there, ASCII only; one DO block per writing file; verify only reads', () => {
  for (const f of [...DO_FILES, `${P}_verify.sql`]) {
    const bad = read(f).split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /[^\x00-\x7f]/.test(l));
    assert.deepStrictEqual(bad, [], `${f}: non-ASCII lines`);
  }
  for (const f of DO_FILES) assert.strictEqual((strip(read(f)).match(/^DO \$/gm) || []).length, 1, f);
  const v = strip(read(`${P}_verify.sql`));
  assert.ok(!/\b(insert|update|delete|create|alter|drop|grant|revoke|truncate)\b/i.test(v));
});

test('127: the builder has no drift (B-66 part, dry runs, rollback, verify)', () => {
  assert.match(execFileSync(process.execPath, [BUILDER, '--check']).toString(), /0 drift/);
});

test('127: guards on production\'s texts of 6/12 (and 126\'s apply); the rollback declares the same constants', () => {
  const src = read(`${P}.sql`);
  const live = {
    m_local_live: '32447e628bbe27c725172ba19b9f17ea', m_rtupd_live: '0cb5ea0990d6f0d3ff36e2caf388521d',
    m_daysync_live: '151dab06e2676f3c8885d7298d0ac6af', m_finish_live: '59d88ec85661d3ef2ac957aecd0e0fcd',
    m_ctx_live: '3977cf1c3284b0d776384b045de95c36',
    // 126's m_apply_new: 127 runs after 126
    m_apply_live: constOf(read('126_plan_board_free_lines.sql'), 'm_apply_new'),
  };
  for (const [n, m] of Object.entries(live)) assert.strictEqual(constOf(src, n), m, n);
  const rb = read(`${P}_rollback.sql`);
  for (const n of ['local', 'apply', 'rtupd']) for (const s of ['live', 'new']) {
    assert.ok(/^[0-9a-f]{32}$/.test(constOf(src, `m_${n}_${s}`) || ''), `m_${n}_${s}`);
    assert.strictEqual(constOf(rb, `m_${n}_${s}`), constOf(src, `m_${n}_${s}`), `rollback m_${n}_${s}`);
  }
});

test('127 creates one act and three closed helpers, adds B-66; no table, column, trigger or view; writes no amount', () => {
  const src = strip(read(`${P}.sql`));
  assert.deepStrictEqual([...src.matchAll(/CREATE (?:OR REPLACE )?(TABLE|VIEW|INDEX|TRIGGER|FUNCTION)\s+(?:public\.)?([a-z_]+)/g)].map((m) => m[2]).filter((n) => n !== 'public'),
    ['plan_h_local_cancel', 'plan_h_board_local_off', 'plan_h_board_local_set', 'plan_board_local_assign']);
  assert.ok(!/CREATE TRIGGER|ADD COLUMN|DROP (FUNCTION|TABLE|COLUMN|VIEW|CONSTRAINT)/.test(src), 'no trigger, column, nothing dropped');
  assert.deepStrictEqual([...src.matchAll(/\bGRANT EXECUTE ON FUNCTION %s TO ([a-z_]+)', c_act/g)].map((m) => m[1]), ['service_role']);
  assert.match(src, /REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', v_f/);
  assert.match(src, /INSERT INTO monitoring\.checks[\s\S]*'B-66'/);
  // the money stays accounting's (owner 5/10): 127 never writes an amount of a payroll line
  assert.ok(!/\b(trip_value|advance|expenses)\s*=(?!=)/.test(src.replace(/is not null/g, '')), 'no amount is written');
  assert.ok(!/\b(insert into|update) dl_entries\b/i.test(src), 'the TOPIKO line is 060\'s, never written here');
});

test('127 rollback: reverses every hunk first, then drops what 127 made, B-66 out', () => {
  const rb = strip(read(`${P}_rollback.sql`));
  assert.ok(rb.lastIndexOf('END LOOP;') < rb.indexOf('DROP FUNCTION'), 'the functions that call the helpers go back first');
  assert.deepStrictEqual([...rb.matchAll(/DROP FUNCTION public\.([a-z_]+)/g)].map((m) => m[1]),
    ['plan_board_local_assign', 'plan_h_board_local_set', 'plan_h_board_local_off', 'plan_h_local_cancel']);
  assert.match(rb, /DELETE FROM monitoring\.checks WHERE id = 'B-66'/);
  assert.match(rb, /127 has not run/);
});
