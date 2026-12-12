import { describe, expect, it, vi } from 'vitest';
import app from '../src/index.ts';
import { localeTags, type localeCatalog } from '../src/lib/catalog.ts';
import { addToDate, iso, parseISO } from '../src/lib/dates.ts';
import { interpret, interpretBatch } from '../src/lib/interpret.ts';
import { formatDate, formatter } from '../src/lib/locales.ts';
import { fromExcel, toExcel } from '../src/lib/serial.ts';
import { zoneClock, type zoneCatalog } from '../src/lib/zones.ts';

const today = '2026-12-11';
const date = '2027-04-03';
const read = (text: string) => interpret(text, { today });
const post = (body: unknown) =>
  app.request('/v1/interpret', {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { 'content-type': 'application/json' },
  });

describe('explicit date syntax', () => {
  it.each([
    ['2027-04-03T00:15:44.125+05:30', 'ISO_DATETIME', date],
    ['2027-W13-6', 'ISO_WEEK_DATE', date],
    ['2027W136', 'ISO_WEEK_DATE', date],
    ['20270403T1230Z', 'ISO_DATETIME', date],
    ['2020-W53-5', 'ISO_WEEK_DATE', '2021-01-01'],
    ['2027-093', 'ORDINAL_DATE', date],
    ['2024-366', 'ORDINAL_DATE', '2024-12-31'],
    ['Sat, 03 Apr 2027 05:30:00 +0530', 'RFC2822', date],
    ['03 Apr 2027 05:30 -0400', 'RFC2822', date],
    ['Sat, 03 Apr 2027 00:00:00 GMT', 'HTTP_DATE', date],
    ['Saturday, 03-Apr-27 00:00:00 GMT', 'HTTP_DATE', date],
    ['Sat Apr  3 00:00:00 2027', 'HTTP_DATE', date],
    ['令和9年4月3日', 'JAPANESE_ERA', date],
    ['令和元年5月1日', 'JAPANESE_ERA', '2019-05-01'],
    ['R9.4.3', 'JAPANESE_ERA', date],
    ['H31.4.30', 'JAPANESE_ERA', '2019-04-30'],
    ['民國116年4月3日', 'ROC_ERA', date],
    ['Minguo 1/1/1', 'ROC_ERA', '1912-01-01'],
    ['unix=0', 'UNIX_SECONDS', '1970-01-01'],
    ['unix=-1', 'UNIX_SECONDS', '1969-12-31'],
    ['unix=1806710400000', 'UNIX_MILLISECONDS', date],
    ['excel=46480', 'EXCEL_1900', date],
  ])('parses %s and identifies the rule', (text, rule, expected) => {
    expect(read(text)).toMatchObject({ valid: true, ambiguous: false, rule, readings: [{ date: expected }] });
  });
  it('preserves wall dates even if the UTC day changes', () => {
    expect(read('2027-04-03T00:15:44.125+05:30')).toMatchObject({
      time: '00:15:44.125',
      offset: '+05:30',
      instant: '2027-04-02T18:45:44.125Z',
      readings: [{ date }],
    });
    expect(read('2027-04-03T07:09')).toMatchObject({ time: '07:09:00', offset: null });
    expect(read('20270403T001544,125+05')).toMatchObject({
      time: '00:15:44.125',
      offset: '+05:00',
      instant: '2027-04-02T19:15:44.125Z',
    });
    expect(read('Sat, 03 Apr 2027 05:30:00 +0530').instant).toBe('2027-04-03T00:00:00.000Z');
    expect(read('Saturday, 03-Apr-27 00:00:00 GMT').readings[0].centuryInferred).toBe(true);
  });
  it.each([
    '2027-W53-1',
    '2027-W00-1',
    '2027-W13-8',
    '2027-366',
    '2027-000',
    '2027-04-31T00:00Z',
    '2027-04-03T24:01Z',
    '2027-04-03T11:00+25:00',
    'Sun, 03 Apr 2027 00:00:00 GMT',
    'R1.4.30',
    'H31.5.1',
    'R0.5.1',
    'R9.4-3',
    '民國0年1月1日',
    'unix=1.2',
    'unix=9999999999999999',
    '1806710400',
    '1806710400000',
    'excel=60',
    'excel=60.5',
    'excel=1e3',
  ])('refuses invalid or unapproved %s', text => expect(() => read(text)).toThrow());

  it.each([
    ['unix=1806710400', 'UNIX_SECONDS'],
    ['text=1806710400&allow_timestamp=1', 'UNIX_SECONDS'],
    ['text=1806710400000&allow_timestamp=1', 'UNIX_MILLISECONDS'],
    ['excel=46480', 'EXCEL_1900'],
    ['excel=45018&excel_system=1904', 'EXCEL_1904'],
  ])('accepts %s as an explicit query source', async (query, rule) => {
    const response = await app.request('/v1/interpret?' + query);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ rule, readings: [{ date }] });
  });
  it('converts explicitly marked dates independently of the source convention', async () => {
    const response = await app.request(
      '/v1/convert?from=en-US&to=en-GB&excel=45018&excel_system=1904&numbering_system=deva',
    );
    expect(await response.json()).toMatchObject({ date, unambiguous: '३ Apr २०२७' });
  });
  it('keeps the 1900 leap-day gap and 1904 epoch exact', () => {
    for (const [serial, expected] of [
      [0, '1899-12-31'],
      [1, '1900-01-01'],
      [59, '1900-02-28'],
      [61, '1900-03-01'],
      [46480, date],
    ] as const) {
      expect(iso(fromExcel(String(serial), '1900').date)).toBe(expected);
      expect(toExcel(parseISO(expected))).toBe(serial);
    }
    expect(iso(fromExcel('0', '1904').date)).toBe('1904-01-01');
    expect(iso(fromExcel('60', '1904').date)).toBe('1904-03-01');
    expect(fromExcel('46480.5', '1900').time).toBe('12:00:00.000');
    expect(fromExcel('-0.25', '1904').time).toBe('18:00:00.000');
    expect(fromExcel('1.00000001', '1900').time).toBe('00:00:00.001');
  });
  it('exports machine values independently of the output calendar and digits', async () => {
    const response = await app.request(
      '/v1/format?date=2027-04-03&style=all&calendar=buddhist&locale=en&numbering_system=thai',
    );
    expect(await response.json()).toMatchObject({
      formats: {
        iso: date,
        excel: 46480,
        unix: 1806710400,
        rfc2822: 'Sat, 03 Apr 2027 00:00:00 +0000',
        long: expect.stringContaining('๒๕๗๐'),
      },
    });
    for (const [style, formatted] of [
      ['excel', 46480],
      ['unix', 1806710400],
      ['rfc2822', 'Sat, 03 Apr 2027 00:00:00 +0000'],
    ]) {
      expect(await (await app.request('/v1/format?date=2027-04-03&style=' + style)).json()).toMatchObject({
        formatted,
      });
    }
  });
});

