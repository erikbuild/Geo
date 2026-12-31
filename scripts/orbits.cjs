// Create the offline snapshot from a locally downloaded CelesTrak amateur CSV.
const fs = require('node:fs');
const { list, parseCSV, feed } = require('../src/orbits.js');
const file = process.argv[2];
if (!file) throw Error('Pass the path to a CSV downloaded from ' + feed);
const records = parseCSV(fs.readFileSync(file, 'utf8'));
if (new Set(records.map((r) => r.id)).size !== list.length) throw Error('Incomplete orbital data');
const snapshot = { checked: Math.floor(fs.statSync(file).mtimeMs), rows: records.map((r) => r.elements) };
fs.writeFileSync(
  'assets/orbits.js',
  '// CelesTrak GP elements · see CREDITS.md\nconst ORBIT_SEED = ' +
    JSON.stringify(snapshot, null, 2) +
    ';\n' +
    "if (typeof module !== 'undefined') module.exports=ORBIT_SEED;\n"
);
