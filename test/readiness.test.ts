import { describe, expect, it, vi } from 'vitest';
import app from '../src/index.ts';
import { openapi } from '../src/openapi.ts';
import { page } from '../src/page.ts';
import { columnClient } from '../src/column.ts';
import { workweek } from '../src/lib/workweek.ts';
import { addWithCalendar, DAY, iso, civil, parseISO } from '../src/lib/dates.ts';

const post = (payload: unknown, path = '/v1/interpret') =>
  app.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
const docs = 'https://dateclear.nuttakul-sv.workers.dev/#errors';

describe('public contracts', () => {
  it('documents the exact routes and resolves every local reference', () => {
    const routes = app.routes
      .filter(route => route.method !== 'ALL')
      .map(({ method, path }) => method + ' ' + path);
    const ids = new Set<string>();
    const documented = Object.entries(openapi.paths).flatMap(([path, methods]) =>
      Object.entries(methods).map(([method, op]) => {
        expect(op.tags.length).toBeGreaterThan(0);
        expect(op.summary).toBeTruthy();
        expect(op.operationId).toBeTruthy();
        expect(ids.has(op.operationId)).toBe(false);
        ids.add(op.operationId);
        return method.toUpperCase() + ' ' + path;
      }),
    );
    expect(documented.sort()).toEqual(routes.sort());
    let count = 0;
    JSON.stringify(openapi, (key, value: unknown) => {
      if (key === '$ref') {
        const ref = String(value);
        expect(ref.startsWith('#/')).toBe(true);
        let current: unknown = openapi;
        for (const token of ref.slice(2).split('/')) {
          const name = decodeURIComponent(token).replaceAll('~1', '/').replaceAll('~0', '~');
          expect(Object.hasOwn(current as object, name), ref).toBe(true);
          current = (current as Record<string, unknown>)[name];
        }
        count++;
      }
      return value;
    });
    expect(count).toBeGreaterThan(0);
  });
  it.each([
    ['/v1/format?date=bad', 400, 'date'],
    ['/v1/interpret?text=excel%3D60', 422, 'text'],
    ['/v1/interpret?input_format=iso&excel=50', 422, 'excel'],
    ['/v1/info?date=2027-02-29', 422, 'date'],
    ['/missing', 404, null],
  ] as const)('provides all error details at %s', async (path, status, field) => {
    const r = await app.request(path);
    expect(r.status).toBe(status);
    expect(await r.json()).toEqual({
      error: { code: expect.any(String), message: expect.any(String), field, pointer: field, docs },
    });
  });
  it('matches the documented error examples including wrong media types', async () => {
    const responses = [
      await app.request('/v1/format?date=2027-04-03&style=bad'),
      await app.request('/missing'),
      await app.request('/v1/format', { method: 'PUT' }),
      await app.request('/v1/interpret', { method: 'POST', body: 'x'.repeat(102401) }),
      await app.request('/v1/interpret', { method: 'POST', body: '{}' }),
      await app.request('/v1/format?date=2027-02-29'),
    ];
    for (const r of responses) {
      const examples: Record<string, { content: { 'application/json': { example: unknown } } }> =
        openapi.components.responses;
      expect(await r.json()).toEqual(examples[r.status].content['application/json'].example);
      expect(r.headers.get('cache-control')).toBe('no-store');
      expect(r.headers.get('access-control-allow-origin')).toBe('*');
    }
  });
  it('escapes body keys and points to the individual array entry', async () => {
    for (const [body, pointer] of [
      [{ 'a~/b': 1 }, '/a~0~1b'],
      [{ 'texts[1]': true }, '/texts[1]'],
      [{ texts: ['ok', 42] }, '/texts/1'],
      [{ texts: ['ok'], locale: 'bad_tag' }, '/locale'],
    ] as const) {
      expect(await (await post(body)).json()).toMatchObject({ error: { pointer, docs } });
    }
    expect(await (await post({}, '/v1/interpret?compact=yes')).json()).toMatchObject({
      error: { pointer: 'compact', docs },
    });
    expect(await (await post({ texts: ['bad'] })).json()).toMatchObject({
      results: [{ error: { pointer: '/texts/0', field: 'texts[0]', docs } }],
    });
  });

  it.each([
    '/',
    '/openapi.json',
    '/llms.txt',
    '/v1/locales',
    '/v1/locale?locale=ar',
    '/v1/calendars?date=2027-04-03',
    '/v1/timezones',
  ])('validates the exact public representation at %s', async path => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const r = await app.request(path);
      const hash = await crypto.subtle.digest('SHA-256', await r.arrayBuffer());
      const tag = '"' + btoa(String.fromCharCode(...new Uint8Array(hash))) + '"';
      expect(r.headers.get('ETag')).toBe(tag);
      expect(r.headers.get('Access-Control-Expose-Headers')).toContain('ETag');
      expect(r.headers.get('Cache-Control')).toMatch(/^public, max-age=\d+, stale-while-revalidate=\d+$/);
      for (const conditional of [tag, '*', '"old", W/' + tag]) {
        const cached = await app.request(path, { headers: { 'If-None-Match': conditional } });
        expect(cached.status).toBe(304);
        expect(cached.headers.get('ETag')).toBe(tag);
        expect(cached.headers.get('Cache-Control')).toBe(r.headers.get('Cache-Control'));
        expect(cached.headers.get('Access-Control-Allow-Origin')).toBe('*');
        expect(await cached.text()).toBe('');
      }
      expect((await app.request(path, { headers: { 'If-None-Match': '"old"' } })).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });
  it('changes the validator with formatting and excludes private results', async () => {
    const tag = (await app.request('/openapi.json')).headers.get('ETag')!;
    expect(
      (await app.request('/openapi.json?pretty=1', { headers: { 'If-None-Match': tag } })).headers.get('ETag'),
    ).not.toBe(tag);
    for (const path of ['/?mode=read&text=private', '/v1/now', '/v1/health', '/v1/add?date=2027-04-03']) {
      const r = await app.request(path, { headers: { 'If-None-Match': '*' } });
      expect(r.status).toBe(200);
      expect(r.headers.has('ETag')).toBe(false);
    }
  });
});

