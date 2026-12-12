import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import app from '../src/index.ts';
import { interpret, interpretBatch } from '../src/lib/interpret.ts';
import { timeZoneIds, zoneClock } from '../src/lib/zones.ts';
import { openapi } from '../src/openapi.ts';
import { page } from '../src/page.ts';

const today = '2026-12-11';
const batch = (texts: string[], settings = {}) =>
  app.request('/v1/interpret', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ texts, today, ...settings }),
  });
const dates = (text: string, locale?: string) => interpret(text, { today, locale }).readings.map(r => r.date);
const file = (path: string) => readFileSync(new URL('../' + path, import.meta.url), 'utf8');

describe('source ambiguity', () => {
  it('protects ISO dates by default, including normalized digits', () => {
    expect(dates('2027-04-03')).toEqual(['2027-04-03']);
    expect(dates('２０２７-０４-０３')).toEqual(['2027-04-03']);
    expect(dates('2027-04-03', 'th')).toEqual(['2027-04-03']);
    expect(dates('2027/04/03')).toEqual(['2027-04-03', '2027-03-04']);
  });
  it.each([
    ['text=2027-13-04', 422],
    ['text=2027-02-29&input_format=auto', 422],
    ['text=03/04/2027&input_format=iso', 422],
    ['text=2027-W13-6&input_format=iso', 422],
    ['text=3%20April%202027&input_format=numeric', 422],
    ['excel=46480&input_format=iso', 422],
    ['text=03/04/2027&input_format=other', 400],
  ] as const)('rejects %s', async (query, status) => {
    for (const route of ['interpret?', 'convert?from=en-US&to=en-GB&']) {
      const response = await app.request('/v1/' + route + query);
      expect(response.status).toBe(status);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
  });
  it('allows explicit alternatives and strict batch input', async () => {
    expect(
      await (await app.request('/v1/interpret?text=2027-13-04&input_format=numeric')).json(),
    ).toMatchObject({ readings: [{ order: 'YDM', date: '2027-04-13' }] });
    expect(
      await (await app.request('/v1/convert?text=2027-04-03&from=en-US&to=fr&input_format=iso')).json(),
    ).toMatchObject({ date: '2027-04-03', rule: 'ISO_DATE' });
    const data = await (
      await batch(['2027-04-03', '2027-13-04', '03/04/2027'], { input_format: 'iso' })
    ).json();
    expect(data).toMatchObject({
      results: [{ normalized_iso: '2027-04-03' }, { resolution: 'invalid' }, { resolution: 'invalid' }],
    });
    expect((await batch(['2027-04-03'], { input_format: false })).status).toBe(400);
  });
  it.each(['en-GB', 'ja-JP', undefined])('retains both plausible named-month years with %s', locale => {
    expect(dates('27 Apr 03', locale).sort()).toEqual(['2003-04-27', '2027-04-03']);
    expect(dates('27 April 2003', locale)).toEqual(['2003-04-27']);
  });
  it('uses language for a standalone token shared by two languages', async () => {
    for (const tag of ['pl', 'pl-PL', 'pl-PL-u-nu-arab'])
      expect(dates('3 LISTOPAD 2027', tag)).toEqual(['2027-11-03']);
    expect(dates('3 listopad 2027', 'hr-HR')).toEqual(['2027-10-03']);
    expect(dates('3 listopada 2027').sort()).toEqual(['2027-10-03', '2027-11-03']);
    expect(dates('3 listopad 2027').sort()).toEqual(['2027-10-03', '2027-11-03']);
    expect(interpret('3 listopad 2027', { today, locale: 'en-GB' }).likely).toBeNull();
    const response = await app.request('/v1/convert?from=en-GB&to=fr&text=3%20listopad%202027');
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({ error: { code: 'AMBIGUOUS_SOURCE_DATE' } });
  });
});

describe('safe spreadsheet imports', () => {
  it('preserves normalized input and explains each selected value', () => {
    const { results } = interpretBatch(['٠٣/٠٤/٢٠٢٧', '25/03/2027', '2027-03-05', 'excel=46480', 'unix=0'], {
      today,
    });
    expect(results.map(r => r.resolution)).toEqual([
      'column_order',
      'unambiguous',
      'explicit_format',
      'explicit_format',
      'explicit_format',
    ]);
    expect(results[0]).toMatchObject({
      normalized: '03/04/2027',
      normalizedInput: '03/04/2027',
      normalized_iso: '2027-04-03',
      requires_confirmation: false,
    });
  });
  it.each([
    [['03/04/2027'], 'ambiguous'],
    [['3 เมษายน 2570'], 'ambiguous'],
    [['3 listopad 2027'], 'ambiguous'],
    [['25/03/27'], 'inferred_century'],
    [['25/03/2027', '03/25/2027'], 'conflicting_orders'],
    [['bad', '1806710400', '46480'], 'invalid'],
  ] as const)('does not export unsafe dates for %j', (texts, resolution) => {
    const { results, csv } = interpretBatch([...texts], { today, locale: 'en-GB' });
    for (const item of results)
      expect(item).toMatchObject({ normalized_iso: null, resolution, requires_confirmation: true });
    expect(csv.map(row => row.slice(1))).toEqual(texts.map(() => ['', 'unresolved']));
  });
  it('does not let an inferred year settle another row', () => {
    const { results, summary } = interpretBatch(['03/04/2027', '25/03/99'], { today });
    expect(summary.singleOrder).toBeNull();
    expect(results[0].normalized_iso).toBeNull();
  });
  it('keeps explicit dates independent of column conflicts', () => {
    const { results } = interpretBatch(['03/25/2027', '25/03/2027', '2027-04-03'], { today });
    expect(results.map(r => r.normalized_iso)).toEqual([null, null, '2027-04-03']);
  });
  it.each([101, 500, 501])('refuses %i rows before parsing', async count => {
    const response = await batch(Array.from({ length: count }, (_, i) => '03/04/' + (2000 + i)));
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: { code: 'WORK_LIMIT_EXCEEDED', field: 'texts', message: expect.stringContaining('100') },
    });
  });
  it('bounds individual input length and leaves the validation endpoint unchanged', async () => {
    const text = '03/04/2027'.padEnd(96, ' ');
    expect((await batch([text])).status).toBe(200);
    expect((await batch([text + ' '])).status).toBe(400);
    expect((await app.request('/v1/interpret?text=' + encodeURIComponent(text + ' '))).status).toBe(400);
    expect((await app.request('/v1/validate?date=' + '9'.repeat(200))).status).toBe(200);
  });
  it('keeps blank rows in the spreadsheet example', async () => {
    const values = [[''], ['03/04/2027'], ['  '], ['25/03/2027'], ['']];
    const response = await batch(['03/04/2027', '25/03/2027'], { locale: 'en-GB' });
    const raw = await response.text();
    const source = file('examples/google-sheets.md').split('```javascript')[1].split('```')[0];
    const fetch = vi.fn(() => ({ getResponseCode: () => 200, getContentText: () => raw }));
    const run = new Function('UrlFetchApp', source + '\nreturn DATECLEAR_COLUMN;')({ fetch });
    expect(run(values, 'en-GB', today)).toEqual([
      ['', '', ''],
      ['2027-04-03', 'column_order', 'DMY'],
      ['', '', ''],
      ['2027-03-25', 'unambiguous', 'DMY'],
      ['', '', ''],
    ]);
    expect(run([['']])).toEqual([['', '', '']]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});

describe('bounded catalogs', () => {
  it('paginates languages outside the compiled translations without dropping zones', async () => {
    const zones: string[] = [];
    let offset: number | null = 0;
    while (offset !== null) {
      const r = await app.request('/v1/timezones?locale=eo&offset=' + offset);
      const data = (await r.json()) as { regions: { zones: { tz: string }[] }[]; next_offset: number | null };
      const entries = data.regions.flatMap(item => item.zones);
      expect(entries.length).toBeLessThanOrEqual(24);
      zones.push(...entries.map(z => z.tz));
      if (data.next_offset !== null) expect(data.next_offset).toBeGreaterThan(offset);
      offset = data.next_offset;
    }
    expect(zones.sort()).toEqual([...timeZoneIds].sort());
  });
  it.each(['-1', '1.2', '999', ''])('rejects an invalid position %s', async value => {
    expect((await app.request('/v1/timezones?offset=' + value)).status).toBe(value==='999'?422:400);
  });
  it('keeps offsets current when the clock crosses a DST boundary', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      for (const iso of ['2027-03-28T00:59:59Z', '2027-03-28T01:00:00Z']) {
        vi.setSystemTime(new Date(iso));
        const r = await app.request('/v1/timezones?locale=fr');
        const data = (await r.json()) as {
          regions: { zones: { tz: string; offset: string; offsetSeconds: number }[] }[];
          next_offset: number | null;
        };
        expect(data.next_offset).toBeNull();
        for (const tz of ['Europe/Paris', 'Asia/Katmandu', 'America/St_Johns', 'UTC']) {
          const actual = data.regions.flatMap(r => r.zones).find(z => z.tz === tz);
          if (!actual && tz === 'Asia/Katmandu') continue;
          const { offset, offsetSeconds } = zoneClock(new Date(iso), tz);
          expect(actual).toMatchObject({ offset, offsetSeconds });
        }
      }
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('HTTP and privacy guarantees', () => {
  it('returns a generic 500 for internal errors, with CORS and no storage', async () => {
    const failure = vi.spyOn(Intl, 'getCanonicalLocales').mockImplementationOnce(() => {
      throw new Error('private failure');
    });
    try {
      const response = await app.request('/v1/locale?locale=en');
      expect(response.status).toBe(500);
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
      const expected = openapi.paths['/v1/locale'].get.responses as unknown as Record<
        string,
        { content: { 'application/json': { example: unknown } } }
      >;
      expect(await response.json()).toEqual(expected['500'].content['application/json'].example);
    } finally {
      failure.mockRestore();
    }
  });
  it('documents 500 consistently and versions the API', async () => {
    for (const methods of Object.values(openapi.paths))
      for (const op of Object.values(methods)) expect(op.responses).toHaveProperty('500');
    expect(openapi.info.version).toBe('1.4.0');
    expect(JSON.parse(file('package.json')).version).toBe(openapi.info.version);
    expect(file('README.md')).toContain('90 days');
    for (const url of ['/', '/openapi.json', '/llms.txt']) {
      const body = await (await app.request(url)).text();
      expect(body).not.toContain('It is not stored or logged');
      expect(body).toContain('application database');
    }
  });
  it('protects every inline script and style with content hashes', async () => {
    const response = await app.request('/');
    const html = await response.text();
    const policy = response.headers.get('Content-Security-Policy')!;
    expect(policy).not.toMatch(/unsafe-|\*/);
    for (const part of [
      "default-src 'none'",
      "frame-ancestors 'none'",
      "form-action 'none'",
      "base-uri 'none'",
      "connect-src 'self'",
    ])
      expect(policy).toContain(part);
    const sources = [...html.matchAll(/<(script|style)\b[^>]*>([\s\S]*?)<\/\1>/g)];
    expect(sources.length).toBeGreaterThanOrEqual(3);
    for (const [, type, source] of sources) {
      const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(source));
      const expected = "'sha256-" + btoa(String.fromCharCode(...new Uint8Array(bytes))) + "'";
      expect(policy.split('; ').find(item => item.startsWith(type + '-src'))).toContain(expected);
    }
  });
  it.each(['/', '/v1/health', '/v1/unknown', '/v1/interpret?text=x', '/?mode=read&text=private'])(
    'applies security headers to %s',
    async path => {
      const response = await app.request(path);
      expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
      expect(response.headers.get('Permissions-Policy')).toContain('camera=()');
      if (path !== '/') expect(response.headers.get('Cache-Control')).toBe('no-store');
    },
  );
  it('only copies fragments with consent, never writes values to the address bar', () => {
    const src = page.match(/<script>([\s\S]*?)<\/script>/)![1];
    expect(src.match(/history.replaceState\(.*\)/g)).toEqual([
      "history.replaceState(null, '', location.pathname)",
    ]);
    expect(src).not.toContain('copy(location.href)');
    const share = src.match(/function share\(\) \{[\s\S]*?\n  \}/)![0];
    const copy = vi.fn(),
      confirm = vi.fn(() => false);
    const run = new Function(
      'confirm',
      'copy',
      'FormData',
      'forms',
      'active',
      'location',
      'status',
      share + ';share()',
    );
    const invoke = (value: string) =>
      run(confirm, copy, Map, { column: [['column', value]] }, 'column', new URL('https://test.invalid/'), {});
    invoke('private');
    expect(copy).not.toHaveBeenCalled();
    expect(confirm.mock.calls).toHaveLength(1);
    confirm.mockReturnValue(true);
    invoke('private');
    expect(copy).toHaveBeenCalledWith('https://test.invalid/#mode=column&column=private');
    invoke('x'.repeat(8200));
    expect(copy).toHaveBeenCalledTimes(1);
    expect(src).toMatch(/exportColumn\(\s*csvRows/);
  });
});
