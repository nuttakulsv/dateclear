import { fold, normalizeDigits } from './text.ts';
import { specialInput, type MatchedInput } from './inputs.ts';
import {
  localizedDate,
  monthsFor,
  monthStarts,
  maxMonthWords,
  maxWeekdayWords,
  weekdayNames,
  thaiMonthNames,
  connectiveTokens,
  type Candidate,
} from './names.ts';
import { type ExcelSystem } from './serial.ts';
import { iso, parseISO, reason, type CivilDate, utc } from './dates.ts';
import { errorDetail, InputError, stringInput, dateTextLimit } from './errors.ts';
import { formatter, numericOrder, orders, type Order } from './locales.ts';

export { localeTags as monthLocales } from './catalog.ts';
export { normalizeDigits } from './text.ts';

export type EraMode = 'auto' | 'ce' | 'be';
export type Era = 'CE' | 'BE' | 'JAPANESE' | 'ROC';
export function resolveEra(input: unknown = 'auto'): EraMode {
  if (input !== 'auto' && input !== 'ce' && input !== 'be') {
    throw new InputError('INVALID_ERA', 'era must be auto, ce or be.', 'era');
  }
  return input;
}

export function inputFormat(value: unknown = 'auto'): 'auto' | 'iso' | 'numeric' {
  if (value !== 'auto' && value !== 'iso' && value !== 'numeric') {
    throw new InputError('INVALID_INPUT_FORMAT', 'Use auto, iso or numeric.', 'input_format');
  }
  return value;
}

export interface InterpretOptions {
  inputFormat?: 'auto' | 'iso' | 'numeric';
  today: string;
  locale?: string;
  labelLocale?: string;
  pivot?: number;
  era?: EraMode;
  allowTimestamp?: boolean;
  excelSystem?: ExcelSystem;
}
export interface Reading {
  order: Order;
  date: string;
  weekday: string;
  label: string;
  centuryInferred: boolean;
  era: Era;
  explanation: string;
}
export interface Interpretation {
  text: string;
  normalized: string;
  rule: string;
  time?: string;
  offset?: string | null;
  instant?: string;
  valid: boolean;
  ambiguous: boolean;
  readings: Reading[];
  invalidReadings: { order: Order; era: Era; reason: string }[];
  likely: Reading | null;
  confidence: string;
  yearWindow?: { start: number; end: number; today: string };
}

export function yearWindow(options: InterpretOptions): number {
  const year = parseISO(options.today, 'today').year;
  if (
    options.pivot !== undefined &&
    (!Number.isInteger(options.pivot) || options.pivot < 1 || options.pivot > 9900)
  ) {
    throw new InputError(
      'INVALID_PIVOT',
      'pivot must be an integer from 1 to 9900, the first year of a 100-year window.',
      'pivot',
      422,
    );
  }
  return options.pivot ?? Math.max(1, Math.min(9900, year - 50));
}

function numericCandidates(text: string): Candidate[] | null {
  const units =
    text.match(/^(\d{1,5})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日$/u) ??
    text.match(/^(\d{1,5})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일$/u);
  if (units) return [{ order: 'YMD', year: units[1], month: units[2], day: units[3] }];
  let parts: string[];
  const packed = /^\d+$/.test(text);
  if (packed) {
    if (text.length !== 6 && text.length !== 8)
      throw new InputError('INVALID_TEXT', 'Unseparated dates must have exactly 6 or 8 digits.', 'text', 422);
    parts = [];
  } else {
    const separated =
      text.match(/^(\d{1,5})\s*([/.-])\s*(\d{1,5})\s*\2\s*(\d{1,5})$/) ??
      text.match(/^(\d{1,5})(\s+)(\d{1,5})\s+(\d{1,5})$/);
    if (!separated) return null;
    parts = [separated[1], separated[3], separated[4]];
  }
  return orders.map(order => {
    const values = packed
      ? order.startsWith('Y') && text.length === 8
        ? [text.slice(0, 4), text.slice(4, 6), text.slice(6)]
        : [text.slice(0, 2), text.slice(2, 4), text.slice(4)]
      : parts;
    return {
      order,
      year: values[order.indexOf('Y')],
      month: values[order.indexOf('M')],
      day: values[order.indexOf('D')],
    };
  });
}

