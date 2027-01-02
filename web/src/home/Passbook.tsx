// Ravi's shop: a small passbook the visitor can ask three ways. The answers come from the
// engine, on a ledger of its own where the 900 received is the reported payment.
import { useEffect, useState } from 'react';
import { RULE_WORDS } from '../demo/Panel.tsx';
import { RULES, type PaymentTuple, type RuleName } from '../engine/types.ts';
import { useBackend, type BackendFactory } from '../engine/useBackend.ts';
import { formatRupeesRounded } from '../lib/money.ts';
import { Amount } from '../ui/Amount.tsx';
import { Button } from '../ui/Button.tsx';
import { MarkBar } from '../ui/MarkBar.tsx';

const RAVI = 900003;
const SENDER = 900001;
const LEFT = 890_000;
const REPORTED = 3;

export const PASSBOOK_LEDGER: PaymentTuple[] = [
  [1, 2, RAVI, 1_800_000, 1],
  [2, 2, SENDER, 90_000, 1],
  [REPORTED, SENDER, RAVI, 90_000, 2],
  [4, RAVI, 900004, 1_000_000, 3],
];

export function Passbook({ createBackend }: { createBackend?: BackendFactory }) {
  const { backend } = useBackend(createBackend);
  const [answers, setAnswers] = useState<Record<RuleName, number> | null>(null);
  const [chosen, setChosen] = useState<RuleName | null>(null);

  useEffect(() => {
    if (!backend) return;
    let current = true;
    void (async () => {
      try {
        await backend.load(PASSBOOK_LEDGER);
        const out = {} as Record<RuleName, number>;
        for (const rule of RULES) {
          const result = await backend.trace({ rule, reports: [REPORTED] });
          out[rule] = result.accounts.find((a) => a.no === RAVI)!.stolen;
        }
        if (current) setAnswers(out);
      } catch {
        // Without the engine the passbook still reads; only the answers are missing.
      }
    })();
    return () => {
      current = false;
    };
  }, [backend]);

  const stolen = chosen && answers ? answers[chosen] : null;
  return (
    <section className="section" aria-labelledby="passbook-title">
      <h2 id="passbook-title">Ravi's shop</h2>
      <div className="passbook-grid">
        <div>
          <table className="ledger">
            <tbody>
              <tr>
                <th scope="row">Opening balance</th>
                <td className="num">
                  <Amount paise={1_800_000} />
                </td>
              </tr>
              <tr data-stolen="true">
                <th scope="row">
                  Received{' '}
                  <span className="stolen-word" data-stolen="true">
                    stolen
                  </span>
                </th>
                <td className="num">
                  <Amount paise={90_000} stolen />
                </td>
              </tr>
              <tr>
                <th scope="row">Paid wholesaler</th>
                <td className="num">
                  −<Amount paise={1_000_000} />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div className="stack">
          <p id="passbook-question">
            How much of the <Amount paise={LEFT} /> left is stolen?
          </p>
          <div className="stack" role="group" aria-labelledby="passbook-question">
            {RULES.map((rule) => (
              <Button
                key={rule}
                variant="secondary"
                aria-pressed={chosen === rule}
                disabled={!answers}
                onClick={() => setChosen(rule)}
                style={{ width: '100%' }}
              >
                {RULE_WORDS[rule]}
              </Button>
            ))}
          </div>
          <p aria-live="polite" data-testid="passbook-answer">
            {stolen === null ? (
              'Pick a rule.'
            ) : (
              <>
                <span className="metric amount" data-stolen={stolen > 0 ? 'true' : undefined}>
                  {formatRupeesRounded(stolen)}
                </span>{' '}
                is stolen.
              </>
            )}
          </p>
          <MarkBar stolen={stolen ?? 0} balance={LEFT} />
        </div>
      </div>
    </section>
  );
}
