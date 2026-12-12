import { supportedCalendars } from './lib/locales.ts';

const string = { type: 'string' } as const;
const integer = { type: 'integer' } as const;
const boolean = { type: 'boolean' } as const;
const isoDate = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', examples: ['2027-04-03'], description: 'Proleptic Gregorian date, years 0001–9999.' };
const order = { type: 'string', enum: ['DMY', 'MDY', 'YMD', 'YDM'] };
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const object = (properties: Record<string, unknown>, required = Object.keys(properties)) => ({ type: 'object', additionalProperties: false, properties, required });
const array = (items: unknown) => ({ type: 'array', items });
const parameter = (name: string, description: string, schema: unknown = string, required = false) => ({ name, in: 'query', required, description, schema });
const pretty = parameter('pretty', 'Use 1 for indented JSON.', { type: 'string', enum: ['0', '1'], default: '0' });
const locale = parameter('locale', 'Supported BCP 47 locale. Labels default to en. Interpret uses locale order for likely; without a locale, only detected Thai BE input receives a preference. Output calendar defaults to gregory; use calendar on format to change it.', { type: 'string', default: 'en', examples: ['fr-FR'] });
const text = parameter('text', 'Numeric date with /, -, ., or spaces; 6/8 compact digits; Japanese/Korean date units; or a supported month name. Unicode decimal digits are normalized.', { type: 'string', minLength: 1, maxLength: 200 }, true);
const eraSchema = { type: 'string', enum: ['CE', 'BE'], description: 'Era of the input year. ISO dates and reading labels are Gregorian CE.' };
const eraMode = { type: 'string', enum: ['auto', 'ce', 'be'], default: 'auto', description: 'auto preserves CE and adds BE for an explicit year >=2400 with Thai digits, an Intl Thai month name or a th-language locale; BE is preferred. ce permits only CE, be only BE. BE year minus 543 gives CE. Two-digit BE years use the CE pivot window shifted by 543.' };
const era = parameter('era', 'auto retains CE readings and adds BE readings for an explicit year >=2400 with Thai digits, an Intl Thai month name, or a th-language locale; BE readings are preferred. ce reads only CE; be reads only BE (CE = BE - 543). Two-digit BE years use the CE pivot window shifted by 543 before conversion.', eraMode);
const calendarSchema = { type: 'string', enum: supportedCalendars };
const calendar = parameter('calendar', 'Output calendar from Intl.supportedValuesOf("calendar"). Input and iso output remain Gregorian. Calendar locale extensions do not override this parameter.', { ...calendarSchema, default: 'gregory', examples: ['buddhist', 'japanese'] });
const date = parameter('date', 'Gregorian ISO date.', isoDate, true);
const today = parameter('today', 'Reference date for century inference. Default: current UTC date. Supply explicitly for reproducible results.', isoDate);
const pivot = parameter('pivot', 'First year of a 100-year window. Default: today year minus 50, clamped to 1–9900. E.g. 1976 maps 76 to 1976 and 75 to 2075.', { type: 'integer', minimum: 1, maximum: 9900 });
const headers = {
  'Access-Control-Allow-Origin': { schema: { const: '*' }, description: 'Available to every origin.' },
  'Cache-Control': { schema: string, description: 'public, max-age=86400 for deterministic GET responses; no-store for errors, batches and interpretations/conversions without today.' },
};
const errors = Object.fromEntries([400, 404, 405, 413, 422].map(status => [String(status), {
  description: ({ 400: 'Invalid or missing input.', 404: 'Unknown route.', 405: 'Unsupported method; see Allow header.', 413: 'Body exceeds 102400 bytes.', 422: 'Invalid Gregorian date, unrecognized text, or invalid source convention.' } as Record<number, string>)[status],
  headers: { ...headers, ...(status === 405 ? { Allow: { schema: string, description: 'Supported methods for this path.' } } : {}) }, content: { 'application/json': { schema: ref('Error'), example: { error: { code: 'INVALID_DATE', message: '29 February does not exist in 2027.', field: 'date' } } } },
}]));
const responseExamples: Record<string, unknown> = {
  "health": {
    "status": "ok",
    "version": "1.0.0"
  },
  "interpret": {
    "text": "03/04/2027",
    "normalized": "03/04/2027",
    "valid": true,
    "ambiguous": true,
    "readings": [
      {
        "order": "DMY",
        "era": "CE",
        "date": "2027-04-03",
        "weekday": "Saturday",
        "label": "Saturday, 3 April 2027",
        "centuryInferred": false,
        "explanation": "The input year is read as Common Era (CE) year 2027. The ISO date and label use the Gregorian calendar."
      },
      {
        "order": "MDY",
        "era": "CE",
        "date": "2027-03-04",
        "weekday": "Thursday",
        "label": "Thursday, 4 March 2027",
        "centuryInferred": false,
        "explanation": "The input year is read as Common Era (CE) year 2027. The ISO date and label use the Gregorian calendar."
      }
    ],
    "invalidReadings": [
      {
        "order": "YMD",
        "era": "CE",
        "reason": "Day and month fields must have at most two digits."
      },
      {
        "order": "YDM",
        "era": "CE",
        "reason": "Day and month fields must have at most two digits."
      }
    ],
    "likely": {
      "order": "DMY",
      "era": "CE",
      "date": "2027-04-03",
      "weekday": "Saturday",
      "label": "Saturday, 3 April 2027",
      "centuryInferred": false,
      "explanation": "The input year is read as Common Era (CE) year 2027. The ISO date and label use the Gregorian calendar."
    },
    "confidence": "Ambiguous: more than one calendar date is valid. A locale preference is not proof of the intended date."
  },
  "format": {
    "date": "2027-04-03",
    "locale": "fr-FR",
    "calendar": "gregory",
    "style": "unambiguous",
    "formatted": "3 avr. 2027"
  },
  "convert": {
    "text": "03/04/2027",
    "from": "en-US",
    "to": "en-GB",
    "order": "MDY",
    "date": "2027-03-04",
    "numeric": "04/03/2027",
    "unambiguous": "4 Mar 2027",
    "centuryInferred": false,
    "era": "CE",
    "explanation": "The input year is read as Common Era (CE) year 2027. The ISO date and label use the Gregorian calendar."
  },
  "locale": {
    "locale": "ja-JP",
    "calendar": "gregory",
    "order": "YMD",
    "separator": "/",
    "separators": [
      "/",
      "/"
    ],
    "example": "2027/04/03",
    "exampleDate": "2027-04-03",
    "firstDayOfWeek": 7,
    "weekInfoSource": "Intl.Locale",
    "usesTwoDigitYear": false
  },
  "info": {
    "date": "2027-04-03",
    "locale": "en",
    "weekday": "Saturday",
    "isoWeekday": 6,
    "isoWeek": 13,
    "isoWeekYear": 2027,
    "dayOfYear": 93,
    "quarter": 2,
    "leapYear": false,
    "daysInMonth": 30,
    "unixTimestamp": 1806710400
  },
  "diff": {
    "from": "2026-12-11",
    "to": "2027-04-03",
    "days": 113,
    "direction": 1,
    "calendar": {
      "years": 0,
      "months": 3,
      "days": 23
    },
    "businessDays": 81,
    "rule": "Calendar components run from the earlier date to the later date. Add years and months together, clamp to the last day of that month, then add days. Business days count Monday–Friday in [earlier, later), with the sign of the difference; holidays are not excluded."
  },
  "validate": {
    "valid": false,
    "date": "2027-02-29",
    "reason": "29 February does not exist in 2027."
  },
  "calendars": {
    "date": "2027-04-03",
    "locale": "en",
    "calendars": [
      {
        "calendar": "buddhist",
        "formatted": "Apr 3, 2570 BE"
      },
      {
        "calendar": "chinese",
        "formatted": "Mo2 27, 2027"
      },
      {
        "calendar": "coptic",
        "formatted": "Baramhat 25, 1743 AM"
      },
      {
        "calendar": "dangi",
        "formatted": "Mo2 27, 2027"
      },
      {
        "calendar": "ethioaa",
        "formatted": "Megabit 25, 7519 AA"
      },
      {
        "calendar": "ethiopic",
        "formatted": "Megabit 25, 2019 AM"
      },
      {
        "calendar": "gregory",
        "formatted": "Apr 3, 2027"
      },
      {
        "calendar": "hebrew",
        "formatted": "25 Adar II 5787 AM"
      },
      {
        "calendar": "indian",
        "formatted": "Chaitra 13, 1949 Śaka"
      },
      {
        "calendar": "islamic",
        "formatted": "Shaw. 26, 1448 AH"
      },
      {
        "calendar": "islamic-civil",
        "formatted": "Shaw. 25, 1448 AH"
      },
      {
        "calendar": "islamic-rgsa",
        "formatted": "Shaw. 26, 1448 AH"
      },
      {
        "calendar": "islamic-tbla",
        "formatted": "Shaw. 26, 1448 AH"
      },
      {
        "calendar": "islamic-umalqura",
        "formatted": "Shaw. 26, 1448 AH"
      },
      {
        "calendar": "iso8601",
        "formatted": "2027 Apr 3"
      },
      {
        "calendar": "japanese",
        "formatted": "Apr 3, 9 Reiwa"
      },
      {
        "calendar": "persian",
        "formatted": "Farvardin 14, 1406 AP"
      },
      {
        "calendar": "roc",
        "formatted": "Apr 3, 116 Minguo"
      }
    ]
  },
  "interpretBatch": {
    "results": [
      {
        "text": "03/04/2027",
        "normalized": "03/04/2027",
        "valid": true,
        "ambiguous": true,
        "readings": [
          {
            "order": "DMY",
            "era": "CE",
            "date": "2027-04-03",
            "weekday": "Saturday",
            "label": "Saturday, 3 April 2027",
            "centuryInferred": false,
            "explanation": "The input year is read as Common Era (CE) year 2027. The ISO date and label use the Gregorian calendar."
          },
          {
            "order": "MDY",
            "era": "CE",
            "date": "2027-03-04",
            "weekday": "Thursday",
            "label": "Thursday, 4 March 2027",
            "centuryInferred": false,
            "explanation": "The input year is read as Common Era (CE) year 2027. The ISO date and label use the Gregorian calendar."
          }
        ],
        "invalidReadings": [
          {
            "order": "YMD",
            "era": "CE",
            "reason": "Day and month fields must have at most two digits."
          },
          {
            "order": "YDM",
            "era": "CE",
            "reason": "Day and month fields must have at most two digits."
          }
        ],
        "likely": {
          "order": "DMY",
          "era": "CE",
          "date": "2027-04-03",
          "weekday": "Saturday",
          "label": "Saturday, 3 April 2027",
          "centuryInferred": false,
          "explanation": "The input year is read as Common Era (CE) year 2027. The ISO date and label use the Gregorian calendar."
        },
        "confidence": "Ambiguous: more than one calendar date is valid. A locale preference is not proof of the intended date."
      },
      {
        "text": "25/03/2027",
        "normalized": "25/03/2027",
        "valid": true,
        "ambiguous": false,
        "readings": [
          {
            "order": "DMY",
            "era": "CE",
            "date": "2027-03-25",
            "weekday": "Thursday",
            "label": "Thursday, 25 March 2027",
            "centuryInferred": false,
            "explanation": "The input year is read as Common Era (CE) year 2027. The ISO date and label use the Gregorian calendar."
          }
        ],
        "invalidReadings": [
          {
            "order": "MDY",
            "era": "CE",
            "reason": "Month 25 does not exist."
          },
          {
            "order": "YMD",
            "era": "CE",
            "reason": "Day and month fields must have at most two digits."
          },
          {
            "order": "YDM",
            "era": "CE",
            "reason": "Day and month fields must have at most two digits."
          }
        ],
        "likely": {
          "order": "DMY",
          "era": "CE",
          "date": "2027-03-25",
          "weekday": "Thursday",
          "label": "Thursday, 25 March 2027",
          "centuryInferred": false,
          "explanation": "The input year is read as Common Era (CE) year 2027. The ISO date and label use the Gregorian calendar."
        },
        "confidence": "Unambiguous: only one supported reading produces a valid date."
      }
    ],
    "summary": {
      "total": 2,
      "valid": 2,
      "invalid": 0,
      "ambiguous": 1,
      "consistentOrders": [
        "DMY"
      ],
      "singleOrder": "DMY",
      "explanation": "Consistent orders are the intersection across every item, including invalid items. A shared order is evidence of consistency, not proof of intent."
    }
  }
};
function operation(operationId: string, summary: string, parameters: unknown[], schema: unknown, example?: unknown, description?: string) {
  return { operationId, summary, ...(description ? { description } : {}), parameters: [...parameters, pretty], responses: {
    '200': { description: 'Successful response.', headers, content: { 'application/json': { schema, ...((example ?? responseExamples[operationId]) !== undefined ? { example: example ?? responseExamples[operationId] } : {}) } } }, ...errors,
  } };
}
const plain = (operationId: string, summary: string, media: string) => ({ operationId, summary, parameters: [pretty], responses: { '200': { description: summary, headers, content: { [media]: { schema: string } } }, ...errors } });
const reading = object({ order, era: eraSchema, explanation: string, date: isoDate, weekday: string, label: string, centuryInferred: boolean });
const yearWindow = { ...object({ start: integer, end: integer, today: isoDate }), description: 'Inclusive CE bounds of the century inference window. In explicit BE mode, shift these bounds by 543 to infer the input year before converting back to CE.' };
const interpretation = object({
  text: string, normalized: string, valid: boolean, ambiguous: boolean,
  readings: array(ref('Reading')), invalidReadings: array(object({ order, era: eraSchema, reason: string })),
  likely: { anyOf: [ref('Reading'), { type: 'null' }] }, confidence: string, yearWindow: ref('YearWindow'),
}, ['text', 'normalized', 'valid', 'ambiguous', 'readings', 'invalidReadings', 'likely', 'confidence']);
const formatProperties = { date: isoDate, locale: string, calendar: calendarSchema, style: { type: 'string', enum: ['long', 'medium', 'short', 'full', 'unambiguous', 'iso', 'all'] }, formatted: string, formats: object({ long: string, medium: string, short: string, full: string, unambiguous: string, iso: string }) };

