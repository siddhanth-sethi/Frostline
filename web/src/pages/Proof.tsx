import { useEffect, useState } from 'react';
import { OFFICIAL_EXAMPLES, SOURCE_URL, type OfficialExample } from '../data/official.ts';
import type { BrowserBackend } from '../engine/browser.ts';
import { RULES, type RuleName } from '../engine/types.ts';
import { useBackend, type BackendFactory } from '../engine/useBackend.ts';
import { formatPaise } from '../lib/money.ts';

interface Computed {
  example: OfficialExample;
  left: Record<RuleName, number[]>;
  holds: number[];
}

export async function computeExample(backend: BrowserBackend, example: OfficialExample): Promise<Computed> {
  await backend.reset();
  await backend.runScenario(example.name, 0);
  const left = {} as Record<RuleName, number[]>;
  for (const rule of RULES) {
    const result = await backend.trace({ rule, reports: example.reports });
    const account = result.accounts.find((a) => a.no === example.account);
    left[rule] = account?.byReport ?? example.reports.map(() => 0);
  }
  const { balance } = await backend.account(example.account);
  const inOrder = await backend.firstHolds(
    balance,
    example.complaintOrder.map((i) => example.disputed[i]),
  );
  const holds = example.victims.map((_, i) => inOrder[example.complaintOrder.indexOf(i)]);
  return { example, left, holds };
}

export function Proof({ createBackend }: { createBackend?: BackendFactory }) {
  const { backend, retry } = useBackend(createBackend);
  const [results, setResults] = useState<Computed[] | null>(null);
  const [failed, setFailed] = useState(false);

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
    <main className="p-6">
      <h1>The two official examples, recomputed now</h1>
      <p>
        Source: <a href={SOURCE_URL}>Home Ministry SOP for NCRP-CFCFRMS, Annexure V (PDF)</a>
      </p>
      {failed && (
        <p role="alert">
          The engine could not load. <button onClick={retry}>Try again</button>
        </p>
      )}
      {!failed && !results && <p>Working it out…</p>}
      {results?.map(({ example, left, holds }) => (
        <section key={example.name}>
          <h2>{example.title}</h2>
          <table>
            <thead>
              <tr>
                <th>Victim</th>
                <th>Official answer</th>
                <th>Our answer</th>
                <th>Match</th>
                <th>First hold</th>
              </tr>
            </thead>
            <tbody>
              {example.victims.map((victim, i) => (
                <tr key={victim}>
                  <th>{victim}</th>
                  <td>{formatPaise(example.shares[i])}</td>
                  <td>{formatPaise(left.victims_first[i])}</td>
                  <td>{left.victims_first[i] === example.shares[i] ? '✓ matches' : '✗ differs'}</td>
                  <td>{formatPaise(holds[i])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </main>
  );
}
