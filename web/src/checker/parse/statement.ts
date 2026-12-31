// From cells to a statement: find the headings, read each row, put the rows in time order
// and check that every balance follows from the one before it.
import { parseAmount } from './amount.ts';
import { compareDays, parseDate, type Day } from './date.ts';

export const COLUMNS = ['date', 'details', 'reference', 'debit', 'credit', 'amount', 'type', 'balance'] as const;
export type Column = (typeof COLUMNS)[number];
export type Mapping = Partial<Record<Column, number>>;

export interface Table {
  headers: string[];
  rows: string[][];
  /** The line of the file the first row is on. */
  firstLine: number;
  mapping: Mapping;
}

export interface Entry {
  line: number;
  date: Day;
  details: string;
  reference: string;
  debit: number;
  credit: number;
  balance: number;
}

export interface Problem {
  line: number;
  reason: string;
}

export interface Statement {
  /** Oldest first. */
  entries: Entry[];
  /** The balance before the first entry. */
  opening: number;
  /** The balance after the last one. */
  balance: number;
  problems: Problem[];
  /** Lines where the previous balance + credit - debit is not the balance. */
  mismatches: number[];
  /** The file listed the newest first. */
  reversed: boolean;
}

export type Built =
  | { ok: true; statement: Statement }
  | { ok: false; error: string; problems: Problem[]; mismatches: number[] };

// Tried in this order, so "Dr/Cr" is a type before "^dr" can call it a debit.
const PATTERNS: [Column, RegExp][] = [
  ['date', /date/i],
  ['type', /^(dr\/cr|cr\/dr|type)$/i],
  ['details', /narration|description|particulars|remarks|details/i],
  ['reference', /ref|utr|chq|cheque/i],
  ['balance', /balance/i],
  ['amount', /^amount/i],
  ['debit', /withdraw|debit|^dr/i],
  ['credit', /deposit|credit|^cr/i],
];

export function guessMapping(headers: string[]): Mapping {
  const mapping: Mapping = {};
  headers.forEach((header, i) => {
    const found = PATTERNS.find(([column, pattern]) => mapping[column] === undefined && pattern.test(header.trim()));
    if (found) mapping[found[0]] = i;
  });
  return mapping;
}

/** The header row is the first of 40 rows that names at least three things we know. */
export function findTable(cells: string[][]): { ok: true; table: Table } | { ok: false; error: string } {
  for (let i = 0; i < Math.min(40, cells.length); i++) {
    const mapping = guessMapping(cells[i]);
    if (Object.keys(mapping).length >= 3) {
      return { ok: true, table: { headers: cells[i], rows: cells.slice(i + 1), firstLine: i + 2, mapping } };
    }
  }
  return {
    ok: false,
    error: 'No row of column headings was found. The statement needs headings such as Date, Debit, Credit and Balance.',
  };
}

interface Money {
  debit: number;
  credit: number;
}

function money(cell: (c: Column) => string, m: Mapping): Money | string {
  const read = (c: Column) => {
    const text = m[c] === undefined ? '' : cell(c);
    return { text, amount: parseAmount(text) };
  };
  if (m.amount === undefined) {
    const debit = read('debit');
    const credit = read('credit');
    for (const part of [debit, credit]) {
      if (!part.amount) return `The amount "${part.text}" cannot be read.`;
    }
    return { debit: Math.abs(debit.amount!.paise), credit: Math.abs(credit.amount!.paise) };
  }
  const { text, amount } = read('amount');
  if (!amount) return `The amount "${text}" cannot be read.`;
  const size = Math.abs(amount.paise);
  if (size === 0) return { debit: 0, credit: 0 };
  let way = amount.mark;
  if (m.type !== undefined) {
    const type = cell('type').trim().toLowerCase();
    way = type.startsWith('c') ? 'cr' : type.startsWith('d') ? 'dr' : null;
    if (!way) return 'It is not clear whether this is a debit or a credit.';
  }
  way ??= amount.paise < 0 ? 'dr' : 'cr';
  return way === 'cr' ? { debit: 0, credit: size } : { debit: size, credit: 0 };
}

const misses = (entries: Entry[]) =>
  entries.filter((e, i) => i > 0 && entries[i - 1].balance + e.credit - e.debit !== e.balance).map((e) => e.line);

export function buildStatement(table: Table, mapping: Mapping): Built {
  const fail = (error: string, problems: Problem[] = [], mismatches: number[] = []): Built => ({
    ok: false,
    error,
    problems,
    mismatches,
  });
  const { date, balance, debit, credit, amount } = mapping;
  if (date === undefined || balance === undefined || (debit === undefined && credit === undefined && amount === undefined)) {
    return fail('Choose the date, balance and amount columns.');
  }

  let entries: Entry[] = [];
  const problems: Problem[] = [];
  table.rows.forEach((row, i) => {
    const line = table.firstLine + i;
    const cell = (c: Column) => (mapping[c] === undefined ? '' : (row[mapping[c]!] ?? ''));
    const when = parseDate(cell('date'));
    if (!when) {
      // Totals and footers have no date. A date with digits that will not read is a problem.
      if (/\d/.test(cell('date'))) problems.push({ line, reason: `The date "${cell('date')}" cannot be read.` });
      return;
    }
    const moved = money(cell, mapping);
    if (typeof moved === 'string') return void problems.push({ line, reason: moved });
    const after = parseAmount(cell('balance'));
    if (!after || cell('balance').trim() === '') return void problems.push({ line, reason: 'This row has no balance.' });
    entries.push({
      line,
      date: when,
      details: cell('details'),
      reference: cell('reference'),
      ...moved,
      balance: after.mark === 'dr' ? -Math.abs(after.paise) : after.paise,
    });
  });
  if (entries.length === 0) return fail('No rows with a date and a balance were found.', problems);

  const order = compareDays(entries[0].date, entries[entries.length - 1].date);
  // All on one day: take the direction in which the balances add up.
  const reversed = order > 0 || (order === 0 && misses([...entries].reverse()).length < misses(entries).length);
  if (reversed) entries = entries.reverse();

  const mismatches = misses(entries);
  if (mismatches.length > 0.2 * (entries.length - 1)) {
    return fail("These rows don't add up. Check the columns, or use a complete statement.", problems, mismatches);
  }
  const first = entries[0];
  return {
    ok: true,
    statement: {
      entries,
      opening: first.balance - first.credit + first.debit,
      balance: entries[entries.length - 1].balance,
      problems,
      mismatches,
      reversed,
    },
  };
}
