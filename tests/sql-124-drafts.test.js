// tests/sql-124-drafts.test.js - run: node --test tests/sql-124-drafts.test.js
// The 124 drafts (national load board, wave 2c: a board load joins its truck's trip when the Weekly gives the truck,
// the undo, rule 6b, the Weekly's read; owner 5/12 E2) at build time, plain node, no database:
//   - every file and the builder are there; ASCII only; the writing files are ONE DO block; verify only reads;
//   - the generated dry runs, rollback and verify have 0 drift;
//   - the md5s 124 guards on are production's texts of 5/12 (SELECT that day);
//   - 124 patches three functions and creates two; no table, column, view or trigger; grants only the undo to the
//     Worker; v_piece_state is not touched; the rollback drops what 124 made and reverses every hunk.
// The behaviour is proven on PGlite by tms-auditor/test/plan-124.test.mjs (dry run, GO, the join, the undo, rollback).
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
const P = '124_plan_board_join';
const DO_FILES = [`${P}.sql`, `${P}_dryrun.sql`, `${P}_rollback.sql`, `${P}_rollback_dryrun.sql`];
const BUILDER = path.join(DRAFTS, 'tools/build-124.mjs');
const constOf = (src, n) => (new RegExp(`${n} CONSTANT text := '([0-9a-f]{32})'`).exec(src) || [])[1];

test('124: every file is there, ASCII only; one DO block per writing file; verify only reads', () => {
  for (const f of [...DO_FILES, `${P}_verify.sql`]) {
    const bad = read(f).split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /[^\x00-\x7f]/.test(l));
    assert.deepStrictEqual(bad, [], `${f}: non-ASCII lines`);
  }
  for (const f of DO_FILES) assert.strictEqual((strip(read(f)).match(/^DO \$/gm) || []).length, 1, f);
  const v = strip(read(`${P}_verify.sql`));
  assert.ok(!/\b(insert|update|delete|create|alter|drop|grant|revoke|truncate)\b/i.test(v));
});

test('124: the builder has no drift (dry runs, rollback, verify)', () => {
  assert.match(execFileSync(process.execPath, [BUILDER, '--check']).toString(), /0 drift/);
});

test('124: guards on production\'s texts of 5/12; the rollback declares the same constants', () => {
  const src = read(`${P}.sql`);
  const live = {
    m_update_live: '23d63e24988a1a114557b4ac4353b69d', m_put_live: '3b86b9a173e94a7cd45bb4fb53d9b387',
    m_board_live: 'ae355c60a2312ed0aa2b850a490de1c0', m_create_live: 'b61a475bbd24af75597165a0606a9354',
    m_cancel_live: '2f3cdfe09caa8c548e5a30e0f06c84fa', m_reseq_live: '078bd49b9a248fd5e0ae3473e0217250',
    m_sweep_live: 'e95fbdd0ad5f082f8895165c726b67ef', m_finish_live: '59d88ec85661d3ef2ac957aecd0e0fcd',
    m_apply_live: '02a08263138d3246b5c8bee3504de355',
  };
  for (const [n, m] of Object.entries(live)) assert.strictEqual(constOf(src, n), m, n);
  for (const n of ['m_update_new', 'm_put_new', 'm_board_new']) assert.ok(/^[0-9a-f]{32}$/.test(constOf(src, n)), n);
  const rb = read(`${P}_rollback.sql`);
  for (const n of ['m_update_live', 'm_update_new', 'm_put_live', 'm_put_new', 'm_board_live', 'm_board_new']) {
    assert.strictEqual(constOf(rb, n), constOf(src, n), `rollback ${n}`);
  }
});

test('124 patches three functions, creates two; no table, view, trigger; grants only the undo; v_piece_state untouched', () => {
  const src = strip(read(`${P}.sql`));
  assert.deepStrictEqual([...src.matchAll(/CREATE (TABLE|VIEW|INDEX|TRIGGER|FUNCTION)\s+(public\.)?([a-z_]+)/g)].map((m) => m[3]),
    ['plan_h_board_move_side', 'plan_board_unjoin']);
  assert.ok(!/ALTER TABLE|ADD COLUMN|CREATE TRIGGER|\bDROP\b|v_piece_state/.test(src), 'no table changed, nothing dropped, no view');
  assert.deepStrictEqual([...src.matchAll(/GRANT ([A-Z ]+) ON ([^;]+?) TO ([^;]+);/g)].map((m) => `${m[1]} ${m[2].trim()} ${m[3].trim()}`),
    ["EXECUTE FUNCTION %s service_role', c_unjoin)"]);
  const fns = Object.fromEntries([...src.matchAll(/CREATE FUNCTION public\.([a-z_]+)\([\s\S]*?AS \$f\$([\s\S]*?)\$f\$/g)].map((m) => [m[1], m[2]]));
  assert.ok(/plan_h_finish\(\)/.test(fns.plan_board_unjoin), 'every rule of 071 is checked inside the undo');
  assert.ok(/'join', false/.test(fns.plan_board_unjoin), 'the undo never joins again');
  // a leg never changes (071 leg_locked): the move writes legs again, it never updates their trip or stops
  assert.ok(!/update piece_legs[^;]*(rt_id|pickup_stop_id|drop_stop_id)\s*=/.test(fns.plan_h_board_move_side));
  assert.ok(/plan_h_leg_drop\(/.test(fns.plan_h_board_move_side) && /plan_h_leg_add\(/.test(fns.plan_h_board_move_side));
});

test('124 rollback: drops what 124 made, reverses every hunk with its md5', () => {
  const rb = strip(read(`${P}_rollback.sql`));
  assert.match(rb, /DROP FUNCTION public\.plan_board_unjoin/);
  assert.match(rb, /DROP FUNCTION public\.plan_h_board_move_side/);
  assert.match(rb, /124 has not run/);
});