describe('date arithmetic, local time and offsets', () => {
  it.each([
    ['2027-01-31', 1, 0, 0, '2027-02-28'],
    ['2024-03-31', -1, 0, 0, '2024-02-29'],
    ['2027-01-31', 1, 0, 1, '2027-03-01'],
    ['2027-04-03', 0, 0, -1, '2027-04-02'],
    ['2027-04-03', 0, 0, 5, '2027-04-09'],
    ['2027-04-05', 0, 0, -5, '2027-03-29'],
    ['2027-04-03', 0, 0, 0, '2027-04-03'],
    ['2027-04-02', 0, 2, 1, '2027-04-05'],
  ] as const)('adds to %s in the documented order', (start, months, days, business, expected) => {
    expect(iso(addToDate(parseISO(start), months, days, business))).toBe(expected);
  });
  it('accepts empty optional amounts and returns a localized answer', async () => {
    const result = await app.request(
      '/v1/add?date=2027-01-31&months=1&days=0&business_days=&locale=en&numbering_system=deva',
    );
    expect(await result.json()).toMatchObject({ date: '2027-02-28', formatted: 'Feb २८, २०२७' });
  });
  it('calculates daylight saving changes and fractional offsets', () => {
    expect(zoneClock(new Date('2027-03-28T00:59:59Z'), 'Europe/Paris')).toMatchObject({
      offset: '+01:00',
      time: '01:59:59',
    });
    expect(zoneClock(new Date('2027-03-28T01:00:00Z'), 'Europe/Paris')).toMatchObject({
      offset: '+02:00',
      time: '03:00:00',
    });
    expect(zoneClock(new Date('2027-04-03T19:00:00Z'), 'Asia/Kathmandu')).toMatchObject({
      date: '2027-04-04',
      offset: '+05:45',
    });
  });
  it('uses the zone for the default reference year with explicit today taking precedence', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-12-31T23:30:00Z'));
      const now = await app.request('/v1/now?tz=Europe/Paris&locale=en&numbering_system=deva');
      expect(await now.json()).toMatchObject({
        date: '2027-01-01',
        time: '00:30:00',
        offset: '+01:00',
        formatted: 'Jan १, २०२७',
      });
      for (const url of ['/v1/interpret?text=25/03/76', '/v1/convert?from=en-GB&to=en&text=25/03/76']) {
        expect(await (await app.request(url + '&tz=Europe/Paris')).json()).toMatchObject({
          yearWindow: { today: '2027-01-01', start: 1977 },
        });
        expect(await (await app.request(url + '&tz=Europe/Paris&today=2026-12-31')).json()).toMatchObject({
          yearWindow: { start: 1976 },
        });
      }
      expect(await (await post({ texts: ['25/03/76'], tz: 'Europe/Paris' })).json()).toMatchObject({
        results: [
          {
            normalized: '25/03/76',
            normalized_iso: null,
            readings: expect.arrayContaining([expect.objectContaining({ date: '2076-03-25' })]),
          },
        ],
      });
    } finally {
      vi.useRealTimers();
    }
  });
  it('lists each runtime zone once with current localized offsets', async () => {
    const response = await app.request('/v1/timezones?locale=fr-FR');
    const body = (await response.json()) as ReturnType<typeof zoneCatalog>;
    const zones = body.regions.flatMap(r => r.zones);
    expect(zones.map(z => z.tz).sort()).toEqual(['UTC', ...Intl.supportedValuesOf('timeZone')].sort());
    const paris = body.regions.find(r => r.region === 'Europe')?.zones.find(z => z.tz === 'Europe/Paris');
    expect(paris?.offset).toBe(zoneClock(new Date(body.instant), 'Europe/Paris').offset);
    expect(paris?.name).toBeTruthy();
  });
});

