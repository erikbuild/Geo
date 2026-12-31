const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const buildSite = require('../scripts/site.cjs');

test('Pages publishes the three static pages without the embedded clock or its data', (t) => {
  const output = fs.mkdtempSync(path.join(os.tmpdir(), 'geoline-site-'));
  t.after(() => fs.rmSync(output, { recursive: true, force: true }));
  buildSite(output);
  const files = fs.readdirSync(output, { recursive: true });
  const read = (name) => fs.readFileSync(path.join(output, name), 'utf8');
  assert.equal(read('CNAME').trim(), 'geoline.app');
  assert.deepEqual(files.filter(f => f.endsWith('.html')).sort(),
    ['index.html', 'privacy/index.html', 'support/index.html']);
  assert.deepEqual(files.filter(f => /^(src|api)$|\.(?:js|json)$/.test(f)), []);
  for (const page of ['', 'support/', 'privacy/']) {
    const html = read(page + 'index.html');
    assert.doesNotMatch(html, /<(?:script|iframe|canvas)\b/i);
    assert.ok(html.includes('rel="canonical" href="https://geoline.app/' + page + '"'));
    if (page) assert.match(html, /href="mailto:company@brewed3d\.com\?/);
    for (const [, ref] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
      if (/^(https:|mailto:)/.test(ref)) continue;
      const target = new URL(ref, 'https://geoline.app/' + page).pathname.slice(1);
      const file = !target || target.endsWith('/') ? target + 'index.html' : target;
      assert.ok(files.includes(file), page + ' links to missing ' + file);
    }
  }
});
