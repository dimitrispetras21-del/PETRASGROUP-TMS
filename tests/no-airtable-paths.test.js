// Dead Airtable paths (vd 8/12/2026, ops T88): since the cutover of 28/7/2026 every request goes to the Worker
// (config.js USE_PROXY = true) and the Airtable token is revoked (10/8/2026). The direct-Airtable URL in
// core/api.js, the Airtable cache branch of sw.js and the esbuild bundle page (app.prod.html, served live with a
// bundle that 404s) are gone; a direct Airtable call must not come back through any of them.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('no request URL to api.airtable.com in the api layer or the service worker', () => {
  for (const f of ['core/api.js', 'sw.js']) assert.ok(!read(f).includes('api.airtable.com'), f);
});

test('the bundle page and its build are gone', () => {
  for (const f of ['app.prod.html', 'build.sh']) assert.ok(!fs.existsSync(path.join(ROOT, f)), f + ' still exists');
  assert.strictEqual(JSON.parse(read('package.json')).scripts.build, undefined, 'package.json still has "build"');
});
