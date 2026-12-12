import { InputError, stringInput } from './errors.ts';
import { iso, utc, type CivilDate } from './dates.ts';

export type Order = 'DMY' | 'MDY' | 'YMD' | 'YDM';
export const orders: Order[] = ['DMY', 'MDY', 'YMD', 'YDM'];
export const styles = ['long', 'medium', 'short', 'full', 'unambiguous', 'iso', 'all'] as const;
export type Style = typeof styles[number];
export const supportedCalendars: readonly string[] = Intl.supportedValuesOf('calendar');

export function resolveCalendar(input: unknown = 'gregory'): string {
  if (typeof input !== 'string' || !supportedCalendars.includes(input)) {
    throw new InputError('INVALID_CALENDAR', 'calendar must be a value listed by /v1/calendars.', 'calendar');
  }
  return input;
}

export function resolveLocale(input: unknown = 'en', field = 'locale'): string {
  const value = stringInput(input, field, 100);
  try {
    const [canonical] = Intl.getCanonicalLocales(value);
    if (!canonical || Intl.DateTimeFormat.supportedLocalesOf([canonical]).length === 0) throw new Error();
    return canonical;
  } catch {
    throw new InputError('INVALID_LOCALE', 'Use a supported BCP 47 locale such as en-GB or fr-FR.', field);
  }
}

export function formatter(locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(locale, { calendar: 'gregory', ...options, timeZone: 'UTC' });
}

export function numericOrder(locale: string): Order {
  const map: Record<string, string> = { day: 'D', month: 'M', year: 'Y' };
  const order = formatter(locale, { year: 'numeric', month: 'numeric', day: 'numeric' })
    .formatToParts(utc({ year: 2027, month: 4, day: 3 })).map(p => map[p.type] ?? '').join('');
  if (!orders.includes(order as Order)) throw new InputError('UNSUPPORTED_ORDER', 'This locale does not use a supported Gregorian date order.', 'locale');
  return order as Order;
}

type FormatBase = { date: string; locale: string; calendar: string; style: Style };
export function formatDate(date: CivilDate, locale: string, style?: Exclude<Style, 'all'>, calendar?: string): FormatBase & { formatted: string };
export function formatDate(date: CivilDate, locale: string, style: 'all', calendar?: string): FormatBase & { formats: Record<string, string> };
export function formatDate(date: CivilDate, locale: string, style: Style, calendar?: string): FormatBase & ({ formatted: string } | { formats: Record<string, string> });
export function formatDate(date: CivilDate, locale: string, style: Style = 'unambiguous', calendar = 'gregory') {
  resolveCalendar(calendar);
  const value = utc(date);
  const render = (kind: Exclude<Style, 'all'>): string => {
    if (kind === 'iso') return iso(date);
    if (kind === 'unambiguous') {
      return formatter(locale, { day: 'numeric', month: 'short', year: 'numeric', calendar,
        ...(calendar === 'gregory' || calendar === 'iso8601' ? {} : { era: 'short' }),
      }).formatToParts(value)
        .map(p => p.type === 'year' && (calendar === 'gregory' || calendar === 'iso8601')
          ? new Intl.NumberFormat(locale, { useGrouping: false, minimumIntegerDigits: 4 }).format(date.year)
          : p.value).join('');
    }
    return formatter(locale, { dateStyle: kind, calendar }).format(value);
  };
  return {
    date: iso(date), locale, calendar, style,
    ...(style === 'all'
      ? { formats: Object.fromEntries(styles.filter(s => s !== 'all').map(s => [s, render(s as Exclude<Style, 'all'>)])) }
      : { formatted: render(style) }),
  };
}

export function calendarFormats(date: CivilDate, locale: string) {
  return { date: iso(date), locale, calendars: supportedCalendars.map(calendar => ({
    calendar, formatted: formatDate(date, locale, 'unambiguous', calendar).formatted,
  })) };
}

export function localeInfo(locale: string) {
  const exampleDate = utc({ year: 2027, month: 4, day: 3 });
  const parts = formatter(locale, { dateStyle: 'short' }).formatToParts(exampleDate);
  type WeekInfo = { firstDay: number; weekend: number[]; minimalDays: number };
  const instance = new Intl.Locale(locale) as Intl.Locale & { getWeekInfo?: () => WeekInfo; weekInfo?: WeekInfo };
  const week = instance.getWeekInfo?.() ?? instance.weekInfo;
  return {
    locale, calendar: 'gregory', order: numericOrder(locale),
    separator: parts.filter(p => p.type === 'literal').map(p => p.value).join('') === '' ? '' : (parts.find(p => p.type === 'literal')?.value ?? ''),
    separators: parts.filter(p => p.type === 'literal').map(p => p.value),
    example: formatter(locale, { dateStyle: 'short' }).format(exampleDate), exampleDate: '2027-04-03',
    firstDayOfWeek: week?.firstDay ?? 1,
    weekInfoSource: week ? 'Intl.Locale' : 'ISO fallback: Monday (1); locale week data unavailable',
    usesTwoDigitYear: (Array.from(parts.find(p => p.type === 'year')?.value.replace(/\p{Cf}/gu, '') ?? '').length ?? 0) === 2,
  };
}
