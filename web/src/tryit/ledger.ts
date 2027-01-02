// What the visitor typed, turned into payments for the engine, or into what needs fixing.
import { parseAmount } from '../checker/parse/amount.ts';
import type { PaymentTuple } from '../engine/types.ts';
import { formatPaise } from '../lib/money.ts';
import { CASH, EXTERNAL } from './replay.ts';

export const MAX_ACCOUNTS = 20;
export const MAX_PAYMENTS = 50;
/** 100 crore rupees, in paise. Far more than any example needs, and always exact. */
export const MAX_AMOUNT = 100_000_000_000;

export interface OpeningRow {
  key: number;
  account: string;
  amount: string;
}
export interface PaymentRow {
  key: number;
  from: string;
  to: string;
  amount: string;
  time: string;
  stolen: boolean;
}

/** Ravi's shop, as on the home page: 900 of stolen money comes in, then 10,000 goes out. */
export const STORY: { openings: OpeningRow[]; payments: PaymentRow[] } = {
  openings: [
    { key: 0, account: "Ravi's shop", amount: '18,000' },
    { key: 1, account: 'Buyer', amount: '900' },
  ],
  payments: [
    { key: 0, from: 'Buyer', to: "Ravi's shop", amount: '900', time: '10:00', stolen: true },
    { key: 1, from: "Ravi's shop", to: 'Wholesaler', amount: '10,000', time: '10:30', stolen: false },
  ],
};

export interface Problem {
  /** The id of the field to put right. */
  field: string;
  /** Said under the field. */
  message: string;
  /** Said in the list of things to fix, where it has to name the row too. */
  text: string;
}

export interface Built {
  payments: PaymentTuple[];
  reports: number[];
  /** Account number to the name as first typed. */
  names: Map<number, string>;
  problems: Problem[];
  /** Rows with a blank still to fill in. They are left out. */
  unfinished: number;
}

export const openingField = (key: number, field: 'account' | 'amount') => `opening-${key}-${field}`;
export const paymentField = (key: number, field: 'from' | 'to' | 'amount' | 'time') => `payment-${key}-${field}`;

const isCash = (name: string) => name.toLowerCase() === 'cash';

function readAmount(text: string): number | string {
  const amount = parseAmount(text);
  if (!amount || amount.mark) return 'Enter an amount like 900 or 1,250.50.';
  if (amount.paise <= 0) return 'Enter an amount above zero.';
  if (amount.paise > MAX_AMOUNT) return 'Enter an amount up to ₹100 crore.';
  return amount.paise;
}

export function build(openings: OpeningRow[], payments: PaymentRow[]): Built {
  const problems: Problem[] = [];
  const names = new Map<number, string>();
  const numbers = new Map<string, number>();
  let unfinished = 0;

  const account = (typed: string) => {
    const name = typed.trim();
    if (isCash(name)) return CASH;
    const known = numbers.get(name.toLowerCase());
    if (known) return known;
    const no = 101 + numbers.size;
    numbers.set(name.toLowerCase(), no);
    names.set(no, name);
    return no;
  };

  const balance = new Map<number, number>();
  const out: PaymentTuple[] = [];
  openings.forEach((row, i) => {
    const where = `Opening balance ${i + 1}`;
    const problem = (field: 'account' | 'amount', message: string) =>
      problems.push({ field: openingField(row.key, field), message, text: `${where}: ${message}` });
    if (!row.account.trim() || !row.amount.trim()) {
      unfinished++;
      return;
    }
    if (isCash(row.account.trim())) return problem('account', 'Cash cannot hold a balance. Use an account.');
    const amount = readAmount(row.amount);
    if (typeof amount === 'string') return problem('amount', amount);
    const no = account(row.account);
    if (balance.has(no)) return problem('account', 'This account already has an opening balance.');
    balance.set(no, amount);
    // Openings come from outside, before any payment.
    out.push([i + 1, EXTERNAL, no, amount, 0]);
  });

  const ready: { row: PaymentRow; where: string; from: number; to: number; amount: number; ts: number; id: number }[] = [];
  payments.forEach((row, i) => {
    const where = `Payment ${i + 1}`;
    const problem = (field: 'from' | 'to' | 'amount' | 'time', message: string) =>
      problems.push({ field: paymentField(row.key, field), message, text: `${where}: ${message}` });
    const from = row.from.trim();
    const to = row.to.trim();
    if (!from || !to || !row.amount.trim() || !row.time) {
      unfinished++;
      return;
    }
    if (isCash(from)) return problem('from', 'Cash can only receive money. Give an account an opening balance instead.');
    if (from.toLowerCase() === to.toLowerCase()) return problem('to', 'A payment needs two different accounts.');
    const amount = readAmount(row.amount);
    if (typeof amount === 'string') return problem('amount', amount);
    const [hours, minutes] = row.time.split(':').map(Number);
    // Payments at the same minute happen in the order they are listed.
    const ts = (hours * 60 + minutes + 1) * 60_000;
    ready.push({ row, where, from: account(from), to: account(to), amount, ts, id: 1001 + i });
  });

  // In the order they happen, so that "what the sender had then" means what it says.
  const reports: number[] = [];
  for (const p of [...ready].sort((a, b) => a.ts - b.ts || a.id - b.id)) {
    const had = balance.get(p.from) ?? 0;
    if (p.amount > had) {
      const message = `${names.get(p.from)} has ${formatPaise(had)} at ${p.row.time}, not enough to pay ${formatPaise(p.amount)}.`;
      problems.push({ field: paymentField(p.row.key, 'amount'), message, text: `${p.where}: ${message}` });
      continue;
    }
    balance.set(p.from, had - p.amount);
    if (p.to !== CASH) balance.set(p.to, (balance.get(p.to) ?? 0) + p.amount);
    out.push([p.id, p.from, p.to, p.amount, p.ts]);
    if (p.row.stolen) reports.push(p.id);
  }

  if (names.size > MAX_ACCOUNTS) {
    const message = `At most ${MAX_ACCOUNTS} accounts. These rows name ${names.size}.`;
    const last = payments[payments.length - 1];
    problems.push({ field: last ? paymentField(last.key, 'to') : 'add-payment', message, text: message });
  }
  return { payments: out, reports, names, problems, unfinished };
}
