import { describe, expect, it } from 'vitest';
import app from '../src/index.ts';
import { openapi } from '../src/openapi.ts';

const samples: Record<string, string> = {
  '/': '/', '/openapi.json': '/openapi.json', '/llms.txt': '/llms.txt', '/v1/health': '/v1/health',
  '/v1/interpret': '/v1/interpret?text=03%2F04%2F2027&locale=en-GB&today=2026-12-11',
  '/v1/calendars': '/v1/calendars?date=2027-04-03&locale=en',
  '/v1/locales': '/v1/locales?locale=en', '/v1/now': '/v1/now?tz=Europe/Paris', '/v1/timezones': '/v1/timezones?locale=en', '/v1/add': '/v1/add?date=2027-01-31&months=1',
  '/v1/format': '/v1/format?date=2027-04-03&locale=fr-FR&style=all',
  '/v1/convert': '/v1/convert?text=03%2F04%2F2027&from=en-US&to=en-GB&today=2026-12-11',
  '/v1/locale': '/v1/locale?locale=ja-JP', '/v1/info': '/v1/info?date=2027-04-03',
  '/v1/diff': '/v1/diff?from=2026-12-11&to=2027-04-03', '/v1/validate': '/v1/validate?date=2027-02-29',
};
const batch = { texts: ['03/04/2027', '25/03/2027', 'not a date'], today: '2026-12-11' };
const post = (body: unknown) => app.request('/v1/interpret', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

function assertSchema(value: unknown, input: unknown): void {
  const schema = input as Record<string, any>;
  if (schema.$ref) return assertSchema(value, openapi.components.schemas[schema.$ref.split('/').pop() as keyof typeof openapi.components.schemas]);
  if (schema.anyOf || schema.oneOf) {
    const choices: unknown[] = schema.anyOf ?? schema.oneOf;
    const matches = choices.filter(choice => { try { assertSchema(value, choice); return true; } catch { return false; } });
    expect(matches.length).toBeGreaterThan(0);
    if (schema.oneOf) expect(matches).toHaveLength(1);
  }
  if (schema.const !== undefined) expect(value).toEqual(schema.const);
  if (schema.enum) expect(schema.enum).toContain(value);
  if (schema.type === 'null') expect(value).toBeNull();
  if (schema.type === 'string') { expect(typeof value).toBe('string'); if (schema.pattern) expect(value).toMatch(new RegExp(schema.pattern)); }
  if (schema.type === 'boolean') expect(typeof value).toBe('boolean');
  if (schema.type === 'integer') expect(Number.isInteger(value)).toBe(true);
  if (schema.type === 'array') { expect(Array.isArray(value)).toBe(true); for (const item of value as unknown[]) assertSchema(item, schema.items); }
  if (schema.type === 'object' || schema.required) {
    expect(value).not.toBeNull(); expect(typeof value).toBe('object');
    for (const key of schema.required ?? []) expect(value).toHaveProperty(key);
    for (const [key, item] of Object.entries(value as object)) {
      if (schema.additionalProperties === false) expect(schema.properties).toHaveProperty(key);
      if (schema.properties?.[key]) assertSchema(item, schema.properties[key]);
    }
  }
}

describe('published endpoint contracts', () => {
  it.each(Object.entries(samples))('%s responds with CORS and the right media type', async (path, url) => {
    const response = await app.request(url);
    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(response.headers.get('Cache-Control')).toMatch(['/', '/llms.txt', '/openapi.json'].includes(path) ? /^public, max-age=300, stale-while-revalidate=60$/ : ['/v1/locales','/v1/locale','/v1/calendars'].includes(path) ? /^public, max-age=3600, stale-while-revalidate=60$/ : path==='/v1/timezones'?/^public, max-age=\d+, stale-while-revalidate=1$/:/^no-store$/);
    if (!['/', '/llms.txt'].includes(path)) {
      expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
      const operation = openapi.paths[path as keyof typeof openapi.paths].get;
      const schema = (operation.responses['200'].content as Record<string, { schema: unknown }>)['application/json'].schema;
      assertSchema(await response.json(), schema);
    }
  });
  it('every documented path and method responds without a 404', async () => {
    for (const [path, methods] of Object.entries(openapi.paths)) for (const method of Object.keys(methods)) {
      const response = method === 'post' ? await post(batch) : await app.request(samples[path]);
      expect(response.status, method + ' ' + path).not.toBe(404);
      expect(response.status).toBe(200);
    }
  });
  it('matches the batch schema for results and per-item errors', async () => {
    const response = await post(batch);
    const result = await response.json() as { summary: unknown };
    assertSchema(result, openapi.components.schemas.Batch);
    expect(result.summary).toMatchObject({ total: 3, valid: 2, invalid: 1, ambiguous: 1, consistentOrders: [] });
  });
  it('supports the maximum 100-item batch', async () => {
    const response = await post({ texts: Array.from({length:100}, (_, i) => '25/03/'+(2000+i)), today: '2026-12-11' });
    expect(response.status).toBe(200);
    expect((await response.json() as { summary: { singleOrder: string } }).summary.singleOrder).toBe('DMY');
  });
  it('returns the full page and working local demo wiring', async () => {
    const html = await (await app.request('/')).text();
    expect(html).toContain('fetch(location.origin');
    expect(html).toContain('<noscript>');
    expect(html).toContain('prefers-color-scheme:dark');
    expect(html).not.toMatch(/<script[^>]*src=/);
  });
});

describe('strict request validation and error contracts', () => {
  it.each([
    ['/?x=1', 400], ['/openapi.json?pretty=x', 400], ['/llms.txt?x=1', 400], ['/v1/health?x=1', 400],
    ['/v1/interpret', 400], ['/v1/interpret?text=nonsense', 422], ['/v1/interpret?text=03%2F04%2F2027&locale=en_US', 400],
    ['/v1/interpret?text=03%2F04%2F2027&today=2027-02-29', 422], ['/v1/interpret?text=03%2F04%2F2027&pivot=1.5', 400],
    ['/v1/interpret?text=03%2F04%2F2027&pivot=0', 422], ['/v1/interpret?text=03%2F04%2F2027&pivot=9999', 422],
    ['/v1/calendars', 400], ['/v1/calendars?date=2027-02-29', 422], ['/v1/calendars?date=2027-04-03&locale=en_US', 400],
    ['/v1/format?date=2027-04-03&calendar=madeup', 400], ['/v1/format?date=2027-04-03&calendar=', 400],
    ['/v1/interpret?text=03%2F04%2F2570&era=BE', 400], ['/v1/convert?text=03%2F04%2F2570&from=th&to=en&era=x', 400],
    ['/v1/format', 400], ['/v1/format?date=2027-04-31', 422], ['/v1/format?date=2027-04-03&style=tiny', 400],
    ['/v1/convert?text=25%2F03%2F2027&from=en-US&to=en-GB', 422], ['/v1/convert?text=03%2F04%2F2027&from=en_US&to=en-GB', 400],
    ['/v1/convert?text=03%2F04%2F2027&to=en-GB', 400], ['/v1/convert?text=03%2F04%2F2027&from=en-US', 400],
    ['/v1/locale?locale=invalid_thing', 400], ['/v1/info?date=2027-02-29', 422], ['/v1/diff?from=2027-01-01&to=2027-02-29', 422],
    ['/v1/diff?from=2027-01-01', 400], ['/v1/validate', 400], ['/v1/validate?date=', 400], ['/v1/health?pretty=2', 400],
    ['/v1/format?date=2027-04-03&date=2028-04-03', 400], ['/unknown', 404], ['/v1/unknown', 404],
  ])('rejects %s with %s', async (url, status) => {
    const response = await app.request(url as string);
    expect(response.status).toBe(status);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    assertSchema(await response.json(), openapi.components.schemas.Error);
  });
  it.each([null, [], {}, { texts: [] }, { texts: [123] }, { texts: [''] }, { texts: ['x'.repeat(201)] }, { texts: ['x'], typo: true }, { texts: ['x'], pivot: '1976' }, { texts: ['x'], locale: 12 }, { texts: ['x'], today: null }, { texts: ['x'], era: 'BE' }, { texts: ['x'], era: null }, { texts: ['x'], era: 1 }])('rejects malformed JSON batch %j', async body => {
    const response = await post(body);
    expect(response.status).toBe(400);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });
  it('rejects wrong content type, malformed JSON and invalid UTF-8', async () => {
    for (const init of [
      { headers: { 'Content-Type': 'text/plain' }, body: '{}' },
      { headers: { 'Content-Type': 'application/json' }, body: '{' },
      { headers: { 'Content-Type': 'application/json' }, body: new Uint8Array([0xff]) },
    ]) {
      const response = await app.request('/v1/interpret', { method: 'POST', ...init });
      expect(response.status).toBe(init.headers['Content-Type']==='text/plain'?415:400);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    }
  });
  it('enforces the body limit without relying on Content-Length', async () => {
    const response = await app.request('/v1/interpret', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'x'.repeat(102401) });
    expect(response.status).toBe(413);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect((await response.json() as { error: { code: string } }).error.code).toBe('BODY_TOO_LARGE');
    const declared = await app.request('/v1/health', { headers: { 'Content-Length': '102401' } });
    expect(declared.status).toBe(413);
  });
  it('accepts a JSON body exactly at the byte limit', async () => {
    const body = JSON.stringify({ texts: ['25/03/2027'], today: '2026-12-11' }).padEnd(102400, ' ');
    const response = await app.request('/v1/interpret', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
    expect(response.status).toBe(200);
  });
  it('bounds a chunked stream before parsing it', async () => {
    const body = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(60000)); controller.enqueue(new Uint8Array(60000)); controller.close(); } });
    const request = new Request('http://localhost/v1/interpret', Object.assign({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body }, { duplex: 'half' }));
    expect((await app.request(request)).status).toBe(413);
  });
  it.each(Object.keys(samples))('rejects unsupported methods on %s', async path => {
    const response = await app.request(path, { method: 'PUT' });
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toContain('GET');
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });
  it('answers cross-origin preflight even for missing paths', async () => {
    const response = await app.request('/not-found', { method: 'OPTIONS', headers: { Origin: 'https://example.org', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(response.headers.get('Access-Control-Allow-Methods')).toContain('POST');
    expect(response.headers.get('Access-Control-Allow-Headers')).toBe('Content-Type, If-None-Match');
    expect(await response.text()).toBe('');
  });
  it('pretty-prints both success and errors', async () => {
    expect(await (await app.request('/v1/health?pretty=1')).text()).toContain('\n  "status"');
    expect(await (await app.request('/v1/info?pretty=1')).text()).toContain('\n  "error"');
  });
  it('does not cache implicit-today responses or batch inputs', async () => {
    for (const url of ['/v1/interpret?text=03%2F04%2F27', '/v1/convert?text=03%2F04%2F27&from=en-US&to=en-GB']) {
      expect((await app.request(url)).headers.get('Cache-Control')).toBe('no-store');
    }
    expect((await post(batch)).headers.get('Cache-Control')).toBe('no-store');
  });
});