describe('locale lookup', () => {
  it.each([
    'locale?',
    'locales?',
    'format?date=2027-04-03&',
    'interpret?text=03/04/2027&',
    'calendars?date=2027-04-03&',
    'info?date=2027-04-03&',
    'now?',
    'timezones?',
    'add?date=2027-04-03&',
    'diff?from=2027-01-01&to=2027-02-01&',
  ])('reports unsupported locales on %s', async path => {
    expect(await (await app.request('/v1/' + path + 'locale=zz-ZZ')).json()).toMatchObject({
      locale: 'en',
      locale_requested: 'zz-ZZ',
    });
  });
  it.each([
    ['sr-Latn-XX', 'sr-Latn'],
    ['fr-XX', 'fr'],
    ['zz-ZZ-u-nu-deva', 'en-u-nu-deva'],
    ['x-private', 'en'],
  ])('uses the closest parent of %s', async (locale, used) => {
    expect(await (await post({ locale, texts: ['03/04/2027'] })).json()).toMatchObject({
      locale: used,
      locale_requested: locale,
    });
  });
  it('distinguishes source and destination and omits unchanged requested tags', async () => {
    const r = await app.request('/v1/convert?from=fr-XX&to=zz-ZZ&text=25/03/2027');
    expect(await r.json()).toMatchObject({
      from: 'fr',
      from_requested: 'fr-XX',
      to: 'en',
      locale: 'en',
      locale_requested: 'zz-ZZ',
    });
    expect(await (await app.request('/v1/locale?locale=fr')).json()).not.toHaveProperty('locale_requested');
  });
});

