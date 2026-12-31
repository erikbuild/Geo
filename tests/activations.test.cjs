const { test } = require('node:test');
const assert = require('node:assert/strict');
const A = require('../src/activations.js');
const O = require('../src/orbits.js');
const seed = require('../assets/orbits.js');
const { now, home, pass, alert, iso } = require('./alert-fixture.cjs');
const { refresh } = require('../scripts/hams.cjs');
const catalog = new O.Catalog(seed);
const iss = catalog.orbits.get(25544);

test('Pages refresh keeps the previous timestamp through an outage and drops stale data', async (t) => {
  t.mock.method(console, 'warn', () => {});
  const previous = A.snapshot({ data: [alert] }, Date.now() - 5 * A.interval);
  const unavailable = async (url) => {
    if (url === A.source) throw Error('Offline');
    assert.equal(url, 'https://geoline.app/api/alerts.json');
    return previous;
  };
  assert.deepEqual(await refresh(unavailable), previous);
  previous.checked = Date.now() - A.maxAge - 1;
  assert.deepEqual(await refresh(unavailable), { checked: 0, data: [] });
  const fresh = await refresh(async () => ({ data: [] }));
  assert.ok(fresh.checked > previous.checked);
  assert.deepEqual(fresh.data, []);
});

test('public schedule keeps only valid display fields and one entry per ID', () => {
  const late = { ...alert, id: '22222222-2222-4222-8222-222222222222', aos_at: iso(pass.peak) };
  const data = [
    null, { ...alert, id: 'bad' }, { ...alert, grids: ['ZZ55'] },
    { ...alert, los_at: alert.aos_at }, { ...alert, aos_at: null },
    { ...alert, satellite: null }, late, alert, alert,
  ];
  const saved = A.snapshot({ data }, now);
  assert.deepEqual(saved.data.map((a) => a.id), [alert.id, late.id]);
  assert.deepEqual(saved.data[0].grids, ['FN31PR', 'FN32']);
  assert.ok(!('url' in saved.data[0]) && !('is_workable' in saved.data[0]));
  assert.deepEqual(A.snapshot(saved, now), saved);
  assert.throws(() => A.snapshot({ data: [null] }, now));
  assert.throws(() => A.snapshot({}, now));
  assert.deepEqual(A.snapshot({ data: [] }, now).data, []);
});

test('overlap uses station geometry, clips the window and recalculates for a new station', () => {
  const schedule = new A.Schedule();
  schedule.ingest({ data: [alert] }, now);
  const [a] = schedule.upcoming(catalog, home, now);
  assert.ok(Math.abs(a.overlap.rise - pass.rise) < 1000);
  assert.ok(Math.abs(a.overlap.set - pass.set) < 1000);
  assert.ok(Math.abs(a.preview - pass.peak) < 1000);
  assert.match(a.visibility, /UTC · .*° max/);
  assert.match(a.schedule, /UTC$/);
  assert.equal(a.sites.length, 2);
  assert.ok(a.sites.every((s) => Number.isFinite(s.lat) && Number.isFinite(s.lon)));
  assert.equal(a.url, 'https://hams.at/alerts/' + alert.id);
  assert.equal(a.radio, 'FM · 437.800 MHz downlink');
  const [b] = schedule.upcoming(catalog, { lat: -70, lon: 140 }, now);
  assert.equal(b.overlap, null);
  assert.equal(b.preview, Math.round((b.start + b.end) / 2));
  const early = O.overlap(iss, pass.rise + 30000, pass.peak - 30000, home);
  assert.equal(early.rise, pass.rise + 30000);
  assert.equal(early.peak, early.set);
  const late = O.overlap(iss, pass.peak + 10000, pass.set + 20000, home);
  assert.equal(late.peak, late.rise);
  assert.ok(Math.abs(late.set - pass.set) < 1000);
  assert.equal(O.overlap(iss, pass.set, pass.rise, home), null);
});

test('bad fetches preserve the last good snapshot, expired alerts and stale caches disappear', () => {
  const schedule = new A.Schedule();
  const saved = schedule.ingest({ data: [alert] }, now);
  for (const checked of [now - 1, now + 65000, 0, 'invalid'])
    assert.throws(() => schedule.ingest({ checked, data: [] }, now));
  assert.throws(() => schedule.ingest({ data: [null] }, now));
  assert.equal(schedule.saved, saved);
  assert.equal(schedule.upcoming(catalog, home, pass.peak).length, 1);
  assert.equal(schedule.upcoming(catalog, home, pass.set + 30000).length, 0);
  assert.throws(() => new A.Schedule().ingest(saved, now + A.maxAge + 1));
  const future = now + 9 * 86400000;
  schedule.ingest({ data: [{ ...alert, aos_at: iso(future), los_at: iso(future + 999999) }] }, now);
  assert.equal(schedule.upcoming(catalog, home, now)[0].preview, null);
  assert.deepEqual(schedule.upcoming(catalog, home, now + A.maxAge + 1), []);
});

test('other amateur spacecraft can gain a preview when their elements arrive', () => {
  const schedule = new A.Schedule();
  const other = { ...alert, satellite: { name: 'Example', number: 99999 } };
  schedule.ingest({ data: [other] }, now);
  const extra = new O.Catalog(seed);
  assert.equal(schedule.upcoming(extra, home, now)[0].preview, null);
  const fields = { ...iss.elements, NORAD_CAT_ID: other.satellite.number };
  const csv = Object.keys(fields).join(',') + '\n' + Object.values(fields).join(',');
  assert.equal(O.parseCSV(csv).length, 0);
  assert.equal(extra.merge(O.parseCSV(csv, true)), 1);
  assert.ok(schedule.upcoming(extra, home, now)[0].overlap);
  assert.equal(O.list.length, 12);
});
