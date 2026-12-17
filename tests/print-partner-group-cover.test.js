// node --test tests/print-partner-group-cover.test.js
// Owner 17/12: a partner's group order is ONE sheet — carrier, plates, agreed rate, every loading and delivery.
const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../print.html'), 'utf8');
const cover = src.slice(src.indexOf('function buildCoverDoc('), src.indexOf('function renderDocs('));

test('a partner group prints the cover only; a driver group keeps one sheet per order', () => {
  assert.match(src, /var coverOnly=isGroup&&computeIsPartner\(items\[0\]\.orderRec\.fields\);/);
  assert.match(src, /var docH=generatePDF\(items\[ii\]\.orderRec, isGroup\);\s*if\(!coverOnly\) htmlArr\.push\(docH\);/);
});

test('the partner cover names the carrier and its plates, and the agreed rate of the whole truck', () => {
  assert.ok(cover.includes("<div class=\"k\">Carrier</div>") && cover.includes("pRec['Partner Truck Plates']"));
  assert.ok(cover.includes("it.orderRec.fields['Partner Rate']") && cover.includes('Agreed Rate'));
  assert.match(cover, /return pbarHTML\+hdHTML\+vbHTML\+routeHTML\+rateHTML\+chipsHTML\+metaHTML\+tlHTML\+notesHTML/);
  assert.ok(cover.includes("' · Ref '+escHtml(ref)"), 'each order with its Reference');
});
