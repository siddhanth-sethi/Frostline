import type { RuleName, TraceResult } from '../engine/types.ts';
import { RULES } from '../engine/types.ts';
import { nameOf } from '../lib/names.ts';
import { Amount } from '../ui/Amount.tsx';
import { Select } from '../ui/fields.tsx';
import { MarkBar } from '../ui/MarkBar.tsx';

export const RULE_WORDS: Record<RuleName, string> = {
  victims_first: "Victims' money leaves first",
  oldest_first: 'Oldest money leaves first',
  proportional: 'Every payment carries the same mix',
};

function Total({ label, paise, stolen }: { label: string; paise: number | null; stolen?: boolean }) {
  return (
    <div>
      <p className="small quiet">{label}</p>
      <p className="big-amount">{paise === null ? '—' : <Amount paise={paise} stolen={stolen} />}</p>
    </div>
  );
}

export interface PanelProps {
  result: TraceResult | null;
  marked: boolean;
  highlight: boolean;
  rule: RuleName;
  onRule: (rule: RuleName) => void;
}

export function Panel({ result, marked, highlight, rule, onRule }: PanelProps) {
  const totals = marked && result ? result.totals : null;
  return (
    <aside className="stack" aria-label="Totals">
      <div className={highlight ? 'stack highlight' : 'stack'}>
        <Total label="Freeze every account" paise={totals?.balances ?? null} />
        <Total label="Hold only the stolen" paise={totals?.held ?? null} stolen />
      </div>
      <Total label="Withdrawn" paise={totals?.withdrawn ?? null} stolen />
      {!marked && <p className="small quiet">The bank can't see anything yet.</p>}
      <Select label="Rule" value={rule} onChange={(e) => onRule(e.target.value as RuleName)}>
        {RULES.map((r, i) => (
          <option key={r} value={r}>
            {i + 1}. {RULE_WORDS[r]}
          </option>
        ))}
      </Select>
      {result && (
        <ul aria-label="Accounts" className="stack">
          {result.accounts.slice(0, 12).map((a) => (
            <li key={a.no} className="small">
              <div className="row" style={{ justifyContent: 'space-between' }}>
                <span>{nameOf(a.no)}</span>
                {!marked ? (
                  <Amount paise={a.balance} />
                ) : a.stolen > 0 ? (
                  <span>
                    <span className="stolen-word" data-stolen="true">
                      Hold
                    </span>{' '}
                    <Amount paise={a.stolen} stolen />
                  </span>
                ) : (
                  <span>Nothing</span>
                )}
              </div>
              <MarkBar stolen={marked ? a.stolen : 0} balance={a.balance} />
            </li>
          ))}
          {result.accounts.length > 12 && <li className="small quiet">and {result.accounts.length - 12} more</li>}
        </ul>
      )}
    </aside>
  );
}
