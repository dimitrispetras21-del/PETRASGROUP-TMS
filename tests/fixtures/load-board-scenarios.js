// The three scenarios of the approved prototype (docs/national-v5/load-board-2026-11-29/prototype.html, SC), as data for
// core/load-board.js: tests/load-board.test.js requires it; the wave-1 rig injects it as window.LB_SCENARIOS.
// Every name, plate and reference is invented (the repo is public).
// An order: [kind 'A' | 'K', WHOLE reference, day, [[place, pallets, picked up at, arrives at the hub on]], notSent]
(function () {
'use strict';
const SCENARIOS = {
  W: { name: 'Τετάρτη W49', wk: 'W49', today: '2026-11-25', kind: 'A',
    orders: [
      ['A', '4500127098', '2026-11-21', [['Kiato Pack', 5]]],
      ['A', '4500127101', '2026-11-25', [['Argos Pack', 26], ['Nafplio Coop', 6]]],
      ['A', '4500127102', '2026-11-25', [['Argos Pack', 16], ['Skydra Agro', 3], ['Nafplio Coop', 13]]],
      ['A', '4500127103', '2026-11-25', [['Argos Pack', 16], ['Skydra Agro', 3], ['Korinthos Fresh', 13]]],
      ['A', '4500127104', '2026-11-25', [['Argos Pack', 15], ['Sparti Coop', 2], ['Tripoli Agro', 13]]],
      ['A', '4500127105', '2026-11-27', [['Argos Pack', 16], ['Skydra Agro', 1], ['Korinthos Fresh', 14]]],
      ['A', '4500127106', '2026-11-27', [['Argos Pack', 10], ['Skydra Agro', 3], ['Kiato Pack', 18]]],
      ['A', '4500127107', '2026-11-28', [['Argos Pack', 14], ['Skydra Agro', 1], ['Aigio Fresh', 17]]],
      ['A', '4500127108', '2026-11-28', [['Pyrgos Coop', 21], ['Argos Pack', 11]]],
      ['A', '4500127109', '2026-11-28', [['Argos Pack', 20], ['Sparti Coop', 2], ['Nafplio Coop', 8]]],
      ['A', '4500127110', '2026-11-29', [['Argos Pack', 14], ['Skydra Agro', 2], ['Kiato Pack', 16]], true],
      ['A', '4500127111', '2026-11-30', [['Argos Pack', 13], ['Kalamata Agro', 16], ['Skydra Agro', 3]], true],
      ['K', '3800454471', '2026-11-25', [['Attiki Market', 15], ['Thermi Foods', 10], ['Larisa Depot', 8]]],
      ['K', '3800454480', '2026-11-25', [['Patra Market', 20]]],
      ['K', '3800454493', '2026-11-26', [['Attiki Market', 22], ['Ioannina Foods', 8]], true]],
    arrive: [['A', '4500127112', '2026-11-30', [['Argos Pack', 12], ['Nafplio Coop', 9]]], ['A', '4500127113', '2026-12-01', [['Pyrgos Coop', 18], ['Argos Pack', 14]]]] },
  B: { name: 'Παράδειγμα Β', wk: 'W42', today: '2026-10-13', kind: 'K',
    orders: [
      ['K', '3800454471', '2026-10-13', [['Attiki Market', 15], ['Thermi Foods', 10], ['Larisa Depot', 8]]],
      ['K', '3800454480', '2026-10-13', [['Patra Market', 20]]],
      ['K', '3800454493', '2026-10-13', [['Attiki Market', 22], ['Ioannina Foods', 8]]],
      ['K', '2231', '2026-10-13', [['Larisa Depot', 8, 'Naousa Coop']]],
      ['K', '3800454502', '2026-10-15', [['Attiki Market', 12, '', '2026-10-15'], ['Volos Depot', 9, '', '2026-10-15']]]] },
  A: { name: 'Παράδειγμα Α', wk: 'W42', today: '2026-10-15', kind: 'A',
    orders: [
      ['A', '4500125101', '2026-10-15', [['Katerini Coop', 12], ['Larisa Agro', 10]]],
      ['A', '4500125102', '2026-10-15', [['Naousa Coop', 20]]],
      ['A', '4500125103', '2026-10-15', [['Volos Pack', 14], ['Trikala Agro', 6]]]] }
};
const TRUCKS = [['ΗΜΑ 4102', 'Οδηγός Β'], ['ΗΜΑ 4106', 'Οδηγός Ζ'], ['Συνεργάτης Α', 'ΧΚΑ 3167']];
const out = { SCENARIOS, TRUCKS };
if (typeof module !== 'undefined') module.exports = out; else window.LB_SCENARIOS = out;
})();
