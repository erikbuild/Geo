// Optional rebuild of the bundled offline maps, search index, fonts and libraries.
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const sharp = require('sharp');
const { mesh } = require('topojson-client');
const world = require('world-atlas/countries-50m.json');

const nasa = 'https://assets.science.nasa.gov/content/dam/science/';
const sources = {
  'bluebig.jpg':
    nasa + 'esd/eo/images/bmng/bmng-topography-bathymetry/august/world.topo.bathy.200408.3x21600x10800.jpg',
  'lights.jpg': nasa + 'esd/eo/images/imagerecords/144000/144897/BlackMarble_2016_3km_gray.jpg',
  'moon.jpg': nasa + 'cds/svs/a000000/a004700/a004720/lroc_color_2k.jpg',
  'cities.zip': 'https://download.geonames.org/export/dump/cities15000.zip',
};
for (const dir of ['.cache', 'assets/vendor', 'assets/fonts']) fs.mkdirSync(dir, { recursive: true });
for (const [file, url] of Object.entries(sources)) {
  if (!fs.existsSync('.cache/' + file))
    execFileSync('curl', ['-fLsS', '--retry', '2', url, '-o', '.cache/' + file], { stdio: 'inherit' });
}

for (const font of ['inter', 'space-grotesk']) {
  const dir = 'node_modules/@fontsource-variable/' + font;
  fs.copyFileSync(dir + '/files/' + font + '-latin-wght-normal.woff2', 'assets/fonts/' + font + '.woff2');
  const license = fs.readFileSync(dir + '/LICENSE', 'utf8').replace(/[ \t]+$/gm, '');
  fs.writeFileSync('assets/fonts/' + font + '-LICENSE.txt', license);
}
fs.copyFileSync('node_modules/astronomy-engine/astronomy.browser.min.js', 'assets/vendor/astronomy.js');
fs.copyFileSync('node_modules/@photostructure/tz-lookup/tz.js', 'assets/vendor/timezone.js');
fs.copyFileSync('node_modules/@photostructure/tz-lookup/LICENSE', 'assets/vendor/timezone-LICENSE.txt');

// Only internal boundaries are needed. Coastlines already appear in the raster.
const borders = mesh(world, world.objects.countries, (a, b) => a !== b).coordinates;
const points = borders.map((line) => line.flat().map((n) => Math.round(n * 1000)));
fs.writeFileSync('assets/borders.js', 'const BORDERS = ' + JSON.stringify(points) + ';\n');

const rows = execFileSync('unzip', ['-p', '.cache/cities.zip', 'cities15000.txt'], {
  encoding: 'utf8',
  maxBuffer: 100e6,
})
  .trim()
  .split('\n')
  .map((row) => row.split('\t'));
const cities = rows
  .filter(
    (c) => c[17] && !c[7].startsWith('PPLX') && (c[14] >= 55000 || c[7] === 'PPLC' || c[7] === 'PPLA')
  )
  .sort((a, b) => b[14] - a[14])
  .map((c) => [
    c[2] === 'New York City' ? 'New York' : c[2],
    +c[4],
    +c[5],
    c[17],
    c[8] === 'US' ? c[10] + ', US' : c[8],
  ]);
fs.writeFileSync('assets/cities.js', 'const CITIES = ' + JSON.stringify(cities) + ';\n');

const clamp = (n) => Math.min(255, Math.max(0, Math.round(n)));
async function earth() {
  const width = 6480,
    height = width / 2;
  const raw = { width, height, channels: 3 };
  const rgb = await sharp('.cache/bluebig.jpg').resize(width).raw().toBuffer();
  const lights = await sharp('.cache/lights.jpg').greyscale().resize(width).raw().toBuffer();
  const halo = await sharp(lights, { raw: { width, height, channels: 1 } })
    .greyscale()
    .blur(4)
    .raw()
    .toBuffer();
  const day = Buffer.alloc(rgb.length),
    night = Buffer.alloc(rgb.length);

  // Keep the ocean relief visible on a backlit display. Use low blue reflectance
  // to separate daylight land and water, then add the measured VIIRS radiance.
  for (let i = 0, p = 0; i < rgb.length; i += 3, p++) {
    const r = rgb[i],
      g = rgb[i + 1],
      b = rgb[i + 2];
    const sea = Math.min(1, Math.max(0, (b - r - 3) / 10)) * Math.min(1, Math.max(0, (185 - b) / 35));
    const land = 1 - sea;
    const depth = Math.sqrt(b / 130);
    day[i] = clamp((17 + r * 0.97) * land + (6 + depth * 19) * sea);
    day[i + 1] = clamp((39 + g * 0.86 + Math.max(g - r, 0) * 0.65) * land + (-3 + depth * 111) * sea);
    day[i + 2] = clamp((36 + b * 0.79) * land + (31 + depth * 129) * sea);
    const albedo = Math.sqrt((g * 2 + r) / 3 / 255);
    const signal = Math.max(0, lights[p] - 2);
    const glow = Math.max(0, halo[p] - 2);
    night[i] = clamp((6 + albedo * 27) * land + (3 + depth * 5) * sea + signal * 2.65 + glow * 1.6);
    night[i + 1] = clamp((18 + albedo * 50) * land + (9 + depth * 17) * sea + signal * 1.48 + glow * 0.61);
    night[i + 2] = clamp(
      (36 + albedo * 57) * land + (20 + depth * 31) * sea + signal * 0.46 + Math.max(0, signal - 110) * 0.8
    );
  }
  await sharp(day, { raw })
    .sharpen({ sigma: 1.5, m1: 1.1, m2: 1.3 })
    .webp({ quality: 90 })
    .toFile('assets/day.webp');
  await sharp(night, { raw }).webp({ quality: 92 }).toFile('assets/night.webp');
}
async function moon() {
  const map = await sharp('.cache/moon.jpg').greyscale().raw().toBuffer();
  const width = 192,
    pixels = Buffer.alloc(width * width * 3);
  // Orthographic projection of the lunar near side. Phase is applied at runtime.
  for (let i = 0; i < width * width; i++) {
    const x = (((i % width) + 0.5) / width) * 2 - 1,
      y = 1 - ((Math.floor(i / width) + 0.5) / width) * 2;
    const z = Math.sqrt(Math.max(0, 1 - x * x - y * y));
    const lon = Math.floor(1024 + (Math.atan2(x, z) * 1024) / Math.PI);
    const lat = Math.floor(512 - (Math.asin(y) * 1024) / Math.PI);
    const v = map[lat * 2048 + lon] * 1.45 + 12;
    pixels.set([clamp(v * 0.94), clamp(v * 0.97), clamp(v * 1.04)], i * 3);
  }
  await sharp(pixels, { raw: { width, height: width, channels: 3 } })
    .png()
    .toFile('assets/moon.png');
}
Promise.all([earth(), moon()]).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
