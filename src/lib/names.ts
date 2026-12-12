import data from '../date-names.json' with { type: 'json' };
import type { Order } from './locales.ts';
import { fold, clean } from './text.ts';
export interface Candidate {
  order: Order;
  year: string;
  month: string;
  day: string;
  thaiMonth?: boolean;
  weekdays?: Set<number>;
}

type Names = Map<string, Set<number>>;
function insert(names: Names, key: string, value: number) {
  if (!key) return;
  const numbers = names.get(key) ?? new Set<number>();
  numbers.add(value);
  names.set(key, numbers);
}
interface Pattern {
  expression: RegExp;
  order: Order;
  months: Names;
  weekdays: Names;
  thai: boolean;
}

const monthNames: Names = new Map();
const byLanguage = new Map<string, Names>();
export function monthsFor(token: string, language?: string) {
  return (language && byLanguage.get(language)?.get(token)) || monthNames.get(token);
}

function decode(table: Record<string, number[]>): Names {
  return new Map(Object.entries(table).map(([key, values]) => [key, new Set(values)]));
}
for (const [language, table] of Object.entries(data.languages)) {
  const names = decode(table);
  byLanguage.set(language, names);
  for (const [name, numbers] of names) for (const number of numbers) insert(monthNames, name, number);
}
export const weekdayNames = decode(data.weekdays);
export const thaiMonthNames = new Set(byLanguage.get('th')?.keys());
export const connectiveTokens = new Set(data.connectives);
const layouts = new Map<string, Pattern[]>();
const byTag = new Map<string, Pattern[]>();
type Layout = {
  source: string;
  order: Order;
  months: Record<string, number[]>;
  weekdays: Record<string, number[]>;
  thai: boolean;
};
const patterns = (data.patterns as unknown as Layout[]).map(row => {
  const pattern = {
    expression: new RegExp(row.source, 'u'),
    order: row.order,
    months: decode(row.months),
    weekdays: decode(row.weekdays),
    thai: row.thai,
  };
  const group = layouts.get(row.source) ?? [];
  group.push(pattern);
  layouts.set(row.source, group);
  return pattern;
});
for (const [tag, indices] of Object.entries(data.tags)) {
  const list = indices.map(i => patterns[i]);
  byTag.set(tag, list);
  const language = tag.split('-')[0];
  if (!byTag.has(language)) byTag.set(language, list);
}
// Compile both Latin and non-Latin matchers during isolate initialization.
for (const [pattern] of layouts.values()) {
  void pattern.expression.test('3 April 2027');
  void pattern.expression.test('3 เมษายน 2570');
}

function matchLayout(value: string, patterns: Pattern[], language?: string): Candidate[] | undefined {
  const match = patterns[0].expression.exec(value)?.groups;
  if (!match) return;
  const dates = new Map<number, Candidate>();
  const token = fold(match.month);
  const selected = monthsFor(token, language);
  for (const pattern of patterns) {
    const months = pattern.months.get(match.month);
    const weekdays = pattern.weekdays.get(match.weekday);
    if (!months || (match.weekday && !weekdays)) continue;
    // Punctuation in an Intl pattern is insufficient to decide between
    // identical month names. A weekday must still match the same language.
    for (const month of !match.weekday && selected ? selected : months) {
      if (selected && !selected.has(month)) continue;
      dates.set(month, {
        order: pattern.order,
        day: match.day,
        year: match.year,
        month: String(month),
        thaiMonth: pattern.thai && /\p{L}/u.test(match.month),
        weekdays,
      });
    }
  }
  if (dates.size) return [...dates.values()];
}

export const maxMonthWords = Math.max(...Array.from(monthNames.keys(), key => key.split(' ').length));
export const maxWeekdayWords = Math.max(...Array.from(weekdayNames.keys(), key => key.split(' ').length));

export const monthStarts = new Set(Array.from(monthNames.keys(), key => key.split(' ')[0]));
// Reject long prose before trying every layout. The fallback parser can
// still recognize longer spellings and separators outside the Intl patterns.
const maxSpaces =
  Math.max(...Array.from(layouts.keys(), key => key.split(' ').length - 1)) +
  maxMonthWords +
  maxWeekdayWords -
  2;
export function localizedDate(text: string, tag?: Intl.Locale): Candidate[] | undefined {
  const value = clean(text);
  if ((value.match(/ /g)?.length ?? 0) > maxSpaces) return;
  // The common day-name-year layout can use the token dictionary directly.
  const plain = /^(\d{1,2}) ([^\d ]+) (\d{3,5})$/.exec(value);
  if (plain) {
    const token = fold(plain[2]);
    const months = monthsFor(token, tag?.language);
    if (months)
      return Array.from(months, month => ({
        order: 'DMY',
        day: plain[1],
        month: String(month),
        year: plain[3],
        thaiMonth: thaiMonthNames.has(token),
      }));
  }
  const preferred = tag ? (byTag.get(tag.baseName) ?? byTag.get(tag.language) ?? []) : [];
  for (const pattern of preferred) {
    const result = matchLayout(value, [pattern], tag?.language);
    if (result) return result;
  }
  for (const patterns of layouts.values()) {
    const result = matchLayout(value, patterns, tag?.language);
    if (result) return result;
  }
}
