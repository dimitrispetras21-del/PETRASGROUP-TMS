// ═══════════════════════════════════════════════
// CORE — FORM HELPERS
// Shared location/client dropdown widgets for order forms
// Depends on: utils.js (escapeHtml), api.js (atGet, atGetAll)
// ═══════════════════════════════════════════════

// ─── Shared caches (used by both intl + natl modules) ──
const _fhLocationsArr = [];  // [{id,label}]
const _fhLocationsMap = {};  // recId → label
const _fhClientsMap   = {};  // recId → name
const _fhClientCache  = {};  // query → {at, res: [{id,label}]}; '\u0001' + probe word → {at, recs} the server's records (F19, 60 s each)

// The location records (Name/City/Country) — the reference preload's copy
// when it has landed (kept fresh by its revalidate), else the same single
// shared read (api.js refLocationsFetch). Never a second full-table read.
async function fhLocationRecords() {
  const ref = typeof getRefLocations === 'function' ? getRefLocations() : [];
  if (ref.length) return ref;
  return refLocationsFetch();
}

// A place's line in every picker. One list everywhere (owner 5/9): the picker
// shows the Greek name even when the record still stores an old English/Greek
// spelling or code.
function _fhLocLabel(f) {
  return [f['Name'], f['City'], typeof countryName === 'function' ? countryName(f['Country']) : f['Country']].filter(Boolean).join(', ');
}

