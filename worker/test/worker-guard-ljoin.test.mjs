// worker/tools/worker-guard.mjs --ljoin (124, owner 5/12/2026: the national load board, wave 2c, E2):
// `rpc: "plan_board_unjoin"` exactly once. --ljoin 0 before that deploy, --ljoin 1 after it; only after --lapply 1
// (one chain). Bundle-like file, as the --lapply test.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const TOOL = path.join(here, '..', 'tools', 'worker-guard.mjs');
const index = readFileSync(path.join(here, '..', 'src', 'index.js'), 'utf8');
const rules = readFileSync(path.join(here, '..', 'src', 'import-rules.mjs'), 'utf8');
const parser = readFileSync(path.join(here, '..', '..', 'core', 'dkv-parser.js'), 'utf8');
const dir = mkdtempSync(path.join(tmpdir(), 'worker-guard-ljoin-'));
const write = (name, text) => { const f = path.join(dir, name); writeFileSync(f, text); return f; };
const run = (file, ...args) => {
  const r = spawnSync(process.execPath, [TOOL, file, ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
};
const PLAN = /\nvar PLAN_WRITES_OPEN = true;\n/.test(index) ? '2' : '1';
const BASE = ['--plan', PLAN, '--handover', '1', '--f3', '1', '--f5', '1', '--edit', '1', '--invoiced', '1', '--rate2', '1', '--self', '1',
  '--road', '1', '--wchk', '1', '--dkv', '1', '--pnlp', '1', '--pmiss', '1', '--ifs', '1', '--pnl', '1', '--plain', '1', '--seq', '1', '--chg', '1',
  '--odr', '1', '--davail', '1', '--lboard', '1', '--lapply', '1'];
const bundle = index + '\n' + rules + '\n' + parser;
const UNJOIN = 'rpc: "plan_board_unjoin"';
const BUNDLE = write('bundle.js', bundle);
const BEFORE = write('before.js', bundle.split(UNJOIN).join('rpc: "plan_unjoin_gone"'));
const TWICE = write('twice.js', bundle + '\n' + UNJOIN + ',\n');

test('a bundle of this source: --ljoin 1 → GUARD OK (55 markers, …, lapply=1, ljoin=1); --ljoin 0 stops on its row', () => {
  assert.equal(index.split(UNJOIN).length - 1, 1);
  let r = run(BUNDLE, ...BASE, '--ljoin', '1');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /GUARD OK \(55 markers, .*lapply=1, ljoin=1\)/);
  r = run(BUNDLE, ...BASE, '--ljoin', '0');
  assert.equal(r.code, 1, r.out);
  assert.equal((r.out.match(/^STOP /gm) || []).length, 1);
});

test('the Worker before it: --ljoin 0 OK, --ljoin 1 STOP; twice = STOP; without --ljoin as before (54)', () => {
  assert.equal(run(BEFORE, ...BASE, '--ljoin', '0').code, 0);
  assert.equal(run(BEFORE, ...BASE, '--ljoin', '1').code, 1);
  assert.equal(run(TWICE, ...BASE, '--ljoin', '1').code, 1);
  const r = run(BEFORE, ...BASE);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /GUARD OK \(54 markers, .*lapply=1\) /);
});

test('usage: --ljoin 1 needs --lapply 1; a wrong flag name or value, or a flag after it, is exit 2, never OK', () => {
  const noLa = BASE.slice(0, -1).concat('0');
  assert.equal(run(BUNDLE, ...noLa, '--ljoin', '1').code, 2);
  assert.equal(run(BUNDLE, ...BASE, '--ljoinx', '1').code, 2);
  assert.equal(run(BUNDLE, ...BASE, '--ljoin', '2').code, 2);
  assert.equal(run(BUNDLE, ...BASE, '--ljoin', '1', '--zz', '1').code, 2);
});
