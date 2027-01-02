// The real engine against the simple version on random payments, and proof that the
// comparison notices when an answer is wrong.
import { resolve } from 'node:path';
import { beforeAll, describe, expect, test } from 'vitest';
import type { TraceResult } from '../../src/engine/types.ts';
import { differences, runChecks, type Progress, type Tracer } from '../../src/tryit/compare.ts';
import { wasmTracer } from '../../src/tryit/engine.ts';
import { randomCase } from '../../src/tryit/random.ts';
import { replay } from '../../src/tryit/replay.ts';
import { serveChecks, type CheckReply } from '../../src/tryit/serve.ts';
import createEngineModule from '../../src/wasm/frostline.js';

const load = () => createEngineModule({ locateFile: () => resolve('src/wasm/frostline.wasm') });

let tracer: Tracer;
beforeAll(async () => {
  tracer = wasmTracer(await load());
});

const run = (with_: Tracer, seed: number, count: number) => {
  const seen: Progress[] = [];
  runChecks(with_, (i) => randomCase(seed, i), count, (p) => seen.push(p));
  return seen;
};

test.each([1, 2, 3, 2027, 4_294_967_295])('the engine and the simple version agree on 1,000 cases from seed %d', (seed) => {
  const last = run(tracer, seed, 1000).at(-1)!;
  expect(last.failure).toBeUndefined();
  expect(last).toMatchObject({ done: 1000, matched: 1000, total: 1000 });
});

test('progress is reported as it goes, and once at the end', () => {
  expect(run(tracer, 1, 60).map((p) => [p.done, p.matched])).toEqual([[25, 25], [50, 50], [60, 60]]);
});

describe('a wrong answer is caught', () => {
  // The engine's real answer with one paisa moved: the smallest mistake there can be.
  const wrong =
    (spoil: (r: TraceResult) => void): Tracer =>
    (c, rule) => {
      const result = structuredClone(tracer(c, rule));
      spoil(result);
      return result;
    };

  test.each([
    ['an amount to hold', 'To hold', (r: TraceResult) => void (r.accounts[0] && (r.accounts[0].stolen += 1))],
    ['a balance', 'Balance', (r: TraceResult) => void (r.accounts[0] && (r.accounts[0].balance -= 1))],
    ['an account left out', 'To hold', (r: TraceResult) => void r.accounts.shift()],
    ['what was followed', 'Followed', (r: TraceResult) => void (r.reports[0].followed += 1)],
    ['what was withdrawn', 'Withdrawn', (r: TraceResult) => void (r.reports[0].withdrawn += 1)],
    ['a payment', 'Stolen money carried', (r: TraceResult) => void (r.payments[0] && (r.payments[0].stolen += 1))],
  ])('in %s', (_, what, spoil) => {
    const last = run(wrong(spoil), 1, 50).at(-1)!;
    expect(last.matched).toBeLessThan(50);
    expect(last.failure!.differences.map((d) => d.what)).toContain(what);
  });

  test('and the first case that failed is kept, with its rule and payments', () => {
    const last = run(wrong((r) => void (r.reports[0].followed += 1)), 9, 30).at(-1)!;
    expect(last).toMatchObject({ done: 30, matched: 0 });
    expect(last.failure).toMatchObject({ check: 1, rule: 'victims_first', case: randomCase(9, 0) });
    const [difference] = last.failure!.differences;
    expect(difference.engine - difference.simple).toBe(1);
  });
});

test('the same seed gives the same case, and another seed another', () => {
  expect(randomCase(5, 7)).toEqual(randomCase(5, 7));
  expect(randomCase(5, 7)).not.toEqual(randomCase(6, 7));
  const c = randomCase(5, 7);
  expect(differences(tracer(c, 'oldest_first'), replay(c.payments, c.reports, 'oldest_first', c.asOf), c.reports)).toEqual([]);
});

test('the random cases do reach the awkward places', () => {
  const cases = Array.from({ length: 300 }, (_, i) => randomCase(1, i));
  const all = cases.flatMap((c) => c.payments);
  expect(cases.some((c) => c.asOf !== undefined)).toBe(true);
  expect(cases.some((c) => c.reports.length === 4)).toBe(true);
  expect(all.some((p) => p.to === 1)).toBe(true); // cash
  expect(all.some((p) => p.amount < 100)).toBe(true);
  expect(all.length).toBeGreaterThan(2000);
});

test('the worker side says when the engine cannot load, or fails', async () => {
  const replies: CheckReply[] = [];
  await serveChecks(() => Promise.reject(new Error('no')), (r) => replies.push(r))({ seed: 1, count: 1 });
  await serveChecks(async () => ({}) as never, (r) => replies.push(r))({ seed: 1, count: 1 });
  expect(replies).toEqual([{ error: 'engine_load_failed' }, { error: 'engine_failed' }]);
});
