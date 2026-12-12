# DateClear

Detect ambiguous numeric dates, list every reading, and rewrite dates clearly in any locale.

Base URL (set once for the examples):

```sh
export BASE_URL="https://dateclear.nuttakulsv.workers.dev"
```

Repository: [nuttakulsv/dateclear](https://github.com/nuttakulsv/dateclear).
The address above is the intended deployment address. Deploy the Worker before
using the public URL; this repository does not claim a running hosted service.

## Why

A ticket marked 03/04/2027 can mean 3 April or 4 March. People reading foreign
documents and importing spreadsheets need to see both meanings before choosing
an order. DateClear keeps those alternatives visible and provides clear date labels.

## Quick start

No key or account is required. Responses below were captured from the application
and are checked by the test suite.

Show both meanings of a date.

```sh
curl "$BASE_URL/v1/interpret?text=03%2F04%2F2027&locale=en-GB&today=2026-12-11"
```

```json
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
}
```

Write a date clearly in French.

```sh
curl "$BASE_URL/v1/format?date=2027-04-03&locale=fr-FR&style=unambiguous"
```

```json
{
  "date": "2027-04-03",
  "locale": "fr-FR",
  "calendar": "gregory",
  "style": "unambiguous",
  "formatted": "3 avr. 2027"
}
```

Count calendar days and business days.

```sh
curl "$BASE_URL/v1/diff?from=2026-12-11&to=2027-04-03"
```

```json
{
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
}
```

Display the same Gregorian date in the Buddhist calendar, in Thai. The ISO
date stays Gregorian while the formatted year is 2570.

```sh
curl "$BASE_URL/v1/format?date=2027-04-03&locale=th-TH&calendar=buddhist&style=long"
```

```json
{
  "date": "2027-04-03",
  "locale": "th-TH",
  "calendar": "buddhist",
  "style": "long",
  "formatted": "3 เมษายน 2570"
}
```

## Endpoint reference

All data endpoints return JSON. GET parameters are in the query string.
See [the complete OpenAPI document](src/openapi.ts) for response schemas and examples.
The root page contains the same reference and an interactive demo.

| Method | Path | Inputs | Result |
| --- | --- | --- | --- |
| GET | `/v1/interpret` | `text`, optional `locale`, `today`, `pivot`, `era` | Every reading, rejected orders, ambiguity and locale preference |
| POST | `/v1/interpret` | JSON `texts`, optional shared `locale`, `today`, `pivot`, `era` | Per-item readings and column consistency summary |
| GET | `/v1/format` | `date`, optional `locale`, `style`, `calendar` | Locale date string, or every style |
| GET | `/v1/convert` | `text`, `from`, `to`, optional `today`, `pivot`, `era` | Source reading with numeric and clear destination labels |
| GET | `/v1/calendars` | `date`, optional `locale` | A formatted date for every supported Intl calendar |
| GET | `/v1/locale` | Optional `locale` | Numeric order, separators, example and week metadata |
| GET | `/v1/info` | `date`, optional `locale` | Weekday, ISO week, day of year, quarter, leap year, month length, Unix seconds |
| GET | `/v1/diff` | ISO `from` and `to` | Signed days and business days; calendar components and direction |
| GET | `/v1/validate` | `date` text | `valid` and a precise reason if invalid |
| GET | `/v1/health` | None | `status: "ok"`, `version: "1.0.0"` |
| GET | `/` | None | Accessible HTML documentation and live demo |
| GET | `/openapi.json` | None | OpenAPI 3.1 document |
| GET | `/llms.txt` | None | Plain-text endpoint summary |

Every path supports OPTIONS preflight. CORS allows every origin, GET and POST,
and the Content-Type header. Unsupported methods return 405 with an Allow header.

## Parameters

- `date`: ASCII `YYYY-MM-DD`, proleptic Gregorian years `0001`–`9999`.
- `text`: a date of at most 200 characters. Numeric separators are `/`, `-`, `.`,
  or spaces; use one separator kind per date. Exactly six or eight compact digits
  are accepted. Eight digits consider both a four-digit year first and last;
  six digits use a two-digit year. All four orders DMY, MDY, YMD and YDM are checked.
- Unicode decimal digits include Arabic-Indic, Persian, Devanagari, Thai and
  full-width forms. Japanese `2027年4月3日` and Korean `2027년 4월 3일` are accepted.
- Month names and abbreviations come from Intl for `en`, `fr`, `de`, `es`, `pt`,
  `it`, `nl`, `sv`, `pl`, `tr`, `ru`, `uk`, `ja`, `zh`, `ko`, `th`, `vi`, `id`,
  `ar`, `hi`. Standalone and day-context forms are recognized, ignoring case and
  Latin accents. Examples: `3 avril 2027`, `April 3, 2027`, `3. März 2027`,
  `3 de abril de 2027`. Input must be a date, not a sentence. Numeric-only month
  names still follow the numeric rules.
- `locale`: a supported BCP 47 tag, such as `en-GB`, `fr-FR`, or `ja-JP`;
  defaults to `en` for labels. If omitted on interpret, `likely` is null unless
  Thai BE input is detected. Invalid or unsupported tags are rejected. UTC is
  always used. Output defaults to Gregorian; use `calendar` on format to select
  another calendar. Locale calendar extensions do not override that parameter.
- `today`: reference ISO date for interpreting two-digit years. Defaults to the
  current UTC date. Set it explicitly for reproducible responses.
- `pivot`: an integer from 1 to 9900, the first year of a 100-year window.
  The default is the reference year minus 50, clamped to the supported bounds.
  With today in 2026, the window is 1976–2075: `76` means 1976 and `75` means
  2075. `centuryInferred` and `yearWindow` report this decision. In JSON, pivot
  must be a number.
- `era`: `auto` (default), `ce` or `be`, on interpret, batch interpret and convert.
  Auto retains CE readings and also tries BE for an explicit year >=2400 with
  Thai digits, an Intl Thai month name, or a locale whose language is `th`.
  BE is preferred as `likely` for that input; without a locale, Thai numeric
  order is learned from Intl. `ce` permits only CE; `be` permits only BE.
  BE input uses CE = BE - 543 with Gregorian month/day validation. Each reading
  has `era` and an `explanation`; its ISO date and label always use Gregorian CE.
  Example: `๓/๔/๒๕๗๐` and `3 เมษายน 2570` retain CE year 2570 and add BE
  readings in CE year 2027. Invalid dates are checked after conversion.
  In explicit BE mode, two-digit years use the CE pivot window shifted by 543
  before conversion: `70` means BE 2570 / CE 2027 with today in 2026.
  `yearWindow` still reports CE bounds. Separated and textual BE years can have
  five digits if the converted CE year remains in 1–9999.
- `calendar`: an exact value from `Intl.supportedValuesOf("calendar")`, default
  `gregory`. Examples include `buddhist`, `japanese`, `islamic-umalqura`, `persian`,
  `hebrew`, `chinese`, `indian` and `ethiopic`. Unknown values return 400 with
  `INVALID_CALENDAR`. `/v1/calendars` lists every runtime-supported value with
  an unambiguous date label in the requested locale. Only output changes; the
  input `date`, response `date`, `style=iso` and `formats.iso` stay Gregorian.
- `style`: `long`, `medium`, `short`, `full`, `unambiguous` (default), `iso`,
  or `all`. Unambiguous uses a short month name and four-digit Gregorian year
  in locale order. Other calendars keep their native Intl year and era, or
  related year fields, instead of substituting the Gregorian year. `all` returns
  every style in the selected calendar, plus Gregorian ISO. Some locales use
  explicit month units instead of alphabetic names.
  Short numeric output can have a two-digit year. `iso` always uses ASCII.
- `from`, `to`: required source/destination locales for convert; required ISO
  dates for diff. Convert only accepts a reading that matches the source
  locale's numeric order and returns destination formatting.
- `pretty`: `1` indents JSON; `0` is compact (default).

Unknown parameters, duplicate query parameters and unknown JSON fields are rejected.

### Reading ambiguity and batch results

`ambiguous` means there is more than one distinct calendar date, even when several
orders share the same date. `likely` matches the locale's numeric order if that
reading is valid, preferring BE when Thai input meets the auto rule. Without a
locale, detected Thai BE input receives a preference using Intl Thai order.
A preference is not proof of the writer's intent.

A batch has 1–500 nonempty strings in `texts`. Shared settings belong in the JSON
body. Malformed batch structure returns a request error; unsupported date syntax
is a per-item error. Recognized numeric syntax with no valid calendar reading
returns `valid: false` and `invalidReadings` instead of throwing.

```sh
curl -X POST "$BASE_URL/v1/interpret?pretty=1" \
  -H 'Content-Type: application/json' \
  -d '{"texts":["03/04/2027","25/03/2027"],"locale":"en-GB","today":"2026-12-11"}'
```

The summary includes `total`, `valid`, `invalid`, `ambiguous`, `consistentOrders`,
and `singleOrder`. In this example, `25/03/2027` makes DMY the only order consistent
with the whole column. Mixed conventions or any invalid item produce an empty
intersection. Textual dates use their actual field order in this calculation.

### Calendar calculations

Dates represent UTC midnight, without time-of-day or time-zone conversion.
`unixTimestamp` is in seconds and can be negative. ISO weeks start on Monday;
`isoWeekYear` can differ from the calendar year near New Year.

Diff reports signed `days` and `businessDays`; `direction` is -1, 0 or 1.
Calendar components describe the earlier-to-later span and are nonnegative.
Add years and months together, clamp the day to the destination month's last day,
then add the remaining days. For example, 2027-01-31 to 2027-02-28 is one month;
2027-01-31 to 2027-03-30 is one month and 30 days. Reverse input keeps those
components and changes the direction and signed totals.

Business days count Monday–Friday in `[earlier, later)`, with the sign of the
interval. Public holidays are not excluded. Locale metadata uses
`Intl.Locale.getWeekInfo()` or `weekInfo`; if neither exists, Monday (1) is the
documented fallback and `weekInfoSource` reports it. Weekday numbering is 1–7
from Monday to Sunday. `separator` is the first date literal; `separators`
contains every literal, including date units and direction marks.

## Errors

```json
{"error":{"code":"INVALID_DATE","message":"29 February does not exist in 2027.","field":"date"}}
```

`field` appears only when relevant. Errors never include stack traces.

| Status | Meaning |
| --- | --- |
| 400 | Missing, malformed, unsupported or unknown input |
| 404 | Unknown route |
| 405 | Unsupported method |
| 413 | Request body exceeds 100 KB |
| 422 | Invalid Gregorian date, unsupported date text, or invalid source reading |

`/v1/validate` returns 200 with `valid: false` for a supplied invalid date.
Interpret returns invalid candidates as data when it can recognize the date
syntax. A batch preserves per-item syntax errors and summarizes invalid items.
An unexpected internal failure returns a generic 500 error.

## Limits & fair use

- Years 1–9999; date text up to 200 characters; locale tags up to 100 characters.
- Batch size 1–500 strings. Maximum body: 102400 bytes (100 KB), including
  streamed requests. Large or malformed requests are rejected before processing.
- No application quota or payment requirement. Hosting provider resource limits apply.
- Deterministic GET responses use `Cache-Control: public, max-age=86400`.
  Interpret and convert without an explicit today, all POST batches, and errors
  use `no-store`. Cache answers in clients and avoid needless repeated requests.
- Locale labels and punctuation can change with runtime ICU/CLDR versions.
  ISO dates and integer calendar arithmetic do not depend on locale data.

## Privacy

No authentication, cookies, tracking, or storage of request data. The application
does not log inputs. No external data service is called. Cloudflare may process
ordinary connection metadata as the hosting provider. Use synthetic date strings
when sharing reports and avoid sending confidential document text.

## Data sources & licenses

Locale field order, labels, month names and week metadata come from
[ECMAScript Intl](https://tc39.es/ecma402/) and the runtime's
[Unicode CLDR](https://cldr.unicode.org/) / ICU data.
See the [Unicode License](https://www.unicode.org/license.txt) and
[ICU license notices](https://github.com/unicode-org/icu/blob/main/LICENSE).
This repository does not bundle locale data files. Calendar arithmetic uses
Gregorian leap-year rules and ISO week conventions. BE input uses the proleptic
543-year offset with Gregorian months and days. Alternative calendar output is
provided entirely by Intl; no calendar conversion tables are bundled. No
country-specific order or month-name tables are maintained here.

## Run locally

Use Node.js 24 or newer.

```sh
npm install
npm run dev
npm test
npm run typecheck
```

`dev` and `deploy` invoke Wrangler 4 through npx. That tool needs network access
on first use; the application has only Hono as a runtime dependency.
Use `http://localhost:8787` as BASE_URL while developing.
The tests call the Hono app directly and do not require a Workers runtime.
For the bounded verification run, use `npx vitest run --maxWorkers=4`.

## Deploy

```sh
npm run deploy
```

Authenticate Wrangler with your Cloudflare account when prompted. The
`wrangler.toml` configuration names the Worker `dateclear`, points to
`src/index.ts`, and needs no bindings or Node compatibility flag. Confirm your
account's workers.dev subdomain and update the base URL in documentation,
OpenAPI and examples if it differs. Check `/v1/health` and the root demo over
HTTPS after deployment.

Examples are available for [browsers](examples/browser.html),
[Node.js](examples/node.mjs), [Python](examples/python.py), and
[Google Sheets](examples/google-sheets.md). Node and Python examples accept a
`DATECLEAR_URL` environment variable for local testing.

For a public-apis submission, use category **Calendar**, Auth **No**, HTTPS
**Yes**, CORS **Yes**, after verifying the deployed endpoint. Suggested description:

> Detect ambiguous numeric dates, list every reading and rewrite them unambiguously in any locale

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Calendar and locale changes need focused
tests, including ambiguous and invalid cases. Report issues with synthetic input.

## License

[MIT](LICENSE). Copyright (c) 2026 nuttakulsv.
