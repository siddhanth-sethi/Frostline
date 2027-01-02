// Holds the engine's answer up against the simple version's, account by account.
import type { RuleName, TraceResult } from '../engine/types.ts';
import { RULES } from '../engine/types.ts';
import type { Case } from './random.ts';
import { replay, type Replayed } from './replay.ts';

export interface Difference {
  /** "Held", "Balance" and so on. */
  what: string;
  /** The account number, or nothing for a figure about a report or a payment. */
  account?: number;
  /** The reported payment or the payment it is about. */
  payment?: number;
  engine: number;
  simple: number;
}

export function differences(engine: TraceResult, simple: Replayed, reports: number[]): Difference[] {
  const out: Difference[] = [];
  const check = (d: Difference) => {
    if (d.engine !== d.simple) out.push(d);
  };
  const total = (values: number[] | undefined) => (values ?? []).reduce((a, b) => a + b, 0);

  const listed = new Map(engine.accounts.map((a) => [a.no, a]));
  // Every account either side has anything to say about.
  for (const no of new Set([...listed.keys(), ...simple.received.keys()])) {
    const a = listed.get(no);
    check({ what: 'To hold', account: no, engine: a?.stolen ?? 0, simple: total(simple.stolen.get(no)) });
    check({ what: 'Stolen money received', account: no, engine: a?.received ?? 0, simple: simple.received.get(no) ?? 0 });
    if (a) check({ what: 'Balance', account: no, engine: a.balance, simple: simple.balances.get(no) ?? 0 });
    reports.forEach((payment, v) => {
      check({ what: "To hold for one report", account: no, payment, engine: a?.byReport[v] ?? 0, simple: simple.stolen.get(no)?.[v] ?? 0 });
    });
  }
  reports.forEach((payment, v) => {
    const r = engine.reports.find((x) => x.paymentId === payment);
    check({ what: 'Followed', payment, engine: r?.followed ?? 0, simple: simple.followed[v] });
    check({ what: 'Withdrawn', payment, engine: r?.withdrawn ?? 0, simple: simple.withdrawn[v] });
  });
  const carried = new Map(engine.payments.map((p) => [p.id, p.stolen]));
  for (const payment of new Set([...carried.keys(), ...simple.carried.keys()])) {
    check({ what: 'Stolen money carried', payment, engine: carried.get(payment) ?? 0, simple: simple.carried.get(payment) ?? 0 });
  }
  return out;
}

/** The C++ engine, as the checks see it. */
export type Tracer = (c: Case, rule: RuleName) => TraceResult;

export interface Failure {
  /** Which check, counting from 1. */
  check: number;
  rule: RuleName;
  case: Case;
  differences: Difference[];
}

export interface Progress {
  done: number;
  matched: number;
  total: number;
  /** The first case that did not match. */
  failure?: Failure;
}

/** Checks cases one after another, under all three rules, and says how it is going. */
export function runChecks(
  tracer: Tracer,
  cases: (index: number) => Case,
  total: number,
  report: (progress: Progress) => void,
  every = 25,
): void {
  let matched = 0;
  let failure: Failure | undefined;
  for (let index = 0; index < total; index++) {
    const c = cases(index);
    let same = true;
    for (const rule of RULES) {
      const found = differences(tracer(c, rule), replay(c.payments, c.reports, rule, c.asOf), c.reports);
      if (found.length === 0) continue;
      same = false;
      failure ??= { check: index + 1, rule, case: c, differences: found };
    }
    if (same) matched++;
    const done = index + 1;
    if (done % every === 0 || done === total) report({ done, matched, total, failure });
  }
}
