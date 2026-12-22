// tests/sql-125-drafts.test.js - run: node --test tests/sql-125-drafts.test.js
// The 125 drafts (national load board, wave 3: what comes from outside - E6 the plan follows the international's
// pallets, E8 a deleted order leaves its truck, both with a notice; E7 "these do not exist" tells the international
// desk; owner 5/12) at build time, plain node, no database:
//   - every file and the builder are there; ASCII only; the writing files are ONE DO block; verify only reads;
//   - the generated dry runs, rollback and verify have 0 drift;
//   - the md5s 125 guards on are production's texts of 6/12 (SELECT that day);
//   - 125 adds ONE column (plan_notices.data) and ONE closed helper, patches four functions; no trigger, no view, no
//     grant; the rollback reverses every hunk and drops what 125 made.
// The behaviour is proven on PGlite by tms-auditor/test/plan-125.test.mjs (dry run, GO, E6, E7, E8, the read, rollback).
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
const P = '125_plan_board_from_outside';
const DO_FILES = [`${P}.sql`, `${P}_dryrun.sql`, `${P}_rollback.sql`, `${P}_rollback_dryrun.sql`];
const BUILDER = fs.existsSync(path.join(DRAFTS, 'tools/build-125.mjs'))
  ? path.join(DRAFTS, 'tools/build-125.mjs') : path.join(ROOT, 'worker/migrations/tools/build-125.mjs');
const constOf = (src, n) => (new RegExp(`${n} CONSTANT text := '([0-9a-f]{32})'`).exec(src) || [])[1];

test('125: every file is there, ASCII only; one DO block per writing file; verify only reads', () => {
  for (const f of [...DO_FILES, `${P}_verify.sql`]) {
    const bad = read(f).split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /[^\x00-\x7f]/.test(l));
    assert.deepStrictEqual(bad, [], `${f}: non-ASCII lines`);
  }
  for (const f of DO_FILES) assert.strictEqual((strip(read(f)).match(/^DO \$/gm) || []).length, 1, f);
  const v = strip(read(`${P}_verify.sql`));
  assert.ok(!/\b(insert|update|delete|create|alter|drop|grant|revoke|truncate)\b/i.test(v));
});

test('125: the builder has no drift (dry runs, rollback, verify)', () => {
  assert.match(execFileSync(process.execPath, [BUILDER, '--check']).toString(), /0 drift/);
});

test('125: guards on production\'s texts of 6/12; the rollback declares the same constants', () => {
  const src = read(`${P}.sql`);
  const live = {
    m_recut_live: '53a6022f8f851641de134cdcf1462d55', m_retire_live: 'af362bc81559d49e570fdca5f7c86f2c',
    m_apply_live: '02a08263138d3246b5c8bee3504de355', m_read_live: 'f203ca03fb83b959091e587ad84cbc5b',
    m_notice_live: '879f3396df6c4c730edb27550ff08c6b', m_drop_live: '959888e31eb29710d552cd004127c55f',
    m_split_live: '1b448c4c99736740219b89ce303e826a', m_finish_live: '59d88ec85661d3ef2ac957aecd0e0fcd',
  };
  for (const [n, m] of Object.entries(live)) assert.strictEqual(constOf(src, n), m, n);
  const rb = read(`${P}_rollback.sql`);
  for (const n of ['recut', 'retire', 'apply', 'read']) for (const s of ['live', 'new']) {
    assert.ok(/^[0-9a-f]{32}$/.test(constOf(src, `m_${n}_${s}`) || ''), `m_${n}_${s}`);
    assert.strictEqual(constOf(rb, `m_${n}_${s}`), constOf(src, `m_${n}_${s}`), `rollback m_${n}_${s}`);
  }
});

test('125 adds one column and one closed helper, patches four functions; no trigger, view or grant', () => {
  const src = strip(read(`${P}.sql`));
  // the patch loop re-creates the four functions it changes as 'public.%I' (their own signature and rights)
  assert.deepStrictEqual([...src.matchAll(/CREATE (?:OR REPLACE )?(TABLE|VIEW|INDEX|TRIGGER|FUNCTION)\s+(?:public\.)?([a-z_]+)/g)].map((m) => m[2]).filter((n) => n !== 'public'),
    ['plan_h_notice_with']);
  assert.deepStrictEqual([...src.matchAll(/ADD COLUMN ([a-z_]+)/g)].map((m) => m[1]), ['data']);
  assert.ok(!/CREATE TRIGGER|\bDROP\b|\bGRANT\b/.test(src), 'no trigger, nothing dropped, no grant');
  assert.match(src, /REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', c_helper/);
  // E7 goes to the international desk; the board's notes are the national desk's
  assert.match(src, /plan_h_notice_with\('intl', 'board_not_there'/);
  assert.match(src, /n\.to_desk = 'natl' and n\.read_at is null/);
});

test('125 rollback: reverses every hunk, then drops the helper and the column', () => {
  const rb = strip(read(`${P}_rollback.sql`));
  assert.match(rb, /DROP FUNCTION public\.plan_h_notice_with/);
  assert.match(rb, /DROP COLUMN data/);
  assert.ok(rb.lastIndexOf('END LOOP;') < rb.indexOf('DROP FUNCTION'), 'the functions that call the helper go back first');
  assert.match(rb, /125 has not run/);
});
