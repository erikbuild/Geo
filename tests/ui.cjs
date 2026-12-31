const { chromium } = require('playwright-core');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const sharp = require('sharp');
const seed = require('../assets/orbits.js');

const input = process.argv[2] || 'index.html';
const url = input.startsWith('https://') ? input : pathToFileURL(input).href;

async function testGuides(browser) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('requestfailed', (r) => errors.push(r.url()));
  for (const path of ['support', 'privacy']) {
    const target = new URL(path + '/' + (url.startsWith('file:') ? 'index.html' : ''), url);
    await page.goto(target.href);
    assert.equal(await page.locator('link[rel="canonical"]').getAttribute('href'), 'https://geoline.app/' + path + '/');
    assert.match(await page.locator('a.contact').getAttribute('href'), /^mailto:company@brewed3d\.com\?/);
    assert.equal(await page.locator('nav a[aria-current]').textContent(), path === 'support' ? 'Support' : 'Privacy');
    if (path === 'support') {
      await page.locator('details:nth-of-type(2) summary').click();
      assert.ok(await page.locator('details:nth-of-type(2) p').isVisible());
    }
    for (const width of [320, 390, 844, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), path + ' at ' + width);
    }
  }
  assert.deepEqual(errors, []);
  await page.close();
}

async function testActivations(browser) {
  const { alert, now, pass } = require('./alert-fixture.cjs');
  const other = {
    ...alert, id: '22222222-2222-4222-8222-222222222222', satellite: { name: 'Other', number: 99999 },
  };
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(7000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.setFixedTime(new Date(now));
  await page.route('https://celestrak.org/**', (r) => r.abort());
  let requests = 0;
  await page.route('**/api/alerts.json', (r) => {
    requests++;
    return requests === 1 ? r.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: { checked: now, data: [alert, other] },
    }) : r.abort();
  });
  await page.goto(url, { timeout: 35000 });
  await page.waitForSelector('#zoomOut:disabled', { timeout: 15000 });
  const click = (q) => page.locator(q).first().click();
  const read = (q) => page.locator(q).first().textContent();
  const open = async () => {
    await click('#satButton');
    await click('#hamsTab');
    await page.waitForSelector('.activation');
  };
  await open();
  assert.equal(await read('#hamsCount'), '2');
  assert.equal(await page.locator('.activation').count(), 2);
  assert.equal(await page.locator('.activation button').count(), 1);
  assert.equal(await page.locator('.activation img').count(), 0);
  assert.equal(await read('.activation p'), alert.comment);
  assert.match(await read('#inspect-25544 em'), /1 alert/);
  assert.match(await read('#hamsList'), /Orbit unavailable/);
  await click('#hamsLocal');
  assert.equal(await page.locator('.activation').count(), 1);
  await click('.activation button');
  assert.equal(await read('#satName'), 'ISS');
  assert.equal(await read('#hamsOperator'), 'TEST/P · FN31PR / FN32');
  assert.equal(await page.locator('#hamsUrl').getAttribute('href'), 'https://hams.at/alerts/' + alert.id);
  assert.equal(await read('#satVisible'), 'Above horizon');
  assert.ok(Math.abs(Date.parse(await page.locator('#utcTime').getAttribute('datetime')) - pass.peak) < 1100);
  await click('#satBack');
  assert.ok(await page.isVisible('#hamsPanel'));
  assert.ok(!(await page.isVisible('#timePanel')));
  await page.keyboard.press('Escape');
  await click('#travel');
  await page.fill('#travelTime', '10:33');
  const before = await read('#utcTime');
  await open();
  await click('.activation button');
  await click('#satDetails .x');
  assert.equal(await read('#utcTime'), before);
  assert.equal(requests, 1);
  await click('#liveButton');
  await page.clock.setFixedTime(new Date(now + 16 * 60000));
  await open();
  await page.waitForFunction(() => document.querySelector('#hamsStatus').textContent.startsWith('Saved'));
  assert.equal(requests, 2);
  await page.keyboard.press('Escape');
  await page.clock.setFixedTime(new Date(now + 25 * 3600000));
  await click('#satButton');
  await click('#hamsTab');
  await page.waitForFunction(() => document.querySelector('#hamsStatus').textContent === 'Offline');
  assert.equal(await page.locator('.activation').count(), 0);
  assert.deepEqual(errors, []);
  await page.close();
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    if (!url.endsWith('GeoLine.html')) await testGuides(browser);
    await testActivations(browser);
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      timezoneId: 'America/Denver',
    });
    const page = await context.newPage();
    // Exercise the offline snapshot, even when the real feed is newer.
    await page.route('https://celestrak.org/**', (request) => request.abort());
    await page.route('**/api/alerts.json', (request) => request.abort());
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push(r.status() + ' ' + r.url());
    });
    page.setDefaultTimeout(6500);
    await page.goto(url, { waitUntil: 'load', timeout: 35000 });
    await page.waitForSelector('#zoomOut:disabled', { timeout: 15000 });
    assert.deepEqual(errors, []);
    assert.equal(await page.locator('.dial').count(), 6);
    const read = (q) => page.locator(q).textContent();
    const visible = (q) => page.locator(q).isVisible();
    const click = (q) => page.locator(q).first().click();
    const esc = () => page.keyboard.press('Escape');
    assert.equal(await page.title(), 'GeoLine · World Clock for Amateur Radio');
    assert.equal(await read('.brand h1'), 'GeoLine');
    assert.equal(await read('#about h2'), 'About GeoLine');
    assert.deepEqual(await page.locator('#about a').evaluateAll((links) => links.map((a) => a.href)), [
      'https://github.com/erikbuild/GeoLine',
      'https://geoline.app/support/',
      'https://geoline.app/privacy/',
    ]);
    const utc = await read('#utcTime');
    await page.waitForFunction((t) => document.querySelector('#utcTime').textContent !== t, utc);
    await click('#travel');
    const sample = new Date(seed.checked).toISOString();
    await page.fill('#travelDate', sample.slice(0, 10));
    await page.fill('#travelTime', sample.slice(11, 16));
    await click('#satButton');
    assert.equal(await page.locator('#satList input').count(), 12);
    assert.equal(await page.locator('#satList input:checked').count(), 6);
    assert.match(await read('#el-25544'), /°$/);
    await click('#show-61781');
    await esc();
    // Click QO-100 at its geostationary longitude, then hide the layer
    // and check the same canvas area returns to ordinary map selection.
    const map = await page.locator('#map').boundingBox();
    const equator = () =>
      page.mouse.click(map.width * (0.5 + 25.8 / 360), map.y + map.height * (0.5 + 7 / 161));
    await equator();
    assert.ok(await visible('#satDetails'));
    assert.equal(await read('#satName'), 'QO-100');
    assert.equal(await read('#passTitle'), 'Geostationary');
    assert.ok(!(await visible('#passPreview')));
    assert.match(await read('#satAlt'), /^35,\d{3} km$/);
    await click('#satBack');
    await click('#satEnabled');
    await esc();
    await page.waitForTimeout(60);
    await equator();
    assert.ok(await visible('#detail'));
    await esc();
    await click('#layerButton');
    assert.equal(await page.isChecked('#layer-satellites'), false);
    await click('#layer-satellites');
    await esc();
    await page.keyboard.press('o');
    assert.ok(await page.isChecked('#satEnabled'));
    await click('#inspect-25544');
    assert.equal(await read('#satName'), 'ISS');
    assert.match(await read('#satRadio'), /437\.800 MHz/);
    assert.match(await read('#satLegend'), /45 min/);
    const peak = await read('#satPeak');
    assert.match(peak, /^\d\d:\d\d:\d\d$/);
    await click('#passPreview');
    assert.equal(await read('#utcTime'), peak);
    assert.equal(await read('#satVisible'), 'Above horizon');
    assert.equal(await read('#passTitle'), 'Current pass');
    assert.ok(parseFloat(await read('#satEl')) > 0);
    await click('#playButton');
    await page.waitForFunction(() => document.getElementById('passNote').textContent.includes('Pause'));
    await click('#playButton');
    assert.ok(await visible('#passPreview'));
    await page.fill('#travelDate', '1902-01-01');
    assert.ok(await visible('#satMissing'));
    assert.ok(!(await visible('#satData')));
    await click('#satBack');
    assert.match(await read('#satSource'), /7 days/);
    assert.equal(await read('#el-25544'), '—');
    await esc();
    await page.fill('#travelDate', '2026-06-21');
    await page.fill('#travelTime', '12:00');
    assert.equal(await read('#utcTime'), '12:00:00');
    assert.deepEqual(await page.locator('.clockRow time').allTextContents(), [
      '05:00',
      '08:00',
      '13:00',
      '16:00',
      '21:00',
      '22:00',
    ]);
    const pixels = await page.locator('#map').screenshot();
    const stats = await sharp(pixels).stats();
    assert.ok(
      stats.channels.every((channel) => channel.stdev > 24),
      'Clock has a detailed, illuminated map'
    );
    await click('.dial:nth-child(5)');
    assert.equal(await read('#placeName'), 'Tokyo');
    assert.equal(await read('#bearing'), '333°');
    await click('[data-long=true]');
    assert.equal(await read('#bearing'), '153°');
    await esc();
    assert.ok(!(await visible('#detail')));
    await click('#playButton');
    await page.waitForFunction(() => document.querySelector('#utcTime').textContent !== '12:00:00');
    await click('#playButton');
    await page.fill('#travelTime', '00:00');
    await click('#layerButton');
    await click('#layer-maidenhead');
    await click('#layer-follow');
    await click('#layer-beacons');
    assert.match(await read('#beaconStatus'), /4U1UN/);
    await page.selectOption('#band', '4');
    assert.match(await read('#beaconStatus'), /CS3B/);
    await esc();
    await click('#liveButton');
    assert.ok(!(await visible('#timePanel')));
    await click('#settingsButton');
    await page.fill('#call', 'w1test');
    await page.selectOption('#units', 'mi');
    await click('#setStation');
    await page.fill('#query', 'FN31pr');
    await page.keyboard.press('Enter');
    assert.equal(await read('#stationGrid'), 'FN31pr');
    assert.equal(await read('#stationName'), 'W1TEST');
    await click('#clockList button');
    await page.fill('#query', 'Paris');
    await click('#results button');
    // A returning offline user should retain their station across the rename.
    await page.evaluate(() => {
      const prefs = localStorage.getItem('geoline.preferences.v1');
      if (!prefs) throw new Error('Missing GeoLine preferences');
      localStorage.setItem('geo.preferences.v1', prefs);
      localStorage.removeItem('geoline.preferences.v1');
    });
    await page.reload();
    await page.waitForSelector('#zoomOut:disabled');
    assert.equal(await read('.dial:first-child .clockCity'), 'Paris');
    assert.equal(await read('#stationGrid'), 'FN31pr');
    assert.equal(await read('#stationName'), 'W1TEST');
    await click('#satButton');
    assert.ok(await page.isChecked('#show-61781'));
    await esc();
    await click('#findButton');
    await page.fill('#query', '-33.86, 151.2');
    await page.keyboard.press('Enter');
    assert.match(await read('#distance'), / mi$/);
    await esc();
    await click('#zoomIn');
    await page.waitForSelector('#zoomOut:enabled');
    await page.mouse.move(670, 400);
    await page.mouse.down();
    await page.mouse.move(860, 340, { steps: 5 });
    await page.mouse.up();
    assert.ok(!(await visible('#detail')));
    await click('#recenter');
    await page.waitForSelector('#zoomOut:disabled');
    await page.mouse.click(548, 304);
    assert.ok(await visible('#detail'));
    await esc();
    await click('#settingsButton');
    await click('#restore');
    await esc();
    assert.equal(await read('.dial:first-child .clockCity'), 'Los Angeles');
    await click('#fullButton');
    await page.waitForFunction(() => !!document.fullscreenElement);
    await click('#fullButton');
    await page.waitForFunction(() => !document.fullscreenElement);
    // Check the actual map controls and inverse projection, including a
    // cursor-anchored zoom in the North Pacific, away from city labels.
    assert.equal(await page.isChecked('#layer-peters'), false);
    await click('#layerButton');
    await click('#layer-peters');
    await esc();
    await page.reload();
    await page.waitForSelector('body.peters #zoomOut:disabled');
    assert.ok(await page.isChecked('#layer-peters'));
    const peters = await page.locator('#map').boundingBox();
    assert.ok(Math.abs(peters.width / peters.height - Math.PI / 2) < 0.001);
    const ruler = await page.locator('#ruler').boundingBox();
    assert.ok(Math.abs(peters.x - ruler.x) < 1 && Math.abs(peters.width - ruler.width) < 1);
    await click('#travel');
    await page.fill('#travelDate', sample.slice(0, 10));
    await page.fill('#travelTime', sample.slice(11, 16));
    await page.mouse.click(peters.x + peters.width * (0.5 + 25.8 / 360), peters.y + peters.height / 2);
    assert.ok(await visible('#satDetails'));
    assert.equal(await read('#satName'), 'QO-100');
    await esc();
    await click('#liveButton');
    await click('#layerButton');
    await click('#layer-satellites');
    await esc();
    const px = peters.x + peters.width / 8, py = peters.y + peters.height / 4;
    const checkPacific = async () => {
      await page.mouse.click(px, py);
      assert.ok(await visible('#detail'));
      const coords = await read('#placeCoords');
      const [lat, lon] = coords.match(/[\d.]+/g).map(Number);
      assert.ok(coords.includes('°N') && coords.includes('°W'));
      assert.ok(Math.abs(lat - 30) < 0.2 && Math.abs(lon - 135) < 0.4, coords);
      await esc();
    };
    await checkPacific();
    await page.mouse.wheel(0, -260);
    await page.waitForSelector('#zoomOut:enabled');
    await checkPacific();
    await click('#recenter');
    await page.waitForSelector('#zoomOut:disabled');
    await click('#settingsButton');
    await click('#restore');
    await esc();
    assert.equal(await page.isChecked('#layer-peters'), false);
    assert.equal((await page.locator('#map').boundingBox()).width, map.width);
    for (const [width, height] of [
      [1920, 1080],
      [1280, 720],
      [1101, 810],
      [1024, 768],
      [940, 630],
      [871, 970],
      [821, 600],
      [768, 1024],
      [728, 515],
      [390, 844],
      [375, 812],
      [360, 740],
      [320, 568],
      [844, 390],
    ]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(90);
      const layout = await page.evaluate(() => {
        const bounds = (q) => document.querySelector(q).getBoundingClientRect();
        return {
          width: bounds('#map').width,
          h: bounds('#map').height,
          bottom: bounds('#dials').bottom,
          overlaps:
            (bounds('.brand').right > bounds('.primary').left ||
              bounds('.primary').right > bounds('nav').left) &&
            Math.max(bounds('.brand').bottom, bounds('nav').bottom) > bounds('.primary').top,
          overflow: document.body.scrollWidth > innerWidth,
        };
      });
      assert.ok(
        !layout.overlaps &&
          !layout.overflow &&
          layout.h > 130 &&
          Math.abs(layout.bottom - height) < 1 &&
          layout.width === width,
        width + 'px ' + JSON.stringify(layout)
      );
      await click('#travel');
      assert.ok(
        await page.evaluate(() => {
          const a = document.querySelector('#travelTime').getBoundingClientRect();
          const b = document.querySelector('#liveButton').getBoundingClientRect();
          return (
            a.width > 72 &&
            a.right <= innerWidth &&
            b.right <= innerWidth &&
            (a.right <= b.left || a.bottom <= b.top || b.bottom <= a.top)
          );
        }),
        'Time picker at ' + width + 'px'
      );
      await click('#liveButton');
      if (width === 390 || width === 320 || width === 1280 || width === 844) {
        await click('#travel');
        await page.fill('#travelDate', sample.slice(0, 10));
        await page.fill('#travelTime', sample.slice(11, 16));
        await click('#satButton');
        await click('#inspect-25544');
        await click('#passPreview');
        const details = await page.locator('#satDetails').boundingBox();
        const controls = await page.locator('#timePanel').boundingBox();
        assert.ok(
          details.y + details.height <= controls.y || controls.y + controls.height <= details.y,
          'Satellite details clear of time controls at ' + width + 'px'
        );
        await click('#liveButton');
        await esc();
      }
    }
    assert.deepEqual(errors, []);
    console.log(
      'UI passed for ' +
        input +
        ' including live updates, satellites, Hams.at, pass previews, both projections, time travel, station, paths, beacons, settings persistence, gestures, fullscreen and 14 viewports.'
    );
  } finally {
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
