import type { Workweek } from './workweek.ts';
import { InputError } from './errors.ts';

export interface CivilDate {
  year: number;
  month: number;
  day: number;
}
export const DAY = 86_400_000;
export const leapYear = (year: number): boolean => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
export const daysInMonth = (year: number, month: number): number =>
  [31, leapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;

const monthName = new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' });
export function reason(date: CivilDate): string | null {
  if (!Number.isInteger(date.year) || date.year < 1 || date.year > 9999)
    return 'Year must be between 1 and 9999.';
  if (!Number.isInteger(date.month) || date.month < 1 || date.month > 12)
    return `Month ${date.month} does not exist.`;
  if (!Number.isInteger(date.day) || date.day < 1) return 'Day must be at least 1.';
  if (date.day > daysInMonth(date.year, date.month)) {
    const month = monthName.format(utc({ year: date.year, month: date.month, day: 1 }));
    return `${date.day} ${month} does not exist in ${date.year}.`;
  }
  return null;
}

export function utc(date: CivilDate): Date {
  // setUTCFullYear preserves years 1–99, which Date.UTC would shift into the 1900s.
  const result = new Date(0);
  result.setUTCFullYear(date.year, date.month - 1, date.day);
  return result;
}
export const iso = (d: CivilDate): string =>
  `${String(d.year).padStart(4, '0')}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
export const civil = (d: Date): CivilDate => ({
  year: d.getUTCFullYear(),
  month: d.getUTCMonth() + 1,
  day: d.getUTCDate(),
});

export function validate(value: string): { valid: boolean; date: string; reason?: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
    return { valid: false, date: value, reason: 'Use a Gregorian date in YYYY-MM-DD form.' };
  const [year, month, day] = value.split('-').map(Number);
  const problem = reason({ year, month, day });
  return problem ? { valid: false, date: value, reason: problem } : { valid: true, date: value };
}
export function parseISO(value: string, field = 'date'): CivilDate {
  const result = validate(value);
  if (!result.valid)
    throw new InputError(
      'INVALID_DATE',
      result.reason!,
      field,
      field === 'text' || /^\d{4}-\d{2}-\d{2}$/.test(value) ? 422 : 400,
    );
  const [year, month, day] = value.split('-').map(Number);
  return { year, month, day };
}

export function weekInfo(value: Date) {
  const thursday = new Date(value);
  thursday.setUTCDate(value.getUTCDate() + 4 - (value.getUTCDay() || 7));
  const weekYear = thursday.getUTCFullYear();
  const week = Math.ceil(
    ((thursday.getTime() - utc({ year: weekYear, month: 1, day: 1 }).getTime()) / DAY + 1) / 7,
  );
  return { isoWeek: week, isoWeekYear: weekYear };
}

export function dateInfo(date: CivilDate, locale: string) {
  const value = utc(date);
  return {
    date: iso(date),
    locale,
    weekday: new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC', calendar: 'gregory' }).format(
      value,
    ),
    isoWeekday: value.getUTCDay() || 7,
    ...weekInfo(value),
    dayOfYear: (value.getTime() - utc({ year: date.year, month: 1, day: 1 }).getTime()) / DAY + 1,
    quarter: Math.ceil(date.month / 3),
    leapYear: leapYear(date.year),
    daysInMonth: daysInMonth(date.year, date.month),
    unixTimestamp: value.getTime() / 1000,
  };
}

function addMonths(date: CivilDate, months: number): CivilDate {
  const total = date.year * 12 + date.month - 1 + months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  return { year, month, day: Math.min(date.day, daysInMonth(year, month)) };
}

const defaultWeek: Workweek = { weekend: [6, 7], holidays: [] };
const weekday = (day: number) => ((((day + 3) % 7) + 7) % 7) + 1;

export function difference(from: CivilDate, to: CivilDate, week = defaultWeek) {
  const delta = (utc(to).getTime() - utc(from).getTime()) / DAY;
  const direction = Math.sign(delta);
  const start = direction < 0 ? to : from;
  const end = direction < 0 ? from : to;
  let months = (end.year - start.year) * 12 + end.month - start.month;
  if (utc(addMonths(start, months)) > utc(end)) months--;
  const remainder = (utc(end).getTime() - utc(addMonths(start, months)).getTime()) / DAY;
  const count = Math.abs(delta);
  const first = utc(start).getTime() / DAY;
  let businessDays = Math.floor(count / 7) * (7 - week.weekend.length);
  for (let i = 0; i < count % 7; i++) {
    if (!week.weekend.includes(weekday(first + i))) businessDays++;
  }
  const holidays_applied = week.holidays.filter(day => day >= first && day < first + count).length;
  businessDays -= holidays_applied;
  return {
    from: iso(from),
    to: iso(to),
    days: delta,
    direction,
    calendar: { years: Math.floor(months / 12), months: months % 12, days: remainder },
    weekend: week.weekend,
    holidays_applied,
    businessDays: businessDays === 0 ? 0 : direction * businessDays,
    rule: 'Calendar components run from the earlier date to the later date. Add years and months together, clamp to the last day of that month, then add days. Business days exclude weekends and supplied holidays in [earlier, later) and follow the direction of the difference.',
  };
}

export function addToDate(
  date: CivilDate,
  months: number,
  days: number,
  businessDays: number,
  week = defaultWeek,
) {
  return addWithCalendar(date, months, days, businessDays, week).date;
}

export function addWithCalendar(
  date: CivilDate,
  months: number,
  days: number,
  businessDays: number,
  week: Workweek,
) {
  for (const [field, value, max] of [
    ['months', months, 120000],
    ['days', days, 3660000],
    ['business_days', businessDays, 3660000],
  ] as const) {
    if (!Number.isSafeInteger(value) || Math.abs(value) > max)
      throw new InputError(
        'INVALID_AMOUNT',
        `${field} must be an integer between -${max} and ${max}.`,
        field,
        422,
      );
  }
  const shifted = addMonths(date, months);
  if (reason(shifted))
    throw new InputError('DATE_OUT_OF_RANGE', 'The resulting date must be in years 1–9999.', 'date', 422);
  const origin = utc(shifted).getTime() / DAY + days;
  const direction = Math.sign(businessDays);
  const perWeek = 7 - week.weekend.length;
  // Skip complete weeks, leaving the final working day to be found explicitly.
  // This also handles a weekend start and a whole number of working weeks.
  const steps = Math.abs(businessDays);
  const weeks = steps ? Math.floor((steps - 1) / perWeek) : 0;
  let end = origin + direction * weeks * 7;
  function advance(count: number) {
    while (count > 0) {
      end += direction;
      if (!week.weekend.includes(weekday(end))) count--;
    }
  }
  advance(steps - weeks * perWeek);
  let holidays_applied = 0;
  // In travel order, each replacement day can itself land on another holiday.
  for (const day of direction < 0 ? [...week.holidays].reverse() : week.holidays) {
    if ((day - origin) * direction <= 0) continue;
    if ((day - end) * direction > 0) break;
    advance(1);
    holidays_applied++;
  }
  const answer = civil(new Date(end * DAY));
  if (reason(answer))
    throw new InputError('DATE_OUT_OF_RANGE', 'The resulting date must be in years 1–9999.', 'date', 422);
  return { date: answer, weekend: week.weekend, holidays_applied };
}