// The picker lines of a LOCATIONS read, sorted: one rule for the first read and the background re-read.
// 099's «TRANSFER POINT» (the place of every free-text transfer point) is never a place to pick (core/constants.js).
function _fhLocItems(records) {
  return records.filter(r => !(typeof isTransferPointLoc === 'function' && isTransferPointLoc(r.id)))
    .map(r => ({ id: r.id, label: _fhLocLabel(r.fields) })).sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * Load all locations into shared cache (idempotent)
 */
async function fhLoadLocations() {
  if (_fhLocationsArr.length) return;
  const locs = await fhLocationRecords();
  // Two callers can await the same read (the Orders page loads both types at
  // once): only the first fills the shared arrays, or every picker doubles.
  if (_fhLocationsArr.length) return;
  // Push into shared array (don't reassign — other refs may hold it)
  _fhLocItems(locs).forEach(l => {
    _fhLocationsArr.push(l);
    _fhLocationsMap[l.id] = l.label;
  });
}

// SWR (owner 12/8): φρεσκάρισμα των shared arrays ΕΠΙ ΤΟΠΟΥ από το background
// revalidate του api.js — νέες/μετονομασμένες τοποθεσίες χωρίς reload. In-place
// (length=0, push) γιατί άλλα modules κρατούν αναφορά στο ίδιο array.
function _fhRefreshLocations(locRecords) {
  if (!Array.isArray(locRecords) || !locRecords.length || !_fhLocationsArr.length) return;
  const sorted = _fhLocItems(locRecords);
  _fhLocationsArr.length = 0;
  sorted.forEach(l => {
    _fhLocationsArr.push(l);
    _fhLocationsMap[l.id] = l.label;
  });
}

// A renamed client's new name over the old one (core/api.js _refDataFetchFresh). Only names already in the map are
// replaced: the map holds the clients a page has printed, and adding all 1,900 would change nothing on screen.
function _fhRefreshClients(clientRecords) {
  if (!Array.isArray(clientRecords) || !clientRecords.length) return;
  clientRecords.forEach(r => {
    const name = r && r.fields && r.fields['Company Name'];
    if (name && Object.prototype.hasOwnProperty.call(_fhClientsMap, r.id)) _fhClientsMap[r.id] = name;
  });
}

// F52 (live 31/10): a place saved in «Τοποθεσίες» was not in the order forms' pickers until a reload — the list
// above is read once per page (fhLoadLocations returns while it holds anything) and the background re-read runs
// once per load. The saved record goes into THE list (no copy of it), with the label fhLoadLocations gives it, in
// its sorted place; a renamed place replaces its old line. A list not read yet is left alone: its first read comes
// after the save (atCreate/atPatch cleared the reference cache). Known limit, kept simple (code review r5): a
// background re-read that started before the save and lands after it rebuilds the list without the place — a
// window of the page's first seconds. The v5 catalogue (/plan/lookups, the place's number) is told to read again on
// its next use, or the national v5 form would find the place and refuse it at «Αποθήκευση».
function fhLocationSaved(rec) {
  if (!rec || !rec.id || !rec.fields) return;
  if (typeof PlanIds !== 'undefined' && typeof PlanIds.stale === 'function') PlanIds.stale();
  if (!_fhLocationsArr.length) return;
  const item = { id: rec.id, label: _fhLocLabel(rec.fields) };
  const at = _fhLocationsArr.findIndex(l => l.id === rec.id);
  if (at !== -1) _fhLocationsArr.splice(at, 1);
  const pos = _fhLocationsArr.findIndex(l => l.label.localeCompare(item.label) > 0);
  _fhLocationsArr.splice(pos === -1 ? _fhLocationsArr.length : pos, 0, item);
  _fhLocationsMap[rec.id] = item.label;
}

/**
 * Search clients by name (cached, debounced externally)
 */
async function fhSearchClients(q) {
  if (!q || q.length < 2) return [];
  const key = q.toLowerCase();
  // 60 s, as the probe below (F19): a client created meanwhile is found by the next search of the same text. Expired
  // entries leave here, so a day of searching does not keep every answer in memory.
  const now = Date.now();
  for (const k of Object.keys(_fhClientCache)) if (now - _fhClientCache[k].at >= 60000) delete _fhClientCache[k];
  if (_fhClientCache[key]) return _fhClientCache[key].res;
  const safe = q.replace(/[^a-zA-Z0-9\s\u0370-\u03FF\u1F00-\u1FFF.-]/g, '').trim();
  if (!safe) return [];
  // F19 (live 28/10): «name + start of the 2nd word» found nothing while one word worked. The whole phrase went to
  // the server as ONE ilike, and 279 of 1,927 live names (SELECT 28/10) have two spaces between words, others «-»;
  // the Worker also sends the phrase through URLSearchParams (a space travels as «+»; not measured). So the server is
  // asked for ONE word (the probe, below) and every word must then be in the name, in any order, with the search
  // rule of the boards (_fhNorm: any case, no accents, Greek = Latin).
  // The probe is the FIRST word of 3+ letters (else the one with most): it stays the same while the 2nd word is being
  // typed, so its answer, kept by the probe word for 60 s, is filtered here without one more paged read per keystroke
  // (60 s, not the session: a client created meanwhile must be found by the next search); a short «Α.Ε.» / «&» never
  // probes every S.A. company. A probe of fewer than 2 letters (punctuation, «a b») asks nothing.
  const words = safe.split(/\s+/).filter(Boolean);
  const letters = (w) => w.replace(/[.\-]/g, '').length;
  const probe = words.find((w) => letters(w) >= 3) || words.reduce((a, w) => (letters(w) > letters(a) ? w : a), '');
  // one letter would read most of the table («a b»): the user's next letter asks
  if (letters(probe) < 2) return [];
  const pk = '\u0001' + probe.toLowerCase();
  // the read IN FLIGHT is kept too: keystrokes during a slow paged read share it instead of starting their own
  if (!_fhClientCache[pk]) {
    const p = atGet(TABLES.CLIENTS, `SEARCH(LOWER("${probe}"), LOWER({Company Name}))`, false);
    _fhClientCache[pk] = { at: now, recs: p };
    p.catch(() => { if (_fhClientCache[pk] && _fhClientCache[pk].recs === p) delete _fhClientCache[pk]; });   // a failure is not kept
  }
  const recs = await _fhClientCache[pk].recs;
  // the plain lower-case test as well: a word typed from the middle of a Greek digraph («υκ» of «Λουκ…») matches
  // the server's ilike but not its _fhNorm form («ou» ≠ «y») — a name the server found is never dropped here
  const need = words.map(w => [w.toLowerCase(), _fhNorm(w)]);
  const res = recs
    .map(r => ({ id: r.id, label: r.fields['Company Name'] || '' }))
    .filter(c => { const l = c.label.toLowerCase(), n = _fhNorm(c.label); return need.every(([w, nw]) => l.includes(w) || n.includes(nw)); })
    .sort((a, b) => a.label.localeCompare(b.label))
    .slice(0, 30);
  // as old as the probe records it was filtered from: never kept past their 60 s
  _fhClientCache[key] = { at: _fhClientCache[pk] ? _fhClientCache[pk].at : now, res };
  res.forEach(c => { _fhClientsMap[c.id] = c.label; });
  return res;
}

/**
 * Batch-resolve client IDs to names (for pre-loading table views)
 */
async function fhBatchResolveClients(ids) {
  // Names the reference preload already holds (every client, Company Name)
  // cost no request (perf 29/9: 3 batches per Orders open asked for names
  // that were already in memory). Only the rest is fetched, as before.
  const ref = typeof getRefClients === 'function' ? getRefClients() : [];
  if (ref.length && ids.some(id => !_fhClientsMap[id])) {
    const want = new Set(ids.filter(id => !_fhClientsMap[id]));
    ref.forEach(r => { if (want.has(r.id) && r.fields['Company Name']) _fhClientsMap[r.id] = r.fields['Company Name']; });
  }
  const unresolvedIds = ids.filter(id => !_fhClientsMap[id]);
  if (!unresolvedIds.length) return;
  const batches = [];
  for (let i = 0; i < unresolvedIds.length; i += 10) {
    const batch = unresolvedIds.slice(i, i + 10);
    const f = `OR(${batch.map(id => `RECORD_ID()="${id}"`).join(',')})`;
    batches.push(
      // safeFetch: a failed batch leaves those ids unresolved, and the caller
      // falls back to displaying the raw record id ("recAbc123...") as if it
      // were a company name. That is not a wrong number, so it stays soft, but
      // it was previously invisible: nothing reached /app-errors, so a partly
      // broken CLIENTS read looked like odd data rather than a fetch failure.
      safeFetch(
        () => atGetAll(TABLES.CLIENTS, { filterByFormula: f, fields: ['Company Name'] }, false),
        'form-helpers: resolve client names'
      )
    );
  }
  const results = await Promise.all(batches);
  // didFail results are tagged empty arrays, so flat() handles them without a
  // guard; the ids simply stay unresolved, exactly as before this change.
  results.flat().forEach(r => { _fhClientsMap[r.id] = r.fields['Company Name'] || r.id; });
}

/**
 * Resolve a single client record ID to a name
 */
async function fhResolveClientName(recId) {
  if (!recId) return '';
  if (_fhClientsMap[recId]) return _fhClientsMap[recId];
  try {
    const d = await atGetOne(TABLES.CLIENTS, recId);
    const name = d.fields?.['Company Name'] || '';
    _fhClientsMap[recId] = name;
    return name;
  } catch (e) { return ''; }
}

/**
 * Get client name from clients map (synchronous, for table rendering)
 */
function fhClientName(clientField) {
  const id = Array.isArray(clientField) ? clientField[0] : null;
  return id ? escapeHtml(_fhClientsMap[id] || id.slice(-6)) : '\u2014';
}

/**
 * Get location label from shared cache
 */
function fhLocationLabel(recId) {
  return _fhLocationsMap[recId] || '';
}

// ─── Dropdown widgets (for inline HTML in forms) ───────

/**
 * Build a location select widget HTML
 * @param {string} id - Unique field identifier
 * @param {string} currentId - Current location record ID (or '')
 * @param {string} [locDropFn='fhLocDrop'] - Name of the dropdown handler function
 */
function fhLocSelect(id, currentId, locDropFn) {
  const fn = locDropFn || 'fhLocDrop';
  const label = currentId ? (_fhLocationsMap[currentId] || '') : '';
  return `<div style="position:relative">
    <input class="form-input" id="ls_${id}" autocomplete="off" value="${escapeHtml(label)}"
      placeholder="Search location..."
      oninput="if(!this.value.trim())document.getElementById('lv_${id}').value='';${fn}('${id}',this.value)"
      onfocus="${fn}('${id}',this.value)"
      onblur="fhHideDrop('ls_${id}_d')">
    <input type="hidden" id="lv_${id}" value="${currentId || ''}">
    <div id="ls_${id}_d" class="linked-drop" style="display:none"></div>
  </div>`;
}

/**
 * Build a client select widget HTML
 * @param {string} id - Unique field identifier
 * @param {string} currentId - Current client record ID (or '')
 * @param {string} currentLabel - Current client name
 * @param {string} [clientDropFn='fhClientDrop'] - Name of the dropdown handler function
 */
function fhClientSelect(id, currentId, currentLabel, clientDropFn) {
  const fn = clientDropFn || 'fhClientDrop';
  return `<div style="position:relative">
    <input class="form-input" id="ls_${id}" autocomplete="off" value="${escapeHtml(currentLabel || '')}"
      placeholder="Type 2+ chars to search..."
      oninput="if(!this.value.trim())document.getElementById('lv_${id}').value='';${fn}('${id}',this.value)"
      onblur="fhHideDrop('ls_${id}_d')">
    <input type="hidden" id="lv_${id}" value="${currentId || ''}">
    <div id="ls_${id}_d" class="linked-drop" style="display:none"></div>
  </div>`;
}

/**
 * Hide a dropdown after a short delay (for onblur)
 */
function fhHideDrop(dropId) {
  setTimeout(() => {
    const d = document.getElementById(dropId);
    if (d) d.style.display = 'none';
  }, 200);
}

/**
 * Show location dropdown filtered by query
 */
// 9/9 (owner: «πληκτρολογούσα και δεν εμφανίζονταν τοποθεσίες»): locations are
// stored in Latin/ELOT 743 spelling (9/8 decision), so a dispatcher typing
// «Βέροια» matched nothing. Compare both sides transliterated and accent-free.
const _FH_EL = { 'α':'a','β':'v','γ':'g','δ':'d','ε':'e','ζ':'z','η':'i','θ':'th','ι':'i','κ':'k','λ':'l','μ':'m','ν':'n','ξ':'x','ο':'o','π':'p','ρ':'r','σ':'s','ς':'s','τ':'t','υ':'y','φ':'f','χ':'ch','ψ':'ps','ω':'o' };
function _fhNorm(s) {
  let t = String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  t = t.replace(/ου/g, 'ou').replace(/αυ/g, 'av').replace(/ευ/g, 'ev').replace(/(^|\s)μπ/g, '$1b').replace(/(^|\s)ντ/g, '$1d').replace(/γγ/g, 'ng').replace(/γκ/g, 'gk');
  // one space between words, none at the ends (owner 1/11): a name stored with a no-break or double space
  // («VERMION FRESH<nbsp> (WAREHOUSE)») was never found by the plain space a person types. \s holds the no-break,
  // figure and narrow spaces; the zero-width one is named.
  return t.replace(/[α-ω]/g, c => _FH_EL[c] || c).replace(/[\s\u200b]+/g, ' ').trim();
}
// One search rule for the Weekly boards (v4 and v1, Pantelis 21/10): _fhNorm
// (any case, no accents, Greek → Latin like the stored place names, so
// «Βέροια» finds «Veroia») and no spaces, dashes, dots or slashes («iaz4471»
// finds «IAZ 4471»). A text of several fields keeps them apart with a char no
// query can hold, so a query never matches across two fields (truck+trailer).
function fhSearchNorm(s) { return _fhNorm(s).replace(/[\s\-‐-―./]+/g, ''); }
function fhSearchBlob(parts) { return parts.filter(Boolean).map(fhSearchNorm).join('\u0001'); }
// Sotiris report 8/11 (item 11): a place was found only by its label's exact run of letters. «Μπάρμπα Στάθης Σίνδος»
// missed «BARMPA STATHIS MAVEE - BARBA STATHIS S.A., Sindos» (the comma, the words between) and «Barba Stathis» missed
// «BARMPA STATHIS» (μπ in a word is «mp» in one record, «b» in another). The places picker now asks every typed word
// in any order, on both sides folded to one spelling of the sounds Greek names are written with in Latin (mp/b,
// nt/d, gk/gg/ng/g, ch/kh/h, ph/f, ou/u, ei/oi/y/ee/i, double letters). Only for matching — _fhNorm and the stored
// names stay as they are (tests/wi4-search-norm.test.js pins _fhNorm).
function fhLocFold(s) {
  return _fhNorm(s).replace(/[^a-z0-9\u00c0-\u024f\s]+/g, ' ')
    .replace(/mp/g, 'b').replace(/nt/g, 'd').replace(/g[kg]|ng/g, 'g').replace(/[ck]h/g, 'h').replace(/ph/g, 'f')
    .replace(/ou/g, 'u').replace(/ei|oi|ee|y/g, 'i').replace(/([a-z])\1+/g, '$1').replace(/\s+/g, ' ').trim();
}
// The query's words, read once per keystroke (not once per place): each as typed (_fhNorm) and folded (fhLocFold).
function fhLocWords(q) {
  return _fhNorm(String(q || '')).split(' ').filter(Boolean).map(w => ({ n: w, f: fhLocFold(w) }));
}
// every word of the query is in the label, as typed OR folded: as typed keeps a half-typed word («Vero» → Veroia,
// «Ken» → Kentro, whose folds «veria» / «kedro» it does not hold yet), folded finds the other spelling. Empty = all.
function fhLocMatch(o, q) {
  const words = Array.isArray(q) ? q : fhLocWords(q);
  if (!words.length) return true;
  const n = o._n || (o._n = _fhNorm(o.label));
  const f = o._f || (o._f = fhLocFold(o.label));
  return words.every(w => n.includes(w.n) || (!!w.f && f.includes(w.f)) || !w.f);
}
function fhLocDrop(id, q) {
  const words = fhLocWords(q);
  const pool = words.length
    ? _fhLocationsArr.filter(o => fhLocMatch(o, words)).slice(0, 25)
    : _fhLocationsArr.slice(0, 25);
  fhShowDrop('ls_' + id + '_d', id, pool);
}
// Case-keeping ELOT transliteration for STORED names (locations are Latin-only,
// owner 9/8) — _fhNorm lowercases, which is right for search and wrong for a name.
function _fhTranslit(s) {
  const one = w => {
    if (!/[Ͱ-Ͽ]/.test(w)) return w;
    const t = w.normalize('NFD').replace(/[̀-ͯ]/g, '');
    const allUp = t === t.toUpperCase();
    const l = t.toLowerCase().replace(/ου/g, 'ou').replace(/αυ/g, 'av').replace(/ευ/g, 'ev').replace(/^μπ/, 'b').replace(/^ντ/, 'd').replace(/γγ/g, 'ng').replace(/γκ/g, 'gk').replace(/[α-ω]/g, c => _FH_EL[c] || c);
    if (allUp) return l.toUpperCase();
    return /^[Α-Ω]/.test(t) ? l.charAt(0).toUpperCase() + l.slice(1) : l;
  };
  return String(s || '').split(/(\s+)/).map(w => /^\s+$/.test(w) ? w : one(w)).join('');
}
if (typeof window !== 'undefined') { window._fhNorm = _fhNorm; window._fhTranslit = _fhTranslit; window.fhLocFold = fhLocFold; window.fhLocMatch = fhLocMatch; window.fhLocWords = fhLocWords; }

/**
 * Show client dropdown with async search
 */
let _fhClientTimer = null;
function fhClientDrop(id, q) {
  clearTimeout(_fhClientTimer);
  const d = document.getElementById('ls_' + id + '_d');
  if (q.length < 2) { if (d) d.style.display = 'none'; return; }
  if (d) {
    d.style.display = 'block';
    d.innerHTML = '<div style="padding:10px 12px;font-size:12px;color:var(--text-dim)">Searching...</div>';
  }
  _fhClientTimer = setTimeout(async () => {
    const results = await fhSearchClients(q);
    fhShowDrop('ls_' + id + '_d', id, results);
  }, 300);
}

/**
 * Render dropdown items
 */
function fhShowDrop(dropId, id, items) {
  const d = document.getElementById(dropId);
  if (!d) return;
  if (!items.length) { d.style.display = 'none'; return; }
  d.style.display = 'block';
  d.innerHTML = items.map(o => {
    const safeLabel = o.label.replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    return `<div onmousedown="fhPickLinked('${id}','${o.id}','${safeLabel}')"
      class="linked-drop-item">${escapeHtml(o.label)}</div>`;
  }).join('');
}

/**
 * Pick a linked record from dropdown
 */
function fhPickLinked(id, recId, label) {
  const s = document.getElementById('ls_' + id);
  if (s) s.value = label;
  const v = document.getElementById('lv_' + id);
  if (v) v.value = recId;
  const d = document.getElementById('ls_' + id + '_d');
  if (d) d.style.display = 'none';
  // Owner 10/12: a form that reacts to a pick (the international order form fills the stop's hours from the place)
  // listens for this; a pick fired no event before. A custom name, so no existing «change» handler runs twice.
  if (v) v.dispatchEvent(new CustomEvent('fh:picked', { bubbles: true, detail: { id, recId } }));
}

// ─── Searchable select: type to filter a long list (T33, walkthrough 13/10 #1) ─
// Owner 13/10 on the work-order vehicle list: «δεν μπορεί να πληκτρολογείς ο
// χρήστης για να βρει γρήγορα το όχημα». fhSelectSearch(sel) draws a type-to-filter
// box OVER an existing <select> and keeps that select as the only source of truth:
// every reader (sel.value, sel.options), every programmatic write (sel.value = x,
// e.g. the invoice scan) and every onchange handler keep working unchanged, so no
// save path changes when a screen adopts it.
// Plates are stored in Latin letters (76 of 76, 14/10), but a Greek keyboard types
// the look-alike letter (Η for H, Ρ for P), so query and options both go through
// _fhPlateNorm. Spaces and dashes are ignored: «ΙΑΒ 12» finds «IAB-1234».
// RULE for every vehicle dropdown, new ones included: put data-fh-search on the
// <select> and call fhSelectSearch on it (or fhSelectSearchIn on the container)
// right after the markup is in the page. tests/plate-search.test.js fails otherwise.
const _FH_PLATE_GR = { 'Α':'A','Β':'B','Ε':'E','Ζ':'Z','Η':'H','Ι':'I','Κ':'K','Μ':'M','Ν':'N','Ο':'O','Ρ':'P','Τ':'T','Υ':'Y','Χ':'X' };
function _fhPlateNorm(s) {
  return String(s || '').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[\s\-]/g, '').replace(/[ΑΒΕΖΗΙΚΜΝΟΡΤΥΧ]/g, c => _FH_PLATE_GR[c]);
}

