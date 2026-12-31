const { test } = require('node:test');
const assert = require('node:assert/strict');
const g = require('../src/geoline.js');

const ny = { lat: 40.71427, lon: -74.00597, zone: 'America/New_York' };
const tokyo = { lat: 35.6895, lon: 139.69171, zone: 'Asia/Tokyo' };
const at = (str) => Date.parse('2026-' + str + 'Z');
const near = (a, b, tolerance) => assert.ok(Math.abs(a - b) <= tolerance, a + ' differs from ' + b);

test('Beacon slots repeat every three minutes with a ten-second delay per band', () => {
  const start = at('06-21T00:00:00');
  assert.equal(g.beaconAt(start - 1, 0).name, 'YV5B');
  assert.equal(g.beaconAt(start - 1, 0).remaining, 1);
  assert.equal(g.beaconAt(start, 1).name, 'YV5B');
  for (const [band, frequency] of g.bands.entries()) {
    const ms = start + band * 10000;
    assert.equal(g.beaconAt(ms, band).name, '4U1UN');
    assert.equal(g.beaconAt(ms, band).frequency, frequency);
    assert.equal(g.beaconAt(ms, band).remaining, 10);
    assert.deepEqual(g.beaconAt(ms + 180000, band), g.beaconAt(ms, band));
  }
});

test('Maidenhead and grid-center round trips, including the poles and date line', () => {
  assert.equal(g.grid(ny), 'FN20xr');
  assert.equal(g.grid(tokyo), 'PM95uq');
  assert.equal(g.grid({ lat: 0, lon: 0 }), 'JJ00aa');
  assert.equal(g.grid({ lat: 90, lon: 180 }), 'RR99xx');
  assert.equal(g.grid({ lat: -90, lon: -180 }), 'AA00aa');
  for (const s of ['FN30as', 'OF87av', 'KG33xi', 'AA00aa', 'RR99xx']) assert.equal(g.grid(g.locator(s)), s);
  assert.deepEqual(g.locator('fn31'), { lat: 41.5, lon: -73 });
  assert.deepEqual(g.locator('41.72, -72.73'), { lat: 41.72, lon: -72.73 });
  for (const bad of ['JO00yz', 'SN20', 'fn1a', '90,181', '91 -120', 'x', ''])
    assert.equal(g.locator(bad), null);
});

test('great circles cross the Pacific, reach the target and complement each other', () => {
  const short = g.path(ny, tokyo),
    long = g.path(ny, tokyo, true);
  near(short.distance, 10849, 2);
  near(short.bearing, 333, 0.5);
  near(long.bearing, 153, 0.5);
  near(short.distance + long.distance, 40030.23, 0.1);
  for (const route of [short, long]) {
    near(route.point(1).lat, tokyo.lat, 1e-9);
    near(route.point(1).lon, tokyo.lon, 1e-9);
  }
  const seam = g.path({ lat: 0, lon: 179 }, { lat: 0, lon: -179 });
  near(seam.distance, 222.39, 0.01);
  near(Math.abs(seam.point(0.5).lon), 180, 0.001);
  assert.equal(g.path(ny, ny).bearing, null);
  assert.equal(g.path({ lat: 0, lon: 0 }, { lat: 0, lon: 180 }).bearing, null);
});

test('solar declination, hourly rotation and day/night geometry', () => {
  const solstice = g.sky(at('06-21T12:00')).sun;
  near(solstice.lat, 23.44, 0.025);
  near(solstice.lon, 0, 0.6);
  near(g.sky(at('12-21T12:00')).sun.lat, -23.44, 0.025);
  near(g.sky(at('06-21T13:00')).sun.lon, solstice.lon - 15, 0.02);
  near(g.sky(at('03-20T14:46')).sun.lat, 0, 0.01);
  near(g.altitude(solstice, solstice), 90, 0.0001);
  near(g.altitude({ lat: 0, lon: solstice.lon + 90 }, solstice), 0, 0.0001);
  near(g.altitude({ lat: -solstice.lat, lon: solstice.lon + 180 }, solstice), -90, 0.0001);
});

test('a lunar eclipse places a full Moon opposite the Sun', () => {
  const { sun, moon, phase } = g.sky(at('03-03T11:34'));
  near(phase, 180, 1);
  near(g.altitude(moon, sun), -90, 1);
});

test('civil clocks handle DST, fractional zones, date rollover and Greenwich midnight', () => {
  assert.equal(g.zoneAt(ny), ny.zone);
  assert.equal(g.local(at('03-08T06:59'), ny.zone).clock, '01:59');
  assert.equal(g.local(at('03-08T07:00'), ny.zone).clock, '03:00');
  assert.equal(g.local(at('11-01T06:00'), ny.zone).clock, '01:00');
  assert.equal(g.local(at('01-01T00:00'), 'Asia/Kathmandu').clock, '05:45');
  assert.equal(g.local(at('01-01T00:00'), 'UTC').clock, '00:00');
  assert.equal(g.local(at('01-01T00:00'), ny.zone).date, '2025-12-31');
  assert.equal(g.local(at('12-31T18:00'), tokyo.zone).date, '2027-01-01');
});

test('local sunrise and sunset include the date of the DST transition and polar extremes', () => {
  assert.deepEqual(g.sunEvents(at('03-08T12:00'), ny), { rise: '07:19', set: '18:55' });
  assert.deepEqual(g.sunEvents(at('06-21T12:00'), ny), { rise: '05:25', set: '20:31' });
  const tromso = { lat: 69.65, lon: 18.96, zone: 'Europe/Oslo' };
  for (const time of ['06-21T12:00', '12-21T12:00'])
    assert.deepEqual(g.sunEvents(at(time), tromso), { rise: null, set: null });
});
