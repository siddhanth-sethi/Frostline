// The trail as a table, for anyone who would rather read it than look at it.
import type { TraceResult } from '../engine/types.ts';
import { nameOf } from '../lib/names.ts';
import { Amount } from '../ui/Amount.tsx';
import { LedgerTable } from '../ui/LedgerTable.tsx';
import type { NameOf } from './words.tsx';

export function AccountTable({ result, marked, name = nameOf }: { result: TraceResult; marked: boolean; name?: NameOf }) {
  return (
    <LedgerTable
      caption="Accounts the money reached"
      columns={[
        { head: 'Account' },
        { head: 'Layer', numeric: true },
        { head: 'Balance', numeric: true },
        { head: 'To hold', numeric: true },
      ]}
      rows={result.accounts.map((a) => ({
        key: a.no,
        stolen: marked && a.stolen > 0,
        cells: [
          name(a.no),
          a.layer,
          <Amount key="b" paise={a.balance} />,
          !marked ? (
            'Not known yet'
          ) : a.stolen > 0 ? (
            <span key="h">
              <span className="stolen-word" data-stolen="true">
                Hold
              </span>{' '}
              <Amount paise={a.stolen} stolen />
            </span>
          ) : (
            'Nothing'
          ),
        ],
      }))}
    />
  );
}
