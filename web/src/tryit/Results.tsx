// The engine's answer for the rows above, worked out again after every change.
import { useEffect, useState } from 'react';
import { Totals } from '../demo/Panel.tsx';
import { ErrorSummary } from '../checker/ui/Summary.tsx';
import type { BrowserBackend } from '../engine/browser.ts';
import type { RuleName, TraceResult } from '../engine/types.ts';
import { formatPaise } from '../lib/money.ts';
import { useMediaQuery } from '../lib/useMediaQuery.ts';
import { AccountTable } from '../trail/AccountTable.tsx';
import { Trail, TrailList } from '../trail/Trail.tsx';
import { Button } from '../ui/Button.tsx';
import { Notice } from '../ui/Notice.tsx';
import type { Built } from './ledger.ts';
import { CASH } from './replay.ts';

interface Answer {
  result: TraceResult & { micros: number };
  names: Map<number, string>;
}

export function Results({
  backend,
  built,
  rule,
  onRetry,
}: {
  backend: BrowserBackend | null;
  built: Built;
  rule: RuleName;
  onRetry: () => void;
}) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [failed, setFailed] = useState(false);
  const narrow = useMediaQuery('(max-width: 639px)');
  const ready = built.problems.length === 0 && built.reports.length > 0;
  // Everything the engine is told; when this changes it is asked again.
  const question = ready ? JSON.stringify([rule, built.payments, built.reports]) : '';

  useEffect(() => {
    if (!backend || !question) return;
    let current = true;
    setFailed(false);
    // Posted together, so the engine gets them in this order: empty, fill, ask.
    Promise.all([backend.reset(), backend.load(built.payments), backend.trace({ rule, reports: built.reports })])
      .then(([, , result]) => current && setAnswer({ result, names: built.names }))
      .catch(() => current && setFailed(true));
    return () => {
      current = false;
    };
    // `question` stands for the payments, the reports and the rule.
  }, [backend, question]);

  const shown = ready && !failed ? answer : null;
  const name = (no: number) => (no === CASH ? 'Cash' : (shown?.names.get(no) ?? `Account ${no}`));
  const reached = new Set(shown?.result.accounts.map((a) => a.no));
  const untouched = shown ? [...shown.names].filter(([no]) => !reached.has(no)).map(([, n]) => n) : [];

  return (
    <>
      <ErrorSummary problems={built.problems} />
      <section className="section stack" aria-labelledby="result-title">
        <h2 id="result-title">What to hold</h2>
        {built.unfinished > 0 && (
          <p className="quiet">
            {built.unfinished === 1 ? 'One row is not finished and is' : `${built.unfinished} rows are not finished and are`}{' '}
            left out.
          </p>
        )}
        {built.problems.length > 0 && <p>Fix the rows listed above to see the answer.</p>}
        {built.problems.length === 0 && built.reports.length === 0 && (
          <Notice>Mark at least one payment as stolen to see what to hold.</Notice>
        )}
        {ready && failed && (
          <Notice role="alert">
            The engine could not load. <Button onClick={onRetry}>Try again</Button>
          </Notice>
        )}
        {ready && !failed && !shown && <p>Working it out…</p>}
        {shown && (
          <>
            <p data-testid="measured">
              Calculated by the C++ engine in your browser in {shown.result.micros.toLocaleString('en-IN')} microseconds.
            </p>
            <Totals result={shown.result} marked highlight={false} />
            {narrow ? (
              <TrailList result={shown.result} marked name={name} />
            ) : (
              <Trail result={shown.result} marked name={name} />
            )}
            <AccountTable result={shown.result} marked name={name} />
            {untouched.length > 0 && (
              <p className="quiet">None of the stolen money reached: {untouched.join(', ')}.</p>
            )}
            {/* Said aloud only when an amount changes, not on every key. */}
            <p className="sr-note" role="status">
              To hold {formatPaise(shown.result.totals.held)}. Withdrawn {formatPaise(shown.result.totals.withdrawn)}.
            </p>
          </>
        )}
      </section>
    </>
  );
}
