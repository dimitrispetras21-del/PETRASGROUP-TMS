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
  assert.deepStrictEqual(worker, ['dispatcher', 'owner']);
  assert.deepStrictEqual(intl, worker);
  assert.deepStrictEqual(natl, worker);
});

test('T162: the «Διαγραφή» button and deleteIntlOrder both check the role', () => {
  const src = read('modules/orders_intl.js');
  assert.match(src, /_oiCanDelete\(\)\s*\?\s*`<button[^`]*data-oi-act="delete"/, 'the list button is behind _oiCanDelete()');
  const body = src.slice(src.indexOf('async function deleteIntlOrder('), src.indexOf('async function deleteIntlOrder(') + 400);
  assert.match(body, /if \(!_oiCanDelete\(\)\)/, 'deleteIntlOrder stops before its confirm for other roles');
});
