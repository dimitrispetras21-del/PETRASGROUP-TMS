// tests/sql-132-drafts.test.js - run: node --test tests/sql-132-drafts.test.js
// The 132 drafts (the pallet rows follow a load that joins a trip, leaves it again or changes truck on the road;
// ValueDriven 15/12, ops T264) at build time, plain node, no database:
//   - every file and the builder are there; ASCII only; the writing files are ONE DO block; verify only reads;
//   - the generated dry runs, rollback and verify have 0 drift;
//   - the md5s 132 guards on are production's texts of 15/12 (SELECT that day);
//   - the rows are locked, then moved, then fed; a counted delivery is looked at before its row moves; no other object.
// The behaviour is proven on PGlite by tms-auditor/test/plan-132.test.mjs (the bug, dry run, GO, cases a to g, rollback).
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
const P = '132_plan_pallets_follow';
const DO_FILES = [`${P}.sql`, `${P}_dryrun.sql`, `${P}_rollback.sql`, `${P}_rollback_dryrun.sql`];
const BUILDER = fs.existsSync(path.join(DRAFTS, 'tools/build-132.mjs'))
  ? path.join(DRAFTS, 'tools/build-132.mjs') : path.join(ROOT, 'worker/migrations/tools/build-132.mjs');
const constOf = (src, n) => (new RegExp(`${n} CONSTANT text := '([0-9a-f]{32})'`).exec(src) || [])[1];
const hunkOf = (src, n) => (new RegExp(`^ {2}${n} CONSTANT text := \\$h\\$([\\s\\S]*?)\\$h\\$;$`, 'm').exec(src) || [])[1];

test('132: every file is there, ASCII only; one DO block per writing file; verify only reads', () => {
  for (const f of [...DO_FILES, `${P}_verify.sql`]) {
    const bad = read(f).split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /[^\x00-\x7f]/.test(l));
    assert.deepStrictEqual(bad, [], `${f}: non-ASCII lines`);
  }
  for (const f of DO_FILES) assert.strictEqual((strip(read(f)).match(/^DO \$/gm) || []).length, 1, f);
  const v = strip(read(`${P}_verify.sql`));
  assert.ok(!/\b(insert|update|delete|create|alter|drop|grant|revoke|truncate)\b/i.test(v));
});

test('132: the builder has no drift (dry runs, rollback, verify)', () => {
  assert.match(execFileSync(process.execPath, [BUILDER, '--check']).toString(), /0 drift/);
});

test('132: guards on production\'s texts of 15/12; the rollback declares the same constants', () => {
  const src = read(`${P}.sql`), rb = read(`${P}_rollback.sql`);
  assert.strictEqual(constOf(src, 'm_move_live'), 'ed8d4ea2ceab2f084035e9494e3a3896');
  assert.strictEqual(constOf(src, 'm_transfer_live'), 'ed9931c57b6e18a2a6963a5408df5d07');
  for (const n of ['m_move_live', 'm_move_new', 'm_transfer_live', 'm_transfer_new', 'm_replace_new']) assert.strictEqual(constOf(rb, n), constOf(src, n), n);
});

test('132: the helper locks the rows, moves them to the new leg, then runs the one feeder on both legs', () => {
  const s = read(`${P}.sql`), b = strip(s.slice(s.indexOf('AS $f$'), s.indexOf('$f$;')));
  const order = ['for update', 'update piece_legs set deleted_at', 'insert into piece_legs', 'update pl_movements set piece_leg_id', 'plan_h_pallet_sync(array[p_leg, l.id]'];
  const at = order.map((x) => { const i = b.indexOf(x); assert.ok(i >= 0, x); return i; });
  assert.deepStrictEqual(at, [...at].sort((x, y) => x - y));
  assert.ok(!/status\s*=\s*'/.test(b), 'the helper never sets a status: only the feeder withdraws');
});

test('132: a join carries both rows, the road only the loading; a counted delivery is refused once the whole vehicle is known', () => {
  const src = read(`${P}.sql`);
  assert.match(hunkOf(src, 's_2b'), /array\['LOADING', 'DELIVERY'\]/);
  const road = strip(hunkOf(src, 't_2b')), end = strip(hunkOf(src, 't_3b'));
  assert.match(road, /array\['LOADING'\]/);
  assert.ok(road.indexOf('for update') < road.indexOf('v_counted :=') && road.indexOf('v_counted :=') < road.indexOf('plan_h_leg_replace('));
  assert.match(end, /v_counted is not null and not \(v_dry and v_whole\) then perform plan_h_raise\('transfer_delivered'/);
  for (const h of ['s_2b', 't_2b']) assert.ok(!hunkOf(src, h).includes('plan_h_leg_drop('), h);
});

test('132: one function made and closed, two replaced, no other object', () => {
  const s = strip(read(`${P}.sql`));
  assert.ok(!/CREATE (TABLE|VIEW|INDEX|TRIGGER)|ALTER TABLE|DROP |\bGRANT\b/.test(s));
  assert.strictEqual((s.match(/CREATE FUNCTION/g) || []).length, 1);
  assert.strictEqual((s.match(/CREATE OR REPLACE FUNCTION/g) || []).length, 1);
  assert.match(s, /REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role/);
});
