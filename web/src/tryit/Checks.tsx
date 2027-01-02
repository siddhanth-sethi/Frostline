// A thousand random ledgers, each worked out twice, on a thread of their own.
import { useEffect, useRef, useState } from 'react';
import { RULE_WORDS } from '../demo/Panel.tsx';
import { formatPaise } from '../lib/money.ts';
import { Button } from '../ui/Button.tsx';
import { TextInput } from '../ui/fields.tsx';
import { LedgerTable } from '../ui/LedgerTable.tsx';
import { Notice } from '../ui/Notice.tsx';
import type { Failure, Progress } from './compare.ts';
import { CASH, EXTERNAL } from './replay.ts';
import type { CheckReply, CheckRequest } from './serve.ts';

export const CHECKS = 1000;

export interface ChecksWorker {
  postMessage(request: CheckRequest): void;
  onmessage: ((e: { data: CheckReply }) => void) | null;
  onerror: ((e: unknown) => void) | null;
  terminate(): void;
}

const startWorker = (): ChecksWorker =>
  new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }) as unknown as ChecksWorker;

const count = (n: number) => n.toLocaleString('en-IN');

const account = (no: number) =>
  no === CASH ? 'Cash' : no === EXTERNAL ? 'Outside' : `Account ${String.fromCharCode(65 + no - 101)}`;

const clock = (ts: number) => `${Math.floor(ts / 60_000)} min`;

function Mismatch({ failure, seed }: { failure: Failure; seed: number }) {
  const { case: c, rule, differences, check } = failure;
  return (
    <div className="stack" data-testid="mismatch">
      <Notice tone="bad" role="alert">
        Check {count(check)} with seed {seed} did not match, under "{RULE_WORDS[rule]}".
      </Notice>
      <LedgerTable
        caption="Where the two answers differ"
        columns={[{ head: 'What' }, { head: 'C++ engine', numeric: true }, { head: 'Simple version', numeric: true }]}
        rows={differences.slice(0, 20).map((d, i) => ({
          key: i,
          cells: [
            [d.what, d.account !== undefined && account(d.account), d.payment !== undefined && `payment ${d.payment}`]
              .filter(Boolean)
              .join(', '),
            formatPaise(d.engine),
            formatPaise(d.simple),
          ],
        }))}
      />
      <LedgerTable
        caption={`The payments of this case${c.asOf === undefined ? '' : `, asked as of ${clock(c.asOf)}`}`}
        columns={[{ head: 'Payment' }, { head: 'From' }, { head: 'To' }, { head: 'Amount', numeric: true }, { head: 'Time' }, { head: 'Reported' }]}
        rows={[...c.payments]
          .sort((a, b) => a.ts - b.ts || a.id - b.id)
          .map((p) => ({
            key: p.id,
            cells: [p.id, account(p.from), account(p.to), formatPaise(p.amount), clock(p.ts), c.reports.includes(p.id) ? 'Yes' : 'No'],
          }))}
      />
    </div>
  );
}

export function Checks({ createWorker = startWorker }: { createWorker?: () => ChecksWorker }) {
  const [seed, setSeed] = useState('2027');
  const [run, setRun] = useState<{ seed: number; progress: Progress | null; failed: boolean } | null>(null);
  const worker = useRef<ChecksWorker | null>(null);
  useEffect(() => () => worker.current?.terminate(), []);

  const valid = /^\d{1,9}$/.test(seed);
  const running = run !== null && !run.failed && (run.progress?.done ?? 0) < CHECKS;

  const start = () => {
    worker.current?.terminate();
    const asked = Number(seed);
    const fail = () => setRun({ seed: asked, progress: null, failed: true });
    setRun({ seed: asked, progress: null, failed: false });
    try {
      const made = createWorker();
      worker.current = made;
      made.onmessage = ({ data }) => ('error' in data ? fail() : setRun({ seed: asked, progress: data, failed: false }));
      made.onerror = fail;
      made.postMessage({ seed: asked, count: CHECKS });
    } catch {
      fail();
    }
  };

  const progress = run?.progress;
  const done = progress && progress.done === CHECKS;
  const line = progress ? `${count(progress.matched)} of ${count(progress.done)} matched` : 'Starting…';

  return (
    <section className="section stack" aria-labelledby="checks-title">
      <h2 id="checks-title">Random checks</h2>
      <p>
        Each check makes up payments at random and works them out twice: with the C++ engine, and with a second, much
        simpler version written in TypeScript that replays every payment one by one. Every account is compared under all
        three rules.
      </p>
      <div className="row checks-start">
        <TextInput
          label="Seed"
          inputMode="numeric"
          autoComplete="off"
          value={seed}
          error={valid ? undefined : 'Enter a number of up to nine digits.'}
          onChange={(e) => setSeed(e.target.value)}
        />
        <Button onClick={start} disabled={!valid || running}>
          Run 1,000 random checks
        </Button>
      </div>
      {run && !run.failed && (
        <>
          <p className="metric amount" data-testid="checks-count">
            {line}
          </p>
          <progress aria-label="Checks done" max={CHECKS} value={progress?.done ?? 0} />
          <p className="quiet">
            Seed {run.seed}. {done ? 'Finished.' : 'Running…'}
          </p>
        </>
      )}
      {run?.failed && <Notice role="alert">The checks could not run. Reload the page and try again.</Notice>}
      {/* Announced at the end, not at every step. */}
      <p className="sr-note" role="status">
        {done ? `${line}, seed ${run.seed}.` : ''}
      </p>
      {progress?.failure && <Mismatch failure={progress.failure} seed={run!.seed} />}
    </section>
  );
}
