const base = process.env.DATECLEAR_URL ?? 'https://dateclear.nuttakul-sv.workers.dev';
const query = new URLSearchParams({ text: '03/04/2027', locale: 'en-GB', today: '2026-12-11' });
const response = await fetch(`${base}/v1/interpret?${query}`, { signal: AbortSignal.timeout(15000) });
if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('HTTP ' + response.status);
const result = await response.json();
if (!response.ok) throw new Error(result.error.message);
console.log(result.ambiguous ? 'Multiple dates are possible:' : 'Date readings:');
for (const reading of result.readings) console.log(`${reading.order}: ${reading.date} — ${reading.label}`);
console.log(JSON.stringify(result, null, 2));
