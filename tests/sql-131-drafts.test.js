// tests/sql-131-drafts.test.js - run: node --test tests/sql-131-drafts.test.js
// The 131 drafts (the load board asks before it reverses confirmed pallets, and writes whole pallets 1 to 99;
// ValueDriven 15/12, ops T232) at build time, plain node, no database:
//   - every file and the builder are there; ASCII only; the writing files are ONE DO block; verify only reads;
//   - the generated dry runs, rollback and verify have 0 drift;
//   - the md5s 131 guards on are production's texts of 15/12 (SELECT that day);
//   - the question is asked with 072's own helpers, before the first leg is dropped; only confirmed pallets ask;
//   - the base's whole-pallet rule is the screen's (modules/wn5_loads.js, whole()); no other object changes.
// The behaviour is proven on PGlite by tms-auditor/test/plan-131.test.mjs (dry run, the bugs, GO, cases a to h, rollback).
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
const P = '131_plan_board_confirm';
const DO_FILES = [`${P}.sql`, `${P}_dryrun.sql`, `${P}_rollback.sql`, `${P}_rollback_dryrun.sql`];
const BUILDER = fs.existsSync(path.join(DRAFTS, 'tools/build-131.mjs'))
  ? path.join(DRAFTS, 'tools/build-131.mjs') : path.join(ROOT, 'worker/migrations/tools/build-131.mjs');
const constOf = (src, n) => (new RegExp(`${n} CONSTANT text := '([0-9a-f]{32})'`).exec(src) || [])[1];
const hunkOf = (src, n) => (new RegExp(`^ {2}${n} CONSTANT text := \\$h\\$([\\s\\S]*?)\\$h\\$;$`, 'm').exec(src) || [])[1];

test('131: every file is there, ASCII only; one DO block per writing file; verify only reads', () => {
  for (const f of [...DO_FILES, `${P}_verify.sql`]) {
    const bad = read(f).split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /[^\x00-\x7f]/.test(l));
    assert.deepStrictEqual(bad, [], `${f}: non-ASCII lines`);
  }
  for (const f of DO_FILES) assert.strictEqual((strip(read(f)).match(/^DO \$/gm) || []).length, 1, f);
  const v = strip(read(`${P}_verify.sql`));
  assert.ok(!/\b(insert|update|delete|create|alter|drop|grant|revoke|truncate)\b/i.test(v));
});

test('131: the builder has no drift (dry runs, rollback, verify)', () => {
  assert.match(execFileSync(process.execPath, [BUILDER, '--check']).toString(), /0 drift/);
});

test('131: guards on production\'s texts of 15/12; the rollback declares the same constants', () => {
  const src = read(`${P}.sql`), rb = read(`${P}_rollback.sql`);
  assert.strictEqual(constOf(src, 'm_apply_live'), 'c16d116af58f98991c4e555f9d030655');
  assert.strictEqual(constOf(src, 'm_free_live'), 'bd1c0a12d72b69c08673464a612d270c');
  for (const n of ['m_apply_live', 'm_apply_new', 'm_free_live', 'm_free_new']) assert.strictEqual(constOf(rb, n), constOf(src, n), n);
});

test('131: the list is 072\'s, only its confirmed pallets ask, and the legs go after the answer', () => {
  const b = strip(hunkOf(read(`${P}.sql`), 'a_6b'));
  const at = (s) => { const i = b.indexOf(s); assert.ok(i >= 0, s); return i; };
  assert.ok(at('for update') < at('plan_h_drop_consequences(v_drop, null)'), 'the rows are locked, then read');
  assert.ok(at("c.value->>'kind' = 'pallets_confirmed'") < at("plan_h_confirm('plan_board_apply'"));
  assert.ok(at('if v_ans is not null then return v_ans; end if;') < at('plan_h_leg_drop('), 'nothing is dropped before the answer');
  assert.strictEqual((b.match(/plan_h_leg_drop\(/g) || []).length, 1);
});

test('131: the base takes the screen\'s pallets, whole from 1 to 99; no other object', () => {
  const src = read(`${P}.sql`), screen = fs.readFileSync(path.join(ROOT, 'modules/wn5_loads.js'), 'utf8');
  assert.ok(screen.includes('function whole(v) { v = String(v).trim(); return /^\\d{1,2}$/.test(v) ? +v : NaN; }'), 'the screen\'s rule moved: move 131\'s with it');
  assert.match(hunkOf(src, 'a_4b'), /not between 1 and 99/);
  assert.match(hunkOf(src, 'f_1b'), /not between 1 and 99 or p_pallets <> trunc\(p_pallets\)/);
  const s = strip(src);
  assert.ok(!/CREATE (TABLE|VIEW|INDEX|TRIGGER)|ALTER TABLE|DROP |\bGRANT\b|\bREVOKE\b|INSERT |UPDATE |DELETE /.test(s), 'two functions replaced, nothing else');
  assert.strictEqual((s.match(/CREATE OR REPLACE FUNCTION/g) || []).length, 1);
});
