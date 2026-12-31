const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const seed = require('../assets/orbits.js');

// Match the Apple TV bundle, including its lack of a DOM, fetch and localStorage.
function television() {
  const vmContext = vm.createContext({});
  for (const filename of [
    'assets/vendor/astronomy.js',
    'assets/vendor/timezone.js',
    'assets/vendor/sgp4.js',
    'assets/cities.js',
    'assets/borders.js',
    'assets/orbits.js',
    'src/geoline.js',
    'src/orbits.js',
    'src/activations.js',
    'tvOS/Engine.js',
  ])
    vm.runInContext(fs.readFileSync(filename, 'utf8'), vmContext, { filename });
  return vmContext.Television;
}
const tv = television();
const setup = JSON.parse(tv.setup());
const settings = { ...setup, band: 0 };
const frame = (time, bird = 0, target = null, long = false, playing = false) =>
  JSON.parse(tv.frame(time, settings, bird, target, long, playing));

test('TV clock uses six cities, local time, station grids and scheduled beacons', () => {
  const f = frame(Date.parse('2026-06-21T12:00Z'));
  assert.deepEqual(
    f.clocks.map((d) => d.clock),
    ['05:00', '08:00', '13:00', '16:00', '21:00', '22:00']
  );
  assert.equal(f.beacon.name, '4U1UN');
  assert.equal(f.beacon.frequency, '14.100');
  assert.equal(f.beacon.remaining, 10);
  assert.equal(setup.home.grid, 'FN20xr');
  assert.equal(setup.ids.length, 6);
  assert.ok(JSON.parse(tv.boundaries()).length > 50);
});

test('TV locator, path and search work without network access', () => {
  const [tokyo] = JSON.parse(tv.search('Tokyo'));
  assert.equal(tokyo.grid, 'PM95uq');
  for (const q of ['FN31pr', '41.72, -72.73']) {
    const [place] = JSON.parse(tv.search(q));
    assert.equal(place.grid, 'FN31pr');
    assert.equal(place.zone, 'America/New_York');
  }
  assert.equal(JSON.parse(tv.search('Sao Paulo'))[0].name, 'São Paulo');
  const a = frame(seed.checked, 0, tokyo).route;
  const b = frame(seed.checked, 0, tokyo, true).route;
  assert.equal(Math.round(a.bearing), 333);
  assert.equal(Math.round(b.bearing), 153);
  assert.equal(a.points.length, 481);
  assert.match(a.rise, /^\d\d:\d\d$/);
  assert.ok(b.distance > a.distance);
});

test('TV tracks the ISS and hides stale positions, with separate GEO and time-lapse behavior', () => {
  const f = frame(seed.checked, 25544);
  assert.equal(f.satellites.filter((s) => s.point).length, 12);
  assert.equal(f.detail.track.length, 181);
  assert.equal(f.detail.ring.length, 241);
  const peak = frame(f.detail.pass.peakMS, 25544);
  assert.equal(peak.utc, f.detail.pass.peak);
  assert.ok(peak.satellites.find((s) => s.id === 25544).point.elevation > 0);
  const fixed = frame(seed.checked, 43700);
  assert.equal(fixed.detail.pass, null);
  assert.equal(fixed.detail.track.length, 0);
  assert.equal(frame(seed.checked, 25544, null, false, true).detail.pass, null);
  assert.equal(frame(seed.checked + 10 * 86400000, 25544).detail, null);
  assert.equal(tv.ingest('no elements', seed.checked + 1000), false);
  assert.equal(tv.checked(), seed.checked);
});

test('TV previews the scheduled station, satellite and links using local elements', () => {
  const { now, alert, pass } = require('./alert-fixture.cjs');
  assert.equal(tv.ingestAlerts('bad response', now), null);
  const saved = tv.ingestAlerts(JSON.stringify({ data: [alert] }), now);
  assert.equal(JSON.parse(saved).checked, now);
  const [a] = JSON.parse(tv.alerts(setup.home, now)).items;
  assert.ok(Math.abs(a.preview - pass.peak) < 1000);
  const view = JSON.parse(tv.frame(a.preview, settings, a.number, null, false, false, a));
  assert.equal(view.links.length, a.sites.length);
  assert.equal(view.links[0].length, 61);
  assert.ok(view.detail.track.length > 0);
  assert.deepEqual(frame(now).links, []);
  assert.deepEqual(JSON.parse(tv.alerts(setup.home, pass.set + 30000)).items, []);
});
