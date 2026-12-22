// tests/sql-121-drafts.test.js - run: node --test tests/sql-121-drafts.test.js
// The 121 drafts (national load board, wave 2a: schema, plan_loads_read, plan_board_send; owner 5/12) at build time,
// plain node, no database:
//   - every file and the builder are there; ASCII only; the writing files are ONE DO block; verify only reads;
//   - the generated dry runs, rollback and verify have 0 drift (the rollback declares 121's own constants block);
//   - the live md5 121 guards on is production's plan_board of 5/12 (the text 115 wrote);
//   - 121 adds six columns, five CHECKs, one table and two functions, patches no existing function, adds no trigger,
//     and grants only what it creates (the two acts to the Worker, the table to the Worker and the auditor for SELECT).
// The behaviour is proven on PGlite by tms-auditor/test/plan-121.test.mjs (dry run, GO, read, send, refusals, rollback).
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
const P = '121_plan_load_board';
const DO_FILES = [`${P}.sql`, `${P}_dryrun.sql`, `${P}_rollback.sql`, `${P}_rollback_dryrun.sql`];
const BUILDER = path.join(DRAFTS, 'tools/build-121.mjs');

test('121: every file is there, ASCII only; one DO block per writing file; verify only reads', () => {
  for (const f of [...DO_FILES, `${P}_verify.sql`]) {
    const bad = read(f).split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => /[^\x00-\x7f]/.test(l));
    assert.deepStrictEqual(bad, [], `${f}: non-ASCII lines`);
  }
  for (const f of DO_FILES) assert.strictEqual((strip(read(f)).match(/^DO \$/gm) || []).length, 1, f);
  const v = strip(read(`${P}_verify.sql`));
  assert.ok(!/\b(insert|update|delete|create|alter|drop|grant|revoke|truncate)\b/i.test(v));
});

test('121: the builder has no drift (dry runs, rollback, verify)', () => {
  assert.match(execFileSync(process.execPath, [BUILDER, '--check']).toString(), /0 drift/);
});

test('121: guards on production\'s plan_board of 5/12 (115\'s text), which 115 generates', () => {
  const src = read(`${P}.sql`);
  const live = /m_brd_live CONSTANT text := '([0-9a-f]{32})'/.exec(src)[1];
  assert.strictEqual(live, 'ae355c60a2312ed0aa2b850a490de1c0');
  assert.ok(fs.readFileSync(path.join(ROOT, 'worker/migrations/115_rt_partner_plates.sql'), 'utf8').includes(`'${live}'`),
    '115 generates the plan_board text 121 guards on');
  assert.ok(read(`${P}_rollback.sql`).includes(`'${live}'`), 'the rollback declares the same constant');
});

test('121 adds six columns, five CHECKs, one table, two functions; patches nothing; no trigger; grants only its own', () => {
  const src = strip(read(`${P}.sql`));
  assert.deepStrictEqual([...src.matchAll(/ADD COLUMN ([a-z_]+)/g)].map((m) => m[1]),
    ['board_at', 'board_by', 'not_there_at', 'not_there_by', 'user_seq', 'hour_note']);
  assert.deepStrictEqual([...src.matchAll(/(?:ADD )?CONSTRAINT ([a-z_]+) CHECK/g)].map((m) => m[1]),
    ['shipments_board_pair', 'pieces_not_there_pair', 'rt_stops_user_seq', 'piece_legs_hour_note', 'plan_board_loads_side']);
  assert.deepStrictEqual([...src.matchAll(/CREATE (TABLE|VIEW|INDEX|TRIGGER|FUNCTION)\s+(public\.)?([a-z_]+)/g)].map((m) => m[3]),
    ['plan_board_loads', 'plan_loads_read', 'plan_board_send']);
  assert.ok(!/CREATE OR REPLACE|\bDROP\b|CREATE TRIGGER/.test(src), 'no existing function replaced, nothing dropped, no trigger');
  assert.deepStrictEqual([...src.matchAll(/GRANT ([A-Z ]+) ON ([^;]+?) TO ([^;]+);/g)].map((m) => `${m[1]} ${m[2].trim()} ${m[3].trim()}`),
    ['SELECT public.plan_board_loads service_role, tms_reader, tms_check_runner', "EXECUTE FUNCTION %s service_role', v_sig)"]);
  assert.ok(/REVOKE ALL ON public\.plan_board_loads FROM PUBLIC, anon, authenticated, service_role/.test(src), 'the table is born closed');
  assert.ok(/ENABLE ROW LEVEL SECURITY/.test(src));
});

test('121: the hour note is read only by the board read (rule 10: no function decides anything by it)', () => {
  const src = strip(read(`${P}.sql`));
  const fns = [...src.matchAll(/CREATE FUNCTION public\.([a-z_]+)\([\s\S]*?AS \$f\$([\s\S]*?)\$f\$/g)].map((m) => [m[1], m[2]]);
  assert.strictEqual(fns.length, 2);
  assert.deepStrictEqual(fns.filter(([, b]) => b.includes('hour_note')).map(([n]) => n), ['plan_loads_read']);
});
