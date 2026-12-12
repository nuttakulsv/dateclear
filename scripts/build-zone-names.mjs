import { writeFileSync } from 'node:fs';
import { localeTags } from '../src/lib/catalog.ts';

// Deduplicate names and identical regional translations. Offsets always come from live Intl.
const ids = ['UTC', ...Intl.supportedValuesOf('timeZone')];
const labels = new Map();
const locales = {};
const translations = [];
const unique = new Map();
const sample = '2026-12-01T00:00:00Z';
const instant = new Date(sample);
const tags = new Set(
  localeTags.flatMap(tag => {
    const locale = new Intl.Locale(tag);
    return [locale.baseName, locale.language];
  }),
);
for (const tag of tags) {
  const row = ids.map(timeZone => {
    const formatter = new Intl.DateTimeFormat(tag, { timeZone, timeZoneName: 'longGeneric' });
    const name = formatter.formatToParts(instant).find(part => part.type === 'timeZoneName')?.value ?? timeZone;
    if (!labels.has(name)) labels.set(name, labels.size);
    return labels.get(name);
  });
  const key = row.join(',');
  if (!unique.has(key)) unique.set(key, translations.push(row) - 1);
  locales[tag] = unique.get(key);
}
const { icu, cldr, tz } = process.versions;
const data = { sample, icu, cldr, tz, ids, locales, translations, names: [...labels.keys()] };
writeFileSync(new URL('../src/zone-names.json', import.meta.url), JSON.stringify(data) + '\n');
console.log(tags.size, 'locale tags,', translations.length, 'distinct translations,', labels.size, 'names.');
