import { setImmediate } from 'node:timers/promises';
import { performance } from 'node:perf_hooks';

// Separate Node's lazy initialization of its Fetch implementation from the Worker.
const initStart = performance.now();
await new Response(new Request('https://example.org/').url).text();
console.log('Fetch runtime setup', (performance.now() - initStart).toFixed(2), 'ms');
let peakHeap = 0;
const started = performance.now();
const { default: app } = await import('../src/index.ts');
const { openapi } = await import('../src/openapi.ts');
const cold = performance.now() - started;
const mb = bytes => (bytes / 1048576).toFixed(1);
const rounds = Number(process.env.BENCH_ROUNDS ?? 100);
if (!Number.isSafeInteger(rounds) || rounds < 1) throw new Error('BENCH_ROUNDS must be a positive integer.');
console.log('Node', process.version, 'ICU', process.versions.icu, 'CLDR', process.versions.cldr);
console.log('Cold import', cold.toFixed(2), 'ms. Heap', mb(process.memoryUsage().heapUsed), 'MiB.');
console.log('Times per request in ms including body consumption. CPU is local thread time, excluding network.');
console.log(
  'Workload                         HTTP    first    mean     p95     p99     max   wall avg    bytes',
);
const seen = new Set();
async function bench(label, path, body, expected = 200, padTo = 0) {
  const method = body ? 'POST' : 'GET';
  seen.add(method + ' ' + path.split('?')[0]);
  const init = body
    ? { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body).padEnd(padTo, ' ') }
    : {};
  let wall = 0,
    bytes,
    status;
  const times = [];
  for (let i = 0; i < rounds; i++) {
    await setImmediate();
    const start = performance.now();
    const before = process.threadCpuUsage();
    const res = await app.request(path, init);
    bytes = (await res.arrayBuffer()).byteLength;
    const cpu = process.threadCpuUsage(before);
    wall += performance.now() - start;
    peakHeap = Math.max(peakHeap, process.memoryUsage().heapUsed);
    times.push((cpu.user + cpu.system) / 1000);
    status = res.status;
    if (status !== expected) throw new Error(label + ' returned ' + status + ', expected ' + expected);
  }
  const first = times[0];
  times.sort((a, b) => a - b);
  const metrics = [
    first,
    times.reduce((a, b) => a + b, 0) / rounds,
    times[Math.ceil(rounds * 0.95) - 1],
    times[Math.ceil(rounds * 0.99) - 1],
    times.at(-1),
    wall / rounds,
  ];
  console.log(
    label.padEnd(34),
    status,
    metrics.map(n => n.toFixed(2).padStart(7)).join(' '),
    String(bytes).padStart(9),
  );
}

const { batchLimit } = await import('../src/lib/errors.ts');
const holidays =
  '&holidays=' +
  Array.from({ length: 100 }, (_, i) => new Date(Date.UTC(2027, 0, i + 1)).toISOString().slice(0, 10)).join(
    ',',
  );
const full = '9999-12-31';
const intl = 'locale=ar-EG-u-nu-arab&pretty=1';
const get = {
  '/': '',
  '/llms.txt': '',
  '/openapi.json': 'pretty=1',
  '/v1/health': 'pretty=1',
  '/v1/interpret': 'text=03/04/2570&locale=th-TH-u-nu-thai&pretty=1',
  '/v1/convert': 'text=Sat%2C%2003%20Apr%202027%2000%3A00%3A00%20GMT&from=en-US&to=ja-JP&pretty=1',
  '/v1/format': 'date=' + full + '&calendar=chinese&style=all&' + intl,
  '/v1/calendars': 'date=' + full + '&' + intl,
  '/v1/locale': intl,
  '/v1/locales': intl,
  '/v1/timezones': intl,
  '/v1/now': 'tz=Pacific/Chatham&' + intl,
  '/v1/add': 'date=0001-01-01&months=12000&days=365242&business_days=2000000&' + intl + holidays,
  '/v1/diff': 'from=0001-01-01&to=' + full + '&pretty=1&weekend=IN' + holidays,
  '/v1/info': 'date=' + full + '&' + intl,
  '/v1/validate': 'date=' + '9'.repeat(200) + '&pretty=1',
};
for (const [path, query] of Object.entries(get)) await bench(path, path + (query ? '?' + query : ''));
const numeric = i => '03/04/' + (2500 + i);
const months = ['April', 'avril', 'kwietnia', 'เมษายน', 'أبريل', 'апреля', 'abril', 'апреля'];
const mixed = i => '3 ' + months[i % months.length] + ' ' + (2000 + i);
const invalid = i => 'Apr '.repeat(20) + i;
const rfc = i => new Date(Date.UTC(2000 + i, 3, 3)).toUTCString();
const packed = i =>
  String((i % 12) + 1).padStart(2, '0') + String(Math.floor(i / 12) + 1).padStart(2, '0') + '09';
const invalidLong = i => '31/02/' + (2100 + i);
const invalidSpaces = i => '3 ' + 'ab '.repeat(29) + i;
const connectors = i => '3 ' + 'de '.repeat(20) + 'Apr ' + (2000 + i);
const weekdays = i => 'Sat, 3 апреля ' + (2500 + i);
const week = i => 2000 + i + '-W13-6';
const ordinal = i => 2000 + i + '-093';
const excel = i => 'excel=' + (46000 + i) + '.12345678';
const unix = i => 'unix=' + (1806710400000 + i);
const datetime = i => 2000 + i + '-04-03T03:00:00.123456789+05:30';
const japanese = i => '令和' + (i + 2) + '年4月3日';
const batch = (label, n, make, expected = 200, compact = false) =>
  bench(
    label,
    '/v1/interpret?pretty=1' + (compact ? '&compact=1' : ''),
    {
      texts: Array.from({ length: n }, (_, i) => make(i)),
      locale: 'th-TH-u-nu-thai',
      today: '2026-12-11',
    },
    expected,
  );
for (const [label, make] of Object.entries({ numeric, mixed, invalid, rfc, japanese })) {
  await batch('500 distinct ' + label, 500, make, 422);
  await batch(batchLimit + ' distinct ' + label, batchLimit, make);
  await batch(batchLimit + ' compact ' + label, batchLimit, make, 200, true);
}
for (const [label, make] of Object.entries({
  packed,
  invalidLong,
  invalidSpaces,
  connectors,
  weekdays,
  week,
  ordinal,
  excel,
  unix,
  datetime,
})) {
  await batch(batchLimit + ' distinct ' + label, batchLimit, make);
  await batch(batchLimit + ' compact ' + label, batchLimit, make, 200, true);
}
await bench(
  'Maximum JSON body',
  '/v1/interpret',
  { texts: ['25/03/2027'.padEnd(96, ' ')], today: '2026-12-11' },
  200,
  102400,
);
await bench('Unlisted zone language', '/v1/timezones?locale=eo');
await bench('Long repeated tokens', '/v1/interpret?text=' + encodeURIComponent(invalid(500)), undefined, 422);
await bench('Locales second language', '/v1/locales?locale=ja-JP');
await bench('Zones second language', '/v1/timezones?locale=ja-JP');
for (const [path, methods] of Object.entries(openapi.paths))
  for (const method of Object.keys(methods)) {
    if (!seen.has(method.toUpperCase() + ' ' + path))
      throw new Error('Missing workload for ' + method + ' ' + path);
  }
console.log(
  'Peak sampled heap',
  mb(peakHeap),
  'MiB. Peak process RSS',
  mb(process.resourceUsage().maxRSS * 1024),
  'MiB.',
);
