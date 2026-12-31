// @vitest-environment node
// TESTING T19: reading statements.
import { readFileSync } from 'node:fs';
import * as fc from 'fast-check';
import { describe, expect, test } from 'vitest';
import writeXlsxFile from 'write-excel-file/node';
import { parseAmount } from '../../src/checker/parse/amount.ts';
import { formatDate, parseDate } from '../../src/checker/parse/date.ts';
import { decode, parseDelimited } from '../../src/checker/parse/delimited.ts';
import { buildStatement, findTable, guessMapping, type Built } from '../../src/checker/parse/statement.ts';
import { tableFromXlsx, tidyNumber } from '../../src/checker/parse/xlsx.ts';

const file = (name: string) => readFileSync(`../fixtures/checker/${name}`);
function read(bytes: Uint8Array | string): Built {
  const found = findTable(parseDelimited(typeof bytes === 'string' ? bytes : decode(bytes)));
  if (!found.ok) return { ok: false, error: found.error, problems: [], mismatches: [] };
  return buildStatement(found.table, found.table.mapping);
}
const statement = (bytes: Uint8Array | string) => {
  const built = read(bytes);
  if (!built.ok) throw new Error(built.error);
  return built.statement;
};
/** The four payments every format variant describes: [date, out, in, balance] in paise. */
const RAVI = [
  ['1 Dec 2026', 0, 90_000, 1_890_000],
  ['1 Dec 2026', 1_000_000, 0, 890_000],
  ['2 Dec 2026', 0, 240_000, 1_130_000],
  ['2 Dec 2026', 0, 115_000, 1_245_000],
];
const rows = (bytes: Uint8Array | string) =>
  statement(bytes).entries.map((e) => [formatDate(e.date), e.debit, e.credit, e.balance]);

describe('amounts', () => {
  test.each([
    ['1,23,456.78', 12_345_678],
    ['₹ 900', 90_000],
    ['900.5', 90_050],
    ['1,000.00 Cr', 100_000],
    ['', 0],
    ['-', 0],
    ['Rs. 45.05', 4_505],
    ['INR 7', 700],
    ['.50', 50],
    ['-500', -50_000],
    ['+500', 50_000],
  ])('%j is %i paise', (text, paise) => {
    expect(parseAmount(text)?.paise).toBe(paise);
  });

  test.each(['(500.00)', '12.345', 'abc', '1.2.3', '.', '1234567890123456', 'Cr'])('%j is refused', (text) => {
    expect(parseAmount(text)).toBeNull();
  });

  test('keeps the Cr or Dr mark', () => {
    expect(parseAmount('10,000.00 Dr')).toEqual({ paise: 1_000_000, mark: 'dr' });
    expect(parseAmount('5 (CR)')).toEqual({ paise: 500, mark: 'cr' });
    expect(parseAmount('5')).toEqual({ paise: 500, mark: null });
  });
});

describe('dates', () => {
  test.each([
    ['05/12/2026', '5 Dec 2026'],
    ['05-12-26', '5 Dec 2026'],
    ['5-Dec-2026', '5 Dec 2026'],
    ['05 December 2026', '5 Dec 2026'],
    ['2026-12-05', '5 Dec 2026'],
    ['2026-12-05 23:59:01', '5 Dec 2026'],
    ['05/12/2026 9:05 PM', '5 Dec 2026'],
    ['29-Feb-2024', '29 Feb 2024'],
  ])('%j is %s, day before month', (text, shown) => {
    expect(formatDate(parseDate(text)!)).toBe(shown);
  });

  test.each(['29-Feb-2026', '32/12/2026', '01/13/2026', '00/01/2026', '5-Foo-2026', 'Total', '', '12/2026'])(
    '%j is not a date',
    (text) => expect(parseDate(text)).toBeNull(),
  );
});