describe('business calendars', () => {
  it.each([
    ['', [6, 7], 5],
    ['locale=ar-SA', [5, 6], 5],
    ['weekend=sa', [5, 6], 5],
    ['weekend=IN', [7], 6],
    ['weekend=none', [], 7],
    ['weekend=7,1', [1, 7], 5],
    ['weekend=fri-sat', [5, 6], 5],
    ['weekend=Sun', [7], 6],
    ['locale=ar-SA&weekend=US', [6, 7], 5],
  ] as const)('uses %s for a full week', async (q, weekend, businessDays) => {
    const r = await app.request('/v1/diff?from=2027-04-01&to=2027-04-08&' + q);
    expect(await r.json()).toMatchObject({ businessDays, weekend, holidays_applied: 0 });
  });
  it('applies each working holiday once in the half-open interval, in either direction', async () => {
    const q = '&weekend=5,6&holidays=2027-04-01,2027-04-02,2027-04-04,2027-04-04,2027-04-08';
    for (const [from, to, expected] of [
      ['01', '08', 3],
      ['08', '01', -3],
      ['01', '01', 0],
    ] as const) {
      const r = await app.request('/v1/diff?from=2027-04-' + from + '&to=2027-04-' + to + q);
      expect(await r.json()).toMatchObject({ businessDays: expected, holidays_applied: expected ? 2 : 0 });
    }
  });
  it('counts successive holidays after the weekend in both directions', async () => {
    const q = '&locale=ar-SA&holidays=2027-04-04,2027-04-05';
    for (const [day, step, answer] of [
      ['01', 1, '06'],
      ['06', -1, '01'],
      ['04', 0, '04'],
    ] as const) {
      const r = await app.request('/v1/add?date=2027-04-' + day + '&business_days=' + step + q);
      expect(await r.json()).toMatchObject({
        date: '2027-04-' + answer,
        weekend: [5, 6],
        holidays_applied: step ? 2 : 0,
      });
    }
  });
  it('matches daily stepping for custom workweeks before the epoch', () => {
    for (const preset of ['1,3,4,5,6,7', 'none', 'fri,sat', 'sun', 'sat,sun']) {
      const calendar = workweek('en', preset, '1968-12-31,1969-01-06,1969-01-07');
      for (let start = 1; start <= 7; start++)
        for (const delta of [-72, -7, -1, 0, 1, 7, 72]) {
          const date = '1969-01-0' + start;
          let day = Date.parse(date) / DAY;
          for (let left = Math.abs(delta); left;) {
            day += Math.sign(delta);
            if (
              !calendar.weekend.includes(new Date(day * DAY).getUTCDay() || 7) &&
              !calendar.holidays.includes(day)
            )
              left--;
          }
          expect(iso(addWithCalendar(parseISO(date), 0, 0, delta, calendar).date)).toBe(
            iso(civil(new Date(day * DAY))),
          );
        }
    }
  });
  it.each([
    ['weekend=7,7', 400],
    ['weekend=0', 400],
    ['weekend=ZZ', 422],
    ['weekend=1,2,3,4,5,6,7', 422],
    ['holidays=wrong', 400],
    ['holidays=2027-02-29', 422],
    ['holidays=' + Array(101).fill('2027-01-01').join(','), 422],
  ] as const)('rejects invalid calendar %s', async (query, status) => {
    const r = await app.request('/v1/add?date=2027-01-01&' + query);
    expect(r.status).toBe(status);
    expect(await r.json()).toMatchObject({ error: { pointer: query.split('=')[0] } });
  });
});

type Row = { text: string; normalized_iso: string | null; resolution: string; requires_confirmation?: boolean };
type Column = { results: Row[]; summary: { singleOrder: string | null; total: number } };
type Send = (req: {
  path: string;
  body: { texts: string[] };
}) => Promise<{ ok: boolean; status: number; data?: unknown; headers: Headers }>;
const {
  readColumn,
  exportColumn,
}: {
  readColumn: (
    values: { column: string; locale?: string },
    send: Send,
    progress: (message: string) => void,
    signal: AbortSignal,
  ) => Promise<Column>;
  exportColumn: (rows: Row[], format: string, includeInput: boolean, bom: boolean) => string;
} = new Function(columnClient + ';return {readColumn,exportColumn}')();
const send: Send = async req => {
  const r = await post(req.body, req.path);
  return { status: r.status, ok: r.ok, data: await r.json(), headers: r.headers };
};
const runColumn = (lines: string[], request: Send = send, progress = vi.fn()) =>
  readColumn({ column: lines.join('\n') }, request, progress, new AbortController().signal);

