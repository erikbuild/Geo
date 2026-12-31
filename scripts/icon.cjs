const sharp = require('sharp');
const fs = require('node:fs');
const dir = 'build/Geo.iconset';
fs.mkdirSync(dir, { recursive: true });
const logo = fs
  .readFileSync('assets/mark.svg', 'utf8')
  .replace('<svg ', '<svg x="124" y="124" width="776" height="776" ');
const icon =
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs><linearGradient id="dark" x1="0" y1="0" x2="0" y2="1">
  <stop stop-color="#192c43"/><stop offset="1" stop-color="#050a13"/></linearGradient></defs>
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
