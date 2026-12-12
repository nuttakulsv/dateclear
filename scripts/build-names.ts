import { localeTags } from '../src/lib/catalog.ts';
import { utc } from '../src/lib/dates.ts';
import { formatter, orders, type Order } from '../src/lib/locales.ts';
import { fold, clean } from '../src/lib/text.ts';
import { writeFileSync } from 'node:fs';

const literal = (s: string) => clean(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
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

const byLanguage = new Map<string, Names>();
export const weekdayNames: Names = new Map();
export const connectiveTokens = new Set<string>();

function registerMonth(value: string, month: number, language: string) {
  const name = fold(value);
  if (!name || /^\d+$/.test(name)) return;

  let names = byLanguage.get(language);
  if (!names) byLanguage.set(language, (names = new Map()));
  insert(names, name, month);
}

const samples = Array.from({ length: 12 }, (_, i) => utc({ year: 2027, month: i + 1, day: 3 }));
const week = Array.from({ length: 7 }, (_, i) => utc({ year: 2027, month: 4, day: 5 + i }));

// Keep the actual literals alongside the names. In some languages they attach
// directly to a field, and a weekday in a sentence can differ from its standalone form.
function patternsFor(locale: string) {
  const patterns: Pattern[] = [];
  const language = new Intl.Locale(locale).language;
  const thai = language === 'th';
  for (const width of ['short', 'long'] as const) {
    const standalone = formatter(locale, { month: width });
    samples.forEach((date, i) => registerMonth(standalone.format(date), i + 1, language));
    const weekday = formatter(locale, { weekday: width });
    week.forEach((date, i) => insert(weekdayNames, fold(weekday.format(date)), i + 1));

    const variants: Intl.DateTimeFormatOptions[] = [
      { year: 'numeric', month: width, day: 'numeric' },
      { year: 'numeric', month: width, day: 'numeric', weekday: width },
      { dateStyle: width === 'long' ? 'full' : 'medium' },
    ];
    for (const options of variants) {
      const fmt = formatter(locale, options);
      const months: Names = new Map();
      const weekdays: Names = new Map();
      const parts = fmt.formatToParts(samples[3]);
      for (const part of parts) {
        if (part.type !== 'literal') continue;
        for (const word of fold(part.value).split(' ')) {
          if (/^\p{L}+$/u.test(word)) connectiveTokens.add(word);
        }
      }
      samples.forEach((date, i) => {
        const value = fmt.formatToParts(date).find(p => p.type === 'month')!.value;
        insert(months, clean(value), i + 1);
        registerMonth(value, i + 1, language);
      });
      if (parts.some(part => part.type === 'weekday')) {
        week.forEach((date, i) => {
          const value = fmt.formatToParts(date).find(p => p.type === 'weekday')!.value;
          insert(weekdays, clean(value), i + 1);
          insert(weekdayNames, fold(value), i + 1);
        });
      }
      const fields = { day: 'D', month: 'M', year: 'Y' };
      const order = parts.map(p => fields[p.type as keyof typeof fields] ?? '').join('') as Order;
      if (!orders.includes(order)) continue;
      const source = parts
        .map(({ type, value }) => {
          if (type === 'year') return '(?<year>[0-9]{1,5})';
          if (type === 'day') return '(?<day>[0-9]{1,2})';
          if (type === 'month' || type === 'weekday') {
            return '(?<' + type + '>.+?)';
          }
          return literal(value);
        })
        .join('');
      patterns.push({ expression: new RegExp('^' + source + '$', 'u'), order, months, weekdays, thai });
    }
  }
  return patterns;
}

const encode = (names: Names) => Object.fromEntries(Array.from(names, ([key, values]) => [key, [...values]]));
const patterns: string[] = [];
const tags: Record<string, number[]> = {};
for (const locale of localeTags) {
  const tag = new Intl.Locale(locale).baseName;
  if (tags[tag]) continue;
  tags[tag] = patternsFor(tag).map(pattern => {
    const entry = JSON.stringify({
      source: pattern.expression.source,
      order: pattern.order,
      thai: pattern.thai,
      months: encode(pattern.months),
      weekdays: encode(pattern.weekdays),
    });
    const index = patterns.indexOf(entry);
    return index < 0 ? patterns.push(entry) - 1 : index;
  });
}
const data = {
  icu: process.versions.icu,
  cldr: process.versions.cldr,
  languages: Object.fromEntries(Array.from(byLanguage, ([lang, names]) => [lang, encode(names)])),
  weekdays: encode(weekdayNames),
  connectives: [...connectiveTokens],
  patterns: patterns.map(p => JSON.parse(p)),
  tags,
};
writeFileSync(new URL('../src/date-names.json', import.meta.url), JSON.stringify(data) + '\n');
