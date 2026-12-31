// Produce a single portable clock that can be opened directly from disk.
const fs = require('node:fs');
const read = (file) => fs.readFileSync(file, 'utf8');
const type = { svg: 'image/svg+xml', woff2: 'font/woff2', webp: 'image/webp', png: 'image/png' };
function inline(source) {
  return source.replace(
    /assets\/[\w/-]+\.(svg|woff2|webp|png)/g,
    (file, ext) => 'data:' + type[ext] + ';base64,' + fs.readFileSync(file).toString('base64')
  );
}
let scripts = '';
const html = read('index.html')
  .replace(/<link rel="preload"[^>]+>/g, '')
  .replace(/<script defer src="([^"]+)"><\/script>/g, (_, file) => {
    scripts += '<script>\n' + read(file).replace(/<\/script/gi, '<\\/script') + '\n</script>\n';
    return '';
  })
  .replace(
    /<link rel="stylesheet" href="style.css"[^>]*>/,
    () => '<style>\n' + read('style.css') + '\n</style>'
  )
  .replace('</body>', () => scripts + '</body>');
const notices = [
  'assets/fonts/inter-LICENSE.txt',
  'assets/fonts/space-grotesk-LICENSE.txt',
  'assets/vendor/timezone-LICENSE.txt',
  'CREDITS.md',
]
  .map(read)
  .join('\n');
fs.writeFileSync(
  'GeoLine.html',
  inline(html).replace('</head>', () => '<!--\n' + notices.replaceAll('--', '—') + '\n-->\n</head>')
);
