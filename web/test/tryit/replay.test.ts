// The simple version, against the answers worked out by hand. Amounts in paise.
import { describe, expect, test } from 'vitest';
import type { RuleName } from '../../src/engine/types.ts';
import { replay, split, type Pay } from '../../src/tryit/replay.ts';

const rs = (rupees: number) => Math.round(rupees * 100);
const CASH = 1;
const EXTERNAL = 2;
const minute = 60_000;

const pay = (id: number, from: number, to: number, rupees: number, at: number): Pay => ({
  id,
  from,
  to,
  amount: rs(rupees),
  ts: at * minute,
});

// Official example 1: account 920001 holds 873 of its own, then A, B and C pay in.
const first: Pay[] = [
  pay(1, EXTERNAL, 920001, 873, 0),
  pay(2, EXTERNAL, 920011, 97000, 0),
  pay(3, EXTERNAL, 920012, 58000, 0),
  pay(4, EXTERNAL, 920013, 150000, 0),
  pay(100000000002, 920011, 920001, 97000, 782),
  pay(100000000003, 920001, 920021, 97000, 789),
  pay(100000000004, 920012, 920001, 58000, 857),
  pay(100000000005, 920001, 920022, 50000, 862),
  pay(100000000006, 920013, 920001, 150000, 911),
];
const firstReports = [100000000002, 100000000004, 100000000006];

// Official example 2: five victims, one payment out.
const VICTIMS = [85326, 38443, 50000, 50000, 30000];
const second: Pay[] = [
  ...VICTIMS.map((amount, i) => pay(10 + i, EXTERNAL, 930011 + i, amount, 0)),
  ...VICTIMS.map((amount, i) => pay(200000000001 + i, 930011 + i, 930001, amount, 740 + i * 30)),
  pay(200000000006, 930001, 930021, 47226, 906),
];
const secondReports = VICTIMS.map((_, i) => 200000000001 + i);

// Asha's story. Asha 900000, Mule 1, Mule 2, Ravi's shop, the wholesaler 900004.
const asha: Pay[] = [
  pay(101, EXTERNAL, 900000, 80000, 0),
  pay(102, EXTERNAL, 900002, 5000, 0),
  pay(103, EXTERNAL, 900003, 18000, 0),
  pay(104, EXTERNAL, 900004, 120000, 0),
  pay(1001, 900000, 900001, 50000, 10),
  pay(1002, 900001, 900002, 30000, 13),
  pay(1003, 900001, 900003, 900, 15),
  pay(1004, 900003, 900004, 10000, 19),
  pay(1005, 900002, CASH, 20000, 24),
];

const held = (payments: Pay[], reports: number[], rule: RuleName, account: number) =>
  replay(payments, reports, rule).stolen.get(account);

describe('the official examples', () => {
  test.each([
    ['victims_first', [0, 800_000, 15_000_000]],
    ['oldest_first', [0, 887_300, 15_000_000]],
    ['proportional', [13_040, 874_143, 15_000_000]],
  ] as const)('example 1 under %s', (rule, left) => {
    expect(held(first, firstReports, rule, 920001)).toEqual(left);
  });

  test.each([
    ['victims_first', [6_944_697, 3_128_882, 4_069_508, 4_069_508, 2_441_705]],
    ['proportional', [6_944_697, 3_128_882, 4_069_508, 4_069_508, 2_441_705]],
    ['oldest_first', [3_810_000, 3_844_300, 5_000_000, 5_000_000, 3_000_000]],
  ] as const)('example 2 under %s', (rule, left) => {
    expect(held(second, secondReports, rule, 930001)).toEqual(left);
  });
});

test.each([
  ['victims_first', [1_910_000, 1_000_000, 0, 90_000], 2_000_000],
  ['oldest_first', [1_910_000, 1_500_000, 90_000, 0], 1_500_000],
  ['proportional', [1_910_000, 1_285_714, 42_381, 47_619], 1_714_286],
] as const)("Asha's story under %s", (rule, accounts, cash) => {
  const out = replay(asha, [1001], rule);
  expect([900001, 900002, 900003, 900004].map((no) => out.stolen.get(no)?.[0] ?? 0)).toEqual(accounts);
  expect(out.withdrawn).toEqual([cash]);
  expect(out.followed).toEqual([rs(50000)]);
  expect([900001, 900002, 900003, 900004].map((no) => out.balances.get(no))).toEqual(
    [19100, 15000, 8900, 130000].map(rs),
  );
});

test('an earlier time leaves out what happened after it', () => {
  const early = replay(asha, [1001], 'victims_first', 13 * minute);
  expect(early.stolen.get(900002)).toEqual([rs(30000)]);
  expect(early.withdrawn).toEqual([0]);
  // A report of a payment that had not happened yet finds nothing.
  expect(replay(asha, [1001], 'victims_first', 5 * minute).followed).toEqual([0]);
});

test('the order payments arrive in changes nothing', () => {
  const shuffled = [...asha].reverse();
  for (const rule of ['victims_first', 'oldest_first', 'proportional'] as const) {
    expect(replay(shuffled, [1001], rule)).toEqual(replay(asha, [1001], rule));
  }
});

test('a reported payment that already carries stolen money keeps the first victim', () => {
  const chain = [pay(1, EXTERNAL, 10, 100, 0), pay(2, EXTERNAL, 20, 50, 0), pay(3, 10, 20, 100, 1), pay(4, 20, 30, 120, 2)];
  for (const rule of ['victims_first', 'oldest_first'] as const) {
    const out = replay(chain, [3, 4], rule);
    // Of the 120 sent on, what came from the first victim stays theirs.
    const [one, two] = out.stolen.get(30)!;
    expect(one + two).toBe(rs(120));
    expect(out.followed).toEqual([rs(100), rs(120) - one]);
  }
});

test('under the same mix, less than a rupee is not passed on unless it has to be', () => {
  // 1 stolen paisa in 1,000 rupees: a payment of half would carry 0.5 paise, so none.
  const small: Pay[] = [
    { id: 1, from: EXTERNAL, to: 10, amount: 100_000, ts: 0 },
    { id: 2, from: EXTERNAL, to: 11, amount: 50, ts: 0 },
    { id: 3, from: 11, to: 10, amount: 50, ts: 1 },
    { id: 4, from: 10, to: 12, amount: 50_000, ts: 2 },
  ];
  const out = replay(small, [3], 'proportional');
  expect(out.stolen.get(10)).toEqual([50]);
  expect(out.stolen.get(12)).toBeUndefined();
  // Emptying the account must take it along, or the account would hold more than it has.
  const all = replay([...small.slice(0, 3), { id: 4, from: 10, to: 12, amount: 100_050, ts: 2 }], [3], 'proportional');
  expect(all.stolen.get(12)).toEqual([50]);
});

describe('split', () => {
  test('adds up exactly, giving spare paise to the largest remainders, then the first', () => {
    expect(split([1, 1, 1], 2)).toEqual([1, 1, 0]);
    expect(split([97, 58, 150], 100)).toEqual([32, 19, 49]);
    expect(split([5, 0], 0)).toEqual([0, 0]);
    expect(split([], 0)).toEqual([]);
  });

  test('stays exact where multiplying in floating point would not', () => {
    const big = 9_000_000_000_001;
    const parts = split([big, big, 1], big);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(big);
    expect(parts).toEqual([4_500_000_000_000, 4_500_000_000_000, 1]);
  });
});
