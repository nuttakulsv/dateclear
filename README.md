# DateClear

Detect ambiguous numeric dates, list every reading, and rewrite dates clearly in any locale.

[**Live demo & docs**][live] · [OpenAPI][spec] · [Changelog](CHANGELOG.md) · [License](LICENSE)

[![CI](https://github.com/nuttakulsv/dateclear/actions/workflows/ci.yml/badge.svg)](https://github.com/nuttakulsv/dateclear/actions/workflows/ci.yml)
[![License MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

![A parcel label reads 03/04/2027. DateClear returns both dates and suggests Saturday, 3 April 2027 for en-GB.](docs/images/hero.svg)

[Why](#why) · [Quick start](#quick-start) · [Endpoints](#endpoint-reference) ·
[Versioning](#versioning-and-deprecation) · [Parameters](#parameters) · [Errors](#errors) · [Limits](#limits--fair-use) ·
[Privacy](#privacy) · [Local setup](#run-locally) · [Deploy](#deploy)

[live]: https://dateclear.nuttakul-sv.workers.dev/
[spec]: https://dateclear.nuttakul-sv.workers.dev/openapi.json

Base URL (set once for the examples):

```sh
export BASE_URL="https://dateclear.nuttakul-sv.workers.dev"
```

Repository: [nuttakulsv/dateclear](https://github.com/nuttakulsv/dateclear).
Use the Base URL above for the hosted API.

## Quick start

No account or key is required. Run this command after setting the Base URL.

```sh
curl -sS "$BASE_URL/v1/interpret?text=03%2F04%2F2027&locale=en-GB&today=2026-12-11"
```

In Node.js 24, use the same environment variable.

```js
const response = await fetch(process.env.BASE_URL + '/v1/interpret?text=03%2F04%2F2027&locale=en-GB&today=2026-12-11')
if (!response.ok) throw new Error('HTTP ' + response.status)
console.log((await response.json()).readings)
```

**Status** · `GET /v1/health` reports the running version and status.
Import into Postman or Insomnia from [`/openapi.json`][spec].
See the [versioning policy](#versioning-and-deprecation) for migration and deprecation notices.

## Why

A ticket marked 03/04/2027 can mean 3 April or 4 March. People reading foreign
documents and importing spreadsheets need to see both meanings before choosing
an order. DateClear keeps those alternatives visible and provides clear date labels.

## Examples

Responses below were captured from the application
and are checked by the test suite.

Show both meanings of a date.

```sh
curl "$BASE_URL/v1/interpret?text=03%2F04%2F2027&locale=en-GB&today=2026-12-11"
```

```json
{
  "text": "03/04/2027",
  "normalized": "03/04/2027",
  "rule": "NUMERIC_DATE",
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
  "confidence": "Ambiguous: more than one calendar date is valid. A locale preference is not proof of the intended date.",
  "locale": "en-GB"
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
  "locale": "en",
  "from": "2026-12-11",
  "to": "2027-04-03",
  "days": 113,
  "direction": 1,
  "calendar": {
    "years": 0,
    "months": 3,
    "days": 23
  },
  "weekend": [
    6,
    7
  ],
  "holidays_applied": 0,
  "businessDays": 81,
  "rule": "Calendar components run from the earlier date to the later date. Add years and months together, clamp to the last day of that month, then add days. Business days exclude weekends and supplied holidays in [earlier, later) and follow the direction of the difference."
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

Add one business day after a month-end adjustment. Use a Hindi label with
Devanagari digits for an invoice due in India.

```sh
curl "$BASE_URL/v1/add?date=2027-01-31&months=1&business_days=1&locale=hi-IN&numbering_system=deva"
```

```json
{
  "from": "2027-01-31",
  "date": "2027-03-01",
  "months": 1,
  "days": 0,
  "businessDays": 1,
  "locale": "hi-IN-u-nu-deva",
  "locale_requested": "hi-IN",
  "weekend": [
    7
  ],
  "holidays_applied": 0,
  "formatted": "१ मार्च २०२७",
  "rule": "Add months with month-end clamping, then calendar days, then business days. Skip the starting day, weekends and supplied holidays."
}
```

A Japanese receipt in JPY and a statement in EUR may show the same day in
different calendars. Read the era on the receipt before comparing the dates.
DateClear only processes the date fields.

```sh
curl "$BASE_URL/v1/interpret?text=R9.4.3&locale=ja-JP&today=2026-12-11"
```

```json
{
  "text": "R9.4.3",
  "normalized": "R9.4.3",
  "rule": "JAPANESE_ERA",
  "valid": true,
  "ambiguous": false,
  "readings": [
    {
      "order": "YMD",
      "era": "JAPANESE",
      "date": "2027-04-03",
      "weekday": "土曜日",
      "label": "2027年4月3日土曜日",
      "centuryInferred": false,
      "explanation": "Intl identifies 令和 year 9 as Gregorian 2027-04-03 and verifies the era transition."
    }
  ],
  "invalidReadings": [],
  "likely": {
    "order": "YMD",
    "era": "JAPANESE",
    "date": "2027-04-03",
    "weekday": "土曜日",
    "label": "2027年4月3日土曜日",
    "centuryInferred": false,
    "explanation": "Intl identifies 令和 year 9 as Gregorian 2027-04-03 and verifies the era transition."
  },
  "confidence": "Unambiguous: an explicit date syntax identifies one calendar date.",
  "locale": "ja-JP"
}
```

## Endpoint reference

All data endpoints return JSON. GET parameters are in the query string.
See [the complete OpenAPI document][spec] for response schemas and examples.
The root page includes five tools for reading, cleaning, writing, comparing
and adding dates. Select a preset, inspect the result, then copy the exact curl
request or JSON. Use **Share dates** to review the warning and copy a link containing the form values. Anyone who has the link can read it.

| Method | Path | Inputs | Result |
| --- | --- | --- | --- |
| GET | `/v1/interpret` | One of `text`, `unix`, `excel` and optional reading settings below | Every reading, rejected orders, ambiguity and locale preference |
| POST | `/v1/interpret` | JSON `texts`, shared reading settings, optional query `compact=1` | Readings, normalized ISO values, CSV rows and column order |
| GET | `/v1/format` | `date`, optional `locale`, `style`, `calendar` | Locale date string, or every style |
| GET | `/v1/convert` | `from`, `to`, one of `text`, `unix`, `excel` and reading settings | Source reading with numeric and clear destination labels |
| GET | `/v1/calendars` | `date`, optional `locale` | A formatted date for every supported Intl calendar |
| GET | `/v1/locales` | Optional `locale` | Curated tags, native, English and localized names, numbering systems and samples |
| GET | `/v1/now` | Optional `tz`, `locale` | Local date, time, UTC offset, instant and clear label |
| GET | `/v1/timezones` | Optional `locale`, `offset` | IANA zones by region, localized names and current offsets |
| GET | `/v1/add` | `date`, optional `months`, `days`, `business_days`, `locale`, `weekend`, `holidays` | ISO date, localized label and applied work calendar |
| GET | `/v1/locale` | Optional `locale` | Numeric order, separators, example and week metadata |
| GET | `/v1/info` | `date`, optional `locale` | Weekday, ISO week, day of year, quarter, leap year, month length, Unix seconds |
| GET | `/v1/diff` | ISO `from` and `to`, optional `locale`, `weekend`, `holidays` | Signed days and business days; calendar components and direction |
| GET | `/v1/validate` | `date` text | `valid` and a precise reason if invalid |
| GET | `/v1/health` | None | `status: "ok"`, `version: "1.4.0"` |
| GET | `/` | None | Accessible HTML documentation and live demo |
| GET | `/openapi.json` | None | OpenAPI 3.1 document |
| GET | `/llms.txt` | None | Plain-text endpoint summary |

Every path supports OPTIONS preflight. CORS allows every origin, GET and POST,
and the Content-Type and If-None-Match headers. Unsupported methods return 405 with an Allow header.

## Parameters

- `date`: ASCII `YYYY-MM-DD`, proleptic Gregorian years `0001`–`9999`.
- `input_format` applies to interpret, batch interpret and convert. The default
  `auto` reserves `YYYY-MM-DD` for Gregorian ISO dates. It reads `2027-04-03`
  as 3 April only and rejects `2027-13-04` with 422. Use `iso` to require
  precisely that shape. Use `numeric` to consider other numeric orders, including
  YDM. Use `auto` for names, era labels, date-times, week dates, serials and timestamps.
- `text` accepts up to 96 UTF-16 code units. Numeric separators are `/`, `-`, `.`,
  or spaces; use one separator kind per date. Exactly six or eight compact digits
  are accepted. Eight digits consider both a four-digit year first and last;
  six digits use a two-digit year. Outside strict ISO the numeric parser checks DMY, MDY, YMD and YDM.
- Unicode decimal digits include Arabic-Indic, Persian, Devanagari, Thai and
  full-width forms. Japanese `2027年4月3日` and Korean `2027년 4월 3일` are accepted.
- Month and weekday names come from Intl for every tag in `/v1/locales`.
  The parser recognizes standalone and contextual forms, including abbreviations,
  genitive forms and common Latin accent variations. A weekday must agree with
  the calendar date. Pass the source locale to resolve month names shared by several
  languages. For example, `3 listopad 2027` is 3 November in Polish and
  3 October in Croatian. Without language evidence both readings remain.
  In `27 Apr 03`, either end can represent the year. Try `samedi 3 avril 2027` or `3 kwietnia 2027`.
- Read and convert accept one of `text`, `unix` and `excel`. Batch rows use
  strings, including the explicit prefixes `unix=` and `excel=`. Each successful
  interpretation reports a `rule`.
- ISO date-times retain the written date, including across a UTC date boundary.
  Both `2027-04-03T12:30Z` and `20270403T1230Z` work. Time and offset are separate. An offset also gives a UTC `instant` at
  millisecond precision. Encode a plus sign as `%2B`. Use hours 00–23 and
  seconds 00–59. ISO week dates such as `2027-W13-6` and ordinal dates such
  as `2027-093` both give 3 April 2027.
- Internet dates accept English month abbreviations, numeric offsets, GMT or
  UTC. HTTP dates also accept the older RFC 850 and asctime layouts.
- Japanese era dates include `令和9年4月3日`, `R9.4.3` and `H31.4.30`.
  Intl checks the era boundary. ROC dates include `民國116年4月3日`.
  Explicit date formats identify their own calendar convention.
- `unix=1806710400` means seconds since the Unix epoch. Exactly 13 digits
  mean milliseconds. Bare 10- or 13-digit numbers in text require
  `allow_timestamp=1`. The default is 0. Use a boolean in a JSON batch.
- `excel=46480` gives 3 April 2027. The default `excel_system=1900` maps
  serials 59 and 61 to 28 February and 1 March 1900. Serial 60, including
  fractional values on that day, returns 422 because 29 February did not exist.
  Modern Sheets dates agree from serial 61. Earlier Sheets dates have a
  different epoch. In `excel_system=1904`, zero is 1 January 1904.
  Up to eight decimal places represent the time, rounded to milliseconds.
- `/v1/timezones` returns all zones in one response for catalog languages.
  Other languages use pages of 24. If `next_offset` is a number, request
  `offset` equal to that value with the same locale. Stop when it is null.
  Offsets are evaluated at each response's `instant`.
- `tz` accepts UTC or an IANA zone such as `Europe/Paris`. It selects the
  local date for `/v1/now` and the default `today` on interpret and convert.
  An explicit `today` takes precedence. Time-zone offsets include seasonal changes.
- `numbering_system` overrides the locale's digit system on localized endpoints.
  For example, use `hi-IN-u-nu-deva` or `locale=hi-IN&numbering_system=deva`.
  Machine fields such as ISO dates and UTC offsets stay in ASCII.
- `locale`: a BCP 47 tag, such as `en-GB`, `fr-FR`, or `ja-JP`;
  defaults to `en` for labels. Without it, numeric and named-month readings
  have no preference unless Thai BE input is detected. Explicit formats have
  a single reading. Malformed tags return 400. Unsupported tags fall back to
  the nearest supported parent, then English. For example, `sr-Latn-XX`
  can fall back to `sr-Latn`, then `sr`, then `en`. The result reports `locale`
  and, if different, `locale_requested`. On convert these describe the destination.
  Check `from` and `from_requested` for source fallback.
  Output defaults to Gregorian. Use `calendar` on format to select
  another calendar. Locale calendar extensions do not override that parameter.
- `today`: reference ISO date for interpreting two-digit years. Defaults to the
  current date in `tz` (UTC by default). Set it explicitly for reproducible responses.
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
  `rfc2822`, `excel`, `unix`, or `all`. Unambiguous uses a short month name and four-digit Gregorian year
  in locale order. Other calendars keep their native Intl year and era, or
  related year fields, instead of substituting the Gregorian year. `all` returns
  all localized styles, Gregorian ISO, RFC 2822 at UTC midnight, the Excel 1900
  serial and Unix seconds. Serial and Unix outputs are numbers. Some locales use
  explicit month units instead of alphabetic names.
  Short numeric output can have a two-digit year. `iso` always uses ASCII.
- `from`, `to`: required source/destination locales for convert; required ISO
  dates for diff. Convert checks the source order for numeric and named-month
  input. Explicit formats such as week dates have their own convention.
- `pretty`: `1` indents JSON; `0` is compact (default).

Unknown parameters, duplicate query parameters and unknown JSON fields are rejected.

### Reading ambiguity and batch results

`ambiguous` means there is more than one distinct calendar date, even when several
orders share the same date. `likely` matches the locale's numeric order if that
reading is valid, preferring BE when Thai input meets the auto rule. Without a
locale, detected Thai BE input receives a preference using Intl Thai order.
A preference is not proof of the writer's intent.

![The row 25/03/2027 identifies day-first order, so the batch API converts 03/04/2027 to 2027-04-03.](docs/images/how-it-works.svg)

A batch has 1–100 nonempty strings in `texts`. Shared settings belong in the JSON
body. Malformed batch structure returns a request error; unsupported date syntax
is a per-item error. Recognized numeric syntax with no valid calendar reading
returns `valid: false` and `invalidReadings` instead of throwing.

```sh
curl -X POST "$BASE_URL/v1/interpret?compact=1" \
  -H 'Content-Type: application/json' \
  -d '{"texts":["03/04/2027","25/03/2027","04/05/2027"]}'
```

The summary includes `total`, `valid`, `invalid`, `ambiguous`, `consistentOrders`,
and `singleOrder`. In this example, `25/03/2027` makes DMY the only order consistent
with the whole column. Mixed conventions or any invalid item produce an empty
intersection. Textual dates use their actual field order in this calculation.

**Migration from 1.2.0**. The 1.2.0 batch response used `normalized` for an
ISO result. It now has its original meaning, the input with decimal digits
normalized to ASCII. `normalizedInput` remains an alias. Use `normalized_iso`
for import and check `requires_confirmation` before writing any value.

| `resolution` | Import decision |
| --- | --- |
| `explicit_format` | A marked input such as an ISO date or an explicit serial identifies a date |
| `unambiguous` | Every valid reading has the same date |
| `column_order` | One shared order supported by full years leaves exactly one date |
| `invalid`, `ambiguous`, `conflicting_orders`, `inferred_century` | Review the source. `normalized_iso` is null and `requires_confirmation` is true |

A locale preference alone never authorizes a spreadsheet conversion.
Two-digit years cannot establish an order. Explicit dates resolve independently.
Check the source order across chunks before combining results. The API's `csv`
array contains raw input, ISO or an empty string, and status. Treat raw input as
untrusted text.

Use `POST /v1/interpret?compact=1` to omit labels, explanations, normalized
input copies and the raw CSV array. Each row keeps `text`, `normalized_iso`,
`resolution`, `requires_confirmation` and either its rule and order/date
readings or an error. The summary is identical to the full response.
Omit `compact` or use `compact=0` for full results.

The **Fix a column** tool accepts up to 2,000 rows. It sends up to 100 nonblank
rows at a time, waits on `Retry-After` and checks the order across all groups.
A later row can resolve an earlier one. Conflicting evidence stops the import
and shows the original row numbers. Blank rows stay in place. The tool can
copy or download CSV or TSV with a header. ISO-only export is the default.
You can include source text and status or add a UTF-8 BOM for Excel.
Exported cells starting with `=`, `+`, `-`, `@`, tab or carriage return
receive a leading apostrophe before quoting.

### Calendar calculations

![3 April 2027 in Thai Buddhist, Japanese, Persian and Umm al-Qura calendars. In Saudi Arabia, one business day after Thursday is Sunday.](docs/images/worldwide.svg)

Date arithmetic uses UTC midnight. On `/v1/add`, add signed months first
(clamp to the end of the destination month), then calendar days, then
`business_days`. The latter counts working days after the starting date
or before it for a negative value. Zero leaves the date unchanged. Missing or
empty amounts default to zero. Maximum magnitudes are 120,000 months and
3,660,000 calendar or business days. Results must stay in years 1–9999.
`unixTimestamp` is in seconds and can be negative. ISO weeks start on Monday;
`isoWeekYear` can differ from the calendar year near New Year.

Diff reports signed `days` and `businessDays`; `direction` is -1, 0 or 1.
Calendar components describe the earlier-to-later span and are nonnegative.
Add years and months together, clamp the day to the destination month's last day,
then add the remaining days. For example, 2027-01-31 to 2027-02-28 is one month;
2027-01-31 to 2027-03-30 is one month and 30 days. Reverse input keeps those
components and changes the direction and signed totals.

Business days count working dates in `[earlier, later)` with the sign of the interval.
Both endpoints use the requested locale’s region for the weekend. Without a
locale the weekend is Saturday and Sunday. Set `weekend=6,7` to keep that
rule in every region. Other choices include a region (`SA`, `IN`, `US`),
explicit days (`fri,sat`, `fri-sat`, `5,6`, `sun`), `none` or `locale`.
At least one day must remain a working day. The response reports `weekend`
as ISO weekday numbers from 1 (Monday) through 7 (Sunday).

Supply holidays explicitly, for example `holidays=2027-04-04,2027-04-05`.
There is no built-in holiday schedule. `holidays_applied` counts distinct
working dates skipped during business-day addition or excluded from the
difference. Dates on weekends, outside the interval or repeated do not add
to the count. For example, add one working day in Saudi Arabia.

```sh
curl "$BASE_URL/v1/add?date=2027-04-01&business_days=1&locale=ar-SA&holidays=2027-04-04,2027-04-05"
```

```json
{
  "from": "2027-04-01",
  "date": "2027-04-06",
  "months": 0,
  "days": 0,
  "businessDays": 1,
  "locale": "ar-SA",
  "weekend": [
    5,
    6
  ],
  "holidays_applied": 2,
  "formatted": "٦ أبريل ٢٠٢٧",
  "rule": "Add months with month-end clamping, then calendar days, then business days. Skip the starting day, weekends and supplied holidays."
}
```

Locale metadata uses
`Intl.Locale.getWeekInfo()` or `weekInfo`; if neither exists, Monday (1) is the
documented fallback and `weekInfoSource` reports it. Weekday numbering is 1–7
from Monday to Sunday. `separator` is the first date literal; `separators`
contains every literal, including date units and direction marks.

## Errors

```json
{"error":{"code":"INVALID_DATE","message":"29 February does not exist in 2027.","field":"date","pointer":"date","docs":"https://dateclear.nuttakul-sv.workers.dev/#errors"}}
```

Every error includes all five keys. `pointer` is a query parameter name or
a JSON Pointer such as `/texts/3` for the fourth item of a POST body.
`field` and `pointer` are null when no input location applies. The `docs`
link opens the error reference. Errors never include stack traces.

| Status | Meaning |
| --- | --- |
| 400 | Missing, malformed, unsupported or unknown input |
| 404 | Unknown route |
| 405 | Unsupported method |
| 413 | Request body exceeds 100 KB |
| 415 | POST content type must be `application/json` |
| 422 | Invalid Gregorian date, unsupported date text, ambiguous source, or work limit exceeded |
| 500 | Unexpected internal failure. Retry later. |
| 429 | Rate limit exceeded; wait for the 60-second Retry-After interval |

`/v1/validate` returns 200 with `valid: false` for a supplied invalid date.
Interpret returns invalid candidates as data when it can recognize the date
syntax. A batch preserves per-item syntax errors and summarizes invalid items.
An unexpected internal failure returns a generic 500 error.

## Limits & fair use

| Limit | Value |
| --- | --- |
| Gregorian years | 1–9999 |
| Date text | 96 UTF-16 code units for interpret and convert, 200 for validate |
| Locale tag | 100 characters |
| API batch | 1–100 nonempty strings |
| Column tool | 2,000 rows including blanks |
| Holidays | Up to 100 comma-separated ISO dates |
| Request body | 102400 bytes (100 KB), including streamed bodies |
| Requests | 120 per minute per IP address per Cloudflare location |

Split oversized batches after a 422 `WORK_LIMIT_EXCEEDED` response.

- 120 requests per minute per IP address, counted separately in each Cloudflare location; over the limit you get 429 with Retry-After.
  Retry-After is 60 seconds. Limited responses use `Cache-Control: no-store`.
  This applies to every `/v1/*` request except `GET /v1/health` and OPTIONS
  preflight. Limits are shared across endpoints and batch requests count once.
  Missing or failing limiter bindings allow requests to continue.
- No payment requirement. Hosting provider resource limits apply, including the
  free plan account limit of 100,000 requests per day. The limiter runs inside
  the Worker; even rejected requests reach it. This is not an account-wide
  daily request cap.
- Health, errors, POST, date calculations, current time and legacy page URLs
  with query parameters use `Cache-Control: no-store`. Public responses include
  strong ETags. Send `If-None-Match` to receive an empty 304 when unchanged.
  Locale and calendar catalogs allow one hour of public caching. Documentation,
  OpenAPI and the plain-text summary allow five minutes. Both use 60 seconds
  of stale-while-revalidate. Zone snapshots refresh on the minute and allow
  one second of stale-while-revalidate. Avoid sensitive dates in calendar URLs.
- Locale labels and punctuation can change with runtime ICU/CLDR versions.
  ISO dates and Gregorian calendar arithmetic are independent of locale data. Regional weekends follow week metadata.

## Privacy

No authentication, cookies or tracking. The application processes requests in memory. It does not write submitted data or IP addresses to an application database or application logs. Your IP address is used for short-lived rate limiting. Cloudflare, our infrastructure provider, may process network and request metadata under its own privacy and security policies. Avoid including sensitive information in URLs.

The page keeps dates out of the address bar during use. **Share dates** asks
before copying an unencrypted URL fragment with all form values. Links longer
than 8,192 characters are refused. Opening a link fills the form for review
and removes shared state from the address bar. Anyone with the link can read it.
It may remain in history. Submitting a single date sends it in a GET URL.
Columns use a POST body. Use synthetic dates in reports.

## Data sources & licenses

For spreadsheet serials see [Microsoft’s explanation of the 1900 leap day](https://learn.microsoft.com/en-us/troubleshoot/microsoft-365-apps/excel/wrongly-assumes-1900-is-leap-year).
Internet dates follow the common layouts in [RFC 2822](https://www.rfc-editor.org/rfc/rfc2822.html#section-3.3)
and [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html#name-date-time-formats).

Locale field order, date names, time zones, eras and week metadata come from
[ECMAScript Intl](https://tc39.es/ecma402/) and the runtime's
[Unicode CLDR](https://cldr.unicode.org/) / ICU data.
See the [Unicode License](https://www.unicode.org/license.txt) and
[ICU license notices](https://github.com/unicode-org/icu/blob/main/LICENSE).
The month and weekday dictionaries and date layouts in `src/date-names.json`
are precomputed per language with Intl. The file records the ICU and CLDR
versions. Refresh it with `node scripts/build-names.ts` after changing the
catalog. Weekend presets use Intl week metadata with a
[CLDR weekData](https://raw.githubusercontent.com/unicode-org/cldr/main/common/supplemental/supplementalData.xml)
fallback. Calendar arithmetic uses
Gregorian leap-year rules and ISO week conventions. BE input uses the proleptic
543-year offset with Gregorian months and days. Alternative calendar output is
provided entirely by Intl; no calendar conversion tables are bundled.

Historical dates use Gregorian rules even before local adoption. Calendar
labels from Intl can differ from local civil or religious announcements.
Confirm ambiguous dates with the issuer before relying on travel documents,
contracts or payment deadlines.

Time-zone translations in `src/zone-names.json` are generic names from Intl.
The file records the sample instant and ICU, CLDR and time-zone data versions.
Refresh it with `node scripts/build-zone-names.mjs` when updating Node.
Only names are bundled. Live offsets come from the runtime.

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
Run `node scripts/capture-examples.mjs` to refresh the README and OpenAPI
examples from local responses. Time-dependent examples are snapshots.
The tests call the Hono app directly and do not require a Workers runtime.
The illustration test uses Python 3’s standard XML parser. No Python packages are needed.
For the bounded verification run, use `npx vitest run --maxWorkers=4`.

### Release checks

Run `node scripts/bench.mjs` with Node 24 to time each operation in-process.
It reports first, mean, p95, p99 and maximum thread CPU, elapsed time, response
size, cold import, heap and process memory. It covers 100 distinct rows in full and compact
mode, plus rejected 500-row requests. The default is 100 rounds per workload.
Use `BENCH_ROUNDS` to change the sample size. Target about 6 ms p99 locally.
Node process RSS includes the runtime. Verify isolate memory and CPU against
the [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)
using staging metrics before release.

## Deploy

```sh
npm run deploy
```

Authenticate Wrangler with your Cloudflare account when prompted. The
`wrangler.toml` configuration names the Worker `dateclear`, points to
`src/index.ts`, and configures the `RATE_LIMITER` binding with namespace `"1104"`
and a limit of 120 requests per 60 seconds. No Node compatibility flag is needed.
Confirm your account's workers.dev subdomain and update the base URL in documentation,
OpenAPI and examples if it differs. Check `/v1/health` and the root demo over
HTTPS after deployment.

Examples are available for [browsers](examples/browser.html),
[Node.js](examples/node.mjs), [Python](examples/python.py), and
[Google Sheets](examples/google-sheets.md). Node and Python examples accept a
`DATECLEAR_URL` environment variable for local testing.

For a public-apis submission, use category **Calendar**, Auth **No**, HTTPS
**Yes**, CORS **Yes**, after verifying the deployed endpoint. Suggested description:

> Detect ambiguous numeric dates, list every reading and rewrite them unambiguously in any locale

## Versioning and deprecation

`/v1` can gain optional fields and backward-compatible features. Ignore unknown
response fields. Breaking contracts use `/v2`. Corrections to field meanings
or calculation rules include a migration note in the [changelog](CHANGELOG.md).
API releases and the ICU, CLDR and time-zone data versions are tracked separately.

Endpoint retirement will be announced at least 90 days in advance in the
changelog and through `Deprecation`, `Sunset` and a migration `Link` header.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Calendar and locale changes need focused
tests, including ambiguous and invalid cases. Report issues with synthetic input.

## License

[MIT](LICENSE). Copyright (c) 2026 nuttakulsv.
