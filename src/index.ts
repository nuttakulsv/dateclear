import { Hono } from 'hono';
import { dateInfo, difference, parseISO, validate } from './lib/dates.ts';
import { InputError, stringInput } from './lib/errors.ts';
import { interpret, interpretBatch, resolveEra, yearWindow, type InterpretOptions } from './lib/interpret.ts';
import { calendarFormats, formatDate, localeInfo, numericOrder, resolveCalendar, resolveLocale, styles, type Style } from './lib/locales.ts';
import { openapi } from './openapi.ts';
import { page } from './page.ts';

const LIMIT = 100 * 1024;
const app = new Hono<{ Variables: { body: string } }>();
const apiPaths = ['/v1/health', '/v1/interpret', '/v1/format', '/v1/calendars', '/v1/convert', '/v1/locale', '/v1/info', '/v1/diff', '/v1/validate'];
const knownPaths = ['/', '/openapi.json', '/llms.txt', ...apiPaths];

function json(value: unknown, pretty = false, status = 200, cache = true): Response {
  return new Response(JSON.stringify(value, null, pretty ? 2 : undefined), {
    status, headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cache ? 'public, max-age=86400' : 'no-store',
      'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff',
    },
  });
}

app.use('*', async (c, next) => {
  c.header('Access-Control-Allow-Origin', '*');
  c.header('X-Content-Type-Options', 'nosniff');
  if (c.req.method === 'OPTIONS') {
    c.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    c.header('Access-Control-Allow-Headers', 'Content-Type');
    c.header('Access-Control-Max-Age', '86400');
    return c.body(null, 204);
  }
  const declared = c.req.header('content-length');
  if (declared !== undefined && (!/^\d+$/.test(declared) || Number(declared) > LIMIT)) {
    throw new InputError('BODY_TOO_LARGE', 'Request bodies must not exceed 100 KB (102400 bytes).', undefined, 413);
  }
  if (c.req.raw.body) {
    const reader = c.req.raw.body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > LIMIT) {
        await reader.cancel();
        throw new InputError('BODY_TOO_LARGE', 'Request bodies must not exceed 100 KB (102400 bytes).', undefined, 413);
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    try { c.set('body', new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
    catch { throw new InputError('INVALID_JSON', 'The request body must be UTF-8 JSON.'); }
  }
  await next();
});

app.onError((error, c) => {
  if (error instanceof InputError) {
    return json({ error: { code: error.code, message: error.message, ...(error.field ? { field: error.field } : {}) } }, c.req.query('pretty') === '1', error.status, false);
  }
  return json({ error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' } }, false, 500, false);
});

function query(url: string, allowed: string[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of new URL(url).searchParams) {
    if (![...allowed, 'pretty'].includes(key)) throw new InputError('UNKNOWN_PARAMETER', `Unknown parameter: ${key}.`, key);
    if (key in values) throw new InputError('DUPLICATE_PARAMETER', `Supply ${key} only once.`, key);
    values[key] = value;
  }
  if (values.pretty !== undefined && values.pretty !== '1' && values.pretty !== '0') throw new InputError('INVALID_PRETTY', 'pretty must be 0 or 1.', 'pretty');
  return values;
}

function options(values: Record<string, unknown>): InterpretOptions {
  const today = values.today === undefined ? new Date().toISOString().slice(0, 10) : stringInput(values.today, 'today');
  parseISO(today, 'today');
  let pivot: number | undefined;
  if (values.pivot !== undefined) {
    if (typeof values.pivot === 'number') pivot = values.pivot;
    else if (typeof values.pivot === 'string' && /^\d{1,4}$/.test(values.pivot)) pivot = Number(values.pivot);
    else throw new InputError('INVALID_PIVOT', 'pivot must be an integer from 1 to 9900.', 'pivot');
  }
  const result = { today, era: resolveEra(values.era), ...(values.locale === undefined ? {} : { locale: resolveLocale(values.locale) }), ...(pivot === undefined ? {} : { pivot }) };
  yearWindow(result);
  return result;
}

app.get('/', c => {
  query(c.req.url, []);
  return c.html(page, 200, { 'Cache-Control': 'public, max-age=86400' });
});
app.get('/openapi.json', c => {
  const q = query(c.req.url, []);
  return json(openapi, q.pretty === '1');
});
app.get('/llms.txt', c => {
  query(c.req.url, []);
  return c.text(`DateClear: interpret ambiguous CE/Buddhist Era dates, format Gregorian dates in any supported Intl calendar, convert locale conventions and inspect calendar facts.
Base URL: https://dateclear.nuttakulsv.workers.dev
GET /v1/health — service status and version
GET /v1/interpret?text=03%2F04%2F2027&today=2026-12-11 — every valid date reading
POST /v1/interpret — JSON {"texts":["03/04/2027"],"today":"2026-12-11"}; shared locale, pivot and era optional
GET /v1/format?date=2027-04-03&locale=fr-FR&style=all — locale formats; optional calendar from Intl.supportedValuesOf("calendar"), default gregory
GET /v1/calendars?date=2027-04-03&locale=en — every supported calendar with an unambiguous label
GET /v1/convert?text=03%2F04%2F2027&from=en-US&to=en-GB — apply source order and format for destination
GET /v1/locale?locale=ja-JP — numeric order and week metadata
GET /v1/info?date=2027-04-03&locale=en — weekday, ISO week and calendar facts
GET /v1/diff?from=2026-12-11&to=2027-04-03 — signed days, calendar span and weekdays
GET /v1/validate?date=2027-02-29 — validity and precise reason
Era option on interpret (GET and batch POST) and convert: auto (default), ce or be. auto preserves CE and adds BE when an explicit year is >=2400 and Thai digits, an Intl Thai month name or a th-language locale is present; prefer BE. BE converts to CE by subtracting 543. Two-digit BE years use the CE pivot window shifted by 543. Reading era labels describe input; ISO dates stay Gregorian. Format calendar changes output only; style=iso and formats.iso remain Gregorian.
Limits: Gregorian years 1–9999; 200 characters per date text; 500 batch items; 102400-byte bodies. No key, free, CORS enabled. No holidays in business-day counts. Two-digit years use a 100-year window starting at pivot, default today year minus 50 (clamped at supported bounds).
Documentation: /openapi.json
Repository: https://github.com/nuttakulsv/dateclear
`, 200, { 'Cache-Control': 'public, max-age=86400' });
});
app.get('/v1/health', c => {
  const q = query(c.req.url, []);
  return json({ status: 'ok', version: '1.0.0' }, q.pretty === '1');
});
app.get('/v1/interpret', c => {
  const q = query(c.req.url, ['text', 'locale', 'today', 'pivot', 'era']);
  return json(interpret(stringInput(q.text, 'text'), options(q)), q.pretty === '1', 200, q.today !== undefined);
});
app.post('/v1/interpret', c => {
  const q = query(c.req.url, []);
  if (!/^application\/json(?:\s*;.*)?$/i.test(c.req.header('content-type') ?? '')) throw new InputError('INVALID_CONTENT_TYPE', 'Use Content-Type: application/json.');
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(c.get('body') ?? '');
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    body = parsed as Record<string, unknown>;
  } catch { throw new InputError('INVALID_JSON', 'The body must be a JSON object.'); }
  for (const key of Object.keys(body)) {
    if (!['texts', 'locale', 'today', 'pivot', 'era'].includes(key)) throw new InputError('UNKNOWN_PARAMETER', `Unknown body field: ${key}.`, key);
  }
  if (!Array.isArray(body.texts) || body.texts.length < 1 || body.texts.length > 500) throw new InputError('INVALID_BATCH', 'texts must be an array of 1 to 500 strings.', 'texts');
  body.texts.forEach((text, i) => stringInput(text, `texts[${i}]`));
  if (body.pivot !== undefined && typeof body.pivot !== 'number') throw new InputError('INVALID_PIVOT', 'The JSON pivot must be an integer.', 'pivot');
  return json(interpretBatch(body.texts as string[], options(body)), q.pretty === '1', 200, false);
});
app.get('/v1/format', c => {
  const q = query(c.req.url, ['date', 'locale', 'style', 'calendar']);
  const style = q.style ?? 'unambiguous';
  if (!styles.includes(style as Style)) throw new InputError('INVALID_STYLE', `style must be one of: ${styles.join(', ')}.`, 'style');
  return json(formatDate(parseISO(stringInput(q.date, 'date')), resolveLocale(q.locale), style as Style, resolveCalendar(q.calendar)), q.pretty === '1');
});
app.get('/v1/calendars', c => {
  const q = query(c.req.url, ['date', 'locale']);
  return json(calendarFormats(parseISO(stringInput(q.date, 'date')), resolveLocale(q.locale)), q.pretty === '1');
});
app.get('/v1/convert', c => {
  const q = query(c.req.url, ['text', 'from', 'to', 'today', 'pivot', 'era']);
  const from = resolveLocale(q.from, 'from');
  const to = resolveLocale(q.to, 'to');
  if (!q.from || !q.to) throw new InputError('MISSING_LOCALE', 'from and to are required locale parameters.', !q.from ? 'from' : 'to');
  const parsed = interpret(stringInput(q.text, 'text'), options({ ...q, locale: from }));
  const order = numericOrder(from);
  const reading = parsed.likely?.order === order ? parsed.likely : parsed.readings.find(r => r.order === order);
  if (!reading) throw new InputError('INVALID_SOURCE_DATE', `The date is invalid for the ${order} order used by ${from}.`, 'text', 422);
  const date = parseISO(reading.date);
  return json({ text: parsed.text, from, to, order, date: reading.date,
    numeric: formatDate(date, to, 'short').formatted,
    unambiguous: formatDate(date, to, 'unambiguous').formatted,
    centuryInferred: reading.centuryInferred, era: reading.era, explanation: reading.explanation,
    ...(parsed.yearWindow ? { yearWindow: parsed.yearWindow } : {}),
  }, q.pretty === '1', 200, q.today !== undefined);
});
app.get('/v1/locale', c => {
  const q = query(c.req.url, ['locale']);
  return json(localeInfo(resolveLocale(q.locale)), q.pretty === '1');
});
app.get('/v1/info', c => {
  const q = query(c.req.url, ['date', 'locale']);
  return json(dateInfo(parseISO(stringInput(q.date, 'date')), resolveLocale(q.locale)), q.pretty === '1');
});
app.get('/v1/diff', c => {
  const q = query(c.req.url, ['from', 'to']);
  return json(difference(parseISO(stringInput(q.from, 'from'), 'from'), parseISO(stringInput(q.to, 'to'), 'to')), q.pretty === '1');
});
app.get('/v1/validate', c => {
  const q = query(c.req.url, ['date']);
  return json(validate(stringInput(q.date, 'date')), q.pretty === '1');
});
app.all('*', c => {
  const exists = knownPaths.includes(c.req.path);
  const response = json({ error: { code: exists ? 'METHOD_NOT_ALLOWED' : 'NOT_FOUND', message: exists ? 'This method is not supported for this route.' : 'Route not found.' } }, c.req.query('pretty') === '1', exists ? 405 : 404, false);
  if (exists) response.headers.set('Allow', c.req.path === '/v1/interpret' ? 'GET, POST, OPTIONS' : 'GET, OPTIONS');
  return response;
});

export default app;
