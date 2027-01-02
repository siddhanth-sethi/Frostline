// The guessed columns, each in a select so the person can fix them, and the rows that fail.
import { Select } from '../../ui/fields.tsx';
import { Notice } from '../../ui/Notice.tsx';
import type { Built, Column, Mapping } from '../parse/statement.ts';
import { COLUMNS } from '../parse/statement.ts';

const NAMES: Record<Column, string> = {
  date: 'Date',
  details: 'Description',
  reference: 'Reference',
  debit: 'Debit (money out)',
  credit: 'Credit (money in)',
  amount: 'Amount, if in one column',
  type: 'Dr or Cr, if in its own column',
  balance: 'Balance',
};

const SHOWN = 20;
const some = (list: string[]) =>
  list.length > SHOWN ? [...list.slice(0, SHOWN), `and ${list.length - SHOWN} more`] : list;

export function Columns({ headers, mapping, onChange }: { headers: string[]; mapping: Mapping; onChange: (m: Mapping) => void }) {
  return (
    <div className="row" style={{ alignItems: 'flex-end' }}>
      {COLUMNS.map((column) => (
        <Select
          key={column}
          label={NAMES[column]}
          value={mapping[column] ?? ''}
          onChange={(e) => {
            const next = { ...mapping };
            if (e.target.value === '') delete next[column];
            else next[column] = Number(e.target.value);
            onChange(next);
          }}
        >
          <option value="">Not in this file</option>
          {headers.map((h, i) => (
            <option key={i} value={i}>
              {h || `Column ${i + 1}`}
            </option>
          ))}
        </Select>
      ))}
    </div>
  );
}

export function Checks({ built }: { built: Built }) {
  const { problems, mismatches } = built.ok ? built.statement : built;
  return (
    <div className="stack">
      {!built.ok && <Notice role="alert">{built.error}</Notice>}
      {built.ok && (
        <Notice tone={mismatches.length === 0 && problems.length === 0 ? 'good' : 'warn'}>
          {built.statement.entries.length.toLocaleString('en-IN')} rows read.
          {built.statement.reversed && ' The file listed the newest first, so it was turned round.'}
          {mismatches.length === 0 && ' Every balance follows from the one before.'}
        </Notice>
      )}
      {(problems.length > 0 || mismatches.length > 0) && (
        <ul className="small" aria-label="Rows to check">
          {some(problems.map((p) => `Line ${p.line}: ${p.reason}`)).map((text) => (
            <li key={text}>{text}</li>
          ))}
          {some(mismatches.map((line) => `Line ${line}: the balance does not follow from the row before.`)).map((text) => (
            <li key={text}>{text}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
