import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import app from '../src/index.ts';
import type { Interpretation } from '../src/lib/interpret.ts';

const base = 'https://dateclear.nuttakul-sv.workers.dev';
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
const images = [...readme.matchAll(/!\[([^\]]*)\]\((docs\/images\/[^)]+\.svg)\)/g)];

// Node has no DOMParser. Use the standard library XML parser, including namespace checks.
function inspect(path: string): Record<string, string[]> {
  const input = readFileSync(new URL('../' + path, import.meta.url), 'utf8');
  expect(new TextEncoder().encode(input).length).toBeLessThan(60_000);
  expect(input).not.toMatch(/<!DOCTYPE|@import|url\s*\(/i);
  const xml = `
import json, sys, xml.etree.ElementTree as ET
root = ET.fromstring(sys.stdin.buffer.read())
svg = '{http://www.w3.org/2000/svg}'
assert root.tag == svg + 'svg' and root.get('role') == 'img'
ids = {e.get('id'): e for e in root.iter() if e.get('id')}
labels = root.get('aria-labelledby', '').split()
for name in ['title', 'desc']:
    assert any(ids[key].tag == svg + name and ids[key].text.strip() for key in labels)
for e in root.iter():
    assert e.tag.split('}')[-1].lower() not in ('script', 'foreignobject', 'metadata', 'filter')
    for key, value in e.attrib.items():
        assert key.split('}')[-1].lower() != 'href' or value.startswith('#')
print(json.dumps({key: [''.join(t.itertext()) for t in e.iter(svg+'text')] for key,e in ids.items()}))
`;
  return JSON.parse(execFileSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', xml], { input, encoding: 'utf8' }));
}

const art = new Map(images.map(([, alt, path]) => [path, { alt, text: inspect(path) }]));

it('embeds three accessible, self-contained SVGs', () => {
  expect([...art.keys()]).toEqual(['docs/images/hero.svg', 'docs/images/how-it-works.svg', 'docs/images/worldwide.svg']);
  for (const { alt } of art.values()) expect(alt.trim().length).toBeGreaterThan(30);
});

async function request<T>(url: string, body?: string): Promise<T> {
  expect(new URL(url).origin).toBe(base);
  const response = await app.request(url, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body } : {});
  expect(response.status).toBe(200);
  return response.json() as Promise<T>;
}

it('matches the parcel, both date readings and the selected response fields', async () => {
  const text = art.get('docs/images/hero.svg')!.text;
  const result = await request<Interpretation & { locale: string }>(text['request-url'].join(''));
  expect(text['parcel-date']).toEqual([result.text]);
  expect(JSON.parse(text['response-json'].join(''))).toEqual({
    ambiguous: result.ambiguous,
    readings: result.readings.map(({ order, date }) => ({ order, date })),
    likely: { order: result.likely?.order },
    locale: result.locale,
  });
  expect(text['likely-label']).toEqual([result.likely?.label]);
  for (const [id, locale, index] of [['british', 'en-GB', 0], ['american', 'en-US', 1]] as const) {
    const url = base + '/v1/format?date=' + result.readings[index].date + '&locale=' + locale + '&style=long';
    expect(text[id]).toEqual([(await request<{ formatted: string }>(url)).formatted]);
  }
});

it('keeps the spreadsheet example in sync with the compact batch response', async () => {
  const text = art.get('docs/images/how-it-works.svg')!.text;
  const result = await request<{ summary: { singleOrder: string }; results: { text: string; normalized_iso: string }[] }>(
    text['request-url'][0], text['request-body'][0],
  );
  expect(text['source-sheet'].slice(1)).toEqual(result.results.map(row => row.text));
  expect(text['order-clue']).toContain('"singleOrder": "' + result.summary.singleOrder + '"');
  expect(text['iso-values']).toEqual(result.results.map(row => row.normalized_iso));
});

it('matches the four local calendars and the Saudi working week', async () => {
  const text = art.get('docs/images/worldwide.svg')!.text;
  for (const calendar of ['buddhist', 'japanese', 'persian', 'islamic-umalqura']) {
    const [, label, locale] = text[calendar];
    const url = base + '/v1/format?date=' + text['gregorian-date'][0] + '&locale=' + locale + '&calendar=' + calendar + '&style=long';
    expect(await request(url)).toMatchObject({ formatted: label, locale, calendar });
  }
  const [from, date] = text.timeline.slice(-2);
  const params = text['business-days'][2];
  expect(await request(base + '/v1/add?date=' + from + '&' + params)).toMatchObject({ from, date, businessDays: 1, weekend: [5, 6] });
  for (const [index, weekday] of text.timeline.slice(0, 4).entries()) {
    expect(await request(base + '/v1/info?date=2027-04-0' + (index + 1) + '&locale=en')).toMatchObject({ weekday });
  }
});