describe('spreadsheet tools', () => {
  it('replays the compact example with the same inputs as the full example', async () => {
    const { path, body } = openapi.paths['/v1/interpret'].post['x-example-request'];
    const r = await post(body, path + '?compact=1');
    expect(await r.json()).toEqual(openapi.components.schemas.CompactBatch.examples[0]);
  });
  it('returns the same decisions with smaller compact rows at the limit', async () => {
    const texts = [
      '3 listopad 2027',
      '๓/๔/๒๕๗๐',
      'bad',
      '2027-04-03',
      ...Array.from({ length: 96 }, (_, i) => '03/04/' + (2000 + i)),
    ];
    const [full, compact] = await Promise.all(
      ['0', '1'].map(
        async flag => (await (await post({ texts }, '/v1/interpret?compact=' + flag)).json()) as Column,
      ),
    );
    expect(compact.summary).toEqual(full.summary);
    expect(compact.results).toHaveLength(100);
    for (const [index, row] of compact.results.entries()) {
      expect(row).toMatchObject({
        normalized_iso: full.results[index].normalized_iso,
        resolution: full.results[index].resolution,
      });
      expect(row).not.toHaveProperty('confidence');
    }
    expect(compact).not.toHaveProperty('csv');
    expect(JSON.stringify(compact).length).toBeLessThan(JSON.stringify(full).length / 2);
    expect(await (await post({ texts: [...texts, 'bad'] }, '/v1/interpret?compact=1')).json()).toMatchObject({
      error: { code: 'WORK_LIMIT_EXCEEDED', pointer: '/texts' },
    });
  });
  it('resolves earlier groups using later evidence, preserving row positions and retrying sequentially', async () => {
    const lines = ['', ...Array(1996).fill('03/04/2027'), '  ', '25/03/2027', ''];
    let pending = false;
    const request = vi.fn<Send>(async req => {
      expect(pending).toBe(false);
      expect(req.path).toBe('/v1/interpret?compact=1');
      expect(req.body.texts.length).toBeLessThanOrEqual(100);
      pending = true;
      const response = await send(req);
      pending = false;
      return response;
    });
    request.mockResolvedValueOnce({ ok: false, status: 429, headers: new Headers({ 'Retry-After': '0' }) });
    const progress = vi.fn();
    const result = await runColumn(lines, request, progress);
    expect(progress).toHaveBeenCalledWith(expect.stringContaining('Retrying'));
    expect(request).toHaveBeenCalledTimes(21);
    expect(request.mock.calls[0]).toEqual(request.mock.calls[1]);
    expect(result.summary.singleOrder).toBe('DMY');
    expect(result.results.map(r => r.normalized_iso)).toEqual([
      '',
      ...Array(1996).fill('2027-04-03'),
      '',
      '2027-03-25',
      '',
    ]);
  });
  it('waits for the indicated seconds and allows cancellation during the delay', async () => {
    vi.useFakeTimers();
    try {
      const request = vi
        .fn<Send>()
        .mockResolvedValue({ ok: false, status: 429, headers: new Headers({ 'Retry-After': '60' }) });
      const controller = new AbortController();
      const result = readColumn({ column: '03/04/2027' }, request, vi.fn(), controller.signal);
      await vi.advanceTimersByTimeAsync(59999);
      expect(request).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(1);
      expect(request).toHaveBeenCalledTimes(2);
      controller.abort();
      await expect(result).rejects.toMatchObject({ name: 'AbortError' });
    } finally {
      vi.useRealTimers();
    }
  });
  it('stops before the next group and identifies conflicting original rows', async () => {
    const request = vi.fn(send);
    await expect(
      runColumn(
        ['', '25/03/2027', ...Array(99).fill('03/04/2027'), '', '03/25/2027', ...Array(100).fill('03/04/2027')],
        request,
      ),
    ).rejects.toThrow(/rows 2, 103/);
    expect(request).toHaveBeenCalledTimes(2);
  });
  it('uses short years only to detect a conflict and lists the decisive rows', async () => {
    await expect(runColumn(['03/04/2027', '25/03/2027', '03/25/27'])).rejects.toThrow('rows 2, 3');
    const result = await runColumn(['03/04/2027', '25/03/27']);
    expect(result.summary.singleOrder).toBeNull();
    expect(result.results[0].normalized_iso).toBeNull();
  });
  it('does not infer a century or choose an era or an order without evidence', async () => {
    const data = await runColumn(['03/04/2027', '25/03/27', '๓/๔/๒๕๗๐', '2027-04-03']);
    expect(data.results.map(row => row.normalized_iso)).toEqual([null, null, null, '2027-04-03']);
  });
  it('validates the whole column before submission and preserves all-blank ranges', async () => {
    const request = vi.fn(send);
    await expect(runColumn(Array(2001).fill(''), request)).rejects.toThrow('2,000');
    await expect(runColumn(['', 'a'.repeat(97)], request)).rejects.toThrow('Row 2');
    expect((await runColumn(['', ' ', ''], request)).results).toHaveLength(3);
    expect(request).not.toHaveBeenCalled();
  });
  it.each(['csv', 'tsv'])('protects %s cells before quoting and optionally includes a BOM', format => {
    const rows = ['=1', '+2', '-3', '@x', '\ttext', '\rtext', ' =X', 'a,"b"', ''].map(text => ({
      text,
      normalized_iso: null,
      resolution: text ? 'invalid' : 'blank',
    }));
    const data = exportColumn(rows, format, true, true);
    expect(data.startsWith('\uFEFFinput')).toBe(true);
    for (const row of rows.slice(0, 7)) expect(data).toContain("'" + row.text);
    expect(data).toContain('"a,""b"""');
    expect(data.endsWith(format === 'csv' ? ',,\r\n' : '\t\t\r\n')).toBe(true);
    expect(exportColumn(rows, format, false, false)).toBe('iso\r\n' + '\r\n'.repeat(rows.length));
  });
});

