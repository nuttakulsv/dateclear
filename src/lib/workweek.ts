import { InputError } from './errors.ts';
import { DAY, parseISO, utc } from './dates.ts';

export const holidayLimit = 100;
export const dayNames = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const regions = new Intl.DisplayNames('en', { type: 'region', fallback: 'none' });

// CLDR supplemental weekData for engines without Intl.Locale week info.
function regionalWeekend(locale: Intl.Locale) {
  type Week = { weekend: number[] };
  const source = locale as Intl.Locale & { getWeekInfo?: () => Week; weekInfo?: Week };
  const data = source.getWeekInfo?.() ?? source.weekInfo;
  if (data) return data.weekend;
  const region = locale.region ?? locale.maximize().region ?? '001';
  if (region === 'AF') return [4, 5];
  if (region === 'IR') return [5];
  if (region === 'IN' || region === 'UG') return [7];
  if ('BH DZ EG IL IQ JO KW LY OM QA SA SD SY YE'.split(' ').includes(region)) return [5, 6];
  return [6, 7];
}

export function weekendDays(locale: string, input?: string) {
  if (input === undefined || input === 'locale')
    return regionalWeekend(new Intl.Locale(/^x-/i.test(locale) ? 'en' : locale));
  if (/^[a-z]{2}$/i.test(input)) {
    const region = input.toUpperCase();
    if (region === 'ZZ' || !regions.of(region))
      throw new InputError('INVALID_WEEKEND', 'Unknown weekend region.', 'weekend', 422);
    return regionalWeekend(new Intl.Locale('und-' + region));
  }
  if (input === 'none') return [];
  const days = input
    .toLowerCase()
    .split(/[,-]/)
    .map(part => {
      const key = part.trim();
      return /^[1-7]$/.test(key) ? Number(key) : dayNames.indexOf(key) + 1;
    });
  if (days.includes(0) || new Set(days).size !== days.length)
    throw new InputError(
      'INVALID_WEEKEND',
      'Use a region, none or distinct weekdays such as fri,sat or 5,6.',
      'weekend',
    );
  if (days.length === 7)
    throw new InputError('INVALID_WEEKEND', 'At least one working day is required.', 'weekend', 422);
  return days.sort((a, b) => a - b);
}

export interface Workweek {
  weekend: number[];
  holidays: number[];
}

export function workweek(locale: string, preset?: string, holidays?: string): Workweek {
  const weekend = weekendDays(locale, preset);
  const entries = holidays === undefined || holidays === '' ? [] : holidays.split(',');
  if (entries.length > holidayLimit)
    throw new InputError('WORK_LIMIT_EXCEEDED', 'Use at most 100 holiday dates.', 'holidays', 422);
  const unique = new Set<number>();
  for (const entry of entries) {
    const date = utc(parseISO(entry.trim(), 'holidays'));
    if (!weekend.includes(date.getUTCDay() || 7)) unique.add(date.getTime() / DAY);
  }
  return { weekend, holidays: [...unique].sort((a, b) => a - b) };
}
