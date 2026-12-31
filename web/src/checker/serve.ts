// What the checker's Web Worker does: turn a file or pasted text into a statement.
import { decode, parseDelimited } from './parse/delimited.ts';
import { buildStatement, findTable, type Built, type Mapping, type Table } from './parse/statement.ts';
import { tableFromXlsx } from './parse/xlsx.ts';

export type Source = { kind: 'text'; text: string } | { kind: 'file'; name: string; bytes: ArrayBuffer };

export type CheckerRequest = { id: number } & ({ type: 'read'; source: Source } | { type: 'build'; mapping: Mapping });

export interface Read {
  headers: string[];
  mapping: Mapping;
  built: Built;
}
export type CheckerReply = { id: number } & ({ result: Read | Built } | { error: string });

export const PDF_MESSAGE =
  "PDF isn't supported yet. Copy the table and paste it here, or download the statement as Excel from your bank.";

async function cellsOf(source: Source): Promise<string[][]> {
  if (source.kind === 'text') return parseDelimited(source.text);
  const bytes = new Uint8Array(source.bytes);
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (/\.pdf$/i.test(source.name) || starts(0x25, 0x50, 0x44, 0x46)) throw new Error(PDF_MESSAGE);
  if (starts(0xd0, 0xcf, 0x11, 0xe0)) throw new Error('Old .xls files are not supported. Save it as .xlsx or CSV.');
  if (starts(0x50, 0x4b)) {
    try {
      return await tableFromXlsx(source.bytes);
    } catch {
      throw new Error('This Excel file could not be read. Try saving it as CSV.');
    }
  }
  return parseDelimited(decode(bytes));
}

export function serveChecker(post: (reply: CheckerReply) => void) {
  // The cells stay here, so changing a column doesn't send the whole file back and forth.
  let table: Table | null = null;
  return async (request: CheckerRequest): Promise<void> => {
    const { id } = request;
    try {
      if (request.type === 'read') {
        table = null;
        const found = findTable(await cellsOf(request.source));
        if (!found.ok) throw new Error(found.error);
        table = found.table;
        post({ id, result: { headers: table.headers, mapping: table.mapping, built: buildStatement(table, table.mapping) } });
      } else {
        if (!table) throw new Error('Add a statement first.');
        post({ id, result: buildStatement(table, request.mapping) });
      }
    } catch (e) {
      post({ id, error: e instanceof Error ? e.message : 'The file could not be read.' });
    }
  };
}
