// The statement as a small ledger, and what it says about the disputed money.
import type { BrowserBackend } from '../engine/browser.ts';
import { RULES, type PaymentTuple, type RuleName } from '../engine/types.ts';
import { istMidnight } from './parse/date.ts';
import type { Statement } from './parse/statement.ts';

export const YOU = 1000;
const EXTERNAL = 2;
// APP A4 numbers the other side 5000 + row and 6000 + row. Those overlap beyond 1,000 rows,
// which would join unrelated payments, so the ranges are a million apart.
export const FROM_BASE = 1_000_000;
export const TO_BASE = 2_000_000;
export const MAX_PICKS = 64;

/** An incoming payment the bank disputes: which entry, and how much of it, in paise. */
export interface Pick {
  index: number;
  amount: number;
}

const creditId = (row: number) => 10 * row + 2;
const debitId = (row: number) => 10 * row + 5;

export function buildLedger(statement: Statement, picks: Pick[]) {
  const disputed = new Map(picks.map((p) => [p.index, p.amount]));
  const payments: PaymentTuple[] = [];
  if (statement.opening > 0) {
    payments.push([1, EXTERNAL, YOU, statement.opening, istMidnight(statement.entries[0].date)]);
  }
  const reports: number[] = [];
  statement.entries.forEach((e, index) => {
    const row = index + 1;
    // The date at midnight plus the row number in seconds, so row order is kept.
    const ts = istMidnight(e.date) + row * 1000;
    if (e.credit > 0) {
      const amount = disputed.get(index);
      if (amount !== undefined) {
        // A smaller disputed amount: the rest of the credit first, the disputed part second.
        if (amount < e.credit) payments.push([10 * row + 1, FROM_BASE + row, YOU, e.credit - amount, ts]);
        payments.push([creditId(row), FROM_BASE + row, YOU, Math.min(amount, e.credit), ts]);
        reports.push(creditId(row));
      } else {
        payments.push([creditId(row), FROM_BASE + row, YOU, e.credit, ts]);
      }
    }
    if (e.debit > 0) payments.push([debitId(row), YOU, TO_BASE + row, e.debit, ts]);
  });
  return { payments, reports };
}

export interface Line {
  index: number;
  /** Disputed money this row brought in or carried out, under the default rule. */
  inDisputed: number;
  outDisputed: number;
}

export interface Calculation {
  balance: number;
  disputed: number;
  hold: number;
  release: number;
  /** How much of the disputed money is still in the account, under each rule. */
  still: Record<RuleName, number>;
  low: number;
  high: number;
  /** The first disputed credit and every row after it. */
  lines: Line[];
}

export async function calculate(backend: BrowserBackend, statement: Statement, picks: Pick[]): Promise<Calculation> {
  const { payments, reports } = buildLedger(statement, picks);
  await backend.reset();
  await backend.load(payments);
  const still = {} as Record<RuleName, number>;
  const carried = new Map<number, number>();
  for (const rule of RULES) {
    const result = await backend.trace({ rule, reports });
    still[rule] = result.accounts.find((a) => a.no === YOU)?.stolen ?? 0;
    if (rule === 'victims_first') for (const p of result.payments) carried.set(p.id, p.stolen);
  }
  const balance = statement.balance;
  const disputed = picks.reduce((sum, p) => sum + p.amount, 0);
  const hold = Math.max(0, Math.min(disputed, balance));
  const first = Math.min(...picks.map((p) => p.index));
  return {
    balance,
    disputed,
    hold,
    release: Math.max(0, balance - hold),
    still,
    low: Math.min(...Object.values(still)),
    high: Math.max(...Object.values(still)),
    lines: statement.entries.slice(first).map((_, i) => ({
      index: first + i,
      inDisputed: carried.get(creditId(first + i + 1)) ?? 0,
      outDisputed: carried.get(debitId(first + i + 1)) ?? 0,
    })),
  };
}
