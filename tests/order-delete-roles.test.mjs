// node --test tests/order-delete-roles.test.mjs
// ops T162 (4/12/2026): only owner and dispatcher delete an international order. The Worker decides
// (ORDER_DELETE_ROLES in worker/src/index.js, tested in worker/test/delete-order-confirm.test.mjs); the front only
// hides «Διαγραφή» and stops deleteIntlOrder early (_INTL_DELETE_ROLES in modules/orders_intl.js). The two lists
// must stay equal, and match the national side (_NATL_DELETE_ROLES), or a role sees a button the Worker refuses.
import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = process.env.TMS_ROOT ? path.resolve(process.env.TMS_ROOT) : path.resolve(HERE, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const list = (src, name) => {
  const m = new RegExp(name + '\\s*=\\s*\\[([^\\]]*)\\]').exec(src);
  assert.ok(m, name + ' not found');
  return m[1].split(',').map((x) => x.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean).sort();
};

test('T162: Worker, international front and national front name the same delete roles', () => {
  const worker = list(read('worker/src/index.js'), 'ORDER_DELETE_ROLES');
  const intl = list(read('modules/orders_intl.js'), '_INTL_DELETE_ROLES');
  const natl = list(read('modules/orders_natl.js'), '_NATL_DELETE_ROLES');
  assert.deepStrictEqual(worker, ['accountant', 'dispatcher', 'owner']);
  assert.deepStrictEqual(intl, worker);
  assert.deepStrictEqual(natl, worker);
});

test('T162: the «Διαγραφή» button and deleteIntlOrder both check the role', () => {
  const src = read('modules/orders_intl.js');
  assert.match(src, /_oiCanDelete\(\)\s*\?\s*`<button[^`]*data-oi-act="delete"/, 'the list button is behind _oiCanDelete()');
  const body = src.slice(src.indexOf('async function deleteIntlOrder('), src.indexOf('async function deleteIntlOrder(') + 400);
  assert.match(body, /if \(!_oiCanDelete\(\)\)/, 'deleteIntlOrder stops before its confirm for other roles');
});

// Behaviour, not only text (code review 4/12): the role list, _oiCanDelete and the first two lines of deleteIntlOrder
// are cut out of the module and run with ROLE set, so «_oiCanDelete returns true» or a list nobody uses fails here.
function deleteHead(role) {
  const src = read('modules/orders_intl.js');
  const roles = (/const _INTL_DELETE_ROLES = \[[^\]]*\];/.exec(src) || [''])[0];
  const can = (/function _oiCanDelete\(\) \{[^\n]*\}/.exec(src) || [''])[0];
  const i = src.indexOf('async function deleteIntlOrder(recId, opts) {\n');
  const lines = src.slice(i).split('\n').slice(1, 3).join('\n');
  assert.ok(roles && can && i >= 0 && /_oiCanDelete/.test(lines) && /confirm\(/.test(lines), 'cut failed');
  const seen = { toast: [], confirm: 0 };
  // eslint-disable-next-line no-new-func
  const fn = new Function('ROLE', 'toast', 'confirm', '_oiDeleteConfirmText',
    `${roles}\n${can}\nreturn async function (recId) {\n${lines}\nreturn 'past the confirm'; };`);
  const run = fn(role, (m) => seen.toast.push(m), () => { seen.confirm++; return true; }, async () => 'text');
  return { run, seen };
}

test('T162: deleteIntlOrder stops management and warehouse before the confirm; owner, dispatcher and accountant reach it', async () => {
  for (const role of ['management', 'warehouse', '']) {
    const { run, seen } = deleteHead(role);
    assert.strictEqual(await run('rec1'), undefined, role);
    assert.strictEqual(seen.confirm, 0, role + ': no confirm');
    assert.match(seen.toast[0] || '', /owner, dispatcher και accountant/, role + ': says who may delete');
  }
  for (const role of ['owner', 'dispatcher', 'accountant']) {
    const { run, seen } = deleteHead(role);
    assert.strictEqual(await run('rec1'), 'past the confirm', role);
    assert.strictEqual(seen.confirm, 1, role);
  }
});

// The national side has two doors (owner, email 4/12/2026: «Και Accountant»): an old national order is a DELETE on
// national_orders (PERMISSIONS), a v5 one goes through POST /plan/delete (PLAN_PERMS). The accountant needs both, and
// management neither.
test('T162: the accountant may delete national orders at both Worker doors; management may not', () => {
  const src = read('worker/src/index.js');
  const block = (role) => {
    const i = src.indexOf(`\n  ${role}: {\n    "*": ["GET"],`);
    assert.ok(i >= 0, role + ' PERMISSIONS block');
    return src.slice(i, src.indexOf('\n  },', i));
  };
  assert.match(block('accountant'), /national_orders: \["GET", "PATCH", "DELETE"\]/);
  assert.doesNotMatch(block('management'), /national_orders: \[[^\]]*"DELETE"/);
  const plan = (role) => (new RegExp(`\\n  ${role}: \\{ board: \\["GET"\\][^\\n]*`).exec(src) || [''])[0];
  assert.match(plan('accountant'), /\bdelete: \["POST"\]/);
  assert.doesNotMatch(plan('management'), /\bdelete: \["POST"\]/);
});
