// worker/tools/worker-guard.mjs --lboard (121, owner 5/12/2026: the national load board, wave 2a):
// `rpc: "plan_loads_read"` and `rpc: "plan_board_send"`, each exactly once. --lboard 0 before that deploy, --lboard 1
// after it; only after --davail 1 (one chain). Bundle-like file, as the --davail test.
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
const dir = mkdtempSync(path.join(tmpdir(), 'worker-guard-lboard-'));
const write = (name, text) => { const f = path.join(dir, name); writeFileSync(f, text); return f; };
const run = (file, ...args) => {
  const r = spawnSync(process.execPath, [TOOL, file, ...args], { encoding: 'utf8' });
  return { code: r.status, out: r.stdout + r.stderr };
};
const PLAN = /\nvar PLAN_WRITES_OPEN = true;\n/.test(index) ? '2' : '1';
const BASE = ['--plan', PLAN, '--handover', '1', '--f3', '1', '--f5', '1', '--edit', '1', '--invoiced', '1', '--rate2', '1', '--self', '1',
  '--road', '1', '--wchk', '1', '--dkv', '1', '--pnlp', '1', '--pmiss', '1', '--ifs', '1', '--pnl', '1', '--plain', '1', '--seq', '1', '--chg', '1', '--odr', '1', '--davail', '1'];
const bundle = index + '\n' + rules + '\n' + parser;
const READ = 'rpc: "plan_loads_read"', SEND = 'rpc: "plan_board_send"';
const BUNDLE = write('bundle.js', bundle);
const BEFORE = write('before.js', bundle.split(READ).join('rpc: "plan_loads_gone"').split(SEND).join('rpc: "plan_send_gone"'));
const HALF = write('half.js', bundle.split(SEND).join('rpc: "plan_send_gone"'));
const TWICE = write('twice.js', bundle + '\n' + READ + ',\n');

test('a bundle of this source: --lboard 1 → GUARD OK (53 markers, …, davail=1, lboard=1); --lboard 0 stops on the two rows', () => {
  assert.equal(index.split(READ).length - 1, 1);
  assert.equal(index.split(SEND).length - 1, 1);
  let r = run(BUNDLE, ...BASE, '--lboard', '1');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /GUARD OK \(53 markers, .*davail=1, lboard=1\)/);
  r = run(BUNDLE, ...BASE, '--lboard', '0');
  assert.equal(r.code, 1, r.out);
  assert.equal((r.out.match(/^STOP /gm) || []).length, 2);
});

test('the Worker before it: --lboard 0 OK, --lboard 1 STOP; half or twice = STOP; without --lboard as before (51)', () => {
  assert.equal(run(BEFORE, ...BASE, '--lboard', '0').code, 0);
  assert.equal(run(BEFORE, ...BASE, '--lboard', '1').code, 1);
  assert.equal(run(HALF, ...BASE, '--lboard', '1').code, 1);
  assert.equal(run(TWICE, ...BASE, '--lboard', '1').code, 1);
  const r = run(BEFORE, ...BASE);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /GUARD OK \(51 markers, .*davail=1\) /);
});

test('usage: --lboard 1 needs --davail 1; a wrong flag name or value, or a flag after it, is exit 2, never OK', () => {
  const noDa = BASE.slice(0, -1).concat('0');
  assert.equal(run(BUNDLE, ...noDa, '--lboard', '1').code, 2);
  assert.equal(run(BUNDLE, ...BASE, '--lboardx', '1').code, 2);
  assert.equal(run(BUNDLE, ...BASE, '--lboard', '2').code, 2);
  assert.equal(run(BUNDLE, ...BASE, '--lboard', '1', '--zz', '1').code, 2);
});
