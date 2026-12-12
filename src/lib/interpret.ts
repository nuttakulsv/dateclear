import { iso, parseISO, reason, type CivilDate, utc } from './dates.ts';
import { InputError, stringInput } from './errors.ts';
import { formatter, numericOrder, orders, type Order } from './locales.ts';

export const monthLocales = ['en', 'fr', 'de', 'es', 'pt', 'it', 'nl', 'sv', 'pl', 'tr', 'ru', 'uk', 'ja', 'zh', 'ko', 'th', 'vi', 'id', 'ar', 'hi'] as const;

export function normalizeDigits(text: string): string {
  // Each Unicode decimal block has ten contiguous code points, beginning with zero.
  const zeros = [0x30, 0x660, 0x6f0, 0x7c0, 0x966, 0x9e6, 0xa66, 0xae6, 0xb66, 0xbe6, 0xc66, 0xce6, 0xd66, 0xde6, 0xe50, 0xed0, 0xf20, 0x1040, 0x1090, 0x17e0, 0x1810, 0x1946, 0x19d0, 0x1a80, 0x1a90, 0x1b50, 0x1bb0, 0x1c40, 0x1c50, 0xa620, 0xa8d0, 0xa900, 0xa9d0, 0xa9f0, 0xaa50, 0xabf0, 0xff10, 0x104a0, 0x10d30, 0x11066, 0x110f0, 0x11136, 0x111d0, 0x112f0, 0x11450, 0x114d0, 0x11650, 0x116c0, 0x11730, 0x118e0, 0x11950, 0x11c50, 0x11d50, 0x11da0, 0x16a60, 0x16ac0, 0x16b50, 0x1d7ce, 0x1d7d8, 0x1d7e2, 0x1d7ec, 0x1d7f6, 0x1e140, 0x1e2f0, 0x1e4f0, 0x1e950];
  return text.replace(/\p{Nd}/gu, digit => {
    const point = digit.codePointAt(0)!;
    const zero = zeros.find(z => point >= z && point <= z + 9);
    return zero === undefined ? digit : String(point - zero);
  }).replace(/\p{Cf}/gu, '');
}

const fold = (value: string): string => normalizeDigits(value).toLocaleLowerCase('und').replace(/ı/g, 'i').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[.,،/\-]/gu, ' ').replace(/\s+/gu, ' ').trim();
let monthNames: Map<string, Set<number>> | undefined;
const connectiveTokens = new Set<string>();
const thaiMonthNames = new Set<string>();
function months(): Map<string, Set<number>> {
  if (monthNames) return monthNames;
  const result = new Map<string, Set<number>>();
  for (const locale of monthLocales) {
    for (const width of ['long', 'short'] as const) {
      for (const withDay of [true, false]) {
        const fmt = formatter(locale, { month: width, ...(withDay ? { day: 'numeric', year: 'numeric' } : {}) });
        for (let month = 1; month <= 12; month++) {
          const parts = fmt.formatToParts(utc({ year: 2027, month, day: 3 }));
          for (const part of parts.filter(p => p.type === 'literal')) {
            for (const token of fold(part.value).split(' ')) {
              if (/^\p{L}+$/u.test(token)) connectiveTokens.add(token);
            }
          }
          const name = fold(parts.find(p => p.type === 'month')!.value);
          // Numeric month names are handled by the numeric and unit-marked parsers.
          if (!name || /^\d+$/.test(name)) continue;
          if (locale === 'th') thaiMonthNames.add(name);
          const values = result.get(name) ?? new Set<number>();
          values.add(month);
          result.set(name, values);
        }
      }
    }
  }
  monthNames = result;
  return result;
}

export type EraMode = 'auto' | 'ce' | 'be';
export type Era = 'CE' | 'BE';
export function resolveEra(input: unknown = 'auto'): EraMode {
  if (input !== 'auto' && input !== 'ce' && input !== 'be') {
    throw new InputError('INVALID_ERA', 'era must be auto, ce or be.', 'era');
  }
  return input;
}

export interface InterpretOptions { today: string; locale?: string; pivot?: number; era?: EraMode }
export interface Reading {
  order: Order; date: string; weekday: string; label: string; centuryInferred: boolean; era: Era; explanation: string;
}
export interface Interpretation {
  text: string; normalized: string; valid: boolean; ambiguous: boolean;
  readings: Reading[]; invalidReadings: { order: Order; era: Era; reason: string }[];
  likely: Reading | null; confidence: string;
  yearWindow?: { start: number; end: number; today: string };
}

