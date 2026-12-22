// Work order sheet (vd 8/12/2026, ops T97): the printed sheet and the WhatsApp text carry no estimated cost
// (owner, call 16/10/2026). UNIT ONLY: _mreqSheetFields is extracted from the module and run in a vm with
// stubs for the helpers it calls, as in tests/expiry-bands.test.js.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const S = fs.readFileSync(path.join(__dirname, '..', 'modules', 'maintenance.js'), 'utf8');
const m = S.match(/function _mreqSheetFields\(f\) \{[\s\S]*?\n\}\n/);
if (!m) throw new Error('_mreqSheetFields not found');
const ctx = {
  _mntTypeGr: () => 'Φορτηγό', _mntVehicleType: () => 'truck', _normP: p => p,
  MREQ_STATUS_LABEL: { Open: 'Ανοιχτό' }, _fmtDMY: d => d, _fmtCost: v => v + ' €',
};
vm.runInNewContext(m[0] + '\nthis.fields = _mreqSheetFields;', ctx);

test('the sheet has no estimated cost, even when the order holds one', () => {
  const rows = ctx.fields({ 'Vehicle Plate': 'ΚΗΖ 1234', Priority: 'Κανονικό', Status: 'Open',
    'Date Reported': '2026-12-08', Workshop: 'Συνεργείο Α', 'Estimated Cost': 450 });
  assert.strictEqual(JSON.stringify(rows.map(r => r[0])), JSON.stringify(['Όχημα', 'Προτεραιότητα', 'Κατάσταση', 'Ημ. αναφοράς', 'Συνεργείο']));
  assert.ok(!JSON.stringify(rows).includes('450'), 'no cost value on the sheet');
});
