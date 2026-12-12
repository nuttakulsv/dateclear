# Google Sheets

Format the input cells as **Plain text before pasting dates**. Otherwise Sheets
may swap the day and month before the API sees the original string.

`IMPORTDATA` reads CSV and TSV. This API returns JSON, so use the built-in
Apps Script editor to read its response.

1. Open **Extensions → Apps Script**.
2. Paste this function, save it, and return to the sheet.
3. Put date strings in A2:A20.
4. Enter `=DATECLEAR_COLUMN(A2:A20,"en-GB","2026-12-11")` in B2.
   Some sheet locales use semicolons instead of commas between arguments.
5. Leave three output columns empty. They show possible ISO dates, ambiguity,
   and orders consistent across the whole column.

```javascript
/**
 * Interpret a column of date strings. Keep the reference date as YYYY-MM-DD text.
 * @customfunction
 */
function DATECLEAR_COLUMN(values, locale, today) {
  const texts = values.map(row => String(row[0]));
  if (texts.length > 500) throw new Error('Use at most 500 rows at a time.');
  const response = UrlFetchApp.fetch(
    'https://dateclear.nuttakulsv.workers.dev/v1/interpret',
    {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({ texts, locale: String(locale || 'en'), today: String(today) }),
      muteHttpExceptions: true
    }
  );
  const data = JSON.parse(response.getContentText());
  if (response.getResponseCode() !== 200) throw new Error(data.error.message);
  return data.results.map(item => {
    if (item.error) return [item.error.message, 'INVALID', ''];
    return [
      [...new Set(item.readings.map(reading => reading.date))].join(' | '),
      item.ambiguous ? 'AMBIGUOUS' : item.valid ? 'CLEAR' : 'INVALID',
      data.summary.consistentOrders.join(', ')
    ];
  });
}
```

Use a range without empty cells. Do not send confidential labels or documents.
A row with `25/03/2027` can establish DMY consistency for the column; a column
containing only `03/04/2027` remains ambiguous. A shared order is evidence of
consistency, not proof of intent. Confirm the order with the document's author
before importing important records.
