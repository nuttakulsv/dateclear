import { civil, weekInfo, DAY, iso, leapYear, parseISO, reason, utc, type CivilDate } from './dates.ts';
import { InputError } from './errors.ts';
import { fromExcel, type ExcelSystem } from './serial.ts';

export interface MatchedInput {
  date: CivilDate;
  rule: string;
  explanation: string;
  order?: 'DMY' | 'MDY';
  centuryInferred?: boolean;
  era?: 'JAPANESE' | 'ROC';
  time?: string;
  offset?: string | null;
  instant?: string;
}
interface InputOptions {
  today: string;
  pivot?: number;
  allowTimestamp?: boolean;
  excelSystem?: ExcelSystem;
}
function invalid(message: string): never {
  throw new InputError('INVALID_DATE_TEXT', message, 'text', 422);
}

function checked(date: CivilDate): CivilDate {
  const problem = reason(date);
  if (problem) invalid(problem);
  return date;
}
function clock(time: string, offset: string | undefined, date: CivilDate) {
  const match = time.match(/^(\d{2}):(\d{2})(?::(\d{2})(\.\d{1,9})?)?$/);
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59 || Number(match[3] ?? 0) > 59)
    invalid('Use a time from 00:00:00 through 23:59:59; leap seconds and 24:00 are not supported.');
  const normalizedTime = `${match[1]}:${match[2]}:${match[3] ?? '00'}${match[4] ?? ''}`;
  if (!offset) return { time: normalizedTime, offset: null };
  const zone =
    offset.toUpperCase() === 'Z' || /^(GMT|UTC)$/i.test(offset)
      ? '+00:00'
      : offset.replace(/^([+-]\d{2})$/, '$1:00').replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const parts = zone.match(/^([+-])(\d{2}):(\d{2})$/);
  if (!parts || Number(parts[2]) > 23 || Number(parts[3]) > 59)
    invalid('Use Z, GMT, UTC or a numeric UTC offset with valid hours and minutes.');
  const milliseconds = Number((match[4] ?? '').slice(1).padEnd(3, '0').slice(0, 3));
  const shift = (Number(parts[2]) * 60 + Number(parts[3])) * (parts[1] === '-' ? -1 : 1);
  const value =
    utc(date).getTime() +
    (Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3] ?? 0)) * 1000 +
    milliseconds -
    shift * 60000;
  return { time: normalizedTime, offset: zone, instant: new Date(value).toISOString() };
}

