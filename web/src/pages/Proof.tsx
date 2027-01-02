import { useEffect, useState } from 'react';
import { RULE_WORDS } from '../demo/Panel.tsx';
import { OFFICIAL_EXAMPLES, SOURCE_URL } from '../data/official.ts';
import { RULES, type RuleName } from '../engine/types.ts';
import { useBackend, type BackendFactory } from '../engine/useBackend.ts';
import { Benchmarks } from '../proof/Benchmarks.tsx';
import { computeExample, type Computed } from '../proof/compute.ts';
import { Amount } from '../ui/Amount.tsx';
import { Button } from '../ui/Button.tsx';
import { Select } from '../ui/fields.tsx';
import { LedgerTable } from '../ui/LedgerTable.tsx';
import { Notice } from '../ui/Notice.tsx';
import { SiteHeader } from '../ui/SiteHeader.tsx';

const Match = ({ ok }: { ok: boolean }) => <span className="amount">{ok ? '✓ matches' : '✗ differs'}</span>;

function AgainstOfficial({ result: { example, left }, rule }: { result: Computed; rule: RuleName }) {
  return (
    <LedgerTable
      caption={`${example.title}: left in the account for each victim`}
      columns={[
        { head: 'Victim' },
        { head: 'Official answer', numeric: true },
        { head: 'Our answer', numeric: true },
        { head: 'Match' },
      ]}
      rows={example.victims.map((victim, i) => ({
        key: victim,
        cells: [
          victim,
          <Amount key="o" paise={example.shares[i]} />,
          <Amount key="u" paise={left[rule][i]} />,
          <Match key="m" ok={left[rule][i] === example.shares[i]} />,
        ],
      }))}
    />
  );
}

export function Proof({ createBackend }: { createBackend?: BackendFactory }) {
  const { backend, retry } = useBackend(createBackend);
  const [results, setResults] = useState<Computed[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [rule, setRule] = useState<RuleName>('victims_first');

  useEffect(() => {
    if (!backend) return;
    let current = true;
    setFailed(false);
    void (async () => {
      try {
        const out: Computed[] = [];
        for (const example of OFFICIAL_EXAMPLES) out.push(await computeExample(backend, example));
        if (current) setResults(out);
      } catch {
        if (current) setFailed(true);
      }
    })();
    return () => {
      current = false;
    };
  }, [backend]);

  return (
    <>
      <SiteHeader />
      <main className="page">
        <div className="stack">
          <h1>The two official examples, recomputed now</h1>
          <p>
            The Home Ministry's procedure works two examples by hand. Your browser has just worked them again.{' '}
            <a href={SOURCE_URL}>Source: MHA SOP for NCRP-CFCFRMS, Annexure V (PDF)</a>
          </p>
          {failed && (
            <Notice role="alert">
              The engine could not load. <Button onClick={retry}>Try again</Button>
            </Notice>
          )}
          {!failed && !results && <p>Working it out…</p>}
          {results && (
            <>
              {results.map((r) => (
                <section key={r.example.name} className="section stack">
                  <h2>{r.example.title}</h2>
                  <AgainstOfficial result={r} rule="victims_first" />
                </section>
              ))}
              <section className="section stack">
                <h2>First holds against the correct share</h2>
                <p>Banks hold in the order complaints arrive. The officer then has to correct each hold by hand.</p>
                {results.map(({ example, holds }) => (
                  <LedgerTable
                    key={example.name}
                    caption={`${example.title}: first holds and correct shares`}
                    columns={[{ head: 'Victim' }, { head: 'First hold', numeric: true }, { head: 'Correct share', numeric: true }]}
                    rows={example.victims.map((victim, i) => ({
                      key: victim,
                      cells: [victim, <Amount key="h" paise={holds[i]} />, <Amount key="s" paise={example.shares[i]} />],
                    }))}
                  />
                ))}
              </section>
              <section className="section stack">
                <h2>The rule matters</h2>
                <p>
                  The same payments under another rule give another answer. With the oldest money leaving first, B would be
                  left ₹8,873 instead of ₹8,000: the account's own ₹873 goes out before B's money does.
                </p>
                <Select label="Rule" value={rule} onChange={(e) => setRule(e.target.value as RuleName)}>
                  {RULES.map((r) => (
                    <option key={r} value={r}>
                      {RULE_WORDS[r]}
                    </option>
                  ))}
                </Select>
                <div data-testid="other-rule">
                  <AgainstOfficial result={results[0]} rule={rule} />
                </div>
                <p className="small quiet">
                  The procedure does not name a rule. That money from victims leaves first is our reading, because it is the
                  rule that gives both official answers.
                </p>
              </section>
            </>
          )}
          {/* After the examples, so that it never loads first and then jumps down the page. */}
          {(results || failed) && <Benchmarks />}
        </div>
      </main>
    </>
  );
}
