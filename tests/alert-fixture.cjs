// Synthetic schedule during an ISS pass over New York. No operator data.
const seed = require('../assets/orbits.js');
const O = require('../src/orbits.js');
const home = { lat: 40.71427, lon: -74.00597 };
const now = seed.checked;
const orbit = new O.Catalog(seed).orbits.get(25544);
const pass = O.nextPass(orbit, now, home);
const iso = (ms) => new Date(ms).toISOString();
const alert = {
  id: '11111111-1111-4111-8111-111111111111',
  satellite: { name: 'ISS', number: 25544 },
  callsign: 'TEST/P',
  aos_at: iso(pass.rise - 30000),
  los_at: iso(pass.set + 30000),
  grids: ['FN31pr', 'FN32'],
  mode: 'FM',
  mhz: 437.8,
  mhz_direction: 'down',
  comment: '<img src=x> test',
  is_workable: false,
  url: 'https://example.invalid/',
};
module.exports = { now, home, pass, alert, iso };
