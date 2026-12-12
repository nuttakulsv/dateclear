import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { localeTags } from '../src/lib/catalog.ts';
import app from '../src/index.ts';
import { openapi } from '../src/openapi.ts';

const examples: { path: string; output: unknown }[] = JSON.parse(
  readFileSync(new URL('./readme-examples.json', import.meta.url), 'utf8'),
);
const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');

describe('documentation examples', () => {
  it.each(examples)('keeps the README example for $path equal to real output', async ({ path, output }) => {
    const response = await app.request(path);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(output);
    expect(readme).toContain(`curl "$BASE_URL${path}"`);
    expect(readme).toContain(JSON.stringify(output, null, 2));
  });
  it('documents a response example for every data operation', () => {
    for (const [path, methods] of Object.entries(openapi.paths)) {
      if (!path.startsWith('/v1/')) continue;
      for (const operation of Object.values(methods)) {
        const content = operation.responses['200'].content as Record<string, { example?: unknown }>;
        expect(content['application/json'].example, path).toBeDefined();
      }
    }
  });
  it('uses the deployment base URL only once in the README', () => {
    expect(
      readme
        .replace(/^\{"error":.*$/gm, '')
        .replace(/^\[.*?\]: .*$/gm, '')
        .match(/https:\/\/dateclear\.nuttakul-sv\.workers\.dev/g),
    ).toHaveLength(1);
  });
});

describe('interactive reference', () => {
  it('ships populated, labelled controls and a readable reference before scripts run', async () => {
    const html = await (await app.request('/')).text();
    const selects = [...html.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)];
    const names = new Set<string>();
    for (const [, attrs, options] of selects) {
      const id = attrs.match(/id="([^"]+)"/)?.[1];
      const name = attrs.match(/name="([^"]+)"/)?.[1];
      expect(html).toContain('label for="' + id + '"');
      const values = [...options.matchAll(/<option value="([^"]+)"/g)].map(match => match[1]);
      expect(values.length, id).toBeGreaterThan(0);
      if (name === 'locale') expect(values).toEqual(localeTags);
      if (name === 'tz' || name === 'locale') expect(html).toContain('data-filter="' + id + '"');
      names.add(name!);
    }
    expect(names).toEqual(
      new Set([
        'locale',
        'era',
        'weekend',
        'export_format',
        'export_fields',
        'export_bom',
        'input_format',
        'tz',
        'excel_system',
        'allow_timestamp',
        'style',
        'calendar',
        'numbering_system',
      ]),
    );
    expect(html.match(/role="tab"/g)).toHaveLength(5);
    expect(html.match(/data-preset="/g)).toHaveLength(6);
    expect(html).toContain('aria-live="polite"');
    const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
    expect(script).toContain('history.replaceState');
    expect(() => new Function(script!)).not.toThrow();
    for (const methods of Object.values(openapi.paths)) {
      for (const operation of Object.values(methods)) {
        const path = operation['x-example-request'].path;
        expect(html).toContain('$BASE_URL' + path.replaceAll('&', '&amp;') + '&quot;');
      }
    }
  });

  it('replays the example requests at the captured clock time', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      for (const methods of Object.values(openapi.paths)) {
        for (const [method, operation] of Object.entries(methods)) {
          const { path, body } = operation['x-example-request'];
          const { example } = Object.values(operation.responses['200'].content)[0] as { example: unknown };
          if (path.startsWith('/v1/now') || path.startsWith('/v1/timezones')) {
            vi.setSystemTime(new Date((example as { instant: string }).instant));
          }
          const response = await app.request(path, {
            method: method.toUpperCase(),
            ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
          });
          expect(response.status, path).toBe(200);
          if (path === '/') expect((await response.text()).startsWith(String(example))).toBe(true);
          else if (path === '/openapi.json') expect(await response.json()).toMatchObject(example as object);
          else if (path === '/llms.txt') expect(await response.text()).toBe(example);
          else expect(await response.json(), path).toEqual(example);
        }
      }
    } finally {
      vi.useRealTimers();
    }
  });
});
