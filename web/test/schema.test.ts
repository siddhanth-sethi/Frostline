// @vitest-environment node
// TESTING T11: the browser's answers have the same shape as the API's.
import { readFileSync } from 'node:fs';
import { Ajv } from 'ajv';
import { expect, test } from 'vitest';
import { BrowserBackend } from '../src/engine/browser.ts';
import { RULES } from '../src/engine/types.ts';
import { inProcessWorker } from './engine/inProcess.ts';

const schema = JSON.parse(readFileSync('../fixtures/trace.schema.json', 'utf8'));

test('a browser trace matches fixtures/trace.schema.json under every rule', async () => {
  const valid = new Ajv({ strict: false }).compile(schema);
  const backend = new BrowserBackend(() => inProcessWorker());
  await backend.runScenario('ring', 0);
  for (const rule of RULES) {
    const result = await backend.trace({ rule, reports: [710000000001], asOf: 1796100000000 });
    expect(valid(result), JSON.stringify(valid.errors)).toBe(true);
  }
  backend.dispose();
});
