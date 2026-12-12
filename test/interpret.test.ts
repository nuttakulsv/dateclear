import { describe, expect, it } from 'vitest';
import { interpret, interpretBatch, monthLocales, normalizeDigits, yearWindow } from '../src/lib/interpret.ts';
import { formatDate, formatter, localeInfo, numericOrder, resolveLocale } from '../src/lib/locales.ts';
import { parseISO, utc } from '../src/lib/dates.ts';
const options = { today: '2026-12-11' };

describe('numeric date interpretation', () => {
  it('keeps both meanings with an explicit locale preference', () => {
    const result = interpret('03/04/2027', { ...options, locale: 'en-GB' });
    expect(result.readings.map(r => [r.order, r.date])).toEqual([['DMY', '2027-04-03'], ['MDY', '2027-03-04']]);
    expect(result.ambiguous).toBe(true);
    expect(result.likely?.order).toBe('DMY');
    expect(interpret('03/04/2027', options).likely).toBeNull();
  });
  it('explains invalid calendar readings and identical dates', () => {
    expect(interpret('31/04/2027', options).invalidReadings.some(r => r.reason.includes('31 April'))).toBe(true);
    const invalid = interpret('13/14/2027', options);
    expect(invalid.valid).toBe(false);
    expect(invalid.invalidReadings).toHaveLength(4);
    expect(interpret('03/03/2027', options).ambiguous).toBe(false);
    expect(interpret('25/03/2027', options).readings.map(r => r.order)).toEqual(['DMY']);
  });
  it.each(['03-04-2027', '03.04.2027', '03 04 2027', '03. 04. 2027', '０３/０４/２０２７', '٠٣/٠٤/٢٠٢٧', '०३/०४/२०२७', '๐๓/๐๔/๒๐๒๗'])('accepts separators and Unicode digits: %s', text => {
    expect(interpret(text, options).readings[0].date).toBe('2027-04-03');
  });
  it('considers every compact layout and infers centuries', () => {
    expect(interpret('20270403', options).readings.map(r => r.date)).toEqual(['2027-04-03', '2027-03-04']);
    expect(interpret('03042027', options).readings.map(r => r.date)).toEqual(['2027-04-03', '2027-03-04']);
    const compact = interpret('030427', options);
    expect(compact.readings.some(r => r.date === '2027-04-03')).toBe(true);
    expect(compact.readings.every(r => r.centuryInferred)).toBe(true);
    expect(compact.yearWindow).toEqual({ start: 1976, end: 2075, today: options.today });
  });
  it('uses the precise pivot boundary and clamps default windows', () => {
    expect(interpret('25/03/75', options).readings[0].date).toBe('2075-03-25');
    expect(interpret('25/03/76', options).readings[0].date).toBe('1976-03-25');
    expect(interpret('25/03/27', { ...options, pivot: 1920 }).readings[0].date).toBe('1927-03-25');
    expect(yearWindow({ today: '0001-01-01' })).toBe(1);
    expect(yearWindow({ today: '9999-12-31' })).toBe(9900);
    expect(() => yearWindow({ ...options, pivot: 0 })).toThrow();
    expect(() => yearWindow({ ...options, pivot: 9901 })).toThrow();
    expect(() => yearWindow({ ...options, pivot: 1.5 })).toThrow();
  });
  it.each(['', '1234567', '12345', '-03/04/2027', '3/4-2027', 'tomorrow', '03/04/2027 extra', '2027年4월3日', 'April 2027 3', '3 2027 April'])('rejects unsupported or malformed input %s', text => {
    expect(() => interpret(text, options)).toThrow();
  });
  it('never truncates long date text', () => {
    expect(() => interpret('a'.repeat(201), options)).toThrow();
    expect(normalizeDigits('۱۲۳ 𝟘𝟙𝟚')).toBe('123 012');
  });
});