function textualCandidates(text: string, language?: string): Candidate[] {
  const tokens = fold(text).split(' ');
  if (
    tokens.length > 24 ||
    tokens.filter(token => !connectiveTokens.has(token)).length > maxWeekdayWords + maxMonthWords + 2
  )
    throw new InputError('INVALID_TEXT', 'Supply one date without surrounding prose.', 'text', 422);
  const withWeekday = text.match(/^([^0-9]+?)[,، ]+([0-9].*[0-9])$/u);
  if (withWeekday) {
    const days = weekdayNames.get(fold(withWeekday[1]));
    const numeric = days && numericCandidates(withWeekday[2]);
    if (numeric) return numeric.map(candidate => ({ ...candidate, weekdays: days }));
  }
  const candidates: Candidate[] = [];
  for (let start = 0; start < tokens.length; start++) {
    if (!monthStarts.has(tokens[start])) continue;
    for (let length = Math.min(maxMonthWords, tokens.length - start); length >= 1; length--) {
      const name = tokens.slice(start, start + length).join(' ');
      const values = monthsFor(name, language);
      if (!values) continue;
      let remaining = tokens
        .map((token, index) => ({ token, index }))
        .filter(({ index }) => index < start || index >= start + length)
        .filter(({ token }) => !connectiveTokens.has(token));
      if (remaining.length > maxWeekdayWords + 2) continue;
      let weekdays: Set<number> | undefined;
      for (let index = 0; index < remaining.length; index++) {
        for (let size = Math.min(maxWeekdayWords, remaining.length - index); size >= 1; size--) {
          const phrase = remaining
            .slice(index, index + size)
            .map(item => item.token)
            .join(' ');
          const found = weekdayNames.get(phrase);
          if (!weekdays && found && !/^\d+$/.test(phrase)) {
            weekdays = found;
            remaining = remaining.filter((_, i) => i < index || i >= index + size);
            index--;
            break;
          }
        }
      }
      if (remaining.length !== 2 || !remaining.every(({ token }) => /^\d{1,5}$/.test(token))) continue;
      const yearFirst = remaining[0].token.length > 2;
      const yearField = remaining[yearFirst ? 0 : 1];
      const dayField = remaining[yearFirst ? 1 : 0];
      const actualOrder = [
        { field: 'M', index: start },
        { field: 'Y', index: yearField.index },
        { field: 'D', index: dayField.index },
      ]
        .sort((a, b) => a.index - b.index)
        .map(item => item.field)
        .join('');
      if (!orders.includes(actualOrder as Order)) continue;
      for (const month of values)
        candidates.push({
          order: actualOrder as Order,
          year: yearField.token,
          day: dayField.token,
          month: String(month),
          weekdays,
          thaiMonth: thaiMonthNames.has(name),
        });
    }
  }
  if (!candidates.length)
    throw new InputError(
      'INVALID_TEXT',
      'Use a supported month name with one day and one year, optionally a weekday, in DMY, MDY, YMD or YDM order.',
      'text',
      422,
    );
  return candidates;
}

interface InterpretContext {
  compact: boolean;
  window: number;
  today: string;
  era: EraMode;
  tag?: Intl.Locale;
  thaiOrder: Order;
  localeOrder: Order | null;
  weekday: Intl.DateTimeFormat;
  label: Intl.DateTimeFormat;
}
function context(options: InterpretOptions, compact = false): InterpretContext {
  return {
    compact,
    window: yearWindow(options),
    today: options.today,
    era: resolveEra(options.era),
    tag: options.locale ? new Intl.Locale(options.locale) : undefined,
    thaiOrder: numericOrder('th'),
    localeOrder: options.locale ? numericOrder(options.locale) : null,
    weekday: formatter(options.labelLocale ?? options.locale ?? 'en', { weekday: 'long' }),
    label: formatter(options.labelLocale ?? options.locale ?? 'en', { dateStyle: 'full' }),
  };
}

export function interpret(input: string, options: InterpretOptions): Interpretation {
  return analyze(input, options, context(options));
}

