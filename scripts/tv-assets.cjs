// Build layered Apple TV icons and top shelf art from GeoLine's existing mark and map.
const fs = require('node:fs');
const sharp = require('sharp');
const base = 'tvOS/Assets.xcassets';
const brand = base + '/App Icon & Top Shelf Image.brandassets';
const mark = fs.readFileSync('assets/mark.svg', 'utf8');
const info = { author: 'xcode', version: 1 };
function describe(dir, contents = {}) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(dir + '/Contents.json', JSON.stringify({ info, ...contents }, null, 2) + '\n');
}
function logo(size, x, y) {
  return mark.replace(
    '<svg ',
    '<svg x="' + x + '" y="' + y + '" width="' + size + '" height="' + size + '" '
  );
}
function image(width, height, body) {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${body}</svg>`
  );
}
const sky = `<defs><radialGradient id="space" cy="40%" r="75%">
   <stop stop-color="#1e3e62"/><stop offset="1" stop-color="#050913"/></radialGradient></defs>
   <rect width="100%" height="100%" fill="url(#space)"/>`;
async function set(dir, scales, render) {
  describe(dir, { images: scales.map((n) => ({ filename: n + 'x.png', idiom: 'tv', scale: n + 'x' })) });
  for (const n of scales)
    await render(n)
      .png()
      .toFile(dir + '/' + n + 'x.png');
}
async function build() {
  describe(base);
  const assets = [];
  for (const [name, w, h, scales] of [
    ['App Icon', 400, 240, [1, 2]],
    ['App Store', 1280, 768, [1]],
  ]) {
    const filename = name + '.imagestack';
    assets.push({ filename, idiom: 'tv', role: 'primary-app-icon', size: w + 'x' + h });
    const layers = ['Orbit', 'Sky'].map((s) => ({ filename: s + '.imagestacklayer' }));
    describe(brand + '/' + filename, { layers });
    for (const [i, layer] of layers.entries()) {
      const dir = brand + '/' + filename + '/' + layer.filename;
      describe(dir);
      await set(dir + '/Content.imageset', scales, (n) => {
        const side = Math.round(0.81 * n * h);
        const svg = image(w * n, h * n, i === 0 ? logo(side, (w * n - side) / 2, (h * n - side) / 2) : sky);
        return i === 0 ? sharp(svg) : sharp(svg).removeAlpha();
      });
    }
  }
  for (const [name, w, role] of [
    ['Top Shelf', 1920, 'top-shelf-image'],
    ['Top Shelf Wide', 2320, 'top-shelf-image-wide'],
  ]) {
    const filename = name + '.imageset';
    assets.push({ filename, idiom: 'tv', role, size: w + 'x720' });
    await set(brand + '/' + filename, [1, 2], (n) => {
      const width = w * n,
        height = 720 * n;
      const shade = `<rect width="100%" height="100%" fill="#040f20" opacity=".42"/>`;
      const art = image(width, height, shade + logo(380 * n, (width - 380 * n) / 2, 170 * n));
      return sharp('assets/night.webp')
        .resize(width, height, { position: 'center' })
        .composite([{ input: art }])
        .removeAlpha()
        .png({ palette: true, quality: 90 });
    });
  }
  describe(brand, { assets });
  await set(base + '/Mark.imageset', [1, 2], (n) => sharp(Buffer.from(mark)).resize(72 * n));
}
build().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
