// tests/sql-128-drafts.test.js - run: node --test tests/sql-128-drafts.test.js
// The 128 drafts ("board_sent" on the Veroia pieces of plan_board; owner 8/12: what was sent to the load board leaves the
// Weekly) at build time, plain node, no database:
//   - every file and the builder are there; ASCII only; the writing files are ONE DO block; verify only reads;
//   - the generated dry runs, rollback and verify have 0 drift;
//   - the md5 128 guards on is production's text of 8/12 (SELECT that day);
//   - 128 patches ONE function with ONE hunk that only adds the key, with waiting[]'s own definition; nothing else.
// The behaviour is proven on PGlite by tms-auditor/test/plan-128.test.mjs (dry run, GO, the hub's key, rollback).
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
const P = '128_plan_board_hub_sent';
const DO_FILES = [`${P}.sql`, `${P}_dryrun.sql`, `${P}_rollback.sql`, `${P}_rollback_dryrun.sql`];
const BUILDER = fs.existsSync(path.join(DRAFTS, 'tools/build-128.mjs'))
  ? path.join(DRAFTS, 'tools/build-128.mjs') : path.join(ROOT, 'worker/migrations/tools/build-128.mjs');
const constOf = (src, n) => (new RegExp(`${n} CONSTANT text := '([0-9a-f]{32})'`).exec(src) || [])[1];
const hunkOf = (src, n) => (new RegExp(`^ {2}${n} CONSTANT text := \\$h\\$([\\s\\S]*?)\\$h\\$;$`, 'm').exec(src) || [])[1];

test('128: every file is there, ASCII only; one DO block per writing file; verify only reads', () => {
  for (const f of [...DO_FILES, `${P}_verify.sql`]) {
    const bad = read(f).split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /[^\x00-\x7f]/.test(l));
    assert.deepStrictEqual(bad, [], `${f}: non-ASCII lines`);
  }
  for (const f of DO_FILES) assert.strictEqual((strip(read(f)).match(/^DO \$/gm) || []).length, 1, f);
  const v = strip(read(`${P}_verify.sql`));
  assert.ok(!/\b(insert|update|delete|create|alter|drop|grant|revoke|truncate)\b/i.test(v));
});

test('128: the builder has no drift (dry runs, rollback, verify)', () => {
  assert.match(execFileSync(process.execPath, [BUILDER, '--check']).toString(), /0 drift/);
});

test('128: guards on production\'s plan_board of 8/12; the rollback declares the same constants', () => {
  const src = read(`${P}.sql`), rb = read(`${P}_rollback.sql`);
  assert.strictEqual(constOf(src, 'm_board_live'), '134d98c324e05aa84fb582e5fed6ade0');
  for (const n of ['m_board_live', 'm_board_new']) assert.strictEqual(constOf(rb, n), constOf(src, n), n);
});

test('128 only adds board_sent to hub, with waiting[]\'s definition; no other object', () => {
  const src = read(`${P}.sql`);
  const a = hunkOf(src, 'b_1a'), b = hunkOf(src, 'b_1b');
  assert.ok(a && b);
  // the new text is the old one with exactly the key inserted before the closing parenthesis of hub's object
  const added = b.replace(/--[^\n]*\n/g, '').replace(/\s+/g, ' ');
  assert.strictEqual(added, a.replace(/\s+/g, ' ').replace('hb.piece_id))', "hb.piece_id), 'board_sent', (select sh.board_at is not null from shipments sh where sh.id = hb.shipment_id))"));
  const s = strip(src);
  assert.ok(!/CREATE (TABLE|VIEW|INDEX|TRIGGER)|ALTER TABLE|DROP |\bGRANT\b|\bREVOKE\b|INSERT |UPDATE |DELETE /i.test(s), 'one function replaced, nothing else');
  assert.strictEqual((s.match(/CREATE OR REPLACE FUNCTION/g) || []).length, 1);
});