interface JapaneseEra {
  name: string;
  abbreviation: string;
  startYear: number;
}
const nativeEra = new Intl.DateTimeFormat('ja', {
  calendar: 'japanese',
  era: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
function japaneseEras(): JapaneseEra[] {
  const eras = new Map<string, JapaneseEra>();
  const latin = new Intl.DateTimeFormat('en-u-nu-latn', {
    calendar: 'japanese',
    era: 'narrow',
    year: 'numeric',
    timeZone: 'UTC',
  });
  // Annual samples discover the modern era names; formatting the final date checks the exact transition day.
  for (let year = 1868; year <= 2100; year++) {
    const date = utc({ year, month: 7, day: 1 });
    const parts = latin.formatToParts(date);
    const name = nativeEra.formatToParts(date).find(p => p.type === 'era')!.value;
    eras.set(name, {
      name,
      abbreviation: parts.find(p => p.type === 'era')!.value,
      startYear: year - Number(parts.find(p => p.type === 'year')!.value) + 1,
    });
  }
  return [...eras.values()];
}

const native = new Intl.DateTimeFormat('zh-TW', {
  calendar: 'roc',
  era: 'long',
  year: 'numeric',
  numberingSystem: 'latn',
  timeZone: 'UTC',
});
const rocParts = native.formatToParts(utc({ year: 2027, month: 4, day: 3 }));
const eraName = rocParts.find(p => p.type === 'era')!.value;

const japanese = japaneseEras();
function eraInput(text: string): MatchedInput | null {
  const jp =
    text.match(/^([^\d\s]+?)(元|\d{1,4})年(\d{1,2})月(\d{1,2})日$/u) ??
    text.match(/^([A-Za-z])(\d{1,4})([./-])(\d{1,2})\3(\d{1,2})$/);
  if (jp && !jp[1].startsWith('民')) {
    const era = japanese.find(e => e.name === jp[1] || e.abbreviation.toUpperCase() === jp[1].toUpperCase());
    if (!era) invalid('Use a modern Japanese era name or its Intl abbreviation, such as 令和 or R.');
    const year = jp[2] === '元' ? 1 : Number(jp[2]);
    if (year < 1) invalid('Japanese era years start at 1.');
    const date = checked({ year: era.startYear + year - 1, month: Number(jp.at(-2)), day: Number(jp.at(-1)) });
    const actual = nativeEra.formatToParts(utc(date));
    if (actual.find(p => p.type === 'era')?.value !== era.name)
      invalid('This date falls outside the named Japanese era.');
    return {
      date,
      rule: 'JAPANESE_ERA',
      era: 'JAPANESE',
      explanation: `Intl identifies ${era.name} year ${year} as Gregorian ${iso(date)} and verifies the era transition.`,
    };
  }
  if (!/^(?:民|ROC|Minguo)/i.test(text)) return null;
  const roc = text.startsWith(eraName)
    ? text.slice(eraName.length).match(/^(\d{1,4})年(\d{1,2})月(\d{1,2})日$/)
    : text.match(/^(?:ROC|Minguo)\s*(\d{1,4})[./-](\d{1,2})[./-](\d{1,2})$/i);
  if (!roc) return null;
  const year = Number(roc[1]);
  if (year < 1) invalid('ROC era years start at 1.');
  const offset = 2027 - Number(rocParts.find(p => p.type === 'year')!.value);
  const date = checked({ year: year + offset, month: Number(roc[2]), day: Number(roc[3]) });
  return {
    date,
    rule: 'ROC_ERA',
    era: 'ROC',
    explanation: `Intl identifies ${eraName} year ${year} as Gregorian ${iso(date)}.`,
  };
}

const monthAbbreviation = new Intl.DateTimeFormat('en', { month: 'short', timeZone: 'UTC' });
const internetMonths = Array.from({ length: 12 }, (_, i) =>
  monthAbbreviation.format(utc({ year: 2027, month: i + 1, day: 1 })).toLowerCase(),
);
const internetWeekdays = (['long', 'short'] as const).map(
  weekday => new Intl.DateTimeFormat('en', { weekday, timeZone: 'UTC' }),
);
function internetDate(text: string, { today, pivot }: InputOptions): MatchedInput | null {
  const rfc = text.match(
    /^(?:([A-Za-z]+),\s*)?(\d{1,2})[ -]([A-Za-z]+)[ -](\d{2}|\d{4})\s+(\d{2}:\d{2}(?::\d{2})?)\s+(GMT|UTC|[+-]\d{4})$/i,
  );
  const ascii = text.match(/^([A-Za-z]+)\s+([A-Za-z]+)\s+(\d{1,2})\s+(\d{2}:\d{2}:\d{2})\s+(\d{4})$/);
  if (!rfc && !ascii) return null;
  const weekday = rfc?.[1] ?? ascii?.[1];
  const monthName = rfc?.[3] ?? ascii![2];
  const rawYear = rfc?.[4] ?? ascii![5];
  const day = Number(rfc?.[2] ?? ascii![3]);
  const time = rfc?.[5] ?? ascii![4];
  const offset = rfc?.[6] ?? 'GMT';
  let year = Number(rawYear);
  if (rawYear.length === 2) {
    const start = pivot ?? Math.max(1, Math.min(9900, parseISO(today).year - 50));
    year = start + ((year - (start % 100) + 100) % 100);
  }
  const month = internetMonths.indexOf(monthName.toLowerCase()) + 1;
  if (!month) invalid('Use an English abbreviated month in an RFC or HTTP date.');
  const date = checked({ year, month, day });
  if (weekday) {
    const valid = internetWeekdays.some(fmt => fmt.format(utc(date)).toLowerCase() === weekday.toLowerCase());
    if (!valid) invalid('The weekday does not match the calendar date.');
  }
  const rule = ascii || /GMT$/i.test(text) ? 'HTTP_DATE' : 'RFC2822';
  return {
    date,
    rule,
    order: ascii ? 'MDY' : 'DMY',
    centuryInferred: rawYear.length === 2,
    ...clock(time, offset, date),
    explanation: `${rule} syntax matched. The written date is retained; the time and UTC offset are reported separately.`,
  };
}

export function specialInput(text: string, options: InputOptions): MatchedInput | null {
  const timestamp =
    text.match(/^unix=(-?\d{1,16})$/i) ?? (options.allowTimestamp ? text.match(/^(-?\d{10}|-?\d{13})$/) : null);
  if (timestamp) {
    const raw = timestamp[1];
    const value = Number(raw);
    const milliseconds = raw.replace('-', '').length === 13 ? value : value * 1000;
    const instant = new Date(milliseconds);
    if (!Number.isSafeInteger(value) || !Number.isFinite(instant.getTime()) || reason(civil(instant)))
      throw new InputError(
        'INVALID_TIMESTAMP',
        'The timestamp must resolve to Gregorian years 1–9999.',
        'unix',
        422,
      );
    return {
      date: civil(instant),
      rule: raw.replace('-', '').length === 13 ? 'UNIX_MILLISECONDS' : 'UNIX_SECONDS',
      time: instant.toISOString().slice(11, 23),
      offset: '+00:00',
      instant: instant.toISOString(),
      explanation:
        'An explicit Unix timestamp was read at UTC. Bare 10/13-digit timestamps require allow_timestamp=1.',
    };
  }
  if (/^unix=/i.test(text))
    throw new InputError('INVALID_TIMESTAMP', 'Use a signed integer Unix timestamp.', 'unix', 422);
  const serial = text.match(/^excel=(.+)$/i);
  if (serial) {
    const parsed = fromExcel(serial[1], options.excelSystem ?? '1900');
    return {
      date: parsed.date,
      time: parsed.time,
      offset: null,
      rule: `EXCEL_${parsed.system}`,
      explanation: `Excel ${parsed.system} serial ${parsed.serial} was converted using its date-system epoch. Serial 60 in the 1900 system is rejected because 1900-02-29 does not exist.`,
    };
  }
  const datetime =
    text.match(
      /^(\d{4}-\d{2}-\d{2})[Tt ](\d{2}:\d{2}(?::\d{2}(?:[.,]\d{1,9})?)?)([Zz]|[+-]\d{2}(?::?\d{2})?)?$/,
    ) ?? text.match(/^(\d{8})[Tt](\d{4}(?:\d{2}(?:[.,]\d{1,9})?)?)([Zz]|[+-]\d{2}(?:\d{2})?)?$/);
  if (datetime) {
    const date = parseISO(datetime[1].replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3'), 'text');
    const time = datetime[2]
      .replace(',', '.')
      .replace(/^(\d{2})(\d{2})(\d{2})/, '$1:$2:$3')
      .replace(/^(\d{2})(\d{2})$/, '$1:$2');
    return {
      date,
      rule: 'ISO_DATETIME',
      ...clock(time, datetime[3], date),
      explanation:
        'ISO date-time syntax matched. The written date is retained without shifting it to UTC; time and offset are reported separately.',
    };
  }
  const week = text.match(/^(\d{4})-W(\d{2})-([1-7])$/i) ?? text.match(/^(\d{4})W(\d{2})([1-7])$/i);
  if (week) {
    const year = Number(week[1]);
    const number = Number(week[2]);
    const jan4 = utc(checked({ year, month: 1, day: 4 }));
    const date = civil(
      new Date(jan4.getTime() + (number * 7 - 7 + Number(week[3]) - (jan4.getUTCDay() || 7)) * DAY),
    );
    checked(date);
    const info = weekInfo(utc(date));
    if (number < 1 || info.isoWeek !== number || info.isoWeekYear !== year)
      invalid('This ISO week does not exist in the specified week-year.');
    return {
      date,
      rule: 'ISO_WEEK_DATE',
      explanation: 'ISO week-year, Monday-based week and weekday were converted to a Gregorian date.',
    };
  }
  const ordinal = text.match(/^(\d{4})-(\d{3})$/);
  if (ordinal) {
    const year = Number(ordinal[1]);
    const day = Number(ordinal[2]);
    checked({ year, month: 1, day: 1 });
    if (day < 1 || day > (leapYear(year) ? 366 : 365))
      invalid('This ordinal day does not exist in the specified Gregorian year.');
    return {
      date: civil(new Date(utc({ year, month: 1, day: 1 }).getTime() + (day - 1) * DAY)),
      rule: 'ORDINAL_DATE',
      explanation: 'Gregorian year and day-of-year were converted to a calendar date.',
    };
  }
  return internetDate(text, options) ?? eraInput(text);
}
