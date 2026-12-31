'use strict';
(() => {
  const $ = (id) => document.getElementById(id);
  const svg = (id, cls = '') =>
    '<svg class="' + cls + '" aria-hidden="true"><use href="#' + id + '"/></svg>';
  const text = (id, value) => {
    if ($(id).textContent !== value) $(id).textContent = value;
  };
  const hide = (id, hidden) => {
    $(id).hidden = hidden;
  };
  const listen = (id, fn) => $(id).addEventListener('click', fn);
  const normalize = (s) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  const cities = CITIES.map(([name, lat, lon, zone, region]) => ({
    name: name === 'Sao Paulo' ? 'São Paulo' : name === 'Reykjavik' ? 'Reykjavík' : name,
    lat,
    lon,
    zone,
    region,
  }));
  const index = new Map();
  const searchNames = new Map();
  for (const p of cities) {
    const name = normalize(p.name);
    if (!index.has(name)) index.set(name, p);
    searchNames.set(p, name + ', ' + normalize(p.region));
  }
  const city = (name) => index.get(normalize(name));
  const defaults = () => ({
    home: city('New York'),
    call: '',
    unit: 'km',
    band: 0,
    satelliteIds: Orbits.list.slice(0, 6).map((s) => s.id),
    dials: ['Los Angeles', 'New York', 'London', 'Dubai', 'Tokyo', 'Sydney'].map(city),
    layers: {
      shading: true,
      line: true,
      sun: true,
      moon: true,
      grid: true,
      borders: true,
      cities: true,
      home: true,
      maidenhead: false,
      beacons: false,
      satellites: true,
      follow: false,
      peters: false,
    },
  });
  const key = 'geoline.preferences.v1';
  let prefs = defaults();
  try {
    // Offline upgrades can still have station settings under the original key.
    const saved = JSON.parse(localStorage.getItem(key) ?? localStorage.getItem('geo.preferences.v1'));
    if (saved && saved.home && saved.dials?.length === 6) {
      for (const p of [saved.home, ...saved.dials]) GeoLine.local(Date.now(), p.zone);
      for (const name of Object.keys(prefs.layers)) {
        if (typeof saved.layers?.[name] === 'boolean') prefs.layers[name] = saved.layers[name];
      }
      prefs.home = saved.home;
      prefs.dials = saved.dials;
      prefs.call = String(saved.call || '').slice(0, 14);
      prefs.unit = saved.unit === 'mi' ? 'mi' : 'km';
      prefs.band = Number.isInteger(saved.band) ? GeoLine.clamp(saved.band, 0, GeoLine.bands.length - 1) : 0;
      if (Array.isArray(saved.satelliteIds)) {
        prefs.satelliteIds = Orbits.list.map((s) => s.id).filter((id) => saved.satelliteIds.includes(id));
      }
    }
  } catch {
    /* Browsers can disable storage for local files. */
  }
  let noticeTimer;
  function notice(message) {
    text('notice', message);
    hide('notice', false);
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => hide('notice', true), 3400);
  }
  function save() {
    try {
      localStorage.setItem(key, JSON.stringify(prefs));
    } catch {
      notice('Storage is unavailable. Changes apply to this session only.');
    }
  }

  // Selection order also controls label collision priority.
  const labelGroups = [
    [0, 'London Tokyo Sydney Los_Angeles New_York Dubai'],
    [345, 'Singapore Sao_Paulo Cape_Town Moscow Mexico_City'],
    [470, 'Honolulu Beijing Cairo Buenos_Aires New_Delhi Vancouver'],
    [620, 'Anchorage Santiago Nairobi Reykjavik Auckland Chicago Perth Hong_Kong'],
    [790, 'Lima Lagos Istanbul Bangkok Jakarta Denver Madrid Novosibirsk'],
    [960, 'Dakar Tehran Osaka Montreal Honolulu Berlin Manila Mumbai'],
    [1170, 'Bogota Winnipeg Stockholm Shanghai Casablanca Almaty Rio_de_Janeiro Johannesburg'],
    [
      1460,
      'Paris Boston Miami Houston Delhi Melbourne Seoul Oslo Karachi Lisbon Baghdad San_Francisco Nairobi Cape_Town',
    ],
  ];
  const landmarks = new Map();
  for (const [min, names] of labelGroups) {
    for (const name of names.split(' ')) {
      const p = city(name.replaceAll('_', ' '));
      if (p && !landmarks.has(p)) landmarks.set(p, min);
    }
  }
  function labels() {
    const items = new Map(prefs.dials.map((p) => [p.name, { ...p, min: 0 }]));
    for (const [p, min] of landmarks) if (!items.has(p.name)) items.set(p.name, { ...p, min });
    for (const p of items.values()) {
      if (
        [
          'Los Angeles',
          'Honolulu',
          'Lima',
          'Santiago',
          'Vancouver',
          'London',
          'Reykjavík',
          'Dakar',
          'Perth',
          'Auckland',
          'Anchorage',
        ].includes(p.name)
      )
        p.align = 'left';
    }
    return [
      ...items.values(),
      ...cities
        .slice(0, 600)
        .filter((p) => !items.has(p.name))
        .map((p, i) => ({ ...p, min: 1800 + i * 8 })),
    ];
  }
  let mapLabels;

  function location(p) {
    const zone = p.zone || GeoLine.zoneAt(p);
    const name = p.name || GeoLine.grid(p);
    return { lat: p.lat, lon: p.lon, name, zone, region: p.region || '' };
  }

  GeoLine.bands.forEach((b, i) => $('band').add(new Option(b + ' MHz', i)));
  const beaconAt = (ms) => GeoLine.beaconAt(ms, prefs.band);

  const catalog = new Orbits.Catalog(ORBIT_SEED);
  const positions = new Map();
  let trackingId = null,
    activation = null,
    passCache = null,
    track = [];

  let current = Date.now(),
    sky = GeoLine.sky(current),
    live = true,
    playing = false,
    lastTick = 0;
  let selected = null,
    clockIndex = -1,
    longPath = false,
    activePanel = null,
    eventKey = '';
  let searchFor = null,
    matches = [],
    lastPlace = null,
    priorFocus = null;
  const images = Object.fromEntries(
    ['day', 'night', 'moon'].map((id) => {
      const image = new Image();
      image.src = { day: 'assets/day.webp', night: 'assets/night.webp', moon: 'assets/moon.png' }[id];
      return [id, image];
    })
  );
  const atlas = new Atlas($('map'), $('ruler'), images, {
    hover,
    select: (p) => (p.id ? inspectSatellite(p.id) : inspect(p)),
    travel: (ms) => travel(ms),
    onDraw() {
      $('zoomIn').disabled = atlas.zoom >= 12;
      $('zoomOut').disabled = atlas.zoom <= 1;
    },
  });
  let loaded = false;
  Promise.all([...Object.values(images).map((img) => img.decode()), document.fonts.ready])
    .then(() => {
      loaded = true;
      atlas.resize();
      refresh(true);
    })
    .catch((e) => {
      console.error(e);
      notice('Could not load the offline map. Check the assets folder.');
    });

  function hover(p) {
    hide('cursor', !p);
    if (!p) return;
    if (p.id) {
      text('cursor', p.name + '    ·    Az ' + degrees(p.azimuth) + '    El ' + degrees(p.elevation));
      return;
    }
    const position =
      p.name && p.zone ? p.name + '   ' + GeoLine.local(current, p.zone).clock : GeoLine.coordinates(p);
    text('cursor', position + '    ·    ' + GeoLine.grid(p));
  }

  function repaint() {
    if (!loaded) return;
    const tracked = positions.get(trackingId);
    const satellites = prefs.layers.satellites
      ? prefs.satelliteIds
          .filter((id) => id !== trackingId)
          .map((id) => positions.get(id))
          .filter(Boolean)
      : [];
    if (tracked) satellites.unshift(tracked);
    atlas.set({
      sky,
      ms: current,
      labels: mapLabels,
      home: prefs.home,
      call: prefs.call,
      layers: prefs.layers,
      selected,
      long: longPath,
      satellites,
      tracked,
      track,
      sites: activation && current >= activation.start && current <= activation.end ? activation.sites : [],
      beacon: prefs.layers.beacons ? beaconAt(current) : null,
    });
  }

  // The SVG dial is made once. Each tick changes only the hand angles.
  const ticks = Array.from({ length: 60 }, (_, n) => {
    const major = n % 5 === 0;
    return (
      '<path transform="rotate(' +
      n * 6 +
      ' 32 32)" d="M32 3.7v' +
      (major ? 4.2 : 2) +
      '" stroke="' +
      (major ? '#d3dbe5' : '#687889') +
      '" stroke-width="' +
      (major ? 1.5 : 0.65) +
      '"/>'
    );
  }).join('');
  const dialFace =
    '<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="30.6" stroke="#465466" stroke-width="1.25" fill="#101924"/>' +
    ticks +
    '<path class="hours" d="M32 35V16" stroke="#f4f7fa" stroke-width="3"/>' +
    '<path class="minutes" d="M32 36V9" stroke="#f4f7fa" stroke-width="2"/>' +
    '<path class="seconds" d="M32 39V7" stroke="#ffb54d" stroke-width="1.15"/>' +
    '<circle cx="32" cy="32" r="2.25" fill="#ffb54d" stroke="none"/></svg>';
  const dials = prefs.dials.map((_, i) => {
    const b = document.createElement('button');
    b.className = 'dial';
    b.innerHTML =
      '<span class="face">' +
      dialFace +
      '</span><span class="readout"><span class="cityRow"><span class="clockCity"></span>' +
      svg('sun') +
      '</span><span class="clockRow"><time></time><span class="clockDay"></span></span></span>';
    b.onclick = () => inspect(prefs.dials[i], i);
    $('dials').append(b);
    const find = (q) => b.querySelector(q);
    return {
      button: b,
      name: find('.clockCity'),
      time: find('time'),
      day: find('.clockDay'),
      icon: find('.cityRow svg'),
      hands: ['.hours', '.minutes', '.seconds'].map(find),
    };
  });
  function updateDials() {
    const seconds = GeoLine.mod(Math.floor(current / 1000), 60);
    dials.forEach((d, i) => {
      const p = prefs.dials[i],
        local = GeoLine.local(current, p.zone);
      const [hh, mm] = local.clock.split(':').map(Number);
      const night = GeoLine.altitude(p, sky.sun) < -0.833;
      const angles = [(hh + mm / 60) * 30, mm * 6 + seconds / 10, seconds * 6];
      d.hands.forEach((el, j) => el.setAttribute('transform', 'rotate(' + angles[j] + ' 32 32)'));
      if (d.name.textContent !== p.name) d.name.textContent = p.name;
      if (d.time.textContent !== local.clock) d.time.textContent = local.clock;
      if (d.day.textContent !== local.weekday) d.day.textContent = local.weekday;
      if (d.night !== night) {
        d.night = night;
        d.icon.classList.toggle('night', night);
        d.icon.querySelector('use').setAttribute('href', night ? '#moon' : '#sun');
      }
      d.button.title = p.name + ' · ' + local.date + ' · ' + local.abbr + ' · ' + p.zone;
    });
  }

  const dayFormat = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    weekday: 'short',
  });
  function refresh(force = false) {
    const previous = lastTick;
    if (live) current = Date.now();
    const seconds = Math.floor(current / 1000);
    if (previous === seconds && !force) return;
    lastTick = seconds;
    const changeSky = force || !live || Math.floor(previous / 10) !== Math.floor(seconds / 10);
    if (changeSky) sky = GeoLine.sky(current);
    const iso = GeoLine.iso(current);
    text('utcTime', iso.slice(11, 19));
    $('utcTime').dateTime = iso;
    text('utcDate', dayFormat.format(current));
    updateDials();
    if (!live) {
      $('travelDate').value = iso.slice(0, 10);
      $('travelTime').value = iso.slice(11, 16);
      $('timeline').value = Math.floor(GeoLine.mod(current, GeoLine.day) / 60000);
      $('timeline').setAttribute('aria-valuetext', iso.slice(11, 16) + ' UTC');
    }
    if (prefs.layers.beacons) {
      const p = beaconAt(current);
      $('beaconStatus').innerHTML =
        svg('antenna') +
        'Scheduled <b>' +
        p.name +
        '</b> ' +
        p.frequency +
        ' MHz · ' +
        p.remaining +
        's';
    }
    if (selected) updateDetail();
    if (prefs.layers.satellites || activePanel === 'satPanel' || trackingId) updateSatellites();
    if (changeSky || prefs.layers.satellites || trackingId) repaint();
  }
  setInterval(() => {
    if (live && !document.hidden) refresh();
  }, 250);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      refresh(true);
      syncOrbits();
    }
  });

  function closePanel(restoreFocus = false) {
    if (!activePanel) return;
    hide(activePanel, true);
    if (activePanel === 'detail') {
      selected = null;
      repaint();
    }
    if (activePanel === 'satDetails') {
      const preview = activation;
      activation = null;
      trackingId = passCache = null;
      track = [];
      if (preview && !live && current === preview.preview) {
        preview.restore === null ? goLive() : travel(preview.restore);
        if (preview.resume) setPlaying(true);
      }
      repaint();
    }
    for (const id of ['layerButton', 'settingsButton', 'satButton'])
      $(id).setAttribute('aria-expanded', 'false');
    activePanel = null;
    if (restoreFocus && priorFocus?.isConnected) priorFocus.focus({ preventScroll: true });
  }
  function openPanel(id) {
    if (!activePanel) priorFocus = document.activeElement;
    closePanel();
    activePanel = id;
    hide(id, false);
    $(id).scrollTop = 0;
    if (id === 'layerPanel' || id === 'settingsPanel')
      $(id === 'layerPanel' ? 'layerButton' : 'settingsButton').setAttribute('aria-expanded', 'true');
    if (id === 'satPanel' || id === 'satDetails') $('satButton').setAttribute('aria-expanded', 'true');
    $(id).querySelector('.x').focus({ preventScroll: true });
  }
  for (const close of document.querySelectorAll('.x')) close.onclick = () => closePanel(true);
  document.addEventListener('pointerdown', (e) => {
    if (activePanel === 'satDetails' && e.target.closest('#map,#ruler,#travel,.primary')) return;
    if (activePanel && !e.target.closest('.panel,nav,#timePanel,#zoom')) closePanel();
  });
  function toggle(id) {
    if (activePanel === id) closePanel(true);
    else openPanel(id);
  }

  // Inspector displays dates and rise/set events in the selected location's civil time.
  function inspect(point, i = -1) {
    openPanel('detail');
    selected = location(point);
    clockIndex = i;
    eventKey = '';
    longPath = false;
    const p = selected;
    if (atlas.x(p.lon) < 0 || atlas.x(p.lon) > atlas.w || atlas.y(p.lat) < 0 || atlas.y(p.lat) > atlas.h)
      atlas.focus(p);
    $('detail').classList.toggle('east', atlas.x(p.lon) < atlas.w / 2);
    text(
      'placeName',
      p.name === GeoLine.grid(p)
        ? GeoLine.path(p, prefs.home).distance < 0.001
          ? 'Home station'
          : 'Map location'
        : p.name
    );
    text('placeGrid', GeoLine.grid(p));
    text('placeCoords', GeoLine.coordinates(p));
    const home = GeoLine.path(p, prefs.home).distance < 0.001;
    hide('route', home);
    text('useHome', home ? 'Edit home station' : 'Set as home station');
    hide('replace', i < 0);
    $('route').querySelector('h3').textContent = 'From ' + (prefs.call || prefs.home.name);
    computePath();
    updateDetail();
  }
  function updateDetail() {
    const p = selected,
      loc = GeoLine.local(current, p.zone);
    text('localTime', loc.clock);
    text(
      'localDate',
      loc.weekday +
        ', ' +
        dayFormat.format(Date.parse(loc.date + 'T12:00Z')).slice(5, -5) +
        ' · ' +
        loc.abbr
    );
    if (eventKey === loc.date) return;
    eventKey = loc.date;
    const { rise, set } = GeoLine.sunEvents(current, p);
    text('riseTime', rise || '—');
    text('setTime', set || '—');
    hide('solarNote', Boolean(rise || set));
    if (!rise && !set)
      text(
        'solarNote',
        GeoLine.altitude(p, sky.sun) > -0.833
          ? 'Sun above the horizon all day'
          : 'Sun below the horizon all day'
      );
  }
  function computePath() {
    const path = GeoLine.path(prefs.home, selected, longPath);
    text('distance', distance(path.distance));
    text(
      'bearing',
      path.bearing == null ? '—' : String(Math.round(path.bearing) % 360).padStart(3, '0') + '°'
    );
    for (const button of document.querySelectorAll('[data-long]'))
      button.setAttribute('aria-pressed', String(button.dataset.long === String(longPath)));
    repaint();
  }
  for (const button of document.querySelectorAll('[data-long]'))
    button.onclick = () => {
      longPath = button.dataset.long === 'true';
      computePath();
    };
  listen('useHome', () => {
    if ($('route').hidden) {
      openPanel('settingsPanel');
      return;
    }
    prefs.home = selected;
    closePanel();
    applySettings();
    notice('Home station set to ' + prefs.home.name);
  });
  listen('replace', () => openPicker(clockIndex));
  listen('station', () => inspect(prefs.home));
  listen('beaconStatus', () => inspect(beaconAt(current)));

  // The list and map share one set of positions at the clock's displayed time.
  const degrees = (value) => value.toFixed(1) + '°';
  const dateUTC = (ms) => dayFormat.format(ms).slice(5, -5);
  const stamp = (ms) => dayFormat.format(ms).slice(5) + ' · ' + GeoLine.iso(ms).slice(11, 16) + ' UTC';
  const distance = (km) =>
    Math.round(km * (prefs.unit === 'mi' ? 0.621371192 : 1)).toLocaleString('en-US') + ' ' + prefs.unit;
  for (const sat of Orbits.list) {
    const entry = document.createElement('div');
    entry.className = 'row';
    const label = document.createElement('label');
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = 'show-' + sat.id;
    input.setAttribute('aria-label', 'Show ' + sat.name + ' on map');
    input.onchange = () => {
      prefs.satelliteIds = Orbits.list.filter((s) => $('show-' + s.id).checked).map((s) => s.id);
      if (input.checked) prefs.layers.satellites = true;
      applySettings();
    };
    label.append(input);
    const button = row(sat.name, '—', () => inspectSatellite(sat.id), 'right');
    button.id = 'inspect-' + sat.id;
    button.title = sat.alias;
    button.querySelector('small').id = 'el-' + sat.id;
    const mode = document.createElement('em');
    mode.textContent = sat.mode;
    button.querySelector('span').append(mode);
    entry.append(label, button);
    $('satList').append(entry);
  }
  $('satEnabled').onchange = () => {
    prefs.layers.satellites = $('satEnabled').checked;
    applySettings();
  };
  const hams = new HamsPanel(catalog, () => prefs.home, (alert) => {
    const restore = live ? null : current;
    const resume = playing;
    travel(alert.preview);
    inspectSatellite(alert.number, { ...alert, restore, resume });
  });
  function refreshAlerts() {
    if (activePanel === 'satPanel' && !document.hidden) {
      hams.render();
      hams.refresh();
    }
  }
  setInterval(refreshAlerts, 60000);
  window.addEventListener('online', refreshAlerts);
  document.addEventListener('visibilitychange', refreshAlerts);
  function toggleSatellites() {
    const fromAlert = !!activation;
    toggle('satPanel');
    if (activePanel === 'satPanel') {
      hams.choose(fromAlert);
      hams.refresh();
      refresh(true);
      syncOrbits();
    }
  }
  listen('satButton', toggleSatellites);
  listen('satBack', toggleSatellites);
  listen('passPreview', () => {
    if (!passCache?.pass) return;
    if (atPeak(passCache.pass)) goLive();
    else travel(Math.round(passCache.pass.peak / 1000) * 1000);
    positionSatellitePanel();
  });
  const atPeak = (pass) => !live && Math.abs(pass.peak - current) < 1000;

  async function syncOrbits() {
    if (
      document.hidden ||
      !navigator.onLine ||
      !(prefs.layers.satellites || trackingId || activePanel === 'satPanel')
    )
      return;
    if (await catalog.refresh()) {
      refresh(true);
      if (activePanel === 'satPanel') hams.render();
    }
  }
  window.addEventListener('online', syncOrbits);
  setInterval(syncOrbits, 900000);
  function updateSatellites() {
    positions.clear();
    let old = false;
    for (const sat of Orbits.list) {
      const orbit = catalog.orbits.get(sat.id);
      const p = Orbits.position(orbit, current, prefs.home);
      if (p) {
        positions.set(sat.id, p);
        if (Math.abs(current - orbit.epoch) > 2 * GeoLine.day) old = true;
      }
      if (activePanel === 'satPanel') {
        text('el-' + sat.id, p ? degrees(p.elevation) : '—');
        $('el-' + sat.id).classList.toggle('above', p?.elevation >= 0);
      }
    }
    const limited = positions.size < Orbits.list.length;
    if (activation && !positions.has(activation.number)) {
      const p = Orbits.position(catalog.orbits.get(activation.number), current, prefs.home);
      if (p) positions.set(p.id, { ...p, name: activation.satellite });
    }
    $('satButton').classList.toggle('limited', prefs.layers.satellites && (old || limited));
    if (activePanel === 'satPanel') {
      let status = (catalog.failed ? 'Last saved' : 'CelesTrak') + ' · ' + stamp(catalog.checked);
      if (catalog.loading) status = 'Updating orbits from CelesTrak…';
      else if (limited) status += '. Positions unavailable more than 7 days from each orbit epoch.';
      else if (old) status += '. Reduced accuracy beyond 48 hours from epoch.';
      text('satSource', status);
      $('satSource').classList.toggle('limited', limited || old || catalog.failed);
    }
    if (trackingId) updateSatelliteDetail();
  }

  function positionSatellitePanel() {
    const p = positions.get(trackingId);
    if (!p || !loaded) return;
    if (
      atlas.x(p.lon) < 20 ||
      atlas.x(p.lon) > atlas.w - 20 ||
      atlas.y(p.lat) < 14 ||
      atlas.y(p.lat) > atlas.h - 14
    )
      atlas.focus(p);
    $('satDetails').classList.toggle('east', atlas.x(p.lon) < atlas.w / 2);
  }
  function inspectSatellite(id, alert = null) {
    const satellite = Orbits.list.find((s) => s.id === id);
    if (!satellite && !alert) return;
    openPanel('satDetails');
    activation = alert;
    trackingId = id;
    text('satName', alert?.satellite ?? satellite.name);
    text('satAlias', (satellite?.alias ?? 'NORAD') + ' · ' + id);
    text('satHome', 'From ' + (prefs.call || prefs.home.name));
    hide('satRadio', !satellite);
    if (satellite) text('satRadio', satellite.mode + ' · Nominal downlink ' + satellite.downlink + ' MHz');
    hide('hamsPreview', !alert);
    if (alert) {
      text('hamsOperator', alert.call + ' · ' + alert.grids);
      text('hamsWindow', alert.schedule);
      text('hamsRadio', alert.radio);
      text('hamsComment', alert.comment);
      text('hamsOverlap', (alert.overlap ? 'In range ' : '') + alert.visibility);
      $('hamsOverlap').classList.toggle('above', !!alert.overlap);
      $('hamsUrl').href = alert.url;
    }
    refresh(true);
    positionSatellitePanel();
    syncOrbits();
  }
  function updateSatelliteDetail() {
    const orbit = catalog.orbits.get(trackingId);
    const p = positions.get(trackingId);
    hide('satData', !p);
    hide('satMissing', !!p);
    text('satEpoch', orbit ? 'Orbit epoch · ' + stamp(orbit.epoch) : 'No orbit data');
    if (!p) {
      track = [];
      text(
        'satMissing',
        'No prediction for this time. Positions require orbital data within seven days of the displayed date.'
      );
      return;
    }
    const above = p.elevation >= 0;
    track = Orbits.track(orbit, current);
    text('satGrid', GeoLine.grid(p));
    text('satCoords', GeoLine.coordinates(p));
    text('satVisible', above ? 'Above horizon' : 'Below horizon');
    for (const id of ['satVisible', 'satEl']) $(id).classList.toggle('above', above);
    text('satAz', degrees(p.azimuth));
    text('satEl', degrees(p.elevation));
    text('satAlt', distance(p.altitude));
    text('satRange', distance(p.range));
    text(
      'satLegend',
      (track.length > 1 ? 'Track · next ' + Math.ceil((track.length - 1) / 4) + ' min. ' : '') +
        'Dashed ring · radio horizon.'
    );
    const fixed = orbit.mode === 'GEO';
    text('passTitle', fixed ? 'Geostationary' : above ? 'Current pass' : 'Next pass');
    // Cache the pass until loss of signal. Skip the day-long search during fast playback.
    if (playing || fixed) passCache = null;
    else if (
      passCache?.orbit !== orbit || passCache.home !== prefs.home ||
      current < passCache.from || current >= passCache.until
    ) {
      const pass = Orbits.nextPass(orbit, current, prefs.home);
      passCache = { orbit, home: prefs.home, pass, from: current, until: pass?.set ?? current + 300000 };
    }
    const pass = passCache?.pass;
    hide('passData', !pass);
    hide('passNote', !!pass);
    if (pass) {
      const first = dateUTC(pass.rise),
        last = dateUTC(pass.set);
      text('passDate', (first === last ? first : first + '–' + last) + ' UTC');
      const time = (ms) => GeoLine.iso(Math.round(ms / 1000) * 1000).slice(11, 19);
      text('satRise', time(pass.rise));
      text('satPeak', time(pass.peak));
      text('satSet', time(pass.set));
      text('passPreview', atPeak(pass) ? 'Return to live time' : 'View peak at ' + degrees(pass.max));
    } else {
      text('passDate', '');
      text(
        'passNote',
        fixed
          ? 'Nearly stationary above the equator.'
          : playing
            ? 'Pause to calculate the next pass.'
            : current + GeoLine.day > orbit.epoch + Orbits.maxAge
              ? 'Limited prediction window.'
              : 'No pass in the next 24 hours.'
      );
    }
  }

  function row(name, aside, action, icon) {
    const b = document.createElement('button');
    b.className = 'row action';
    b.innerHTML = '<span></span><small></small>' + svg(icon);
    b.querySelector('span').textContent = name;
    b.querySelector('small').textContent = aside;
    b.onclick = action;
    return b;
  }
  function openPicker(target) {
    searchFor = target;
    lastPlace = null;
    openPanel('picker');
    $('picker').querySelector('h2').textContent =
      target === 'home'
        ? 'Home station'
        : target === 'map'
          ? 'Find on map'
          : 'Replace ' + prefs.dials[target].name;
    $('query').value = '';
    $('query').focus();
    search();
  }
  function choose(p) {
    if (searchFor === 'map') {
      inspect(p);
      return;
    }
    if (searchFor === 'home') prefs.home = location(p);
    else prefs.dials[searchFor] = location(p);
    applySettings();
    openPanel('settingsPanel');
  }
  function search() {
    const q = normalize($('query').value.trim());
    if (q === lastPlace) return;
    lastPlace = q;
    const coords = GeoLine.locator(q);
    if (coords) matches = [location(coords)];
    else if (!q)
      matches = [
        prefs.home,
        ...prefs.dials,
        city('Singapore'),
        city('Auckland'),
        city('Paris'),
        city('Honolulu'),
      ];
    else {
      const check = (p) => searchNames.get(p);
      const starts = cities.filter((p) => check(p).startsWith(q));
      matches =
        starts.length >= 10
          ? starts
          : starts.concat(cities.filter((p) => check(p).includes(q) && !check(p).startsWith(q)));
      matches.sort((a, b) => Number(normalize(b.name) === q) - Number(normalize(a.name) === q));
    }
    matches = matches
      .slice(0, 11)
      .filter((p, i, all) => all.findIndex((r) => r.lat === p.lat && r.lon === p.lon) === i)
      .slice(0, 10);
    $('results').replaceChildren(
      ...matches.map((p) => row(p.name, p.region || GeoLine.coordinates(p), () => choose(p), 'right'))
    );
    if (!matches.length) {
      const message = document.createElement('p');
      message.textContent = 'No match. Try a nearby city or use latitude and longitude.';
      $('results').append(message);
    }
  }
  $('query').oninput = search;
  $('query').onkeydown = (e) => {
    if (e.key === 'Enter' && matches.length) {
      e.preventDefault();
      choose(matches[0]);
    }
    if (e.key === 'ArrowDown') $('results').firstElementChild?.focus();
  };
  listen('findButton', () => (activePanel === 'picker' ? closePanel(true) : openPicker('map')));
  listen('settingsButton', () => toggle('settingsPanel'));
  listen('setStation', () => openPicker('home'));
  listen('info', () => openPanel('about'));
  listen('layerButton', () => toggle('layerPanel'));
  listen('restore', () => {
    prefs = defaults();
    atlas.reset();
    applySettings();
    notice('Default map and clocks restored');
  });
  $('call').oninput = () => {
    const call = $('call')
      .value.toUpperCase()
      .replace(/[^A-Z0-9/-]/g, '');
    $('call').value = call;
    prefs.call = call;
    updateHome();
    save();
    repaint();
  };
  $('units').onchange = () => {
    prefs.unit = $('units').value;
    save();
  };
  $('band').onchange = () => {
    prefs.band = Number($('band').value);
    applySettings();
  };
  const sections = {
    'Solar clock': {
      shading: 'Day & night',
      line: 'Gray line',
      sun: 'Sun position',
      moon: 'Moon position & phase',
      follow: 'Follow the Sun',
    },
    Geography: {
      peters: 'Gall–Peters (experimental)',
      cities: 'City names',
      borders: 'Country borders',
      grid: 'Latitude & longitude',
    },
    'Amateur radio': {
      home: 'Home station',
      satellites: 'Ham satellites',
      maidenhead: 'Maidenhead grid',
      beacons: 'Beacon schedule',
    },
  };
  for (const [title, layers] of Object.entries(sections)) {
    const heading = document.createElement('h3');
    heading.textContent = title;
    $('layerRows').append(heading);
    for (const [id, label] of Object.entries(layers)) {
      const row = document.createElement('label');
      row.className = 'row';
      row.textContent = label;
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.id = 'layer-' + id;
      input.setAttribute('role', 'switch');
      input.onchange = () => {
        prefs.layers[id] = input.checked;
        if (id === 'follow') atlas.offset = 0;
        applySettings();
        if (id === 'beacons' && input.checked) $('beaconBand').scrollIntoView({ block: 'nearest' });
      };
      row.append(input);
      $('layerRows').append(row);
    }
  }
  function updateHome() {
    const grid = GeoLine.grid(prefs.home);
    const name = prefs.home.name === grid ? 'Home' : prefs.home.name;
    text('stationName', prefs.call || name);
    text('stationGrid', grid);
    $('setStation').querySelector('span').textContent = name + ' · ' + grid;
  }
  function applySettings(persist = true) {
    document.body.classList.toggle('peters', prefs.layers.peters);
    mapLabels = labels();
    updateHome();
    $('call').value = prefs.call;
    $('units').value = prefs.unit;
    $('band').value = prefs.band;
    hide('beaconBand', !prefs.layers.beacons);
    hide('beaconStatus', !prefs.layers.beacons);
    $('satEnabled').checked = prefs.layers.satellites;
    $('satButton').classList.toggle('enabled', prefs.layers.satellites);
    $('satButton').classList.remove('limited');
    for (const s of Orbits.list) $('show-' + s.id).checked = prefs.satelliteIds.includes(s.id);
    for (const [id, on] of Object.entries(prefs.layers)) $('layer-' + id).checked = on;
    $('clockList').replaceChildren(
      ...prefs.dials.map((p, i) => row(p.name, p.region, () => openPicker(i), 'pen'))
    );
    if (persist) save();
    refresh(true);
    syncOrbits();
  }

  // Time travel always freezes an absolute instant. A time lapse advances from
  // monotonic elapsed time so its speed is independent of render frame rate.
  const earliest = Date.UTC(1901, 0, 1),
    latest = Date.UTC(2100, 0, 1) - 1000;
  let animationId, startReal, startSim;
  function setPlaying(on) {
    const paused = playing && !on;
    playing = on;
    cancelAnimationFrame(animationId);
    $('playButton').innerHTML = svg(on ? 'pause' : 'play');
    $('playButton').title = on ? 'Pause time lapse' : 'Play time lapse';
    $('playButton').setAttribute('aria-label', $('playButton').title);
    if (on) {
      startReal = performance.now();
      startSim = current;
      animationId = requestAnimationFrame(animate);
    }
    if (paused && trackingId) updateSatelliteDetail();
  }
  function animate(now) {
    if (!playing) return;
    current = Math.min(latest, startSim + (now - startReal) * Number($('speed').value));
    refresh();
    if (current >= latest) setPlaying(false);
    else animationId = requestAnimationFrame(animate);
  }
  function travel(ms) {
    if (!Number.isFinite(ms)) return;
    setPlaying(false);
    live = false;
    current = GeoLine.clamp(ms, earliest, latest);
    hide('timePanel', false);
    document.body.classList.add('traveling');
    $('status').querySelector('b').textContent = 'Sim';
    $('status').title = 'Return to live time';
    $('status').setAttribute('aria-label', 'Return to live time');
    refresh(true);
  }
  function goLive() {
    if (activation) {
      activation = null;
      closePanel();
    }
    setPlaying(false);
    live = true;
    hide('timePanel', true);
    document.body.classList.remove('traveling');
    $('status').querySelector('b').textContent = 'Live';
    $('status').title = 'Explore the date and time';
    $('status').setAttribute('aria-label', 'Live time');
    refresh(true);
  }
  function toggleTime() {
    if (live) travel(Date.now());
    else goLive();
  }
  listen('utc', toggleTime);
  listen('status', toggleTime);
  listen('travel', toggleTime);
  listen('liveButton', goLive);
  listen('playButton', () => setPlaying(!playing));
  $('timeline').oninput = () =>
    travel(Math.floor(current / GeoLine.day) * GeoLine.day + Number($('timeline').value) * 60000);
  $('speed').onchange = () => {
    if (playing) setPlaying(true);
  };
  function editTime() {
    const date = Date.parse($('travelDate').value + 'T' + $('travelTime').value + 'Z');
    if (!Number.isFinite(date) || date < earliest || date > latest) {
      notice('Choose a date from 1901 to 2099 and a valid time.');
      refresh(true);
      return;
    }
    travel(date);
  }
  $('travelDate').onchange = editTime;
  $('travelTime').onchange = editTime;
  listen('zoomIn', () => atlas.zoomTo(atlas.zoom * 1.5));
  listen('zoomOut', () => atlas.zoomTo(atlas.zoom / 1.5));
  listen('recenter', () => {
    atlas.reset();
    closePanel();
  });

  const native = window.webkit?.messageHandlers?.geoline;
  function fullState(on) {
    $('fullButton').innerHTML = svg(on ? 'contract' : 'expand');
    $('fullButton').title = on ? 'Exit full screen (F)' : 'Full screen (F)';
    $('fullButton').setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
  }
  async function toggleFull() {
    if (native) {
      native.postMessage('fullscreen');
      return;
    }
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.webkitFullscreenElement) document.webkitExitFullscreen();
      else if (document.documentElement.requestFullscreen)
        await document.documentElement.requestFullscreen();
      else if (document.documentElement.webkitRequestFullscreen)
        document.documentElement.webkitRequestFullscreen();
      else throw new Error('unsupported');
    } catch {
      notice('Full screen is unavailable in this view. Open the clock in its own window.');
    }
  }
  window.addEventListener('native-fullscreen', (e) => fullState(e.detail));
  document.addEventListener('fullscreenchange', () => fullState(!!document.fullscreenElement));
  document.addEventListener('webkitfullscreenchange', () => fullState(!!document.webkitFullscreenElement));
  listen('fullButton', toggleFull);

  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape') {
      if (activePanel) closePanel(true);
      else if (!live) goLive();
      return;
    }
    if (activePanel && e.key === 'Tab') {
      const controls = [...$(activePanel).querySelectorAll('button,select,input,a[href]')].filter(
        (el) => el.offsetWidth > 0
      );
      const first = controls[0],
        last = controls.at(-1);
      if (e.shiftKey && e.target === first) {
        e.preventDefault();
        last.focus();
      }
      if (!e.shiftKey && e.target === last) {
        e.preventDefault();
        first.focus();
      }
      return;
    }
    if (e.target.matches('input,select')) return;
    const k = e.key.toLowerCase();
    if (k === 'f') toggleFull();
    else if (k === 'l') toggle('layerPanel');
    else if (k === 'o') toggleSatellites();
    else if (k === 's') toggle('settingsPanel');
    else if (k === '/') openPicker('map');
    else if (k === 't') {
      closePanel();
      toggleTime();
    } else if (k === '?') toggle('about');
    else if (activePanel) return;
    else if (k === '+' || k === '=') $('zoomIn').click();
    else if (k === '-') $('zoomOut').click();
    else if (k === '0') $('recenter').click();
    else if (k === 'enter' && e.target === $('map')) inspect(atlas.at(atlas.w / 2, atlas.h / 2));
    else if (k.startsWith('arrow')) {
      atlas.offset = GeoLine.wrap(
        atlas.offset + (((k === 'arrowright') - (k === 'arrowleft')) * 12) / atlas.zoom
      );
      atlas.north += (((k === 'arrowup') - (k === 'arrowdown')) * 10) / atlas.zoom;
      atlas.update();
    } else return;
    e.preventDefault();
  });
  applySettings(false);
})();
