// tests/sql-119-countries.test.js - run: node --test tests/sql-119-countries.test.js
// The 119 drafts (partners and clients store the country as its code; owner 5/9/2026 and 27/11/2026; ValueDriven
// 4/12/2026, ops T212), plain node, no database: every file is there, ASCII only, the dry run holds the migration's
// block unchanged, the map is exactly the eight spellings measured on 4/12/2026 and each maps to a real code that
// core/countries.js knows, EU-Other and empty are never touched, only partners.country and clients.country change,
// every changed row gets its audit row, the rollback reads those rows back, and verify only reads.
// Proven on the local copy (dump of 4/12/2026): the dry run converts 401 partners and 5 clients, writes 406 audit rows
// and keeps nothing; the run, verify and rollback are in docs/sessions/2026-12-04-vd-nick-countries-to-codes.md.
'use strict';
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
// drafts/ until the owner runs them, then one up (CLAUDE.md rule 5); never both
const file = (f) => {
  const d = path.join(ROOT, 'worker/migrations/drafts', f), m = path.join(ROOT, 'worker/migrations', f);
  if (fs.existsSync(d) && fs.existsSync(m)) throw new Error(`${f} in drafts/ AND one up`);
  return fs.existsSync(d) ? d : m;
};
const read = (f) => fs.readFileSync(file(f), 'utf8');
const P = '119_countries_to_codes';
const FILES = [`${P}.sql`, `${P}_dryrun.sql`, `${P}_rollback.sql`, `${P}_verify.sql`];
const noComments = (s) => s.replace(/--[^\n]*/g, '');
// the U& escape of the one Greek spelling, decoded
const ELLADA = 'ΕΛΛΑΔΑ';
const MAP = { Greece: 'GR', GREECE: 'GR', [ELLADA]: 'GR', 'NORTH MACEDONIA': 'MK', POLAND: 'PL', ROMANIA: 'RO' };

function sqlMap() {
  const m = /c_map\s+CONSTANT jsonb := jsonb_build_object\(([\s\S]*?)\);/.exec(read(`${P}.sql`));
  assert.ok(m, 'c_map not found');
  const parts = m[1].split(/,\s*/).map((s) => s.trim());
  const val = (s) => {
    const u = /^U&'((?:\\[0-9A-F]{4})+)'$/.exec(s);
    if (u) return u[1].split('\\').filter(Boolean).map((h) => String.fromCharCode(parseInt(h, 16))).join('');
    return /^'([^']*)'$/.exec(s)[1];
  };
  const out = {};
  for (let i = 0; i < parts.length; i += 2) out[val(parts[i])] = val(parts[i + 1]);
  return out;
}

test('every 119 file is there and ASCII only', () => {
  for (const f of FILES) assert.doesNotMatch(read(f), /[^\x00-\x7F]/, `${f} holds a non-ASCII character`);
});

test('the dry run holds the migration block unchanged, then undoes it with its own error', () => {
  const main = read(`${P}.sql`);
  const inner = main.slice(main.indexOf('DO $do$') + 'DO $do$'.length, main.lastIndexOf('END $do$;')).trim();
  const dry = read(`${P}_dryrun.sql`);
  const a = dry.indexOf('verbatim =====') + 'verbatim ====='.length;
  const block = dry.slice(a, dry.indexOf('-- ===== end of the verbatim block')).trim();
  assert.strictEqual(block, `${inner}\nEND;`);
  assert.match(dry, /RAISE EXCEPTION 'DRY RUN 119 finished - EVERYTHING UNDONE, nothing kept\.';\s*END \$dry\$;\s*$/);
});

test('the map is exactly the measured spellings; each code is one core/countries.js knows and reads the same way', () => {
  assert.deepStrictEqual(sqlMap(), MAP);
  const ctx = { console: { log() {} }, Intl, window: {} };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'core/countries.js'), 'utf8'), ctx);
  const countryCode = vm.runInContext('countryCode', ctx);
  for (const [name, code] of Object.entries(MAP)) assert.strictEqual(countryCode(name), code, name);
  assert.ok(!('EU-Other' in MAP), 'EU-Other stays as it is (owner 4/12)');
});

test('only partners.country and clients.country change, each change with its audit row; nothing deleted', () => {
  const body = noComments(read(`${P}.sql`));
  assert.deepStrictEqual(body.match(/UPDATE public\.\w+ SET \w+/g), ['UPDATE public.partners SET country', 'UPDATE public.clients SET country']);
  assert.deepStrictEqual(body.match(/INSERT INTO public\.\w+/g), ['INSERT INTO public.audit_log']);
  assert.strictEqual(body.match(/\b(DELETE|TRUNCATE|DROP|ALTER|GRANT|REVOKE|CREATE)\b/gi), null);
  assert.match(body, /IF v_a <> v_p \+ v_c THEN/);
  assert.match(body, /AND NOT c_map \? country/, 'an unlisted spelling stops it');
});

test('the rollback puts back only what 119 wrote and a later edit wins; verify only reads', () => {
  const rb = noComments(read(`${P}_rollback.sql`));
  assert.match(rb, /WHERE a\.actor = c_actor/);
  assert.match(rb, /p\.country = b\.new_country/);
  assert.match(rb, /c\.country = b\.new_country/);
  const v = noComments(read(`${P}_verify.sql`));
  assert.strictEqual(v.match(/\b(DELETE|UPDATE|INSERT|TRUNCATE|DROP|ALTER|GRANT|REVOKE|CREATE)\b/gi), null);
  assert.strictEqual((v.match(/^\s*SELECT\b/gim) || []).length, 1);
});
