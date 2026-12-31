'use strict';

// The public Hams.at feed describes operating plans. Only the local observer
// and current orbital elements can tell us when we share the pass.
const Activations = (() => {
  const source = 'https://hams.at/api/alerts';
  const interval = 15 * 60000;
  const maxAge = 24 * 3600000;
  const text = (v, length) => typeof v === 'string' ? v.trim().slice(0, length) : '';
  const grid = /^[A-R]{2}\d{2}([A-X]{2})?$/i;
  const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
  const timestamp = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(s)
    ? Date.parse(s) : NaN;
  const time = (ms) => new Date(ms).toISOString().slice(11, 16);
  const date = (ms) => new Date(ms).toLocaleDateString('en-GB', {
    timeZone: 'UTC', day: 'numeric', month: 'short',
  });
  const range = (a, b) => date(a) + ' · ' + time(a) + '–' +
    (date(a) === date(b) ? '' : date(b) + ' ') + time(b) + ' UTC';

  // Keep only public display fields. Never use an API-supplied URL as a link,
  // nor anonymous is_workable / match_percent as a local prediction.
  function snapshot(payload, checked) {
    if (!Array.isArray(payload?.data) || !Number.isFinite(checked) || checked <= 0)
      throw Error('Invalid Hams.at response');
    const seen = new Set();
    const data = [];
    for (const row of payload.data) {
      const id = row?.id;
      const number = row?.satellite?.number;
      const name = text(row?.satellite?.name, 44);
      const call = text(row?.callsign, 32);
      const start = timestamp(row?.aos_at), end = timestamp(row?.los_at);
      if (typeof id !== 'string' || !uuid.test(id) || seen.has(id) ||
          !Number.isSafeInteger(number) || number < 1 || !name || !call ||
          !(start < end) || !Array.isArray(row.grids)) continue;
      const grids = [...new Set(row.grids.filter((g) => typeof g === 'string' && grid.test(g))
        .map((g) => g.toUpperCase()))].slice(0, 4);
      if (!grids.length) continue;
      seen.add(id);
      data.push({
        id, satellite: { name, number }, callsign: call, grids,
        aos_at: new Date(start).toISOString(), los_at: new Date(end).toISOString(),
        mode: text(row.mode, 18), comment: text(row.comment, 100),
        mhz: Number.isFinite(row.mhz) && row.mhz > 0 ? row.mhz : null,
        mhz_direction: ['up', 'down'].includes(row.mhz_direction) ? row.mhz_direction : null,
      });
    }
    if (payload.data.length && !data.length) throw Error('No valid Hams.at alerts');
    data.sort((a, b) => a.aos_at.localeCompare(b.aos_at));
    return { checked, data };
  }

  function describe(row, orbit, home) {
    const G = typeof GeoLine !== 'undefined' ? GeoLine : require('./geoline.js');
    const O = typeof Orbits !== 'undefined' ? Orbits : require('./orbits.js');
    const start = Date.parse(row.aos_at), end = Date.parse(row.los_at);
    const known = orbit && O.position(orbit, start) && O.position(orbit, end);
    const overlap = known ? O.overlap(orbit, start, end, home) : null;
    const when = known ? overlap?.peak ?? Math.round((start + end) / 2) : null;
    const direction = { up: ' uplink', down: ' downlink' }[row.mhz_direction] || '';
    const mhz = row.mhz?.toLocaleString('en-US', {
      minimumFractionDigits: 3, maximumFractionDigits: 6, useGrouping: false,
    });
    const radio = [row.mode, mhz && mhz + ' MHz' + direction].filter(Boolean).join(' · ');
    return {
      id: row.id, call: row.callsign, satellite: row.satellite.name, number: row.satellite.number,
      grids: row.grids.join(' / '), start, end, schedule: range(start, end), radio,
      comment: row.comment, url: 'https://hams.at/alerts/' + row.id,
      sites: row.grids.map((g) => ({ ...G.locator(g), name: row.callsign + ' · ' + g })),
      preview: when, previewTime: when == null ? '' : time(when) + ' UTC',
      overlap,
      visibility: overlap
        ? time(overlap.rise) + '–' + time(overlap.set) + ' UTC · ' + overlap.max.toFixed(1) + '° max'
        : known ? 'Below your horizon' : 'Orbit unavailable for this pass',
    };
  }

  class Schedule {
    constructor() {
      this.saved = { checked: 0, data: [] };
      this.results = new Map();
    }

    ingest(payload, now = Date.now()) {
      const checked = payload?.checked ?? now;
      if (checked > now + 60000 || now - checked > maxAge || checked < this.saved.checked)
        throw Error('Stale Hams.at feed');
      this.saved = snapshot(payload, checked);
      this.results.clear();
      return this.saved;
    }

    upcoming(catalog, home, now = Date.now()) {
      if (now - this.saved.checked > maxAge) return [];
      const out = [];
      for (const row of this.saved.data) {
        if (Date.parse(row.los_at) <= now) continue;
        const orbit = catalog.orbits.get(row.satellite.number);
        let hit = this.results.get(row.id);
        if (!hit || hit.orbit !== orbit || hit.lat !== home.lat || hit.lon !== home.lon) {
          hit = { lat: home.lat, lon: home.lon, orbit, value: describe(row, orbit, home) };
          this.results.set(row.id, hit);
        }
        out.push(hit.value);
      }
      return out;
    }
  }
  return { source, interval, maxAge, snapshot, Schedule };
})();
if (typeof module !== 'undefined') module.exports = Activations;
