const { test } = require('node:test');
const assert = require('node:assert/strict');
const O = require('../src/orbits.js');
const seed = require('../assets/orbits.js');
const GeoLine = require('../src/geoline.js');

const home = { lat: 40.71427, lon: -74.00597 };
const time = Date.parse('2026-12-31T13:30:00Z');
const near = (a, b, eps) => assert.ok(Math.abs(a - b) <= eps, a + ' differs from ' + b);
const csv = [
  'OBJECT_NAME,OBJECT_ID,EPOCH,MEAN_MOTION,ECCENTRICITY,INCLINATION,RA_OF_ASC_NODE,ARG_OF_PERICENTER,MEAN_ANOMALY,EPHEMERIS_TYPE,CLASSIFICATION_TYPE,NORAD_CAT_ID,ELEMENT_SET_NO,REV_AT_EPOCH,BSTAR,MEAN_MOTION_DOT,MEAN_MOTION_DDOT',
  '"ISS, ZARYA",1998-067A,2026-12-31T04:23:06.121536,15.50074516,.00064033,51.6328,45.0254,186.8242,173.2661,0,U,25544,999,60229,.14231628E-3,.7698E-4,0',
  "ES'HAIL 2,2018-090A,2026-12-31T06:50:08.174112,1.00274188,.00010686,0.0152,45.7078,243.3025,299.0151,0,U,43700,999,2965,0,.152E-5,0",
].join('\r\n');
const [iss, qo] = O.parseCSV(csv);

test('the offline catalog covers every listed satellite with usable elements', () => {
  const catalog = new O.Catalog(seed);
  assert.equal(catalog.orbits.size, O.list.length);
  for (const { id, name } of O.list) {
    const orbit = catalog.orbits.get(id);
    const p = O.position(orbit, seed.checked, home);
    assert.equal(p.name, name);
    assert.ok(p.lat >= -90 && p.lat <= 90 && p.lon >= -180 && p.lon <= 180);
    assert.ok(p.azimuth >= 0 && p.azimuth <= 360 && Math.abs(p.elevation) <= 90);
    assert.ok(p.range > 0 && p.altitude > 0);
  }
});

test('geodetic positions and station pointing agree with Skyfield using independent AMSAT TLEs', () => {
  for (const [orbit, expected] of [
    [iss, [-29.851099, 73.792121, 428.354, 76.976209, -75.343467, 12771.639]],
    [qo, [-0.02822, 25.793284, 35781.882, 83.564737, -15.788371, 43447.465]],
  ]) {
    const p = O.position(orbit, time, home);
    [p.lat, p.lon, p.altitude, p.azimuth, p.elevation, p.range].forEach((v, i) =>
      near(v, expected[i], i % 3 === 2 ? 0.1 : 0.002)
    );
  }
  const above = O.position(qo, time, { lat: 48.85, lon: 2.35 });
  assert.ok(above.elevation > 0);
  assert.deepEqual(O.track(qo, time), []);
  assert.equal(O.nextPass(qo, time, home), null);
});

test('ISS horizon crossings and pass maximum agree with Skyfield across UTC midnight', () => {
  const pass = O.nextPass(iss, time, home);
  near(pass.rise, Date.parse('2027-01-01T02:09:36Z'), 1000);
  near(pass.peak, Date.parse('2027-01-01T02:14:02Z'), 1000);
  near(pass.set, Date.parse('2027-01-01T02:18:28Z'), 1000);
  near(pass.max, 11.301, 0.01);
  const el = (t) => O.position(iss, t, home).elevation;
  assert.ok(el(pass.rise - 1000) < 0 && el(pass.rise + 1000) > 0);
  assert.ok(el(pass.set - 1000) > 0 && el(pass.set + 1000) < 0);
  const inProgress = O.nextPass(iss, pass.peak, home);
  near(inProgress.rise, pass.rise, 1000);
  near(inProgress.set, pass.set, 1000);
  assert.equal(O.nextPass(iss, time, { lat: 85, lon: 0 }), null);
});

test('track samples and radio horizon use the displayed position and stop at epoch limits', () => {
  const t = O.track(iss, time);
  assert.equal(t.length, 181);
  assert.deepEqual(t.at(-1), O.position(iss, time + 45 * 60000));
  const radius = Math.acos(6371 / (6371 + t[0].altitude)) * 6371.0088;
  for (let i = 0; i <= 8; i++) near(GeoLine.path(t[0], O.footprint(t[0], i / 8)).distance, radius, 0.01);
  for (const ms of [NaN, iss.epoch - O.maxAge - 1, iss.epoch + O.maxAge + 1]) {
    assert.equal(O.position(iss, ms), null);
    assert.deepEqual(O.track(iss, ms), []);
    assert.equal(O.nextPass(iss, ms, home), null);
  }
  assert.equal(O.track(iss, iss.epoch + O.maxAge - 30000).length, 3);
});

test('ignore unsupported, malformed and older elements without losing good records', () => {
  for (const bad of [
    '<html>Error</html>',
    csv.replace('15.50074516', '').replace('1.00274188', 'bad'),
    csv.replace('25544', '11111').replace('43700', '22222'),
    csv.replaceAll('2026-12', '2026-21'),
    csv.replace('15.50074516', '1').replace('1.00274188', '16'),
  ])
    assert.deepEqual(O.parseCSV(bad), []);
  const catalog = new O.Catalog({ checked: time, rows: [iss.elements] });
  assert.equal(catalog.merge(O.parseCSV(csv.replace('2026-12-31', '2026-12-30'))), 1);
  assert.equal(catalog.orbits.get(iss.id).epoch, iss.epoch);
});

test('refresh reuses the browser cache, throttles failures and keeps last good elements', async (t) => {
  const hour = 3600000;
  const cache = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k) => cache.get(k) ?? null,
      setItem: (k, v) => cache.set(k, v),
    },
  });
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  });
  const start = { checked: time - 10 * hour, rows: [iss.elements] };
  const a = new O.Catalog(start),
    b = new O.Catalog(start);
  const request = t.mock.method(globalThis, 'fetch', async () => new Response(csv));
  assert.equal(await a.refresh(time), true);
  assert.equal(a.orbits.size, 2);
  assert.equal(await a.refresh(time + hour), false);
  assert.equal(await b.refresh(time + hour), true);
  assert.equal(b.orbits.size, 2);
  assert.equal(request.mock.callCount(), 1);
  assert.deepEqual(request.mock.calls[0].arguments[0], O.feed);
  request.mock.mockImplementation(async () => new Response('unavailable', { status: 503 }));
  await a.refresh(time + 7 * hour);
  assert.ok(a.failed);
  assert.equal(a.checked, time);
  assert.equal(await b.refresh(time + 8 * hour), false);
  assert.equal(request.mock.callCount(), 2);
  request.mock.mockImplementation(async () => new Response('invalid'));
  await a.refresh(time + 10 * hour);
  assert.ok(a.failed);
  assert.equal(a.orbits.size, 2);
  assert.equal(a.checked, time);
});
