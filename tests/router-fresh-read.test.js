// node --test tests/router-fresh-read.test.js
// T210 (ValueDriven 1/12/2026): navigate() hands every page renderer's return value to tmsFreshRead, so the top bar's
// «Ενημερώθηκε» waits for the page's read (core/fresh-on-return.js). A new page whose renderer is called without
// `_read =` would show the time before its data again: this fails on it.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const SRC = fs.readFileSync(path.join(__dirname, '..', 'core', 'router.js'), 'utf8');

test('every renderer in navigate()\'s page switch is captured as _read, and _read goes to tmsFreshRead', () => {
  const i = SRC.indexOf('  switch (page) {');
  const j = SRC.indexOf('  } catch (e) {', i);
  assert.ok(i > 0 && j > i, 'the page switch is where the test expects it');
  const sw = SRC.slice(i, j);
  const calls = [...sw.matchAll(/(_read = )?\b(render[A-Z]\w*)\(/g)];
  assert.ok(calls.length >= 25, 'found the renderers: ' + calls.length);
  const bare = calls.filter((m) => !m[1]).map((m) => m[2]);
  assert.deepStrictEqual(bare, [], 'renderers called without `_read =`');
  const after = SRC.slice(j, SRC.indexOf('\n}\n', j));
  assert.match(after, /_read = false;/, 'a page module that failed to load is a failed read');
  assert.match(after, /tmsFreshRead\(false\); throw e;/, 'a page that crashed while drawing is a failed read too');
  assert.match(after, /tmsFreshRead\(_read\)/, 'the result goes to the top bar');
});
