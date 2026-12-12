import { InputError } from './errors.ts';

export interface CivilDate { year: number; month: number; day: number }
export const DAY = 86_400_000;
export const leapYear = (year: number): boolean => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
export const daysInMonth = (year: number, month: number): number => [31, leapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;

export function reason(date: CivilDate): string | null {
  if (!Number.isInteger(date.year) || date.year < 1 || date.year > 9999) return 'Year must be between 1 and 9999.';
  if (!Number.isInteger(date.month) || date.month < 1 || date.month > 12) return `Month ${date.month} does not exist.`;
  if (!Number.isInteger(date.day) || date.day < 1) return 'Day must be at least 1.';
  if (date.day > daysInMonth(date.year, date.month)) {
    const month = new Intl.DateTimeFormat('en', { month: 'long', timeZone: 'UTC' }).format(utc({ year: date.year, month: date.month, day: 1 }));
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
export const iso = (d: CivilDate): string => `${String(d.year).padStart(4, '0')}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
export const civil = (d: Date): CivilDate => ({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() });

export function validate(value: string): { valid: boolean; date: string; reason?: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return { valid: false, date: value, reason: 'Use a Gregorian date in YYYY-MM-DD form.' };
  const [year, month, day] = value.split('-').map(Number);
  const problem = reason({ year, month, day });
  return problem ? { valid: false, date: value, reason: problem } : { valid: true, date: value };
}
export function parseISO(value: string, field = 'date'): CivilDate {
  const result = validate(value);
  if (!result.valid) throw new InputError('INVALID_DATE', result.reason!, field, 422);
  const [year, month, day] = value.split('-').map(Number);
  return { year, month, day };
}

export function dateInfo(date: CivilDate, locale: string) {
  const value = utc(date);
  const thursday = new Date(value);
  thursday.setUTCDate(value.getUTCDate() + 4 - (value.getUTCDay() || 7));
  const weekYear = thursday.getUTCFullYear();
  const week = Math.ceil(((thursday.getTime() - utc({ year: weekYear, month: 1, day: 1 }).getTime()) / DAY + 1) / 7);
  return {
    date: iso(date), locale,
    weekday: new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC', calendar: 'gregory' }).format(value),
    isoWeekday: value.getUTCDay() || 7, isoWeek: week, isoWeekYear: weekYear,
    dayOfYear: (value.getTime() - utc({ year: date.year, month: 1, day: 1 }).getTime()) / DAY + 1,
    quarter: Math.ceil(date.month / 3), leapYear: leapYear(date.year),
    daysInMonth: daysInMonth(date.year, date.month), unixTimestamp: value.getTime() / 1000,
  };
}

function addMonths(date: CivilDate, months: number): CivilDate {
  const total = date.year * 12 + date.month - 1 + months;
  const year = Math.floor(total / 12);
  const month = total % 12 + 1;
  return { year, month, day: Math.min(date.day, daysInMonth(year, month)) };
}

export function difference(from: CivilDate, to: CivilDate) {
  const delta = (utc(to).getTime() - utc(from).getTime()) / DAY;
  const direction = Math.sign(delta);
  const start = direction < 0 ? to : from;
  const end = direction < 0 ? from : to;
  let months = (end.year - start.year) * 12 + end.month - start.month;
  if (utc(addMonths(start, months)) > utc(end)) months--;
  const remainder = (utc(end).getTime() - utc(addMonths(start, months)).getTime()) / DAY;
  const count = Math.abs(delta);
  let businessDays = Math.floor(count / 7) * 5;
  const weekday = utc(start).getUTCDay();
  for (let i = 0; i < count % 7; i++) {
    const day = (weekday + i) % 7;
    if (day !== 0 && day !== 6) businessDays++;
  }
  return {
    from: iso(from), to: iso(to), days: delta, direction,
    calendar: { years: Math.floor(months / 12), months: months % 12, days: remainder },
    businessDays: businessDays === 0 ? 0 : direction * businessDays,
    rule: 'Calendar components run from the earlier date to the later date. Add years and months together, clamp to the last day of that month, then add days. Business days count Monday–Friday in [earlier, later), with the sign of the difference; holidays are not excluded.',
  };
}
