# Changelog

## Unreleased

### Docs

- Added README illustrations of a parcel with an ambiguous delivery date,
  batch conversion of a spreadsheet column, and calendar and weekend differences.
- Updated the batch request to match the illustrated spreadsheet example.

## 1.4.0

### Added

- The column tool handles 2,000 rows in sequential groups with progress,
  Retry-After handling, order checks across groups and row-specific conflicts.
  CSV and TSV downloads and clipboard exports preserve blank rows, guard
  formula prefixes and offer an optional UTF-8 BOM and source/status columns.
- POST interpret accepts up to 100 rows and supports `?compact=1`.
  Month and weekday dictionaries are compiled from Intl per language.
  Benchmarks cover full and compact requests, mixed scripts and holidays.
- Add and diff support regional or explicit `weekend` values and up to 100
  supplied `holidays`. Results report `weekend` and `holidays_applied`.
- Public reference responses include strong ETags, conditional GET and
  stale-while-revalidate. OpenAPI includes tags, shared error components,
  conditional headers and refreshed examples. Tests check every route and reference.
- The page links errors to controls, announces progress, isolates mixed scripts,
  sets result direction by locale and improves keyboard access and narrow layouts.
  README includes quick curl and fetch calls, status, import and limits guidance.

### Changed

- Business days default to the requested locale’s regional weekend. Pass
  `weekend=6,7` to retain the previous Saturday and Sunday rule. Without
  a locale the default is unchanged.
- Valid unsupported locale tags now fall back through parent tags to English.
  Check `locale` and `locale_requested` to detect fallback. Conversion reports
  source changes in `from_requested`. Malformed tags still return 400.
- Every error includes nullable `field` and `pointer` plus `docs`. Handle null
  instead of relying on an absent field. Use `/texts/N` pointers for row errors.
  POST requests with the wrong media type now return 415. Send application/json.
  Malformed ISO parameters return 400. Invalid calendar dates and out-of-range
  pivots, offsets and amounts return 422. Existing code names remain available.
- Calendar listings are publicly cacheable. Use format for private date
  calculations. Time-zone listings use minute snapshots. Use now for an
  exact current instant. Reuse saved public responses on HTTP 304.

## 1.3.0

### Fixed

- Automatic input detection now reserves YYYY-MM-DD for strict Gregorian ISO.
  Set `input_format=numeric` to retain alternate orders or `iso` to require ISO.
  A named month between two two-digit fields allows both year positions.
- Month names shared by several languages respect the supplied language.
  Conversion rejects unresolved month collisions.
- **Batch migration from 1.2.0**. Use `normalized_iso` for the ISO column.
  `normalized` again contains digit-normalized text. `normalizedInput` remains
  available. Check `resolution` and `requires_confirmation`. Inferred centuries,
  competing eras and conflicting column orders leave the ISO cell blank.
- Health, POST, date inputs, time-dependent results and errors use no-store.
  Unexpected errors return generic 500 JSON with CORS.
- Sharing requires confirmation. Private values stay out of the address bar.
  Old links open for review. CSV copies only ISO values. The Sheets example
  preserves blank rows.
- Interpret and convert accept up to 96 UTF-16 code units per text. Split
  columns into groups of at most 24 and confirm the order across groups.
  Larger batches return 422 WORK_LIMIT_EXCEEDED. Time-zone clients should
  follow `next_offset` until null for languages outside the catalog.
- Corrected the privacy statement and synchronized examples, errors and limits.

### Added

- In-process request benchmarks, versioned time-zone translations, hashed page
  security policy, browser security headers and a deprecation policy.

## 1.2.0

- Added ISO date-times, week and ordinal dates, RFC and HTTP dates, Unix
  timestamps, spreadsheet serials and Japanese and ROC eras. Each reading
  reports its matching rule.
- Expanded month and weekday recognition to the curated locale catalog.
  Added numbering-system selection and localized time-zone information.
- Added `/v1/locales`, `/v1/now`, `/v1/timezones` and `/v1/add`.
- Added normalized ISO columns, CSV rows and RFC, Excel and Unix exports.
- Rebuilt the documentation with five shareable tools, worldwide examples
  and a server-rendered reference drawn from OpenAPI.

## 1.1.0

- Rate limiting: 120 requests per minute per IP address in each Cloudflare location, with 429 responses and Retry-After. Health checks and preflight requests are exempt; missing or failing limiter bindings allow requests.
- CE and Buddhist Era interpretation with explicit overrides and Thai auto detection.
- Intl calendar formatting and a calendar discovery endpoint.
- Era and calendar documentation, live demos and regression coverage.

## 1.0.0 — 2026-12-12

- Numeric date interpretation with all four field orders and explicit century inference.
- Unicode digits and full or abbreviated month names from 20 locale families.
- Gregorian locale formatting, conversion and date validation.
- Locale order and week metadata, ISO week information and UTC timestamps.
- Calendar differences and Monday–Friday business-day counts.
- Spreadsheet batch interpretation with shared-order detection.
- Accessible documentation, a live demo, OpenAPI reference and usage examples.