/**
 * Turn an existing <select> into a searchable one: click opens the whole list,
 * typing narrows it, ↑/↓ + Enter pick, Esc or leaving the field keeps the last pick.
 * Text that matches nothing is never saved: the select only ever holds one of its
 * own options. An emptied field selects the empty option, when the select has one.
 * @param {HTMLSelectElement} sel - The select, already in the DOM
 * @param {Object} [opts]
 * @param {Object} [opts.keep] - {optionValue: inputId}: options always listed,
 *   whatever is typed (e.g. «Άλλο όχημα»); picking one copies the typed text into
 *   that input when it is empty, so the user does not type the plate twice
 */
let _fhCbSeq = 0;
function fhSelectSearch(sel, opts) {
  if (!sel || sel._fhSearch || !sel.parentNode) return;
  sel._fhSearch = true;
  const keep = (opts && opts.keep) || {};
  const proto = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  const base = sel.id || ('fhcb' + (++_fhCbSeq));
  // The box takes the select's place and look on every screen (form, toolbar,
  // table row): its classes, its inline layout (flex:1, margins) on the wrapper,
  // and, where the select had no class (styled by a «.toolbar select» rule that
  // an input does not match), its computed look.
  const cs = getComputedStyle(sel);
  const shown = sel.offsetWidth > 0;
  const pcs = getComputedStyle(sel.parentNode);
  const room = sel.parentNode.clientWidth - parseFloat(pcs.paddingLeft || 0) - parseFloat(pcs.paddingRight || 0);
  const fills = !shown || sel.offsetWidth >= room - 2;
  const wrap = document.createElement('div');
  wrap.className = 'fh-cb';
  wrap.style.cssText = sel.style.cssText;
  if (!fills) {
    wrap.style.display = 'inline-block';
    wrap.style.verticalAlign = 'middle';
    if (!sel.style.width) wrap.style.width = sel.offsetWidth + 'px';
  }
  const inp = document.createElement('input');
  inp.type = 'text';
  inp.className = (sel.className ? sel.className + ' ' : '') + 'fh-cb-input';
  if (!sel.className && shown) {
    ['fontFamily', 'fontSize', 'fontWeight', 'color', 'backgroundColor', 'height', 'paddingTop', 'paddingBottom', 'paddingLeft',
     'borderTopWidth', 'borderTopStyle', 'borderTopColor', 'borderRightWidth', 'borderRightStyle', 'borderRightColor',
     'borderBottomWidth', 'borderBottomStyle', 'borderBottomColor', 'borderLeftWidth', 'borderLeftStyle', 'borderLeftColor',
     'borderRadius'].forEach(k => { inp.style[k] = cs[k]; });
  }
  // Inline, so a class using the «background:» or «padding:» shorthand cannot hide the ▾.
  inp.style.width = '100%';
  inp.style.boxSizing = 'border-box';
  inp.style.paddingRight = '28px';
  inp.style.backgroundImage = "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 12 12'%3E%3Cpath d='M2.5 4.5 6 8l3.5-3.5' fill='none' stroke='%2364748B' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E\")";
  inp.style.backgroundRepeat = 'no-repeat';
  inp.style.backgroundPosition = 'right 10px center';
  inp.id = base + '__q';
  if (sel.title) inp.title = sel.title;
  inp.autocomplete = 'off';
  inp.spellcheck = false;
  const list = document.createElement('div');
  list.className = 'linked-drop fh-cb-list';
  list.id = base + '__l';
  list.setAttribute('role', 'listbox');
  list.style.display = 'none';
  inp.setAttribute('role', 'combobox');
  inp.setAttribute('aria-autocomplete', 'list');
  inp.setAttribute('aria-expanded', 'false');
  inp.setAttribute('aria-controls', list.id);
  sel.parentNode.insertBefore(wrap, sel);
  wrap.append(sel, inp, list);
  // Invisible but not display:none: Playwright's selectOption (his proof tests,
  // e.g. tests/critics/pnl-natl-intl-proof.js on #ctVehSel) refuses hidden elements.
  sel.style.cssText = 'position:absolute;left:0;bottom:0;width:1px;height:1px;margin:0;padding:0;border:0;opacity:0;pointer-events:none';
  sel.tabIndex = -1;
  sel.setAttribute('aria-hidden', 'true');
  let empty = [...sel.options].find(o => o.value === '');
  let hint = empty ? empty.text : 'Αναζήτηση…';
  inp.placeholder = hint;

  let items = [], act = -1, query = '', edited = false;
  const label = () => { const o = sel.selectedOptions[0]; return o && o.value !== '' ? o.text : ''; };
  const sync = () => { inp.value = label(); inp.disabled = sel.disabled; };
  // Code that sets sel.value (scan prefill, «Νέο service» from a vehicle) must
  // also move the visible text, or the box would show one plate and save another.
  Object.defineProperty(sel, 'value', {
    configurable: true,
    get() { return proto.get.call(this); },
    set(v) { proto.set.call(this, v); sync(); },
  });
  const mark = () => {
    [...list.children].forEach((el, i) => el.classList.toggle('on', i === act));
    const on = list.children[act];
    if (on && on.scrollIntoView) on.scrollIntoView({ block: 'nearest' });
    if (act >= 0) inp.setAttribute('aria-activedescendant', list.id + '_' + act);
    else inp.removeAttribute('aria-activedescendant');
  };
  const paint = q => {
    query = q;
    const nq = _fhPlateNorm(q);
    const all = [...sel.options].filter(o => o.value !== '' && !o.disabled);
    // While typing, real matches come first and the always-listed entries after,
    // so Enter takes the first plate, never «Όλος ο στόλος».
    items = nq
      ? all.filter(o => keep[o.value] === undefined && (o._fhN || (o._fhN = _fhPlateNorm(o.text))).includes(nq))
          .concat(all.filter(o => keep[o.value] !== undefined))
      : all;
    const cur = proto.get.call(sel);
    act = nq ? (items.length ? 0 : -1) : items.findIndex(o => o.value === cur);
    list.innerHTML = items.length
      ? items.map((o, i) => `<div class="linked-drop-item fh-cb-opt${o.value === cur ? ' sel' : ''}" role="option" id="${list.id}_${i}" data-i="${i}">${escapeHtml(o.text)}</div>`).join('')
      : '<div class="fh-cb-none">Κανένα αποτέλεσμα</div>';
    list.style.display = 'block';
    inp.setAttribute('aria-expanded', 'true');
    mark();
  };
  const close = () => {
    list.style.display = 'none';
    inp.setAttribute('aria-expanded', 'false');
    inp.removeAttribute('aria-activedescendant');
  };
  const set = v => {
    const prev = proto.get.call(sel);
    const changed = v !== prev;
    // Leaving «Άλλο όχημα» empties its free-text box: _mreqSave reads that hidden
    // box whenever the select is empty, so a cleared field would otherwise save a
    // plate the user can no longer see (measured 15/10: «XY9999ZZ» after clearing).
    const left = changed && keep[prev] && document.getElementById(keep[prev]);
    if (left) left.value = '';
    proto.set.call(sel, v);
    sync();
    if (changed) sel.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const pick = i => {
    const o = items[i];
    if (!o) return;
    const typed = query.trim();
    close();
    edited = false;
    inp.placeholder = hint;
    set(o.value);
    const carry = keep[o.value] && document.getElementById(keep[o.value]);
    if (carry && !carry.value && typed) carry.value = typed;
    // Focus stays here after a pick: select the label so a new key replaces it.
    if (document.activeElement === inp) inp.select();
  };
  const isOpen = () => list.style.display !== 'none';

  // On focus the box empties and the current pick moves to the placeholder, so
  // the first key starts a new search instead of appending to the old label.
  const open = () => { edited = false; inp.placeholder = label() || hint; inp.value = ''; paint(''); };
  inp.addEventListener('focus', open);
  inp.addEventListener('click', () => { if (!isOpen()) open(); });
  inp.addEventListener('input', () => { edited = true; paint(inp.value); });
  inp.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen()) { open(); return; }
      if (!items.length) return;
      act = e.key === 'ArrowDown' ? Math.min(act + 1, items.length - 1) : Math.max(act - 1, 0);
      mark();
    } else if (e.key === 'Enter') {
      if (isOpen() && act >= 0) { e.preventDefault(); pick(act); }
    } else if (e.key === 'Escape') {
      if (isOpen()) { e.preventDefault(); e.stopPropagation(); close(); edited = false; inp.placeholder = hint; sync(); inp.select(); }
    }
  });
  inp.addEventListener('blur', () => {
    close();
    inp.placeholder = hint;
    // Only text the user typed and then deleted clears the pick; focus and leave keeps it.
    if (edited && !inp.value.trim() && empty && proto.get.call(sel) !== '') set('');
    else sync();
  });
  // mousedown, not click: picking must happen before the input's blur restores the text.
  list.addEventListener('mousedown', e => {
    e.preventDefault();
    const el = e.target.closest('[data-i]');
    if (el) pick(+el.dataset.i);
  });
  // A change made on the select itself (a test's selectOption, selectedIndex + change).
  sel.addEventListener('change', () => { if (!isOpen()) sync(); });
  // Screens that fill the options later (TRIP PnL fleet filter) or toggle
  // disabled (relay «άλλο φορτηγό») keep the box in step with the select.
  new MutationObserver(() => {
    empty = [...sel.options].find(o => o.value === '');
    hint = empty ? empty.text : 'Αναζήτηση…';
    if (isOpen()) paint(query); else { inp.placeholder = hint; sync(); }
  }).observe(sel, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
  sync();
}
// For screens that draw a picker from several templates into several containers:
// mark the select with data-fh-search and call this on the container just drawn.
function fhSelectSearchIn(root) {
  if (root && root.querySelectorAll) root.querySelectorAll('select[data-fh-search]').forEach(s => fhSelectSearch(s));
}
if (typeof window !== 'undefined') { window.fhSelectSearch = fhSelectSearch; window.fhSelectSearchIn = fhSelectSearchIn; window._fhPlateNorm = _fhPlateNorm; }

