// tests/sql-126-drafts.test.js - run: node --test tests/sql-126-drafts.test.js
// The 126 drafts (national load board, wave 4: a line without an order becomes a point of its own, shipments.unordered;
// the hour's time and "the last hour per place"; owner 29/11) at build time, plain node, no database:
//   - every file and the builder are there; ASCII only; the writing files are ONE DO block; verify only reads;
//   - the generated dry runs, rollback and verify have 0 drift;
//   - the md5s 126 guards on are production's texts of 6/12 (SELECT that day);
//   - 126 adds two columns and two closed helpers, swaps one CHECK and adds one, patches four functions; no trigger, no
//     view, no grant; the rollback refuses while a point without an order exists, reverses every hunk, drops what 126 made.
// The behaviour is proven on PGlite by tms-auditor/test/plan-126.test.mjs (dry run, GO, free lines, hours, rollback).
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
const P = '126_plan_board_free_lines';
const DO_FILES = [`${P}.sql`, `${P}_dryrun.sql`, `${P}_rollback.sql`, `${P}_rollback_dryrun.sql`];
const BUILDER = fs.existsSync(path.join(DRAFTS, 'tools/build-126.mjs'))
  ? path.join(DRAFTS, 'tools/build-126.mjs') : path.join(ROOT, 'worker/migrations/tools/build-126.mjs');
const constOf = (src, n) => (new RegExp(`${n} CONSTANT text := '([0-9a-f]{32})'`).exec(src) || [])[1];

test('126: every file is there, ASCII only; one DO block per writing file; verify only reads', () => {
  for (const f of [...DO_FILES, `${P}_verify.sql`]) {
    const bad = read(f).split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /[^\x00-\x7f]/.test(l));
    assert.deepStrictEqual(bad, [], `${f}: non-ASCII lines`);
  }
  for (const f of DO_FILES) assert.strictEqual((strip(read(f)).match(/^DO \$/gm) || []).length, 1, f);
  const v = strip(read(`${P}_verify.sql`));
  assert.ok(!/\b(insert|update|delete|create|alter|drop|grant|revoke|truncate)\b/i.test(v));
});

test('126: the builder has no drift (dry runs, rollback, verify)', () => {
  assert.match(execFileSync(process.execPath, [BUILDER, '--check']).toString(), /0 drift/);
});

test('126: guards on production\'s texts of 6/12; the rollback declares the same constants', () => {
  const src = read(`${P}.sql`);
  const live = {
    m_apply_live: '1f186d1d980484d1dc90987d22dcb6e9', m_read_live: 'd0a1749849d42ca43bf1514147949fed',
    m_load_live: '2f01697f8ebfd7782cc308093a157b01', m_board_live: '72e985f6e09c6b010865f538168a0731',
    m_resize_live: 'b5adbb199b7bff4d7f0fc3d70a34cb7d', m_location_live: '4e852a116a9656eada5bb9ccc1215699',
    m_finish_live: '59d88ec85661d3ef2ac957aecd0e0fcd',
  };
  for (const [n, m] of Object.entries(live)) assert.strictEqual(constOf(src, n), m, n);
  const rb = read(`${P}_rollback.sql`);
  for (const n of ['apply', 'read', 'load', 'board']) for (const s of ['live', 'new']) {
    assert.ok(/^[0-9a-f]{32}$/.test(constOf(src, `m_${n}_${s}`) || ''), `m_${n}_${s}`);
    assert.strictEqual(constOf(rb, `m_${n}_${s}`), constOf(src, `m_${n}_${s}`), `rollback m_${n}_${s}`);
  }
});

test('126 adds two columns and two closed helpers, swaps one CHECK; no trigger, view or grant', () => {
  const src = strip(read(`${P}.sql`));
  assert.deepStrictEqual([...src.matchAll(/CREATE (?:OR REPLACE )?(TABLE|VIEW|INDEX|TRIGGER|FUNCTION)\s+(?:public\.)?([a-z_]+)/g)].map((m) => m[2]).filter((n) => n !== 'public'),
    ['plan_h_free_side', 'plan_h_board_free']);
  assert.deepStrictEqual([...src.matchAll(/ADD COLUMN ([a-z_]+)/g)].map((m) => m[1]), ['unordered', 'hour_at']);
  assert.deepStrictEqual([...src.matchAll(/DROP CONSTRAINT ([a-z_]+)/g)].map((m) => m[1]), ['shipments_one_parent']);
  assert.match(src, /ADD CONSTRAINT shipments_one_parent\s+CHECK \(num_nonnulls\(order_id, nat_order_id\) = CASE WHEN unordered THEN 0 ELSE 1 END\)/);
  assert.ok(!/CREATE TRIGGER|DROP (FUNCTION|TABLE|COLUMN|VIEW)|\bGRANT\b/.test(src), 'no trigger, nothing else dropped, no grant');
  assert.match(src, /REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', v_f/);
  // nothing of a point without an order is ever left waiting where no order holds it
  assert.match(src, /plan_h_raise\('bad_input', 'free waits'\)/);
});

test('126 rollback: refuses while a point without an order exists, reverses every hunk, then drops what 126 made', () => {
  const rb = strip(read(`${P}_rollback.sql`));
  assert.ok(rb.indexOf('WHERE unordered') < rb.indexOf('FOR v_g IN'), 'the refusal comes before anything changes');
  assert.ok(rb.lastIndexOf('END LOOP;') < rb.indexOf('DROP FUNCTION'), 'the functions that call the helpers go back first');
  assert.match(rb, /ADD CONSTRAINT shipments_one_parent CHECK \(num_nonnulls\(order_id, nat_order_id\) = 1\)/);
  assert.match(rb, /DROP COLUMN unordered/);
  assert.match(rb, /DROP COLUMN hour_at/);
  assert.match(rb, /126 has not run/);
});
