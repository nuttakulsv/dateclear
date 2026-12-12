import captured from './examples.json' with { type: 'json' };
import { zoneCatalog } from './lib/zones.ts';
import { parseISO } from './lib/dates.ts';
import { calendarFormats, supportedCalendars, styles } from './lib/locales.ts';
import { localeCatalog, numberingSystems } from './lib/catalog.ts';

type Schema = Record<string, unknown>;
const string: Schema = { type: 'string' };
const integer: Schema = { type: 'integer' };
const boolean: Schema = { type: 'boolean' };
const isoDate: Schema = {
  type: 'string',
  pattern: '^\\d{4}-\\d{2}-\\d{2}$',
  examples: ['2027-04-03'],
  description: 'Gregorian date, years 0001–9999.',
};
const order: Schema = { type: 'string', enum: ['DMY', 'MDY', 'YMD', 'YDM'] };
const eraSchema: Schema = {
  type: 'string',
  enum: ['CE', 'BE', 'JAPANESE', 'ROC'],
  description: 'Input year convention; date and label are Gregorian CE.',
};
const eraMode: Schema = {
  type: 'string',
  enum: ['auto', 'ce', 'be'],
  default: 'auto',
  description:
    'Auto retains CE and adds BE for explicit years >=2400 with Thai input. BE subtracts 543. For two-digit BE years the CE pivot window is shifted by 543 first. Explicit Japanese/ROC syntax identifies its own era.',
};
const calendarSchema: Schema = { type: 'string', enum: supportedCalendars };
const ref = (name: string): Schema => ({ $ref: `#/components/schemas/${name}` });
const object = (properties: Record<string, Schema>, required = Object.keys(properties)): Schema => ({
  type: 'object',
  additionalProperties: false,
  properties,
  required,
});
const array = (items: Schema): Schema => ({ type: 'array', items });
const nullable = (schema: Schema): Schema => ({ anyOf: [schema, { type: 'null' }] });
const parameter = (name: string, description: string, schema: Schema = string, required = false) => ({
  name,
  in: 'query',
  required,
  description,
  schema,
});
const pretty = parameter('pretty', 'Use 1 for indented JSON.', {
  type: 'string',
  enum: ['0', '1'],
  default: '0',
});
const locale = parameter(
  'locale',
  'BCP 47 tag. Unsupported tags are shortened to a supported parent, then en. locale reports the tag used and locale_requested preserves a different request. Interpret has no locale preference if omitted, except detected Thai BE input. See /v1/locales for curated choices and numbering variants.',
  { type: 'string', default: 'en', examples: ['fr-FR', 'ar-EG-u-nu-arab'] },
);
const numbering = parameter(
  'numbering_system',
  'Explicit numbering-system override, also available through locale -u-nu-.',
  { type: 'string', enum: numberingSystems, examples: ['arab', 'deva'] },
);
const date = parameter('date', 'Gregorian ISO date.', isoDate, true);
const inputFormat = parameter(
  'input_format',
  'auto reads YYYY-MM-DD strictly as Gregorian ISO and rejects impossible dates. iso accepts only YYYY-MM-DD. numeric permits alternate orders, including YDM. Use auto for timestamps, serials and named months.',
  { type: 'string', enum: ['auto', 'iso', 'numeric'], default: 'auto' },
);
const text = parameter(
  'text',
  'Date text, maximum 96 UTF-16 code units. Numeric/textual dates; ISO date-time, week or ordinal date; RFC/HTTP date; Japanese or ROC era; unix= or excel= prefixes. Supply exactly one of text, unix, excel.',
  {
    type: 'string',
    minLength: 1,
    maxLength: 96,
    examples: ['03/04/2027', '令和9年4月3日', '2027-W13-6', 'excel=46480'],
  },
);
const unix = parameter(
  'unix',
  'Explicit Unix seconds, or exactly 13 digits for milliseconds. Alternative to text.',
  { type: 'string', examples: ['1806710400'] },
);
const excel = parameter(
  'excel',
  'Explicit spreadsheet serial; decimal fractions represent time. Alternative to text. Serial 60 in the 1900 system is rejected, including its fractional forms.',
  { type: 'string', examples: ['46480'] },
);
const timestamp = parameter(
  'allow_timestamp',
  'Allow bare 10/13-digit Unix timestamps in text; explicit unix input needs no opt-in.',
  { type: 'string', enum: ['0', '1'], default: '0' },
);
const system = parameter(
  'excel_system',
  'Spreadsheet date system. 1900 has a fictional leap day at serial 60. Modern Sheets serials agree from serial 61; early Sheets dates use a different epoch.',
  { type: 'string', enum: ['1900', '1904'], default: '1900' },
);
const tz = parameter(
  'tz',
  'IANA time zone; default UTC. Sets the current reference date when today is omitted. Explicit today is not shifted.',
  { type: 'string', default: 'UTC', examples: ['Europe/Paris', 'Asia/Bangkok'] },
);
const today = parameter(
  'today',
  'Reference Gregorian date. Default is the current date in tz. Set explicitly for reproducible results.',
  isoDate,
);
const pivot = parameter(
  'pivot',
  'First CE year of a 100-year window; default today year minus 50, clamped to 1–9900.',
  { type: 'integer', minimum: 1, maximum: 9900 },
);
const era = parameter('era', 'Input era for numeric/textual dates.', eraMode);
const calendar = parameter(
  'calendar',
  'Intl output calendar. Input date and ISO/RFC/serial/timestamp outputs remain Gregorian/UTC.',
  { ...calendarSchema, default: 'gregory', examples: ['buddhist', 'japanese'] },
);
const style = parameter(
  'style',
  'all returns long, medium, short, full, unambiguous, iso, rfc2822, excel (1900 serial) and unix (UTC seconds). Native year and era are preserved in other calendars. Number-valued styles return JSON numbers.',
  { type: 'string', enum: styles, default: 'unambiguous' },
);
const rateLimitDescription =
  '120 requests per minute per IP address, counted separately in each Cloudflare location; over the limit you get 429 with Retry-After.';
