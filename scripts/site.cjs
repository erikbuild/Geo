// Publish only the product pages and their artwork. The root index.html and
// JavaScript belong to the iPhone and Mac app bundles.
const fs = require('node:fs');
const path = require('node:path');

function buildSite(output) {
  const copy = (source, destination = source) => {
    const file = path.join(output, destination);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.copyFileSync(path.join(__dirname, '..', source), file);
  };
  for (const file of ['index.html', 'guide.css', 'home.css', 'iphone.png', 'support/index.html', 'privacy/index.html'])
    copy('site/' + file, file);
  for (const file of ['CNAME', '.nojekyll', 'assets/mark.svg', 'assets/night.webp']) copy(file);
  for (const name of ['inter', 'space-grotesk']) {
    copy('assets/fonts/' + name + '.woff2');
    copy('assets/fonts/' + name + '-LICENSE.txt');
  }
  copy('docs/clock.jpg', 'mac.jpg');
  copy('docs/apple-tv.jpg', 'apple-tv.jpg');
}

if (require.main === module) {
  const output = path.join(__dirname, '../build/site');
  fs.rmSync(output, { recursive: true, force: true });
  buildSite(output);
}
module.exports = buildSite;
