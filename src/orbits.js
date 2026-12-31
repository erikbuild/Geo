'use strict';

const Orbits = (() => {
  const S = typeof SGP4 !== 'undefined' ? SGP4 : require('../assets/vendor/sgp4.js');
  const rad = Math.PI / 180;
  const hour = 3600000,
    day = 24 * hour;
  const maxAge = 7 * day;
  const feed = 'https://celestrak.org/NORAD/elements/gp.php?GROUP=amateur&FORMAT=csv';

  // NORAD numbers stay stable when a satellite is renamed. Frequencies are
  // nominal receive frequencies from AMSAT, independent of operating status.
  const list = [
    [25544, 'ISS', 'International Space Station', 'FM', '437.800'],
    [27607, 'SO-50', 'SaudiSat-1C', 'FM', '436.795'],
    [43017, 'AO-91', 'RadFxSat / Fox-1B', 'FM', '145.960'],
    [44909, 'RS-44', 'DOSAAF-85', 'Linear', '435.610–435.670'],
    [7530, 'AO-7', 'AMSAT-OSCAR 7', 'Linear', '29.400–29.500 / 145.925–145.975'],
    [43700, 'QO-100', 'Es’hail-2', 'GEO', '10489.500–10490.000'],
    [61781, 'AO-123', 'ASRTU-1', 'FM', '435.400'],
    [39444, 'AO-73', 'FUNcube-1', 'Linear', '145.950–145.970'],
    [24278, 'FO-29', 'JAS-2', 'Linear', '435.800–435.900'],
    [43803, 'JO-97', 'JY1Sat', 'Linear', '145.855–145.875'],
    [43678, 'PO-101', 'Diwata-2', 'FM', '145.900'],
    [40908, 'CAS-3H', 'LilacSat-2', 'FM', '437.200'],
  ].map(([id, name, alias, mode, downlink]) => ({ id, name, alias, mode, downlink }));

  const fields = [
    'NORAD_CAT_ID',
    'MEAN_MOTION',
    'ECCENTRICITY',
    'INCLINATION',
    'RA_OF_ASC_NODE',
    'ARG_OF_PERICENTER',
    'MEAN_ANOMALY',
    'BSTAR',
    'MEAN_MOTION_DOT',
    'MEAN_MOTION_DDOT',
  ];

  function record(row, includeOther = false) {
    if (!row || !fields.every((k) => Number.isFinite(row[k]))) return null;
    let sat = list.find((s) => s.id === row.NORAD_CAT_ID);
    // Hams.at can announce spacecraft outside the hand-picked map list.
    // Keep those elements for previews without enabling new markers by default.
    if (!sat && includeOther === true && Number.isSafeInteger(row.NORAD_CAT_ID) && row.NORAD_CAT_ID > 0)
      sat = { id: row.NORAD_CAT_ID, name: 'NORAD ' + row.NORAD_CAT_ID, mode: row.MEAN_MOTION < 2 ? 'GEO' : '' };
    if (!sat || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z?$/.test(row.EPOCH)) return null;
    const epoch = Date.parse(row.EPOCH.endsWith('Z') ? row.EPOCH : row.EPOCH + 'Z');
    const motion = row.MEAN_MOTION;
    if (
      !Number.isFinite(epoch) ||
      row.INCLINATION < 0 ||
      row.INCLINATION > 180 ||
      row.ECCENTRICITY < 0 ||
      row.ECCENTRICITY >= 1 ||
      (sat.mode === 'GEO' ? motion < 0.95 || motion > 1.05 : motion < 11 || motion > 17)
    )
      return null;
    const orbit = { ...sat, epoch, elements: row, rec: S.json2satrec(row) };
    return position(orbit, epoch) ? orbit : null;
  }

  function parseCSV(csv, includeOther = false) {
    const [header, ...lines] = csv.trim().split(/\r?\n/);
    const columns = header.split(',');
    const indices = ['EPOCH', ...fields].map((k) => columns.indexOf(k));
    if (indices.includes(-1)) return [];
    const records = [];
    for (const line of lines) {
      // Only an object name can contain a quoted comma in this feed.
      const cells = line.replace(/^"(?:[^"]|"")*"/, '').split(',');
      if (cells.length !== columns.length || indices.some((i) => !cells[i]?.trim())) continue;
      const data = { EPOCH: cells[indices[0]] };
      fields.forEach((k, i) => {
        data[k] = Number(cells[indices[i + 1]]);
      });
      const orbit = record(data, includeOther);
      if (orbit) records.push(orbit);
    }
    return records;
  }

  // SGP4 returns a TEME position in km. Use the same rotation angle for
  // both the geodetic subpoint and the observer's Earth-fixed look angles.
  function position(orbit, ms, home) {
    if (!orbit || !Number.isFinite(ms) || Math.abs(ms - orbit.epoch) > maxAge) return null;
    const time = new Date(ms);
    const vector = S.propagate(orbit.rec, time);
    if (!vector) return null;
    const gmst = S.gstime(time);
    const subpoint = S.eciToGeodetic(vector.position, gmst);
    const p = {
      id: orbit.id,
      name: orbit.name,
      lat: subpoint.latitude / rad,
      lon: subpoint.longitude / rad,
      altitude: subpoint.height,
    };
    if (![p.lat, p.lon, p.altitude].every(Number.isFinite) || p.altitude < 80 || p.altitude > 40000)
      return null;
    if (home) {
      const observer = { latitude: home.lat * rad, longitude: home.lon * rad, height: 0 };
      const look = S.ecfToLookAngles(observer, S.eciToEcf(vector.position, gmst));
      p.azimuth = look.azimuth / rad;
      p.elevation = look.elevation / rad;
      p.range = look.rangeSat;
    }
    return p;
  }

  function crossing(elevation, below, above) {
    while (Math.abs(above - below) > 500) {
      const middle = (above + below) / 2;
      if (elevation(middle) >= 0) above = middle;
      else below = middle;
    }
    return Math.round((below + above) / 2);
  }

  // A pass is a continuous interval above the station's geometric horizon.
  // Bracket crossings on a 30s grid, then refine both times to within a second.
  function nextPass(orbit, ms, home) {
    if (!orbit || orbit.mode === 'GEO') return null;
    const elevation = (t) => position(orbit, t, home)?.elevation;
    const end = Math.min(ms + day, orbit.epoch + maxAge);
    let time = ms;
    const initial = elevation(ms);
    if (initial == null) return null;
    if (initial >= 0) {
      // Search backwards for the rise if this pass is already in progress.
      while (time > ms - hour && elevation(time) >= 0) time -= 30000;
      if (elevation(time) == null || elevation(time) >= 0) return null;
    }
    while (time < end && elevation(time) < 0) time += 30000;
    if (time > end || !(elevation(time) >= 0)) return null;
    const rise = crossing(elevation, time - 30000, time);
    while (time < rise + hour && elevation(time) >= 0) time += 30000;
    if (elevation(time) == null || elevation(time) >= 0) return null;
    const set = crossing(elevation, time, time - 30000);
    const peak = maximum(elevation, rise, set);
    return { rise, peak, set, max: elevation(peak) };
  }

  function maximum(elevation, a, b) {
    while (b - a > 500) {
      const d = (b - a) / 3;
      if (elevation(a + d) > elevation(b - d)) b -= d;
      else a += d;
    }
    return Math.round((a + b) / 2);
  }

  // Intersect an operator's scheduled pass with the home horizon. A local
  // maximum may fall outside the alert, so include both endpoints as candidates.
  function overlap(orbit, start, end, home) {
    if (!(end > start) || !position(orbit, start) || !position(orbit, end)) return null;
    const elevation = (t) => position(orbit, t, home)?.elevation;
    const first = elevation(start), last = elevation(end);
    let peak = maximum(elevation, start, end);
    if (first > elevation(peak)) peak = start;
    if (last > elevation(peak)) peak = end;
    const max = elevation(peak);
    if (!(max >= 0)) return null;
    const rise = first >= 0 ? start : crossing(elevation, start, peak);
    const set = last >= 0 ? end : crossing(elevation, end, peak);
    return { rise, set, peak, max };
  }

  function track(orbit, ms) {
    if (!orbit || orbit.mode === 'GEO') return [];
    const points = [];
    for (let i = 0; i <= 180; i++) {
      const p = position(orbit, ms + i * 15000);
      if (!p) break;
      points.push(p);
    }
    return points;
  }

  // Spherical horizon radius. This estimates line of sight and does not
  // include directional antenna patterns, terrain or transmitter state.
  function footprint(p, fraction) {
    const theta = 2 * Math.PI * fraction;
    const rho = Math.acos(6371 / (6371 + p.altitude));
    const phi = p.lat * rad;
    const latitude = Math.asin(
      Math.sin(phi) * Math.cos(rho) + Math.cos(phi) * Math.sin(rho) * Math.cos(theta)
    );
    const delta = Math.atan2(
      Math.sin(theta) * Math.sin(rho) * Math.cos(phi),
      Math.cos(rho) - Math.sin(phi) * Math.sin(latitude)
    );
    return { lat: latitude / rad, lon: p.lon + delta / rad };
  }

  const cacheKey = 'geoline.orbits.v1';
  class Catalog {
    constructor(seed) {
      this.orbits = new Map();
      this.checked = seed.checked;
      this.attempt = 0;
      this.merge(seed.rows.map(record));
      this.readCache(Date.now());
    }

    readCache(now) {
      try {
        const last = Number(localStorage.getItem(cacheKey + '.attempt'));
        if (last <= now && last > this.attempt) this.attempt = last;
        const saved = JSON.parse(localStorage.getItem(cacheKey));
        if (saved?.checked > this.checked && saved.checked <= now && Array.isArray(saved.rows)) {
          if (this.merge(saved.rows.map((row) => record(row, true)))) {
            this.checked = saved.checked;
            this.failed = false;
          }
        }
      } catch {
        /* Always retain the bundled orbits when storage is unavailable. */
      }
    }

    merge(records) {
      let accepted = 0;
      for (const item of records) {
        if (!item || item.epoch < (this.orbits.get(item.id)?.epoch ?? 0)) continue;
        this.orbits.set(item.id, item);
        accepted++;
      }
      return accepted;
    }

    async refresh(now = Date.now()) {
      // Use real time for cache expiry, even while the map is simulating another date.
      if (this.loading || now - this.checked < 6 * hour) return false;
      // Reuse a refresh from another open clock and respect the feed's two-hour interval.
      const previous = this.checked;
      this.readCache(now);
      if (now - this.checked < 6 * hour || now - this.attempt < 2 * hour) return this.checked !== previous;
      this.attempt = now;
      try {
        localStorage.setItem(cacheKey + '.attempt', String(now));
      } catch {
        /* Memory only */
      }
      this.loading = true;
      try {
        const response = await fetch(feed, {
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
          signal: AbortSignal.timeout(15000),
        });
        if (!response.ok) throw Error('Orbit feed unavailable');
        const records = parseCSV(await response.text(), true).filter(
          (r) => r.epoch <= now + day && r.epoch >= now - maxAge
        );
        if (!this.merge(records)) throw Error('No usable elements');
        this.checked = now;
        this.failed = false;
        const rows = Array.from(this.orbits.values(), (s) => s.elements);
        try {
          localStorage.setItem(cacheKey, JSON.stringify({ checked: now, rows }));
        } catch {
          /* Memory only */
        }
      } catch {
        this.failed = true;
      } finally {
        this.loading = false;
      }
      return true;
    }
  }

  return { list, feed, maxAge, parseCSV, Catalog, position, nextPass, overlap, track, footprint };
})();
if (typeof module !== 'undefined') module.exports = Orbits;