const headers = {
  'Referrer-Policy': { schema: { const: 'no-referrer' } },
  'X-Content-Type-Options': { schema: { const: 'nosniff' } },
  'Permissions-Policy': {
    schema: string,
    description: 'Camera, microphone, geolocation, payment and USB are disabled.',
  },
  'Access-Control-Allow-Origin': { schema: { const: '*' }, description: 'Available to every origin.' },
  'Cache-Control': {
    schema: string,
    description:
      'Health, errors, POST, date calculations, current time and legacy page query URLs use no-store. Public references use max-age of 3600 seconds for locales and calendars, 300 for docs and up to 60 for zones, with stale-while-revalidate.',
  },
};
const { 429: rateExample, ...errorExamples } = captured.errors;
const errors = Object.fromEntries(
  Object.entries(errorExamples).map(([status, example]) => [
    status,
    {
      description: (
        {
          400: 'Missing, malformed, unsupported, duplicate or unknown input.',
          404: 'Unknown route.',
          405: 'Unsupported method.',
          413: 'Body exceeds 102400 bytes.',
          415: 'POST requires application/json.',
          422: 'Invalid date, unsupported syntax, out-of-range result, ambiguous source or WORK_LIMIT_EXCEEDED for batches above 100.',
          500: 'Unexpected internal failure. Retry later.',
        } as Record<string, string>
      )[status],
      headers: { ...headers, 'Cache-Control': { schema: { const: 'no-store' } } },
      content: { 'application/json': { schema: ref('Error'), example } },
    },
  ]),
);
const rateLimitedResponse = {
  description:
    rateLimitDescription + ' Health GET and OPTIONS are exempt; missing or failing bindings allow requests.',
  headers: {
    ...headers,
    'Access-Control-Expose-Headers': { schema: { const: 'Retry-After' } },
    'Cache-Control': { schema: { const: 'no-store' } },
    'Retry-After': { schema: { type: 'string', const: '60' } },
  },
  content: {
    'application/json': {
      schema: ref('Error'),
      example: rateExample,
    },
  },
};
// ICU coverage differs between Node and Workers. Show the actual runtime lists.
const responseExamples: Record<string, unknown> = {
  ...captured,
  locales: localeCatalog('en'),
  calendars: calendarFormats(parseISO('2027-04-03'), 'en'),
  timezones: zoneCatalog(new Date(captured.timezones.instant), 'en'),
};
const requestExamples: Record<string, { path: string; body?: unknown }> = {
  documentation: { path: '/' },
  specification: { path: '/openapi.json' },
  textSummary: { path: '/llms.txt' },
  health: { path: '/v1/health' },
  interpret: { path: '/v1/interpret?text=03%2F04%2F2027&locale=en-GB&today=2026-12-11' },
  interpretBatch: { path: '/v1/interpret', body: { texts: ['03/04/2027', '25/03/2027'], today: '2026-12-11' } },
  format: { path: '/v1/format?date=2027-04-03&locale=ja-JP&calendar=japanese&style=all' },
  calendars: { path: '/v1/calendars?date=2027-04-03&locale=en' },
  locales: { path: '/v1/locales?locale=en' },
  now: { path: '/v1/now?tz=Europe/Paris&locale=fr-FR' },
  timezones: { path: '/v1/timezones?locale=en' },
  add: { path: '/v1/add?date=2027-01-31&months=1&business_days=1&weekend=SA&holidays=2027-03-01' },
  convert: { path: '/v1/convert?text=03%2F04%2F2027&from=en-US&to=en-GB&today=2026-12-11' },
  locale: { path: '/v1/locale?locale=ja-JP' },
  info: { path: '/v1/info?date=2027-04-03&locale=es-MX' },
  diff: { path: '/v1/diff?from=2026-12-11&to=2027-04-03' },
  validate: { path: '/v1/validate?date=2027-02-29' },
};
const publicHeaders = {
  ...headers,
  'Access-Control-Expose-Headers': { schema: { const: 'ETag, Retry-After' } },
  ETag: { schema: string, description: 'Strong SHA-256 validator of the response bytes.' },
};
const conditional = {
  ...parameter('If-None-Match', 'HTTP header. Send an ETag for conditional retrieval.'),
  in: 'header',
};
const unchanged = {
  '304': { description: 'The supplied validator matches. No body.', headers: publicHeaders },
};
const weekend = parameter(
  'weekend',
  'Use the locale region (default), a region such as SA or IN, none, or distinct weekdays (mon to sun or 1 to 7) separated by commas or hyphens. Leave at least one working day.',
  { type: 'string', default: 'locale', examples: ['SA', 'fri,sat', '7'] },
);
const holidays = parameter(
  'holidays',
  'Up to 100 comma-separated YYYY-MM-DD dates. Only distinct holidays on working days within the calculation count.',
  { type: 'string', examples: ['2027-01-01,2027-01-04'] },
);
const businessFields = {
  weekend: {
    ...array({ type: 'integer', minimum: 1, maximum: 7 }),
    description: 'Excluded weekdays, Monday 1 to Sunday 7.',
  },
  holidays_applied: {
    type: 'integer',
    minimum: 0,
    maximum: 100,
    description: 'Distinct additional working days excluded.',
  },
};
const { 415: unsupported, ...general } = errors;
function operation(
  operationId: string,
  summary: string,
  parameters: ReturnType<typeof parameter>[],
  schema: Schema,
  description = '',
) {
  const reference = ['specification', 'calendars', 'locale', 'locales', 'timezones'].includes(operationId);
  return {
    operationId,
    tags: [reference ? 'Reference' : operationId === 'health' ? 'Status' : 'Dates'],
    summary,
    description,
    'x-example-request': requestExamples[operationId],
    parameters: [...parameters, pretty, ...(reference ? [conditional] : [])],
    responses: {
      '200': {
        description:
          operationId === 'specification'
            ? 'OpenAPI document. The example shows the opening fields.'
            : 'Successful response.',
        headers: reference ? publicHeaders : headers,
        content: { 'application/json': { schema, example: responseExamples[operationId] } },
      },
      ...general,
      ...(operationId === 'interpretBatch' ? { '415': unsupported } : {}),
      ...(reference ? unchanged : {}),
      ...(operationId === 'health' || operationId === 'specification' ? {} : { '429': rateLimitedResponse }),
    },
  };
}
const pageFields = [
  parameter('mode', 'Reopen a shared date tool.', {
    type: 'string',
    enum: ['read', 'column', 'write', 'diff', 'add'],
  }),
  parameter('text', 'Date to read.'),
  inputFormat,
  parameter('column', 'Legacy newline-separated dates. New shares use opt-in fragments.'),
  locale,
  era,
  today,
  tz,
  timestamp,
  system,
  calendar,
  style,
  numbering,
  ...['date', 'from', 'to'].map(name => parameter(name, 'Date picker value.', isoDate)),
  ...['months', 'days', 'business_days'].map(name => parameter(name, 'Signed amount to add.', integer)),
];
const plain = (operationId: string, summary: string, media: string) => ({
  operationId,
  tags: ['Reference'],
  summary,
  description:
    operationId === 'documentation'
      ? 'The example shows the opening HTML. Legacy query fields restore inputs for review. New shares require confirmation and use fragments.'
      : '',
  'x-example-request': requestExamples[operationId],
  parameters: operationId === 'documentation' ? [...pageFields, pretty, conditional] : [pretty, conditional],
  responses: {
    '200': {
      description: summary,
      headers:
        operationId === 'documentation'
          ? {
              ...publicHeaders,
              'Content-Security-Policy': {
                schema: string,
                description: 'Inline hashes, same-origin connections, no framing or form navigation.',
              },
            }
          : publicHeaders,
      content: { [media]: { schema: string, example: responseExamples[operationId] } },
    },
    ...general,
    ...unchanged,
  },
});
const reading = object({
  order,
  era: eraSchema,
  explanation: string,
  date: isoDate,
  weekday: string,
  label: string,
  centuryInferred: boolean,
});
const window = object({ start: integer, end: integer, today: isoDate });
const interpretationProperties = {
  text: string,
  normalized: string,
  rule: string,
  valid: boolean,
  ambiguous: boolean,
  readings: array(ref('Reading')),
  invalidReadings: array(object({ order, era: eraSchema, reason: string })),
  likely: nullable(ref('Reading')),
  confidence: string,
  yearWindow: ref('YearWindow'),
  time: string,
  offset: nullable(string),
  instant: string,
};
const interpretationRequired = [
  'text',
  'normalized',
  'rule',
  'valid',
  'ambiguous',
  'readings',
  'invalidReadings',
  'likely',
  'confidence',
];
const formats = object({
  long: string,
  medium: string,
  short: string,
  full: string,
  unambiguous: string,
  iso: string,
  rfc2822: string,
  excel: integer,
  unix: integer,
});
const resolution = {
  normalized: { type: 'string', description: 'Input text after digit normalization.' },
  normalizedInput: string,
  normalized_iso: nullable(isoDate),
  requires_confirmation: boolean,
  resolution: {
    type: 'string',
    enum: [
      'explicit_format',
      'column_order',
      'unambiguous',
      'invalid',
      'ambiguous',
      'conflicting_orders',
      'inferred_century',
    ],
  },
};
const batchItem = object({ ...interpretationProperties, ...resolution }, [
  ...new Set([...interpretationRequired, ...Object.keys(resolution)]),
]);
const batchOptions = {
  texts: { type: 'array', minItems: 1, maxItems: 100, items: { type: 'string', minLength: 1, maxLength: 96 } },
  input_format: inputFormat.schema,
  locale: string,
  today: isoDate,
  pivot: { type: 'integer', minimum: 1, maximum: 9900 },
  era: eraMode,
  tz: string,
  allow_timestamp: boolean,
  excel_system: { type: 'string', enum: ['1900', '1904'] },
  numbering_system: { type: 'string', enum: numberingSystems },
};

