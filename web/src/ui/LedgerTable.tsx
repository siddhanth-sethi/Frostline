import type { ReactNode } from 'react';

export interface Column {
  head: string;
  numeric?: boolean;
}
export interface Row {
  key: string | number;
  /** The row holds stolen money. It gets a pale wash; its cells must say so in words too. */
  stolen?: boolean;
  cells: ReactNode[];
}

/** A table ruled like a passbook: amounts on the right, header that stays put. */
export function LedgerTable({ caption, columns, rows }: { caption: string; columns: Column[]; rows: Row[] }) {
  return (
    // A scrolling region needs to be reachable by keyboard.
    <div className="table-wrap" tabIndex={0} role="region" aria-label={caption}>
      <table className="ledger">
        <caption className="sr-note">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.head} scope="col" className={c.numeric ? 'num' : undefined}>
                {c.head}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key} data-stolen={r.stolen ? 'true' : undefined}>
              {r.cells.map((cell, i) =>
                i === 0 ? (
                  <th key={i} scope="row">
                    {cell}
                  </th>
                ) : (
                  <td key={i} className={columns[i]?.numeric ? 'num' : undefined}>
                    {cell}
                  </td>
                ),
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
