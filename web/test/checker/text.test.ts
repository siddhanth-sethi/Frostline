// The small rules of reading text and dates, one at a time.
import { describe, expect, test } from 'vitest';
import { compareDays, formatDate, istMidnight, parseDate } from '../../src/checker/parse/date.ts';
import { decode, delimiterOf, parseDelimited } from '../../src/checker/parse/delimited.ts';

const utf16 = (text: string, bigEndian: boolean, mark: boolean) => {
  const bytes: number[] = [];
  for (const unit of (mark ? '\ufeff' : '') + text) {
    const code = unit.charCodeAt(0);
    bytes.push(...(bigEndian ? [code >> 8, code & 255] : [code & 255, code >> 8]));
  }
  return new Uint8Array(bytes);
};

describe('decode', () => {
  const long = 'Date,Narration,Debit,Credit,Balance\n1/1/2026,a,,5,5\n';

  test.each([
    ['UTF-8', new TextEncoder().encode(long)],
    ['UTF-8 with a mark', new TextEncoder().encode(`\ufeff${long}`)],
    ['UTF-16 little-endian with a mark', utf16(long, false, true)],
    ['UTF-16 big-endian with a mark', utf16(long, true, true)],
    ['UTF-16 little-endian without one', utf16(long, false, false)],
    ['UTF-16 big-endian without one', utf16(long, true, false)],
  ])('reads %s', (_, bytes) => {
    expect(decode(bytes)).toBe(long);
  });

  test('a few zero bytes do not make a file UTF-16', () => {
    const text = `ab\0\0\0cd`;
    expect(decode(new TextEncoder().encode(text))).toBe(text);
    expect(decode(new TextEncoder().encode('₹ 900'))).toBe('₹ 900');
    expect(decode(new Uint8Array())).toBe('');
  });
});

describe('delimiterOf', () => {
  test.each([
    ['a\tb\tc', '\t'],
    ['a;b;c', ';'],
    ['a|b|c', '|'],
    ['a,b,c', ','],
    ['abc', ','],
    ['', ','],
  ])('%j uses %j', (text, delimiter) => {
    expect(delimiterOf(text)).toBe(delimiter);
  });

  test('ignores what is inside quotes', () => {
    expect(delimiterOf('"a;;;;",b,c')).toBe(',');
  });

  test('does not count the commas of 1,23,456 when another delimiter is there', () => {
    expect(delimiterOf('a\tb\n1,23,456.78\t1,000')).toBe('\t');
    expect(delimiterOf('a|b\n10,00,000|2,000')).toBe('|');
    // Three digits or more after the group: not Indian grouping, so it is a real comma.
    expect(delimiterOf('5,1000,2000,3000;x')).toBe(',');
  });

  test('looks only at the first ten lines', () => {
    expect(delimiterOf(`${'a,b\n'.repeat(10)}${';;;;;;;;;;;;;;;;;;;;;;;;;\n'.repeat(5)}`)).toBe(',');
  });
});

describe('parseDelimited', () => {
  test.each([
    ['a,b\nc,d', [['a', 'b'], ['c', 'd']]],
    ['a,b\n', [['a', 'b']]],
    ['a,b\r\nc,d\r\n', [['a', 'b'], ['c', 'd']]],
    ['a,\n,b', [['a', ''], ['', 'b']]],
    ['a,b,', [['a', 'b', '']]],
    ['a\n\nb', [['a'], [''], ['b']]],
    [' a , b ', [['a', 'b']]],
    ['"x,y",z', [['x,y', 'z']]],
    ['  "x,y" ,z', [['x,y', 'z']]],
    ['"he said ""hi""",1', [['he said "hi"', '1']]],
    ['"two\r\nlines",1', [['two\nlines', '1']]],
    ['5" pipe,1', [['5" pipe', '1']]],
    ['"never closed,1\n2', [['never closed,1\n2']]],
    ['', []],
    ['x', [['x']]],
  ])('%j', (text, rows) => {
    expect(parseDelimited(text, ',')).toEqual(rows);
  });
});

describe('dates, at their edges', () => {
  test.each([
    ['1/1/1970', '1 Jan 1970'],
    ['31/12/2200', '31 Dec 2200'],
    ['5.6.2026', '5 Jun 2026'],
    ['5 6 2026', '5 Jun 2026'],
    ['5, Jun, 2026', null],
    ['5 Jun, 2026', '5 Jun 2026'],
    ['2026-1-2', '2 Jan 2026'],
    ['2026-12-05T09:05', '5 Dec 2026'],
    ['05/12/2026 09:05:30.250', '5 Dec 2026'],
    ['05/12/2026 9:05 a.m.', '5 Dec 2026'],
    ['  05/12/2026  ', '5 Dec 2026'],
    ['31/12/1969', null],
    ['1/1/2201', null],
    ['05/12/202', null],
    ['105/12/2026', null],
    ['05/12/2026 x', null],
    ['x 05/12/2026', null],
    ['2026-12-05x', null],
    ['5 Ju 2026', null],
  ])('%j', (text, shown) => {
    const day = parseDate(text);
    expect(day && formatDate(day)).toBe(shown);
  });

  test('every month has its name', () => {
    const names = Array.from({ length: 12 }, (_, i) => formatDate(parseDate(`1/${i + 1}/2026`)!).split(' ')[1]);
    expect(names).toEqual(['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']);
    expect(formatDate(parseDate('2-september-2026')!)).toBe('2 Sep 2026');
  });

  test('midnight in India is half past six the evening before in UTC', () => {
    expect(istMidnight({ year: 2026, month: 12, day: 1 })).toBe(Date.UTC(2026, 10, 30, 18, 30));
  });

  test('days compare by year, then month, then day', () => {
    const d = (year: number, month: number, day: number) => ({ year, month, day });
    expect(compareDays(d(2025, 12, 31), d(2026, 1, 1))).toBeLessThan(0);
    expect(compareDays(d(2026, 2, 1), d(2026, 1, 31))).toBeGreaterThan(0);
    expect(compareDays(d(2026, 2, 2), d(2026, 2, 1))).toBeGreaterThan(0);
    expect(compareDays(d(2026, 2, 2), d(2026, 2, 2))).toBe(0);
  });
});