const compactFields = {
  text: string,
  normalized_iso: resolution.normalized_iso,
  requires_confirmation: boolean,
  resolution: resolution.resolution,
};
function localizedObject(properties: Record<string, Schema>, required = Object.keys(properties)) {
  return object({ ...properties, locale: string, locale_requested: string }, [
    ...new Set([...required, 'locale']),
  ]);
}
export const openapi = {
  openapi: '3.1.0',
  info: {
    title: 'DateClear',
    version: '1.4.0',
    description:
      'Read ambiguous dates, fix spreadsheet columns, format calendars and calculate dates. Gregorian ISO values, localized Intl labels, UTC date arithmetic and explicit source rules. ' +
      rateLimitDescription +
      ' The application processes requests in memory. It does not write submitted data or IP addresses to an application database or application logs. Your IP address is used for short-lived rate limiting. Cloudflare, our infrastructure provider, may process network and request metadata under its own privacy and security policies. Avoid including sensitive information in URLs.',
    contact: { name: 'nuttakulsv', url: 'https://github.com/nuttakulsv/dateclear' },
    license: { name: 'MIT', identifier: 'MIT' },
  },
  externalDocs: { url: 'https://dateclear.nuttakul-sv.workers.dev/' },
  servers: [{ url: 'https://dateclear.nuttakul-sv.workers.dev' }, { url: '/' }],
  security: [],
  paths: {
    '/': {
      get: plain('documentation', 'Accessible documentation and five interactive date tools.', 'text/html'),
    },
    '/openapi.json': {
      get: operation('specification', 'This OpenAPI 3.1 document.', [], {
        type: 'object',
        additionalProperties: true,
      }),
    },
    '/llms.txt': { get: plain('textSummary', 'Plain-text endpoint summary.', 'text/plain') },
    '/v1/health': {
      get: operation(
        'health',
        'Service status and version.',
        [],
        object({ status: { const: 'ok' }, version: { const: '1.4.0' } }),
      ),
    },
    '/v1/interpret': {
      get: operation(
        'interpret',
        'Show every reading and the rule that matched.',
        [text, inputFormat, unix, excel, locale, numbering, today, tz, pivot, era, timestamp, system],
        ref('Interpretation'),
        'Supply exactly one of text, unix or excel. Distinct dates determine ambiguity. A locale preference is not proof of intent. ISO date-times retain the written date; time, offset and instant are separate. Explicit formats identify one date; YYYY-MM-DD is strict in auto. A month between two two-digit fields permits either year. Source language disambiguates colliding names. Other numeric dates consider DMY, MDY, YMD and YDM. Leap seconds and 24:00 are rejected. RFC accepts numeric offsets or GMT/UTC, and HTTP supports standard, RFC850 and asctime forms. Japanese era transitions are checked with Intl.',
      ),
      post: {
        ...operation(
          'interpretBatch',
          'Fix a spreadsheet column using its shared date order.',
          [
            parameter(
              'compact',
              'Use 1 to omit labels, explanations, normalized text and CSV. Each result retains source text, resolution, ISO value, confirmation flag and readings or error.',
              { type: 'string', enum: ['0', '1'], default: '0' },
            ),
          ],
          { oneOf: [ref('Batch'), ref('CompactBatch')] },
          'Shared options are in the JSON body. Invalid syntax is per-item; malformed batches are request errors. normalized and normalizedInput preserve digit-normalized text. Use normalized_iso only when requires_confirmation is false. Inferred centuries, conflicting orders and unresolved ambiguity produce null. resolution explains the decision. A unique shared order resolves numeric ambiguity. Explicit formats do not constrain column order. Era ambiguity remains unresolved. csv is an array of [input, ISO-or-empty, resolved-or-unresolved] rows without a header. The csv array contains raw source strings. Escape untrusted spreadsheet cells before export. POST responses use no-store.',
        ),
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: object(batchOptions, ['texts']),
              example: requestExamples.interpretBatch.body,
            },
          },
        },
      },
    },
    '/v1/format': {
      get: operation(
        'format',
        'Write a Gregorian date in a locale and calendar.',
        [date, locale, numbering, calendar, style],
        ref('Format'),
      ),
    },
    '/v1/calendars': {
      get: operation(
        'calendars',
        'List every supported calendar with a formatted date.',
        [date, locale, numbering],
        ref('Calendars'),
      ),
    },
    '/v1/locales': {
      get: operation(
        'locales',
        'Curated worldwide locales, native names and numbering samples.',
        [locale, numbering],
        ref('Locales'),
      ),
    },
    '/v1/now': {
      get: operation(
        'now',
        'Current date, time and UTC offset in an IANA zone.',
        [tz, locale, numbering],
        ref('Now'),
        'Current data; always no-store. The Gregorian date and 24-hour time use ASCII; formatted is localized.',
      ),
    },
    '/v1/timezones': {
      get: operation(
        'timezones',
        'IANA zones grouped by region, with localized names and current offsets.',
        [
          locale,
          numbering,
          parameter('offset', 'Zero-based index into the runtime list. Follow next_offset until null.', {
            type: 'integer',
            minimum: 0,
            default: 0,
          }),
        ],
        ref('Timezones'),
        'Includes UTC and Intl.supportedValuesOf("timeZone"). Generic names use the bundled Intl translation snapshot for catalog languages. Other languages use live Intl in pages of 24. Current offsets include daylight-saving changes; minute snapshots support conditional requests. Example is a captured snapshot.',
      ),
    },
    '/v1/add': {
      get: operation(
        'add',
        'Add months, calendar days and business days.',
        [
          date,
          parameter('months', 'Signed months; clamp to the destination month end.', {
            type: 'integer',
            minimum: -120000,
            maximum: 120000,
            default: 0,
          }),
          parameter('days', 'Signed calendar days after months.', {
            type: 'integer',
            minimum: -3660000,
            maximum: 3660000,
            default: 0,
          }),
          parameter(
            'business_days',
            'Signed working days after calendar days. Exclude the starting day, weekends and supplied holidays.',
            { type: 'integer', minimum: -3660000, maximum: 3660000, default: 0 },
          ),
          locale,
          numbering,
          weekend,
          holidays,
        ],
        ref('Addition'),
      ),
    },
    '/v1/convert': {
      get: operation(
        'convert',
        'Read a source convention and write a destination label.',
        [
          text,
          inputFormat,
          unix,
          excel,
          parameter('from', 'Source locale.', string, true),
          parameter('to', 'Destination locale.', string, true),
          numbering,
          today,
          tz,
          pivot,
          era,
          timestamp,
          system,
        ],
        ref('Conversion'),
        'Numeric/textual dates must match the source order. Explicit date syntaxes have their own fixed order. Output labels are Gregorian.',
      ),
    },
    '/v1/locale': {
      get: operation(
        'locale',
        'Gregorian numeric order, separators and first weekday.',
        [locale, numbering],
        ref('Locale'),
        'Weekday numbering Monday=1 to Sunday=7. Intl.Locale week metadata when available; explicit Monday fallback otherwise.',
      ),
    },
    '/v1/info': {
      get: operation(
        'info',
        'Weekday, ISO week, day of year, quarter and UTC timestamp.',
        [date, locale, numbering],
        ref('Info'),
      ),
    },
    '/v1/diff': {
      get: operation(
        'diff',
        'Days, calendar span and signed business days.',
        [
          parameter('from', 'Starting Gregorian ISO date.', isoDate, true),
          parameter('to', 'Ending Gregorian ISO date.', isoDate, true),
          locale,
          weekend,
          holidays,
        ],
        ref('Difference'),
        'Calendar span runs earlier to later. Add years/months together, clamp to month end, then add remaining days. Business days count [earlier,later), signed like days, excluding weekends and supplied holidays.',
      ),
    },
    '/v1/validate': {
      get: operation(
        'validate',
        'Check a Gregorian ISO date with precise reasons.',
        [
          parameter(
            'date',
            'Date text to validate; invalid dates return 200 with valid=false.',
            { type: 'string', minLength: 1, maxLength: 200 },
            true,
          ),
        ],
        ref('Validation'),
      ),
    },
  },
  components: {
    responses: { ...errors, 429: rateLimitedResponse },
    schemas: {
      ErrorDetail: object({
        code: { type: 'string', pattern: '^[A-Z][A-Z0-9_]*$' },
        message: string,
        field: nullable(string),
        pointer: {
          ...nullable(string),
          description: 'JSON Pointer for a body field or the query parameter name. Null without a location.',
        },
        docs: { type: 'string', format: 'uri' },
      }),
      Error: object({ error: ref('ErrorDetail') }),
      Reading: reading,
      YearWindow: window,
      Interpretation: localizedObject(interpretationProperties, interpretationRequired),
      Batch: localizedObject({
        results: array({
          anyOf: [
            batchItem,
            object({
              text: string,
              ...resolution,
              normalized_iso: { type: 'null' },
              resolution: { const: 'invalid' },
              requires_confirmation: { const: true },
              error: ref('ErrorDetail'),
            }),
          ],
        }),
        csv: array({ type: 'array', items: string, minItems: 3, maxItems: 3 }),
        summary: ref('BatchSummary'),
      }),
      BatchSummary: object({
        total: integer,
        valid: integer,
        invalid: integer,
        ambiguous: integer,
        consistentOrders: array(order),
        singleOrder: nullable(order),
        explanation: string,
      }),
      CompactBatch: {
        examples: [captured.compactBatch],
        ...localizedObject({
          results: array({
            oneOf: [
              object({ ...compactFields, rule: string, readings: array(object({ order, date: isoDate })) }),
              object({ ...compactFields, error: ref('ErrorDetail') }),
            ],
          }),
          summary: ref('BatchSummary'),
        }),
      },
      Format: {
        ...localizedObject(
          {
            date: isoDate,
            locale: string,
            calendar: calendarSchema,
            style: { type: 'string', enum: styles },
            formatted: { anyOf: [string, integer] },
            formats,
          },
          ['date', 'locale', 'calendar', 'style'],
        ),
        oneOf: [{ required: ['formatted'] }, { required: ['formats'] }],
      },
      Calendars: localizedObject({
        date: isoDate,
        locale: string,
        calendars: array(object({ calendar: calendarSchema, formatted: string })),
      }),
      Locales: localizedObject({
        locale: string,
        locales: array(
          object({
            tag: string,
            englishName: string,
            nativeName: string,
            name: string,
            numberingSystem: string,
            sampleNumber: string,
          }),
        ),
      }),
      Now: localizedObject({
        date: isoDate,
        time: string,
        offset: string,
        offsetSeconds: integer,
        tz: string,
        locale: string,
        instant: string,
        formatted: string,
      }),
      Timezones: localizedObject({
        next_offset: nullable(integer),
        locale: string,
        instant: string,
        regions: array(
          object({
            region: string,
            zones: array(object({ tz: string, name: string, offset: string, offsetSeconds: integer })),
          }),
        ),
      }),
      Addition: localizedObject({
        from: isoDate,
        date: isoDate,
        months: integer,
        days: integer,
        businessDays: integer,
        ...businessFields,
        formatted: string,
        rule: string,
      }),
      Conversion: localizedObject(
        {
          text: string,
          rule: string,
          from: string,
          from_requested: string,
          to: string,
          order,
          date: isoDate,
          numeric: string,
          unambiguous: string,
          centuryInferred: boolean,
          era: eraSchema,
          explanation: string,
          yearWindow: ref('YearWindow'),
        },
        [
          'text',
          'rule',
          'from',
          'to',
          'order',
          'date',
          'numeric',
          'unambiguous',
          'centuryInferred',
          'era',
          'explanation',
        ],
      ),
      Locale: localizedObject({
        locale: string,
        calendar: { const: 'gregory' },
        order,
        separator: string,
        separators: array(string),
        example: string,
        exampleDate: isoDate,
        firstDayOfWeek: integer,
        weekInfoSource: string,
        usesTwoDigitYear: boolean,
      }),
      Info: localizedObject({
        date: isoDate,
        locale: string,
        weekday: string,
        isoWeekday: integer,
        isoWeek: integer,
        isoWeekYear: integer,
        dayOfYear: integer,
        quarter: integer,
        leapYear: boolean,
        daysInMonth: integer,
        unixTimestamp: integer,
      }),
      Difference: localizedObject({
        from: isoDate,
        to: isoDate,
        days: integer,
        direction: integer,
        calendar: object({ years: integer, months: integer, days: integer }),
        businessDays: integer,
        ...businessFields,
        rule: string,
      }),
      Validation: object({ valid: boolean, date: string, reason: string }, ['valid', 'date']),
    },
  },
};
