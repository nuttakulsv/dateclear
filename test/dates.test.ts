import { describe, expect, it } from 'vitest';
import { civil, dateInfo, DAY, daysInMonth, difference, iso, leapYear, parseISO, reason, utc, validate } from '../src/lib/dates.ts';

describe('Gregorian validation', () => {
  it.each([['0001-01-01', true], ['9999-12-31', true], ['2000-02-29', true], ['1900-02-29', false], ['2027-02-29', false], ['0000-01-01', false], ['10000-01-01', false], ['2027-04-31', false], ['2027-00-10', false], ['2027-13-01', false], ['2027-01-00', false], ['2027-1-3', false], ['-001-01-01', false], ['2027-01-01T00:00:00Z', false]])('%s validity is %s', (value, valid) => {
    expect(validate(value as string).valid).toBe(valid);
  });
  it('preserves early years without the Date.UTC century shift', () => {
    expect(utc(parseISO('0001-01-01')).toISOString()).toBe('0001-01-01T00:00:00.000Z');
    expect(iso(civil(utc(parseISO('0099-12-31'))))).toBe('0099-12-31');
  });
  it('provides exact reasons and rejects invalid ISO dates', () => {
    expect(validate('2027-02-29').reason).toBe('29 February does not exist in 2027.');
    expect(reason({ year: 2027, month: 13, day: 3 })).toBe('Month 13 does not exist.');
    expect(() => parseISO('2027-04-31')).toThrow('31 April');
    expect(reason({ year: 1.1, month: 1, day: 1 })).toMatch(/Year/);
  });
  it('uses exact leap-year and month rules', () => {
    expect([leapYear(2000), leapYear(1900), leapYear(2024), leapYear(2027)]).toEqual([true, false, true, false]);
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(daysInMonth(1900, 2)).toBe(28);
  });
});

describe('calendar facts', () => {
  it('reports the supplied reference date exactly', () => {
    expect(dateInfo(parseISO('2027-04-03'), 'en')).toEqual({ date: '2027-04-03', locale: 'en', weekday: 'Saturday', isoWeekday: 6, isoWeek: 13, isoWeekYear: 2027, dayOfYear: 93, quarter: 2, leapYear: false, daysInMonth: 30, unixTimestamp: 1806710400 });
  });
  it.each([['2021-01-01', 53, 2020], ['2018-12-31', 1, 2019], ['0001-01-01', 1, 1], ['9999-12-31', 52, 9999]])('handles ISO week boundaries for %s', (text, week, year) => {
    const info = dateInfo(parseISO(text as string), 'en');
    expect([info.isoWeek, info.isoWeekYear]).toEqual([week, year]);
  });
  it('handles leap days and UTC timestamps before the epoch', () => {
    expect(dateInfo(parseISO('2024-12-31'), 'en').dayOfYear).toBe(366);
    expect(dateInfo(parseISO('1969-12-31'), 'en').unixTimestamp).toBe(-86400);
  });
});

describe('date differences', () => {
  it.each([
    ['2027-01-31', '2027-02-28', { years: 0, months: 1, days: 0 }],
    ['2024-02-29', '2025-02-28', { years: 1, months: 0, days: 0 }],
    ['2027-01-31', '2027-03-30', { years: 0, months: 1, days: 30 }],
    ['2026-12-11', '2027-04-03', { years: 0, months: 3, days: 23 }],
  ])('clamps calendar months between %s and %s', (from, to, expected) => {
    expect(difference(parseISO(from), parseISO(to)).calendar).toEqual(expected);
  });
  it('handles equal dates and reversed signs without negative zero', () => {
    const same = difference(parseISO('2027-04-03'), parseISO('2027-04-03'));
    expect([same.days, same.businessDays, same.direction]).toEqual([0, 0, 0]);
    const forward = difference(parseISO('2026-12-11'), parseISO('2027-04-03'));
    const reverse = difference(parseISO('2027-04-03'), parseISO('2026-12-11'));
    expect([forward.days, forward.businessDays]).toEqual([113, 81]);
    expect([reverse.days, reverse.businessDays, reverse.calendar]).toEqual([-113, -81, forward.calendar]);
  });
  it('matches a direct weekday count for every short interval', () => {
    for (let start = 0; start < 7; start++) for (let length = 0; length < 30; length++) {
      const base = utc(parseISO('2027-04-03')).getTime() + start * DAY;
      let expected = 0;
      for (let i = 0; i < length; i++) if (![0, 6].includes(new Date(base + i * DAY).getUTCDay())) expected++;
      expect(difference(civil(new Date(base)), civil(new Date(base + length * DAY))).businessDays).toBe(expected);
    }
  });
  it('keeps the complete supported range integral', () => {
    const result = difference(parseISO('0001-01-01'), parseISO('9999-12-31'));
    expect(result.days).toBe(3652058);
    expect(Number.isInteger(result.businessDays)).toBe(true);
    expect(result.calendar).toEqual({ years: 9998, months: 11, days: 30 });
  });
});
