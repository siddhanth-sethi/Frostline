// What the form accepts, and what it says when it does not.
import { describe, expect, test } from 'vitest';
import {
  build,
  MAX_PAYMENTS,
  STORY,
  type OpeningRow,
  type PaymentRow,
} from '../../src/tryit/ledger.ts';
import { surprise } from '../../src/tryit/random.ts';

const opening = (key: number, account: string, amount: string): OpeningRow => ({ key, account, amount });
const payment = (key: number, from: string, to: string, amount: string, time = '10:00', stolen = false): PaymentRow => ({
  key,
  from,
  to,
  amount,
  time,
  stolen,
});
const said = (openings: OpeningRow[], payments: PaymentRow[]) => build(openings, payments).problems.map((p) => p.text);

test("Ravi's story becomes the same small ledger as on the home page", () => {
  const built = build(STORY.openings, STORY.payments);
  expect(built.problems).toEqual([]);
  expect(built.unfinished).toBe(0);
  expect([...built.names]).toEqual([
    [101, "Ravi's shop"],
    [102, 'Buyer'],
    [103, 'Wholesaler'],
  ]);
  expect(built.payments.map(([, from, to, amount]) => [from, to, amount])).toEqual([
    [2, 101, 1_800_000],
    [2, 102, 90_000],
    [102, 101, 90_000],
    [101, 103, 1_000_000],
  ]);
  expect(built.reports).toEqual([1001]);
});

describe('what is refused, in plain words', () => {
  const funded = [opening(0, 'A', '1,000')];

  test.each([
    ['12x', 'Enter an amount like 900 or 1,250.50.'],
    ['1.234', 'Enter an amount like 900 or 1,250.50.'],
    ['900 Cr', 'Enter an amount like 900 or 1,250.50.'],
    ['0', 'Enter an amount above zero.'],
    ['-5', 'Enter an amount above zero.'],
    ['100,00,00,000.01', 'Enter an amount up to ₹100 crore.'],
  ])('the amount %s', (amount, message) => {
    expect(said(funded, [payment(0, 'A', 'B', amount)])).toEqual([`Payment 1: ${message}`]);
    expect(said([opening(0, 'A', amount)], [])).toEqual([`Opening balance 1: ${message}`]);
  });

  test('a payment to the same account, however it is written', () => {
    expect(said(funded, [payment(0, 'A', ' a ', '5')])).toEqual(['Payment 1: A payment needs two different accounts.']);
  });

  test('a payment bigger than the balance at that time, judged in order of time', () => {
    // Listed second, but earlier: the money is not there yet.
    const rows = [payment(0, 'A', 'B', '600', '10:00'), payment(1, 'B', 'C', '500', '09:00')];
    expect(said(funded, rows)).toEqual(['Payment 2: B has ₹0 at 09:00, not enough to pay ₹500.']);
    expect(said(funded, [rows[0], payment(1, 'B', 'C', '500', '11:00')])).toEqual([]);
    expect(said(funded, [payment(0, 'A', 'B', '1,000.01')])).toEqual([
      'Payment 1: A has ₹1,000 at 10:00, not enough to pay ₹1,000.01.',
    ]);
  });

  test('cash paying or holding', () => {
    expect(said([opening(0, 'Cash', '5')], [])).toEqual(['Opening balance 1: Cash cannot hold a balance. Use an account.']);
    expect(said(funded, [payment(0, 'cash', 'A', '5')])).toEqual([
      'Payment 1: Cash can only receive money. Give an account an opening balance instead.',
    ]);
  });

  test('two opening balances for one account', () => {
    expect(said([...funded, opening(1, 'a', '5')], [])).toEqual([
      'Opening balance 2: This account already has an opening balance.',
    ]);
  });

  test('more than twenty accounts', () => {
    const rows = Array.from({ length: 20 }, (_, i) => payment(i, 'A', `B${i}`, '1'));
    expect(said(funded, rows.slice(0, 19))).toEqual([]);
    const built = build(funded, rows);
    expect(built.problems.map((p) => p.text)).toEqual(['At most 20 accounts. These rows name 21.']);
    expect(built.problems[0].field).toBe('payment-19-to');
  });
});

test('a row with a blank is left out and counted, not called wrong', () => {
  const built = build([opening(0, '', '5')], [payment(0, 'A', '', '5'), payment(1, 'A', 'B', '', '10:00', true)]);
  expect([built.problems, built.unfinished, built.reports]).toEqual([[], 3, []]);
});

test('cash is account 1, and payments at one minute keep their order', () => {
  const built = build(
    [opening(0, 'A', '10')],
    [payment(0, 'A', 'B', '10'), payment(1, 'B', 'Cash', '10', '10:00', true)],
  );
  expect(built.problems).toEqual([]);
  expect(built.payments.at(-1)!.slice(0, 4)).toEqual([1002, 102, 1, 1000]);
});

test('every surprise is a ledger the form accepts, with something stolen', () => {
  for (let seed = 1; seed <= 500; seed++) {
    const rows = surprise(seed);
    const built = build(rows.openings, rows.payments);
    expect(built.problems, `seed ${seed}`).toEqual([]);
    expect(built.reports.length, `seed ${seed}`).toBeGreaterThan(0);
    expect(rows.payments.length).toBeLessThanOrEqual(MAX_PAYMENTS);
    expect(built.names.size).toBeLessThanOrEqual(20);
    // Easy to follow: money only moves down the list of accounts, never back round.
    const order = built.payments.filter(([, from]) => from !== 2).flatMap(([, from, to]) => [from, to]);
    const names = [...built.names.values()];
    expect(new Set(names.map((n) => n.split(/[ ']/)[0])).size, `seed ${seed}`).toBe(names.length);
    const forward = new Map<string, number>(
      rows.payments.flatMap((p) => [[p.from, 0], [p.to, 0]] as [string, number][]),
    );
    for (let pass = 0; pass < 20; pass++) {
      for (const p of rows.payments) forward.set(p.to, Math.max(forward.get(p.to)!, forward.get(p.from)! + 1));
    }
    expect(Math.max(...forward.values()), `seed ${seed} has money going round`).toBeLessThan(20);
    expect(order.length).toBeGreaterThan(0);
  }
  expect(surprise(7)).toEqual(surprise(7));
  expect(surprise(7)).not.toEqual(surprise(8));
});
