// MyGeotab JSON-RPC (https://<server>/apiv1). Errors carry the method name only, never the params: params hold the
// password and the session, and error text ends up in geotab_sync_runs.error and in Workers Logs.
import { activeDevices } from './payload.js';

export async function geotabCall(fetchFn, server, method, params) {
  const res = await fetchFn(`https://${server}/apiv1`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ method, params }),
  });
  if (!res.ok) throw new Error(`Geotab ${method}: HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`Geotab ${method}: ${body.error.message || body.error.name || 'error'}`);
  return body.result;
}

export async function authenticate(fetchFn, { database, userName, password }) {
  const r = await geotabCall(fetchFn, 'my.geotab.com', 'Authenticate', { database, userName, password });
  // Geotab answers with the server that holds the database; «ThisServer» means the one we asked
  const server = r.path && r.path !== 'ThisServer' ? r.path : 'my.geotab.com';
  return { server, credentials: r.credentials };
}

export async function readOdometers(fetchFn, session, diagnosticId, nowIso) {
  const all = await geotabCall(fetchFn, session.server, 'Get', { typeName: 'Device', credentials: session.credentials });
  const devices = activeDevices(all, nowIso);
  if (!devices.length) return { devices: [], results: [] };
  // fromDate = toDate = now returns the last known value of the diagnostic per device: one row, not a history
  const calls = devices.map((d) => ({
    method: 'Get',
    params: { typeName: 'StatusData', search: { deviceSearch: { id: d.id }, diagnosticSearch: { id: diagnosticId }, fromDate: nowIso, toDate: nowIso } },
  }));
  const results = await geotabCall(fetchFn, session.server, 'ExecuteMultiCall', { calls, credentials: session.credentials });
  return { devices, results };
}
