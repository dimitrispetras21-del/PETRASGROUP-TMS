// Pure helpers of the nightly odometer sync. No network, no clock: everything is passed in, so node --test proves it.
// Metres stay metres here: the conversion to km and every rule (mapping, day, decrease, run status) live in the
// database function geotab_odometer_ingest (principle 4: the rule as low as it holds).

export function activeDevices(devices, nowIso) {
  // Geotab keeps archived devices with activeTo in the past; they have no fresh odometer and are not trucks any more
  return (devices || []).filter((d) => !d.activeTo || d.activeTo > nowIso);
}

export function latestStatus(list) {
  let best = null;
  for (const s of list || []) if (!best || s.dateTime > best.dateTime) best = s;
  return best ? { data: best.data, dateTime: best.dateTime } : null;
}

export function buildPayload({ startedAt, devices = [], results = [], error = null }) {
  // a results array out of step with devices would put one truck's km on another: refuse loudly (principle 1)
  if (devices.length !== results.length) throw new Error(`buildPayload: ${devices.length} devices but ${results.length} results`);
  return {
    started_at: startedAt,
    devices: devices.map((d, i) => {
      const s = latestStatus(results[i]);
      return {
        device_id: d.id,
        name: d.name ?? null,
        plate: d.licensePlate || null,
        vin: d.vehicleIdentificationNumber || null,
        odometer_m: s && Number.isFinite(s.data) ? s.data : null,
        read_at: s ? s.dateTime : null,
      };
    }),
    error,
  };
}

// Greek capitals that look like Latin ones (the TR-2 homoglyph issue), and O → 0 because the Geotab name of
// CB 0142 HO is typed «CB0142H0». Used only to build the one-off mapping seed, never at night.
const HOMO = { 'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I', 'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P', 'Τ': 'T', 'Υ': 'Y', 'Χ': 'X' };
export function normalizePlate(s) {
  return String(s || '').toUpperCase().replace(/[\s\-.]/g, '').replace(/./g, (c) => HOMO[c] || c).replace(/O/g, '0');
}
