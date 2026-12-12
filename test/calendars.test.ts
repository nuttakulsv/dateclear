import { describe, expect, it } from 'vitest';
import { interpret, interpretBatch, resolveEra } from '../src/lib/interpret.ts';
import { calendarFormats, formatDate, resolveCalendar, styles, supportedCalendars } from '../src/lib/locales.ts';
import { parseISO, utc } from '../src/lib/dates.ts';
import app from '../src/index.ts';

const options = { today: '2026-12-11' };
const date = parseISO('2027-04-03');

describe('Buddhist Era interpretation', () => {
  it.each([
    ['๓/๔/๒๕๗๐', undefined], ['3 เมษายน 2570', undefined],
    ['3 เม.ย. 2570', undefined], ['3/4/2570', 'th-TH'], ['3/4/2570', 'th-u-nu-latn'],
  ])('retains CE and prefers BE for %s in %s', (text, locale) => {
    const result = interpret(text!, { ...options, locale });
    expect(result.readings).toContainEqual(expect.objectContaining({ date: '2570-04-03', era: 'CE' }));
    expect(result.readings).toContainEqual(expect.objectContaining({ date: '2027-04-03', era: 'BE' }));
    expect(result.likely).toMatchObject({ date: '2027-04-03', era: 'BE', order: 'DMY' });
    expect(result.likely?.explanation).toContain('2570 minus 543');
    expect(result.ambiguous).toBe(true);
    expect(result.confidence).toContain('CE alternatives');
  });
  it('still uses the explicit locale order when preferring BE', () => {
    expect(interpret('๓/๔/๒๕๗๐', { ...options, locale: 'en-US' }).likely).toMatchObject({ date: '2027-03-04', era: 'BE', order: 'MDY' });
  });
  it('does not turn ordinary future CE dates into BE without Thai evidence', () => {
    const result = interpret('3/4/2570', { ...options, locale: 'en-GB' });
    expect(result.readings.every(r => r.era === 'CE')).toBe(true);
    expect(result.likely?.date).toBe('2570-04-03');
  });
  it('applies the auto threshold to the explicit year', () => {
    expect(interpret('3 เมษายน 2399', options).readings.every(r => r.era === 'CE')).toBe(true);
    expect(interpret('3 เมษายน 2400', options).readings.some(r => r.era === 'BE' && r.date === '1857-04-03')).toBe(true);
    expect(interpret('3 เมษายน 70', options).readings.every(r => r.era === 'CE')).toBe(true);
  });
  it('respects explicit era overrides', () => {
    const ce = interpret('๓/๔/๒๕๗๐', { ...options, era: 'ce' });
    expect(ce.readings.every(r => r.era === 'CE')).toBe(true);
    expect(ce.likely).toBeNull();
    const be = interpret('3/4/2570', { ...options, era: 'be', locale: 'en-GB' });
    expect(be.readings.every(r => r.era === 'BE')).toBe(true);
    expect(be.likely?.date).toBe('2027-04-03');
  });
  it('validates leap days after converting the era', () => {
    const leap = interpret('29 กุมภาพันธ์ 2563', options);
    expect(leap.readings).toHaveLength(1);
    expect(leap.readings[0]).toMatchObject({ date: '2020-02-29', era: 'BE' });
    expect(leap.invalidReadings).toContainEqual(expect.objectContaining({ era: 'CE', reason: '29 February does not exist in 2563.' }));
    const invalidBE = interpret('29 กุมภาพันธ์ 2400', options);
    expect(invalidBE.readings[0]).toMatchObject({ date: '2400-02-29', era: 'CE' });
    expect(invalidBE.invalidReadings).toContainEqual(expect.objectContaining({ era: 'BE', reason: '29 February does not exist in 1857.' }));
  });
  it.each([['3/4/544', '0001-04-03'], ['31/12/10542', '9999-12-31']])('supports Gregorian year bounds through BE input %s', (text, expected) => {
    expect(interpret(text, { ...options, era: 'be' }).readings.map(r => r.date)).toContain(expected);
  });
  it.each(['3 เมษายน 543', '3 เมษายน 0', '3 เมษายน 10543'])('rejects BE years outside Gregorian bounds: %s', text => {
    const result = interpret(text, { ...options, era: 'be' });
    expect(result.valid).toBe(false);
    expect(result.invalidReadings[0]).toMatchObject({ era: 'BE', reason: 'Year must be between 1 and 9999.' });
  });
  it('infers two-digit BE centuries in the equivalent pivot window', () => {
    const result = interpret('25/03/70', { ...options, era: 'be' });
    expect(result.readings[0]).toMatchObject({ date: '2027-03-25', era: 'BE', centuryInferred: true });
    expect(result.yearWindow).toMatchObject({ start: 1976, end: 2075 });
    expect(interpret('25/03/19', { ...options, era: 'be' }).readings[0].date).toBe('1976-03-25');
    expect(interpret('25/03/18', { ...options, era: 'be' }).readings[0].date).toBe('2075-03-25');
    expect(interpret('25/03/70', { ...options, era: 'be', pivot: 1920 }).readings[0].date).toBe('1927-03-25');
  });
  it('uses one era option for the whole batch without dropping ambiguity', () => {
    const result = interpretBatch(['๓/๔/๒๕๗๐', '25/03/2570'], { ...options, locale: 'th' });
    expect(result.summary).toMatchObject({ valid: 2, ambiguous: 2, singleOrder: 'DMY' });
    const be = interpretBatch(['3/4/2570', '25/03/2570'], { ...options, era: 'be' });
    expect(be.results.every(r => 'readings' in r && r.readings.every(reading => reading.era === 'BE'))).toBe(true);
  });
  it.each(['BE', 'CE', 'unknown', '', null, 1])('rejects invalid era %j', era => {
    expect(() => resolveEra(era)).toThrow('era must');
  });
  it('provides era details through GET, POST and convert', async () => {
    const q = new URLSearchParams({ text: '๓/๔/๒๕๗๐', today: options.today });
    const response = await app.request('/v1/interpret?' + q);
    expect(response.status).toBe(200);
    const result = await response.json() as ReturnType<typeof interpret>;
    expect(result.likely?.date).toBe('2027-04-03');
    const batch = await app.request('/v1/interpret', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ texts: ['3/4/2570'], era: 'be', today: options.today }) });
    expect(batch.status).toBe(200);
    expect(await batch.json()).toMatchObject({ results: [{ readings: [expect.objectContaining({ era: 'BE', date: '2027-04-03' }), expect.anything()] }] });
    const converted = await app.request('/v1/convert?' + new URLSearchParams({ text: '3 เมษายน 2570', from: 'th', to: 'en-GB', today: options.today }));
    expect(converted.status).toBe(200);
    expect(await converted.json()).toMatchObject({ date: '2027-04-03', era: 'BE', unambiguous: '3 Apr 2027' });
  });
});

