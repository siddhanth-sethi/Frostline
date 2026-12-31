// Step 3: the figures and the rows behind them.
import { Amount } from '../../ui/Amount.tsx';
import { LedgerTable } from '../../ui/LedgerTable.tsx';
import { Notice } from '../../ui/Notice.tsx';
import type { Calculation } from '../calc.ts';
import { formatDate } from '../parse/date.ts';
import type { Entry } from '../parse/statement.ts';

const SHOWN = 500;

function Figure({ label, paise, disputed }: { label: string; paise: number; disputed?: boolean }) {
  return (
    <div>
      <p className="small quiet">{label}</p>
      <p className="big-amount">
        <Amount paise={paise} stolen={disputed} />
      </p>
    </div>
  );
}

export function Outcome({ entries, result }: { entries: Entry[]; result: Calculation }) {
  const money = (paise: number) => (paise ? <Amount paise={paise} /> : '');
  return (
    <div className="stack">
      <div className="row" style={{ gap: 40, alignItems: 'flex-start' }}>
        <Figure label="Balance" paise={result.balance} />
        <Figure label="Disputed" paise={result.disputed} disputed />
        <Figure label="Ask to hold" paise={result.hold} disputed />
        <Figure label="Ask to release" paise={result.release} />
      </div>
      <p data-testid="range">
        Depending on the rule, between <Amount paise={result.low} stolen /> and <Amount paise={result.high} stolen /> of the
        disputed money is still in this account.
      </p>
      {result.release === 0 && (
        <Notice>
          Your whole balance is within the disputed amount, so this calculation doesn't support releasing any of it.
        </Notice>
      )}
      <LedgerTable
        caption="The disputed credit and every payment after it"
        columns={[
          { head: 'Date' },
          { head: 'Description' },
          { head: 'In', numeric: true },
          { head: 'Out', numeric: true },
          { head: 'Balance', numeric: true },
          { head: 'Of which disputed', numeric: true },
        ]}
        rows={result.lines.slice(0, SHOWN).map(({ index, inDisputed, outDisputed }) => {
          const e = entries[index];
          const disputed = inDisputed || outDisputed;
          return {
            key: index,
            stolen: disputed > 0,
            cells: [
              formatDate(e.date),
              e.details,
              money(e.credit),
              money(e.debit),
              <Amount key="b" paise={e.balance} />,
              disputed ? <Amount key="d" paise={disputed} stolen /> : '',
            ],
          };
        })}
      />
      {result.lines.length > SHOWN && (
        <p className="small quiet">
          {(result.lines.length - SHOWN).toLocaleString('en-IN')} more rows follow in your statement. Attach the statement
          itself to show them.
        </p>
      )}
      <p className="small">This is a calculation, not legal advice. The bank and the police decide.</p>
    </div>
  );
}