// ─── Pallet Exchange: explicit ΝΑΙ / ΟΧΙ (owner 27/9) ─────────────────────
// Was a checkbox, where «not ticked» and «forgot to tick» both saved as
// Pallet Exchange = false. PE drives the pallet-ledger feeders and the
// invoicing gate, so a forgotten tick silently became a wrong answer. Now:
//   · a NEW order has no default — save is refused until ΝΑΙ or ΟΧΙ is chosen;
//   · an existing order opens on its stored value and is not asked again
//     (a legacy NULL opens unchosen and, if left so, the field is not written);
//   · Industrial / CHEP never exchange (production 27/9: 19/19 and 9/9 = No),
//     so those types force ΟΧΙ and lock the control. Switching back to EUR
//     restores what was there before the lock — nothing for a new order, the
//     stored value for an edit — so the lock never leaves a choice behind.
// Shared by the international and the national form: one rule, one place.
const PE_NO_EXCHANGE_TYPES = ['Industrial', 'CHEP'];

function peChoiceHtml(pfx, f, isEdit) {
  const v = f['Pallet Exchange'];
  const orig = isEdit && v === true ? 'yes' : isEdit && v === false ? 'no' : '';
  const radio = (val, lbl) => `<label style="display:flex;align-items:center;gap:6px;cursor:pointer">
            <input type="radio" name="${pfx}_PalletExch" value="${val}" ${orig === val ? 'checked' : ''} onchange="pePicked('${pfx}')" style="width:15px;height:15px;margin:0">${lbl}</label>`;
  return `<div class="form-field">
        <label class="form-label">Ανταλλαγή παλετών (PE) *</label>
        <div class="form-input" id="${pfx}_PalletExch" data-orig="${orig}" style="display:flex;align-items:center;gap:24px">
          ${radio('yes', 'ΝΑΙ')}${radio('no', 'ΟΧΙ')}</div>
        <div id="${pfx}_PalletExchHint" style="font-size:11px;line-height:1.3;color:var(--text-dim)"></div>
      </div>`;
}

