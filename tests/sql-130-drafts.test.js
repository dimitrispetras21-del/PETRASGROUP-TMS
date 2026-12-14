// tests/sql-130-drafts.test.js - run: node --test tests/sql-130-drafts.test.js
// The 130 drafts (a "do not exist" mark survives a move of the Veroia day; ValueDriven 14/12, ops T232) at build time,
// plain node, no database:
//   - every file and the builder are there; ASCII only; the writing files are ONE DO block; verify only reads;
//   - the generated dry runs, rollback and verify have 0 drift;
//   - the md5 130 guards on is production's text of 14/12 (SELECT that day);
//   - 130 patches ONE function with ONE hunk that only narrows the set of points unsplit on a day move; nothing else.
// The behaviour is proven on PGlite by tms-auditor/test/plan-130.test.mjs (dry run, the bug, GO, cases a to f, rollback).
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
const P = '130_plan_bridge_keep_mark';
const DO_FILES = [`${P}.sql`, `${P}_dryrun.sql`, `${P}_rollback.sql`, `${P}_rollback_dryrun.sql`];
const BUILDER = fs.existsSync(path.join(DRAFTS, 'tools/build-130.mjs'))
  ? path.join(DRAFTS, 'tools/build-130.mjs') : path.join(ROOT, 'worker/migrations/tools/build-130.mjs');
const constOf = (src, n) => (new RegExp(`${n} CONSTANT text := '([0-9a-f]{32})'`).exec(src) || [])[1];
const hunkOf = (src, n) => (new RegExp(`^ {2}${n} CONSTANT text := \\$h\\$([\\s\\S]*?)\\$h\\$;$`, 'm').exec(src) || [])[1];

test('130: every file is there, ASCII only; one DO block per writing file; verify only reads', () => {
  for (const f of [...DO_FILES, `${P}_verify.sql`]) {
    const bad = read(f).split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /[^\x00-\x7f]/.test(l));
    assert.deepStrictEqual(bad, [], `${f}: non-ASCII lines`);
  }
  for (const f of DO_FILES) assert.strictEqual((strip(read(f)).match(/^DO \$/gm) || []).length, 1, f);
  const v = strip(read(`${P}_verify.sql`));
  assert.ok(!/\b(insert|update|delete|create|alter|drop|grant|revoke|truncate)\b/i.test(v));
});

test('130: the builder has no drift (dry runs, rollback, verify)', () => {
  assert.match(execFileSync(process.execPath, [BUILDER, '--check']).toString(), /0 drift/);
});

test('130: guards on production\'s plan_h_bridge_unplan of 14/12; the rollback declares the same constants', () => {
  const src = read(`${P}.sql`), rb = read(`${P}_rollback.sql`);
  assert.strictEqual(constOf(src, 'm_unplan_live'), 'b4450bcd533afcb24348e8f46e914276');
  for (const n of ['m_unplan_live', 'm_unplan_new']) assert.strictEqual(constOf(rb, n), constOf(src, n), n);
});

test('130 only narrows the free points to those with no live mark; no other object', () => {
  const src = read(`${P}.sql`);
  const a = hunkOf(src, 'u_1a'), b = hunkOf(src, 'u_1b');
  assert.strictEqual(a, '  v_sh := v_free;\n');
  // the new text is the old line, then (comments aside) one select that keeps from v_free the points with no live marked piece
  assert.ok(b.startsWith(a));
  assert.strictEqual(b.slice(a.length).replace(/--[^\n]*\n/g, '').replace(/\s+/g, ' ').trim(),
    "select coalesce(array_agg(q order by q), '{}') into v_sh from unnest(v_free) q where not exists (select 1 from shipment_pieces sp where sp.shipment_id = q and sp.deleted_at is null and sp.not_there_at is not null);");
  const s = strip(src);
  assert.ok(!/CREATE (TABLE|VIEW|INDEX|TRIGGER)|ALTER TABLE|DROP |\bGRANT\b|\bREVOKE\b|INSERT |UPDATE |DELETE /i.test(s), 'one function replaced, nothing else');
  assert.strictEqual((s.match(/CREATE OR REPLACE FUNCTION/g) || []).length, 1);
});
