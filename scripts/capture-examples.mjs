import { readFileSync, writeFileSync } from 'node:fs';
import app from '../src/index.ts';
import { openapi } from '../src/openapi.ts';

const root = new URL('../', import.meta.url);
const examples = {};
for (const methods of Object.values(openapi.paths)) {
  for (const [method, operation] of Object.entries(methods)) {
    const { path, body } = operation['x-example-request'];
    const response = await app.request(
      path,
      body
        ? {
            method: method.toUpperCase(),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }
        : {},
    );
    if (!response.ok) throw new Error(path + ' returned ' + response.status);
    // The page and specification embed their own examples. Keep a real excerpt to avoid recursion.
    if (path === '/') examples.documentation = (await response.text()).split('</title>')[0] + '</title>';
    else if (path === '/openapi.json') {
      const { openapi, info, servers } = await response.json();
      examples.specification = { openapi, info, servers };
    } else if (path === '/llms.txt') examples.textSummary = await response.text();
    else examples[operation.operationId] = await response.json();
  }
}
const batch = openapi.paths['/v1/interpret'].post['x-example-request'];
const compact = await app.request(batch.path + '?compact=1', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(batch.body),
});
if (!compact.ok) throw new Error('Compact example failed');
examples.compactBatch = await compact.json();
// Exercise actual HTTP error paths, including an edge denial and a failed body stream.
const failedBody = new ReadableStream({
  start(controller) {
    controller.error(new Error('Read failed'));
  },
});
const errorCases = [
  [400, '/v1/format?date=2027-04-03&style=bad'],
  [404, '/v1/missing'],
  [405, '/v1/format', { method: 'PUT' }],
  [413, '/v1/interpret', { method: 'POST', body: 'x'.repeat(102401) }],
  [415, '/v1/interpret', { method: 'POST', body: '{}' }],
  [422, '/v1/format?date=2027-02-29'],
  [429, '/v1/format', {}, { RATE_LIMITER: { limit: async () => ({ success: false }) } }],
  [500, '/v1/interpret', { method: 'POST', body: failedBody, duplex: 'half' }],
];
examples.errors = {};
for (const [status, path, init, env] of errorCases) {
  const response = await app.request(path, init, env);
  if (response.status !== status) throw new Error('Unexpected error response at ' + path);
  examples.errors[status] = await response.json();
}
const readmePath = new URL('README.md', root);
const readme = readFileSync(readmePath, 'utf8').replace(
  /^\{"error":.*$/m,
  JSON.stringify(examples.errors[422]),
);
const fixtures = [];
const updated = await Promise.all(
  readme.split(/(?=^\x60{3}sh\ncurl "\$BASE_URL)/m).map(async block => {
    const match = block.match(/^\x60{3}sh\ncurl "\$BASE_URL(.+)"\n\x60{3}\n\n\x60{3}json\n([\s\S]*?)\n\x60{3}/);
    if (!match) return block;
    const path = match[1];
    const response = await app.request(path);
    if (!response.ok) throw new Error(path + ' returned ' + response.status);
    const output = await response.json();
    fixtures.push({ path, output });
    return block.replace(match[2], () => JSON.stringify(output, null, 2));
  }),
);
if (fixtures.length < 4) throw new Error('Missing README examples.');
fixtures.sort((a, b) => readme.indexOf(a.path) - readme.indexOf(b.path));
writeFileSync(readmePath, updated.join(''));
writeFileSync(new URL('test/readme-examples.json', root), JSON.stringify(fixtures, null, 2) + '\n');
writeFileSync(new URL('src/examples.json', root), JSON.stringify(examples, null, 2) + '\n');
