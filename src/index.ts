import { localeCatalog } from './lib/catalog.ts';
import { excelSystem } from './lib/serial.ts';
import { nowInZone, resolveZone, zoneCatalog, zoneClock } from './lib/zones.ts';
import { Hono } from 'hono';
import { workweek } from './lib/workweek.ts';
import { addWithCalendar, dateInfo, difference, iso, parseISO, validate } from './lib/dates.ts';
import { errorDetail, bodyPointer, InputError, stringInput, batchLimit, dateTextLimit } from './lib/errors.ts';
import {
  inputFormat,
  interpret,
  interpretBatch,
  compactBatch,
  resolveEra,
  yearWindow,
  type InterpretOptions,
} from './lib/interpret.ts';
import {
  calendarFormats,
  formatDate,
  localeInfo,
  localeFields,
  numericOrder,
  resolveCalendar,
  resolveLocale,
  styles,
  type Style,
} from './lib/locales.ts';
import { openapi } from './openapi.ts';
import { page, pagePolicy } from './page.ts';

const securityHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
};
const LIMIT = 100 * 1024;
const app = new Hono<{ Bindings: { RATE_LIMITER?: RateLimit }; Variables: { body: string } }>();
const knownPaths = Object.keys(openapi.paths);

function json(value: unknown, pretty = false, status = 200, maxAge = 0): Response {
  return new Response(JSON.stringify(value, null, pretty ? 2 : undefined), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': maxAge && status === 200 ? 'public, max-age=' + maxAge : 'no-store',
      'Access-Control-Allow-Origin': '*',
      ...securityHeaders,
    },
  });
}