describe('statement files', () => {
  test.each([
    'comma.csv', 'tab.tsv', 'semicolon.csv', 'drcr-type.csv', 'newest-first.csv', 'two-digit-years.csv',
    'blank-rows.csv', 'amounts-cr.csv', 'crlf-total.csv', 'quoted-commas.csv', 'utf16.csv',
  ])('%s gives the same four payments', (name) => {
    expect(rows(file(name))).toEqual(RAVI);
    expect(statement(file(name))).toMatchObject({ opening: 1_800_000, balance: 1_245_000, problems: [], mismatches: [] });
  });

  test('the sample reads, with its opening row', () => {
    const s = statement(readFileSync('../fixtures/sample-statement.csv'));
    expect(s.entries).toHaveLength(5);
    expect(s).toMatchObject({ opening: 1_800_000, balance: 1_245_000 });
    expect(s.entries[1].reference).toBe('700000000003');
  });

  test('newest first is turned round', () => {
    expect(statement(file('newest-first.csv')).reversed).toBe(true);
    expect(statement(file('comma.csv')).reversed).toBe(false);
  });

  test('keeps commas, quotes, line breaks and markup inside a description as text', () => {
    const s = statement(file('quoted-commas.csv'));
    expect(s.entries[1].details).toBe('Wholesaler, Sharma "and" Sons\nsecond line');
    expect(s.entries[3].details).toBe('<img src=x onerror=alert(1)>');
  });

  test('when every row has the same date, the balances show which way round it is', () => {
    const s = statement('Date,Narration,Debit,Credit,Balance\n1/1/2026,b,,5,20\n1/1/2026,a,,5,15\n');
    expect(s.reversed).toBe(true);
    expect(s.entries.map((e) => e.details)).toEqual(['a', 'b']);
  });

  test('lists rows it cannot read, and stops if they break the balances too often', () => {
    const s = statement(file('one-bad-row.csv'));
    expect(s.problems).toEqual([
      { line: 11, reason: 'The date "32/12/2026" cannot be read.' },
      { line: 12, reason: 'The amount "abc" cannot be read.' },
    ]);
    expect(s.mismatches).toEqual([13]);
  });

  test('one wrong balance is listed and the rest still reads', () => {
    const s = statement(file('one-wrong-balance.csv'));
    expect(s.mismatches).toEqual([11, 12]);
    expect(s.entries).toHaveLength(12);
  });

  test('many wrong balances stop it', () => {
    expect(read(file('many-wrong-balances.csv'))).toMatchObject({
      ok: false,
      error: "These rows don't add up. Check the columns, or use a complete statement.",
      mismatches: [3, 4],
    });
  });

  test('says so when there is no header row', () => {
    expect(read(file('missing-header.csv'))).toMatchObject({ ok: false, error: expect.stringContaining('column headings') });
  });

  test('says which columns it still needs', () => {
    expect(read('Date,Narration,Balance\n1/1/2026,x,5\n')).toMatchObject({ ok: false, error: expect.stringContaining('Choose') });
    const table = findTable(parseDelimited('Date,Narration,Debit,Balance\n1/1/2026,x,1,5\n'));
    if (!table.ok) throw new Error(table.error);
    expect(buildStatement(table.table, { date: 0, balance: 3 })).toMatchObject({ ok: false, error: expect.stringContaining('Choose') });
  });

  test('says so when there is nothing to read', () => {
    expect(read('Date,Narration,Debit,Credit,Balance\n')).toMatchObject({ ok: false, error: 'No rows with a date and a balance were found.' });
  });

  test('an amount without a Dr or Cr mark uses its sign, and a row with neither is listed', () => {
    const s = statement('Date,Details,Amount,Balance\n1/1/2026,in,5,105\n2/1/2026,out,-5,100\n3/1/2026,marked,5 Cr,105\n');
    expect(s.entries.map((e) => [e.debit, e.credit])).toEqual([[0, 500], [500, 0], [0, 500]]);
    const t = statement('Date,Details,Amount,Type,Balance\n1/1/2026,a,5,CR,105\n2/1/2026,b,5,??,110\n3/1/2026,c,5,CR,115\n4/1/2026,d,5,CR,120\n5/1/2026,e,5,CR,125\n6/1/2026,f,5,CR,130\n7/1/2026,g,5,CR,135\n');
    expect(t.problems[0].reason).toContain('debit or a credit');
  });

  test('an overdrawn balance is negative, and a row with no balance is listed', () => {
    const s = statement('Date,Details,Debit,Credit,Balance\n1/1/2026,a,5,,5 Dr\n2/1/2026,b,,10,5 Cr\n3/1/2026,c,,1,\n4/1/2026,d,,1,6\n5/1/2026,e,,1,7\n6/1/2026,f,,1,8\n7/1/2026,g,,1,9\n');
    expect(s.entries[0].balance).toBe(-500);
    expect(s.problems).toEqual([{ line: 4, reason: 'This row has no balance.' }]);
  });

  test('reads 50,000 rows', () => {
    const lines = ['Date,Narration,Debit,Credit,Balance'];
    for (let i = 1; i <= 50_000; i++) lines.push(`01/12/2026,Sale ${i},,1.00,${1000 + i}.00`);
    const s = statement(lines.join('\n'));
    expect(s.entries).toHaveLength(50_000);
    expect(s.balance).toBe(5_100_000);
  }, 30_000);

  test('reads an Excel file, with date cells and number cells', async () => {
    const head = ['Date', 'Narration', 'Ref No', 'Debit', 'Credit', 'Balance'].map((value) => ({ value }));
    const row = (day: number, text: string, debit: number | null, credit: number | null, balance: number) => [
      { value: new Date(Date.UTC(2026, 11, day)), type: Date, format: 'dd/mm/yyyy' },
      { value: text },
      { value: '' },
      debit === null ? null : { value: debit, type: Number },
      credit === null ? null : { value: credit, type: Number },
      { value: balance, type: Number },
    ];
    const sheet = [head, row(1, 'a', null, 900, 18900), row(1, 'b', 10000, null, 8900), row(2, 'c', null, 2400, 11300), row(2, 'd', null, 1150, 12450)];
    const bytes = await writeXlsxFile(sheet as never).toBuffer();
    const found = findTable(await tableFromXlsx(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer));
    if (!found.ok) throw new Error(found.error);
    const built = buildStatement(found.table, found.table.mapping);
    if (!built.ok) throw new Error(built.error);
    expect(built.statement.entries.map((e) => [formatDate(e.date), e.debit, e.credit, e.balance])).toEqual(RAVI);
  });
});