describe('Intl calendar output', () => {
  it.each(supportedCalendars)('formats every style in %s using Intl', calendar => {
    for (const locale of ['en', 'th-TH', 'ar-EG', 'ja-JP']) {
      for (const style of ['long', 'medium', 'short', 'full'] as const) {
        const expected = new Intl.DateTimeFormat(locale, { calendar, dateStyle: style, timeZone: 'UTC' }).format(utc(date));
        expect(formatDate(date, locale, style, calendar)).toMatchObject({ date: '2027-04-03', calendar, formatted: expected });
      }
    }
    expect(formatDate(date, 'en', 'all', calendar).formats.iso).toBe('2027-04-03');
    expect(Object.keys(formatDate(date, 'en', 'all', calendar).formats)).toHaveLength(styles.length - 1);
  });
  it('uses the selected year and era in unambiguous output', () => {
    expect(formatDate(date, 'en', 'unambiguous', 'buddhist').formatted).toBe('Apr 3, 2570 BE');
    expect(formatDate(date, 'en', 'unambiguous', 'japanese').formatted).toBe('Apr 3, 9 Reiwa');
    for (const calendar of ['chinese', 'dangi', 'hebrew', 'persian']) {
      const expected = new Intl.DateTimeFormat('en', { calendar, day: 'numeric', month: 'short', year: 'numeric', era: 'short', timeZone: 'UTC' }).format(utc(date));
      expect(formatDate(date, 'en', 'unambiguous', calendar).formatted).toBe(expected);
    }
  });
  it('keeps Gregorian defaults and lets calendar override locale extensions', () => {
    expect(formatDate(date, 'th').calendar).toBe('gregory');
    expect(formatDate(date, 'en-u-ca-hebrew', 'long').formatted).toBe('April 3, 2027');
    expect(formatDate(date, 'en-u-ca-hebrew', 'long', 'buddhist').formatted).toBe('April 3, 2570 BE');
    expect(formatDate(parseISO('0001-04-03'), 'en').formatted).toBe('Apr 3, 0001');
  });
  it.each(['0001-01-01', '9999-12-31', '2024-02-29'])('formats date bounds and leap days in every calendar: %s', text => {
    const result = calendarFormats(parseISO(text), 'en');
    expect(result.date).toBe(text);
    expect(result.calendars.map(c => c.calendar)).toEqual(Intl.supportedValuesOf('calendar'));
    expect(result.calendars.every(c => c.formatted.length > 0)).toBe(true);
  });
  it.each(['unknown', 'gregorian', 'Buddhist', '', null, 1])('rejects unsupported calendar %j', calendar => {
    expect(() => resolveCalendar(calendar)).toThrow('calendar must');
  });
  it.each(supportedCalendars)('serves %s through format with CORS and caching', async calendar => {
    const response = await app.request('/v1/format?' + new URLSearchParams({ date: '2027-04-03', locale: 'en', calendar, style: 'all' }));
    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=86400');
    expect(await response.json()).toMatchObject({ date: '2027-04-03', calendar, formats: formatDate(date, 'en', 'all', calendar).formats });
  });
  it('lists exactly the runtime calendars with locale labels', async () => {
    const response = await app.request('/v1/calendars?date=2027-04-03&locale=fa');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(calendarFormats(date, 'fa'));
  });
});
