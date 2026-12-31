/* Shared calculations. Coordinates are always in degrees, positive north and east. */
'use strict';
const GeoLine = (() => {
  const A = typeof Astronomy !== 'undefined' ? Astronomy : require('../assets/vendor/astronomy.js');
  const lookup = typeof tzlookup !== 'undefined' ? tzlookup : require('../assets/vendor/timezone.js');
  const rad = Math.PI / 180;
  const hour = 3_600_000,
    day = 24 * hour,
    radius = 6371.0088;
  const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
  const mod = (x, n) => ((x % n) + n) % n;
  const wrap = (lon) => mod(lon + 180, 360) - 180;
  const pad = (n) => String(n).padStart(2, '0');
  const iso = (ms) => new Date(ms).toISOString();
  const coord = (v, pos, neg) => Math.abs(v).toFixed(2) + '°' + (v < 0 ? neg : pos);
  const coordinates = (p) => coord(p.lat, 'N', 'S') + '  ' + coord(p.lon, 'E', 'W');

  function sky(ms) {
    const t = A.MakeTime(new Date(ms));
    const sidereal = A.SiderealTime(t);
    const rotate = A.Rotation_EQJ_EQD(t);
    function overhead(body) {
      // Apparent geocentric equatorial vector in the true equator of date.
      const eq = A.EquatorFromVector(A.RotateVector(rotate, A.GeoVector(body, t, true)));
      return { lat: eq.dec, lon: wrap(15 * (eq.ra - sidereal)) };
    }
    return { sun: overhead('Sun'), moon: overhead('Moon'), phase: A.MoonPhase(t) };
  }

  function altitude(p, sun) {
    const a = p.lat * rad,
      b = sun.lat * rad;
    const sinAlt =
      Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos((p.lon - sun.lon) * rad);
    return Math.asin(clamp(sinAlt, -1, 1)) / rad;
  }

  // Each formatter is reused by the dials, selector and detail panel.
  const formats = new Map();
  function local(ms, zone) {
    if (!formats.has(zone)) {
      formats.set(
        zone,
        new Intl.DateTimeFormat('en-US', {
          timeZone: zone,
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          weekday: 'short',
          hourCycle: 'h23',
          hour: '2-digit',
          minute: '2-digit',
          timeZoneName: 'short',
        })
      );
    }
    const parts = {};
    for (const p of formats.get(zone).formatToParts(ms)) parts[p.type] = p.value;
    const date = [parts.year, parts.month, parts.day].join('-');
    const clock = parts.hour + ':' + parts.minute;
    const offset = Date.parse(date + 'T' + clock + 'Z') - Math.floor(ms / 60000) * 60000;
    return { date, clock, offset, weekday: parts.weekday, abbr: parts.timeZoneName.replace('GMT', 'UTC') };
  }

  function zoneAt(p) {
    const zone = lookup(p.lat, p.lon);
    try {
      local(0, zone);
      return zone;
    } catch {
      return 'UTC';
    }
  }

  function sunEvents(ms, p) {
    const { date, offset } = local(ms, p.zone);
    const midnight = Date.parse(date + 'T00:00Z');
    const start = midnight - local(midnight - offset, p.zone).offset;
    const observer = new A.Observer(p.lat, p.lon, 0);
    function find(direction) {
      const result = A.SearchRiseSet('Sun', observer, direction, new Date(start), 1.1);
      if (!result || local(result.date.getTime(), p.zone).date !== date) return null;
      return local(result.date.getTime() + 30000, p.zone).clock;
    }
    return { rise: find(1), set: find(-1) };
  }

  // Work in integer subsquares, 24 per square in each direction.
  function grid(p) {
    const x = clamp(Math.floor((p.lon + 180) * 12 + 1e-9), 0, 4319);
    const y = clamp(Math.floor((p.lat + 90) * 24 + 1e-9), 0, 4319);
    const letter = (n) => String.fromCharCode(65 + Math.floor(n / 240));
    const sub = (n) => String.fromCharCode(97 + (n % 24));
    return letter(x) + letter(y) + (Math.floor(x / 24) % 10) + (Math.floor(y / 24) % 10) + sub(x) + sub(y);
  }

  function locator(input) {
    const text = input.trim().toUpperCase();
    if (/^[A-R]{2}\d{2}([A-X]{2})?$/.test(text)) {
      const letter = (i) => text.charCodeAt(i) - 65;
      const sub = (i) => (text.length === 4 ? 0.5 : (letter(i) + 0.5) / 24);
      return {
        lon: -180 + letter(0) * 20 + 2 * (+text[2] + sub(4)),
        lat: -90 + letter(1) * 10 + +text[3] + sub(5),
      };
    }
    const match = text.match(/^([+-]?\d{1,2}(?:\.\d+)?)\s*[, ]\s*([+-]?\d{1,3}(?:\.\d+)?)$/);
    if (match && Math.abs(match[1]) <= 90 && Math.abs(match[2]) <= 180)
      return { lat: +match[1], lon: +match[2] };
    return null;
  }

  // NCDXF/IARU nominal schedule, in 10-second slots starting at 00:00 UTC.
  const beacons =
    '4U1UN FN30as,VE8AT CP38gh,W6WX CM97bd,KH6RS BL10ts,ZL6B RE78tw,VK6RBP OF87av,JA2IGY PM84jk,RR9O NO14kx,VR2B OL72bg,4S7B MJ96wv,ZS6DN KG33xi,5Z4B KI88kv,4X6TU KM72jb,OH2B KP20eh,CS3B IM12jt,LU4AA GF05tj,OA4B FH17mw,YV5B FK60nd'
      .split(',')
      .map((s) => {
        const [name, grid] = s.split(' ');
        return { name, ...locator(grid) };
      });
  const bands = ['14.100', '18.110', '21.150', '24.930', '28.200'];
  function beaconAt(ms, band) {
    const station = beacons[mod(Math.floor(ms / 10000) - band, beacons.length)];
    return { ...station, frequency: bands[band], remaining: 10 - mod(Math.floor(ms / 1000), 10) };
  }

  function path(from, to, long = false) {
    const a = from.lat * rad,
      b = to.lat * rad,
      d = (to.lon - from.lon) * rad;
    const x = Math.cos(a) * Math.sin(b) - Math.sin(a) * Math.cos(b) * Math.cos(d);
    const y = Math.sin(d) * Math.cos(b);
    const dot = Math.sin(a) * Math.sin(b) + Math.cos(a) * Math.cos(b) * Math.cos(d);
    const arc = Math.atan2(Math.hypot(x, y), dot);
    const angle = long ? 2 * Math.PI - arc : arc;
    const course = Math.atan2(y, x) + (long ? Math.PI : 0);
    const bearing = Math.hypot(x, y) < 1e-12 ? null : mod(course / rad, 360);
    function point(fraction) {
      const t = fraction * angle;
      const lat = Math.asin(
        clamp(Math.sin(a) * Math.cos(t) + Math.cos(a) * Math.sin(t) * Math.cos(course), -1, 1)
      );
      const lon = Math.atan2(
        Math.sin(course) * Math.sin(t) * Math.cos(a),
        Math.cos(t) - Math.sin(a) * Math.sin(lat)
      );
      return { lat: lat / rad, lon: wrap(from.lon + lon / rad) };
    }
    return { distance: angle * radius, bearing, point };
  }

  return {
    rad,
    hour,
    day,
    clamp,
    mod,
    wrap,
    pad,
    iso,
    coordinates,
    sky,
    altitude,
    local,
    zoneAt,
    sunEvents,
    grid,
    locator,
    bands,
    beaconAt,
    path,
  };
})();
if (typeof module !== 'undefined') module.exports = GeoLine;
