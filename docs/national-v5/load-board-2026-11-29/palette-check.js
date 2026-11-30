// How far apart the colours of the loads are: for normal sight, and for the two common red-green deficiencies (Machado 2009, severity 1),
// as distances in OKLab. Prints the contrast of each on white, the closest pairs, and an order that keeps neighbours (±1, ±2) apart.
// The first colour stays first and the last stays last. Usage: node palette-check.js '#0B63CE' '#0B8043' … (the PAL list of prototype.html)
'use strict';
const lin = (c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
const hex2 = (h) => [1, 3, 5].map((i) => lin(parseInt(h.substr(i, 2), 16) / 255));
const oklab = ([r, g, b]) => { const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s]; };
const mul = (M, v) => M.map((r) => Math.max(0, Math.min(1, r[0] * v[0] + r[1] * v[1] + r[2] * v[2])));
const DEU = [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]], PRO = [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]];
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b, contrast = (rgb) => 1.05 / (lum(rgb) + 0.05);
const d3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const pal = process.argv.slice(2), R = pal.map(hex2), N = R.map(oklab), D = R.map((x) => oklab(mul(DEU, x))), P = R.map((x) => oklab(mul(PRO, x)));
const pairs = []; for (let i = 0; i < pal.length; i++) for (let j = i + 1; j < pal.length; j++) pairs.push([pal[i], pal[j], d3(N[i], N[j]), Math.min(d3(D[i], D[j]), d3(P[i], P[j])), i, j]);
console.log('contrast', pal.map((h, i) => h + ' ' + contrast(R[i]).toFixed(1)).join('  '));
console.log('worst normal:', pairs.slice().sort((a, b) => a[2] - b[2]).slice(0, 4).map((p) => p[0] + '~' + p[1] + ' ' + p[2].toFixed(3)).join(' | '));
console.log('worst cvd   :', pairs.slice().sort((a, b) => a[3] - b[3]).slice(0, 8).map((p) => p[0] + '~' + p[1] + ' ' + p[3].toFixed(3)).join(' | '));
// order so that neighbours (±1, ±2, cyclic) are far apart for both
const sc = (o) => { let m = 9; for (let i = 0; i < o.length; i++) for (const k of [1, 2]) { const a = o[i], b = o[(i + k) % o.length]; m = Math.min(m, d3(N[a], N[b]), 2 * d3(D[a], D[b]), 2 * d3(P[a], P[b])); } return m; };
let order = pal.map((_, i) => i), best = sc(order), seed = 3; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
for (let it = 0; it < 300000; it++) { const i = 1 + Math.floor(rnd() * (pal.length - 2)), j = 1 + Math.floor(rnd() * (pal.length - 2)); if (i === j) continue; const o = order.slice(); [o[i], o[j]] = [o[j], o[i]]; const s = sc(o); if (s >= best) { best = s; order = o; } }
let nbN = 9, nbC = 9; for (let i = 0; i < order.length; i++) for (const k of [1, 2]) { const a = order[i], b = order[(i + k) % order.length]; nbN = Math.min(nbN, d3(N[a], N[b])); nbC = Math.min(nbC, d3(D[a], D[b]), d3(P[a], P[b])); }
console.log('order:', order.map((i) => "'" + pal[i] + "'").join(', ')); console.log('neighbours min: normal', nbN.toFixed(3), 'cvd', nbC.toFixed(3));