describe('columns', () => {
  test('are guessed from the headings, and Dr/Cr is a type, not a debit', () => {
    expect(guessMapping(['Txn Date', 'Value Date', 'Narration', 'Chq/Ref No', 'Withdrawal Amt', 'Deposit Amt', 'Closing Balance'])).toEqual({
      date: 0, details: 2, reference: 3, debit: 4, credit: 5, balance: 6,
    });
    expect(guessMapping(['Date', 'Particulars', 'Amount', 'CR/DR', 'Balance'])).toEqual({
      date: 0, details: 1, amount: 2, type: 3, balance: 4,
    });
  });
});

// Random statements written out and read back give the same rows.
test('what is written out reads back the same', () => {
  const money = (p: number) => `${Math.trunc(p / 100)}.${String(p % 100).padStart(2, '0')}`;
  const row = fc.record({
    details: fc.string({ unit: 'grapheme-ascii', maxLength: 20 }).map((s) => s.trim()),
    credit: fc.boolean(),
    paise: fc.integer({ min: 1, max: 10_000_000 }),
    later: fc.integer({ min: 0, max: 3 }),
  });
  fc.assert(
    fc.property(fc.array(row, { minLength: 2, maxLength: 30 }), fc.constantFrom(',', ';', '\t', '|'), (list, sep) => {
      let balance = 1_000_000_000;
      let day = 1;
      const quote = (s: string) => `"${s.replaceAll('"', '""')}"`;
      const lines = [['Date', 'Narration', 'Debit', 'Credit', 'Balance'].join(sep)];
      const want = list.map((r) => {
        day = Math.min(28, day + r.later);
        balance += r.credit ? r.paise : -r.paise;
        const debit = r.credit ? 0 : r.paise;
        const credit = r.credit ? r.paise : 0;
        lines.push([`${day}/3/2026`, quote(r.details), debit ? money(debit) : '', credit ? money(credit) : '', money(balance)].join(sep));
        return [r.details, debit, credit, balance];
      });
      const s = statement(lines.join('\n'));
      const got = s.entries.map((e) => [e.details, e.debit, e.credit, e.balance]);
      expect(s.reversed ? [...got].reverse() : got).toEqual(s.reversed ? [...want].reverse() : want);
      expect(s.mismatches).toEqual([]);
    }),
    { numRuns: 200 },
  );
});

test.each([
  ['8900.1000000000004', '8900.1'],
  ['8900.0999999999996', '8900.1'],
  ['18899.999999999996', '18900'],
  ['-0.99999999999', '-1'],
  ['100', '100'],
  ['12.345', '12.345'],
  ['1000000', '1000000'],
])('Excel number %s reads as %s', (raw, tidy) => {
  expect(tidyNumber(raw)).toBe(tidy);
});
