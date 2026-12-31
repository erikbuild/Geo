const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { chromium } = require('playwright-core');
const buildSite = require('../scripts/site.cjs');

const base = new URL(process.argv[2] || 'https://geoline.app/');
const widths = [320, 375, 390, 500, 650, 651, 768, 844, 900, 901, 1024, 1280, 1440, 1920];

async function checkSite(browser, output) {
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('requestfailed', (r) => errors.push(r.url()));
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url());
  });
  page.on('request', (r) => {
    const url = new URL(r.url());
    if (url.origin !== base.origin || url.pathname.startsWith('/api/')) errors.push(r.url());
  });
  if (output) {
    // Resolve directory links the same way as Pages, without opening a local server.
    const files = new Set(fs.readdirSync(output, { recursive: true }));
    await page.route('**/*', (route) => {
      const url = new URL(route.request().url());
      const file = url.pathname.slice(1) + (url.pathname.endsWith('/') ? 'index.html' : '');
      if (url.origin !== base.origin || !files.has(file)) return route.fulfill({ status: 404 });
      return route.fulfill({ path: path.join(output, file) });
    });
  }

  async function checkPage(ref, current) {
    const url = new URL(ref, base);
    await page.waitForURL(url.href, { waitUntil: 'networkidle' });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].map(img => {
        img.loading = 'eager';
        return img.decode();
      }));
    });
    assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'), 'https://geoline.app' + url.pathname);
    assert.equal(await page.locator('nav [aria-current]').textContent(), current);
    assert.equal(await page.locator('script, canvas, iframe').count(), 0);
    if (ref) assert.match(await page.locator('a.contact').getAttribute('href'), /^mailto:company@brewed3d\.com\?/);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 800 });
      const fits = await page.evaluate(() => {
        const brand = document.querySelector('.brand').getBoundingClientRect();
        const links = document.querySelector('nav .links').getBoundingClientRect();
        return document.documentElement.scrollWidth <= innerWidth && brand.right < links.left &&
          [...document.querySelectorAll('h1, h2, h3, a, main img')].every(el => {
            const box = el.getBoundingClientRect();
            return box.left >= 0 && box.right <= innerWidth;
          });
      });
      assert.ok(fits, current + ' overflows at ' + width);
    }
  }

  await page.goto(base.href);
  await checkPage('', 'GeoLine');
  assert.equal(await page.getByRole('link', { name: 'Support GeoLine on Ko-fi' }).getAttribute('href'),
    'https://ko-fi.com/erikbuild');
  await page.locator('.primary').click();
  await page.waitForURL(new URL('#apps', base).href);
  assert.equal(await page.locator('#apps h3').count(), 3);
  await page.locator('a[href="support/#beta"]').click();
  await checkPage('support/#beta', 'Support');
  assert.ok(await page.locator('#beta:target').isVisible());
  await page.locator('details:nth-of-type(2) summary').click();
  assert.ok(await page.locator('details:nth-of-type(2) p').isVisible());
  await page.locator('footer a[href="../privacy/"]').click();
  await checkPage('privacy/', 'Privacy');
  await page.locator('.brand').click();
  await page.waitForURL(base.href, { waitUntil: 'networkidle' });
  assert.ok(await page.locator('.intro h1').isVisible());
  assert.deepEqual(errors, []);
  console.log('Homepage, support and privacy passed at ' + widths.length + ' widths on ' +
    (output ? 'the local Pages build' : base.href));
}

(async () => {
  const browser = await chromium.launch({ channel: 'chrome' });
  const output = process.argv[2] ? null : fs.mkdtempSync(path.join(os.tmpdir(), 'geoline-site-'));
  try {
    if (output) buildSite(output);
    await checkSite(browser, output);
  } finally {
    await browser.close();
    if (output) fs.rmSync(output, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
