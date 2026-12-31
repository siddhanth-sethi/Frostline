// Step 2: which incoming payment does the bank dispute?
import { useState } from 'react';
import { formatPaise } from '../../lib/money.ts';
import { TextInput } from '../../ui/fields.tsx';
import { MAX_PICKS } from '../calc.ts';
import { formatDate } from '../parse/date.ts';
import type { Entry } from '../parse/statement.ts';

const SHOWN = 50;

/** What the person typed for each picked entry; empty means the whole credit. */
export type Picked = ReadonlyMap<number, string>;

export const describe = (e: Entry) =>
  [formatDate(e.date), e.details, e.reference, formatPaise(e.credit)].filter(Boolean).join(' · ');

export function Choose({
  entries,
  picked,
  errors,
  onPick,
}: {
  entries: Entry[];
  picked: Picked;
  errors: ReadonlyMap<number, string>;
  onPick: (next: Picked) => void;
}) {
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const incoming = entries.map((entry, index) => ({ entry, index })).filter(({ entry }) => entry.credit > 0);
  const matching = incoming.filter(({ entry }) => !needle || describe(entry).toLowerCase().includes(needle));
  // What is already picked stays in sight whatever is typed.
  const shown = [
    ...incoming.filter(({ index }) => picked.has(index)),
    ...matching.filter(({ index }) => !picked.has(index)).slice(0, SHOWN),
  ].sort((a, b) => a.index - b.index);
  const hidden = matching.filter(({ index }) => !shown.some((s) => s.index === index)).length;

  const set = (index: number, value: string | null) => {
    const next = new Map(picked);
    if (value === null) next.delete(index);
    else next.set(index, value);
    onPick(next);
  };

  return (
    <div className="stack">
      <TextInput
        label="Search incoming payments by date, description, reference or amount"
        type="search"
        value={search}
        autoComplete="off"
        onChange={(e) => setSearch(e.target.value)}
      />
      <ul className="stack" aria-label="Incoming payments">
        {shown.map(({ entry, index }) => (
          <li key={index}>
            <label className="row">
              <input
                type="checkbox"
                checked={picked.has(index)}
                disabled={!picked.has(index) && picked.size >= MAX_PICKS}
                onChange={(e) => set(index, e.target.checked ? '' : null)}
                style={{ width: 20, height: 20 }}
              />
              <span>{describe(entry)}</span>
            </label>
            {picked.has(index) && (
              <div style={{ maxWidth: 360, marginLeft: 32 }}>
                <TextInput
                  label="Amount the bank says is disputed (optional)"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder={formatPaise(entry.credit)}
                  value={picked.get(index)}
                  error={errors.get(index)}
                  onChange={(e) => set(index, e.target.value)}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
      {hidden > 0 && <p className="small quiet">{hidden.toLocaleString('en-IN')} more. Search to narrow them down.</p>}
      {incoming.length === 0 && <p>This statement has no incoming payments.</p>}
    </div>
  );
}