describe('column decisions and locale coverage', () => {
  it('normalizes only resolved rows and preserves the source digits separately', () => {
    const result = interpretBatch(['٠٣/٠٤/٢٠٢٧', '25/03/2027', '2027-W13-6'], { today });
    expect(result.summary.singleOrder).toBe('DMY');
    expect(result.results.map(item => item.normalized_iso)).toEqual([date, '2027-03-25', date]);
    expect(result.results[0].normalizedInput).toBe('03/04/2027');
    expect(result.csv[0]).toEqual(['٠٣/٠٤/٢٠٢٧', date, 'resolved']);
    const mixed = interpretBatch(['03/04/2027', 'bad', '3 เมษายน 2570'], { today });
    expect(mixed.results.map(item => item.normalized_iso)).toEqual([null, null, null]);
    expect(mixed.csv[1]).toEqual(['bad', '', 'unresolved']);
  });
  it('applies batch system, numbering and timestamp settings', async () => {
    const response = await post({
      texts: ['excel=45018', '1806710400'],
      today,
      allow_timestamp: true,
      excel_system: '1904',
      numbering_system: 'thai',
    });
    expect(await response.json()).toMatchObject({
      results: [
        { normalized_iso: date, rule: 'EXCEL_1904', readings: [{ label: expect.stringContaining('๒๐๒๗') }] },
        { normalized_iso: date, rule: 'UNIX_SECONDS' },
      ],
    });
  });
  it('supports every catalog tag in formatting and parses its contextual names', async () => {
    const response = await app.request('/v1/locales?locale=fr-FR');
    const { locales } = (await response.json()) as ReturnType<typeof localeCatalog>;
    expect(locales.length).toBeGreaterThanOrEqual(120);
    expect(locales.map(item => item.tag)).toEqual(localeTags);
    expect(localeTags).toEqual(
      expect.arrayContaining([
        'ar-EG-u-nu-arab',
        'hi-IN-u-nu-deva',
        'th-TH-u-nu-thai',
        'bn-BD-u-nu-beng',
        'fa-IR-u-nu-arabext',
      ]),
    );
    for (const entry of locales) {
      const locale = entry.tag;
      expect(Object.values(entry).every(Boolean), locale).toBe(true);
      const result = await app.request('/v1/format?date=2027-04-03&style=all&locale=' + locale);
      expect(result.status, locale).toBe(200);
      const full = formatDate(parseISO(date), locale, 'full').formatted;
      const abbreviated = formatter(locale, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        weekday: 'short',
      }).format(new Date(date));
      for (const text of [full, abbreviated]) {
        expect(
          read(text).readings.map(r => r.date),
          text,
        ).toContain(date);
        expect(
          interpret(text, { today, locale }).readings.map(r => r.date),
          locale + ' ' + text,
        ).toContain(date);
      }
    }
  }, 15000);
  it('keeps digit choice independent of source order', async () => {
    const result = await app.request('/v1/interpret?text=03/04/2027&numbering_system=deva');
    expect(await result.json()).toMatchObject({
      likely: null,
      readings: expect.arrayContaining([expect.objectContaining({ label: expect.stringContaining('२०२७') })]),
    });
  });
  it('validates the weekday and honors an explicit numbering override', async () => {
    expect(read('samedi 3 avril 2027').readings[0].date).toBe(date);
    expect(read('Sunday, April 3, 2027').valid).toBe(false);
    expect(read('Thu 03/04/2027').readings.map(r => r.date)).toEqual(['2027-03-04']);
    const response = await app.request(
      '/v1/format?date=2027-04-03&locale=hi-IN-u-nu-deva&numbering_system=latn',
    );
    expect(await response.json()).toMatchObject({ formatted: expect.stringContaining('2027') });
  });
  it.each([
    ['/v1/now?tz=Bad/Place', 400],
    ['/v1/now?tz=%2B04:00', 400],
    ['/v1/timezones?locale=bad_tag', 400],
    ['/v1/locales?numbering_system=bad', 400],
    ['/v1/locales?locale=bad_tag', 400],
    ['/v1/add', 400],
    ['/v1/add?date=2027-04-03&months=1.1', 400],
    ['/v1/add?date=2027-04-03&business_days=99999999', 422],
    ['/v1/add?date=0001-01-01&days=-1', 422],
    ['/v1/add?date=9999-12-31&months=1', 422],
    ['/v1/interpret?unix=1&excel=1', 400],
    ['/v1/interpret?text=123&unix=1', 400],
    ['/v1/interpret?unix=abc', 422],
    ['/v1/interpret?excel=60', 422],
    ['/v1/interpret?excel=1&excel_system=1903', 400],
    ['/v1/interpret?text=1806710400&allow_timestamp=0', 422],
    ['/v1/interpret?text=1806710400&allow_timestamp=yes', 400],
    ['/v1/interpret?text=25/03/76&tz=bad', 400],
    ['/v1/convert?from=th&to=en&text=3/4/2027&numbering_system=bad', 400],
  ] as const)('rejects invalid input at %s', async (url, status) => {
    const response = await app.request(url);
    expect(response.status).toBe(status);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(await response.json()).toMatchObject({ error: { code: expect.any(String) } });
  });
  it.each([{ tz: 'Bad' }, { allow_timestamp: '1' }, { excel_system: 1900 }, { numbering_system: 'invalid' }])(
    'rejects invalid batch settings %j',
    async option => {
      expect((await post({ ...option, texts: ['03/04/2027'] })).status).toBe(400);
    },
  );
});
