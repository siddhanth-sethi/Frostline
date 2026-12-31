// @vitest-environment node
// The browser build must answer exactly as the native build does (ENGINE E9, TESTING T13).
import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, test } from 'vitest';
import createEngineModule, { type EngineModule } from '../src/wasm/frostline.js';

const file = new URL('../../build/parity.jsonl', import.meta.url);

interface Case {
  payments: [number, number, number, number, number][];
  rule: string;
  reports: number[];
  asOf: number;
  hash: string;
  expected: string;
}

let wasm: EngineModule;
beforeAll(async () => {
  wasm = await createEngineModule();
});

function ask(c: Case) {
  const engine = new wasm.WebEngine();
  const reports = new wasm.VectorDouble();
  try {
    for (const p of c.payments) engine.add(...p);
    for (const id of c.reports) reports.push_back(id);
    return { answer: engine.trace(c.rule, reports, c.asOf), stats: JSON.parse(engine.stats()) };
  } finally {
    reports.delete();
    engine.delete();
  }
}

describe('WebAssembly against the native build', () => {
  test('E3, T4 and 500 random ledgers give the same JSON and the same ledger hash', () => {
    expect(existsSync(file), 'build/parity.jsonl is missing: run `make parity`').toBe(true);
    const cases: Case[] = readFileSync(file, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    expect(cases.length).toBeGreaterThan(550);
    for (const [i, c] of cases.entries()) {
      const { answer, stats } = ask(c);
      expect(answer, `case ${i}`).toBe(c.expected);
      expect(stats.stateHash, `case ${i}`).toBe(c.hash);
    }
  }, 120_000);

  // E3's official example 1, checked against the hand-worked numbers directly.
  test.each([
    ['victims_first', [0, 800000, 15000000]],
    ['oldest_first', [0, 887300, 15000000]],
    ['proportional', [13040, 874143, 15000000]],
  ])('official example 1 under %s', (rule, left) => {
    const engine = new wasm.WebEngine();
    const reports = new wasm.VectorDouble();
    engine.runScenario('official-1', 0);
    for (const id of [100000000002, 100000000004, 100000000006]) reports.push_back(id);
    const answer = JSON.parse(engine.trace(rule as string, reports, -1));
    expect(answer.accounts.find((a: { no: number }) => a.no === 920001).byReport).toEqual(left);
    expect(JSON.parse(engine.account(920001, -1))).toMatchObject({ no: 920001, balance: 15887300 });
    reports.delete();
    engine.delete();
  });

  test('refuses values that are not exact whole numbers', () => {
    const engine = new wasm.WebEngine();
    expect(engine.add(1.5, 10, 20, 100, 1)).toBe(4);
    expect(engine.add(1, 10, 20, 100.5, 1)).toBe(2);
    expect(engine.add(1, 10, 20, 2 ** 53, 1)).toBe(2);
    expect(engine.add(1, 10, 20, 100, 1)).toBe(0);
    expect(engine.add(1, 10, 20, 100, 1)).toBe(1);
    const reports = new wasm.VectorDouble();
    reports.push_back(1.5);
    expect(engine.trace('victims_first', reports, -1)).toBe('{"error":"unknown_payment"}');
    expect(engine.trace('newest_first', reports, -1)).toBe('{"error":"unknown_rule"}');
    reports.delete();
    engine.delete();
  });

  test('runs the simulator and forgets everything on reset', () => {
    const engine = new wasm.WebEngine();
    engine.simStart(200, 42);
    engine.simTick(1000);
    const stats = JSON.parse(engine.stats());
    expect(stats.payments).toBeGreaterThan(1100);
    expect(stats.accounts).toBe(200);
    const balance = new wasm.VectorDouble();
    balance.push_back(500);
    balance.push_back(900);
    const holds = engine.firstHolds(1000, balance);
    expect([holds.get(0), holds.get(1)]).toEqual([500, 500]);
    holds.delete();
    balance.delete();
    engine.reset();
    expect(JSON.parse(engine.stats())).toMatchObject({ payments: 0, accounts: 0 });
    engine.delete();
  });
});
