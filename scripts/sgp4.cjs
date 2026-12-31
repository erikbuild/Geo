// Bundle just the propagation and Earth-coordinate routines for file:// and WebKit.
const fs = require('node:fs');
const esbuild = require('esbuild');
const license = fs.readFileSync('node_modules/satellite.js/LICENSE.md', 'utf8').replaceAll('\r', '');
esbuild.buildSync({
  stdin: {
    // The top-level entry also loads optional native and WASM workers.
    contents: `
      export { json2satrec } from './io.js';
      export { propagate, gstime } from './propagation.js';
      export { eciToGeodetic, eciToEcf, ecfToLookAngles } from './transforms.js';
    `,
    resolveDir: require('node:path').dirname(require.resolve('satellite.js')),
  },
  bundle: true,
  format: 'iife',
  globalName: 'SGP4',
  minify: true,
  target: 'es2020',
  banner: { js: '/* satellite.js\n' + license + '*/' },
  footer: { js: "if (typeof module !== 'undefined') module.exports = SGP4;" },
  outfile: 'assets/vendor/sgp4.js',
});