function analyze(input: string, options: InterpretOptions, shared: InterpretContext): Interpretation {
  const text = stringInput(input, 'text', dateTextLimit);
  const normalized = normalizeDigits(text);
  const window = shared.window;
  const mode = options.inputFormat ?? 'auto';
  if (mode === 'iso' || (mode === 'auto' && /^\d{4}-\d{2}-\d{2}$/.test(normalized))) {
    return specialInterpretation(
      text,
      normalized,
      {
        date: parseISO(normalized, 'text'),
        rule: 'ISO_DATE',
        explanation: 'YYYY-MM-DD is a Gregorian ISO date. Use input_format=numeric for other field orders.',
      },
      shared,
    );
  }
  const matched = mode === 'auto' && specialInput(normalized, options);
  if (matched) return specialInterpretation(text, normalized, matched, shared);
  const numeric = numericCandidates(normalized);
  if (mode === 'numeric' && !numeric) {
    throw new InputError('INVALID_TEXT', 'Use a numeric date for input_format=numeric.', 'text', 422);
  }
  if (!numeric && (normalized.match(/\s+/g)?.length ?? 0) > 24)
    throw new InputError('INVALID_TEXT', 'Supply one date without surrounding prose.', 'text', 422);
  const rule = numeric ? 'NUMERIC_DATE' : 'TEXTUAL_DATE';
  const candidates =
    numeric ?? localizedDate(normalized, shared.tag) ?? textualCandidates(normalized, shared.tag?.language);
  if (!numeric) {
    // A name in the middle fixes the month, but either two-digit end can be the year.
    for (const item of [...candidates]) {
      if (item.order[1] === 'M' && item.year.length === 2 && item.day.length === 2) {
        candidates.push({
          ...item,
          year: item.day,
          day: item.year,
          order: item.order === 'DMY' ? 'YMD' : 'DMY',
        });
      }
    }
  }
  const readings: Reading[] = [];
  const invalidReadings: Interpretation['invalidReadings'] = [];
  const thaiInput =
    shared.tag?.language === 'th' || /[๐-๙]/u.test(text) || candidates.some(candidate => candidate.thaiMonth);
  let inferred = false;
  for (const candidate of candidates) {
    const centuryInferred = candidate.year.length === 2;
    const rawYear = Number(candidate.year);
    const eras: Era[] =
      shared.era === 'be'
        ? ['BE']
        : shared.era === 'auto' && rawYear >= 2400 && thaiInput
          ? ['CE', 'BE']
          : ['CE'];
    for (const era of eras) {
      const offset = era === 'BE' ? 543 : 0;
      const start = window + offset;
      const inputYear = centuryInferred ? start + ((rawYear - (start % 100) + 100) % 100) : rawYear;
      const year = inputYear - offset;
      const date: CivilDate = { year, month: Number(candidate.month), day: Number(candidate.day) };
      const problem =
        candidate.day.length > 2 || candidate.month.length > 2
          ? 'Day and month fields must have at most two digits.'
          : reason(date);
      if (problem) {
        invalidReadings.push({ order: candidate.order, era, reason: problem });
        continue;
      }
      if (candidate.weekdays && !candidate.weekdays.has(utc(date).getUTCDay() || 7)) {
        invalidReadings.push({
          order: candidate.order,
          era,
          reason: 'The weekday does not match the calendar date.',
        });
        continue;
      }
      inferred ||= centuryInferred;
      const value = utc(date);
      readings.push({
        order: candidate.order,
        era,
        date: iso(date),
        weekday: shared.compact ? '' : shared.weekday.format(value),
        label: shared.compact ? '' : shared.label.format(value),
        centuryInferred,
        explanation:
          era === 'BE'
            ? `Buddhist Era (BE) year ${inputYear} minus 543 is Common Era (CE) year ${year}. The ISO date and label use the Gregorian calendar.`
            : `The input year is read as Common Era (CE) year ${year}. The ISO date and label use the Gregorian calendar.`,
      });
    }
  }
  const dates = new Set(readings.map(r => r.date));
  const ambiguous = dates.size > 1;
  const buddhist = readings.filter(r => r.era === 'BE');
  const preferred =
    thaiInput && buddhist.length > 0
      ? (buddhist.find(r => r.order === (shared.localeOrder ?? shared.thaiOrder)) ?? buddhist[0])
      : (readings.find(r => r.order === shared.localeOrder) ?? null);
  const likely =
    preferred &&
    readings.some(
      other => other.order === preferred.order && other.era === preferred.era && other.date !== preferred.date,
    )
      ? null
      : preferred;
  let confidence =
    readings.length === 0
      ? 'Invalid: no supported order produces a Gregorian date.'
      : ambiguous
        ? 'Ambiguous: more than one calendar date is valid. A locale preference is not proof of the intended date.'
        : readings.length === 1
          ? 'Unambiguous: only one supported reading produces a valid date.'
          : 'Unambiguous: all valid orders produce the same calendar date.';
  if (shared.era === 'auto' && buddhist.length > 0)
    confidence +=
      ' Thai input with a year of at least 2400 also permits a Buddhist Era reading; CE alternatives are retained. This is a preference, not proof of intent.';
  if (inferred) confidence += ' The century was inferred using the reported 100-year window.';
  return {
    text,
    normalized,
    rule,
    valid: readings.length > 0,
    ambiguous,
    readings,
    invalidReadings,
    likely,
    confidence,
    ...(inferred ? { yearWindow: { start: window, end: window + 99, today: options.today } } : {}),
  };
}

