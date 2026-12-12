import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import app from '../src/index.ts';
import { openapi } from '../src/openapi.ts';

const examples: { path: string; output: unknown }[] = JSON.parse(readFileSync(new URL('./readme-examples.json', import.meta.url), 'utf8'));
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
    expect(readme.match(/https:\/\/dateclear\.nuttakulsv\.workers\.dev/g)).toHaveLength(1);
  });
});