export const openapi = {
  openapi: '3.1.0',
  info: { title: 'DateClear', version: '1.0.0', description: 'Detect ambiguous Gregorian dates, show every reading, and write dates clearly. Free HTTPS API without keys or storage. Numeric locale preferences do not prove intent. Month names come from Intl for en, fr, de, es, pt, it, nl, sv, pl, tr, ru, uk, ja, zh, ko, th, vi, id, ar and hi. Gregorian ISO dates and UTC are used for calculations. Thai Buddhist Era input can retain CE alternatives. Output supports every calendar exposed by Intl.', license: { name: 'MIT', identifier: 'MIT' } },
  servers: [{ url: 'https://dateclear.nuttakulsv.workers.dev' }],
  security: [],
  paths: {
    '/': { get: plain('documentation', 'Accessible documentation and live date demo.', 'text/html') },
    '/openapi.json': { get: operation('specification', 'This OpenAPI 3.1 document.', [], { type: 'object', additionalProperties: true }) },
    '/llms.txt': { get: plain('textSummary', 'Plain-text endpoint summary.', 'text/plain') },
    '/v1/health': { get: operation('health', 'Service status.', [], object({ status: { const: 'ok' }, version: { const: '1.0.0' } }), { status: 'ok', version: '1.0.0' }) },
    '/v1/interpret': {
      get: operation('interpret', 'List every valid reading and rejected order.', [text, locale, today, pivot, era], ref('Interpretation'), undefined, 'Ambiguity counts distinct ISO dates, not orders. Invalid calendar candidates are reported in invalidReadings with valid=false if none survive; unrecognized syntax returns 422. Two-digit years report centuryInferred and yearWindow. YDM is considered as well as DMY, MDY and YMD. Compact input accepts exactly 6 or 8 digits and considers all four layouts.'),
      post: {
        ...operation('interpretBatch', 'Interpret a spreadsheet column with shared settings.', [], ref('Batch'), undefined, '1–500 strings, each 1–200 characters. Unsupported syntax is a per-item error; malformed batch structure is a request error. Consistent orders intersect all items; any invalid item makes that intersection empty. POST responses use no-store.'),
        requestBody: { required: true, content: { 'application/json': { schema: object({ texts: { type: 'array', minItems: 1, maxItems: 500, items: { type: 'string', minLength: 1, maxLength: 200 } }, locale: { type: 'string' }, today: isoDate, pivot: { type: 'integer', minimum: 1, maximum: 9900 }, era: eraMode }, ['texts']), example: { texts: ['03/04/2027', '25/03/2027'], locale: 'en-GB', today: '2026-12-11' } } } },
      },
    },
    '/v1/format': { get: operation('format', 'Format a Gregorian ISO date for a locale.', [date, locale, calendar, parameter('style', 'unambiguous uses a short month name and four-digit Gregorian year, or the selected calendar’s native year and era. Some calendars provide relatedYear or yearName instead. all returns every style in the selected calendar; iso always remains Gregorian ASCII YYYY-MM-DD.', { type: 'string', enum: ['long', 'medium', 'short', 'full', 'unambiguous', 'iso', 'all'], default: 'unambiguous' })], ref('Format')) },
    '/v1/calendars': { get: operation('calendars', 'Format one Gregorian date in every supported Intl calendar.', [date, locale], ref('Calendars'), undefined, 'Returns one unambiguous label per value from Intl.supportedValuesOf("calendar"), using native calendar year and era fields. The date field remains Gregorian ISO. Exact calendar labels and supported values follow the runtime Intl data.') },
    '/v1/convert': { get: operation('convert', 'Apply the source locale order and format for a destination.', [text, parameter('from', 'Required source BCP 47 locale.', string, true), parameter('to', 'Required destination BCP 47 locale.', string, true), today, pivot, era], ref('Conversion'), undefined, 'Refuses input with no reading matching the source numeric order. A four-digit ISO input is therefore not assumed valid for a DMY/MDY source.') },
    '/v1/locale': { get: operation('locale', 'Inspect Gregorian numeric order and locale week metadata.', [locale], ref('Locale'), undefined, 'Weekday numbering: Monday=1 through Sunday=7. Uses getWeekInfo() or weekInfo; if unavailable, falls back to Monday and reports the fallback. separator is the first literal; separators contains every literal, including direction marks and date units.') },
    '/v1/info': { get: operation('info', 'Get weekday, ISO week and Gregorian calendar facts.', [date, locale], ref('Info')) },
    '/v1/diff': { get: operation('diff', 'Get signed days, calendar span and Monday–Friday days.', [parameter('from', 'Starting ISO date.', isoDate, true), parameter('to', 'Ending ISO date.', isoDate, true)], ref('Difference'), undefined, 'Calendar components are nonnegative from earlier to later. Apply years and months together, clamping day to the last day of the destination month, then add remaining days. Jan 31 to Feb 28 (non-leap year) is one month. Business days count [earlier, later), signed like days. No holidays are excluded.') },
    '/v1/validate': { get: operation('validate', 'Check an ISO date without throwing for invalid calendar input.', [parameter('date', 'Date text to validate. Invalid dates return HTTP 200 with valid=false and a reason.', { type: 'string', minLength: 1, maxLength: 200 }, true)], ref('Validation'), { valid: false, date: '2027-02-29', reason: '29 February does not exist in 2027.' }) },
  },
  components: { schemas: {
    ErrorDetail: object({ code: { type: 'string', pattern: '^[A-Z][A-Z0-9_]*$' }, message: string, field: string }, ['code', 'message']),
    Error: object({ error: ref('ErrorDetail') }),
    Reading: reading, YearWindow: yearWindow, Interpretation: interpretation,
    Batch: object({ results: array({ anyOf: [ref('Interpretation'), object({ text: string, error: ref('ErrorDetail') })] }), summary: object({ total: integer, valid: integer, invalid: integer, ambiguous: integer, consistentOrders: array(order), singleOrder: { anyOf: [order, { type: 'null' }] }, explanation: string }) }),
    Format: { ...object(formatProperties, ['date', 'locale', 'calendar', 'style']), oneOf: [{ required: ['formatted'] }, { required: ['formats'] }] },
    Calendars: object({ date: isoDate, locale: string, calendars: array(object({ calendar: calendarSchema, formatted: string })) }),
    Conversion: object({ text: string, from: string, to: string, order, date: isoDate, numeric: string, unambiguous: string, centuryInferred: boolean, era: eraSchema, explanation: string, yearWindow: ref('YearWindow') }, ['text', 'from', 'to', 'order', 'date', 'numeric', 'unambiguous', 'centuryInferred', 'era', 'explanation']),
    Locale: object({ locale: string, calendar: { const: 'gregory' }, order, separator: string, separators: array(string), example: string, exampleDate: isoDate, firstDayOfWeek: { type: 'integer', minimum: 1, maximum: 7 }, weekInfoSource: string, usesTwoDigitYear: boolean }),
    Info: object({ date: isoDate, locale: string, weekday: string, isoWeekday: { type: 'integer', minimum: 1, maximum: 7 }, isoWeek: { type: 'integer', minimum: 1, maximum: 53 }, isoWeekYear: integer, dayOfYear: integer, quarter: integer, leapYear: boolean, daysInMonth: integer, unixTimestamp: integer }),
    Difference: object({ from: isoDate, to: isoDate, days: integer, direction: { type: 'integer', enum: [-1, 0, 1] }, calendar: object({ years: integer, months: integer, days: integer }), businessDays: integer, rule: string }),
    Validation: object({ valid: boolean, date: string, reason: string }, ['valid', 'date']),
  } },
};
