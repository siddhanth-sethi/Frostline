import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { fileUrl, REPO_URL } from '../data/links.ts';
import { OFFICIAL_EXAMPLES, SOURCE_URL } from '../data/official.ts';
import { useBackend, type BackendFactory } from '../engine/useBackend.ts';
import { Passbook } from '../home/Passbook.tsx';
import { StolenBlock } from '../home/StolenBlock.tsx';
import { computeExample, type Computed } from '../proof/compute.ts';
import { Amount } from '../ui/Amount.tsx';
import { LedgerTable } from '../ui/LedgerTable.tsx';
import { SiteHeader } from '../ui/SiteHeader.tsx';

const BUILT = [
  ['engine/src/ledger.cpp', 'Every account keeps running totals, so finding who spent which rupees is a quick search.'],
  ['engine/src/trace.cpp', 'Three rules follow reported money forward, touching only the accounts it reached.'],
  ['engine/tests/random_test.cpp', 'A slow, simple tracer must agree with the fast one on thousands of random ledgers.'],
  ['engine/wasm/bindings.cpp', 'The same C++ runs here in your browser, so this page needs no server.'],
];

function WhyHard({ createBackend }: { createBackend?: BackendFactory }) {
  const { backend } = useBackend(createBackend);
  const [result, setResult] = useState<Computed | null>(null);
  useEffect(() => {
    if (!backend) return;
    let current = true;
    computeExample(backend, OFFICIAL_EXAMPLES[0])
      .then((r) => current && setResult(r))
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [backend]);

  return (
    <section className="section stack">
      <h2>Why it's hard</h2>
      <p>
        Three victims paid into one account, and some of the money has already left it. Holding each complaint as it
        arrives gets all three wrong. <a href={SOURCE_URL}>This is the Home Ministry's own example (PDF)</a>.
      </p>
      {result ? (
        <LedgerTable
          caption="Official example 1: first holds and correct shares"
          columns={[{ head: 'Victim' }, { head: 'First hold', numeric: true }, { head: 'Correct share', numeric: true }]}
          rows={result.example.victims.map((victim, i) => ({
            key: victim,
            cells: [victim, <Amount key="h" paise={result.holds[i]} />, <Amount key="s" paise={result.left.victims_first[i]} />],
          }))}
        />
      ) : (
        <p className="quiet">Working it out…</p>
      )}
    </section>
  );
}

export function Home({ createBackend }: { createBackend?: BackendFactory }) {
  return (
    <>
      <SiteHeader />
      <main className="page public">
        <div className="home-top">
          <div className="stack">
            <h1 className="display">
              <span className="block">Every rupee has a trail.</span> <span className="block">Frostline follows it.</span>
            </h1>
            <p>A single fraudulent payment can put an innocent person's entire bank balance at risk.</p>
            <p>
              Frostline is a high-performance fraud-tracing engine. It follows stolen money across simulated UPI payments
              and works out how much to hold in each account.
            </p>
            <p>
              <strong>Trace the fraud. Protect the innocent.</strong>
            </p>
            <div className="row">
              <Link to="/demo" className="btn btn-primary">
                Run the demo →
              </Link>
              <Link to="/proof" className="btn btn-secondary">
                Explore the proof
              </Link>
            </div>
            <p className="small">
              Built in <strong>C++</strong> · Powered by <strong>WebAssembly</strong> · Matches both{' '}
              <strong>official Home Ministry examples</strong>
            </p>
          </div>
          <StolenBlock createBackend={createBackend} />
        </div>
        <Passbook createBackend={createBackend} />
        <WhyHard createBackend={createBackend} />
        <section className="section stack">
          <h2>How it's built</h2>
          <ul className="built">
            {BUILT.map(([path, text]) => (
              <li key={path}>
                <span>{text}</span> <a href={fileUrl(path)}>{path}</a>
              </li>
            ))}
          </ul>
        </section>
        <footer className="section stack small">
          <p>Built by Siddhanth Sethi</p>
          <p className="row">
            <a href={REPO_URL}>GitHub</a>
            <a href="https://www.linkedin.com/in/siddhanthsethi1105">LinkedIn</a>
          </p>
          <p>Simulated data. Not connected to UPI or any bank.</p>
        </footer>
      </main>
    </>
  );
}
