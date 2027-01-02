import type { RuleName, TraceResult } from '../engine/types.ts';
import { RULES } from '../engine/types.ts';
import { nameOf } from '../lib/names.ts';
import { Amount } from '../ui/Amount.tsx';
import { Dash } from '../ui/Dash.tsx';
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
      <p>{label}</p>
      <p className="metric">{paise === null ? <Dash meaning="Not known yet" /> : <Amount paise={paise} stolen={stolen} />}</p>
    </div>
  );
}

/** The three figures the story turns on, side by side in one ruled strip. */
export function Totals({ result, marked, highlight }: { result: TraceResult | null; marked: boolean; highlight: boolean }) {
  const totals = marked && result ? result.totals : null;
  return (
    <section className={highlight ? 'strip strip-3 highlight' : 'strip strip-3'} aria-label="Totals">
      <Total label="Freeze every account" paise={totals?.balances ?? null} />
      <Total label="Hold only the stolen" paise={totals?.held ?? null} stolen />
      <Total label="Withdrawn" paise={totals?.withdrawn ?? null} stolen />
    </section>
  );
}

export interface PanelProps {
  result: TraceResult | null;
  marked: boolean;
  rule: RuleName;
  onRule: (rule: RuleName) => void;
}

export function Panel({ result, marked, rule, onRule }: PanelProps) {
  return (
    <aside className="stack" aria-label="Rule and accounts">
      <Select label="Rule" value={rule} onChange={(e) => onRule(e.target.value as RuleName)}>
        {RULES.map((r, i) => (
          <option key={r} value={r}>
            {i + 1}. {RULE_WORDS[r]}
          </option>
        ))}
      </Select>
      {!marked && <p className="quiet">The bank can't see anything yet.</p>}
      {result && (
        <ul aria-label="Accounts" className="accounts">
          {result.accounts.slice(0, 12).map((a) => (
            <li key={a.no} data-stolen={marked && a.stolen > 0 ? 'true' : undefined}>
              <div className="row">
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
          {result.accounts.length > 12 && <li className="quiet">and {result.accounts.length - 12} more</li>}
        </ul>
      )}
    </aside>
  );
}