describe('localized month names', () => {
  it.each(['3 avril 2027', 'April 3, 2027', '3. März 2027', '3 MARZ 2027', '2027年4月3日', '2027년 4월 3일', '3 de abril de 2027', '3 апр. 2027', '3 kwietnia 2027'])('reads %s', text => {
    const dates = interpret(text, options).readings.map(r => r.date);
    expect(dates).toContain(text.includes('März') || text.includes('MARZ') ? '2027-03-03' : '2027-04-03');
  });
  it.each(monthLocales)('recognizes all full and abbreviated Gregorian months in %s', locale => {
    for (const month of Array.from({ length: 12 }, (_, i) => i + 1)) for (const width of ['long', 'short'] as const) {
      const date = { year: 2027, month, day: 3 };
      const text = formatter(locale, { day: 'numeric', month: width, year: 'numeric' }).format(utc(date));
      expect(interpret(text, options).readings.map(r => r.date), text).toContain(`2027-${String(month).padStart(2, '0')}-03`);
    }
  });
  it('rejects calendar-invalid textual input and extra prose', () => {
    expect(interpret('31 April 2027', options).valid).toBe(false);
    expect(() => interpret('meet on April 3 2027', options)).toThrow();
    expect(() => interpret('3 April April 2027', options)).toThrow();
  });
});

describe('locale formatting and metadata', () => {
  it.each([['en-US', 'MDY'], ['en-GB', 'DMY'], ['ja-JP', 'YMD'], ['ar-EG', 'DMY']])('learns %s field order', (locale, order) => {
    expect(numericOrder(locale)).toBe(order);
  });
  it('forces Gregorian output and retains four-digit early years', () => {
    const date = parseISO('0001-04-03');
    expect(formatDate(date, 'en', 'unambiguous').formatted).toBe('Apr 3, 0001');
    expect(formatDate(parseISO('2027-04-03'), 'th-TH', 'long').formatted).toContain('2027');
    expect(formatDate(parseISO('2027-04-03'), 'en-u-ca-hebrew', 'iso').formatted).toBe('2027-04-03');
    expect(Object.keys(formatDate(date, 'fr', 'all').formats)).toHaveLength(6);
  });
  it('returns week metadata or an explicit fallback', () => {
    const info = localeInfo('ja-JP');
    expect(info.order).toBe('YMD');
    expect(info.example).toContain('2027');
    expect(info.firstDayOfWeek).toBeGreaterThanOrEqual(1);
    expect(info.firstDayOfWeek).toBeLessThanOrEqual(7);
    expect(info.weekInfoSource).toMatch(/Intl.Locale|fallback/);
    expect(localeInfo('en-US').usesTwoDigitYear).toBe(true);
  });
  it('documents the Monday fallback when week metadata is unavailable', () => {
    const prototype = Intl.Locale.prototype;
    const descriptors = Object.getOwnPropertyDescriptors(prototype);
    try {
      Object.defineProperty(prototype, 'getWeekInfo', { configurable: true, value: undefined });
      Object.defineProperty(prototype, 'weekInfo', { configurable: true, value: undefined });
      const result = localeInfo('en-US');
      expect(result.firstDayOfWeek).toBe(1);
      expect(result.weekInfoSource).toContain('ISO fallback');
    } finally {
      for (const name of ['getWeekInfo', 'weekInfo']) {
        if (descriptors[name]) Object.defineProperty(prototype, name, descriptors[name]);
        else Reflect.deleteProperty(prototype, name);
      }
    }
  });
  it('handles uppercase Turkish month names', () => {
    expect(interpret('3 MAYIS 2027', options).readings[0].date).toBe('2027-05-03');
  });
  it.each(['en_US', 'xx-ZZ', '', 'en-123456789'])('rejects invalid or unsupported locale %s', locale => {
    expect(() => resolveLocale(locale)).toThrow();
  });
  it('canonicalizes BCP 47 locales', () => expect(resolveLocale('FR-fr')).toBe('fr-FR'));
});

describe('spreadsheet column inference', () => {
  it('uses a day above twelve to resolve the whole column', () => {
    const result = interpretBatch(['03/04/2027', '25/03/2027'], options);
    expect(result.summary).toMatchObject({ total: 2, valid: 2, invalid: 0, ambiguous: 1, consistentOrders: ['DMY'], singleOrder: 'DMY' });
  });
  it('does not invent a consistent order for mixed or invalid columns', () => {
    for (const texts of [['25/03/2027', '03/25/2027'], ['25/03/2027', 'not a date'], ['25/03/2027', '31/04/2027']]) {
      expect(interpretBatch(texts, options).summary.consistentOrders).toEqual([]);
    }
    expect(interpretBatch(['03/04/2027'], options).summary.consistentOrders).toEqual(['DMY', 'MDY']);
  });
});
