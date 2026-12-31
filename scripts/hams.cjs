// Generate only a deployment artifact. Public operator schedules stay out of git.
const fs = require('node:fs');
const path = require('node:path');
const { source, snapshot, maxAge } = require('../src/activations.js');

async function read(url) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'GeoLine/1.0 (+https://geoline.app/)' },
    signal: AbortSignal.timeout(15000),
    redirect: 'error',
  });
  if (!response.ok) throw Error('HTTP ' + response.status);
  const body = await response.text();
  if (body.length > 1000000) throw Error('Response too large');
  return JSON.parse(body);
}

async function refresh(request = read) {
  try {
    return snapshot(await request(source), Date.now());
  } catch (error) {
    // A provider outage must not block a release or make old data look fresh.
    console.warn('::warning::Could not refresh Hams.at. Trying the previous public snapshot.');
    try {
      const previous = await request('https://geoline.app/api/alerts.json');
      if (!(previous.checked <= Date.now() && Date.now() - previous.checked < maxAge)) throw error;
      return snapshot(previous, previous.checked);
    } catch {
      console.warn('::warning::No recent snapshot. Publishing the clock without activations.');
      return { checked: 0, data: [] };
    }
  }
}

async function build() {
  const output = process.argv[2] || 'build/site/api/alerts.json';
  const data = await refresh();
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, JSON.stringify(data) + '\n');
  console.log('Public alerts:', data.data.length, 'checked:', data.checked);
}

module.exports = { refresh };
if (require.main === module)
  build().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