function specialInterpretation(
  text: string,
  normalized: string,
  matched: MatchedInput,
  shared: InterpretContext,
): Interpretation {
  const value = utc(matched.date);
  const reading: Reading = {
    order: matched.order ?? 'YMD',
    era: matched.era ?? 'CE',
    date: iso(matched.date),
    weekday: shared.compact ? '' : shared.weekday.format(value),
    label: shared.compact ? '' : shared.label.format(value),
    centuryInferred: Boolean(matched.centuryInferred),
    explanation: matched.explanation,
  };
  return {
    text,
    normalized,
    rule: matched.rule,
    valid: true,
    ambiguous: false,
    readings: [reading],
    invalidReadings: [],
    likely: reading,
    confidence: 'Unambiguous: an explicit date syntax identifies one calendar date.',
    ...(matched.centuryInferred
      ? { yearWindow: { start: shared.window, end: shared.window + 99, today: shared.today } }
      : {}),
    ...(matched.time === undefined ? {} : { time: matched.time }),
    ...(matched.offset === undefined ? {} : { offset: matched.offset }),
    ...(matched.instant === undefined ? {} : { instant: matched.instant }),
  };
}

function analyzeBatch(texts: string[], options: InterpretOptions, compact: boolean) {
  const shared = context(options, compact);
  const repeated = new Map<string, Interpretation>();
  const results = texts.map((text, index) => {
    try {
      const result = repeated.get(text) ?? analyze(text, options, shared);
      repeated.set(text, result);
      return result;
    } catch (error) {
      if (!(error instanceof InputError)) throw error;
      return {
        text,
        error: errorDetail(error.code, error.message, `texts[${index}]`, `/texts/${index}`),
      };
    }
  });
  const successful = results.filter((r): r is Interpretation => 'readings' in r);
  const valid = successful.filter(r => r.valid);
  const dependent = valid.filter(result => ['NUMERIC_DATE', 'TEXTUAL_DATE'].includes(result.rule));
  const consistentOrders =
    results.length !== valid.length || !dependent.length
      ? []
      : orders.filter(order => dependent.every(result => result.readings.some(r => r.order === order)));
  const evidence = dependent.filter(result => !result.yearWindow);
  const supported = orders.filter(order =>
    evidence.every(result => result.readings.some(r => r.order === order)),
  );
  const singleOrder = consistentOrders.length === 1 && supported.length === 1 ? consistentOrders[0] : null;
  const conflicting =
    dependent.length > 1 &&
    !orders.some(order => dependent.every(result => result.readings.some(r => r.order === order)));
  const normalized = results.map(result => {
    const source = 'normalized' in result ? result.normalized : normalizeDigits(result.text);
    let resolution = 'invalid';
    let selected: string | null = null;
    if ('readings' in result && result.valid) {
      const explicit = !['NUMERIC_DATE', 'TEXTUAL_DATE'].includes(result.rule);
      const choices = result.readings.filter(r => explicit || !singleOrder || r.order === singleOrder);
      const dates = new Set(choices.map(r => r.date));
      if (result.yearWindow) resolution = 'inferred_century';
      else if (conflicting && !explicit) resolution = 'conflicting_orders';
      else if (dates.size !== 1) resolution = 'ambiguous';
      else {
        selected = choices[0].date;
        resolution = explicit ? 'explicit_format' : result.ambiguous ? 'column_order' : 'unambiguous';
      }
    }
    return {
      ...result,
      normalized: source,
      normalizedInput: source,
      normalized_iso: selected,
      resolution,
      requires_confirmation: selected === null,
    };
  });
  return {
    results: normalized,
    summary: {
      total: results.length,
      valid: valid.length,
      invalid: results.length - valid.length,
      ambiguous: valid.filter(r => r.ambiguous).length,
      consistentOrders,
      singleOrder,
      explanation:
        'A shared order must fit every numeric and named-month row. Invalid rows prevent a shared order. Explicit formats resolve independently.',
    },
  };
}

export function interpretBatch(texts: string[], options: InterpretOptions) {
  const { results, summary } = analyzeBatch(texts, options, false);
  const csv = results.map(result => [
    result.text,
    result.normalized_iso ?? '',
    result.requires_confirmation ? 'unresolved' : 'resolved',
  ]);
  return { results, csv, summary };
}

export function compactBatch(texts: string[], options: InterpretOptions) {
  const batch = analyzeBatch(texts, options, true);

  return {
    summary: batch.summary,
    results: batch.results.map(row => ({
      text: row.text,
      normalized_iso: row.normalized_iso,
      resolution: row.resolution,
      requires_confirmation: row.requires_confirmation,
      ...('readings' in row
        ? { rule: row.rule, readings: row.readings.map(({ order, date }) => ({ order, date })) }
        : { error: row.error }),
    })),
  };
}