export function yearWindow(options: InterpretOptions): number {
  const year = parseISO(options.today, 'today').year;
  if (options.pivot !== undefined && (!Number.isInteger(options.pivot) || options.pivot < 1 || options.pivot > 9900)) {
    throw new InputError('INVALID_PIVOT', 'pivot must be an integer from 1 to 9900, the first year of a 100-year window.', 'pivot');
  }
  return options.pivot ?? Math.max(1, Math.min(9900, year - 50));
}

interface Candidate { order: Order; year: string; month: string; day: string; thaiMonth?: boolean }
function numericCandidates(text: string): Candidate[] | null {
  const units = text.match(/^(\d{1,5})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日$/u) ?? text.match(/^(\d{1,5})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일$/u);
  if (units) return [{ order: 'YMD', year: units[1], month: units[2], day: units[3] }];
  let parts: string[];
  const packed = /^\d+$/.test(text);
  if (packed) {
    if (text.length !== 6 && text.length !== 8) throw new InputError('INVALID_TEXT', 'Unseparated dates must have exactly 6 or 8 digits.', 'text', 422);
    parts = [];
  } else {
    const separated = text.match(/^(\d{1,5})\s*([/.-])\s*(\d{1,5})\s*\2\s*(\d{1,5})$/) ?? text.match(/^(\d{1,5})(\s+)(\d{1,5})\s+(\d{1,5})$/);
    if (!separated) return null;
    parts = [separated[1], separated[3], separated[4]];
  }
  return orders.map(order => {
    const values = packed
      ? order.startsWith('Y') && text.length === 8
        ? [text.slice(0, 4), text.slice(4, 6), text.slice(6)]
        : [text.slice(0, 2), text.slice(2, 4), text.slice(4)]
      : parts;
    const fields = Object.fromEntries([...order].map((field, i) => [field, values[i]]));
    return { order, year: fields.Y, month: fields.M, day: fields.D };
  });
}

function textualCandidates(text: string): Candidate[] {
  const normalized = fold(text);
  const tokens = normalized.split(' ');
  const matches: { start: number; length: number; values: Set<number> }[] = [];
  for (let start = 0; start < tokens.length; start++) {
    for (let length = 1; length <= tokens.length - start; length++) {
      const values = months().get(tokens.slice(start, start + length).join(' '));
      if (values) matches.push({ start, length, values });
    }
  }
  matches.sort((a, b) => b.length - a.length);
  const found = matches[0];
  if (!found) throw new InputError('INVALID_TEXT', 'Use three numeric date fields or a supported month name with a day and year.', 'text', 422);
  const remaining = tokens.map((token, index) => ({ token, index }))
    .filter(({ index }) => index < found.start || index >= found.start + found.length)
    .filter(({ token }) => !connectiveTokens.has(token));
  if (remaining.length !== 2 || !remaining.every(({ token }) => /^\d{1,5}$/.test(token))) {
    throw new InputError('INVALID_TEXT', 'A textual date must contain one month name, one day and one year.', 'text', 422);
  }
  const yearFirst = remaining[0].token.length > 2;
  const yearField = remaining[yearFirst ? 0 : 1];
  const dayField = remaining[yearFirst ? 1 : 0];
  const year = yearField.token;
  const day = dayField.token;
  const actualOrder = [{ field: 'M', index: found.start }, { field: 'Y', index: yearField.index }, { field: 'D', index: dayField.index }]
    .sort((a, b) => a.index - b.index).map(item => item.field).join('');
  if (!orders.includes(actualOrder as Order)) throw new InputError('INVALID_TEXT', 'Use DMY, MDY, YMD or YDM field order.', 'text', 422);
  const order = actualOrder as Order;
  return [...found.values].map(month => ({ order, year, day, month: String(month), thaiMonth: thaiMonthNames.has(tokens.slice(found.start, found.start + found.length).join(' ')) }));
}

interface InterpretContext {
  window: number;
  era: EraMode;
  thaiLocale: boolean;
  thaiOrder: Order;
  localeOrder: Order | null;
  weekday: Intl.DateTimeFormat;
  label: Intl.DateTimeFormat;
}
function context(options: InterpretOptions): InterpretContext {
  return {
    window: yearWindow(options),
    era: resolveEra(options.era),
    thaiLocale: options.locale !== undefined && new Intl.Locale(options.locale).language === 'th',
    thaiOrder: numericOrder('th'),
    localeOrder: options.locale ? numericOrder(options.locale) : null,
    weekday: formatter(options.locale ?? 'en', { weekday: 'long' }),
    label: formatter(options.locale ?? 'en', { dateStyle: 'full' }),
  };
}

