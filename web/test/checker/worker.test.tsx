// @vitest-environment node
import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { Parser, type ParserWorker } from '../../src/checker/client.ts';
import { PDF_MESSAGE } from '../../src/checker/serve.ts';
import { inProcessParser } from './inProcess.ts';

const parser = () => new Parser(inProcessParser);
const bytes = (name: string) => {
  const file = readFileSync(`../fixtures/${name}`);
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
};
const file = (name: string, data: number[]) => ({ kind: 'file' as const, name, bytes: new Uint8Array(data).buffer });

describe('the parsing worker', () => {
  test('reads a file, then rebuilds when the person changes a column', async () => {
    const p = parser();
    const read = await p.read({ kind: 'file', name: 'sample.csv', bytes: bytes('sample-statement.csv') });
    expect(read.headers[1]).toBe('Narration');
    expect(read.mapping).toMatchObject({ date: 0, debit: 3, credit: 4, balance: 5 });
    expect(read.built.ok).toBe(true);
    const swapped = await p.build({ ...read.mapping, debit: 4, credit: 3 });
    expect(swapped.ok).toBe(false);
    const fixed = await p.build(read.mapping);
    expect(fixed.ok && fixed.statement.balance).toBe(1_245_000);
  });

  test('reads pasted rows', async () => {
    const read = await parser().read({ kind: 'text', text: 'Date\tDebit\tCredit\tBalance\n1/1/2026\t\t5\t105' });
    expect(read.built.ok && read.built.statement.opening).toBe(10_000);
  });

  test.each([
    ['a PDF by name', file('s.pdf', [1, 2]), PDF_MESSAGE],
    ['a PDF by content', file('s.csv', [0x25, 0x50, 0x44, 0x46]), PDF_MESSAGE],
    ['an old Excel file', file('s.xls', [0xd0, 0xcf, 0x11, 0xe0]), 'Old .xls files are not supported. Save it as .xlsx or CSV.'],
    ['a broken Excel file', file('s.xlsx', [0x50, 0x4b, 3, 4]), 'This Excel file could not be read. Try saving it as CSV.'],
    ['text with no headings', { kind: 'text' as const, text: 'hello' }, /column headings/],
  ])('says what is wrong with %s', async (_, source, message) => {
    await expect(parser().read(source)).rejects.toThrow(message);
  });

  test('asks for a statement before columns can change', async () => {
    await expect(parser().build({})).rejects.toThrow('Add a statement first.');
  });

  test('fails what is waiting when the worker breaks or the page closes', async () => {
    const silent: ParserWorker = { onmessage: null, onerror: null, postMessage: () => {}, terminate: () => {} };
    const p = new Parser(() => silent);
    const first = p.build({});
    silent.onerror?.(new Error('x'));
    await expect(first).rejects.toThrow('could not start');
    silent.onmessage?.({ data: { id: 99, error: 'nobody waits' } });
    const second = p.build({});
    p.dispose();
    await expect(second).rejects.toThrow('closed');
  });
});
