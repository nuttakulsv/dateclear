import labels from '../zone-names.json' with { type: 'json' };
import { parseISO, iso, utc } from './dates.ts';
import { InputError } from './errors.ts';
import { formatDate } from './locales.ts';

export const timeZoneIds: readonly string[] = ['UTC', ...Intl.supportedValuesOf('timeZone')];
export function resolveZone(value: unknown = 'UTC'): string {
  if (typeof value !== 'string' || value.length > 100 || (value !== 'UTC' && !value.includes('/')))
    throw new InputError('INVALID_TIME_ZONE', 'Use an IANA time zone such as Europe/Paris or UTC.', 'tz');
  try {
    return new Intl.DateTimeFormat('en', { timeZone: value }).resolvedOptions().timeZone;
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    throw new InputError('INVALID_TIME_ZONE', 'Use an IANA time zone such as Europe/Paris or UTC.', 'tz');
  }
}

function clockFormatter(tz: string, locale: string, includeName = false) {
  return new Intl.DateTimeFormat(locale, {
    timeZone: tz,
    calendar: 'gregory',
    numberingSystem: 'latn',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    ...(includeName ? { timeZoneName: 'longGeneric' } : {}),
  });
}

export function zoneClock(instant: Date, tz: string) {
  return clockParts(instant, clockFormatter(tz, 'en').formatToParts(instant));
}

function clockParts(instant: Date, parts: Intl.DateTimeFormatPart[]) {
  const values = Object.fromEntries(parts.filter(p => p.type !== 'literal').map(p => [p.type, p.value]));
  const date = { year: Number(values.year), month: Number(values.month), day: Number(values.day) };
  const time = `${values.hour}:${values.minute}:${values.second}`;
  const wall =
    utc(date).getTime() +
    (Number(values.hour) * 3600 + Number(values.minute) * 60 + Number(values.second)) * 1000;
  const offsetSeconds = (wall - Math.floor(instant.getTime() / 1000) * 1000) / 1000;
  const absolute = Math.abs(offsetSeconds);
  const offset = `${offsetSeconds < 0 ? '-' : '+'}${String(Math.floor(absolute / 3600)).padStart(2, '0')}:${String(Math.floor((absolute % 3600) / 60)).padStart(2, '0')}${absolute % 60 ? ':' + String(absolute % 60).padStart(2, '0') : ''}`;
  return { date: iso(date), time, offset, offsetSeconds };
}

export function nowInZone(instant: Date, tz: string, locale: string) {
  const clock = zoneClock(instant, tz);
  return {
    ...clock,
    tz,
    locale,
    instant: instant.toISOString(),
    formatted: formatDate(parseISO(clock.date), locale).formatted,
  };
}

// Only the translations are static. Read offsets at the request instant, even
// within a transition minute. Cache formatters for the fixed set of zones.
const offsets = timeZoneIds.map(
  timeZone => new Intl.DateTimeFormat('en', { timeZone, timeZoneName: 'longOffset' }),
);
const labelIndex = new Map(labels.ids.map((id, i) => [id, i]));
const translations: Record<string, number> = labels.locales;
const zonePageSize = 24;
let previousSecond = NaN;
let previousOffsets: { value: string; seconds: number }[] = [];

function offsetsAt(instant: Date) {
  // Zone transitions have whole-second precision. Never reuse an offset
  // after the second changes, even within the same wall-clock minute.
  const second = Math.floor(instant.getTime() / 1000);
  if (previousSecond === second) return previousOffsets;
  previousOffsets = offsets.map(formatter => {
    const zone = formatter.formatToParts(instant).find(p => p.type === 'timeZoneName')!.value;
    const value = zone.slice(3) || '+00:00';
    const seconds =
      (Number(value.slice(1, 3)) * 3600 + Number(value.slice(4, 6)) * 60 + Number(value.slice(7) || 0)) *
      (value.startsWith('-') ? -1 : 1);
    return { value, seconds };
  });
  previousSecond = second;
  return previousOffsets;
}

export function zoneCatalog(instant: Date, locale: string, offset = 0) {
  if (!Number.isInteger(offset) || offset < 0 || offset >= timeZoneIds.length) {
    throw new InputError('INVALID_OFFSET', 'Use a valid zero-based time zone offset.', 'offset',422);
  }
  const tag = new Intl.Locale(locale);
  const row = labels.translations[translations[tag.baseName] ?? translations[tag.language]];
  // Languages outside the catalog require a new localized formatter per zone.
  const end = row ? timeZoneIds.length : Math.min(offset + zonePageSize, timeZoneIds.length);
  const current = offsetsAt(instant);
  const groups = new Map<string, { tz: string; name: string; offset: string; offsetSeconds: number }[]>();
  for (let i = offset; i < end; i++) {
    const tz = timeZoneIds[i];
    const j = labelIndex.get(tz);
    const name =
      row && j !== undefined
        ? labels.names[row[j]]
        : (clockFormatter(tz, locale, true)
            .formatToParts(instant)
            .find(p => p.type === 'timeZoneName')?.value ?? tz);
    const { value, seconds } = current[i];
    const region = tz.includes('/') ? tz.split('/')[0] : 'Other';
    const list = groups.get(region) ?? [];
    list.push({ tz, name, offset: value, offsetSeconds: seconds });
    groups.set(region, list);
  }
  return {
    locale,
    instant: instant.toISOString(),
    next_offset: end < timeZoneIds.length ? end : null,
    regions: [...groups].map(([region, zones]) => ({ region, zones })),
  };
}