export function interpret(input: string, options: InterpretOptions): Interpretation {
  return analyze(input, options, context(options));
}

function analyze(input: string, options: InterpretOptions, shared: InterpretContext): Interpretation {
  const text = stringInput(input, 'text');
  const normalized = normalizeDigits(text);
  const window = shared.window;
  const candidates = numericCandidates(normalized) ?? textualCandidates(normalized);
  const readings: Reading[] = [];
  const invalidReadings: Interpretation['invalidReadings'] = [];
  const thaiInput = shared.thaiLocale || /[๐-๙]/u.test(text) || candidates.some(candidate => candidate.thaiMonth);
  let inferred = false;
  for (const candidate of candidates) {
    const centuryInferred = candidate.year.length === 2;
    const rawYear = Number(candidate.year);
    const eras: Era[] = shared.era === 'be' ? ['BE']
      : shared.era === 'auto' && rawYear >= 2400 && thaiInput ? ['CE', 'BE'] : ['CE'];
    for (const era of eras) {
      const offset = era === 'BE' ? 543 : 0;
      const start = window + offset;
      const inputYear = centuryInferred ? start + ((rawYear - start % 100 + 100) % 100) : rawYear;
      const year = inputYear - offset;
      const date: CivilDate = { year, month: Number(candidate.month), day: Number(candidate.day) };
      const problem = candidate.day.length > 2 || candidate.month.length > 2
        ? 'Day and month fields must have at most two digits.' : reason(date);
      if (problem) { invalidReadings.push({ order: candidate.order, era, reason: problem }); continue; }
      inferred ||= centuryInferred;
      const value = utc(date);
      readings.push({ order: candidate.order, era, date: iso(date), weekday: shared.weekday.format(value),
        label: shared.label.format(value), centuryInferred,
        explanation: era === 'BE'
          ? `Buddhist Era (BE) year ${inputYear} minus 543 is Common Era (CE) year ${year}. The ISO date and label use the Gregorian calendar.`
          : `The input year is read as Common Era (CE) year ${year}. The ISO date and label use the Gregorian calendar.`,
      });
    }
  }
  const dates = new Set(readings.map(r => r.date));
  const ambiguous = dates.size > 1;
  const buddhist = readings.filter(r => r.era === 'BE');
  const likely = thaiInput && buddhist.length > 0
    ? buddhist.find(r => r.order === (shared.localeOrder ?? shared.thaiOrder)) ?? buddhist[0]
    : readings.find(r => r.order === shared.localeOrder) ?? null;
  let confidence = readings.length === 0 ? 'Invalid: no supported order produces a Gregorian date.'
    : ambiguous ? 'Ambiguous: more than one calendar date is valid. A locale preference is not proof of the intended date.'
    : readings.length === 1 ? 'Unambiguous: only one supported reading produces a valid date.'
    : 'Unambiguous: all valid orders produce the same calendar date.';
  if (shared.era === 'auto' && buddhist.length > 0) confidence += ' Thai input with a year of at least 2400 also permits a Buddhist Era reading; CE alternatives are retained. This is a preference, not proof of intent.';
  if (inferred) confidence += ' The century was inferred using the reported 100-year window.';
  return { text, normalized, valid: readings.length > 0, ambiguous, readings, invalidReadings, likely, confidence,
    ...(inferred ? { yearWindow: { start: window, end: window + 99, today: options.today } } : {}) };
}

export function interpretBatch(texts: string[], options: InterpretOptions) {
  const shared = context(options);
  const repeated = new Map<string, Interpretation>();
  const results = texts.map(text => {
    try {
      const result = repeated.get(text) ?? analyze(text, options, shared);
      repeated.set(text, result);
      return result;
    }
    catch (error) {
      if (!(error instanceof InputError)) throw error;
      return { text, error: { code: error.code, message: error.message, ...(error.field ? { field: error.field } : {}) } };
    }
  });
  const successful = results.filter((r): r is Interpretation => 'readings' in r);
  const valid = successful.filter(r => r.valid);
  const consistentOrders = results.length !== valid.length ? [] : orders.filter(order => valid.every(result => result.readings.some(r => r.order === order)));
  return {
    results, summary: {
      total: results.length, valid: valid.length, invalid: results.length - valid.length,
      ambiguous: valid.filter(r => r.ambiguous).length, consistentOrders,
      singleOrder: consistentOrders.length === 1 ? consistentOrders[0] : null,
      explanation: 'Consistent orders are the intersection across every item, including invalid items. A shared order is evidence of consistency, not proof of intent.',
    },
  };
}
