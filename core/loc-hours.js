// ═══════════════════════════════════════════════════════════════════════════
// A PLACE'S HOURS ON ONE DAY — the one reader of LOCATIONS «Opening Hours» (owner 10/12/2026).
//
// Why one file: the driver sheet (print.html, which loads no module) prints «Ωράριο Κυρ 13/12: 06:00–18:00» and the
// order form fills the stop's «Ώρα» from the same text as soon as the place is picked. Two readers would drift
// (principle 3): the paper would say one hour and the form another.
//
// The stored text: «Mon–Fri 06:00–13:00 · Sat 06:00–11:00 · Sun closed» — a day or a day range (a range may wrap the
// week, «Sat–Mon»), then that day's hours; segments split by «·». Hours: «06:00–13:00», «24h», «until 17:00»,
// «from 06:00», «06:00–04:00 next day», «closed». A text not in that form reads as null: the callers then show it
// whole (sheet) or fill nothing (form) — never a guess.
// ═══════════════════════════════════════════════════════════════════════════
(function () {
'use strict';

const KEY = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
const SEG = /^(sun|mon|tue|wed|thu|fri|sat)(?:\s*[–-]\s*(sun|mon|tue|wed|thu|fri|sat))?\s+(\S.*)$/i;

// text + a day 'YYYY-MM-DD[T…]' → { wd (0 = Sun), date 'dd/mm', val (that day's hours as stored), closed, from, to }
// or null (no text, no day, or a text not in the form above). from / to: 'HH:MM' for the order form's window, null
// where the hours give none (24h, closed, «until» has no from, «from» no to, a night past midnight no to).
function on(text, day) {
  if (!text || !day) return null;
  const d = String(day).split('T')[0].split('-');
  if (d.length !== 3 || !(+d[0]) || !(+d[1]) || !(+d[2])) return null;
  // The weekday of the written date itself (UTC), never of a parsed local time: «2026-12-13» is a Sunday everywhere.
  const wd = new Date(Date.UTC(+d[0], +d[1] - 1, +d[2])).getUTCDay();
  let hit = null;
  const segs = String(text).split('·');
  for (let i = 0; i < segs.length; i++) {
    const m = segs[i].trim().match(SEG);
    if (!m) return null;
    const a = KEY[m[1].toLowerCase()], b = m[2] ? KEY[m[2].toLowerCase()] : a;
    for (let k = a, n = 0; n < 7; k = (k + 1) % 7, n++) { if (k === wd && hit === null) hit = m[3].trim(); if (k === b) break; }
  }
  if (hit === null) return null;
  const closed = /^closed$/i.test(hit);
  let from = null, to = null, m;
  if ((m = hit.match(/^(\d{2}:\d{2})\s*[–-]\s*(\d{2}:\d{2})$/))) { from = m[1]; if (m[2] > m[1]) to = m[2]; }
  else if ((m = hit.match(/^(\d{2}:\d{2})\s*[–-]\s*\d{2}:\d{2}\s+next day$/i))) from = m[1];
  else if ((m = hit.match(/^until\s+(\d{2}:\d{2})$/i))) to = m[1];
  else if ((m = hit.match(/^from\s+(\d{2}:\d{2})$/i))) from = m[1];
  return { wd, date: d[2] + '/' + d[1], val: hit, closed, from, to };
}

// The day's hours for a reader: Greek on the driver sheet and in the app, English on the partner sheet.
const WD_GR = ['Κυρ', 'Δευ', 'Τρι', 'Τετ', 'Πεμ', 'Παρ', 'Σαβ'];
const WD_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
function say(h, lang) {
  if (!h) return '';
  if (lang === 'en') return h.closed ? 'CLOSED' : h.val;
  return h.val.replace(/\bclosed\b/ig, 'ΚΛΕΙΣΤΑ').replace(/\buntil\b/ig, 'έως').replace(/\bfrom\b/ig, 'από')
    .replace(/\bnext day\b/ig, 'επόμενης ημέρας').replace(/\b24h\b/ig, '24ωρο');
}
function dayName(h, lang) { return h ? (lang === 'en' ? WD_EN : WD_GR)[h.wd] : ''; }

const LocHours = Object.freeze({ on, say, dayName });
// node: a module; anywhere else a global of the realm that loads it (the app, print.html, a test's vm context)
if (typeof module !== 'undefined' && module.exports) module.exports = LocHours;
else globalThis.LocHours = LocHours;
})();
