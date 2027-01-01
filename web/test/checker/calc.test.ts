// @vitest-environment node
// What to hold and what to release.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test } from 'vitest';
import { buildLedger, calculate, FROM_BASE, TO_BASE } from '../../src/checker/calc.ts';
import { buildLetter } from '../../src/checker/letter.ts';
import { parseDelimited } from '../../src/checker/parse/delimited.ts';
import { buildStatement, findTable, type Statement } from '../../src/checker/parse/statement.ts';
import { BrowserBackend } from '../../src/engine/browser.ts';
import { inProcessWorker } from '../engine/inProcess.ts';

function statement(text: string): Statement {
  const found = findTable(parseDelimited(text));
  if (!found.ok) throw new Error(found.error);
  const built = buildStatement(found.table, found.table.mapping);
  if (!built.ok) throw new Error(built.error);
  return built.statement;
}
const HEAD = 'Date,Narration,Debit,Credit,Balance\n';

const backends: BrowserBackend[] = [];
afterEach(() => backends.splice(0).forEach((b) => b.dispose()));
function backend() {
  const b = new BrowserBackend(() => inProcessWorker());
  backends.push(b);
  return b;
}

describe('the sample statement', () => {
  const sample = statement(readFileSync('../fixtures/sample-statement.csv', 'utf8'));

  test('holds 900 and releases 11,550, between 0 and 900 still there', async () => {
    const r = await calculate(backend(), sample, [{ index: 1, amount: 90_000 }]);
    expect(r).toMatchObject({
      balance: 1_245_000,
      disputed: 90_000,
      hold: 90_000,
      release: 1_155_000,
      low: 0,
      high: 90_000,
      still: { victims_first: 0, oldest_first: 90_000, proportional: 42_381 },
    });
    expect(r.lines.map((l) => [l.index, l.inDisputed, l.outDisputed])).toEqual([
      [1, 90_000, 0],
      [2, 0, 90_000],
      [3, 0, 0],
      [4, 0, 0],
    ]);
  });
});

test.each([
  ['a smaller disputed part of a credit', `${HEAD}1/1/2026,open,,,0\n2/1/2026,in,,5000,5000\n3/1/2026,out,1000,,4000`, [{ index: 1, amount: 300_000 }], 300_000, 100_000],
  ['more disputed than is left', `${HEAD}1/1/2026,in,,5000,5000\n2/1/2026,out,3800,,1200`, [{ index: 0, amount: 500_000 }], 120_000, 0],
  ['two disputed credits', `${HEAD}1/1/2026,open,,,3500\n2/1/2026,a,,900,4400\n3/1/2026,b,,600,5000`, [{ index: 1, amount: 90_000 }, { index: 2, amount: 60_000 }], 150_000, 350_000],
])('%s', async (_, text, picks, hold, release) => {
  const r = await calculate(backend(), statement(text), picks);
  expect(r).toMatchObject({ hold, release });
});

test('keeps each side of a statement of thousands of rows apart, in row order', () => {
  const lines = [HEAD.trim()];
  for (let i = 1; i <= 2500; i++) lines.push(`1/1/2026,in,,2,${i * 2 - (i - 1)}`, `1/1/2026,out,1,,${i}`);
  const { payments, reports } = buildLedger(statement(lines.join('\n')), [{ index: 0, amount: 100 }]);
  const others = new Set(payments.map((p) => (p[1] === 1000 ? p[2] : p[1])));
  expect(others.size).toBe(5000);
  expect([...others].every((a) => a >= FROM_BASE && a < TO_BASE + 1_000_000)).toBe(true);
  expect(reports).toEqual([12]);
  const times = payments.map((p) => p[4]);
  expect([...times].sort((a, b) => a - b)).toEqual(times);
});

test('an overdrawn account has nothing to hold or release', async () => {
  const r = await calculate(backend(), statement(`${HEAD}1/1/2026,in,,5,5\n2/1/2026,out,10,,-5`), [{ index: 0, amount: 500 }]);
  expect(r).toMatchObject({ hold: 0, release: 0 });
});

describe('the letter', () => {
  const fields = {
    last4: '4821',
    complaint: 'C-77',
    credits: [{ amount: 90_000, date: '1 Dec 2026', reference: '700000000003' }],
    balance: 1_245_000,
    hold: 90_000,
    release: 1_155_000,
  };

  test('says what is disputed, what to hold and what to release', () => {
    const text = buildLetter(fields);
    expect(text).toContain('Subject: Request to limit the hold on account ending 4821 to the disputed amount');
    expect(text).toContain('A hold has been placed on my account ending 4821. Complaint number: C-77.');
    expect(text).toContain('The disputed credit is ₹900, received on 1 Dec 2026, reference 700000000003.');
    expect(text).toContain('My balance is ₹12,450. I request that the hold be limited to ₹900, and that the\nremaining ₹11,550 be released.');
    expect(text.endsWith('Name:\nDate:\nSignature:')).toBe(true);
  });

  test('leaves no blank lines, gaps or "undefined" where a field is empty', () => {
    const text = buildLetter({ ...fields, last4: ' ', complaint: '', credits: [{ ...fields.credits[0], reference: '' }] });
    expect(text).toContain('Subject: Request to limit the hold on my account to the disputed amount\n');
    expect(text).toContain('A hold has been placed on my account.\nThe disputed credit is ₹900, received on 1 Dec 2026.\n');
    expect(text).not.toMatch(/undefined|ending|Complaint|reference \.|\n\n\n| \.|\{/);
  });

  test('lists several disputed credits', () => {
    const text = buildLetter({ ...fields, credits: [fields.credits[0], { amount: 60_000, date: '2 Dec 2026', reference: '' }] });
    expect(text).toContain('The disputed credits are:\n- ₹900, received on 1 Dec 2026, reference 700000000003\n- ₹600, received on 2 Dec 2026\n');
  });
});
