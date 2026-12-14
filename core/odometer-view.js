// ═══════════════════════════════════════════════════════════════════════
// ODOMETER VIEW — the truck's odometer in words (global OdometerView)
// Owner 14/12/2026: the kilometres show on the truck card, in the trucks list and in the side panel.
// The number is written every night by petras-geotab-sync (122). Freshness is measured on Checked At (when the TMS
// asked Geotab). Read At is NOT shown: today it is the moment of the same question, not the truck's last movement, so
// «τελευταία κίνηση» would be a claim nobody measured. Pure: no DOM, no clock (nowMs is passed in).
// ═══════════════════════════════════════════════════════════════════════
(function () {
'use strict';
const STALE_MS = 48 * 3600 * 1000; // two missed nights; the same limit as the monitor check B-102
const DECREASED_MSG = 'Ο χιλιομετρητής έπεσε σε σχέση με την προηγούμενη ένδειξη· έλεγξε τη συσκευή';

function athens(iso) {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Athens', weekday: 'short', day: 'numeric',
    month: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso))) p[x.type] = x.value;
  const wd = { Sun: 'Κυρ', Mon: 'Δευ', Tue: 'Τρί', Wed: 'Τετ', Thu: 'Πέμ', Fri: 'Παρ', Sat: 'Σάβ' }[p.weekday];
  return { day: `${wd} ${Number(p.day)}/${Number(p.month)}`, time: `${p.hour}:${p.minute}` };
}

// null for a missing value: the list shows «—», never 0
function km(f) {
  const v = f && f['Odometer km'];
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// no Checked At at all counts as stale: an unknown age is never shown as fresh
const isStale = (f, nowMs) => !(nowMs - Date.parse(f && f['Checked At']) <= STALE_MS);

function cardHtml(f, nowMs) {
  const n = km(f);
  const at = f['Checked At'] ? athens(f['Checked At']) : null;
  const sign = f['Decreased'] ? `<span class="ecard-odo-sign" title="${DECREASED_MSG}">!</span>` : '';
  const sub = isStale(f, nowMs)
    ? `<div class="ecard-km-sub ecard-km-stale">${at ? `⚠ ένδειξη της ${at.day}, δεν ενημερώθηκε από τότε` : '⚠ άγνωστη ημέρα ένδειξης'}</div>`
    : `<div class="ecard-km-sub">Geotab · ${at.day} ${at.time}</div>`;
  return `<div class="ecard-km"><span class="ecard-km-num">${n == null ? '—' : n.toLocaleString('el-GR')}</span><span class="ecard-km-unit">χλμ</span>${sign}</div>${sub}`;
}

// The form's locked field: the number never stands without its day
function formText(f) {
  const n = km(f);
  if (n == null) return 'χωρίς ένδειξη';
  return `${n.toLocaleString('el-GR')} · ${f['Checked At'] ? athens(f['Checked At']).day : 'άγνωστη ημέρα'}`;
}

// The one line above the trucks list. rows: [{ plate, fields }], only trucks that HAVE a reading. '' = all fresh.
function listNote(rows, nowMs) {
  const old = rows.filter((r) => isStale(r.fields, nowMs));
  if (!old.length) return '';
  if (old.length < rows.length) {
    const names = old.slice(0, 3).map((r) => r.plate).join(', ');
    return `⚠ Παλιά χιλιόμετρα: ${names}${old.length > 3 ? ` και ${old.length - 3} ακόμη` : ''}`;
  }
  const last = old.map((r) => r.fields['Checked At']).filter(Boolean).sort().pop();
  return last ? `⚠ Τα χιλιόμετρα είναι της ${athens(last).day}` : '⚠ Τα χιλιόμετρα δεν έχουν ημέρα ένδειξης';
}

const OdometerView = Object.freeze({ athens, km, isStale, cardHtml, formText, listNote });
if (typeof module !== 'undefined') module.exports = OdometerView; else window.OdometerView = OdometerView;
})();
