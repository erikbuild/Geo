// JavaScriptCore loads these scripts from the signed app bundle. No browser or remote code.
'use strict';
var Television = (() => {
  const place = ([name, lat, lon, zone, region]) => ({
    name: name === 'Sao Paulo' ? 'São Paulo' : name === 'Reykjavik' ? 'Reykjavík' : name,
    lat,
    lon,
    zone,
    region,
    grid: GeoLine.grid({ lat, lon }),
  });
  const cities = CITIES.map(place);
  const normalize = (s) =>
    s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  const index = cities.map((p) => normalize(p.name + ', ' + p.region));
  const city = (name) => cities.find((p) => p.name === name);
  const dials = ['Los Angeles', 'New York', 'London', 'Dubai', 'Tokyo', 'Sydney'].map(city);
  const labels = [
    'Singapore',
    'São Paulo',
    'Cape Town',
    'Moscow',
    'Mexico City',
    'Honolulu',
    'Beijing',
    'Cairo',
    'Buenos Aires',
    'New Delhi',
    'Vancouver',
    'Anchorage',
    'Santiago',
    'Nairobi',
    'Reykjavík',
    'Auckland',
    'Chicago',
    'Perth',
    'Hong Kong',
    'Lima',
    'Lagos',
    'Istanbul',
    'Bangkok',
    'Jakarta',
    'Denver',
    'Madrid',
    'Novosibirsk',
    'Dakar',
    'Tehran',
    'Seattle',
    'Seoul',
    'Rome',
    'Melbourne',
  ]
    .map(city)
    .filter(Boolean);
  const catalog = new Orbits.Catalog(ORBIT_SEED);
  const activations = new Activations.Schedule();
  const json = JSON.stringify;
  const utc = (ms) => GeoLine.iso(ms).slice(11, 19);
  const date = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const sample = (n, fn) => Array.from({ length: n + 1 }, (_, i) => fn(i / n));
  let sky, skyBucket, passCache, routeCache;
  function search(input) {
    const q = normalize(input.trim());
    const p = GeoLine.locator(q);
    if (p)
      return json([{ ...p, grid: GeoLine.grid(p), name: GeoLine.grid(p), zone: GeoLine.zoneAt(p), region: 'Grid' }]);
    if (!q) return json([...dials, ...labels.slice(0, 14)]);
    const starts = [],
      contains = [];
    for (let i = 0; i < index.length; i++) {
      if (index[i].startsWith(q)) starts.push(cities[i]);
      else if (contains.length < 30 && index[i].includes(q)) contains.push(cities[i]);
      if (starts.length >= 30) break;
    }
    return json([...starts, ...contains].slice(0, 30));
  }
  function route(ms, home, destination, long) {
    if (!destination) return null;
    const local = GeoLine.local(ms, destination.zone);
    const key = [local.date, home.lat, home.lon, destination.lat, destination.lon, long].join('/');
    if (routeCache?.key !== key) {
      const path = GeoLine.path(home, destination, long);
      routeCache = {
        key,
        distance: path.distance,
        bearing: path.bearing,
        points: sample(480, path.point),
        ...GeoLine.sunEvents(ms, destination),
      };
    }
    return { ...routeCache, ...local };
  }
  function detail(ms, home, id, playing) {
    const orbit = catalog.orbits.get(id);
    const p = Orbits.position(orbit, ms, home);
    if (!p) return null;
    if (
      !playing &&
      orbit.mode !== 'GEO' &&
      (passCache?.orbit !== orbit ||
        passCache.lat !== home.lat ||
        passCache.lon !== home.lon ||
        ms < passCache.from ||
        ms >= passCache.until)
    ) {
      const pass = Orbits.nextPass(orbit, ms, home);
      passCache = { orbit, lat: home.lat, lon: home.lon, from: ms, until: pass?.set ?? ms + 300000, pass };
    }
    const pass = playing || orbit.mode === 'GEO' ? null : passCache.pass;
    const stamp = (t) => utc(Math.round(t / 1000) * 1000);
    return {
      grid: GeoLine.grid(p),
      coords: GeoLine.coordinates(p),
      epoch: GeoLine.iso(orbit.epoch).slice(0, 16).replace('T', ' '),
      track: Orbits.track(orbit, ms),
      ring: sample(240, (f) => Orbits.footprint(p, f)),
      pass: pass && {
        date: date.format(pass.rise),
        rise: stamp(pass.rise),
        peak: stamp(pass.peak),
        set: stamp(pass.set),
        max: pass.max,
        peakMS: Math.round(pass.peak / 1000) * 1000,
      },
    };
  }
  function frame(ms, settings, id, target, long, playing, alert) {
    const { home, dials, band } = settings;
    const bucket = Math.floor(ms / 10000);
    if (bucket !== skyBucket) {
      sky = GeoLine.sky(ms);
      skyBucket = bucket;
    }
    const clocks = dials.map((p) => ({
      ...GeoLine.local(ms, p.zone),
      night: GeoLine.altitude(p, sky.sun) < -0.833,
    }));
    let birds = Orbits.list;
    if (id && alert && !birds.some((s) => s.id === id))
      birds = [...birds, { id, name: alert.satellite, alias: 'NORAD ' + id, mode: '', downlink: '' }];
    const satellites = birds.map((s) => ({
      ...s,
      point: Orbits.position(catalog.orbits.get(s.id), ms, home),
    }));
    const beacon = GeoLine.beaconAt(ms, band);
    const point = alert && satellites.find((s) => s.id === id)?.point;
    return json({
      ms,
      utc: utc(ms),
      date: date.format(ms),
      sky,
      clocks,
      satellites,
      links: point ? alert.sites.map((site) => sample(60, GeoLine.path(site, point, false).point)) : [],
      beacon,
      detail: detail(ms, home, id, playing),
      route: route(ms, home, target, long),
    });
  }
  function ingest(csv, checked) {
    if (checked <= catalog.checked || checked > Date.now() + 60000) return false;
    const records = Orbits.parseCSV(csv, true).filter(
      (r) => r.epoch <= checked + GeoLine.day && r.epoch >= checked - Orbits.maxAge
    );
    if (!catalog.merge(records)) return false;
    catalog.checked = checked;
    return true;
  }
  return {
    search,
    frame,
    ingest,
    ingestAlerts(text, now) {
      try {
        return json(activations.ingest(JSON.parse(text), now));
      } catch {
        return null;
      }
    },
    alerts: (home, now) => json({
      checked: now - activations.saved.checked <= Activations.maxAge ? activations.saved.checked : 0,
      items: activations.upcoming(catalog, home, now),
    }),
    feed: Orbits.feed,
    checked: () => catalog.checked,
    setup: () =>
      json({
        dials,
        home: dials[1],
        labels,
        frequencies: GeoLine.bands,
        ids: Orbits.list.slice(0, 6).map((s) => s.id),
      }),
    boundaries: () => json(BORDERS),
  };
})();
