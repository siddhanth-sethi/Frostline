// Made-up payments from a seed: the same seed gives the same payments in every browser.
import { nameOf } from '../lib/names.ts';
import { CASH, EXTERNAL, type Pay } from './replay.ts';
import type { OpeningRow, PaymentRow } from './ledger.ts';

/** A small, well-known generator (mulberry32). `below(n)` gives a whole number from 0 to n - 1. */
export function generator(seed: number) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
  return (n: number) => Math.floor((next() / 4_294_967_296) * n);
}

/** One thing to check: payments (openings among them), which were reported, and perhaps a time. */
export interface Case {
  payments: Pay[];
  reports: number[];
  asOf?: number;
}

/**
 * Check number `index` of a run with this seed. Small ledgers, made awkward on purpose:
 * amounts of a few paise, payments at the same moment, money going round and coming back,
 * cash, several victims, and payments given to the engine out of order.
 */
export function randomCase(seed: number, index: number): Case {
  const below = generator(Math.imul(seed >>> 0, 0x9e3779b1) + index);
  const accounts = Array.from({ length: 3 + below(6) }, (_, i) => 101 + i);
  const balance = new Map<number, number>();
  const payments: Pay[] = [];
  const amount = () => {
    if (below(6) === 0) return 1 + below(300); // under a few rupees
    const rupees = 1 + below(50_000);
    return rupees * 100 + (below(3) === 0 ? below(100) : 0);
  };
  const add = (from: number, to: number, paise: number, ts: number) => {
    payments.push({ id: payments.length + 1, from, to, amount: paise, ts });
    if (from !== EXTERNAL) balance.set(from, balance.get(from)! - paise);
    if (to !== CASH) balance.set(to, (balance.get(to) ?? 0) + paise);
  };

  for (const account of accounts) {
    balance.set(account, 0);
    if (below(3) > 0) add(EXTERNAL, account, amount(), 0);
  }

  let time = 0;
  const wanted = 3 + below(22);
  for (let i = 0; i < wanted; i++) {
    time += below(3) * 60_000;
    const holders = accounts.filter((a) => balance.get(a)! > 0);
    if (holders.length === 0) {
      add(EXTERNAL, accounts[below(accounts.length)], amount(), time);
      continue;
    }
    const from = holders[below(holders.length)];
    const others = accounts.filter((a) => a !== from);
    const to = below(10) === 0 ? CASH : others[below(others.length)];
    const held = balance.get(from)!;
    add(from, to, below(10) < 3 ? held : 1 + below(held), time);
  }

  const reportable = payments.filter((p) => p.from !== EXTERNAL);
  const reports: number[] = [];
  for (let i = 1 + below(4); i > 0 && reportable.length > 0; i--) {
    reports.push(...reportable.splice(below(reportable.length), 1).map((p) => p.id));
  }
  // Nothing but money coming in from outside: report one of those instead.
  if (reports.length === 0) reports.push(payments[below(payments.length)].id);

  const asOf = below(4) === 0 ? payments[below(payments.length)].ts : undefined;

  for (let i = payments.length - 1; i > 0; i--) {
    const j = below(i + 1);
    [payments[i], payments[j]] = [payments[j], payments[i]];
  }
  return { payments, reports, asOf };
}

const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** A readable example for the form: a victim is tricked, and the money moves on. */
export function surprise(seed: number): { openings: OpeningRow[]; payments: PaymentRow[] } {
  const below = generator(seed);
  const names: string[] = [];
  const firstNames = new Set<string>();
  for (let size = 5 + below(3); names.length < size; ) {
    const name = nameOf(1_000_000 + below(900_000));
    const first = name.split(/[ ']/)[0];
    if (!firstNames.has(first)) names.push(name);
    firstNames.add(first);
  }
  // In rupees. The first account is the victim.
  const balance = names.map((_, i) => (i === 0 ? 20_000 + 500 * below(120) : 500 * below(30)));
  const grouped = (rupees: number) => rupees.toLocaleString('en-IN');
  const openings = names.map((account, i) => ({ key: i, account, amount: grouped(balance[i]) })).filter((_, i) => balance[i] > 0);

  const payments: PaymentRow[] = [];
  let minutes = 9 * 60 + below(120);
  const add = (from: number, to: number, rupees: number, stolen = false) => {
    minutes += 1 + below(9);
    balance[from] -= rupees;
    if (to >= 0) balance[to] += rupees;
    payments.push({
      key: payments.length,
      from: names[from],
      to: to < 0 ? 'Cash' : names[to],
      amount: grouped(rupees),
      time: clock(minutes),
      stolen,
    });
  };

  // Money only moves forward, down the list, so the picture reads from left to right.
  add(0, 1, Math.floor(balance[0] / 2), true);
  add(1, 2, Math.max(1, Math.floor((balance[1] * 2) / 3)));
  add(2, 3, Math.max(1, Math.floor(balance[2] / 2)));
  for (let i = 2 + below(4); i > 0; i--) {
    const holders = names.map((_, account) => account).filter((account) => account > 0 && balance[account] > 0);
    const from = holders[below(holders.length)];
    const later = names.length - 1 - from;
    const to = later === 0 || below(5) === 0 ? -1 : from + 1 + below(later);
    add(from, to, below(4) === 0 ? balance[from] : 1 + below(balance[from]));
  }
  return { openings, payments };
}
