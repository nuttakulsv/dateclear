import { describe, expect, it, vi } from 'vitest';
import app from '../src/index.ts';
import { openapi } from '../src/openapi.ts';

const sample = '/v1/format?date=2027-04-03&locale=en';
const ip = '203.0.113.42';
const denied = {
  error: {
    code: 'RATE_LIMITED',
    message: 'Too many requests. Try again in a minute.',
    field: null,
    pointer: null,
    docs: 'https://dateclear.nuttakul-sv.workers.dev/#errors',
  },
};

function fakeLimiter(success: boolean) {
  const limit = vi.fn<RateLimit['limit']>().mockResolvedValue({ success });
  const binding: RateLimit = { limit };
  return { limit, bindings: { RATE_LIMITER: binding } };
}

describe('edge rate limiting', () => {
  it('serves an allowed request and keys it by the connecting IP', async () => {
    const { limit, bindings } = fakeLimiter(true);
    const response = await app.request(sample, { headers: { 'cf-connecting-ip': ip } }, bindings);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ date: '2027-04-03', formatted: 'Apr 3, 2027' });
    expect(limit).toHaveBeenCalledExactlyOnceWith({ key: ip });
    expect(response.headers.get('Retry-After')).toBeNull();
  });

  it('returns the documented JSON error, CORS and retry headers when blocked', async () => {
    const { limit, bindings } = fakeLimiter(false);
    const response = await app.request(
      sample,
      { headers: { 'cf-connecting-ip': ip, Origin: 'https://example.org' } },
      bindings,
    );
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual(denied);
    expect(response.headers.get('Content-Type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(response.headers.get('Access-Control-Expose-Headers')).toBe('Retry-After');
    expect(response.headers.get('Retry-After')).toBe('60');
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(limit).toHaveBeenCalledExactlyOnceWith({ key: ip });
  });

  it('pretty-prints blocked responses when requested', async () => {
    const { bindings } = fakeLimiter(false);
    const response = await app.request(sample + '&pretty=1', {}, bindings);
    expect(response.status).toBe(429);
    expect(await response.text()).toBe(JSON.stringify(denied, null, 2));
  });

  it.each([undefined, ''])('uses anonymous when the IP header is %j', async header => {
    const { limit, bindings } = fakeLimiter(true);
    const response = await app.request(
      sample,
      { headers: header === undefined ? {} : { 'cf-connecting-ip': header } },
      bindings,
    );
    expect(response.status).toBe(200);
    expect(limit).toHaveBeenCalledExactlyOnceWith({ key: 'anonymous' });
  });

  it('shares the IP key across endpoints and ignores forwarded IP headers', async () => {
    const { limit, bindings } = fakeLimiter(true);
    for (const path of [sample, '/v1/validate?date=2027-04-03']) {
      expect(
        (
          await app.request(
            path,
            { headers: { 'cf-connecting-ip': ip, 'x-forwarded-for': '198.51.100.9' } },
            bindings,
          )
        ).status,
      ).toBe(200);
    }
    expect(limit.mock.calls).toEqual([[{ key: ip }], [{ key: ip }]]);
    await app.request(sample, { headers: { 'x-forwarded-for': ip } }, bindings);
    expect(limit).toHaveBeenLastCalledWith({ key: 'anonymous' });
  });

  it.each(['/v1/health', '/v1/health?pretty=1'])('exempts GET %s', async path => {
    const { limit, bindings } = fakeLimiter(false);
    const response = await app.request(path, { headers: { 'cf-connecting-ip': ip } }, bindings);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok', version: '1.4.0' });
    expect(limit).not.toHaveBeenCalled();
  });

  it.each(['/v1/interpret', '/v1/health', '/v1/missing'])('exempts OPTIONS %s', async path => {
    const { limit, bindings } = fakeLimiter(false);
    const response = await app.request(
      path,
      {
        method: 'OPTIONS',
        headers: { Origin: 'https://example.org', 'Access-Control-Request-Method': 'POST' },
      },
      bindings,
    );
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(response.headers.get('Access-Control-Allow-Methods')).toContain('POST');
    expect(limit).not.toHaveBeenCalled();
  });

  it.each(['POST', 'PUT', 'HEAD'])('limits %s on the health path', async method => {
    const { limit, bindings } = fakeLimiter(false);
    const response = await app.request('/v1/health', { method }, bindings);
    expect(response.status).toBe(429);
    expect(limit).toHaveBeenCalledTimes(1);
  });

  it.each(Object.keys(openapi.paths).filter(path => path.startsWith('/v1/') && path !== '/v1/health'))(
    'checks %s before input validation',
    async path => {
      const { limit, bindings } = fakeLimiter(false);
      const response = await app.request(path, {}, bindings);
      expect(response.status).toBe(429);
      expect(limit).toHaveBeenCalledTimes(1);
    },
  );

  it('limits POST batches once, before parsing the body', async () => {
    const { limit, bindings } = fakeLimiter(false);
    const response = await app.request(
      '/v1/interpret',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' },
      bindings,
    );
    expect(response.status).toBe(429);
    expect(await response.json()).toEqual(denied);
    expect(limit).toHaveBeenCalledTimes(1);
  });

  it('serves allowed POST batches with one counter call', async () => {
    const { limit, bindings } = fakeLimiter(true);
    const response = await app.request(
      '/v1/interpret',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texts: ['03/04/2027', '25/03/2027'], today: '2026-12-11' }),
      },
      bindings,
    );
    expect(response.status).toBe(200);
    expect(limit).toHaveBeenCalledTimes(1);
  });

  it('checks unknown API paths without limiting unrelated paths', async () => {
    const { limit, bindings } = fakeLimiter(false);
    expect((await app.request('/v1/missing', {}, bindings)).status).toBe(429);
    expect(limit).toHaveBeenCalledTimes(1);
    limit.mockClear();
    for (const path of ['/', '/openapi.json', '/llms.txt', '/missing', '/v10/missing']) {
      const response = await app.request(path, {}, bindings);
      expect(response.status).toBe(path.includes('missing') ? 404 : 200);
    }
    expect(limit).not.toHaveBeenCalled();
  });

  it('allows requests without bindings or without a limiter binding', async () => {
    expect((await app.request(sample)).status).toBe(200);
    expect((await app.request(sample, {}, {})).status).toBe(200);
  });

  it('fails open when the limiter rejects', async () => {
    const limit = vi.fn<RateLimit['limit']>().mockRejectedValue(new Error('Counter unavailable'));
    const binding: RateLimit = { limit };
    const response = await app.request(sample, {}, { RATE_LIMITER: binding });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ formatted: 'Apr 3, 2027' });
    expect(response.headers.get('Retry-After')).toBeNull();
    expect(limit).toHaveBeenCalledTimes(1);
  });

  it('fails open when the limiter throws synchronously', async () => {
    const limit = vi.fn<RateLimit['limit']>().mockImplementation(() => {
      throw new Error('Counter unavailable');
    });
    const binding: RateLimit = { limit };
    const response = await app.request(sample, {}, { RATE_LIMITER: binding });
    expect(response.status).toBe(200);
    expect(limit).toHaveBeenCalledTimes(1);
  });

  it('documents 429 on each limited operation and omits it from exempt endpoints', () => {
    for (const [path, methods] of Object.entries(openapi.paths)) {
      for (const operation of Object.values(methods)) {
        if (path.startsWith('/v1/') && path !== '/v1/health') {
          expect(operation.responses).toHaveProperty('429.content.application/json.example', denied);
          expect(operation.responses).toHaveProperty('429.headers.Retry-After.schema.const', '60');
          expect(operation.responses).toHaveProperty('429.headers.Cache-Control.schema.const', 'no-store');
        } else {
          expect(operation.responses).not.toHaveProperty('429');
        }
      }
    }
  });
});