app.use('*', async (c, next) => {
  c.header('Access-Control-Allow-Origin', '*');
  for (const [name, value] of Object.entries(securityHeaders)) c.header(name, value);
  if (c.req.method === 'OPTIONS') {
    c.header('Cache-Control', 'no-store');
    c.header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    c.header('Access-Control-Allow-Headers', 'Content-Type, If-None-Match');
    c.header('Access-Control-Max-Age', '86400');
    return c.body(null, 204);
  }
  if (c.req.path.startsWith('/v1/') && !(c.req.method === 'GET' && c.req.path === '/v1/health')) {
    try {
      const outcome = await c.env?.RATE_LIMITER?.limit({
        key: c.req.header('cf-connecting-ip') || 'anonymous',
      });
      if (outcome?.success === false) {
        const response = json(
          { error: errorDetail('RATE_LIMITED', 'Too many requests. Try again in a minute.') },
          c.req.query('pretty') === '1',
          429,
        );
        response.headers.set('Retry-After', '60');
        response.headers.set('Access-Control-Expose-Headers', 'Retry-After');
        return response;
      }
    } catch {
      // Keep the API available when the edge counter is unavailable.
    }
  }
  const declared = c.req.header('content-length');
  if (declared !== undefined && (!/^\d+$/.test(declared) || Number(declared) > LIMIT)) {
    throw new InputError(
      'BODY_TOO_LARGE',
      'Request bodies must not exceed 100 KB (102400 bytes).',
      undefined,
      413,
    );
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
        throw new InputError(
          'BODY_TOO_LARGE',
          'Request bodies must not exceed 100 KB (102400 bytes).',
          undefined,
          413,
        );
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    try {
      c.set('body', new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      throw new InputError('INVALID_JSON', 'The request body must be UTF-8 JSON.');
    }
  }
  await next();
  const response = c.res;
  const cache = response.headers.get('Cache-Control');
  if (response.status !== 200 || !cache?.startsWith('public,')) return;
  const bytes = await response.arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const etag = '"' + btoa(String.fromCharCode(...hash)) + '"';
  const headers = response.headers;
  headers.set('ETag', etag);
  headers.set('Access-Control-Expose-Headers', 'ETag, Retry-After');
  headers.set('Cache-Control', cache + ', stale-while-revalidate=' + (c.req.path === '/v1/timezones' ? 1 : 60));
  const matches = c.req
    .header('If-None-Match')
    ?.split(',')
    .some(entry => entry.trim() === '*' || entry.trim().replace(/^W\//, '') === etag);
  c.res = new Response(matches ? null : bytes, { status: matches ? 304 : 200, headers });
});

app.onError((error, c) => {
  if (error instanceof InputError) {
    const body = c.req.method === 'POST' && c.req.path === '/v1/interpret' && !(error instanceof QueryError);
    let field = error.field;
    if (!(error instanceof QueryError) && !body && field && ['text', 'excel', 'unix'].includes(field)) {
      const inputs = ['text', 'excel', 'unix'].filter(name => c.req.query(name) !== undefined);
      if (inputs.length === 1) field = inputs[0];
    }
    const pointer = body ? bodyPointer(field, error.code === 'UNKNOWN_PARAMETER') : field;
    return json(
      { error: errorDetail(error.code, error.message, field, pointer) },
      c.req.query('pretty') === '1',
      error.status,
    );
  }
  return json({ error: errorDetail('INTERNAL_ERROR', 'The request could not be completed.') }, false, 500);
});

class QueryError extends InputError {}

function query(url: string, allowed: string[]): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [key, value] of new URL(url).searchParams) {
    if (![...allowed, 'pretty'].includes(key))
      throw new QueryError('UNKNOWN_PARAMETER', 'Unknown query parameter.', key);
    if (Object.hasOwn(values, key))
      throw new QueryError('DUPLICATE_PARAMETER', `Supply ${key} only once.`, key);
    values[key] = value;
  }
  if (values.pretty !== undefined && values.pretty !== '1' && values.pretty !== '0')
    throw new QueryError('INVALID_PRETTY', 'pretty must be 0 or 1.', 'pretty');
  if (values.locale === '') delete values.locale;
  return values;
}

function flag(value: unknown): boolean {
  if (value === undefined || value === false || value === '0') return false;
  if (value === true || value === '1') return true;
  throw new InputError(
    'INVALID_FLAG',
    'allow_timestamp must be 0 or 1 in a query, or a JSON boolean.',
    'allow_timestamp',
  );
}
function inputText(values: Record<string, string>): string {
  const fields = ['text', 'unix', 'excel'].filter(key => values[key] !== undefined);
  if (fields.length !== 1)
    throw new InputError('INVALID_INPUT', 'Supply exactly one of text, unix or excel.', 'text');
  const field = fields[0];
  const value = stringInput(values[field], field, dateTextLimit);
  return field === 'text' ? value : `${field}=${value}`;
}
function integer(value: string | undefined, field: string): number {
  if (value === undefined || value === '') return 0;
  if (!/^-?\d+$/.test(value)) throw new InputError('INVALID_AMOUNT', `${field} must be an integer.`, field);
  return Number(value);
}

function localized(values: Record<string, unknown>) {
  return localeFields(resolveLocale(values.locale, 'locale', values.numbering_system), values.locale);
}

function options(values: Record<string, unknown>): InterpretOptions {
  const tz = resolveZone(values.tz);
  const today =
    values.today === undefined ? zoneClock(new Date(), tz).date : stringInput(values.today, 'today');
  parseISO(today, 'today');
  let pivot: number | undefined;
  if (values.pivot !== undefined) {
    if (typeof values.pivot === 'number' && Number.isInteger(values.pivot)) pivot = values.pivot;
    else if (typeof values.pivot === 'string' && /^-?\d+$/.test(values.pivot)) pivot = Number(values.pivot);
    else throw new InputError('INVALID_PIVOT', 'pivot must be an integer from 1 to 9900.', 'pivot');
  }
  const result = {
    today,
    inputFormat: inputFormat(values.input_format),
    allowTimestamp: flag(values.allow_timestamp),
    excelSystem: excelSystem(values.excel_system),
    era: resolveEra(values.era),
    locale: values.locale === undefined ? undefined : resolveLocale(values.locale),
    labelLocale:
      values.numbering_system === undefined
        ? undefined
        : resolveLocale(values.locale, 'locale', values.numbering_system),
    ...(pivot === undefined ? {} : { pivot }),
  };
  yearWindow(result);
  return result;
}

const encoder = new TextEncoder();
const html = encoder.encode(page);
app.get('/', async c => {
  query(
    c.req.url,
    openapi.paths['/'].get.parameters.filter(param => param.in === 'query').map(param => param.name),
  );
  return c.body(html, 200, {
    'Content-Type': 'text/html; charset=UTF-8',
    'Cache-Control': new URL(c.req.url).search ? 'no-store' : 'public, max-age=300',
    'Content-Security-Policy': await pagePolicy(),
  });
});
const specification = [JSON.stringify(openapi), JSON.stringify(openapi, null, 2)].map(text =>
  encoder.encode(text),
);
app.get('/openapi.json', c => {
  const q = query(c.req.url, []);
  return c.body(specification[q.pretty === '1' ? 1 : 0], 200, {
    'Cache-Control': 'public, max-age=300',
    'Content-Type': 'application/json; charset=utf-8',
  });
});
app.get('/llms.txt', c => {
  query(c.req.url, []);
  return c.text(
    `DateClear 1.4.0 reads dates, fixes spreadsheet columns, writes calendar labels and calculates date spans.
Base URL: https://dateclear.nuttakul-sv.workers.dev
GET /v1/health — service status and version
GET /v1/interpret?text=03%2F04%2F2027&today=2026-12-11 — readings and matched rule. Also accepts unix=1806710400 or excel=46480 instead of text.
POST /v1/interpret — JSON {"texts":["03/04/2027"],"today":"2026-12-11"}; shared input_format, locale, numbering_system, tz, pivot, era, allow_timestamp (boolean) and excel_system optional. Each row keeps digit-normalized text in normalized and adds normalized_iso (ISO or null), resolution and requires_confirmation. CSV rows leave unconfirmed dates blank. Use ?compact=1 for dates, orders and resolution without labels or CSV.
GET /v1/format?date=2027-04-03&locale=fr-FR&style=all — locale formats; optional calendar from Intl.supportedValuesOf("calendar"), default gregory
GET /v1/calendars?date=2027-04-03&locale=en — every supported calendar with an unambiguous label
GET /v1/convert?text=03%2F04%2F2027&from=en-US&to=en-GB — apply source order and format for destination
GET /v1/locales?locale=en — curated tags, English/native/localized names, numbering systems and samples
GET /v1/now?tz=Europe/Paris&locale=fr — local date, time, current UTC offset and clear label
GET /v1/timezones?locale=en — current offsets and localized IANA zones grouped by region. Continue with offset=next_offset until null
GET /v1/add?date=2027-01-31&months=1&days=0&business_days=0 — clamp months, add days, then business days
GET /v1/locale?locale=ja-JP — numeric order and week metadata
GET /v1/info?date=2027-04-03&locale=en — weekday, ISO week and calendar facts
GET /v1/diff?from=2026-12-11&to=2027-04-03 — signed days, calendar span and weekdays
GET /v1/validate?date=2027-02-29 — validity and precise reason
input_format=auto treats YYYY-MM-DD strictly as Gregorian ISO, including invalid dates. iso requires that shape, numeric permits alternate orders. A locale can distinguish month names shared across languages. Confirm two-digit years and conflicting spreadsheet dates. Date text includes names and weekdays, ISO date-times (keep written date and report time/offset), week and ordinal dates, RFC/HTTP dates, Japanese eras and ROC. Bare 10/13-digit timestamps require allow_timestamp=1. excel_system defaults to 1900 (serial 60 is invalid), or use 1904. tz sets the date for implicit today. Use numbering_system or locale -u-nu- for localized digits. style=all includes rfc2822, excel and unix.
Era option on interpret (GET and batch POST) and convert: auto (default), ce or be. auto preserves CE and adds BE when an explicit year is >=2400 and Thai digits, an Intl Thai month name or a th-language locale is present; prefer BE. BE converts to CE by subtracting 543. Two-digit BE years use the CE pivot window shifted by 543. Reading era labels describe input; ISO dates stay Gregorian. Format calendar changes output only; style=iso and formats.iso remain Gregorian.
Limits: Gregorian years 1–9999; 96 characters per date text, 100 rows per batch (422 WORK_LIMIT_EXCEEDED above 100), 102400-byte bodies. No key, free, CORS enabled. add and diff use locale weekends, or weekend=SA, fri,sat, 5,6 or none. holidays accepts up to 100 comma-separated ISO dates. Two-digit years use a 100-year window starting at pivot, default today year minus 50 (clamped at supported bounds).
Locale lookup removes unsupported subtags down to en. See locale and locale_requested. Errors include code, message, field, pointer and docs.
Cache: health, errors, POST and calculations use no-store. Public references support ETag and If-None-Match. Locale and calendar references have a one-hour TTL. Zone snapshots refresh each minute. Public docs have a five-minute TTL. Unexpected failures return 500.
Rate limit: 120 requests per minute per IP address, counted separately in each Cloudflare location; over the limit you get 429 with Retry-After. Retry-After is 60 seconds; limited responses use no-store. Applies to /v1/* except GET /v1/health and OPTIONS preflight. Missing or failing limiter bindings allow the request.
Privacy: The application processes requests in memory. It does not write submitted data or IP addresses to an application database or application logs. Your IP address is used for short-lived rate limiting. Cloudflare, our infrastructure provider, may process network and request metadata under its own privacy and security policies. Avoid including sensitive information in URLs.
Documentation: /openapi.json
Repository: https://github.com/nuttakulsv/dateclear
`,
    200,
    { 'Cache-Control': 'public, max-age=300' },
  );
});
app.get('/v1/health', c => {
  const q = query(c.req.url, []);
  return json({ status: 'ok', version: '1.4.0' }, q.pretty === '1');
});
app.get('/v1/interpret', c => {
  const q = query(c.req.url, [
    'text',
    'unix',
    'excel',
    'locale',
    'today',
    'pivot',
    'era',
    'tz',
    'allow_timestamp',
    'input_format',
    'excel_system',
    'numbering_system',
  ]);
  const settings = options(q);
  return json(
    {
      ...interpret(inputText(q), settings),
      ...localeFields(settings.labelLocale ?? settings.locale ?? 'en', q.locale),
    },
    q.pretty === '1',
  );
});
app.post('/v1/interpret', c => {
  const q = query(c.req.url, ['compact']);
  if (q.compact !== undefined && !['0', '1'].includes(q.compact))
    throw new QueryError('INVALID_FLAG', 'compact must be 0 or 1.', 'compact');
  if (!/^application\/json(?:\s*;.*)?$/i.test(c.req.header('content-type') ?? ''))
    throw new InputError('INVALID_CONTENT_TYPE', 'Use Content-Type: application/json.', undefined, 415);
  let body: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(c.get('body') ?? '');
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new SyntaxError();
    body = parsed as Record<string, unknown>;
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    throw new InputError('INVALID_JSON', 'The body must be a JSON object.');
  }
  for (const key of Object.keys(body)) {
    if (
      ![
        'texts',
        'locale',
        'today',
        'pivot',
        'era',
        'tz',
        'allow_timestamp',
        'input_format',
        'excel_system',
        'numbering_system',
      ].includes(key)
    )
      throw new InputError('UNKNOWN_PARAMETER', 'Unknown JSON field.', key);
  }
  if (!Array.isArray(body.texts) || body.texts.length < 1)
    throw new InputError('INVALID_BATCH', 'texts must be a nonempty array of strings.', 'texts');
  if (body.texts.length > batchLimit)
    throw new InputError(
      'WORK_LIMIT_EXCEEDED',
      `Split the column into requests of at most ${batchLimit} rows. Confirm the order across chunks.`,
      'texts',
      422,
    );
  body.texts.forEach((text, i) => stringInput(text, `texts[${i}]`, dateTextLimit));
  if (body.allow_timestamp !== undefined && typeof body.allow_timestamp !== 'boolean')
    throw new InputError('INVALID_FLAG', 'The JSON allow_timestamp must be a boolean.', 'allow_timestamp');
  if (body.pivot !== undefined && typeof body.pivot !== 'number')
    throw new InputError('INVALID_PIVOT', 'The JSON pivot must be an integer.', 'pivot');
  const settings = options(body);
  const processBatch = q.compact === '1' ? compactBatch : interpretBatch;
  const batch = processBatch(body.texts as string[], settings);
  return json(
    { ...batch, ...localeFields(settings.labelLocale ?? settings.locale ?? 'en', body.locale) },
    q.pretty === '1',
  );
});
app.get('/v1/format', c => {
  const q = query(c.req.url, ['date', 'locale', 'style', 'calendar', 'numbering_system']);
  const style = q.style ?? 'unambiguous';
  if (!styles.includes(style as Style))
    throw new InputError('INVALID_STYLE', `style must be one of: ${styles.join(', ')}.`, 'style');
  const loc = localized(q);
  return json(
    {
      ...formatDate(
        parseISO(stringInput(q.date, 'date')),
        loc.locale,
        style as Style,
        resolveCalendar(q.calendar),
      ),
      ...loc,
    },
    q.pretty === '1',
  );
});
app.get('/v1/calendars', c => {
  const q = query(c.req.url, ['date', 'locale', 'numbering_system']);
  const loc = localized(q);
  return json(
    { ...calendarFormats(parseISO(stringInput(q.date, 'date')), loc.locale), ...loc },
    q.pretty === '1',
    200,
    3600,
  );
});
app.get('/v1/convert', c => {
  const q = query(c.req.url, [
    'text',
    'unix',
    'excel',
    'from',
    'to',
    'today',
    'pivot',
    'era',
    'tz',
    'allow_timestamp',
    'input_format',
    'excel_system',
    'numbering_system',
  ]);
  const from = resolveLocale(q.from, 'from');
  const to = resolveLocale(q.to, 'to', q.numbering_system);
  if (!q.from || !q.to)
    throw new InputError(
      'MISSING_LOCALE',
      'from and to are required locale parameters.',
      !q.from ? 'from' : 'to',
    );
  const parsed = interpret(inputText(q), options({ ...q, locale: from }));
  const order = numericOrder(from);
  if (
    new Set(
      parsed.readings.filter(r => r.order === order && r.era === (parsed.likely?.era ?? 'CE')).map(r => r.date),
    ).size > 1
  ) {
    throw new InputError(
      'AMBIGUOUS_SOURCE_DATE',
      'Several dates match this source order. Specify the source language or an ISO date.',
      'text',
      422,
    );
  }
  const reading = !['NUMERIC_DATE', 'TEXTUAL_DATE'].includes(parsed.rule)
    ? parsed.readings[0]
    : parsed.likely?.order === order
      ? parsed.likely
      : parsed.readings.find(r => r.order === order);
  if (!reading)
    throw new InputError(
      'INVALID_SOURCE_DATE',
      `The date is invalid for the ${order} order used by ${from}.`,
      'text',
      422,
    );
  const date = parseISO(reading.date);
  return json(
    {
      text: parsed.text,
      ...localeFields(to, q.to),
      ...(from !== q.from ? { from_requested: q.from } : {}),
      rule: parsed.rule,
      from,
      to,
      order,
      date: reading.date,
      numeric: formatDate(date, to, 'short').formatted,
      unambiguous: formatDate(date, to, 'unambiguous').formatted,
      centuryInferred: reading.centuryInferred,
      era: reading.era,
      explanation: reading.explanation,
      ...(parsed.yearWindow ? { yearWindow: parsed.yearWindow } : {}),
    },
    q.pretty === '1',
    200,
  );
});
app.get('/v1/locales', c => {
  const q = query(c.req.url, ['locale', 'numbering_system']);
  const loc = localized(q);
  return json({ ...localeCatalog(loc.locale), ...loc }, q.pretty === '1', 200, 3600);
});
app.get('/v1/now', c => {
  const q = query(c.req.url, ['tz', 'locale', 'numbering_system']);
  const loc = localized(q);
  return json({ ...nowInZone(new Date(), resolveZone(q.tz), loc.locale), ...loc }, q.pretty === '1', 200);
});
app.get('/v1/timezones', c => {
  const q = query(c.req.url, ['locale', 'numbering_system', 'offset']);
  if (q.offset !== undefined && !/^\d{1,3}$/.test(q.offset))
    throw new InputError('INVALID_OFFSET', 'Use a nonnegative zone index.', 'offset');
  const loc = localized(q);
  const now = new Date();
  return json(
    {
      ...zoneCatalog(new Date(Math.floor(now.getTime() / 60000) * 60000), loc.locale, Number(q.offset ?? 0)),
      ...loc,
    },
    q.pretty === '1',
    200,
    60 - now.getUTCSeconds(),
  );
});
app.get('/v1/add', c => {
  const q = query(c.req.url, [
    'date',
    'months',
    'days',
    'business_days',
    'weekend',
    'holidays',
    'locale',
    'numbering_system',
  ]);
  const from = parseISO(stringInput(q.date, 'date'));
  const months = integer(q.months, 'months');
  const days = integer(q.days, 'days');
  const businessDays = integer(q.business_days, 'business_days');
  const loc = localized(q);
  const { date, ...calendar } = addWithCalendar(
    from,
    months,
    days,
    businessDays,
    workweek(q.locale?.trim() ?? loc.locale, q.weekend, q.holidays),
  );
  return json(
    {
      from: iso(from),
      date: iso(date),
      months,
      days,
      businessDays,
      ...loc,
      ...calendar,
      formatted: formatDate(date, loc.locale).formatted,
      rule: 'Add months with month-end clamping, then calendar days, then business days. Skip the starting day, weekends and supplied holidays.',
    },
    q.pretty === '1',
  );
});
app.get('/v1/locale', c => {
  const q = query(c.req.url, ['locale', 'numbering_system']);
  const loc = localized(q);
  return json({ ...localeInfo(loc.locale), ...loc }, q.pretty === '1', 200, 3600);
});
app.get('/v1/info', c => {
  const q = query(c.req.url, ['date', 'locale', 'numbering_system']);
  const loc = localized(q);
  return json({ ...dateInfo(parseISO(stringInput(q.date, 'date')), loc.locale), ...loc }, q.pretty === '1');
});
app.get('/v1/diff', c => {
  const q = query(c.req.url, ['from', 'to', 'locale', 'weekend', 'holidays']);
  const loc = localized(q);
  return json(
    {
      ...loc,
      ...difference(
        parseISO(stringInput(q.from, 'from'), 'from'),
        parseISO(stringInput(q.to, 'to'), 'to'),
        workweek(q.locale?.trim() ?? loc.locale, q.weekend, q.holidays),
      ),
    },
    q.pretty === '1',
  );
});
app.get('/v1/validate', c => {
  const q = query(c.req.url, ['date']);
  return json(validate(stringInput(q.date, 'date')), q.pretty === '1');
});
app.all('*', c => {
  const exists = knownPaths.includes(c.req.path);
  const response = json(
    {
      error: errorDetail(
        exists ? 'METHOD_NOT_ALLOWED' : 'NOT_FOUND',
        exists ? 'This method is not supported for this route.' : 'Route not found.',
      ),
    },
    c.req.query('pretty') === '1',
    exists ? 405 : 404,
  );
  if (exists)
    response.headers.set('Allow', c.req.path === '/v1/interpret' ? 'GET, POST, OPTIONS' : 'GET, OPTIONS');
  return response;
});

export default app;