// null = nothing chosen. The caller decides: null blocks a new order, and is
// simply not written on an edit.
function peRead(pfx) {
  const on = document.querySelector(`input[name="${pfx}_PalletExch"]:checked`);
  return on ? on.value === 'yes' : null;
}

function pePicked(pfx) {
  const box = document.getElementById(pfx + '_PalletExch');
  if (box) box.style.borderColor = '';
  const h = document.getElementById(pfx + '_PalletExchHint');
  if (h && h.dataset.err) { h.textContent = ''; h.style.color = 'var(--text-dim)'; delete h.dataset.err; }
}

// Runs on every pallet-type change and once when the form opens.
function peSyncPalletType(pfx, palletType) {
  const box = document.getElementById(pfx + '_PalletExch'); if (!box) return;
  const radios = box.querySelectorAll('input[type="radio"]');
  const h = document.getElementById(pfx + '_PalletExchHint');
  if (PE_NO_EXCHANGE_TYPES.includes(palletType)) {
    radios.forEach(r => { r.checked = r.value === 'no'; r.disabled = true; });
    box.style.opacity = '.6';
    pePicked(pfx);
    if (h) h.textContent = 'Industrial/CHEP: χωρίς ανταλλαγή';
    box.dataset.locked = '1';
  } else if (box.dataset.locked) {
    const orig = box.dataset.orig || '';
    radios.forEach(r => { r.disabled = false; r.checked = r.value === orig; });
    box.style.opacity = '';
    if (h) h.textContent = '';
    delete box.dataset.locked;
  }
}

// Paints the unanswered control in place; returns the line for the toast.
function peMarkMissing(pfx) {
  const box = document.getElementById(pfx + '_PalletExch');
  if (box) { box.style.borderColor = 'var(--danger)'; box.scrollIntoView({ block: 'center' }); }
  const h = document.getElementById(pfx + '_PalletExchHint');
  if (h) { h.textContent = 'Υποχρεωτικό — διάλεξε ΝΑΙ ή ΟΧΙ'; h.style.color = 'var(--danger)'; h.dataset.err = '1'; }
  return 'Ανταλλαγή παλετών (PE): διάλεξε ΝΑΙ ή ΟΧΙ';
}
