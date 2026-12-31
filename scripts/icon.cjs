const sharp = require('sharp');
const fs = require('node:fs');
const dir = 'build/GeoLine.iconset';
fs.mkdirSync(dir, { recursive: true });
const mark = fs.readFileSync('assets/mark.svg', 'utf8');
const logo = mark.replace('<svg ', '<svg x="124" y="124" width="776" height="776" ');
const gradient = `<defs><linearGradient id="dark" x1="0" y1="0" x2="0" y2="1">
  <stop stop-color="#192c43"/><stop offset="1" stop-color="#050a13"/></linearGradient></defs>`;

// iOS applies its own mask to the full-bleed, opaque artwork.
if (process.argv.includes('--ios')) {
  const phone = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">
  ${gradient}<rect width="1024" height="1024" fill="url(#dark)"/>${logo}</svg>`);
  sharp(phone).removeAlpha().png().toFile('iOS/Assets.xcassets/AppIcon.appiconset/AppIcon.png')
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    });
  return;
}

// Cut the dark outline out of the template so the orbit stays distinct at menu-bar size.
const mask = mark.replaceAll('#ffba53', 'white').replaceAll('#0a111b', 'black');
const menu = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 48 48">
  <mask id="orbit">${mask}</mask>
  <rect width="48" height="48" fill="black" mask="url(#orbit)"/>
</svg>`);
sharp(menu).png().toFile('build/GeoLineMenuTemplate.png').catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
const icon =
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  ${gradient}
  <rect x="102" y="102" width="820" height="820" rx="187" fill="url(#dark)" stroke="#344861" stroke-width="4"/>
  ${logo}</svg>`);
for (const size of [16, 32, 128, 256, 512]) {
  for (const scale of [1, 2]) {
    const path = dir + '/icon_' + size + 'x' + size + (scale === 2 ? '@2x' : '') + '.png';
    sharp(icon)
      .resize(size * scale)
      .png()
      .toFile(path)
      .catch((err) => {
        console.error(err);
        process.exitCode = 1;
      });
  }
}
