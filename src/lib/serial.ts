import { civil, DAY, iso, parseISO, reason, utc, type CivilDate } from './dates.ts';
import { InputError } from './errors.ts';

export type ExcelSystem = '1900' | '1904';
export function excelSystem(value: unknown = '1900'): ExcelSystem {
  if (value !== '1900' && value !== '1904')
    throw new InputError('INVALID_EXCEL_SYSTEM', 'excel_system must be 1900 or 1904.', 'excel_system');
  return value;
}

export function toExcel(date: CivilDate, system: ExcelSystem = '1900'): number {
  const base = utc(parseISO(system === '1904' ? '1904-01-01' : '1899-12-31')).getTime();
  const days = (utc(date).getTime() - base) / DAY;
  return system === '1900' && iso(date) >= '1900-03-01' ? days + 1 : days;
}

export function fromExcel(text: string, system: ExcelSystem) {
  if (!/^-?\d{1,8}(?:\.\d{1,8})?$/.test(text))
    throw new InputError(
      'INVALID_SERIAL',
      'Use an Excel serial with at most eight decimal places.',
      'excel',
      422,
    );
  const [whole, fraction = ''] = text.replace(/^-/, '').split('.');
  const scale = 10n ** BigInt(fraction.length);
  const scaled = (BigInt(whole) * scale + BigInt(fraction || '0')) * (text.startsWith('-') ? -1n : 1n);
  const ticks = scaled * BigInt(DAY);
  const milliseconds = Number((ticks + (ticks < 0n ? -scale / 2n : scale / 2n)) / scale);
  const day = Math.floor(milliseconds / DAY);
  if (system === '1900' && day === 60)
    throw new InputError(
      'EXCEL_LEAP_DAY',
      'Excel serial 60 represents the nonexistent Gregorian date 1900-02-29.',
      'excel',
      422,
    );
  const adjusted = milliseconds - (system === '1900' && day > 60 ? DAY : 0);
  const base = utc(parseISO(system === '1904' ? '1904-01-01' : '1899-12-31')).getTime();
  const instant = new Date(base + adjusted);
  const date = civil(instant);
  if (!Number.isFinite(instant.getTime()) || reason(date))
    throw new InputError(
      'DATE_OUT_OF_RANGE',
      'The serial must resolve to a Gregorian year from 1 to 9999.',
      'excel',
      422,
    );
  return { date, time: instant.toISOString().slice(11, 23), serial: Number(text), system };
}