describe('accessible page', () => {
  it('provides skip navigation, landmarks, active error feedback and reflow styles', () => {
    for (const part of [
      'class="skip" href="#try"',
      'id="try"',
      '<main>',
      '<nav ',
      '<header>',
      '<footer',
      'id="form-error"',
      'aria-live="assertive"',
      "'aria-describedby'",
      "'aria-invalid'",
      'control.focus()',
      ':focus-visible',
      'prefers-reduced-motion',
      'min-block-size:24px',
      'minmax(0,1fr)',
      'overflow-wrap:anywhere',
      'ArrowLeft',
      'ArrowRight',
      'Home',
      'End',
    ])
      expect(page).toContain(part);
    for (const [, attrs] of page.matchAll(/<(?:select|input|textarea)\b([^>]*)>/g)) {
      if (attrs.includes('aria-label=')) continue;
      const id = attrs.match(/id="([^"]+)"/)?.[1];
      expect(page).toContain('for="' + id + '"');
    }
  });
  it('keeps text contrast above 4.5 to 1 on both theme palettes', () => {
    const luminance = (hex: string) => {
      const [r, g, b] = hex
        .match(/../g)!
        .map(pair => parseInt(pair, 16) / 255)
        .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return r * 0.2126 + g * 0.7152 + b * 0.0722;
    };
    const themes = [...page.matchAll(/:root\s*\{([^}]+)\}/g)];
    expect(themes).toHaveLength(2);
    for (const [, css] of themes) {
      const colors = Object.fromEntries(
        [...css.matchAll(/--(\w+): #([0-9a-f]+);/g)].map(([, key, value]) => [
          key,
          luminance(value.length === 3 ? value + value : value),
        ]),
      );
      for (const text of ['text', 'muted', 'accent', 'notice'])
        for (const bg of ['bg', 'card', 'tint']) {
          const ratio = (colors[text] + 0.05) / (colors[bg] + 0.05);
          expect(Math.max(ratio, 1 / ratio), text + ' on ' + bg).toBeGreaterThanOrEqual(4.5);
        }
    }
  });
  it('isolates mixed scripts and switches direction for RTL locales', () => {
    expect(page).toContain("createElement('bdi')");
    expect(page).toMatch(/result\.dir\s*=\s*direction\(/);
    expect(page).toContain('id="column-text" name="column" dir="auto"');
    expect(page).toContain('<pre dir="ltr" id="json">');
    const code = page.match(/function direction\(locale\) \{[\s\S]*?\n  \}/)![0];
    const direction = new Function(code + '; return direction;')();
    for (const locale of ['ar-EG-u-nu-arab', 'he-IL', 'fa-IR', 'ur-PK']) expect(direction(locale)).toBe('rtl');
    expect(direction('en-GB')).toBe('ltr');
  });
});
