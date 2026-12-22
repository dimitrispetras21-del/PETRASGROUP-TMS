// Browser Rendering (owner 25/8): bundled by wrangler from worker/node_modules —
// run `npm install` in worker/ before deploying from a fresh clone.
import puppeteer from "@cloudflare/puppeteer";
import { validateNewEntry, validatePatch, localLineLockError, localLineCancelError } from "./ledger-rules.mjs";
import { monthRange, aggregateMonth } from "./ledger-month.mjs";
import { validateRtBody, planRtUpsert, canRemoveLeg } from "./rt-rules.mjs";
import { validateLineBody, CT_PAY_SOURCES } from "./costs-line-rules.mjs";
import { buildImportKey, findDuplicateImportKeys, applyRules, splitByPassages, matchRoundTrip, allocateFees, reconcile, sumGrossEur, isMissingRelationError, toCostLineRow, aggregateLines, findManualTwins } from "./import-rules.mjs";
// core/dkv-parser.js is a plain CJS/UMD file (module.exports = api — see its
// header), also loaded by app.html in the browser. esbuild (wrangler's
// bundler) wraps a CommonJS file's module.exports as the default export of
// an ESM `import`, so this works without a separate wrapper file — verified
// by the guard-of-three dry-run step in the Φ2 deploy checklist, not assumed.
import DkvParser from "../../core/dkv-parser.js";
// owner 8/11, messages without codes: the ONE text that names a trip («ΚΖΗ-1234 · Σαρίδης Γ. · Δευ 2/11»), the same
// file the screens load (core/plain-ref.js, UMD like dkv-parser) - so a refusal and a toast never word a trip apart.
import PlainRef from "../../core/plain-ref.js";

var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// src/lib/cors.js
function corsHeaders(origin, env) {
  const allowlist = (env.ALLOWED_ORIGIN || "").split(",").map((s) => s.trim()).filter(Boolean);
  const allowed = allowlist.includes(origin) ? origin : "";
  return {
    "Access-Control-Allow-Origin": allowed,
    "Access-Control-Allow-Methods": "GET, POST, PATCH, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}
__name(corsHeaders, "corsHeaders");
function jsonOk(data, origin, env, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders(origin, env), "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}
__name(jsonOk, "jsonOk");
function jsonError(message, status, origin, env) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { ...corsHeaders(origin, env), "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}
__name(jsonError, "jsonError");

// src/lib/jwt.js
function base64UrlEncode(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
__name(base64UrlEncode, "base64UrlEncode");
function base64UrlDecode(str) {
  str = str.replace(/-/g, "+").replace(/_/g, "/");
  while (str.length % 4) str += "=";
  const binary = atob(str);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
__name(base64UrlDecode, "base64UrlDecode");
async function getSigningKey(secret) {
  const enc = new TextEncoder();
  return crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}
__name(getSigningKey, "getSigningKey");
async function jwtSign(payload, secret) {
  const header = { alg: "HS256", typ: "JWT" };
  const enc = new TextEncoder();
  const headerB64 = base64UrlEncode(enc.encode(JSON.stringify(header)));
  const payloadB64 = base64UrlEncode(enc.encode(JSON.stringify(payload)));
  const signingInput = `${headerB64}.${payloadB64}`;
  const key = await getSigningKey(secret);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(signingInput));
  return `${signingInput}.${base64UrlEncode(sig)}`;
}
__name(jwtSign, "jwtSign");
async function jwtVerify(token, secret) {
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  const enc = new TextEncoder();
  const signingInput = `${headerB64}.${payloadB64}`;
  const key = await getSigningKey(secret);
  const sigBytes = base64UrlDecode(sigB64);
  const valid = await crypto.subtle.verify("HMAC", key, sigBytes, enc.encode(signingInput));
  if (!valid) return null;
  try {
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(payloadB64)));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1e3)) return null;
    return payload;
  } catch {
    return null;
  }
}
__name(jwtVerify, "jwtVerify");

// src/routes/auth.js
var JWT_EXPIRY_SEC = 8 * 60 * 60;
async function handleLogin(request, origin, env) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400, origin, env);
  }
  const username = (body.username || "").trim();
  const password = body.password || "";
  if (!username || !password) {
    return jsonError("Username and password required", 400, origin, env);
  }
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/verify_login`, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ p_username: username, p_password: password })
  });
  if (!res.ok) {
    console.error("verify_login RPC failed", res.status, await res.text().catch(() => ""));
    return jsonError("Login failed", 500, origin, env);
  }
  const rows = await res.json();
  const user = Array.isArray(rows) ? rows[0] : rows;
  if (!user) {
    return jsonError("Invalid credentials", 401, origin, env);
  }
  const now = Math.floor(Date.now() / 1e3);
  const token = await jwtSign(
    { sub: user.username, role: user.role, name: user.name, iat: now, exp: now + JWT_EXPIRY_SEC },
    env.JWT_SECRET
  );
  return jsonOk({ token, user: { username: user.username, role: user.role, name: user.name } }, origin, env);
}
__name(handleLogin, "handleLogin");

// src/middleware/auth.js
async function getCaller(request, env) {
  const header = request.headers.get("Authorization") || "";
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) return null;
  return jwtVerify(match[1], env.JWT_SECRET);
}
__name(getCaller, "getCaller");

// src/lib/supabase.js
async function dbSelect(env, table, opts = {}) {
  const params = new URLSearchParams();
  params.set("select", opts.select || "*");
  if (opts.limit) params.set("limit", String(opts.limit));
  if (opts.order) params.set("order", opts.order);
  const url = `${env.SUPABASE_URL}/rest/v1/${table}?${params.toString()}`;
  const res = await fetch(url, {
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      Accept: "application/json"
    }
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`dbSelect ${table} ${res.status}: ${detail.slice(0, 200)}`);
  }
  return res.json();
}
__name(dbSelect, "dbSelect");
async function dbSelectRaw(env, table, params, extraHeaders) {
  const url = `${env.SUPABASE_URL}/rest/v1/${table}?${params.toString()}`;
  const res = await fetch(url, {
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      Accept: "application/json",
      ...extraHeaders
    }
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`dbSelectRaw ${table} ${res.status}: ${detail.slice(0, 200)}`);
  }
  return { rows: await res.json(), contentRange: res.headers.get("content-range") };
}
__name(dbSelectRaw, "dbSelectRaw");
// The exact row count of a read made with Prefer: count=exact («0-998/2500», «*/0»). No count is an error, never a
// guessed «complete» (principle 1): /pallets/movements and /costs/pnl decide «cut» from it, so one rule for both.
function dbExactCount(contentRange, table) {
  // digits only after the slash: Number("") is 0, so a «0-999/» would otherwise read as an exact count of 0
  const m = /\/(\d+)$/.exec(String(contentRange || ""));
  const total = m ? Number(m[1]) : NaN;
  if (!Number.isSafeInteger(total)) throw new Error(`${table}: no exact count in «${contentRange}»`);
  return total;
}
__name(dbExactCount, "dbExactCount");

// src/routes/audit.js
var AUDIT_READERS = ["owner", "management"];
var MAX_LIMIT = 200;
var DEFAULT_LIMIT = 50;
async function handleAuditGet(request, origin, env) {
  const caller = await getCaller(request, env);
  if (!caller) return jsonError("Unauthorized", 401, origin, env);
  if (!AUDIT_READERS.includes(caller.role)) {
    return jsonError("Forbidden", 403, origin, env);
  }
  const q = new URL(request.url).searchParams;
  const params = new URLSearchParams();
  params.set("select", "id,actor,role,action,table_name,record_id,before_data,after_data,created_at");
  params.set("order", "created_at.desc");
  const eqFilters = {
    record_id: "record_id",
    table: "table_name",
    actor: "actor",
    action: "action"
  };
  for (const [param, column] of Object.entries(eqFilters)) {
    const v = q.get(param);
    if (v) params.set(column, `eq.${v}`);
  }
  const since = q.get("since");
  const until = q.get("until");
  if (since) params.append("created_at", `gte.${since}`);
  if (until) params.append("created_at", `lte.${until}`);
  const rawLimit = parseInt(q.get("limit") || "", 10);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, MAX_LIMIT) : DEFAULT_LIMIT;
  const rawOffset = parseInt(q.get("offset") || "", 10);
  const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? rawOffset : 0;
  params.set("limit", String(limit));
  if (offset) params.set("offset", String(offset));
  try {
    const { rows } = await dbSelectRaw(env, "audit_log", params);
    return jsonOk({ entries: rows, count: rows.length, limit, offset }, origin, env);
  } catch (e) {
    console.error("AUDIT READ FAILED", e.message);
    return jsonError("Failed to load audit trail", 500, origin, env);
  }
}
__name(handleAuditGet, "handleAuditGet");

// src/lib/supabase-write.js
async function dbInsert(env, table, row) {
  const url = `${env.SUPABASE_URL}/rest/v1/${table}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation"
    },
    body: JSON.stringify(row)
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    const err = new Error(`dbInsert ${table} ${res.status}: ${detail.slice(0, 200)}`);
    // The whole PostgREST error object (code/hint/message), parsed from the
    // FULL body: stockRuleError() needs the hint and the constraint name, and
    // a long Greek message (057) or a long `details` («Failing row contains …»,
    // 060 local relays) can push them past the 200-char cut above.
    try { err.pg = JSON.parse(detail); } catch {}
    throw err;
  }
  const rows = await res.json();
  return Array.isArray(rows) ? rows[0] : rows;
}
// Atomic multi-row insert (14/9): one PostgREST request = one transaction —
// either every row lands or none does.
async function dbInsertMany(env, table, rows) {
  const url = `${env.SUPABASE_URL}/rest/v1/${table}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation"
    },
    body: JSON.stringify(rows)
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    const err = new Error(`dbInsert ${table} ${res.status}: ${detail.slice(0, 200)}`);
    // Same as dbInsert: keep the parsed PostgREST error for stockRuleError().
    try { err.pg = JSON.parse(detail); } catch {}
    throw err;
  }
  const out = await res.json();
  return Array.isArray(out) ? out : [out];
}
__name(dbInsert, "dbInsert");

// One SELECT for N rows by legacy id (14/9): the batch handlers' «before»
// read and computed re-read used to be one request per row.
async function dbSelectManyByLegacy(env, table, legacyIds) {
  const ids = [...new Set(legacyIds.filter((v) => v != null && v !== ""))];
  if (!ids.length) return [];
  const params = new URLSearchParams();
  params.set("select", "*");
  params.set("legacy_id", `in.(${ids.map((v) => `"${String(v).replace(/"/g, "")}"`).join(",")})`);
  const { rows } = await dbSelectRaw(env, table, params);
  return rows || [];
}
__name(dbSelectManyByLegacy, "dbSelectManyByLegacy");
// An audit row that did not land is said where someone reads it (owner 28/10, Υ2): one app_errors row, which the
// auditor's 24-hour count already reads, never only console.error (A41: 140 of 215 confirmations and every
// invoice_override were lost in silence, refused by audit_log_action_check). The user's own action still succeeds:
// the write it records already happened. The row names the action, the role and the database's own error (code and
// message), never the username or the refused row: PostgREST's «Failing row contains (…)» would copy both into
// app_errors.
async function auditFailed(env, entries, e) {
  const first = entries[0] || {};
  console.error("AUDIT WRITE FAILED", first.action, first.table, entries.length, e.message);
  const why = e.pg ? `${e.pg.code || ""} ${e.pg.message || ""}`.trim() : String(e.message || "").split(":")[0];
  try {
    await dbInsert(env, "app_errors", {
      actor: null,
      message: clampStr(`AUDIT WRITE FAILED: ${entries.length} row(s), ${first.action} ${first.table} ${first.recordId || ""} by ${first.role || "?"}: ${why}`, CLAMPS.message),
      page: "worker:audit"
    });
  } catch (e2) {
    console.error("APP ERROR INSERT FAILED", e2.message);
  }
}
__name(auditFailed, "auditFailed");
// N audit rows in ONE insert (14/9). Same shape as audit(); a failure is said by auditFailed and never blocks the
// user's request.
async function auditMany(env, entries) {
  if (!entries || !entries.length) return;
  try {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    await dbInsertMany(env, "audit_log", entries.map(auditSlim).map((entry) => ({
      actor: entry.actor,
      role: entry.role,
      action: entry.action,
      table_name: entry.table,
      record_id: entry.recordId || null,
      before_data: entry.before ? JSON.stringify(entry.before) : null,
      after_data: entry.after ? JSON.stringify(entry.after) : null,
      created_at: now
    })));
  } catch (e) {
    await auditFailed(env, entries, e);
  }
}
__name(auditMany, "auditMany");
async function dbUpdate(env, table, matchColumn, matchValue, patch) {
  const params = new URLSearchParams();
  params.set(matchColumn, `eq.${matchValue}`);
  const url = `${env.SUPABASE_URL}/rest/v1/${table}?${params.toString()}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation"
    },
    body: JSON.stringify(patch)
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    const err = new Error(`dbUpdate ${table} ${res.status}: ${detail.slice(0, 200)}`);
    // Same as dbInsert: keep the parsed PostgREST error for stockRuleError().
    try { err.pg = JSON.parse(detail); } catch {}
    throw err;
  }
  const rows = await res.json();
  return Array.isArray(rows) ? rows[0] || null : rows;
}
__name(dbUpdate, "dbUpdate");
// Sibling of dbUpdate for a PATCH matched by several filters at once: the
// compare-and-set of the «_expect» conflict check (wi-v4 §g.2). The caller
// builds `params` with URLSearchParams, so values such as «+00:00» or spaces
// are encoded. dbUpdate stays as it is for every other caller. 0 rows → null:
// the caller decides what a write that did not happen means (never a 200).
async function dbUpdateWhere(env, table, params, patch) {
  const url = `${env.SUPABASE_URL}/rest/v1/${table}?${params.toString()}`;
  const res = await fetch(url, {
    method: "PATCH",
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation"
    },
    body: JSON.stringify(patch)
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    const err = new Error(`dbUpdateWhere ${table} ${res.status}: ${detail.slice(0, 200)}`);
    try { err.pg = JSON.parse(detail); } catch {}
    throw err;
  }
  const rows = await res.json();
  return Array.isArray(rows) ? rows[0] || null : rows;
}
__name(dbUpdateWhere, "dbUpdateWhere");
async function dbRpc(env, fn, args) {
  const url = `${env.SUPABASE_URL}/rest/v1/rpc/${fn}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(args)
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    const err = new Error(`dbRpc ${fn} ${res.status}: ${detail.slice(0, 200)}`);
    // Same as dbInsert: keep the parsed PostgREST error for stockRuleError()
    // (delete_order_cascade soft-deletes the order, which the 057 guard may refuse).
    try { err.pg = JSON.parse(detail); } catch {}
    // and the HTTP status: handlePlan tells an answer that proves the RPC never ran (401/403) from a lost one
    err.status = res.status;
    throw err;
  }
  return res.json();
}
__name(dbRpc, "dbRpc");

// src/routes/app_errors.js
var ERROR_READERS = ["owner", "management"];
var MAX_LIMIT2 = 200;
var DEFAULT_LIMIT2 = 50;
var CLAMPS = {
  message: 2e3,
  stack: 8e3,
  page: 500,
  user_agent: 400,
  sw_version: 100
};
function clampStr(v, max) {
  if (typeof v !== "string" || v.length === 0) return null;
  return v.length > max ? v.slice(0, max) : v;
}
__name(clampStr, "clampStr");
async function handleAppErrorPost(request, origin, env) {
  if (!origin) return jsonError("Origin required", 403, origin, env);
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON", 400, origin, env);
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return jsonError("Invalid payload", 400, origin, env);
  }
  const message = clampStr(body.message, CLAMPS.message);
  if (!message) return jsonError("message is required", 400, origin, env);
  const caller = await getCaller(request, env);
  const row = {
    actor: caller ? caller.sub : null,
    message,
    stack: clampStr(body.stack, CLAMPS.stack),
    page: clampStr(body.page, CLAMPS.page),
    user_agent: clampStr(body.user_agent, CLAMPS.user_agent),
    sw_version: clampStr(body.sw_version, CLAMPS.sw_version)
  };
  try {
    await dbInsert(env, "app_errors", row);
    return jsonOk({ ok: true }, origin, env, 201);
  } catch (e) {
    console.error("APP ERROR INSERT FAILED", e.message);
    return jsonError("Failed to record error", 500, origin, env);
  }
}
__name(handleAppErrorPost, "handleAppErrorPost");
async function handleAppErrorsGet(request, origin, env) {
  const caller = await getCaller(request, env);
  if (!caller) return jsonError("Unauthorized", 401, origin, env);
  if (!ERROR_READERS.includes(caller.role)) {
    return jsonError("Forbidden", 403, origin, env);
  }
  const q = new URL(request.url).searchParams;
  const params = new URLSearchParams();
  params.set("select", "id,actor,message,stack,page,user_agent,sw_version,created_at");
  params.set("order", "created_at.desc");
  const actor = q.get("actor");
  if (actor) params.set("actor", `eq.${actor}`);
  const since = q.get("since");
  const until = q.get("until");
  if (since) params.append("created_at", `gte.${since}`);
  if (until) params.append("created_at", `lte.${until}`);
  const rawLimit = parseInt(q.get("limit") || "", 10);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, MAX_LIMIT2) : DEFAULT_LIMIT2;
  const rawOffset = parseInt(q.get("offset") || "", 10);
  const offset = Number.isFinite(rawOffset) && rawOffset > 0 ? rawOffset : 0;
  params.set("limit", String(limit));
  if (offset) params.set("offset", String(offset));
  try {
    const { rows } = await dbSelectRaw(env, "app_errors", params);
    return jsonOk({ entries: rows, count: rows.length, limit, offset }, origin, env);
  } catch (e) {
    console.error("APP ERRORS READ FAILED", e.message);
    return jsonError("Failed to load errors", 500, origin, env);
  }
}
__name(handleAppErrorsGet, "handleAppErrorsGet");

// src/middleware/rbac.js
var PERMISSIONS = {
  owner: {
    "*": ["GET", "POST", "PATCH", "DELETE"],
    // ORDER DOCUMENTS (28/9/2026, scan round 3): the ONLY per-table row owner
    // ever needs, because it is the ONE table that must stay read-only through
    // the facade for EVERYONE, owner included. Without this row owner's "*"
    // wildcard would grant POST/PATCH/DELETE on tblOrderDocuments too — a
    // facade write there creates/edits a metadata row with no matching R2
    // object (or an orphaned one), which is exactly the lie principle 1 warns
    // against. Real writes only happen through /docs/upload (streams into R2
    // first, then inserts the row). GET stays open — owner reads everything.
    order_documents: ["GET"]
  },
  // The reference/maintenance WRITE grants below mirror the frontend PERMS
  // levels ('full' -> write, 'view' -> read-only) so the migrated app behaves
  // identically. NOTE(scoping): whether dispatchers should really create/edit
  // reference data (clients etc.) is a live scoping question (ref-data editing
  // UI, agenda A2). This encodes CURRENT behaviour, not an endorsement; tighten
  // once the ref-data policy is settled. Writable = GET+POST+PATCH+DELETE;
  // DELETE is a soft-delete in the facade (never a hard delete).
  management: {
    "*": ["GET"],
    orders: ["GET", "POST", "PATCH"],
    // clients:'full' + drivers:'full' + maintenance:'full'
    clients: ["GET", "POST", "PATCH", "DELETE"],
    partners: ["GET", "POST", "PATCH", "DELETE"],
    locations: ["GET", "POST", "PATCH", "DELETE"],
    scan_examples: ["GET", "POST"],
    drivers: ["GET", "POST", "PATCH", "DELETE"],
    trucks: ["GET", "POST", "PATCH", "DELETE"],
    trailers: ["GET", "POST", "PATCH", "DELETE"],
    workshops: ["GET", "POST", "PATCH", "DELETE"],
    maint_history: ["GET", "POST", "PATCH", "DELETE"],
    maint_req: ["GET", "POST", "PATCH", "DELETE"],
    // planning:'view' -> ramp is read-only for management (covered by '*': GET,
    // listed explicitly for clarity alongside the other planning tables).
    ramp: ["GET"],
    // NOTE(scoping): the pallet ledgers have NO dedicated frontend PERMS section
    // (config.js sections are planning/orders/clients/maintenance/drivers/costs/
    // settings/performance/ceo_dashboard). They are operational data written by
    // order/stop flows and read for balance/cost tracking. Absent a frontend
    // anchor, this encodes a conservative default: owner + management + dispatcher
    // write, accountant read, warehouse none. Revisit once the client confirms who
    // manages pallet exchange. Writable = GET+POST+PATCH+DELETE (DELETE = facade
    // soft-delete).
    pallet_ledger_suppliers: ["GET", "POST", "PATCH", "DELETE"],
    pallet_ledger_partners: ["GET", "POST", "PATCH", "DELETE"],
    // PARTNER ASSIGNMENTS (0018): margin/commercial data, squarely management's.
    // Write included (management can correct a rate); covered for read by '*' but
    // listed explicitly, as with the other tables above.
    partner_assignments: ["GET", "POST", "PATCH", "DELETE"],
    // fuel: read-only for management (covered by '*': GET; listed explicitly so
    // FUEL reads as consciously handled, not forgotten). It is a COST table
    // (fuel spend), so dispatcher/warehouse are denied entirely, see the dispatcher
    // block + the FUEL RBAC NOTE below. No app role WRITES fuel: it is written
    // only by the sister repo's fuel_import.html tool, so no POST/PATCH grant is
    // given to any interactive role. NOTE(scoping): if a future in-app fuel-entry
    // feature is built, decide then who may write it; today read-only is correct.
    fuel: ["GET"],
    // ORDER DOCUMENTS (28/9/2026): read-only, listed explicitly like the rest
    // of this block even though '*': GET already covers it — the whole point
    // is that this table must NEVER get a POST/PATCH/DELETE row anywhere (see
    // the owner block's comment for why a facade write here would be a lie).
    order_documents: ["GET"],
    // STOCK LOTS (057, owner 3–4/10/2026): read-only, explicit like
    // order_documents. Marking, unmarking and closing a lot belong to the
    // roles that work the lot (Ε3 names dispatcher, accountant, owner) — an
    // explicit row, so a later change to this role's "*" cannot widen it.
    stock_lots: ["GET"],
    // DRIVER AVAILABILITY (120, spec 5/12): GET/POST/PATCH, no DELETE: a value is replaced, and «Επαναφορά» is a soft delete by PATCH "Deleted At".
    driver_availability: ["GET", "POST", "PATCH"]
  },
  accountant: {
    "*": ["GET"],
    // fuel: cost/P&L data the accountant should see (read-only, via '*': GET,
    // listed for clarity). Same NOTE as management: no interactive writer today.
    fuel: ["GET"],
    // clients:'full' + drivers:'full'; maintenance:'view' (read via '*': GET).
    clients: ["GET", "POST", "PATCH", "DELETE"],
    partners: ["GET", "POST", "PATCH", "DELETE"],
    locations: ["GET", "POST", "PATCH", "DELETE"],
    scan_examples: ["GET", "POST"],
    drivers: ["GET", "POST", "PATCH", "DELETE"],
    trucks: ["GET", "POST", "PATCH", "DELETE"],
    trailers: ["GET", "POST", "PATCH", "DELETE"],
    // OWNER LOCK 23/8: "temporarily every role edits broadly (early stage — a
    // 403 at the wrong moment stops work)". The accountant is the one role the
    // lock never reached. Without these two lines the invoicing checkbox and
    // the pallet sheet fail on EVERY click — after the photo, the AI
    // extraction and the typing — with a generic message that never says the
    // word "permission". Measured 3/9: invoiced true on 2 of 111 orders, none
    // of them written by this role.
    //
    // KNOWN COST, written here so nobody discovers it later: the facade has NO
    // per-field permissions, so `orders: PATCH` grants write to EVERY order
    // field, not only Invoiced. That is the same width the lock already gives
    // dispatcher and management, and it narrows when permissions are tightened
    // in one pass — as the lock itself says.
    // Owner said yes explicitly, 3/9/2026, after being told this cost.
    orders: ["GET", "PATCH"],
    // Same reason, same width (Alexia go-live audit 7/9/2026): the invoicing
    // screen PATCHes NAT_ORDERS for national invoices too. Without this row
    // the role falls back to "*": GET and every national invoice is a 403.
    // DELETE: the accountant deletes an order too (owner, email 4/12/2026; ops T162), as owner and dispatcher.
    national_orders: ["GET", "PATCH", "DELETE"],
    // Daily Ops stamps (Cursor audit 11/9): the accountant DOES declare
    // deliveries (11/9 08:59–09:00: orders 282/308/302 → Delivered, written),
    // but the stop stamp behind the same click (_opsMarkStop → PATCH
    // ORDER_STOPS Completed At/By/Performance) fell to "*": GET → 403, three
    // times. Half a delivery was recorded: the order said Delivered while its
    // stop never got its tick. Same lock, same width as `orders` above.
    order_stops: ["GET", "PATCH"],
    pallet_ledger_suppliers: ["GET", "POST", "PATCH"],
    // ORDER DOCUMENTS (28/9/2026): read-only, same reasoning as management —
    // '*': GET already covers it, listed explicitly so it never accidentally
    // gains a write row.
    order_documents: ["GET"],
    // STOCK LOTS (057, owner decision Ε3, 4/10/2026): «Κλείσιμο υπολοίπου»
    // (PATCH Closed Note, reason required by the DB) may be done by whoever
    // is working, the accountant included — she meets the lot at invoicing,
    // where a remainder that will never leave blocks the one invoice. No
    // POST/DELETE: marking/unmarking a lot is planning work. GET must be
    // listed again: an explicit row REPLACES this role's "*" (trap #3).
    stock_lots: ["GET", "PATCH"]
  },
  dispatcher: {
    // No blanket read: dispatchers must not see P&L / cost tables (R-04 scenario).
    // So every table is listed explicitly. Mirrors frontend PERMS for dispatcher
    // (orders full; clients full; drivers view; maintenance view; costs none).
    // DELIBERATELY ABSENT (denied by the no-blanket rule): fuel (cost table),
    // and every P&L/cost table to come (trip_costs, driver_ledger). Do NOT add
    // `fuel` here, dispatchers seeing fuel spend is exactly the R-04 leak.
    orders: ["GET", "POST", "PATCH", "DELETE"],
    national_orders: ["GET", "POST", "PATCH", "DELETE"],
    // groupage_lines: NO DELETE, ever (the never-delete rule, gotcha #5 / spec §6).
    // The DB also refuses it (no service_role DELETE grant + ON DELETE RESTRICT);
    // this keeps the app layer honest too. Status flips Assigned<->Unassigned.
    groupage_lines: ["GET", "POST", "PATCH"],
    consolidated_loads: ["GET", "POST", "PATCH", "DELETE"],
    // the only deletable sync node (soft-delete)
    // national_loads + order_stops complete the sync chain (0016, Wave 5). Both
    // dispatcher-owned via the order flows. order_stops DELETE: αναγκαίο από
    // 12/8 — το κουμπί ✕ της φόρμας αφαιρεί stop και το stopsSave το σβήνει·
    // χωρίς δικαίωμα ο dispatcher έπαιρνε «Delete failed» και το stop γύριζε.
    national_loads: ["GET", "POST", "PATCH", "DELETE"],
    order_stops: ["GET", "POST", "PATCH", "DELETE"],
    // LOCAL MOVES (Δ18): οι τοπικές κινήσεις του Weekly National. Ο dispatcher
    // τις δημιουργεί, αναθέτει οδηγό και τις σβήνει από την ίδια οθόνη —
    // ίδιο δικαίωμα με τα national_loads που στέκουν δίπλα τους. DELETE =
    // soft-delete του facade.
    // 060 (owner 4/10/2026): ο ίδιος πίνακας κρατά και την «τοπική παράδοση /
    // φόρτωση» διεθνούς παραγγελίας (Move Kind relay_*), που ο dispatcher
    // γράφει από το Weekly Διεθνών και το Ημερήσιο — ίδιο δικαίωμα, καμία
    // νέα γραμμή. Τη μισθοδοσία του τοπικού τη γράφει μόνο trigger της βάσης
    // (SECURITY DEFINER)· ο dispatcher δεν έχει /costs/ledger (COSTS_PERMS).
    // Οι υπόλοιποι ρόλοι: owner/management/accountant καλύπτονται από το δικό
    // τους `"*"` (ανάγνωση για management/accountant)· το warehouse έχει από
    // 060 δική του γραμμή μόνο-ανάγνωσης (βλ. το block του).
    local_moves: ["GET", "POST", "PATCH", "DELETE"],
    // planning:'full' -> dispatchers own the ramp board (daily_ramp.js). DELETE
    // is the facade soft-delete. Auto-sync creates ramp rows on board render
    // (#38) via this same POST grant.
    ramp: ["GET", "POST", "PATCH", "DELETE"],
    // Pallet ledgers: written by the order/stop flows dispatchers drive
    // (orders_intl/natl, pallet_upload). See the management NOTE(scoping) above.
    pallet_ledger_suppliers: ["GET", "POST", "PATCH", "DELETE"],
    pallet_ledger_partners: ["GET", "POST", "PATCH", "DELETE"],
    // PARTNER ASSIGNMENTS (0018): dispatchers assign partners to orders, so they
    // own this table. Evidenced, not assumed: core/pa-helpers.js is called from
    // weekly_intl/weekly_natl/daily_ops and its own docstring says "called when a
    // dispatcher clears/unassigns a partner". DELETE is granted because
    // unassigning is a real dispatcher action (facade soft-delete).
    // R-04: this table carries margin data (Client Revenue, Gross Profit,
    // Margin Percent). The table stays granted because the dispatcher must set
    // Partner Rate; since 4/10/2026 those three labels are stripped for this
    // role field-level — see PL_READERS / cfgForRole next to tableConfig.
    partner_assignments: ["GET", "POST", "PATCH", "DELETE"],
    // clients:'full' -> dispatchers manage the reference "clients" section today.
    clients: ["GET", "POST", "PATCH", "DELETE"],
    partners: ["GET", "POST", "PATCH", "DELETE"],
    locations: ["GET", "POST", "PATCH", "DELETE"],
    scan_examples: ["GET", "POST"],
    // trucks / trailers / workshops: read-only (front end: their pages are
    // gated by maintenance:'view', core/entity.js — not by drivers:'view').
    // drivers: CREATE only (owner 25/11, usability test): a new driver blocked
    // the assignment, or the truck was saved «χωρίς οδηγό». POST alone: no
    // PATCH (edit / deactivate) and no DELETE, those stay with owner /
    // management / accountant. This key is the `drivers` table only (trap 3:
    // roleMap[table]) — trucks / trailers / workshops keep their own GET rows.
    drivers: ["GET", "POST"],
    trucks: ["GET"],
    trailers: ["GET"],
    workshops: ["GET"],
    // Service history + requests: WRITE, no DELETE (owner decision «Β», 27/9).
    // Until 27/9 both were GET-only (maintenance:'view'), but maintenance.js
    // shows the forms to every role: on 26/9 10:07–10:08 a dispatcher pressed
    // save 5 times, got 403 each time, and the service record was lost (0 new
    // maint_history rows since 24/9 — audit 2026-09-24-27, P2). The owner chose
    // to let dispatchers record service rather than hide the form. DELETE stays
    // with owner/management — the 23/8 lock keeps DELETE narrow.
    // NOTE: config.js keeps maintenance:'view' for dispatcher. There it gates
    // only the fleet entity pages (core/entity.js canEdit → trucks, trailers,
    // workshops), which stay read-only here too. maintenance.js gates nothing,
    // so its «Διαγραφή» buttons still show to a dispatcher and still 403.
    maint_history: ["GET", "POST", "PATCH"],
    maint_req: ["GET", "POST", "PATCH"],
    // ORDER DOCUMENTS (28/9/2026): dispatchers have NO '*' wildcard (see the
    // block comment above), so without this row order_documents would be a
    // silent 403 for the role that scans the documents in the first place.
    // GET only — real writes go through /docs/upload, never the facade.
    order_documents: ["GET"],
    // STOCK LOTS (057, owner 3–4/10/2026): dispatchers mark an order as a
    // lot (POST), close a remainder (PATCH, Ε3) and unmark a lot entered by
    // mistake (DELETE = facade soft delete). No wildcard here, so without
    // this row the whole stock shelf would be a silent 403. The facade
    // carries no money label (see tblStockLots) — the per-RT allocation is
    // owner-only under /costs/stock-lots, so R-04 holds. The DB refuses an
    // unmark with pieces or after invoicing (stock_guard_lots).
    stock_lots: ["GET", "POST", "PATCH", "DELETE"],
    // DRIVER AVAILABILITY (120, spec 5/12): the driver queue is the dispatcher's tool. No wildcard here, so without
    // this row it would be a silent 403. No DELETE.
    driver_availability: ["GET", "POST", "PATCH"]
  },
  warehouse: {
    orders: ["GET"],
    national_orders: ["GET"],
    consolidated_loads: ["GET"],
    national_loads: ["GET"],
    groupage_lines: ["GET"],
    order_stops: ["GET"],
    // warehouse needs the stop list to load/unload
    locations: ["GET"],
    // ORDER DOCUMENTS (28/9/2026): warehouse reads orders (line 1 above), so
    // it gets the same read access to their scanned documents. No wildcard
    // here either, so without this row it would be a silent 403.
    order_documents: ["GET"],
    // LOCAL MOVES (060, plan v4 «Ημερήσιο: warehouse βλέπει, χωρίς ποσά»):
    // what this grant actually delivers is THAT a local driver does the import
    // delivery / export loading, and the time — NOT his name, truck or
    // trailer: warehouse has no drivers/trucks/trailers row here, so Daily
    // Ops shows «ΤΟΠ. —» + time (the front decides on the link, not the name).
    // Reading names would be a separate grant and an owner decision. Known
    // (pre-existing, out of scope 4/10): warehouse's Daily Ops does not load
    // today, because those same reference tables answer it 403.
    // Read-only, and the table carries no money (pay lives only in dl_entries,
    // behind COSTS_PERMS where warehouse has nothing). No wildcard here, so
    // this row opens exactly this one table.
    local_moves: ["GET"]
  }
};
function can(role, table, method) {
  const roleMap = PERMISSIONS[role];
  if (!roleMap) return false;
  const tableRule = roleMap[table] || roleMap["*"];
  if (!tableRule) return false;
  return tableRule.includes(method);
}
__name(can, "can");

// src/middleware/audit.js
// The audit_log standard (ops T126, 3/12/2026): an UPDATE row keeps only the keys that changed, both sides, instead
// of the whole row twice (an orders update stored 123 keys twice while 2 changed on average; updates were ~70% of the
// table). Only when before and after are plain objects with the SAME keys (a row read before and the row PostgREST
// returned): any other shape (before not read, a subset, a patch body) is stored whole, as before. Kept even when
// unchanged, because readers need them: the record's handle (audit_trail.js _AUDIT_LABEL_KEYS, id, legacy_id), the
// truck/partner pair of an order (check P-03 reads both from before), taken/given of a pallet movement
// (pallet_ledger.js compares the newest pair with the panel). create/delete and every other action: whole, as before.
const AUDIT_KEEP_KEYS = /* @__PURE__ */ new Set(["id", "legacy_id", "code", "reference", "name", "stop_label", "plate", "license_plate"]);
const AUDIT_KEEP_BY_TABLE = { orders: ["truck_id", "partner_id"], national_orders: ["truck_id", "partner_id"], pl_movements: ["taken", "given"] };
function auditPlain(o) {
  return !!o && typeof o === "object" && !Array.isArray(o);
}
function auditSlim(entry) {
  const b = entry.before, a = entry.after;
  if (entry.action !== "update" || !auditPlain(b) || !auditPlain(a)) return entry;
  const kb = Object.keys(b), ka = Object.keys(a);
  if (kb.length !== ka.length || kb.some((k) => !Object.prototype.hasOwnProperty.call(a, k))) return entry;
  const keep = AUDIT_KEEP_BY_TABLE[entry.table] || [];
  const before = {}, after = {};
  for (const k of kb) {
    if (AUDIT_KEEP_KEYS.has(k) || keep.includes(k) || JSON.stringify(b[k]) !== JSON.stringify(a[k])) {
      before[k] = b[k] === undefined ? null : b[k];
      after[k] = a[k] === undefined ? null : a[k];
    }
  }
  return { ...entry, before, after };
}
__name(auditPlain, "auditPlain");
__name(auditSlim, "auditSlim");
async function audit(env, entry) {
  entry = auditSlim(entry);
  try {
    await dbInsert(env, "audit_log", {
      actor: entry.actor,
      role: entry.role,
      action: entry.action,
      table_name: entry.table,
      record_id: entry.recordId || null,
      before_data: entry.before ? JSON.stringify(entry.before) : null,
      after_data: entry.after ? JSON.stringify(entry.after) : null,
      created_at: (/* @__PURE__ */ new Date()).toISOString()
    });
  } catch (e) {
    await auditFailed(env, [entry], e);
  }
}
__name(audit, "audit");

// src/middleware/unknown-fields.js
// Phase 1 of the silent-drop fix (owner 24/8): every field label the facade
// DROPS is recorded to facade_unknown_fields (via the log_unknown_field RPC)
// so the real fix-list emerges from production traffic instead of guesswork.
// Behaviour is unchanged — the same label that fell yesterday falls today,
// it just leaves a trace. A logging failure must never affect the user's
// request: everything is wrapped, and the RPC runs via ctx.waitUntil, never
// awaited on the request path.
var UNKNOWN_LOG_DEDUPE_MS = 6e4;
var UNKNOWN_LOG_MAX_PER_REQUEST = 20;
var UNKNOWN_LOG_MAX_KEYS = 500;
var _unknownLogSeen = /* @__PURE__ */ new Map();
function logUnknownFields(env, ctx, base, labels) {
  try {
    if (!labels || labels.length === 0) return;
    // Flood guard, layer 1: per-isolate, the same (table, kind, label) is
    // sent at most once a minute. Layer 2 is the DB upsert itself, which
    // collapses repeats into one row per day (see migration 008).
    const now = Date.now();
    const fresh = [];
    for (const label of labels.slice(0, UNKNOWN_LOG_MAX_PER_REQUEST)) {
      const key = `${base.table}|${base.kind}|${label}`;
      const last = _unknownLogSeen.get(key);
      if (last && now - last < UNKNOWN_LOG_DEDUPE_MS) continue;
      _unknownLogSeen.set(key, now);
      fresh.push(String(label));
    }
    if (_unknownLogSeen.size > UNKNOWN_LOG_MAX_KEYS) _unknownLogSeen.clear();
    if (fresh.length === 0) return;
    const work = Promise.all(
      fresh.map((label) => dbRpc(env, "log_unknown_field", {
        p_table: base.table,
        p_label: label,
        p_kind: base.kind,
        p_method: base.method || "",
        p_role: base.role || "",
        p_actor: base.actor || "",
        p_path: base.path || null
      }))
    ).catch((e) => console.error("UNKNOWN-FIELD LOG FAILED", base.table, e.message));
    if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(work);
  } catch (e) {
    console.error("UNKNOWN-FIELD LOG FAILED", e.message);
  }
}
__name(logUnknownFields, "logUnknownFields");

// src/routes/data.js
async function handleGetLocations(request, origin, env) {
  const caller = await getCaller(request, env);
  if (!caller) return jsonError("Unauthorized", 401, origin, env);
  if (!can(caller.role, "locations", "GET")) {
    return jsonError("Forbidden", 403, origin, env);
  }
  try {
    const rows = await dbSelect(env, "locations", { select: "*", order: "name.asc", limit: 500 });
    return jsonOk({ records: rows }, origin, env);
  } catch (e) {
    console.error("GET /api/locations", e.message);
    return jsonError("Failed to load locations", 500, origin, env);
  }
}
__name(handleGetLocations, "handleGetLocations");
var LOCATION_FIELDS = ["legacy_id", "name", "address", "city", "country"];
async function handleCreateLocation(request, origin, env) {
  const caller = await getCaller(request, env);
  if (!caller) return jsonError("Unauthorized", 401, origin, env);
  if (!can(caller.role, "locations", "POST")) {
    return jsonError("Forbidden", 403, origin, env);
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400, origin, env);
  }
  const name = (body.name || "").trim();
  if (!name) return jsonError("Location name is required", 400, origin, env);
  const row = {};
  for (const field of LOCATION_FIELDS) {
    if (body[field] === void 0 || body[field] === null) continue;
    row[field] = typeof body[field] === "string" ? body[field].trim() : body[field];
  }
  row.name = name;
  let created;
  try {
    created = await dbInsert(env, "locations", row);
  } catch (e) {
    console.error("POST /api/locations", e.message);
    return jsonError("Failed to create location", 500, origin, env);
  }
  await audit(env, {
    actor: caller.sub,
    role: caller.role,
    action: "create",
    table: "locations",
    recordId: created?.id != null ? String(created.id) : null,
    after: created
  });
  return jsonOk({ record: created }, origin, env, 201);
}
__name(handleCreateLocation, "handleCreateLocation");

// src/routes/ai.js
var ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
var ANTHROPIC_VERSION = "2023-06-01";
var ALLOWED_MODELS = /* @__PURE__ */ new Set([
  "claude-haiku-4-5-20251001",
  "claude-sonnet-5",
  "claude-opus-5"
]);
var MAX_TOKENS_CEILING = 8e3;
var UPSTREAM_TIMEOUT_MS = 6e4;
async function handleAiMessages(request, origin, env) {
  const caller = await getCaller(request, env);
  if (!caller) return jsonError("Unauthorized", 401, origin, env);
  if (!env.ANTHROPIC_API_KEY) {
    console.error("AI PROXY: ANTHROPIC_API_KEY is not set on this Worker");
    return jsonError("AI service is not configured", 503, origin, env);
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid JSON body", 400, origin, env);
  }
  if (!body || typeof body !== "object" || !Array.isArray(body.messages)) {
    return jsonError("Body must include a messages array", 400, origin, env);
  }
  if (!ALLOWED_MODELS.has(body.model)) {
    return jsonError(`Model not allowed: ${body.model || "(none)"}`, 400, origin, env);
  }
  const requested = Number(body.max_tokens);
  const maxTokens = Number.isFinite(requested) && requested > 0 ? Math.min(requested, MAX_TOKENS_CEILING) : MAX_TOKENS_CEILING;
  const payload = { ...body, max_tokens: maxTokens };
  delete payload.stream;
  const timeout = AbortSignal.timeout(UPSTREAM_TIMEOUT_MS);
  let upstream;
  try {
    upstream = await fetch(ANTHROPIC_URL, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": env.ANTHROPIC_API_KEY,
        "anthropic-version": ANTHROPIC_VERSION
      },
      body: JSON.stringify(payload),
      signal: timeout
    });
  } catch (e) {
    console.error("AI PROXY upstream failed:", e.name, e.message);
    const isTimeout = e.name === "TimeoutError" || e.name === "AbortError";
    return jsonError(
      isTimeout ? "AI request timed out" : "AI service unavailable",
      isTimeout ? 504 : 502,
      origin,
      env
    );
  }
  const text = await upstream.text();
  if (!upstream.ok) {
    console.error(`AI PROXY upstream ${upstream.status}:`, text.slice(0, 300));
    if (upstream.status === 429) return jsonError("AI rate limit reached, try again shortly", 429, origin, env);
    if (upstream.status === 529) return jsonError("AI service overloaded, try again shortly", 503, origin, env);
    // 27/9/2026: the Anthropic credit ran out and every scan failed as a
    // generic «AI request failed» — nobody knew why until the owner looked at
    // the console. Anthropic answers 400 "credit balance is too low"; say that
    // in words the dispatcher can act on. 402 (not 5xx) so the front does not
    // retry a request that cannot succeed until someone tops up.
    if (upstream.status === 400 && /credit balance is too low/i.test(text)) {
      return jsonError("Εξαντλήθηκε η πίστωση AI — ενημερώστε τον διαχειριστή", 402, origin, env);
    }
    return jsonError("AI request failed", 502, origin, env);
  }
  return new Response(text, {
    status: 200,
    headers: { "content-type": "application/json", ...corsHeaders(origin, env) }
  });
}
__name(handleAiMessages, "handleAiMessages");

// src/lib/facade-tables.js
var TABLES = {
  // ── Reference data (read-heavy, every role reads; managed centrally) ──
  tblxu8DRfTQOFRCzS: {
    name: "LOCATIONS",
    pg: "locations",
    fields: {
      Name: "name",
      Type: "type",
      Address: "address",
      "State/province": "state_province",
      City: "city",
      Country: "country",
      Latitude: "latitude",
      Longitude: "longitude",
      // Wave 3 (owner-approved, 8/8): driver-sheet fields
      "Opening Hours": "opening_hours",
      "Delivery Days": "delivery_days",
      // Ε migration (owner-approved 25/8): the free-text `type` was doing the
      // job of four missing fields — these give notes/tags/phone real homes.
      // Client tags stay DERIVED from orders (never stored — αρχή 3).
      Notes: "notes",
      Tags: "tags",
      Phone: "phone"
    }
  },
  tblFWKAQVUzAM8mCE: {
    name: "CLIENTS",
    pg: "clients",
    fields: {
      "Company Name": "company_name",
      Adress: "address",
      // Airtable typo preserved as the LABEL; column is `address`
      City: "city",
      Country: "country",
      "VAT Number": "vat_number",
      Email: "email",
      Phone: "phone",
      // Μετρημένο 29/8/2026: οι ΣΤΗΛΕΣ ΥΠΑΡΧΟΥΝ στη βάση (contact_person text,
      // payment_terms_days integer) — έλειπε μόνο η αντιστοίχιση εδώ. Η φόρμα
      // τα δεχόταν, ο facade τα πετούσε σιωπηλά με 200 OK (παγίδα #1), και
      // γράφτηκαν 0 από 1.920. Το «εκκρεμεί στήλη στη βάση» του spec ήταν
      // ΛΑΘΟΣ — δεν χρειάστηκε migration.
      "Contact Person": "contact_person",
      "Payment Terms Days": "payment_terms_days",
      Active: "active"
    }
  },
  tblLHl5m8bqONfhWv: {
    name: "PARTNERS",
    pg: "partners",
    fields: {
      "Company Name": "company_name",
      Adress: "address",
      Country: "country",
      "VAT Number": "vat_number",
      Phone: "phone",
      Email: "email",
      // Ίδια περίπτωση με τα CLIENTS: partners.contact_person υπάρχει ως text,
      // έλειπε η αντιστοίχιση. 0 από 214 γραμμένα (μέτρηση 29/8/2026).
      "Contact Person": "contact_person",
      Active: "active"
    }
  },
  tbl7UGmYhc2Y82pPs: {
    name: "DRIVERS",
    pg: "drivers",
    fields: {
      "Full Name": "full_name",
      Phone: "phone",
      Type: "type",
      "License Number": "license_number",
      "License Expiry": "license_expiry",
      Active: "active"
    }
  },
  tblEAPExIAjiA3asD: {
    name: "TRUCKS",
    pg: "trucks",
    fields: {
      "License Plate": "license_plate",
            "VIN": "vin",
      Brand: "brand",
      Model: "model",
      Active: "active",
      "KTEO Expiry": "kteo_expiry",
      "KEK Expiry": "kek_expiry",
      "Insurance Expiry": "insurance_expiry",
      "Insurance Partner": "insurance_partner",
      "Euro Standard": "euro_standard",
"Year": "year",
"Tare Weight kg": "tare_weight_kg",
      Notes: "notes",
      // Maintenance screen has asked for these for months while the columns
      // didn't exist (owner 6/9/2026, migration 017).
      "Tachograph Expiry": "tachograph_expiry",
      "Next Maintenance Date": "next_maintenance",
      Country: "country"
    }
  },
  tblDcrqRJXzPrtYLm: {
    name: "TRAILERS",
    pg: "trailers",
    fields: {
      "License Plate": "license_plate",
            "VIN": "vin",
      Active: "active",
      "KTEO Expiry": "kteo_expiry",
      "Insurance Expiry": "insurance_expiry",
      "FRC Expiry": "frc_expiry",
      "Brand": "brand",
      "Model": "model",
      "Year": "year",
     "Trailer Type": "trailer_type",
      "Tare Weight kg": "tare_weight_kg",
      Notes: "notes",
      // Registration country for fleet KPI cards (owner 6/9/2026, migration 017).
      Country: "country"
    }
  },
  // ── Maintenance (workshops has data path; history/req read by the module) ──
  tblMiFxbm9ky8PCQi: {
    name: "WORKSHOPS",
    pg: "workshops",
    fields: {
      Name: "name",
      Phone: "phone",
      Address: "address",
      // correctly spelled here, unlike CLIENTS/PARTNERS
      City: "city",
      Specialty: "specialty",
      "Contact Person": "contact_person",
      Email: "email",
      Notes: "notes",
      Active: "active",
      // 0806: στήλες που προστέθηκαν για το import ιστορικού. Χωρίς αυτές το UI δεν
      // έβλεπε ούτε τη χώρα ούτε τις παλιές γραφές, και το ΑΦΜ δεν αποθηκευόταν.
      Country: "country",
      Aliases: "aliases",
      "VAT Number": "tax_id",
      "Legal Name": "legal_name"
    }
  },
  tbllPbPPd6N3zEZF1: {
    name: "MAINT_HISTORY",
    pg: "maint_history",
    fields: {
      "Vehicle Plate": "vehicle_plate",
      "Vehicle Type": "vehicle_type",
      Date: "service_date",
      Type: "type",
      Description: "description",
      Cost: "cost",
      "Odometer km": "odometer_km",
      Parts: "parts",
      "Invoice Number": "invoice_number",
      "Next Service Date": "next_service_date",
      "Next Service km": "next_service_km",
      Status: "status",
      Notes: "notes",
      "Source Ref": "source_ref",
      "Needs Review": "needs_review"
    },
    // Legacy label kept alive: the service form sends 'Odometer km' while this map
    // only knew 'Odometer', so mileage was dropped on every save until 2026-08-05.
    aliases: {
      Odometer: "odometer_km"
    },
    // FK columns, NOT plain fields. Records carry legacy ids ('recXXX'), so these
    // must pass through resolveLinksOnWrite; putting them in `fields` would push a
    // recid straight into a bigint column and 500 (see the RAMP note on `fields`
    // doubling as the write allowlist). Workshop was previously unmapped entirely,
    // which silently dropped every workshop assignment.
    links: {
      Workshop: { column: "workshop_id", table: "workshops" },
      Truck: { column: "truck_id", table: "trucks" },
      Trailer: { column: "trailer_id", table: "trailers" }
    }
  },
  tbl3vhUmzKDWhJynR: {
    name: "MAINT_REQ",
    pg: "maint_req",
    fields: {
      "Vehicle Plate": "vehicle_plate",
      "Vehicle Type": "vehicle_type",
      Description: "description",
      Priority: "priority",
      // Greek values, never translated (gotcha #9)
      Status: "status",
      "Date Reported": "date_reported",
      Notes: "notes",
      // 3/9/2026 — ίδιο σχήμα με το contact_person (30/8): οι στήλες ΥΠΗΡΧΑΝ
      // (maint_req.workshop_name text, maint_req.estimated_cost numeric —
      // επαληθευμένες στο information_schema), έλειπε ΜΟΝΟ ο χάρτης. Ο facade
      // πετούσε και τα δύο σιωπηλά με 200 OK (παγίδα #1), οπότε η λίστα
      // εντολών έλεγε «δεν έχει οριστεί» για πάντα.
      // ⚠ Το Workshop είναι ΚΕΙΜΕΝΟ (όνομα συνεργείου), ΟΧΙ link: ο πίνακας
      // maint_req δεν έχει workshop_id — αντίθετα με το maint_history, που το
      // έχει και το περνά από `links`. Μπαίνει στο `fields`, ποτέ στο `links`.
      Workshop: "workshop_name",
      "Estimated Cost": "estimated_cost"
    }
  },
  // ── Ramp (Wave 3): the daily dock-planning board (modules/daily_ramp.js) ──
  // Every storable field is mapped (button + links-as-FK excluded); the numbered
  // Stop columns are kept flat to match Airtable's shape, see 0014 header. Greek
  // singleSelect values (Type/Status) pass through as text, never translated (#9).
  tblT8W5WcuToBQNiY: {
    name: "RAMP",
    pg: "ramp",
    fields: {
      "Plan Date": "plan_date",
      Time: "event_time",
      // `time` is a PG type name; column renamed to event_time
      Type: "type",
      Status: "status",
      Pallets: "pallets",
      Goods: "goods",
      "Supplier/Client": "supplier_client",
      Notes: "notes",
      "Postponed To": "postponed_to",
      "Ramp Category": "ramp_category",
      "Stock Status": "stock_status",
      Temperature: "temperature",
      // text ("2"), not numeric (Airtable stores as string)
      "Loading Points": "loading_points",
      "Delivery Points": "delivery_points",
      "Is Veroia Switch": "is_veroia_switch",
      "Temp Checked": "temp_checked",
      "Pallets Counted": "pallets_counted",
      "Goods Staged": "goods_staged",
      "Temp Set": "temp_set",
      "Stop Client 1": "stop_client_1",
      "Stop Location 1": "stop_location_1",
      "Stop Temp 1": "stop_temp_1",
      "Stop Ref 1": "stop_ref_1",
      "Stop Pallets 1": "stop_pallets_1",
      "Stop Client 2": "stop_client_2",
      "Stop Location 2": "stop_location_2",
      "Stop Temp 2": "stop_temp_2",
      "Stop Ref 2": "stop_ref_2",
      "Stop Pallets 2": "stop_pallets_2",
      "Stop Client 3": "stop_client_3",
      "Stop Location 3": "stop_location_3",
      "Stop Temp 3": "stop_temp_3",
      "Stop Ref 3": "stop_ref_3",
      "Stop Pallets 3": "stop_pallets_3",
      "Stop Client 4": "stop_client_4",
      "Stop Location 4": "stop_location_4",
      "Stop Temp 4": "stop_temp_4",
      "Stop Ref 4": "stop_ref_4",
      "Stop Pallets 4": "stop_pallets_4",
      "Stop Client 5": "stop_client_5",
      "Stop Location 5": "stop_location_5",
      "Stop Temp 5": "stop_temp_5",
      "Stop Ref 5": "stop_ref_5",
      "Stop Pallets 5": "stop_pallets_5"
    },
    // Links were left out until the parents migrated (Wave 4/5). They did, but
    // the block was never added: 0/44 ramp rows had an order, truck or driver
    // (measured 6/9/2026) — the ramp screen wrote ['recXXX'] into labels the
    // facade dropped silently (§ silent-drop trap) — and every
    // FIND(...ARRAYJOIN({Order})) cleanup on order delete came back 422
    // «Unsupported query» (38 in the week of 30/8). Same shape as ORDER STOPS.
    // 'Trip' stays out: trip_id has no facade table to resolve against.
    links: {
      Order: { column: "order_id", table: "orders" },
      "National Order": { column: "national_order_id", table: "national_orders" },
      // The ramp row is made from a load's stop; national_order_id is for real national orders only.
      "National Load": { column: "national_load_id", table: "national_loads" },
      Truck: { column: "truck_id", table: "trucks" },
      Driver: { column: "driver_id", table: "drivers" }
    }
  },
  // ── Pallet ledgers (Wave 2): pallet movements OUT/IN (modules/pallet_ledger.js
  // manual entry + modules/pallet_upload.js AI OCR). Schema built in 0011. ──
  //
  // NOT mapped on either table, on purpose:
  //  - 'Signed Pallets' (SUPPLIERS): an Airtable FORMULA -> a GENERATED column in
  //    pg (0011 FLAG 1). Never writable; and the frontend computes the balance
  //    KPI in JS from Pallets+Direction, it does not read this field. So it stays
  //    server-side only (available to SQL/views), never surfaced through the facade.
  //  - 'Sheet Uploaded' (multipleAttachments): not modeled (no attachment store
  //    until R2 lands, 0011 FLAG 5). The AI flow only sets the 'AI Extracted' bool.
  //  - Link fields (Order/Order Stop = sync chain deferred FK; Client Account/
  //    Partner Account/Partner/Loading Supplier = resolvable FK): excluded like
  //    every other facade table, an FK bigint is not an Airtable link array (§4.3).
  tblAAH3N1bIcBRPXi: {
    name: "PALLET_LEDGER_SUPPLIERS",
    pg: "pallet_ledger_suppliers",
    fields: {
      Date: "entry_date",
      // renamed: `date` is a PG type name (0011)
      Direction: "direction",
      // singleSelect OUT|IN, drives signed_pallets sign
      Pallets: "pallets",
      "Pallet Type": "pallet_type",
      // EUR/EPAL|CHEP|Industrial
      "Counterparty Type": "counterparty_type",
      // Client|Partner
      "Stop Type": "stop_type",
      // Loading|Crossdock|Unloading|No Order
      "AI Extracted": "ai_extracted",
      Verified: "verified",
      Notes: "notes"
      // NOTE: 'Signed Pallets' is deliberately NOT mapped. It is a generated
      // column (0011) and `fields` doubles as the WRITE allowlist, so mapping it
      // would let a write reach a column Postgres refuses, turning a clean drop
      // into a 500. Contract pinned by facade-tables.test.js.
    },
    // The FK columns have existed since 0011 but were never mapped here, so every
    // filter naming one 422'd. Found live 2026-07-29 via invoicing.js
    // _invFetchPalletBalance, whose error is swallowed: the pallet balance
    // rendered 0 for EVERY client instead of an error. Labels are taken from
    // 0011's own Airtable-label comments, not guessed.
    links: {
      "Client Account": { column: "client_id", table: "clients" },
      "Partner Account": { column: "partner_id", table: "partners" },
      "Loading Supplier": { column: "loading_supplier_id", table: "locations" },
      Order: { column: "order_id", table: "orders" },
      "Order Stop": { column: "order_stop_id", table: "order_stops" }
    }
  },
  tblAUixdjwpgnJ1hK: {
    name: "PALLET_LEDGER_PARTNERS",
    pg: "pallet_ledger_partners",
    fields: {
      Date: "entry_date",
      Direction: "direction",
      // singleSelect IN|OUT
      Pallets: "pallets",
      "Pallet Type": "pallet_type",
      // EUR/EPAL|CHEP|LPR|Other (differs from suppliers, 0011 FLAG 3)
      "AI Extracted": "ai_extracted",
      Verified: "verified",
      Notes: "notes"
      // 'Signed Pallets' omitted for the same reason as the suppliers ledger above.
    },
    links: {
      Partner: { column: "partner_id", table: "partners" },
      "Order Stop": { column: "order_stop_id", table: "order_stops" }
    }
  },
  // ══════════════════════════════════════════════════════════════════════════
  // SYNC CHAIN (Wave 5), GATED, schema in 0016. First-of-its-kind: these tables
  // carry a `links` block (Airtable label -> {column, table}) resolved by
  // facade-links.js, because unlike every table above, their links ARE the point
  // (an order IS its Client + Locations + fleet). `fields` = scalar columns
  // (label -> column, as before); `links` = FK columns round-tripped as recid
  // arrays. Child/reverse links (GROUPAGE LINES, ORDER STOPS, ...) are NOT here:
  // they are the child's FK, fetched by filtering the child table. Wave-4 links
  // (TRIPS) are omitted (parent not built).
  //
  // ORDERS (proving ground): tblgHlNmLBH3JTdIM. Full scalar + link map.
  // ══════════════════════════════════════════════════════════════════════════
  tblgHlNmLBH3JTdIM: {
    name: "ORDERS",
    pg: "orders",
    // Derived formula fields, served from the 0020 view (the deferral 0016
    // noted came due on cutover day: Weekly International filters
    // {Week Number}=<n> and several pages read these labels). week_number
    // reproduces the frontend's own Sunday-week math, NOT ISO weeks.
    readView: "orders_with_derived",
    computed: {
      // Internal sequential order number = the Postgres id, read-only (owner
      // 7/9/2026: «κάθε order να παίρνει εσωτερικό μοναδικό αριθμό»). Named
      // «Order No», not the legacy Airtable «Order Number» the front end still
      // treats as never-arriving (orders_intl.js Δ2). Read from the view's
      // `order_no` alias (migration 019): the facade keeps the raw `id` column
      // internal and never copies it into fields — mapping to "id" came back null.
      "Order No": "order_no",
      "Week Number": "week_number",
      "Total Pallets": "total_pallets",
      // The human-friendly order code IS the primary key (owner 25/8: no new
      // column/sequence/backfill). Exposed read-only via computed — the write
      // path never looks here, so the id cannot be PATCHed through the facade.
      // Display convention: ORD-<id>. NOT chronological (insertion order).
      "Order ID": "id",
      // STOCK LOTS (migration 057, owner 3–4/10/2026) — view columns only.
      // Deploy this Worker ONLY AFTER 057 ran (verify V1/V6): every ORDERS
      // write re-reads ALL computed labels from orders_with_derived in one
      // SELECT (shapeOneWithLinks), so a missing column there would drop
      // Order No / Week Number from every save response, not just these.
      // «Own Stock Lot»: rec of the live lot THIS order is the source of — a
      // plain string, not a link array (a lot is never written from here;
      // POST STOCK LOTS marks it). «Stock Lot Order No» / «Stock Lot Source»
      // ('intl'|'natl'): the number of the lot a PIECE belongs to, so the
      // Weekly and the catalog can label a piece «#N»/«Ε-N» without a second
      // read of STOCK LOTS. «Stock Lot Reference» (round 1, 4/10): the lot
      // SOURCE's reference — the one the foreign warehouse knows from the
      // partner's intake sheet — printed on the piece's driver sheet instead
      // of our internal «#N» alone (print.html).
      "Own Stock Lot": "own_stock_lot",
      "Stock Lot Order No": "stock_lot_order_no",
      "Stock Lot Source": "stock_lot_source",
      "Stock Lot Reference": "stock_lot_reference"
    },
    // Reverse link (children listed on the parent, as Airtable's reverse field
    // does): the frontend's stopsLoad reads the parent's 'ORDER STOPS' then
    // batch-fetches those ids (found live 2026-07-28). Same label on all three
    // stop-parent tables (ORDERS, NAT_ORDERS, NAT_LOADS).
    reverseLinks: { "ORDER STOPS": { table: "order_stops", column: "order_id" } },
    fields: {
      Brand: "brand",
      Type: "order_type",
      Direction: "direction",
      // Export|Import|arrows, verbatim (#9)
      Status: "status",
      "Ops Status": "ops_status",
      // Pre-order destination country (owner 27/9): ISO-2 code, only while the
      // exact delivery point is unknown. Column + view column come from DRAFT
      // migration 052 — deploy this Worker ONLY AFTER 052 ran: any explicit
      // fields[] read naming this label (none in the front end today) and any
      // pre-order saved with a country would otherwise hit a missing column.
      "Destination Country": "dest_country",
      "Invoice Status": "invoice_status",
      "Delivery Performance": "delivery_performance",
      "Carrier Type": "carrier_type",
      "Refrigerator Mode": "refrigerator_mode",
      "Pallet Type": "pallet_type",
      Price: "price",
      "Partner Rate": "partner_rate",
      "Advance Paid": "advance_paid",
      Goods: "goods",
      "Gross Weight kg": "gross_weight_kg",
      "Temperature \xB0C": "temperature_c",
      // «Temperature as stated on the CMR» (dispatcher Pantelis / owner 7/10/2026):
      // true = the set point is the one on the CMR, so Temperature °C may stay
      // empty. Column + orders_with_derived column come from DRAFT migration 065
      // — deploy this Worker ONLY AFTER 065 ran: every ORDERS read comes from
      // that view and every save writes orders, so before 065 a save naming
      // this label or a fields[] read asking for it is a 500. NOT NULL DEFAULT
      // false in the table, so after 065 every record carries true/false — an
      // absent label means «this Worker/065 is not live», never «not CMR».
      "Temp Per CMR": "temp_per_cmr",
      Reference: "reference",
      "Groupage ID": "groupage_id",
      "Matched Import ID": "matched_import_id",
      "Partner Truck Plates": "partner_truck_plates",
      ETA: "eta",
      "Invoice Number": "invoice_number",
      Notes: "notes",
      "Ops Notes": "ops_notes",
      "High Risk Auto Flag": "high_risk_auto_flag",
      "Loading DateTime": "loading_datetime",
      "Delivery DateTime": "delivery_datetime",
      // Weekly «Μεταφορά εβδομάδας» (owner 6/9/2026): the planning week only —
      // the dates above never move. Migration 016.
      "Plan Week Start": "plan_week_start",
      // Order legs (owner 6/9/2026, migration 018): a leg is an ORDERS row that
      // belongs to a parent order; the parent keeps client/price/invoicing.
      "Leg No": "leg_no",
      "Cross-dock Date": "cross_dock_date",
      "Postponed To": "postponed_to",
      "Actual Delivery Date": "actual_delivery_date",
      "Invoice Date": "invoice_date",
      "Assigned At": "assigned_at",
      "Pallet Exchange": "pallet_exchange",
      "Temp Check": "temp_check",
      "Docs Ready": "docs_ready",
      "Pallet Exchange Confirmed": "pallet_exchange_confirmed",
      "SMS to Driver": "sms_to_driver",
      "Money Confirmed": "money_confirmed",
      "Client Updated": "client_updated",
      DONE: "done",
      "Veroia Switch": "veroia_switch",
      // the sync-chain trigger (#6, no trailing space)
      "High Risk Flag": "high_risk_flag",
      "National Order Created": "national_order_created",
      Invoiced: "invoiced",
      // «Αυτοπαράδοση» (owner 2/11/2026, migration 101): our own group's goods, no ERP transport invoice —
      // Eirini ticks it by hand on «Προς τιμολόγηση»; with Invoiced it needs no invoice number and no price
      // (invoiceMarkError + the 043/101 trigger). Column + view column come from 101: deploy ONLY AFTER 101
      // ran (every read selects the mapped columns from orders_with_derived — before 101 a 500).
      "Self Delivery": "self_delivery",
      "National Groupage": "national_groupage",
      "Is Partner Trip": "is_partner_trip",
      "Pallet Sheet 1 Uploaded": "pallet_sheet_1_uploaded",
      "Pallet Sheet 2 Uploaded": "pallet_sheet_2_uploaded",
      "CMR Photo Received": "cmr_photo_received",
      "Client Notified": "client_notified",
      "Temp OK": "temp_ok",
      "Driver Notified": "driver_notified",
      "Second Card": "second_card",
      // numbered flat pallets/datetimes (facade fidelity, 0016)
      "Loading Pallets 1": "loading_pallets_1",
      "Loading Pallets 2": "loading_pallets_2",
      "Loading Pallets 3": "loading_pallets_3",
      "Loading Pallets 4": "loading_pallets_4",
      "Loading Pallets 5": "loading_pallets_5",
      "Loading Pallets 6": "loading_pallets_6",
      "Loading Pallets 7": "loading_pallets_7",
      "Loading Pallets 8": "loading_pallets_8",
      "Loading Pallets 9": "loading_pallets_9",
      "Loading Pallets 10": "loading_pallets_10",
      "Unloading Pallets 1": "unloading_pallets_1",
      "Unloading Pallets 2": "unloading_pallets_2",
      "Unloading Pallets 3": "unloading_pallets_3",
      "Unloading Pallets 4": "unloading_pallets_4",
      "Unloading Pallets 5": "unloading_pallets_5",
      "Unloading Pallets 6": "unloading_pallets_6",
      "Unloading Pallets 7": "unloading_pallets_7",
      "Unloading Pallets 8": "unloading_pallets_8",
      "Unloading Pallets 9": "unloading_pallets_9",
      "Unloading Pallets 10": "unloading_pallets_10",
      "Loading DateTime 2": "loading_datetime_2",
      "Loading DateTime 3": "loading_datetime_3",
      "Loading DateTime 4": "loading_datetime_4",
      "Loading DateTime 5": "loading_datetime_5",
      "Loading DateTime 6": "loading_datetime_6",
      "Loading DateTime 7": "loading_datetime_7",
      "Loading DateTime 8": "loading_datetime_8",
      "Loading DateTime 9": "loading_datetime_9",
      "Loading DateTime 10": "loading_datetime_10",
      "Unloading DateTime 1": "unloading_datetime_1",
      "Unloading DateTime 2": "unloading_datetime_2",
      "Unloading DateTime 3": "unloading_datetime_3",
      "Unloading DateTime 4": "unloading_datetime_4",
      "Unloading DateTime 5": "unloading_datetime_5",
      "Unloading DateTime 6": "unloading_datetime_6",
      "Unloading DateTime 7": "unloading_datetime_7",
      "Unloading DateTime 8": "unloading_datetime_8",
      "Unloading DateTime 9": "unloading_datetime_9",
      "Unloading DateTime 10": "unloading_datetime_10",
      // Wave 3 (owner-approved, 8/8): groupage persistence — Weekly Intl
      "Group ID": "group_id",
      "Rotation ID": "rotation_id",
      // 9/9/2026 (locked decision 23/8, CLAUDE.md «Cross-dock: ΜΙΑ στήλη»): the
      // Weekly/Daily Ops label is a SYNONYM of cross_dock_date. Until now it
      // pointed at vs_cd_date (empty on every row), so the boards estimated
      // Delivery−1 while the form and the national load used the real column —
      // two Cross-Dock days for one load (owner 9/9: «ημερομηνίες λάθος»).
      "VS CD Date": "cross_dock_date"
      // DERIVED (formula) fields are intentionally absent: Order Number, Net
      // Price, Total Pallets, Week Number, Loading/Delivery Summary, Created By.
    },
    links: {
      Client: { column: "client_id", table: "clients" },
      "Parent Order": { column: "parent_order_id", table: "orders" },
      Record: { column: "partner_id", table: "partners" },
      // legacy 2nd partner link -> same FK as Partner
      Partner: { column: "partner_id", table: "partners" },
      Truck: { column: "truck_id", table: "trucks" },
      Trailer: { column: "trailer_id", table: "trailers" },
      Driver: { column: "driver_id", table: "drivers" },
      "Veroia Cross-dock": { column: "veroia_crossdock_id", table: "locations" },
      "Loading Location 1": { column: "loading_location_1_id", table: "locations" },
      "Loading Location 2": { column: "loading_location_2_id", table: "locations" },
      "Loading Location 3": { column: "loading_location_3_id", table: "locations" },
      "Loading Location 4": { column: "loading_location_4_id", table: "locations" },
      "Loading Location 5": { column: "loading_location_5_id", table: "locations" },
      "Loading Location 6": { column: "loading_location_6_id", table: "locations" },
      "Loading Location 7": { column: "loading_location_7_id", table: "locations" },
      "Loading Location 8": { column: "loading_location_8_id", table: "locations" },
      "Loading Location 9": { column: "loading_location_9_id", table: "locations" },
      "Loading Location 10": { column: "loading_location_10_id", table: "locations" },
      "Unloading Location 1": { column: "unloading_location_1_id", table: "locations" },
      "Unloading Location 2": { column: "unloading_location_2_id", table: "locations" },
      "Unloading Location 3": { column: "unloading_location_3_id", table: "locations" },
      "Unloading Location 4": { column: "unloading_location_4_id", table: "locations" },
      "Unloading Location 5": { column: "unloading_location_5_id", table: "locations" },
      "Unloading Location 6": { column: "unloading_location_6_id", table: "locations" },
      "Unloading Location 7": { column: "unloading_location_7_id", table: "locations" },
      "Unloading Location 8": { column: "unloading_location_8_id", table: "locations" },
      "Unloading Location 9": { column: "unloading_location_9_id", table: "locations" },
      "Unloading Location 10": { column: "unloading_location_10_id", table: "locations" },
      // STOCK LOTS (057): set ONLY on a piece — an ordinary order drawn from
      // a lot's warehouse stock. Writable on purpose: the piece form POSTs it.
      // Whether a piece may be drawn (client, pickup = warehouse, pallets
      // within the remainder, lot still open, never re-linked) is decided by
      // the stock_guard_orders trigger, never here; its refusals come back as
      // Greek 422s (stockRuleError). Not a reuse of «Parent Order» / «Group
      // ID» / «Matched Import ID»: those keep their meaning (plan v5 §1).
      "Stock Lot": { column: "stock_lot_id", table: "stock_lots" }
      // Omitted on purpose: TRIPS* (Wave-4 parent not built); NATIONAL ORDERS,
      // GROUPAGE LINES, CONSOLIDATED LOADS, ORDER STOPS, RAMP PLAN, PALLET LEDGER,
      // RAMP EVENTS, PARTNER ASSIGNMENTS (child/reverse links = the child's FK,
      // fetched by filtering the child table, not stored on the order).
    }
  },
  // ══════════════════════════════════════════════════════════════════════════
  // GROUPAGE LINES: tblxUAaIsUMEDl3qQ. Sync-chain child (1 per loading stop).
  // Second sync-chain table wired, same proven scalar + link pattern as ORDERS.
  // NEVER-DELETE lifecycle: RBAC (rbac.js) grants NO DELETE on groupage_lines,
  // and the parent FKs are ON DELETE RESTRICT (0016), so a GL is structurally
  // un-orphanable. "Remove a stop" = Status -> 'Unassigned', never a delete
  // (gotcha #5 / spec §6). Field labels below are the EXACT keys the writers
  // send: main app orders_intl.js:1206-1220 (create/patch) + order-sync.js.
  // ══════════════════════════════════════════════════════════════════════════
  tblxUAaIsUMEDl3qQ: {
    name: "GROUPAGE LINES",
    pg: "groupage_lines",
    fields: {
      Name: "name",
      Reference: "reference",
      Pallets: "pallets",
      "Loading Date": "loading_date",
      "Delivery Date": "delivery_date",
      Direction: "direction",
      // singleSelect: South→North|North→South, verbatim (#9)
      Status: "status",
      // Unassigned|Assigned, drives the never-delete lifecycle
      Goods: "goods",
      "Temperature C": "temperature_c",
      Notes: "notes"
      // DERIVED (formula/rollup) fields intentionally absent: Groupage ID,
      // Week Number, Total Pallets, any summary, resolved on read from the DB.
    },
    links: {
      "Loading Location": { column: "loading_location_id", table: "locations" },
      "Delivery Location": { column: "delivery_location_id", table: "locations" },
      "Linked International Order": { column: "order_id", table: "orders" },
      "Linked National Order": { column: "national_order_id", table: "national_orders" },
      // GL->CL is the REAL direction (0016 / spec §3 reconciliation); the CL-side
      // 'Groupage Lines' field the old code read is never populated, so it is not
      // modeled here. An Unassigned GL has no CL yet (FK null -> label omitted).
      "Linked Consolidated Load": { column: "cons_load_id", table: "consolidated_loads" }
    }
  },
  // ══════════════════════════════════════════════════════════════════════════
  // CONSOLIDATED LOADS: tbl5XSLQjOnG6yLCW. Sync-chain truck-load node.
  // Third sync-chain table wired. ORDERS-shaped: scalar fields + numbered flat
  // locations + resolvable fleet FKs. THE ONLY DELETABLE sync node (spec §6):
  // RBAC grants DELETE here (unlike GL), because on restore a CL is torn down
  // while its GLs only flip to Unassigned. Field set from the live meta pull
  // (schema doc §3.4, 16 live fields); the DDL (0016) carries the full ORDERS-
  // style column set, so the numbered locations + fleet are wired for fidelity.
  //
  // NOT wired here: 'Source Intl Orders' (many ORDERS per CL) is a MULTI-VALUE
  // reverse link -> the `cons_load_source_orders` join, not an owned single FK,
  // so it is out of scope for facade-links.js (owned single-value FKs only),
  // exactly as ORDERS/GL defer their multi/child links. Reconstructed at import,
  // projected later if the frontend needs it. Direction is Greek here
  // (ΑΝΟΔΟΣ/ΚΑΘΟΔΟΣ), stored verbatim (#9).
  // ══════════════════════════════════════════════════════════════════════════
  tbl5XSLQjOnG6yLCW: {
    name: "CONSOLIDATED LOADS",
    pg: "consolidated_loads",
    fields: {
      Name: "name",
      Date: "load_date",
      Direction: "direction",
      // Greek: ΑΝΟΔΟΣ|ΚΑΘΟΔΟΣ, verbatim (#9)
      Status: "status",
      // Pending|Assigned|Completed|Done (mixed, no CHECK)
      "Total Pallets": "total_pallets",
      // stored numeric here (NOT a formula, unlike ORDERS)
      Goods: "goods",
      "Temperature C": "temperature_c",
      "Loading DateTime": "loading_datetime",
      "Delivery DateTime": "delivery_datetime",
      Notes: "notes",
      "Groupage ID": "groupage_id",
      "Matched Order": "matched_order_id",
      "Is Groupage": "is_groupage",
      "Partner Truck Plates": "partner_truck_plates",
      "Partner Rate": "partner_rate",
      "Pallets 1": "pallets_1",
      "Pallets 2": "pallets_2",
      "Pallets 3": "pallets_3",
      "Pallets 4": "pallets_4",
      "Pallets 5": "pallets_5",
      "Pallets 6": "pallets_6",
      "Pallets 7": "pallets_7",
      "Pallets 8": "pallets_8",
      "Pallets 9": "pallets_9",
      "Pallets 10": "pallets_10"
    },
    links: {
      Client: { column: "client_id", table: "clients" },
      Truck: { column: "truck_id", table: "trucks" },
      Trailer: { column: "trailer_id", table: "trailers" },
      Driver: { column: "driver_id", table: "drivers" },
      Partner: { column: "partner_id", table: "partners" },
      "Loading Location 1": { column: "loading_location_1_id", table: "locations" },
      "Loading Location 2": { column: "loading_location_2_id", table: "locations" },
      "Loading Location 3": { column: "loading_location_3_id", table: "locations" },
      "Loading Location 4": { column: "loading_location_4_id", table: "locations" },
      "Loading Location 5": { column: "loading_location_5_id", table: "locations" },
      "Loading Location 6": { column: "loading_location_6_id", table: "locations" },
      "Loading Location 7": { column: "loading_location_7_id", table: "locations" },
      "Loading Location 8": { column: "loading_location_8_id", table: "locations" },
      "Loading Location 9": { column: "loading_location_9_id", table: "locations" },
      "Loading Location 10": { column: "loading_location_10_id", table: "locations" },
      "Delivery Location 1": { column: "delivery_location_1_id", table: "locations" },
      "Delivery Location 2": { column: "delivery_location_2_id", table: "locations" },
      "Delivery Location 3": { column: "delivery_location_3_id", table: "locations" },
      "Delivery Location 4": { column: "delivery_location_4_id", table: "locations" },
      "Delivery Location 5": { column: "delivery_location_5_id", table: "locations" },
      "Delivery Location 6": { column: "delivery_location_6_id", table: "locations" },
      "Delivery Location 7": { column: "delivery_location_7_id", table: "locations" },
      "Delivery Location 8": { column: "delivery_location_8_id", table: "locations" },
      "Delivery Location 9": { column: "delivery_location_9_id", table: "locations" },
      "Delivery Location 10": { column: "delivery_location_10_id", table: "locations" }
    }
  },
  // ══════════════════════════════════════════════════════════════════════════
  // NATIONAL ORDERS: tblGHCCsTMqAy4KR2. Sync-chain node, auto-created from an
  // international ORDER when Veroia Switch is ON (the cascade's 2nd hop). 4th
  // wired table. ORDERS-shaped. Direction is ARROW chars here (North→South),
  // NOT Greek words (that's CONS_LOADS) (#9). 0 live records today (the natl
  // flow is dormant), so modeled from the DDL/spec, not live rows.
  // ══════════════════════════════════════════════════════════════════════════
  tblGHCCsTMqAy4KR2: {
    name: "NATIONAL ORDERS",
    pg: "national_orders",
    // National order number «Ε-<id>» (owner 27/9: «αριθμός παραγγελίας πολύ
    // σημαντικός και για εθνικών»; go 3/10). Same mechanism as ORDERS/019: the
    // view national_orders_with_derived (migration 054) aliases id → order_no,
    // because the facade keeps the raw `id` internal and a label mapped to "id"
    // came back null (7/9). DEPLOY ONLY AFTER 054 RAN: every national read goes
    // through the view, so a missing view breaks the whole national list.
    readView: "national_orders_with_derived",
    computed: {
      "Order No": "order_no"
    },
    reverseLinks: { "ORDER STOPS": { table: "order_stops", column: "national_order_id" } },
    fields: {
      Direction: "direction",
      // arrows here (North→South), verbatim (#9)
      Status: "status",
      Goods: "goods",
      Reference: "reference",
      Notes: "notes",
      Price: "price",
      "Partner Rate": "partner_rate",
      "Loading DateTime": "loading_datetime",
      "Delivery DateTime": "delivery_datetime",
      "Actual Delivery Date": "actual_delivery_date",
      "National Groupage": "national_groupage",
      "Is Partner Trip": "is_partner_trip",
      // ── Added 2026-07-29 (migration 0021), closing the 0016 lean-model gap ──
      // Verified against the live Airtable meta API, the same rule 0016 used.
      // 'Type' is the NATIONAL discriminator (Independent | Veroia Switch) that
      // the frontend actually keys off (orders_natl.js f['Type']==='Veroia
      // Switch'). It REPLACES the old 'Veroia Switch' -> veroia_switch entry,
      // which was a phantom copied from ORDERS: no such checkbox exists on
      // NATIONAL ORDERS, so nothing could ever have read or written it.
      Type: "type",
      Pallets: "pallets",
      "Temperature \xB0C": "temperature_c",
      "Pallet Exchange": "pallet_exchange",
      // The invoicing set. invoicing.js WRITES all three when invoicing a
      // national order ('Invoiced', 'Invoice Number', 'Invoice Date'); because
      // `fields` doubles as the write allowlist, they were silently dropped and
      // the invoice number never persisted. It also FILTERS on {Invoiced}=1,
      // which 422'd. Both halves of that bug close here.
      Invoiced: "invoiced",
      "Invoice Number": "invoice_number",
      "Invoice Date": "invoice_date",
      // «Αυτοπαράδοση» (owner 2/11/2026, migration 101) — as ORDERS; read from national_orders_with_derived,
      // which gains the column in 101: deploy ONLY AFTER 101 ran.
      "Self Delivery": "self_delivery",
      "Partner Truck Plates": "partner_truck_plates",
      "Groupage ID": "groupage_id",
      "Matched Order ID": "matched_order_id",
      "Ops Status": "ops_status",
      "Delivery Performance": "delivery_performance",
      "Ops Notes": "ops_notes",
      "Postponed To": "postponed_to",
      ETA: "eta",
      "Assigned At": "assigned_at",
      "CMR Photo Received": "cmr_photo_received",
      "Client Notified": "client_notified",
      "Docs Ready": "docs_ready",
      "Temp OK": "temp_ok",
      "Driver Notified": "driver_notified",
      "Second Card": "second_card",
      "Advance Paid": "advance_paid"
    },
    links: {
      Client: { column: "client_id", table: "clients" },
      Partner: { column: "partner_id", table: "partners" },
      Truck: { column: "truck_id", table: "trucks" },
      Trailer: { column: "trailer_id", table: "trailers" },
      Driver: { column: "driver_id", table: "drivers" },
      "Linked Order": { column: "source_order_id", table: "orders" },
      // source intl order
      "Pickup Location 1": { column: "pickup_location_1_id", table: "locations" },
      "Pickup Location 2": { column: "pickup_location_2_id", table: "locations" },
      "Pickup Location 3": { column: "pickup_location_3_id", table: "locations" },
      "Pickup Location 4": { column: "pickup_location_4_id", table: "locations" },
      "Pickup Location 5": { column: "pickup_location_5_id", table: "locations" },
      "Pickup Location 6": { column: "pickup_location_6_id", table: "locations" },
      "Pickup Location 7": { column: "pickup_location_7_id", table: "locations" },
      "Pickup Location 8": { column: "pickup_location_8_id", table: "locations" },
      "Pickup Location 9": { column: "pickup_location_9_id", table: "locations" },
      "Pickup Location 10": { column: "pickup_location_10_id", table: "locations" },
      "Delivery Location 1": { column: "delivery_location_1_id", table: "locations" },
      "Delivery Location 2": { column: "delivery_location_2_id", table: "locations" },
      "Delivery Location 3": { column: "delivery_location_3_id", table: "locations" },
      "Delivery Location 4": { column: "delivery_location_4_id", table: "locations" },
      "Delivery Location 5": { column: "delivery_location_5_id", table: "locations" },
      "Delivery Location 6": { column: "delivery_location_6_id", table: "locations" },
      "Delivery Location 7": { column: "delivery_location_7_id", table: "locations" },
      "Delivery Location 8": { column: "delivery_location_8_id", table: "locations" },
      "Delivery Location 9": { column: "delivery_location_9_id", table: "locations" },
      "Delivery Location 10": { column: "delivery_location_10_id", table: "locations" }
    }
  },
  // ══════════════════════════════════════════════════════════════════════════
  // ORDER STOPS: tblaeY5QOHAS1gyE8. Sync-chain child, the biggest operational
  // table (514 live rows). 5th wired table. A stop parents to EXACTLY ONE of
  // order / nat_order / nat_load (all three links wired, each an owned single
  // FK; the writer sets only the relevant one). No DELETE (stops are corrected
  // in place / soft-deleted, per RBAC).
  // ══════════════════════════════════════════════════════════════════════════
  tblaeY5QOHAS1gyE8: {
    name: "ORDER STOPS",
    pg: "order_stops",
    fields: {
      "Stop Label": "stop_label",
      "Stop Number": "stop_number",
      "Stop Type": "stop_type",
      // Loading|Unloading|Cross-dock
      DateTime: "datetime",
      Pallets: "pallets",
      Temperature: "temperature",
      Reference: "reference",
      Goods: "goods",
      Notes: "notes",
      "Pallet Sheet OK": "pallet_sheet_ok",
      "Pallets Loaded": "pallets_loaded",
      "Pallets Exchanged": "pallets_exchanged",
      // Per-stop execution facts (owner 26/8): the order-level Status was
      // claiming an event nobody confirmed per point. Declared by a human
      // (CHECK 'On Time'/'Delayed'), never computed from dates.
      "Completed At": "completed_at",
      "Completed By": "completed_by",
      Performance: "performance",
      // Why a stop was late and whose it was (migration 067, dispatcher
      // Pantelis / owner 9/10/2026). Deploy this Worker ONLY AFTER 067 ran:
      // before it, a save naming «Delay Reason» meets a missing column (500,
      // loud) and a read asking for it by fields[] fails the read. Daily Ops
      // writes reason + note together with Performance 'Delayed' in ONE PATCH
      // (the base refuses a reason on a stop that is not Delayed, and «other»
      // without a note: 23514 -> 500 with the constraint name in the log).
      "Delay Reason": "delay_reason",
      "Delay Note": "delay_note",
      // GENERATED by the base from the reason (us/client/consignee/borders/
      // external/other) — READ-ONLY, see readOnly below.
      "Delay Responsibility": "delay_responsibility",
      // 071 (F1 Interfaces, decision 27): «through Veroia» on an INTERNATIONAL
      // stop, CHECK order_stops_via_hub_intl. Since 111 (owner 8/11, the new
      // international form, F4b) it is the desk's choice per stop and an
      // input: NULL = follows the VS (every national-side stop), true =
      // through Veroia, false = direct; the bridge (074 plan_h_bridge_wanted)
      // reads it and never writes it. Deploy this Worker ONLY AFTER 111 ran:
      // before it the column is NOT NULL and the bridge overwrites the choice
      // (a write meeting a base without 111 is answered 422 111_missing).
      "Via Hub": "via_hub",
      // 113 (owner 15/11/2026, the groupage entered from the order form: the order is kept «ανά σημείο», per point,
      // not per order): the point's position inside its LOAD (all orders sharing one Group ID base), counted apart
      // among the load's loading points and among its delivery points. NULL = today's rule (the Group ID order list,
      // then Stop Number, then the date), so every old stop and every old screen keeps working unchanged.
      // Deploy this Worker ONLY AFTER 113 ran. Before it nothing that exists today breaks (a read without fields[]
      // selects *; no screen names the label yet), but a write naming «Load Seq» meets no column -> 422 113_missing,
      // and a read asking for it by fields[] fails the whole read - so the front end that writes it ships last.
      // Kept above the 111 hours: worker-guard-ifs.test.mjs rebuilds the 32e0ca75 shape from the text that closes
      // this map.
      "Load Seq": "load_seq",
      // 111 (owner 8/11: «μη υποχρεωτικό»): an optional window per stop, text
      // HH:MM (CHECK order_stops_time_*_fmt, as local_moves 060); empty = all
      // day, from > to = a night window. Without 111 the columns do not exist:
      // a write naming them is refused 422 111_missing, never a silent drop.
      "Time From": "time_from",
      "Time To": "time_to"
    },
    // Labels the base computes. Mapped in `fields` so every read path (select,
    // filter, sort, the PATCH answer the screen reads back) carries them with
    // no extra request; `fields` is also the write allow-list, so a write
    // naming one is REFUSED (400, named) by refuseReadOnly before any database
    // call — never dropped with a 200 (facade trap 1), never Postgres' generic
    // 428C9 -> 500. Not `computed`: that path drops the label silently when it
    // rides beside a writable one, and re-reads the row after every write of
    // the busiest table (shapeOneWithLinks).
    readOnly: ["Delay Responsibility"],
    links: {
      Location: { column: "location_id", table: "locations" },
      "Client at Stop": { column: "client_at_stop_id", table: "clients" },
      "Parent Order": { column: "order_id", table: "orders" },
      "Parent Nat Order": { column: "national_order_id", table: "national_orders" },
      "Parent Nat Load": { column: "national_load_id", table: "national_loads" }
    }
  },
  // ══════════════════════════════════════════════════════════════════════════
  // NATIONAL LOADS: tblVW42cZnfC47gTb. The single national planning surface
  // (37 live rows). 6th and LAST sync-chain table wired. POLYMORPHIC parent
  // (spec §6): a discriminator `Source Type` + two nullable owned FKs
  // (source_order_id when Direct/VS, source_cons_load_id when Groupage), guarded
  // by a CHECK (never both). Both are owned single FKs, so facade-links.js wires
  // them straight. `Client` is PLAIN TEXT on this base, NOT a link (spec §3.5),
  // so it maps as a scalar field, not a link. Deletable (RBAC has DELETE).
  // `Source Orders` (the raw id list) is kept as a scalar audit column.
  // ══════════════════════════════════════════════════════════════════════════
  tblVW42cZnfC47gTb: {
    name: "NATIONAL LOADS",
    pg: "national_loads",
    fields: {
      Name: "name",
      Direction: "direction",
      Status: "status",
      Goods: "goods",
      Client: "client",
      // ⚠ plain text on this base, NOT a link (spec §3.5)
      "Total Pallets": "total_pallets",
      "Temperature C": "temperature_c",
      "Loading DateTime": "loading_datetime",
      "Delivery DateTime": "delivery_datetime",
      // Ώρα ραντεβού ανά σκέλος (migration 2026-08-10_nl_appointments.sql, ήδη
      // εκτελεσμένο). Scalars text 'HH:MM', ΟΧΙ links — το ραντεβού είναι
      // απόφαση που κατέγραψε άνθρωπος, δεν εξάγεται από τα datetime.
      // Το βήμα «WORKER» εκείνου του migration έμεινε ημιτελές: το
      // weekly_natl.js ζητούσε τα labels από 10/8, ο facade δεν τα γνώριζε,
      // οπότε η ανάγνωση σιωπούσε και η εγγραφή γύριζε 400 «No writable
      // fields» (μετρημένο 3/9: 0 από 20 γραμμένα).
      "Loading Appointment": "loading_appointment",
      "Delivery Appointment": "delivery_appointment",
      "Actual Delivery Date": "actual_delivery_date",
      Reference: "reference",
      "Matched Load": "matched_load",
      "Is Partner Trip": "is_partner_trip",
      "Partner Truck Plates": "partner_truck_plates",
      "Partner Rate": "partner_rate",
      "Pallet Exchange": "pallet_exchange",
      Notes: "notes",
      "Source Type": "source_type",
      // discriminator, echoed verbatim (FKs are the truth)
      "Source Orders": "source_orders_raw"
      // raw id list, audit/repair scalar
    },
    // ── Airtable-name compatibility (found live 2026-07-28, Phase 4 scenario 1) ──
    // The frontend's VS sync writes `Source Record` (a plain STRING recid) and
    // filters `{Source Record}="recX"`. The schema replaced that convention with
    // the `Source Order` FK link, a label the frontend never uses, so writes
    // silently DROPPED the parentage and the filter 422'd, killing the sync.
    // `aliases` maps the label for writes + filters onto the raw scalar column
    // (deliberately NOT into reads: columnToLabel would otherwise emit one label
    // for two names). `linkAliases` additionally derives the REAL FK from the
    // same value, so integrity is kept, not bypassed: an unknown recid still
    // rejects the write (never a ghost parent).
    aliases: { "Source Record": "source_orders_raw" },
    linkAliases: { "Source Record": "Source Order" },
    reverseLinks: { "ORDER STOPS": { table: "order_stops", column: "national_load_id" } },
    links: {
      // Polymorphic parent: exactly one set (CHECK enforced). Both owned single FKs.
      "Source Order": { column: "source_order_id", table: "orders" },
      // Direct/VS
      // National order as source (spec national-load-source, owner 7/9/2026): a
      // plain national order could never link to its load before — the FK only
      // pointed at orders, so a real national order's load was unlinked.
      "Source National Order": { column: "source_national_order_id", table: "national_orders" },
      "Source Consolidated Load": { column: "source_cons_load_id", table: "consolidated_loads" },
      // Groupage
      Truck: { column: "truck_id", table: "trucks" },
      Trailer: { column: "trailer_id", table: "trailers" },
      Driver: { column: "driver_id", table: "drivers" },
      Partner: { column: "partner_id", table: "partners" },
      "Pickup Location 1": { column: "pickup_location_1_id", table: "locations" },
      "Pickup Location 2": { column: "pickup_location_2_id", table: "locations" },
      "Pickup Location 3": { column: "pickup_location_3_id", table: "locations" },
      "Pickup Location 4": { column: "pickup_location_4_id", table: "locations" },
      "Pickup Location 5": { column: "pickup_location_5_id", table: "locations" },
      "Pickup Location 6": { column: "pickup_location_6_id", table: "locations" },
      "Pickup Location 7": { column: "pickup_location_7_id", table: "locations" },
      "Pickup Location 8": { column: "pickup_location_8_id", table: "locations" },
      "Pickup Location 9": { column: "pickup_location_9_id", table: "locations" },
      "Pickup Location 10": { column: "pickup_location_10_id", table: "locations" },
      "Delivery Location 1": { column: "delivery_location_1_id", table: "locations" },
      "Delivery Location 2": { column: "delivery_location_2_id", table: "locations" },
      "Delivery Location 3": { column: "delivery_location_3_id", table: "locations" },
      "Delivery Location 4": { column: "delivery_location_4_id", table: "locations" },
      "Delivery Location 5": { column: "delivery_location_5_id", table: "locations" },
      "Delivery Location 6": { column: "delivery_location_6_id", table: "locations" },
      "Delivery Location 7": { column: "delivery_location_7_id", table: "locations" },
      "Delivery Location 8": { column: "delivery_location_8_id", table: "locations" },
      "Delivery Location 9": { column: "delivery_location_9_id", table: "locations" },
      "Delivery Location 10": { column: "delivery_location_10_id", table: "locations" }
    }
  },
  // ══════════════════════════════════════════════════════════════════════════
  // LOCAL MOVES: η ενότητα «ΤΟΠΙΚΑ ΔΡΟΜΟΛΟΓΙΑ» του Weekly National (SPEC Δ18).
  // Ο πίνακας υπάρχει από 10/8 (migration 2026-08-10_local_moves.sql) και το
  // modules/weekly_natl.js τον καλεί από τότε — ο facade όμως δεν τον γνώριζε
  // καθόλου, οπότε και οι 4 διαδρομές γύριζαν 404 «Table not available» και η
  // ενότητα έδειχνε μόνιμα «οι τοπικές κινήσεις δεν φορτώθηκαν».
  //
  // ⚠ ΤΟ ID ΕΙΝΑΙ ΣΚΕΤΟ 'local_moves', ΟΧΙ tblXXX. Έτσι το δηλώνει το
  // config.js:72 (`LOCAL_MOVES: 'local_moves'`) — ο πίνακας γεννήθηκε στην
  // εποχή του Postgres και δεν είχε ποτέ ταυτότητα Airtable να μιμηθεί.
  //
  // ΠΡΟΫΠΟΘΕΣΗ DEPLOY: το db/migrations/2026-09-03_fixes.sql πρέπει να έχει
  // τρέξει ΠΡΩΤΑ. Ο πίνακας δεν έχει σήμερα στήλη legacy_id, και ο facade
  // διαβάζει/γράφει ΚΑΘΕ μία εγγραφή με `legacy_id=eq.recXXX`. Χωρίς αυτήν
  // κάθε GET-one/PATCH/DELETE θα γυρίζει 500 από την PostgREST, και το POST
  // θα σκάει στο mintLegacyId(). Ο πίνακας έχει 0 γραμμές, άρα τίποτα δεν
  // χάνεται από τη σειρά — μόνο μην τα αντιστρέψεις.
  //
  // Τα ονόματα πεδίων είναι ΑΚΡΙΒΩΣ όσα στέλνει το weekly_natl.js
  // (_wnSaveLocal / _wnSaveCover / φίλτρο {Date} του _wnLoadAll).
  //
  // 060 (owner 4/10/2026, «οκ προχωρα με τις τοπικες παραδοσεις»): ο ίδιος
  // πίνακας κρατά και την τοπική παράδοση/φόρτωση διεθνούς παραγγελίας —
  // «Move Kind» = 'local' (θέλημα / Weekly National, όπως σήμερα) |
  // 'relay_delivery' | 'relay_loading' (με «Parent Order»). Οι κανόνες
  // (κατεύθυνση, VS, pre-order, σπασμένος γονέας, «όχι ο ίδιος ο διεθνής»,
  // ρυμούλκα, μέρα = μέρα της παραγγελίας) ζουν ΜΟΝΟ στη βάση (060)· οι
  // αρνήσεις της γυρίζουν ως ελληνικά 422 μέσω stockRuleError(). Date και
  // Status των relays τα παράγει η βάση — η οθόνη δεν τα στέλνει.
  // Ιστορικό οδηγού (κάθε οδηγού — OWNER-Q2 answered 5/10: καμία διάκριση
  // οδηγών, κάθε τοπική γράφει και γραμμή «ΤΟΠΙΚΟ» στη μισθοδοσία του από
  // trigger της βάσης): οι γραμμές αυτού του πίνακα ΕΙΝΑΙ το ιστορικό — μία
  // πηγή. Ανάγνωση ανά οδηγό:
  //   filterByFormula = FIND("<driver rec>", ARRAYJOIN({Driver}, ","))>0
  //   sort[0][field]=Date, sort[0][direction]=desc
  // (δουλεύει επειδή υπάρχει το links block: preResolveLinkTerms → driver_id).
  // ΠΡΟΫΠΟΘΕΣΗ DEPLOY: το 060 πρέπει να έχει τρέξει ΠΡΩΤΑ — χωρίς τη στήλη
  // move_kind κάθε εγγραφή ή fields[] με «Move Kind» σκάει στην PostgREST.
  // ══════════════════════════════════════════════════════════════════════════
  local_moves: {
    name: "LOCAL MOVES",
    pg: "local_moves",
    fields: {
      Date: "move_date",
      Sequence: "sequence",
      Description: "description",
      Pallets: "pallets",
      "Time From": "time_from",
      "Time To": "time_to",
      Status: "status",
      Notes: "notes",
      // 060: written on POST only — the DB refuses a later change of kind or
      // parent (delete and re-add). Always present on read (NOT NULL DEFAULT
      // 'local'), so Weekly National can keep only its own 'local' rows.
      "Move Kind": "move_kind"
    },
    // v5 rows (071: move_kind 'nat_loading' ⟺ rt_stop_id set, CHECK local_moves_nat_loading) belong to /plan/*:
    // plan_local_loading checks payroll_locked, writes the notices and the audit. A facade PATCH / DELETE of
    // one would skip all three, so it is refused (422, nothing written; review of PR #90, finding 2). The kind is
    // fixed for life (060 kind_locked) and rt_stop_id is not a facade field, so the row read before the write
    // decides for good. A facade POST cannot make one: without rt_stop_id 071's CHECK refuses it.
    planOwned: (row) => row.move_kind === "nat_loading" || row.rt_stop_id != null,
    links: {
      Driver: { column: "driver_id", table: "drivers" },
      Truck: { column: "truck_id", table: "trucks" },
      Trailer: { column: "trailer_id", table: "trailers" },
      Partner: { column: "partner_id", table: "partners" },
      "From Location": { column: "from_location_id", table: "locations" },
      "To Location": { column: "to_location_id", table: "locations" },
      // Οι δύο γονείς (CHECK local_moves_one_parent: ποτέ και οι δύο).
      // Και οι δύο NULL = αυτοτελής τοπική κίνηση.
      "Parent Nat Load": { column: "parent_nat_load_id", table: "national_loads" },
      "Parent Order": { column: "parent_order_id", table: "orders" }
    }
  },
  // ══════════════════════════════════════════════════════════════════════════
  // PARTNER ASSIGNMENTS: tblUhgqnmiam5MGNK. Wave 4 (commercial), schema 0018.
  // 28 live rows. The subcontracting record: what we pay a partner for an order,
  // and the margin against what the client pays.
  //
  // READ-ONLY DERIVED FIELDS: 'Client Revenue' (lookup of ORDERS.Net Price),
  // 'Gross Profit' and 'Margin Percent' (formulas) are NOT columns, they are
  // served by the `partner_assignments_computed` view (0018), which reproduces
  // Airtable's arithmetic including its blank-as-zero behaviour (verified 28/28
  // against live values). `readView` tells the facade to SELECT from the view
  // while writes still target the base table, so the frontend keeps seeing the
  // computed fields without them ever being writable.
  //
  // Links: only Partner + Order are wired. 'TRIPS 2'/'TRIPS 3' (-> unmigrated
  // TRIPS) and 'Nat Load' are empty in all 28 rows; their columns exist in 0018
  // but stay unwired until TRIPS migrates (see the migration header).
  // ══════════════════════════════════════════════════════════════════════════
  // SCAN TRAINING (10/8): κοινά few-shot παραδείγματα του AI scan — οι
  // διορθώσεις κάθε dispatcher διδάσκουν τα σκαν όλων. Πίνακας scan_examples.
  tblScanTraining000: {
    name: "SCAN TRAINING",
    pg: "scan_examples",
    fields: {
      "Doc Type": "doc_type",
      "Client ID": "client_id",
      Corrected: "corrected",
      "Created At": "created_at"
    }
  },
  tblUhgqnmiam5MGNK: {
    name: "PARTNER ASSIGNMENTS",
    pg: "partner_assignments",
    readView: "partner_assignments_computed",
    fields: {
      Id: "airtable_seq",
      // Airtable autoNumber, round-tripped verbatim
      "Partner Rate": "partner_rate",
      "Assignment Date": "assignment_date",
      Status: "status",
      // Pending|Confirmed|Completed|Cancelled|Assigned
      "Payment Terms": "payment_terms",
      Notes: "notes",
      TRIPS: "trips_text"
      // stray singleLineText, empty (0018 FLAG 2)
    },
    // Derived, read-only: served from readView, never accepted on write.
    computed: {
      "Client Revenue": "client_revenue",
      "Gross Profit": "gross_profit",
      "Margin Percent": "margin_percent"
    },
    // P&L labels: returned only to PL_READERS (see cfgForRole). Owner lock
    // 23/8: «dispatcher δεν βλέπει P&L». Until 4/10/2026 every dispatcher read
    // of this table carried all three (ledger A7, Sotiris report SA-11).
    plOnly: ["Client Revenue", "Gross Profit", "Margin Percent"],
    links: {
      Partner: { column: "partner_id", table: "partners" },
      Order: { column: "order_id", table: "orders" },
      // 13/9 (Sotiris go-live audit): the column existed, the link did not —
      // every national partner assignment (Weekly National popover, pa-helpers
      // «Nat Load») was written WITHOUT its load (silent drop, trap #1) and
      // every lookup by it returned 422 (deleteNatlOrder 9/9 12:26).
      "Nat Load": { column: "national_load_id", table: "national_loads" }
    }
  },
  // Fuel receipts facade (tblxRFsMeVhlLrBjF → pg "fuel") removed 13/9/2026:
  // migration 030 dropped the `fuel` table (fuel-collection-program spec
  // §2.Α, owner decision §0.2) — the block had 0 live rows and pointed at a
  // relation that no longer exists, so leaving it would 404/500 on first use
  // instead of failing loud at review time (CLAUDE.md «ο νεκρός κώδικας λέει
  // ψέματα»). Fuel lines now live in ct_cost_lines (category fuel/reefer_fuel,
  // handleCosts POST/PATCH /costs/lines) — see ct_v_fuel for the read shape.
  // ══════════════════════════════════════════════════════════════════════════
  // ORDER DOCUMENTS (scan round 3, 28/9/2026): scanned/uploaded files attached
  // to an order (CMR, invoice, photo…). READ-ONLY through this generic facade —
  // GET only (see PERMISSIONS below: every role gets `order_documents: ["GET"]`,
  // including owner, which otherwise would write through its "*" wildcard —
  // trap #3). Writes go through the dedicated /docs/upload endpoint, which
  // streams the body into R2 (env.ORDER_DOCS) and mints legacy_id itself
  // (facadeMatch still reaches handleFacadeCreate/Update/Delete for this
  // table because it IS in TABLES — `can()` denies every one of those methods
  // for every role, so the router's 403 does the blocking, not a 404).
  // A row without an R2 object would be a lie in the DB (principle 1) — no
  // facade write path may ever produce one.
  tblOrderDocuments: {
    name: "ORDER DOCUMENTS",
    pg: "order_documents",
    fields: {
      SHA256: "sha256",
      Filename: "filename",
      Mime: "mime",
      Size: "size",
      Source: "source",
      "Uploaded By": "uploaded_by",
      Created: "created_at"
    },
    links: {
      Order: { column: "order_id", table: "orders" }
    }
  },
  // ══════════════════════════════════════════════════════════════════════════
  // STOCK LOTS (migration 057, owner decisions 3–4/10/2026): a lot = goods a
  // client sends to a warehouse in ONE order (the «source»), later drawn out
  // as pieces — ordinary ORDERS rows carrying «Stock Lot». Price, invoice and
  // the warehouse partner's assignment stay on the source order; the lot row
  // itself holds only the link and the close.
  //
  // Same view-read / base-write split as PARTNER ASSIGNMENTS: GET reads
  // `stock_v_lots` (stock, drawn, remaining, complete… computed by the DB from
  // the live pieces, never stored, so they cannot drift — αρχή 3), every write
  // targets `stock_lots`. Exactly two things are writable:
  //   - `Order` on POST = «mark this order as a lot»;
  //   - `Closed Note` on PATCH = «Κλείσιμο υπολοίπου» with its reason — the
  //     DB stamps closed_at itself (a client-sent time is ignored), so
  //     «Closed At» is computed, read-only here.
  // Every rule (one destination = the warehouse — any live location, owner
  // 4/10; no unmark with pieces or after invoicing, close only when intake and all pieces are delivered,
  // never re-link) lives in 057's stock_guard_lots trigger + CHECKs; the
  // refusals come back as Greek 422s through stockRuleError().
  //
  // NO MONEY HERE, deliberately: dispatchers read this facade, and the lot
  // price, the warehouse cost and the per-RT allocation (Ε1) are owner P&L.
  // They are served only by GET /costs/stock-lots, and the lot's warehouse
  // charge is written only by PATCH /costs/stock-lots/<rec> (COSTS_PERMS:
  // owner only). Do not add a price/rate/revenue/charge label to this block
  // (stock-lots.test.mjs fails if one appears).
  //
  // Φ1 links only international sources (`Order`). The DB already accepts a
  // national source (nat_order_id); its «National Order» link arrives in Φ3
  // with the NATIONAL ORDERS labels — born closed until a screen needs it.
  // «Client Rec» / «Warehouse Rec» are plain rec strings, not link arrays:
  // the view has already joined clients/locations, so no second lookup.
  // Roles: owner via "*"; management GET; accountant GET+PATCH (close);
  // dispatcher GET/POST/PATCH/DELETE; warehouse none (no wildcard → 403).
  // ══════════════════════════════════════════════════════════════════════════
  tblStockLots: {
    name: "STOCK LOTS",
    pg: "stock_lots",
    readView: "stock_v_lots",
    fields: { "Closed Note": "closed_note" },
    links: { Order: { column: "order_id", table: "orders" } },
    computed: {
      "Lot No": "lot_no", "Source Kind": "source_kind", Reference: "reference", "Source Notes": "source_notes",
      "Client Rec": "client_rec", "Client Name": "client_name",
      "Warehouse Rec": "warehouse_rec", "Warehouse Name": "warehouse_name", "Warehouse City": "warehouse_city",
      "Warehouse Country": "warehouse_country",
      "Intake Status": "intake_status", "Intake Delivered": "intake_delivered", "Received On": "received_on",
      "Ops Status": "ops_status",
      "Stock Pallets": "stock_pallets", "Drawn Pallets": "drawn_pallets", "Remaining Pallets": "remaining_pallets",
      "Delivered Pallets": "delivered_pallets", "Written Off Pallets": "written_off_pallets",
      Pieces: "pieces", "Pieces Delivered": "pieces_delivered", "Pieces Without Truck": "pieces_without_truck",
      // «Pieces Moving» (round 1, 4/10): pieces In Transit/Delivered with a past
      // loading day — the ONE definition of «κομμάτια κινούνται χωρίς παραλαβή»
      // that the Weekly chip and the auditor's S-06 both read (057 stock_v_lots).
      "Pieces Moving": "pieces_moving",
      "Last Piece Delivered": "last_piece_delivered", "Closed At": "closed_at",
      Complete: "complete", "Completed On": "completed_on", Invoiced: "invoiced"
    }
  },
  // DRIVER AVAILABILITY (120, owner 4/12/2026, the driver queue of the Weekly International): the dispatcher's manual
  // value for a driver in a TMS week, a day OR a short text, never both (the DB CHECK refuses both / neither / >60).
  // "Week Start" = the week's Saturday (DB CHECK), one live row per driver and week (unique index → a second POST
  // fails, never a silent duplicate). "Updated At" is computed: the DB trigger stamps it, the browser's clock cannot.
  // Roles: explicit rows below (owner via "*"); accountant reads via "*": GET; warehouse none (no wildcard → 403).
  tblDriverAvail: {
    name: "DRIVER AVAILABILITY",
    pg: "driver_availability",
    fields: {
      "Week Start": "week_start",
      "Available On": "available_on",
      "Status Text": "status_text",
      "Updated By": "updated_by",
      // «Επαναφορά στον υπολογισμό» is a SOFT delete through PATCH (coordinator 5/12): DELETE stays narrow by owner
      // decision (23/8), so no role gets it here. Every facade read filters deleted_at IS NULL, so a stamped row leaves
      // GET at once; the partial unique index (WHERE deleted_at IS NULL) lets a new value for the same driver and week
      // be saved after it; the row keeps its old value, so the one-value CHECK still holds. First facade label on
      // deleted_at: a PATCH can also write null and bring a row back - that is a value the dispatcher already owns.
      "Deleted At": "deleted_at"
    },
    links: { Driver: { column: "driver_id", table: "drivers" } },
    computed: { "Updated At": "updated_at" },
    // Who changed it and when it was reset come from the Worker, never the browser (Dimitris's question 5/12/2026,
    // ops T245): «Updated By» = the token's name on every POST and PATCH, whatever the request sent; «Deleted At» =
    // the server's time when the request sets it, and null passes through so «bring back» still works. The real
    // actor was already in audit_log (caller.sub); this makes the panel's «άλλαξε από» line agree with it.
    serverStamps: { actor: "updated_by", now: ["deleted_at"] }
  }
};
function tableConfig(tableId) {
  return TABLES[tableId] || null;
}
__name(tableConfig, "tableConfig");
// P&L REDACTION BY ROLE (4/10/2026, ledger A7 / Sotiris report SA-11).
// Owner lock 23/8: «Dispatcher δεν βλέπει P&L — περιθώρια, κέρδη, κόστη».
// The facade had no per-field filter, so the dispatcher's table grant on
// partner_assignments (needed to set Partner Rate) also served Client
// Revenue / Gross Profit / Margin Percent on every read. Revoking the table
// would break assignment, so the P&L labels are removed from the table
// config for every role NOT listed here: the label never reaches the select,
// the filter (-> 422) or the computed re-read after a write, and
// toAirtableRecord only emits mapped columns, so `select=*` on the view
// cannot leak it. A write naming one is dropped and logged, as before.
// Allow-list, not deny-list (principle 5): a new role starts WITHOUT P&L.
// The list mirrors the front end's costs != 'none' (config.js PERMS) — the
// same gate orders_week_view.js uses to hide «Client Revenue».
var PL_READERS = ["owner", "management", "accountant"];
function cfgForRole(cfg, role) {
  if (!cfg || !cfg.plOnly || PL_READERS.includes(role)) return cfg;
  const strip = (map) => {
    if (!map) return map;
    const out = { ...map };
    for (const label of cfg.plOnly) delete out[label];
    return Object.keys(out).length ? out : void 0;
  };
  return { ...cfg, fields: strip(cfg.fields) || {}, computed: strip(cfg.computed), aliases: strip(cfg.aliases), plRedacted: cfg.plOnly };
}
__name(cfgForRole, "cfgForRole");
function columnToLabel(cfg) {
  const out = {};
  for (const [label, column] of Object.entries(cfg.fields)) {
    out[column] = label;
  }
  for (const [label, column] of Object.entries(cfg.computed || {})) {
    out[column] = label;
  }
  return out;
}
__name(columnToLabel, "columnToLabel");
function readRelation(cfg) {
  return cfg.readView || cfg.pg;
}
__name(readRelation, "readRelation");
function fieldsToColumns(cfg, fields) {
  const row = {};
  if (!fields || typeof fields !== "object") return row;
  for (const [label, value] of Object.entries(fields)) {
    const column = cfg.fields[label] || (cfg.aliases || {})[label];
    if (column) row[column] = value;
  }
  return row;
}
__name(fieldsToColumns, "fieldsToColumns");
function filterFieldMap(cfg) {
  return { ...cfg.fields, ...cfg.computed || {}, ...cfg.aliases || {} };
}
__name(filterFieldMap, "filterFieldMap");

// src/lib/formula-translate.js
var UnsupportedFilter = class extends Error {
  static {
    __name(this, "UnsupportedFilter");
  }
  constructor(message) {
    super(message);
    this.name = "UnsupportedFilter";
  }
};
function translateTerm(term, labelToColumn) {
  const t = term.trim();
  let m = t.match(/^\{([^}]+)\}\s*=\s*(-?\d+(?:\.\d+)?)$/);
  if (m) {
    const col = resolveColumn(m[1], labelToColumn);
    return { column: col, expr: `eq.${m[2]}` };
  }
  m = t.match(/^\{([^}]+)\}\s*!=\s*BLANK\(\)$/i);
  if (m) {
    const col = resolveColumn(m[1], labelToColumn);
    return { column: col, expr: "not.is.null" };
  }
  m = t.match(/^\{([^}]+)\}\s*!=\s*(["'])\2$/);
  if (m) {
    const col = resolveColumn(m[1], labelToColumn);
    return { column: col, expr: "not.is.null" };
  }
  m = t.match(/^\{([^}]+)\}\s*!=\s*(["'])(.+)\2$/);
  if (m) {
    const col = resolveColumn(m[1], labelToColumn);
    if (/[(),]/.test(m[3])) {
      throw new Error(`Unsupported value in != filter: ${m[3]}`);
    }
    return { nested: `or(${col}.neq.${m[3]},${col}.is.null)` };
  }
  m = t.match(/^\{([^}]+)\}\s*=\s*BLANK\(\)$/i);
  if (m) {
    const col = resolveColumn(m[1], labelToColumn);
    return { column: col, expr: "is.null" };
  }
  m = t.match(/^LOWER\(\s*TRIM\(\s*\{([^}]+)\}\s*\)\s*\)\s*=\s*(["'])(.*)\2$/i);
  if (m) {
    const col = resolveColumn(m[1], labelToColumn);
    if (m[3] === "") return { column: col, expr: "is.null" };
    const v = m[3].replace(/[*%]/g, "");
    return { column: col, expr: `ilike.${v}` };
  }
  m = t.match(/^\{([^}]+)\}\s*=\s*(["'])(.*)\2$/);
  if (m) {
    const col = resolveColumn(m[1], labelToColumn);
    if (m[3] === "") return { column: col, expr: "is.null" };
    return { column: col, expr: `eq.${m[3]}` };
  }
  m = t.match(/^IS_SAME\(\s*\{([^}]+)\}\s*,\s*(["'])(.*)\2\s*,\s*(["'])day\4\s*\)$/i);
  if (m) {
    const col = resolveColumn(m[1], labelToColumn);
    return { column: col, expr: `eq.${m[3].slice(0, 10)}` };
  }
  m = t.match(/^SEARCH\(\s*LOWER\(\s*(["'])(.*)\1\s*\)\s*,\s*LOWER\(\s*\{([^}]+)\}\s*\)\s*\)$/i);
  if (m) {
    const col = resolveColumn(m[3], labelToColumn);
    const q = m[2].replace(/[*%]/g, "");
    return { column: col, expr: `ilike.*${q}*` };
  }
  m = t.match(/^IS_AFTER\(\s*\{([^}]+)\}\s*,\s*(?:(["'])(.*)\2|TODAY\(\))\s*\)$/i);
  if (m) {
    const col = resolveColumn(m[1], labelToColumn);
    return { column: col, expr: `gt.${m[3] !== void 0 ? normaliseDate(m[3]) : todayUtc()}` };
  }
  m = t.match(/^IS_BEFORE\(\s*\{([^}]+)\}\s*,\s*(?:(["'])(.*)\2|TODAY\(\))\s*\)$/i);
  if (m) {
    const col = resolveColumn(m[1], labelToColumn);
    return { column: col, expr: `lt.${m[3] !== void 0 ? normaliseDate(m[3]) : todayUtc()}` };
  }
  m = t.match(/^RECORD_ID\(\)\s*=\s*(["'])(.*)\1$/i);
  if (m) {
    return { column: "legacy_id", expr: `eq.${m[2]}` };
  }
  throw new UnsupportedFilter(`Unsupported filter term: ${t.slice(0, 80)}`);
}
__name(translateTerm, "translateTerm");
function resolveColumn(label, labelToColumn) {
  const l = label.trim();
  if (l.startsWith("__col:")) return l.slice(6);
  const col = labelToColumn[l];
  if (!col) throw new UnsupportedFilter(`Unknown field in filter: ${label}`);
  return col;
}
__name(resolveColumn, "resolveColumn");
function normaliseDate(v) {
  return v;
}
__name(normaliseDate, "normaliseDate");
function todayUtc() {
  return (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
}
__name(todayUtc, "todayUtc");
function splitArgs(inner) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let buf = "";
  for (const ch of inner) {
    if (quote) {
      if (ch === quote) quote = null;
      buf += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
    } else if (ch === "(") {
      depth++;
      buf += ch;
    } else if (ch === ")") {
      depth--;
      buf += ch;
    } else if (ch === "," && depth === 0) {
      parts.push(buf);
      buf = "";
    } else {
      buf += ch;
    }
  }
  if (buf.trim()) parts.push(buf);
  return parts;
}
__name(splitArgs, "splitArgs");
function orTerm(term, labelToColumn) {
  const t = term.trim();
  const m = t.match(/^AND\((.*)\)$/is);
  if (m) {
    const inner = splitArgs(m[1]).map((sub) => {
      const r2 = translateTerm(sub, labelToColumn);
      return r2.nested ? r2.nested : `${r2.column}.${r2.expr}`;
    });
    return `and(${inner.join(",")})`;
  }
  const r = translateTerm(t, labelToColumn);
  return r.nested ? r.nested : `${r.column}.${r.expr}`;
}
__name(orTerm, "orTerm");
function applyFilter(formula, labelToColumn, params) {
  const f = (formula || "").trim();
  if (!f) return;
  let m = f.match(/^AND\((.*)\)$/is);
  if (m) {
    for (const term of splitArgs(m[1])) {
      const t = term.trim();
      const inner = t.match(/^OR\((.*)\)$/is);
      if (inner) {
        const ors = splitArgs(inner[1]).map((sub) => orTerm(sub, labelToColumn));
        params.append("or", `(${ors.join(",")})`);
        continue;
      }
      const r2 = translateTerm(t, labelToColumn);
      if (r2.nested) {
        params.append("or", r2.nested.replace(/^or\((.*)\)$/s, "($1)"));
        continue;
      }
      params.append(r2.column, r2.expr);
    }
    return;
  }
  m = f.match(/^OR\((.*)\)$/is);
  if (m) {
    const ors = splitArgs(m[1]).map((term) => orTerm(term, labelToColumn));
    params.append("or", `(${ors.join(",")})`);
    return;
  }
  const r = translateTerm(f, labelToColumn);
  if (r.nested) {
    params.append("or", r.nested.replace(/^or\((.*)\)$/s, "($1)"));
    return;
  }
  params.append(r.column, r.expr);
}
__name(applyFilter, "applyFilter");
// `{__col:<column>}` is internal syntax: preResolveLinkTerms emits it for link
// terms it has already resolved. A client formula must name fields by label
// only (labels are what the per-role table config controls), so the internal
// form is not accepted from clients (4/10/2026). Checked on the raw client
// formula, BEFORE preResolveLinkTerms adds its own terms.
function assertClientFormula(formula) {
  if (/__col/i.test(formula || "")) {
    throw new UnsupportedFilter("Internal filter syntax is not accepted from clients");
  }
}
__name(assertClientFormula, "assertClientFormula");

// src/lib/facade-links.js
async function resolveIdsToLegacy(env, dbSelectRaw2, parentTable, ids) {
  const out = /* @__PURE__ */ new Map();
  const distinct = [...new Set(ids.filter((v) => v != null))];
  if (distinct.length === 0) return out;
  const params = new URLSearchParams();
  params.set("select", "id,legacy_id");
  params.set("id", `in.(${distinct.join(",")})`);
  const { rows } = await dbSelectRaw2(env, parentTable, params);
  for (const r of rows) out.set(r.id, r.legacy_id);
  return out;
}
__name(resolveIdsToLegacy, "resolveIdsToLegacy");
async function resolveLegacyToIds(env, dbSelectRaw2, parentTable, legacyIds) {
  const out = /* @__PURE__ */ new Map();
  const distinct = [...new Set(legacyIds.filter((v) => v != null && v !== ""))];
  if (distinct.length === 0) return out;
  const params = new URLSearchParams();
  params.set("select", "id,legacy_id");
  const quoted = distinct.map((v) => `"${String(v).replace(/"/g, "")}"`).join(",");
  params.set("legacy_id", `in.(${quoted})`);
  const { rows } = await dbSelectRaw2(env, parentTable, params);
  for (const r of rows) out.set(r.legacy_id, r.id);
  return out;
}
__name(resolveLegacyToIds, "resolveLegacyToIds");
async function resolveLinksOnRead(env, dbSelectRaw2, rows, linksCfg) {
  const perRow = /* @__PURE__ */ new Map();
  if (!linksCfg || rows.length === 0) return perRow;
  const byTable = /* @__PURE__ */ new Map();
  for (const { column, table } of Object.values(linksCfg)) {
    if (!byTable.has(table)) byTable.set(table, /* @__PURE__ */ new Set());
    const set = byTable.get(table);
    for (const row of rows) {
      const v = row[column];
      if (v != null) set.add(v);
    }
  }
  const resolved = /* @__PURE__ */ new Map();
  for (const [table, idSet] of byTable) {
    resolved.set(table, await resolveIdsToLegacy(env, dbSelectRaw2, table, [...idSet]));
  }
  for (const row of rows) {
    const fields = {};
    for (const [label, { column, table }] of Object.entries(linksCfg)) {
      const id = row[column];
      if (id == null) continue;
      const legacy = resolved.get(table)?.get(id);
      if (legacy) fields[label] = [legacy];
    }
    if (Object.keys(fields).length) perRow.set(row, fields);
  }
  return perRow;
}
__name(resolveLinksOnRead, "resolveLinksOnRead");
async function resolveLinksOnWrite(env, dbSelectRaw2, fields, linksCfg) {
  const fkColumns = {};
  const unknownLinks = [];
  if (!linksCfg || !fields) return { fkColumns, unknownLinks };
  const byTable = /* @__PURE__ */ new Map();
  const present = [];
  for (const [label, { column, table }] of Object.entries(linksCfg)) {
    if (!(label in fields)) continue;
    const val = fields[label];
    const recid = Array.isArray(val) ? val[0] ?? null : val || null;
    present.push({ label, column, table, recid });
    if (recid) {
      if (!byTable.has(table)) byTable.set(table, /* @__PURE__ */ new Set());
      byTable.get(table).add(recid);
    }
  }
  const resolved = /* @__PURE__ */ new Map();
  for (const [table, set] of byTable) {
    resolved.set(table, await resolveLegacyToIds(env, dbSelectRaw2, table, [...set]));
  }
  for (const { label, column, table, recid } of present) {
    if (recid == null) {
      fkColumns[column] = null;
      continue;
    }
    const id = resolved.get(table)?.get(recid);
    if (id == null) {
      unknownLinks.push({ label, recid });
    } else {
      fkColumns[column] = id;
    }
  }
  return { fkColumns, unknownLinks };
}
__name(resolveLinksOnWrite, "resolveLinksOnWrite");
async function resolveReverseLinksOnRead(env, dbSelectRaw2, rows, reverseCfg) {
  const byRow = /* @__PURE__ */ new Map();
  const ids = rows.map((r) => r.id).filter((v) => v != null);
  if (!ids.length) return byRow;
  for (const [label, spec] of Object.entries(reverseCfg)) {
    const params = new URLSearchParams();
    params.set("select", `legacy_id,${spec.column}`);
    params.set(spec.column, `in.(${ids.join(",")})`);
    params.set("deleted_at", "is.null");
    const { rows: children } = await dbSelectRaw2(env, spec.table, params);
    const byParent = /* @__PURE__ */ new Map();
    for (const c of children) {
      if (!c.legacy_id) continue;
      const list = byParent.get(c[spec.column]) || [];
      list.push(c.legacy_id);
      byParent.set(c[spec.column], list);
    }
    for (const row of rows) {
      const list = byParent.get(row.id);
      if (!list) continue;
      const extra = byRow.get(row) || {};
      extra[label] = list;
      byRow.set(row, extra);
    }
  }
  return byRow;
}
__name(resolveReverseLinksOnRead, "resolveReverseLinksOnRead");

// src/routes/facade.js
var MAX_PAGE = 100;
function mintLegacyId() {
  const alphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let s = "rec";
  for (let i = 0; i < 14; i++) s += alphabet[Math.floor(Math.random() * alphabet.length)];
  return s;
}
__name(mintLegacyId, "mintLegacyId");
function toAirtableRecord(row, colToLabel) {
  const fields = {};
  for (const [col, label] of Object.entries(colToLabel)) {
    if (row[col] !== void 0 && row[col] !== null) {
      fields[label] = row[col];
    }
  }
  return { id: row.legacy_id, fields };
}
__name(toAirtableRecord, "toAirtableRecord");
async function handleFacadeGet(request, tableId, origin, env, ctx) {
  const caller = await getCaller(request, env);
  if (!caller) return jsonError("Unauthorized", 401, origin, env);
  const cfg = cfgForRole(tableConfig(tableId), caller.role);
  if (!cfg) {
    return jsonError("Table not available on this backend", 404, origin, env);
  }
  if (!can(caller.role, cfg.pg, "GET")) {
    return jsonError("Forbidden", 403, origin, env);
  }
  const url = new URL(request.url);
  const q = url.searchParams;
  const params = new URLSearchParams();
  params.set("deleted_at", "is.null");
  const requestedLabels = q.getAll("fields[]");
  if (requestedLabels.length) {
    const cols = ["legacy_id"];
    if (cfg.links || cfg.reverseLinks) cols.push("id");
    // reverseLinks labels are NOT unknown: they are resolved for every GET
    // further down regardless of fields[], so requesting them still works.
    const unknownRead = [];
    for (const label of requestedLabels) {
      const col = cfg.fields[label] || (cfg.computed || {})[label];
      if (col) cols.push(col);
      else if (cfg.links && cfg.links[label]) cols.push(cfg.links[label].column);
      // A redacted P&L label is known, just not this role's — not an
      // unknown-field event (entity.js partner stats requests two of them).
      else if (!(cfg.reverseLinks && cfg.reverseLinks[label]) && !(cfg.plRedacted || []).includes(label)) unknownRead.push(label);
    }
    if (unknownRead.length) {
      logUnknownFields(env, ctx, {
        table: cfg.pg,
        kind: "read",
        method: "GET",
        role: caller.role,
        actor: caller.sub,
        path: url.pathname
      }, unknownRead);
    }
    params.set("select", cols.join(","));
  } else {
    params.set("select", "*");
  }
  let formula = q.get("filterByFormula");
  if (formula) {
    try {
      assertClientFormula(formula);
      formula = await preResolveLinkTerms(formula, cfg, env);
      applyFilter(formula, filterFieldMap(cfg), params);
    } catch (e) {
      if (e instanceof UnsupportedFilter) {
        console.warn(`[facade] unsupported filter on ${cfg.name}: ${e.message}`);
        // The 422 is the only loud path, but frontends catch it and fall back
        // silently (daily_ops dayFOld) — so it gets recorded too. If the
        // message is not the unknown-field shape, log the raw reason: an
        // unsupported grammar term is equally a frontend-map mismatch.
        const m = /^Unknown field in filter: (.+)$/.exec(e.message);
        logUnknownFields(env, ctx, {
          table: cfg.pg,
          kind: "filter",
          method: "GET",
          role: caller.role,
          actor: caller.sub,
          path: url.pathname
        }, [m ? m[1] : e.message.slice(0, 200)]);
        return jsonError("Unsupported query for this table", 422, origin, env);
      }
      throw e;
    }
  }
  const orderParts = [];
  const unknownSort = [];
  for (let i = 0; q.has(`sort[${i}][field]`); i++) {
    const label = q.get(`sort[${i}][field]`);
    const dir = q.get(`sort[${i}][direction]`) === "desc" ? "desc" : "asc";
    const col = cfg.fields[label];
    if (col) orderParts.push(`${col}.${dir}`);
    else unknownSort.push(label);
  }
  if (unknownSort.length) {
    logUnknownFields(env, ctx, {
      table: cfg.pg,
      kind: "sort",
      method: "GET",
      role: caller.role,
      actor: caller.sub,
      path: url.pathname
    }, unknownSort);
  }
  // Deterministic paging (29/9/2026): limit/offset over an unordered (or
  // tie-ordered) relation lets Postgres return a different row order per page,
  // so rows were DUPLICATED across pages and others silently MISSING (measured:
  // 228 rows over 3 pages -> 23 duplicates, 23 missing). id is unique on every
  // facade relation, so it is always the last tiebreaker.
  orderParts.push("id.asc");
  params.set("order", orderParts.join(","));
  const pageSize = Math.min(parseInt(q.get("pageSize"), 10) || MAX_PAGE, MAX_PAGE);
  const startOffset = parseInt(q.get("offset"), 10) || 0;
  params.set("limit", String(pageSize + 1));
  params.set("offset", String(startOffset));
  let rows;
  try {
    ({ rows } = await dbSelectRaw(env, readRelation(cfg), params));
  } catch (e) {
    console.error(`GET facade ${cfg.name}`, e.message);
    return jsonError("Failed to load data", 500, origin, env);
  }
  let nextOffset = null;
  if (rows.length > pageSize) {
    rows = rows.slice(0, pageSize);
    nextOffset = String(startOffset + pageSize);
  }
  const colToLabel = columnToLabel(cfg);
  const records = rows.map((r) => toAirtableRecord(r, colToLabel));
  if (cfg.links) {
    try {
      const linkFieldsByRow = await resolveLinksOnRead(env, dbSelectRaw, rows, cfg.links);
      rows.forEach((row, i) => {
        const extra = linkFieldsByRow.get(row);
        if (extra) Object.assign(records[i].fields, extra);
      });
    } catch (e) {
      console.error(`GET facade ${cfg.name} link-resolve`, e.message);
      return jsonError("Failed to load data", 500, origin, env);
    }
  }
  if (cfg.reverseLinks) {
    try {
      const revByRow = await resolveReverseLinksOnRead(env, dbSelectRaw, rows, cfg.reverseLinks);
      rows.forEach((row, i) => {
        const extra = revByRow.get(row);
        if (extra) Object.assign(records[i].fields, extra);
      });
    } catch (e) {
      console.error(`GET facade ${cfg.name} reverse-link-resolve`, e.message);
      return jsonError("Failed to load data", 500, origin, env);
    }
  }
  const payload = { records };
  if (nextOffset) payload.offset = nextOffset;
  return jsonOk(payload, origin, env);
}
__name(handleFacadeGet, "handleFacadeGet");
async function preResolveLinkTerms(formula, cfg, env) {
  if (!cfg.links) return formula;
  let out = formula.replace(
    /COUNTA\(\s*\{([^}]+)\}\s*\)\s*>\s*0/gi,
    (m, label) => cfg.links[label.trim()] ? `{__col:${cfg.links[label.trim()].column}}!=BLANK()` : m
  );
  out = out.replace(
    /\{([^}]+)\}\s*(!?=)\s*(?:BLANK\(\)|''|"")/gi,
    (m, label, op) => cfg.links[label.trim()] ? `{__col:${cfg.links[label.trim()].column}}${op}BLANK()` : m
  );
  const findRe = /FIND\(\s*"(rec[A-Za-z0-9]+)"\s*,\s*ARRAYJOIN\(\s*\{([^}]+)\}\s*(?:,\s*"[^"]*"\s*)?\)\s*\)\s*(?:>\s*0)?/gi;
  const wanted = [];
  for (const m of out.matchAll(findRe)) {
    const link = cfg.links[m[2].trim()];
    if (link) wanted.push({ match: m[0], recid: m[1], link });
  }
  if (wanted.length) {
    const byTable = /* @__PURE__ */ new Map();
    for (const w of wanted) {
      const set = byTable.get(w.link.table) || /* @__PURE__ */ new Set();
      set.add(w.recid);
      byTable.set(w.link.table, set);
    }
    const resolved = /* @__PURE__ */ new Map();
    for (const [table, set] of byTable) {
      resolved.set(table, await resolveLegacyToIds(env, dbSelectRaw, table, [...set]));
    }
    for (const w of wanted) {
      const id = resolved.get(w.link.table)?.get(w.recid);
      out = out.replace(w.match, `{__col:${w.link.column}}="${id != null ? id : -1}"`);
    }
  }
  return out;
}
__name(preResolveLinkTerms, "preResolveLinkTerms");
async function authorizeWrite(request, tableId, method, origin, env) {
  const caller = await getCaller(request, env);
  if (!caller) return { res: jsonError("Unauthorized", 401, origin, env) };
  const cfg = cfgForRole(tableConfig(tableId), caller.role);
  if (!cfg) return { res: jsonError("Table not available on this backend", 404, origin, env) };
  if (!can(caller.role, cfg.pg, method)) {
    return { res: jsonError("Forbidden", 403, origin, env) };
  }
  return { caller, cfg };
}
__name(authorizeWrite, "authorizeWrite");
// A write naming a read-only label (cfg.readOnly: a column the base computes)
// is refused as a whole, before any database call, naming the label — the
// caller fixes its request instead of reading «saved» over a half-applied one.
function refuseReadOnly(cfg, fieldsList, origin, env) {
  if (!cfg.readOnly) return null;
  const hit = [];
  for (const f of fieldsList) {
    if (!f || typeof f !== "object") continue;
    for (const label of cfg.readOnly) if (Object.prototype.hasOwnProperty.call(f, label) && !hit.includes(label)) hit.push(label);
  }
  if (!hit.length) return null;
  const named = hit.map((l) => `«${l}»`).join(", ");
  return jsonError(hit.length === 1
    ? `Το πεδίο ${named} το υπολογίζει η βάση και δεν γράφεται`
    : `Τα πεδία ${named} τα υπολογίζει η βάση και δεν γράφονται`, 400, origin, env);
}
__name(refuseReadOnly, "refuseReadOnly");
// A table's `serverStamps` (opt-in, today only tblDriverAvail): columns the Worker writes itself on every facade
// POST and PATCH, applied after the «No writable fields» check so a stamp alone never makes an empty request a write.
//   actor: column set to the caller's name from the token (sub when the token has no name), the browser's value ignored
//   now:   columns that get the server's time when the request gives them a date; null is kept (a restore), and
//          anything else ("" included) is refused, never read as «set» (principle 1)
// Returns an error message for a 400, or null.
function applyServerStamps(cfg, row, caller) {
  const s = cfg.serverStamps;
  if (!s || !row) return null;
  for (const col of s.now || []) {
    const v = row[col];
    if (v !== void 0 && v !== null && !(typeof v === "string" && !Number.isNaN(Date.parse(v)))) {
      return `Invalid value for ${col}: a date or null`;
    }
  }
  if (s.actor) row[s.actor] = caller.name || caller.sub;
  const now = (/* @__PURE__ */ new Date()).toISOString();
  for (const col of s.now || []) {
    if (row[col] !== void 0 && row[col] !== null) row[col] = now;
  }
  return null;
}
__name(applyServerStamps, "applyServerStamps");
async function buildWriteRow(cfg, fields, origin, env) {
  const readOnlyErr = refuseReadOnly(cfg, [fields], origin, env);
  if (readOnlyErr) return { error: readOnlyErr, dropped: [] };
  if (cfg.linkAliases && fields && typeof fields === "object") {
    for (const [aliasLabel, linkLabel] of Object.entries(cfg.linkAliases)) {
      const v = fields[aliasLabel];
      if (typeof v === "string" && v && fields[linkLabel] === void 0) {
        fields = { ...fields, [linkLabel]: [v] };
      }
    }
  }
  const row = fieldsToColumns(cfg, fields);
  // Phase 1 silent-drop logging: name every label fieldsToColumns just
  // dropped, so the caller can record it. links/linkAliases are handled by
  // resolveLinksOnWrite below, so they are NOT drops. Computed labels ARE
  // listed: they are read-only, so a frontend writing one is a bug worth
  // surfacing, not a supported path.
  const dropped = [];
  if (fields && typeof fields === "object") {
    for (const label of Object.keys(fields)) {
      if (cfg.fields[label] || (cfg.aliases || {})[label]) continue;
      if (cfg.links && cfg.links[label]) continue;
      if (cfg.linkAliases && cfg.linkAliases[label]) continue;
      dropped.push(label);
    }
  }
  if (cfg.links) {
    let fkColumns, unknownLinks;
    try {
      ({ fkColumns, unknownLinks } = await resolveLinksOnWrite(env, dbSelectRaw, fields, cfg.links));
    } catch (e) {
      console.error(`write facade ${cfg.name} link-resolve`, e.message);
      return { error: jsonError("Failed to process request", 500, origin, env) };
    }
    if (unknownLinks.length) {
      console.warn(`[facade] ${cfg.name} unknown links: ${unknownLinks.map((u) => `${u.label}=${u.recid}`).join(", ")}`);
      return { error: jsonError("Unknown linked record in request", 400, origin, env), dropped };
    }
    Object.assign(row, fkColumns);
  }
  return { row, dropped };
}
__name(buildWriteRow, "buildWriteRow");
async function shapeOneWithLinks(row, cfg, env) {
  const colToLabel = columnToLabel(cfg);
  const record = toAirtableRecord(row, colToLabel);
  if (cfg.computed && row?.legacy_id) {
    try {
      const params = new URLSearchParams();
      params.set("select", ["legacy_id", ...Object.values(cfg.computed)].join(","));
      params.set("legacy_id", `eq.${row.legacy_id}`);
      params.set("limit", "1");
      const { rows: viewRows } = await dbSelectRaw(env, readRelation(cfg), params);
      if (viewRows?.[0]) {
        for (const [label, column] of Object.entries(cfg.computed)) {
          const v = viewRows[0][column];
          if (v !== null && v !== void 0) record.fields[label] = v;
        }
      }
    } catch (e) {
      console.error(`write facade ${cfg.name} computed re-read`, e.message);
    }
  }
  if (cfg.links) {
    try {
      const byRow = await resolveLinksOnRead(env, dbSelectRaw, [row], cfg.links);
      const extra = byRow.get(row);
      if (extra) Object.assign(record.fields, extra);
    } catch (e) {
      console.error(`write facade ${cfg.name} response link-resolve`, e.message);
    }
  }
  return record;
}
__name(shapeOneWithLinks, "shapeOneWithLinks");
// The same shaping as shapeOneWithLinks, but it THROWS where that one only
// logs (wi-v4 §g.2). The «_expect» conflict check compares what the user saw
// with this record: a link resolve that failed for a transient PostgREST
// error would otherwise drop «Truck» from the record and turn into a false 409
// that shows the current truck as empty. The caller treats a throw as
// «could not check» (write proceeds, _expectChecked: "skipped").
// shapeOneWithLinks itself is unchanged: every other path stays forgiving.
async function shapeOneStrict(row, cfg, env) {
  const record = toAirtableRecord(row, columnToLabel(cfg));
  if (cfg.computed && Object.keys(cfg.computed).length && row?.legacy_id) {
    const params = new URLSearchParams();
    params.set("select", ["legacy_id", ...Object.values(cfg.computed)].join(","));
    params.set("legacy_id", `eq.${row.legacy_id}`);
    params.set("limit", "1");
    const { rows: viewRows } = await dbSelectRaw(env, readRelation(cfg), params);
    if (viewRows?.[0]) {
      for (const [label, column] of Object.entries(cfg.computed)) {
        const v = viewRows[0][column];
        if (v !== null && v !== void 0) record.fields[label] = v;
      }
    }
  }
  if (cfg.links && Object.keys(cfg.links).length) {
    const byRow = await resolveLinksOnRead(env, dbSelectRaw, [row], cfg.links);
    const extra = byRow.get(row);
    if (extra) Object.assign(record.fields, extra);
  }
  return record;
}
__name(shapeOneStrict, "shapeOneStrict");
async function handleFacadeCreate(request, tableId, origin, env, ctx) {
  const { res, caller, cfg } = await authorizeWrite(request, tableId, "POST", origin, env);
  if (res) return res;
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400, origin, env);
  }
  // a JSON `null` / array / number would throw below (CF 1101 without CORS): the same 400 as a body that is not JSON
  if (!body || typeof body !== "object" || Array.isArray(body)) return jsonError("Invalid request", 400, origin, env);
  const closed = legacyClosedRefusal(cfg.pg, caller.role, "POST", Array.isArray(body.records) ? body.records.map((e) => e?.fields) : [body.fields], origin, env);
  if (closed) return closed;
  if (Array.isArray(body.records)) {
    return facadeBatchCreate(body.records, cfg, caller, origin, env, ctx);
  }
  const { row, error, dropped } = await buildWriteRow(cfg, body.fields, origin, env);
  // Logged even when the request then fails loudly (400/link errors): the
  // dropped names are the evidence either way.
  logUnknownFields(env, ctx, {
    table: cfg.pg,
    kind: "write",
    method: "POST",
    role: caller.role,
    actor: caller.sub,
    path: new URL(request.url).pathname
  }, dropped);
  if (error) return error;
  if (Object.keys(row).length === 0) {
    return jsonError("No writable fields in request", 400, origin, env);
  }
  const stampErr = applyServerStamps(cfg, row, caller);
  if (stampErr) return jsonError(stampErr, 400, origin, env);
  row.legacy_id = mintLegacyId();
  let created;
  try {
    created = await dbInsert(env, cfg.pg, row);
  } catch (e) {
    console.error(`POST facade ${cfg.name}`, e.message);
    const rule = stockRuleError(e);
    if (rule) return stockRuleResponse(rule, origin, env);
    const busy = facadeBusy(e, origin, env);
    if (busy) return busy;
    return jsonError("Failed to create record: " + String(e.message || "").slice(0, 220), 500, origin, env);
  }
  await audit(env, {
    actor: caller.sub,
    role: caller.role,
    action: "create",
    table: cfg.pg,
    recordId: created?.legacy_id || null,
    after: created
  });
  const record = await shapeOneWithLinks(created, cfg, env);
  return jsonOk(record, origin, env, 201);
}
__name(handleFacadeCreate, "handleFacadeCreate");

// Link resolution ONCE for a whole batch (14/9). Per entry, buildWriteRow spent
// one SELECT per linked table (a stop has three: order, location, client);
// with the per-row insert/audit/shape that followed, a 7-stop batch reached
// Cloudflare's 50-subrequest ceiling on the 7th insert — measured 11:47 in the
// Supabase edge log: 47 requests per attempt, all 201, then the Worker's own
// fetch was refused and the client saw «Failed to create record».
async function buildWriteRows(cfg, fieldsList, origin, env) {
  const readOnlyErr = refuseReadOnly(cfg, fieldsList, origin, env);
  if (readOnlyErr) return { error: readOnlyErr, dropped: [] };
  const prepared = fieldsList.map((f) => {
    let fields = f;
    if (cfg.linkAliases && fields && typeof fields === "object") {
      for (const [aliasLabel, linkLabel] of Object.entries(cfg.linkAliases)) {
        const v = fields[aliasLabel];
        if (typeof v === "string" && v && fields[linkLabel] === void 0) {
          fields = { ...fields, [linkLabel]: [v] };
        }
      }
    }
    const row = fieldsToColumns(cfg, fields);
    const dropped = [];
    if (fields && typeof fields === "object") {
      for (const label of Object.keys(fields)) {
        if (cfg.fields[label] || (cfg.aliases || {})[label]) continue;
        if (cfg.links && cfg.links[label]) continue;
        if (cfg.linkAliases && cfg.linkAliases[label]) continue;
        dropped.push(label);
      }
    }
    return { fields, row, dropped };
  });
  const dropped = prepared.flatMap((p) => p.dropped);
  if (cfg.links) {
    const byTable = /* @__PURE__ */ new Map();
    const present = prepared.map((p) => {
      const list = [];
      if (!p.fields || typeof p.fields !== "object") return list;
      for (const [label, { column, table }] of Object.entries(cfg.links)) {
        if (!(label in p.fields)) continue;
        const val = p.fields[label];
        const recid = Array.isArray(val) ? val[0] ?? null : val || null;
        list.push({ label, column, table, recid });
        if (recid) {
          if (!byTable.has(table)) byTable.set(table, /* @__PURE__ */ new Set());
          byTable.get(table).add(recid);
        }
      }
      return list;
    });
    const resolved = /* @__PURE__ */ new Map();
    try {
      for (const [table, set] of byTable) {
        resolved.set(table, await resolveLegacyToIds(env, dbSelectRaw, table, [...set]));
      }
    } catch (e) {
      console.error(`write facade ${cfg.name} batch link-resolve`, e.message);
      return { error: jsonError("Failed to process request", 500, origin, env), dropped };
    }
    const unknownLinks = [];
    prepared.forEach((p, i) => {
      for (const { label, column, table, recid } of present[i]) {
        if (recid == null) { p.row[column] = null; continue; }
        const id = resolved.get(table)?.get(recid);
        if (id == null) unknownLinks.push({ label, recid });
        else p.row[column] = id;
      }
    });
    if (unknownLinks.length) {
      console.warn(`[facade] ${cfg.name} unknown links: ${unknownLinks.map((u) => `${u.label}=${u.recid}`).join(", ")}`);
      return { error: jsonError("Unknown linked record in request", 400, origin, env), dropped };
    }
  }
  return { rows: prepared.map((p) => p.row), dropped };
}
__name(buildWriteRows, "buildWriteRows");
// Shape N written rows with ONE computed re-read and ONE link pass (14/9).
async function shapeManyWithLinks(rows, cfg, env) {
  const colToLabel = columnToLabel(cfg);
  const records = rows.map((r) => toAirtableRecord(r, colToLabel));
  if (cfg.computed && rows.some((r) => r?.legacy_id)) {
    try {
      const params = new URLSearchParams();
      params.set("select", ["legacy_id", ...Object.values(cfg.computed)].join(","));
      params.set("legacy_id", `in.(${rows.filter((r) => r?.legacy_id).map((r) => `"${r.legacy_id}"`).join(",")})`);
      const { rows: viewRows } = await dbSelectRaw(env, readRelation(cfg), params);
      const byLegacy = /* @__PURE__ */ new Map((viewRows || []).map((v) => [v.legacy_id, v]));
      rows.forEach((r, i) => {
        const v = byLegacy.get(r?.legacy_id);
        if (!v) return;
        for (const [label, column] of Object.entries(cfg.computed)) {
          if (v[column] !== null && v[column] !== void 0) records[i].fields[label] = v[column];
        }
      });
    } catch (e) {
      console.error(`write facade ${cfg.name} computed re-read (batch)`, e.message);
    }
  }
  if (cfg.links) {
    try {
      const byRow = await resolveLinksOnRead(env, dbSelectRaw, rows, cfg.links);
      rows.forEach((r, i) => { const extra = byRow.get(r); if (extra) Object.assign(records[i].fields, extra); });
    } catch (e) {
      console.error(`write facade ${cfg.name} response link-resolve (batch)`, e.message);
    }
  }
  return records;
}
__name(shapeManyWithLinks, "shapeManyWithLinks");
async function facadeBatchCreate(entries, cfg, caller, origin, env, ctx) {
  if (entries.length === 0) return jsonError("Empty records array", 400, origin, env);
  if (entries.length > 10) return jsonError("Batch too large (max 10 records)", 422, origin, env);
  const { rows, error, dropped } = await buildWriteRows(cfg, entries.map((e) => e?.fields), origin, env);
  logUnknownFields(env, ctx, {
    table: cfg.pg,
    kind: "write",
    method: "POST",
    role: caller.role,
    actor: caller.sub,
    path: null
  }, dropped);
  if (error) return error;
  for (const row of rows) {
    if (Object.keys(row).length === 0) {
      return jsonError("No writable fields in request", 400, origin, env);
    }
    const stampErr = applyServerStamps(cfg, row, caller);
    if (stampErr) return jsonError(stampErr, 400, origin, env);
    row.legacy_id = mintLegacyId();
  }
  // ONE insert = one transaction: every row lands or none does. The old
  // row-by-row loop left rows 1..k-1 behind when row k failed, and the
  // client's retries wrote them three times (order 335, 14/9 11:47). The
  // Postgres reason travels in the 500 body instead of a generic message.
  let createdRows;
  try {
    createdRows = await dbInsertMany(env, cfg.pg, rows);
  } catch (e) {
    console.error(`POST batch facade ${cfg.name}`, e.message);
    // One insert = one transaction: a refused row means NO row landed.
    const rule = stockRuleError(e);
    if (rule) return stockRuleResponse(rule, origin, env);
    const busy = facadeBusy(e, origin, env);
    if (busy) return busy;
    return jsonError("Failed to create record: " + String(e.message || "").slice(0, 220), 500, origin, env);
  }
  await auditMany(env, createdRows.map((created) => ({
    actor: caller.sub,
    role: caller.role,
    action: "create",
    table: cfg.pg,
    recordId: created?.legacy_id || null,
    after: created
  })));
  const records = await shapeManyWithLinks(createdRows, cfg, env);
  return jsonOk({ records }, origin, env);
}
__name(facadeBatchCreate, "facadeBatchCreate");
// Το «πριν» του audit. Το handleFacadeDelete το έστελνε πάντα· τα δύο PATCH
// στέλνανε ΜΟΝΟ `after`, οπότε η οθόνη Ιστορικού δεν είχε τι να συγκρίνει και
// αναγκαζόταν να μαντεύει τι άλλαξε (μετρημένο 3/9/2026: 1.244 από 1.254
// ενημερώσεις χωρίς before_data).
//
// ΚΟΣΤΟΣ: ένα επιπλέον SELECT ανά PATCH — και ανά εγγραφή σε batch (μέγιστο 10).
// Στον σημερινό ρυθμό (audit_log, 14 ημέρες: 4-93 ενημερώσεις/ημέρα, διάμεσος
// ~27) είναι ~30 ερωτήματα την ημέρα παραπάνω, όχι διπλασιασμός του φόρτου:
// τα PATCH είναι ελάχιστο κλάσμα της κίνησης — μια φόρτωση Weekly κάνει ήδη
// δεκάδες SELECT.
//
// Η αποτυχία της ανάγνωσης ΔΕΝ μπλοκάρει την ενημέρωση: το «πριν» είναι
// τεκμηρίωση, όχι προϋπόθεση. Γυρίζει undefined (≠ null = «δεν βρέθηκε»),
// γράφεται console.error, και η γραμμή του audit μπαίνει όπως έμπαινε μέχρι
// σήμερα — ποτέ χαμένη εγγραφή χρήστη επειδή δεν διαβάστηκε το ιστορικό.
// ΜΙΑ εξαίρεση (3/10): η σήμανση τιμολόγησης, που ο έλεγχός της (invoiceMarkError)
// ΧΡΕΙΑΖΕΤΑΙ το «πριν» — βλ. invoiceNeedsBefore.
//
// ΧΩΡΙΣ φίλτρο deleted_at: το dbUpdate παρακάτω δεν φιλτράρει ούτε αυτό, και
// το «πριν» πρέπει να είναι η γραμμή που ΟΝΤΩΣ ενημερώνεται.
async function readRowBefore(env, table, recId) {
  try {
    const params = new URLSearchParams();
    params.set("select", "*");
    params.set("legacy_id", `eq.${recId}`);
    params.set("limit", "1");
    const { rows } = await dbSelectRaw(env, table, params);
    return rows[0] || null;
  } catch (e) {
    console.error(`AUDIT before-read failed ${table} ${recId}`, e.message);
    return void 0;
  }
}
__name(readRowBefore, "readRowBefore");
// cfg.planOwned (LOCAL MOVES, finding 2): a row the v5 board owns is changed only through /plan/*. `before`
// is the row read before the write: undefined = the read failed, so nothing is written (fail closed, a 503
// the user may press again); null = no such row, the write's own 404 answers.
function planOwnedRefusal(cfg, before, origin, env) {
  if (!cfg.planOwned) return null;
  if (before === void 0) {
    return jsonError("Η τοπική κίνηση δεν επαληθεύτηκε (δεν διαβάστηκε) — τίποτα δεν γράφτηκε· ξαναδοκίμασε", 503, origin, env);
  }
  if (before && cfg.planOwned(before)) {
    return stockRuleResponse({ type: "PLAN_RULE", code: "plan_owned", message: "Η τοπική φόρτωση εθνικών ανήκει στο Εβδομαδιαίο Εθνικών — αλλάζει ή ακυρώνεται μόνο από εκεί (/plan/local-loading)· τίποτα δεν γράφτηκε" }, origin, env);
  }
  return null;
}
__name(planOwnedRefusal, "planOwnedRefusal");
async function handleFacadeBatchUpdate(request, tableId, origin, env, ctx) {
  const { res, caller, cfg } = await authorizeWrite(request, tableId, "PATCH", origin, env);
  if (res) return res;
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400, origin, env);
  }
  if (!Array.isArray(body.records)) {
    return jsonError("Batch PATCH requires a records array", 400, origin, env);
  }
  if (body.records.length === 0) return jsonError("Empty records array", 400, origin, env);
  if (body.records.length > 10) return jsonError("Batch too large (max 10 records)", 422, origin, env);
  for (const entry of body.records) {
    if (!entry?.id) return jsonError("Each batch record needs an id", 400, origin, env);
  }
  const closed = legacyClosedRefusal(cfg.pg, caller.role, "PATCH", body.records.map((e) => e.fields), origin, env);
  if (closed) return closed;
  // 14/9: batch-level link resolution, one «before» read, one audit insert and
  // one shaping pass — per row this handler spent ~10 subrequests, so 5 stops
  // already touched Cloudflare's 50-subrequest ceiling and the rows after it
  // were left half-updated.
  const { rows: patchRows, error, dropped } = await buildWriteRows(cfg, body.records.map((e) => e.fields), origin, env);
  logUnknownFields(env, ctx, {
    table: cfg.pg,
    kind: "write",
    method: "PATCH",
    role: caller.role,
    actor: caller.sub,
    path: new URL(request.url).pathname
  }, dropped);
  if (error) return error;
  const patches = body.records.map((e, i) => ({ recId: e.id, patch: patchRows[i] }));
  for (const { patch } of patches) {
    if (Object.keys(patch).length === 0) {
      return jsonError("No writable fields in request", 400, origin, env);
    }
    const stampErr = applyServerStamps(cfg, patch, caller);
    if (stampErr) return jsonError(stampErr, 400, origin, env);
  }
  // Το «πριν» για όλες τις γραμμές σε ΜΙΑ ανάγνωση — τεκμηρίωση, όχι προϋπόθεση.
  let beforeBy = /* @__PURE__ */ new Map();
  let beforeFailed = false;
  try {
    const rowsBefore = await dbSelectManyByLegacy(env, cfg.pg, patches.map((p) => p.recId));
    beforeBy = new Map(rowsBefore.map((r) => [r.legacy_id, r]));
  } catch (e) {
    beforeFailed = true;
    console.error(`AUDIT before-read failed ${cfg.pg} (batch)`, e.message);
  }
  // before the first row is written: a batch with one v5 row writes none (finding 2)
  for (const { recId } of patches) {
    const owned = planOwnedRefusal(cfg, beforeFailed ? void 0 : beforeBy.get(recId) || null, origin, env);
    if (owned) return owned;
  }
  const rowClosed = legacyRowRefusal(cfg.pg, caller.role, patches.map(({ recId }) => (beforeFailed ? void 0 : beforeBy.get(recId) || null)), origin, env);
  if (rowClosed) return rowClosed;
  const updatedRows = [];
  const auditEntries = [];
  for (const { recId, patch } of patches) {
    let updated;
    try {
      updated = await dbUpdate(env, cfg.pg, "legacy_id", recId, patch);
    } catch (e) {
      console.error(`PATCH batch facade ${cfg.name}`, e.message);
      // The rows patched before this one DID land (one request per row, as
      // today) — their audit rows are written first, refusal or not.
      await auditMany(env, auditEntries);
      const rule = stockRuleError(e);
      if (rule) return stockRuleResponse(rule, origin, env);
      // only while no earlier row of the batch landed: then nothing was kept
      const busy = auditEntries.length ? null : facadeBusy(e, origin, env);
      if (busy) return busy;
      return jsonError("Failed to update record: " + String(e.message || "").slice(0, 220), 500, origin, env);
    }
    if (!updated) {
      await auditMany(env, auditEntries);
      return jsonError(`Record not found: ${recId}`, 404, origin, env);
    }
    updatedRows.push(updated);
    auditEntries.push({
      actor: caller.sub,
      role: caller.role,
      action: "update",
      table: cfg.pg,
      recordId: recId,
      before: beforeBy.get(recId) || null,
      after: updated
    });
  }
  await auditMany(env, auditEntries);
  const records = await shapeManyWithLinks(updatedRows, cfg, env);
  return jsonOk({ records }, origin, env);
}
__name(handleFacadeBatchUpdate, "handleFacadeBatchUpdate");
async function handleFacadeGetOne(request, tableId, recId, origin, env) {
  const caller = await getCaller(request, env);
  if (!caller) return jsonError("Unauthorized", 401, origin, env);
  const cfg = cfgForRole(tableConfig(tableId), caller.role);
  if (!cfg) return jsonError("Table not available on this backend", 404, origin, env);
  if (!can(caller.role, cfg.pg, "GET")) return jsonError("Forbidden", 403, origin, env);
  const params = new URLSearchParams();
  params.set("select", "*");
  params.set("legacy_id", `eq.${recId}`);
  params.set("deleted_at", "is.null");
  params.set("limit", "1");
  let rows;
  try {
    ({ rows } = await dbSelectRaw(env, readRelation(cfg), params));
  } catch (e) {
    console.error(`GET-one facade ${cfg.name}`, e.message);
    return jsonError("Failed to load data", 500, origin, env);
  }
  if (!rows.length) return jsonError("Record not found", 404, origin, env);
  const record = toAirtableRecord(rows[0], columnToLabel(cfg));
  if (cfg.links) {
    try {
      const byRow = await resolveLinksOnRead(env, dbSelectRaw, rows, cfg.links);
      const extra = byRow.get(rows[0]);
      if (extra) Object.assign(record.fields, extra);
    } catch (e) {
      console.error(`GET-one facade ${cfg.name} link-resolve`, e.message);
      return jsonError("Failed to load data", 500, origin, env);
    }
  }
  if (cfg.reverseLinks) {
    try {
      const revByRow = await resolveReverseLinksOnRead(env, dbSelectRaw, rows, cfg.reverseLinks);
      const extra = revByRow.get(rows[0]);
      if (extra) Object.assign(record.fields, extra);
    } catch (e) {
      console.error(`GET-one facade ${cfg.name} reverse-link-resolve`, e.message);
      return jsonError("Failed to load data", 500, origin, env);
    }
  }
  return jsonOk(record, origin, env);
}
__name(handleFacadeGetOne, "handleFacadeGetOne");
// Invoicing guard (owner 21/9/2026, Eirini readiness §7.1 decisions 2+3): an
// order is marked invoiced ONLY with a price and the ERP's invoice number —
// the TMS never issues invoices (locked 23/8), it records the ERP's. The rule
// lives in the base (migration 043, trigger on the transition); it is
// repeated here so the accountant gets a 422 in her own words instead of a
// 500 from Postgres. Fires only when a row BECOMES invoiced, or when an
// invoiced row's number/price is edited — never on the two 21/8 rows that
// were marked without a number (§7.1.9, owner decision pending).
// ONE exception (owner 2/11/2026, migration 101): a self delivery — our own
// group's goods, no ERP transport invoice — is invoiced with no number and no
// price. Eirini decides it per order by hand; nothing here detects it.
// Unticking it on an invoiced row without a number is refused like a missing
// number (the base does the same): it never clears Invoiced by itself — the
// screen's undo sends Invoiced false and Self Delivery false together.
// And 101's CHECK (*_self_delivery_no_tpy): a self delivery IS an invoiced row
// with NO number — the box never sits on an uninvoiced row or beside a real ΤΠΥ
// (which the screens would then hide and leave off the ERP sheet). Judged on the
// row as it will be, before the transition test, so it holds for every write.
function invoiceMarkError(table, patch, before) {
  if (table !== "orders" && table !== "national_orders") return null;
  if (!before) return null; // not found → the 404 below says so
  if ("self_delivery" in patch && typeof patch.self_delivery !== "boolean") return "Η αυτοπαράδοση είναι ναι ή όχι";
  const selfAfter = "self_delivery" in patch ? patch.self_delivery : before.self_delivery === true;
  const invAfter = "invoiced" in patch ? patch.invoiced : before.invoiced;
  const numAfter = "invoice_number" in patch ? patch.invoice_number : before.invoice_number;
  if (selfAfter === true && (invAfter !== true || String(numAfter ?? "").trim())) {
    return "Αυτοπαράδοση σημαίνει τιμολογημένη χωρίς αριθμό ΤΠΥ — αναίρεσε πρώτα την τιμολόγηση";
  }
  const becomes = patch.invoiced === true && before.invoiced !== true;
  const edits = before.invoiced === true && patch.invoiced !== false && ("invoice_number" in patch || "price" in patch || "self_delivery" in patch);
  if (!becomes && !edits) return null;
  const self = "self_delivery" in patch ? patch.self_delivery : before.self_delivery;
  if (self === true) return null;
  const number = "invoice_number" in patch ? patch.invoice_number : before.invoice_number;
  const price = "price" in patch ? patch.price : before.price;
  if (!String(number ?? "").trim()) return "Δεν σημαίνεται τιμολογημένη χωρίς αριθμό τιμολογίου (ΤΠΥ) του ERP";
  if (!(Number(price) > 0)) return "Δεν σημαίνεται τιμολογημένη χωρίς τιμή";
  return null;
}
__name(invoiceMarkError, "invoiceMarkError");
// The guard above reads the row as it was. When that read FAILED (not «not
// found»), a patch that marks an order invoiced or sets its ERP number used
// to pass the guard unchecked (fail-open, audit 28/9) and reach Postgres,
// whose 043 trigger answered with a bare 500. Such a patch now waits for a
// readable row (503, retry). Price-only edits still pass: the owner fills
// prices daily, and the 043 trigger guards an invoiced row's price itself.
function invoiceNeedsBefore(table, patch) {
  if (table !== "orders" && table !== "national_orders") return false;
  // self_delivery (101): unticking it on an invoiced row is judged on the row as it was, like the number
  return patch.invoiced === true || "invoice_number" in patch || "self_delivery" in patch;
}
__name(invoiceNeedsBefore, "invoiceNeedsBefore");
// STOCK LOTS (migration 057, owner 3–4/10/2026): DB refusals → Greek 422.
// The stock rules live ONLY in the base (row CHECKs + the stock_guard_*
// triggers, αρχή 4), so every path that writes orders / national_orders /
// stock_lots meets them. Without this mapping a refused draw came back as a
// bare 500 «Failed to update record»: the dispatcher would retry a request
// the DB refuses forever and never learn why (αρχή 1).
// Recognised ONLY by machine-readable markers, never by message wording:
//   - trigger refusals: SQLSTATE 23514 + hint «stock:<code>» (057's
//     stock_raise). Their message is already Greek, written once in the
//     migration — passed through as is;
//   - row CHECKs cannot carry a hint: matched by constraint name, and the
//     Greek text lives here. Texts only — the rule is the CHECK, so editing a
//     text never changes what is allowed;
//   - the one-live-lot-per-order unique indexes (23505).
// Anything else → null, i.e. today's 500 path, unchanged — including the 043
// invoice guard (check_violation without hint or CHECK name): giving that
// one a 422 too is a separate owner decision (plan v5 Π7.6).
const STOCK_CHECK_TEXT = {
  orders_stock_piece_no_money: "Το κομμάτι δεν έχει δική του τιμή ή τιμολόγιο — τιμολογείται η παρτίδα",
  orders_stock_piece_shape: "Κομμάτι: μία φόρτωση (η αποθήκη), χωρίς ανταλλαγή παλετών, όχι pre-order, όχι σκέλος, όχι ακύρωση",
  national_orders_stock_piece_no_money: "Το κομμάτι δεν έχει δική του τιμή ή τιμολόγιο — τιμολογείται η παρτίδα",
  national_orders_stock_piece_shape: "Κομμάτι: μία παραλαβή (η αποθήκη), χωρίς ανταλλαγή παλετών, όχι pre-order, όχι ακύρωση",
  stock_lots_one_source: "Η παρτίδα δείχνει σε ακριβώς μία παραγγελία",
  stock_lots_close_shape: "Το κλείσιμο υπολοίπου θέλει αιτιολογία"
};
// LOCAL RELAYS (migration 060, owner 4/10/2026): DB refusals → Greek 422.
// The relay rules live ONLY in the base (060 CHECKs + local_moves_before
// trigger, αρχή 4), so every path that writes local_moves meets them. Without
// this mapping a refused save came back as a 500 — the single PATCH even
// drops the reason («Failed to update record») — the front retried it three
// times and the dispatcher never learnt why (αρχή 1).
// ONE mapper for every DB-rule family: stockRuleError() below serves 057's
// 'stock:' family above AND this 'local_relay:' family, and every write path
// calls it in one line — never a second mapper beside it (αρχή 3). It keeps
// the stock-lots name: 057's Worker deploys first (coordinator, 4/10/2026).
// Recognised ONLY by machine-readable markers, never by message wording:
//   - trigger refusals: hint «local_relay:<code>» (060 raises them with
//     SQLSTATE 23514 and an ASCII message for the logs). The Greek text per
//     code lives here; a code this map does not know still answers 422 and
//     names the code — loud, never the silent 500 path;
//   - row CHECKs cannot carry a hint: matched by constraint name. Texts only —
//     the rule is the CHECK, so editing a text never changes what is allowed.
//     Any other local_moves_* CHECK still answers 422 with its name;
//   - the one-live-relay-per-order unique index local_moves_relay_once
//     (23505). 060's trigger refuses a second relay first (hint relay_exists),
//     so the index answers only a race — same code, same text.
// THE CODES AND NAMES ARE 060's (coordinator D1, 4/10: the lower layer names
// them, αρχή 4). test/local-relay-contract.test.mjs reads 060_local_relay.sql
// and fails on a code or constraint without a text here, and on a key here
// with no counterpart in 060 or in the live pre-060 constraints (αρχή 6: the
// drift fails the test suite, never a dispatcher's save).
// Anything else → null, i.e. today's 500 path, unchanged — including
// dl_local_day_live (23505 on the payroll line): 060 serialises those writers
// with an advisory lock, and if one ever slips through, the front's 5xx retry
// is exactly the cure.
const RELAY_RULE_TEXT = {
  kind_locked: "Το είδος και η παραγγελία μιας τοπικής κίνησης δεν αλλάζουν — σβήσ' την και ξαναβάλ' την",
  final: "Σβησμένη ή ακυρωμένη τοπική κίνηση δεν ξαναζωντανεύει — πρόσθεσε νέα",
  status: "Η τοπική κίνηση είναι μόνο «προς ανάθεση», «ανατέθηκε» ή «ακυρώθηκε» — το «έγινε» το λέει η παραγγελία",
  no_order: "Η τοπική παράδοση/φόρτωση δένεται σε μία διεθνή παραγγελία που υπάρχει — ανανέωσε τη σελίδα",
  order_gone: "Η παραγγελία είναι σβησμένη ή ακυρωμένη — δεν μπαίνει τοπικός οδηγός",
  partner: "Συνεργάτης δεν μπαίνει σε τοπική παράδοση/φόρτωση — μόνο δικός μας οδηγός",
  points: "Τοπική παράδοση: μόνο «Από» (πού παραλαμβάνει ο τοπικός)· τοπική φόρτωση: μόνο «Προς» (πού παραδίδει στον διεθνή)",
  no_trailer: "Με τοπικό οδηγό γράφεται πάντα και η ρυμούλκα",
  preorder: "Η παραγγελία είναι pre-order — μετάτρεψέ την πρώτα σε κανονική παραγγελία",
  vs: "Η παραγγελία περνά από Veroia Switch (cross-dock) — εκεί δεν μπαίνει τοπικός οδηγός",
  direction: "Τοπική παράδοση μόνο σε εισαγωγή, τοπική φόρτωση μόνο σε εξαγωγή",
  split_parent: "Η παραγγελία είναι σπασμένη σε σκέλη — βάλε τον τοπικό οδηγό στο σκέλος",
  relay_exists: "Η παραγγελία έχει ήδη τοπική παράδοση/φόρτωση (ίσως από άλλον) — ανανέωσε και άνοιξε την υπάρχουσα",
  same_driver: "Ο τοπικός οδηγός είναι ο ίδιος ο οδηγός της παραγγελίας — διάλεξε άλλον",
  no_order_date: "Η παραγγελία δεν έχει ημερομηνία παράδοσης/φόρτωσης — συμπλήρωσέ την πρώτα",
  // dl_entries (060 dl_local_line_guard, coordinator D3) — reached through the
  // /costs/ledger PATCH, which answers them as 409 with these texts:
  line_has_relay: "Η γραμμή τοπικού πληρώνει ζωντανή τοπική κίνηση του οδηγού εκείνη τη μέρα — Αξία 0 αν δεν πληρώνεται χωριστά, ή σβήσε την κίνηση από το Weekly· η γραμμή δεν ακυρώνεται",
  line_restore: "Ακυρωμένη γραμμή τοπικού δεν επαναφέρεται — ξαναγράφεται μόνη της όταν επιστρέψει τοπική κίνηση του οδηγού εκείνη τη μέρα"
};
const RELAY_CHECK_TEXT = {
  // 060
  local_moves_kind_chk: "Άγνωστο είδος τοπικής κίνησης",
  // Also reached by a PLAIN move that names an order (the removed Weekly
  // International local form on a cached client): the trigger lets 'local'
  // rows through, so only this CHECK refuses it — the text covers both.
  local_moves_kind_parent: "Τοπική κίνηση χωρίς παραγγελία· τοπική παράδοση/φόρτωση μόνο με μία διεθνή παραγγελία — ανανέωσε τη σελίδα",
  local_moves_relay_points: RELAY_RULE_TEXT.points,
  local_moves_relay_status: RELAY_RULE_TEXT.status,
  local_moves_relay_executor: RELAY_RULE_TEXT.partner,
  local_moves_relay_trailer: RELAY_RULE_TEXT.no_trailer,
  // Live before 060 (pg_constraint, SELECT 4/10/2026). Weekly National's
  // plain moves can meet these too: since this branch a refusal there is a
  // Greek 422 instead of a retried 500 (named in the release note).
  local_moves_one_parent: "Η τοπική κίνηση δένεται σε παραγγελία ή σε εθνικό φορτίο, όχι και στα δύο",
  local_moves_time_from_fmt: "Ώρα σε μορφή ΩΩ:ΛΛ (π.χ. 07:00)",
  local_moves_time_to_fmt: "Ώρα σε μορφή ΩΩ:ΛΛ (π.χ. 07:00)"
};
// NATIONAL v5 (071 + 071b + 072, owner 21–22/10/2026): DB refusals → Greek 422.
// The planning rules live ONLY in the base (071's deferred plan_chk triggers,
// 071b's two EXCLUDE, 072's plan_* functions — spec §2.1, αρχή 4). Every v5
// write is ONE plan_* RPC (handlePlan below), so a refusal arrives at that
// RPC's COMMIT; without this mapping it would be a 500, retried three times,
// with the reason dead in the logs (αρχή 1).
// Same ONE mapper (stockRuleError), a third family beside 057 and 060:
//   - every refusal carries hint «plan:<code>» (071 plan_chk, 071
//     ct_rt_legs_v2_guard, 072 plan_h_raise), whatever SQLSTATE it rode on.
//     The DB message is ASCII for the logs: «plan rule broken: <code>:<detail>».
//     The Greek text per code lives here; the ASCII detail (an RT code, an id)
//     is appended in brackets. A code this map does not know still answers
//     422 and names the code — loud, never the 500 path;
//   - row CHECKs and unique indexes cannot carry a hint: matched by name;
//   - the two EXCLUDE of 071b (23P01) answer the SAME code as 072's own
//     pre-check (truck_busy / driver_busy), so a screen reacts to one code
//     whichever layer refused first. local_moves_nat_loading_once answers
//     local_exists for the same reason (as local_moves_relay_once → relay_exists).
// THE CODES AND NAMES ARE THE MIGRATIONS' (the lower layer names them, αρχή 4).
// test/plan-contract.test.mjs reads 071, 071b, 072 and 072b and fails on a code or a
// constraint without a text here, and on a key here with no counterpart there
// (αρχή 8). Texts only — editing a text never changes what is allowed.
// 104 refusals (plw_h_raise). already / gone answer 409 (someone else acted first), the rest 422.
const PLW_RULE_TEXT = {
  role: "Μόνο το λογιστήριο και ο owner σημειώνουν μια εβδομάδα ως ελεγμένη.",
  week: "Η εβδομάδα πρέπει να ξεκινά Σάββατο.",
  no_moves: "Η εβδομάδα στάλθηκε χωρίς κινήσεις ενώ δεν είναι άδεια — ανανέωσε τη σελίδα.",
  bad_ids: "Κάποιες κινήσεις της εβδομάδας δεν υπάρχουν πια — ανανέωσε τη σελίδα.",
  already: "Η εβδομάδα είναι ήδη ελεγμένη — ανανέωσε τη σελίδα.",
  gone: "Το σημάδι αναιρέθηκε ή αντικαταστάθηκε στο μεταξύ — ανανέωσε τη σελίδα."
};
const PLW_CONFLICT = ["already", "gone"];
// The marker of the worker guard (--wchk): ONE object naming the three 104 acts.
var PLW_RPC = { check: "pl_week_check", uncheck: "pl_week_uncheck", changes: "pl_week_check_changes" };
// 107 refusals (pln_h_raise, the «Χωρίς ανταλλαγή» act of the pallets missing-delivery list, owner 28/10). already /
// gone answer 409 (someone acted first), the rest 422. Texts only: what is allowed lives in pl_no_exchange.
const PLN_RULE_TEXT = {
  role: "Μόνο το λογιστήριο και ο owner γράφουν «Χωρίς ανταλλαγή».",
  reason: "Γράψε αιτιολογία: καταγράφεται με το όνομά σου και ο δρομολογητής τη βλέπει στην παραγγελία.",
  bad_ids: "Λείπει η παραγγελία ή η στάση — ανανέωσε τη σελίδα.",
  gone: "Η παραγγελία δεν υπάρχει πια — ανανέωσε τη σελίδα.",
  not_delivered: "Η παραγγελία δεν είναι παραδομένη: την ανταλλαγή την αλλάζει ο δρομολογητής στην παραγγελία.",
  already: "Η παραγγελία είναι ήδη χωρίς ανταλλαγή — ανανέωσε τη σελίδα.",
  split_leg: "Σκέλος σπασμένης παραγγελίας: η ανταλλαγή αλλάζει στην αρχική παραγγελία.",
  lot: "Παρτίδα αποθήκης: δεν έχει παράδοση σε πελάτη.",
  stop: "Η στάση δεν είναι στάση παράδοσης αυτής της παραγγελίας — ανανέωσε τη σελίδα.",
  done: "Η στάση έχει ήδη κίνηση παράδοσης (γράφτηκε στο μεταξύ) — ανανέωσε τη σελίδα.",
  multi: "Η παραγγελία έχει πολλές στάσεις παράδοσης: η ανταλλαγή αλλάζει από τον δρομολογητή στην παραγγελία.",
  nat_leg: "Η παραγγελία έχει εθνικό σκέλος: η ανταλλαγή αλλάζει μόνο από την παραγγελία (απόφαση owner εκκρεμεί)."
};
const PLN_CONFLICT = ["already", "gone", "done"];
// The marker of the worker guard (--pmiss): ONE object naming the 107 act.
var PLN_RPC = { noExchange: "pl_no_exchange" };
const PLAN_RULE_TEXT = {
  // 095 plan_seg_problem answers a later vehicle segment without its point as seg_place_text: without a key here
  // the refusal fell to the unknown-code line in raw English (inventory 8/11). The CHECK table reads the same text.
  seg_place_text: "Γράψε το σημείο της αλλαγής (π.χ. «Λαμία»)",
  // 110 (expect_change): another person changed the trip since the board was read. Its detail «<role> <time>» goes
  // apart (error.detail); wn5_actions.js _orderErr says who and when from it (110's note: the text comes with the next
  // Worker of the chain - this one).
  rt_changed: "Το δρομολόγιο άλλαξε στο μεταξύ από άλλον — κλείσε, ανανέωσε και ξανάνοιξε· δεν γράφτηκε τίποτα",
  // 071 — deferred COMMIT rules (plan_chk) and the two direct raises
  pieces_alive: "Η αποστολή σβήστηκε αλλά έχει ακόμη ζωντανά κομμάτια — ανανέωσε τη σελίδα",
  piece_dead: "Το φορτίο ή η αποστολή του έχει σβηστεί — ανανέωσε τη σελίδα",
  pieces_sum: "Τα κομμάτια δεν αθροίζουν στις παλέτες της αποστολής",
  piece_parent: "Το κομμάτι δεν κρέμεται από ζωντανό κομμάτι της ίδιας αποστολής",
  // 098 (owner 2/11): a load splits at Veroia or within «Αλλαγή στον δρόμο», at its stop - one menu entry
  split_not_at_hub: "Ένα φορτίο σπάει μόνο στη Βέροια ή μέσα σε «Αλλαγή στον δρόμο»",
  rt_not_v2: "Το δρομολόγιο είναι του παλιού Εβδομαδιαίου — δεν παίρνει στάσεις του νέου",
  rt_cancelled: "Το δρομολόγιο έχει ακυρωθεί — διάλεξε άλλο ή νέο",
  leg_stop_dead: "Η στάση της κίνησης έχει σβηστεί — ανανέωσε τη σελίδα",
  leg_order: "Η φόρτωση γίνεται πριν από την εκφόρτωση στο ίδιο δρομολόγιο",
  // 098: or through the point of an «Αλλαγή στον δρόμο» (unloaded at a stop with a reason, loaded at the stop that names it)
  leg_place: "Το φορτίο ταξιδεύει μόνο από την αφετηρία του, μέσω Βέροιας ή σημείου «Αλλαγή στον δρόμο», στον προορισμό του",
  chain: "Η φόρτωση γίνεται εκεί όπου ξεφορτώθηκε το φορτίο την προηγούμενη φορά",
  chain_time: "Η φόρτωση είναι πριν φτάσει το φορτίο εκεί — άλλαξε την ώρα",
  stop_seq: "Δύο στάσεις του δρομολογίου έχουν την ίδια σειρά — ανανέωσε τη σελίδα",
  stop_order: "Οι στάσεις του δρομολογίου δεν είναι σε χρονική σειρά",
  side_order: "Η ΚΑΘΟΔΟΣ γίνεται πριν από την ΑΝΟΔΟ στο ίδιο δρομολόγιο",
  rt_window: "Οι ώρες του δρομολογίου δεν συμφωνούν με τις στάσεις του — ανανέωσε τη σελίδα",
  local_loading_gone: "Η τοπική φόρτωση έμεινε σε στάση που δεν υπάρχει πια",
  local_loading_day: "Η τοπική φόρτωση γίνεται την ίδια ημέρα με τη στάση",
  local_loading_stop: "Τοπική φόρτωση μπαίνει μόνο σε στάση που φορτώνει εμπόρευμα",
  model_locked: "Ένα δρομολόγιο δεν περνά από το παλιό στο νέο Εβδομαδιαίο ή αντίστροφα",
  stop_locked: "Μια στάση δεν μετακινείται σε άλλο δρομολόγιο — σβήνεται και μπαίνει νέα",
  leg_locked: "Μια κίνηση δεν αλλάζει — σβήνεται και μπαίνει νέα",
  piece_locked: "Ένα κομμάτι δεν αλλάζει αποστολή ή γονικό κομμάτι",
  shipment_locked: "Μια αποστολή δεν αλλάζει παραγγελία",
  v1_link_on_v2: "Το δρομολόγιο είναι του Εβδομαδιαίου Εθνικών — δεν παίρνει παραγγελίες από το παλιό",
  hard_delete: "Στο Εβδομαδιαίο Εθνικών τίποτα δεν σβήνεται οριστικά — μόνο με ίχνος",
  // 072 — the plan_* functions' own refusals (plan_h_raise)
  no_actor: "Η αλλαγή δεν έχει χρήστη ή ο ρόλος είναι άγνωστος — συνδέσου ξανά",
  bad_input: "Το αίτημα δεν έχει τη μορφή που περιμένει η βάση — ανανέωσε τη σελίδα",
  no_client: "Λείπει ο πελάτης",
  no_price: "Λείπει η τιμή",
  no_window: "Λείπει το παράθυρο φόρτωσης ή παράδοσης",
  stock_lot: "Κομμάτι παρτίδας αποθέματος δεν μπαίνει ακόμη στο Εβδομαδιαίο Εθνικών",
  order_gone: "Η παραγγελία έχει σβηστεί ή δεν υπάρχει — ανανέωσε τη σελίδα",
  order_not_v5: "Η παραγγελία δεν είναι του Εβδομαδιαίου Εθνικών",
  vs_locked: "Οι παλέτες και τα παράθυρα του VS αλλάζουν μόνο από τις Διεθνείς",
  piece_busy: "Το φορτίο έχει ήδη κίνηση — μετέφερέ το αντί να το ξαναβάλεις",
  piece_split: "Το φορτίο έχει σπάσει — διάλεξε ένα από τα κομμάτια του",
  not_stock: "Ποσότητα παίρνεις μόνο από φορτίο που περιμένει στη Βέροια",
  parts_sum: "Τα μέρη δεν αθροίζουν στις παλέτες του φορτίου",
  // 098: plan_split_piece splits at Veroia or at the transfer stop where the load was just unloaded; on the road the
  // split is part of the transfer itself (owner 2/11, one entry)
  not_at_hub: "Το φορτίο δεν βρίσκεται στη Βέροια — εκεί σπάει· στον δρόμο σπάει μέσα από «Αλλαγή στον δρόμο»",
  group_empty: "Η ομάδα δεν έχει φορτίο σε αναμονή",
  same_rt: "Το φορτίο είναι ήδη σε αυτό το δρομολόγιο",
  rt_gone: "Το δρομολόγιο δεν υπάρχει ή έχει ακυρωθεί — ανανέωσε τη σελίδα",
  no_vehicle: "Νέο δρομολόγιο θέλει φορτηγό ή συνεργάτη",
  truck_busy: "Το φορτηγό είναι ήδη σε άλλο δρομολόγιο εκείνες τις ώρες",
  driver_busy: "Ο οδηγός είναι ήδη σε άλλο δρομολόγιο εκείνες τις ώρες",
  stop_gone: "Η στάση δεν υπάρχει πια — ανανέωσε τη σελίδα",
  local_exists: "Η στάση έχει ήδη τοπική φόρτωση — άνοιξε την υπάρχουσα",
  notice_gone: "Η ειδοποίηση δεν υπάρχει",
  payroll_locked: "Η μισθοδοσία του δρομολογίου έχει ήδη ποσά — η αλλαγή οδηγού γίνεται με «Καθαρισμός ανάθεσης» και νέα ανάθεση",
  // decision 44: the screen's request_id came back with another body, for another act or from another person: the
  // FIRST submission is already saved — the text must not invite a new one (review of PR #84)
  request_reused: "Αυτό το αίτημα έχει ήδη αποθηκευτεί (με άλλο περιεχόμενο ή από άλλον χρήστη) — μην το ξαναστείλεις· βρες την εγγραφή στο Εβδομαδιαίο Εθνικών και διόρθωσέ τη από εκεί",
  // decision 44: a creation without the screen's request_id (one per open form) is refused, never a silent pass
  request_missing: "Η οθόνη δεν έστειλε κωδικό αιτήματος — τίποτα δεν γράφτηκε· ενημέρωσε τον Δημήτρη",
  // owner 25/10 (review of PR #84, finding 1): plan_rt_update never empties a cycle's vehicle; the owner's text
  vehicle_clear_use_clear: "Για να βγει το όχημα, χρησιμοποίησε «Καθαρισμός ανάθεσης».",
  // {"cancel": true} without local_move_id: nothing created, nothing cancelled
  local_cancel_no_id: "Η ακύρωση τοπικής φόρτωσης δεν λέει ποια φόρτωση — τίποτα δεν δημιουργήθηκε ούτε ακυρώθηκε",
  stale_confirm: "Κάτι άλλαξε από τότε που είδες τη λίστα — δες τη ξανά και επιβεβαίωσε",
  need_token: "Η πράξη θέλει επιβεβαίωση — δες πρώτα τη λίστα συνεπειών",
  vs_not_bridge: "Η παραγγελία ή η στάση δεν περνά από τη Βέροια (VS)",
  // 073 - the pallet feeder (plan_h_pallet_sync, D-10): the ledger counts whole pallets
  pallet_fraction: "Η ανταλλαγή παλετών μετρά ακέραιες παλέτες — διόρθωσε τις παλέτες ή βγάλε την ανταλλαγή",
  // 085 (owner 31/10, F62 + flexible-rules study K1): an invoiced national is the ERP's — its client changes from no
  // role, its price only from owner / accountant. The DB detail in brackets is the national order's number.
  // Deploy guard marker (--invoiced).
  invoiced_client: "Η παραγγελία έχει τιμολογηθεί — ο πελάτης της δεν αλλάζει",
  invoiced_price: "Η παραγγελία έχει τιμολογηθεί — την τιμή την αλλάζει μόνο ο Δημήτρης ή το λογιστήριο",
  // 072b — vehicle handover at a point (segments ΑΡΧΙΚΟ / ΕΝΔΙΑΜΕΣΟ / ΤΕΛΙΚΟ; spec
  // 2026-10-23-national-v5-vehicle-handover-design.md). Without these a refusal
  // would reach the screen as raw English (review R1 of the plan, finding 1).
  seg_not_v2: "Αλλαγή οχήματος γίνεται μόνο σε δρομολόγιο του Εβδομαδιαίου Εθνικών",
  seg_time: "Η ώρα της αλλαγής οχήματος είναι μέσα στο δρομολόγιο και ανάμεσα στις άλλες αλλαγές του",
  // a Move, Delete or stop change that narrows the cycle past a handover (review R2 of the plan, DB finding 1);
  // since owner question 7 = (b) only the net under the consequence list. The DB detail in brackets = the RT and
  // the handover time
  seg_outside: "Η πράξη θα άφηνε μια αλλαγή οχήματος έξω από τις ώρες του δρομολογίου — μετακίνησε ή αφαίρεσε πρώτα την αλλαγή",
  seg_cover: "Τα τμήματα οχήματος δεν καλύπτουν όλες τις ώρες του δρομολογίου — ανανέωσε τη σελίδα",
  seg_first: "Το ΑΡΧΙΚΟ τμήμα ξεκινά με το δρομολόγιο: δεν έχει ώρα, σημείο ή λόγο και δεν αφαιρείται — διόρθωσε το όχημά του",
  seg_copy: "Το όχημα του δρομολογίου αλλάζει μόνο από την ανάθεση ή την αλλαγή οχήματος — ανανέωσε τη σελίδα",
  seg_reason: "Η αλλαγή οχήματος θέλει λόγο",
  seg_cancel: "Τα τμήματα οχήματος δεν συμφωνούν με την ακύρωση του δρομολογίου — ανανέωσε τη σελίδα",
  seg_none: "Το δρομολόγιο έμεινε χωρίς τμήμα οχήματος — ανανέωσε τη σελίδα",
  seg_unassigned: "Δρομολόγιο με αλλαγή οχήματος έχει όχημα σε κάθε τμήμα — ανάθεσε πρώτα όχημα, ή χρησιμοποίησε «Καθαρισμός ανάθεσης»",
  seg_locked: "Ένα τμήμα οχήματος δεν πάει σε άλλο δρομολόγιο, και ένα που αφαιρέθηκε δεν αλλάζει",
  seg_many: "Το δρομολόγιο έχει αλλαγή οχήματος — άλλαξε το όχημα στο συγκεκριμένο τμήμα (ΑΡΧΙΚΟ, ΕΝΔΙΑΜΕΣΟ ή ΤΕΛΙΚΟ)",
  seg_gone: "Η αλλαγή οχήματος δεν υπάρχει πια — ανανέωσε τη σελίδα",
  seg_same: "Το νέο όχημα είναι το ίδιο με αυτό που ήδη εκτελεί — διάλεξε άλλο",
  seg_no_vehicle: "Η αλλαγή οχήματος θέλει φορτηγό ή συνεργάτη",
  // 074 — day L (F5, plan W3): the INSERT freeze of the old national model, the guard on the day itself, and a
  // bridge that could not re-cut its pieces after a change of the international order
  legacy_frozen: "Το παλιό μοντέλο εθνικών έκλεισε την ημέρα μετάβασης· νέα εθνικά μόνο από το Εβδομαδιαίο Εθνικών",
  bad_cutover_day: "Η ημέρα μετάβασης πρέπει να είναι Σάββατο στο μέλλον — ενημέρωσε τον Δημήτρη",
  bridge_recut: "Η αλλαγή της διεθνούς δεν περνά στα φορτία του Εβδομαδιαίου Εθνικών (τα κομμάτια δεν ξανακόβονται) — δες τη στάση στο Εβδομαδιαίο Εθνικών και ξαναδοκίμασε",
  // 098 + 099 — «Αλλαγή στον δρόμο» (owner 2/11, one menu entry; design PR #233): the COMMIT rules of the transfer
  // stop (098) and plan_transfer's own refusals (099). The DB detail in brackets is the piece or the place id.
  transfer_chain: "Φορτίο που ξεφορτώθηκε σε «Αλλαγή στον δρόμο» φορτώνεται μόνο από το φορτηγό που το παραλαμβάνει εκεί — ανανέωσε τη σελίδα",
  transfer_left: "Ένα φορτίο έμεινε στο σημείο της αλλαγής χωρίς φορτηγό — διάλεξε φορτηγό ή «περιμένει εκεί»",
  transfer_at_hub: "Στη Βέροια τα φορτία σπάνε και ανατίθενται από τον Πίνακα Βέροιας, όχι με «Αλλαγή στον δρόμο»",
  transfer_not_on_board: "Το φορτίο δεν είναι πάνω στο φορτηγό τις ώρες που δόθηκαν για «Αλλαγή στον δρόμο» — διάλεξε ώρα μέσα στη διαδρομή του",
  transfer_next_leg: "Το φορτίο έχει ήδη επόμενο φορτηγό από εκεί που ξεφορτώνει — άλλαξε πρώτα εκείνη την ανάθεση και μετά κάνε «Αλλαγή στον δρόμο»",
  // 132: what was counted at the delivery would be lost if the load changed truck before it
  transfer_delivered: "Οι παλέτες του φορτίου έχουν ήδη μετρηθεί στην παράδοση, άρα παραδόθηκε — «Αλλαγή στον δρόμο» γίνεται μόνο πριν μετρηθεί η παράδοση",
  // 102 — shared draft loads («Σύνθεση φορτίων», owner 2/11, design PR #236). draft_stale's detail = the draft and its
  // version now; piece_in_draft's = the piece and the draft that holds it, «:same» (this draft) or «:race» (another
  // person at the same moment): the screen words the draft from the detail («είναι ήδη στο Φορτίο 3»)
  draft_gone: "Το πρόχειρο δεν υπάρχει πια (σβήστηκε ή έγινε φορτίο) — ανανέωσε τη σελίδα",
  draft_stale: "Το πρόχειρο άλλαξε από άλλον — ξαναφόρτωσε τη σελίδα· τίποτα δεν γράφτηκε",
  draft_side: "Το φορτίο δεν ταιριάζει στο πρόχειρο: άλλη πλευρά (ΚΑΘΟΔΟΣ / ΑΝΟΔΟΣ) ή άλλο σημείο",
  draft_empty: "Το πρόχειρο δεν έχει φορτία — πρόσθεσε πρώτα φορτία",
  draft_pieces: "Τα φορτία του αιτήματος δεν είναι ακριβώς αυτά του πρόχειρου — ανανέωσε τη σελίδα",
  draft_not_ready: "Ένα φορτίο του πρόχειρου σβήστηκε, έσπασε, ανατέθηκε ή μετακινήθηκε — βγάλ' το πρώτα από το πρόχειρο",
  draft_piece_missing: "Το φορτίο δεν είναι πια σε αυτό το πρόχειρο — ανανέωσε τη σελίδα",
  piece_in_draft: "Το φορτίο είναι ήδη σε πρόχειρο — ανανέωσε τη σελίδα",
  // 121 — the national load board (owner 5/12). board_changed's detail = the point and when it was sent («out» = taken
  // back): the screen names who changed it from its own re-read, never from a code
  // 123: the same code refuses a load another person changed, so the words name no order (the detail = its key)
  board_changed: "Κάτι άλλαξε στον πίνακα από άλλον — ξαναδιαβάστηκε· τίποτα δεν γράφτηκε",
  board_in_use: "Η παραγγελία έχει ήδη φορτία ή σημάδια στον πίνακα — βγάλ' τα πρώτα και μετά πάρ' την πίσω",
  board_no_points: "Η παραγγελία δεν έχει σημεία για τα εθνικά — δεν μπαίνει στον πίνακα",
  // 123 — the board's loads (owner 5/12). board_short: a load or «δεν υπάρχουν» asks for more pallets of a point than
  // wait (the detail = point:missing); board_line: a line of the other side, of a point no longer live, or of an order
  // not sent to the board
  board_short: "Δεν περιμένουν τόσες παλέτες για αυτό το σημείο — ξαναδιαβάστηκε· τίποτα δεν γράφτηκε",
  board_line: "Μια γραμμή δεν ανήκει σε αυτή την κατεύθυνση ή η παραγγελία της δεν είναι πια στον πίνακα — τίποτα δεν γράφτηκε",
  // 124 — the undo of a join (owner 5/12, E2). The detail = trip:side, «:ran» when a point of it already ran or has a
  // local loading, «:paid» when the trip's payroll line has an amount, «:across» when a piece crosses to the other
  // side: one sentence, the screen re-reads either way
  board_unjoin: "Το φορτίο δεν βγαίνει πια χωριστά: δεν είναι μαζί με άλλο φορτίο του φορτηγού, ή κάτι του έχει ήδη γίνει (εκτελέστηκε ή έχει ποσό στη μισθοδοσία) — ξαναδιαβάστηκε· τίποτα δεν γράφτηκε",
  // 127 — «Τοπικό» (owner 6/12): the local driver of a local board load. The detail = trip:side
  board_local_gone: "Το φορτίο δεν υπάρχει πια στον πίνακα — ξαναδιαβάστηκε· τίποτα δεν γράφτηκε",
  board_not_local: "Το φορτίο δεν είναι πια «Τοπικό» — ξαναδιαβάστηκε· τίποτα δεν γράφτηκε",
  board_local_empty: "Το φορτίο δεν έχει σημεία φόρτωσης για τοπικό οδηγό — τίποτα δεν γράφτηκε"
};
const PLAN_CHECK_TEXT = {
  // 071 CHECKs on ct_round_trips (+ partner_needs_partner, live before 071:
  // a PARTNER cycle written by plan_* meets it too)
  rt_model: "Το δρομολόγιο είναι είτε του παλιού είτε του νέου Εβδομαδιαίου",
  rt_partner_rate: "Κόμιστρο μόνο σε δρομολόγιο συνεργάτη, και όχι αρνητικό",
  rt_v1_no_window: "Δρομολόγιο του παλιού Εβδομαδιαίου δεν έχει ώρες αρχής/τέλους",
  rt_v2_dates: "Οι ημέρες του δρομολογίου βγαίνουν από τις ώρες του — ανανέωσε τη σελίδα",
  rt_v2_scope: "Το Εβδομαδιαίο Εθνικών έχει μόνο εθνικά δρομολόγια",
  rt_v2_status: "Δρομολόγιο του Εβδομαδιαίου Εθνικών είναι μόνο «προγραμματισμένο» ή «ακυρωμένο»",
  rt_v2_window: "Το δρομολόγιο θέλει ώρα αρχής πριν από την ώρα τέλους",
  partner_needs_partner: "Δρομολόγιο συνεργάτη θέλει συνεργάτη",
  // shipments
  shipments_bridge_intl: "Γέφυρα VS υπάρχει μόνο από διεθνή παραγγελία",
  shipments_del: "Η διαγραφή αποστολής θέλει λόγο και χρήστη",
  shipments_ends: "Η αφετηρία και ο προορισμός της αποστολής είναι ίδιοι",
  shipments_intl_is_bridge: "Αποστολή διεθνούς υπάρχει μόνο ως γέφυρα VS",
  shipments_one_parent: "Η αποστολή ανήκει σε μία παραγγελία",
  shipments_pallets: "Οι παλέτες της αποστολής είναι πάνω από 0",
  shipments_shape: "Η αποστολή θέλει αφετηρία, προορισμό, παλέτες και παράθυρα",
  shipments_win: "Το παράθυρο της αποστολής είναι ανάποδα (τέλος πριν από αρχή)",
  // shipment_pieces
  pieces_del: "Η διαγραφή κομματιού θέλει λόγο και χρήστη",
  pieces_not_own_parent: "Ένα κομμάτι δεν είναι γονικό του εαυτού του",
  pieces_pallets: "Ένα κομμάτι έχει πάνω από 0 παλέτες",
  pieces_split_pair: "Το σπάσιμο γράφει ώρα και χρήστη μαζί",
  // rt_stops
  rt_stops_del: "Η διαγραφή στάσης θέλει λόγο και χρήστη",
  rt_stops_seq: "Η σειρά στάσης ξεκινά από 1",
  rt_stops_side: "Η στάση είναι ΚΑΘΟΔΟΣ ή ΑΝΟΔΟΣ",
  rt_stops_win: "Το παράθυρο της στάσης θέλει ώρα τέλους μετά την ώρα αρχής",
  // piece_legs
  piece_legs_del: "Η διαγραφή κίνησης θέλει λόγο και χρήστη",
  piece_legs_no: "Ο αριθμός κίνησης ξεκινά από 1",
  piece_legs_two_stops: "Η φόρτωση και η εκφόρτωση είναι διαφορετικές στάσεις",
  // plan_notices
  plan_notices_desk: "Η ειδοποίηση πάει στις Διεθνείς ή στις Εθνικές",
  plan_notices_kind: "Άγνωστο είδος ειδοποίησης",
  plan_notices_read_pair: "Το «διαβάστηκε» γράφει ώρα και χρήστη μαζί",
  // order_stops / local_moves (071 additions on live tables)
  order_stops_via_hub_intl: "Το «μέσω Βέροιας» υπάρχει μόνο σε στάση διεθνούς παραγγελίας",
  // 113: a point's position in its groupage
  order_stops_load_seq_pos: "Η σειρά σημείου στο groupage ξεκινά από 1 και μπαίνει μόνο σε σημείο διεθνούς παραγγελίας",
  // 111: the optional window of a stop
  order_stops_time_from_fmt: "Ώρα σε μορφή ΩΩ:ΛΛ (π.χ. 07:00)",
  order_stops_time_to_fmt: "Ώρα σε μορφή ΩΩ:ΛΛ (π.χ. 07:00)",
  local_moves_nat_loading: "Η τοπική φόρτωση εθνικών θέλει στάση και οδηγό, και είναι μόνο «ανατέθηκε» ή «ακυρώθηκε»",
  // 071 unique indexes (23505); local_moves_nat_loading_once answers local_exists instead
  piece_legs_live_no: "Το φορτίο έχει ήδη ζωντανή κίνηση με αυτόν τον αριθμό — ανανέωσε τη σελίδα",
  shipments_bridge_once: "Η στάση της διεθνούς έχει ήδη γέφυρα VS",
  pl_mov_leg_once: "Η κίνηση έχει ήδη γραμμή παλετών",
  locations_one_hub: "Υπάρχει ήδη τοποθεσία-κόμβος (Βέροια)",
  // 072b CHECKs on rt_vehicle_segments (the reason's VALUE is the CHECK's: an
  // unknown reason or «Άλλο» without its note reach the screen here)
  seg_type: "Το τμήμα είναι δικό μας φορτηγό ή συνεργάτης",
  seg_partner_needs_partner: "Τμήμα συνεργάτη θέλει συνεργάτη",
  seg_partner_no_vehicle: "Τμήμα συνεργάτη δεν έχει δικό μας φορτηγό, ρυμουλκούμενο ή οδηγό",
  seg_owned_no_partner: "Τμήμα με δικό μας φορτηγό δεν έχει συνεργάτη ή κόμιστρο",
  seg_partner_rate: "Το κόμιστρο του τμήματος δεν είναι αρνητικό",
  // 089 (P-7, owner 31/10 + 1/11): the ANODOS part of the fee (partner_rate = the whole fee, KATHODOU + ANODOU)
  seg_partner_rate_anodos: "Το κόμιστρο ΑΝΟΔΟΥ θέλει συνεργάτη και κόμιστρο ΚΑΘΟΔΟΥ· κανένα από τα δύο δεν είναι αρνητικό",
  seg_reason_list: "Άγνωστος λόγος αλλαγής οχήματος — διάλεξε από τη λίστα",
  seg_change_pair: "Η αλλαγή οχήματος θέλει σημείο και λόγο μαζί",
  seg_place_text: PLAN_RULE_TEXT.seg_place_text,
  seg_other_note: "Με λόγο «Άλλο» η σημείωση είναι υποχρεωτική",
  seg_del: "Η αφαίρεση τμήματος θέλει λόγο και χρήστη",
  // 098 / 099 CHECKs on rt_stops (the transfer stop). The reason's VALUE is 098's CHECK (one list), so an unknown
  // reason sent to POST /plan/transfer reaches the screen here
  rt_stops_transfer_reason: "Άγνωστος λόγος για «Αλλαγή στον δρόμο» — διάλεξε από τη λίστα",
  rt_stops_transfer_note: "Η σημείωση ανήκει σε στάση «Αλλαγή στον δρόμο» και δεν είναι κενή",
  rt_stops_transfer_waits: "Το «περιμένει εκεί» ανήκει σε στάση «Αλλαγή στον δρόμο»",
  rt_stops_transfer_place: "Γράψε το σημείο της αλλαγής (π.χ. «Λαμία, πρατήριο»)",
  // 102 CHECKs on plan_drafts / plan_draft_pieces
  plan_drafts_win: "Οι ώρες του πρόχειρου είναι από–έως με διαφορετικές ώρες, ή καμία (όλη η ημέρα)",
  plan_drafts_vehicle: "Το πρόχειρο έχει δικό μας φορτηγό ή συνεργάτη, όχι και τα δύο",
  plan_drafts_real: "Το «έγινε φορτίο» του πρόχειρου γράφει ώρα, χρήστη και δρομολόγιο μαζί — ανανέωσε τη σελίδα",
  plan_drafts_del: "Η διαγραφή πρόχειρου γράφει ώρα, χρήστη και λόγο μαζί",
  plan_drafts_end: "Ένα πρόχειρο ή σβήνεται ή γίνεται φορτίο, όχι και τα δύο — ανανέωσε τη σελίδα",
  plan_draft_pieces_rm: "Η αφαίρεση φορτίου από πρόχειρο γράφει ώρα, χρήστη και λόγο μαζί"
};
// 071/071b constraints that are the race floor under a 072 refusal of their own: they answer that refusal's code
// and text, whichever layer refused first (072's pre-check, the constraint at COMMIT, or the plan_rt_update dry
// run's preview.conflict). ONE table for stockRuleError, which planConflictRule reads too (K1 review r2, αρχή 3).
const PLAN_CONSTRAINT_CODE = {
  rt_v2_truck_once: "truck_busy",
  rt_v2_driver_once: "driver_busy",
  local_moves_nat_loading_once: "local_exists",
  // 102: one live draft per piece. plan_h_draft_add already catches the index as piece_in_draft «:race»; this is the
  // floor for any other path that would meet it
  plan_draft_pieces_one: "piece_in_draft"
};
function stockRuleError(e) {
  const pg = e && e.pg;
  if (!pg || typeof pg !== "object") return null;
  const code = String(pg.code || "");
  const message = String(pg.message || "");
  const hint = typeof pg.hint === "string" ? pg.hint : "";
  // 'local_relay:' (060): the hint is the marker, whatever SQLSTATE carried
  // it — a relay refusal must never fall back to the 500 path because of a
  // different errcode.
  if (hint.startsWith("local_relay:")) {
    const rc = hint.slice("local_relay:".length).trim();
    return {
      type: "LOCAL_RELAY_RULE",
      code: rc,
      message: Object.prototype.hasOwnProperty.call(RELAY_RULE_TEXT, rc) ? RELAY_RULE_TEXT[rc] : `Η τοπική κίνηση δεν αποθηκεύτηκε (${rc || "χωρίς κωδικό"}): ${message}`
    };
  }
  // 'plw:' (104, the week's «Ελέγχθηκε» mark): the hint is the marker, as for 'plan:'.
  if (hint.startsWith("plw:")) {
    const wc = hint.slice("plw:".length).trim();
    return { type: "PALLET_WEEK_RULE", code: wc, message: Object.prototype.hasOwnProperty.call(PLW_RULE_TEXT, wc) ? PLW_RULE_TEXT[wc] : `Το σημάδι της εβδομάδας δεν γράφτηκε (${wc || "χωρίς κωδικό"}): ${message}` };
  }
  // 'pln:' (107, «Χωρίς ανταλλαγή» of the pallets missing-delivery list): the hint is the marker, as for 'plw:'.
  if (hint.startsWith("pln:")) {
    const nc = hint.slice("pln:".length).trim();
    return { type: "PALLET_NOEX_RULE", code: nc, message: Object.prototype.hasOwnProperty.call(PLN_RULE_TEXT, nc) ? PLN_RULE_TEXT[nc] : `Το «Χωρίς ανταλλαγή» δεν γράφτηκε (${nc || "χωρίς κωδικό"}): ${message}` };
  }
  // 'plan:' (071/072): same rule — the hint is the marker, whatever SQLSTATE.
  // It must come BEFORE the 23514 branch: plan_chk raises with 23514 and a
  // message without «check constraint», which that branch would answer null.
  if (hint.startsWith("plan:")) {
    const pc = hint.slice("plan:".length).trim();
    const prefix = `plan rule broken: ${pc}:`;
    const detail = message.startsWith(prefix) ? message.slice(prefix.length).trim().slice(0, 120) : "";
    // Owner 8/11, messages without codes: the DB detail (an RT code, a piece or order id - ASCII by design, 072:97)
    // is never in the text a person reads. It travels apart as `detail` for the machines that read it (the drafts
    // screen names a draft from it, the log keeps it); the /plan/* handler turns an RT code into the trip in words
    // (planDetailWords). An unknown code keeps its name - a rule, not a record - and never the raw English message.
    // The screens that name a record from a detail read error.detail (core/plan-api.js keeps it): the drafts screen
    // for piece_in_draft (wn5_compose.js _words), the strip for rt_changed's «<role> <time>» (wn5_actions.js
    // _orderErr); both still read an older Worker's text, for a rollback. An unknown code keeps only its name.
    if (!Object.prototype.hasOwnProperty.call(PLAN_RULE_TEXT, pc)) {
      return { type: "PLAN_RULE", code: pc, message: `Η βάση αρνήθηκε την αλλαγή με κανόνα χωρίς κείμενο (${pc || "χωρίς κωδικό"}) — τίποτα δεν γράφτηκε· ενημέρωσε τον Δημήτρη`, detail };
    }
    return { type: "PLAN_RULE", code: pc, message: PLAN_RULE_TEXT[pc], detail };
  }
  // 111 not run yet (or rolled back) under this Worker: its hour columns are unknown (PGRST204 / 42703) or via_hub is
  // still NOT NULL (23502 on a «Via Hub» cleared to null). Said by name, never «Failed to update record» (principle 1).
  // Tied to order_stops by name: LOCAL MOVES has time_from / time_to too, and its errors are not 111's.
  if (/order_stops/.test(message) && ((/^(PGRST204|42703)$/.test(code) && /time_from|time_to/.test(message)) || (code === "23502" && /"via_hub"/.test(message)))) {
    return { type: "SCHEMA_BEHIND", code: "111_missing", message: "Η βάση δεν έχει ακόμη το migration 111 (ώρες και «μέσω Βέροιας» ανά στάση) — ο Worker μπήκε πριν από το SQL· τίποτα δεν γράφτηκε, ενημέρωσε τον Δημήτρη (111_missing)" };
  }
  // 113 not run yet (or rolled back, or PostgREST's schema cache not yet reloaded after it) under this Worker:
  // order_stops.load_seq is unknown (PGRST204 / 42703). Said by name, never a bare 500 (principle 1). The row that
  // named it was not written (one insert = one statement: a batch create of stops lands none of them; one PATCH = one
  // statement); in a batch PATCH the rows before it may have been (handleFacadeBatchUpdate sends one request per row),
  // and the rows after it are never sent: the text says the stops were not saved, «perhaps only the ones before it».
  if (/order_stops/.test(message) && /^(PGRST204|42703)$/.test(code) && /load_seq/.test(message)) {
    return { type: "SCHEMA_BEHIND", code: "113_missing", message: "Η βάση δεν βλέπει ακόμη τη σειρά σημείων στο groupage (migration 113 χωρίς εκτέλεση, ή χωρίς ανανέωση σχήματος μετά από αυτό)· η αποθήκευση των στάσεων σταμάτησε εδώ (η παραγγελία μπορεί να έχει ήδη αποθηκευτεί, και σε πολλές στάσεις μαζί οι πρώτες ίσως γράφτηκαν)· ενημέρωσε τον Δημήτρη πριν το ξαναπατήσεις (113_missing)" };
  }
  if (code === "23514") {
    // 'stock:' (057) only under 23514, as 057's stock_raise sends it — a
    // stock hint under another SQLSTATE keeps the 500 path (pinned in
    // stock-lots.test.mjs). Stock rules carry no `type`: stockRuleResponse
    // answers them as STOCK_RULE.
    if (hint.startsWith("stock:")) return { code: hint.slice(6), message };
    const m = /check constraint "([^"]+)"/.exec(message);
    if (!m) return null;
    if (Object.prototype.hasOwnProperty.call(STOCK_CHECK_TEXT, m[1])) {
      return { code: m[1], message: STOCK_CHECK_TEXT[m[1]] };
    }
    if (Object.prototype.hasOwnProperty.call(RELAY_CHECK_TEXT, m[1])) return { type: "LOCAL_RELAY_RULE", code: m[1], message: RELAY_CHECK_TEXT[m[1]] };
    // Before the generic local_moves_* line: local_moves_nat_loading is 071's.
    if (Object.prototype.hasOwnProperty.call(PLAN_CHECK_TEXT, m[1])) return { type: "PLAN_RULE", code: m[1], message: PLAN_CHECK_TEXT[m[1]] };
    if (m[1].startsWith("local_moves_")) {
      return { type: "LOCAL_RELAY_RULE", code: m[1], message: `Η τοπική κίνηση δεν αποθηκεύτηκε: κανόνας ${m[1]}` };
    }
    return null;
  }
  if (code === "23505" && /stock_lots_(order|nat)_live/.test(message)) {
    return { code: "lot_exists", message: "Η παραγγελία είναι ήδη παρτίδα" };
  }
  if (code === "23505" && /local_moves_relay_once/.test(message)) {
    return { type: "LOCAL_RELAY_RULE", code: "relay_exists", message: RELAY_RULE_TEXT.relay_exists };
  }
  if (code === "23505") {
    const u = /unique constraint "([^"]+)"/.exec(message);
    // the race floor under 072's own local_exists refusal: same code, same text (PLAN_CONSTRAINT_CODE)
    const pc = u && Object.prototype.hasOwnProperty.call(PLAN_CONSTRAINT_CODE, u[1]) ? PLAN_CONSTRAINT_CODE[u[1]] : null;
    if (pc) return { type: "PLAN_RULE", code: pc, message: PLAN_RULE_TEXT[pc] };
    if (u && Object.prototype.hasOwnProperty.call(PLAN_CHECK_TEXT, u[1])) return { type: "PLAN_RULE", code: u[1], message: PLAN_CHECK_TEXT[u[1]] };
    return null;
  }
  if (code === "23P01") {
    // 071b's EXCLUDE are DEFERRED: they speak at the RPC's COMMIT, without
    // the other cycle's code (072's pre-check names it; this is the net).
    // The same one lookup as 23505 above (review of PR #90, finding 11): no second copy of the names.
    const x = /exclusion constraint "([^"]+)"/.exec(message);
    const pc = x && Object.prototype.hasOwnProperty.call(PLAN_CONSTRAINT_CODE, x[1]) ? PLAN_CONSTRAINT_CODE[x[1]] : null;
    if (pc) return { type: "PLAN_RULE", code: pc, message: PLAN_RULE_TEXT[pc] };
    return null;
  }
  return null;
}
__name(stockRuleError, "stockRuleError");
// 422, not 400/500: the request was well-formed and the server is fine — the
// business rule said no, and the same request will be refused every time, so
// the front's _atRetry must not retry it (it retries 5xx only).
// `error.message` is what _atRetry toasts (object or string), so no front
// change is needed for the text; `code` lets a screen react to one rule
// (e.g. over_draw, same_driver) without parsing Greek; `type` names the
// family — STOCK_RULE (057, whose rules carry no type of their own) or
// LOCAL_RELAY_RULE (060).
function stockRuleResponse(rule, origin, env) {
  return jsonOk({ error: { type: rule.type || "STOCK_RULE", code: rule.code, message: rule.message } }, origin, env, 422);
}
__name(stockRuleResponse, "stockRuleResponse");
// F5 (plan W3): from day L the bridge triggers of 074 lock v5 rows inside a facade write on orders /
// order_stops, so a write can lose a lock to /plan/* (deadlock 40P01, serialization 40001, lock_timeout 55P03).
// The statement rolled back: nothing was kept, the same request can pass a moment later. 503 busy_retry, the code
// of /plan/* — never «Failed to update record» (a 500 that reads as broken). Any facade table: the SQLSTATE says
// «rolled back» whatever the table. Only where the request is ONE statement (a batch PATCH whose earlier rows
// landed keeps its 500).
// ONE list for both layers (handlePlan's busy_retry reads it too): deadlock, serialization, lock_timeout
var BUSY_SQLSTATE = /^(40P01|40001|55P03)$/;
function facadeBusy(e, origin, env) {
  const pg = e && e.pg && typeof e.pg === "object" ? e.pg : null;
  if (!pg || !BUSY_SQLSTATE.test(String(pg.code || ""))) return null;
  return jsonOk({ error: { type: "SERVER", code: "busy_retry", message: "Ταυτόχρονη αλλαγή από άλλον χρήστη — τίποτα δεν γράφτηκε· δοκίμασε ξανά" } }, origin, env, 503);
}
__name(facadeBusy, "facadeBusy");
// DEPLOY ORDER GUARD (060 → Worker → screens, coordinator D10 4/10/2026).
// This Worker names 060's columns (dl_v_entries.local_move_id in the payroll
// month read). Deployed before 060 — or left live after a 060 rollback — that
// read meets PostgREST 42703 (undefined column) and used to end as a generic
// «Costs request failed» 500, three retries, nothing naming the cause
// (αρχή 1). Recognised by the SQLSTATE in the message (dbSelectRaw keeps the
// first 200 chars of the PostgREST body, where "code" comes first) AND a 060
// column name, so an unrelated 42703 keeps today's path.
function schemaBehind060(e) {
  const msg = String((e && e.message) || "");
  return /"42703"/.test(msg) && /local_move_id|relay_info|move_kind/.test(msg);
}
__name(schemaBehind060, "schemaBehind060");
// A plain string error: /costs/* is read by ctFetch (modules/costs.js), which
// shows `data.error` as the message — an object there would read
// «[object Object]».
// The same guard for F3 (final review 26/10, W-7): this Worker reads 072b's v_rt_vehicle_windows (DKV preview and
// commit, for today's trips too) and 073's ct_v_rt_partner_cost / ct_cost_lines.partner_id. Deployed before them,
// PostgREST answers PGRST205 / 42P01 (no relation) or PGRST204 / 42703 (no column): said by name, never «Costs request
// failed». Recognised by the code AND an F3 name, so an unrelated error keeps today's path.
function schemaBehindF3(e) {
  const msg = `${String((e && e.message) || "")} ${JSON.stringify((e && e.pg) || {})}`;
  return /PGRST205|PGRST204|"42P01"|"42703"/.test(msg) && /v_rt_vehicle_windows|rt_vehicle_segments|ct_v_rt_partner_cost|partner_id/.test(msg);
}
__name(schemaBehindF3, "schemaBehindF3");
function schemaBehind060Response(origin, env) {
  return jsonError("Η βάση δεν έχει ακόμη το migration 060 (τοπικές παραδόσεις) — ο Worker μπήκε πριν από το SQL· ενημέρωσε τον Δημήτρη (060_missing)", 503, origin, env);
}
__name(schemaBehind060Response, "schemaBehind060Response");
// ── «_expect»: the «someone else changed it» check (Weekly Intl v4, §g.2) ──
// A PATCH may carry, as a TOP-LEVEL body key (never inside `fields`, so
// buildWriteRow never sees it and it is never logged as an unknown field),
// `_expect: {label: value-the-user-saw}`. If the row no longer holds what the
// user saw, the write is refused with a 409 and nothing is written. It is an
// indication, never a lock: when the Worker cannot read the row, the write
// goes ahead and says `_expectChecked: "skipped"` (a failed read must never
// block work at 06:00). Requests without `_expect` take exactly today's path.
var EXPECT_MAX_LABELS = 12;
// Columns that hold json/array values, per Postgres table. PostgREST has no
// reliable eq. filter for them, so the compare-and-set below cannot include
// them; an _expect on such a label is refused (400) at parse time instead of
// being checked outside the atomic match while the answer says checked.
// Measured 23/10/2026 from information_schema.columns (data_type ARRAY/json/
// jsonb) over every facade table. A column added later and missing here is
// still refused (400, logged) at the CAS step below, never checked silently.
var EXPECT_NON_SCALAR = { locations: ["tags"], workshops: ["aliases"], scan_examples: ["corrected"] };
// The comparator. It MUST stay equal to the front's WI4.sameValue: both run
// worker/test/fixtures/expect-vectors.json (one file, principle 3).
var EXPECT_DATE_LABELS = ["Loading DateTime", "Delivery DateTime", "VS CD Date"];
var EXPECT_CHECKBOX_LABELS = ["Is Partner Trip"];
// Strict on purpose: V8's Date.parse accepts strings like '12' or 'AB 1 2',
// so a looser rule would make two different plates «equal» and hide a real
// conflict. Only date labels, and only when BOTH sides match, compare by time.
var EXPECT_ISO_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;
function expectEpoch(s) {
  let v = s;
  // A datetime without a zone is read as UTC, the way Postgres (session
  // timezone UTC) stores it. Left to Date.parse, it would be LOCAL time, so a
  // browser in Athens and the Worker (UTC) would disagree on the same pair.
  if (v.includes("T") && !/(Z|[+-]\d{2}:?\d{2})$/.test(v)) v += "Z";
  v = v.replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
  return Date.parse(v);
}
__name(expectEpoch, "expectEpoch");
function expectSame(label, a, b) {
  if (EXPECT_CHECKBOX_LABELS.includes(label)) {
    // A nullable boolean that rt_sync coalesces to false: absent ≡ false.
    if (a === false) a = null;
    if (b === false) b = null;
  }
  const empty = /* @__PURE__ */ __name((v) => v === null || v === void 0 || v === "" || Array.isArray(v) && v.length === 0, "empty");
  if (empty(a) && empty(b)) return true;
  if (empty(a) || empty(b)) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    const norm = /* @__PURE__ */ __name((v) => (Array.isArray(v) ? v : [v]).map((x) => String(x).trim()).sort().join("\0"), "norm");
    return norm(a) === norm(b);
  }
  if (typeof a === "number" || typeof b === "number") {
    const num = /* @__PURE__ */ __name((v) => typeof v === "number" ? v : String(v).trim() === "" ? NaN : Number(v), "num");
    const na = num(a), nb = num(b);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na === nb;
  }
  if (EXPECT_DATE_LABELS.includes(label) && typeof a === "string" && typeof b === "string" && EXPECT_ISO_RE.test(a.trim()) && EXPECT_ISO_RE.test(b.trim())) {
    const ea = expectEpoch(a.trim()), eb = expectEpoch(b.trim());
    if (Number.isFinite(ea) && Number.isFinite(eb)) return ea === eb;
  }
  if (typeof a === "object" || typeof b === "object") return JSON.stringify(a) === JSON.stringify(b);
  return String(a).trim() === String(b).trim();
}
__name(expectSame, "expectSame");
// label → {column, readLabel}. Labels are canonicalised before comparing:
// ORDERS has two labels on ONE column ('Cross-dock Date' and 'VS CD Date'),
// and columnToLabel keeps only the last, so the shaped record carries
// 'VS CD Date' only. Without this step an _expect on 'Cross-dock Date' (a
// valid label) would always conflict. Link labels are emitted as they are by
// resolveLinksOnRead, so they are their own read label. null = not a label of
// this table (→ 400: a typo must never switch the check off silently).
function expectCanon(cfg, label) {
  const column = cfg.fields[label] || (cfg.aliases || {})[label];
  if (column) {
    const readLabel = columnToLabel(cfg)[column];
    return readLabel ? { column, readLabel } : null;
  }
  const link = (cfg.links || {})[label];
  if (link) return { column: link.column, readLabel: label, link: true };
  return null;
}
__name(expectCanon, "expectCanon");
// Validates body._expect. Returns {labels, canon} or {error}.
function expectParse(cfg, raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { error: "_expect must be an object of labels" };
  const labels = Object.keys(raw);
  if (!labels.length) return { error: "_expect is empty" };
  if (labels.length > EXPECT_MAX_LABELS) return { error: `_expect has more than ${EXPECT_MAX_LABELS} labels` };
  const canon = {};
  for (const label of labels) {
    const c = expectCanon(cfg, label);
    if (!c) return { error: `_expect: unknown label «${label}»` };
    if ((EXPECT_NON_SCALAR[cfg.pg] || []).includes(c.column)) return { error: `_expect: label «${label}» holds a list/json value and cannot be checked` };
    canon[label] = c;
  }
  return { labels, canon };
}
__name(expectParse, "expectParse");
// The newest audit row on this record that changed one of `columns`.
// Both key styles: Worker rows store record_id = legacy id (after_data as
// JSON text), trigger rows store id::text (jsonb, actor «trigger:…», role
// «system»). No row → by/at null: the dialog then says «άλλαξε από τότε που
// το άνοιξες» instead of guessing a colleague from yesterday. A name is
// returned only to the roles that read /audit today (AUDIT_READERS); every
// other role gets 'user' — no role gains anything through this path.
async function expectAttribution(env, cfg, recId, beforeRow, columns, callerRole) {
  try {
    const quote = /* @__PURE__ */ __name((v) => `"${String(v).replace(/["\\]/g, (m) => "\\" + m)}"`, "quote");
    const keys = [quote(recId)];
    if (beforeRow && beforeRow.id != null) keys.push(quote(beforeRow.id));
    const params = new URLSearchParams();
    params.set("select", "actor,role,created_at,before_data,after_data");
    params.set("table_name", `eq.${cfg.pg}`);
    params.set("record_id", `in.(${keys.join(",")})`);
    params.set("order", "created_at.desc");
    params.set("limit", "50");
    const { rows } = await dbSelectRaw(env, "audit_log", params);
    const parse = /* @__PURE__ */ __name((v) => {
      if (typeof v !== "string") return v && typeof v === "object" ? v : null;
      try { return JSON.parse(v); } catch { return null; }
    }, "parse");
    for (const r of rows || []) {
      const b = parse(r.before_data) || {}, a = parse(r.after_data) || {};
      const touched = columns.some((c) => (c in a || c in b) && JSON.stringify(a[c] ?? null) !== JSON.stringify(b[c] ?? null));
      if (!touched) continue;
      const actor = String(r.actor || "");
      const auto = r.role === "system" || actor.startsWith("trigger:") || actor.startsWith("migration:");
      const by = auto ? "auto" : AUDIT_READERS.includes(callerRole) ? actor : "user";
      return { by, at: r.created_at || null };
    }
  } catch (e) {
    console.error(`EXPECT attribution read failed ${cfg.pg} ${recId}`, e.message);
  }
  return { by: null, at: null };
}
__name(expectAttribution, "expectAttribution");
// The labels whose value the user would lose: the server no longer holds what
// the user saw AND the user is not writing what the server already holds (if
// the server already has the user's value, nothing can be lost — most own-
// cascade false positives, e.g. a trigger that already set the same truck).
function expectDiff(exp, labels, canon, cur, bodyByColumn) {
  return labels.filter((l) => {
    const now = cur.fields[canon[l].readLabel];
    if (expectSame(l, exp[l], now)) return false;
    const col = canon[l].column;
    if (Object.prototype.hasOwnProperty.call(bodyByColumn, col) && expectSame(l, bodyByColumn[col], now)) return false;
    return true;
  });
}
__name(expectDiff, "expectDiff");
// The 409 body, in the caller's own labels. A value the row does not hold is
// an explicit null, so «Γράψε τη δική μου» can resend _expect = current and
// still check every label.
function expectConflictBody(fields, labels, canon, cur, attribution) {
  const current = {};
  for (const l of labels) {
    const v = cur ? cur.fields[canon[l].readLabel] : void 0;
    current[l] = v === void 0 ? null : v;
  }
  return { error: { type: "conflict", fields, by: attribution.by, at: attribution.at, current } };
}
__name(expectConflictBody, "expectConflictBody");
// The cfg the check shapes the row with: the full field map (so canonical
// read labels match), only the links of the labels being checked (one
// resolve per checked link table instead of every link of ORDERS), and no
// computed re-read (an _expect label is a field, alias or link, never computed).
function expectShapeCfg(cfg, labels, canon) {
  const links = {};
  for (const l of labels) if (canon[l].link) links[l] = cfg.links[l];
  return { ...cfg, computed: void 0, links };
}
__name(expectShapeCfg, "expectShapeCfg");
async function handleFacadeUpdate(request, tableId, recId, origin, env, ctx) {
  const { res, caller, cfg } = await authorizeWrite(request, tableId, "PATCH", origin, env);
  if (res) return res;
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400, origin, env);
  }
  const closed = legacyClosedRefusal(cfg.pg, caller.role, "PATCH", [body && body.fields], origin, env);
  if (closed) return closed;
  // `_expect` is validated before anything else happens: a bad one is a 400
  // with no side effect, never a write that silently skipped the check.
  let expect = null;
  if (body && body._expect !== void 0) {
    expect = expectParse(cfg, body._expect);
    if (expect.error) return jsonError(expect.error, 400, origin, env);
  }
  const { row: patch, error, dropped } = await buildWriteRow(cfg, body.fields, origin, env);
  // This is the deadliest shape of the bug: one good field + one wrong field
  // = 200 OK with the wrong one gone (daily_ops VS orders lost dates this
  // way for weeks). The trace below is what finally makes it visible.
  logUnknownFields(env, ctx, {
    table: cfg.pg,
    kind: "write",
    method: "PATCH",
    role: caller.role,
    actor: caller.sub,
    path: new URL(request.url).pathname
  }, dropped);
  if (error) return error;
  if (Object.keys(patch).length === 0) {
    return jsonError("No writable fields in request", 400, origin, env);
  }
  const stampErr = applyServerStamps(cfg, patch, caller);
  if (stampErr) return jsonError(stampErr, 400, origin, env);
  // Διαβάζεται ΠΡΙΝ το dbUpdate — μετά δεν υπάρχει τρόπος να ανακτηθεί.
  const before = await readRowBefore(env, cfg.pg, recId);
  const owned = planOwnedRefusal(cfg, before, origin, env);
  if (owned) return owned;
  const rowClosed = legacyRowRefusal(cfg.pg, caller.role, [before], origin, env);
  if (rowClosed) return rowClosed;
  if (before === void 0 && invoiceNeedsBefore(cfg.pg, patch)) {
    return jsonError("Η τιμολόγηση δεν επαληθεύτηκε (η παραγγελία δεν διαβάστηκε) — ξαναδοκίμασε", 503, origin, env);
  }
  const invErr = invoiceMarkError(cfg.pg, patch, before);
  if (invErr) return jsonError(invErr, 422, origin, env);
  // _expectChecked: true (checked) | "skipped" (could not check) | undefined
  // (no _expect: today's path and today's response, byte for byte).
  let expectChecked;
  let cas = null;
  if (expect) {
    if (before === void 0) {
      // The before-read failed: write as today, say so (the front shows a quiet note).
      expectChecked = "skipped";
    } else if (before !== null) {
      // before === null (no such row) falls through to today's 404 path.
      const { labels, canon } = expect;
      const shapeCfg = expectShapeCfg(cfg, labels, canon);
      let cur = null;
      try {
        cur = await shapeOneStrict(before, shapeCfg, env);
      } catch (e) {
        console.error(`EXPECT shape failed ${cfg.name} ${recId}`, e.message);
        expectChecked = "skipped";
      }
      if (cur) {
        const bodyByColumn = {};
        for (const [label, value] of Object.entries(body.fields || {})) {
          const c = expectCanon(cfg, label);
          if (c) bodyByColumn[c.column] = value;
        }
        const diff = expectDiff(body._expect, labels, canon, cur, bodyByColumn);
        if (diff.length) {
          const who = await expectAttribution(env, cfg, recId, before, diff.map((l) => canon[l].column), caller.role);
          return jsonOk(expectConflictBody(diff, labels, canon, cur, who), origin, env, 409);
        }
        // Atomic compare-and-set (same idea as the stock-lot charge write):
        // the PATCH matches only while every checked column still holds the
        // raw value just read, so no check-then-write window remains and the
        // request count stays the same. A column the user writes with the
        // value the server already holds cannot be lost, so it is left out.
        const params = new URLSearchParams();
        params.set("legacy_id", `eq.${recId}`);
        const casColumns = [];
        for (const l of labels) {
          const col = canon[l].column;
          if (casColumns.includes(col)) continue;
          if (Object.prototype.hasOwnProperty.call(bodyByColumn, col) && expectSame(l, bodyByColumn[col], cur.fields[canon[l].readLabel])) continue;
          const raw = before[col];
          // Backstop for EXPECT_NON_SCALAR drifting from the schema: a json/
          // array value has no reliable eq. filter, and leaving it out of the
          // match while answering _expectChecked:true would claim a check
          // that never happened. Refused, nothing written, logged.
          if (raw !== null && typeof raw === "object") {
            console.error(`EXPECT non-scalar column not in EXPECT_NON_SCALAR ${cfg.pg}.${col}`);
            return jsonError(`_expect: label «${l}» holds a list/json value and cannot be checked`, 400, origin, env);
          }
          params.append(col, raw === null || raw === void 0 ? "is.null" : `eq.${raw}`);
          casColumns.push(col);
        }
        cas = { params, cur, labels, canon, bodyByColumn, casColumns };
        expectChecked = true;
      }
    }
  }
  let updated;
  try {
    updated = cas ? await dbUpdateWhere(env, cfg.pg, cas.params, patch) : await dbUpdate(env, cfg.pg, "legacy_id", recId, patch);
  } catch (e) {
    console.error(`PATCH facade ${cfg.name}`, e.message);
    const rule = stockRuleError(e);
    if (rule) return stockRuleResponse(rule, origin, env);
    const busy = facadeBusy(e, origin, env);
    if (busy) return busy;
    return jsonError("Failed to update record", 500, origin, env);
  }
  if (!updated && cas) {
    // The row changed between the read and the write: the same 409, nothing
    // written. The row is read again so the dialog shows what it holds NOW;
    // answering with the value read before would make «Γράψε τη δική μου»
    // resend a stale _expect and fail forever.
    const after = await readRowBefore(env, cfg.pg, recId);
    if (after === null) return jsonError("Record not found", 404, origin, env);
    const { labels, canon, bodyByColumn } = cas;
    let now = null;
    if (after !== void 0) {
      try {
        now = await shapeOneStrict(after, expectShapeCfg(cfg, labels, canon), env);
      } catch (e) {
        console.error(`EXPECT re-shape failed ${cfg.name} ${recId}`, e.message);
      }
    }
    let diff = now ? expectDiff(body._expect, labels, canon, now, bodyByColumn) : [];
    if (!diff.length) {
      // 0 rows yet no visible difference: say which columns were matched,
      // and leave a trace — this must never pass silently (principle 1).
      console.error(`EXPECT CAS matched 0 rows ${cfg.name} ${recId}`, cas.casColumns.join(","));
      diff = labels.filter((l) => cas.casColumns.includes(canon[l].column));
      if (!diff.length) diff = labels.slice();
    }
    const who = await expectAttribution(env, cfg, recId, after || before, diff.map((l) => canon[l].column), caller.role);
    // If the re-read failed, `current` is the value read before: a resend
    // with it can only 409 again, it can never overwrite.
    return jsonOk(expectConflictBody(diff, labels, canon, now || cas.cur, who), origin, env, 409);
  }
  if (!updated) {
    return jsonError("Record not found", 404, origin, env);
  }
  await audit(env, {
    actor: caller.sub,
    role: caller.role,
    action: "update",
    table: cfg.pg,
    recordId: recId,
    before: before ?? null,
    after: updated
  });
  const record = await shapeOneWithLinks(updated, cfg, env);
  // The front detects an old Worker by the ABSENCE of this key on a 2xx answer
  // to a request that carried _expect (window.TMS_EXPECT_LIVE = false).
  if (expectChecked !== void 0) record._expectChecked = expectChecked;
  return jsonOk(record, origin, env);
}
__name(handleFacadeUpdate, "handleFacadeUpdate");
// Scoped DELETE (owner 7/9/2026): a dispatcher may soft-delete an ORDER only
// when it is a split LEG (parent_order_id set) — «Ένωση ξανά» on the Weekly
// board removes the two legs and hands the assignment back to the parent.
// Deleting a customer order stays owner-only («το DELETE μένει στενό», 23/8).
// The row is read first, so the scope can never widen to any other order.
// NOTE (T162, 4/12/2026): no ORDERS delete reaches this any more. The router sends every ORDERS DELETE to
// handleOrderCascadeDelete, where ORDER_DELETE_ROLES (owner, dispatcher) decides; this scope is kept for history.
const SCOPED_DELETE = { orders: { dispatcher: (row) => row.parent_order_id != null } };
async function authorizeScopedDelete(request, tableId, recId, origin, env) {
  const caller = await getCaller(request, env);
  if (!caller) return { res: jsonError("Unauthorized", 401, origin, env) };
  const cfg = tableConfig(tableId);
  if (!cfg) return { res: jsonError("Table not available on this backend", 404, origin, env) };
  if (can(caller.role, cfg.pg, "DELETE")) return { caller, cfg };
  const scope = SCOPED_DELETE[cfg.pg] && SCOPED_DELETE[cfg.pg][caller.role];
  if (scope) {
    const q = new URLSearchParams({ select: "id,parent_order_id", legacy_id: `eq.${recId}`, limit: "1" });
    const found = await dbSelectRaw(env, cfg.pg, q);
    if (found.rows && found.rows.length && scope(found.rows[0])) return { caller, cfg };
  }
  return { res: jsonError("Forbidden", 403, origin, env) };
}
__name(authorizeScopedDelete, "authorizeScopedDelete");
async function handleFacadeDelete(request, tableId, recId, origin, env) {
  const { res, caller, cfg } = await authorizeScopedDelete(request, tableId, recId, origin, env);
  if (res) return res;
  const closed = legacyClosedRefusal(cfg.pg, caller.role, "DELETE", [], origin, env);
  if (closed) return closed;
  // read only for a table with v5 rows (finding 2), or a legacy row rule that applies (F5): every other DELETE keeps
  // its one request
  if (cfg.planOwned || legacyRowsApply(cfg.pg, caller.role)) {
    const before = await readRowBefore(env, cfg.pg, recId);
    const owned = planOwnedRefusal(cfg, before, origin, env);
    if (owned) return owned;
    const rowClosed = legacyRowRefusal(cfg.pg, caller.role, [before], origin, env);
    if (rowClosed) return rowClosed;
  }
  let deleted;
  // A table with serverStamps also records who deleted it (T245: the owner reaches tblDriverAvail DELETE through «*»)
  const softDelete = { deleted_at: (/* @__PURE__ */ new Date()).toISOString() };
  applyServerStamps(cfg, softDelete, caller);
  try {
    deleted = await dbUpdate(env, cfg.pg, "legacy_id", recId, softDelete);
  } catch (e) {
    console.error(`DELETE facade ${cfg.name}`, e.message);
    // e.g. unmarking a lot that already has pieces (stock_guard_lots).
    const rule = stockRuleError(e);
    if (rule) return stockRuleResponse(rule, origin, env);
    const busy = facadeBusy(e, origin, env);
    if (busy) return busy;
    return jsonError("Failed to delete record", 500, origin, env);
  }
  if (!deleted) {
    return jsonError("Record not found", 404, origin, env);
  }
  await audit(env, {
    actor: caller.sub,
    role: caller.role,
    action: "delete",
    table: cfg.pg,
    recordId: recId,
    before: deleted
    // the row as it was when soft-deleted
  });
  return jsonOk({ id: recId, deleted: true }, origin, env);
}
__name(handleFacadeDelete, "handleFacadeDelete");
// T162 (ValueDriven 4/12/2026): the roles that delete an order. Deploy marker: worker-guard --odr 1.
var ORDER_DELETE_ROLES = ["owner", "dispatcher", "accountant"];
async function handleOrderCascadeDelete(request, tableId, recId, origin, env) {
  const caller = await getCaller(request, env);
  if (!caller) return jsonError("Unauthorized", 401, origin, env);
  const cfg = tableConfig(tableId);
  if (!cfg) return jsonError("Table not available on this backend", 404, origin, env);
  // Owner, dispatcher and accountant delete an order (owner, email 4/12/2026: «Και Accountant»; ops T162), on the
  // international and the national side alike. PATCH no longer implies delete: management keeps its broad PATCH (23/8
  // lock) and deletes nothing. The front hides «Διαγραφή» for the other roles (_INTL_DELETE_ROLES, _NATL_DELETE_ROLES).
  if (!ORDER_DELETE_ROLES.includes(caller.role)) {
    return jsonError("Παραγγελία σβήνουν μόνο owner, dispatcher και accountant", 403, origin, env);
  }
  // E19 (spec §5, plan W6): deleting an international VS empties what its bridges hold in v5 (pieces on cycles,
  // a cycle with payroll). The DB lists it first (074a order_delete_preview, the list shape of 072's
  // plan_h_confirm); a non-empty list needs the token the user saw: none → 428 with the list, another → 422
  // stale_confirm, nothing deleted. An empty list goes on as today: 0 bridges before day L, so this changes no
  // delete until then. delete_order_cascade itself is unchanged. Two transactions: a leg put on the order in the
  // milliseconds between them is not in the list (accepted; the cascade's own audit row names every step).
  // A missing preview is a 503, never a delete without it (αρχή 5): after day L it would empty cycles unasked.
  const sentToken = new URL(request.url).searchParams.get("confirm_token");
  let preview;
  try {
    preview = await dbRpc(env, "order_delete_preview", { p_order_legacy_id: recId, p_role: caller.role });
  } catch (e) {
    console.error(`cascade-delete ORDERS ${recId}: preview`, e.message);
    const pg = e && e.pg && typeof e.pg === "object" ? e.pg : null;
    if (pg && (pg.code === "PGRST202" || (pg.code === "42883" && /\border_delete_preview\b/.test(String(pg.message || ""))))) {
      return jsonOk({ error: { type: "SCHEMA_BEHIND", code: "schema_behind", message: "Η βάση δεν έχει ακόμη το migration 074a (λίστα συνεπειών διαγραφής) — η παραγγελία δεν σβήστηκε· ενημέρωσε τον Δημήτρη" } }, origin, env, 503);
    }
    const busy = facadeBusy(e, origin, env);
    if (busy) return busy;
    return jsonError("Failed to delete order: the list of consequences could not be read — nothing was deleted", 500, origin, env);
  }
  const consequences = preview && typeof preview === "object" && Array.isArray(preview.consequences) ? preview.consequences : null;
  if (consequences === null) {
    console.error(`cascade-delete ORDERS ${recId}: preview answered`, String(JSON.stringify(preview)).slice(0, 200));
    return jsonError("Failed to delete order: the list of consequences could not be read — nothing was deleted", 500, origin, env);
  }
  if (consequences.length) {
    // the DB cuts amounts by p_role; the same tripwire as /plan/* (PLAN_MONEY_KEYS): never forwarded to another role
    if (!PLAN_MONEY_ROLES.includes(caller.role) && planHasAmount(consequences)) {
      console.error(`cascade-delete ORDERS ${recId}: the preview answered an amount to role ${caller.role}`);
      return jsonError("Failed to delete order: the list of consequences carried amounts for this role — nothing was deleted", 500, origin, env);
    }
    const shown = { consequences, confirm_token: preview.confirm_token ?? null };
    if (sentToken === null) {
      return jsonOk({ error: { type: "PLAN_RULE", code: "need_token", message: PLAN_RULE_TEXT.need_token }, preview: shown }, origin, env, 428);
    }
    if (typeof preview.confirm_token !== "string" || sentToken !== preview.confirm_token) {
      return jsonOk({ error: { type: "PLAN_RULE", code: "stale_confirm", message: PLAN_RULE_TEXT.stale_confirm }, preview: shown }, origin, env, 422);
    }
  }
  let summary;
  try {
    summary = await dbRpc(env, "delete_order_cascade", { p_order_legacy_id: recId });
  } catch (e) {
    console.error(`cascade-delete ORDERS ${recId}`, e.message);
    // e.g. deleting a lot's source order while it has pieces, or a piece on
    // a truck: the RPC is one transaction, so the refusal rolled back every
    // cascade step too — nothing was touched.
    const rule = stockRuleError(e);
    if (rule) return stockRuleResponse(rule, origin, env);
    const busy = facadeBusy(e, origin, env);
    if (busy) return busy;
    return jsonError("Failed to delete order", 500, origin, env);
  }
  if (!summary || summary.order_found === false) {
    return jsonError("Record not found", 404, origin, env);
  }
  await audit(env, {
    actor: caller.sub,
    role: caller.role,
    action: "cascade_delete",
    table: cfg.pg,
    recordId: recId,
    after: summary
    // per-step counts, the accountable record of what the cascade touched
  });
  return jsonOk({ id: recId, deleted: true, cascade: summary }, origin, env);
}
__name(handleOrderCascadeDelete, "handleOrderCascadeDelete");

// src/index.js
// Shared PostgREST helpers, carried over from the parked branch together
// with the pallets transfer (24/8/2026). ctDbPatch/ctPick are shared by
// design: the future costs transfer must NOT redeclare them.
// w11 θέμα 0 (owner 21/9): the manual lines (doc_id IS NULL) a statement may
// repeat — same vehicles, ±1 day around the lines' dates. One query per
// import (in.(...) over the RT ids and truck ids of the batch), never per line.
async function dlManualCandidates(env, lines) {
  const rtIds = [...new Set((lines || []).map((l) => l.rt_id).filter((v) => v != null))];
  const truckIds = [...new Set((lines || []).map((l) => l.truck_id).filter((v) => v != null))];
  if (!rtIds.length && !truckIds.length) return [];
  const dates = (lines || []).map((l) => l.line_date || l.service_date).filter(Boolean).sort();
  if (!dates.length) return [];
  const shift = (iso, d) => new Date(Date.parse(String(iso).slice(0, 10)) + d * 86400000).toISOString().slice(0, 10);
  const params = new URLSearchParams({ select: "id,rt_id,truck_id,category,line_date,liters,net,vat,note,pay_source,created_by,doc_id", doc_id: "is.null" });
  params.append("line_date", `gte.${shift(dates[0], -1)}`);
  params.append("line_date", `lte.${shift(dates[dates.length - 1], 1)}`);
  const ors = [];
  if (rtIds.length) ors.push(`rt_id.in.(${rtIds.join(",")})`);
  if (truckIds.length) ors.push(`truck_id.in.(${truckIds.join(",")})`);
  params.set("or", `(${ors.join(",")})`);
  params.set("limit", "2000");
  return (await dbSelectRaw(env, "ct_cost_lines", params)).rows;
}

// 042 (owner 21/9/2026, w11 request 3 — variant A): «Μετρητά Μ» of a round
// trip = Σ of its CASH cost lines, written by the DB trigger dl_cash_sync. The
// DB trigger dl_cash_lock refuses a hand-typed `expenses` on such an RT on
// EVERY path; this lookup lets the two ledger routes answer with a 400 that
// says why, instead of the generic 500 the trigger's exception would become.
async function dlCashLines(env, rtId) {
  const { rows } = await dbSelectRaw(env, "ct_cost_lines", new URLSearchParams({ select: "net,vat", rt_id: `eq.${rtId}`, pay_source: "eq.CASH" }));
  return { n: rows.length, sum: rows.reduce((a, l) => a + Number(l.net || 0) + Number(l.vat || 0), 0) };
}
function dlCashLockError(cash, origin, env) {
  return jsonError(`expenses: Μετρητά Μ = γραμμές μετρητών του δρομολογίου (${cash.n} ${cash.n === 1 ? "γραμμή" : "γραμμές"}, ${cash.sum.toFixed(2)} €) — καταχώρησε ή διόρθωσε τη γραμμή στα Έξοδα Δρομολογίων`, 400, origin, env);
}

async function ctDbPatch(env, table, filter, patch) {
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${table}?${filter}`, {
    method: "PATCH",
    headers: {
      apikey: env.SUPABASE_SERVICE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "return=representation"
    },
    body: JSON.stringify(patch)
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    const err = new Error(`ctDbPatch ${table} ${res.status}: ${detail.slice(0, 200)}`);
    // ONE capture of the parsed PostgREST error (as dbUpdate/dbInsert do) for
    // every costs PATCH that maps a DB refusal through stockRuleError():
    // PATCH /costs/stock-lots (057 stock_guard_lots → Greek 422 instead of a
    // generic 500) and the ledger PATCH (060 hint from dl_local_line_guard →
    // 409). A long `details` can push the hint past the 200-char cut above.
    // Callers that never look at e.pg are unaffected.
    try { err.pg = JSON.parse(detail); } catch {}
    throw err;
  }
  const rows = await res.json();
  return rows[0] || null;
}
// Q6-1 (owner 26/10, money): «a cycle with two PARTNER segments costs the SUM of the segments' partner rates; a
// partner's invoice replaces ONLY that partner's own rate» (073 ct_v_rt_partner_cost). A partner_rate line may name
// its partner (ct_cost_lines.partner_id, 073); on a v5 cycle the name must be one of the partners of its live PARTNER
// segments, and with two or more of them a line must name one - written here, at the moment the line is written
// (principle 6). The view still counts a line that names nobody (money is never dropped), and replaces no rate with
// it. Today's round trips (model 1) and lines of any other category take today's path.
// Final round 2 (26/10, finding 2): a line that names nobody on a cycle with exactly ONE partner is stamped with that
// partner ({ partner_id } back to the caller, written with the line). Left unnamed, the view read it as that partner's
// only while the cycle had one: a later handover to a second partner turned it into an unmatched row - counted on top
// of the first partner's rate (300 + 280 + 200 instead of 480) - and nothing said so. Refusals come back as
// { status, message }; { partner_id } = write this value (null clears it); null = nothing to do.
// Final round 3 (26/10, review finding 1): the name already ON the row (opts.stored - the PATCH body sent none) is
// derived, not sticky. No screen sends partner_id, so a stored name that no longer fits made every later edit 400/409
// (recategorise, move to another cycle, even a note after the segment's partner was corrected 7 -> 9) and the only
// way out was SQL. A stored name is kept while it is still one of the cycle's partners (a valid name is never asked
// for again: no screen can give it); otherwise it is derived again - the single partner of a one-partner cycle, null
// off partner_rate or (on a move, opts.moved) off a v5 cycle, the same 409 «pick one» on a cycle with two or more.
// A v5 cycle with no PARTNER segment keeps it: the line is unmatched either way and B-94 names the cycle.
// Limit (final round 4, review r3 finding 1): this treats EVERY stored name as a Worker stamp - true only while no
// screen sends partner_id. It cannot tell a stamp from a name a person gave, nor a partner corrected 7 -> 9 from a
// partner 7 who was removed but still invoices (a cancellation fee): either way the next edit makes the invoice the
// remaining partner's, which replaces that partner's rate and understates the cost with B-94 green. So B-94's next
// asks whose the invoice is first (a removed partner's goes to «Λοιπά», never saved as a rate), and plan D-17 makes
// F4's partner picker mark a given name as given - never derived again here - and let partner_id through the
// doc_id lock of PATCH, before the plan writes open (the guard counts that switch's literal, so it is not named here).
async function ctPartnerLineCheck(env, line, opts = {}) {
  const stored = !!opts.stored && line.partner_id != null;
  if (stored && line.category !== "partner_rate") return { partner_id: null };
  if (line.partner_id != null && !stored) {
    if (!Number.isSafeInteger(line.partner_id) || line.partner_id <= 0) return { status: 400, message: "partner_id: ο συνεργάτης θέλει ακέραιο id" };
    if (line.category !== "partner_rate") return { status: 400, message: "partner_id μόνο σε γραμμή «Κόμιστρο συνεργάτη» (partner_rate)" };
  }
  if (line.category !== "partner_rate" || line.rt_id == null) return stored && opts.moved ? { partner_id: null } : null;
  const rt = (await dbSelectRaw(env, "ct_round_trips", new URLSearchParams({ select: "id,model", id: `eq.${line.rt_id}` }))).rows[0];
  if (!rt || rt.model !== 2) return stored && opts.moved ? { partner_id: null } : null;
  const segs = (await dbSelectRaw(env, "rt_vehicle_segments", new URLSearchParams({ select: "partner_id", rt_id: `eq.${rt.id}`, trip_type: "eq.PARTNER", deleted_at: "is.null" }))).rows;
  const partners = [...new Set(segs.map((g) => g.partner_id))];
  if (stored) {
    if (partners.includes(line.partner_id) || partners.length === 0) return null;
    line = { ...line, partner_id: null };
  }
  if (line.partner_id != null && !partners.includes(line.partner_id)) {
    return { status: 409, message: "Ο συνεργάτης της γραμμής δεν εκτελεί τμήμα αυτού του κύκλου — διάλεξε τον σωστό συνεργάτη ή κύκλο" };
  }
  if (line.partner_id == null && partners.length > 1) {
    return { status: 409, message: "Ο κύκλος έχει δύο ή περισσότερους συνεργάτες — διάλεξε ποιανού είναι το τιμολόγιο (κάθε τιμολόγιο αντικαθιστά μόνο το δικό του κόμιστρο)" };
  }
  if (line.partner_id == null && partners.length === 1) return { partner_id: partners[0] };
  return null;
}
__name(ctPartnerLineCheck, "ctPartnerLineCheck");
function ctPick(body, fields) {
  const row = {};
  for (const f of fields) {
    if (body[f] === void 0 || body[f] === null || body[f] === "") continue;
    row[f] = typeof body[f] === "string" ? body[f].trim() : body[f];
  }
  return row;
}
// PATCH /costs/stock-lots body: exactly {warehouse_charge: <euros> | null}.
// Strict on purpose — ctPick would drop a null (and null is how the owner
// clears the field), a string "150" would reach numeric() and a typo'd extra
// key would be ignored in silence. Cents only: x*100 rounds back to x exactly
// for every 2-decimal amount, never for a third decimal. < 1e10 is the reach
// of numeric(12,2); past it the DB would answer a generic overflow instead.
function stockChargeBodyOk(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  const keys = Object.keys(body);
  if (keys.length !== 1 || keys[0] !== "warehouse_charge") return false;
  const v = body.warehouse_charge;
  if (v === null) return true;
  return typeof v === "number" && Number.isFinite(v) && v >= 0 && v < 1e10 && Math.round(v * 100) / 100 === v;
}

// src/routes/costs.js — COSTS Φ1 (2026-08-10, COSTS_ARCHITECTURE §5/§6)
// RT create/close/list · manual cost lines (net+VAT) · PnL read (OWNER ONLY)
// driver_pay and cash_m left this list on 2026-09-05 (migration 011): driver
// money lives in the ledger (dl_entries) and TRIP PnL reads it from there.
// Writing them here again would be the second source of truth T1 forbids.
// w11 θέμα 1 (owner 21/9): 'restatement' = «Έξοδα αναμόρφωσης» (migration 039
// widens the CHECK the same way — the two lists must move together, αρχή 3).
var CT_CATEGORIES = ["fuel", "reefer_fuel", "tolls", "dkv", "adblue", "spedition", "accommodation", "ferry_train", "fines", "partner_rate", "fixed_alloc", "other", "restatement"];
var COSTS_PERMS = {
  // lines PATCH/DELETE: ΣΗΜΑΔΕΜΕΝΗ ΠΡΟΣΘΗΚΗ (owner 24/8) πάνω στην πιστή
  // μεταφορά — μόνο owner, με υποχρεωτικό reason στο audit (βλ. handlers).
  // ledger (owner 5/9): owner, accountant, management write; import owner only.
  // dispatcher/warehouse: nothing — driver pay is not theirs to see.
  // import (Φ2, spec docs/superpowers/specs/2026-09-08-dkv-import-design.md §5):
  // owner + accountant parse/commit DKV statements; management reads the
  // resulting docs list only (parity with its read-only stance on lines/rt
  // above) — no POST, it never uploads or corrects an import itself.
  // stock-lots (057, owner 3–4/10/2026, Ε1): the per-RT allocation of a stock
  // lot's net revenue is P&L — owner only, like pnl. No other role gets a
  // row, so dispatchers/accountant/management are a 403 here by design.
  // PATCH (contract round 2, owner 4/10/2026) writes the lot's «Χρέωση
  // αποθήκης» — money that feeds that same allocation, so the same owner-only
  // row. Opening it to the accountant later is this one line, nothing else.
  // pnl-paper (owner 3/11/2026, answer 1: «μόνο εγώ»): the P&L papers read the
  // same money as pnl — owner only, no other role gets the row.
  owner: { settings: ["GET", "PATCH"], rt: ["GET", "POST", "PATCH", "DELETE"], lines: ["GET", "POST", "PATCH", "DELETE"], pnl: ["GET"], "pnl-paper": ["GET"], "pallet-gate": ["GET"], lookups: ["GET"], ledger: ["GET", "POST", "PATCH"], import: ["GET", "POST"], "stock-lots": ["GET", "PATCH"] },
  // lines PATCH/DELETE (owner 7/9/2026, spec docs/superpowers/specs/2026-09-07-trip-expenses-design.md):
  // the accountant screen «Έξοδα Δρομολογίων» lets her fix her own typo and
  // route a parked («Χωρίς δρομολόγιο») receipt to the right trip — both go
  // through the same PATCH/DELETE pair the owner-only screen already used,
  // so the mandatory-reason audit trail below applies unchanged.
  accountant: { settings: ["GET"], rt: ["GET", "POST"], lines: ["GET", "POST", "PATCH", "DELETE"], lookups: ["GET"], ledger: ["GET", "POST", "PATCH"], import: ["GET", "POST"] },
  // rt DELETE = one LEG leaves an open round trip (unmatch, «ακύρωση προώθησης»);
  // the round trip itself is never deleted (owner 6/9/2026). Accountant/management: no.
  dispatcher: { rt: ["GET", "POST", "PATCH", "DELETE"], lookups: ["GET"] },
  // rt/lines GET (owner 7/9/2026, same spec): management reads the expenses
  // screen but never writes it — no POST/PATCH/DELETE, matching «ανάγνωση».
  management: { rt: ["GET"], lines: ["GET"], lookups: ["GET"], ledger: ["GET", "POST", "PATCH"], import: ["GET"] },
  warehouse: {}
};
function ctCan(role, resource, method) {
  const r = COSTS_PERMS[role];
  return !!(r && r[resource] && r[resource].includes(method));
}
// Φ5 hook (spec §7): pages that parseDkv() could not turn into any line but
// which clearly carry money (parsed.errors.unparsed) would go through the AI
// scan net here, with few-shot examples from scan_examples (doc_type='dkv').
// NOT wired in Φ2 — no ANTHROPIC_URL call happens during import yet; unparsed
// pages are only surfaced to the accountant (spec §6 gate #3), never silently
// dropped or guessed at.
async function aiFallbackForUnparsed(unparsedPages, env) {
  return [];
}
__name(aiFallbackForUnparsed, "aiFallbackForUnparsed");
// The one fact localLineCancelError (ledger-rules.mjs, coordinator D3)
// decides on, read live: how many of the driver's relays are still live on
// the line's day — the same «live relay» test as 060 (move_kind <> 'local',
// not deleted, not Cancelled). Nothing about the driver is read: owner 5/10,
// no distinction between drivers. A failed read throws (handleCosts' catch →
// 500): never «no relays» by default (αρχή 1).
async function localLineCancelFacts(env, line) {
  const relays = new URLSearchParams({ select: "id", driver_id: `eq.${line.driver_id}`, move_date: `eq.${line.entry_date}`, move_kind: "neq.local", status: "neq.Cancelled" });
  relays.append("deleted_at", "is.null");
  const lm = await dbSelectRaw(env, "local_moves", relays);
  return { liveRelays: lm.rows.length };
}
__name(localLineCancelFacts, "localLineCancelFacts");
async function handleCosts(request, url, origin, env) {
  const caller = await getCaller(request, env);
  if (!caller) return jsonError("Unauthorized", 401, origin, env);
  const seg = url.pathname.split("/").filter(Boolean);
  const resource = seg[1] || "";
  const recId = seg[2] || null;
  const method = request.method;
  if (!ctCan(caller.role, resource, method)) {
    return jsonError("Forbidden", 403, origin, env);
  }
  try {
    // ---- GET /costs/lookups  (ids + labels + legacy_id για matching facade→pg) ----
    if (resource === "lookups" && method === "GET") {
      const [trucks, trailers, drivers, partners] = await Promise.all([
        dbSelect(env, "trucks", { select: "id,legacy_id,license_plate,active", order: "license_plate.asc", limit: 300 }),
        dbSelect(env, "trailers", { select: "id,legacy_id,license_plate,active", order: "license_plate.asc", limit: 300 }),
        dbSelect(env, "drivers", { select: "id,legacy_id,full_name,active", order: "full_name.asc", limit: 300 }),
        dbSelect(env, "partners", { select: "id,legacy_id,company_name,active", order: "company_name.asc", limit: 500 })
      ]);
      // pay_sources (owner 16/9, E8): the payment vocabulary the Worker
      // actually accepts on POST/PATCH /costs/lines — the screen builds its
      // «Πληρωμή» dropdown from THIS list (modules/expenses.js exPaySources),
      // so a value the Worker would 400 on can never be offered, and a newly
      // accepted one appears the moment this deploy is live (αρχή 3).
      return jsonOk({ trucks, trailers, drivers, partners, pay_sources: CT_PAY_SOURCES }, origin, env);
    }
    // ---- GET /costs/settings ----
    if (resource === "settings" && method === "GET") {
      const rows = await dbSelect(env, "ct_settings", { select: "key,value,updated_at", order: "key.asc" });
      return jsonOk({ records: rows }, origin, env);
    }
    // ---- PATCH /costs/settings  {key, value} (owner) ----
    if (resource === "settings" && method === "PATCH") {
      const body = await request.json().catch(() => null);
      // Number.isFinite: a JSON 1e999 parses to Infinity, passes typeof, and
      // JSON.stringify would then send value:null to the DB — a setting the
      // PnL views read would silently turn NULL (review round 2, P3-c).
      if (!body || !body.key || typeof body.value !== "number" || !Number.isFinite(body.value)) {
        return jsonError("key + numeric value required", 400, origin, env);
      }
      // full_truck_pallets = F, the divisor of a stock piece's VS charge
      // (X × min(pallets, F) / F, owner 4/10/2026, contract round 2 addendum A).
      // 057's CHECK (value > 0 for this key) is the real guard; this only says
      // why in Greek before the DB would answer with a generic failure.
      if (body.key === "full_truck_pallets" && !(body.value > 0)) {
        return jsonError("Οι παλέτες γεμάτου φορτηγού πρέπει να είναι πάνω από 0", 400, origin, env);
      }
      const before = await dbSelectRaw(env, "ct_settings", new URLSearchParams({ key: `eq.${body.key}`, select: "*" }));
      if (!before.rows.length) return jsonError("Unknown setting", 404, origin, env);
      const updated = await ctDbPatch(env, "ct_settings", `key=eq.${encodeURIComponent(body.key)}`, { value: body.value, updated_at: (/* @__PURE__ */ new Date()).toISOString() });
      await audit(env, { actor: caller.sub, role: caller.role, action: "update", table: "ct_settings", recordId: body.key, before: before.rows[0], after: updated });
      return jsonOk({ record: updated }, origin, env);
    }
    // ---- POST /costs/rt  (planners auto ή manual modal) ----
    // N1 (5/9): validateRtBody + planRtUpsert (worker/src/rt-rules.mjs) replace
    // the old create-only path. A leg whose order_id/nat_load_id already sits
    // on an RT no longer 422s or silently duplicates — it ATTACHES to that RT
    // (idempotent: resending the same legs is a no-op). This closes the gap
    // rt-feed.js documented ("προσθαφαίρεση legs σε υπάρχον RT" was a known
    // hole) that left 9 matched Weekly International pairs as single-leg RTs.
    if (resource === "rt" && method === "POST" && !recId) {
      const body = await request.json().catch(() => null);
      const v = validateRtBody(body);
      if (!v.ok) return jsonError(v.error, v.status, origin, env);
      const orderIds = v.legs.filter((l) => l.order_id !== void 0).map((l) => l.order_id);
      const natIds = v.legs.filter((l) => l.nat_load_id !== void 0).map((l) => l.nat_load_id);
      // F5 E16 (owner 28/10, after code review): putting a legacy NL on a round trip changes NL history - owner only
      // from day L, the same rule and answer as a facade PATCH of national_loads, before any DB call
      if (natIds.length) {
        const closed = legacyClosedRefusal("national_loads", caller.role, "PATCH", [], origin, env);
        if (closed) return closed;
      }
      let existing = [];
      if (orderIds.length || natIds.length) {
        const parts = [];
        if (orderIds.length) parts.push(`order_id.in.(${orderIds.join(",")})`);
        if (natIds.length) parts.push(`nat_load_id.in.(${natIds.join(",")})`);
        const exParams = new URLSearchParams({ select: "id,order_id,nat_load_id,rt_id,seq" });
        exParams.append("or", `(${parts.join(",")})`);
        existing = (await dbSelectRaw(env, "ct_rt_legs", exParams)).rows;
        // N2 (owner 8/9): planRtUpsert needs each leg's RT status to tell a
        // discarded plan (cancelled) apart from a real existing trip — one
        // extra SELECT, not an embed, so this stays a plain read like every
        // other lookup in this route (no assumption about the PostgREST FK
        // embed name surviving a schema change).
        if (existing.length) {
          const rtIds = [...new Set(existing.map((e) => e.rt_id))];
          const { rows: rtStatusRows } = await dbSelectRaw(env, "ct_round_trips", new URLSearchParams({ id: `in.(${rtIds.join(",")})`, select: "id,status" }));
          const statusById = new Map(rtStatusRows.map((r) => [r.id, r.status]));
          existing = existing.map((e) => ({ ...e, rt_status: statusById.get(e.rt_id) }));
        }
      }
      const plan = planRtUpsert({ legs: v.legs, existing });
      if (plan.action === "conflict") return jsonError(plan.error, plan.status, origin, env);
      if (plan.staleLegIds && plan.staleLegIds.length) {
        // The stale rows sit on a cancelled RT (a discarded plan, never
        // costed) but the DB's unique index (ct_leg_order/ct_leg_nat_load)
        // still holds the order_id/nat_load_id regardless of status — free
        // them here, BEFORE the insert below, or that insert 500s on
        // conflict. canRemoveLeg no longer blocks a cancelled RT (see its own
        // comment) so this is a normal, audited delete, not a bypass of it.
        const staleRows = existing.filter((e) => plan.staleLegIds.includes(e.id));
        for (const row of staleRows) {
          const res = await fetch(`${env.SUPABASE_URL}/rest/v1/ct_rt_legs?id=eq.${row.id}`, {
            method: "DELETE",
            headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` }
          });
          if (!res.ok) {
            const d = await res.text().catch(() => "");
            console.error("COSTS rt stale leg cleanup", res.status, d.slice(0, 200));
            return jsonError(`Stale leg cleanup failed (${res.status})`, 500, origin, env);
          }
          await audit(env, { actor: caller.sub, role: caller.role, action: "delete", table: "ct_rt_legs", recordId: String(row.id), before: row });
        }
      }
      if (plan.action === "attach") {
        const before = await dbSelectRaw(env, "ct_round_trips", new URLSearchParams({ id: `eq.${plan.rt_id}`, select: "*" }));
        if (!before.rows.length) return jsonError("Not found", 404, origin, env);
        const rtRow = before.rows[0];
        const addedLegs = [];
        for (const leg of plan.legsToAdd) {
          addedLegs.push(await dbInsert(env, "ct_rt_legs", { ...leg, rt_id: plan.rt_id }));
        }
        // seq (025_rt_leg_seq.sql, 8/9): a leg already attached can still need
        // its dispatcher stop order corrected — UPDATE it in place, since a
        // re-post that changes only ordering has no add/remove for the loop
        // above to catch.
        const updatedSeqLegs = [];
        for (const u of plan.legsToUpdateSeq || []) {
          updatedSeqLegs.push(await ctDbPatch(env, "ct_rt_legs", `id=eq.${u.id}`, { seq: u.seq }));
        }
        // A later leg (e.g. the import half of a Weekly match) can carry a
        // later date_end than the RT had when it was created solo — extend,
        // never shrink, so the window still covers every attached leg.
        const extendsWindow = v.row.date_end && (!rtRow.date_end || v.row.date_end > rtRow.date_end);
        const record = extendsWindow
          ? await ctDbPatch(env, "ct_round_trips", `id=eq.${plan.rt_id}`, { date_end: v.row.date_end, updated_at: new Date().toISOString() })
          : rtRow;
        if (addedLegs.length || updatedSeqLegs.length || extendsWindow) {
          await audit(env, { actor: caller.sub, role: caller.role, action: "update", table: "ct_round_trips", recordId: String(plan.rt_id), before: rtRow, after: { ...record, addedLegs, updatedSeqLegs } });
        }
        const legsRes = await dbSelectRaw(env, "ct_rt_legs", new URLSearchParams({ rt_id: `eq.${plan.rt_id}`, select: "id,direction,order_id,nat_load_id,seq" }));
        return jsonOk({ record, legs: legsRes.rows, attached: true }, origin, env, 200);
      }
      // plan.action === "create"
      const row = { ...v.row, created_by: caller.sub };
      const created = await dbInsert(env, "ct_round_trips", row);
      const createdLegs = [];
      for (const leg of v.legs) {
        createdLegs.push(await dbInsert(env, "ct_rt_legs", { ...leg, rt_id: created.id }));
      }
      await audit(env, { actor: caller.sub, role: caller.role, action: "create", table: "ct_round_trips", recordId: String(created.id), after: { ...created, legs: createdLegs } });
      return jsonOk({ record: created, legs: createdLegs }, origin, env, 201);
    }
    // ---- DELETE /costs/rt/:id/legs?order_id=X|nat_load_id=X ----
    // N1: the only way to detach a leg (a Weekly International unmatch, or a
    // manual correction) — guarded by canRemoveLeg so a closed/complete RT's
    // legs stay historical, never silently rewritten. A cancelled RT is a
    // discarded plan, not history (owner 8/9, worker/src/rt-rules.mjs
    // RT_CLOSED_STATUSES) — canRemoveLeg allows this DELETE for one, which is
    // also what lets the stale-leg cleanup above (plan.staleLegIds) free a
    // cancelled RT's leg without a second code path.
    if (resource === "rt" && method === "DELETE" && recId && seg[3] === "legs") {
      const orderIdQ = url.searchParams.get("order_id");
      const natLoadIdQ = url.searchParams.get("nat_load_id");
      if (!orderIdQ && !natLoadIdQ) return jsonError("order_id or nat_load_id required", 400, origin, env);
      // F5 E16 (owner 28/10): taking a legacy NL off a round trip, the same owner-only rule, before any DB call
      if (!orderIdQ) {
        const closed = legacyClosedRefusal("national_loads", caller.role, "PATCH", [], origin, env);
        if (closed) return closed;
      }
      const rtBefore = await dbSelectRaw(env, "ct_round_trips", new URLSearchParams({ id: `eq.${recId}`, select: "*" }));
      if (!rtBefore.rows.length) return jsonError("Not found", 404, origin, env);
      const rem = canRemoveLeg(rtBefore.rows[0]);
      if (!rem.ok) return jsonError(rem.error, rem.status, origin, env);
      const legFilter = orderIdQ ? `order_id=eq.${encodeURIComponent(orderIdQ)}` : `nat_load_id=eq.${encodeURIComponent(natLoadIdQ)}`;
      const legBefore = await dbSelectRaw(env, "ct_rt_legs", new URLSearchParams({ rt_id: `eq.${recId}`, select: "*", ...(orderIdQ ? { order_id: `eq.${orderIdQ}` } : { nat_load_id: `eq.${natLoadIdQ}` }) }));
      if (!legBefore.rows.length) return jsonError("Leg not found on this round trip", 404, origin, env);
      const res = await fetch(`${env.SUPABASE_URL}/rest/v1/ct_rt_legs?rt_id=eq.${encodeURIComponent(recId)}&${legFilter}`, {
        method: "DELETE",
        headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` }
      });
      if (!res.ok) {
        const d = await res.text().catch(() => "");
        console.error("COSTS rt leg delete", res.status, d.slice(0, 200));
        return jsonError(`Delete failed (${res.status})`, 500, origin, env);
      }
      await audit(env, { actor: caller.sub, role: caller.role, action: "delete", table: "ct_rt_legs", recordId: String(recId), before: legBefore.rows[0] });
      return jsonOk({ deleted: true }, origin, env);
    }
    // ---- GET /costs/rt  (λίστα ΧΩΡΙΣ αποτελέσματα PnL) ----
    if (resource === "rt" && method === "GET") {
      const q = url.searchParams;
      // E18 (spec §5, plan W5 — the additive half, 28/10): up to 999 trips, and the answer SAYS when it was cut
      // (truncated), where 200 (500 with overlap) used to drop the older weeks in silence. 999, not the spec's 1000,
      // for the same reason as /costs/lines: one probe row past the page proves «more», and PostgREST's
      // db-max-rows is 1000 (measured 4/10), so a 1000 page would ask 1001, get 1000 and never see it was cut.
      // from/to stay optional until all seven callers send them (their own PR after day L).
      const RT_MAX = 999;
      const params = new URLSearchParams();
      params.set("select", "*,ct_rt_legs(id,direction,order_id,nat_load_id,seq)");
      params.set("order", "date_start.desc");
      params.set("limit", String(RT_MAX + 1));
      // w11 θέμα 4 (owner 21/9): the DKV import needs every trip that RUNS in
      // the period, not only those that started in it — a trip that began 8+
      // days before the statement and was still on the road was missing from
      // the dropdown (doc 3: two of them). overlap=1 = date_start ≤ to AND
      // (date_end ≥ from OR date_end NULL); from/to mandatory then, limit 500.
      if (q.get("overlap") === "1") {
        if (!q.get("from") || !q.get("to")) return jsonError("overlap=1 needs from and to", 400, origin, env);
        params.append("date_start", `lte.${q.get("to")}`);
        params.set("or", `(date_end.gte.${q.get("from")},date_end.is.null)`);
      } else {
        if (q.get("from")) params.append("date_start", `gte.${q.get("from")}`);
        if (q.get("to")) params.append("date_start", `lte.${q.get("to")}`);
      }
      if (q.get("truck_id")) params.append("truck_id", `eq.${q.get("truck_id")}`);
      // driver_id / trailer_id (19/10): the driver and trailer cards read ALL
      // trips and filtered in the browser, so with limit 200 over every driver
      // (188 trips on 19/10, 15 to 22 a week) a card lost its older trips and
      // its per-truck counts. Filtered here, the 200 is one driver's or trailer's.
      for (const col of ["driver_id", "trailer_id"]) {
        const v = q.get(col);
        if (v === null) continue;
        if (!/^\d{1,9}$/.test(v)) return jsonError(`Μη έγκυρο ${col}`, 400, origin, env);
        params.append(col, `eq.${v}`);
      }
      // order_ids (19/10): the round trips that hold any of these orders. The
      // browser's _rtFind (unlink, rejoin, cancel, delete) read the newest 200
      // trips of everyone and searched their legs, so past 200 an older order's
      // trip was not found and the order stayed on it. Legs first, then trips by
      // id, so each trip still carries ALL its legs.
      const orderIdsQ = q.get("order_ids");
      if (orderIdsQ !== null) {
        // 1 to 9 digits each: a longer number would fail in Postgres as a 500.
        if (!/^\d{1,9}(,\d{1,9}){0,49}$/.test(orderIdsQ)) return jsonError("Μη έγκυρο order_ids", 400, origin, env);
        const legRows = await dbSelectRaw(env, "ct_rt_legs", new URLSearchParams({ select: "rt_id", order_id: `in.(${orderIdsQ})` }));
        const rtIds = [...new Set(legRows.rows.map((l) => l.rt_id).filter((x) => x != null))];
        if (!rtIds.length) return jsonOk({ records: [], truncated: false }, origin, env);
        params.append("id", `in.(${rtIds.join(",")})`);
      }
      if (q.get("status")) params.append("status", `eq.${q.get("status")}`);
      const { rows } = await dbSelectRaw(env, "ct_round_trips", params);
      const truncated = rows.length > RT_MAX;
      if (truncated) rows.length = RT_MAX;
      // the lookups below read by in.(<RT ids>): 200 ids per request keeps the URL short (999 ids ≈ 6 KB); the
      // chunks run together, and their rows come back in chunk order (dl_entries' «lowest id wins» holds per RT)
      const selectIn = async (table, base, ids) => {
        const chunks = [];
        for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
        const answers = await Promise.all(chunks.map((c) => {
          const p = new URLSearchParams(base);
          p.set("rt_id", `in.(${c.join(",")})`);
          return dbSelectRaw(env, table, p);
        }));
        return answers.flatMap((a) => a.rows);
      };
      // Route detail (leg blocks) lives in dl_v_rt_route, built for the driver
      // ledger (migration 012) — reused here instead of re-deriving it, so the
      // driver card and the ledger never disagree on what a leg shows (αρχή 3).
      if (rows.length) {
        const ids = [...new Set(rows.map((r) => r.id))];
        const routeByRt = /* @__PURE__ */ new Map();
        const routeRows = await selectIn("dl_v_rt_route", { select: "rt_id,route_text,route_legs" }, ids);
        for (const rr of routeRows) routeByRt.set(rr.rt_id, rr);
        for (const r of rows) {
          const rr = routeByRt.get(r.id);
          r.route_text = rr ? rr.route_text : null;
          r.route_legs = rr ? rr.route_legs : null;
        }
        // 073 / E21 (spec 2.3): ONE end of a cycle - the Athens day of its last stop has passed - read from
        // v_rt_cycle.ended for a v5 cycle (model 2: its status is planned or cancelled for ever, 071 rt_v2_status).
        // [D-13] a field of its own, never a made-up status. A failed read says so (ended: null + ended_unknown),
        // it never reads as "still running". Today's trips (model 1) are returned exactly as before.
        const v2Ids = rows.filter((r) => r.model === 2).map((r) => r.id);
        if (v2Ids.length) {
          try {
            const cyc = await selectIn("v_rt_cycle", { select: "rt_id,ended" }, v2Ids);
            // Only a boolean is an answer: ended is NULL in the view when end_at is NULL (rt_v2_window lets a NULL
            // through), and a cycle missing from the answer is not known either - both are said, never read as false.
            const endedBy = new Map(cyc.filter((c) => typeof c.ended === "boolean").map((c) => [c.rt_id, c.ended]));
            for (const r of rows) {
              if (r.model !== 2) continue;
              if (endedBy.has(r.id)) r.ended = endedBy.get(r.id);
              else { r.ended = null; r.ended_unknown = true; }
            }
          } catch (e) {
            console.error("COSTS rt ended lookup failed", e.message);
            for (const r of rows) if (r.model === 2) { r.ended = null; r.ended_unknown = true; }
          }
        }
        // ledger_entry (owner 13/9, fuel-collection-program spec §2.Β task):
        // «Έξοδα Μ = έξοδα Μισθοδοσίας, ένα σημείο» — the weekly/vehicle
        // expenses sheet reads the trip's dl_entries.expenses instead of
        // keeping its own copy. One extra query for the whole page (in.(...)
        // over all RT ids), not per RT — same pattern as the route lookup
        // above. dl_rt_live (migration 011) already keeps at most one live
        // entry per rt_id, but that's a DB invariant elsewhere, not a promise
        // this route should lean on blindly (CLAUDE.md «δύο πηγές αλήθειας
        // σημαίνει καμία») — several rows for one rt_id is handled, not assumed
        // impossible: the lowest id wins and `ambiguous:true` is added.
        try {
          const entryRows = await selectIn("dl_entries", {
            select: "id,rt_id,expenses",
            entry_type: "eq.trip",
            deleted_at: "is.null",
            order: "id.asc"
          }, ids);
          const byRt = /* @__PURE__ */ new Map();
          for (const e of entryRows) {
            const existing = byRt.get(e.rt_id);
            if (!existing) byRt.set(e.rt_id, { id: e.id, expenses: e.expenses });
            else if (!existing.ambiguous) existing.ambiguous = true;
          }
          for (const r of rows) r.ledger_entry = byRt.get(r.id) || null;
        } catch (e) {
          // Secondary defect stays in its corner — the RT list itself must
          // keep working even if the ledger lookup breaks.
          console.error("COSTS rt ledger_entry lookup failed", e.message);
          for (const r of rows) r.ledger_entry = null;
        }
      }
      return jsonOk({ records: rows, truncated: truncated }, origin, env);
    }
    // ---- PATCH /costs/rt/:id  (κλείσιμο/διόρθωση — fallback του data event) ----
    if (resource === "rt" && method === "PATCH" && recId) {
      const body = await request.json().catch(() => null);
      if (!body) return jsonError("Invalid request", 400, origin, env);
      const patch = ctPick(body, ["status", "date_start", "date_end", "total_km", "truck_id", "trailer_id", "driver_id", "closed_at"]);
      if (!Object.keys(patch).length) return jsonError("Nothing to update", 400, origin, env);
      if (patch.status === "closed" && !patch.closed_at) patch.closed_at = (/* @__PURE__ */ new Date()).toISOString();
      patch.updated_at = (/* @__PURE__ */ new Date()).toISOString();
      const before = await dbSelectRaw(env, "ct_round_trips", new URLSearchParams({ id: `eq.${recId}`, select: "*" }));
      if (!before.rows.length) return jsonError("Not found", 404, origin, env);
      // A v5 cycle (model 2, migration 071) changes ONLY through /plan/*: its
      // days come from its stops (plan_rt_window_sync) and its truck from the
      // assignment, under 071b's EXCLUDE. This PATCH would bypass both and end
      // as an English DB 409 or a generic 500 — refused before the DB, in
      // Greek, as a plain string (ctFetch shows data.error).
      if (before.rows[0].model === 2) {
        return jsonError("Ο κύκλος ανήκει στο Εβδομαδιαίο Εθνικών — αλλάζει μόνο από εκεί", 409, origin, env);
      }
      let updated;
      try {
        updated = await ctDbPatch(env, "ct_round_trips", `id=eq.${encodeURIComponent(recId)}`, patch);
      } catch (e) {
        // 046 rt_status_guard raises a Greek P0001 when someone closes a round trip that still has an
        // open leg. Without this the generic handleCosts catch answers «Costs request failed» (500) and
        // the reason dies in the logs — the refusal must reach the person who clicked (αρχή 1).
        let dbMsg = null;
        const braced = /\{[\s\S]*\}/.exec(e.message || "");
        if (braced) { try { dbMsg = JSON.parse(braced[0]).message || null; } catch (_) { dbMsg = null; } }
        if (dbMsg) {
          // 046's text names the trip by its code («Ο γύρος RT-1543 δεν κλείνει…»): said in words (owner 8/11)
          const b0 = before.rows[0];
          if (b0 && b0.code && dbMsg.includes(b0.code)) {
            const name = (await rtWordsOf(env, [b0]).catch(() => new Map())).get(b0);
            if (name) dbMsg = dbMsg.replace(`Ο γύρος ${b0.code}`, `Το δρομολόγιο ${name}`).split(b0.code).join(name);
          }
          return jsonError(dbMsg, 409, origin, env);
        }
        throw e;
      }
      await audit(env, { actor: caller.sub, role: caller.role, action: "update", table: "ct_round_trips", recordId: String(recId), before: before.rows[0], after: updated });
      return jsonOk({ record: updated }, origin, env);
    }
    // ---- POST /costs/lines  (Shape B/C — net + VAT ΧΩΡΙΣΤΑ) ----
    if (resource === "lines" && method === "POST") {
      // w11 θέμα 0β (owner 21/9): a manual DKV-paid line is refused when the
      // statement ALREADY holds the same fill/toll (same RT or truck, ±1 day,
      // same liters for the fuel family / same gross otherwise). Before the
      // statement arrives it is allowed — the screen only warns — and the
      // import's twin check cleans up afterwards.
      {
        const bodyPeek = await request.clone().json().catch(() => null);
        if (bodyPeek && bodyPeek.pay_source === "DKV" && (bodyPeek.rt_id != null || bodyPeek.truck_id != null) && bodyPeek.line_date) {
          const probe = { import_key: "manual", rt_id: bodyPeek.rt_id != null ? Number(bodyPeek.rt_id) : null, truck_id: bodyPeek.truck_id != null ? Number(bodyPeek.truck_id) : null, category: bodyPeek.category, line_date: bodyPeek.line_date, liters: bodyPeek.liters, net: Number(bodyPeek.net || 0), vat: Number(bodyPeek.vat || 0) };
          const params = new URLSearchParams({ select: "id,rt_id,truck_id,category,line_date,liters,net,vat,note,pay_source,created_by,doc_id", doc_id: "not.is.null" });
          const shift = (iso, d) => new Date(Date.parse(String(iso).slice(0, 10)) + d * 86400000).toISOString().slice(0, 10);
          params.append("line_date", `gte.${shift(bodyPeek.line_date, -1)}`);
          params.append("line_date", `lte.${shift(bodyPeek.line_date, 1)}`);
          const ors = [];
          if (probe.rt_id != null) ors.push(`rt_id.eq.${probe.rt_id}`);
          if (probe.truck_id != null) ors.push(`truck_id.eq.${probe.truck_id}`);
          params.set("or", `(${ors.join(",")})`);
          const imported = (await dbSelectRaw(env, "ct_cost_lines", params)).rows.map((r) => ({ ...r, doc_id: null }));
          const hit = findManualTwins([probe], imported)[0];
          if (hit) return jsonError(`Οι πληρωμές DKV έρχονται από την κατάσταση — υπάρχει ήδη εισαγόμενη γραμμή (${hit.reason === "liters" ? "ίδια λίτρα" : "ίδιο ποσό"}, ${hit.manual.line_date}) στο ίδιο δρομολόγιο`, 400, origin, env);
        }
      }
      const body = await request.json().catch(() => null);
      if (!body) return jsonError("Invalid request", 400, origin, env);
      if (!CT_CATEGORIES.includes(body.category)) {
        return jsonError("Unknown category", 400, origin, env);
      }
      const row = ctPick(body, ["rt_id", "category", "toll_country", "net", "vat", "line_date", "plate_raw", "truck_id", "trailer_id", "km_reading", "liters", "station", "note", "fuel_source", "pay_source", "partner_id"]);
      if (typeof row.net !== "number" && typeof row.vat !== "number") {
        return jsonError("net or vat amount required", 400, origin, env);
      }
      // w11 θέμα 2 (owner 21/9): «πάλι τρόπος πληρωμής» — every line says how
      // it was paid; the column becomes NOT NULL in migration 040 after the
      // 8 NULL rows are backfilled. The screen defaults it per category, so a
      // missing value here is a bug on the caller's side, named as such.
      if (!row.pay_source) return jsonError("pay_source required (DKV/CASH/REVOLUT/CREDIT)", 400, origin, env);
      // isImport: false — this endpoint never accepts doc_id (that column is
      // only ever set by the DKV importer's /costs/import/commit path below),
      // so every line POSTed here is manual by definition (fuel-collection-
      // program spec §2.Β).
      const lineCheck = validateLineBody(row, { isImport: false });
      if (!lineCheck.ok) return jsonError(lineCheck.error, lineCheck.status, origin, env);
      if (lineCheck.toll_country !== void 0) row.toll_country = lineCheck.toll_country;
      if (row.trailer_id !== void 0) {
        const tr = await dbSelectRaw(env, "trailers", new URLSearchParams({ select: "id", id: `eq.${row.trailer_id}`, deleted_at: "is.null" }));
        if (!tr.rows.length) return jsonError("trailer_id: unknown trailer", 400, origin, env);
      } else if (row.category === "reefer_fuel" && row.rt_id) {
        // Reefer diesel is credited to the trailer the trip pulled (owner
        // 13/9, spec §2.Α) — default it from the round trip when the caller
        // didn't send one explicitly; the accountant can still override it.
        const rt = await dbSelectRaw(env, "ct_round_trips", new URLSearchParams({ select: "trailer_id", id: `eq.${row.rt_id}` }));
        if (rt.rows.length && rt.rows[0].trailer_id) row.trailer_id = rt.rows[0].trailer_id;
      }
      {
        const chk = await ctPartnerLineCheck(env, row);
        if (chk && chk.status) return jsonError(chk.message, chk.status, origin, env);
        if (chk && chk.partner_id != null) row.partner_id = chk.partner_id;
      }
      row.alloc_status = row.rt_id ? "allocated" : "unallocated";
      row.created_by = caller.sub;
      const created = await dbInsert(env, "ct_cost_lines", row);
      await audit(env, { actor: caller.sub, role: caller.role, action: "create", table: "ct_cost_lines", recordId: String(created.id), after: created });
      return jsonOk({ record: created }, origin, env, 201);
    }
    // ---- GET /costs/lines?rt_id= | alloc_status= | offset= | limit= ----
    // Paging (4/10/2026): the batch read stopped at 300 lines with no way to
    // ask for the rest — 805 lines in the base, so TRIP PnL showed RTs whose
    // costs were older than the newest 300 as «χωρίς κόστος» (principle 2).
    // Contract: ?offset=<int ≥ 0> & ?limit=<int ≥ 1, above 999 cut to 999>;
    // without limit the page stays 300, as before. The response ALWAYS
    // carries next_offset: the offset of the next page, or null when this
    // page is the last. Its presence is how the front tells this Worker from
    // the old one (which ignores both params and returns {records} only).
    // limit+1 is asked and the extra row only proves «more» — exact, no
    // empty trailing call, same probe as handleFacadeGet. The cap is 999, not
    // 1000, BECAUSE of that probe: PostgREST's db-max-rows is 1000 (measured
    // live 4/10: limit=1001 returns 1000), so a 1000 page asked 1001, got
    // 1000, saw no extra row and said next_offset null with lines left —
    // silent truncation at 1000 (reviewer NO_GO on 0142e44d). limit+1 must
    // stay ≤ max-rows; lowering max-rows below 1000 breaks this again.
    // Offset paging is not a snapshot: a line inserted above the window
    // between two calls repeats a row (the front keeps it once), and a line
    // DELETED above it shifts the next page up by one, so one line can be
    // skipped for that read — nothing here or in the front detects that;
    // the next reload reads it. id.desc is the tiebreaker: many lines share
    // a line_date, and without a unique last key Postgres may order ties
    // differently per page → duplicated/missing rows.
    // A bad value is a 400, never «ignored → page 1» (principle 1): a client
    // looping on a silently reset offset would read page 1 forever.
    if (resource === "lines" && method === "GET") {
      const LINES_MAX_PAGE = 999; // + 1 probe row = PostgREST db-max-rows (1000)
      const q = url.searchParams;
      const rawOffset = q.get("offset");
      const rawLimit = q.get("limit");
      if (rawOffset && !(/^\d+$/.test(rawOffset) && Number.isSafeInteger(Number(rawOffset)))) {
        return jsonError("Μη έγκυρο offset — θέλει ακέραιο από 0 και πάνω", 400, origin, env);
      }
      if (rawLimit && !(/^\d+$/.test(rawLimit) && Number(rawLimit) >= 1)) {
        return jsonError(`Μη έγκυρο limit — θέλει ακέραιο από 1 και πάνω (πάνω από ${LINES_MAX_PAGE} κόβεται στο ${LINES_MAX_PAGE})`, 400, origin, env);
      }
      const offset = rawOffset ? Number(rawOffset) : 0;
      const limit = rawLimit ? Math.min(Number(rawLimit), LINES_MAX_PAGE) : 300;
      const params = new URLSearchParams();
      params.set("select", "*");
      params.set("order", "line_date.desc,id.desc");
      params.set("limit", String(limit + 1));
      if (offset) params.set("offset", String(offset));
      if (q.get("rt_id")) params.append("rt_id", `eq.${q.get("rt_id")}`);
      if (q.get("alloc_status")) params.append("alloc_status", `eq.${q.get("alloc_status")}`);
      let { rows } = await dbSelectRaw(env, "ct_cost_lines", params);
      // next_offset counts DB rows, before the cash_m filter below: a
      // non-owner page may hold fewer than `limit` records and still have a
      // next page. Callers loop on next_offset, never on records.length.
      const nextOffset = rows.length > limit ? offset + limit : null;
      if (nextOffset !== null) rows = rows.slice(0, limit);
      if (caller.role !== "owner") {
        rows = rows.filter((r) => r.category !== "cash_m");
      }
      return jsonOk({ records: rows, next_offset: nextOffset }, origin, env);
    }
    // ---- [ΣΗΜΑΔΕΜΕΝΗ ΠΡΟΣΘΗΚΗ 24/8, εγκεκριμένη από owner] ----
    // PATCH/DELETE γραμμής κόστους — ΜΟΝΟ owner (COSTS_PERMS), reason
    // ΥΠΟΧΡΕΩΤΙΚΟ στο audit: χωρίς αυτά, λάθος ποσό έμενε για πάντα· με
    // αυτά, καμία διόρθωση/διαγραφή κόστους δεν γίνεται αόρατα. Ελαφρύτερο
    // από τον αντιλογισμό των παλετών — η γραμμή κόστους δεν είναι φυσικό
    // γεγονός, είναι καταχώρηση.
    if (resource === "lines" && method === "PATCH" && recId) {
      const body = await request.json().catch(() => null);
      if (!body || !String(body.reason || "").trim()) return jsonError("reason required", 400, origin, env);
      const patch = ctPick(body, ["rt_id", "category", "toll_country", "net", "vat", "line_date", "truck_id", "trailer_id", "km_reading", "liters", "station", "note", "fuel_source", "pay_source", "partner_id"]);
      if (!Object.keys(patch).length) return jsonError("Nothing to update", 400, origin, env);
      if (patch.category && !CT_CATEGORIES.includes(patch.category)) return jsonError("Unknown category", 400, origin, env);
      if ("pay_source" in patch && !patch.pay_source) return jsonError("pay_source required (DKV/CASH/REVOLUT/CREDIT)", 400, origin, env);
      const before = await dbSelectRaw(env, "ct_cost_lines", new URLSearchParams({ id: `eq.${recId}`, select: "*" }));
      if (!before.rows.length) return jsonError("Not found", 404, origin, env);
      // w11 θέμα 6 (owner 21/9): an imported line (doc_id) may be re-assigned
      // and re-labelled — rt_id, category, toll_country, note — but its
      // amounts, liters, date and payment follow the statement the E-SUMMARY
      // gate reconciled; changing them here would break the document's
      // agreement silently. Named 400, the screen greys those fields out.
      if (before.rows[0].doc_id != null) {
        const locked = Object.keys(patch).filter((k) => !["rt_id", "category", "toll_country", "note"].includes(k));
        if (locked.length) return jsonError(`imported line: ${locked.join(", ")} follow the DKV statement — correct the ZIP, not the line (rt_id/category/toll_country/note may change)`, 400, origin, env);
      }
      // Validate the EFFECTIVE line (existing row + this patch merged) — a
      // PATCH that only touches net/vat must not let an already-broken
      // category/fuel_source/toll_country combination slide through
      // untouched. doc_id on the existing row marks a DKV-imported line —
      // isImport:true there skips the toll_country requirement (that path's
      // rules live in import-rules.mjs, not touched here).
      const effectiveLine = {
        category: "category" in patch ? patch.category : before.rows[0].category,
        fuel_source: "fuel_source" in patch ? patch.fuel_source : before.rows[0].fuel_source,
        toll_country: "toll_country" in patch ? patch.toll_country : before.rows[0].toll_country
      };
      const lineCheck = validateLineBody(effectiveLine, { isImport: !!before.rows[0].doc_id });
      if (!lineCheck.ok) return jsonError(lineCheck.error, lineCheck.status, origin, env);
      if ("toll_country" in patch && lineCheck.toll_country !== void 0) patch.toll_country = lineCheck.toll_country;
      if ("trailer_id" in patch) {
        const tr = await dbSelectRaw(env, "trailers", new URLSearchParams({ select: "id", id: `eq.${patch.trailer_id}`, deleted_at: "is.null" }));
        if (!tr.rows.length) return jsonError("trailer_id: unknown trailer", 400, origin, env);
      } else if (effectiveLine.category === "reefer_fuel" && !before.rows[0].trailer_id) {
        // Same default as POST, applied to the effective (patched) rt_id —
        // covers the common edit flow of attaching an rt_id to a reefer_fuel
        // line that was created unallocated.
        const effRtId = "rt_id" in patch ? patch.rt_id : before.rows[0].rt_id;
        if (effRtId) {
          const rt = await dbSelectRaw(env, "ct_round_trips", new URLSearchParams({ select: "trailer_id", id: `eq.${effRtId}` }));
          if (rt.rows.length && rt.rows[0].trailer_id) patch.trailer_id = rt.rows[0].trailer_id;
        }
      }
      {
        // Q6-1: the EFFECTIVE line (a PATCH that moves the line to another cycle, or changes its category, is
        // checked as the line it leaves behind). Round 3: a partner_id the body does not send is the stored one,
        // derived again when it no longer fits (ctPartnerLineCheck). «moved» compares VALUES: the edit screen
        // (exSaveEdit) always sends category, unchanged on most edits.
        const prev = before.rows[0];
        const eff = { ...prev, ...patch };
        const moved = ("rt_id" in patch && patch.rt_id !== prev.rt_id) || ("category" in patch && patch.category !== prev.category);
        const chk = await ctPartnerLineCheck(env, eff, { stored: !("partner_id" in patch), moved });
        if (chk && chk.status) return jsonError(chk.message, chk.status, origin, env);
        if (chk && "partner_id" in chk && chk.partner_id !== (prev.partner_id ?? null)) patch.partner_id = chk.partner_id;
      }
      if ("rt_id" in patch) patch.alloc_status = patch.rt_id ? "allocated" : "unallocated";
      const updated = await ctDbPatch(env, "ct_cost_lines", `id=eq.${encodeURIComponent(recId)}`, patch);
      await audit(env, { actor: caller.sub, role: caller.role, action: "update", table: "ct_cost_lines", recordId: String(recId), before: before.rows[0], after: { ...updated, reason: String(body.reason).trim() } });
      return jsonOk({ record: updated }, origin, env);
    }
    if (resource === "lines" && method === "DELETE" && recId) {
      const body = await request.json().catch(() => null);
      if (!body || !String(body.reason || "").trim()) return jsonError("reason required", 400, origin, env);
      const before = await dbSelectRaw(env, "ct_cost_lines", new URLSearchParams({ id: `eq.${recId}`, select: "*" }));
      if (!before.rows.length) return jsonError("Not found", 404, origin, env);
      const res = await fetch(`${env.SUPABASE_URL}/rest/v1/ct_cost_lines?id=eq.${encodeURIComponent(recId)}`, {
        method: "DELETE",
        headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` }
      });
      if (!res.ok) {
        const d = await res.text().catch(() => "");
        console.error("COSTS line delete", res.status, d.slice(0, 200));
        return jsonError(`Delete failed (${res.status})`, 500, origin, env);
      }
      // w11 θέμα 6 (owner 21/9): an imported line can be deleted (reason
      // mandatory, as for every line) — but the document must not pretend it
      // still agrees 1:1 with its statement: ct_cost_docs.lines_deleted
      // (migration 041, guarded until it exists) counts what left after the
      // commit, the audit row names the statement and the imported key.
      let docLinesDeleted = null;
      if (before.rows[0].doc_id != null) {
        try {
          const d = await dbSelectRaw(env, "ct_cost_docs", new URLSearchParams({ id: `eq.${before.rows[0].doc_id}`, select: "id,lines_deleted" }));
          if (d.rows.length) {
            docLinesDeleted = (d.rows[0].lines_deleted || 0) + 1;
            await ctDbPatch(env, "ct_cost_docs", `id=eq.${before.rows[0].doc_id}`, { lines_deleted: docLinesDeleted });
          }
        } catch (e) {
          if (!isMissingRelationError(e.message)) console.error("COSTS line delete: lines_deleted update failed", e.message);
        }
      }
      await audit(env, { actor: caller.sub, role: caller.role, action: "delete", table: "ct_cost_lines", recordId: String(recId), before: before.rows[0], after: { reason: String(body.reason).trim(), doc_id: before.rows[0].doc_id || null, import_key: before.rows[0].import_key || null, doc_lines_deleted: docLinesDeleted } });
      return jsonOk({ deleted: true, doc_lines_deleted: docLinesDeleted }, origin, env);
    }
    // ---- LEDGER (Μισθοδοσία Οδηγών) — spec 2026-09-05 §4 ----
    // ---- GET /costs/ledger : one row per driver + reconciliation gap ----
    if (resource === "ledger" && method === "GET" && !recId) {
      // ?pending=1 — the «Χωρίς αξία» queue (brief 15/9, Ομάδα 4): every live
      // trip line still without a value, across ALL drivers, so Θοδωρής fills
      // values from one list instead of opening 49 cards. Same view the card
      // reads (dl_v_entries.pending), same ledger GET permission; the driver
      // name is joined in the browser from the balances it already holds.
      if (url.searchParams.get("pending") === "1") {
        const params = new URLSearchParams({
          select: "id,driver_id,entry_date,date_end,rt_id,rt_code,route_text,route_legs,advance,expenses",
          pending: "eq.true",
          order: "entry_date.desc,id.desc",
          limit: "2000"
        });
        params.append("deleted_at", "is.null");
        const pend = await dbSelectRaw(env, "dl_v_entries", params);
        return jsonOk({ records: pend.rows }, origin, env);
      }
      const month = url.searchParams.get("month");
      let monthRangeResult = null;
      if (month) {
        monthRangeResult = monthRange(month);
        if (monthRangeResult.error) return jsonError(monthRangeResult.error, 400, origin, env);
      }
      // Αρχική με κάρτες (Figma 614/616:1011) needs each driver's trips/value/
      // payments for the selected month. 49 active drivers with movements (measured
      // 14/9) — one dl_v_entries call per driver from the browser would be 49-68
      // requests per page load; one extra query here, aggregated server-side, is one.
      const monthQuery = monthRangeResult
        ? (() => {
            const params = new URLSearchParams({
              // local_move_id (060): aggregateMonth counts a local driver's
              // day lines as local_days, apart from trips. ΠΡΟΫΠΟΘΕΣΗ DEPLOY:
              // 060 ran first — without the view column PostgREST answers
              // 42703, which the catch below turns into a 503 naming 060.
              select: "id,driver_id,entry_type,entry_date,trip_value,advance,expenses,amount,pending,cancelled,local_move_id",
              limit: "5000"
            });
            params.append("entry_date", `gte.${monthRangeResult.from}`);
            params.append("entry_date", `lte.${monthRangeResult.to}`);
            params.append("deleted_at", "is.null");
            return dbSelectRaw(env, "dl_v_entries", params).catch((e) => {
              if (schemaBehind060(e)) e.schemaBehind060 = true;
              throw e;
            });
          })()
        : Promise.resolve(null);
      let bal, gap, monthRows;
      try {
        [bal, gap, monthRows] = await Promise.all([
          dbSelectRaw(env, "dl_v_balance", new URLSearchParams({ select: "*", order: "full_name.asc", limit: "300" })),
          dbSelectRaw(env, "dl_v_rt_gap", new URLSearchParams({ select: "rt_id,code,driver_id,date_start", limit: "500" })),
          monthQuery
        ]);
      } catch (e) {
        if (e && e.schemaBehind060) return schemaBehind060Response(origin, env);
        throw e;
      }
      const result = { records: bal.rows, gap: gap.rows.length, gapRts: gap.rows };
      if (monthRangeResult) {
        result.month = { from: monthRangeResult.from, to: monthRangeResult.to, drivers: aggregateMonth(monthRows.rows) };
      }
      return jsonOk(result, origin, env);
    }
    // ---- GET /costs/ledger/:driverId?year= : the driver's ledger ----
    if (resource === "ledger" && method === "GET" && recId && recId !== "import") {
      const year = url.searchParams.get("year");
      if (year && !/^\d{4}$/.test(year)) return jsonError("year must be YYYY", 400, origin, env);
      // T6 (ValueDriven 4/12/2026): PostgREST answers at most 1,000 rows a request (db-max-rows), so the old «limit
      // 2000» gave a driver with more lines only the newest 1,000 and the card dropped the oldest in silence (driver 34:
      // 1,134 on 4/12). Pages of 1,000 by offset (the order ends in id, so it is total) up to the exact count, taken from
      // dl_entries (one row per view row; an index read, never count=exact on the view). Fewer rows than the count
      // (a line added or deleted between pages) is an error, never a short card (principle 1).
      const LEDGER_PAGE = 1e3, LEDGER_MAX_PAGES = 20;
      const scope = (p) => {
        p.append("driver_id", `eq.${recId}`);
        if (year) { p.append("entry_date", `gte.${year}-01-01`); p.append("entry_date", `lte.${year}-12-31`); }
        return p;
      };
      const pageAt = (offset) => {
        const p = scope(new URLSearchParams({ select: "*", order: "entry_date.desc,id.desc", limit: String(LEDGER_PAGE) }));
        if (offset) p.set("offset", String(offset));
        return p;
      };
      const [counted, first, rts] = await Promise.all([
        dbSelectRaw(env, "dl_entries", scope(new URLSearchParams({ select: "id", limit: "1" })), { Prefer: "count=exact" }),
        dbSelectRaw(env, "dl_v_entries", pageAt(0)),
        // RTs of this driver still without a live ledger line — the form's «Σύνδεση με RT» list
        dbSelectRaw(env, "dl_v_rt_gap", new URLSearchParams({ select: "rt_id,code,date_start", driver_id: `eq.${recId}`, order: "date_start.desc" }))
      ]);
      const total = dbExactCount(counted.contentRange, "dl_entries");
      const records = first.rows.slice();
      for (let pages = 1; records.length < total && pages < LEDGER_MAX_PAGES; pages++) {
        const { rows } = await dbSelectRaw(env, "dl_v_entries", pageAt(records.length));
        if (!rows.length) break;
        records.push(...rows);
      }
      if (records.length !== total) throw new Error(`ledger driver ${recId}: read ${records.length} of ${total} lines`);
      return jsonOk({ records, rts: rts.rows }, origin, env);
    }
    // ---- POST /costs/ledger : new trip / payment ----
    if (resource === "ledger" && method === "POST" && !recId) {
      const body = await request.json().catch(() => null);
      const v = validateNewEntry(body);
      if (v.error) return jsonError(v.error, 400, origin, env);
      const drv = await dbSelectRaw(env, "drivers", new URLSearchParams({ select: "id,active,deleted_at", id: `eq.${v.row.driver_id}` }));
      if (!drv.rows.length || drv.rows[0].deleted_at) return jsonError("driver_id: unknown driver", 400, origin, env);
      if (v.row.rt_id) {
        const rt = await dbSelectRaw(env, "ct_round_trips", new URLSearchParams({ select: "id,driver_id,trip_type", id: `eq.${v.row.rt_id}` }));
        if (!rt.rows.length) return jsonError("rt_id: unknown round trip", 400, origin, env);
        if (rt.rows[0].driver_id !== v.row.driver_id) return jsonError("rt_id: the round trip belongs to another driver", 400, origin, env);
        if (v.row.expenses != null) {
          const cash = await dlCashLines(env, v.row.rt_id);
          if (cash.n > 0) return dlCashLockError(cash, origin, env);
        }
      }
      v.row.created_by = caller.sub;
      let created;
      try { created = await dbInsert(env, "dl_entries", v.row); }
      catch (e) {
        // the partial unique index dl_rt_live: a second live line for the same RT
        if (/23505|dl_rt_live/.test(e.message)) return jsonError("rt_id: this round trip already has a ledger line", 409, origin, env);
        throw e;
      }
      await audit(env, { actor: caller.sub, role: caller.role, action: "create", table: "dl_entries", recordId: String(created.id), after: created });
      return jsonOk({ record: created }, origin, env, 201);
    }
    // ---- PATCH /costs/ledger/:id : fill, correct (reason), cancel (reason) ----
    if (resource === "ledger" && method === "PATCH" && recId) {
      const body = await request.json().catch(() => null);
      const before = await dbSelectRaw(env, "dl_entries", new URLSearchParams({ id: `eq.${recId}`, select: "*" }));
      if (!before.rows.length) return jsonError("Not found", 404, origin, env);
      // 060: a local driver's day line is the system's (ledger-rules.mjs) —
      // checked before cancel/restore/validatePatch so none of them can move it.
      const localLock = localLineLockError(body, before.rows[0]);
      if (localLock) return jsonError(localLock, 400, origin, env);
      if (before.rows[0].deleted_at && !(body && body.restore)) return jsonError("entry is cancelled", 409, origin, env);
      // Coordinator D3 (4/10), owner 5/10: a local line is cancelled only when
      // no live relay of its driver is left that day — whoever the driver —
      // read live here, decided in ledger-rules.mjs. 409: the same request may
      // pass later (after the relay is deleted from the Weekly).
      if (before.rows[0].local_move_id != null && body && body.cancel) {
        const why = localLineCancelError(await localLineCancelFacts(env, before.rows[0]));
        if (why) return jsonError(why, 409, origin, env);
      }
      let patch;
      if (body && body.restore) {
        // undoing a cancellation rewrites history, so it needs a reason and a
        // narrow role list. Owner-only until 15/9/2026; owner decision 15/9
        // (via coordinator, brief Ομάδα 4 απόφαση α): management too — Θοδωρής
        // enters the payroll and a wrong-click cancellation must not stay
        // locked until the owner logs in. accountant/dispatcher stay refused.
        // The same list gates the «Επαναφορά» menu item in modules/payroll.js
        // (dlCanRestore) — keep the two in step (αρχή 3).
        if (!["owner", "management"].includes(caller.role)) return jsonError("Forbidden", 403, origin, env);
        // restoring a live row would write a false «επαναφορά» into the audit trail
        if (!before.rows[0].deleted_at) return jsonError("entry is not cancelled", 409, origin, env);
        if (!String(body.reason || "").trim()) return jsonError("reason required to restore", 400, origin, env);
        patch = { deleted_at: null, deleted_reason: null, note: ((before.rows[0].note || "") + " · επαναφορά: " + String(body.reason).trim()).trim() };
      } else {
        const v = validatePatch(body, before.rows[0]);
        if (v.error) return jsonError(v.error, 400, origin, env);
        if (v.needsReason && !String((body || {}).reason || "").trim()) return jsonError("reason required to change a written value", 400, origin, env);
        patch = v.patch;
        if ("expenses" in patch && before.rows[0].rt_id) {
          const cash = await dlCashLines(env, before.rows[0].rt_id);
          if (cash.n > 0) return dlCashLockError(cash, origin, env);
        }
      }
      patch.updated_at = new Date().toISOString();
      let updated;
      try {
        updated = await ctDbPatch(env, "dl_entries", `id=eq.${encodeURIComponent(recId)}`, patch);
      } catch (e) {
        // PATCH can move rt_id too (TRIP_EDITABLE in ledger-rules.mjs) and hit the
        // same dl_rt_live unique index or FK as the create path (index.js:2941), but
        // had no catch here — it fell through to handleCosts' generic 500 instead
        // of the 409/400 the equivalent POST conflict already gets (verify-worker §4).
        // 060 first: the base refuses a local line's cancel/restore itself
        // (dl_local_line_guard, the floor under the D3 check above — reached in
        // a race, e.g. a relay saved between the facts read and this PATCH).
        // Hint «local_relay:<code>» → 409 with its Greek text, never the 500.
        const rule = stockRuleError(e);
        if (rule) return jsonError(rule.message, 409, origin, env);
        if (/23505|dl_rt_live/.test(e.message)) return jsonError("rt_id: this round trip already has a ledger line", 409, origin, env);
        if (/23503/.test(e.message)) return jsonError("rt_id: unknown round trip", 400, origin, env);
        if (/dl_cash_lock/.test(e.message)) return jsonError("expenses: Μετρητά Μ = γραμμές μετρητών του δρομολογίου — καταχώρησε ή διόρθωσε τη γραμμή στα Έξοδα Δρομολογίων (dl_cash_lock)", 400, origin, env);
        throw e;
      }
      await audit(env, { actor: caller.sub, role: caller.role, action: "update", table: "dl_entries", recordId: String(recId), before: before.rows[0], after: { ...updated, reason: String((body || {}).reason || "").trim() || null } });
      return jsonOk({ record: updated }, origin, env);
    }
    // ---- POST /costs/ledger/import : one Excel file = one atomic batch (owner) ----
    if (resource === "ledger" && method === "POST" && recId === "import") {
      if (caller.role !== "owner") return jsonError("Forbidden", 403, origin, env);
      const body = await request.json().catch(() => null);
      if (!body || !Number.isInteger(body.driver_id) || !Array.isArray(body.rows) || !body.rows.length || !body.file_hash || !body.file_name) {
        return jsonError("driver_id, file_name, file_hash, rows[] required", 400, origin, env);
      }
      // A file with a run-away row count would still pass every per-row check and
      // reach dl_import as one giant statement — cap it before that, not after.
      if (body.rows.length > 2000) return jsonError("rows: max 2000 per file", 400, origin, env);
      // The plain POST checks the driver exists before writing (index.js:2929-2930);
      // import skipped this, so a bad driver_id fell through to an FK violation inside
      // dl_import and surfaced as a generic 500 instead of a clean 400 (verify-worker §1).
      const drv = await dbSelectRaw(env, "drivers", new URLSearchParams({ select: "id,deleted_at", id: `eq.${body.driver_id}` }));
      if (!drv.rows.length || drv.rows[0].deleted_at) return jsonError("driver_id: unknown driver", 400, origin, env);
      for (let i = 0; i < body.rows.length; i++) {
        if (body.rows[i].driver_id !== void 0 && body.rows[i].driver_id !== body.driver_id) {
          return jsonError(`row ${i + 1}: driver_id differs from the batch`, 400, origin, env);
        }
        // dl_import's INSERT has no rt_id column — accepting it here would silently
        // drop it, the same trap CLAUDE.md's «μηχανισμός-παγίδα 1» warns about.
        if (body.rows[i].rt_id !== void 0) {
          return jsonError(`row ${i + 1}: rt_id is not accepted by import`, 400, origin, env);
        }
        const v = validateNewEntry({ ...body.rows[i], driver_id: body.driver_id });
        if (v.error) return jsonError(`row ${i + 1}: ${v.error}`, 400, origin, env);
      }
      const batch = crypto.randomUUID();
      let result;
      try {
        result = await dbRpc(env, "dl_import", { p_driver_id: body.driver_id, p_batch: batch, p_file_name: body.file_name, p_file_hash: body.file_hash, p_rows: body.rows, p_actor: "import:" + caller.sub });
      } catch (e) {
        if (/DL_DUPLICATE_FILE/.test(e.message)) return jsonError("this file was already imported", 409, origin, env);
        throw e;
      }
      await audit(env, { actor: caller.sub, role: caller.role, action: "create", table: "dl_import_batches", recordId: batch, after: { driver_id: body.driver_id, file_name: body.file_name, ...result } });
      return jsonOk(result, origin, env, 201);
    }
    // ---- GET /costs/pnl  (ΑΠΟΤΕΛΕΣΜΑΤΑ — ΜΟΝΟ OWNER, spec §10.2.11) ----
    if (resource === "pnl" && method === "GET") {
      // It was one read of «limit 300» with nothing said (8/11: 248 RTs, 18 in 7 days, so it would have cut around
      // 22-29/11, from the list AND the totals). Owner 8/11: no cap, every RT reachable («θέλω να έχω πρόσβαση σε όλα»).
      // So the view is read in keyset pages (id.desc, id < last) until the exact count is reached; the count comes from
      // [since 11/12/2026, T259: the list reads the stored copy, count and pages alike; what follows describes the live
      // fallback, and the paging rules hold for both]
      // ct_round_trips with the view's own WHERE (status <> cancelled) and the same filters - an index read, never
      // count=exact on the view (it ran past the statement timeout on 28/10).
      // PNL_PAGE = PostgREST's db-max-rows (1000), so one read until 1000 RTs - as before. Each later page recomputes
      // the view (the filter is not pushed into its aggregates): measured 8/11 a whole read of the view took ~0.25 s
      // for 248 RTs, so pages cost ~that much each past 1000. A page shorter than asked is the end only once the count
      // is reached (a lower db-max-rows shortens every page); an empty page always ends. The count read also takes the
      // highest id (ct_round_trips.id is GENERATED ALWAYS AS IDENTITY, in creation order): rows above it were created
      // after the count and are left for the next load, so a new RT can never make the rows reach the count before
      // the oldest RT is read. Left open: identity ids are handed out in order but committed in any order, so an RT
      // whose transaction commits just after the count lands inside the bound; with db-max-rows below PNL_PAGE (every
      // page short) that could end the read one row early. db-max-rows is 1000 = PNL_PAGE, so a short page is the
      // real end; lowering it needs this rule revisited. Fewer rows than the count (an RT the view's joins drop, an RT cancelled between the
      // reads, PNL_MAX_PAGES) is truncated: said on the banner and logged, never a silent short list (principle 1).
      // 1e3, not 1000: esbuild (wrangler) rewrites 1000 as 1e3, and the guard marker must read the same in the
      // source, the dry-run bundle and the CF download
      const PNL_PAGE = 1e3;
      const PNL_MAX_PAGES = 50;
      const q = url.searchParams;
      const filters = [];
      if (q.get("from")) filters.push(["date_start", `gte.${q.get("from")}`]);
      if (q.get("to")) filters.push(["date_start", `lte.${q.get("to")}`]);
      if (q.get("scope")) filters.push(["scope", `eq.${q.get("scope")}`]);
      if (q.get("truck_id")) filters.push(["truck_id", `eq.${q.get("truck_id")}`]);
      const page = (last) => new URLSearchParams([["select", "*"], ["order", "id.desc"], ["limit", String(PNL_PAGE)],
        ...filters, ...(last == null ? [] : [["id", `lt.${last}`]])]);
      const countParams = new URLSearchParams([["select", "id"], ["status", "neq.cancelled"], ["order", "id.desc"],
        ["limit", "1"], ...filters]);
      // The count first, then the pages - never both at once (code review xhigh 9/11): with the page read before the
      // count, an RT created between them is in the count and under maxId but not in the rows, a false «truncated».
      // Count first, that RT's id is above maxId and waits for the next load.
      const readAll = async (countTable, pageTable) => {
        const counted = await dbSelectRaw(env, countTable, countParams, { Prefer: "count=exact" });
        const first = await dbSelectRaw(env, pageTable, page(null));
        const total = dbExactCount(counted.contentRange, countTable);
        const maxId = total > 0 ? Number(counted.rows[0] && counted.rows[0].id) : -Infinity;
        if (Number.isNaN(maxId)) throw new Error(`${countTable}: count ${total} without its highest id`);
        const rows = first.rows.filter((r) => r.id <= maxId);
        let got = first.rows.length, last = got ? first.rows[got - 1].id : null, pages = 1;
        while (got > 0 && !(got < PNL_PAGE && rows.length >= total) && pages < PNL_MAX_PAGES) {
          const { rows: next } = await dbSelectRaw(env, pageTable, page(last));
          rows.push(...next.filter((r) => r.id <= maxId));
          got = next.length; last = got ? next[got - 1].id : last; pages++;
        }
        return { rows, total, pages };
      };
      // The list reads ct_rt_pnl_stored, a copy of ct_v_rt_pnl refreshed every 5 minutes by pg_cron (ValueDriven
      // 11/12/2026, ops T259): production spends 0.9 to 6.5 s only planning the view, the reads stop at 8 s. Count and
      // pages come from the same copy, so they agree; the trips the view drops are ct_rt_pnl_stored_meta.missing,
      // counted at each refresh. The paper (pnl-paper) still reads the live view.
      // FALLBACK: a copy that is missing, unreadable, older than 15 minutes or no longer has the view's columns
      // (meta.columns_match, checked at each refresh) is not used: the list reads the live view as before 11/12, and
      // says so (source "live"). The worst case is the old behaviour, never a broken page or a silently old list.
      const PNL_STORED_MAX_AGE_MS = 15 * 60e3;
      let stored = null, why = "";
      try {
        const [meta] = (await dbSelectRaw(env, "ct_rt_pnl_stored_meta",
          new URLSearchParams([["select", "refreshed_at,missing,columns_match"]]))).rows;
        const age = meta ? Date.now() - Date.parse(meta.refreshed_at) : NaN;
        if (!meta) why = "no meta row";
        else if (!(age <= PNL_STORED_MAX_AGE_MS)) why = `copy ${Math.round(age / 60e3)} min old`;
        else if (meta.columns_match !== true) why = "copy columns differ from the view";
        else stored = { meta, ...(await readAll("ct_rt_pnl_stored", "ct_rt_pnl_stored")) };
      } catch (e) {
        why = String(e && e.message || e).slice(0, 200);
      }
      if (!stored) console.error(`[costs/pnl] stored copy not used (${why}): reading the live view`);
      const { rows, total, pages } = stored || await readAll("ct_round_trips", "ct_v_rt_pnl");
      // missing is counted over every live trip: added to the total only when the page asked for all of them (it
      // sends no filter today); with a filter it cannot be placed, so it still marks the list truncated
      const dropped = stored ? Math.max(Number(stored.meta.missing) || 0, 0) : 0;
      const said = total + (filters.length === 0 ? dropped : 0);
      const truncated = rows.length < said || dropped > 0;
      if (truncated) console.error(`[costs/pnl] read ${rows.length} of ${said} RTs in ${pages} page(s), ${dropped} dropped by the view`);
      return jsonOk({ records: rows, truncated, total: said, source: stored ? "stored" : "live",
        stored_at: stored ? stored.meta.refreshed_at : null }, origin, env);
    }
    // ---- GET /costs/pnl-paper?rt=<id> | ?from=<date>&to=<date>  (P&L PAPERS — OWNER ONLY) ----
    // The two approved P&L prints (owner 3/11/2026, Figma 2542:7735 one trip, 2537:7735 a week;
    // docs/design/prints-pnl-week-2026-11-03.md). The 105 views as they are, raw: the paper adds
    // nothing of its own, it lays the rows out and proves its totals against ct_v_rt_pnl (a total
    // that does not match = no paper, said on the page). A failed read is a 500, never an empty
    // paper: «nothing to print» and «could not read» must not look alike (principle 1).
    // ct_v_rt_revenue_legs is read for ONE trip only: it costs seconds of planning (105 header).
    if (resource === "pnl-paper" && method === "GET") {
      const q = url.searchParams;
      const rt = q.get("rt"), from = q.get("from"), to = q.get("to");
      // a real calendar day: V8's Date.parse rolls 2026-02-30 into March, so the day must round-trip
      const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s))
        && new Date(s + "T00:00:00Z").toISOString().slice(0, 10) === s;
      const single = rt !== null;
      if (single ? !/^\d{1,12}$/.test(rt) : !(isDate(from) && isDate(to) && from <= to)) {
        return jsonError("Μη έγκυρο δρομολόγιο ή εβδομάδα", 400, origin, env);
      }
      // a week paper is a week: more than 31 days is a mistake in the link, not a longer paper
      if (!single && (Date.parse(to) - Date.parse(from)) / 864e5 > 31) {
        return jsonError("Μη έγκυρο δρομολόγιο ή εβδομάδα", 400, origin, env);
      }
      const P = (o) => new URLSearchParams(o);
      const inIds = (ids) => `in.(${ids.join(",")})`;
      // PostgREST stops a read at db-max-rows (1000 on Supabase) without saying so: a list that long may be
      // cut, and a cut list would make the paper refuse for the wrong reason (or worse) — a failed read instead
      const lists = (all) => all.map((r) => {
        if (!r || !Array.isArray(r.rows)) throw new Error("pnl-paper: a read is not a list");
        if (r.rows.length >= 1000) throw new Error("pnl-paper: a read reached the row cap");
        return r.rows;
      });
      const none = Promise.resolve({ rows: [] });
      const PNL_PAPER_LIMIT = 120;
      try {
        const pnlParams = single ? P({ select: "*", id: `eq.${rt}` })
          : P({ select: "*", order: "date_start.asc,id.asc", limit: String(PNL_PAPER_LIMIT + 1) });
        if (!single) { pnlParams.append("date_start", `gte.${from}`); pnlParams.append("date_start", `lte.${to}`); }
        const [pnlRows] = lists([await dbSelectRaw(env, "ct_v_rt_pnl", pnlParams)]);
        if (single && pnlRows.length !== 1) return jsonError("Το δρομολόγιο δεν βρέθηκε", 404, origin, env);
        // more trips than the paper reads = said, never a shorter paper that looks whole
        const truncated = pnlRows.length > PNL_PAPER_LIMIT;
        const trips = pnlRows.slice(0, PNL_PAPER_LIMIT);
        if (!trips.length) {
          return jsonOk({ trips, complete: [], cost_cat: [], costs: [], rts: [], partner_cost: [], legs: [], revenue_legs: [], v5_lines: [],
            orders: [], nat_loads: [], nat_orders: [], clients: [], locations: [], truncated }, origin, env);
        }
        const ids = inIds(trips.map((t) => Number(t.id)));
        // v5 trips (model 2) have no ct_rt_legs: their loads are the v5 revenue lines (light; the week paper's
        // «from → to» of a national trip comes from them, the trip paper reads them inside revenue_legs)
        const [complete, costCat, costs, rts, partnerCost, legs, revenueLegs, v5Lines] = lists(await Promise.all([
          dbSelectRaw(env, "ct_v_rt_complete", P({ select: "*", rt_id: ids })),
          dbSelectRaw(env, "ct_v_rt_cost_cat", P({ select: "*", rt_id: ids, order: "rt_id.asc,category.asc,toll_country.asc.nullslast" })),
          dbSelectRaw(env, "ct_v_rt_costs", P({ select: "rt_id,lines_net,vat,wear,dl_trip_value,dl_expenses,dl_cash_overlap,partner_planned,partner_invoiced", rt_id: ids })),
          dbSelectRaw(env, "ct_round_trips", P({ select: "id,model", id: ids })),
          dbSelectRaw(env, "ct_v_rt_partner_cost", P({ select: "rt_id,cost", rt_id: ids })),
          dbSelectRaw(env, "ct_rt_legs", P({ select: "id,rt_id,seq,direction,order_id,nat_load_id", rt_id: ids, order: "rt_id.asc,seq.asc.nullslast,id.asc" })),
          single ? dbSelectRaw(env, "ct_v_rt_revenue_legs", P({ select: "*", rt_id: ids, order: "source.asc,leg_id.asc.nullslast,v5_leg_id.asc.nullslast" })) : none,
          single ? none : dbSelectRaw(env, "ct_v_v5_revenue", P({ select: "rt_id,nat_order_id,leg_id", rt_id: ids, order: "rt_id.asc,leg_id.asc.nullslast" }))
        ]));
        // What the loads are (client, from → to, pallets, days): only the rows the legs name
        const uniq = (vals) => [...new Set(vals.filter((v) => v != null))];
        const orderIds = uniq([...legs.map((l) => l.order_id), ...revenueLegs.map((l) => l.order_id)]);
        const natLoadIds = uniq(legs.map((l) => l.nat_load_id));
        const natOrderIds = uniq([...revenueLegs, ...v5Lines].map((l) => l.nat_order_id));
        const ORDER_COLS = "id,reference,direction,client_id,parent_order_id,leg_no,loading_datetime,delivery_datetime,loading_location_1_id,unloading_location_1_id,"
          + Array.from({ length: 10 }, (_, i) => `loading_pallets_${i + 1}`).join(",");
        const [orders, natLoads, natOrders] = lists(await Promise.all([
          orderIds.length ? dbSelectRaw(env, "orders", P({ select: ORDER_COLS, id: inIds(orderIds) })) : none,
          natLoadIds.length ? dbSelectRaw(env, "national_loads", P({ select: "id,direction,client,total_pallets,loading_datetime,delivery_datetime,pickup_location_1_id,delivery_location_1_id", id: inIds(natLoadIds) })) : none,
          natOrderIds.length ? dbSelectRaw(env, "national_orders", P({ select: "id,direction,client_id,pallets,loading_datetime,delivery_datetime,pickup_location_1_id,delivery_location_1_id", id: inIds(natOrderIds) })) : none
        ]));
        const clientIds = uniq([...orders, ...natOrders].map((o) => o.client_id));
        const locIds = uniq([
          ...orders.flatMap((o) => [o.loading_location_1_id, o.unloading_location_1_id]),
          ...natLoads.flatMap((n) => [n.pickup_location_1_id, n.delivery_location_1_id]),
          ...natOrders.flatMap((n) => [n.pickup_location_1_id, n.delivery_location_1_id])
        ]);
        const [clients, locations] = lists(await Promise.all([
          clientIds.length ? dbSelectRaw(env, "clients", P({ select: "id,company_name", id: inIds(clientIds) })) : none,
          locIds.length ? dbSelectRaw(env, "locations", P({ select: "id,name,city,country", id: inIds(locIds) })) : none
        ]));
        return jsonOk({ trips, complete, cost_cat: costCat, costs, rts, partner_cost: partnerCost, legs, revenue_legs: revenueLegs,
          v5_lines: v5Lines, orders, nat_loads: natLoads, nat_orders: natOrders, clients, locations, truncated }, origin, env);
      } catch (e) {
        console.error("COSTS pnl-paper read", e.message);
        return jsonError("Τα στοιχεία του χαρτιού δεν διαβάστηκαν", 500, origin, env);
      }
    }
    // ---- GET /costs/pallet-gate — ποιες διαδρομές partner περιμένουν δελτίο ----
    // Το PnL τους είναι ελλιπές όσο λείπει: οι χαμένες παλέτες είναι κόστος.
    if (resource === "pallet-gate" && method === "GET") {
      const params = new URLSearchParams();
      params.set("select", "*");
      params.set("limit", "500");
      const { rows } = await dbSelectRaw(env, "ct_v_rt_pallet_gate", params);
      return jsonOk({ records: rows }, origin, env);
    }
    // ---- GET /costs/stock-lots[?lot=<stock lot rec>] — Ε1 allocation (ΜΟΝΟ OWNER) ----
    // Reads the two 057 money views as they are: the DB computes net, the
    // per-piece amounts (running-total rounding, so the cents always add up
    // to net) and the in-stock / written-off remainder — nothing is
    // recalculated here (one rule, one place). A failed read is a 500 with
    // its own message, never an empty list: «no allocation» and «could not
    // read the allocation» must look different on the owner's screen (αρχή 1).
    if (resource === "stock-lots" && method === "GET" && !recId) {
      const lot = url.searchParams.get("lot");
      if (lot !== null && !/^rec[A-Za-z0-9]{1,32}$/.test(lot)) {
        return jsonError("Μη έγκυρη παρτίδα", 400, origin, env);
      }
      const lotsParams = new URLSearchParams({ select: "*", order: "lot_id.asc" });
      const piecesParams = new URLSearchParams({ select: "*", order: "lot_id.asc,seq.asc" });
      if (lot) {
        lotsParams.set("lot_rec", `eq.${lot}`);
        piecesParams.set("lot_rec", `eq.${lot}`);
      }
      let lots, pieces;
      try {
        [{ rows: lots }, { rows: pieces }] = await Promise.all([
          dbSelectRaw(env, "stock_v_lot_money", lotsParams),
          dbSelectRaw(env, "stock_v_lot_alloc", piecesParams)
        ]);
      } catch (e) {
        console.error("COSTS stock-lots read", e.message);
        return jsonError("Ο επιμερισμός δεν διαβάστηκε", 500, origin, env);
      }
      if (!Array.isArray(lots) || !Array.isArray(pieces)) {
        return jsonError("Ο επιμερισμός δεν διαβάστηκε", 500, origin, env);
      }
      return jsonOk({ lots, pieces }, origin, env);
    }
    // ---- PATCH /costs/stock-lots/<lotRec>  {warehouse_charge} — «Χρέωση αποθήκης» (ΜΟΝΟ OWNER) ----
    // Contract round 2 (owner 4/10/2026). The lot's charge is ADDED to the
    // partner assignment on its source order: this field is only what the
    // warehouse charges that is NOT already in that assignment (storage when
    // the warehouse partner also carried it in; everything when our own truck
    // did) — each euro is entered once (αρχή 3). NULL = not entered (with no
    // assignment the lot stays unallocated and the auditor says so); 0 = the
    // warehouse charges nothing.
    // Owner only (Ε1): it is lot money, never on the tblStockLots facade that
    // dispatchers read. The DB keeps the last word: CHECK ≥ 0, and
    // stock_guard_lots refuses a change on an invoiced lot (→ Greek 422).
    if (resource === "stock-lots" && method === "PATCH" && recId) {
      if (!/^rec[A-Za-z0-9]{1,32}$/.test(recId)) {
        return jsonError("Μη έγκυρη παρτίδα", 400, origin, env);
      }
      const body = await request.json().catch(() => void 0);
      if (!stockChargeBodyOk(body)) {
        return jsonError("Μη έγκυρη χρέωση αποθήκης", 400, origin, env);
      }
      const charge = body.warehouse_charge;
      let before;
      try {
        ({ rows: [before] } = await dbSelectRaw(env, "stock_lots", new URLSearchParams({ select: "id,legacy_id,warehouse_charge", legacy_id: `eq.${recId}`, deleted_at: "is.null" })));
      } catch (e) {
        console.error("COSTS stock-lots charge lookup", e.message);
        return jsonError("Η χρέωση αποθήκης δεν αποθηκεύτηκε", 500, origin, env);
      }
      if (!before) return jsonError("Η παρτίδα δεν βρέθηκε", 404, origin, env);
      let updated;
      try {
        // By the primary key just read (one row at most, whatever happens to
        // legacy_id), and deleted_at again: a lot unmarked between the lookup
        // and this PATCH matches 0 rows (→ 409 below), it is never written.
        updated = await ctDbPatch(env, "stock_lots", `id=eq.${Number(before.id)}&deleted_at=is.null`, { warehouse_charge: charge });
      } catch (e) {
        const rule = stockRuleError(e);
        if (rule) return stockRuleResponse(rule, origin, env);
        console.error("COSTS stock-lots charge write", e.message);
        return jsonError("Η χρέωση αποθήκης δεν αποθηκεύτηκε", 500, origin, env);
      }
      // 0 rows is a write that did not happen — loud, never a 200 (αρχή 1).
      if (!updated) return jsonError("Η χρέωση αποθήκης δεν γράφτηκε", 409, origin, env);
      await audit(env, { actor: caller.sub, role: caller.role, action: "update", table: "stock_lots", recordId: recId, before: { warehouse_charge: before.warehouse_charge }, after: { warehouse_charge: updated.warehouse_charge } });
      // Read the lot back from the money view instead of echoing the body: the
      // screen repaints from what the DB stored and recomputed (charge_total,
      // net, per pallet, status), so a typed value is never shown as saved.
      let lot;
      try {
        ({ rows: [lot] } = await dbSelectRaw(env, "stock_v_lot_money", new URLSearchParams({ select: "*", lot_rec: `eq.${recId}` })));
      } catch (e) {
        console.error("COSTS stock-lots charge read-back", e.message);
      }
      // The write landed and is audited, so «not saved» would be a lie here;
      // say what actually failed.
      if (!lot) return jsonError("Η χρέωση αποθήκης γράφτηκε, αλλά δεν ξαναδιαβάστηκε — άνοιξε ξανά την παραγγελία", 500, origin, env);
      return jsonOk({ lot }, origin, env);
    }

    // ══════════════════════════════════════════════════════════════════════
    // ---- /costs/import/* — DKV statement import (Φ2, spec 2026-09-08-dkv-import-design.md §5) ----
    // ══════════════════════════════════════════════════════════════════════
    // migration 024 (ct_import_rules table + ct_cost_docs.lines_*/parser_version +
    // ct_cost_lines.import_key) has NOT been executed yet (worker/migrations/024_import_rules.sql
    // header). Every read/write that touches those must survive a 42P01 (missing
    // relation) or 42703 (missing column) from PostgREST — never crash, always say
    // so in the response (CLAUDE.md «ό,τι δεν γίνεται, πρέπει να ακούγεται»).
    if (resource === "import" && recId === "parse" && method === "POST") {
      const body = await request.json().catch(() => null);
      if (!body || body.source !== "DKV" || !Array.isArray(body.files) || !body.files.length) {
        return jsonError("source:'DKV' + files[] required", 400, origin, env);
      }
      if (!body.zip_sha256) return jsonError("zip_sha256 required", 400, origin, env);
      // The hash becomes a storage object path and a filter value — only a
      // 64-hex string may pass (critic 8/9, finding 4: path traversal otherwise).
      if (!/^[0-9a-f]{64}$/i.test(body.zip_sha256)) return jsonError("zip_sha256 must be 64 hex chars", 400, origin, env);
      body.zip_sha256 = body.zip_sha256.toLowerCase();

      // migration 024 is one transaction (begin/commit) — the ct_import_rules
      // TABLE and the ct_cost_docs.zip_sha256/lines_*/parser_version COLUMNS
      // either all exist or none do. One cheap probe covers both, so the
      // zip-hash dedupe check below (which filters ct_cost_docs by the
      // migration-024 column zip_sha256) never crashes on 42703 either.
      let rules_unavailable = false;
      try {
        await dbSelectRaw(env, "ct_import_rules", new URLSearchParams({ select: "id", limit: "1" }));
      } catch (e) {
        if (isMissingRelationError(e.message)) rules_unavailable = true;
        else throw e;
      }

      // (a) same ZIP already confirmed → 409 with who/when (spec §5).
      // Skipped when migration 024 hasn't run: zip_sha256 doesn't exist yet to filter on.
      let existingDocs = { rows: [] };
      if (!rules_unavailable) {
        existingDocs = await dbSelectRaw(env, "ct_cost_docs", new URLSearchParams({
          select: "id,invoice_no,status,created_at,created_by",
          zip_sha256: `eq.${body.zip_sha256}`
        }));
        const confirmed = existingDocs.rows.find((d) => d.status === "confirmed");
        if (confirmed) {
          return jsonOk({ error: "already imported", doc_id: confirmed.id, invoice_no: confirmed.invoice_no, created_at: confirmed.created_at, created_by: confirmed.created_by }, origin, env, 409);
        }
      }

      // (b) parse — core/dkv-parser.js, same file the browser runs (spec §2).
      const parsed = DkvParser.parseDkv(body.files);

      // (b2) split half-month toll statement lines into per-day lines using
      // the "List of passages" PDFs, and join AT/SI/SK-style invoice lines
      // to their real passage day via `ref` (round 2, spec §1). Must run
      // before applyRules/matchRoundTrip: it works on the parser's own line
      // shape, and a split child needs `category` already at 'tolls' — set
      // by the parser's seed map, not yet touched by a saved rule.
      const split = splitByPassages(parsed.lines, parsed.passages);

      // (c) normalize with the three memories (spec §4).
      // Soft-deleted trucks must not win a plate match (critic 8/9, finding 8).
      const trucksRaw = (await dbSelectRaw(env, "trucks", new URLSearchParams({ select: "id,license_plate", deleted_at: "is.null", limit: "300" }))).rows;
      const trucks = trucksRaw.map((t) => ({ id: t.id, plate: DkvParser.normalizePlate(t.license_plate) }));
      const plateAliases = (await dbSelectRaw(env, "ct_plate_aliases", new URLSearchParams({ select: "alias,truck_id" }))).rows;
      const rules = rules_unavailable ? [] : (await dbSelectRaw(env, "ct_import_rules", new URLSearchParams({ select: "kind,key,value", source: "in.(DKV,ANY)" }))).rows;
      const normalized = applyRules(split.lines, { trucks, plateAliases, rules });

      // (d) match each line to a round trip (spec §4 score).
      // 073 / E10 + handover P3-3: the rows come from v_rt_vehicle_windows (072b), not ct_round_trips - today's
      // round trips (model 1) exactly as the old select, plus one row per OWNED segment of a v5 cycle with that
      // segment's truck, days and window (start_at/end_at), so a v5 line is matched by its hour (import-rules.mjs
      // matchCycles). The view exists from 072b on; this Worker is deployed only after 073, which needs 072b - a
      // missing view is a 500 on the preview (loud), never a silent fallback to the whole-cycle truck.
      const truckIds = [...new Set(normalized.map((l) => l.truck_id).filter((v) => v != null))];
      let rts = [];
      if (truckIds.length) {
        const rtParams = new URLSearchParams({ select: "id,truck_id,status,date_start,date_end,model,start_at,end_at", truck_id: `in.(${truckIds.join(",")})`, status: "neq.cancelled" });
        rts = (await dbSelectRaw(env, "v_rt_vehicle_windows", rtParams)).rows;
      }
      let lines = normalized.map((l) => ({ ...l, ...matchRoundTrip(l, rts, rules), import_key: buildImportKey(l) }));

      // (d2) spread DKV account fees across the RTs of the statement period
      // (spec Δ2, §Δ 13/9). Must run after matchRoundTrip above: the weight
      // per RT is computed from OTHER lines' rt_id in this same batch, which
      // don't exist until matchRoundTrip has assigned them. The statement's
      // own period (min/max date across every parsed line) is the fallback a
      // fee line uses when it has no date of its own — computed here, once,
      // ahead of the doc-level allDates calc below (which children would
      // reproduce identically anyway, since a child keeps the parent's dates).
      const feeStatementDates = lines.flatMap((l) => [l.service_date, l.period_from, l.period_to]).filter(Boolean).sort();
      const feeAlloc = allocateFees(lines, rts, {
        period_from: feeStatementDates[0] || null,
        period_to: feeStatementDates[feeStatementDates.length - 1] || null
      });
      lines = feeAlloc.lines;

      // (e) reconcile (spec §6 gate #1) — passages are excluded automatically:
      // they never enter parsed.lines, only parsed.passages.
      // w9 (17/9/2026): the E-SUMMARY footer, the REMOBIS VAT-refund statement
      // and the T4E operator statements gate the import too — see
      // import-rules reconcile(meta) and core/dkv-parser.js errors.t4e. The
      // BG entity's summary carried a third column the old regex never
      // matched: 0/19 rows → gate failed on every document → draft id 2 sat
      // with total_gross NULL and 0 lines for a week.
      const reconcileResult = reconcile(lines, (parsed.summary && parsed.summary.docs) || [], { summary: parsed.summary, refunds: parsed.refunds });
      const unknown_plates = [...new Set(lines.filter((l) => l.plate && l.truck_id == null).map((l) => l.plate))];

      // w11 θέμα 9 (owner 21/9): AFTER the gate (sums are unchanged by it) —
      // tolls become one line per RT × country × statement, account fees one
      // «Τέλη DKV» per RT. The commit re-runs the same function on what the
      // accountant sends, so a toll she assigns in the preview joins its group.
      const summaryDocNoEarly = (parsed.docs.find((d) => d.doc_type === "summary") || {}).doc_no || null;
      // Q7-1 (review r2): a fee spread onto a v5 cycle is filed under the cycle's FIRST OWNED segment
      // (aggregateLines). `rts` holds only the rows of the trucks with lines in this statement, so after a handover
      // 9 -> 10 with only truck 10 on the statement the first segment would be missing, and the money would follow
      // whichever trucks happened to have lines that month. Every OWNED row of those cycles is read by id instead.
      const feeCycleIds = [...new Set(lines.filter((l) => l.category === "dkv" && l.rt_id != null).map((l) => l.rt_id))]
        .filter((id) => rts.some((r) => r.id === id && r.model === 2));
      let rtsForFees = rts;
      if (feeCycleIds.length) {
        const cycleRows = (await dbSelectRaw(env, "v_rt_vehicle_windows", new URLSearchParams({ select: "id,truck_id,status,date_start,date_end,model,start_at,end_at", id: `in.(${feeCycleIds.join(",")})`, status: "neq.cancelled" }))).rows;
        rtsForFees = rts.filter((r) => !feeCycleIds.includes(r.id)).concat(cycleRows);
      }
      const aggregation = aggregateLines(lines, { statementDocNo: summaryDocNoEarly, rts: rtsForFees, trucks });
      lines = aggregation.lines;

      // w11 θέμα 0 (owner 21/9): manual lines the statement repeats — the
      // preview shows them side by side; the commit refuses to run while a
      // pair has no decision (see /costs/import/commit).
      let manual_twins = [];
      try {
        manual_twins = findManualTwins(lines, await dlManualCandidates(env, lines));
      } catch (e) {
        console.error("IMPORT parse manual twins lookup failed", e.message);
      }

      // ct_cost_docs.vat_refund (migration 036, DRAFT — owner runs it): the
      // foreign VAT REMOBIS refunds against this statement. A receivable, never
      // a cost line (owner 17/9) — kept on the document so «πληρωτέο» can be
      // shown as total_gross − vat_refund. Same 42703 guard as migration 024
      // above: the preview still works before the column exists, and says so.
      let vat_refund_unavailable = false;
      try {
        await dbSelectRaw(env, "ct_cost_docs", new URLSearchParams({ select: "vat_refund", limit: "1" }));
      } catch (e) {
        if (isMissingRelationError(e.message)) vat_refund_unavailable = true;
        else throw e;
      }

      // (f)/(g) upsert ct_cost_docs draft. entity is left null on purpose: the
      // Φ1 parser (core/dkv-parser.js) does not extract a customer/entity name
      // from the PDF text at all — guessing would risk writing the wrong value
      // into a check-constrained column (VERMION_FRESH|EUROFRESH|null).
      const summaryDocEntry = parsed.docs.find((d) => d.doc_type === "summary");
      const allDates = lines.flatMap((l) => [l.service_date, l.period_from, l.period_to]).filter(Boolean).sort();
      // The doc total is the E-SUMMARY's total, not Σ of what we parsed: that is
      // what makes the commit gate (below) a real reconciliation. When the
      // summary is missing or disagrees, total_gross stays NULL and the commit
      // refuses by name (critic 8/9, finding 3).
      const totalGross = reconcileResult.ok
        ? Math.round(reconcileResult.per_doc.reduce((s, d) => s + (d.summary_total || 0), 0) * 100) / 100
        : null;
      let fileUrlPath = null;
      if (body.zip_base64) {
        let bytes;
        try { bytes = Uint8Array.from(atob(body.zip_base64), (c) => c.charCodeAt(0)); }
        catch { return jsonError("Invalid zip_base64", 400, origin, env); }
        if (bytes.length > 40 * 1024 * 1024) return jsonError("ZIP too large (max 40MB)", 400, origin, env);
        const path = `${body.zip_sha256}.zip`;
        const up = await fetch(`${env.SUPABASE_URL}/storage/v1/object/cost-docs/${path}`, {
          method: "POST",
          // x-upsert: a re-parse of the same ZIP (same hash, same bytes) must
          // not fail with «already exists» — same object, same content.
          headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`, "Content-Type": "application/zip", "x-upsert": "true" },
          body: bytes
        });
        if (up.ok) {
          fileUrlPath = path;
        } else {
          // A storage failure must not abort the whole preview — the accountant
          // still needs to see the parsed lines. Surfaced below, not thrown.
          console.error("IMPORT zip upload", up.status, (await up.text().catch(() => "")).slice(0, 200));
        }
      }
      const docPatch = {
        source: "DKV",
        entity: null,
        invoice_no: (summaryDocEntry && summaryDocEntry.doc_no) || null,
        period_from: allDates[0] || null,
        period_to: allDates[allDates.length - 1] || null,
        total_gross: totalGross,
        status: "draft",
        created_by: caller.sub
      };
      // zip_sha256 is a migration-024 column — writing it pre-migration would
      // 42703. Without it a re-parse of the same ZIP creates a new draft row
      // each time (no dedupe key to match on) instead of updating one — an
      // accepted, named degradation while rules_unavailable is true.
      if (!rules_unavailable) docPatch.zip_sha256 = body.zip_sha256;
      if (!vat_refund_unavailable) docPatch.vat_refund = reconcileResult.totals && reconcileResult.totals.vat_refund_eur > 0 ? reconcileResult.totals.vat_refund_eur : null;
      if (fileUrlPath) docPatch.file_url = fileUrlPath;
      const draftExisting = existingDocs.rows.find((d) => d.status === "draft");
      const doc = draftExisting
        ? await ctDbPatch(env, "ct_cost_docs", `id=eq.${draftExisting.id}`, docPatch)
        : await dbInsert(env, "ct_cost_docs", docPatch);

      return jsonOk({
        // files_count so the screen's «— αρχεία» title has a number instead of
        // nothing (it was never returned before — round 2, 8/9/2026).
        doc: { ...doc, files_count: body.files.length },
        lines,
        reconcile: reconcileResult,
        unknown_product_codes: parsed.errors.unknownProductCodes,
        unknown_plates,
        unparsed: parsed.errors.unparsed,
        rules_unavailable,
        vat_refund_unavailable,
        // w9: footer/refund/payable checks (null when the ZIP has no E-SUMMARY),
        // the refund documents themselves, the T4E operator statements and any
        // per-vehicle disagreement between a statement line and its T4E row —
        // reported to the screen, never rounded away.
        totals: reconcileResult.totals || null,
        refunds: parsed.refunds,
        t4e: parsed.t4e.map((t) => ({ ref: t.ref, country: t.country, period_from: t.period_from, period_to: t.period_to, vehicles: t.vehicles.length, total: t.total })),
        t4e_mismatch: parsed.errors.t4e,
        split: { lines_split: split.stats.lines_split, lines_created: split.stats.lines_created, errors: split.errors.split },
        // Δ2 (spec §Δ 13/9): how many DKV fee lines got spread across RTs vs
        // left with no candidate — the screen uses fees_no_rt to explain why
        // those lines are excluded from "προς ανάθεση" (none_reason fee_no_rt).
        fee_alloc: { fees_allocated: feeAlloc.stats.fees_allocated, fee_children: feeAlloc.stats.fee_children, fees_no_rt: feeAlloc.stats.fees_no_rt },
        aggregate: aggregation.stats,
        manual_twins,
        metrics: {
          lines_total: lines.length,
          lines_sure: lines.filter((l) => l.match === "sure").length,
          lines_suggest: lines.filter((l) => l.match === "suggest").length,
          lines_none: lines.filter((l) => l.match === "none").length,
          none_reason: {
            general_fee: lines.filter((l) => l.none_reason === "general_fee").length,
            no_plate: lines.filter((l) => l.none_reason === "no_plate").length,
            unknown_plate: lines.filter((l) => l.none_reason === "unknown_plate").length,
            no_rt_on_date: lines.filter((l) => l.none_reason === "no_rt_on_date").length,
            // 073 / E10: lines that may belong to more than one v5 cycle (or whose hour cannot be placed) - left to
            // the accountant with their candidates, counted so they are never only part of lines_none
            review_cycles: lines.filter((l) => l.none_reason === "review_cycles").length
          }
        }
      }, origin, env);
    }

    // ---- POST /costs/import/commit ----
    if (resource === "import" && recId === "commit" && method === "POST") {
      const body = await request.json().catch(() => null);
      if (!body || !Number.isInteger(body.doc_id) || !Array.isArray(body.lines) || !body.lines.length) {
        return jsonError("doc_id + lines[] required", 400, origin, env);
      }
      if (body.reconcile_ok !== true) return jsonError("reconcile_ok:true required", 400, origin, env);

      const before = await dbSelectRaw(env, "ct_cost_docs", new URLSearchParams({ id: `eq.${body.doc_id}`, select: "*" }));
      if (!before.rows.length) return jsonError("Not found", 404, origin, env);
      const doc = before.rows[0];
      if (doc.status !== "draft") return jsonError("doc is not draft (already confirmed)", 409, origin, env);

      // The server never trusts the client's reconcile_ok flag alone — it
      // recomputes Σ gross of the SENT lines against the doc's stored total.
      // total_gross is written at parse ONLY when Σ parsed == E-SUMMARY (spec §6.1).
      // NULL here means the gate never passed — the client's flag cannot override it.
      const sentTotal = sumGrossEur(body.lines);
      const storedTotal = typeof doc.total_gross === "number" ? doc.total_gross : parseFloat(doc.total_gross);
      if (!Number.isFinite(storedTotal)) {
        return jsonError("reconcile gate not passed at parse (no E-SUMMARY match) — re-upload the ZIP", 409, origin, env);
      }
      if (Math.abs(sentTotal - storedTotal) > 0.01) {
        return jsonError(`reconcile mismatch: sent lines Σ${sentTotal} ≠ E-SUMMARY total ${storedTotal}`, 409, origin, env);
      }

      // migration 024 columns present? Probe once, cheaply — if ct_cost_lines
      // has no import_key column, insert lines without it (and skip doc metrics)
      // rather than fail the whole commit (spec §5 step 3, "migration_024_missing: true").
      let migration024Missing = false;
      let migration032Missing = false;
      let migration038Missing = false; // ct_cost_lines.details (w11 θέμα 9)
      try {
        await dbSelectRaw(env, "ct_cost_lines", new URLSearchParams({ select: "pay_source", limit: "1" }));
      } catch (e) {
        if (isMissingRelationError(e.message)) migration032Missing = true; else throw e;
      }
      try {
        await dbSelectRaw(env, "ct_cost_lines", new URLSearchParams({ select: "details", limit: "1" }));
      } catch (e) {
        if (isMissingRelationError(e.message)) migration038Missing = true; else throw e;
      }

      // w11 θέμα 9: the server aggregates what it stores — never trusts the
      // preview's grouping. Same function as parse; a toll the accountant
      // re-assigned joins the group of its new RT here.
      const rtIdsForAgg = [...new Set(body.lines.map((l) => l.rt_id).filter((v) => v != null))];
      const rtsForAgg = rtIdsForAgg.length ? (await dbSelectRaw(env, "ct_round_trips", new URLSearchParams({ select: "id,truck_id", id: `in.(${rtIdsForAgg.join(",")})` }))).rows : [];
      const aggregatedCommit = aggregateLines(body.lines, { statementDocNo: doc.invoice_no || null, rts: rtsForAgg });
      body.lines = aggregatedCommit.lines;

      // w11 θέμα 0: every manual twin needs a decision — recomputed here from
      // the database, not read from the screen (αρχή 1: the rule lives low).
      const twinDecisions = new Map((Array.isArray(body.twins) ? body.twins : []).map((t) => [`${t.import_key}|${t.manual_id}`, t.action]));
      const twinsNow = findManualTwins(body.lines, await dlManualCandidates(env, body.lines));
      const undecided = twinsNow.filter((t) => !["delete_manual", "keep_both"].includes(twinDecisions.get(`${t.import_key}|${t.manual_id}`)));
      if (undecided.length) {
        return jsonOk({ error: "open duplicate pairs with manual lines — decide each pair first", manual_twins: undecided }, origin, env, 409);
      }
      const manualToDelete = [...new Set(twinsNow.filter((t) => twinDecisions.get(`${t.import_key}|${t.manual_id}`) === "delete_manual").map((t) => t.manual_id))];
      try {
        await dbSelectRaw(env, "ct_cost_lines", new URLSearchParams({ select: "import_key", limit: "1" }));
      } catch (e) {
        if (isMissingRelationError(e.message)) migration024Missing = true;
        else throw e;
      }

      const rows = [];
      for (let i = 0; i < body.lines.length; i++) {
        const ln = body.lines[i];
        if (!CT_CATEGORIES.includes(ln.category)) return jsonError(`line ${i + 1}: unknown category`, 400, origin, env);
        // One translation from the parser's shape (EUR equivalents, service_date,
        // plate, country, LTR quantity) to the table's columns — never a raw pick.
        const { row, missing } = toCostLineRow(ln);
        if (missing.length) return jsonError(`line ${i + 1}: missing ${missing.join(", ")}`, 400, origin, env);
        row.doc_id = body.doc_id;
        row.alloc_status = row.rt_id ? "allocated" : "unallocated";
        row.created_by = caller.sub;
        if (!migration024Missing) row.import_key = ln.import_key || buildImportKey(ln);
        // pay_source (migration 032): same guard shape as import_key above — a
        // commit must not 500 on a column that is not there yet; the line
        // simply lands without the field until 032 runs.
        if (migration032Missing) delete row.pay_source;
        if (migration038Missing) delete row.details;
        rows.push(row);
      }

      // Pre-batch duplicate check — catches a dupe inside THIS submission
      // before it ever reaches Postgres.
      const withinBatchDupes = migration024Missing ? [] : findDuplicateImportKeys(rows);
      if (withinBatchDupes.length) {
        return jsonOk({ error: "duplicate import keys in submitted batch", duplicate_keys: withinBatchDupes }, origin, env, 409);
      }
      if (!migration024Missing) {
        const keys = rows.map((r) => r.import_key).filter(Boolean);
        if (keys.length) {
          // One `in.(…)` with every key broke the BG entity's August 2026
          // import (18/9: 472 keys ≈ 33 KB of URL → the REST gateway answered
          // a bare 400 «Bad Request» and the screen showed nothing). The GR
          // statement's 302 keys (≈19 KB) had passed, so nobody saw the cliff.
          // Chunks of 60 keys stay under ~5 KB per URL, and every value is
          // double-quoted so a ref/card number with a comma, space or
          // parenthesis (IT «Targa N.», HR «Card N.» lines) cannot break the
          // list syntax. 472 keys = 8 subrequests, far below the 50 budget.
          const already = [];
          for (let i = 0; i < keys.length; i += 60) {
            const chunk = keys.slice(i, i + 60).map((k) => `"${String(k).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`);
            const dupCheck = await dbSelectRaw(env, "ct_cost_lines", new URLSearchParams({ select: "import_key", import_key: `in.(${chunk.join(",")})` }));
            for (const r of dupCheck.rows) already.push(r.import_key);
          }
          if (already.length) {
            return jsonOk({ error: "duplicate import keys (already imported)", duplicate_keys: already }, origin, env, 409);
          }
        }
      }

      // A round trip chosen for a line must belong to the line's truck: the FK
      // only catches a non-existent RT, not one of another vehicle (finding 8).
      const rtIds = [...new Set(rows.map((r) => r.rt_id).filter((v) => v != null))];
      if (rtIds.length) {
        const rtRows = (await dbSelectRaw(env, "ct_round_trips", new URLSearchParams({ select: "id,truck_id,status,model,trip_type,driver_id,partner_id,date_start", id: `in.(${rtIds.join(",")})` }))).rows;
        const byId = new Map(rtRows.map((r) => [r.id, r]));
        // 073 / E10 + handover P3-3: ct_round_trips.truck_id of a v5 cycle is the copy of its FIRST segment, while the
        // preview matches the second truck's fuel after a handover to the same cycle (its segment's window). A v5
        // cycle's trucks are therefore its OWNED segments' (v_rt_vehicle_windows); a line of any other truck is still
        // refused. Today's round trips (model 1), and a v5 cycle with no OWNED segment, keep the one-truck rule.
        const v5Ids = rtRows.filter((r) => r.model === 2).map((r) => r.id);
        const segTrucks = new Map();
        const segRowsById = new Map();
        if (v5Ids.length) {
          const segRows = (await dbSelectRaw(env, "v_rt_vehicle_windows", new URLSearchParams({ select: "id,truck_id,date_start,date_end", id: `in.(${v5Ids.join(",")})` }))).rows;
          for (const w of segRows) {
            if (!segTrucks.has(w.id)) segTrucks.set(w.id, new Set());
            segTrucks.get(w.id).add(w.truck_id);
            if (!segRowsById.has(w.id)) segRowsById.set(w.id, []);
            segRowsById.get(w.id).push(w);
          }
        }
        // A refusal names the trip and the truck in words, never «round trip 812 / truck 14» (owner 8/11): read only
        // on the way out, so a clean import pays nothing for it.
        const rtName = async (rt) => { const n = (await rtWordsOf(env, [rt]).catch(() => new Map())).get(rt); return n ? `το δρομολόγιο ${n}` : "το δρομολόγιο"; };
        const plateOf = async (id) => ((await dbSelectRaw(env, "trucks", new URLSearchParams({ select: "license_plate", id: `eq.${id}` })).catch(() => ({ rows: [] }))).rows[0] || {}).license_plate || "άγνωστο φορτηγό";
        for (let i = 0; i < rows.length; i++) {
          const r = rows[i];
          if (r.rt_id == null) continue;
          const rt = byId.get(r.rt_id);
          if (!rt) return jsonError(`Γραμμή ${i + 1}: το δρομολόγιο δεν βρέθηκε — διάλεξε άλλο`, 409, origin, env);
          if (rt.status === "cancelled") return jsonError(`Γραμμή ${i + 1}: ${await rtName(rt)} έχει ακυρωθεί`, 409, origin, env);
          const cycleTrucks = rt.model === 2 ? segTrucks.get(rt.id) : null;
          if (cycleTrucks ? r.truck_id != null && !cycleTrucks.has(r.truck_id) : r.truck_id != null && rt.truck_id != null && rt.truck_id !== r.truck_id) {
            return jsonError(`Γραμμή ${i + 1}: ${await rtName(rt)} είναι άλλου φορτηγού, όχι του ${await plateOf(r.truck_id)}`, 409, origin, env);
          }
          // final review 26/10 (W-9): on a v5 cycle the truck is the cycle's only on its OWN segment's days (DKV-2
          // alpha: exact days, no +-1) - truck 10's fuel of the day before the handover 9 -> 10 is not this cycle's.
          // A DKV fee line («Τέλη DKV», category dkv) is spread over the statement's period and filed under the first
          // segment's truck (Q7-1): its date is the statement's, so it is not held to a segment's days.
          if (cycleTrucks && r.truck_id != null && r.category !== "dkv" && r.line_date) {
            const day = String(r.line_date).slice(0, 10);
            const onIt = (segRowsById.get(rt.id) || []).some((w) => w.truck_id === r.truck_id && w.date_start
              && day >= w.date_start && day <= (w.date_end || w.date_start));
            if (!onIt) return jsonError(`Γραμμή ${i + 1}: το φορτηγό ${await plateOf(r.truck_id)} δεν ήταν στο ${(await rtName(rt)).replace(/^το /, "")} στις ${PlainRef.day(day)}`, 409, origin, env);
          }
        }
      }

      const insertRes = await fetch(`${env.SUPABASE_URL}/rest/v1/ct_cost_lines`, {
        method: "POST",
        headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`, "Content-Type": "application/json", Prefer: "return=representation" },
        body: JSON.stringify(rows)
      });
      if (!insertRes.ok) {
        const detail = await insertRes.text().catch(() => "");
        if (/23505/.test(detail)) return jsonError("duplicate lines (unique index)", 409, origin, env);
        console.error("IMPORT commit insert", insertRes.status, detail.slice(0, 200));
        // The reason travels to the screen (8/11/2026): a bare «Insert failed»
        // hid a PostgREST 400 on every commit from 21/9 to 8/11.
        const why = (/"message"\s*:\s*"([^"]{1,160})"/.exec(detail) || [])[1] || ("HTTP " + insertRes.status);
        return jsonError("Insert failed: " + why, 500, origin, env);
      }
      const insertedLines = await insertRes.json();

      // w11 θέμα 0: the manual twins the accountant chose to drop go AFTER the
      // insert succeeded (a failed insert must never delete anything), each
      // with its own audit row naming the statement and the imported key.
      let manualDeleted = 0;
      const manualDeleteErrors = [];
      if (manualToDelete.length) {
        const twinByManual = new Map(twinsNow.map((t) => [t.manual_id, t]));
        for (const mid of manualToDelete) {
          try {
            const beforeM = await dbSelectRaw(env, "ct_cost_lines", new URLSearchParams({ id: `eq.${mid}`, select: "*" }));
            if (!beforeM.rows.length || beforeM.rows[0].doc_id != null) continue;
            const del = await fetch(`${env.SUPABASE_URL}/rest/v1/ct_cost_lines?id=eq.${encodeURIComponent(mid)}`, {
              method: "DELETE",
              headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` }
            });
            if (!del.ok) { manualDeleteErrors.push(mid); continue; }
            const t = twinByManual.get(mid);
            await audit(env, { actor: caller.sub, role: caller.role, action: "delete", table: "ct_cost_lines", recordId: String(mid), before: beforeM.rows[0], after: { reason: `διπλή με εισαγωγή DKV doc ${body.doc_id} (${t ? t.import_key : "?"}), ${t ? t.reason : ""} — επιλογή στην εισαγωγή`, doc_id: body.doc_id, import_key: t ? t.import_key : null } });
            manualDeleted++;
          } catch (e) {
            console.error("IMPORT commit manual twin delete failed", mid, e.message);
            manualDeleteErrors.push(mid);
          }
        }
      }

      // Rules (the accountant's «ναι, στο εξής») — best-effort: same 42P01
      // guard, never blocks the commit that already wrote the actual lines.
      let rulesWritten = 0;
      let rulesUnavailable = false;
      if (Array.isArray(body.rules) && body.rules.length) {
        for (const r of body.rules) {
          if (!r || !r.kind || !r.key || r.value === void 0) continue;
          try {
            const found = await dbSelectRaw(env, "ct_import_rules", new URLSearchParams({ select: "id,hits", source: "eq.DKV", kind: `eq.${r.kind}`, key: `eq.${r.key}` }));
            if (found.rows.length) {
              await ctDbPatch(env, "ct_import_rules", `id=eq.${found.rows[0].id}`, { value: r.value, hits: (found.rows[0].hits || 0) + 1 });
            } else {
              await dbInsert(env, "ct_import_rules", { source: "DKV", kind: r.kind, key: r.key, value: r.value, hits: 1, created_by: caller.sub });
            }
            rulesWritten++;
          } catch (e) {
            if (isMissingRelationError(e.message)) { rulesUnavailable = true; break; }
            console.error("IMPORT commit rule write failed", e.message);
          }
        }
      }

      // Few-shot examples (spec §4) — only relevant once Φ5 adds AI-produced
      // lines; empty in Φ2 (no AI calls, see aiFallbackForUnparsed below).
      if (Array.isArray(body.examples) && body.examples.length) {
        for (const ex of body.examples) {
          try { await dbInsert(env, "scan_examples", { doc_type: "dkv", corrected: ex }); }
          catch (e) { console.error("IMPORT commit example insert failed", e.message); }
        }
      }

      const linesCorrected = body.lines.filter((l) => l.corrected).length;
      const linesUnallocated = rows.filter((r) => r.alloc_status === "unallocated").length;
      // The spec's commit body field list (§5 step 3) does not name "match" —
      // it may or may not survive the round trip from the preview screen the
      // client sends it back from. Reporting 0 when it's simply absent would
      // be a silently-wrong metric (CLAUDE.md «ό,τι δεν γίνεται, πρέπει να
      // ακούγεται»); null is the honest "not known" instead of a fake count.
      const hasMatchField = body.lines.some((l) => l.match !== void 0);
      const docUpdate = { status: "confirmed" };
      if (!migration024Missing) {
        docUpdate.lines_total = insertedLines.length;
        docUpdate.lines_sure = hasMatchField ? body.lines.filter((l) => l.match === "sure").length : null;
        docUpdate.lines_corrected = linesCorrected;
        docUpdate.lines_unallocated = linesUnallocated;
        docUpdate.parser_version = DkvParser.VERSION;
      }
      const updatedDoc = await ctDbPatch(env, "ct_cost_docs", `id=eq.${body.doc_id}`, docUpdate);
      await audit(env, { actor: caller.sub, role: caller.role, action: "create", table: "ct_cost_lines", recordId: `doc:${body.doc_id}`, after: { count: insertedLines.length, lines_corrected: linesCorrected, lines_unallocated: linesUnallocated } });

      return jsonOk({
        doc: updatedDoc,
        lines: insertedLines,
        rules_written: rulesWritten,
        rules_unavailable: rulesUnavailable,
        migration_024_missing: migration024Missing,
        migration_038_missing: migration038Missing,
        aggregate: aggregatedCommit.stats,
        manual_deleted: manualDeleted,
        manual_delete_errors: manualDeleteErrors
      }, origin, env, 201);
    }

    // ---- GET /costs/import/docs ----
    if (resource === "import" && recId === "docs" && method === "GET") {
      const q = url.searchParams;
      const params = new URLSearchParams();
      // Column sets in order of migration: 036 (vat_refund) → 024 (lines_*,
      // parser_version) → base. A missing column (42703) falls back one step,
      // still answering the request instead of a blanket 500.
      const SELECTS = [
        "id,source,invoice_no,period_from,period_to,total_gross,vat_refund,status,lines_total,lines_sure,lines_corrected,lines_unallocated,parser_version,file_url,created_at,created_by",
        "id,source,invoice_no,period_from,period_to,total_gross,status,lines_total,lines_sure,lines_corrected,lines_unallocated,parser_version,file_url,created_at,created_by",
        "id,source,invoice_no,period_from,period_to,total_gross,status,file_url,created_at,created_by"
      ];
      params.set("order", "created_at.desc");
      params.set("limit", "200");
      // ?id= narrows to one document so ?signed=1 can sign it — without this the
      // signed URL only ever worked while the table held a single row (finding 5).
      if (q.get("id") && /^\d+$/.test(q.get("id"))) params.set("id", `eq.${q.get("id")}`);
      let rows = null;
      for (const sel of SELECTS) {
        params.set("select", sel);
        try {
          ({ rows } = await dbSelectRaw(env, "ct_cost_docs", params));
          break;
        } catch (e) {
          if (!isMissingRelationError(e.message) || sel === SELECTS[SELECTS.length - 1]) throw e;
        }
      }
      if (q.get("signed") === "1" && rows.length === 1 && rows[0].file_url) {
        const sg = await fetch(`${env.SUPABASE_URL}/storage/v1/object/sign/cost-docs/${rows[0].file_url}`, {
          method: "POST",
          headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ expiresIn: 3600 })
        });
        if (sg.ok) {
          const data = await sg.json();
          rows[0].signed_url = `${env.SUPABASE_URL}/storage/v1${data.signedURL}`;
        }
      }
      return jsonOk({ records: rows }, origin, env);
    }

    return jsonError("Not found", 404, origin, env);
  } catch (e) {
    console.error(`COSTS ${method} ${url.pathname}`, e.message);
    if (schemaBehindF3(e)) {
      return jsonError("Η βάση δεν έχει ακόμη την 072b / 073 (τμήματα οχήματος, κόστος συνεργατών) — ο Worker μπήκε πριν από το SQL· σειρά: 072b → 073 → Worker· ενημέρωσε τον Δημήτρη (f3_missing)", 503, origin, env);
    }
    // A READ the database could not answer for now: slow, not broken, so 503 with words the page can show, the same
    // rule as /plan/* (planError «slow»): statement_timeout 57014 (8 s), no free connection PGRST003, schema cache not
    // ready PGRST002. Production 2/12: ct_v_rt_pnl hit 57014 while the database swapped (ops T233), and the page said
    // only «Costs request failed». dbSelect/dbSelectRaw keep the PostgREST body in the message. A write keeps the
    // 500 below: one statement failing says nothing about the others.
    const slowCode = method === "GET" ? (`${String((e && e.message) || "")} ${JSON.stringify((e && e.pg) || {})}`.match(/"(57014|PGRST003|PGRST002)"/) || [])[1] : null;
    if (slowCode) {
      const what = slowCode === "57014" ? "Η βάση άργησε να απαντήσει" : slowCode === "PGRST003" ? "Η βάση δεν είχε ελεύθερη σύνδεση" : "Η βάση δεν ήταν έτοιμη";
      return jsonError(`${what}, τα νούμερα δεν φορτώθηκαν· ξαναδοκίμασε σε λίγο (slow)`, 503, origin, env);
    }
    return jsonError("Costs request failed", 500, origin, env);
  }
}
__name(handleCosts, "handleCosts");
// src/routes/plan.js — NATIONAL v5 /plan/* (F2, owner 21–22/10/2026; spec
// docs/superpowers/specs/2026-10-21-national-v5-design.md §2.1, §3, §7).
// Every v5 write is ONE plan_* RPC per request: the 071/071b rules are
// DEFERRED, so they speak at that RPC's COMMIT — a second RPC would run after
// the first one had already committed. The DB writes the audit_log (actor =
// caller.sub, role = caller.role); this handler writes none of its own (one
// trace, αρχή 3). The DB also cuts amounts by p_role (decision 9; price and
// partner rate are for every role, decision 41): this handler never filters
// fields, it only refuses to forward an `amount` to a role that must not see
// one (a tripwire, not a second rule).
// Born closed (αρχή 5): deny-by-default per resource, no "*" ever — the v5
// tables are NOT in TABLES, so the facade's wildcard rows can never reach
// them (trap 3). The declaration below is the deploy guard marker (CLAUDE.md
// «Ο WORKER»): exactly one, at column 0, and in use by planCan — esbuild drops
// an unused top-level var and the guard would no longer find it in the bundle.
var PLAN_PERMS = {
  // Decision 41 (owner 23/10, «everyone has rights»; the locked rule of 23/8:
  // «all roles edit broadly for now, DELETE stays narrow»): every role reads
  // and writes every act of the board, with its dry run (decision 26). The
  // delete-type acts — rt-clear, delete and the removal of a vehicle handover
  // (segment-remove, 072b, decision 41 (b)) — stay owner + dispatcher. The
  // handover and its correction (handover, segment) are board acts: every
  // role (handover plan H-17). No money here: the DB
  // cuts payroll/DKV amounts by role (decision 9), the tripwire below refuses
  // to forward one; price and partner rate are for every role (decision 41).
  // config, lookups, nat-state and activity (F5, plan W1/W2; streams d1 E3/E5,
  // d3 E12/E13): reads every screen needs to know day L, to fill its pickers
  // (E-2), to show a v5 national order's carriers and «delivered», and the v5
  // cycles of a partner / driver / vehicle or the stops at a place - every
  // role, read only (the only money in them is the partner rate, decision 41).
  // GET orders (077, live test 28/10 F13): the edit form reads the one order it
  // edits before it opens - every role that may PATCH it may read it.
  // transfer (099, «Αλλαγή στον δρόμο», owner 2/11): a board act like the move
  // and the handover it replaces in one entry - every role (decision 41); it
  // removes no order and no cycle (only stops left without a leg, as a move).
  // drafts (102, «Σύνθεση φορτίων», owner 2/11, E3): read, create, change and
  // delete a draft - every role that writes on the board; a draft is not a
  // trip, and its delete is soft with a trace. Its realize is the act of
  // POST /plan/legs on the draft's pieces: resource legs, as /plan/legs.
  // loads / loads-send / loads-apply / loads-unjoin (121, 123, 124, the national load board): every role reads it and
  // writes it. E1 (owner 5/12) gave the writes to owner + dispatcher only; the owner opened them to every role on
  // 8/12 («Όλοι να μπορούν να τον αλλάξουν», wave 5), so no role sees a sheet it can drag but not keep.
  owner: { board: ["GET"], loads: ["GET"], "loads-send": ["POST"], "loads-apply": ["POST"], "loads-unjoin": ["POST"], "vs-state": ["GET"], "nat-state": ["GET"], activity: ["GET"], config: ["GET"], lookups: ["GET"], notices: ["GET"], "notices-read": ["POST"], orders: ["GET", "POST", "PATCH"], legs: ["POST"], move: ["POST"], split: ["POST"], rt: ["PATCH"], "rt-clear": ["POST"], delete: ["POST"], "vs-day": ["POST"], "vs-place": ["POST"], "local-loading": ["POST"], "loads-local": ["POST"], handover: ["POST"], segment: ["PATCH"], "segment-remove": ["POST"], transfer: ["POST"], drafts: ["GET", "POST", "PATCH"] },
  dispatcher: { board: ["GET"], loads: ["GET"], "loads-send": ["POST"], "loads-apply": ["POST"], "loads-unjoin": ["POST"], "vs-state": ["GET"], "nat-state": ["GET"], activity: ["GET"], config: ["GET"], lookups: ["GET"], notices: ["GET"], "notices-read": ["POST"], orders: ["GET", "POST", "PATCH"], legs: ["POST"], move: ["POST"], split: ["POST"], rt: ["PATCH"], "rt-clear": ["POST"], delete: ["POST"], "vs-day": ["POST"], "vs-place": ["POST"], "local-loading": ["POST"], "loads-local": ["POST"], handover: ["POST"], segment: ["PATCH"], "segment-remove": ["POST"], transfer: ["POST"], drafts: ["GET", "POST", "PATCH"] },
  management: { board: ["GET"], loads: ["GET"], "loads-send": ["POST"], "loads-apply": ["POST"], "loads-unjoin": ["POST"], "vs-state": ["GET"], "nat-state": ["GET"], activity: ["GET"], config: ["GET"], lookups: ["GET"], notices: ["GET"], "notices-read": ["POST"], orders: ["GET", "POST", "PATCH"], legs: ["POST"], move: ["POST"], split: ["POST"], rt: ["PATCH"], "vs-day": ["POST"], "vs-place": ["POST"], "local-loading": ["POST"], "loads-local": ["POST"], handover: ["POST"], segment: ["PATCH"], transfer: ["POST"], drafts: ["GET", "POST", "PATCH"] },
  accountant: { board: ["GET"], loads: ["GET"], "loads-send": ["POST"], "loads-apply": ["POST"], "loads-unjoin": ["POST"], "vs-state": ["GET"], "nat-state": ["GET"], activity: ["GET"], config: ["GET"], lookups: ["GET"], notices: ["GET"], "notices-read": ["POST"], delete: ["POST"], orders: ["GET", "POST", "PATCH"], legs: ["POST"], move: ["POST"], split: ["POST"], rt: ["PATCH"], "vs-day": ["POST"], "vs-place": ["POST"], "local-loading": ["POST"], "loads-local": ["POST"], handover: ["POST"], segment: ["PATCH"], transfer: ["POST"], drafts: ["GET", "POST", "PATCH"] },
  warehouse: { board: ["GET"], loads: ["GET"], "loads-send": ["POST"], "loads-apply": ["POST"], "loads-unjoin": ["POST"], "vs-state": ["GET"], "nat-state": ["GET"], activity: ["GET"], config: ["GET"], lookups: ["GET"], notices: ["GET"], "notices-read": ["POST"], orders: ["GET", "POST", "PATCH"], legs: ["POST"], move: ["POST"], split: ["POST"], rt: ["PATCH"], "vs-day": ["POST"], "vs-place": ["POST"], "local-loading": ["POST"], "loads-local": ["POST"], handover: ["POST"], segment: ["PATCH"], transfer: ["POST"], drafts: ["GET", "POST", "PATCH"] }
};
function planCan(role, resource, method) {
  const r = PLAN_PERMS[role];
  return !!(r && r[resource] && r[resource].includes(method));
}
__name(planCan, "planCan");
// Writes stay closed until day L (decision 22, owner 22/10): a test click
// before L would be the first real v5 row, and the way back (spec §2.2) exists
// only while there is none. Reads and dry runs stay open. F5 sets this to
// true in the SAME deploy that turns WN_V5 on — nowhere else (no env var:
// one switch, in the source that is deployed, αρχή 3).
var PLAN_WRITES_OPEN = true;
// E16 (spec §5; owner 28/10, Q-10): from day L the old national model (NL / GL / CL and the Weekly National
// «local» moves) is history, and a national order is created, planned and deleted only through /plan/*. The DB
// freezes INSERT (074, plan:legacy_frozen); the UPDATE / soft delete of history is cut HERE, per role, before any
// DB call — a stale screen (an old service worker) hears 422 legacy_closed instead of writing around plan_*.
// 422, not the plan's 409 (code review xhigh 28/10): core/api.js _atRetry resends a 409 twice more (1s+2s) and toasts
// a generic failure, while a 422 is the facade's final refusal (stock / relay / plan rules) and its Greek text is
// what the user reads at once.
// Read ONLY while PLAN_WRITES_OPEN holds: before day L the legacy boards are the live ones and keep every write
// they have today (spec: switched on earlier, it breaks the old board). One switch, deploy 2 (Q-8).
// Per table and method: the roles that keep the write ([] = nobody). national_orders PATCH is per label: role →
// the labels it may still write ("*" = every label; the accountant's three are the ones the invoicing screen
// writes together, with the price; the dispatcher's are spec §3). local_moves: only a POST of kind «local» (the
// DB default) is closed; relay_* (060) and nat_loading (071, /plan/*) are not legacy. Owner only for 14 days
// (Q-10): the read-only step after that is F7, never a silent expiry here. Deploy guard marker (--f5).
var LEGACY_CLOSED_AFTER_L = {
  national_loads: { POST: [], PATCH: ["owner"], DELETE: ["owner"] },
  groupage_lines: { POST: [], PATCH: ["owner"], DELETE: ["owner"] },
  consolidated_loads: { POST: [], PATCH: ["owner"], DELETE: ["owner"] },
  national_orders: {
    POST: [],
    // "Self Delivery" (101, owner 2/11/2026): part of the invoicing screen's write, so the accountant keeps it with the three
    PATCH: { owner: "*", accountant: ["Invoiced", "Invoice Number", "Invoice Date", "Price", "Self Delivery"], dispatcher: ["Price", "Reference", "Notes"] },
    DELETE: []
  },
  local_moves: { closedKind: "local" },
  // owner 28/10 (after code review): the stops of a legacy national order are history too - a stop is tied to one
  // (POST, or a PATCH that sets the link) by the owner only; the stops already tied are LEGACY_ROWS_AFTER_L
  order_stops: { closedLink: "Parent Nat Order" }
};
// fieldsList: the `fields` of each record of the request ([] for a DELETE). Returns the 422 or null.
function legacyClosedRefusal(table, role, method, fieldsList, origin, env) {
  if (!PLAN_WRITES_OPEN || !Object.prototype.hasOwnProperty.call(LEGACY_CLOSED_AFTER_L, table)) return null;
  const rule = LEGACY_CLOSED_AFTER_L[table];
  let message = null;
  if (rule.closedLink) {
    const linked = (f) => {
      const v = f && typeof f === "object" ? f[rule.closedLink] : void 0;
      return Array.isArray(v) ? v.length > 0 : v !== void 0 && v !== null && v !== "";
    };
    if (role !== "owner" && (method === "POST" || method === "PATCH") && fieldsList.some(linked)) {
      message = "Οι στάσεις των παλιών εθνικών (πριν από την ημέρα μετάβασης) αλλάζει μόνο ο Δημήτρης";
    }
  } else if (rule.closedKind) {
    // a missing or null kind is the DB default, «local»
    const kindOf = (f) => (f && typeof f === "object" && f["Move Kind"] !== void 0 && f["Move Kind"] !== null ? f["Move Kind"] : "local");
    if (method === "POST" && fieldsList.some((f) => kindOf(f) === rule.closedKind)) {
      message = "Οι τοπικές κινήσεις του παλιού Εβδομαδιαίου Εθνικών έκλεισαν την ημέρα μετάβασης — η τοπική φόρτωση γράφεται από το Εβδομαδιαίο Εθνικών";
    }
  } else {
    const allowed = rule[method];
    if (Array.isArray(allowed)) {
      if (!allowed.includes(role)) {
        message = method === "POST"
          ? (table === "national_orders"
            ? "Οι εθνικές παραγγελίες δημιουργούνται μόνο από το Εβδομαδιαίο Εθνικών"
            : "Το παλιό μοντέλο εθνικών έκλεισε την ημέρα μετάβασης· νέα εθνικά μόνο από το Εβδομαδιαίο Εθνικών")
          : (table === "national_orders"
            ? "Οι εθνικές παραγγελίες σβήνονται μόνο από το Εβδομαδιαίο Εθνικών"
            : "Τα παλιά εθνικά (πριν από την ημέρα μετάβασης) αλλάζει μόνο ο Δημήτρης");
      }
    } else if (allowed && typeof allowed === "object") {
      const labels = Object.prototype.hasOwnProperty.call(allowed, role) ? allowed[role] : null;
      if (labels === null) {
        message = "Ο ρόλος σου δεν αλλάζει εθνικές παραγγελίες από εδώ — οι αλλαγές γίνονται από το Εβδομαδιαίο Εθνικών";
      } else if (labels !== "*") {
        const extra = [];
        for (const f of fieldsList) {
          if (!f || typeof f !== "object") continue;
          for (const k of Object.keys(f)) if (!labels.includes(k) && !extra.includes(k)) extra.push(k);
        }
        if (extra.length) {
          message = `Στις εθνικές παραγγελίες ο ρόλος σου αλλάζει από εδώ μόνο ${labels.map((l) => `«${l}»`).join(", ")} — τα ${extra.map((l) => `«${l}»`).join(", ")} από το Εβδομαδιαίο Εθνικών`;
        }
      }
    }
  }
  if (message === null) return null;
  return jsonOk({ error: { type: "LEGACY_CLOSED", code: "legacy_closed", message } }, origin, env, 422);
}
__name(legacyClosedRefusal, "legacyClosedRefusal");
// The same rule decided on the ROW (owner 28/10, after code review; Q-10 owner only for 14 days): PATCH / DELETE of
// a stop of a legacy national order, or of a Weekly National «local» move, by any role but the owner. Read with
// PLAN_WRITES_OPEN like the table rules. The row is the one read before the write; a row that could not be read is
// refused (503 row_unread, nothing written), never let through unchecked (αρχή 1). Deploy guard marker (--f5): the
// declaration below, its own feature (owner 28/10), not only a part of LEGACY_CLOSED_AFTER_L.
var LEGACY_ROWS_AFTER_L = {
  order_stops: { is: (row) => row.national_order_id != null, message: "Οι στάσεις των παλιών εθνικών (πριν από την ημέρα μετάβασης) αλλάζει μόνο ο Δημήτρης" },
  local_moves: { is: (row) => row.move_kind === "local", message: "Τις τοπικές κινήσεις του παλιού Εβδομαδιαίου Εθνικών αλλάζει μόνο ο Δημήτρης" }
};
function legacyRowsApply(table, role) {
  return PLAN_WRITES_OPEN && role !== "owner" && Object.prototype.hasOwnProperty.call(LEGACY_ROWS_AFTER_L, table);
}
__name(legacyRowsApply, "legacyRowsApply");
// rows: the rows read before the write (null = not found, undefined = the read failed). Returns the answer or null.
function legacyRowRefusal(table, role, rows, origin, env) {
  if (!legacyRowsApply(table, role)) return null;
  if (rows.some((r) => r === void 0)) {
    return jsonOk({ error: { type: "SERVER", code: "row_unread", message: "Η εγγραφή δεν επαληθεύτηκε (δεν διαβάστηκε) — τίποτα δεν γράφτηκε· ξαναδοκίμασε" } }, origin, env, 503);
  }
  const rule = LEGACY_ROWS_AFTER_L[table];
  if (!rows.some((r) => r && rule.is(r))) return null;
  return jsonOk({ error: { type: "LEGACY_CLOSED", code: "legacy_closed", message: rule.message } }, origin, env, 422);
}
__name(legacyRowRefusal, "legacyRowRefusal");
// One row per route: method + path → resource (PLAN_PERMS) + RPC. `dryRun`
// marks the nine RPCs that take {"dry_run": true} and write nothing then
// (072's four, 072b's three, 099's plan_transfer, 131's plan_board_apply);
// ONLY those pass the closed switch with it — any other RPC would ignore the
// flag and write (plan_orders_create has no dry run).
// `migration`: the migration that brings the RPC, when it is not 072 (the 503
// schema_behind names it: after a rollback of 072b alone, «072 is missing» would
// send the owner to the wrong file; handover plan H-22).
// `idKey`: the path id goes into p under that key; a different id in the body
// is a 400, never silently overridden (αρχή 1).
var PLAN_ROUTES = [
  { method: "GET", re: /^\/plan\/board$/, resource: "board", rpc: "plan_board", read: planBoardArgs },
  { method: "GET", re: /^\/plan\/vs-state$/, resource: "vs-state", rpc: "plan_vs_state", read: planVsStateArgs },
  { method: "GET", re: /^\/plan\/notices$/, resource: "notices", rpc: "plan_notices_list", read: planNoticesArgs },
  // 074a (F5, plan W1/W2) — day L read from the ONE row of plan_config (null until 074 writes it), with this
  // Worker's own switch beside it (`answer`), and the board's pickers (E-2). Both rows are deploy guard markers
  // (worker-guard --f5).
  { method: "GET", re: /^\/plan\/config$/, resource: "config", rpc: "plan_config_read", read: planConfigArgs, answer: planConfigAnswer, migration: "074a" },
  { method: "GET", re: /^\/plan\/lookups$/, resource: "lookups", rpc: "plan_lookups", read: planLookupsArgs, migration: "074a" },
  // the carriers and «delivered» (spec §2.3) of v5 national orders, for the Orders page (E3/E5, stream d1); "missing"
  // = an order of the old model. Deploy guard marker (--f5).
  { method: "GET", re: /^\/plan\/nat-state$/, resource: "nat-state", rpc: "plan_nat_state", read: planNatStateArgs, migration: "074a" },
  // the v5 cycles of one partner / driver / truck / trailer, or the v5 stops at one place, for the cards (E12/E13,
  // stream d3); "all" for the place filter only. Deploy guard marker (--f5).
  { method: "GET", re: /^\/plan\/activity$/, resource: "activity", rpc: "plan_activity", read: planActivityArgs, migration: "074a" },
  { method: "POST", re: /^\/plan\/notices\/(\d+)\/read$/, resource: "notices-read", rpc: "plan_notice_read", idKey: "notice_id" },
  { method: "POST", re: /^\/plan\/orders$/, resource: "orders", rpc: "plan_orders_create" },
  // 077 (F13, live test 28/10): one national order as the edit form shows it - every field and every live point,
  // wherever its pieces are (the board carries them only for waiting pieces). Deploy guard marker (--edit).
  { method: "GET", re: /^\/plan\/orders\/(\d+)$/, resource: "orders", rpc: "plan_order_read", read: planOrderReadArgs, migration: "077" },
  { method: "PATCH", re: /^\/plan\/orders\/(\d+)$/, resource: "orders", rpc: "plan_order_update", idKey: "nat_order_id" },
  { method: "POST", re: /^\/plan\/legs$/, resource: "legs", rpc: (body) => body.group !== void 0 ? "plan_put_group" : "plan_put_pieces" },
  { method: "POST", re: /^\/plan\/move$/, resource: "move", rpc: "plan_move_pieces", dryRun: true },
  { method: "POST", re: /^\/plan\/pieces\/split$/, resource: "split", rpc: "plan_split_piece" },
  { method: "PATCH", re: /^\/plan\/rt\/(\d+)$/, resource: "rt", rpc: "plan_rt_update", idKey: "rt_id", dryRun: true },
  { method: "POST", re: /^\/plan\/rt\/(\d+)\/clear$/, resource: "rt-clear", rpc: "plan_rt_clear", idKey: "rt_id", dryRun: true },
  { method: "POST", re: /^\/plan\/delete$/, resource: "delete", rpc: "plan_delete", dryRun: true },
  { method: "POST", re: /^\/plan\/vs\/day$/, resource: "vs-day", rpc: "plan_vs_set_day" },
  { method: "POST", re: /^\/plan\/vs\/place$/, resource: "vs-place", rpc: "plan_vs_set_place" },
  { method: "POST", re: /^\/plan\/local-loading$/, resource: "local-loading", rpc: "plan_local_loading" },
  // 072b — vehicle handover at a point (H-17). The handover CREATES a segment:
  // request_id in the body (decision 44, the DB replays it); its preview needs
  // none. The first row is the deploy guard marker (worker-guard --handover).
  { method: "POST", re: /^\/plan\/rt\/(\d+)\/handover$/, resource: "handover", rpc: "plan_seg_change", idKey: "rt_id", dryRun: true, migration: "072b" },
  { method: "PATCH", re: /^\/plan\/segments\/(\d+)$/, resource: "segment", rpc: "plan_seg_fix", idKey: "segment_id", dryRun: true, migration: "072b" },
  { method: "POST", re: /^\/plan\/segments\/(\d+)\/remove$/, resource: "segment-remove", rpc: "plan_seg_remove", idKey: "segment_id", dryRun: true, migration: "072b" },
  // 099 — «Αλλαγή στον δρόμο» (owner 2/11): ONE act at a point, in one transaction; its dry run is the screen's
  // preview (whole_vehicle = the base says when it is the 072b vehicle change instead). The save creates stops, legs
  // and pieces: request_id in the body (decision 44, the DB replays it). Deploy guard marker (worker-guard --road).
  { method: "POST", re: /^\/plan\/transfer$/, resource: "transfer", rpc: "plan_transfer", dryRun: true, migration: "099" },
  // 102 — shared draft loads («Σύνθεση φορτίων», owner 2/11). A write carries the version it read (draft_stale
  // otherwise); create and realize carry a request_id. No dry run: a draft is not a trip. The realize row is the
  // deploy guard marker (worker-guard --road); it is the act of /plan/legs, so it is resource legs.
  { method: "GET", re: /^\/plan\/drafts$/, resource: "drafts", rpc: "plan_drafts_read", read: planDraftsArgs, migration: "102" },
  { method: "GET", re: /^\/plan\/drafts\/(\d+)\/history$/, resource: "drafts", rpc: "plan_draft_history", read: planDraftHistoryArgs, migration: "102" },
  { method: "POST", re: /^\/plan\/drafts$/, resource: "drafts", rpc: "plan_draft_create", migration: "102" },
  { method: "POST", re: /^\/plan\/drafts\/move$/, resource: "drafts", rpc: "plan_draft_move", migration: "102" },
  { method: "PATCH", re: /^\/plan\/drafts\/(\d+)$/, resource: "drafts", rpc: "plan_draft_update", idKey: "draft_id", migration: "102" },
  { method: "POST", re: /^\/plan\/drafts\/(\d+)\/pieces$/, resource: "drafts", rpc: "plan_draft_pieces", idKey: "draft_id", migration: "102" },
  { method: "POST", re: /^\/plan\/drafts\/(\d+)\/delete$/, resource: "drafts", rpc: "plan_draft_delete", idKey: "draft_id", migration: "102" },
  { method: "POST", re: /^\/plan\/drafts\/(\d+)\/realize$/, resource: "legs", rpc: "plan_draft_realize", idKey: "draft_id", migration: "102" },
  // 121 — the national load board (owner 5/12, wave 2a). The read is every point waiting from ?from= (E9: the day the
  // board opens) and every board load; the send marks a whole order sent to the board, carrying what the sender saw
  // (expect: board_changed otherwise). No dry run: a send moves nothing. Deploy guard markers (worker-guard --lboard).
  { method: "GET", re: /^\/plan\/loads$/, resource: "loads", rpc: "plan_loads_read", read: planLoadsArgs, migration: "121" },
  { method: "POST", re: /^\/plan\/loads\/send$/, resource: "loads-send", rpc: "plan_board_send", migration: "121" },
  // 123 — one act of the board's sheet (owner 5/12, wave 2b): {request_id, expect, set} per load and per «δεν
  // υπάρχουν»; a stale screen is refused (board_changed) and nothing is written. Owner + dispatcher only (E1).
  // Deploy guard marker (worker-guard --lapply). 131: an act that takes back confirmed pallets is refused (need_token,
  // 428) until it carries the token of its own dry run; a dry run needs no request_id.
  { method: "POST", re: /^\/plan\/loads\/apply$/, resource: "loads-apply", rpc: "plan_board_apply", dryRun: true, migration: "123" },
  // 124 — the undo of a join (owner 5/12, E2): when the Weekly gives a board load the truck of that day's other side,
  // PATCH /plan/rt puts it in that trip (answer.joined); this takes it out again, {rt_id, side}, to a trip of its own
  // with the same vehicle. Owner + dispatcher only (E1). Deploy guard marker (worker-guard --ljoin).
  { method: "POST", re: /^\/plan\/loads\/unjoin$/, resource: "loads-unjoin", rpc: "plan_board_unjoin", migration: "124" },
  // 127 — «Τοπικό» (owner 6/12): a local board load goes to the Weekly's ΤΟΠΙΚΑ panel, never to a truck's lane. This
  // gives it its local driver and vehicle, {rt_id, side, driver_id, truck_id, trailer_id?, request_id}: one
  // nat_loading per point in one transaction, and 060 writes the day's ΤΟΠΙΚΟ payroll line without an amount;
  // {rt_id, side, cancel: true} takes them back. Same roles as "local-loading", which it calls per point.
  // Deploy guard marker (worker-guard --llocal).
  { method: "POST", re: /^\/plan\/loads\/local$/, resource: "loads-local", rpc: "plan_board_local_assign", migration: "127" }
];
// Reads: the query string → RPC args, or a 400 before any DB call.
// The week is a TMS week: Saturday to Friday (TmsWeek), named by its Saturday.
function planBoardArgs(url, caller) {
  const week = url.searchParams.get("week") || "";
  const d = /^\d{4}-\d{2}-\d{2}$/.test(week) ? new Date(`${week}T00:00:00Z`) : null;
  if (!d || isNaN(d) || d.toISOString().slice(0, 10) !== week || d.getUTCDay() !== 6) {
    return { error: "Η εβδομάδα δίνεται με το Σάββατό της (ΕΕΕΕ-ΜΜ-ΗΗ)", code: "bad_week" };
  }
  return { args: { p_week: week, p_role: caller.role } };
}
__name(planBoardArgs, "planBoardArgs");
// One rule for a list of ids in the query string (072's plan_vs_state and 074a's plan_nat_state both refuse more
// than 500): 1 to 500 positive integers of at most 15 digits (safe in JSON), deduplicated.
function planIdsArgs(url, key, argName) {
  const raw = (url.searchParams.get(key) || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!raw.length || raw.length > 500 || raw.some((s) => !/^[1-9]\d{0,14}$/.test(s))) {
    return { error: `${key}: 1 έως 500 θετικοί ακέραιοι, χωρισμένοι με κόμμα`, code: `bad_${key}` };
  }
  return { args: { [argName]: [...new Set(raw.map(Number))] } };
}
__name(planIdsArgs, "planIdsArgs");
function planVsStateArgs(url) {
  return planIdsArgs(url, "order_ids", "p_order_ids");
}
__name(planVsStateArgs, "planVsStateArgs");
// GET /plan/orders/:id: the path's id from the route's own match (one regex, PLAN_ROUTES: digits only), at most 15
// digits like a list id, never 0 or a leading zero
function planOrderReadArgs(url, caller, match) {
  const id = match && match[1];
  if (!/^[1-9]\d{0,14}$/.test(id || "")) return { error: "nat_order_id: θετικός ακέραιος", code: "bad_nat_order_id" };
  return { args: { p_nat_order_id: Number(id), p_role: caller.role } };
}
__name(planOrderReadArgs, "planOrderReadArgs");
function planNatStateArgs(url) {
  return planIdsArgs(url, "nat_order_ids", "p_nat_order_ids");
}
__name(planNatStateArgs, "planNatStateArgs");
// Exactly one of the five keys, a positive id of at most 9 digits, or «all» for the one list that has it (the place
// filter; the partner strip was dropped by d3, 28/10); anything else is a 400 before any DB call. p_id is TEXT in 074a (the id as
// written, or 'all'): sent as checked here, never re-parsed.
var PLAN_ACTIVITY_KINDS = { partner_id: "partner", driver_id: "driver", truck_id: "truck", trailer_id: "trailer", location_id: "location" };
function planActivityArgs(url) {
  const bad = { error: "Ένα από partner_id, driver_id, truck_id, trailer_id, location_id: θετικός ακέραιος, ή all για location_id", code: "bad_activity_query" };
  const keys = [...url.searchParams.keys()];
  if (keys.length !== 1 || !Object.prototype.hasOwnProperty.call(PLAN_ACTIVITY_KINDS, keys[0])) return bad;
  const kind = PLAN_ACTIVITY_KINDS[keys[0]];
  const v = url.searchParams.get(keys[0]);
  if (v === "all" ? kind !== "location" : !/^[1-9]\d{0,8}$/.test(v)) return bad;
  return { args: { p_kind: kind, p_id: v } };
}
__name(planActivityArgs, "planActivityArgs");
function planNoticesArgs(url, caller) {
  const desk = url.searchParams.get("desk") || "";
  if (desk !== "intl" && desk !== "natl") return { error: "desk: intl ή natl", code: "bad_desk" };
  return { args: { p_desk: desk, p_role: caller.role } };
}
__name(planNoticesArgs, "planNoticesArgs");
function planConfigArgs() {
  return { args: {} };
}
__name(planConfigArgs, "planConfigArgs");
function planLookupsArgs(url, caller) {
  return { args: { p_role: caller.role } };
}
__name(planLookupsArgs, "planLookupsArgs");
// GET /plan/drafts[?point=<id>]: no point = every live draft (the Weekly's «σε πρόχειρο» mark, owner E1). Any other key,
// or a point that is not a positive id, is a 400 before any DB call: a mistyped key would otherwise read every draft
// as if asked (αρχή 1).
function planDraftsArgs(url, caller) {
  const keys = [...url.searchParams.keys()];
  const point = url.searchParams.get("point");
  if (keys.some((k) => k !== "point") || keys.length > 1 || (point !== null && !/^[1-9]\d{0,14}$/.test(point))) {
    return { error: "point: θετικός ακέραιος (τοποθεσία), ή χωρίς point για όλα τα πρόχειρα", code: "bad_point" };
  }
  return { args: { p_point: point === null ? null : Number(point), p_role: caller.role } };
}
__name(planDraftsArgs, "planDraftsArgs");
// GET /plan/drafts/:id/history: the path's id, the rule of planOrderReadArgs
function planDraftHistoryArgs(url, caller, match) {
  const id = match && match[1];
  if (!/^[1-9]\d{0,14}$/.test(id || "")) return { error: "draft_id: θετικός ακέραιος", code: "bad_draft_id" };
  return { args: { p_draft: Number(id), p_role: caller.role } };
}
__name(planDraftHistoryArgs, "planDraftHistoryArgs");
// GET /plan/loads?from=YYYY-MM-DD: the one key, a real calendar day. Required: without it the DB would have to guess
// the day the board opened (E9), and a wrong guess hides or shows a week in silence (αρχή 1).
function planLoadsArgs(url, caller) {
  const from = url.searchParams.get("from") || "";
  const keys = [...url.searchParams.keys()];
  const d = /^\d{4}-\d{2}-\d{2}$/.test(from) ? new Date(`${from}T00:00:00Z`) : null;
  if (keys.some((k) => k !== "from") || keys.length !== 1 || !d || isNaN(d) || d.toISOString().slice(0, 10) !== from) {
    return { error: "from: η ημέρα από την οποία δείχνει ο πίνακας (ΕΕΕΕ-ΜΜ-ΗΗ)", code: "bad_from" };
  }
  return { args: { p_from: from, p_role: caller.role } };
}
__name(planLoadsArgs, "planLoadsArgs");
// GET /plan/config: FE-1 changes behaviour only when this says day L has come, so an answer it cannot read is
// a loud 500 (plan_failed), never a {cutover_day: null} that would read as «not yet» (αρχή 1). writes_open is the
// switch of THIS deployed Worker, not a DB value: deploy 2 flips it, and the screen sees which Worker answers.
function planConfigAnswer(out) {
  const day = out && typeof out === "object" && !Array.isArray(out) ? out.cutover_day : void 0;
  if (day !== null && !(typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day))) {
    throw new Error(`plan_config_read answered ${String(JSON.stringify(out)).slice(0, 120)}`);
  }
  return { cutover_day: day, opened_at: day === null ? null : out.opened_at ?? null, writes_open: PLAN_WRITES_OPEN };
}
__name(planConfigAnswer, "planConfigAnswer");
// ONE error shape for every non-2xx of /plan/* (decision 23): the F4 client
// (core/plan-api.js) reads error.code to react and toasts error.message.
function planError(status, type, code, message, origin, env, detail) {
  // `detail` (the DB's ASCII detail of a refusal) only when there is one: for machines and the log, never the text
  return jsonOk({ error: detail ? { type, code, message, detail } : { type, code, message } }, origin, env, status);
}
__name(planError, "planError");
var PLAN_MONEY_ROLES = ["owner", "accountant"];
// The keys the DB cuts for every other role (072 plan_h_strip_amounts) - the SAME list, held equal by
// test/plan-contract.test.mjs: an advance or an invoice number is money too (decision 34).
var PLAN_MONEY_KEYS = ["amount", "advance", "expenses", "invoice_number"];
function planHasAmount(v) {
  if (Array.isArray(v)) return v.some(planHasAmount);
  if (v && typeof v === "object") {
    return PLAN_MONEY_KEYS.some((k) => Object.prototype.hasOwnProperty.call(v, k)) || Object.values(v).some(planHasAmount);
  }
  return false;
}
__name(planHasAmount, "planHasAmount");
// Cross-cutting input rule (coordinator 25/10): JSON.parse reads 1e999 as Infinity, and JSON.stringify then
// sends it to the DB as null: a silent change of meaning (a partner rate «cleared», a price «missing») that
// no isfinite() in 072 can see any more. So the Worker refuses it, before any DB call (αρχή 1).
// The same for an id (review of PR #90, finding 9): JSON.parse rounds 9007199254740993 to ...992 without a
// word, so a body id that is not a safe integer would reach ANOTHER row and come back a 200. An id is a number
// under a key `id`, `ids`, `*_id` or `*_ids` (or an element of such an array); an amount or a rate is not one,
// so 1e308 there still reaches the DB as sent. It returns { at, rule } for the first bad number, or null.
var PLAN_ID_KEY = /^(?:ids?|.+_ids?)$/;
function planBadNumber(v, at, isId) {
  if (typeof v === "number") {
    if (!Number.isFinite(v)) return { at: at || "body", rule: "finite" };
    return isId && !Number.isSafeInteger(v) ? { at, rule: "safe_integer" } : null;
  }
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const r = planBadNumber(v[i], `${at}[${i}]`, isId);
      if (r !== null) return r;
    }
    return null;
  }
  if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      const r = planBadNumber(x, at ? `${at}.${k}` : k, PLAN_ID_KEY.test(k));
      if (r !== null) return r;
    }
  }
  return null;
}
__name(planBadNumber, "planBadNumber");
// The trips an RT code names, in words (owner 8/11): «ΚΖΗ-1234 · Σαρίδης Γ. · Δευ 2/11», through core/plain-ref.js.
// rows = ct_round_trips rows {code, trip_type, truck_id, driver_id, partner_id, date_start}; one read per table.
async function rtWordsOf(env, rows) {
  const ids = (k) => [...new Set(rows.map((r) => r[k]).filter((v) => v != null))];
  const read = (table, sel, list) => (list.length ? dbSelectRaw(env, table, new URLSearchParams({ select: sel, id: `in.(${list.join(",")})` })).then((x) => x.rows) : Promise.resolve([]));
  const [trucks, drivers, partners] = await Promise.all([read("trucks", "id,license_plate", ids("truck_id")),
    read("drivers", "id,full_name", ids("driver_id")), read("partners", "id,company_name", ids("partner_id"))]);
  return new Map(rows.map((r) => [r, PlainRef.tripOf(r, { trucks, drivers, partners })]));
}
__name(rtWordsOf, "rtWordsOf");
// A refusal's detail in words: each RT code it holds becomes its trip, and a bare time that follows it («26/10
// 09:00», seg_outside) stays. Any other detail (an id, a field) gives no words: it is in `detail` for machines.
// A failed read gives no words, never a failed refusal (the rule's text alone still says what happened).
async function planDetailWords(env, detail) {
  const codes = [...new Set(String(detail || "").match(/RT-\d+/g) || [])].slice(0, 3);
  if (!codes.length) return "";
  try {
    const rows = (await dbSelectRaw(env, "ct_round_trips", new URLSearchParams({
      select: "code,trip_type,truck_id,driver_id,partner_id,date_start", code: `in.(${codes.map((c) => `"${c}"`).join(",")})` }))).rows;
    const words = await rtWordsOf(env, rows);
    const names = codes.map((c) => { const r = rows.find((x) => x.code === c); return r ? words.get(r) : ""; }).filter(Boolean);
    const rest = String(detail).replace(/RT-\d+/g, "").trim();
    return PlainRef.list(names) + (names.length && /^[\d/: .-]+$/.test(rest) ? ` · ${rest}` : "");
  } catch (e) {
    console.warn("plan: the trip of a refusal not named -", e && e.message);
    return "";
  }
}
__name(planDetailWords, "planDetailWords");
// The ONE translation of a DB refusal inside /plan/* (review of PR #90, finding 4): the catch of handlePlan and
// plan_rt_update's dry-run preview.conflict both go through it, so a preview says what its execution would
// say, code and text, for every family stockRuleError knows (stock 057, relay 060, plan 071/072) and for a
// constraint none of them knows (a loud 422 naming it, never the retried 500; only here — the facade/costs
// paths keep stockRuleError's null). Returns { status, type, code, message } or null.
function planRefusal(e) {
  const rule = stockRuleError(e);
  // Every bad_input inside /plan/* has ONE type, BAD_REQUEST, whatever its detail and whichever RPC (review r4 of
  // PR #90, finding 1): 072 raises plan:bad_input with a field ('body', 'target.side') or with the SQLSTATE it
  // caught ('22P02', in the six RPCs that catch per statement), and the seven others catch their casts as a field
  // ('body', 'rt_id') - so the same typing mistake comes back with either detail. Splitting by detail gave one fault
  // two types (r3); the Worker's own pre-checks already answer 400 BAD_REQUEST bad_input. The detail stays in brackets.
  if (rule && rule.type === "PLAN_RULE" && rule.code === "bad_input") {
    const d = /^plan rule broken: bad_input:([\s\S]*)$/.exec(String(e.pg.message || ""));
    return planDbInput(d ? d[1].trim().slice(0, 120) : "");
  }
  if (rule) {
    // need_token: the act needs the dry-run list first — 428, so the F4 client opens the list instead of
    // toasting a refusal.
    return { status: rule.code === "need_token" ? 428 : 422, type: rule.type || "STOCK_RULE", code: rule.code, message: rule.message, detail: rule.detail || "" };
  }
  const pg = e && e.pg && typeof e.pg === "object" ? e.pg : null;
  if (pg && /^23(514|505|503|P01)$/.test(String(pg.code || ""))) {
    const n = /constraint "([^"]+)"/.exec(String(pg.message || ""));
    const cname = n ? n[1] : "db_rule";
    return { status: 422, type: "PLAN_RULE", code: cname, message: n ? `Κανόνας βάσης ${cname}` : `Κανόνας βάσης: ${String(pg.message || "").slice(0, 200)}` };
  }
  return null;
}
__name(planRefusal, "planRefusal");
// plan_rt_update's dry run SHOWS the rule a change would break as preview.conflict {code, sqlstate, detail}
// (Figma D4, a 200). 072 fills `code` with the plan: hint's code or the constraint's name, and `detail` only
// for the former (what follows «<code>:» in plan_h_raise's message). Rebuilt here into the error its execution
// would raise and read by planRefusal, so the two never drift (finding 4): F4 keeps no copy of the texts (αρχή 3).
var PLAN_CONSTRAINT_KIND = { "23514": "check", "23505": "unique", "23P01": "exclusion" };
// The SQLSTATEs that speak of the request's OWN input (review of PR #90 r2, finding 2): a text that is not a
// number or a date (22P02, 22007), a number or a date out of range (22003, 22008), a JSON value of the wrong
// shape (22023, e.g. jsonb_array_elements on a scalar), a required field left null (23502). The first five are
// the very list 072's six write RPCs catch as plan:bad_input '<SQLSTATE>' (a raw one reaches here only past 072's
// cast blocks, e.g. a 22023 of a jsonb function or a 23502). The statement failed, so its transaction rolled back and nothing was kept: a
// 422, the same answer on every attempt. Every other class-22 code (22012 division by zero, 22004, 22001 from
// stored text) is a fault inside 072 that no refresh can cure, so it stays plan_failed «ενημέρωσε τον
// Δημήτρη». A 23502 or a 22023 can also come from DB state the function read, so the text keeps the same line
// (αρχή 1). Only on a write route or its dry run: a read's arguments are the Worker's own, checked above.
var PLAN_DB_INPUT_STATE = new Set(["22P02", "22003", "22007", "22008", "22023", "23502"]);
function planDbInput(detail) {
  return { status: 422, type: "BAD_REQUEST", code: "bad_input", message: `${PLAN_RULE_TEXT.bad_input}· αν ξανασυμβεί, ενημέρωσε τον Δημήτρη${detail ? ` (${detail})` : ""}` };
}
__name(planDbInput, "planDbInput");
function planConflictRule(c) {
  const code = String((c && c.code) || "");
  const state = String((c && c.sqlstate) || "");
  const detail = c && c.detail !== null && c.detail !== void 0 ? String(c.detail) : null;
  const hinted = Object.prototype.hasOwnProperty.call(PLAN_RULE_TEXT, code) || detail !== null;
  // a NOT NULL with a name (PG 18 names them) is still bad_input at execution, never «Κανόνας βάσης» (finding 9 r2)
  if (!hinted && PLAN_DB_INPUT_STATE.has(state)) return planDbInput(state);
  const kind = Object.prototype.hasOwnProperty.call(PLAN_CONSTRAINT_KIND, state) ? `${PLAN_CONSTRAINT_KIND[state]} ` : "";
  const pg = hinted
    ? { code: state || "23514", hint: `plan:${code}`, message: `plan rule broken: ${code}:${detail || ""}` }
    : { code: state, hint: null, message: `violates ${kind}constraint "${code}"` };
  return planRefusal({ pg }) || { code: code || "db_rule", message: `Κανόνας βάσης ${code || "χωρίς κωδικό"}` };
}
__name(planConflictRule, "planConflictRule");
// PostgREST codes that prove the RPC never ran (review of PR #90, finding 6): the request was refused before
// any SQL was sent — no pool connection (003), the schema cache not ready (002), a request PostgREST could not
// parse or route (1xx), a schema-cache lookup that failed (2xx: 203 = two overloads of one name), a JWT it would
// not take (3xx). Nothing was kept, so a write says «δεν αποθηκεύτηκε». An explicit list, never a pattern: a code
// not named here stays unknown (plan_unknown on a write). Left out on purpose, because they come AFTER the SQL
// ran: PGRST000 / PGRST001 (the link can drop after the COMMIT), PGRST111 / PGRST112 (response.headers /
// response.status set by the function), PGRST116 (singular answer), PGRST121 (RAISE SQLSTATE 'PGRST'),
// PGRST124 / PGRST128 (max-affected), PGRSTX00. PGRST202 is schema_behind above.
var PLAN_PGRST_NOT_RUN = new Set(["PGRST002", "PGRST003", "PGRST100", "PGRST101", "PGRST102", "PGRST103", "PGRST105",
  "PGRST106", "PGRST107", "PGRST108", "PGRST114", "PGRST115", "PGRST117", "PGRST118", "PGRST120", "PGRST122",
  "PGRST123", "PGRST125", "PGRST126", "PGRST127", "PGRST200", "PGRST201", "PGRST203", "PGRST204", "PGRST205",
  "PGRST300", "PGRST301", "PGRST302", "PGRST303"]);
// The status of an answer whose write may be kept (plan_unknown) or IS kept (amount_leak after a write):
// 422, because core/api.js _atRetry sends again by itself, up to three times, every thrown fetch and every
// non-ok status except 400 / 401 / 403 / 422 (so every 5xx, 404, 428, 429 and every 409 without opts.conflict),
// and a lost answer after the COMMIT would then move the stops twice (review of PR #90, finding 1; decision
// 44: no screen re-sends a /plan/* write; r3 finding 8: the full list). 401 and 403 mean something else, 400 a
// malformed request. Pinned on both sides: worker/test/plan-routes.test.mjs
// and tests/api-plan-no-resend.test.mjs (the real _atRetry: exactly one fetch).
var PLAN_NO_RESEND = 422;
async function handlePlan(request, url, origin, env) {
  // a malformed token makes jwtVerify throw (atob): a 401 in the /plan/* shape, never a CF 1101 without CORS
  let caller = null;
  try { caller = await getCaller(request, env); } catch { caller = null; }
  if (!caller) return planError(401, "AUTH", "unauthorized", "Η σύνδεση έληξε — συνδέσου ξανά", origin, env);
  const method = request.method;
  let route = null;
  let match = null;
  for (const r of PLAN_ROUTES) {
    if (r.method !== method) continue;
    match = r.re.exec(url.pathname);
    if (match) { route = r; break; }
  }
  if (!route) return planError(404, "NOT_FOUND", "no_route", `Άγνωστη διαδρομή: ${method} ${url.pathname}`, origin, env);
  if (!planCan(caller.role, route.resource, method)) {
    return planError(403, "FORBIDDEN", "forbidden", "Ο ρόλος σου δεν έχει αυτή την πράξη στο Εβδομαδιαίο Εθνικών", origin, env);
  }
  // the path as requested (finding 12): /plan/pieces/split, /plan/rt/42 — never the resource name, which
  // dropped the record id and named a route that does not exist. The route regex has matched it: digits only.
  const name = `${method} ${url.pathname}`;
  // No top-level catch in fetch(): anything thrown out of here would be a CF
  // 1101 without CORS, which the browser reads as «network error» (αρχή 1).
  let fn = null;
  // true once a write (not a read, not a dry run) is sent: if its answer is lost, its outcome is unknown
  let maybeWritten = false;
  try {
    let args;
    if (route.read) {
      const a = route.read(url, caller, match);
      if (a.error) return planError(400, "BAD_REQUEST", a.code, a.error, origin, env);
      fn = route.rpc;
      args = a.args;
    } else {
      const text = await request.text();
      let body = null;
      try { body = text.trim() ? JSON.parse(text) : {}; } catch { body = null; }
      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return planError(400, "BAD_REQUEST", "bad_json", "Το σώμα του αιτήματος δεν είναι αντικείμενο JSON", origin, env);
      }
      const bad = planBadNumber(body, "", false);
      if (bad !== null) {
        return planError(400, "BAD_REQUEST", "bad_input", `${PLAN_RULE_TEXT.bad_input} (${bad.at.slice(0, 80)}:${bad.rule})`, origin, env);
      }
      if (route.idKey) {
        const id = Number(match[1]);
        // a path id of 400 digits is Infinity (or an unsafe integer): the same rule and the same names as a
        // body id in planBadNumber — `finite` for Infinity, `safe_integer` for a rounded one (r2 finding 7)
        if (!Number.isSafeInteger(id)) {
          return planError(400, "BAD_REQUEST", "bad_input", `${PLAN_RULE_TEXT.bad_input} (${route.idKey}:${Number.isFinite(id) ? "safe_integer" : "finite"})`, origin, env);
        }
        if (body[route.idKey] !== void 0 && Number(body[route.idKey]) !== id) {
          return planError(400, "BAD_REQUEST", "id_mismatch", `Το ${route.idKey} του σώματος διαφέρει από τη διαδρομή`, origin, env);
        }
        body = { ...body, [route.idKey]: id };
      }
      const dry = route.dryRun === true && body.dry_run === true;
      if (!PLAN_WRITES_OPEN && !dry) {
        return planError(409, "WRITES_CLOSED", "writes_closed", "Οι αλλαγές στο Εβδομαδιαίο Εθνικών ανοίγουν την ημέρα της μετάβασης — ως τότε μόνο ανάγνωση και προεπισκόπηση", origin, env);
      }
      fn = typeof route.rpc === "function" ? route.rpc(body) : route.rpc;
      args = { p: body, p_actor: caller.sub, p_role: caller.role };
      maybeWritten = !dry;
    }
    let out = await dbRpc(env, fn, args);
    if (route.answer) out = route.answer(out);
    if (!PLAN_MONEY_ROLES.includes(caller.role) && planHasAmount(out)) {
      console.error(`PLAN ${name}: the DB answered an amount to role ${caller.role} — not forwarded`);
      // a write answered: its COMMIT is done, so the text says it was kept and must not be pressed again (K1 review r1),
      // and the status is one the legacy client never sends again by itself (PLAN_NO_RESEND, finding 1)
      return planError(PLAN_NO_RESEND, "SERVER", "amount_leak", maybeWritten
        ? "Η πράξη αποθηκεύτηκε, αλλά η απάντηση της βάσης είχε ποσά για ρόλο χωρίς δικαίωμα — δεν στάλθηκε· μην την ξαναπατήσεις· ενημέρωσε τον Δημήτρη"
        : "Η απάντηση της βάσης είχε ποσά για ρόλο χωρίς δικαίωμα — δεν στάλθηκε· ενημέρωσε τον Δημήτρη", origin, env);
    }
    if (out && out.preview && out.preview.conflict && typeof out.preview.conflict === "object") {
      const c = out.preview.conflict;
      // one code and one text per rule for a screen, whichever layer refused first (planRefusal, finding 4)
      const rule = planConflictRule(c);
      const words = await planDetailWords(env, c.detail);
      c.code = rule.code;
      c.message = words ? `${rule.message}: ${words}` : rule.message;
    }
    return jsonOk(out, origin, env);
  } catch (e) {
    const refusal = planRefusal(e);
    if (refusal) {
      const words = refusal.type === "PLAN_RULE" ? await planDetailWords(env, refusal.detail) : "";
      return planError(refusal.status, refusal.type, refusal.code, words ? `${refusal.message}: ${words}` : refusal.message, origin, env, refusal.detail);
    }
    const pg = e && e.pg && typeof e.pg === "object" ? e.pg : null;
    // PostgREST 404 PGRST202 = the function is not in its schema cache: this
    // Worker is ahead of 072 (or 072 was rolled back). Named, never a 500
    // (pattern schemaBehind060).
    // A 42883 naming the RPC itself is the same, between a rollback of 072 and PostgREST's cache reload (a 42883
    // of an inner function is a bug of 072 and stays the 500 path below).
    const own = !!(pg && fn && new RegExp(`\\bfunction (?:public\\.)?${fn}\\b`).test(String(pg.message || "")));
    if (pg && (pg.code === "PGRST202" || (pg.code === "42883" && own))) {
      const mig = route.migration || "072";
      console.error(`PLAN ${name}: ${fn} missing in the DB (${mig})`);
      return planError(503, "SCHEMA_BEHIND", "schema_behind", `Η βάση δεν έχει ακόμη το migration ${mig} (Εβδομαδιαίο Εθνικών) — ενημέρωσε τον Δημήτρη`, origin, env);
    }
    // 42501 on the RPC itself: 072 is there but the GRANT of its PART 5 is not (a manual REVOKE would do it)
    if (pg && pg.code === "42501" && own) {
      console.error(`PLAN ${name}: no EXECUTE on ${fn}`);
      return planError(503, "SCHEMA_BEHIND", "db_grant", `Η βάση δεν δίνει δικαίωμα κλήσης στο ${fn} — ενημέρωσε τον Δημήτρη`, origin, env);
    }
    // A lock lost to a concurrent write (deadlock 40P01, serialization 40001,
    // lock_timeout 55P03): nothing was kept — a 409, never the 500 path. The
    // user presses again; this handler never calls the RPC twice (decision 44,
    // owner 23/10). The legacy core/api.js _atRetry WOULD send this 409 (and the
    // 503s and the 500 plan_failed) twice more by itself — harmless, because
    // nothing was kept — which is why no /plan/* write may go through it
    // (tests/api-plan-no-resend.test.mjs pins both; r2 findings 1 and 6).
    // Type SERVER, as `slow`, never PLAN_RULE (finding 13): it is transient, and PLAN_RULE is the family of
    // the business refusals a client must treat as final.
    if (pg && BUSY_SQLSTATE.test(String(pg.code || ""))) {
      console.error(`PLAN ${name}: ${pg.code} (concurrent change)`);
      // a read writes nothing, so its text never speaks of writing (polish review 2 M2)
      return planError(409, "SERVER", "busy_retry", `Ταυτόχρονη αλλαγή από άλλον χρήστη — ${route.read ? `η πράξη ${name} δεν ολοκληρώθηκε` : "τίποτα δεν γράφτηκε"}· ξαναδοκίμασε`, origin, env);
    }
    // statement_timeout (PostgREST, 8 s): slow, not broken — 503, try again later.
    if (pg && String(pg.code || "") === "57014") {
      console.error(`PLAN ${name}: statement timeout`);
      return planError(503, "SERVER", "slow", `Η βάση άργησε να απαντήσει — ${route.read ? `η πράξη ${name} δεν ολοκληρώθηκε` : "τίποτα δεν γράφτηκε"}· ξαναδοκίμασε σε λίγο`, origin, env);
    }
    // Input the DB cannot take (finding 5, narrowed in r2 finding 2: PLAN_DB_INPUT_STATE), on a write or its dry
    // run. Any other class-22 code, and any on a read, falls to plan_failed below.
    if (pg && !route.read && PLAN_DB_INPUT_STATE.has(String(pg.code || ""))) {
      console.error(`PLAN ${name}: ${pg.code} (input the DB cannot take)`, String(pg.message || "").slice(0, 200));
      const bad = planDbInput(pg.code);
      return planError(bad.status, bad.type, bad.code, bad.message, origin, env);
    }
    console.error(`PLAN ${name}`, e && e.message);
    // Only a real Postgres SQLSTATE (five characters) outside the connection class 08 and the FATAL terminations
    // (57P, 25P04) means the RPC's transaction rolled back: nothing was kept, so it is plan_failed, never «may have been saved»
    // (K1 review r1: an inner 42883, P0001 without hint). Anything else leaves the outcome unknown,
    // because the COMMIT may have happened before the link dropped: no answer (the fetch threw), a gateway page, or
    // a JSON body without a SQLSTATE - the gateway's 502 / 504 {"message": …}, PostgREST's PGRST000 «connection lost»
    // (K1 review r2) - and a 57P01 / 57P02 (polish review I1: pg_terminate_backend, a fast shutdown, or a crash of
    // another backend can end the session after its commit record is flushed and before the client hears of it), and
    // a 25P04 (polish review 2 M1: transaction_timeout of PG 17, FATAL; it can fire while the COMMIT holds interrupts
    // and be served after the commit record. Off today, transaction_timeout = 0, so nothing else would warn the day it
    // is set). 57014 (statement_timeout) is not FATAL and is answered above as slow; 25P03 (idle in transaction) fires
    // only while the session is idle, before any COMMIT, and stays plan_failed. The classes 58 and XX are not proof
    // either (polish review 2 r2 m3): PostgREST forwards no severity, so a PANIC reads as an ERROR, and two can follow
    // the commit record - 58030 «could not fsync» on the WAL at COMMIT (the record may be replayed after the crash
    // restart) and XX000 «cannot abort transaction …, it was already committed». Accepted, not covered: a PANIC on a
    // WAL file carries its errno's code, so ENOSPC is 53100 and EACCES 42501, and those stay plan_failed (the PANIC
    // restarts the whole DB, which everyone notices; the three creations replay by request_id).
    const rolledBack = !!pg && /^(?!08|57P|25P04|58|XX)[0-9A-Z]{5}$/.test(String(pg.code || ""));
    // K1 review r3 m1: some answers without a SQLSTATE prove the RPC never ran, so nothing was kept and «μπορεί να
    // αποθηκεύτηκε» would only send the user to look for nothing: a 401 / 403 (the gateway refused the service key,
    // e.g. after a rotation; any body, a page too) and the PostgREST codes of PLAN_PGRST_NOT_RUN (finding 6).
    // PGRST000 / PGRST001 and the 502 / 504 stay plan_unknown: a link can drop AFTER the COMMIT.
    // A read saves nothing, so its text never says «δεν αποθηκεύτηκε» (polish review m1): it was not run.
    if (!rolledBack && (e && (e.status === 401 || e.status === 403))) {
      console.error(`PLAN ${name}: the DB gateway refused the call (${e.status})`);
      return planError(503, "SERVER", "db_refused", `Η βάση αρνήθηκε την κλήση (${e.status}) — η πράξη ${name} ${route.read ? "δεν εκτελέστηκε" : "δεν αποθηκεύτηκε"}· ενημέρωσε τον Δημήτρη`, origin, env);
    }
    const pgrst = pg ? String(pg.code || "") : "";
    if (!rolledBack && PLAN_PGRST_NOT_RUN.has(pgrst)) {
      console.error(`PLAN ${name}: ${pgrst} (PostgREST did not run it)`);
      // 002 / 003 pass by themselves (the pool, the schema cache): «ξαναδοκίμασε σε λίγο»; the others are a
      // Worker ↔ DB mismatch that pressing again cannot cure
      if (pgrst === "PGRST003" || pgrst === "PGRST002") {
        const what = pgrst === "PGRST003" ? "Η βάση δεν είχε ελεύθερη σύνδεση" : "Η βάση δεν ήταν έτοιμη (PGRST002)";
        return planError(503, "SERVER", "slow", `${what} — ${route.read ? `η πράξη ${name} δεν εκτελέστηκε` : "τίποτα δεν αποθηκεύτηκε"}· ξαναδοκίμασε σε λίγο`, origin, env);
      }
      return planError(503, "SERVER", "db_refused", `Η βάση αρνήθηκε την κλήση (${pgrst}) — η πράξη ${name} ${route.read ? "δεν εκτελέστηκε" : "δεν αποθηκεύτηκε"}· ενημέρωσε τον Δημήτρη`, origin, env);
    }
    if (maybeWritten && !rolledBack) {
      // the link may have dropped AFTER the COMMIT: a write never claims «not done» (αρχή 1); the F4 client
      // must not send it again by itself, and the user re-presses the SAME form, so the same request_id replays
      // (decision 44). Never «refresh»: that would close the form and mint a new id = a second creation.
      // PLAN_NO_RESEND, not 500: the legacy client would send it again by itself (finding 1). Its own type, so
      // a screen never reads it as a refusal (PLAN_RULE) or as «not done» (SERVER).
      return planError(PLAN_NO_RESEND, "OUTCOME_UNKNOWN", "plan_unknown", `Η πράξη ${name} μπορεί να αποθηκεύτηκε — έλεγξε πρώτα στο Εβδομαδιαίο Εθνικών αν φαίνεται, και μόνο αν λείπει ξαναπάτησε το ίδιο κουμπί· ενημέρωσε τον Δημήτρη`, origin, env);
    }
    return planError(500, "SERVER", "plan_failed", `Η πράξη ${name} δεν ολοκληρώθηκε — ενημέρωσε τον Δημήτρη`, origin, env);
  }
}
__name(handlePlan, "handlePlan");

// src/routes/performance.js — ΕΠΙΔΟΣΗ ΠΑΡΑΔΟΣΗΣ (3/9/2026)
// Read-only διαδρομή προς τα τρία views του 2026-08-30_delivery_views.sql.
// Τα views υπάρχουν και επαληθεύτηκαν στη βάση από 30/8· μέχρι σήμερα ΚΑΝΕΙΣ
// δεν τα διάβαζε, γιατί δεν υπήρχε διαδρομή προς αυτά (grep στο repo: 0).
//
// ΡΟΛΟΙ ΑΝΑ ΠΕΔΙΟ, ΟΧΙ ΕΝΑΣ ΓΙΑ ΟΛΑ — και δεν είναι υπερβολή:
// το v_client_delivery φέρνει `revenue` και το v_partner_delivery `paid`.
// Είναι νούμερα P&L, και «ο dispatcher δεν βλέπει P&L» είναι κλειδωμένη
// απόφαση του owner (23/8/2026). Το v_driver_delivery δεν έχει κανένα ποσό,
// γι' αυτό ανοίγει και στον dispatcher: είναι η επίδοση των οδηγών που ο
// ίδιος αναθέτει. Ένας ενιαίος έλεγχος θα διέρρεε τζίρο πελατών ή τα ποσά
// των συνεργατών — μια γραμμή κώδικα λιγότερη, μια κλειδωμένη απόφαση σπασμένη.
//
// ΜΕΤΑΦΡΑΣΗ ΤΑΥΤΟΤΗΤΩΝ: τα views ομαδοποιούν σε pg bigint (driver_id κ.λπ.),
// ενώ ολόκληρο το frontend μιλάει legacy ids (recXXX). Η μετάφραση γίνεται ΕΔΩ,
// με τον ίδιο resolveIdsToLegacy που χρησιμοποιεί ο facade — όχι με join της
// PostgREST πάνω σε view, που εξαρτάται από συμπερασμό σχέσης και σπάει σιωπηλά.
var PERF_SCOPES = {
  driver: { view: "v_driver_delivery", key: "driver_id", base: "drivers", roles: ["owner", "management", "dispatcher"] },
  client: { view: "v_client_delivery", key: "client_id", base: "clients", roles: ["owner", "management", "accountant"] },
  partner: { view: "v_partner_delivery", key: "partner_id", base: "partners", roles: ["owner", "management", "accountant"] }
};
async function handlePerformance(request, url, origin, env) {
  const caller = await getCaller(request, env);
  if (!caller) return jsonError("Unauthorized", 401, origin, env);
  const scope = url.searchParams.get("scope") || "";
  const spec = PERF_SCOPES[scope];
  // Άγνωστο scope = 400, ΠΟΤΕ σιωπηλά άδεια λίστα: «κανένα αποτέλεσμα» και
  // «έγραψες λάθος το scope» δεν επιτρέπεται να μοιάζουν (αρχή 1).
  if (!spec) {
    return jsonError(`Unknown scope: use one of ${Object.keys(PERF_SCOPES).join(", ")}`, 400, origin, env);
  }
  if (!spec.roles.includes(caller.role)) return jsonError("Forbidden", 403, origin, env);
  try {
    const params = new URLSearchParams();
    params.set("select", "*");
    params.set("order", `${spec.key}.asc`);
    params.set("limit", "1000");
    const { rows } = await dbSelectRaw(env, spec.view, params);
    const legacyById = await resolveIdsToLegacy(env, dbSelectRaw, spec.base, rows.map((r) => r[spec.key]));
    // `id` = το legacy id, όπως σε κάθε άλλη απάντηση του facade. Το pg id
    // μένει στη θέση του (driver_id/client_id/partner_id) για διασταύρωση.
    // legacy_id null = η εγγραφή γονέα δεν βρέθηκε· περνά ως null και ΔΕΝ
    // κόβεται — μια γραμμή που εξαφανίζεται είναι χειρότερη από μια που
    // φαίνεται αταύτιστη.
    const records = rows.map((r) => ({ id: legacyById.get(r[spec.key]) ?? null, ...r }));
    return jsonOk({ scope, records, count: records.length }, origin, env);
  } catch (e) {
    console.error(`PERFORMANCE ${scope}`, e.message);
    return jsonError("Failed to load performance data", 500, origin, env);
  }
}
__name(handlePerformance, "handlePerformance");

// src/routes/order_docs.js — SCAN ROUND 3 (28/9/2026): scanned/uploaded order
// documents (CMR, invoice, photo…). Real bytes live in R2 (env.ORDER_DOCS,
// bucket tms-order-docs); order_documents (Postgres, migration 053) is
// metadata + the r2_key only. These three handlers are the ONLY writers/
// readers of the R2 object — the generic facade (tblOrderDocuments) never
// touches R2, it only reads the metadata table (see PERMISSIONS: GET-only
// for every role, including owner's own explicit row overriding its "*").
var DOC_MIME_EXTENSIONS = {
  "application/pdf": ["pdf"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/png": ["png"],
  "application/msword": ["doc"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ["docx"],
  "message/rfc822": ["eml"],
  "application/vnd.ms-outlook": ["msg"],
  "text/plain": ["txt"]
};
var MAX_DOC_BYTES = 15 * 1024 * 1024;
function docExtOf(filename) {
  const m = /\.([A-Za-z0-9]+)$/.exec(filename || "");
  return m ? m[1].toLowerCase() : "";
}
__name(docExtOf, "docExtOf");
// Content-Disposition is client-controlled text landing straight in a
// response header — strip quotes/CR/LF/path separators so it cannot inject
// another header or claim a path.
function sanitizeDocFilename(name) {
  return String(name || "document").replace(/["\r\n\\/]/g, "_").slice(0, 255);
}
__name(sanitizeDocFilename, "sanitizeDocFilename");
function shapeOrderDocument(row) {
  return {
    id: row.legacy_id,
    // ίδια σύμβαση με κάθε άλλη απάντηση εκτός του γενικού facade
    // (handlePerformance κ.ά.): `id` = legacy_id, ΠΟΤΕ το ωμό bigint.
    order_id: row.order_id,
    sha256: row.sha256,
    filename: row.filename,
    mime: row.mime,
    size: row.size,
    source: row.source,
    uploaded_by: row.uploaded_by,
    created_at: row.created_at
  };
}
__name(shapeOrderDocument, "shapeOrderDocument");
// The 15 MB cap must hold on the BYTES, not on the client's Content-Length
// claim (review 28/9): an under-declared header would otherwise stream any
// size into R2. FixedLengthStream (Workers runtime) errors as soon as the body
// is longer or shorter than declared, and gives R2 the known length it needs
// for a streamed put. The TransformStream branch exists only for Node tests.
function docsCapBody(body, size) {
  if (typeof FixedLengthStream === "function") {
    const { readable, writable } = new FixedLengthStream(size);
    body.pipeTo(writable).catch(() => {});
    return readable;
  }
  let seen = 0;
  return body.pipeThrough(new TransformStream({
    transform(chunk, ctl) {
      seen += chunk.byteLength;
      if (seen > size) ctl.error(new Error("body exceeds declared Content-Length"));
      else ctl.enqueue(chunk);
    },
    flush(ctl) { if (seen !== size) ctl.error(new Error("body length differs from declared Content-Length")); }
  }));
}
__name(docsCapBody, "docsCapBody");
async function handleDocsUpload(request, url, origin, env, caller) {
  // Same width as the "who can touch an order" question elsewhere in this
  // file: create OR edit. Accountant only ever PATCHes orders (invoicing),
  // never POSTs one, but must still be able to attach a document to it.
  if (!can(caller.role, "orders", "POST") && !can(caller.role, "orders", "PATCH")) {
    return jsonError("Forbidden", 403, origin, env);
  }
  const q = url.searchParams;
  const orderLegacy = q.get("order");
  const sha256 = (q.get("sha256") || "").toLowerCase();
  const filename = q.get("filename") || "";
  const source = q.get("source") || "";
  if (!orderLegacy) return jsonError("order is required", 400, origin, env);
  if (!/^[0-9a-f]{64}$/.test(sha256)) return jsonError("sha256 must be 64 hex characters", 400, origin, env);
  if (!filename.trim()) return jsonError("filename is required", 400, origin, env);
  if (source !== "scan" && source !== "upload") return jsonError("source must be 'scan' or 'upload'", 400, origin, env);

  const mime = (request.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  const allowedExts = DOC_MIME_EXTENSIONS[mime];
  const ext = docExtOf(filename);
  // Both mime AND extension must agree with the allow-list (owner brief):
  // a mismatched pair is rejected loudly rather than trusting either alone.
  if (!allowedExts || !allowedExts.includes(ext)) {
    return jsonError(`Unsupported file type (mime=${mime || "none"}, ext=${ext || "none"})`, 415, origin, env);
  }

  const declared = request.headers.get("Content-Length");
  const size = declared ? parseInt(declared, 10) : NaN;
  if (!declared || !Number.isFinite(size) || size <= 0) {
    return jsonError("Content-Length is required", 400, origin, env);
  }
  if (size > MAX_DOC_BYTES) {
    return jsonError(`File too large (max ${MAX_DOC_BYTES} bytes)`, 413, origin, env);
  }

  let orderId;
  try {
    const resolved = await resolveLegacyToIds(env, dbSelectRaw, "orders", [orderLegacy]);
    orderId = resolved.get(orderLegacy);
  } catch (e) {
    console.error("DOCS UPLOAD order lookup failed", e.message);
    return jsonError("Failed to resolve order", 500, origin, env);
  }
  if (orderId == null) return jsonError("Order not found", 404, origin, env);

  // Idempotent (migration 053, UNIQUE(order_id, sha256)): a rescanned or
  // retried upload of the SAME file for the SAME order is a no-op, never a
  // second R2 object or a second row.
  try {
    const params = new URLSearchParams();
    params.set("select", "*");
    params.set("order_id", `eq.${orderId}`);
    params.set("sha256", `eq.${sha256}`);
    params.set("deleted_at", "is.null");
    params.set("limit", "1");
    const { rows: existing } = await dbSelectRaw(env, "order_documents", params);
    if (existing.length) return jsonOk(shapeOrderDocument(existing[0]), origin, env, 200);
  } catch (e) {
    console.error("DOCS UPLOAD idempotency check failed", e.message);
    return jsonError("Failed to check for existing document", 500, origin, env);
  }

  const r2Key = `orders/${orderId}/${sha256}`;
  let putResult;
  try {
    // Streamed, never buffered (free-plan CPU budget): request.body goes
    // straight into R2. Passing the browser's own sha256 as R2's checksum
    // option makes R2 itself reject a body that does not match it — the
    // integrity check happens without the Worker ever holding the whole file.
    putResult = await env.ORDER_DOCS.put(r2Key, docsCapBody(request.body, size), {
      httpMetadata: { contentType: mime },
      sha256
    });
  } catch (e) {
    console.error("DOCS UPLOAD R2 put failed", r2Key, e.message);
    if (/checksum|sha-?256/i.test(e && e.message || "")) {
      return jsonError("Upload failed: content does not match the given sha256", 400, origin, env);
    }
    if (/length/i.test(e && e.message || "")) {
      return jsonError(`Upload failed: body size does not match Content-Length (max ${MAX_DOC_BYTES} bytes)`, 413, origin, env);
    }
    return jsonError("Failed to store document", 502, origin, env);
  }

  const row = {
    legacy_id: mintLegacyId(),
    order_id: orderId,
    sha256,
    filename: filename.slice(0, 255),
    mime,
    size: putResult && putResult.size != null ? putResult.size : size,
    r2_key: r2Key,
    source,
    uploaded_by: caller.sub,
    created_at: (/* @__PURE__ */ new Date()).toISOString()
  };
  let created;
  try {
    created = await dbInsert(env, "order_documents", row);
  } catch (e) {
    // Two concurrent uploads of the same file both pass the idempotency check
    // above; the second insert then hits UNIQUE(order_id, sha256). The row the
    // caller wanted exists — answer with it instead of a scary 500 (review 28/9).
    try {
      const again = new URLSearchParams({ select: "*", order_id: `eq.${orderId}`, sha256: `eq.${sha256}`, deleted_at: "is.null", limit: "1" });
      const { rows } = await dbSelectRaw(env, "order_documents", again);
      if (rows.length) return jsonOk(shapeOrderDocument(rows[0]), origin, env, 200);
    } catch (_) { /* fall through to the loud error below */ }
    // The object is ALREADY safely in R2 at this point — losing the metadata
    // row must never look like success (principle 1). There is no delete
    // route to clean up the orphaned object; B-55 (tms-auditor) is the net,
    // and this message gives a human the r2_key to reconcile by hand.
    console.error("DOCS UPLOAD DB insert failed after R2 write", r2Key, e.message);
    return jsonError(`Stored the file but failed to record it (r2_key: ${r2Key}). Contact support with this key.`, 500, origin, env);
  }
  await audit(env, { actor: caller.sub, role: caller.role, action: "create", table: "order_documents", recordId: created.legacy_id, after: created });
  return jsonOk(shapeOrderDocument(created), origin, env, 201);
}
__name(handleDocsUpload, "handleDocsUpload");
async function handleDocsList(request, url, origin, env, caller) {
  if (!can(caller.role, "orders", "GET")) return jsonError("Forbidden", 403, origin, env);
  const orderLegacy = url.searchParams.get("order");
  if (!orderLegacy) return jsonError("order is required", 400, origin, env);
  let orderId;
  try {
    const resolved = await resolveLegacyToIds(env, dbSelectRaw, "orders", [orderLegacy]);
    orderId = resolved.get(orderLegacy);
  } catch (e) {
    console.error("DOCS LIST order lookup failed", e.message);
    return jsonError("Failed to resolve order", 500, origin, env);
  }
  if (orderId == null) return jsonError("Order not found", 404, origin, env);
  try {
    const params = new URLSearchParams();
    params.set("select", "*");
    params.set("order_id", `eq.${orderId}`);
    params.set("deleted_at", "is.null");
    params.set("order", "created_at.desc");
    const { rows } = await dbSelectRaw(env, "order_documents", params);
    return jsonOk({ records: rows.map(shapeOrderDocument) }, origin, env);
  } catch (e) {
    console.error("DOCS LIST failed", e.message);
    return jsonError("Failed to load documents", 500, origin, env);
  }
}
__name(handleDocsList, "handleDocsList");
async function handleDocsFile(request, docId, origin, env, caller) {
  if (!can(caller.role, "orders", "GET")) return jsonError("Forbidden", 403, origin, env);
  let row;
  try {
    const params = new URLSearchParams();
    params.set("select", "*");
    params.set("legacy_id", `eq.${docId}`);
    params.set("deleted_at", "is.null");
    params.set("limit", "1");
    const { rows } = await dbSelectRaw(env, "order_documents", params);
    row = rows[0] || null;
  } catch (e) {
    console.error("DOCS FILE lookup failed", e.message);
    return jsonError("Failed to load document", 500, origin, env);
  }
  if (!row) return jsonError("Document not found", 404, origin, env);
  let obj;
  try {
    obj = await env.ORDER_DOCS.get(row.r2_key);
  } catch (e) {
    console.error("DOCS FILE R2 get failed", row.r2_key, e.message);
    return jsonError("Failed to load document", 500, origin, env);
  }
  if (!obj) {
    // The metadata row exists but the object does not — never happens through
    // the normal path (the row is only inserted after a successful put), so
    // this stays loud (principle 1) instead of a quiet 404 that would look
    // like "wrong id" to whoever is debugging it.
    console.error("DOCS FILE object missing in R2", row.r2_key);
    return jsonError("Document is missing from storage", 500, origin, env);
  }
  const headers = new Headers(corsHeaders(origin, env));
  headers.set("Content-Type", row.mime || "application/octet-stream");
  headers.set("Content-Disposition", `inline; filename="${sanitizeDocFilename(row.filename)}"`);
  // Never a public/presigned URL (owner requirement) — every byte flows
  // through this authenticated route, so nothing shared may cache it.
  headers.set("Cache-Control", "private, no-store");
  headers.set("X-Content-Type-Options", "nosniff");
  return new Response(obj.body, { status: 200, headers });
}
__name(handleDocsFile, "handleDocsFile");
async function handleDocs(request, url, origin, env) {
  if (!env.ORDER_DOCS) return jsonError("Document storage not configured", 501, origin, env);
  const caller = await getCaller(request, env);
  if (!caller) return jsonError("Unauthorized", 401, origin, env);
  const seg = url.pathname.split("/").filter(Boolean);
  const action = seg[1] || "";
  const method = request.method;
  if (action === "upload" && method === "POST") return handleDocsUpload(request, url, origin, env, caller);
  if (action === "list" && method === "GET") return handleDocsList(request, url, origin, env, caller);
  if (action === "file" && method === "GET" && seg[2]) return handleDocsFile(request, seg[2], origin, env, caller);
  // No DELETE anywhere — owner: documents are never deleted (falls through to 404).
  return jsonError("Not found", 404, origin, env);
}
__name(handleDocs, "handleDocs");

// src/routes/pallets.js — ΠΑΛΕΤΕΣ Φ1 (PALLETS_ARCHITECTURE §5/§6)
// Ημερολόγιο pl_movements: CRUD + confirm/reverse + balances.
// taken/given ΠΑΝΤΑ από τη δική μας σκοπιά (taken = πήραμε εμείς).
var PL_EVENT_TYPES = ["LOADING", "DELIVERY", "PARTNER_PICKUP", "PARTNER_DROPOFF", "RETURN_OUT", "RETURN_IN", "ADJUSTMENT"];
var PL_PERMS = {
  // "week-checks" (104, the «Ελέγχθηκε» mark of the week, owner 2/11): owner + accountant mark / undo, every other
  // pallets role reads it. No DELETE for anyone: an undo is a PATCH and the table refuses a hard delete.
  // "missing" + "no-exchange" (107, owner 28/10 E5.2): the missing-delivery list is read by owner, accountant and
  // management (management without buttons); «Χωρίς ανταλλαγή» only by owner and accountant (also in pl_no_exchange).
  // dispatcher and warehouse: neither (the FE hides the list and its counter for them — the same rule, said twice).
  owner:      { movements: ["GET", "POST", "PATCH", "DELETE"], confirm: ["POST"], reverse: ["POST"], sheets: ["GET", "POST"], balances: ["GET"], lookups: ["GET"], "week-checks": ["GET", "POST", "PATCH"], missing: ["GET"], "no-exchange": ["POST"] },
  dispatcher: { movements: ["GET", "POST", "PATCH", "DELETE"], confirm: ["POST"], reverse: ["POST"], sheets: ["GET", "POST"], balances: ["GET"], lookups: ["GET"], "week-checks": ["GET"] },
  warehouse:  { movements: ["GET", "POST", "PATCH"], confirm: ["POST"], sheets: ["GET", "POST"], balances: ["GET"], lookups: ["GET"], "week-checks": ["GET"] },
  // accountant DELETE (7/9/2026, Alexia go-live audit): she owns the pallet
  // ledger and the panel shows «Διαγραφή εκκρεμούς» on every pending movement;
  // without DELETE that button is a 403. Safe to grant: the handler below
  // refuses anything but pending (409), confirmed movements are only reversed.
  accountant: { movements: ["GET", "POST", "PATCH", "DELETE"], confirm: ["POST"], reverse: ["POST"], sheets: ["GET", "POST"], balances: ["GET"], lookups: ["GET"], "week-checks": ["GET", "POST", "PATCH"], missing: ["GET"], "no-exchange": ["POST"] },
  // MARKED CHANGE (owner 24/8/2026) — the ONLY deviation from the parked
  // source: management also reads the movements ledger (read-only).
  // Parked had balances+gate only.
  // lookups (3/9/2026): ΟΧΙ νέο δικαίωμα σε δεδομένα — είναι οι λίστες
  // πελατών/συνεργατών/τοποθεσιών που το management ήδη διαβάζει από τον
  // facade. Έλειπε, και επειδή το renderPalletLedger κάνει
  // Promise.all([movements, lookups]) ένα 403 στο δεύτερο έριχνε ΟΛΗ τη
  // σελίδα Ισοζυγίου σε «Σφάλμα φόρτωσης» — ενώ τα άλλα τρία αιτήματα είχαν
  // απαντήσει κανονικά. Μόνο GET: το management δεν γράφει κινήσεις.
  management: { movements: ["GET"], balances: ["GET"], gate: ["GET"], lookups: ["GET"], "week-checks": ["GET"], missing: ["GET"] }
};
// Το gate είναι read-only «λείπει δελτίο;» — το χρειάζεται όποιος βλέπει
// τιμολόγηση, γι' αυτό δίνεται σε όλους τους ρόλους παρακάτω.
for (const r of ["owner", "dispatcher", "warehouse", "accountant"]) PL_PERMS[r].gate = ["GET"];
PL_PERMS.owner.override = ["POST"];   // η παράκαμψη τιμολόγησης είναι ΜΟΝΟ του owner
function plCan(role, resource, method) {
  const r = PL_PERMS[role];
  return !!(r && r[resource] && r[resource].includes(method));
}
var PL_FIELDS = ["movement_date", "counterparty_type", "client_id", "partner_id", "location_id", "event_type", "taken", "given", "order_stop_id", "cons_load_id", "order_id", "sheet_url", "sheet_source", "reversal_of", "reason", "notes"];
// 073 / D-9: a row of the national plan (pl_movements.piece_leg_id) has ONE writer per field. The plan
// (plan_h_pallet_sync) owns who, where, when and the LOADED side (corrected in the plan, never here, or the next
// change of the leg would put the plan's number back); the user owns the EXCHANGE side, the sheet and the notes.
// Q9-1 (coordinator 26/10), the same rule as plan_h_pallet_sync: LOADING - taken is the plan's (the pallets loaded),
// given the user's (what we gave back there); DELIVERY - given is the plan's (the pallets delivered), taken the
// user's («δεν τις πήραμε πίσω»: today's plvDoFix corrects taken, and the balance is sum(given - taken), 003).
var PL_PLAN_USER_SIDE = { LOADING: "given", DELIVERY: "taken" };
function plPlanUserFields(m) {
  const side = PL_PLAN_USER_SIDE[m.event_type];
  return (side ? [side] : []).concat(["sheet_url", "sheet_source", "notes"]);
}
var PL_PLAN_OWNED_TEXT = "Η κίνηση ανήκει στον προγραμματισμό εθνικών: πελάτης, τόπος, ημέρα και οι παλέτες που φορτώθηκαν/παραδόθηκαν αλλάζουν από το σκέλος";
// The plan-owned fields a request would CHANGE on a plan row. Sending a field with the value the row already has
// is no change (today's ledger sends the whole row back: taken and given on confirm, the full copy on a fix), so it
// is not refused (Q9-2); a different value is refused, never dropped in silence behind a 200 (principle 1).
function plPlanOwnedChanges(m, row, ignore = []) {
  const own = plPlanUserFields(m);
  return Object.keys(row).filter((k) => !own.includes(k) && !ignore.includes(k) && row[k] !== m[k]);
}
// The base's one-writer indexes, said in Greek wherever pl_movements is written (POST, PATCH, a reversal's
// replacement): pl_mov_stop_once (073, one live LOADING / DELIVERY per international stop) and pl_mov_leg_once (071,
// one live row per event of a national leg). Any other error keeps its own path.
function plUniqueText(e) {
  const pg = (e && e.pg) || {};
  if (pg.code !== "23505" && !/"23505"/.test(String((e && e.message) || ""))) return null;
  const t = `${pg.message || ""} ${pg.details || ""} ${(e && e.message) || ""}`;
  if (/pl_mov_stop_once/.test(t)) return "Υπάρχει ήδη κίνηση παλετών αυτού του είδους σε αυτή τη στάση — άνοιξέ την από το Ισοζύγιο";
  if (/pl_mov_leg_once/.test(t)) return "Ο προγραμματισμός εθνικών έχει ήδη κίνηση αυτού του είδους για το σκέλος — άνοιξέ την από το Ισοζύγιο";
  return null;
}
function plValidate(row) {
  if (!row.movement_date) return "movement_date required";
  if (!PL_EVENT_TYPES.includes(row.event_type)) return "Unknown event_type";
  if (row.counterparty_type === "CLIENT") {
    if (!row.client_id || row.partner_id) return "CLIENT movement needs client_id only";
  } else if (row.counterparty_type === "PARTNER") {
    if (!row.partner_id || row.client_id) return "PARTNER movement needs partner_id only";
  } else return "counterparty_type must be CLIENT or PARTNER";
  const taken = row.taken ?? 0, given = row.given ?? 0;
  if (!Number.isInteger(taken) || taken < 0 || !Number.isInteger(given) || given < 0) {
    return "taken/given must be non-negative integers";
  }
  if (row.event_type === "ADJUSTMENT" && !row.reason) return "ADJUSTMENT requires reason";
  return null;
}
// Το facade μιλάει legacy ids (recXXX)· το pl_movements θέλει pg bigint.
// Ο resolver είναι το ΜΟΝΟ σημείο μετάφρασης — το frontend στέλνει *_rec.
var PL_REF_MAP = {
  client_rec: { table: "clients", col: "client_id" },
  partner_rec: { table: "partners", col: "partner_id" },
  location_rec: { table: "locations", col: "location_id" },
  order_stop_rec: { table: "order_stops", col: "order_stop_id" },
  cons_load_rec: { table: "consolidated_loads", col: "cons_load_id" },
  order_rec: { table: "orders", col: "order_id" }
};
async function plResolveRefs(env, body) {
  const out = {};
  for (const [refKey, { table, col }] of Object.entries(PL_REF_MAP)) {
    const legacy = body[refKey];
    if (!legacy) continue;
    const { rows } = await dbSelectRaw(env, table, new URLSearchParams({ legacy_id: `eq.${legacy}`, select: "id" }));
    if (!rows.length) throw new Error(`Unknown ${refKey}: ${legacy}`);
    out[col] = rows[0].id;
  }
  return out;
}
__name(plResolveRefs, "plResolveRefs");
async function handlePallets(request, url, origin, env) {
  const caller = await getCaller(request, env);
  if (!caller) return jsonError("Unauthorized", 401, origin, env);
  const seg = url.pathname.split("/").filter(Boolean);
  // /pallets/movements            → resource=movements
  // /pallets/movements/:id        → recId
  // /pallets/movements/:id/confirm|reverse → action (δικό του permission resource)
  const action = seg[3] || null;
  const resource = action === "confirm" || action === "reverse" ? action : seg[1] || "";
  const recId = seg[2] || null;
  const method = request.method;
  if (!plCan(caller.role, resource, method)) {
    return jsonError("Forbidden", 403, origin, env);
  }
  try {
    // ---- GET /pallets/lookups/search?type=party|clients|partners|locations&q= ----
    // Το select της «Νέα κίνηση» δεν μπορεί να δείξει 1.921 πελάτες: η PostgREST
    // κόβει στα 1000 (db-max-rows) και το active=true ΔΕΝ σώζει (1.821 ενεργοί,
    // μετρημένο 12/8). Server-side αναζήτηση — η βάση γυρίζει 20 και το όριο
    // παύει να αφορά τη φόρμα.
    if (resource === "lookups" && method === "GET" && recId === "search") {
      // Τα * και % είναι wildcards του ilike: αν περάσουν αυτούσια, ένα σκέτο
      // «*» ζητά ξανά ολόκληρο τον πίνακα — δηλαδή πίσω στο ίδιο όριο.
      const q = (url.searchParams.get("q") || "").replace(/[*%]/g, "").trim();
      if (q.length < 2) return jsonOk({ records: [] }, origin, env);
      const type = url.searchParams.get("type") || "party";
      const plSearchOne = async (table, nameCol, kind) => {
        const p = new URLSearchParams();
        p.set("select", `id,${nameCol}`);
        // ilike, όχι like: τα ονόματα είναι άλλοτε ΚΕΦΑΛΑΙΑ άλλοτε πεζά και ο
        // χρήστης δεν ξέρει ποια εκδοχή κρατά η βάση.
        p.set(nameCol, `ilike.*${q}*`);
        p.set("order", `${nameCol}.asc`);
        p.set("limit", "20");
        const { rows } = await dbSelectRaw(env, table, p);
        return rows.map((r) => ({ id: r.id, name: r[nameCol], kind }));
      };
      let records;
      if (type === "locations") records = await plSearchOne("locations", "name", "L");
      else if (type === "clients") records = await plSearchOne("clients", "company_name", "C");
      else if (type === "partners") records = await plSearchOne("partners", "company_name", "P");
      else {
        // «party» = ένα πεδίο Αντισυμβαλλόμενος για πελάτες ΚΑΙ partners: ο
        // χρήστης δεν πρέπει να διαλέγει είδος πριν ξέρει ποιον ψάχνει.
        const [cs, ps] = await Promise.all([
          plSearchOne("clients", "company_name", "C"),
          plSearchOne("partners", "company_name", "P")
        ]);
        records = cs.concat(ps);
      }
      return jsonOk({ records }, origin, env);
    }
    // ---- GET /pallets/lookups (dropdowns: πελάτες, partners, τοποθεσίες) ----
    if (resource === "lookups" && method === "GET") {
      // Τα όρια ΔΕΝ είναι διακοσμητικά: με 500 πελάτες κόβονταν όσοι είναι
      // αλφαβητικά μετά το μισό — εμφανίζονταν ως «Πελάτης #1314» στο ημερολόγιο
      // και ΔΕΝ επιλέγονταν καθόλου στη «Νέα κίνηση» (12/8). Το payload είναι
      // μόνο id+όνομα, οπότε το ανεβασμένο όριο δεν κοστίζει ουσιαστικά.
      const [clients, partners, locations] = await Promise.all([
        dbSelect(env, "clients", { select: "id,company_name,active", order: "company_name.asc", limit: 5e3 }),
        dbSelect(env, "partners", { select: "id,company_name,active", order: "company_name.asc", limit: 5e3 }),
        dbSelect(env, "locations", { select: "id,name", order: "name.asc", limit: 5e3 })
      ]);
      return jsonOk({ clients, partners, locations }, origin, env);
    }
    // ---- GET /pallets/movements?status=&counterparty_type=&client_id=&partner_id=&event_type=&from=&to=&order_stop_id=&cons_load_id= ----
    if (resource === "movements" && method === "GET" && !recId) {
      const q = url.searchParams;
      const PL_MOV_PAGE = 999, PL_MOV_MAX = PL_MOV_PAGE * 10; // the paged read below; every answer says cap
      const params = new URLSearchParams();
      // Embedded τα ονόματα αντί για σκέτο "*": το UI τα έλυνε μέσω
      // /pallets/lookups, που η PostgREST κόβει στα 1000 (db-max-rows) ενώ οι
      // πελάτες είναι περισσότεροι — όσοι έπεφταν αλφαβητικά μετά το όριο
      // εμφανίζονταν ως «Πελάτης #1314» (12/8). Με το embedding το όνομα έρχεται
      // μαζί με την κίνηση και η λίστα παύει να εξαρτάται από το όριο.
      // Μονή FK ανά πίνακα (003_pallets_schema) → κανένα ambiguous embed.
      // + the point's city / country and the stop's pallets / exchanged (Υ3 redesign N01/N11h/N12: «Stubenberg, AT»,
      // «30 παλ. · 22 με ανταλλαγή»). One FK each (pl_movements_location_id_fkey, pl_movements_order_stop_id_fkey).
      params.set("select", "*,clients(company_name),partners(company_name),locations(name,city,country),order_stops(pallets,pallets_exchanged)");
      params.set("order", "movement_date.desc,id.desc");
      if (q.get("status")) params.append("status", `eq.${q.get("status")}`);
      if (q.get("counterparty_type")) params.append("counterparty_type", `eq.${q.get("counterparty_type")}`);
      if (q.get("client_id")) params.append("client_id", `eq.${q.get("client_id")}`);
      if (q.get("partner_id")) params.append("partner_id", `eq.${q.get("partner_id")}`);
      if (q.get("event_type")) params.append("event_type", `eq.${q.get("event_type")}`);
      if (q.get("order_stop_id")) params.append("order_stop_id", `eq.${q.get("order_stop_id")}`);
      if (q.get("cons_load_id")) params.append("cons_load_id", `eq.${q.get("cons_load_id")}`);
      if (q.get("from")) params.append("movement_date", `gte.${q.get("from")}`);
      if (q.get("to")) params.append("movement_date", `lte.${q.get("to")}`);
      if (q.get("order_stop_rec")) {
        try {
          const r = await plResolveRefs(env, { order_stop_rec: q.get("order_stop_rec") });
          params.append("order_stop_id", `eq.${r.order_stop_id}`);
        } catch (e) { return jsonOk({ records: [], truncated: false, cap: PL_MOV_MAX }, origin, env); }
      }
      if (q.get("order_rec")) {
        try {
          const r = await plResolveRefs(env, { order_rec: q.get("order_rec") });
          params.append("order_id", `eq.${r.order_id}`);
        } catch (e) { return jsonOk({ records: [], truncated: false, cap: PL_MOV_MAX }, origin, env); }
      }
      // Every matching row, in pages (Alexia's requests, owner 28/10). It was one read of «limit 300»: at 291 movements
      // and ~8 new a day the ledger would have dropped the oldest rows in silence, and the page, the client card and
      // the confirm wizard all read this list unfiltered.
      // - The first page asks the exact count, so a page shorter than asked (PostgREST db-max-rows, 1000 today, or
      //   any lower value later) never ends the read early in silence (principle 1). The answer is cut (truncated)
      //   only at the cap PL_MOV_MAX, and every answer says the cap.
      // - Keyset, not offset: the next page starts after the last (movement_date, id) read, so a movement written
      //   or deleted while the pages are read never repeats or skips another one. movement_date is NOT NULL (003).
      const rows = [];
      let total = null;
      for (let last = null; rows.length < PL_MOV_MAX; last = rows[rows.length - 1]) {
        const page = new URLSearchParams(params);
        const asked = Math.min(PL_MOV_PAGE, PL_MOV_MAX - rows.length);
        page.set("limit", String(asked));
        if (last) page.append("or", `(movement_date.lt.${last.movement_date},and(movement_date.eq.${last.movement_date},id.lt.${last.id}))`);
        const { rows: got, contentRange } = await dbSelectRaw(env, "pl_movements", page, last ? undefined : { Prefer: "count=exact" });
        if (!last) total = dbExactCount(contentRange, "pl_movements");
        rows.push(...got);
        // the end is a short page AND the count reached; a short page alone may be db-max-rows, the count alone may
        // include a row written below the window while the pages were read
        if (!got.length || (got.length < asked && rows.length >= total)) break;
      }
      // Cut only at the cap: below it the read runs until a page comes back empty, so fewer rows than the count can
      // only mean rows deleted while the pages were read, and a «missing» warning would be false.
      const truncated = rows.length >= PL_MOV_MAX && rows.length < total;
      // 073 / E11 (spec 5): a row the national plan wrote (piece_leg_id) belongs to no international order - the
      // ledger would call it «Χειροκίνητη». One read for the page gives its national order (the screen writes
      // «εθνική #…», F4). A failed read, a leg missing from the answer or a leg without a national order is said
      // (nat_order_unknown), never shown as a manual entry.
      const legIds = [...new Set(rows.map((r) => r.piece_leg_id).filter((x) => x != null))];
      if (legIds.length) {
        try {
          // 200 ids per read: with every row (not 300) the in.() list would outgrow a URL once the plan writes rows.
          const chunks = [];
          for (let i = 0; i < legIds.length; i += 200) chunks.push(legIds.slice(i, i + 200));
          const answers = await Promise.all(chunks.map((c) => dbSelectRaw(env, "piece_legs", new URLSearchParams({
            select: "id,shipment_pieces(shipments(nat_order_id))", id: `in.(${c.join(",")})` }))));
          const legs = answers.flatMap((a) => a.rows);
          const natBy = new Map(legs.map((l) => [l.id, l.shipment_pieces?.shipments?.nat_order_id ?? null]));
          for (const r of rows) {
            if (r.piece_leg_id == null) continue;
            const nat = natBy.get(r.piece_leg_id);
            if (nat != null) r.nat_order_id = nat;
            else { r.nat_order_id = null; r.nat_order_unknown = true; }
          }
        } catch (e) {
          console.error("PALLETS nat_order lookup failed", e.message);
          for (const r of rows) if (r.piece_leg_id != null) { r.nat_order_id = null; r.nat_order_unknown = true; }
        }
      }
      return jsonOk({ records: rows, truncated, cap: PL_MOV_MAX }, origin, env);
    }
    // ---- GET /pallets/movements/:id/history — who changed what (Υ3 panel N11h / N18, owner 28/10 E5.3) ----
    // The audit_log rows of ONE movement, oldest first, as {action, changed_by, role, changed_at, before, after}.
    // Same roles as the page (the movements GET right), not AUDIT_READERS: the accountant reads her own trail.
    // audit() stores JSON.stringify(...) in the jsonb columns (a jsonb string), plan_h_audit an object: both read.
    if (resource === "movements" && method === "GET" && recId && action === "history") {
      if (!/^\d+$/.test(recId)) return jsonError("Invalid id", 400, origin, env);
      const p = new URLSearchParams();
      p.set("select", "actor,role,action,before_data,after_data,created_at");
      p.set("table_name", "eq.pl_movements");
      p.set("record_id", `eq.${recId}`);
      p.set("order", "created_at.asc,id.asc");
      p.set("limit", "500");
      const { rows } = await dbSelectRaw(env, "audit_log", p);
      const j = (x) => { if (typeof x !== "string") return x ?? null; try { return JSON.parse(x); } catch (_) { return null; } };
      return jsonOk({ records: rows.map((r) => ({ action: r.action, changed_by: r.actor, role: r.role, changed_at: r.created_at,
        before: j(r.before_data), after: j(r.after_data) })), truncated: rows.length >= 500 }, origin, env);
    }
    // ---- GET /pallets/missing — «Λείπει παράδοση» (107 pl_v_missing_delivery, the ONE definition) ----
    // Newest delivery first. A list cut at the cap says so (truncated), never shown as complete (principle 1).
    if (resource === "missing" && method === "GET" && !recId) {
      const PL_MISS_CAP = 2000;
      const p = new URLSearchParams();
      p.set("select", "*");
      p.set("order", "delivered_on.desc.nullslast,order_id.desc,order_stop_id.asc");
      p.set("limit", String(PL_MISS_CAP));
      const { rows } = await dbSelectRaw(env, "pl_v_missing_delivery", p);
      return jsonOk({ records: rows, truncated: rows.length >= PL_MISS_CAP, cap: PL_MISS_CAP }, origin, env);
    }
    // ---- POST /pallets/no-exchange {order_id, order_stop_id, reason} — «Χωρίς ανταλλαγή» (107, owner 28/10) ----
    // ONE act in the base: pending movements deleted, orders.pallet_exchange = false (the invoicing gate opens for
    // that order), audit rows written in the same transaction (a failed trace fails the act). The actor and role are
    // the JWT's, never the body. A narrow route: the accountant never gets a general PATCH on orders.
    if (resource === "no-exchange" && method === "POST" && !recId) {
      const body = await request.json().catch(() => null);
      if (!body || typeof body !== "object") return jsonError("Invalid JSON", 400, origin, env);
      const p = { order_id: body.order_id, order_stop_id: body.order_stop_id, reason: typeof body.reason === "string" ? body.reason : "" };
      try {
        const out = await dbRpc(env, PLN_RPC.noExchange, { p, p_actor: caller.sub, p_role: caller.role });
        return jsonOk({ record: out }, origin, env);
      } catch (e) {
        const rule = stockRuleError(e);
        if (rule && rule.type === "PALLET_NOEX_RULE") {
          // the Greek text as «error» (core/pallet-feed.js plFetch reads it as the message), the code beside it
          return jsonOk({ error: rule.message, code: rule.code }, origin, env, PLN_CONFLICT.includes(rule.code) ? 409 : 422);
        }
        throw e;
      }
    }
    // ---- POST /pallets/movements (χειροκίνητη κίνηση ή feeder Φ2) ----
    // Default: pending. Με body.confirm===true γράφεται κατευθείαν confirmed
    // (μόνο ρόλοι με perm confirm) — για την αυτόματη DELIVERY της Φ2.
    if (resource === "movements" && method === "POST" && !recId) {
      const body = await request.json().catch(() => null);
      if (!body) return jsonError("Invalid request", 400, origin, env);
      const row = ctPick(body, PL_FIELDS);
      row.taken = row.taken ?? 0;
      row.given = row.given ?? 0;
      try { Object.assign(row, await plResolveRefs(env, body)); }
      catch (e) { return jsonError(e.message, 400, origin, env); }
      const err = plValidate(row);
      if (err) return jsonError(err, 400, origin, env);
      if (row.event_type === "ADJUSTMENT" && caller.role !== "owner") {
        return jsonError("ADJUSTMENT is owner-only", 403, origin, env);
      }
      row.created_by = caller.sub;
      if (body.confirm === true) {
        if (!plCan(caller.role, "confirm", "POST")) return jsonError("Forbidden", 403, origin, env);
        // Ίδιοι έλεγχοι με το /confirm — το direct confirm ΔΕΝ παρακάμπτει την πύλη δελτίου.
        const needsSheet = row.event_type !== "DELIVERY" && row.event_type !== "ADJUSTMENT";
        if (needsSheet && !row.sheet_source) {
          return jsonError("Δελτίο παλετών required (sheet_source) before confirm", 400, origin, env);
        }
        if (row.taken + row.given === 0 && row.event_type !== "ADJUSTMENT") {
          return jsonError("taken + given must be > 0", 400, origin, env);
        }
        row.status = "confirmed";
        row.confirmed_by = caller.sub;
        row.confirmed_at = new Date().toISOString();
      }
      let created;
      try {
        created = await dbInsert(env, "pl_movements", row);
      } catch (e) {
        // 073 / D-9: one live LOADING / DELIVERY row per international stop - the second of two feeders writing at
        // the same moment (GET-then-POST) is refused by the base; said in Greek, the row that is there stays.
        const dup = plUniqueText(e);
        if (dup) return jsonError(dup, 409, origin, env);
        throw e;
      }
      await audit(env, { actor: caller.sub, role: caller.role, action: "create", table: "pl_movements", recordId: String(created.id), after: created });
      return jsonOk({ record: created }, origin, env, 201);
    }
    // ---- PATCH /pallets/movements/:id (ΜΟΝΟ pending) ----
    if (resource === "movements" && method === "PATCH" && recId) {
      const body = await request.json().catch(() => null);
      if (!body) return jsonError("Invalid request", 400, origin, env);
      const before = await dbSelectRaw(env, "pl_movements", new URLSearchParams({ id: `eq.${recId}`, select: "*" }));
      if (!before.rows.length) return jsonError("Not found", 404, origin, env);
      if (before.rows[0].status !== "pending") {
        return jsonError("Only pending movements can be edited — use reverse for confirmed", 409, origin, env);
      }
      const patch = ctPick(body, PL_FIELDS);
      // Ο resolver ΠΡΙΝ τον έλεγχο κενού: body με μόνο *_rec refs (π.χ.
      // επανασύνδεση σε άλλη στάση) δίνει κενό ctPick — θα απορριπτόταν λάθος.
      try { Object.assign(patch, await plResolveRefs(env, body)); }
      catch (e) { return jsonError(e.message, 400, origin, env); }
      if (before.rows[0].piece_leg_id != null) {
        const changed = plPlanOwnedChanges(before.rows[0], patch);
        if (changed.length) return jsonError(`${PL_PLAN_OWNED_TEXT} (${changed.join(", ")})`, 409, origin, env);
        // equal values are not written back: the plan may have moved them since this row was read
        const own = plPlanUserFields(before.rows[0]);
        for (const k of Object.keys(patch)) if (!own.includes(k)) delete patch[k];
      }
      if (!Object.keys(patch).length) return jsonError("Nothing to update", 400, origin, env);
      const merged = { ...before.rows[0], ...patch };
      const err = plValidate(merged);
      if (err) return jsonError(err, 400, origin, env);
      if (merged.event_type === "ADJUSTMENT" && caller.role !== "owner") {
        return jsonError("ADJUSTMENT is owner-only", 403, origin, env);
      }
      let updated;
      try {
        updated = await ctDbPatch(env, "pl_movements", `id=eq.${encodeURIComponent(recId)}`, patch);
      } catch (e) {
        // a PATCH that moves a row onto a stop / event that already has its live row (final review 26/10, W-5)
        const dup = plUniqueText(e);
        if (dup) return jsonError(dup, 409, origin, env);
        throw e;
      }
      await audit(env, { actor: caller.sub, role: caller.role, action: "update", table: "pl_movements", recordId: String(recId), before: before.rows[0], after: updated });
      return jsonOk({ record: updated }, origin, env);
    }
    // ---- DELETE /pallets/movements/:id (ΜΟΝΟ pending — δεν μέτρησε ποτέ) ----
    if (resource === "movements" && method === "DELETE" && recId) {
      const before = await dbSelectRaw(env, "pl_movements", new URLSearchParams({ id: `eq.${recId}`, select: "*" }));
      if (!before.rows.length) return jsonError("Not found", 404, origin, env);
      if (before.rows[0].status !== "pending") {
        return jsonError("Confirmed movements are never deleted — use reverse", 409, origin, env);
      }
      // 073 / D-9: the plan withdraws its own rows (status reversed, never deleted); a delete here would leave the
      // leg without its row and the next change of the leg would write it again.
      if (before.rows[0].piece_leg_id != null) {
        return jsonError("Η κίνηση ανήκει στον προγραμματισμό εθνικών: φεύγει μόνο με το σκέλος της", 409, origin, env);
      }
      const res = await fetch(`${env.SUPABASE_URL}/rest/v1/pl_movements?id=eq.${encodeURIComponent(recId)}`, {
        method: "DELETE",
        headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}` }
      });
      if (!res.ok) {
        // Σκέτο «Delete failed» έκρυβε την αιτία και κόστισε έναν κύκλο debug:
        // ο κωδικός της PostgREST φτάνει πλέον στον caller και στα logs.
        const detail = await res.text().catch(() => "");
        console.error("PALLETS delete", res.status, detail.slice(0, 200));
        return jsonError(`Delete failed (${res.status})`, 500, origin, env);
      }
      await audit(env, { actor: caller.sub, role: caller.role, action: "delete", table: "pl_movements", recordId: String(recId), before: before.rows[0] });
      return jsonOk({ deleted: true }, origin, env);
    }
    // ---- POST /pallets/movements/:id/confirm ----
    // Πύλη δελτίου (spec §4): κάθε χειροκίνητο event θέλει sheet_source.
    // Εξαιρέσεις: DELIVERY (αυτόματη net 0) και ADJUSTMENT (θέλει reason).
    if (action === "confirm" && method === "POST" && recId) {
      const cur = await dbSelectRaw(env, "pl_movements", new URLSearchParams({ id: `eq.${recId}`, select: "*" }));
      if (!cur.rows.length) return jsonError("Not found", 404, origin, env);
      const m = cur.rows[0];
      if (m.status !== "pending") return jsonError("Only pending movements can be confirmed", 409, origin, env);
      if (m.event_type === "ADJUSTMENT" && caller.role !== "owner") {
        return jsonError("ADJUSTMENT is owner-only", 403, origin, env);
      }
      const err = plValidate(m);
      if (err) return jsonError(err, 400, origin, env);
      const needsSheet = m.event_type !== "DELIVERY" && m.event_type !== "ADJUSTMENT";
      if (needsSheet && !m.sheet_source) {
        return jsonError("Δελτίο παλετών required (sheet_source) before confirm", 400, origin, env);
      }
      if (m.taken + m.given === 0 && m.event_type !== "ADJUSTMENT") {
        return jsonError("taken + given must be > 0", 400, origin, env);
      }
      const updated = await ctDbPatch(env, "pl_movements", `id=eq.${encodeURIComponent(recId)}`, {
        status: "confirmed",
        confirmed_by: caller.sub,
        confirmed_at: new Date().toISOString()
      });
      await audit(env, { actor: caller.sub, role: caller.role, action: "confirm", table: "pl_movements", recordId: String(recId), before: m, after: updated });
      return jsonOk({ record: updated }, origin, env);
    }
    // ---- POST /pallets/movements/:id/reverse  {reason, replacement?} ----
    // Αντιλογισμός: η αρχική → 'reversed' (εκτός υπολοίπου, μένει στο ιστορικό).
    // Προαιρετικό body.replacement = νέα σωστή εγγραφή (pending) με reversal_of.
    // Το replacement επικυρώνεται ΠΡΙΝ αλλάξει η αρχική — αλλιώς μένει μερική κατάσταση.
    if (action === "reverse" && method === "POST" && recId) {
      const body = await request.json().catch(() => null);
      if (!body || !body.reason || !String(body.reason).trim()) {
        return jsonError("reason required for reverse", 400, origin, env);
      }
      const cur = await dbSelectRaw(env, "pl_movements", new URLSearchParams({ id: `eq.${recId}`, select: "*" }));
      if (!cur.rows.length) return jsonError("Not found", 404, origin, env);
      const m = cur.rows[0];
      if (m.status !== "confirmed") return jsonError("Only confirmed movements can be reversed", 409, origin, env);
      if (m.event_type === "ADJUSTMENT" && caller.role !== "owner") {
        return jsonError("ADJUSTMENT is owner-only", 403, origin, env);
      }
      // 073 / D-9 (final review 26/10, W-3): a row of the national plan is reversed only WITH its correct row. Alone,
      // the leg is left without its row and the next change of the leg writes it again from the plan - the reversal
      // undone in silence. The same reason DELETE refuses it: the row leaves only with its leg.
      const hasReplacement = !!(body.replacement && typeof body.replacement === "object");
      if (m.piece_leg_id != null && !hasReplacement) {
        return jsonError("Η κίνηση ανήκει στον προγραμματισμό εθνικών: αντιλογίζεται μόνο μαζί με τη σωστή της εγγραφή (διόρθωση) — μόνη της θα την ξανάγραφε ο προγραμματισμός", 409, origin, env);
      }
      let replacementRow = null;
      if (body.replacement && typeof body.replacement === "object") {
        replacementRow = ctPick(body.replacement, PL_FIELDS);
        try { Object.assign(replacementRow, await plResolveRefs(env, body.replacement)); }
        catch (e) { return jsonError(e.message, 400, origin, env); }
        const sent = { ...replacementRow };   // what the body asked for, before the defaults below
        replacementRow.taken = replacementRow.taken ?? 0;
        replacementRow.given = replacementRow.given ?? 0;
        replacementRow.reversal_of = m.id;
        replacementRow.created_by = caller.sub;
        // 073 / D-9: the replacement of a row of the national plan stays the leg's row (one writer per leg): it
        // keeps the leg, the event, the client, the place, the day and the plan's side of the row it replaces; only
        // the user's side (Q9-1: LOADING given, DELIVERY taken), the sheet and the notes come from the body. A
        // replacement without piece_leg_id would be a second row next to the one the plan writes again at the next
        // change of the leg (the client's balance doubles). A body that would change a plan-owned field is refused
        // BEFORE the row is reversed (nothing written).
        if (m.piece_leg_id != null) {
          const changed = plPlanOwnedChanges(m, sent, ["reversal_of"]);
          if (changed.length) return jsonError(`${PL_PLAN_OWNED_TEXT} (${changed.join(", ")})`, 409, origin, env);
          const own = ctPick(body.replacement, plPlanUserFields(m));
          replacementRow = { movement_date: m.movement_date, counterparty_type: m.counterparty_type, client_id: m.client_id,
            partner_id: m.partner_id, location_id: m.location_id, event_type: m.event_type, taken: m.taken, given: m.given,
            ...own, reversal_of: m.id, created_by: caller.sub, piece_leg_id: m.piece_leg_id };
        }
        const err = plValidate(replacementRow);
        if (err) return jsonError(`replacement: ${err}`, 400, origin, env);
        if (replacementRow.event_type === "ADJUSTMENT" && caller.role !== "owner") {
          return jsonError("ADJUSTMENT is owner-only", 403, origin, env);
        }
      }
      const updated = await ctDbPatch(env, "pl_movements", `id=eq.${encodeURIComponent(recId)}`, {
        status: "reversed",
        reason: String(body.reason).trim()
      });
      let replacement = null;
      if (replacementRow) {
        try {
          replacement = await dbInsert(env, "pl_movements", replacementRow);
        } catch (e) {
          // Two writes, not one transaction: between them the national plan may write the leg's row again (its
          // feeder sees the leg without a live row), or a feeder the stop's - the base refuses the replacement
          // (pl_mov_leg_once / pl_mov_stop_once). The reversal stands and says so, with the row to correct; never a
          // raw 500 that hides a half-done fix (final review 26/10, W-4).
          const dup = plUniqueText(e);
          if (!dup) throw e;
          await audit(env, { actor: caller.sub, role: caller.role, action: "reverse", table: "pl_movements", recordId: String(recId), before: m, after: { ...updated, replacement_id: null, replacement_refused: dup } });
          return jsonError(`Ο αντιλογισμός έγινε, η διόρθωση όχι: ${dup}. Διόρθωσε την εκκρεμή κίνηση που υπάρχει.`, 409, origin, env);
        }
      }
      await audit(env, { actor: caller.sub, role: caller.role, action: "reverse", table: "pl_movements", recordId: String(recId), before: m, after: { ...updated, replacement_id: replacement ? replacement.id : null } });
      return jsonOk({ record: updated, replacement }, origin, env);
    }
    // ---- POST /pallets/override {order_rec, reason} — τιμολόγηση χωρίς δελτίο ----
    // Ο owner μπορεί να ξεκλειδώσει (π.χ. χάθηκε το χαρτί), αλλά ΠΟΤΕ σιωπηλά:
    // η αιτιολογία μπαίνει στο ημερολόγιο ελέγχου ώστε σε έξι μήνες να
    // απαντιέται «ποιος το άφησε να περάσει και γιατί».
    if (resource === "override" && method === "POST") {
      const body = await request.json().catch(() => null);
      if (!body || !body.order_rec || !String(body.reason || "").trim()) {
        return jsonError("order_rec + reason required", 400, origin, env);
      }
      await audit(env, {
        actor: caller.sub, role: caller.role, action: "invoice_override",
        table: "orders", recordId: String(body.order_rec),
        after: { reason: String(body.reason).trim() }
      });
      return jsonOk({ recorded: true }, origin, env);
    }
    // ---- GET /pallets/gate?order_recs=recA,recB — «έχουν δελτία;» ανά παραγγελία ----
    // Το invoicing ρωτάει για ΟΛΗ τη λίστα με μία κλήση· μία κλήση ανά order θα
    // έκανε τη σελίδα αργή όσο μεγαλώνει το ανεξόφλητο.
    if (resource === "gate" && method === "GET") {
      const recs = (url.searchParams.get("order_recs") || "").split(",")
        .map((s) => s.trim()).filter((s) => /^rec[A-Za-z0-9]+$/.test(s)).slice(0, 300);
      if (!recs.length) return jsonOk({ records: [] }, origin, env);
      const params = new URLSearchParams();
      params.set("select", "*");
      params.set("order_rec", `in.(${recs.join(",")})`);
      const { rows } = await dbSelectRaw(env, "pl_v_order_gate", params);
      return jsonOk({ records: rows }, origin, env);
    }
    // ---- GET /pallets/balances/clients/:id (drill-down ανά σημείο) ----
    // ΠΡΙΝ το γενικό branch: εδώ recId="clients" και seg[3]=<client id>.
    if (resource === "balances" && method === "GET" && recId === "clients" && seg[3]) {
      const params = new URLSearchParams();
      params.set("select", "*");
      params.set("client_id", `eq.${seg[3]}`);
      params.set("order", "balance.asc");
      const { rows } = await dbSelectRaw(env, "pl_v_client_locations", params);
      return jsonOk({ records: rows }, origin, env);
    }
    // ---- GET /pallets/balances?type=clients|partners ----
    if (resource === "balances" && method === "GET" && !recId) {
      const type = url.searchParams.get("type") === "partners" ? "partners" : "clients";
      const view = type === "partners" ? "pl_v_balance_partners" : "pl_v_balance_clients";
      const params = new URLSearchParams();
      params.set("select", "*");
      params.set("order", "balance.asc");
      const { rows } = await dbSelectRaw(env, view, params);
      return jsonOk({ type, records: rows }, origin, env);
    }
    // ---- POST /pallets/sheets  {filename, content_base64} → Storage ----
    // Ο browser ΔΕΝ μιλάει στο Storage — μόνο μέσω εδώ (service key).
    if (resource === "sheets" && method === "POST") {
      const body = await request.json().catch(() => null);
      if (!body || !body.filename || !body.content_base64) {
        return jsonError("filename + content_base64 required", 400, origin, env);
      }
      let bytes;
      try { bytes = Uint8Array.from(atob(body.content_base64), (c) => c.charCodeAt(0)); }
      catch { return jsonError("Invalid base64", 400, origin, env); }
      if (bytes.length > 8 * 1024 * 1024) return jsonError("File too large (max 8MB)", 400, origin, env);
      const safeName = String(body.filename).replace(/[^A-Za-z0-9._-]/g, "_").slice(-80);
      const ext = safeName.split(".").pop().toLowerCase();
      const ctype = ext === "pdf" ? "application/pdf"
        : ext === "png" ? "image/png"
        : (ext === "jpg" || ext === "jpeg") ? "image/jpeg"
        : "application/octet-stream";
      const path = `${Date.now()}-${safeName}`;
      const up = await fetch(`${env.SUPABASE_URL}/storage/v1/object/pallet-sheets/${path}`, {
        method: "POST",
        headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`, "Content-Type": ctype },
        body: bytes
      });
      if (!up.ok) {
        const d = await up.text().catch(() => "");
        console.error("PALLETS sheet upload", up.status, d.slice(0, 200));
        return jsonError("Upload failed", 500, origin, env);
      }
      await audit(env, { actor: caller.sub, role: caller.role, action: "upload", table: "pallet-sheets", recordId: path });
      return jsonOk({ path }, origin, env, 201);
    }
    // ---- GET /pallets/sheets?path=  → signed URL (1 ώρα) ----
    if (resource === "sheets" && method === "GET") {
      const p = url.searchParams.get("path");
      if (!p) return jsonError("path required", 400, origin, env);
      // Το path έρχεται από τον client. Δεχόμαστε ΜΟΝΟ τη μορφή που παράγει το
      // POST (<timestamp>-<safe όνομα>): ένα "../<άλλο bucket>/<αρχείο>" θα
      // κανονικοποιούνταν από το fetch και θα υπέγραφε αρχείο ΕΚΤΟΣ pallet-sheets.
      if (!/^\d+-[A-Za-z0-9._-]+$/.test(p)) return jsonError("Invalid path", 400, origin, env);
      const sg = await fetch(`${env.SUPABASE_URL}/storage/v1/object/sign/pallet-sheets/${p}`, {
        method: "POST",
        headers: { apikey: env.SUPABASE_SERVICE_KEY, Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ expiresIn: 3600 })
      });
      if (!sg.ok) return jsonError("Sign failed", 500, origin, env);
      const data = await sg.json();
      return jsonOk({ url: `${env.SUPABASE_URL}/storage/v1${data.signedURL}` }, origin, env);
    }
    // ---- /pallets/week-checks (104): the week's «Ελέγχθηκε» mark ----
    //   GET   ?from=YYYY-MM-DD&to=YYYY-MM-DD   every mark of those weeks, live and undone (the history)
    //   GET   /:id/changes?ids=1,2,3           what changed since the mark (ids = the movements the week shows now)
    //   POST  {week_start, movement_ids, missing_stop_ids, empty_week, again}
    //   PATCH /:id                             undo
    // The actor and role are the caller's (JWT), never the body. The rules live in the 104 functions (principle 4);
    // their refusals come back Greek through stockRuleError, 409 when someone else acted first.
    if (resource === "week-checks") {
      const plwFail = (e) => {
        const rule = stockRuleError(e);
        if (rule && rule.type === "PALLET_WEEK_RULE") {
          return jsonOk({ error: { type: rule.type, code: rule.code, message: rule.message } }, origin, env, PLW_CONFLICT.includes(rule.code) ? 409 : 422);
        }
        throw e;
      };
      // a real calendar day, not only its shape: 2026-02-30 would reach PostgREST and come back a 500
      const isDay = (d) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d || "")) return false;
        const t = Date.parse(`${d}T00:00:00Z`);
        return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d;
      };
      const idList = (v) => String(v || "").split(",").map((x) => x.trim()).filter(Boolean);
      if (method === "GET" && !recId) {
        const from = url.searchParams.get("from"), to = url.searchParams.get("to");
        if (!isDay(from) || !isDay(to)) return jsonError("from + to required (YYYY-MM-DD)", 400, origin, env);
        const p = new URLSearchParams();
        p.set("select", "id,week_start,checked_by,checked_role,checked_at,undone_by,undone_at");
        p.append("week_start", `gte.${from}`);
        p.append("week_start", `lte.${to}`);
        p.set("order", "checked_at.desc");
        const { rows } = await dbSelectRaw(env, "pl_week_checks", p);
        return jsonOk({ records: rows }, origin, env);
      }
      if (method === "GET" && recId && action === "changes") {
        const ids = idList(url.searchParams.get("ids"));
        if (!/^\d+$/.test(recId) || ids.some((x) => !/^\d+$/.test(x))) return jsonError("Invalid id", 400, origin, env);
        try {
          const out = await dbRpc(env, PLW_RPC.changes, { p: { id: Number(recId), movement_ids: ids.map(Number) }, p_actor: caller.sub, p_role: caller.role });
          return jsonOk(out, origin, env);
        } catch (e) { return plwFail(e); }
      }
      if (method === "POST" && !recId) {
        const body = await request.json().catch(() => null);
        if (!body || typeof body !== "object") return jsonError("Invalid JSON", 400, origin, env);
        const p = {
          week_start: body.week_start,
          movement_ids: Array.isArray(body.movement_ids) ? body.movement_ids : [],
          missing_stop_ids: Array.isArray(body.missing_stop_ids) ? body.missing_stop_ids : [],
          empty_week: body.empty_week === true,
          again: body.again === true
        };
        try {
          const out = await dbRpc(env, PLW_RPC.check, { p, p_actor: caller.sub, p_role: caller.role });
          return jsonOk({ record: out }, origin, env);
        } catch (e) { return plwFail(e); }
      }
      if (method === "PATCH" && recId && !action) {
        if (!/^\d+$/.test(recId)) return jsonError("Invalid id", 400, origin, env);
        try {
          const out = await dbRpc(env, PLW_RPC.uncheck, { p: { id: Number(recId) }, p_actor: caller.sub, p_role: caller.role });
          return jsonOk({ record: out }, origin, env);
        } catch (e) { return plwFail(e); }
      }
    }
    return jsonError("Not found", 404, origin, env);
  } catch (e) {
    console.error(`PALLETS ${method} ${url.pathname}`, e.message);
    return jsonError("Pallets request failed", 500, origin, env);
  }
}
__name(handlePallets, "handlePallets");

// ─── /print/pdf — the PDF IS the print page (owner 25/8, Διόρθωση 3 26/8) ──
// Renders the SAME print.html with Browser Rendering: one source of truth.
// Διόρθωση 3: (1) session reuse — ΟΧΙ launch ανά αίτημα: το BR κόβει τα νέα
// στιγμιότυπα ανά λεπτό (429 με 2-3 εκτυπώσεις στη σειρά· η Weekly έχει 17)
// και το launch ήταν και τα «9,3s» — πάγιο κόστος, όχι cold start. (2) cache
// 60s με κλειδί το query — η δεύτερη εκτύπωση της ίδιας εντολής δεν ζητά
// browser καθόλου. (3) ΜΙΑ απόδοση δίνει ΚΑΙ pdf ΚΑΙ κείμενο (_waArr) — το
// format=text δεν ξανααποδίδει.
async function getBrowserSession(env) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const sessions = await puppeteer.sessions(env.BROWSER);
      for (const s of sessions) {
        if (s.connectionId) continue;
        try { return await puppeteer.connect(env.BROWSER, s.sessionId); }
        catch (e) { /* η σύνοδος πέθανε/πιάστηκε στο μεταξύ — επόμενη */ }
      }
    } catch (e) { /* sessions() απέτυχε — πέφτουμε σε launch */ }
    // keep_alive 30s (ΟΧΙ 120): στο free tier το όριο είναι 10 min browser
    // time/ΗΜΕΡΑ και το idle keep_alive το καίει — 13 σύνοδοι × έως 2min idle
    // εξάντλησαν το ημερήσιο όριο στις δοκιμές 26/8. Τα 30s καλύπτουν σειρά
    // εκτυπώσεων (η σύνοδος επαναχρησιμοποιείται) χωρίς πληρωμή αδράνειας.
    try { return await puppeteer.launch(env.BROWSER, { keep_alive: 3e4 }); }
    catch (e) {
      // 429 στο launch: η σύνοδος του προηγούμενου αιτήματος ελευθερώνεται
      // σε κλάσματα δευτερολέπτου (το release είναι πλέον σύγχρονο) — ΜΙΚΡΗ
      // αναμονή και ξανά connect, αντί να σκάσει στον χρήστη.
      if (attempt === 3 || !/429|limit/i.test(String(e && e.message || e))) throw e;
      await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
    }
  }
}
__name(getBrowserSession, "getBrowserSession");

async function handlePrintPdf(request, url, origin, env, ctx) {
  const caller = await getCaller(request, env);
  if (!caller) return jsonError("Unauthorized", 401, origin, env);
  if (!can(caller.role, "orders", "GET")) return jsonError("Forbidden", 403, origin, env);
  if (!env.BROWSER) return jsonError("Browser Rendering not configured", 501, origin, env);
  const qs = new URLSearchParams();
  for (const k of ["orderId", "orderIds", "leg", "sheet"]) {
    const v = url.searchParams.get(k);
    if (v) qs.set(k, v);
  }
  if (!qs.get("orderId") && !qs.get("orderIds")) return jsonError("orderId or orderIds required", 400, origin, env);
  const wantText = url.searchParams.get("format") === "text";
  // Cache ΜΕΤΑ το auth — δεν παρακάμπτει κανέναν έλεγχο. TTL 60s (απόφαση
  // owner: «καλύτερα ένα λεπτό στασιμότητα παρά 429»).
  const cache = caches.default;
  const keyBase = "https://pdf-cache.petras-tms/" + qs.toString();
  const cacheKey = new Request(keyBase + (wantText ? "&format=text" : ""));
  const hit = await cache.match(cacheKey);
  if (hit) {
    const h = new Headers(hit.headers);
    for (const [k, v] of Object.entries(corsHeaders(origin, env))) if (v) h.set(k, v);
    h.set("X-Pdf-Cache", "hit");
    h.set("Access-Control-Expose-Headers", "X-Pdf-Cache");
    return new Response(hit.body, { status: 200, headers: h });
  }
  qs.set("noprint", "1");
  const base = (env.ALLOWED_ORIGIN || "").split(",")[0].trim();
  const target = base + "/PETRASGROUP-TMS/print.html?" + qs.toString();
  const jwt = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  let browser;
  try {
    browser = await getBrowserSession(env);
    const page = await browser.newPage();
    try {
      await page.evaluateOnNewDocument((t) => { localStorage.setItem("tms_jwt", t); }, jwt);
      await page.goto(target, { waitUntil: "networkidle0", timeout: 25e3 });
      await page.waitForSelector(".p-doc", { timeout: 15e3 });
      const txt = await page.evaluate(() => (window._waArr || []).join("\n\n\u2014\u2014\u2014\u2014\u2014\u2014\u2014\u2014\n\n"));
      const pdf = await page.pdf({
        format: "A4",
        printBackground: true,
        margin: { top: "10mm", bottom: "10mm", left: "8mm", right: "8mm" }
      });
      const cc = "public, max-age=60";
      ctx.waitUntil(cache.put(new Request(keyBase + "&format=text"),
        new Response(txt, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": cc } })));
      ctx.waitUntil(cache.put(new Request(keyBase),
        new Response(pdf, { headers: { "Content-Type": "application/pdf", "Cache-Control": cc } })));
      return new Response(wantText ? txt : pdf, { status: 200, headers: {
        ...corsHeaders(origin, env),
        "Content-Type": wantText ? "text/plain; charset=utf-8" : "application/pdf",
        "Content-Disposition": wantText ? "inline" : 'inline; filename="petras-doc.pdf"',
        "X-Pdf-Cache": "miss",
        "Access-Control-Expose-Headers": "X-Pdf-Cache"
      } });
    } finally {
      // ΣΥΓΧΡΟΝΟ release (εύρημα δοκιμής 10-στη-σειρά): με waitUntil, το
      // επόμενο σειριακό αίτημα έβρισκε τη σύνοδο ακόμη πιασμένη
      // (connectionId) → launch → 429. Τα ~100-300ms του close/disconnect
      // πριν την απάντηση είναι το αντίτιμο για το να βρει ο επόμενος τη
      // σύνοδο ΕΛΕΥΘΕΡΗ. Ποτέ close() στον browser — μόνο disconnect.
      try { await page.close(); } catch (e) {}
      try { browser.disconnect(); } catch (e) {}
    }
  } catch (e) {
    console.error("PRINT PDF", e.message);
    try { if (browser) browser.disconnect(); } catch (_) {}
    return jsonError("PDF render failed: " + e.message, 502, origin, env);
  }
}
__name(handlePrintPdf, "handlePrintPdf");

// src/routes/presence.js — live presence on Weekly International v4 (§g.2).
// «Who else is on this board, and what do they have open» — an indication,
// never a lock (owner 10/10, option A). The table and presence_beat() are SQL
// 068; until 068 runs, the RPC fails and the client is told 503 (paused), never
// a 200 with an empty list that would read as «nobody else is here».
//
// An explicit list, no wildcard, and NOT part of PERMISSIONS: presence is not
// a table permission, so a future role is born without it (principle 5).
var PRESENCE_ROLES = ["owner", "management", "accountant", "dispatcher", "warehouse"];
// The ONLY action strings a colleague's browser will ever render. The same
// list as the SQL CHECK of 068 (a Worker test compares the two): nothing
// free-text is stored, so nothing free-text can be painted (no XSS path).
var PRESENCE_ACTIONS = ["view", "menu", "assign", "date:Loading DateTime", "date:Delivery DateTime", "date:VS CD Date"];
var PRESENCE_PARTS = ["truck", "export", "import"];
var PRESENCE_BODY_KEYS = ["board", "week", "tab", "record", "part", "action", "ttl_ms", "leave", "changes_since"];
var PRESENCE_TAB_RE = /^[a-z0-9]{8,16}$/;
var PRESENCE_RECORD_RE = /^rec[A-Za-z0-9]{6,30}$/;
var PRESENCE_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;
// Per-isolate pacing guard. The client already paces at ≥ 2.5 s, so this
// only catches a misbehaving tab. The wait travels in the JSON body because
// Retry-After is not readable cross-origin (corsHeaders exposes no headers),
// and adding Access-Control-Expose-Headers would change every response of
// the app for one feature.
var PRESENCE_MIN_GAP_MS = 2e3;
var PRESENCE_RETRY_AFTER_MS = 2500;
var PRESENCE_TTL_MAX_MS = 6e5;
var PRESENCE_NEXT_MIN_MS = 2500;
var PRESENCE_NEXT_DEFAULT_MS = 5e3;
var _presenceLastBeat = /* @__PURE__ */ new Map();
// next_ms comes from the PRESENCE_MS plain var, so the owner can slow every
// open tab (10 s, 30 s) without a Pages deploy (request budget, §g.5). The
// var is declared in wrangler.toml [vars]: a dashboard-only value is erased by
// the next deploy. Never below 2.5 s; an unreadable value → default.
function presenceNextMs(env) {
  const raw = env.PRESENCE_MS;
  if (raw === void 0 || raw === null || raw === "") return PRESENCE_NEXT_DEFAULT_MS;
  const n = Number(raw);
  if (!Number.isInteger(n)) {
    console.warn("PRESENCE_MS is not an integer, using the default", String(raw).slice(0, 20));
    return PRESENCE_NEXT_DEFAULT_MS;
  }
  return Math.max(PRESENCE_NEXT_MIN_MS, n);
}
__name(presenceNextMs, "presenceNextMs");
// Returns an error string, or null when the body is valid. A leave (pagehide)
// needs only the tab; a beat needs board, week, tab and ttl_ms.
function presenceBodyError(b) {
  if (!b || typeof b !== "object" || Array.isArray(b)) return "body must be an object";
  for (const k of Object.keys(b)) if (!PRESENCE_BODY_KEYS.includes(k)) return `unknown key «${k}»`;
  if (b.leave !== void 0 && typeof b.leave !== "boolean") return "leave must be boolean";
  const leave = b.leave === true;
  if (typeof b.tab !== "string" || !PRESENCE_TAB_RE.test(b.tab)) return "bad tab";
  if (!leave || b.board !== void 0) {
    if (b.board !== "weekly_intl") return "bad board";
  }
  if (!leave || b.week !== void 0 && b.week !== null) {
    if (!Number.isInteger(b.week) || b.week < 1 || b.week > 53) return "bad week";
  }
  if (b.record !== void 0 && b.record !== null && (typeof b.record !== "string" || !PRESENCE_RECORD_RE.test(b.record))) return "bad record";
  if (b.part !== void 0 && b.part !== null && !PRESENCE_PARTS.includes(b.part)) return "bad part";
  if (b.action !== void 0 && b.action !== null && !PRESENCE_ACTIONS.includes(b.action)) return "bad action";
  if (!leave || b.ttl_ms !== void 0) {
    if (!Number.isInteger(b.ttl_ms) || b.ttl_ms <= 0 || b.ttl_ms > PRESENCE_TTL_MAX_MS) return "bad ttl_ms";
  }
  if (b.changes_since !== void 0 && b.changes_since !== null) {
    if (typeof b.changes_since !== "string" || !PRESENCE_ISO_RE.test(b.changes_since) || !Number.isFinite(Date.parse(b.changes_since))) return "bad changes_since";
  }
  return null;
}
__name(presenceBodyError, "presenceBodyError");
async function handlePresence(request, origin, env) {
  // The owner's lever first, before any DB call: every open tab stops beating
  // for the session at its next beat (410 {stop:true}).
  if (env.PRESENCE_OFF === "1") return jsonOk({ stop: true }, origin, env, 410);
  const caller = await getCaller(request, env);
  if (!caller) return jsonError("Unauthorized", 401, origin, env);
  if (!PRESENCE_ROLES.includes(caller.role)) return jsonError("Forbidden", 403, origin, env);
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400, origin, env);
  }
  const bad = presenceBodyError(body);
  if (bad) return jsonError(`Invalid presence: ${bad}`, 400, origin, env);
  const leave = body.leave === true;
  // A leave is one request per tab lifetime (pagehide), right after a beat:
  // refusing it would keep the row on screen until its TTL.
  const key = `${caller.sub}|${body.tab}`;
  const nowMs = Date.now();
  if (!leave) {
    const last = _presenceLastBeat.get(key);
    if (last !== void 0 && nowMs - last < PRESENCE_MIN_GAP_MS) {
      return jsonOk({ error: "too fast", retry_after_ms: PRESENCE_RETRY_AFTER_MS }, origin, env, 429);
    }
    _presenceLastBeat.set(key, nowMs);
    if (_presenceLastBeat.size > 500) {
      for (const [k, t] of _presenceLastBeat) if (nowMs - t > 6e4) _presenceLastBeat.delete(k);
    }
  }
  const nextMs = presenceNextMs(env);
  let out;
  try {
    // Name, sub and role come ONLY from the JWT, never from the body.
    out = await dbRpc(env, "presence_beat", {
      p_sub: caller.sub,
      p_tab: body.tab,
      p_name: caller.name || caller.sub,
      p_role: caller.role,
      p_board: "weekly_intl",
      p_week: body.week ?? null,
      p_record: body.record ?? null,
      p_part: body.part ?? null,
      p_action: body.action ?? null,
      p_ttl_ms: body.ttl_ms ?? null,
      p_leave: leave,
      p_changes_since: body.changes_since ?? null,
      // Names of colleagues follow today's /audit access (owner, management);
      // every other role gets counts only.
      p_names: AUDIT_READERS.includes(caller.role)
    });
  } catch (e) {
    console.error("PRESENCE rpc failed", e.message);
    return jsonError("presence unavailable", 503, origin, env);
  }
  // An answer without the list is not «nobody here»: say it is unavailable.
  if (!out || typeof out !== "object" || !Array.isArray(out.others)) {
    console.error("PRESENCE rpc answered without others", String(JSON.stringify(out)).slice(0, 200));
    return jsonError("presence unavailable", 503, origin, env);
  }
  return jsonOk({ others: out.others, changes: out.changes ?? null, now: new Date(nowMs).toISOString(), next_ms: nextMs }, origin, env);
}
__name(handlePresence, "handlePresence");
// src/routes/changes.js — POST /changes: «did someone else change something since this tab last looked» (T188, ValueDriven 26/11).
// The owner (call 9/11): another user does not see a new or changed order until they refresh. The browser asks every
// 30 s while the tab is visible (core/fresh-on-return.js) and draws its page again when a table that page shows was
// changed by SOMEONE ELSE. Only table names and counts travel: no record, no value, no name, so every role may ask
// (the same five as presence, an explicit list, not PERMISSIONS: a future role is born without it, principle 5).
// The cursor is audit_log.id (one index, no clock), and one answer covers at most CHANGES_MAX_ROWS rows: `more` says
// the tab should ask again at once. Rows that are not a person's (triggers, migrations, cron, role 'system') follow a
// person's change or none, and the caller's own saves never count (same rule as presence, 068 §4). Known limit: a row
// committed after a later id was already read is not seen; the next return to the tab re-reads the page anyway.
// The owner's lever: CHANGES_OFF = "1" in wrangler.toml [vars] → 410 {stop:true}, every tab stops asking.
// POST with {since} in the body, not GET ?since=: one constant URL, so the browser's CORS preflight is cached (Max-Age)
// instead of one OPTIONS per ask, which would double the requests (review 26/11).
var CHANGES_ROLES = ["owner", "management", "accountant", "dispatcher", "warehouse"];
var CHANGES_MAX_ROWS = 500;
async function handleChanges(request, origin, env) {
  if (env.CHANGES_OFF === "1") return jsonOk({ stop: true }, origin, env, 410);
  const caller = await getCaller(request, env);
  if (!caller) return jsonError("Unauthorized", 401, origin, env);
  if (!CHANGES_ROLES.includes(caller.role)) return jsonError("Forbidden", 403, origin, env);
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400, origin, env);
  }
  if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((k) => k !== "since")) {
    return jsonError("Invalid request: body must be {since}", 400, origin, env);
  }
  const since = body.since === void 0 ? null : body.since;
  if (since !== null && !(Number.isSafeInteger(since) && since >= 0)) return jsonError("Invalid request: bad since", 400, origin, env);
  try {
    if (since === null) {
      // the first ask of a tab: where the log is now, nothing to report yet
      const { rows: top } = await dbSelectRaw(env, "audit_log", new URLSearchParams({ select: "id", order: "id.desc", limit: "1" }));
      return jsonOk({ latest: top.length ? Number(top[0].id) : 0, tables: {}, n: 0, more: false }, origin, env);
    }
    const p = new URLSearchParams({ select: "id,table_name,actor,role", id: `gt.${since}`, order: "id.asc", limit: String(CHANGES_MAX_ROWS + 1) });
    const { rows } = await dbSelectRaw(env, "audit_log", p);
    if (!Array.isArray(rows)) throw new Error("audit_log answer is not a list");
    const more = rows.length > CHANGES_MAX_ROWS;
    const seen = more ? rows.slice(0, CHANGES_MAX_ROWS) : rows;
    const tables = {};
    let n = 0;
    for (const r of seen) {
      const actor = typeof r.actor === "string" ? r.actor : "";
      if (actor === caller.sub || !CHANGES_ROLES.includes(r.role) || actor.startsWith("trigger:") || actor.startsWith("migration:")) continue;
      tables[r.table_name] = (tables[r.table_name] || 0) + 1;
      n++;
    }
    const latest = seen.length ? Number(seen[seen.length - 1].id) : Number(since);
    return jsonOk({ latest, tables, n, more }, origin, env);
  } catch (e) {
    // unknown is never «nothing changed» (principle 1): the tab keeps its page and asks again later
    console.error("CHANGES read failed", e.message);
    return jsonError("changes unavailable", 503, origin, env);
  }
}
__name(handleChanges, "handleChanges");
var FACADE_PATH = /^\/v0\/[^/]+\/([^/]+)(?:\/([^/]+))?\/?$/;
var ORDERS_TABLE_ID = "tblgHlNmLBH3JTdIM";
var index_default = {
  // ctx was never declared here — the runtime always passes it. It carries
  // waitUntil, which the unknown-field logger needs so its RPC survives the
  // response without ever blocking it.
  async fetch(request, env, ctx) {
    const origin = request.headers.get("Origin") || "";
    const cors = corsHeaders(origin, env);
    const url = new URL(request.url);
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }
    const allowlist = (env.ALLOWED_ORIGIN || "").split(",").map((s) => s.trim());
    if (origin && !allowlist.includes(origin)) {
      return jsonError("Origin not allowed", 403, origin, env);
    }
    if (url.pathname === "/health" && request.method === "GET") {
      return new Response(JSON.stringify({ status: "ok", ts: Date.now() }), {
        status: 200,
        headers: { ...cors, "Content-Type": "application/json" }
      });
    }
    if (url.pathname === "/auth/login" && request.method === "POST") {
      return handleLogin(request, origin, env);
    }
    if (url.pathname === "/audit" && request.method === "GET") {
      return handleAuditGet(request, origin, env);
    }
    if (url.pathname === "/app-errors") {
      if (request.method === "POST") return handleAppErrorPost(request, origin, env);
      if (request.method === "GET") return handleAppErrorsGet(request, origin, env);
    }
    if (url.pathname === "/v1/ai/messages" && request.method === "POST") {
      return handleAiMessages(request, origin, env);
    }
    if (url.pathname === "/api/locations") {
      if (request.method === "GET") return handleGetLocations(request, origin, env);
      if (request.method === "POST") return handleCreateLocation(request, origin, env);
    }
    if (url.pathname === "/print/pdf" && request.method === "GET") {
      return handlePrintPdf(request, url, origin, env, ctx);
    }
    if (url.pathname.startsWith("/costs/")) {
      return handleCosts(request, url, origin, env);
    }
    if (url.pathname.startsWith("/plan/")) {
      return handlePlan(request, url, origin, env);
    }
    if (url.pathname.startsWith("/pallets/")) {
      return handlePallets(request, url, origin, env);
    }
    if (url.pathname.startsWith("/docs/")) {
      return handleDocs(request, url, origin, env);
    }
    if (url.pathname === "/performance/delivery" && request.method === "GET") {
      return handlePerformance(request, url, origin, env);
    }
    if (url.pathname === "/presence" && request.method === "POST") {
      return handlePresence(request, origin, env);
    }
    if (url.pathname === "/changes" && request.method === "POST") {
      return handleChanges(request, origin, env);
    }
    const facadeMatch = url.pathname.match(FACADE_PATH);
    if (facadeMatch) {
      const tableId = facadeMatch[1];
      const recId = facadeMatch[2] || null;
      if (!recId) {
        if (request.method === "GET") return handleFacadeGet(request, tableId, origin, env, ctx);
        if (request.method === "POST") return handleFacadeCreate(request, tableId, origin, env, ctx);
        if (request.method === "PATCH") return handleFacadeBatchUpdate(request, tableId, origin, env, ctx);
      } else {
        if (request.method === "GET") return handleFacadeGetOne(request, tableId, recId, origin, env);
        if (request.method === "PATCH") return handleFacadeUpdate(request, tableId, recId, origin, env, ctx);
        if (request.method === "DELETE") {
          if (tableId === ORDERS_TABLE_ID) return handleOrderCascadeDelete(request, tableId, recId, origin, env);
          return handleFacadeDelete(request, tableId, recId, origin, env);
        }
      }
    }
    return jsonError("Not found", 404, origin, env);
  }
};
export {
  index_default as default
};
//# sourceMappingURL=index.js.map